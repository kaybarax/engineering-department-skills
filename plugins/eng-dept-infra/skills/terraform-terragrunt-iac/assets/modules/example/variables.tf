variable "name" {
  type        = string
  description = "Resource name."

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,40}$", var.name))
    error_message = "Use 2-41 lowercase letters, digits or hyphens, starting with a letter."
  }
}

variable "project" {
  type        = string
  description = "Project name."
}

variable "environment" {
  type        = string
  description = "Environment name."

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be dev, staging or prod."
  }
}

variable "labels" {
  type        = map(string)
  description = "Labels put on every resource."
  default     = {}
}
