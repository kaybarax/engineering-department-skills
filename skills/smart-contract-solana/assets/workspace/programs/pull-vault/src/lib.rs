//! Reference program: pull payments, role separation, pause, two-step admin transfer.
//!
//! - `initialize` can only be called by the program's upgrade authority, so nobody can front-run it.
//! - Roles are passed in. The deployer keeps none.
//! - Pausing stops new credits only. Withdrawals stay open.
use anchor_lang::{prelude::*, system_program};

// Placeholder. `anchor keys sync` replaces it with your program key before the first deploy.
declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod pull_vault {
    use super::*;

    pub fn initialize(
        ctx: Context<Initialize>,
        admin: Pubkey,
        pauser: Pubkey,
        operator: Pubkey,
    ) -> Result<()> {
        for key in [&admin, &pauser, &operator] {
            require_keys_neq!(*key, Pubkey::default(), VaultError::InvalidRole);
            require_keys_neq!(
                *key,
                ctx.accounts.authority.key(),
                VaultError::DeployerHoldsRole
            );
        }
        ctx.accounts.config.set_inner(Config {
            admin,
            pending_admin: None,
            pauser,
            operator,
            paused: false,
            bump: ctx.bumps.config,
        });
        Ok(())
    }

    pub fn credit(ctx: Context<Credit>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);
        let recipient = ctx.accounts.recipient.key();
        let payout = &mut ctx.accounts.payout;
        payout.recipient = recipient;
        payout.bump = ctx.bumps.payout;
        payout.amount = payout
            .amount
            .checked_add(amount)
            .ok_or(VaultError::Overflow)?;
        let new_balance = payout.amount;

        // Interaction last.
        system_program::transfer(
            CpiContext::new(
                system_program::ID,
                system_program::Transfer {
                    from: ctx.accounts.operator.to_account_info(),
                    to: ctx.accounts.payout.to_account_info(),
                },
            ),
            amount,
        )?;
        emit!(Credited {
            recipient,
            amount,
            new_balance
        });
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>) -> Result<()> {
        let payout = &mut ctx.accounts.payout;
        let amount = payout.amount;
        require!(amount > 0, VaultError::ZeroAmount);
        payout.amount = 0;

        // The rent-exempt minimum stays behind, so only credited lamports can leave.
        ctx.accounts.payout.sub_lamports(amount)?;
        ctx.accounts.destination.add_lamports(amount)?;
        emit!(Withdrawn {
            recipient: ctx.accounts.recipient.key(),
            destination: ctx.accounts.destination.key(),
            amount,
        });
        Ok(())
    }

    pub fn pause(ctx: Context<PauserOnly>) -> Result<()> {
        ctx.accounts.config.paused = true;
        emit!(PausedSet { paused: true });
        Ok(())
    }

    /// Unpausing is the admin's decision, not the pauser's.
    pub fn unpause(ctx: Context<AdminOnly>) -> Result<()> {
        ctx.accounts.config.paused = false;
        emit!(PausedSet { paused: false });
        Ok(())
    }

    pub fn propose_admin(ctx: Context<AdminOnly>, new_admin: Option<Pubkey>) -> Result<()> {
        ctx.accounts.config.pending_admin = new_admin;
        Ok(())
    }

    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        let old_admin = config.admin;
        config.admin = ctx.accounts.new_admin.key();
        config.pending_admin = None;
        emit!(AdminChanged {
            old_admin,
            new_admin: config.admin
        });
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub pending_admin: Option<Pubkey>,
    pub pauser: Pubkey,
    pub operator: Pubkey,
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Payout {
    pub recipient: Pubkey,
    pub amount: u64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ VaultError::NotUpgradeAuthority)]
    pub program: Program<'info, crate::program::PullVault>,
    #[account(constraint = program_data.upgrade_authority_address == Some(authority.key()) @ VaultError::NotUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Credit<'info> {
    #[account(
        seeds = [b"config"],
        bump = config.bump,
        has_one = operator @ VaultError::Unauthorized,
        constraint = !config.paused @ VaultError::ProgramPaused,
    )]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub operator: Signer<'info>,
    /// CHECK: only its key is used, as a PDA seed and as the owner of the payout.
    pub recipient: UncheckedAccount<'info>,
    // init_if_needed is safe here: every field is overwritten or added to, and the seeds bind the recipient.
    #[account(
        init_if_needed,
        payer = operator,
        space = 8 + Payout::INIT_SPACE,
        seeds = [b"payout", recipient.key().as_ref()],
        bump,
    )]
    pub payout: Account<'info, Payout>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub recipient: Signer<'info>,
    #[account(
        mut,
        seeds = [b"payout", recipient.key().as_ref()],
        bump = payout.bump,
        has_one = recipient @ VaultError::Unauthorized,
    )]
    pub payout: Account<'info, Payout>,
    /// CHECK: chosen by the recipient, who signs. Only receives lamports.
    #[account(mut, constraint = destination.key() != payout.key() @ VaultError::InvalidDestination)]
    pub destination: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct PauserOnly<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = pauser @ VaultError::Unauthorized)]
    pub config: Account<'info, Config>,
    pub pauser: Signer<'info>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin @ VaultError::Unauthorized)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    #[account(
        mut,
        seeds = [b"config"],
        bump = config.bump,
        constraint = config.pending_admin == Some(new_admin.key()) @ VaultError::Unauthorized,
    )]
    pub config: Account<'info, Config>,
    pub new_admin: Signer<'info>,
}

#[event]
pub struct Credited {
    pub recipient: Pubkey,
    pub amount: u64,
    pub new_balance: u64,
}

#[event]
pub struct Withdrawn {
    pub recipient: Pubkey,
    pub destination: Pubkey,
    pub amount: u64,
}

#[event]
pub struct PausedSet {
    pub paused: bool,
}

#[event]
pub struct AdminChanged {
    pub old_admin: Pubkey,
    pub new_admin: Pubkey,
}

#[error_code]
pub enum VaultError {
    #[msg("Signer does not hold the required role")]
    Unauthorized,
    #[msg("Only the program upgrade authority can initialize")]
    NotUpgradeAuthority,
    #[msg("Role must be a real key")]
    InvalidRole,
    #[msg("The deployer must not hold a role")]
    DeployerHoldsRole,
    #[msg("Program is paused")]
    ProgramPaused,
    #[msg("Amount is zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Invalid destination")]
    InvalidDestination,
}
