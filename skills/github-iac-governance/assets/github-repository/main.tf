resource "github_repository" "this" {
  name        = var.name
  description = var.description
  visibility  = var.visibility

  has_issues             = true
  allow_squash_merge     = true
  allow_merge_commit     = false
  allow_rebase_merge     = false
  delete_branch_on_merge = true
  archive_on_destroy     = true

  lifecycle {
    prevent_destroy = true

    precondition {
      condition     = !(var.ruleset_enforcement == "active" && var.required_approvals > 0 && var.write_collaborators < 2)
      error_message = "Lockout: one maintainer cannot approve their own pull request. Set required_approvals = 0 or add a second maintainer."
    }

    precondition {
      condition     = !var.require_code_owner_review || (var.required_approvals > 0 && var.write_collaborators > 1)
      error_message = "require_code_owner_review needs required_approvals of at least 1 and a second maintainer: an owner cannot approve their own change."
    }
  }
}

resource "github_repository_vulnerability_alerts" "this" {
  repository = github_repository.this.name
  enabled    = true
}

# Read-only default token; a workflow asks for more where it needs it.
resource "github_workflow_repository_permissions" "this" {
  repository                       = github_repository.this.name
  default_workflow_permissions     = "read"
  can_approve_pull_request_reviews = false
}

resource "github_repository_ruleset" "default_branch" {
  name        = "default-branch"
  repository  = github_repository.this.name
  target      = "branch"
  enforcement = var.ruleset_enforcement

  conditions {
    ref_name {
      include = ["~DEFAULT_BRANCH"]
      exclude = []
    }
  }

  dynamic "bypass_actors" {
    for_each = var.admin_bypass ? [1] : []
    content {
      actor_type  = "RepositoryRole"
      actor_id    = 5 # admin
      bypass_mode = "pull_request"
    }
  }

  rules {
    deletion         = true
    non_fast_forward = true

    pull_request {
      required_approving_review_count   = var.required_approvals
      dismiss_stale_reviews_on_push     = true
      require_code_owner_review         = var.require_code_owner_review
      require_last_push_approval        = var.required_approvals > 0
      required_review_thread_resolution = true
    }

    dynamic "required_status_checks" {
      for_each = length(var.required_checks) > 0 ? [1] : []
      content {
        strict_required_status_checks_policy = true

        dynamic "required_check" {
          for_each = var.required_checks
          content {
            context = required_check.value
            # Only this app may report the check. Without it, anyone who can create a status could turn it green.
            integration_id = var.required_checks_app_id
          }
        }
      }
    }
  }
}

resource "github_repository_environment" "this" {
  for_each = var.environments

  repository          = github_repository.this.name
  environment         = each.key
  prevent_self_review = !each.value.self_review

  # Not protected_branches: that looks at classic branch protection, which a ruleset does not create.
  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true
  }

  dynamic "reviewers" {
    for_each = var.enable_environment_reviewers && length(concat(each.value.reviewer_user_ids, each.value.reviewer_team_ids)) > 0 ? [1] : []
    content {
      users = each.value.reviewer_user_ids
      teams = each.value.reviewer_team_ids
    }
  }

  lifecycle {
    precondition {
      condition     = !can(regex("(?i)prod|release", each.key)) || (var.enable_environment_reviewers && length(concat(each.value.reviewer_user_ids, each.value.reviewer_team_ids)) > 0) || var.accept_unreviewed_production
      error_message = "Production and release environments need required reviewers (public repository, or GitHub Enterprise). release-gate.sh refuses to deploy without them; accept_unreviewed_production only lets the settings be managed."
    }

    precondition {
      condition     = each.value.self_review || length(each.value.reviewer_team_ids) > 0 || length(each.value.reviewer_user_ids) > 1
      error_message = "Lockout: with self review off, an environment needs a second reviewer."
    }
  }
}

locals {
  branch_policies = merge([
    for env, cfg in var.environments : { for branch in cfg.branches : "${env}/${branch}" => { env = env, branch = branch } }
  ]...)
  env_variables = merge([
    for env, cfg in var.environments : { for key, value in cfg.variables : "${env}/${key}" => { env = env, key = key, value = value } }
  ]...)
}

resource "github_repository_environment_deployment_policy" "this" {
  for_each = local.branch_policies

  repository     = github_repository.this.name
  environment    = github_repository_environment.this[each.value.env].environment
  branch_pattern = each.value.branch
}

resource "github_actions_environment_variable" "this" {
  for_each = local.env_variables

  repository    = github_repository.this.name
  environment   = github_repository_environment.this[each.value.env].environment
  variable_name = each.value.key
  value         = each.value.value
}
