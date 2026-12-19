"""Scheduled EventBridge Lambda: expire ACTIVE claims older than 120 minutes."""

from __future__ import annotations

import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(logging.INFO)

EVENT_TTL_SECONDS = 14 * 24 * 60 * 60

_ddb_client = None
_ddb_resource = None


def _get_client():
    global _ddb_client
    if _ddb_client is None:
        _ddb_client = boto3.client("dynamodb")
    return _ddb_client


def _get_resource():
    global _ddb_resource
    if _ddb_resource is None:
        _ddb_resource = boto3.resource("dynamodb")
    return _ddb_resource


def reset_clients() -> None:
    global _ddb_client, _ddb_resource
    _ddb_client = None
    _ddb_resource = None


def _write_event(event_type: str, message: str) -> None:
    now_epoch = int(time.time())
    _get_resource().Table(os.environ["EVENTS_TABLE"]).put_item(
        Item={
            "event_id": f"evt_{uuid.uuid4().hex[:12]}",
            "ts": datetime.now(timezone.utc).isoformat(),
            "type": event_type,
            "message": message,
            "ttl": now_epoch + EVENT_TTL_SECONDS,
        }
    )


def expire_claim(claim: dict[str, Any], now_iso: str) -> bool:
    """Atomically expire one ACTIVE claim and return its bundle to AVAILABLE."""
    claim_id = claim["claim_id"]
    bundle_id = claim["bundle_id"]
    request_id = claim["request_id"]
    qty = int(claim["qty"])

    req_item = _get_resource().Table(os.environ["REQUESTS_TABLE"]).get_item(Key={"request_id": request_id}).get("Item")
    if not req_item:
        return False

    current_alloc = int(req_item.get("qty_allocated", 0))
    new_alloc = max(0, current_alloc - qty)
    qty_needed = int(req_item["qty_needed"])
    if new_alloc == 0:
        new_req_status = "OPEN"
    elif new_alloc < qty_needed:
        new_req_status = "PARTIAL"
    elif new_alloc == qty_needed:
        new_req_status = "FULFILLED"
    else:
        new_req_status = "CHANGED"

    try:
        _get_client().transact_write_items(
            TransactItems=[
                {
                    "Update": {
                        "TableName": os.environ["CLAIMS_TABLE"],
                        "Key": {"claim_id": {"S": claim_id}},
                        "ConditionExpression": "#status = :active",
                        "UpdateExpression": "SET #status = :expired, updated_at = :now",
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":active": {"S": "ACTIVE"},
                            ":expired": {"S": "EXPIRED"},
                            ":now": {"S": now_iso},
                        },
                    }
                },
                {
                    "Update": {
                        "TableName": os.environ["BUNDLES_TABLE"],
                        "Key": {"bundle_id": {"S": bundle_id}},
                        "ConditionExpression": "#status = :claimed AND claim_id = :claim_id",
                        "UpdateExpression": (
                            "SET #status = :available, claimed_by = :null_val, "
                            "claim_id = :null_val, updated_at = :now, version = version + :inc"
                        ),
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":claimed": {"S": "CLAIMED"},
                            ":claim_id": {"S": claim_id},
                            ":available": {"S": "AVAILABLE"},
                            ":null_val": {"NULL": True},
                            ":now": {"S": now_iso},
                            ":inc": {"N": "1"},
                        },
                    }
                },
                {
                    "Update": {
                        "TableName": os.environ["REQUESTS_TABLE"],
                        "Key": {"request_id": {"S": request_id}},
                        "ConditionExpression": "qty_allocated = :expected_alloc",
                        "UpdateExpression": (
                            "SET qty_allocated = :new_alloc, #status = :new_status, "
                            "updated_at = :now, version = version + :inc"
                        ),
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":expected_alloc": {"N": str(current_alloc)},
                            ":new_alloc": {"N": str(new_alloc)},
                            ":new_status": {"S": new_req_status},
                            ":now": {"S": now_iso},
                            ":inc": {"N": "1"},
                        },
                    }
                },
            ]
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
            logger.info("Skipping claim %s due to concurrent update", claim_id)
            return False
        raise

    _write_event(
        "CLAIM_EXPIRED",
        f"Claim {claim_id[:10]} ({qty} items) expired for {claim.get('volunteer_name', 'volunteer')}; bundle is AVAILABLE again.",
    )
    return True


def lambda_handler(event: dict, context: Any) -> dict:
    """Scan for ACTIVE claims past expires_at and release them transactionally."""
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    claims_table = _get_resource().Table(os.environ["CLAIMS_TABLE"])
    items = claims_table.scan().get("Items", [])

    expired_count = 0
    for claim in items:
        if claim.get("status") != "ACTIVE":
            continue
        expires_raw = str(claim.get("expires_at", ""))
        if not expires_raw:
            continue
        try:
            expires_at = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
        except ValueError:
            continue
        if expires_at <= now:
            if expire_claim(claim, now_iso):
                expired_count += 1

    logger.info("Expirer finished: checked=%d expired=%d", len(items), expired_count)
    return {"checked": len(items), "expired": expired_count, "ts": now_iso}
