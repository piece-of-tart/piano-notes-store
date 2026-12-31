resource "openstack_networking_network_v2" "cluster" {
  name = var.name
}

resource "openstack_networking_subnet_v2" "nodes" {
  name            = "${var.name}-nodes"
  network_id      = openstack_networking_network_v2.cluster.id
  cidr            = var.node_subnet
  ip_version      = 4
  dns_nameservers = var.dns_nameservers
}

resource "openstack_networking_router_v2" "egress" {
  name                = "${var.name}-egress"
  external_network_id = var.external_network_id
}

resource "openstack_networking_router_interface_v2" "nodes" {
  router_id = openstack_networking_router_v2.egress.id
  subnet_id = openstack_networking_subnet_v2.nodes.id
}

resource "openstack_networking_secgroup_v2" "cluster" {
  for_each = toset(["nodes", "servers", "registry"])
  name     = "${var.name}-${each.key}"
}

locals {
  # Only the HTTPS entry point is accessible to demo users. K3s API and
  # Registry use private addresses. No NodePort, S3, Postgres or Grafana ingress.
  inbound = merge({
    ssh            = { destination = "nodes", port = 22, source = var.access.ssh }
    demo           = { destination = "nodes", port = 443, source = var.access.demo }
    runner_api     = { destination = "servers", port = 6443, source = var.access.runner }
    runner_publish = { destination = "registry", port = 5000, source = var.access.runner }
    }, var.access.demo == var.access.runner ? {} : {
    runner_smoke = { destination = "nodes", port = 443, source = var.access.runner }
    }, try(var.api_balancer.cidr, var.access.runner) == var.access.runner ? {} : {
    api_health = { destination = "servers", port = 6443, source = var.api_balancer.cidr }
  })
  peers = merge({
    vxlan    = { destination = "nodes", protocol = "udp", port = 8472, source = "nodes" }
    kubelet  = { destination = "nodes", protocol = "tcp", port = 10250, source = "nodes" }
    api      = { destination = "servers", protocol = "tcp", port = 6443, source = "nodes" }
    registry = { destination = "registry", protocol = "tcp", port = 5000, source = "nodes" }
    }, var.topology.servers > 1 ? {
    etcd_client = { destination = "servers", protocol = "tcp", port = 2379, source = "servers" }
    etcd_peer   = { destination = "servers", protocol = "tcp", port = 2380, source = "servers" }
  } : {})
}

resource "openstack_networking_secgroup_rule_v2" "inbound" {
  for_each          = local.inbound
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = each.value.port
  port_range_max    = each.value.port
  security_group_id = openstack_networking_secgroup_v2.cluster[each.value.destination].id
  remote_ip_prefix  = each.value.source
}

resource "openstack_networking_secgroup_rule_v2" "peers" {
  for_each          = local.peers
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = each.value.protocol
  port_range_min    = each.value.port
  port_range_max    = each.value.port
  security_group_id = openstack_networking_secgroup_v2.cluster[each.value.destination].id
  remote_group_id   = openstack_networking_secgroup_v2.cluster[each.value.source].id
}

resource "openstack_networking_port_v2" "node" {
  for_each   = local.nodes
  name       = each.key
  network_id = openstack_networking_network_v2.cluster.id
  security_group_ids = [
    for g in each.value.security_groups : openstack_networking_secgroup_v2.cluster[g].id
  ]
  fixed_ip {
    subnet_id  = openstack_networking_subnet_v2.nodes.id
    ip_address = each.value.address
  }
}

resource "openstack_networking_floatingip_v2" "node" {
  for_each   = var.floating_ip_pool == null ? {} : local.nodes
  pool       = var.floating_ip_pool
  port_id    = openstack_networking_port_v2.node[each.key].id
  depends_on = [openstack_networking_router_interface_v2.nodes]
}
