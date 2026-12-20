package ratelimit

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestRateLimiterBurstRefillAndIsolation(t *testing.T) {
	rl := NewRateLimiter(60, 3) // 1 token/sec, burst 3
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	rl.now = func() time.Time { return now }

	// User A consumes burst of 3
	for i := 0; i < 3; i++ {
		ok, retry := rl.Allow("user_a")
		if !ok || retry != 0 {
			t.Fatalf("burst call %d: got ok=%v retry=%d, want true/0", i, ok, retry)
		}
	}
	// 4th immediate call must be rejected with Retry-After >= 1
	ok, retry := rl.Allow("user_a")
	if ok || retry < 1 {
		t.Fatalf("4th call: got ok=%v retry=%d, want false/>=1", ok, retry)
	}

	// User B has independent bucket
	okB, _ := rl.Allow("user_b")
	if !okB {
		t.Fatalf("user_b should not be affected by user_a")
	}

	// Advance clock by 2 seconds -> user_a refills 2 tokens
	now = now.Add(2 * time.Second)
	for i := 0; i < 2; i++ {
		ok, _ := rl.Allow("user_a")
		if !ok {
			t.Fatalf("after refill call %d: want allowed", i)
		}
	}
	if ok, _ := rl.Allow("user_a"); ok {
		t.Fatalf("after consuming refilled tokens, next call should be denied")
	}
}

func TestRateLimiterBoundedMemoryAndConcurrency(t *testing.T) {
	rl := NewRateLimiter(600, 10)
	rl.maxKeys = 20

	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			key := fmt.Sprintf("actor_%d", id)
			rl.Allow(key)
		}(i)
	}
	wg.Wait()

	rl.mu.Lock()
	size := len(rl.buckets)
	rl.mu.Unlock()
	if size > 20 {
		t.Fatalf("buckets size=%d exceeded maxKeys=20", size)
	}
}
