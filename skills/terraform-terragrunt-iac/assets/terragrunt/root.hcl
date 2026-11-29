# Copy to infra/terragrunt/root.hcl. State: S3 or an S3-compatible store with native lock files (no DynamoDB).
locals {
  env      = read_terragrunt_config(find_in_parent_folders("env.hcl")).locals
  project  = get_env("TF_VAR_project")
  endpoint = get_env("TG_STATE_ENDPOINT", "") # blank = AWS S3
}

remote_state {
  backend = "s3"
  generate = {
    path      = "backend.tf"
    if_exists = "overwrite_terragrunt"
  }
  config = merge(
    {
      bucket = get_env("TG_STATE_BUCKET")
      key    = "${local.project}/${path_relative_to_include()}/terraform.tfstate"
      region = get_env("TG_STATE_REGION", "us-east-1")
      # Some S3-compatible stores reject the SSE header; they must then encrypt at rest by themselves.
      encrypt      = get_env("TG_STATE_SSE", "true") == "true"
      use_lockfile = true
    },
    {
      for key, value in {
        endpoints                   = { s3 = local.endpoint }
        use_path_style              = true
        skip_credentials_validation = true
        skip_region_validation      = true
        skip_requesting_account_id  = true
        skip_metadata_api_check     = true
      } : key => value if local.endpoint != ""
    }
  )
}

terraform {
  extra_arguments "lock_timeout" {
    commands  = get_terraform_commands_that_need_locking()
    arguments = ["-lock-timeout=5m"]
  }
}

inputs = {
  project     = local.project
  environment = local.env.environment
  labels = {
    app         = local.project
    environment = local.env.environment
    managed_by  = "terraform"
  }
}
