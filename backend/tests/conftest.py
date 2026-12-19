"""Shared pytest fixtures using moto for DynamoDB."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

API_DIR = Path(__file__).resolve().parents[1] / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))


@pytest.fixture
def aws_env(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    monkeypatch.setenv("AWS_SECURITY_TOKEN", "testing")
    monkeypatch.setenv("AWS_SESSION_TOKEN", "testing")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-south-1")
    monkeypatch.setenv("BUNDLES_TABLE", "test-bundles")
    monkeypatch.setenv("REQUESTS_TABLE", "test-requests")
    monkeypatch.setenv("CLAIMS_TABLE", "test-claims")
    monkeypatch.setenv("EVENTS_TABLE", "test-events")
    monkeypatch.setenv("STAGE", "test")
    monkeypatch.setenv("DEMO_MODE", "true")


@pytest.fixture
def ddb_tables(aws_env):
    with mock_aws():
        import db

        db.reset_clients()
        ddb = boto3.resource("dynamodb", region_name="ap-south-1")
        ddb.create_table(
            TableName="test-bundles",
            KeySchema=[{"AttributeName": "bundle_id", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "bundle_id", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        ddb.create_table(
            TableName="test-requests",
            KeySchema=[{"AttributeName": "request_id", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "request_id", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        ddb.create_table(
            TableName="test-claims",
            KeySchema=[{"AttributeName": "claim_id", "KeyType": "HASH"}],
            AttributeDefinitions=[
                {"AttributeName": "claim_id", "AttributeType": "S"},
                {"AttributeName": "request_id", "AttributeType": "S"},
                {"AttributeName": "volunteer_name", "AttributeType": "S"},
            ],
            GlobalSecondaryIndexes=[
                {
                    "IndexName": "request_id-index",
                    "KeySchema": [{"AttributeName": "request_id", "KeyType": "HASH"}],
                    "Projection": {"ProjectionType": "ALL"},
                },
                {
                    "IndexName": "volunteer_name-index",
                    "KeySchema": [{"AttributeName": "volunteer_name", "KeyType": "HASH"}],
                    "Projection": {"ProjectionType": "ALL"},
                },
            ],
            BillingMode="PAY_PER_REQUEST",
        )
        ddb.create_table(
            TableName="test-events",
            KeySchema=[{"AttributeName": "event_id", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "event_id", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        yield ddb
        db.reset_clients()


def http_event(
    method: str,
    path: str,
    body: dict | None = None,
    query: dict[str, str] | None = None,
) -> dict:
    qs = ""
    if query:
        qs = "&".join(f"{k}={v}" for k, v in query.items())
    event = {
        "version": "2.0",
        "routeKey": f"{method} {path}",
        "rawPath": path,
        "rawQueryString": qs,
        "queryStringParameters": query or None,
        "headers": {"content-type": "application/json"},
        "requestContext": {
            "accountId": "000000000000",
            "apiId": "test-api",
            "http": {
                "method": method,
                "path": path,
                "protocol": "HTTP/1.1",
                "sourceIp": "127.0.0.1",
                "userAgent": "pytest",
            },
            "requestId": "req-test-1",
            "routeKey": f"{method} {path}",
            "stage": "$default",
        },
        "isBase64Encoded": False,
    }
    if body is not None:
        event["body"] = json.dumps(body)
    return event


def lambda_context() -> SimpleNamespace:
    return SimpleNamespace(
        function_name="blanket-run-api",
        memory_limit_in_mb=256,
        invoked_function_arn="arn:aws:lambda:ap-south-1:000000000000:function:blanket-run-api",
        aws_request_id="req-test-1",
    )
