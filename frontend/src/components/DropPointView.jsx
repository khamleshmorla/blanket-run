import React, { useState } from 'react';
import { api } from '../api.js';

const PRESET_POINTS = [
  { name: 'Connaught Place Metro Hub', short: 'Connaught Place', lat: 28.6315, lng: 77.2167 },
  { name: 'Karol Bagh Community Hall', short: 'Karol Bagh', lat: 28.6519, lng: 77.1909 },
  { name: 'Lajpat Nagar Winter Desk', short: 'Lajpat Nagar', lat: 28.5677, lng: 77.2433 },
  { name: 'Hauz Khas Donation Drop', short: 'Hauz Khas', lat: 28.5494, lng: 77.2001 },
];

const ITEM_TYPES = ['blanket', 'jacket', 'sweater', 'other'];

export default function DropPointView({ bundles, onToast, onRefresh }) {
  const [pointName, setPointName] = useState('Connaught Place Metro Hub');
  const [itemType, setItemType] = useState('blanket');
  const [qty, setQty] = useState(5);
  const [lat, setLat] = useState(28.6315);
  const [lng, setLng] = useState(77.2167);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = statusFilter === 'ALL' ? bundles : bundles.filter((b) => b.status === statusFilter);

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
    <div className="split-grid form-left">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Log New Bundle</h2>
            <div className="panel-subtitle">Add donated stock in under 10 seconds</div>
          </div>
        </div>
        <div className="panel-body">
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="field">
              <label>Delhi NCR Quick Preset</label>
              <div className="filter-pills">
                {PRESET_POINTS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    className={`filter-pill ${pointName === p.name ? 'active' : ''}`}
                    onClick={() => {
                      setPointName(p.name);
                      setLat(p.lat);
                      setLng(p.lng);
                    }}
                  >
                    {p.short}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="point-name">Collection Point Name</label>
              <input
                id="point-name"
                required
                value={pointName}
                onChange={(e) => setPointName(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Item Type</label>
              <div className="segmented">
                {ITEM_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={itemType === t ? 'active' : ''}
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

            <div className="field-row">
              <div className="field">
                <label htmlFor="cp-lat">Latitude</label>
                <input id="cp-lat" type="number" step="0.0001" required value={lat} onChange={(e) => setLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cp-lng">Longitude</label>
                <input id="cp-lng" type="number" step="0.0001" required value={lng} onChange={(e) => setLng(e.target.value)} />
              </div>
            </div>

            <button className="btn btn-primary btn-lg btn-full" type="submit" disabled={submitting}>
              {submitting ? 'Saving bundle...' : `Publish ${qty} ${itemType}(s)`}
            </button>
          </form>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Inventory Ledger</h2>
            <div className="panel-subtitle">{filtered.length} bundle(s) shown</div>
          </div>
          <div className="filter-pills">
            {['ALL', 'AVAILABLE', 'CLAIMED', 'DELIVERED'].map((s) => (
              <button
                key={s}
                type="button"
                className={`filter-pill ${statusFilter === s ? 'active' : ''}`}
                onClick={() => setStatusFilter(s)}
              >
                {s === 'ALL' ? 'All' : s.charAt(0) + s.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body tight">
          {filtered.length === 0 ? (
            <div className="empty-state">No bundles match this filter.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bundle / Hub</th>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Status</th>
                    <th>Claimed By</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((b) => (
                    <tr key={b.bundle_id}>
                      <td>
                        <div className="cell-primary">{b.point_name}</div>
                        <div className="cell-sub mono">{b.bundle_id} · v{b.version}</div>
                      </td>
                      <td style={{ textTransform: 'capitalize' }}>{b.item_type}</td>
                      <td className="cell-primary">{b.qty}</td>
                      <td>
                        <span className={`pill pill-${b.status.toLowerCase()}`}>{b.status}</span>
                      </td>
                      <td>{b.claimed_by || <span style={{ color: 'var(--ink-muted)' }}>—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
