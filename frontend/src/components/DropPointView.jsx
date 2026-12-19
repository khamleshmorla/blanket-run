import React, { useState } from 'react';
import { api } from '../api.js';

const PRESET_POINTS = [
  { name: 'Connaught Place Metro Hub', lat: 28.6315, lng: 77.2167 },
  { name: 'Karol Bagh Community Hall', lat: 28.6519, lng: 77.1909 },
  { name: 'Lajpat Nagar Winter Desk', lat: 28.5677, lng: 77.2433 },
  { name: 'Hauz Khas Donation Drop', lat: 28.5494, lng: 77.2001 },
];

const ITEM_TYPES = ['blanket', 'jacket', 'sweater', 'other'];

export default function DropPointView({ onToast, onRefresh }) {
  const [pointName, setPointName] = useState('Connaught Place Metro Hub');
  const [itemType, setItemType] = useState('blanket');
  const [qty, setQty] = useState(5);
  const [lat, setLat] = useState(28.6315);
  const [lng, setLng] = useState(77.2167);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createBundle({
        point_name: pointName.trim(),
        item_type: itemType,
        qty: Number(qty),
        lat: Number(lat),
        lng: Number(lng),
      });
      onToast(`Added ${qty} ${itemType}(s) at ${pointName}.`, 'success');
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <h2>Add Donated Stock</h2>
        <span className="muted">Takes under 10 seconds</span>
      </div>

      <form className="form-stack" onSubmit={handleSubmit}>
        <div className="field">
          <label>Quick Delhi NCR Location</label>
          <div className="btn-row" style={{ marginTop: 0 }}>
            {PRESET_POINTS.map((p) => (
              <button
                key={p.name}
                type="button"
                className="btn btn-ice btn-sm"
                onClick={() => {
                  setPointName(p.name);
                  setLat(p.lat);
                  setLng(p.lng);
                }}
              >
                {p.name.split(' ')[0]} {p.name.split(' ')[1]}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="point-name">Collection point name</label>
          <input
            id="point-name"
            required
            value={pointName}
            onChange={(e) => setPointName(e.target.value)}
            placeholder="e.g. Connaught Place Metro Hub"
          />
        </div>

        <div className="field">
          <label>Item type</label>
          <div className="chip-group">
            {ITEM_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className={`chip-btn ${itemType === t ? 'active' : ''}`}
                onClick={() => setItemType(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="bundle-qty">Quantity</label>
          <input
            id="bundle-qty"
            type="number"
            min="1"
            max="1000"
            required
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </div>

        <div className="field-grid">
          <div className="field">
            <label htmlFor="cp-lat">Latitude</label>
            <input id="cp-lat" type="number" step="0.0001" required value={lat} onChange={(e) => setLat(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="cp-lng">Longitude</label>
            <input id="cp-lng" type="number" step="0.0001" required value={lng} onChange={(e) => setLng(e.target.value)} />
          </div>
        </div>

        <button className="btn btn-primary btn-full" type="submit" disabled={submitting}>
          {submitting ? 'Saving bundle...' : `Post ${qty} ${itemType}(s) as AVAILABLE`}
        </button>
      </form>
    </div>
  );
}
