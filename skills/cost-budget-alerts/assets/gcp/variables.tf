variable "name" {
  type        = string
  description = "Budget name."
}

variable "monthly_limit" {
  type        = number
  description = "Monthly amount, agreed with the user. Alerts only: it does not stop spending."

  validation {
    condition     = var.monthly_limit > 0
    error_message = "monthly_limit must be above zero."
  }
}

variable "emails" {
  type        = list(string)
  description = "People who act on the alert."

  validation {
    condition     = length(var.emails) >= 1
    error_message = "At least one recipient is required."
  }
}

variable "actual_thresholds" {
  type        = list(number)
  description = "Percent of the limit, actual spend."
  default     = [50, 80, 100]
}

variable "forecast_threshold" {
  type        = number
  description = "Percent of the limit, forecast spend."
  default     = 100
}
