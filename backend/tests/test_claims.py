"""Unit tests for Phase 2 atomic claims, idempotency, release, and deliver."""

from __future__ import annotations

import json

import app
from conftest import http_event, lambda_context


def _seed_bundle(qty: int = 10, item_type: str = "blanket") -> dict:
    resp = app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={
                "point_name": "Connaught Place Hub",
                "lat": 28.6315,
                "lng": 77.2167,
                "item_type": item_type,
                "qty": qty,
            },
        ),
        lambda_context(),
    )
    assert resp["statusCode"] == 201
    return json.loads(resp["body"])


def _seed_request(qty_needed: int = 15, item_type: str = "blanket") -> dict:
    resp = app.lambda_handler(
        http_event(
            "POST",
            "/requests",
            body={
                "shelter_name": "Kashmere Gate Rain Basera",
                "lat": 28.6675,
                "lng": 77.2282,
                "item_type": item_type,
                "qty_needed": qty_needed,
                "deadline": "2026-12-20T22:00:00Z",
            },
        ),
        lambda_context(),
    )
    assert resp["statusCode"] == 201
    return json.loads(resp["body"])


def test_claim_success_and_idempotent_retry(ddb_tables) -> None:
    bundle = _seed_bundle(qty=10)
    req = _seed_request(qty_needed=15)

    payload = {
        "bundle_id": bundle["bundle_id"],
        "request_id": req["request_id"],
        "volunteer_name": "Aarav",
        "idempotency_key": "idem-key-1234",
    }
    first = app.lambda_handler(http_event("POST", "/claims", body=payload), lambda_context())
    assert first["statusCode"] == 201
    claim1 = json.loads(first["body"])
    assert claim1["status"] == "ACTIVE"
    assert claim1["qty"] == 10

    # Retrying with same idempotency_key returns original claim without duplicating
    retry = app.lambda_handler(http_event("POST", "/claims", body=payload), lambda_context())
    assert retry["statusCode"] == 200
    claim2 = json.loads(retry["body"])
    assert claim2["claim_id"] == claim1["claim_id"]

    # Request should be PARTIAL with qty_allocated = 10
    requests = json.loads(app.lambda_handler(http_event("GET", "/requests"), lambda_context())["body"])["requests"]
    assert requests[0]["status"] == "PARTIAL"
    assert requests[0]["qty_allocated"] == 10

    # Only 1 claim exists in table
    claims = json.loads(
        app.lambda_handler(http_event("GET", "/claims", query={"volunteer_name": "Aarav"}), lambda_context())["body"]
    )["claims"]
    assert len(claims) == 1


def test_double_claim_returns_already_claimed(ddb_tables) -> None:
    bundle = _seed_bundle(qty=5)
    req = _seed_request(qty_needed=15)

    r1 = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": bundle["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Aarav",
                "idempotency_key": "vol-1-key",
            },
        ),
        lambda_context(),
    )
    assert r1["statusCode"] == 201

    r2 = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": bundle["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Diya",
                "idempotency_key": "vol-2-key",
            },
        ),
        lambda_context(),
    )
    assert r2["statusCode"] == 409
    assert json.loads(r2["body"])["error"]["code"] == "ALREADY_CLAIMED"


def test_over_allocation_returns_409(ddb_tables) -> None:
    bundle = _seed_bundle(qty=12)
    req = _seed_request(qty_needed=10)

    resp = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": bundle["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Aarav",
                "idempotency_key": "over-alloc-key",
            },
        ),
        lambda_context(),
    )
    assert resp["statusCode"] == 409
    assert json.loads(resp["body"])["error"]["code"] == "OVER_ALLOCATION"


def test_claim_fulfilled_request_returns_request_closed(ddb_tables) -> None:
    b1 = _seed_bundle(qty=10)
    b2 = _seed_bundle(qty=5)
    req = _seed_request(qty_needed=10)

    r1 = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": b1["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Aarav",
                "idempotency_key": "fill-1",
            },
        ),
        lambda_context(),
    )
    assert r1["statusCode"] == 201

    r2 = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": b2["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Diya",
                "idempotency_key": "fill-2",
            },
        ),
        lambda_context(),
    )
    assert r2["statusCode"] == 409
    assert json.loads(r2["body"])["error"]["code"] == "REQUEST_CLOSED"


def test_release_restores_bundle_and_request(ddb_tables) -> None:
    bundle = _seed_bundle(qty=10)
    req = _seed_request(qty_needed=10)

    claim_resp = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": bundle["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Aarav",
                "idempotency_key": "rel-key-1",
            },
        ),
        lambda_context(),
    )
    claim = json.loads(claim_resp["body"])

    rel_resp = app.lambda_handler(
        http_event("POST", f"/claims/{claim['claim_id']}/release"),
        lambda_context(),
    )
    assert rel_resp["statusCode"] == 200
    assert json.loads(rel_resp["body"])["status"] == "RELEASED"

    bundles = json.loads(app.lambda_handler(http_event("GET", "/bundles"), lambda_context())["body"])["bundles"]
    assert bundles[0]["status"] == "AVAILABLE"
    assert bundles[0]["claim_id"] is None

    requests = json.loads(app.lambda_handler(http_event("GET", "/requests"), lambda_context())["body"])["requests"]
    assert requests[0]["status"] == "OPEN"
    assert requests[0]["qty_allocated"] == 0


def test_deliver_marks_claim_and_bundle_delivered(ddb_tables) -> None:
    bundle = _seed_bundle(qty=6)
    req = _seed_request(qty_needed=10)

    claim_resp = app.lambda_handler(
        http_event(
            "POST",
            "/claims",
            body={
                "bundle_id": bundle["bundle_id"],
                "request_id": req["request_id"],
                "volunteer_name": "Priya",
                "idempotency_key": "del-key-1",
            },
        ),
        lambda_context(),
    )
    claim = json.loads(claim_resp["body"])

    del_resp = app.lambda_handler(
        http_event("POST", f"/claims/{claim['claim_id']}/deliver"),
        lambda_context(),
    )
    assert del_resp["statusCode"] == 200
    assert json.loads(del_resp["body"])["status"] == "DELIVERED"

    bundles = json.loads(app.lambda_handler(http_event("GET", "/bundles"), lambda_context())["body"])["bundles"]
    assert bundles[0]["status"] == "DELIVERED"

    by_req = json.loads(
        app.lambda_handler(http_event("GET", "/claims", query={"request_id": req["request_id"]}), lambda_context())[
            "body"
        ]
    )["claims"]
    assert len(by_req) == 1
    assert by_req[0]["status"] == "DELIVERED"
