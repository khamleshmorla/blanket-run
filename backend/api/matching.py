"""Haversine distance and ranked bundle matching."""

from __future__ import annotations

import math
from typing import Any


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in kilometers between two WGS-84 coordinates."""
    r = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def rank_matches(request_item: dict[str, Any], bundles: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return ranked AVAILABLE bundles matching a request's item_type.

    Ranking order:
    1. Fits remaining need without exceeding it (prefer closest fit to remaining need)
    2. Nearest by haversine distance (km) from the shelter
    3. Oldest bundle first (created_at ascending)
    """
    req_type = request_item["item_type"]
    req_lat = float(request_item["lat"])
    req_lng = float(request_item["lng"])
    remaining = max(0, int(request_item["qty_needed"]) - int(request_item.get("qty_allocated", 0)))

    candidates: list[dict[str, Any]] = []
    for b in bundles:
        if b.get("status") != "AVAILABLE":
            continue
        if b.get("item_type") != req_type:
            continue

        qty = int(b["qty"])
        fits = qty <= remaining if remaining > 0 else False
        dist_km = haversine_km(req_lat, req_lng, float(b["lat"]), float(b["lng"]))
        fit_gap = (remaining - qty) if fits else (qty - remaining)
        created_at = str(b.get("created_at", ""))

        # Human-readable explanation for the Volunteer screen
        if fits and fit_gap == 0:
            fit_reason = f"Exact fit for remaining {remaining} {req_type}(s)"
        elif fits:
            fit_reason = f"Fits within remaining {remaining} ({fit_gap} still open after)"
        else:
            fit_reason = f"Exceeds remaining need ({remaining}) by {fit_gap}"

        score_breakdown = {
            "item_type_match": True,
            "fits_remaining": fits,
            "remaining_need": remaining,
            "bundle_qty": qty,
            "fit_gap": fit_gap,
            "distance_km": dist_km,
            "created_at": created_at,
        }

        why = f"{fit_reason} • {dist_km} km away"
        candidates.append(
            {
                **b,
                "distance_km": dist_km,
                "fits_remaining": fits,
                "score_breakdown": score_breakdown,
                "why": why,
                "_sort_key": (
                    0 if fits else 1,
                    fit_gap if fits else abs(fit_gap),
                    dist_km,
                    created_at,
                ),
            }
        )

    candidates.sort(key=lambda item: item["_sort_key"])
    for item in candidates:
        item.pop("_sort_key", None)
    return candidates
