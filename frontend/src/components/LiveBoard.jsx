import React from 'react';
import {
  IconAlert,
  IconArrowRight,
  IconBox,
  IconCheck,
  IconFlask,
  IconHome,
  IconTruck,
} from './Icons.jsx';

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

export default function LiveBoard({
  stats,
  bundles,
  requests,
  events,
  loading,
  onGoVolunteer,
  onGoDemo,
  onQuickSeed,
  seeding,
}) {
  const pointsMap = new Map();
  for (const b of bundles) {
    if (!pointsMap.has(b.point_name)) {
      pointsMap.set(b.point_name, {
        name: b.point_name,
        available: 0,
        claimed: 0,
        delivered: 0,
        count: 0,
        types: new Set(),
      });
    }
    const p = pointsMap.get(b.point_name);
    p.count += 1;
    p.types.add(b.item_type);
    if (b.status === 'AVAILABLE') p.available += b.qty;
    else if (b.status === 'CLAIMED') p.claimed += b.qty;
    else if (b.status === 'DELIVERED') p.delivered += b.qty;
  }
  const points = Array.from(pointsMap.values());

  return (
    <>
      {stats && stats.needs_review_claims > 0 && (
        <div className="banner banner-red">
          <IconAlert />
          <div style={{ flex: 1 }}>
            <strong>{stats.needs_review_claims} active claim(s) flagged NEEDS_REVIEW.</strong> A shelter changed its request mid-route. Volunteers must acknowledge or release those pickups.
          </div>
          <button className="btn btn-danger btn-sm" onClick={() => onGoVolunteer('')}>
            Review Claims
          </button>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-top">
            <span>Available Stock</span>
            <span className="kpi-icon emerald"><IconBox /></span>
          </div>
          <div className="kpi-value">{stats ? stats.items_available : '—'}</div>
          <div className="kpi-hint">{stats ? `${stats.total_bundles} total bundles` : 'Loading...'}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>In Transit</span>
            <span className="kpi-icon amber"><IconTruck /></span>
          </div>
          <div className="kpi-value">{stats ? stats.items_claimed : '—'}</div>
          <div className="kpi-hint">Atomically reserved</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>Delivered</span>
            <span className="kpi-icon blue"><IconCheck /></span>
          </div>
          <div className="kpi-value">{stats ? stats.items_delivered : '—'}</div>
          <div className="kpi-hint">Confirmed drop-offs</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>Open Requests</span>
            <span className={`kpi-icon ${stats?.needs_review_claims > 0 ? 'red' : 'blue'}`}><IconHome /></span>
          </div>
          <div className="kpi-value">{stats ? stats.open_requests : '—'}</div>
          <div className="kpi-hint">
            {stats?.needs_review_claims > 0 ? `${stats.needs_review_claims} needs review` : 'All shelters synced'}
          </div>
        </div>
      </div>

      <div className="split-grid wide-left">
        <div className="stack">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Shelter Fulfillment</h2>
                <div className="panel-subtitle">Real-time allocation progress across active night shelters</div>
              </div>
              <span className="pill pill-open">{requests.length} requests</span>
            </div>
            <div className="panel-body tight">
              {loading ? (
                <div style={{ padding: 18 }} className="stack">
                  <div className="skeleton" />
                  <div className="skeleton" />
                </div>
              ) : requests.length === 0 ? (
                <div className="empty-state">
                  <p style={{ marginTop: 0 }}>No shelter requests yet.</p>
                  <button className="btn btn-primary btn-sm" disabled={seeding} onClick={onQuickSeed}>
                    {seeding ? 'Seeding...' : 'Seed Delhi NCR Demo Data'}
                  </button>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Shelter</th>
                        <th>Item</th>
                        <th>Allocation</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {requests.map((r) => {
                        const pct = r.qty_needed > 0 ? Math.min(100, Math.round((r.qty_allocated / r.qty_needed) * 100)) : 0;
                        const isChanged = r.status === 'CHANGED';
                        const isDone = r.status === 'FULFILLED';
                        return (
                          <tr key={r.request_id} className={isChanged ? 'row-review' : ''}>
                            <td>
                              <div className="cell-primary">{r.shelter_name}</div>
                              <div className="cell-sub">Due {fmtTime(r.deadline)}</div>
                            </td>
                            <td style={{ textTransform: 'capitalize' }}>{r.item_type}</td>
                            <td>
                              <div className="cell-primary mono" style={{ fontSize: 12 }}>
                                {r.qty_allocated} / {r.qty_needed} ({pct}%)
                              </div>
                              <div className="progress">
                                <span
                                  className={isDone ? 'done' : isChanged ? 'changed' : ''}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                            <td>
                              <span className={`pill pill-${r.status.toLowerCase()}`}>{r.status}</span>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              {(r.status === 'OPEN' || r.status === 'PARTIAL') && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => onGoVolunteer(r.request_id)}
                                >
                                  Dispatch
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Collection Points</h2>
                <div className="panel-subtitle">Aggregated stock by donation hub</div>
              </div>
              <span className="pill pill-available">{points.length} hubs</span>
            </div>
            <div className="panel-body tight">
              {loading ? (
                <div style={{ padding: 18 }} className="stack">
                  <div className="skeleton" />
                </div>
              ) : points.length === 0 ? (
                <div className="empty-state">No donation bundles logged yet.</div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Hub Name</th>
                        <th>Items</th>
                        <th>Available</th>
                        <th>Claimed</th>
                        <th>Delivered</th>
                      </tr>
                    </thead>
                    <tbody>
                      {points.map((pt) => (
                        <tr key={pt.name}>
                          <td>
                            <div className="cell-primary">{pt.name}</div>
                            <div className="cell-sub">{pt.count} bundle(s)</div>
                          </td>
                          <td style={{ textTransform: 'capitalize' }}>{Array.from(pt.types).join(', ')}</td>
                          <td>
                            <span className={`pill ${pt.available > 0 ? 'pill-available' : 'pill-released'}`}>
                              {pt.available}
                            </span>
                          </td>
                          <td>{pt.claimed}</td>
                          <td>{pt.delivered}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Quick Demo Launcher</h2>
                <div className="panel-subtitle">Run key scenarios for judges & video</div>
              </div>
              <IconFlask style={{ color: 'var(--accent)' }} />
            </div>
            <div className="panel-body">
              <div className="quick-demo-list">
                <button className="quick-demo-btn" disabled={seeding} onClick={onQuickSeed}>
                  <span>
                    Seed Delhi NCR Data
                    <span className="quick-demo-sub">4 collection points, 3 Rain Baseras</span>
                  </span>
                  <IconArrowRight />
                </button>
                <button className="quick-demo-btn" onClick={onGoDemo}>
                  <span>
                    Open Demo Lab
                    <span className="quick-demo-sub">10-way race test, rival claim, shelter change</span>
                  </span>
                  <IconArrowRight />
                </button>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Live Activity Feed</h2>
                <div className="panel-subtitle">Polls DynamoDB Events table every 3s</div>
              </div>
            </div>
            <div className="panel-body tight">
              {events.length === 0 ? (
                <div className="empty-state">Events will stream here as actions occur.</div>
              ) : (
                <div className="timeline">
                  {events.slice(0, 12).map((ev) => (
                    <div key={ev.event_id} className="timeline-item">
                      <span className={`timeline-dot ${ev.type}`} />
                      <div>
                        <div style={{ color: 'var(--ink)' }}>{ev.message}</div>
                        <div className="timeline-meta">
                          <span className="mono">{ev.type}</span> · {fmtTime(ev.ts)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
