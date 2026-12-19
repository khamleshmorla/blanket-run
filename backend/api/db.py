"""DynamoDB helpers for Blanket Run API."""

from __future__ import annotations

import os
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import boto3

EVENT_TTL_SECONDS = 14 * 24 * 60 * 60  # 14 days

_dynamodb_resource = None
_dynamodb_client = None


def get_dynamodb_resource():
    global _dynamodb_resource
    if _dynamodb_resource is None:
        _dynamodb_resource = boto3.resource("dynamodb")
    return _dynamodb_resource


def get_dynamodb_client():
    global _dynamodb_client
    if _dynamodb_client is None:
        _dynamodb_client = boto3.client("dynamodb")
    return _dynamodb_client


def reset_clients() -> None:
    """Reset cached boto3 clients (used by unit tests with moto)."""
    global _dynamodb_resource, _dynamodb_client
    _dynamodb_resource = None
    _dynamodb_client = None


def table_name(env_key: str) -> str:
    return os.environ[env_key]


def bundles_table():
    return get_dynamodb_resource().Table(table_name("BUNDLES_TABLE"))


def requests_table():
    return get_dynamodb_resource().Table(table_name("REQUESTS_TABLE"))


def claims_table():
    return get_dynamodb_resource().Table(table_name("CLAIMS_TABLE"))


def events_table():
    return get_dynamodb_resource().Table(table_name("EVENTS_TABLE"))


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def to_decimal(value: float | int) -> Decimal:
    return Decimal(str(value))


def from_dynamodb(value: Any) -> Any:
    """Recursively convert DynamoDB Decimals to int/float for JSON serialization."""
    if isinstance(value, list):
        return [from_dynamodb(item) for item in value]
    if isinstance(value, dict):
        return {k: from_dynamodb(v) for k, v in value.items()}
    if isinstance(value, Decimal):
        if value % 1 == 0:
            return int(value)
        return float(value)
    return value


def write_event(event_type: str, message: str) -> dict[str, Any]:
    """Append an activity feed event with a TTL attribute."""
    now_epoch = int(time.time())
    item = {
        "event_id": new_id("evt"),
        "ts": utc_now_iso(),
        "type": event_type,
        "message": message,
        "ttl": now_epoch + EVENT_TTL_SECONDS,
    }
    events_table().put_item(Item=item)
    return item
