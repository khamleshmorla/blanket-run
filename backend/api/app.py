"""Blanket Run HTTP API Lambda handler (Phase 0: /health)."""

from __future__ import annotations

import os
from datetime import datetime, timezone

from aws_lambda_powertools import Logger, Tracer
from aws_lambda_powertools.event_handler import APIGatewayHttpResolver, CORSConfig
from aws_lambda_powertools.logging import correlation_paths
from aws_lambda_powertools.utilities.typing import LambdaContext

logger = Logger()
tracer = Tracer()

cors_config = CORSConfig(
    allow_origin=os.getenv("FRONTEND_ORIGIN") or "http://localhost:5173",
    extra_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_headers=["Content-Type", "Authorization", "X-Idempotency-Key", "X-Demo-Token"],
    max_age=300,
)

app = APIGatewayHttpResolver(cors=cors_config)


@app.get("/health")
@tracer.capture_method
def health() -> dict:
    """Basic health endpoint confirming the API Lambda is live."""
    return {
        "status": "ok",
        "service": "blanket-run-api",
        "stage": os.getenv("STAGE", "dev"),
        "region": os.getenv("AWS_REGION", "local"),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@logger.inject_lambda_context(correlation_id_path=correlation_paths.API_GATEWAY_HTTP)
@tracer.capture_lambda_handler
def lambda_handler(event: dict, context: LambdaContext) -> dict:
    """AWS Lambda entry point."""
    return app.resolve(event, context)
