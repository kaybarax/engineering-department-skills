package logging

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"regexp"
	"testing"
	"time"
)

func TestContractLine(t *testing.T) {
	var out bytes.Buffer
	log := New(&out, "api", slog.LevelDebug)
	log.Debug("a")
	log.With("requestId", "req-12345678").Info("b", "status", 200)
	log.Log(context.Background(), slog.LevelInfo+2, "c")
	log.Warn("d\n{\"level\":\"error\"}")
	log.WithGroup("g").Error("e", "error", errors.New("x"), "level", "inner")
	slog.NewLogLogger(log.Handler(), slog.LevelWarn).Print("from net/http")
	want := []string{"debug", "info", "info", "warn", "error", "warn"}
	isUTC := regexp.MustCompile(`^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$`)
	lines := bytes.Split(bytes.TrimSpace(out.Bytes()), []byte("\n"))
	if len(lines) != len(want) {
		t.Fatalf("%d lines, want %d", len(lines), len(want))
	}
	for i, line := range lines {
		var got struct{ Time, Level, Service, Msg string }
		if err := json.Unmarshal(line, &got); err != nil {
			t.Fatalf("%s: %v", line, err)
		}
		if got.Level != want[i] || got.Service != "api" || got.Msg == "" || !isUTC.MatchString(got.Time) {
			t.Errorf("%s", line)
		}
		if at, err := time.Parse(time.RFC3339, got.Time); err != nil || time.Since(at).Abs() > time.Minute {
			t.Errorf("%s: %v", got.Time, err)
		}
	}
}

func TestLevel(t *testing.T) {
	var out bytes.Buffer
	New(&out, "api", slog.LevelWarn).Info("no")
	if out.Len() > 0 {
		t.Errorf("written: %s", out.Bytes())
	}
}
