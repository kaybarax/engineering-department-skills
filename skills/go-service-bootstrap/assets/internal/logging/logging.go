// Package logging writes the log line of engineering-contract with log/slog. It redacts nothing: log named fields, never
// headers or bodies.
package logging

import (
	"io"
	"log/slog"
)

// New returns a logger that writes one JSON object per call with time, level, service and msg.
func New(w io.Writer, service string, level slog.Leveler) *slog.Logger {
	handler := slog.NewJSONHandler(w, &slog.HandlerOptions{Level: level, ReplaceAttr: contractAttr})
	return slog.New(handler).With("service", service)
}

// slog writes a local time and an upper-case level; the contract wants UTC and lower case.
func contractAttr(groups []string, a slog.Attr) slog.Attr {
	if len(groups) > 0 {
		return a
	}
	switch {
	case a.Key == slog.TimeKey && a.Value.Kind() == slog.KindTime:
		a.Value = slog.StringValue(a.Value.Time().UTC().Format("2006-01-02T15:04:05.000Z"))
	case a.Key == slog.LevelKey:
		if level, ok := a.Value.Any().(slog.Level); ok {
			a.Value = slog.StringValue(levelName(level))
		}
	}
	return a
}

// levelName also maps levels in between, such as INFO+2, to one of the four names.
func levelName(level slog.Level) string {
	switch {
	case level < slog.LevelInfo:
		return "debug"
	case level < slog.LevelWarn:
		return "info"
	case level < slog.LevelError:
		return "warn"
	}
	return "error"
}
