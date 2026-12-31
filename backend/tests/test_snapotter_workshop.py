"""Isolated contract, multipart order and owner-only result regression."""
from __future__ import annotations

import json
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from app import snapotter
from app.routers import snapotter as router


def test_real_contract_shapes():
    def contract(file_type, description="", required=None):
        return {"multipart/form-data": {"schema": {"properties": {"file": {"type": file_type, "description": description}}, "required": required or ["file"]}}}
    assert snapotter._input_contract(contract("string"), "compress")["maxFiles"] == 1
    assert snapotter._input_contract(contract("array", "2-20 PDF files"), "merge-pdf") == {"inputMode": "multiple", "minFiles": 2, "maxFiles": 20}
    assert snapotter._input_contract(contract("array"), "replace-audio")["minFiles"] == 2
    assert snapotter._input_contract(contract("string", required=["file", "watermark"]), "watermark-image")["inputMode"] == "unsupported"
    assert snapotter._input_contract({"application/json": {}}, "qr-generate")["inputMode"] == "unsupported"
    for raw in ("//evil.example.com/x", "/api/v1/files/../private", "/api/v1/files/%2e%2e/private", "/api/v1/files/%5csecret"):
        with pytest.raises(ValueError):
            snapotter.resolve_download(raw)


def test_submit_order_and_owner_only_download(monkeypatch):
    user = {"sub": "fixture-A", "roles": []}
    recorded = []
    async def catalogue():
        return [{"section":"pdf","id":"merge-pdf","inputMode":"multiple","minFiles":2,"maxFiles":20},
                {"section":"pdf","id":"sign-pdf","inputMode":"unsupported","minFiles":0,"maxFiles":0}]
    async def submit(section, tool, files, settings):
        recorded.append((section,tool,files,json.loads(settings)))
        return {"jobId":"fixture-merge","status":"queued"}
    async def status(job):
        return {"jobId":job,"status":"completed","result":{"downloadUrl":"/api/v1/files/fixture.pdf","metadata":{"url":"/api/v1/files/not-a-result.pdf"}}}
    async def download(url):
        return b"fixture PDF","merged.pdf"
    monkeypatch.setattr(snapotter,"get_tool_catalog",catalogue)
    monkeypatch.setattr(snapotter,"submit_files",submit)
    monkeypatch.setattr(snapotter,"job_status",status)
    monkeypatch.setattr(snapotter,"download",download)
    monkeypatch.setattr(router,"_SNAPOTTER_JOB_OWNERS",{})
    monkeypatch.setattr(router,"_SNAPOTTER_RESULT_OWNERS",{})
    app=FastAPI()
    app.include_router(router.router)
    app.dependency_overrides[router.require_user]=lambda:dict(user)
    app.dependency_overrides[router.require_csrf]=lambda:None
    client=TestClient(app)
    endpoint="/api/snapotter/run?section=pdf&tool_id=merge-pdf"
    files=[("file",("second.pdf",b"second","application/pdf")),("file",("first.pdf",b"first","application/pdf"))]
    assert client.post(endpoint,files=files[:1]).status_code==400
    assert client.post(endpoint,files=files,data={"settings_json":"[]"}).status_code==400
    assert client.post(endpoint.replace("merge-pdf","sign-pdf"),files=files).status_code==400
    assert not recorded
    assert client.post(endpoint,files=files,data={"settings_json":'{"collate":true}'}).status_code==200
    assert [x[0] for x in recorded[0][2]]==["second.pdf","first.pdf"]
    assert recorded[0][3]=={"collate":True}
    path="/api/snapotter/jobs/fixture-merge"
    dl="/api/snapotter/download?url=/api/v1/files/fixture.pdf"
    assert client.get(dl).status_code==404
    assert client.get(path).status_code==200
    assert client.get(dl).content==b"fixture PDF"
    assert client.get("/api/snapotter/download?url=/api/v1/files/not-a-result.pdf").status_code==404
    user["sub"]="fixture-B"
    assert client.get(path).status_code==404
    assert client.get(dl).status_code==404
    assert client.get("/api/snapotter/pipelines").status_code==403
