#!/usr/bin/env python3
"""Seed realistic Delhi NCR demo data into a running Blanket Run API.

Usage:
    python3 scripts/seed.py https://<api-url>/prod
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed Blanket Run Delhi NCR demo data")
    parser.add_argument("api_url", help="Base API URL (e.g. https://xxx.execute-api.ap-south-1.amazonaws.com/prod)")
    parser.add_argument("--token", default="", help="Optional X-Demo-Token header")
    args = parser.parse_args()

    url = f"{args.api_url.rstrip('/')}/demo/seed"
    headers = {"Content-Type": "application/json"}
    if args.token:
        headers["X-Demo-Token"] = args.token

    req = urllib.request.Request(url, data=b"{}", headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            print(json.dumps(body, indent=2))
            return 0
    except urllib.error.HTTPError as err:
        print(f"HTTP {err.code}: {err.read().decode('utf-8')}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
