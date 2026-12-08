import { useState } from 'react';
import type { AutomationMode } from '../core/types';
import { service, type ViewProps } from './appState';

const PHRASE = 'I understand ReplyPilot may send replies for me';

export function SettingsView(props: ViewProps & { engine: 'local' | 'claude'; setEngine: (e: 'local' | 'claude') => void }) {
  const { session, refresh, notify } = props;
  const s = service.getSettings(session);
  const [phrase, setPhrase] = useState('');
  const run = (fn: () => void, ok?: string) => {
    try {
      fn();
      if (ok) notify(ok);
      refresh();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };
  const caps = service.providers[s.providerId].capabilities();

  return (
    <div>
      <section className="card">
        <h3>Reply automation mode</h3>
        {(['draft_only', 'approval_required', 'restricted_auto'] as AutomationMode[]).map((m) => (
          <label key={m} className="block">
            <input type="radio" checked={s.mode === m} onChange={() => run(() => service.setMode(session, m), `Mode set to ${m.replace('_', ' ')}.`)} />{' '}
            {m === 'draft_only' && <><strong>A. Draft only</strong>: suggest replies, never send.</>}
            {m === 'approval_required' && <><strong>B. Approval required</strong>: prepare replies and wait for your approval.</>}
            {m === 'restricted_auto' && <><strong>C. Restricted auto-reply</strong>: send only for contacts and message types you enabled, and only through a provider that can send.</>}
          </label>
        ))}
        <p className="small muted">The most restrictive setting always wins: global pause, contact rule, message sensitivity and provider capability can only lower this mode.</p>
      </section>

      <section className="card">
        <h3>Automatic sending opt-in</h3>
        {s.autoSendOptIn.confirmed ? (
          <>
            <p>Opted in on {new Date(s.autoSendOptIn.confirmedAt!).toLocaleString()}.</p>
            <button onClick={() => run(() => service.optOutOfAutoSend(session), 'Opted out. Mode lowered to approval.')}>Withdraw opt-in</button>
          </>
        ) : (
          <>
            <p className="small">To allow Mode C, type: <code>{PHRASE}</code></p>
            <input size={50} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
            <button onClick={() => run(() => service.optInToAutoSend(session, phrase), 'Opted in to automatic sending.')}>Opt in</button>
          </>
        )}
      </section>

      <section className="card">
        <h3>Messaging provider</h3>
        <label className="block">
          <input type="radio" checked={s.providerId === 'simulated'} onChange={() => run(() => service.setProvider(session, 'simulated'))} />{' '}
          <strong>Simulated inbox (manual copy)</strong>: the only option for personal WhatsApp today. ReplyPilot never sends.
        </label>
        <label className="block">
          <input type="radio" checked={s.providerId === 'sandbox'} onChange={() => run(() => service.setProvider(session, 'sandbox'))} />{' '}
          <strong>Sandbox (simulated delivery)</strong>: for testing restricted auto-reply. Nothing is delivered to anyone.
        </label>
        <ul className="small">{caps.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        <p className="small muted">A real personal WhatsApp provider is not available through an official API. See docs/INTEGRATIONS.md.</p>
      </section>

      <section className="card">
        <h3>Reply engine</h3>
        <label className="block">
          <input type="radio" checked={props.engine === 'local'} onChange={() => props.setEngine('local')} /> Local templates (offline, no key)
        </label>
        <label className="block">
          <input type="radio" checked={props.engine === 'claude'} onChange={() => props.setEngine('claude')} /> Claude via the ReplyPilot AI server (<code>npm run server</code>; key stays on the server). Falls back to local templates if the server is down.
        </label>
      </section>

      <section className="card">
        <h3>Data retention</h3>
        <label>
          Keep messages for{' '}
          <input type="number" min={0} value={s.retentionDays} onChange={(e) => run(() => service.setRetention(session, Number(e.target.value)))} /> days (0 = keep)
        </label>{' '}
        <button onClick={() => run(() => notify(`Removed ${service.applyRetention(session)} old messages.`))}>Apply now</button>
        <p>
          <button
            className="danger"
            onClick={() => {
              if (confirm('Delete ALL personal workspace data (contacts, messages, drafts, profile, audit)? This cannot be undone.')) {
                run(() => service.deleteAllData(session), 'All personal data deleted.');
              }
            }}
          >
            Delete all personal data
          </button>
        </p>
      </section>
    </div>
  );
}
