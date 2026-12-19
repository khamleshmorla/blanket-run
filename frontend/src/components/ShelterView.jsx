import React, { useState } from 'react';
import { api } from '../api.js';
import { IconAlert } from './Icons.jsx';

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
        onToast(`Updated — flagged ${res.flagged_claim_ids.length} active claim(s) as NEEDS_REVIEW.`, 'info');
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
    <div className="split-grid form-left">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">New Shelter Request</h2>
            <div className="panel-subtitle">Broadcast tonight’s demand to volunteers</div>
          </div>
        </div>
        <div className="panel-body">
          <form className="form-stack" onSubmit={handleCreate}>
            <div className="field">
              <label htmlFor="shelter-name">Shelter Name</label>
              <input
                id="shelter-name"
                required
                value={shelterName}
                onChange={(e) => setShelterName(e.target.value)}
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
              <label htmlFor="req-qty">Quantity Needed</label>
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

            <div className="field-row">
              <div className="field">
                <label htmlFor="sh-lat">Latitude</label>
                <input id="sh-lat" type="number" step="0.0001" required value={lat} onChange={(e) => setLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="sh-lng">Longitude</label>
                <input id="sh-lng" type="number" step="0.0001" required value={lng} onChange={(e) => setLng(e.target.value)} />
              </div>
            </div>

            <button className="btn btn-primary btn-lg btn-full" type="submit" disabled={submitting}>
              {submitting ? 'Posting...' : `Post Request (${qtyNeeded} ${itemType}s)`}
            </button>
          </form>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Manage Requests</h2>
            <div className="panel-subtitle">Lowering quantity below allocated triggers NEEDS_REVIEW + SNS alert</div>
          </div>
          <span className="pill pill-open">{requests.length} total</span>
        </div>
        <div className="panel-body tight">
          {requests.length === 0 ? (
            <div className="empty-state">No requests created yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Shelter</th>
                    <th>Need</th>
                    <th>Item</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r) => {
                    const isEditing = editingId === r.request_id;
                    const willFlag =
                      isEditing && (Number(editQty) < r.qty_allocated || editType !== r.item_type) && r.qty_allocated > 0;
                    return (
                      <React.Fragment key={r.request_id}>
                        <tr className={r.status === 'CHANGED' ? 'row-review' : ''}>
                          <td>
                            <div className="cell-primary">{r.shelter_name}</div>
                            <div className="cell-sub mono">{r.request_id} · v{r.version}</div>
                          </td>
                          <td className="mono">{r.qty_allocated} / {r.qty_needed}</td>
                          <td style={{ textTransform: 'capitalize' }}>{r.item_type}</td>
                          <td>
                            <span className={`pill pill-${r.status.toLowerCase()}`}>{r.status}</span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setEditingId(isEditing ? null : r.request_id);
                                setEditQty(String(r.qty_needed));
                                setEditType(r.item_type);
                              }}
                            >
                              {isEditing ? 'Close' : 'Edit'}
                            </button>
                          </td>
                        </tr>
                        {isEditing && (
                          <tr>
                            <td colSpan={5} style={{ background: 'var(--bg-subtle)' }}>
                              <div className="stack" style={{ gap: 10 }}>
                                <div className="field-row">
                                  <div className="field">
                                    <label>New Qty Needed</label>
                                    <input type="number" min="1" value={editQty} onChange={(e) => setEditQty(e.target.value)} />
                                  </div>
                                  <div className="field">
                                    <label>Item Type</label>
                                    <select value={editType} onChange={(e) => setEditType(e.target.value)}>
                                      {ITEM_TYPES.map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                                {willFlag && (
                                  <div className="banner banner-amber" style={{ padding: '9px 12px' }}>
                                    <IconAlert width={16} height={16} />
                                    <span>
                                      This edit conflicts with {r.qty_allocated} allocated item(s) and will flag affected claims as <strong>NEEDS_REVIEW</strong>.
                                    </span>
                                  </div>
                                )}
                                <div className="btn-row">
                                  <button
                                    className="btn btn-primary btn-sm"
                                    disabled={submitting}
                                    onClick={() => handleSaveEdit(r.request_id)}
                                  >
                                    Save Update
                                  </button>
                                  <button className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
