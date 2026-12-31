terraform {
  required_version = ">= 1.5, < 2.0"
}

locals {
  build = try(filesha256("../../.local/local-vms/build.id"), "missing")
}

# QEMU is run locally. Neither resource uses a cloud provider or a TAP interface.
resource "terraform_data" "server" {
  input            = local.build
  triggers_replace = [local.build]
  provisioner "local-exec" {
    environment = { PIANO_VM_BUILD = self.input }
    command     = "python3 vm.py start server"
  }
  provisioner "local-exec" {
    when        = destroy
    environment = { PIANO_VM_BUILD = self.input }
    command     = "python3 vm.py quit server"
  }
}

resource "terraform_data" "agent" {
  input            = local.build
  depends_on       = [terraform_data.server]
  triggers_replace = [terraform_data.server.id]
  provisioner "local-exec" {
    environment = { PIANO_VM_BUILD = self.input }
    command     = "python3 vm.py start agent"
  }
  provisioner "local-exec" {
    when        = destroy
    environment = { PIANO_VM_BUILD = self.input }
    command     = "python3 vm.py quit agent"
  }
}
