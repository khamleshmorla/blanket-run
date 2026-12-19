"""Unit tests for Phase 0 /health endpoint."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

API_DIR = Path(__file__).resolve().parents[1] / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

import app  # noqa: E402


def _http_event(method: str, path: str, body: dict | None = None) -> dict:
    event = {
        "version": "2.0",
        "routeKey": f"{method} {path}",
        "rawPath": path,
        "rawQueryString": "",
        "headers": {"content-type": "application/json"},
        "requestContext": {
            "accountId": "000000000000",
            "apiId": "test-api",
            "http": {
                "method": method,
                "path": path,
                "protocol": "HTTP/1.1",
                "sourceIp": "127.0.0.1",
                "userAgent": "pytest",
            },
            "requestId": "req-health-1",
            "routeKey": f"{method} {path}",
            "stage": "$default",
        },
        "isBase64Encoded": False,
    }
    if body is not None:
        event["body"] = json.dumps(body)
    return event


def _lambda_context() -> SimpleNamespace:
    return SimpleNamespace(
        function_name="blanket-run-api",
        memory_limit_in_mb=256,
        invoked_function_arn="arn:aws:lambda:ap-south-1:000000000000:function:blanket-run-api",
        aws_request_id="req-health-1",
    )


def test_health_returns_ok() -> None:
    response = app.lambda_handler(_http_event("GET", "/health"), _lambda_context())
    assert response["statusCode"] == 200
    payload = json.loads(response["body"])
    assert payload["status"] == "ok"
    assert payload["service"] == "blanket-run-api"
    assert "timestamp" in payload
