# Hetzner Cloud firewall. Same inputs and outputs as ../digitalocean, so callers swap the source only.
# Hetzner firewalls do not filter private networks, and servers without a matching label are not covered.
terraform {
  required_version = ">= 1.10.0"

  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      version = "~> 1.70"
    }
  }
}

resource "hcloud_firewall" "this" {
  name = var.name

  dynamic "rule" {
    for_each = var.ssh_ports
    content {
      description = "ssh"
      direction   = "in"
      protocol    = "tcp"
      port        = tostring(rule.value)
      source_ips  = var.ssh_source_cidrs
    }
  }

  dynamic "rule" {
    for_each = { http = ["tcp", "80"], https = ["tcp", "443"], http3 = ["udp", "443"] }
    content {
      description = rule.key
      direction   = "in"
      protocol    = rule.value[0]
      port        = rule.value[1]
      source_ips  = var.web_source_cidrs
    }
  }

  rule {
    description = "ping"
    direction   = "in"
    protocol    = "icmp"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # No outbound rules: Hetzner then allows all outbound traffic.

  apply_to {
    label_selector = var.target
  }
}

output "firewall_id" {
  description = "Provider firewall ID."
  value       = tostring(hcloud_firewall.this.id)
}
