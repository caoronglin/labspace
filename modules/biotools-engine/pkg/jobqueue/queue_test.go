package jobqueue

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func TestQueuePriorityBackpressureCancelAndIDOR(t *testing.T) {
	gate := make(chan struct{})
	var order []string
	q := New(Config{
		Workers:      1,
		MaxQueueSize: 3,
		JobTimeout:   2 * time.Second,
		RetentionTTL: time.Minute,
	}, func(ctx context.Context, module string, payload []byte) (any, error) {
		if module == "block" {
			select {
			case <-gate:
				return map[string]string{"ok": "unblocked"}, nil
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		order = append(order, module)
		return map[string]string{"module": module}, nil
	})
	defer q.Close()

	// 1. Occupy the single worker with a blocking job owned by alice
	jBlock, err := q.Submit("alice", "block", nil, PriorityNormal)
	if err != nil {
		t.Fatalf("submit block: %v", err)
	}
	time.Sleep(40 * time.Millisecond)

	// 2. Fill pending queue (max 3) with low, normal, high priorities
	jLow, err := q.Submit("alice", "low_task", nil, PriorityLow)
	if err != nil {
		t.Fatalf("submit low: %v", err)
	}
	_, err = q.Submit("alice", "norm_task", nil, PriorityNormal)
	if err != nil {
		t.Fatalf("submit norm: %v", err)
	}
	jHigh, err := q.Submit("bob", "high_task", nil, PriorityHigh)
	if err != nil {
		t.Fatalf("submit high: %v", err)
	}

	// 3. 4th pending job must trigger backpressure ErrQueueFull
	if _, err := q.Submit("alice", "overflow", nil, PriorityHigh); !errors.Is(err, ErrQueueFull) {
		t.Fatalf("expected ErrQueueFull, got %v", err)
	}

	// 4. Anti-IDOR: alice must NOT read or cancel bob's job; admin CAN
	if _, err := q.Get(jHigh.ID, "alice", false); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for alice reading bob's job, got %v", err)
	}
	if _, err := q.Cancel(jHigh.ID, "alice", false); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for alice canceling bob's job, got %v", err)
	}
	if _, err := q.Get(jHigh.ID, "admin1", true); err != nil {
		t.Fatalf("admin should read bob's job: %v", err)
	}

	// 5. Alice cancels her queued low_task
	if snap, err := q.Cancel(jLow.ID, "alice", false); err != nil || snap.Status != StatusCanceled {
		t.Fatalf("cancel low_task failed: %+v err=%v", snap, err)
	}

	// 6. Unblock worker and verify high_task runs before norm_task
	close(gate)
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		m := q.Metrics()
		if m.Completed >= 3 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}

	m := q.Metrics()
	if m.Completed != 3 || m.Canceled != 1 || m.Rejected != 1 {
		t.Fatalf("unexpected metrics: %+v", m)
	}
	if len(order) != 2 || order[0] != "high_task" || order[1] != "norm_task" {
		t.Fatalf("expected high_task before norm_task, got %v", order)
	}
	snap, err := q.Get(jBlock.ID, "alice", false)
	if err != nil || snap.Status != StatusCompleted || snap.Result == nil {
		t.Fatalf("unexpected block snap: %+v err=%v", snap, err)
	}
}

func TestQueueTimeoutAndConcurrencyRace(t *testing.T) {
	var ran atomic.Int32
	q := New(Config{
		Workers:      4,
		MaxQueueSize: 64,
		JobTimeout:   60 * time.Millisecond,
	}, func(ctx context.Context, module string, payload []byte) (any, error) {
		if module == "slow" {
			select {
			case <-time.After(300 * time.Millisecond):
				return "done", nil
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		ran.Add(1)
		return "ok", nil
	})
	defer q.Close()

	jSlow, err := q.Submit("u1", "slow", nil, PriorityNormal)
	if err != nil {
		t.Fatalf("submit slow: %v", err)
	}
	for i := 0; i < 20; i++ {
		if _, err := q.Submit("u1", "fast", nil, PriorityNormal); err != nil {
			t.Fatalf("submit fast %d: %v", i, err)
		}
	}

	time.Sleep(150 * time.Millisecond)
	snap, err := q.Get(jSlow.ID, "u1", false)
	if err != nil || snap.Status != StatusFailed {
		t.Fatalf("expected slow job timeout failure, got %+v err=%v", snap, err)
	}
	if ran.Load() != 20 {
		t.Fatalf("expected 20 fast jobs completed, got %d", ran.Load())
	}
}
