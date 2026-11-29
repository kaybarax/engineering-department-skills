//! Reference pallet: pull payouts, origin-based roles, pause, bounded storage, versioned storage.
//!
//! Pausing stops new credits. Claims stay open so the pauser cannot freeze user funds.
#![cfg_attr(not(feature = "std"), no_std)]

pub use pallet::*;
pub use weights::WeightInfo;

#[cfg(feature = "runtime-benchmarks")]
mod benchmarking;
pub mod migrations;
#[cfg(test)]
mod mock;
#[cfg(test)]
mod tests;
pub mod weights;

#[frame_support::pallet]
pub mod pallet {
    use super::WeightInfo;
    use frame_support::{
        pallet_prelude::*,
        traits::{
            fungible::{Inspect, Mutate},
            tokens::Preservation,
        },
        PalletId,
    };
    use frame_system::pallet_prelude::*;
    use sp_runtime::traits::{AccountIdConversion, CheckedAdd, CheckedSub, Zero};

    pub const STORAGE_VERSION: StorageVersion = StorageVersion::new(1);

    pub type BalanceOf<T> =
        <<T as Config>::Currency as Inspect<<T as frame_system::Config>::AccountId>>::Balance;

    #[derive(
        Encode, Decode, DecodeWithMemTracking, TypeInfo, MaxEncodedLen, Clone, PartialEq, Eq, Debug,
    )]
    pub struct Payout<Balance, BlockNumber> {
        pub amount: Balance,
        pub last_credited: BlockNumber,
    }

    pub type PayoutOf<T> = Payout<BalanceOf<T>, BlockNumberFor<T>>;

    #[pallet::pallet]
    #[pallet::storage_version(STORAGE_VERSION)]
    pub struct Pallet<T>(_);

    #[pallet::config]
    pub trait Config: frame_system::Config<RuntimeEvent: From<Event<Self>>> {
        type Currency: Mutate<Self::AccountId>;
        /// Returns the account that funds credits.
        type OperatorOrigin: EnsureOrigin<Self::RuntimeOrigin, Success = Self::AccountId>;
        type PauserOrigin: EnsureOrigin<Self::RuntimeOrigin>;
        /// Unpausing is deliberately a different, stronger origin than pausing.
        type AdminOrigin: EnsureOrigin<Self::RuntimeOrigin>;
        #[pallet::constant]
        type PalletId: Get<PalletId>;
        type WeightInfo: WeightInfo;
    }

    #[pallet::storage]
    pub type PendingPayouts<T: Config> =
        StorageMap<_, Blake2_128Concat, T::AccountId, PayoutOf<T>, OptionQuery>;

    #[pallet::storage]
    pub type TotalPending<T: Config> = StorageValue<_, BalanceOf<T>, ValueQuery>;

    #[pallet::storage]
    pub type Paused<T: Config> = StorageValue<_, bool, ValueQuery>;

    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        Credited {
            who: T::AccountId,
            amount: BalanceOf<T>,
        },
        Claimed {
            who: T::AccountId,
            amount: BalanceOf<T>,
        },
        PausedSet {
            paused: bool,
        },
    }

    #[pallet::error]
    pub enum Error<T> {
        PalletPaused,
        ZeroAmount,
        NothingToClaim,
        Overflow,
    }

    #[pallet::call]
    impl<T: Config> Pallet<T> {
        #[pallet::call_index(0)]
        #[pallet::weight(T::WeightInfo::credit())]
        pub fn credit(
            origin: OriginFor<T>,
            who: T::AccountId,
            amount: BalanceOf<T>,
        ) -> DispatchResult {
            let operator = T::OperatorOrigin::ensure_origin(origin)?;
            ensure!(!Paused::<T>::get(), Error::<T>::PalletPaused);
            ensure!(!amount.is_zero(), Error::<T>::ZeroAmount);

            PendingPayouts::<T>::try_mutate(&who, |slot| -> DispatchResult {
                let current = slot.as_ref().map(|p| p.amount).unwrap_or_default();
                let amount = current.checked_add(&amount).ok_or(Error::<T>::Overflow)?;
                *slot = Some(Payout {
                    amount,
                    last_credited: frame_system::Pallet::<T>::block_number(),
                });
                Ok(())
            })?;
            TotalPending::<T>::try_mutate(|total| -> DispatchResult {
                *total = total.checked_add(&amount).ok_or(Error::<T>::Overflow)?;
                Ok(())
            })?;
            // Interaction last. A failure rolls back the storage above: calls are transactional.
            T::Currency::transfer(
                &operator,
                &Self::account_id(),
                amount,
                Preservation::Preserve,
            )?;
            Self::deposit_event(Event::Credited { who, amount });
            Ok(())
        }

        #[pallet::call_index(1)]
        #[pallet::weight(T::WeightInfo::claim_payout())]
        pub fn claim_payout(origin: OriginFor<T>) -> DispatchResult {
            let who = ensure_signed(origin)?;
            let payout = PendingPayouts::<T>::take(&who).ok_or(Error::<T>::NothingToClaim)?;
            TotalPending::<T>::try_mutate(|total| -> DispatchResult {
                *total = total
                    .checked_sub(&payout.amount)
                    .ok_or(Error::<T>::Overflow)?;
                Ok(())
            })?;
            T::Currency::transfer(
                &Self::account_id(),
                &who,
                payout.amount,
                // Never Expendable: reaping the pallet account would burn what is left below the
                // existential deposit, which belongs to other recipients. The pallet account must
                // be endowed with the existential deposit before the first claim.
                Preservation::Preserve,
            )?;
            Self::deposit_event(Event::Claimed {
                who,
                amount: payout.amount,
            });
            Ok(())
        }

        #[pallet::call_index(2)]
        #[pallet::weight(T::WeightInfo::set_paused())]
        pub fn set_paused(origin: OriginFor<T>, paused: bool) -> DispatchResult {
            if paused {
                T::PauserOrigin::ensure_origin(origin)?;
            } else {
                T::AdminOrigin::ensure_origin(origin)?;
            }
            Paused::<T>::put(paused);
            Self::deposit_event(Event::PausedSet { paused });
            Ok(())
        }
    }

    #[pallet::hooks]
    impl<T: Config> Hooks<BlockNumberFor<T>> for Pallet<T> {
        #[cfg(feature = "try-runtime")]
        fn try_state(_n: BlockNumberFor<T>) -> Result<(), sp_runtime::TryRuntimeError> {
            Self::do_try_state()
        }
    }

    impl<T: Config> Pallet<T> {
        pub fn account_id() -> T::AccountId {
            T::PalletId::get().into_account_truncating()
        }

        /// Invariant: the stored total equals the sum of payouts, and the pallet account covers it.
        #[cfg(any(test, feature = "try-runtime"))]
        pub fn do_try_state() -> Result<(), sp_runtime::TryRuntimeError> {
            let mut sum = BalanceOf::<T>::zero();
            for payout in PendingPayouts::<T>::iter_values() {
                sum = sum
                    .checked_add(&payout.amount)
                    .ok_or("payout sum overflow")?;
            }
            ensure!(
                sum == TotalPending::<T>::get(),
                "TotalPending != sum of payouts"
            );
            ensure!(
                T::Currency::total_balance(&Self::account_id()) >= sum,
                "pallet account cannot cover payouts"
            );
            Ok(())
        }
    }
}
