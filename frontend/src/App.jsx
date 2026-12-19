import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import LiveBoard from './components/LiveBoard.jsx';
import VolunteerView from './components/VolunteerView.jsx';
import DropPointView from './components/DropPointView.jsx';
import ShelterView from './components/ShelterView.jsx';
import DemoView from './components/DemoView.jsx';

const TABS = [
  { id: 'board', label: 'Board', icon: '📊' },
  { id: 'volunteer', label: 'Volunteer', icon: '🧣' },
  { id: 'point', label: 'Stock', icon: '📦' },
  { id: 'shelter', label: 'Shelter', icon: '🏠' },
  { id: 'demo', label: 'Demo', icon: '⚡' },
];

export default function App() {
  const [tab, setTab] = useState('board');
  const [role, setRole] = useState(() => localStorage.getItem('br_role') || 'Volunteer');
  const [name, setName] = useState(() => localStorage.getItem('br_name') || 'Aarav');
  const [showHint, setShowHint] = useState(() => localStorage.getItem('br_hint_dismissed') !== '1');

  const [stats, setStats] = useState(null);
  const [bundles, setBundles] = useState([]);
  const [requests, setRequests] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    localStorage.setItem('br_role', role);
  }, [role]);

  useEffect(() => {
    localStorage.setItem('br_name', name);
  }, [name]);

  const refreshBoard = useCallback(async () => {
    try {
      const [s, b, r, e] = await Promise.all([
        api.stats(),
        api.listBundles(),
        api.listRequests(),
        api.events(20),
      ]);
      setStats(s);
      setBundles(b.bundles || []);
      setRequests(r.requests || []);
      setEvents(e.events || []);
    } catch {
      // keep existing UI state on transient poll error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBoard();
    const interval = setInterval(refreshBoard, 3000);
    return () => clearInterval(interval);
  }, [refreshBoard]);

  const handleGoVolunteer = (reqId) => {
    if (reqId) setSelectedRequestId(reqId);
    setTab('volunteer');
  };

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="header-row">
          <div className="brand">
            <div className="brand-icon">B</div>
            <div>
              <h1>Blanket Run</h1>
              <div className="brand-sub">
                <span className="live-dot" /> Live board • ap-south-1
              </div>
            </div>
          </div>
          <span className="badge badge-open">Atomic Claims</span>
        </div>
        <div className="identity-bar">
          <select
            aria-label="Role"
            value={role}
            onChange={(e) => {
              const next = e.target.value;
              setRole(next);
              if (next === 'Volunteer') setTab('volunteer');
              if (next === 'Collection point') setTab('point');
              if (next === 'Shelter') setTab('shelter');
            }}
          >
            <option value="Volunteer">Volunteer</option>
            <option value="Collection point">Collection point</option>
            <option value="Shelter">Shelter</option>
          </select>
          <input
            aria-label="Your display name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
          />
        </div>
      </header>

      {toast && (
        <div className={`toast ${toast.type}`} role="status">
          {toast.message}
        </div>
      )}

      <main className="main-content">
        {showHint && (
          <div className="hint-banner">
            <div>
              <strong>Cold-night quick start:</strong> Switch role above, or tap <strong>Demo</strong> to seed Delhi NCR stock, run a 10-way race test, and trigger a shelter change.
            </div>
            <button
              aria-label="Dismiss hint"
              onClick={() => {
                setShowHint(false);
                localStorage.setItem('br_hint_dismissed', '1');
              }}
            >
              ×
            </button>
          </div>
        )}

        {tab === 'board' && (
          <LiveBoard
            stats={stats}
            bundles={bundles}
            requests={requests}
            events={events}
            loading={loading}
            onGoVolunteer={handleGoVolunteer}
            onGoDemo={() => setTab('demo')}
          />
        )}

        {tab === 'volunteer' && (
          <VolunteerView
            volunteerName={name}
            requests={requests}
            selectedRequestId={selectedRequestId}
            setSelectedRequestId={setSelectedRequestId}
            onToast={showToast}
            onRefresh={refreshBoard}
          />
        )}

        {tab === 'point' && <DropPointView onToast={showToast} onRefresh={refreshBoard} />}

        {tab === 'shelter' && <ShelterView requests={requests} onToast={showToast} onRefresh={refreshBoard} />}

        {tab === 'demo' && (
          <DemoView
            bundles={bundles}
            requests={requests}
            onToast={showToast}
            onRefresh={refreshBoard}
            onGoVolunteer={() => setTab('volunteer')}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Primary navigation">
        <div className="bottom-nav-inner">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`nav-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <span className="nav-icon" aria-hidden="true">{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
