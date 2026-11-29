include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${dirname(find_in_parent_folders("root.hcl"))}/../terraform/modules/example"
}

# A unit that reads another unit's outputs. Mocks are for init and validate only: a plan made from mock
# values can be saved and applied, and would write those mock values to real infrastructure.
# dependency "network" {
#   config_path = "../network"
#   mock_outputs = { network_id = "mock" }
#   mock_outputs_allowed_terraform_commands = ["init", "validate"]
# }

inputs = {
  name = "example"
}
