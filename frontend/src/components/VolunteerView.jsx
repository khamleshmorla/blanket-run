import React, { useEffect, useState } from 'react';
import { api, newIdempotencyKey } from '../api.js';
import { IconAlert, IconCheck, IconMapPin } from './Icons.jsx';

export default function VolunteerView({
  volunteerName,
  requests,
  selectedRequestId,
  setSelectedRequestId,
  onToast,
  onRefresh,
}) {
  const [matches, setMatches] = useState([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [myClaims, setMyClaims] = useState([]);
  const [allReviewClaims, setAllReviewClaims] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [conflictState, setConflictState] = useState(null);
  const [lastClaimed, setLastClaimed] = useState(null);

  const selectable = requests.filter((r) => r.status === 'OPEN' || r.status === 'PARTIAL');
  const activeReqId = selectedRequestId || selectable[0]?.request_id || requests[0]?.request_id || '';
  const activeReq = requests.find((r) => r.request_id === activeReqId);

  const loadMatches = async (reqId) => {
    if (!reqId) {
      setMatches([]);
      return;
    }
    setLoadingMatches(true);
    try {
      const data = await api.getMatches(reqId);
      setMatches(data.matches || []);
    } catch {
      setMatches([]);
    } finally {
      setLoadingMatches(false);
    }
  };

  const loadMyClaims = async () => {
    try {
      const [mine, all] = await Promise.all([
        volunteerName.trim()
          ? api.listClaims({ volunteer_name: volunteerName.trim() })
          : Promise.resolve({ claims: [] }),
        api.listClaims(),
      ]);
      setMyClaims(mine.claims || []);
      setAllReviewClaims((all.claims || []).filter((c) => c.status === 'NEEDS_REVIEW'));
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadMatches(activeReqId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReqId]);

  useEffect(() => {
    loadMyClaims();
    const t = setInterval(loadMyClaims, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volunteerName]);

  const handleClaim = async (bundle) => {
    if (!volunteerName.trim()) {
      onToast('Enter your name in the sidebar before claiming.', 'error');
      return;
    }
    setBusyId(bundle.bundle_id);
    setConflictState(null);
    setLastClaimed(null);
    try {
      const claim = await api.createClaim({
        bundle_id: bundle.bundle_id,
        request_id: activeReqId,
        volunteer_name: volunteerName.trim(),
        idempotency_key: newIdempotencyKey('ui'),
      });
      setLastClaimed({ bundle, claim });
      onToast(`Reserved ${bundle.qty} ${bundle.item_type}(s) from ${bundle.point_name}.`, 'success');
      await Promise.all([loadMatches(activeReqId), loadMyClaims(), onRefresh()]);
    } catch (err) {
      const nextBest =
        matches.find((m) => m.bundle_id !== bundle.bundle_id && m.fits_remaining) ||
        matches.find((m) => m.bundle_id !== bundle.bundle_id);
      if (err.code === 'ALREADY_CLAIMED') {
        setConflictState({
          message: `${bundle.point_name} was just claimed by another volunteer.`,
          nextBest: nextBest || null,
        });
        onToast('Someone just claimed this bundle — next best match suggested.', 'info');
      } else {
        onToast(err.message || 'Could not claim bundle.', 'error');
      }
      await Promise.all([loadMatches(activeReqId), onRefresh()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimAction = async (claimId, action) => {
    setBusyId(claimId);
    try {
      if (action === 'deliver') await api.deliverClaim(claimId);
      if (action === 'release') await api.releaseClaim(claimId);
      if (action === 'acknowledge') await api.acknowledgeClaim(claimId);
      const msgs = {
        deliver: 'Delivery confirmed. Inventory updated.',
        release: 'Claim released. Bundle returned to AVAILABLE.',
        acknowledge: 'Acknowledged. Proceeding as a bonus drop.',
      };
      onToast(msgs[action], 'success');
      await Promise.all([loadMyClaims(), loadMatches(activeReqId), onRefresh()]);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const otherReviewClaims = allReviewClaims.filter(
    (c) => (c.volunteer_name || '').trim().toLowerCase() !== volunteerName.trim().toLowerCase(),
  );
  const totalReviewCount = allReviewClaims.length;

  return (
    <>
      {totalReviewCount > 0 && (
        <div className="banner banner-red">
          <IconAlert />
          <div>
            <strong>Action Required:</strong> A shelter updated its request affecting{' '}
            <strong>{totalReviewCount}</strong> active claim(s) across the board. Choose{' '}
            <strong>Acknowledge (Bonus Drop)</strong> or <strong>Release Bundle</strong> on the right to resolve them.
          </div>
        </div>
      )}

      <div className="split-grid even">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Ranked Stock Matches</h2>
              <div className="panel-subtitle">Ordered by fit → haversine distance → bundle age</div>
            </div>
          </div>
          <div className="panel-body stack">
            <div className="field">
              <label htmlFor="req-select">Target Shelter Request</label>
              <select
                id="req-select"
                value={activeReqId}
                onChange={(e) => {
                  setSelectedRequestId(e.target.value);
                  setConflictState(null);
                  setLastClaimed(null);
                }}
              >
                {requests.length === 0 && <option value="">No requests yet — seed in Demo Lab</option>}
                {requests.map((r) => (
                  <option key={r.request_id} value={r.request_id}>
                    {r.shelter_name} · {r.qty_allocated}/{r.qty_needed} {r.item_type}(s) [{r.status}]
                  </option>
                ))}
              </select>
            </div>

            {activeReq && (
              <div className="banner banner-blue" style={{ padding: '10px 12px' }}>
                <div>
                  Remaining need for <strong>{activeReq.shelter_name}</strong>:{' '}
                  <strong>{Math.max(0, activeReq.qty_needed - activeReq.qty_allocated)} {activeReq.item_type}(s)</strong>
                </div>
              </div>
            )}

            {lastClaimed && (
              <div className="banner banner-emerald">
                <IconCheck />
                <div>
                  <strong>Claimed atomically.</strong> Pick up {lastClaimed.bundle.qty} {lastClaimed.bundle.item_type}(s) from{' '}
                  <strong>{lastClaimed.bundle.point_name}</strong>.{' '}
                  <span className="mono">{lastClaimed.claim.claim_id.slice(0, 12)}</span>
                </div>
              </div>
            )}

            {conflictState && (
              <div className="banner banner-amber">
                <IconAlert />
                <div style={{ flex: 1 }}>
                  <strong>{conflictState.message}</strong>
                  {conflictState.nextBest ? (
                    <div style={{ marginTop: 8 }}>
                      Recommended alternative: <strong>{conflictState.nextBest.point_name}</strong> (
                      {conflictState.nextBest.qty} {conflictState.nextBest.item_type}(s),{' '}
                      {conflictState.nextBest.distance_km} km).
                      <div className="btn-row" style={{ marginTop: 8 }}>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={busyId === conflictState.nextBest.bundle_id}
                          onClick={() => handleClaim(conflictState.nextBest)}
                        >
                          Claim Next Best Match
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginTop: 4 }}>No other matching bundles are available right now.</div>
                  )}
                </div>
              </div>
            )}

            {loadingMatches ? (
              <div className="stack">
                <div className="skeleton" />
                <div className="skeleton" />
              </div>
            ) : matches.length === 0 ? (
              <div className="empty-state">No AVAILABLE bundles match this request.</div>
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                {matches.map((m, idx) => (
                  <div key={m.bundle_id} className={`match-card ${idx === 0 && m.fits_remaining ? 'top' : ''}`}>
                    <div className="match-top">
                      <div>
                        {idx === 0 && m.fits_remaining && <span className="rank-tag">#1 Recommended Match</span>}
                        <div className="cell-primary" style={{ fontSize: 14.5 }}>{m.point_name}</div>
                        <div className="cell-sub" style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 3 }}>
                          <IconMapPin width={13} height={13} />
                          {m.distance_km} km away · <strong>{m.qty} {m.item_type}(s)</strong>
                        </div>
                      </div>
                      <span className={`pill ${m.fits_remaining ? 'pill-available' : 'pill-claimed'}`}>
                        {m.fits_remaining ? 'Good Fit' : 'Oversized'}
                      </span>
                    </div>
                    <div className="match-why">{m.why}</div>
                    <button
                      className="btn btn-primary btn-full"
                      disabled={busyId === m.bundle_id}
                      onClick={() => handleClaim(m)}
                    >
                      {busyId === m.bundle_id ? 'Executing transaction...' : `Claim ${m.qty} ${m.item_type}(s)`}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="stack">
          {otherReviewClaims.length > 0 && (
            <section className="panel" style={{ borderColor: 'var(--red-border)' }}>
              <div className="panel-header" style={{ background: 'var(--red-bg)' }}>
                <div>
                  <h2 className="panel-title" style={{ color: '#991b1b' }}>Needs Review Queue</h2>
                  <div className="panel-subtitle" style={{ color: '#b91c1c' }}>
                    Flagged claims assigned to other volunteers
                  </div>
                </div>
                <span className="pill pill-needs_review">{otherReviewClaims.length} pending</span>
              </div>
              <div className="panel-body stack" style={{ gap: 12 }}>
                {otherReviewClaims.map((c) => (
                  <div key={c.claim_id} className="claim-card review">
                    <div className="match-top">
                      <div>
                        <div className="cell-primary">
                          {c.qty} item(s) · Volunteer: {c.volunteer_name}
                        </div>
                        <div className="cell-sub mono">
                          {c.claim_id.slice(0, 12)} · {c.bundle_id}
                        </div>
                      </div>
                      <span className="pill pill-needs_review">NEEDS_REVIEW</span>
                    </div>
                    <div className="btn-row">
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={busyId === c.claim_id}
                        onClick={() => handleClaimAction(c.claim_id, 'acknowledge')}
                      >
                        Acknowledge (Bonus Drop)
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        disabled={busyId === c.claim_id}
                        onClick={() => handleClaimAction(c.claim_id, 'release')}
                      >
                        Release Bundle
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">My Active Claims</h2>
                <div className="panel-subtitle">Signed in as <strong>{volunteerName || 'unnamed'}</strong></div>
              </div>
              <span className="pill pill-open">{myClaims.length} total</span>
            </div>
            <div className="panel-body stack" style={{ gap: 12 }}>
              {myClaims.length === 0 ? (
                <div className="empty-state">Claims created under <strong>{volunteerName || 'your name'}</strong> will appear here.</div>
              ) : (
                myClaims.map((c) => {
                  const isReview = c.status === 'NEEDS_REVIEW';
                  const isActive = c.status === 'ACTIVE';
                  return (
                    <div key={c.claim_id} className={`claim-card ${isReview ? 'review' : ''}`}>
                      <div className="match-top">
                        <div>
                          <div className="cell-primary">{c.qty} item(s) reserved</div>
                          <div className="cell-sub mono">
                            {c.claim_id.slice(0, 12)} · {c.bundle_id}
                          </div>
                        </div>
                        <span className={`pill pill-${c.status.toLowerCase()}`}>{c.status}</span>
                      </div>
                      {(isReview || isActive) && (
                        <div className="btn-row">
                          {isReview && (
                            <button
                              className="btn btn-primary btn-sm"
                              disabled={busyId === c.claim_id}
                              onClick={() => handleClaimAction(c.claim_id, 'acknowledge')}
                            >
                              Acknowledge (Bonus Drop)
                            </button>
                          )}
                          {isActive && (
                            <button
                              className="btn btn-emerald btn-sm"
                              disabled={busyId === c.claim_id}
                              onClick={() => handleClaimAction(c.claim_id, 'deliver')}
                            >
                              Mark Delivered
                            </button>
                          )}
                          <button
                            className="btn btn-danger btn-sm"
                            disabled={busyId === c.claim_id}
                            onClick={() => handleClaimAction(c.claim_id, 'release')}
                          >
                            Release Bundle
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
