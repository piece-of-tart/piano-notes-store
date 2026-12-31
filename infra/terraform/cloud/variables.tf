variable "name" {
  description = "Unique prefix in a dedicated OpenStack project."
  type        = string
  default     = "pianoforma"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{0,30}[a-z0-9]$", var.name))
    error_message = "Use a two to 32 character DNS label."
  }
}

variable "image_id" {
  description = "Operator-approved Ubuntu 24.04 amd64 image UUID with cloud-init and an ubuntu account."
  type        = string
  validation {
    condition     = can(regex("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", var.image_id))
    error_message = "Pin an image by UUID."
  }
}

variable "external_network_id" {
  description = "Existing Neutron external network UUID for outbound access through the router."
  type        = string
}

variable "floating_ip_pool" {
  description = "Name of the same external network, only if individual public addresses were approved. Leave null for VPN/private routing."
  type        = string
  default     = null
}

variable "ssh_public_key" {
  description = "Public SSH key only. Never provide the private key to Terraform."
  type        = string
  validation {
    condition     = can(regex("^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp[0-9]+) [A-Za-z0-9+/]+=*( [^\\r\\n]*)?$", trimspace(var.ssh_public_key)))
    error_message = "Supply a single OpenSSH public key."
  }
}

variable "topology" {
  description = "Explicit flavors and sizes, no paid resources are selected implicitly. Use distinct availability zones where available."
  type = object({
    servers            = optional(number, 1)
    agents             = optional(number, 1)
    server_flavor_id   = string
    agent_flavor_id    = string
    root_gib           = number
    registry_gib       = number
    data_gib           = number
    availability_zones = optional(list(string), [])
  })
  validation {
    condition = contains([1, 3, 5], var.topology.servers) && var.topology.agents >= 1 && var.topology.agents <= 100 && alltrue([
      for n in [var.topology.agents, var.topology.root_gib, var.topology.registry_gib, var.topology.data_gib] : n == floor(n) && n > 0
    ]) && alltrue([for f in [var.topology.agent_flavor_id, var.topology.server_flavor_id] : trimspace(f) != ""])
    error_message = "Choose 1, 3 or 5 servers, 1..100 agents, two flavors and positive whole disk sizes in GiB."
  }
}

variable "node_subnet" {
  description = "Non-overlapping private /24, distinct from K3s pods and Services."
  type        = string
  default     = "10.71.0.0/24"
  validation {
    condition     = can(cidrnetmask(var.node_subnet)) && can(regex("^(10\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|192\\.168\\.).*\\.0/24$", var.node_subnet)) && !can(regex("^10\\.4[23]\\.", var.node_subnet))
    error_message = "Choose an RFC1918 /24 outside 10.42.0.0/16 and 10.43.0.0/16."
  }
}

variable "access" {
  description = "IPv4 CIDRs observed by Neutron. SSH, HTTPS demo access and private CI traffic use separate rules."
  type = object({
    ssh    = string
    demo   = string
    runner = string
  })
  validation {
    condition = alltrue([for cidr in values(var.access) :
      can(cidrnetmask(cidr)) && can(regex("/(2[4-9]|3[0-2])$", cidr))
    ]) && can(regex("^(10\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|192\\.168\\.)", var.access.runner))
    error_message = "Use /24..32 for SSH, demo and runner access. The runner must use a private address."
  }
}

variable "api_balancer" {
  description = "Pre-existing private TCP/6443 passthrough endpoint and its source CIDR. Required for multiple servers."
  type = object({
    host = string
    cidr = string
  })
  default = null
  validation {
    condition = var.api_balancer == null ? var.topology.servers == 1 : (
      can(regex("^[a-zA-Z0-9.-]+$", var.api_balancer.host)) &&
      can(cidrnetmask(var.api_balancer.cidr)) &&
      can(regex("^(10\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|192\\.168\\.).*/(2[4-9]|3[0-2])$", var.api_balancer.cidr))
    )
    error_message = "Multi-server deployments require a stable private API endpoint and restricted source CIDR."
  }
}

variable "dns_nameservers" {
  description = "Resolver addresses reachable from the new subnet, including any private Git or load balancer names."
  type        = list(string)
  validation {
    condition     = length(var.dns_nameservers) > 0 && alltrue([for ip in var.dns_nameservers : can(cidrnetmask("${ip}/32"))])
    error_message = "Supply at least one IPv4 resolver."
  }
}
