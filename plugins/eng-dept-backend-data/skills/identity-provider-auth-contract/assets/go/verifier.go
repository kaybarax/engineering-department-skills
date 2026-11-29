// Package auth verifies access tokens. Handlers depend only on Verifier; the identity provider stays outside.
package auth

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/lestrrat-go/httprc/v3"
	"github.com/lestrrat-go/jwx/v3/jwa"
	"github.com/lestrrat-go/jwx/v3/jwk"
	"github.com/lestrrat-go/jwx/v3/jws"
	"github.com/lestrrat-go/jwx/v3/jwt"
)

var (
	// ErrInvalidToken means answer 401.
	ErrInvalidToken = errors.New("invalid token")
	// ErrUnavailable means the key set could not be fetched: answer 503, never let the request through.
	ErrUnavailable = errors.New("key set unavailable")
)

// Principal is the verified caller.
type Principal struct {
	Subject  string
	TenantID string
	Roles    []string
	Scopes   []string
}

// Me is the body of every /me route: $defs.Me in auth-contract.schema.json.
type Me struct {
	Sub      string   `json:"sub"`
	TenantID *string  `json:"tenant_id"`
	Roles    []string `json:"roles"`
	Scope    string   `json:"scope"`
}

// Me returns the contract shape; a missing tenant is null and missing roles are an empty list.
func (p Principal) Me() Me {
	me := Me{Sub: p.Subject, Roles: append([]string{}, p.Roles...), Scope: strings.Join(p.Scopes, " ")}
	if p.TenantID != "" {
		me.TenantID = &p.TenantID
	}
	return me
}

// Verifier is the only type the rest of the service sees.
type Verifier interface {
	Verify(ctx context.Context, token string) (Principal, error)
}

// Config mirrors the contract variables.
type Config struct {
	Issuer, Audience, JWKSURL string
	Algorithms                []string                          // default: EdDSA, ES256, RS256
	MapClaims                 func(jwt.Token, *Principal) error // default: tenant_id, roles
}

var allowed = []string{"EdDSA", "ES256", "RS256"}

// An unknown kid triggers a refresh at most this often, so forged kids cannot flood the provider.
const refreshCooldown = 30 * time.Second

type jwksVerifier struct {
	cfg   Config
	cache *jwk.Cache

	mu          sync.Mutex
	lastRefresh time.Time
	lastErr     error
}

// NewJWKS validates the configuration; keys are fetched on first use and refreshed in the background until ctx ends.
func NewJWKS(ctx context.Context, cfg Config) (Verifier, error) {
	if cfg.Issuer == "" || cfg.Audience == "" {
		return nil, errors.New("AUTH_ISSUER and AUTH_AUDIENCE are required")
	}
	if cfg.Algorithms == nil {
		cfg.Algorithms = allowed
	}
	if len(cfg.Algorithms) == 0 {
		return nil, errors.New("algorithms must not be empty")
	}
	for _, alg := range cfg.Algorithms {
		if !slices.Contains(allowed, alg) {
			return nil, fmt.Errorf("algorithm %q is not allowed", alg)
		}
	}
	u, err := url.Parse(cfg.JWKSURL)
	if err != nil {
		return nil, fmt.Errorf("AUTH_JWKS_URL: %w", err)
	}
	local := slices.Contains([]string{"localhost", "127.0.0.1", "::1"}, u.Hostname())
	if u.Scheme != "https" && !local {
		return nil, errors.New("AUTH_JWKS_URL must use https")
	}
	if cfg.MapClaims == nil {
		cfg.MapClaims = defaultClaims
	}
	client := httprc.NewClient(httprc.WithHTTPClient(&http.Client{Timeout: 3 * time.Second}))
	cache, err := jwk.NewCache(ctx, client)
	if err != nil {
		return nil, err
	}
	if err := cache.Register(ctx, cfg.JWKSURL, jwk.WithWaitReady(false), jwk.WithMinInterval(time.Minute)); err != nil {
		return nil, err
	}
	return &jwksVerifier{cfg: cfg, cache: cache}, nil
}

func (v *jwksVerifier) Verify(ctx context.Context, token string) (Principal, error) {
	msg, err := jws.Parse([]byte(token))
	if err != nil || len(msg.Signatures()) != 1 {
		return Principal{}, ErrInvalidToken
	}
	// Checked before any key lookup, so a forged header cannot pick the algorithm.
	header := msg.Signatures()[0].ProtectedHeaders()
	alg, _ := header.Algorithm()
	if !slices.Contains(v.cfg.Algorithms, alg.String()) {
		return Principal{}, fmt.Errorf("%w: algorithm not allowed", ErrInvalidToken)
	}
	kid, ok := header.KeyID()
	if !ok {
		return Principal{}, fmt.Errorf("%w: no kid", ErrInvalidToken)
	}
	key, err := v.key(ctx, kid)
	if err != nil {
		return Principal{}, err
	}
	if !keyFits(key, alg) {
		return Principal{}, fmt.Errorf("%w: key does not fit algorithm", ErrInvalidToken)
	}
	parsed, err := jwt.Parse([]byte(token),
		jwt.WithKey(alg, key),
		jwt.WithValidate(true),
		jwt.WithIssuer(v.cfg.Issuer),
		jwt.WithAudience(v.cfg.Audience),
		jwt.WithRequiredClaim("sub"), jwt.WithRequiredClaim("exp"), jwt.WithRequiredClaim("iat"),
		jwt.WithAcceptableSkew(30*time.Second),
	)
	if err != nil {
		return Principal{}, fmt.Errorf("%w: %w", ErrInvalidToken, err)
	}
	sub, _ := parsed.Subject()
	if sub == "" {
		return Principal{}, fmt.Errorf("%w: empty subject", ErrInvalidToken)
	}
	p := Principal{Subject: sub}
	var scope string
	if parsed.Get("scope", &scope) == nil {
		p.Scopes = strings.Fields(scope)
	}
	if err := v.cfg.MapClaims(parsed, &p); err != nil {
		return Principal{}, fmt.Errorf("%w: %w", ErrInvalidToken, err)
	}
	return p, nil
}

// key looks up kid, refreshing once when it is unknown (rotation).
func (v *jwksVerifier) key(ctx context.Context, kid string) (jwk.Key, error) {
	set, err := v.cache.Lookup(ctx, v.cfg.JWKSURL)
	if err == nil {
		if key, ok := set.LookupKeyID(kid); ok {
			return key, nil
		}
	}
	if set, err = v.refresh(ctx); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	if key, ok := set.LookupKeyID(kid); ok {
		return key, nil
	}
	return nil, fmt.Errorf("%w: unknown kid", ErrInvalidToken)
}

func (v *jwksVerifier) refresh(ctx context.Context) (jwk.Set, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if time.Since(v.lastRefresh) < refreshCooldown {
		if v.lastErr != nil {
			return nil, v.lastErr
		}
		return v.cache.Lookup(ctx, v.cfg.JWKSURL)
	}
	// Detached from the request: one client hanging up must not poison the result for others.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	set, err := v.cache.Refresh(ctx, v.cfg.JWKSURL)
	v.lastErr = err
	if err == nil {
		v.lastRefresh = time.Now()
	} else {
		// Retry sooner after a failure than after a success.
		v.lastRefresh = time.Now().Add(-refreshCooldown + time.Second)
	}
	return set, err
}

func keyFits(key jwk.Key, alg jwa.SignatureAlgorithm) bool {
	if declared, ok := key.Algorithm(); ok && declared.String() != alg.String() {
		return false
	}
	want := map[string]jwa.KeyType{"EdDSA": jwa.OKP(), "ES256": jwa.EC(), "RS256": jwa.RSA()}
	return key.KeyType() == want[alg.String()]
}

func defaultClaims(t jwt.Token, p *Principal) error {
	_ = t.Get("tenant_id", &p.TenantID) // optional
	var roles []any
	if t.Get("roles", &roles) == nil {
		for _, r := range roles {
			if s, ok := r.(string); ok {
				p.Roles = append(p.Roles, s)
			}
		}
	}
	return nil
}
