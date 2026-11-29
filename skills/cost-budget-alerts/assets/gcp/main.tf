# Cloud Billing budget. An alerts-only budget does not cap spending, and usage reaches billing with a delay.
terraform {
  required_version = ">= 1.10.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 7.0, < 8.0"
    }
  }
}

variable "billing_account" {
  type        = string
  description = "Billing account ID."
}

variable "project" {
  type        = string
  description = "Project ID that holds the notification channels."
}

variable "project_numbers" {
  type        = list(string)
  description = "Project numbers the budget covers."
}

variable "currency" {
  type        = string
  description = "Currency of the billing account."
  default     = "USD"
}

resource "google_monitoring_notification_channel" "email" {
  for_each = toset(var.emails)

  project      = var.project
  display_name = "budget ${each.value}"
  type         = "email"
  labels       = { email_address = each.value }
}

resource "google_billing_budget" "this" {
  billing_account = var.billing_account
  display_name    = var.name

  budget_filter {
    projects = [for n in var.project_numbers : "projects/${n}"]
  }

  amount {
    specified_amount {
      currency_code = var.currency
      units         = tostring(floor(var.monthly_limit))
    }
  }

  dynamic "threshold_rules" {
    for_each = toset([for t in var.actual_thresholds : tostring(t)])
    content {
      threshold_percent = tonumber(threshold_rules.value) / 100
      spend_basis       = "CURRENT_SPEND"
    }
  }

  threshold_rules {
    threshold_percent = var.forecast_threshold / 100
    spend_basis       = "FORECASTED_SPEND"
  }

  all_updates_rule {
    monitoring_notification_channels = [for c in google_monitoring_notification_channel.email : c.id]
  }
}
