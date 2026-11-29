variable "name" {
  type        = string
  description = "Firewall name."
}

variable "target" {
  type        = string
  description = "Hetzner: label selector such as role=edge. DigitalOcean: an existing tag such as edge."
}

variable "ssh_ports" {
  type        = set(number)
  description = "SSH ports. During a port change list the old and the new one."
  default     = [22]

  validation {
    condition     = length(var.ssh_ports) > 0
    error_message = "An empty set closes SSH for everyone."
  }
}

variable "ssh_source_cidrs" {
  type        = list(string)
  description = "Networks that may use SSH. Check your own current address is inside before applying."

  validation {
    condition     = length(var.ssh_source_cidrs) > 0
    error_message = "An empty list closes SSH for everyone."
  }

  validation {
    condition     = var.allow_public_ssh || !anytrue([for c in var.ssh_source_cidrs : endswith(c, "/0")])
    error_message = "SSH from everywhere needs allow_public_ssh = true."
  }

  validation {
    condition     = alltrue([for c in var.ssh_source_cidrs : can(cidrhost(c, 0))])
    error_message = "Use CIDR notation, for example 203.0.113.7/32."
  }
}

variable "allow_public_ssh" {
  type        = bool
  description = "Allow SSH from any address (key-only login is then the only barrier). Use when the operator has no fixed address."
  default     = false
}

variable "web_source_cidrs" {
  type        = list(string)
  description = "Networks that may reach 80/443. Restrict to the CDN's ranges when one is in front."
  default     = ["0.0.0.0/0", "::/0"]
}
