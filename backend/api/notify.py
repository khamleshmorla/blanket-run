"""Optional Amazon SNS notification helper."""

from __future__ import annotations

import json
import logging
import os

import boto3

logger = logging.getLogger(__name__)

_sns_client = None


def _get_sns():
    global _sns_client
    if _sns_client is None:
        _sns_client = boto3.client("sns")
    return _sns_client


def reset_client() -> None:
    global _sns_client
    _sns_client = None


def publish_alert(event_type: str, subject: str, payload: dict) -> bool:
    """Publish a JSON alert to SNS if ALERTS_TOPIC_ARN is configured.

    Never raises so notification issues cannot break atomic DynamoDB writes.
    """
    topic_arn = os.getenv("ALERTS_TOPIC_ARN", "").strip()
    if not topic_arn:
        return False
    try:
        _get_sns().publish(
            TopicArn=topic_arn,
            Subject=subject[:100],
            Message=json.dumps({"event_type": event_type, **payload}, default=str),
        )
        return True
    except Exception as exc:  # pragma: no cover - defensive guard
        logger.warning("Failed to publish SNS alert: %s", exc)
        return False
