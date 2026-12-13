locals {
  servers = { for i in range(var.topology.servers) : format("%s-server%02d", var.name, i + 1) => {
    role            = "server"
    address         = cidrhost(var.node_subnet, 10 + i)
    flavor          = var.topology.server_flavor_id
    zone            = try(element(var.topology.availability_zones, i), null)
    security_groups = i == 0 ? ["nodes", "servers", "registry"] : ["nodes", "servers"]
  } }
  agents = { for i in range(var.topology.agents) : format("%s-agent%02d", var.name, i + 1) => {
    role            = "agent"
    address         = cidrhost(var.node_subnet, 30 + i)
    flavor          = var.topology.agent_flavor_id
    zone            = try(element(var.topology.availability_zones, i), null)
    security_groups = ["nodes"]
  } }
  nodes   = merge(local.servers, local.agents)
  primary = "${var.name}-server01"
  data    = "${var.name}-agent01"
  drives = {
    (local.primary) = { name = "registry", size = var.topology.registry_gib }
    (local.data)    = { name = "local-path", size = var.topology.data_gib }
  }
}

resource "openstack_compute_keypair_v2" "operator" {
  name       = "${var.name}-operator"
  public_key = trimspace(var.ssh_public_key)
}

resource "openstack_compute_instance_v2" "node" {
  for_each          = local.nodes
  name              = each.key
  flavor_id         = each.value.flavor
  availability_zone = each.value.zone
  key_pair          = openstack_compute_keypair_v2.operator.name

  block_device {
    uuid                  = var.image_id
    source_type           = "image"
    destination_type      = "volume"
    volume_size           = var.topology.root_gib
    boot_index            = 0
    delete_on_termination = true
  }
  network {
    port = openstack_networking_port_v2.node[each.key].id
  }
  depends_on = [openstack_networking_router_interface_v2.nodes]
}

# PVCs and Registry survive replacing a VM. Destruction requires an explicit
# decision after a backup. Verify Cinder/Nova AZ alignment before provisioning.
resource "openstack_blockstorage_volume_v3" "persistent" {
  for_each          = local.drives
  name              = "${var.name}-${each.value.name}"
  size              = each.value.size
  availability_zone = local.nodes[each.key].zone
  lifecycle {
    prevent_destroy = true
  }
}

resource "openstack_compute_volume_attach_v2" "persistent" {
  for_each    = local.drives
  instance_id = openstack_compute_instance_v2.node[each.key].id
  volume_id   = openstack_blockstorage_volume_v3.persistent[each.key].id
}
