"""Structured API error definitions and helpers."""

from __future__ import annotations

import json
from aws_lambda_powertools.event_handler import Response, content_types


class ApiError(Exception):
    """Domain error mapped to a consistent HTTP JSON envelope."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message

    def to_response(self) -> Response:
        return Response(
            status_code=self.status_code,
            content_type=content_types.APPLICATION_JSON,
            body=json.dumps({"error": {"code": self.code, "message": self.message}}),
        )
