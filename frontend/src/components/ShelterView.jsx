import React, { useState } from 'react';
import { api } from '../api.js';

const ITEM_TYPES = ['blanket', 'jacket', 'sweater', 'other'];

export default function ShelterView({ requests, onToast, onRefresh }) {
  const [shelterName, setShelterName] = useState('Kashmere Gate Rain Basera');
  const [itemType, setItemType] = useState('blanket');
  const [qtyNeeded, setQtyNeeded] = useState(15);
  const [lat, setLat] = useState(28.6675);
  const [lng, setLng] = useState(77.2282);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editQty, setEditQty] = useState('');
  const [editType, setEditType] = useState('blanket');

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const deadline = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
      await api.createRequest({
        shelter_name: shelterName.trim(),
        item_type: itemType,
        qty_needed: Number(qtyNeeded),
        lat: Number(lat),
        lng: Number(lng),
        deadline,
      });
      onToast(`Posted request for ${qtyNeeded} ${itemType}(s) at ${shelterName}.`, 'success');
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (reqId) => {
    setSubmitting(true);
    try {
      const res = await api.patchRequest(reqId, {
        qty_needed: Number(editQty),
        item_type: editType,
      });
      if (res.flagged_claim_ids?.length) {
        onToast(
          `Request updated — ${res.flagged_claim_ids.length} active claim(s) flagged NEEDS_REVIEW!`,
          'info',
        );
      } else {
        onToast('Shelter request updated.', 'success');
      }
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="card">
        <div className="card-header">
          <h2>Post a Shelter Request</h2>
          <span className="muted">Due in 4 hours</span>
        </div>
        <form className="form-stack" onSubmit={handleCreate}>
          <div className="field">
            <label htmlFor="shelter-name">Shelter name</label>
            <input
              id="shelter-name"
              required
              value={shelterName}
              onChange={(e) => setShelterName(e.target.value)}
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
            <label htmlFor="req-qty">Quantity needed</label>
            <input
              id="req-qty"
              type="number"
              min="1"
              max="1000"
              required
              value={qtyNeeded}
              onChange={(e) => setQtyNeeded(e.target.value)}
            />
          </div>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="sh-lat">Latitude</label>
              <input id="sh-lat" type="number" step="0.0001" required value={lat} onChange={(e) => setLat(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="sh-lng">Longitude</label>
              <input id="sh-lng" type="number" step="0.0001" required value={lng} onChange={(e) => setLng(e.target.value)} />
            </div>
          </div>
          <button className="btn btn-primary btn-full" type="submit" disabled={submitting}>
            {submitting ? 'Posting...' : `Request ${qtyNeeded} ${itemType}(s)`}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h2>Edit Existing Requests</h2>
          <span className="muted">Lowering qty triggers review</span>
        </div>
        {requests.length === 0 ? (
          <div className="empty-state">No requests posted yet.</div>
        ) : (
          <div className="list-stack">
            {requests.map((r) => (
              <div key={r.request_id} className={`item-row ${r.status === 'CHANGED' ? 'review' : ''}`}>
                <div className="row-top">
                  <div className="row-title">{r.shelter_name}</div>
                  <span className={`badge badge-${r.status.toLowerCase()}`}>{r.status}</span>
                </div>
                <div className="row-meta">
                  {r.qty_allocated} / {r.qty_needed} {r.item_type}(s) allocated • v{r.version}
                </div>

                {editingId === r.request_id ? (
                  <div className="form-stack" style={{ marginTop: 10 }}>
                    <div className="field-grid">
                      <div className="field">
                        <label>New qty needed</label>
                        <input
                          type="number"
                          min="1"
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>Item type</label>
                        <select value={editType} onChange={(e) => setEditType(e.target.value)}>
                          {ITEM_TYPES.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="btn-row" style={{ marginTop: 0 }}>
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={submitting}
                        onClick={() => handleSaveEdit(r.request_id)}
                      >
                        Save Change
                      </button>
                      <button
                        className="btn btn-ice btn-sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="btn-row">
                    <button
                      className="btn btn-ice btn-sm"
                      onClick={() => {
                        setEditingId(r.request_id);
                        setEditQty(String(r.qty_needed));
                        setEditType(r.item_type);
                      }}
                    >
                      Edit Request
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
