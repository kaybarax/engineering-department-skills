# Azure subscription budget. Alerts only.
terraform {
  required_version = ">= 1.10.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = ">= 4.0, < 5.0"
    }
  }
}

variable "subscription_id" {
  type        = string
  description = "Resource ID: /subscriptions/<guid>."
}

variable "start_date" {
  type        = string
  description = "First day of a month, for example 2026-12-01T00:00:00Z. Changing it replaces the budget."

  validation {
    condition     = can(regex("^\\d{4}-\\d{2}-01T00:00:00Z$", var.start_date))
    error_message = "start_date must be the first of a month at 00:00:00Z."
  }
}

resource "azurerm_consumption_budget_subscription" "this" {
  name            = var.name
  subscription_id = var.subscription_id
  amount          = var.monthly_limit
  time_grain      = "Monthly"

  time_period {
    start_date = var.start_date
  }

  dynamic "notification" {
    for_each = toset([for t in var.actual_thresholds : tostring(t)])
    content {
      threshold      = tonumber(notification.value)
      threshold_type = "Actual"
      operator       = "GreaterThanOrEqualTo"
      contact_emails = var.emails
    }
  }

  notification {
    threshold      = var.forecast_threshold
    threshold_type = "Forecasted"
    operator       = "GreaterThanOrEqualTo"
    contact_emails = var.emails
  }
}
