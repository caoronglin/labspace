package httpapi

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"labspace.local/go-core/internal/guard"
)

func TestBioToolsHTTPAPI(t *testing.T) {
	srv := &Server{
		ServiceToken: "test-biotools-token-2026",
	}

	// 1. Unauthenticated request must be rejected with 401
	reqAnon := httptest.NewRequest(http.MethodGet, "/v1/biotools/meta", nil)
	recAnon := httptest.NewRecorder()
	srv.ServeHTTP(recAnon, reqAnon)
	if recAnon.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous /v1/biotools/meta: got %d, want 401", recAnon.Code)
	}

	// 2. Service token can query /v1/biotools/meta and see all 23 native Go tools + security headers
	reqMeta := httptest.NewRequest(http.MethodGet, "/v1/biotools/meta", nil)
	reqMeta.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	recMeta := httptest.NewRecorder()
	srv.ServeHTTP(recMeta, reqMeta)
	if recMeta.Code != http.StatusOK {
		t.Fatalf("GET /v1/biotools/meta: got %d (%s), want 200", recMeta.Code, recMeta.Body.String())
	}
	if recMeta.Header().Get("X-BioTools-Engine") != "labgo-golang" {
		t.Fatalf("missing X-BioTools-Engine header: %q", recMeta.Header().Get("X-BioTools-Engine"))
	}
	if recMeta.Header().Get("X-Content-Type-Options") != "nosniff" ||
		recMeta.Header().Get("X-Frame-Options") != "DENY" ||
		recMeta.Header().Get("Referrer-Policy") != "strict-origin-when-cross-origin" ||
		recMeta.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("missing security headers: %+v", recMeta.Header())
	}
	var meta struct {
		OK   bool `json:"ok"`
		Info struct {
			Engine       string   `json:"engine"`
			ZeroJVM      bool     `json:"zero_jvm"`
			Capabilities []string `json:"capabilities"`
		} `json:"info"`
		Queue struct {
			Workers      int `json:"workers"`
			MaxQueueSize int `json:"max_queue_size"`
		} `json:"queue"`
	}
	if err := json.Unmarshal(recMeta.Body.Bytes(), &meta); err != nil {
		t.Fatalf("invalid meta JSON: %v", err)
	}
	if !meta.OK || meta.Info.Engine != "labgo-golang" || !meta.Info.ZeroJVM || len(meta.Info.Capabilities) != 23 || meta.Queue.Workers < 2 {
		t.Fatalf("unexpected meta payload (want 23 capabilities + queue): %+v", meta)
	}

	// 3. POST /v1/biotools/tbtools/fasta-stats
	body := `{"fasta":">seq1\nATGCATGCGCGC\n>seq2\nATATAT\n"}`
	reqStats := httptest.NewRequest(http.MethodPost, "/v1/biotools/tbtools/fasta-stats", bytes.NewBufferString(body))
	reqStats.Header.Set("Content-Type", "application/json")
	reqStats.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	recStats := httptest.NewRecorder()
	srv.ServeHTTP(recStats, reqStats)
	if recStats.Code != http.StatusOK {
		t.Fatalf("POST fasta-stats: got %d (%s), want 200", recStats.Code, recStats.Body.String())
	}
	if !strings.Contains(recStats.Body.String(), `"engine":"labgo-golang"`) || !strings.Contains(recStats.Body.String(), `"n50":12`) {
		t.Fatalf("unexpected fasta-stats response: %s", recStats.Body.String())
	}

	// 4. POST /v1/biotools/cloning/parse-gjson (raw GJSON direct read)
	gjsonReq := `{"content":"{\"name\":\"pLab-GFP\",\"topology\":\"circular\",\"sequence\":\"ATGGAATTCGCTAGCGGATCCATGCATGC\",\"features\":[{\"name\":\"MCS\",\"type\":\"misc_feature\",\"start\":4,\"end\":21,\"strand\":1}]}"}`
	reqGJSON := httptest.NewRequest(http.MethodPost, "/v1/biotools/cloning/parse-gjson", bytes.NewBufferString(gjsonReq))
	reqGJSON.Header.Set("Content-Type", "application/json")
	reqGJSON.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	recGJSON := httptest.NewRecorder()
	srv.ServeHTTP(recGJSON, reqGJSON)
	if recGJSON.Code != http.StatusOK || !strings.Contains(recGJSON.Body.String(), `"format":"gjson"`) {
		t.Fatalf("POST parse-gjson: got %d (%s)", recGJSON.Code, recGJSON.Body.String())
	}

	// 5. POST /v1/biotools/cloning/ai-design
	aiReq := `{"sequence":"ATGGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCGCTAGCAGGTTCCGG","task":"design_sgrna"}`
	reqAI := httptest.NewRequest(http.MethodPost, "/v1/biotools/cloning/ai-design", bytes.NewBufferString(aiReq))
	reqAI.Header.Set("Content-Type", "application/json")
	reqAI.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	recAI := httptest.NewRecorder()
	srv.ServeHTTP(recAI, reqAI)
	if recAI.Code != http.StatusOK || !strings.Contains(recAI.Body.String(), `"feature_to_apply"`) {
		t.Fatalf("POST ai-design: got %d (%s)", recAI.Code, recAI.Body.String())
	}

	// 6. POST /v1/biotools/ngs/fastq-upload (multipart .fastq.gz binary)
	var gz bytes.Buffer
	gw := gzip.NewWriter(&gz)
	_, _ = gw.Write([]byte("@r1\nATGCATGC\n+\nIIIIIIII\n@r2\nGCATGCAT\n+\nHHHHHHHH\n"))
	_ = gw.Close()
	var mp bytes.Buffer
	mw := multipart.NewWriter(&mp)
	fw, _ := mw.CreateFormFile("file", "sample.fastq.gz")
	_, _ = fw.Write(gz.Bytes())
	_ = mw.WriteField("limit", "1")
	_ = mw.Close()

	reqUp := httptest.NewRequest(http.MethodPost, "/v1/biotools/ngs/fastq-upload", &mp)
	reqUp.Header.Set("Content-Type", mw.FormDataContentType())
	reqUp.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	recUp := httptest.NewRecorder()
	srv.ServeHTTP(recUp, reqUp)
	if recUp.Code != http.StatusOK || !strings.Contains(recUp.Body.String(), `"total_reads":2`) || !strings.Contains(recUp.Body.String(), `"compressed":true`) {
		t.Fatalf("POST fastq-upload: got %d (%s)", recUp.Code, recUp.Body.String())
	}

	// 7. Unknown route returns 404, invalid payload returns 400
	req404 := httptest.NewRequest(http.MethodPost, "/v1/biotools/unknown/module", bytes.NewBufferString(`{}`))
	req404.Header.Set("Content-Type", "application/json")
	req404.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	rec404 := httptest.NewRecorder()
	srv.ServeHTTP(rec404, req404)
	if rec404.Code != http.StatusNotFound {
		t.Fatalf("unknown route: got %d, want 404", rec404.Code)
	}

	reqBad := httptest.NewRequest(http.MethodPost, "/v1/biotools/tbtools/protein-batch", bytes.NewBufferString(`{"fasta":""}`))
	reqBad.Header.Set("Content-Type", "application/json")
	reqBad.Header.Set("X-Lab-Service-Token", "test-biotools-token-2026")
	recBad := httptest.NewRecorder()
	srv.ServeHTTP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("empty protein-batch: got %d, want 400", recBad.Code)
	}
	if srv.BioQueue != nil {
		srv.BioQueue.Close()
	}
}

func TestBioToolsPerformanceQueueAndSecurity(t *testing.T) {
	srv := &Server{
		ServiceToken: "test-queue-token",
		BioLimiter:   guard.NewRateLimiter(60, 2), // Tight burst=2 to verify 429
	}
	defer func() {
		if srv.BioQueue != nil {
			srv.BioQueue.Close()
		}
	}()

	// 1. User Alice submits an async job via POST /v1/biotools/jobs
	jobPayload := `{"module":"/api/biotools/tbtools/fasta-stats","priority":"high","payload":{"fasta":">s1\nATGCGCGCATGC\n"}}`
	reqSub := httptest.NewRequest(http.MethodPost, "/v1/biotools/jobs", bytes.NewBufferString(jobPayload))
	reqSub.Header.Set("Content-Type", "application/json")
	reqSub.Header.Set("X-Lab-Service-Token", "test-queue-token")
	reqSub.Header.Set("X-Lab-Actor-ID", "alice")
	recSub := httptest.NewRecorder()
	srv.ServeHTTP(recSub, reqSub)
	if recSub.Code != http.StatusAccepted {
		t.Fatalf("POST /v1/biotools/jobs: got %d (%s), want 202", recSub.Code, recSub.Body.String())
	}
	var subResp struct {
		OK  bool `json:"ok"`
		Job struct {
			ID       string `json:"id"`
			Module   string `json:"module"`
			Priority string `json:"priority"`
			OwnerID  string `json:"owner_id"`
		} `json:"job"`
	}
	if err := json.Unmarshal(recSub.Body.Bytes(), &subResp); err != nil || !subResp.OK || subResp.Job.ID == "" {
		t.Fatalf("invalid submit response: %s", recSub.Body.String())
	}
	if subResp.Job.OwnerID != "alice" || subResp.Job.Priority != "high" || subResp.Job.Module != "tbtools/fasta-stats" {
		t.Fatalf("unexpected job metadata: %+v", subResp.Job)
	}

	// 2. Poll until completed as Alice
	var completed bool
	for i := 0; i < 40; i++ {
		reqGet := httptest.NewRequest(http.MethodGet, "/v1/biotools/jobs/"+subResp.Job.ID, nil)
		reqGet.Header.Set("X-Lab-Service-Token", "test-queue-token")
		reqGet.Header.Set("X-Lab-Actor-ID", "alice")
		recGet := httptest.NewRecorder()
		srv.ServeHTTP(recGet, reqGet)
		if recGet.Code == http.StatusOK && strings.Contains(recGet.Body.String(), `"status":"completed"`) {
			if !strings.Contains(recGet.Body.String(), `"n50":12`) {
				t.Fatalf("completed job missing expected n50 result: %s", recGet.Body.String())
			}
			completed = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !completed {
		t.Fatalf("queued job %s did not complete in time", subResp.Job.ID)
	}

	// 3. Anti-IDOR: User Bob must get 403 on Alice's job (both GET and cancel)
	reqBob := httptest.NewRequest(http.MethodGet, "/v1/biotools/jobs/"+subResp.Job.ID, nil)
	reqBob.Header.Set("X-Lab-Service-Token", "test-queue-token")
	reqBob.Header.Set("X-Lab-Actor-ID", "bob")
	recBob := httptest.NewRecorder()
	srv.ServeHTTP(recBob, reqBob)
	if recBob.Code != http.StatusForbidden {
		t.Fatalf("anti-IDOR GET by bob: got %d, want 403", recBob.Code)
	}

	reqBobCancel := httptest.NewRequest(http.MethodPost, "/v1/biotools/jobs/"+subResp.Job.ID+"/cancel", nil)
	reqBobCancel.Header.Set("X-Lab-Service-Token", "test-queue-token")
	reqBobCancel.Header.Set("X-Lab-Actor-ID", "bob")
	recBobCancel := httptest.NewRecorder()
	srv.ServeHTTP(recBobCancel, reqBobCancel)
	if recBobCancel.Code != http.StatusForbidden {
		t.Fatalf("anti-IDOR cancel by bob: got %d, want 403", recBobCancel.Code)
	}

	// 4. Admin can inspect Alice's job
	reqAdm := httptest.NewRequest(http.MethodGet, "/v1/biotools/jobs/"+subResp.Job.ID, nil)
	reqAdm.Header.Set("X-Lab-Service-Token", "test-queue-token")
	reqAdm.Header.Set("X-Lab-Actor-ID", "admin1")
	reqAdm.Header.Set("X-Lab-Actor-Admin", "1")
	recAdm := httptest.NewRecorder()
	srv.ServeHTTP(recAdm, reqAdm)
	if recAdm.Code != http.StatusOK {
		t.Fatalf("admin GET alice job: got %d, want 200", recAdm.Code)
	}

	// 5. Rate limiter: Alice already used 1 token; 2nd passes, 3rd returns 429 + Retry-After
	req2 := httptest.NewRequest(http.MethodPost, "/v1/biotools/tbtools/fasta-stats", bytes.NewBufferString(`{"fasta":">a\nATGC\n"}`))
	req2.Header.Set("X-Lab-Service-Token", "test-queue-token")
	req2.Header.Set("X-Lab-Actor-ID", "alice")
	rec2 := httptest.NewRecorder()
	srv.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("2nd burst call for alice: got %d, want 200", rec2.Code)
	}

	req3 := httptest.NewRequest(http.MethodPost, "/v1/biotools/tbtools/fasta-stats", bytes.NewBufferString(`{"fasta":">a\nATGC\n"}`))
	req3.Header.Set("X-Lab-Service-Token", "test-queue-token")
	req3.Header.Set("X-Lab-Actor-ID", "alice")
	rec3 := httptest.NewRecorder()
	srv.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusTooManyRequests {
		t.Fatalf("3rd burst call for alice: got %d, want 429", rec3.Code)
	}
	if rec3.Header().Get("Retry-After") == "" {
		t.Fatalf("429 response missing Retry-After header")
	}

	// 6. Queue metrics endpoint
	reqM := httptest.NewRequest(http.MethodGet, "/v1/biotools/jobs/metrics", nil)
	reqM.Header.Set("X-Lab-Service-Token", "test-queue-token")
	reqM.Header.Set("X-Lab-Actor-ID", "alice")
	recM := httptest.NewRecorder()
	srv.ServeHTTP(recM, reqM)
	if recM.Code != http.StatusOK || !strings.Contains(recM.Body.String(), `"completed":1`) {
		t.Fatalf("GET /v1/biotools/jobs/metrics: got %d (%s)", recM.Code, recM.Body.String())
	}
}
