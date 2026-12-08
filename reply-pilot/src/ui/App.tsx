import { useCallback, useEffect, useMemo, useState } from 'react';
import { BUSINESS_WS, DEMO_INCOMING, DEMO_USER, PERSONAL_WS } from '../demo/seed';
import { app, service, type ViewProps } from './appState';
import { LocalTemplateGenerator } from '../ai/localGenerator';
import { RemoteGenerator } from '../ai/remoteGenerator';
import { Dashboard } from './Dashboard';
import { Inbox } from './Inbox';
import { ContactsView } from './Contacts';
import { ProfileView } from './Profile';
import { ActivityView } from './Activity';
import { SettingsView } from './Settings';
import { BusinessView } from './Business';


type Tab = 'dashboard' | 'inbox' | 'contacts' | 'profile' | 'activity' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'profile', label: 'Profile' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];


export function App() {
  const sessions = useMemo(
    () => ({ personal: app.auth.signIn(DEMO_USER.id, PERSONAL_WS), business: app.auth.signIn(DEMO_USER.id, BUSINESS_WS) }),
    [],
  );
  const [ws, setWs] = useState<'personal' | 'business'>('personal');
  const [tab, setTab] = useState<Tab>('dashboard');
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);
  const [openConv, setOpenConv] = useState<string | undefined>();
  const [engine, setEngine] = useState<'local' | 'claude'>(() => (localStorage.getItem('replypilot:engine') as 'local' | 'claude') ?? 'local');

  useEffect(() => {
    service.generator = engine === 'claude' ? new RemoteGenerator() : new LocalTemplateGenerator();
    localStorage.setItem('replypilot:engine', engine);
  }, [engine]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const session = sessions[ws];
  const settings = service.getSettings(session);
  const dash = service.dashboard(session);

  const guard = (fn: () => void | Promise<void>) => async () => {
    try {
      await fn();
      refresh();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const props: ViewProps = {
    session,
    refresh,
    version,
    notify,
    openConversation: (id) => {
      setOpenConv(id);
      setTab('inbox');
    },
  };

  return (
    <div className={`app ws-${ws}`}>
      <header className="topbar">
        <div className="brand">
          ReplyPilot <span className="muted">AI</span>
        </div>
        <div className="ws-switch" role="tablist" aria-label="Workspace">
          <button className={ws === 'personal' ? 'active personal' : ''} onClick={() => setWs('personal')}>
            ● Personal
          </button>
          <button className={ws === 'business' ? 'active business' : ''} onClick={() => setWs('business')}>
            ● Business
          </button>
        </div>
        {ws === 'personal' && (
          <>
            <span className={`provider ${dash.providerSimulated ? 'sim' : ''}`} title="Messaging provider">
              {dash.providerLabel}
              {!dash.providerCanSend && ' · messages are not sent by ReplyPilot'}
            </span>
            <label className={`pause ${settings.paused ? 'on' : ''}`}>
              <input type="checkbox" checked={settings.paused} onChange={guard(() => service.setPaused(session, !settings.paused))} />
              {settings.paused ? 'Automation PAUSED' : 'Pause automation'}
            </label>
            <button className="danger" onClick={guard(() => { service.panicDraftOnly(session); notify('Paused and switched to draft-only.'); })}>
              Stop: draft-only
            </button>
          </>
        )}
      </header>

      {ws === 'business' ? (
        <BusinessView {...props} />
      ) : (
        <>
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
                {t.label}
                {t.id === 'dashboard' && dash.pendingApprovals.length > 0 && <span className="pill">{dash.pendingApprovals.length}</span>}
                {t.id === 'inbox' && dash.unanswered > 0 && <span className="pill">{dash.unanswered}</span>}
              </button>
            ))}
          </nav>
          <div className="sim-bar">
            <strong>Simulated inbox.</strong> Pretend a fictional contact just messaged you:
            {DEMO_INCOMING.map((m) => (
              <button
                key={m.label}
                className="chip"
                onClick={guard(async () => {
                  const r = await service.receiveMessage(session, { handle: m.handle, text: m.text, simulated: true });
                  notify(r.draft ? `Simulated message received; draft ${r.draft.status.replace(/_/g, ' ')}.` : 'Simulated message received (contact excluded: no draft).');
                })}
              >
                {m.label}
              </button>
            ))}
          </div>
          <main>
            {tab === 'dashboard' && <Dashboard {...props} />}
            {tab === 'inbox' && <Inbox {...props} initialConversation={openConv} />}
            {tab === 'contacts' && <ContactsView {...props} />}
            {tab === 'profile' && <ProfileView {...props} />}
            {tab === 'activity' && <ActivityView {...props} />}
            {tab === 'settings' && <SettingsView {...props} engine={engine} setEngine={setEngine} />}
          </main>
        </>
      )}
      {toast && <div className={`toast ${toast.kind}`}>{toast.msg}</div>}
    </div>
  );
}
