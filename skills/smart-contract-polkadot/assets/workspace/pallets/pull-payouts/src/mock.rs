use crate as pallet_pull_payouts;
use frame_support::{
    derive_impl, ord_parameter_types, parameter_types, traits::ConstU64, PalletId,
};
use frame_system::EnsureSignedBy;
use sp_runtime::{traits::IdentityLookup, BuildStorage};

type Block = frame_system::mocking::MockBlock<Test>;

pub const ED: u64 = 10;
pub const ADMIN: u64 = 1;
pub const PAUSER: u64 = 2;
pub const OPERATOR: u64 = 3;
pub const ALICE: u64 = 4;

frame_support::construct_runtime!(
    pub enum Test {
        System: frame_system,
        Balances: pallet_balances,
        PullPayouts: pallet_pull_payouts,
    }
);

#[derive_impl(frame_system::config_preludes::TestDefaultConfig)]
impl frame_system::Config for Test {
    type Block = Block;
    type AccountId = u64;
    type Lookup = IdentityLookup<u64>;
    type AccountData = pallet_balances::AccountData<u64>;
}

#[derive_impl(pallet_balances::config_preludes::TestDefaultConfig)]
impl pallet_balances::Config for Test {
    type AccountStore = System;
    type ExistentialDeposit = ConstU64<ED>;
}

parameter_types! {
    pub const PayoutsPalletId: PalletId = PalletId(*b"py/pulls");
}
ord_parameter_types! {
    pub const Admin: u64 = ADMIN;
    pub const Pauser: u64 = PAUSER;
    pub const Operator: u64 = OPERATOR;
}

/// `EnsureSignedBy` yields the account, which `credit` uses as the source of funds.
impl pallet_pull_payouts::Config for Test {
    type Currency = Balances;
    type OperatorOrigin = EnsureSignedBy<Operator, u64>;
    type PauserOrigin = EnsureSignedBy<Pauser, u64>;
    type AdminOrigin = EnsureSignedBy<Admin, u64>;
    type PalletId = PayoutsPalletId;
    type WeightInfo = ();
}

pub fn new_test_ext() -> sp_io::TestExternalities {
    let mut t = frame_system::GenesisConfig::<Test>::default()
        .build_storage()
        .expect("system genesis");
    pallet_balances::GenesisConfig::<Test> {
        balances: vec![
            (OPERATOR, 1_000),
            (ALICE, 10),
            (PullPayouts::account_id(), ED),
        ],
        ..Default::default()
    }
    .assimilate_storage(&mut t)
    .expect("balances genesis");
    let mut ext: sp_io::TestExternalities = t.into();
    ext.execute_with(|| System::set_block_number(1));
    ext
}
