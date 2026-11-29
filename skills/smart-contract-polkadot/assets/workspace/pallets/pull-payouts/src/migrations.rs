//! Versioned storage migrations. Add `v1::MigrateToV1<Runtime>` to the runtime's `SingleBlockMigrations`.
//! `VersionedMigration` runs it only when the on-chain version is exactly 0, so it cannot run twice.
//! The map is iterated in one block: only valid while it is small. Otherwise write a multi-block migration.

pub mod v1 {
    use crate::{
        pallet::PayoutOf, BalanceOf, Config, Pallet, Payout, PendingPayouts, TotalPending,
    };
    use frame_support::{
        migrations::VersionedMigration, pallet_prelude::*, traits::UncheckedOnRuntimeUpgrade,
        weights::Weight,
    };
    use sp_runtime::traits::Saturating;
    #[cfg(feature = "try-runtime")]
    use sp_runtime::SaturatedConversion;

    #[cfg(feature = "try-runtime")]
    extern crate alloc;

    /// Layout before this migration: the bare balance.
    pub mod v0 {
        use super::*;

        #[frame_support::storage_alias]
        pub type PendingPayouts<T: Config> = StorageMap<
            Pallet<T>,
            Blake2_128Concat,
            <T as frame_system::Config>::AccountId,
            BalanceOf<T>,
            OptionQuery,
        >;
    }

    pub struct UncheckedMigrateToV1<T>(core::marker::PhantomData<T>);

    pub type MigrateToV1<T> = VersionedMigration<
        0,
        1,
        UncheckedMigrateToV1<T>,
        Pallet<T>,
        <T as frame_system::Config>::DbWeight,
    >;

    impl<T: Config> UncheckedOnRuntimeUpgrade for UncheckedMigrateToV1<T> {
        fn on_runtime_upgrade() -> Weight {
            let now = frame_system::Pallet::<T>::block_number();
            let mut count: u64 = 0;
            let mut total = BalanceOf::<T>::default();
            PendingPayouts::<T>::translate_values::<BalanceOf<T>, _>(|amount| {
                count = count.saturating_add(1);
                total = total.saturating_add(amount);
                let payout: PayoutOf<T> = Payout {
                    amount,
                    last_credited: now,
                };
                Some(payout)
            });
            TotalPending::<T>::put(total);
            T::DbWeight::get().reads_writes(count.saturating_add(1), count.saturating_add(1))
        }

        #[cfg(feature = "try-runtime")]
        fn pre_upgrade() -> Result<alloc::vec::Vec<u8>, sp_runtime::TryRuntimeError> {
            let mut count: u64 = 0;
            let mut total: u128 = 0;
            for amount in v0::PendingPayouts::<T>::iter_values() {
                count = count.saturating_add(1);
                total = total.saturating_add(amount.saturated_into::<u128>());
            }
            Ok((count, total).encode())
        }

        #[cfg(feature = "try-runtime")]
        fn post_upgrade(state: alloc::vec::Vec<u8>) -> Result<(), sp_runtime::TryRuntimeError> {
            let (count, total) =
                <(u64, u128)>::decode(&mut &state[..]).map_err(|_| "bad pre_upgrade state")?;
            let mut new_count: u64 = 0;
            let mut new_total: u128 = 0;
            for payout in PendingPayouts::<T>::iter_values() {
                new_count = new_count.saturating_add(1);
                new_total = new_total.saturating_add(payout.amount.saturated_into::<u128>());
            }
            ensure!(new_count == count, "payout count changed");
            ensure!(new_total == total, "payout total changed");
            ensure!(
                TotalPending::<T>::get().saturated_into::<u128>() == total,
                "TotalPending not set"
            );
            Ok(())
        }
    }
}
