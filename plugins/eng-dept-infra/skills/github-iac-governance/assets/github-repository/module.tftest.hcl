# Run with: tofu test   (no GitHub account is contacted)
mock_provider "github" {}

run "defaults_are_safe" {
  command = plan
  variables {
    name                         = "svc"
    write_collaborators          = 1
    environments                 = { staging = {}, production = { reviewer_user_ids = [1] } }
    enable_environment_reviewers = true
    required_checks              = ["verify"]
  }
  assert {
    condition     = github_repository_ruleset.default_branch.enforcement == "disabled"
    error_message = "ruleset must start disabled"
  }
  assert {
    condition     = length(github_repository_environment_deployment_policy.this) == 2
    error_message = "each environment needs a branch policy"
  }
}

run "single_maintainer_lockout_is_refused" {
  command = plan
  variables {
    name                = "svc"
    write_collaborators = 1
    required_approvals  = 1
    ruleset_enforcement = "active"
  }
  expect_failures = [github_repository.this]
}

run "self_review_lockout_is_refused" {
  command = plan
  variables {
    name                         = "svc"
    write_collaborators          = 2
    enable_environment_reviewers = true
    environments                 = { production = { self_review = false, reviewer_user_ids = [1] } }
  }
  expect_failures = [github_repository_environment.this]
}

run "production_without_reviewers_is_refused" {
  command = plan
  variables {
    name                = "svc"
    write_collaborators = 2
    environments        = { production = {} }
  }
  expect_failures = [github_repository_environment.this]
}

run "code_owner_review_needs_a_second_maintainer" {
  command = plan
  variables {
    name                      = "svc"
    write_collaborators       = 1
    require_code_owner_review = true
  }
  expect_failures = [github_repository.this]
}

run "checks_are_bound_to_github_actions" {
  command = plan
  variables {
    name                      = "svc"
    write_collaborators       = 2
    required_approvals        = 1
    require_code_owner_review = true
    required_checks           = ["verify"]
  }
  assert {
    condition     = one(github_repository_ruleset.default_branch.rules[0].required_status_checks[0].required_check).integration_id == 15368
    error_message = "a required check must name the app that reports it"
  }
  assert {
    condition     = github_repository_ruleset.default_branch.rules[0].pull_request[0].require_code_owner_review
    error_message = "code owner review must be on"
  }
}
