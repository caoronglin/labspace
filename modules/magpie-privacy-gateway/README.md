# magpie-privacy-gateway

Standalone fail-closed LLM privacy-masking proxy configuration and Nginx security headers bundle extracted from **LabSpace**.

## Security Guarantees

- `redactFailClosed: true` — Refuses to forward prompts upstream if the redaction engine is unavailable
- `redactSecrets: true` & `redactPersonalData: true` — Automatically strips API keys, tokens, emails, and PII before external LLM calls
- `unmaskedProviders: ["ollama", "local-vllm"]` — Keeps local LAN inference zero-overhead while protecting cloud API calls
- Companion `nginx-security-headers.conf` enforcing `X-Content-Type-Options`, `Content-Security-Policy`, `Referrer-Policy`, and `Permissions-Policy`

## Verify & Run

```bash
python3 scripts/verify-config.py
UPSTREAM_LLM_API_KEY="your-key" docker compose up -d
```
