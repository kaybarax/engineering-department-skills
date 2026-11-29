variable "name" {
  type        = string
  description = "Repository name."
}

variable "description" {
  type        = string
  description = "Repository description."
  default     = ""
}

variable "visibility" {
  type        = string
  description = "private, internal or public."
  default     = "private"

  validation {
    condition     = contains(["private", "internal", "public"], var.visibility)
    error_message = "visibility must be private, internal or public."
  }
}

variable "write_collaborators" {
  type        = number
  description = "How many people can approve a pull request. Counted by a person; used to stop a lockout."
}

variable "required_approvals" {
  type        = number
  description = "Approving reviews per pull request. Must be 0 for a single maintainer, who cannot approve their own."
  default     = 0
}

variable "admin_bypass" {
  type        = bool
  description = "Let repository admins bypass the ruleset through a pull request. Turning it off removes the recovery path."
  default     = true
}

variable "required_checks" {
  type        = set(string)
  description = "Status check names exactly as GitHub reports them. A name that never reports blocks every merge."
  default     = []
}

variable "ruleset_enforcement" {
  type        = string
  description = "active or disabled. Start with disabled, read the plan, then switch."
  default     = "disabled"

  validation {
    condition     = contains(["active", "disabled"], var.ruleset_enforcement)
    error_message = "ruleset_enforcement must be active or disabled."
  }
}

variable "enable_environment_reviewers" {
  type        = bool
  description = "Required reviewers need a public repository, or GitHub Enterprise for a private one."
  default     = false
}

variable "environments" {
  type = map(object({
    branches          = optional(list(string), ["main"])
    reviewer_user_ids = optional(list(number), [])
    reviewer_team_ids = optional(list(number), [])
    self_review       = optional(bool, true)
    variables         = optional(map(string), {})
  }))
  description = "Deployment environments. Variables are not secret. Secret values never go through this module."
  default     = {}
}

variable "require_code_owner_review" {
  type        = bool
  description = "Changes to files in CODEOWNERS need their owner's approval. Turn on once a second maintainer exists."
  default     = false
}

variable "required_checks_app_id" {
  type        = number
  description = "GitHub App that must report the required checks. 15368 is GitHub Actions on github.com; other hosts differ."
  default     = 15368
}

variable "accept_unreviewed_production" {
  type        = bool
  description = "Manage a production or release environment on a plan without required reviewers. The release gate still refuses it."
  default     = false
}
