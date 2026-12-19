#!/usr/bin/env python3
"""Concurrency race test: fire N simultaneous claims at one bundle.

Proves DynamoDB TransactWriteItems allows EXACTLY 1 winner and rejects the rest
with HTTP 409 ALREADY_CLAIMED.

Usage:
    python3 scripts/race_test.py https://<api-url>/prod --workers 10
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import sys
import urllib.error
import urllib.request
import uuid


def _request(url: str, method: str = "GET", payload: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            return err.code, json.loads(raw)
        except json.JSONDecodeError:
            return err.code, {"raw": raw}


def main() -> int:
    parser = argparse.ArgumentParser(description="Blanket Run concurrent claim race test")
    parser.add_argument("api_url", help="Base API URL (e.g. https://xxx.execute-api.ap-south-1.amazonaws.com/prod)")
    parser.add_argument("--workers", type=int, default=10, help="Number of simultaneous volunteers (default: 10)")
    args = parser.parse_args()

    base = args.api_url.rstrip("/")

    # 1. Create a fresh bundle & request specifically for this race test
    b_code, bundle = _request(
        f"{base}/bundles",
        method="POST",
        payload={
            "point_name": "Race Test Hub",
            "lat": 28.6315,
            "lng": 77.2167,
            "item_type": "blanket",
            "qty": 5,
        },
    )
    if b_code != 201:
        print(f"Failed to create test bundle: HTTP {b_code} {bundle}")
        return 1

    r_code, req = _request(
        f"{base}/requests",
        method="POST",
        payload={
            "shelter_name": "Race Test Shelter",
            "lat": 28.6675,
            "lng": 77.2282,
            "item_type": "blanket",
            "qty_needed": 10,
            "deadline": "2026-12-20T23:59:00Z",
        },
    )
    if r_code != 201:
        print(f"Failed to create test request: HTTP {r_code} {req}")
        return 1

    bundle_id = bundle["bundle_id"]
    request_id = req["request_id"]
    print(f"Created bundle={bundle_id} (qty=5) and request={request_id} (qty_needed=10)")
    print(f"Firing {args.workers} simultaneous POST /claims requests...\n")

    def fire_claim(i: int) -> tuple[int, int, str]:
        status, body = _request(
            f"{base}/claims",
            method="POST",
            payload={
                "bundle_id": bundle_id,
                "request_id": request_id,
                "volunteer_name": f"Volunteer-{i + 1}",
                "idempotency_key": f"race-{uuid.uuid4().hex}-{i}",
            },
        )
        code = body.get("error", {}).get("code", "CLAIMED") if status != 201 else "CLAIMED"
        return i + 1, status, code

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = list(pool.map(fire_claim, range(args.workers)))

    successes = [r for r in results if r[1] == 201]
    already_claimed = [r for r in results if r[1] == 409 and r[2] == "ALREADY_CLAIMED"]
    other = [r for r in results if r not in successes and r not in already_claimed]

    for idx, status, code in sorted(results):
        print(f"  Volunteer-{idx:02d}: HTTP {status} -> {code}")

    print("\nSummary:")
    print(f"  Total fired     : {args.workers}")
    print(f"  Winners (201)   : {len(successes)}")
    print(f"  ALREADY_CLAIMED : {len(already_claimed)}")
    print(f"  Other           : {len(other)}")

    if len(successes) == 1 and len(already_claimed) == args.workers - 1:
        print("\nPASS: Exactly 1 winner and all competing claims cleanly rejected.")
        return 0

    print("\nFAIL: Unexpected race test outcome!")
    return 2


if __name__ == "__main__":
    sys.exit(main())
