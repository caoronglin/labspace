// Package jobqueue provides a bounded, priority-aware concurrent worker pool
// with backpressure, per-job cancellation/timeout, actor-scoped access control,
// latency telemetry, and bounded TTL retention. Zero external dependencies.
package jobqueue

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"runtime"
	"sort"
	"sync"
	"time"
)

var (
	ErrQueueFull  = errors.New("compute queue is full, please retry later")
	ErrNotFound   = errors.New("job not found")
	ErrForbidden  = errors.New("forbidden: cannot access another user's job")
	ErrQueueClosed = errors.New("compute queue is shutting down")
)

type Status string

const (
	StatusQueued    Status = "queued"
	StatusRunning   Status = "running"
	StatusCompleted Status = "completed"
	StatusFailed    Status = "failed"
	StatusCanceled  Status = "canceled"
)

type Priority int

const (
	PriorityLow    Priority = 0
	PriorityNormal Priority = 1
	PriorityHigh   Priority = 2
)

func ParsePriority(s string) Priority {
	switch s {
	case "high":
		return PriorityHigh
	case "low":
		return PriorityLow
	default:
		return PriorityNormal
	}
}

func (p Priority) String() string {
	switch p {
	case PriorityHigh:
		return "high"
	case PriorityLow:
		return "low"
	default:
		return "normal"
	}
}

type Runner func(ctx context.Context, module string, payload []byte) (any, error)

type Config struct {
	Workers       int
	MaxQueueSize  int
	JobTimeout    time.Duration
	RetentionTTL  time.Duration
	MaxStoredJobs int
}

type JobSnapshot struct {
	ID          string    `json:"id"`
	Module      string    `json:"module"`
	OwnerID     string    `json:"owner_id"`
	Priority    string    `json:"priority"`
	Status      Status    `json:"status"`
	CreatedAt   time.Time `json:"created_at"`
	StartedAt   *time.Time `json:"started_at,omitempty"`
	FinishedAt  *time.Time `json:"finished_at,omitempty"`
	ElapsedMS   float64   `json:"elapsed_ms,omitempty"`
	Error       string    `json:"error,omitempty"`
	Result      any       `json:"result,omitempty"`
}

type Metrics struct {
	Workers      int     `json:"workers"`
	MaxQueueSize int     `json:"max_queue_size"`
	Queued       int     `json:"queued"`
	Running      int     `json:"running"`
	Submitted    int64   `json:"submitted"`
	Completed    int64   `json:"completed"`
	Failed       int64   `json:"failed"`
	Canceled     int64   `json:"canceled"`
	Rejected     int64   `json:"rejected"`
	AvgElapsedMS float64 `json:"avg_elapsed_ms"`
	P95ElapsedMS float64 `json:"p95_elapsed_ms"`
}

type jobEntry struct {
	id         string
	module     string
	ownerID    string
	priority   Priority
	payload    []byte
	status     Status
	createdAt  time.Time
	startedAt  *time.Time
	finishedAt *time.Time
	elapsedMS  float64
	errMsg     string
	result     any
	cancel     context.CancelFunc
}

type Queue struct {
	cfg    Config
	runner Runner

	mu          sync.Mutex
	cond        *sync.Cond
	closed      bool
	pending     []*jobEntry
	jobs        map[string]*jobEntry
	runningCnt  int
	submitted   int64
	completed   int64
	failed      int64
	canceled    int64
	rejected    int64
	latenciesMS []float64
	wg          sync.WaitGroup
}

func New(cfg Config, runner Runner) *Queue {
	if cfg.Workers <= 0 {
		cfg.Workers = runtime.NumCPU()
		if cfg.Workers < 2 {
			cfg.Workers = 2
		}
	}
	if cfg.MaxQueueSize <= 0 {
		cfg.MaxQueueSize = 128
	}
	if cfg.JobTimeout <= 0 {
		cfg.JobTimeout = 45 * time.Second
	}
	if cfg.RetentionTTL <= 0 {
		cfg.RetentionTTL = 30 * time.Minute
	}
	if cfg.MaxStoredJobs <= 0 {
		cfg.MaxStoredJobs = 512
	}
	q := &Queue{
		cfg:    cfg,
		runner: runner,
		jobs:   make(map[string]*jobEntry),
	}
	q.cond = sync.NewCond(&q.mu)
	for i := 0; i < cfg.Workers; i++ {
		q.wg.Add(1)
		go q.workerLoop()
	}
	return q
}

func newJobID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return "job_" + hex.EncodeToString(b[:])
}

func (q *Queue) Submit(ownerID, module string, payload []byte, priority Priority) (JobSnapshot, error) {
	if ownerID == "" {
		ownerID = "service"
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	if q.closed {
		return JobSnapshot{}, ErrQueueClosed
	}
	q.evictExpiredLocked(time.Now())

	if len(q.pending) >= q.cfg.MaxQueueSize {
		q.rejected++
		return JobSnapshot{}, ErrQueueFull
	}

	cp := make([]byte, len(payload))
	copy(cp, payload)
	now := time.Now().UTC()
	entry := &jobEntry{
		id:        newJobID(),
		module:    module,
		ownerID:   ownerID,
		priority:  priority,
		payload:   cp,
		status:    StatusQueued,
		createdAt: now,
	}
	q.jobs[entry.id] = entry
	q.pending = append(q.pending, entry)
	// Stable priority insertion: higher priority first, FIFO within same priority
	sort.SliceStable(q.pending, func(i, j int) bool {
		return q.pending[i].priority > q.pending[j].priority
	})
	q.submitted++
	q.cond.Signal()
	return snapshotOf(entry, false), nil
}

func (q *Queue) Get(jobID, actorID string, isAdmin bool) (JobSnapshot, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	e, ok := q.jobs[jobID]
	if !ok {
		return JobSnapshot{}, ErrNotFound
	}
	if !canAccess(e.ownerID, actorID, isAdmin) {
		return JobSnapshot{}, ErrForbidden
	}
	return snapshotOf(e, true), nil
}

func (q *Queue) List(actorID string, isAdmin bool, limit int) []JobSnapshot {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	q.evictExpiredLocked(time.Now())

	out := make([]JobSnapshot, 0, len(q.jobs))
	for _, e := range q.jobs {
		if canAccess(e.ownerID, actorID, isAdmin) {
			out = append(out, snapshotOf(e, false))
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func (q *Queue) Cancel(jobID, actorID string, isAdmin bool) (JobSnapshot, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	e, ok := q.jobs[jobID]
	if !ok {
		return JobSnapshot{}, ErrNotFound
	}
	if !canAccess(e.ownerID, actorID, isAdmin) {
		return JobSnapshot{}, ErrForbidden
	}
	switch e.status {
	case StatusQueued:
		for i, p := range q.pending {
			if p.id == jobID {
				q.pending = append(q.pending[:i], q.pending[i+1:]...)
				break
			}
		}
		now := time.Now().UTC()
		e.status = StatusCanceled
		e.finishedAt = &now
		e.errMsg = "canceled by user"
		e.payload = nil
		q.canceled++
	case StatusRunning:
		if e.cancel != nil {
			e.cancel()
		}
	}
	return snapshotOf(e, false), nil
}

func (q *Queue) Metrics() Metrics {
	q.mu.Lock()
	defer q.mu.Unlock()
	avg, p95 := calcLatencyStats(q.latenciesMS)
	return Metrics{
		Workers:      q.cfg.Workers,
		MaxQueueSize: q.cfg.MaxQueueSize,
		Queued:       len(q.pending),
		Running:      q.runningCnt,
		Submitted:    q.submitted,
		Completed:    q.completed,
		Failed:       q.failed,
		Canceled:     q.canceled,
		Rejected:     q.rejected,
		AvgElapsedMS: avg,
		P95ElapsedMS: p95,
	}
}

func (q *Queue) Close() {
	q.mu.Lock()
	if q.closed {
		q.mu.Unlock()
		return
	}
	q.closed = true
	for _, e := range q.jobs {
		if e.status == StatusRunning && e.cancel != nil {
			e.cancel()
		}
	}
	q.cond.Broadcast()
	q.mu.Unlock()
	q.wg.Wait()
}

func (q *Queue) workerLoop() {
	defer q.wg.Done()
	for {
		q.mu.Lock()
		for len(q.pending) == 0 && !q.closed {
			q.cond.Wait()
		}
		if q.closed && len(q.pending) == 0 {
			q.mu.Unlock()
			return
		}
		entry := q.pending[0]
		q.pending = q.pending[1:]
		now := time.Now().UTC()
		ctx, cancel := context.WithTimeout(context.Background(), q.cfg.JobTimeout)
		entry.status = StatusRunning
		entry.startedAt = &now
		entry.cancel = cancel
		payload := entry.payload
		entry.payload = nil
		q.runningCnt++
		q.mu.Unlock()

		t0 := time.Now()
		res, err := q.runner(ctx, entry.module, payload)
		elapsed := float64(time.Since(t0).Microseconds()) / 1000.0
		ctxErr := ctx.Err()
		cancel()

		q.mu.Lock()
		q.runningCnt--
		done := time.Now().UTC()
		entry.finishedAt = &done
		entry.elapsedMS = float64(int(elapsed*1000+0.5)) / 1000.0
		entry.cancel = nil
		if errors.Is(err, context.Canceled) || errors.Is(ctxErr, context.Canceled) {
			entry.status = StatusCanceled
			entry.errMsg = "canceled"
			q.canceled++
		} else if errors.Is(err, context.DeadlineExceeded) || errors.Is(ctxErr, context.DeadlineExceeded) {
			entry.status = StatusFailed
			entry.errMsg = "execution timeout exceeded"
			q.failed++
		} else if err != nil {
			entry.status = StatusFailed
			entry.errMsg = err.Error()
			q.failed++
		} else {
			entry.status = StatusCompleted
			entry.result = res
			q.completed++
			q.recordLatencyLocked(entry.elapsedMS)
		}
		q.mu.Unlock()
	}
}

func (q *Queue) recordLatencyLocked(ms float64) {
	const capSamples = 200
	if len(q.latenciesMS) >= capSamples {
		copy(q.latenciesMS, q.latenciesMS[1:])
		q.latenciesMS[capSamples-1] = ms
	} else {
		q.latenciesMS = append(q.latenciesMS, ms)
	}
}

func (q *Queue) evictExpiredLocked(now time.Time) {
	for id, e := range q.jobs {
		if e.finishedAt != nil && now.Sub(*e.finishedAt) > q.cfg.RetentionTTL {
			delete(q.jobs, id)
		}
	}
	if len(q.jobs) <= q.cfg.MaxStoredJobs {
		return
	}
	// Evict oldest finished jobs if over capacity
	finished := make([]*jobEntry, 0)
	for _, e := range q.jobs {
		if e.finishedAt != nil {
			finished = append(finished, e)
		}
	}
	sort.Slice(finished, func(i, j int) bool {
		return finished[i].finishedAt.Before(*finished[j].finishedAt)
	})
	excess := len(q.jobs) - q.cfg.MaxStoredJobs
	for i := 0; i < excess && i < len(finished); i++ {
		delete(q.jobs, finished[i].id)
	}
}

func canAccess(ownerID, actorID string, isAdmin bool) bool {
	if isAdmin || actorID == "service" || ownerID == "service" {
		return true
	}
	return ownerID == actorID
}

func snapshotOf(e *jobEntry, includeResult bool) JobSnapshot {
	snap := JobSnapshot{
		ID:         e.id,
		Module:     e.module,
		OwnerID:    e.ownerID,
		Priority:   e.priority.String(),
		Status:     e.status,
		CreatedAt:  e.createdAt,
		StartedAt:  e.startedAt,
		FinishedAt: e.finishedAt,
		ElapsedMS:  e.elapsedMS,
		Error:      e.errMsg,
	}
	if includeResult {
		snap.Result = e.result
	}
	return snap
}

func calcLatencyStats(samples []float64) (float64, float64) {
	if len(samples) == 0 {
		return 0, 0
	}
	cp := make([]float64, len(samples))
	copy(cp, samples)
	sort.Float64s(cp)
	var sum float64
	for _, v := range cp {
		sum += v
	}
	avg := float64(int((sum/float64(len(cp)))*1000+0.5)) / 1000.0
	idx := int(float64(len(cp)-1) * 0.95)
	p95 := float64(int(cp[idx]*1000+0.5)) / 1000.0
	return avg, p95
}
