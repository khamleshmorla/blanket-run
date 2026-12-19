"""Input validation models for Blanket Run API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

ItemType = Literal["blanket", "jacket", "sweater", "other"]
BundleStatus = Literal["AVAILABLE", "CLAIMED", "DELIVERED"]
RequestStatus = Literal["OPEN", "PARTIAL", "FULFILLED", "CHANGED"]


def _validate_iso_datetime(value: str) -> str:
    cleaned = value.strip()
    try:
        datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("deadline must be a valid ISO-8601 datetime string") from exc
    return cleaned


class BundleCreate(BaseModel):
    point_id: Optional[str] = Field(default=None, min_length=1, max_length=64)
    point_name: str = Field(..., min_length=2, max_length=120)
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    item_type: ItemType
    qty: int = Field(..., ge=1, le=10000)

    @field_validator("point_name")
    @classmethod
    def strip_point_name(cls, v: str) -> str:
        s = v.strip()
        if len(s) < 2:
            raise ValueError("point_name must be at least 2 characters")
        return s


class RequestCreate(BaseModel):
    shelter_name: str = Field(..., min_length=2, max_length=120)
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    item_type: ItemType
    qty_needed: int = Field(..., ge=1, le=10000)
    deadline: str

    @field_validator("shelter_name")
    @classmethod
    def strip_shelter_name(cls, v: str) -> str:
        s = v.strip()
        if len(s) < 2:
            raise ValueError("shelter_name must be at least 2 characters")
        return s

    @field_validator("deadline")
    @classmethod
    def validate_deadline(cls, v: str) -> str:
        return _validate_iso_datetime(v)


class RequestPatch(BaseModel):
    qty_needed: Optional[int] = Field(default=None, ge=1, le=10000)
    item_type: Optional[ItemType] = None
    deadline: Optional[str] = None

    @field_validator("deadline")
    @classmethod
    def validate_deadline(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_iso_datetime(v)


class ClaimCreate(BaseModel):
    bundle_id: str = Field(..., min_length=3, max_length=64)
    request_id: str = Field(..., min_length=3, max_length=64)
    volunteer_name: str = Field(..., min_length=2, max_length=80)
    idempotency_key: str = Field(..., min_length=4, max_length=128)

    @field_validator("volunteer_name", "idempotency_key", "bundle_id", "request_id")
    @classmethod
    def strip_text(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("value cannot be blank")
        return s
