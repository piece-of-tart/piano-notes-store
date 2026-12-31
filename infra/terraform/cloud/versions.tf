terraform {
  required_version = ">= 1.12.2, < 2.0.0"

  required_providers {
    openstack = {
      source  = "terraform-provider-openstack/openstack"
      version = "3.6.0"
    }
  }
}

# Authentication is supplied by the operator's OpenStack CLI environment.
provider "openstack" {}
