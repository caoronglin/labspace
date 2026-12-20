package ratelimit

import (
	"math"
	"sync"
	"time"
)

// RateLimiter implements a bounded-memory, thread-safe per-key token bucket
// rate limiter for protecting compute-heavy endpoints against request floods.
type RateLimiter struct {
	mu       sync.Mutex
	rate     float64 // tokens per second
	burst    float64 // max burst tokens
	maxKeys  int
	ttl      time.Duration
	now      func() time.Time
	buckets  map[string]*tokenBucket
	lastSwept time.Time
}

type tokenBucket struct {
	tokens   float64
	lastSeen time.Time
}

// NewRateLimiter creates a per-actor token bucket rate limiter.
func NewRateLimiter(requestsPerMinute int, burst int) *RateLimiter {
	if requestsPerMinute <= 0 {
		requestsPerMinute = 120
	}
	if burst <= 0 {
		burst = 40
	}
	return &RateLimiter{
		rate:      float64(requestsPerMinute) / 60.0,
		burst:     float64(burst),
		maxKeys:   10000,
		ttl:       10 * time.Minute,
		now:       time.Now,
		buckets:   make(map[string]*tokenBucket),
		lastSwept: time.Now(),
	}
}

// Allow checks whether key may consume one request token.
// Returns (allowed, retryAfterSeconds).
func (rl *RateLimiter) Allow(key string) (bool, int) {
	if key == "" {
		key = "anonymous"
	}
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := rl.now()
	if now.Sub(rl.lastSwept) > time.Minute || len(rl.buckets) > rl.maxKeys {
		rl.sweepLocked(now)
	}

	b, ok := rl.buckets[key]
	if !ok {
		if len(rl.buckets) >= rl.maxKeys {
			// Evict oldest bucket when saturated to keep memory strictly bounded.
			var oldestKey string
			var oldestTime time.Time
			for k, v := range rl.buckets {
				if oldestKey == "" || v.lastSeen.Before(oldestTime) {
					oldestKey = k
					oldestTime = v.lastSeen
				}
			}
			if oldestKey != "" {
				delete(rl.buckets, oldestKey)
			}
		}
		rl.buckets[key] = &tokenBucket{
			tokens:   rl.burst - 1.0,
			lastSeen: now,
		}
		return true, 0
	}

	elapsed := now.Sub(b.lastSeen).Seconds()
	if elapsed > 0 {
		b.tokens = math.Min(rl.burst, b.tokens+elapsed*rl.rate)
	}
	b.lastSeen = now

	if b.tokens >= 1.0 {
		b.tokens -= 1.0
		return true, 0
	}
	needed := 1.0 - b.tokens
	retrySec := int(math.Ceil(needed / rl.rate))
	if retrySec < 1 {
		retrySec = 1
	}
	return false, retrySec
}

func (rl *RateLimiter) sweepLocked(now time.Time) {
	for k, v := range rl.buckets {
		if now.Sub(v.lastSeen) > rl.ttl {
			delete(rl.buckets, k)
		}
	}
	rl.lastSwept = now
}
