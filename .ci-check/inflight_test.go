package localmodels

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// Extend the existing test executable only in the verification worktree.
// The marker is created by the running child, so cancellation cannot
// accidentally happen before dispatch or during library status.
func init() {
	mode := os.Getenv("VERIFY_SETUP_INFLIGHT")
	args := os.Args[1:]
	if mode == "" || len(args) < 6 || strings.Join(args[:6], " ") != "-P -s -m localmodels stack plan" {
		return
	}
	pinned := slices.Contains(args, "--quant")
	if mode != "first" && !pinned {
		if mode == "capacity" {
			fmt.Println(`{"code":"MEMORY_INSUFFICIENT"}`)
			os.Exit(2)
		}
		pos := slices.Index(args, "--out")
		if pos == -1 || pos+1 >= len(args) {
			os.Exit(3)
		}
		if err := os.WriteFile(args[pos+1], []byte(`{"llm":{"model":{"id":"qwen3-4b","quant":"Q8_0"}}}`), 0o600); err != nil {
			os.Exit(4)
		}
		os.Exit(0)
	}
	marker := filepath.Join(os.Getenv("LOCALMODELS_STATE"), "running")
	if err := os.WriteFile(marker, []byte(fmt.Sprintf("pinned=%t", pinned)), 0o600); err != nil {
		os.Exit(5)
	}
	time.Sleep(25*time.Second)
	os.Exit(6)
}

func TestSetupCheckInFlightCancellation(t *testing.T) {
	for _, mode := range []string{"first", "quant", "capacity"} {
		t.Run(mode, func(t *testing.T) {
			fake := newFakeTool(t)
			if err := os.WriteFile(filepath.Join(fake.state, "status-exit"), []byte("2"), 0o600); err != nil {
				t.Fatal(err)
			}
			env := setupEnv()
			env["VERIFY_SETUP_INFLIGHT"] = mode
			env["GORACE"] = "atexit_sleep_ms=0"
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			type response struct {
				doc SetupCheckDocument
				err error
			}
			done := make(chan response, 1)
			go func() {
				doc, err := CheckSetupModel(ctx, fake.tool, env, "qwen3-4b:Q4_K_M", false)
				done <- response{doc, err}
			}()
			expected := fmt.Sprintf("pinned=%t", mode != "first")
			for {
				if b, err := os.ReadFile(filepath.Join(fake.state, "running")); err == nil && string(b) == expected {
					break
				}
				select {
				case result := <-done:
					t.Fatalf("finished before reaching target child: %+v", result)
				case <-ctx.Done():
					t.Fatal("target planner never started")
				case <-time.After(10*time.Millisecond):
				}
			}
			cancel()
			select {
			case got := <-done:
				doc := got.doc
				t.Logf("running stage=%s %s ok=%t fits=%t code=%q err=%v", mode, expected, doc.OK, doc.Fits, doc.Code, got.err)
				if !errors.Is(got.err, context.Canceled) || doc.Code != "CANCELLED" || doc.Error == nil || doc.Error.Code != doc.Code || doc.OK || doc.Fits {
					t.Fatal("planner did not report cancellation")
				}
			case <-time.After(5*time.Second):
				t.Fatal("cancelled planner did not terminate")
			}
		})
	}
}
