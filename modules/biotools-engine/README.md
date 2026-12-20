# labspace-biotools

Zero-JVM, zero-CGO, zero-external-dependency Go bioinformatics engine extracted from **LabSpace**.

Includes **23 native concurrent modules** covering TBtools genomics/evolution, BioXMD molecular dynamics, OpenCloning / GJSON vector modeling, streaming `.fastq.gz` QC, and Sanger `.ab1` trace alignment — plus a **bounded priority performance queue** and **per-actor token-bucket rate limiter**.

## Quick Start

```bash
# Build single static binary
CGO_ENABLED=0 go build -o lab-biotools ./cmd/lab-biotools

# List all 23 modules
./lab-biotools list

# Run offline CLI computation
echo '{"fasta":">s1\nATGCGCGCATGC\n"}' | ./lab-biotools run tbtools/fasta-stats

# Start standalone HTTP API + Priority Queue Server
./lab-biotools serve --addr :8095 --workers 4 --rpm 240 --burst 60
```

## HTTP API Endpoints

- `GET /healthz` — Health check
- `GET /v1/meta` — Engine metadata, 23 capabilities & live queue metrics
- `POST /v1/run/{module}` — Synchronous execution (e.g. `POST /v1/run/tbtools/fasta-stats`)
- `POST /v1/jobs` — Submit async job to priority worker pool (`high` / `normal` / `low`)
- `GET /v1/jobs` — List caller-scoped jobs + queue telemetry
- `GET /v1/jobs/metrics` — Avg / P95 latency & worker pool stats
- `GET /v1/jobs/{id}` — Inspect job result (owner-isolated, anti-IDOR `403`)
- `POST /v1/jobs/{id}/cancel` — Cancel queued/running job

## Security Built-In

- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cache-Control: no-store`
- Per-actor bounded-memory token-bucket rate limiting (`429` + `Retry-After`)
- Strict 64 MiB gzip decompression bomb guard on FASTQ streams
- Optional `--token` bearer/header authentication + `X-Actor-ID` owner isolation
