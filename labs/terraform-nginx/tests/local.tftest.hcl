mock_provider "docker" {}

run "private_http" {
  command = plan
  assert {
    condition = (
      docker_container.nginx.ports[0].ip == "127.0.0.1" &&
      docker_container.nginx.ports[0].internal == 80 &&
      docker_image.nginx.keep_locally
    )
    error_message = "Keep the lab on loopback and preserve existing Docker images."
  }
}
