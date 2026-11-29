use super::*;
use frame_benchmarking::v2::*;
use frame_support::traits::{
    fungible::{Inspect, Mutate},
    EnsureOrigin,
};
use frame_system::RawOrigin;

#[benchmarks]
mod benchmarks {
    use super::*;

    fn amount<T: Config>() -> BalanceOf<T> {
        T::Currency::minimum_balance() * 10u32.into()
    }

    fn funded_operator<T: Config>() -> Result<T::RuntimeOrigin, BenchmarkError> {
        let origin =
            T::OperatorOrigin::try_successful_origin().map_err(|_| BenchmarkError::Weightless)?;
        let operator = T::OperatorOrigin::ensure_origin(origin.clone())
            .map_err(|_| BenchmarkError::Weightless)?;
        T::Currency::set_balance(&operator, amount::<T>() * 100u32.into());
        T::Currency::set_balance(&Pallet::<T>::account_id(), T::Currency::minimum_balance());
        Ok(origin)
    }

    #[benchmark]
    fn credit() -> Result<(), BenchmarkError> {
        let origin = funded_operator::<T>()?;
        let who: T::AccountId = whitelisted_caller();
        #[extrinsic_call]
        _(origin as T::RuntimeOrigin, who.clone(), amount::<T>());
        assert!(PendingPayouts::<T>::contains_key(&who));
        Ok(())
    }

    #[benchmark]
    fn claim_payout() -> Result<(), BenchmarkError> {
        let origin = funded_operator::<T>()?;
        let who: T::AccountId = whitelisted_caller();
        Pallet::<T>::credit(origin, who.clone(), amount::<T>())?;
        #[extrinsic_call]
        _(RawOrigin::Signed(who.clone()));
        assert!(!PendingPayouts::<T>::contains_key(&who));
        Ok(())
    }

    #[benchmark]
    fn set_paused() -> Result<(), BenchmarkError> {
        let origin =
            T::PauserOrigin::try_successful_origin().map_err(|_| BenchmarkError::Weightless)?;
        #[extrinsic_call]
        _(origin as T::RuntimeOrigin, true);
        assert!(Paused::<T>::get());
        Ok(())
    }

    impl_benchmark_test_suite!(Pallet, crate::mock::new_test_ext(), crate::mock::Test);
}
