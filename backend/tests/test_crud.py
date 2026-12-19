"""Unit tests for Phase 1 Bundle and Request CRUD endpoints."""

from __future__ import annotations

import json

import app
from conftest import http_event, lambda_context


def test_create_and_list_bundles_with_filters(ddb_tables) -> None:
    resp = app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={
                "point_name": "Connaught Place Hub",
                "lat": 28.6315,
                "lng": 77.2167,
                "item_type": "blanket",
                "qty": 10,
            },
        ),
        lambda_context(),
    )
    assert resp["statusCode"] == 201
    created = json.loads(resp["body"])
    assert created["status"] == "AVAILABLE"
    assert created["version"] == 1
    assert created["qty"] == 10
    assert created["point_id"] == "connaught-place-hub"

    # Add a jacket bundle
    app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={
                "point_name": "Hauz Khas Gate",
                "lat": 28.5494,
                "lng": 77.2001,
                "item_type": "jacket",
                "qty": 5,
            },
        ),
        lambda_context(),
    )

    # Filter by item_type=blanket
    list_resp = app.lambda_handler(
        http_event("GET", "/bundles", query={"status": "AVAILABLE", "item_type": "blanket"}),
        lambda_context(),
    )
    assert list_resp["statusCode"] == 200
    bundles = json.loads(list_resp["body"])["bundles"]
    assert len(bundles) == 1
    assert bundles[0]["item_type"] == "blanket"

    # Verify events table recorded both additions with TTL
    events = ddb_tables.Table("test-events").scan()["Items"]
    assert len(events) == 2
    assert all("ttl" in e and e["type"] == "BUNDLE_ADDED" for e in events)


def test_bundle_validation_error_format(ddb_tables) -> None:
    resp = app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={
                "point_name": "CP",
                "lat": 28.63,
                "lng": 77.21,
                "item_type": "blanket",
                "qty": 0,
            },
        ),
        lambda_context(),
    )
    assert resp["statusCode"] == 400
    body = json.loads(resp["body"])
    assert body["error"]["code"] == "VALIDATION_ERROR"


def test_create_list_and_patch_request(ddb_tables) -> None:
    create_resp = app.lambda_handler(
        http_event(
            "POST",
            "/requests",
            body={
                "shelter_name": "Kashmere Gate Rain Basera",
                "lat": 28.6675,
                "lng": 77.2282,
                "item_type": "blanket",
                "qty_needed": 15,
                "deadline": "2026-12-20T22:00:00Z",
            },
        ),
        lambda_context(),
    )
    assert create_resp["statusCode"] == 201
    req = json.loads(create_resp["body"])
    assert req["status"] == "OPEN"
    assert req["qty_allocated"] == 0

    patch_resp = app.lambda_handler(
        http_event(
            "PATCH",
            f"/requests/{req['request_id']}",
            body={"qty_needed": 20},
        ),
        lambda_context(),
    )
    assert patch_resp["statusCode"] == 200
    updated = json.loads(patch_resp["body"])
    assert updated["qty_needed"] == 20
    assert updated["version"] == 2

    list_resp = app.lambda_handler(http_event("GET", "/requests"), lambda_context())
    assert len(json.loads(list_resp["body"])["requests"]) == 1


def test_patch_missing_request_returns_404(ddb_tables) -> None:
    resp = app.lambda_handler(
        http_event("PATCH", "/requests/req_missing", body={"qty_needed": 5}),
        lambda_context(),
    )
    assert resp["statusCode"] == 404
    assert json.loads(resp["body"])["error"]["code"] == "NOT_FOUND"
