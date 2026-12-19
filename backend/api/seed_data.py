"""Realistic Delhi NCR winter demo dataset (4 collection points, 3 Rain Basera shelters)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

COLLECTION_POINTS = [
    {
        "point_id": "cp-connaught-place",
        "point_name": "Connaught Place Metro Hub",
        "lat": 28.6315,
        "lng": 77.2167,
        "item_type": "blanket",
        "qty": 10,
    },
    {
        "point_id": "cp-karol-bagh",
        "point_name": "Karol Bagh Community Hall",
        "lat": 28.6519,
        "lng": 77.1909,
        "item_type": "blanket",
        "qty": 5,
    },
    {
        "point_id": "cp-lajpat-nagar",
        "point_name": "Lajpat Nagar Winter Desk",
        "lat": 28.5677,
        "lng": 77.2433,
        "item_type": "blanket",
        "qty": 8,
    },
    {
        "point_id": "cp-hauz-khas",
        "point_name": "Hauz Khas Donation Drop",
        "lat": 28.5494,
        "lng": 77.2001,
        "item_type": "jacket",
        "qty": 7,
    },
]


def default_shelters() -> list[dict]:
    soon = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
    later = (datetime.now(timezone.utc) + timedelta(hours=5)).isoformat()
    return [
        {
            "shelter_name": "Kashmere Gate Rain Basera",
            "lat": 28.6675,
            "lng": 77.2282,
            "item_type": "blanket",
            "qty_needed": 15,
            "deadline": soon,
        },
        {
            "shelter_name": "Sarai Kale Khan Night Shelter",
            "lat": 28.5892,
            "lng": 77.2591,
            "item_type": "blanket",
            "qty_needed": 10,
            "deadline": later,
        },
        {
            "shelter_name": "Anand Vihar ISBT Shelter",
            "lat": 28.6469,
            "lng": 77.3160,
            "item_type": "jacket",
            "qty_needed": 7,
            "deadline": later,
        },
    ]
