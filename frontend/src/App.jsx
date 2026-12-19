import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import LiveBoard from './components/LiveBoard.jsx';
import VolunteerView from './components/VolunteerView.jsx';
import DropPointView from './components/DropPointView.jsx';
import ShelterView from './components/ShelterView.jsx';
import DemoView from './components/DemoView.jsx';
import {
  IconAlert,
  IconBox,
  IconCheck,
  IconClock,
  IconDashboard,
  IconFlask,
  IconHome,
  IconRefresh,
  IconShield,
  IconTruck,
  IconUser,
} from './components/Icons.jsx';

const NAV_ITEMS = [
  {
    id: 'board',
    label: 'Overview',
    shortLabel: 'Overview',
    subtitle: 'Live cold-night dispatch status, fulfillment progress, and activity stream',
    icon: IconDashboard,
  },
  {
    id: 'volunteer',
    label: 'Volunteer Dispatch',
    shortLabel: 'Dispatch',
    subtitle: 'Ranked stock matching with atomic claiming and review alerts',
    icon: IconTruck,
  },
  {
    id: 'point',
    label: 'Donation Inventory',
    shortLabel: 'Inventory',
    subtitle: 'Log donated winter bundles and inspect live ledger status',
    icon: IconBox,
  },
  {
    id: 'shelter',
    label: 'Shelter Requests',
    shortLabel: 'Shelters',
    subtitle: 'Broadcast demand and edit active requests with conflict detection',
    icon: IconHome,
  },
  {
    id: 'demo',
    label: 'Demo Lab',
    shortLabel: 'Demo',
    subtitle: '4-step interactive walkthrough proving race-free DynamoDB concurrency',
    icon: IconFlask,
  },
];

export default function App() {
  const [tab, setTab] = useState('board');
  const [role, setRole] = useState(() => localStorage.getItem('br_role') || 'Volunteer');
  const [name, setName] = useState(() => localStorage.getItem('br_name') || 'Aarav');

  const [stats, setStats] = useState(null);
  const [bundles, setBundles] = useState([]);
  const [requests, setRequests] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastSynced, setLastSynced] = useState(null);
  const [seeding, setSeeding] = useState(false);
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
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
      setLastSynced(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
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

  const handleQuickSeed = async () => {
    setSeeding(true);
    try {
      const res = await api.seedDemo();
      showToast(`Seeded ${res.bundles_created} hubs and ${res.requests_created} shelter requests.`, 'success');
      await refreshBoard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleGoVolunteer = (reqId) => {
    if (reqId) setSelectedRequestId(reqId);
    setTab('volunteer');
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === tab) || NAV_ITEMS[0];
  const reviewCount = stats?.needs_review_claims || 0;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <IconShield width={20} height={20} />
          </div>
          <div>
            <div className="brand-name">Blanket Run</div>
            <div className="brand-tagline">Winter Relief Console</div>
          </div>
        </div>

        <div className="sidebar-section-label">Operations</div>
        <nav className="sidebar-nav" aria-label="Sidebar navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={`sidebar-link ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                <Icon />
                <span>{item.label}</span>
                {item.id === 'volunteer' && reviewCount > 0 && (
                  <span className="sidebar-badge">{reviewCount}</span>
                )}
                {item.id === 'shelter' && requests.length > 0 && (
                  <span className="sidebar-badge neutral">{requests.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="identity-card">
            <div className="identity-card-label">
              <IconUser width={13} height={13} /> Active Identity
            </div>
            <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="Volunteer">Volunteer</option>
              <option value="Collection point">Collection Point</option>
              <option value="Shelter">Shelter Coordinator</option>
            </select>
            <input
              aria-label="Display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </div>
          <div className="region-pill">
            <span>
              <span className="status-dot" />
              AWS ap-south-1
            </span>
            <span className="mono" style={{ fontSize: 10.5 }}>live</span>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <h1 className="topbar-title">{activeNav.label}</h1>
            <div className="topbar-subtitle">{activeNav.subtitle}</div>
          </div>
          <div className="topbar-right">
            <span className="sync-chip">
              <IconClock width={13} height={13} />
              {lastSynced ? `Synced ${lastSynced}` : 'Connecting...'}
            </span>
            <button className="btn btn-secondary btn-sm" onClick={refreshBoard} title="Refresh now">
              <IconRefresh width={14} height={14} />
              Refresh
            </button>
            {tab !== 'demo' && (
              <button className="btn btn-primary btn-sm" onClick={() => setTab('demo')}>
                <IconFlask width={14} height={14} />
                Demo Lab
              </button>
            )}
          </div>
        </header>

        <div className="mobile-identity">
          <select aria-label="Role mobile" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="Volunteer">Volunteer</option>
            <option value="Collection point">Collection Point</option>
            <option value="Shelter">Shelter</option>
          </select>
          <input
            aria-label="Display name mobile"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
          />
        </div>

        <main className="page-body">
          {tab === 'board' && (
            <LiveBoard
              stats={stats}
              bundles={bundles}
              requests={requests}
              events={events}
              loading={loading}
              onGoVolunteer={handleGoVolunteer}
              onGoDemo={() => setTab('demo')}
              onQuickSeed={handleQuickSeed}
              seeding={seeding}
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

          {tab === 'point' && (
            <DropPointView bundles={bundles} onToast={showToast} onRefresh={refreshBoard} />
          )}

          {tab === 'shelter' && (
            <ShelterView requests={requests} onToast={showToast} onRefresh={refreshBoard} />
          )}

          {tab === 'demo' && (
            <DemoView
              bundles={bundles}
              requests={requests}
              onToast={showToast}
              onRefresh={refreshBoard}
              onNavigate={setTab}
            />
          )}
        </main>
      </div>

      {toast && (
        <div className={`toast ${toast.type}`} role="status">
          {toast.type === 'success' ? (
            <IconCheck width={16} height={16} />
          ) : (
            <IconAlert width={16} height={16} />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`mobile-nav-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon width={18} height={18} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
