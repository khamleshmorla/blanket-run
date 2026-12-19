"""Blanket Run HTTP API Lambda handler."""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from typing import Any

from aws_lambda_powertools import Logger, Tracer
from aws_lambda_powertools.event_handler import APIGatewayHttpResolver, CORSConfig, Response, content_types
from aws_lambda_powertools.logging import correlation_paths
from aws_lambda_powertools.utilities.typing import LambdaContext
from boto3.dynamodb.conditions import Attr, Key
from pydantic import ValidationError

import claims_service
import db
import matching
import notify
import seed_data
from errors import ApiError
from validators import BundleCreate, ClaimCreate, RequestCreate, RequestPatch

logger = Logger()
tracer = Tracer()

VALID_BUNDLE_STATUSES = {"AVAILABLE", "CLAIMED", "DELIVERED"}
VALID_ITEM_TYPES = {"blanket", "jacket", "sweater", "other"}
VALID_REQUEST_STATUSES = {"OPEN", "PARTIAL", "FULFILLED", "CHANGED"}

cors_config = CORSConfig(
    allow_origin=os.getenv("FRONTEND_ORIGIN") or "http://localhost:5173",
    extra_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_headers=["Content-Type", "Authorization", "X-Idempotency-Key", "X-Demo-Token"],
    max_age=300,
)

app = APIGatewayHttpResolver(cors=cors_config)


def _json_response(payload: Any, status_code: int = 200) -> Response:
    return Response(
        status_code=status_code,
        content_type=content_types.APPLICATION_JSON,
        body=json.dumps(db.from_dynamodb(payload)),
    )


def _parse_json_body() -> dict[str, Any]:
    try:
        body = app.current_event.json_body
    except Exception as exc:
        raise ApiError(400, "VALIDATION_ERROR", "Request body must be valid JSON") from exc
    if not isinstance(body, dict):
        raise ApiError(400, "VALIDATION_ERROR", "Request body must be a JSON object")
    return body


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:40] or "point"


@app.exception_handler(ApiError)
def handle_api_error(exc: ApiError) -> Response:
    logger.warning("API error", extra={"code": exc.code, "status_code": exc.status_code, "error": exc.message})
    return exc.to_response()


@app.exception_handler(ValidationError)
def handle_validation_error(exc: ValidationError) -> Response:
    first = exc.errors()[0] if exc.errors() else {}
    loc = ".".join(str(x) for x in first.get("loc", []))
    msg = first.get("msg", "Invalid input")
    detail = f"{loc}: {msg}" if loc else msg
    return ApiError(400, "VALIDATION_ERROR", detail).to_response()


@app.get("/health")
@tracer.capture_method
def health() -> dict[str, str]:
    """Basic health endpoint confirming the API Lambda is live."""
    return {
        "status": "ok",
        "service": "blanket-run-api",
        "stage": os.getenv("STAGE", "dev"),
        "region": os.getenv("AWS_REGION", "local"),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/bundles")
@tracer.capture_method
def create_bundle() -> Response:
    payload = BundleCreate.model_validate(_parse_json_body())
    now = db.utc_now_iso()
    item = {
        "bundle_id": db.new_id("bnd"),
        "point_id": payload.point_id or _slugify(payload.point_name),
        "point_name": payload.point_name,
        "lat": db.to_decimal(payload.lat),
        "lng": db.to_decimal(payload.lng),
        "item_type": payload.item_type,
        "qty": payload.qty,
        "status": "AVAILABLE",
        "claimed_by": None,
        "claim_id": None,
        "version": 1,
        "created_at": now,
        "updated_at": now,
    }
    db.bundles_table().put_item(Item=item)
    db.write_event(
        "BUNDLE_ADDED",
        f"{payload.point_name} added {payload.qty} {payload.item_type}(s).",
    )
    return _json_response(item, status_code=201)


@app.get("/bundles")
@tracer.capture_method
def list_bundles() -> Response:
    status_filter = app.current_event.get_query_string_value("status")
    item_type_filter = app.current_event.get_query_string_value("item_type")

    if status_filter and status_filter not in VALID_BUNDLE_STATUSES:
        raise ApiError(400, "VALIDATION_ERROR", f"Invalid status filter: {status_filter}")
    if item_type_filter and item_type_filter not in VALID_ITEM_TYPES:
        raise ApiError(400, "VALIDATION_ERROR", f"Invalid item_type filter: {item_type_filter}")

    filter_expr = None
    if status_filter:
        filter_expr = Attr("status").eq(status_filter)
    if item_type_filter:
        cond = Attr("item_type").eq(item_type_filter)
        filter_expr = cond if filter_expr is None else (filter_expr & cond)

    scan_kwargs: dict[str, Any] = {}
    if filter_expr is not None:
        scan_kwargs["FilterExpression"] = filter_expr

    items = db.bundles_table().scan(**scan_kwargs).get("Items", [])
    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return _json_response({"bundles": items})


@app.post("/requests")
@tracer.capture_method
def create_request() -> Response:
    payload = RequestCreate.model_validate(_parse_json_body())
    now = db.utc_now_iso()
    item = {
        "request_id": db.new_id("req"),
        "shelter_name": payload.shelter_name,
        "lat": db.to_decimal(payload.lat),
        "lng": db.to_decimal(payload.lng),
        "item_type": payload.item_type,
        "qty_needed": payload.qty_needed,
        "qty_allocated": 0,
        "deadline": payload.deadline,
        "status": "OPEN",
        "version": 1,
        "created_at": now,
        "updated_at": now,
    }
    db.requests_table().put_item(Item=item)
    db.write_event(
        "REQUEST_CREATED",
        f"{payload.shelter_name} requested {payload.qty_needed} {payload.item_type}(s).",
    )
    return _json_response(item, status_code=201)


@app.get("/requests")
@tracer.capture_method
def list_requests() -> Response:
    status_filter = app.current_event.get_query_string_value("status")
    item_type_filter = app.current_event.get_query_string_value("item_type")

    if status_filter and status_filter not in VALID_REQUEST_STATUSES:
        raise ApiError(400, "VALIDATION_ERROR", f"Invalid status filter: {status_filter}")
    if item_type_filter and item_type_filter not in VALID_ITEM_TYPES:
        raise ApiError(400, "VALIDATION_ERROR", f"Invalid item_type filter: {item_type_filter}")

    filter_expr = None
    if status_filter:
        filter_expr = Attr("status").eq(status_filter)
    if item_type_filter:
        cond = Attr("item_type").eq(item_type_filter)
        filter_expr = cond if filter_expr is None else (filter_expr & cond)

    scan_kwargs: dict[str, Any] = {}
    if filter_expr is not None:
        scan_kwargs["FilterExpression"] = filter_expr

    items = db.requests_table().scan(**scan_kwargs).get("Items", [])
    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return _json_response({"requests": items})


@app.patch("/requests/<request_id>")
@tracer.capture_method
def patch_request(request_id: str) -> Response:
    payload = RequestPatch.model_validate(_parse_json_body())
    if payload.qty_needed is None and payload.item_type is None and payload.deadline is None:
        raise ApiError(400, "VALIDATION_ERROR", "At least one of qty_needed, item_type, or deadline is required")

    table = db.requests_table()
    existing = table.get_item(Key={"request_id": request_id}).get("Item")
    if not existing:
        raise ApiError(404, "NOT_FOUND", f"Request {request_id} not found")

    new_qty_needed = payload.qty_needed if payload.qty_needed is not None else int(existing["qty_needed"])
    new_item_type = payload.item_type if payload.item_type is not None else existing["item_type"]
    new_deadline = payload.deadline if payload.deadline is not None else existing["deadline"]
    allocated = int(existing.get("qty_allocated", 0))

    if allocated == 0:
        new_status = "OPEN"
    elif allocated < new_qty_needed:
        new_status = "PARTIAL"
    elif allocated == new_qty_needed:
        new_status = "FULFILLED"
    else:
        new_status = "CHANGED"

    if new_item_type != existing["item_type"] and allocated > 0:
        new_status = "CHANGED"

    now = db.utc_now_iso()
    item_type_changed = new_item_type != existing["item_type"]
    needs_review_ids: list[str] = []

    if new_status == "CHANGED" and allocated > 0:
        # Mark just enough of the MOST RECENT ACTIVE claims as NEEDS_REVIEW
        active_claims = db.claims_table().query(
            IndexName="request_id-index",
            KeyConditionExpression=Key("request_id").eq(request_id),
        ).get("Items", [])
        active_claims = [c for c in active_claims if c.get("status") == "ACTIVE"]
        active_claims.sort(key=lambda c: c.get("created_at", ""), reverse=True)

        excess = allocated if item_type_changed else max(0, allocated - new_qty_needed)
        flagged_qty = 0
        for claim in active_claims:
            if not item_type_changed and flagged_qty >= excess:
                break
            db.claims_table().update_item(
                Key={"claim_id": claim["claim_id"]},
                ConditionExpression="#status = :active",
                UpdateExpression="SET #status = :review, updated_at = :now",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":active": "ACTIVE",
                    ":review": "NEEDS_REVIEW",
                    ":now": now,
                },
            )
            needs_review_ids.append(claim["claim_id"])
            flagged_qty += int(claim["qty"])

    updated = table.update_item(
        Key={"request_id": request_id},
        UpdateExpression=(
            "SET qty_needed = :qty, item_type = :item_type, deadline = :deadline, "
            "#status = :status, updated_at = :now, version = version + :inc"
        ),
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={
            ":qty": new_qty_needed,
            ":item_type": new_item_type,
            ":deadline": new_deadline,
            ":status": new_status,
            ":now": now,
            ":inc": 1,
        },
        ReturnValues="ALL_NEW",
    )["Attributes"]

    if needs_review_ids:
        db.write_event(
            "NEEDS_REVIEW",
            f"{existing['shelter_name']} changed its request ({new_qty_needed} {new_item_type}(s)); "
            f"{len(needs_review_ids)} active claim(s) flagged NEEDS_REVIEW.",
        )
        notify.publish_alert(
            "NEEDS_REVIEW",
            f"Blanket Run: {len(needs_review_ids)} claim(s) need review",
            {
                "request_id": request_id,
                "shelter_name": existing["shelter_name"],
                "new_qty_needed": new_qty_needed,
                "new_item_type": new_item_type,
                "flagged_claim_ids": needs_review_ids,
            },
        )
    else:
        db.write_event(
            "REQUEST_UPDATED",
            f"{existing['shelter_name']} updated request ({new_qty_needed} {new_item_type}(s), status: {new_status}).",
        )

    result = dict(updated)
    if needs_review_ids:
        result["flagged_claim_ids"] = needs_review_ids
    return _json_response(result)


@app.get("/matches")
@tracer.capture_method
def get_matches() -> Response:
    request_id = app.current_event.get_query_string_value("request_id")
    if not request_id:
        raise ApiError(400, "VALIDATION_ERROR", "Query parameter request_id is required")

    req_item = db.requests_table().get_item(Key={"request_id": request_id}).get("Item")
    if not req_item:
        raise ApiError(404, "NOT_FOUND", f"Request {request_id} not found")

    bundles = db.bundles_table().scan(FilterExpression=Attr("status").eq("AVAILABLE")).get("Items", [])
    ranked = matching.rank_matches(req_item, bundles)
    return _json_response(
        {
            "request_id": request_id,
            "shelter_name": req_item["shelter_name"],
            "item_type": req_item["item_type"],
            "remaining_need": max(0, int(req_item["qty_needed"]) - int(req_item.get("qty_allocated", 0))),
            "matches": ranked,
        }
    )


@app.get("/stats")
@tracer.capture_method
def get_stats() -> Response:
    bundles = db.bundles_table().scan().get("Items", [])
    requests = db.requests_table().scan().get("Items", [])
    claims = db.claims_table().scan().get("Items", [])

    items_available = sum(int(b["qty"]) for b in bundles if b.get("status") == "AVAILABLE")
    items_claimed = sum(int(b["qty"]) for b in bundles if b.get("status") == "CLAIMED")
    items_delivered = sum(int(b["qty"]) for b in bundles if b.get("status") == "DELIVERED")
    open_requests = sum(1 for r in requests if r.get("status") in ("OPEN", "PARTIAL", "CHANGED"))
    needs_review_claims = sum(1 for c in claims if c.get("status") == "NEEDS_REVIEW")

    return _json_response(
        {
            "total_bundles": len(bundles),
            "items_available": items_available,
            "items_claimed": items_claimed,
            "items_delivered": items_delivered,
            "open_requests": open_requests,
            "needs_review_claims": needs_review_claims,
        }
    )


@app.get("/events")
@tracer.capture_method
def list_events() -> Response:
    limit_raw = app.current_event.get_query_string_value("limit") or "20"
    try:
        limit = max(1, min(100, int(limit_raw)))
    except ValueError as exc:
        raise ApiError(400, "VALIDATION_ERROR", "limit must be an integer between 1 and 100") from exc

    items = db.events_table().scan().get("Items", [])
    items.sort(key=lambda x: x.get("ts", ""), reverse=True)
    return _json_response({"events": items[:limit]})


@app.post("/demo/seed")
@tracer.capture_method
def seed_demo_data() -> Response:
    if os.getenv("DEMO_MODE", "true").lower() != "true":
        raise ApiError(403, "VALIDATION_ERROR", "Demo seeding is disabled in this environment")

    expected_token = os.getenv("SEED_TOKEN", "").strip()
    if expected_token:
        provided = app.current_event.get_header_value("x-demo-token", default_value="")
        if provided != expected_token:
            raise ApiError(403, "VALIDATION_ERROR", "Invalid X-Demo-Token header")

    now = db.utc_now_iso()
    created_bundles = []
    for cp in seed_data.COLLECTION_POINTS:
        item = {
            "bundle_id": db.new_id("bnd"),
            "point_id": cp["point_id"],
            "point_name": cp["point_name"],
            "lat": db.to_decimal(cp["lat"]),
            "lng": db.to_decimal(cp["lng"]),
            "item_type": cp["item_type"],
            "qty": cp["qty"],
            "status": "AVAILABLE",
            "claimed_by": None,
            "claim_id": None,
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }
        db.bundles_table().put_item(Item=item)
        created_bundles.append(item)

    created_requests = []
    for sh in seed_data.default_shelters():
        item = {
            "request_id": db.new_id("req"),
            "shelter_name": sh["shelter_name"],
            "lat": db.to_decimal(sh["lat"]),
            "lng": db.to_decimal(sh["lng"]),
            "item_type": sh["item_type"],
            "qty_needed": sh["qty_needed"],
            "qty_allocated": 0,
            "deadline": sh["deadline"],
            "status": "OPEN",
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }
        db.requests_table().put_item(Item=item)
        created_requests.append(item)

    db.write_event(
        "DEMO_SEEDED",
        f"Seeded {len(created_bundles)} Delhi NCR collection points and {len(created_requests)} night shelter requests.",
    )
    return _json_response(
        {"bundles_created": len(created_bundles), "requests_created": len(created_requests), "bundles": created_bundles, "requests": created_requests},
        status_code=201,
    )


@app.post("/claims")
@tracer.capture_method
def create_claim() -> Response:
    payload = ClaimCreate.model_validate(_parse_json_body())
    claim, created = claims_service.claim_bundle(
        bundle_id=payload.bundle_id,
        request_id=payload.request_id,
        volunteer_name=payload.volunteer_name,
        idempotency_key=payload.idempotency_key,
    )
    return _json_response(claim, status_code=201 if created else 200)


@app.get("/claims")
@tracer.capture_method
def list_claims() -> Response:
    volunteer_name = app.current_event.get_query_string_value("volunteer_name")
    request_id = app.current_event.get_query_string_value("request_id")
    table = db.claims_table()

    if volunteer_name:
        items = table.query(
            IndexName="volunteer_name-index",
            KeyConditionExpression=Key("volunteer_name").eq(volunteer_name),
        ).get("Items", [])
        if request_id:
            items = [i for i in items if i.get("request_id") == request_id]
    elif request_id:
        items = table.query(
            IndexName="request_id-index",
            KeyConditionExpression=Key("request_id").eq(request_id),
        ).get("Items", [])
    else:
        items = table.scan().get("Items", [])

    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return _json_response({"claims": items})


@app.post("/claims/<claim_id>/deliver")
@tracer.capture_method
def deliver_claim_route(claim_id: str) -> Response:
    updated = claims_service.deliver_claim(claim_id)
    return _json_response(updated)


@app.post("/claims/<claim_id>/release")
@tracer.capture_method
def release_claim_route(claim_id: str) -> Response:
    updated = claims_service.release_claim(claim_id, target_status="RELEASED")
    return _json_response(updated)


@app.post("/claims/<claim_id>/acknowledge")
@tracer.capture_method
def acknowledge_claim_route(claim_id: str) -> Response:
    updated = claims_service.acknowledge_claim(claim_id)
    return _json_response(updated)


@logger.inject_lambda_context(correlation_id_path=correlation_paths.API_GATEWAY_HTTP)
@tracer.capture_lambda_handler
def lambda_handler(event: dict, context: LambdaContext) -> dict:
    """AWS Lambda entry point."""
    return app.resolve(event, context)
