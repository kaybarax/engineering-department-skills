package config

import (
	"strings"
	"testing"
)

func env(over map[string]string) func(string) string {
	base := map[string]string{"APP_ENV": "test", "AUTH_ISSUER": "i", "AUTH_AUDIENCE": "a", "AUTH_JWKS_URL": "https://i/jwks", "OTEL_SERVICE_NAME": "api"}
	return func(name string) string {
		if v, ok := over[name]; ok {
			return v
		}
		return base[name]
	}
}

func TestLoad(t *testing.T) {
	cfg, err := Load(env(map[string]string{"CORS_ALLOWED_ORIGINS": "https://a.test, https://b.test"}))
	if err != nil || cfg.Port != 8080 || len(cfg.CORSOrigins) != 2 {
		t.Fatalf("%+v %v", cfg, err)
	}
	for name, value := range map[string]string{
		"APP_ENV": "secret-value", "PORT": "secret-value", "AUTH_ISSUER": "", "OTEL_SERVICE_NAME": "", "LOG_LEVEL": "secret-value", "CORS_ALLOWED_ORIGINS": "*",
	} {
		_, err := Load(env(map[string]string{name: value}))
		if err == nil || !strings.Contains(err.Error(), name) || strings.Contains(err.Error(), "secret-value") {
			t.Errorf("%s: %v", name, err)
		}
	}
}
