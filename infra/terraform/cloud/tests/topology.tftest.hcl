# All runs use a mock provider. No credentials, OpenStack endpoints or cloud state.
mock_provider "openstack" {}

variables {
  image_id            = "00000000-0000-0000-0000-000000000001"
  external_network_id = "00000000-0000-0000-0000-000000000002"
  ssh_public_key      = "ssh-ed25519 AAAATESTONLY"
  topology = {
    server_flavor_id = "mock-server"
    agent_flavor_id  = "mock-agent"
    root_gib         = 12
    registry_gib     = 20
    data_gib         = 24
  }
  dns_nameservers = ["192.0.2.53"]
  access = {
    ssh    = "192.0.2.10/32"
    demo   = "198.51.100.10/32"
    runner = "10.80.0.10/32"
  }
}

run "minimum" {
  command = plan
  assert {
    condition = (
      length(openstack_compute_instance_v2.node) == 2 &&
      length(openstack_compute_volume_attach_v2.persistent) == 2 &&
      length(openstack_networking_floatingip_v2.node) == 0 &&
      length(output.api_targets) == 1
    )
    error_message = "The course deployment should have two private nodes and two independent data volumes."
  }
  assert {
    condition = (
      output.runner_endpoints.registry == "10.71.0.10:5000" &&
      output.ansible_inventory.all.children.k3s_agents.hosts["pianoforma-agent01"].node_ip == "10.71.0.30" &&
      alltrue([for r in openstack_networking_secgroup_rule_v2.inbound : contains([22, 443, 5000, 6443], r.port_range_min)])
    )
    error_message = "Inventory or ingress rules drifted."
  }
}

run "multi_server" {
  command = plan
  variables {
    topology = {
      servers            = 3
      agents             = 2
      availability_zones = ["mock-a", "mock-b", "mock-c"]
      server_flavor_id   = "mock-s"
      agent_flavor_id    = "mock-a"
      root_gib           = 12
      registry_gib       = 20
      data_gib           = 24
    }
    api_balancer = { host = "cluster.test", cidr = "10.80.0.12/32" }
  }
  assert {
    condition = (
      length(openstack_compute_instance_v2.node) == 5 &&
      output.runner_endpoints.api == "https://cluster.test:6443" &&
      length(distinct([for k, n in local.servers : n.zone])) == 3 &&
      openstack_networking_secgroup_rule_v2.peers["etcd_peer"].port_range_min == 2380
    )
    error_message = "HA nodes, private API or etcd isolation changed."
  }
}

run "reject_even_quorum" {
  command = plan
  variables {
    topology = {
      servers          = 2
      server_flavor_id = "mock-s"
      agent_flavor_id  = "mock-a"
      root_gib         = 12
      registry_gib     = 20
      data_gib         = 24
    }
    api_balancer = { host = "cluster.test", cidr = "10.80.0.12/32" }
  }
  expect_failures = [var.topology]
}

run "reject_public_access" {
  command = plan
  variables {
    access = { ssh = "0.0.0.0/0", demo = "0.0.0.0/0", runner = "198.51.100.5/32" }
  }
  expect_failures = [var.access]
}
