package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"<module-path>/internal/auth"
)

type fakeVerifier struct{}

func (fakeVerifier) Verify(_ context.Context, token string) (auth.Principal, error) {
	switch token {
	case "good":
		return auth.Principal{Subject: "u1"}, nil
	case "down":
		return auth.Principal{}, auth.ErrUnavailable
	}
	return auth.Principal{}, auth.ErrInvalidToken
}

type input struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

func call(t *testing.T, checks map[string]Check, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	s := New(slog.New(slog.NewTextHandler(io.Discard, nil)), fakeVerifier{}, checks, []string{"https://app.test"}, 100)
	s.Handle("GET /api/v1/me", func(w http.ResponseWriter, _ *http.Request, p auth.Principal) error {
		JSON(w, http.StatusOK, p.Me())
		return nil
	})
	s.Handle("POST /api/v1/echo", func(w http.ResponseWriter, r *http.Request, _ auth.Principal) error {
		v, err := Decode[input](r)
		if err != nil {
			return err
		}
		JSON(w, http.StatusOK, v)
		return nil
	})
	s.Handle("GET /api/v1/boom", func(http.ResponseWriter, *http.Request, auth.Principal) error { return errors.New("secret") })
	s.Handle("GET /api/v1/panic", func(http.ResponseWriter, *http.Request, auth.Principal) error { panic("secret") })
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer good")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, req)
	return rec
}

func code(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var body struct {
		Error struct{ Code, Message, RequestID string }
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("%v: %s", err, rec.Body)
	}
	if body.Error.RequestID == "" || body.Error.RequestID != rec.Header().Get("X-Request-Id") {
		t.Fatalf("request id mismatch: %s", rec.Body)
	}
	return body.Error.Code
}

func TestHealth(t *testing.T) {
	failing := map[string]Check{
		"db":    func(context.Context) error { return errors.New("postgres://user:secret@host") },
		"cache": func(context.Context) error { time.Sleep(5 * time.Second); return nil },
	}
	if rec := call(t, failing, "GET", "/health/live", "", nil); rec.Code != 200 {
		t.Fatalf("live %d", rec.Code)
	}
	started := time.Now()
	rec := call(t, failing, "GET", "/health/ready", "", nil)
	if rec.Code != 503 || strings.Contains(rec.Body.String(), "secret") || time.Since(started) > 3*time.Second {
		t.Fatalf("ready %d %s", rec.Code, rec.Body)
	}
	fine := map[string]Check{"db": func(context.Context) error { return nil }}
	if rec := call(t, fine, "GET", "/health/ready", "", nil); rec.Code != 200 {
		t.Fatalf("ready %d %s", rec.Code, rec.Body)
	}
}

func TestAuth(t *testing.T) {
	for header, want := range map[string]int{"": 401, "Bearer": 401, "Bearer bad": 401, "Basic eDp5": 401, "Bearer down": 503, "Bearer good": 200} {
		rec := call(t, nil, "GET", "/api/v1/me", "", map[string]string{"Authorization": header, "X-User-Id": "admin"})
		if rec.Code != want {
			t.Errorf("%q: got %d want %d", header, rec.Code, want)
		}
		if want == 401 && rec.Header().Get("WWW-Authenticate") != "Bearer" {
			t.Errorf("%q: no challenge", header)
		}
	}
}

func TestMeShape(t *testing.T) {
	want := `{"sub":"u1","tenant_id":null,"roles":[],"scope":""}`
	if got := call(t, nil, "GET", "/api/v1/me", "", nil).Body.String(); got != want {
		t.Errorf("%s", got)
	}
}

func TestErrorShape(t *testing.T) {
	for _, c := range []struct {
		method, path, body string
		status             int
		code               string
	}{
		{"GET", "/nope", "", 404, "NOT_FOUND"},
		{"POST", "/api/v1/echo", "{", 400, "MALFORMED_BODY"},
		{"POST", "/api/v1/echo", `{"name":"a","admin":true}`, 400, "MALFORMED_BODY"},
		{"POST", "/api/v1/echo", `{"name":"a"}{}`, 400, "MALFORMED_BODY"},
		{"POST", "/api/v1/echo", `{"count":"1"}`, 400, "MALFORMED_BODY"},
		{"POST", "/api/v1/echo", `{"name":"` + strings.Repeat("x", 200) + `"}`, 413, "BODY_TOO_LARGE"},
		{"GET", "/api/v1/boom", "", 500, "INTERNAL"},
		{"GET", "/api/v1/panic", "", 500, "INTERNAL"},
	} {
		rec := call(t, nil, c.method, c.path, c.body, nil)
		if got := code(t, rec); rec.Code != c.status || got != c.code || strings.Contains(rec.Body.String(), "secret") {
			t.Errorf("%s %s: %d %s", c.path, c.body, rec.Code, rec.Body)
		}
	}
	if rec := call(t, nil, "POST", "/api/v1/echo", `{"name":"a","count":1}`, nil); rec.Code != 200 {
		t.Errorf("valid body: %d", rec.Code)
	}
}

func TestRequestID(t *testing.T) {
	get := func(id string) string {
		return call(t, nil, "GET", "/nope", "", map[string]string{"X-Request-Id": id}).Header().Get("X-Request-Id")
	}
	if got := get("abcdefgh-1"); got != "abcdefgh-1" {
		t.Errorf("kept: %q", got)
	}
	if got := get("bad id\""); got == "bad id\"" || len(got) < 8 {
		t.Errorf("replaced: %q", got)
	}
}

func TestCORS(t *testing.T) {
	for origin, want := range map[string]string{"https://app.test": "https://app.test", "https://evil.test": ""} {
		rec := call(t, nil, "GET", "/nope", "", map[string]string{"Origin": origin})
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != want {
			t.Errorf("%s: %q", origin, got)
		}
	}
	rec := call(t, nil, "OPTIONS", "/api/v1/me", "", map[string]string{"Origin": "https://app.test", "Access-Control-Request-Method": "GET", "Authorization": ""})
	if rec.Code != 204 {
		t.Errorf("preflight %d", rec.Code)
	}
}
