# Run with: tofu test   (no account is contacted)
mock_provider "digitalocean" {}

variables {
  name   = "edge"
  target = "edge"
}

run "valid" {
  command = plan
  variables {
    ssh_source_cidrs = ["203.0.113.7/32"]
  }
}

run "empty_list_refused" {
  command = plan
  variables {
    ssh_source_cidrs = []
  }
  expect_failures = [var.ssh_source_cidrs]
}

run "public_ssh_needs_opt_in" {
  command = plan
  variables {
    ssh_source_cidrs = ["0.0.0.0/0"]
  }
  expect_failures = [var.ssh_source_cidrs]
}
