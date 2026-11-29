//! In-process tests against the compiled SBF program. Build first: `anchor build`.
use anchor_lang::{
    prelude::Pubkey, solana_program::instruction::Instruction, AccountDeserialize, InstructionData,
    ToAccountMetas,
};
use litesvm::LiteSVM;
use pull_vault::{accounts, instruction, Config, Payout, VaultError};
use solana_account::Account;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_sdk_ids::{bpf_loader_upgradeable, system_program};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

const SOL: u64 = 1_000_000_000;

struct Env {
    svm: LiteSVM,
    authority: Keypair,
    admin: Keypair,
    pauser: Keypair,
    operator: Keypair,
}

fn config_pda() -> Pubkey {
    Pubkey::find_program_address(&[b"config"], &pull_vault::ID).0
}
fn payout_pda(recipient: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"payout", recipient.as_ref()], &pull_vault::ID).0
}
fn program_data() -> Pubkey {
    Pubkey::find_program_address(&[pull_vault::ID.as_ref()], &bpf_loader_upgradeable::ID).0
}

fn send(svm: &mut LiteSVM, ix: Instruction, signer: &Keypair) -> Result<(), String> {
    svm.expire_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&signer.pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[signer]).unwrap();
    svm.send_transaction(tx)
        .map(|_| ())
        .map_err(|e| format!("{:?}", e.err))
}

/// The program's own error, so a test cannot pass because of an unrelated failure.
fn assert_error(result: Result<(), String>, error: VaultError) {
    let expected = format!("Custom({})", u32::from(error));
    let actual = result.expect_err("expected a failure");
    assert!(
        actual.contains(&expected),
        "expected {expected}, got {actual}"
    );
}

fn ix(data: impl InstructionData, metas: impl ToAccountMetas) -> Instruction {
    Instruction::new_with_bytes(pull_vault::ID, &data.data(), metas.to_account_metas(None))
}

fn setup() -> Env {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../target/deploy/pull_vault.so"
    );
    let bytes = std::fs::read(path).expect("run `anchor build` first");
    let mut svm = LiteSVM::new();
    svm.add_program(pull_vault::ID, &bytes).unwrap();
    let env_keys: Vec<Keypair> = (0..4).map(|_| Keypair::new()).collect();
    for k in &env_keys {
        svm.airdrop(&k.pubkey(), 100 * SOL).unwrap();
    }
    let [authority, admin, pauser, operator]: [Keypair; 4] = env_keys.try_into().unwrap();

    // Model an upgradeable deployment: Program -> ProgramData{slot, Some(authority)}.
    let mut data = vec![3, 0, 0, 0];
    data.extend(0u64.to_le_bytes());
    data.push(1);
    data.extend(authority.pubkey().to_bytes());
    data.extend(&bytes);
    let lamports = svm.minimum_balance_for_rent_exemption(data.len());
    svm.set_account(
        program_data(),
        Account {
            lamports,
            data,
            owner: bpf_loader_upgradeable::ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    let mut program = vec![2, 0, 0, 0];
    program.extend(program_data().to_bytes());
    let lamports = svm.minimum_balance_for_rent_exemption(program.len());
    svm.set_account(
        pull_vault::ID,
        Account {
            lamports,
            data: program,
            owner: bpf_loader_upgradeable::ID,
            executable: true,
            rent_epoch: 0,
        },
    )
    .unwrap();
    Env {
        svm,
        authority,
        admin,
        pauser,
        operator,
    }
}

fn initialize(e: &mut Env, by: &Keypair, admin: Pubkey) -> Result<(), String> {
    let i = ix(
        instruction::Initialize {
            admin,
            pauser: e.pauser.pubkey(),
            operator: e.operator.pubkey(),
        },
        accounts::Initialize {
            authority: by.pubkey(),
            config: config_pda(),
            program: pull_vault::ID,
            program_data: program_data(),
            system_program: system_program::ID,
        },
    );
    send(&mut e.svm, i, by)
}

fn ready() -> Env {
    let mut e = setup();
    let authority = e.authority.insecure_clone();
    let admin = e.admin.pubkey();
    initialize(&mut e, &authority, admin).unwrap();
    e
}

fn credit(e: &mut Env, by: &Keypair, recipient: &Pubkey, amount: u64) -> Result<(), String> {
    let i = ix(
        instruction::Credit { amount },
        accounts::Credit {
            config: config_pda(),
            operator: by.pubkey(),
            recipient: *recipient,
            payout: payout_pda(recipient),
            system_program: system_program::ID,
        },
    );
    send(&mut e.svm, i, by)
}

fn withdraw(e: &mut Env, by: &Keypair, payout: Pubkey, to: Pubkey) -> Result<(), String> {
    let i = ix(
        instruction::Withdraw {},
        accounts::Withdraw {
            recipient: by.pubkey(),
            payout,
            destination: to,
        },
    );
    send(&mut e.svm, i, by)
}

fn config(e: &Env) -> Config {
    Config::try_deserialize(&mut &e.svm.get_account(&config_pda()).unwrap().data[..]).unwrap()
}

#[test]
fn only_the_upgrade_authority_can_initialize_and_only_once() {
    let mut e = setup();
    let mallory = Keypair::new();
    e.svm.airdrop(&mallory.pubkey(), SOL).unwrap();
    let admin = e.admin.pubkey();
    assert_error(
        initialize(&mut e, &mallory, admin),
        VaultError::NotUpgradeAuthority,
    );

    let authority = e.authority.insecure_clone();
    assert_error(
        initialize(&mut e, &authority, authority.pubkey()),
        VaultError::DeployerHoldsRole,
    );
    initialize(&mut e, &authority, admin).unwrap();
    assert_eq!(config(&e).admin, admin);
    assert!(
        initialize(&mut e, &authority, admin).is_err(),
        "second initialize must fail"
    );
}

#[test]
fn credit_then_withdraw_once_and_rent_stays() {
    let mut e = ready();
    let op = e.operator.insecure_clone();
    let alice = Keypair::new();
    e.svm.airdrop(&alice.pubkey(), SOL).unwrap();
    credit(&mut e, &op, &alice.pubkey(), 2 * SOL).unwrap();
    credit(&mut e, &op, &alice.pubkey(), SOL).unwrap();

    let sink = Keypair::new().pubkey();
    let pda = payout_pda(&alice.pubkey());
    withdraw(&mut e, &alice, pda, sink).unwrap();
    assert_eq!(e.svm.get_balance(&sink).unwrap(), 3 * SOL);
    let account = e.svm.get_account(&pda).unwrap();
    assert_eq!(
        account.lamports,
        e.svm.minimum_balance_for_rent_exemption(account.data.len())
    );
    assert_eq!(
        Payout::try_deserialize(&mut &account.data[..])
            .unwrap()
            .amount,
        0
    );
    assert_error(withdraw(&mut e, &alice, pda, sink), VaultError::ZeroAmount);
}

#[test]
fn cannot_withdraw_someone_elses_payout() {
    let mut e = ready();
    let op = e.operator.insecure_clone();
    let alice = Keypair::new().pubkey();
    let mallory = Keypair::new();
    e.svm.airdrop(&mallory.pubkey(), SOL).unwrap();
    credit(&mut e, &op, &alice, SOL).unwrap();
    let result = withdraw(&mut e, &mallory, payout_pda(&alice), mallory.pubkey());
    // ConstraintSeeds = 2006
    assert!(result.unwrap_err().contains("Custom(2006)"));
    assert!(e.svm.get_balance(&payout_pda(&alice)).unwrap() > SOL);
}

#[test]
fn roles_are_enforced() {
    let mut e = ready();
    let alice = Keypair::new().pubkey();
    let mallory = Keypair::new();
    e.svm.airdrop(&mallory.pubkey(), 10 * SOL).unwrap();
    assert_error(
        credit(&mut e, &mallory, &alice, 1),
        VaultError::Unauthorized,
    );

    let pause = ix(
        instruction::Pause {},
        accounts::PauserOnly {
            config: config_pda(),
            pauser: mallory.pubkey(),
        },
    );
    assert_error(send(&mut e.svm, pause, &mallory), VaultError::Unauthorized);
    let pauser = e.pauser.insecure_clone();
    let unpause = ix(
        instruction::Unpause {},
        accounts::AdminOnly {
            config: config_pda(),
            admin: pauser.pubkey(),
        },
    );
    assert_error(send(&mut e.svm, unpause, &pauser), VaultError::Unauthorized);
}

#[test]
fn pause_stops_credit_but_not_withdraw() {
    let mut e = ready();
    let (op, pauser, admin) = (
        e.operator.insecure_clone(),
        e.pauser.insecure_clone(),
        e.admin.insecure_clone(),
    );
    let alice = Keypair::new();
    e.svm.airdrop(&alice.pubkey(), SOL).unwrap();
    credit(&mut e, &op, &alice.pubkey(), SOL).unwrap();
    let pause = ix(
        instruction::Pause {},
        accounts::PauserOnly {
            config: config_pda(),
            pauser: pauser.pubkey(),
        },
    );
    send(&mut e.svm, pause, &pauser).unwrap();
    assert_error(
        credit(&mut e, &op, &alice.pubkey(), 1),
        VaultError::ProgramPaused,
    );
    withdraw(&mut e, &alice, payout_pda(&alice.pubkey()), alice.pubkey()).unwrap();
    let unpause = ix(
        instruction::Unpause {},
        accounts::AdminOnly {
            config: config_pda(),
            admin: admin.pubkey(),
        },
    );
    send(&mut e.svm, unpause, &admin).unwrap();
    credit(&mut e, &op, &alice.pubkey(), 1).unwrap();
}

#[test]
fn zero_and_overflow_are_rejected() {
    let mut e = ready();
    let op = e.operator.insecure_clone();
    let alice = Keypair::new().pubkey();
    assert_error(credit(&mut e, &op, &alice, 0), VaultError::ZeroAmount);
    credit(&mut e, &op, &alice, 1).unwrap();
    assert_error(credit(&mut e, &op, &alice, u64::MAX), VaultError::Overflow);
}

#[test]
fn admin_transfer_needs_acceptance() {
    let mut e = ready();
    let admin = e.admin.insecure_clone();
    let next = Keypair::new();
    let mallory = Keypair::new();
    for k in [&next, &mallory] {
        e.svm.airdrop(&k.pubkey(), SOL).unwrap();
    }
    let propose = ix(
        instruction::ProposeAdmin {
            new_admin: Some(next.pubkey()),
        },
        accounts::AdminOnly {
            config: config_pda(),
            admin: admin.pubkey(),
        },
    );
    send(&mut e.svm, propose, &admin).unwrap();
    assert_eq!(config(&e).admin, admin.pubkey());
    let accept = |k: &Keypair| {
        ix(
            instruction::AcceptAdmin {},
            accounts::AcceptAdmin {
                config: config_pda(),
                new_admin: k.pubkey(),
            },
        )
    };
    assert_error(
        send(&mut e.svm, accept(&mallory), &mallory),
        VaultError::Unauthorized,
    );
    send(&mut e.svm, accept(&next), &next).unwrap();
    assert_eq!(config(&e).admin, next.pubkey());
}
