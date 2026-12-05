"""门户 OIDC 客户端：发现、授权码 + PKCE 流程、token 交换、JWKS 签名校验。"""
from __future__ import annotations

import base64
import hashlib
import secrets
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt
from jwt import PyJWKClient

from .config import get_settings


@dataclass
class OidcDiscovery:
    issuer: str
    authorization_endpoint: str
    token_endpoint: str
    userinfo_endpoint: str
    jwks_uri: str
    end_session_endpoint: str = ""


class OidcError(RuntimeError):
    pass


class PortalOidcClient:
    def __init__(self) -> None:
        self._discoveries: dict[str, OidcDiscovery] = {}
        self._jwks_clients: dict[str, PyJWKClient] = {}

    # ---------------------------------------------------------------- 发现
    def discovery(self, force: bool = False, issuer: str | None = None) -> OidcDiscovery:
        settings = get_settings()
        base = (issuer or settings.oidc_issuer).rstrip("/")
        if not force and base in self._discoveries:
            return self._discoveries[base]
        try:
            resp = httpx.get(f"{base}/.well-known/openid-configuration", timeout=10.0, verify=settings.oidc_verify_tls)
            resp.raise_for_status()
            doc: dict[str, Any] = resp.json()
        except Exception as exc:  # pragma: no cover - 网络异常
            raise OidcError(f"OIDC 发现失败: {exc}") from exc
        discovery = OidcDiscovery(
            issuer=doc.get("issuer", base),
            authorization_endpoint=settings.oidc_authorization_endpoint or doc.get("authorization_endpoint", ""),
            token_endpoint=settings.oidc_token_endpoint or doc.get("token_endpoint", ""),
            userinfo_endpoint=settings.oidc_userinfo_endpoint or doc.get("userinfo_endpoint", ""),
            jwks_uri=settings.oidc_jwks_uri or doc.get("jwks_uri", ""),
            end_session_endpoint=doc.get("end_session_endpoint", ""),
        )
        self._discoveries[base] = discovery
        return discovery

    def jwks_client(self, issuer: str | None = None, *, force: bool = False) -> PyJWKClient:
        settings = get_settings()
        key = (issuer or settings.oidc_issuer).rstrip("/")
        if force or key not in self._jwks_clients:
            self._jwks_clients[key] = PyJWKClient(self.discovery(issuer=key).jwks_uri, cache_keys=True)
        return self._jwks_clients[key]

    # ---------------------------------------------------------------- PKCE
    @staticmethod
    def make_pkce() -> tuple[str, str]:
        verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(verifier.encode("ascii")).digest()
        challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
        return verifier, challenge

    # ---------------------------------------------------------------- 授权
    def build_authorization_url(
        self,
        state: str,
        code_challenge: str,
        redirect_uri: str | None = None,
        issuer: str | None = None,
    ) -> str:
        settings = get_settings()
        disc = self.discovery(issuer=issuer)
        params = {
            "client_id": settings.oidc_client_id,
            "response_type": "code",
            "scope": settings.oidc_scopes,
            "redirect_uri": redirect_uri or settings.oidc_redirect_uri,
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "nonce": state,
        }
        return f"{disc.authorization_endpoint}?{urlencode(params)}"

    # ---------------------------------------------------------------- token
    def exchange_code(
        self,
        code: str,
        code_verifier: str,
        redirect_uri: str | None = None,
        issuer: str | None = None,
    ) -> dict[str, Any]:
        settings = get_settings()
        disc = self.discovery(issuer=issuer)
        data = {
            "client_id": settings.oidc_client_id,
            "client_secret": settings.oidc_client_secret,
            "code": code,
            "code_verifier": code_verifier,
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri or settings.oidc_redirect_uri,
        }
        try:
            resp = httpx.post(disc.token_endpoint, data=data, timeout=20.0, verify=settings.oidc_verify_tls)
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPStatusError as exc:
            detail = exc.response.text[:500]
            raise OidcError(f"token 交换失败: HTTP {exc.response.status_code} {detail}") from exc
        except Exception as exc:  # pragma: no cover
            raise OidcError(f"token 交换异常: {exc}") from exc

    # ---------------------------------------------------------------- 校验
    def verify_id_token(self, id_token: str, issuer: str | None = None) -> dict[str, Any]:
        settings = get_settings()

        def decode(signing_key) -> dict[str, Any]:
            return jwt.decode(
                id_token,
                signing_key.key,
                algorithms=["RS256", "ES256", "PS256"],
                audience=settings.oidc_client_id,
                # 校验 issuer：否则其它租户/身份提供方签发的令牌也能通过
                issuer=self.discovery(issuer=issuer).issuer,
                options={"verify_exp": True},
            )

        try:
            signing_key = self.jwks_client(issuer).get_signing_key_from_jwt(id_token)
            return decode(signing_key)
        except (jwt.InvalidSignatureError, jwt.PyJWKClientError) as exc:
            # LabGo 重启会生成新的 RSA 密钥；PyJWKClient 默认缓存 JWKS 300 秒。
            # 同一 kid 下的签名不匹配时强制换一个客户端重取一次，避免整个
            # 缓存窗口内所有 SSO 回调都 502。其它校验错误不重试。
            try:
                signing_key = self.jwks_client(issuer, force=True).get_signing_key_from_jwt(id_token)
                return decode(signing_key)
            except Exception as retry_exc:
                raise OidcError(f"id_token 校验失败（JWKS 刷新后仍失败）：{retry_exc}") from exc
        except Exception as exc:
            raise OidcError(f"id_token 校验失败: {exc}") from exc

    def fetch_userinfo(self, access_token: str, issuer: str | None = None) -> dict[str, Any]:
        settings = get_settings()
        disc = self.discovery(issuer=issuer)
        try:
            resp = httpx.get(
                disc.userinfo_endpoint,
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=20.0,
                verify=settings.oidc_verify_tls,
            )
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:
            raise OidcError(f"userinfo 获取失败: {exc}") from exc

    # ---------------------------------------------------------------- 注销
    def end_session_url(self, redirect_uri: str | None = None, issuer: str | None = None) -> str:
        settings = get_settings()
        disc = self.discovery(issuer=issuer)
        if not disc.end_session_endpoint:
            return ""
        params = {
            "client_id": settings.oidc_client_id,
            "post_logout_redirect_uri": redirect_uri or settings.public_url + "/api/v1/auth/logout",
        }
        return f"{disc.end_session_endpoint}?{urlencode(params)}"


client = PortalOidcClient()
