"""Atomic DynamoDB transaction logic for claiming, releasing, delivering, and acknowledging."""

from __future__ import annotations

import hashlib
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import ClientError

import db
import notify
from errors import ApiError

CLAIM_EXPIRY_MINUTES = 120


def derive_claim_id(idempotency_key: str) -> str:
    """Deterministic claim_id from idempotency_key so retries never duplicate."""
    digest = hashlib.sha256(idempotency_key.encode("utf-8")).hexdigest()[:24]
    return f"clm_{digest}"


def _now_and_expiry() -> tuple[str, str]:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=CLAIM_EXPIRY_MINUTES)
    return now.isoformat(), expires.isoformat()


def _cancellation_codes(exc: ClientError) -> list[str]:
    reasons = exc.response.get("CancellationReasons") or []
    return [r.get("Code", "None") for r in reasons]


def claim_bundle(
    bundle_id: str,
    request_id: str,
    volunteer_name: str,
    idempotency_key: str,
) -> tuple[dict[str, Any], bool]:
    """Atomically claim a bundle for a shelter request.

    Returns (claim_item, created_bool). If created_bool is False, this was an
    idempotent retry and the existing claim is returned.
    """
    claim_id = derive_claim_id(idempotency_key)

    # Fast-path idempotency check
    existing_claim = db.claims_table().get_item(Key={"claim_id": claim_id}).get("Item")
    if existing_claim:
        return existing_claim, False

    bundle = db.bundles_table().get_item(Key={"bundle_id": bundle_id}).get("Item")
    if not bundle:
        raise ApiError(404, "NOT_FOUND", f"Bundle {bundle_id} not found")

    request_item = db.requests_table().get_item(Key={"request_id": request_id}).get("Item")
    if not request_item:
        raise ApiError(404, "NOT_FOUND", f"Request {request_id} not found")

    if bundle.get("status") != "AVAILABLE":
        raise ApiError(409, "ALREADY_CLAIMED", "This bundle has already been claimed.")

    req_status = request_item.get("status")
    if req_status not in ("OPEN", "PARTIAL"):
        raise ApiError(409, "REQUEST_CLOSED", f"Request is currently {req_status} and cannot accept new claims.")

    if bundle.get("item_type") != request_item.get("item_type"):
        raise ApiError(
            400,
            "VALIDATION_ERROR",
            f"Bundle item_type ({bundle.get('item_type')}) does not match request item_type ({request_item.get('item_type')}).",
        )

    bundle_qty = int(bundle["qty"])
    qty_needed = int(request_item["qty_needed"])
    qty_allocated = int(request_item.get("qty_allocated", 0))
    if qty_allocated + bundle_qty > qty_needed:
        remaining = max(0, qty_needed - qty_allocated)
        raise ApiError(
            409,
            "OVER_ALLOCATION",
            f"Bundle of {bundle_qty} exceeds remaining need ({remaining}).",
        )

    new_allocated = qty_allocated + bundle_qty
    new_req_status = "FULFILLED" if new_allocated == qty_needed else "PARTIAL"
    now_iso, expires_iso = _now_and_expiry()

    claim_item = {
        "claim_id": claim_id,
        "bundle_id": bundle_id,
        "request_id": request_id,
        "volunteer_name": volunteer_name,
        "qty": bundle_qty,
        "status": "ACTIVE",
        "created_at": now_iso,
        "updated_at": now_iso,
        "expires_at": expires_iso,
        "idempotency_key": idempotency_key,
    }

    client = db.get_dynamodb_client()
    bundles_name = os.environ["BUNDLES_TABLE"]
    requests_name = os.environ["REQUESTS_TABLE"]
    claims_name = os.environ["CLAIMS_TABLE"]

    try:
        client.transact_write_items(
            TransactItems=[
                {
                    "Update": {
                        "TableName": bundles_name,
                        "Key": {"bundle_id": {"S": bundle_id}},
                        "ConditionExpression": "#status = :available",
                        "UpdateExpression": (
                            "SET #status = :claimed, claimed_by = :volunteer, "
                            "claim_id = :claim_id, updated_at = :now, version = version + :inc"
                        ),
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":available": {"S": "AVAILABLE"},
                            ":claimed": {"S": "CLAIMED"},
                            ":volunteer": {"S": volunteer_name},
                            ":claim_id": {"S": claim_id},
                            ":now": {"S": now_iso},
                            ":inc": {"N": "1"},
                        },
                    }
                },
                {
                    "Update": {
                        "TableName": requests_name,
                        "Key": {"request_id": {"S": request_id}},
                        "ConditionExpression": (
                            "qty_allocated = :expected_alloc AND "
                            "qty_allocated <= :max_alloc AND "
                            "#status IN (:open, :partial) AND "
                            "item_type = :item_type"
                        ),
                        "UpdateExpression": (
                            "SET qty_allocated = qty_allocated + :qty, #status = :new_status, "
                            "updated_at = :now, version = version + :inc"
                        ),
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":expected_alloc": {"N": str(qty_allocated)},
                            ":max_alloc": {"N": str(qty_needed - bundle_qty)},
                            ":open": {"S": "OPEN"},
                            ":partial": {"S": "PARTIAL"},
                            ":item_type": {"S": str(bundle["item_type"])},
                            ":qty": {"N": str(bundle_qty)},
                            ":new_status": {"S": new_req_status},
                            ":now": {"S": now_iso},
                            ":inc": {"N": "1"},
                        },
                    }
                },
                {
                    "Put": {
                        "TableName": claims_name,
                        "Item": {
                            "claim_id": {"S": claim_id},
                            "bundle_id": {"S": bundle_id},
                            "request_id": {"S": request_id},
                            "volunteer_name": {"S": volunteer_name},
                            "qty": {"N": str(bundle_qty)},
                            "status": {"S": "ACTIVE"},
                            "created_at": {"S": now_iso},
                            "updated_at": {"S": now_iso},
                            "expires_at": {"S": expires_iso},
                            "idempotency_key": {"S": idempotency_key},
                        },
                        "ConditionExpression": "attribute_not_exists(claim_id)",
                    }
                },
            ]
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "TransactionCanceledException":
            raise
        codes = _cancellation_codes(exc)
        # Item 2: duplicate idempotency_key raced
        if len(codes) > 2 and codes[2] == "ConditionalCheckFailed":
            existing_claim = db.claims_table().get_item(Key={"claim_id": claim_id}).get("Item")
            if existing_claim:
                return existing_claim, False
        # Item 0: bundle already claimed
        if len(codes) > 0 and codes[0] == "ConditionalCheckFailed":
            raise ApiError(409, "ALREADY_CLAIMED", "Someone just claimed this bundle.") from exc
        # Item 1: request state/allocation changed concurrently
        if len(codes) > 1 and codes[1] == "ConditionalCheckFailed":
            fresh_req = db.requests_table().get_item(Key={"request_id": request_id}).get("Item") or {}
            fresh_status = fresh_req.get("status")
            if fresh_status not in ("OPEN", "PARTIAL"):
                raise ApiError(
                    409, "REQUEST_CLOSED", f"Request is now {fresh_status} and cannot accept claims."
                ) from exc
            if fresh_req.get("item_type") != bundle.get("item_type"):
                raise ApiError(
                    400, "VALIDATION_ERROR", "Request item_type changed and no longer matches this bundle."
                ) from exc
            raise ApiError(
                409, "OVER_ALLOCATION", "Request no longer has enough remaining need for this bundle."
            ) from exc
        raise ApiError(409, "ALREADY_CLAIMED", "Concurrent update conflict — please retry.") from exc

    db.write_event(
        "BUNDLE_CLAIMED",
        f"{volunteer_name} claimed {bundle_qty} {bundle['item_type']}(s) from {bundle['point_name']} for {request_item['shelter_name']}.",
    )
    notify.publish_alert(
        "BUNDLE_CLAIMED",
        f"Blanket Run: {bundle_qty} {bundle['item_type']}(s) claimed",
        {
            "claim_id": claim_id,
            "bundle_id": bundle_id,
            "request_id": request_id,
            "volunteer_name": volunteer_name,
            "qty": bundle_qty,
            "point_name": bundle["point_name"],
            "shelter_name": request_item["shelter_name"],
        },
    )
    return claim_item, True


def release_claim(claim_id: str, target_status: str = "RELEASED") -> dict[str, Any]:
    """Atomically release (or expire) a claim, returning the bundle to AVAILABLE.

    Reused by both POST /claims/{id}/release and the Phase 3 expirer Lambda.
    """
    if target_status not in ("RELEASED", "EXPIRED"):
        raise ValueError("target_status must be RELEASED or EXPIRED")

    claim = db.claims_table().get_item(Key={"claim_id": claim_id}).get("Item")
    if not claim:
        raise ApiError(404, "NOT_FOUND", f"Claim {claim_id} not found")

    if claim.get("status") not in ("ACTIVE", "NEEDS_REVIEW"):
        raise ApiError(409, "VALIDATION_ERROR", f"Claim is already {claim.get('status')}.")

    bundle_id = claim["bundle_id"]
    request_id = claim["request_id"]
    qty = int(claim["qty"])

    request_item = db.requests_table().get_item(Key={"request_id": request_id}).get("Item")
    if not request_item:
        raise ApiError(404, "NOT_FOUND", f"Request {request_id} not found")

    current_alloc = int(request_item.get("qty_allocated", 0))
    new_alloc = max(0, current_alloc - qty)
    qty_needed = int(request_item["qty_needed"])
    if new_alloc == 0:
        new_req_status = "OPEN"
    elif new_alloc < qty_needed:
        new_req_status = "PARTIAL"
    elif new_alloc == qty_needed:
        new_req_status = "FULFILLED"
    else:
        new_req_status = "CHANGED"

    now_iso = db.utc_now_iso()
    client = db.get_dynamodb_client()

    try:
        client.transact_write_items(
            TransactItems=[
                {
                    "Update": {
                        "TableName": os.environ["CLAIMS_TABLE"],
                        "Key": {"claim_id": {"S": claim_id}},
                        "ConditionExpression": "#status IN (:active, :review)",
                        "UpdateExpression": "SET #status = :target, updated_at = :now",
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":active": {"S": "ACTIVE"},
                            ":review": {"S": "NEEDS_REVIEW"},
                            ":target": {"S": target_status},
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
            raise ApiError(409, "VALIDATION_ERROR", "Claim could not be released due to a concurrent update.") from exc
        raise

    event_type = "CLAIM_EXPIRED" if target_status == "EXPIRED" else "CLAIM_RELEASED"
    verb = "expired" if target_status == "EXPIRED" else "was released by"
    db.write_event(
        event_type,
        f"Claim {claim_id[:10]} ({qty} items) {verb} {claim['volunteer_name']}; bundle is AVAILABLE again.",
    )
    claim["status"] = target_status
    claim["updated_at"] = now_iso
    return claim


def deliver_claim(claim_id: str) -> dict[str, Any]:
    """Atomically mark a claim and its bundle as DELIVERED."""
    claim = db.claims_table().get_item(Key={"claim_id": claim_id}).get("Item")
    if not claim:
        raise ApiError(404, "NOT_FOUND", f"Claim {claim_id} not found")

    if claim.get("status") not in ("ACTIVE", "NEEDS_REVIEW"):
        raise ApiError(409, "VALIDATION_ERROR", f"Claim cannot be delivered from status {claim.get('status')}.")

    now_iso = db.utc_now_iso()
    client = db.get_dynamodb_client()
    try:
        client.transact_write_items(
            TransactItems=[
                {
                    "Update": {
                        "TableName": os.environ["CLAIMS_TABLE"],
                        "Key": {"claim_id": {"S": claim_id}},
                        "ConditionExpression": "#status IN (:active, :review)",
                        "UpdateExpression": "SET #status = :delivered, updated_at = :now",
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":active": {"S": "ACTIVE"},
                            ":review": {"S": "NEEDS_REVIEW"},
                            ":delivered": {"S": "DELIVERED"},
                            ":now": {"S": now_iso},
                        },
                    }
                },
                {
                    "Update": {
                        "TableName": os.environ["BUNDLES_TABLE"],
                        "Key": {"bundle_id": {"S": claim["bundle_id"]}},
                        "ConditionExpression": "#status = :claimed AND claim_id = :claim_id",
                        "UpdateExpression": "SET #status = :delivered, updated_at = :now, version = version + :inc",
                        "ExpressionAttributeNames": {"#status": "status"},
                        "ExpressionAttributeValues": {
                            ":claimed": {"S": "CLAIMED"},
                            ":claim_id": {"S": claim_id},
                            ":delivered": {"S": "DELIVERED"},
                            ":now": {"S": now_iso},
                            ":inc": {"N": "1"},
                        },
                    }
                },
            ]
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
            raise ApiError(409, "VALIDATION_ERROR", "Claim could not be marked delivered due to a concurrent update.") from exc
        raise

    db.write_event(
        "BUNDLE_DELIVERED",
        f"{claim['volunteer_name']} delivered {int(claim['qty'])} item(s)!",
    )
    claim["status"] = "DELIVERED"
    claim["updated_at"] = now_iso
    return claim


def acknowledge_claim(claim_id: str) -> dict[str, Any]:
    """Volunteer acknowledges a NEEDS_REVIEW claim and keeps the delivery as a bonus drop."""
    claim = db.claims_table().get_item(Key={"claim_id": claim_id}).get("Item")
    if not claim:
        raise ApiError(404, "NOT_FOUND", f"Claim {claim_id} not found")
    if claim.get("status") != "NEEDS_REVIEW":
        raise ApiError(409, "VALIDATION_ERROR", f"Only NEEDS_REVIEW claims can be acknowledged (current: {claim.get('status')}).")

    now_iso = db.utc_now_iso()
    updated = db.claims_table().update_item(
        Key={"claim_id": claim_id},
        ConditionExpression="#status = :review",
        UpdateExpression="SET #status = :active, updated_at = :now",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={
            ":review": "NEEDS_REVIEW",
            ":active": "ACTIVE",
            ":now": now_iso,
        },
        ReturnValues="ALL_NEW",
    )["Attributes"]

    db.write_event(
        "CLAIM_ACKNOWLEDGED",
        f"{claim['volunteer_name']} acknowledged the shelter change and will deliver {int(claim['qty'])} item(s) as a bonus drop.",
    )
    return updated
