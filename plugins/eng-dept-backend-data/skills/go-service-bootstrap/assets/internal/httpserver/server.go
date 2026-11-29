// Package httpserver holds routing, middleware, errors and health. Standard library only.
package httpserver

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"runtime/debug"
	"slices"
	"strings"
	"sync"
	"time"

	"<module-path>/internal/auth"
)

// Check returns an error when a required dependency is not usable.
type Check func(context.Context) error

// Server wires the HTTP pipeline.
type Server struct {
	log      *slog.Logger
	verifier auth.Verifier
	checks   map[string]Check
	origins  []string
	maxBody  int64
	mux      *http.ServeMux
}

// New registers the health routes; add domain routes with Handle.
func New(log *slog.Logger, verifier auth.Verifier, checks map[string]Check, origins []string, maxBody int64) *Server {
	s := &Server{log: log, verifier: verifier, checks: checks, origins: origins, maxBody: maxBody, mux: http.NewServeMux()}
	s.mux.HandleFunc("GET /health/live", func(w http.ResponseWriter, _ *http.Request) {
		JSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	s.mux.HandleFunc("GET /health/ready", s.ready)
	s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.Fail(w, r, &Error{http.StatusNotFound, "NOT_FOUND", "Not found", nil})
	})
	return s
}

// Handle registers an authenticated route such as "GET /api/v1/items/{id}".
func (s *Server) Handle(pattern string, h func(http.ResponseWriter, *http.Request, auth.Principal) error) {
	s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		principal, err := s.authenticate(r)
		if err == nil {
			err = h(w, r, principal)
		}
		if err != nil {
			s.Fail(w, r, err)
		}
	})
}

// Handler returns the full pipeline, outermost first.
func (s *Server) Handler() http.Handler {
	return s.requestID(s.accessLog(s.recoverPanic(s.cors(s.limitBody(s.mux)))))
}

func (s *Server) authenticate(r *http.Request) (auth.Principal, error) {
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || token == "" {
		return auth.Principal{}, &Error{http.StatusUnauthorized, "UNAUTHENTICATED", "Missing access token", nil}
	}
	principal, err := s.verifier.Verify(r.Context(), token)
	switch {
	case errors.Is(err, auth.ErrInvalidToken):
		return auth.Principal{}, &Error{http.StatusUnauthorized, "UNAUTHENTICATED", "Invalid access token", nil}
	case errors.Is(err, auth.ErrUnavailable):
		return auth.Principal{}, &Error{http.StatusServiceUnavailable, "AUTH_UNAVAILABLE", "Cannot verify tokens now", nil}
	}
	return principal, err
}

func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	var (
		mu     sync.Mutex
		wg     sync.WaitGroup
		states = map[string]string{}
	)
	for name, check := range s.checks {
		wg.Go(func() {
			done := make(chan error, 1) // buffered: a check that ignores ctx must not block the answer
			go func() { done <- check(ctx) }()
			state := "down" // no error text: it may hold hostnames or credentials
			select {
			case err := <-done:
				if err == nil {
					state = "up"
				}
			case <-ctx.Done():
			}
			mu.Lock()
			states[name] = state
			mu.Unlock()
		})
	}
	wg.Wait()
	status, text := http.StatusOK, "ok"
	for _, state := range states {
		if state != "up" {
			status, text = http.StatusServiceUnavailable, "unavailable"
		}
	}
	JSON(w, status, map[string]any{"status": text, "checks": states})
}

type ctxKey struct{}

var wellFormed = regexp.MustCompile(`^[\w-]{8,128}$`)

// RequestID returns the ID of the current request.
func RequestID(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

func (s *Server) requestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if !wellFormed.MatchString(id) { // a malformed ID is replaced, so log lines cannot be forged
			id = rand.Text()
		}
		w.Header().Set("X-Request-Id", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, id)))
	})
}

type recorder struct {
	http.ResponseWriter
	status int
}

func (r *recorder) WriteHeader(status int) {
	if r.status == 0 {
		r.status = status
	}
	r.ResponseWriter.WriteHeader(status)
}

func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.ResponseWriter.Write(b)
}

// Unwrap keeps Flush and deadlines reachable through http.ResponseController.
func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// The peer address is logged as is. X-Forwarded-For is client input unless a known proxy wrote it.
func (s *Server) accessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec, started := &recorder{ResponseWriter: w}, time.Now()
		next.ServeHTTP(rec, r)
		s.log.InfoContext(r.Context(), "request", "requestId", RequestID(r.Context()), "method", r.Method,
			"path", r.URL.Path, "status", rec.status, "peer", r.RemoteAddr, "durationMs", time.Since(started).Milliseconds())
	})
}

func (s *Server) recoverPanic(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			v := recover()
			if v == nil {
				return
			}
			if err, ok := v.(error); ok && errors.Is(err, http.ErrAbortHandler) {
				panic(v)
			}
			if rec, ok := w.(*recorder); ok && rec.status != 0 {
				panic(http.ErrAbortHandler) // response already started: cut the connection
			}
			s.Fail(w, r, fmt.Errorf("panic: %v\n%s", v, debug.Stack()))
		}()
		next.ServeHTTP(w, r)
	})
}

func (s *Server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		w.Header().Add("Vary", "Origin")
		if origin != "" && slices.Contains(s.origins, origin) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Access-Control-Allow-Credentials", "true")
			if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE")
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Request-Id")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) limitBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, s.maxBody)
		next.ServeHTTP(w, r)
	})
}
