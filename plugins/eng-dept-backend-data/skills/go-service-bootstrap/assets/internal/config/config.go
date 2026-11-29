// Package config reads the environment once, at startup.
package config

import (
	"fmt"
	"log/slog"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

// Config holds every setting the service uses.
type Config struct {
	AppEnv, Host, ServiceName          string
	Port                               int
	CORSOrigins                        []string
	AuthIssuer, AuthAudience, AuthJWKS string
	LogLevel                           slog.Level
	MaxBodyBytes                       int64
}

// Load reports every bad variable by name and never prints a value.
func Load(getenv func(string) string) (Config, error) {
	var bad []string
	or := func(name, fallback string) string {
		if v := getenv(name); v != "" {
			return v
		}
		return fallback
	}
	required := func(name string) string {
		v := getenv(name)
		if v == "" {
			bad = append(bad, name)
		}
		return v
	}
	number := func(name, fallback string, maximum int64) int64 {
		n, err := strconv.ParseInt(or(name, fallback), 10, 64)
		if err != nil || n < 0 || n > maximum {
			bad = append(bad, name)
		}
		return n
	}
	cfg := Config{
		AppEnv:       required("APP_ENV"),
		Host:         or("HOST", "127.0.0.1"),
		ServiceName:  required("OTEL_SERVICE_NAME"),
		Port:         int(number("PORT", "8080", 65535)),
		AuthIssuer:   required("AUTH_ISSUER"),
		AuthAudience: required("AUTH_AUDIENCE"),
		AuthJWKS:     required("AUTH_JWKS_URL"),
		MaxBodyBytes: number("MAX_BODY_BYTES", "1048576", 1<<30),
	}
	if cfg.AppEnv != "" && !slices.Contains([]string{"local", "test", "staging", "production"}, cfg.AppEnv) {
		bad = append(bad, "APP_ENV")
	}
	if cfg.LogLevel.UnmarshalText([]byte(or("LOG_LEVEL", "info"))) != nil {
		bad = append(bad, "LOG_LEVEL")
	}
	for item := range strings.SplitSeq(getenv("CORS_ALLOWED_ORIGINS"), ",") {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		if u, err := url.Parse(item); err != nil || u.Host == "" || u.Path != "" {
			bad = append(bad, "CORS_ALLOWED_ORIGINS")
		}
		cfg.CORSOrigins = append(cfg.CORSOrigins, item)
	}
	if len(bad) > 0 {
		return Config{}, fmt.Errorf("invalid environment: %s", strings.Join(bad, ", "))
	}
	return cfg, nil
}
