package httpserver

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

// Error is an error the client may see.
type Error struct {
	Status        int
	Code, Message string
	Details       map[string]any
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

type errorBody struct {
	Code      string         `json:"code"`
	Message   string         `json:"message"`
	RequestID string         `json:"requestId"`
	Details   map[string]any `json:"details,omitempty"`
}

// JSON writes v with the given status.
func JSON(w http.ResponseWriter, status int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		status, body = http.StatusInternalServerError, []byte(`{"error":{"code":"INTERNAL","message":"Internal error"}}`)
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// Fail writes err in the contract shape. Anything that is not *Error is logged and hidden.
func (s *Server) Fail(w http.ResponseWriter, r *http.Request, err error) {
	var known *Error
	if !errors.As(err, &known) {
		s.log.ErrorContext(r.Context(), "unhandled error", "requestId", RequestID(r.Context()), "error", err)
		known = &Error{Status: http.StatusInternalServerError, Code: "INTERNAL", Message: "Internal error"}
	}
	if known.Status == http.StatusUnauthorized {
		w.Header().Set("WWW-Authenticate", "Bearer")
	}
	JSON(w, known.Status, map[string]errorBody{"error": {known.Code, known.Message, RequestID(r.Context()), known.Details}})
}

// Decode reads exactly one JSON value and rejects unknown fields and oversized bodies.
func Decode[T any](r *http.Request) (T, error) {
	var v T
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	err := dec.Decode(&v)
	if err == nil {
		if _, extra := dec.Token(); !errors.Is(extra, io.EOF) {
			err = errors.New("trailing data")
		}
	}
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		return v, &Error{http.StatusRequestEntityTooLarge, "BODY_TOO_LARGE", "Body too large", nil}
	case err != nil:
		return v, &Error{http.StatusBadRequest, "MALFORMED_BODY", "Body could not be parsed", nil}
	}
	return v, nil
}
