"""Unit tests for Phase 3: matching, NEEDS_REVIEW flow, expirer, SNS, stats, events, and seed."""

from __future__ import annotations

import importlib.util
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3

import app
import notify
from conftest import http_event, lambda_context


def _load_expirer_module():
    expirer_path = Path(__file__).resolve().parents[1] / "expirer" / "app.py"
    spec = importlib.util.spec_from_file_location("expirer_app", expirer_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_matching_ranks_fit_then_distance(ddb_tables) -> None:
    # Request at Kashmere Gate needing 10 blankets
    req_resp = app.lambda_handler(
        http_event(
            "POST",
            "/requests",
            body={
                "shelter_name": "Kashmere Gate Rain Basera",
                "lat": 28.6675,
                "lng": 77.2282,
                "item_type": "blanket",
                "qty_needed": 10,
                "deadline": "2026-12-20T22:00:00Z",
            },
        ),
        lambda_context(),
    )
    req = json.loads(req_resp["body"])

    # Far exact fit (qty=10)
    app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={"point_name": "Far Hub", "lat": 28.5494, "lng": 77.2001, "item_type": "blanket", "qty": 10},
        ),
        lambda_context(),
    )
    # Near partial fit (qty=6)
    app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={"point_name": "Near Hub", "lat": 28.6519, "lng": 77.1909, "item_type": "blanket", "qty": 6},
        ),
        lambda_context(),
    )
    # Oversized (qty=12)
    app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={"point_name": "Huge Hub", "lat": 28.6600, "lng": 77.2200, "item_type": "blanket", "qty": 12},
        ),
        lambda_context(),
    )
    # Wrong item_type (should be excluded)
    app.lambda_handler(
        http_event(
            "POST",
            "/bundles",
            body={"point_name": "Jacket Hub", "lat": 28.6600, "lng": 77.2200, "item_type": "jacket", "qty": 10},
        ),
        lambda_context(),
    )

    resp = app.lambda_handler(
        http_event("GET", "/matches", query={"request_id": req["request_id"]}),
        lambda_context(),
    )
    assert resp["statusCode"] == 200
    matches = json.loads(resp["body"])["matches"]
    assert [m["point_name"] for m in matches] == ["Far Hub", "Near Hub", "Huge Hub"]
    assert matches[0]["fits_remaining"] is True
    assert matches[0]["score_breakdown"]["fit_gap"] == 0
    assert "why" in matches[0]


def test_request_lowered_flags_most_recent_claim_needs_review_and_acknowledge(ddb_tables, monkeypatch) -> None:
    sns = boto3.client("sns", region_name="ap-south-1")
    topic_arn = sns.create_topic(Name="test-alerts")["TopicArn"]
    monkeypatch.setenv("ALERTS_TOPIC_ARN", topic_arn)
    notify.reset_client()

    req = json.loads(
        app.lambda_handler(
            http_event(
                "POST",
                "/requests",
                body={
                    "shelter_name": "Kashmere Gate",
                    "lat": 28.6675,
                    "lng": 77.2282,
                    "item_type": "blanket",
                    "qty_needed": 15,
                    "deadline": "2026-12-20T22:00:00Z",
                },
            ),
            lambda_context(),
        )["body"]
    )
    b1 = json.loads(
        app.lambda_handler(
            http_event(
                "POST",
                "/bundles",
                body={"point_name": "Hub 1", "lat": 28.63, "lng": 77.21, "item_type": "blanket", "qty": 10},
            ),
            lambda_context(),
        )["body"]
    )
    b2 = json.loads(
        app.lambda_handler(
            http_event(
                "POST",
                "/bundles",
                body={"point_name": "Hub 2", "lat": 28.65, "lng": 77.19, "item_type": "blanket", "qty": 5},
            ),
            lambda_context(),
        )["body"]
    )

    c1 = json.loads(
        app.lambda_handler(
            http_event(
                "POST",
                "/claims",
                body={
                    "bundle_id": b1["bundle_id"],
                    "request_id": req["request_id"],
                    "volunteer_name": "Aarav",
                    "idempotency_key": "first-claim-1",
                },
            ),
            lambda_context(),
        )["body"]
    )
    c2 = json.loads(
        app.lambda_handler(
            http_event(
                "POST",
                "/claims",
                body={
                    "bundle_id": b2["bundle_id"],
                    "request_id": req["request_id"],
                    "volunteer_name": "Diya",
                    "idempotency_key": "second-claim-2",
                },
            ),
            lambda_context(),
        )["body"]
    )

    # Shelter lowers qty_needed from 15 to 10 -> only most recent claim (c2) needs review
    patch_resp = app.lambda_handler(
        http_event("PATCH", f"/requests/{req['request_id']}", body={"qty_needed": 10}),
        lambda_context(),
    )
    assert patch_resp["statusCode"] == 200
    patched = json.loads(patch_resp["body"])
    assert patched["status"] == "CHANGED"
    assert patched["flagged_claim_ids"] == [c2["claim_id"]]

    # Volunteer acknowledges c2
    ack_resp = app.lambda_handler(
        http_event("POST", f"/claims/{c2['claim_id']}/acknowledge"),
        lambda_context(),
    )
    assert ack_resp["statusCode"] == 200
    assert json.loads(ack_resp["body"])["status"] == "ACTIVE"

    # c1 stayed ACTIVE the whole time
    c1_item = ddb_tables.Table("test-claims").get_item(Key={"claim_id": c1["claim_id"]})["Item"]
    assert c1_item["status"] == "ACTIVE"
    notify.reset_client()


def test_stats_events_and_demo_seed(ddb_tables) -> None:
    seed_resp = app.lambda_handler(http_event("POST", "/demo/seed"), lambda_context())
    assert seed_resp["statusCode"] == 201
    seeded = json.loads(seed_resp["body"])
    assert seeded["bundles_created"] == 4
    assert seeded["requests_created"] == 3

    stats = json.loads(app.lambda_handler(http_event("GET", "/stats"), lambda_context())["body"])
    assert stats["total_bundles"] == 4
    assert stats["items_available"] == 30
    assert stats["open_requests"] == 3

    events = json.loads(
        app.lambda_handler(http_event("GET", "/events", query={"limit": "5"}), lambda_context())["body"]
    )["events"]
    assert len(events) == 1
    assert events[0]["type"] == "DEMO_SEEDED"


def test_expirer_releases_only_expired_claims(ddb_tables) -> None:
    seed = json.loads(app.lambda_handler(http_event("POST", "/demo/seed"), lambda_context())["body"])
    blanket_bundle = next(b for b in seed["bundles"] if b["item_type"] == "blanket")
    blanket_req = next(r for r in seed["requests"] if r["item_type"] == "blanket")

    claim = json.loads(
        app.lambda_handler(
            http_event(
                "POST",
                "/claims",
                body={
                    "bundle_id": blanket_bundle["bundle_id"],
                    "request_id": blanket_req["request_id"],
                    "volunteer_name": "Rohan",
                    "idempotency_key": "expire-me-key",
                },
            ),
            lambda_context(),
        )["body"]
    )

    # Backdate expires_at by 5 minutes
    past_iso = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    ddb_tables.Table("test-claims").update_item(
        Key={"claim_id": claim["claim_id"]},
        UpdateExpression="SET expires_at = :exp",
        ExpressionAttributeValues={":exp": past_iso},
    )

    expirer = _load_expirer_module()
    expirer.reset_clients()
    result = expirer.lambda_handler({}, lambda_context())
    assert result["expired"] == 1

    updated_claim = ddb_tables.Table("test-claims").get_item(Key={"claim_id": claim["claim_id"]})["Item"]
    assert updated_claim["status"] == "EXPIRED"

    updated_bundle = ddb_tables.Table("test-bundles").get_item(Key={"bundle_id": blanket_bundle["bundle_id"]})["Item"]
    assert updated_bundle["status"] == "AVAILABLE"
    expirer.reset_clients()
