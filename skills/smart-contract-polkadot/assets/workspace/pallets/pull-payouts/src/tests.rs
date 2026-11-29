use crate::{mock::*, Error, Event, Paused, PendingPayouts, TotalPending};
use frame_support::{assert_noop, assert_ok, traits::Currency};
use sp_runtime::{traits::BadOrigin, ArithmeticError, TokenError};

fn credit(who: u64, amount: u64) {
    assert_ok!(PullPayouts::credit(
        RuntimeOrigin::signed(OPERATOR),
        who,
        amount
    ));
}

#[test]
fn credit_then_claim_moves_funds_once() {
    new_test_ext().execute_with(|| {
        credit(ALICE, 100);
        assert_ok!(PullPayouts::do_try_state());
        assert_ok!(PullPayouts::claim_payout(RuntimeOrigin::signed(ALICE)));
        System::assert_last_event(
            Event::Claimed {
                who: ALICE,
                amount: 100,
            }
            .into(),
        );
        assert_eq!(Balances::free_balance(ALICE), 110);
        assert_noop!(
            PullPayouts::claim_payout(RuntimeOrigin::signed(ALICE)),
            Error::<Test>::NothingToClaim
        );
        assert_ok!(PullPayouts::do_try_state());
    });
}

#[test]
fn wrong_origins_are_rejected() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            PullPayouts::credit(RuntimeOrigin::signed(ALICE), ALICE, 1),
            BadOrigin
        );
        assert_noop!(
            PullPayouts::credit(RuntimeOrigin::root(), ALICE, 1),
            BadOrigin
        );
        assert_noop!(
            PullPayouts::set_paused(RuntimeOrigin::signed(ALICE), true),
            BadOrigin
        );
        assert_noop!(
            PullPayouts::set_paused(RuntimeOrigin::signed(PAUSER), false),
            BadOrigin
        );
        assert_noop!(
            PullPayouts::set_paused(RuntimeOrigin::signed(ADMIN), true),
            BadOrigin
        );
        assert_noop!(PullPayouts::claim_payout(RuntimeOrigin::none()), BadOrigin);
    });
}

#[test]
fn pause_stops_credits_but_not_claims() {
    new_test_ext().execute_with(|| {
        credit(ALICE, 50);
        assert_ok!(PullPayouts::set_paused(RuntimeOrigin::signed(PAUSER), true));
        assert_noop!(
            PullPayouts::credit(RuntimeOrigin::signed(OPERATOR), ALICE, 1),
            Error::<Test>::PalletPaused
        );
        assert_ok!(PullPayouts::claim_payout(RuntimeOrigin::signed(ALICE)));
        assert_ok!(PullPayouts::set_paused(RuntimeOrigin::signed(ADMIN), false));
        assert!(!Paused::<Test>::get());
    });
}

#[test]
fn zero_and_unfunded_credits_change_nothing() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            PullPayouts::credit(RuntimeOrigin::signed(OPERATOR), ALICE, 0),
            Error::<Test>::ZeroAmount
        );
        // The transfer is last, so this proves the storage written before it is rolled back.
        assert_noop!(
            PullPayouts::credit(RuntimeOrigin::signed(OPERATOR), ALICE, 5_000),
            ArithmeticError::Underflow
        );
        assert!(PendingPayouts::<Test>::get(ALICE).is_none());
        assert_eq!(TotalPending::<Test>::get(), 0);
    });
}

#[test]
fn a_claim_never_burns_another_recipients_balance() {
    new_test_ext().execute_with(|| {
        credit(ALICE, 100);
        credit(OPERATOR, 5); // below the existential deposit
        assert_ok!(PullPayouts::claim_payout(RuntimeOrigin::signed(ALICE)));
        assert_ok!(PullPayouts::do_try_state());
        assert_ok!(PullPayouts::claim_payout(RuntimeOrigin::signed(OPERATOR)));
        assert_eq!(Balances::free_balance(PullPayouts::account_id()), ED);
    });
}

#[test]
fn an_unendowed_pallet_account_refuses_instead_of_burning() {
    new_test_ext().execute_with(|| {
        Balances::make_free_balance_be(&PullPayouts::account_id(), 0);
        credit(ALICE, 100);
        assert_noop!(
            PullPayouts::claim_payout(RuntimeOrigin::signed(ALICE)),
            TokenError::NotExpendable
        );
    });
}

#[test]
fn overflow_is_an_error() {
    new_test_ext().execute_with(|| {
        credit(ALICE, 1);
        assert_noop!(
            PullPayouts::credit(RuntimeOrigin::signed(OPERATOR), ALICE, u64::MAX),
            Error::<Test>::Overflow
        );
    });
}

#[test]
fn try_state_detects_a_broken_total() {
    new_test_ext().execute_with(|| {
        credit(ALICE, 10);
        TotalPending::<Test>::put(9);
        assert!(PullPayouts::do_try_state().is_err());
    });
}

#[cfg(feature = "try-runtime")]
mod migration {
    use super::*;
    use crate::migrations::v1::{v0, MigrateToV1};
    use frame_support::traits::{GetStorageVersion, OnRuntimeUpgrade, StorageVersion};

    #[test]
    fn v0_to_v1_keeps_every_payout_and_runs_once() {
        new_test_ext().execute_with(|| {
            StorageVersion::new(0).put::<PullPayouts>();
            v0::PendingPayouts::<Test>::insert(ALICE, 70);
            v0::PendingPayouts::<Test>::insert(OPERATOR, 30);

            // `try_on_runtime_upgrade` runs pre_upgrade, the migration, then post_upgrade.
            assert_ok!(MigrateToV1::<Test>::try_on_runtime_upgrade(true));
            assert_eq!(PullPayouts::on_chain_storage_version(), 1);
            assert_eq!(TotalPending::<Test>::get(), 100);
            assert_eq!(
                PendingPayouts::<Test>::get(ALICE).map(|p| p.amount),
                Some(70)
            );

            let before = PendingPayouts::<Test>::get(ALICE);
            assert_ok!(MigrateToV1::<Test>::try_on_runtime_upgrade(true));
            assert_eq!(PendingPayouts::<Test>::get(ALICE), before);
        });
    }
}
