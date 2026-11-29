# Shape of a module. Replace terraform_data with provider resources.
# Stateful resources (database, volume, bucket, KMS key, DNS zone) also need lifecycle { prevent_destroy = true }
# and the provider's own deletion protection.
resource "terraform_data" "this" {
  input = {
    name   = "${var.project}-${var.environment}-${var.name}"
    labels = var.labels
  }
}
