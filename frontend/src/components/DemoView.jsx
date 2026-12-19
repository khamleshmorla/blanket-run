import React, { useState } from 'react';
import { api, newIdempotencyKey } from '../api.js';

export default function DemoView({ bundles, requests, onToast, onRefresh, onGoVolunteer }) {
  const [busy, setBusy] = useState('');
  const [rivalResult, setRivalResult] = useState(null);
  const [raceResults, setRaceResults] = useState(null);
  const [changeResult, setChangeResult] = useState(null);

  const handleSeed = async () => {
    setBusy('seed');
    try {
      const res = await api.seedDemo();
      onToast(`Seeded ${res.bundles_created} Delhi NCR points & ${res.requests_created} shelters!`, 'success');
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
      onToast('No matching AVAILABLE bundle & OPEN request found. Click Seed Demo Data first.', 'error');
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
      setRivalResult({
        bundle: availBundle,
        request: matchingReq,
        claim,
      });
      onToast(`RivalBot just claimed ${availBundle.point_name}!`, 'info');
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
      // Create a fresh dedicated bundle + request so the race test is always repeatable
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

      const workers = 10;
      const promises = Array.from({ length: workers }, (_, idx) =>
        api
          .createClaim({
            bundle_id: bundle.bundle_id,
            request_id: req.request_id,
            volunteer_name: `Vol-${idx + 1}`,
            idempotency_key: newIdempotencyKey(`race-${idx + 1}`),
          })
          .then((res) => ({ idx: idx + 1, status: 201, code: 'CLAIMED', claimId: res.claim_id }))
          .catch((err) => ({ idx: idx + 1, status: err.status || 500, code: err.code || 'ERROR' })),
      );

      const results = await Promise.all(promises);
      const wins = results.filter((r) => r.status === 201).length;
      const already = results.filter((r) => r.code === 'ALREADY_CLAIMED').length;
      setRaceResults({ bundleId: bundle.bundle_id, wins, already, results });
      onToast(`Race complete: ${wins} winner, ${already} ALREADY_CLAIMED.`, wins === 1 ? 'success' : 'error');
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
      onToast('No request with an active claim found. Run a claim or Race Test first!', 'error');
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
      onToast(
        `${candidateReq.shelter_name} lowered need to ${lowered} — flagged ${updated.flagged_claim_ids?.length || 0} claim(s)!`,
        'info',
      );
      await onRefresh();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="card">
        <div className="card-header">
          <h2>1. Seed Delhi NCR Demo Data</h2>
          <span className="badge badge-open">4 points • 3 shelters</span>
        </div>
        <p className="row-meta">
          Populates realistic winter stock across Connaught Place, Karol Bagh, Lajpat Nagar, and Hauz Khas plus three Rain Basera night shelters.
        </p>
        <div className="btn-row">
          <button className="btn btn-primary btn-full" disabled={busy !== ''} onClick={handleSeed}>
            {busy === 'seed' ? 'Seeding...' : 'Seed Demo Data'}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2>2. Simulate Rival Volunteer</h2>
          <span className="badge badge-claimed">Conflict</span>
        </div>
        <p className="row-meta">
          Fires a competing claim from <strong>RivalBot</strong> on the next AVAILABLE bundle so you can watch the atomic collision handling live.
        </p>
        <div className="btn-row">
          <button className="btn btn-ice btn-full" disabled={busy !== ''} onClick={handleSimulateRival}>
            {busy === 'rival' ? 'Firing rival claim...' : 'Simulate Rival Volunteer'}
          </button>
        </div>
        {rivalResult && (
          <div className="alert-banner alert-amber" style={{ marginTop: 12 }}>
            <strong>RivalBot claimed:</strong> {rivalResult.bundle.point_name} ({rivalResult.bundle.qty}{' '}
            {rivalResult.bundle.item_type}(s)) for {rivalResult.request.shelter_name}.
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2>3. 10-Way Concurrency Race Test</h2>
          <span className="badge badge-available">DynamoDB Tx</span>
        </div>
        <p className="row-meta">
          Creates a fresh bundle and fires <strong>10 simultaneous POST /claims</strong> requests from your browser. Proves exactly <strong>1 winner</strong> and <strong>9 ALREADY_CLAIMED</strong> rejections.
        </p>
        <div className="btn-row">
          <button className="btn btn-primary btn-full" disabled={busy !== ''} onClick={handleRaceTest}>
            {busy === 'race' ? 'Racing 10 volunteers...' : 'Run 10-Way Race Test'}
          </button>
        </div>
        {raceResults && (
          <>
            <div className="alert-banner alert-emerald" style={{ marginTop: 12 }}>
              <strong>
                {raceResults.wins} winner (201) • {raceResults.already} ALREADY_CLAIMED (409)
              </strong>{' '}
              on bundle <code>{raceResults.bundleId}</code>
            </div>
            <div className="race-grid">
              {raceResults.results.map((r) => (
                <div key={r.idx} className={`race-cell ${r.status === 201 ? 'win' : 'lose'}`}>
                  <div>Vol-{r.idx}</div>
                  <div>{r.status === 201 ? 'WIN 201' : '409'}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2>4. Shelter Changes Its Mind</h2>
          <span className="badge badge-changed">NEEDS_REVIEW</span>
        </div>
        <p className="row-meta">
          Lowers an allocated shelter request below its current allocation, triggering the <code>CHANGED</code> status, <code>NEEDS_REVIEW</code> claim flag, Event feed entry, and SNS alert.
        </p>
        <div className="btn-row">
          <button className="btn btn-danger btn-full" disabled={busy !== ''} onClick={handleShelterChangesMind}>
            {busy === 'change' ? 'Updating shelter request...' : 'Trigger Shelter Change'}
          </button>
        </div>
        {changeResult && (
          <div className="alert-banner alert-red" style={{ marginTop: 12 }}>
            <strong>{changeResult.shelterName}</strong> lowered need from {changeResult.oldQty} to{' '}
            {changeResult.newQty}. Flagged <strong>{changeResult.flaggedCount}</strong> claim(s) as{' '}
            <code>NEEDS_REVIEW</code>.
            <div className="btn-row">
              <button className="btn btn-ice btn-sm" onClick={onGoVolunteer}>
                Open Volunteer Tab →
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
