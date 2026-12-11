terraform {
  required_version = ">= 1.12.2, < 2.0.0"
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "4.7.0"
    }
  }
}

provider "docker" {
  host = "unix:///var/run/docker.sock"
}

variable "name" {
  type        = string
  default     = "pianoforma-nginx-lab"
  description = "Container name reserved for this local lab."
  validation {
    condition     = can(regex("^pianoforma-nginx-lab(-[a-z0-9]+)?$", var.name))
    error_message = "Use an isolated pianoforma-nginx-lab name."
  }
}

resource "docker_image" "nginx" {
  name         = "nginx:1.30.0-alpine@sha256:0272e4604ed93c1792f03695a033a6e8546840f86e0de20a884bb17d2c924883"
  keep_locally = true
}

resource "docker_container" "nginx" {
  name  = var.name
  image = docker_image.nginx.image_id
  ports {
    internal = 80
    ip       = "127.0.0.1"
  }
}

output "url" {
  value = "http://127.0.0.1:${docker_container.nginx.ports[0].external}/"
}
