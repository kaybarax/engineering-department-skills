package auth

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/lestrrat-go/jwx/v3/jwa"
	"github.com/lestrrat-go/jwx/v3/jwk"
	"github.com/lestrrat-go/jwx/v3/jws"
	"github.com/lestrrat-go/jwx/v3/jwt"
)

const issuer, audience = "https://issuer.test", "api"

type fixture struct {
	ed       ed25519.PrivateKey
	rsa      *rsa.PrivateKey
	url      string
	requests atomic.Int64
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func publicJWK(key any, kid string, alg jwa.SignatureAlgorithm) jwk.Key {
	k := must(jwk.Import(key))
	for name, value := range map[string]any{jwk.KeyIDKey: kid, jwk.AlgorithmKey: alg} {
		if err := k.Set(name, value); err != nil {
			panic(err)
		}
	}
	return k
}

func setup(t *testing.T) *fixture {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{ed: priv, rsa: must(rsa.GenerateKey(rand.Reader, 2048))}
	set := jwk.NewSet()
	for _, k := range []jwk.Key{publicJWK(pub, "ed", jwa.EdDSA()), publicJWK(&f.rsa.PublicKey, "rsa", jwa.RS256())} {
		if err := set.AddKey(k); err != nil {
			t.Fatal(err)
		}
	}
	body := must(json.Marshal(set))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		f.requests.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	}))
	t.Cleanup(srv.Close)
	f.url = srv.URL
	return f
}

func newVerifier(t *testing.T, url string, change func(*Config)) Verifier {
	t.Helper()
	cfg := Config{Issuer: issuer, Audience: audience, JWKSURL: url}
	if change != nil {
		change(&cfg)
	}
	v, err := NewJWKS(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func sign(alg jwa.SignatureAlgorithm, key any, kid string, change func(jwt.Token)) string {
	tok := must(jwt.NewBuilder().Issuer(issuer).Audience([]string{audience}).Subject("u1").
		IssuedAt(time.Now()).Expiration(time.Now().Add(5*time.Minute)).
		Claim("tenant_id", "t1").Claim("roles", []string{"admin"}).Claim("scope", "read write").Build())
	if change != nil {
		change(tok)
	}
	if alg.String() == "none" {
		return string(must(jwt.Sign(tok, jwt.WithInsecureNoSignature())))
	}
	h := jws.NewHeaders()
	if err := h.Set(jws.KeyIDKey, kid); err != nil {
		panic(err)
	}
	return string(must(jwt.Sign(tok, jwt.WithKey(alg, key, jws.WithProtectedHeaders(h)))))
}

func TestAcceptsValidToken(t *testing.T) {
	f := setup(t)
	p, err := newVerifier(t, f.url, nil).Verify(t.Context(), sign(jwa.EdDSA(), f.ed, "ed", nil))
	if err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(p); got != "{u1 t1 [admin] [read write]}" {
		t.Fatalf("got %s", got)
	}
}

func TestRejects(t *testing.T) {
	f := setup(t)
	_, stranger, _ := ed25519.GenerateKey(rand.Reader)
	set := func(name string, value any) func(jwt.Token) { return func(j jwt.Token) { _ = j.Set(name, value) } }
	drop := func(name string) func(jwt.Token) { return func(j jwt.Token) { _ = j.Remove(name) } }
	pem := must(x509.MarshalPKIXPublicKey(&f.rsa.PublicKey))
	cases := map[string]string{
		"issuer":                     sign(jwa.EdDSA(), f.ed, "ed", set("iss", "https://evil.test")),
		"audience":                   sign(jwa.EdDSA(), f.ed, "ed", set("aud", "other")),
		"expired":                    sign(jwa.EdDSA(), f.ed, "ed", set("exp", time.Now().Add(-5*time.Minute))),
		"not yet valid":              sign(jwa.EdDSA(), f.ed, "ed", set("nbf", time.Now().Add(10*time.Minute))),
		"empty subject":              sign(jwa.EdDSA(), f.ed, "ed", set("sub", "")),
		"no expiry":                  sign(jwa.EdDSA(), f.ed, "ed", drop("exp")),
		"no subject":                 sign(jwa.EdDSA(), f.ed, "ed", drop("sub")),
		"no issuer":                  sign(jwa.EdDSA(), f.ed, "ed", drop("iss")),
		"no audience":                sign(jwa.EdDSA(), f.ed, "ed", drop("aud")),
		"unknown kid":                sign(jwa.EdDSA(), f.ed, "nope", nil),
		"foreign signature":          sign(jwa.EdDSA(), stranger, "ed", nil),
		"key of another type":        sign(jwa.EdDSA(), f.ed, "rsa", nil),
		"alg none":                   sign(jwa.NoSignature(), nil, "", nil),
		"HS256 using the public key": sign(jwa.HS256(), pem, "rsa", nil),
		"garbage":                    "a.b.c",
		"empty":                      "",
	}
	v := newVerifier(t, f.url, nil)
	for name, token := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := v.Verify(t.Context(), token); !errors.Is(err, ErrInvalidToken) {
				t.Fatalf("want ErrInvalidToken, got %v", err)
			}
		})
	}
}

func TestFixedAlgorithmList(t *testing.T) {
	f := setup(t)
	token := sign(jwa.RS256(), f.rsa, "rsa", nil)
	if _, err := newVerifier(t, f.url, nil).Verify(t.Context(), token); err != nil {
		t.Fatal(err)
	}
	only := newVerifier(t, f.url, func(c *Config) { c.Algorithms = []string{"EdDSA"} })
	if _, err := only.Verify(t.Context(), token); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("want ErrInvalidToken, got %v", err)
	}
}

func TestForgedKidsDoNotFloodTheProvider(t *testing.T) {
	f := setup(t)
	v := newVerifier(t, f.url, nil)
	for i := range 20 {
		_, err := v.Verify(t.Context(), sign(jwa.EdDSA(), f.ed, fmt.Sprintf("forged-%d", i), nil))
		if !errors.Is(err, ErrInvalidToken) {
			t.Fatalf("want ErrInvalidToken, got %v", err)
		}
	}
	if n := f.requests.Load(); n > 2 { // one background fetch, one refresh
		t.Fatalf("%d requests to the provider", n)
	}
}

func TestUnreachableIsUnavailable(t *testing.T) {
	f := setup(t)
	broken := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) }))
	defer broken.Close()
	for _, url := range []string{"http://127.0.0.1:1/jwks", broken.URL} {
		_, err := newVerifier(t, url, nil).Verify(t.Context(), sign(jwa.EdDSA(), f.ed, "ed", nil))
		if !errors.Is(err, ErrUnavailable) {
			t.Fatalf("%s: want ErrUnavailable, got %v", url, err)
		}
	}
}

func TestConfigurationFailsClosed(t *testing.T) {
	for name, change := range map[string]func(*Config){
		"HS256":       func(c *Config) { c.Algorithms = []string{"HS256"} },
		"empty list":  func(c *Config) { c.Algorithms = []string{} },
		"plain http":  func(c *Config) { c.JWKSURL = "http://idp.example/jwks" },
		"no audience": func(c *Config) { c.Audience = "" },
	} {
		cfg := Config{Issuer: issuer, Audience: audience, JWKSURL: "https://idp.example/jwks"}
		change(&cfg)
		if _, err := NewJWKS(context.Background(), cfg); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}
