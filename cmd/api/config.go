package main

import (
	"fmt"
	"time"

	"piano/internal/platform"
)

type config struct {
	address, downloadKey, simulationKey string
	alertAfter                          time.Duration
}

func loadConfig(env, secret string) (config, error) {
	var c config
	c.address = platform.Env("LISTEN", "127.0.0.1:8080")
	var err error
	if c.alertAfter, err = pendingThreshold(); err != nil {
		return config{}, err
	}
	switch env {
	case "", "development", "test", "demo":
		if secret == "" {
			if env == "demo" {
				return config{}, fmt.Errorf("SIM_SECRET is required on a shared demo")
			}
			secret = "local-demo-simulator-secret"
		}
		c.simulationKey = secret
	case "production":
		if len(secret) < 32 {
			return config{}, fmt.Errorf("SIM_SECRET must be set to at least 32 bytes in production")
		}
	default:
		return config{}, fmt.Errorf("unknown APP_ENV %q", env)
	}
	c.downloadKey = secret
	return c, nil
}
