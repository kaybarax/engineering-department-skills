# DigitalOcean Cloud Firewall. Same inputs and outputs as ../hetzner, so callers swap the source only.
# Outbound is also denied by default here, so it is allowed explicitly.
terraform {
  required_version = ">= 1.10.0"

  required_providers {
    digitalocean = {
      source  = "digitalocean/digitalocean"
      version = "~> 2.109"
    }
  }
}

locals {
  any = ["0.0.0.0/0", "::/0"]
}

resource "digitalocean_firewall" "this" {
  name = var.name
  tags = [var.target]

  dynamic "inbound_rule" {
    for_each = var.ssh_ports
    content {
      protocol         = "tcp"
      port_range       = tostring(inbound_rule.value)
      source_addresses = var.ssh_source_cidrs
    }
  }

  dynamic "inbound_rule" {
    for_each = { http = ["tcp", "80"], https = ["tcp", "443"], http3 = ["udp", "443"] }
    content {
      protocol         = inbound_rule.value[0]
      port_range       = inbound_rule.value[1]
      source_addresses = var.web_source_cidrs
    }
  }

  inbound_rule {
    protocol         = "icmp"
    source_addresses = local.any
  }

  dynamic "outbound_rule" {
    for_each = toset(["tcp", "udp"])
    content {
      protocol              = outbound_rule.value
      port_range            = "1-65535"
      destination_addresses = local.any
    }
  }

  outbound_rule {
    protocol              = "icmp"
    destination_addresses = local.any
  }
}

output "firewall_id" {
  description = "Provider firewall ID."
  value       = digitalocean_firewall.this.id
}
