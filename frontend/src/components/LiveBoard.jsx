import React from 'react';

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export default function LiveBoard({ stats, bundles, requests, events, loading, onGoVolunteer, onGoDemo }) {
  // Group bundles by collection point name
  const pointsMap = new Map();
  for (const b of bundles) {
    const key = b.point_name;
    if (!pointsMap.has(key)) {
      pointsMap.set(key, { name: key, available: 0, claimed: 0, delivered: 0, bundles: [] });
    }
    const entry = pointsMap.get(key);
    entry.bundles.push(b);
    if (b.status === 'AVAILABLE') entry.available += b.qty;
    else if (b.status === 'CLAIMED') entry.claimed += b.qty;
    else if (b.status === 'DELIVERED') entry.delivered += b.qty;
  }
  const points = Array.from(pointsMap.values());

  return (
    <>
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{stats ? stats.items_available : '–'}</div>
          <div className="stat-label">Items Available</div>
        </div>
        <div className="stat-card">
          <div className="stat-value amber">{stats ? stats.items_claimed : '–'}</div>
          <div className="stat-label">In Transit</div>
        </div>
        <div className="stat-card">
          <div className="stat-value emerald">{stats ? stats.items_delivered : '–'}</div>
          <div className="stat-label">Delivered</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{stats ? stats.open_requests : '–'}</div>
          <div className="stat-label">Open Requests</div>
        </div>
      </div>

      {stats && stats.needs_review_claims > 0 && (
        <div className="alert-banner alert-red">
          <strong>{stats.needs_review_claims} active claim(s) need volunteer review</strong> after a shelter updated its request. Open the <strong>Volunteer</strong> tab to acknowledge or release.
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2>Shelter Requests</h2>
          <span className="muted">{requests.length} total</span>
        </div>
        {loading ? (
          <div className="list-stack">
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : requests.length === 0 ? (
          <div className="empty-state">
            No shelter requests yet. Open <strong>Demo</strong> to seed Delhi NCR data in one tap.
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button className="btn btn-ice btn-sm" onClick={onGoDemo}>Open Demo Tools</button>
            </div>
          </div>
        ) : (
          <div className="list-stack">
            {requests.map((r) => {
              const pct = r.qty_needed > 0 ? Math.min(100, Math.round((r.qty_allocated / r.qty_needed) * 100)) : 0;
              const isChanged = r.status === 'CHANGED';
              const isDone = r.status === 'FULFILLED';
              return (
                <div key={r.request_id} className={`item-row ${isChanged ? 'review' : ''}`}>
                  <div className="row-top">
                    <div className="row-title">{r.shelter_name}</div>
                    <span className={`badge badge-${r.status.toLowerCase()}`}>{r.status}</span>
                  </div>
                  <div className="row-meta">
                    {r.qty_allocated} / {r.qty_needed} {r.item_type}(s) allocated
                    {r.deadline ? ` • Due ${formatTime(r.deadline)}` : ''}
                  </div>
                  <div className="progress-track">
                    <div
                      className={`progress-fill ${isDone ? 'done' : isChanged ? 'changed' : ''}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {(r.status === 'OPEN' || r.status === 'PARTIAL') && (
                    <div className="btn-row">
                      <button className="btn btn-ice btn-sm" onClick={() => onGoVolunteer(r.request_id)}>
                        Find matching stock →
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2>Collection Points</h2>
          <span className="muted">{points.length} active</span>
        </div>
        {loading ? (
          <div className="list-stack">
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : points.length === 0 ? (
          <div className="empty-state">No donated bundles yet. Add stock from the Drop Point tab.</div>
        ) : (
          <div className="list-stack">
            {points.map((pt) => (
              <div key={pt.name} className="item-row">
                <div className="row-top">
                  <div className="row-title">{pt.name}</div>
                  <span className={`badge ${pt.available > 0 ? 'badge-available' : 'badge-claimed'}`}>
                    {pt.available} ready
                  </span>
                </div>
                <div className="row-meta">
                  {pt.bundles.map((b) => `${b.qty} ${b.item_type}(s) [${b.status}]`).join(' • ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2>Live Activity Feed</h2>
          <span className="muted">Auto-refresh 3s</span>
        </div>
        {events.length === 0 ? (
          <div className="empty-state">Activity will appear here as bundles are added and claimed.</div>
        ) : (
          <div className="feed-list">
            {events.map((ev) => (
              <div key={ev.event_id} className={`feed-item ${ev.type}`}>
                <div>{ev.message}</div>
                <div className="feed-time">{ev.type} • {formatTime(ev.ts)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
