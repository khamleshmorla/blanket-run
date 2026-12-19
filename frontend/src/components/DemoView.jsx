import React, { useState } from 'react';
import { api, newIdempotencyKey } from '../api.js';
import { IconAlert, IconArrowRight, IconCheck, IconShield, IconZap } from './Icons.jsx';

export default function DemoView({ bundles, requests, onToast, onRefresh, onNavigate }) {
  const [busy, setBusy] = useState('');
  const [seedInfo, setSeedInfo] = useState(null);
  const [rivalResult, setRivalResult] = useState(null);
  const [raceResults, setRaceResults] = useState(null);
  const [changeResult, setChangeResult] = useState(null);

  const handleSeed = async () => {
    setBusy('seed');
    try {
      const res = await api.seedDemo();
      setSeedInfo(res);
      onToast(`Seeded ${res.bundles_created} hubs and ${res.requests_created} shelters.`, 'success');
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleSimulateRival = async () => {
    const availBundle = bundles.find((b) => b.status === 'AVAILABLE');
    const matchingReq = availBundle
      ? requests.find(
          (r) =>
            (r.status === 'OPEN' || r.status === 'PARTIAL') &&
            r.item_type === availBundle.item_type &&
            r.qty_allocated + availBundle.qty <= r.qty_needed,
        )
      : null;

    if (!availBundle || !matchingReq) {
      onToast('No matching AVAILABLE bundle & OPEN request. Run Step 01 first.', 'error');
      return;
    }

    setBusy('rival');
    setRivalResult(null);
    try {
      const claim = await api.createClaim({
        bundle_id: availBundle.bundle_id,
        request_id: matchingReq.request_id,
        volunteer_name: 'RivalBot',
        idempotency_key: newIdempotencyKey('rival'),
      });
      setRivalResult({ bundle: availBundle, request: matchingReq, claim });
      onToast(`RivalBot reserved ${availBundle.point_name}.`, 'info');
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleRaceTest = async () => {
    setBusy('race');
    setRaceResults(null);
    try {
      const bundle = await api.createBundle({
        point_name: 'Demo Race Hub',
        lat: 28.6315,
        lng: 77.2167,
        item_type: 'blanket',
        qty: 5,
      });
      const req = await api.createRequest({
        shelter_name: 'Demo Race Shelter',
        lat: 28.6675,
        lng: 77.2282,
        item_type: 'blanket',
        qty_needed: 10,
        deadline: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      });

      const promises = Array.from({ length: 10 }, (_, idx) => {
        const started = performance.now();
        return api
          .createClaim({
            bundle_id: bundle.bundle_id,
            request_id: req.request_id,
            volunteer_name: `Vol-${idx + 1}`,
            idempotency_key: newIdempotencyKey(`race-${idx + 1}`),
          })
          .then((res) => ({
            idx: idx + 1,
            status: 201,
            code: 'CLAIMED',
            ms: Math.round(performance.now() - started),
            claimId: res.claim_id,
          }))
          .catch((err) => ({
            idx: idx + 1,
            status: err.status || 500,
            code: err.code || 'ERROR',
            ms: Math.round(performance.now() - started),
          }));
      });

      const results = await Promise.all(promises);
      const wins = results.filter((r) => r.status === 201).length;
      const already = results.filter((r) => r.code === 'ALREADY_CLAIMED').length;
      setRaceResults({ bundleId: bundle.bundle_id, requestId: req.request_id, wins, already, results });
      onToast(`Race verified: ${wins} winner (201), ${already} ALREADY_CLAIMED (409).`, wins === 1 ? 'success' : 'error');
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleShelterChangesMind = async () => {
    const candidateReq = requests.find((r) => r.qty_allocated > 0 && r.status !== 'CHANGED');
    if (!candidateReq) {
      onToast('No request with an active claim yet. Run Step 02 or 03 first.', 'error');
      return;
    }

    setBusy('change');
    setChangeResult(null);
    try {
      const lowered = Math.max(1, candidateReq.qty_allocated - 1);
      const updated = await api.patchRequest(candidateReq.request_id, { qty_needed: lowered });
      setChangeResult({
        shelterName: candidateReq.shelter_name,
        oldQty: candidateReq.qty_needed,
        newQty: lowered,
        flaggedCount: updated.flagged_claim_ids?.length || 0,
      });
      onToast(`Flagged ${updated.flagged_claim_ids?.length || 0} claim(s) as NEEDS_REVIEW.`, 'info');
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="banner banner-blue">
        <IconShield />
        <div>
          <strong>Interactive Concurrency Lab.</strong> Run these 4 steps in order during your 3-minute demo to prove atomic DynamoDB transactions, rival conflict handling, and shelter-change review flows against live AWS.
        </div>
      </div>

      <div className="demo-grid">
        <article className="step-card">
          <div className="step-head">
            <span className="step-num">01</span>
            <div>
              <h3 className="step-title">Seed Delhi NCR Data</h3>
              <p className="step-desc">
                Creates 4 collection points (Connaught Place, Karol Bagh, Lajpat Nagar, Hauz Khas) and 3 Rain Basera night shelters.
              </p>
            </div>
          </div>
          <div className="btn-row" style={{ marginTop: 'auto' }}>
            <button className="btn btn-primary" disabled={busy !== ''} onClick={handleSeed}>
              {busy === 'seed' ? 'Seeding...' : 'Seed Demo Data'}
            </button>
            <button className="btn btn-secondary" onClick={() => onNavigate('board')}>
              View Overview <IconArrowRight width={15} height={15} />
            </button>
          </div>
          {seedInfo && (
            <div className="banner banner-emerald" style={{ padding: '9px 12px' }}>
              <IconCheck width={16} height={16} />
              <span>Created {seedInfo.bundles_created} bundles and {seedInfo.requests_created} shelter requests.</span>
            </div>
          )}
        </article>

        <article className="step-card">
          <div className="step-head">
            <span className="step-num">02</span>
            <div>
              <h3 className="step-title">Simulate Rival Volunteer</h3>
              <p className="step-desc">
                Fires a competing claim as <strong>RivalBot</strong> on the next AVAILABLE bundle to demonstrate live contention.
              </p>
            </div>
          </div>
          <div className="btn-row" style={{ marginTop: 'auto' }}>
            <button className="btn btn-accent" disabled={busy !== ''} onClick={handleSimulateRival}>
              {busy === 'rival' ? 'Firing claim...' : 'Simulate Rival Claim'}
            </button>
            <button className="btn btn-secondary" onClick={() => onNavigate('volunteer')}>
              Open Dispatch <IconArrowRight width={15} height={15} />
            </button>
          </div>
          {rivalResult && (
            <div className="banner banner-amber" style={{ padding: '9px 12px' }}>
              <IconAlert width={16} height={16} />
              <span>RivalBot reserved <strong>{rivalResult.bundle.point_name}</strong> ({rivalResult.bundle.qty} {rivalResult.bundle.item_type}s).</span>
            </div>
          )}
        </article>

        <article className="step-card featured">
          <div className="step-head">
            <span className="step-num">03</span>
            <div style={{ flex: 1 }}>
              <h3 className="step-title">10-Way Concurrency Race Test (Headline Feature)</h3>
              <p className="step-desc">
                Spawns a fresh bundle and fires <strong>10 simultaneous POST /claims</strong> requests via <span className="mono">Promise.all</span>. DynamoDB <span className="mono">TransactWriteItems</span> enforces exactly <strong>1 winner (201)</strong> and rejects all <strong>9 rivals (409 ALREADY_CLAIMED)</strong>.
              </p>
            </div>
            <button className="btn btn-primary btn-lg" disabled={busy !== ''} onClick={handleRaceTest}>
              <IconZap width={16} height={16} />
              {busy === 'race' ? 'Racing...' : 'Run 10-Way Race'}
            </button>
          </div>

          {raceResults && (
            <>
              <div className={`banner ${raceResults.wins === 1 ? 'banner-emerald' : 'banner-red'}`}>
                <IconCheck />
                <div>
                  <strong>
                    {raceResults.wins} Winner (HTTP 201) · {raceResults.already} Rejected (HTTP 409 ALREADY_CLAIMED)
                  </strong>{' '}
                  — bundle <span className="mono">{raceResults.bundleId}</span>
                </div>
              </div>
              <div className="race-matrix">
                {raceResults.results.map((r) => (
                  <div key={r.idx} className={`race-slot ${r.status === 201 ? 'win' : 'lose'}`}>
                    <span className="race-slot-name">Vol-{String(r.idx).padStart(2, '0')}</span>
                    <span className="race-slot-code">{r.status === 201 ? '201 CLAIMED' : `${r.status} ${r.code}`}</span>
                    <span className="race-slot-ms">{r.ms} ms</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </article>

        <article className="step-card" style={{ gridColumn: '1 / -1' }}>
          <div className="step-head">
            <span className="step-num">04</span>
            <div style={{ flex: 1 }}>
              <h3 className="step-title">Shelter Changes Its Mind (Review & SNS Flow)</h3>
              <p className="step-desc">
                Lowers an allocated shelter request below its current allocation, setting the request to <strong>CHANGED</strong>, flagging the most recent active claim(s) as <strong>NEEDS_REVIEW</strong>, emitting an Event, and publishing to Amazon SNS.
              </p>
            </div>
            <div className="btn-row">
              <button className="btn btn-danger" disabled={busy !== ''} onClick={handleShelterChangesMind}>
                {busy === 'change' ? 'Updating...' : 'Trigger Shelter Change'}
              </button>
              <button className="btn btn-secondary" onClick={() => onNavigate('volunteer')}>
                Inspect Red Banner <IconArrowRight width={15} height={15} />
              </button>
            </div>
          </div>
          {changeResult && (
            <div className="banner banner-red">
              <IconAlert />
              <div>
                <strong>{changeResult.shelterName}</strong> lowered need from <strong>{changeResult.oldQty}</strong> to{' '}
                <strong>{changeResult.newQty}</strong> — flagged <strong>{changeResult.flaggedCount}</strong> claim(s) as{' '}
                <span className="mono">NEEDS_REVIEW</span>.
              </div>
            </div>
          )}
        </article>
      </div>

      <div className="aws-strip">
        <strong style={{ color: 'var(--ink)' }}>Live AWS Stack (ap-south-1):</strong>
        <span className="aws-tag">API Gateway HTTP v2</span>
        <span className="aws-tag">Lambda Python 3.12 arm64</span>
        <span className="aws-tag">DynamoDB TransactWriteItems</span>
        <span className="aws-tag">EventBridge (5m Expirer)</span>
        <span className="aws-tag">SNS Alerts</span>
        <span className="aws-tag">S3 Static Hosting</span>
      </div>
    </>
  );
}
