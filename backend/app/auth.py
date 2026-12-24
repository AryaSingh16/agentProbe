"""
Admin token authentication dependency for AgentProbe.
Uses X-Admin-Token header compared via hmac.compare_digest.
- If ADMIN_TOKEN is set: strictly require a matching X-Admin-Token header (401 otherwise).
- If ADMIN_TOKEN is unset and ENVIRONMENT=production: fail closed with 503.
- If ADMIN_TOKEN is unset outside production: allow (local dev and unmodified tests).
"""
import hmac
import os
from typing import Optional
from fastapi import Header, HTTPException, status


def is_live_llm_agent(agent_type: Optional[str]) -> bool:
    """Return True if an agent_type can invoke the live LLM provider."""
    if not agent_type:
        return False
    return agent_type.strip().lower() == "llm-live"


def require_admin_token(
    x_admin_token: Optional[str] = Header(default=None, alias="X-Admin-Token"),
) -> None:
    """Enforce ADMIN_TOKEN for privileged or cost-bearing endpoints."""
    expected = os.getenv("ADMIN_TOKEN", "").strip()
    env = os.getenv("ENVIRONMENT", "development").strip().lower()

    if not expected:
        if env == "production":
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Admin endpoint disabled: admin token is not configured.",
            )
        return

    if not x_admin_token or not hmac.compare_digest(x_admin_token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing admin token.",
        )
