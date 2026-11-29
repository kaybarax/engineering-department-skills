//! PLACEHOLDER WEIGHTS. Replace this file with the output of `frame-omni-bencher` before release.
//! The release gate fails while the marker below is present.
// WEIGHTS-NOT-BENCHMARKED

use frame_support::weights::{constants::RocksDbWeight, Weight};

pub trait WeightInfo {
    fn credit() -> Weight;
    fn claim_payout() -> Weight;
    fn set_paused() -> Weight;
}

impl WeightInfo for () {
    fn credit() -> Weight {
        Weight::from_parts(100_000_000, 8_000)
            .saturating_add(RocksDbWeight::get().reads_writes(5, 4))
    }
    fn claim_payout() -> Weight {
        Weight::from_parts(100_000_000, 8_000)
            .saturating_add(RocksDbWeight::get().reads_writes(4, 4))
    }
    fn set_paused() -> Weight {
        Weight::from_parts(20_000_000, 1_500).saturating_add(RocksDbWeight::get().writes(1))
    }
}
