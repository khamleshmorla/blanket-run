import React, { useEffect, useState } from 'react';
import { api, newIdempotencyKey } from '../api.js';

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
  const [busyId, setBusyId] = useState(null);
  const [conflictState, setConflictState] = useState(null);
  const [lastClaimed, setLastClaimed] = useState(null);

  const selectableRequests = requests.filter((r) => r.status === 'OPEN' || r.status === 'PARTIAL');
  const activeReqId = selectedRequestId || selectableRequests[0]?.request_id || requests[0]?.request_id || '';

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
    if (!volunteerName.trim()) {
      setMyClaims([]);
      return;
    }
    try {
      const data = await api.listClaims({ volunteer_name: volunteerName.trim() });
      setMyClaims(data.claims || []);
    } catch {
      // keep existing state on transient error
    }
  };

  useEffect(() => {
    loadMatches(activeReqId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReqId]);

  useEffect(() => {
    loadMyClaims();
    const timer = setInterval(loadMyClaims, 3000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volunteerName]);

  const handleClaim = async (bundle) => {
    if (!volunteerName.trim()) {
      onToast('Enter your name at the top before claiming.', 'error');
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
      onToast(`Claimed! Head to ${bundle.point_name} for ${bundle.qty} ${bundle.item_type}(s).`, 'success');
      await Promise.all([loadMatches(activeReqId), loadMyClaims(), onRefresh()]);
    } catch (err) {
      const nextBest = matches.find((m) => m.bundle_id !== bundle.bundle_id && m.fits_remaining) || matches.find((m) => m.bundle_id !== bundle.bundle_id);
      if (err.code === 'ALREADY_CLAIMED') {
        setConflictState({
          failedBundleName: bundle.point_name,
          message: 'Someone just claimed this bundle.',
          nextBest: nextBest || null,
        });
        onToast('Someone just claimed this bundle! Suggested next match below.', 'info');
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
        deliver: 'Marked delivered! Thank you for helping tonight.',
        release: 'Claim released — bundle is AVAILABLE again.',
        acknowledge: 'Acknowledged! Keeping this pickup as a bonus drop.',
      };
      onToast(msgs[action], 'success');
      await Promise.all([loadMyClaims(), loadMatches(activeReqId), onRefresh()]);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const reviewClaims = myClaims.filter((c) => c.status === 'NEEDS_REVIEW');

  return (
    <>
      {reviewClaims.length > 0 && (
        <div className="alert-banner alert-red">
          <strong>Action needed:</strong> A shelter lowered or changed its request affecting{' '}
          <strong>{reviewClaims.length}</strong> of your active claim(s). Choose{' '}
          <strong>Acknowledge (bonus drop)</strong> or <strong>Release</strong> below.
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2>Find a Pickup</h2>
          <span className="muted">Ranked by fit → distance → age</span>
        </div>

        <div className="field">
          <label htmlFor="req-select">Choose shelter request</label>
          <select
            id="req-select"
            value={activeReqId}
            onChange={(e) => {
              setSelectedRequestId(e.target.value);
              setConflictState(null);
              setLastClaimed(null);
            }}
          >
            {requests.length === 0 && <option value="">No requests available — seed in Demo tab</option>}
            {requests.map((r) => (
              <option key={r.request_id} value={r.request_id}>
                {r.shelter_name} — {r.qty_allocated}/{r.qty_needed} {r.item_type}(s) [{r.status}]
              </option>
            ))}
          </select>
        </div>

        {lastClaimed && (
          <div className="alert-banner alert-emerald" style={{ marginTop: 12 }}>
            <strong>Claimed!</strong> Pick up {lastClaimed.bundle.qty} {lastClaimed.bundle.item_type}(s) from{' '}
            {lastClaimed.bundle.point_name}. Claim ID: <code>{lastClaimed.claim.claim_id.slice(0, 12)}</code>
          </div>
        )}

        {conflictState && (
          <div className="alert-banner alert-amber" style={{ marginTop: 12 }}>
            <strong>{conflictState.message}</strong>
            {conflictState.nextBest ? (
              <div style={{ marginTop: 8 }}>
                Next best match: <strong>{conflictState.nextBest.point_name}</strong> ({conflictState.nextBest.qty}{' '}
                {conflictState.nextBest.item_type}(s), {conflictState.nextBest.distance_km} km).
                <div className="btn-row">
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
        )}

        <div className="list-stack" style={{ marginTop: 12 }}>
          {loadingMatches ? (
            <>
              <div className="skeleton" />
              <div className="skeleton" />
            </>
          ) : matches.length === 0 ? (
            <div className="empty-state">No AVAILABLE bundles match this shelter request yet.</div>
          ) : (
            matches.map((m, idx) => (
              <div key={m.bundle_id} className={`item-row ${idx === 0 && m.fits_remaining ? 'highlight' : ''}`}>
                <div className="row-top">
                  <div>
                    <div className="row-title">
                      {idx === 0 ? '★ ' : ''}
                      {m.point_name}
                    </div>
                    <div className="row-meta">
                      <strong>{m.qty} {m.item_type}(s)</strong> • {m.distance_km} km away
                    </div>
                  </div>
                  <span className={`badge ${m.fits_remaining ? 'badge-available' : 'badge-claimed'}`}>
                    {m.fits_remaining ? 'Good fit' : 'Oversized'}
                  </span>
                </div>
                <div className="row-meta" style={{ color: 'var(--ice)' }}>
                  Why: {m.why}
                </div>
                <div className="btn-row">
                  <button
                    className="btn btn-primary btn-full"
                    disabled={busyId === m.bundle_id}
                    onClick={() => handleClaim(m)}
                  >
                    {busyId === m.bundle_id ? 'Claiming atomically...' : `Claim ${m.qty} ${m.item_type}(s)`}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2>My Claims ({volunteerName || 'unnamed'})</h2>
          <span className="muted">{myClaims.length} total</span>
        </div>
        {myClaims.length === 0 ? (
          <div className="empty-state">Claim a bundle above to see your active pickups here.</div>
        ) : (
          <div className="list-stack">
            {myClaims.map((c) => {
              const isReview = c.status === 'NEEDS_REVIEW';
              const isActive = c.status === 'ACTIVE';
              return (
                <div key={c.claim_id} className={`item-row ${isReview ? 'review' : ''}`}>
                  <div className="row-top">
                    <div className="row-title">
                      {c.qty} item(s) • <code>{c.claim_id.slice(0, 10)}</code>
                    </div>
                    <span className={`badge badge-${c.status.toLowerCase()}`}>{c.status}</span>
                  </div>
                  <div className="row-meta">
                    Bundle: <code>{c.bundle_id}</code> → Request: <code>{c.request_id}</code>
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
            })}
          </div>
        )}
      </div>
    </>
  );
}
