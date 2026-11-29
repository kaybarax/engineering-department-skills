// Proves: "I hold a credential in the issuer's tree whose value is at least `min_claim_value`",
// without revealing which one.
//
//   leaf      = Poseidon(LEAF_TAG, secret, claim_value, salt)
//   nullifier = Poseidon(NULLIFIER_TAG, secret, scope_hash, epoch)     <- the only definition; see SKILL.md
//
// Public input order is the contract's order. Change both together.
use poseidon::poseidon::bn254::{hash_2, hash_4};

global DEPTH: u32 = 20;
global LEAF_TAG: Field = 1;
global NULLIFIER_TAG: Field = 2;

fn leaf_of(secret: Field, claim_value: u64, salt: Field) -> Field {
    hash_4([LEAF_TAG, secret, claim_value as Field, salt])
}

fn nullifier_of(secret: Field, scope_hash: Field, epoch: u64) -> Field {
    hash_4([NULLIFIER_TAG, secret, scope_hash, epoch as Field])
}

fn root_of(leaf: Field, path: [Field; DEPTH], index_bits: [bool; DEPTH]) -> Field {
    let mut node = leaf;
    for i in 0..DEPTH {
        node = if index_bits[i] { hash_2([path[i], node]) } else { hash_2([node, path[i]]) };
    }
    node
}

fn main(
    secret: Field,
    claim_value: u64,
    salt: Field,
    path: [Field; DEPTH],
    index_bits: [bool; DEPTH],
    merkle_root: pub Field,
    min_claim_value: pub u64,
    epoch: pub u64,
    scope_hash: pub Field,
    nullifier: pub Field,
    // Not used in a constraint on purpose: as a public input it is bound to the proof, so a copied
    // proof cannot be submitted for another recipient.
    recipient: pub Field,
) {
    assert(secret != 0, "secret must not be zero");
    assert(claim_value >= min_claim_value, "claim below threshold");
    assert(root_of(leaf_of(secret, claim_value, salt), path, index_bits) == merkle_root, "not in tree");
    assert(nullifier_of(secret, scope_hash, epoch) == nullifier, "wrong nullifier");
    let _ = recipient;
}

// Scope of the Solidity test gate: keccak256(abi.encode(31337, 0x6A7E, keccak256("demo.claim"))) % FIELD.
global FIXTURE_SCOPE: Field = 968283997664785262794928395228305010662930880968914927672284904114148944693;

// Fixture shared by the tests and by scripts/make-proof-fixture.sh.
fn fixture() -> (Field, u64, Field, [Field; DEPTH], [bool; DEPTH], Field, Field) {
    let secret = 0x1234567890;
    let claim_value: u64 = 21;
    let salt = 0xabcdef;
    let mut path = [0; DEPTH];
    let mut bits = [false; DEPTH];
    for i in 0..DEPTH {
        path[i] = (i as Field) + 100;
        bits[i] = (i % 2) == 1;
    }
    let root = root_of(leaf_of(secret, claim_value, salt), path, bits);
    (secret, claim_value, salt, path, bits, root, FIXTURE_SCOPE)
}

#[test]
fn valid_credential_passes() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    main(secret, value, salt, path, bits, root, 18, 5, scope, nullifier_of(secret, scope, 5), 0xbeef);
}

#[test]
fn exact_threshold_passes() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    main(secret, value, salt, path, bits, root, 21, 5, scope, nullifier_of(secret, scope, 5), 0xbeef);
}

#[test(should_fail_with = "claim below threshold")]
fn low_claim_fails() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    main(secret, value, salt, path, bits, root, 22, 5, scope, nullifier_of(secret, scope, 5), 0xbeef);
}

#[test(should_fail_with = "not in tree")]
fn inflated_claim_fails() {
    let (secret, _, salt, path, bits, root, scope) = fixture();
    main(secret, 99, salt, path, bits, root, 18, 5, scope, nullifier_of(secret, scope, 5), 0xbeef);
}

#[test(should_fail_with = "not in tree")]
fn wrong_root_fails() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    main(secret, value, salt, path, bits, root + 1, 18, 5, scope, nullifier_of(secret, scope, 5), 0xbeef);
}

#[test(should_fail_with = "not in tree")]
fn flipped_index_fails() {
    let (secret, value, salt, path, mut bits, root, scope) = fixture();
    bits[0] = !bits[0];
    main(secret, value, salt, path, bits, root, 18, 5, scope, nullifier_of(secret, scope, 5), 0xbeef);
}

#[test(should_fail_with = "not in tree")]
fn another_secret_fails() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    let other = secret + 1;
    main(other, value, salt, path, bits, root, 18, 5, scope, nullifier_of(other, scope, 5), 0xbeef);
}

#[test(should_fail_with = "wrong nullifier")]
fn nullifier_from_other_epoch_fails() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    main(secret, value, salt, path, bits, root, 18, 5, scope, nullifier_of(secret, scope, 6), 0xbeef);
}

#[test(should_fail_with = "wrong nullifier")]
fn nullifier_from_other_scope_fails() {
    let (secret, value, salt, path, bits, root, scope) = fixture();
    main(secret, value, salt, path, bits, root, 18, 5, scope, nullifier_of(secret, scope + 1, 5), 0xbeef);
}

// Not an assertion: prints the two derived public inputs for scripts/make-proof-fixture.sh.
#[test]
fn print_fixture() {
    let (secret, _, _, _, _, root, scope) = fixture();
    let nullifier = nullifier_of(secret, scope, 5);
    println(f"FIXTURE root={root} nullifier={nullifier}");
}
