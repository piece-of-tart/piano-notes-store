locals {
  hosts = { for name, node in local.nodes : name => merge({
    ansible_host = var.floating_ip_pool == null ? node.address : openstack_networking_floatingip_v2.node[name].address
    node_ip      = node.address
    }, contains(keys(local.drives), name) ? {
    volume_id = openstack_blockstorage_volume_v3.persistent[name].id
  } : {}) }
  api_host = var.api_balancer == null ? local.nodes[local.primary].address : var.api_balancer.host
  registry = "${local.nodes[local.primary].address}:5000"
}

output "ansible_inventory" {
  description = "Export this output with terraform output -json ansible_inventory. No passwords, tokens or SSH private keys."
  value = {
    all = {
      vars = {
        ansible_user  = "ubuntu"
        k3s_api_host  = local.api_host
        registry_host = local.registry
      }
      children = {
        k3s_servers  = { hosts = { for name, v in local.servers : name => local.hosts[name] } }
        k3s_agents   = { hosts = { for name, v in local.agents : name => local.hosts[name] } }
        registry     = { hosts = { (local.primary) = {} } }
        storage_node = { hosts = { (local.data) = {} } }
      }
    }
  }
  depends_on = [openstack_compute_volume_attach_v2.persistent]
}

output "runner_endpoints" {
  value = {
    registry = local.registry
    api      = "https://${local.api_host}:6443"
  }
}

output "api_targets" {
  description = "Private server addresses for the operator's TCP/6443 load balancer."
  value       = [for node in local.servers : node.address]
}
