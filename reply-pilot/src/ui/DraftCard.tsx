import { useEffect, useState } from 'react';
import { STATUS_LABEL, TONES, type Draft, type Tone } from '../core/types';
import { service, type ViewProps } from './appState';

export function DraftCard({ draft, session, refresh, notify, contactName }: ViewProps & { draft: Draft; contactName?: string }) {
  const [text, setText] = useState(draft.text);
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(draft.text), [draft.id, draft.text]);
  const open = draft.status === 'drafted' || draft.status === 'pending_approval';
  const dirty = text !== draft.text;

  const act = async (fn: () => unknown, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) notify(ok);
      refresh();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = () =>
    act(async () => {
      if (dirty) service.editDraft(session, draft.id, text);
      await navigator.clipboard?.writeText(text).catch(() => undefined);
      if (draft.status === 'drafted' || draft.status === 'approved') service.markCopied(session, draft.id);
    }, 'Copied to clipboard. Not sent: paste it into WhatsApp yourself.');

  const c = draft.classification;
  return (
    <div className={`draft-card status-${draft.status}`}>
      <div className="draft-head">
        {contactName && <strong>{contactName}</strong>}
        <span className={`status ${draft.status}`}>{STATUS_LABEL[draft.status]}</span>
        <span className="muted small">
          {draft.tone} · {draft.language} · {draft.generator} · confidence {Math.round(draft.confidence * 100)}%
        </span>
      </div>
      <div className="tags">
        {c.categories.map((cat) => (
          <span key={cat} className={`tag cat-${cat}`}>{cat.replace('_', ' ')}</span>
        ))}
        {c.urgent && <span className="tag urgent">urgent</span>}
        {c.injectionSuspected && <span className="tag inj">instructions to assistant ignored</span>}
      </div>
      {open ? (
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.max(3, text.split('\n').length + 1)} />
      ) : (
        <p className="draft-text">{draft.text}</p>
      )}
      {draft.needsUserInput.length > 0 && open && (
        <p className="warn small">Check before approving: {draft.needsUserInput.join('; ')}</p>
      )}
      <details className="why">
        <summary>Why {draft.decision.action === 'auto_send' ? 'it was sent automatically' : draft.decision.action === 'draft_only' ? 'draft only' : 'approval is needed'}</summary>
        <ul>{draft.decision.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        {draft.groundedOn.length > 0 && (
          <>
            <div className="small muted">Grounded on:</div>
            <ul>{draft.groundedOn.map((g) => <li key={g} className="small">{g}</li>)}</ul>
          </>
        )}
      </details>
      <div className="actions">
        {open && (
          <>
            {dirty && <button disabled={busy} onClick={() => act(() => service.editDraft(session, draft.id, text), 'Edit saved.')}>Save edit</button>}
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  if (dirty) service.editDraft(session, draft.id, text);
                  await service.approveDraft(session, draft.id);
                }, 'Approved. Not sent: copy it and send it yourself.')
              }
            >
              Approve
            </button>
            <button disabled={busy} onClick={() => act(() => service.rejectDraft(session, draft.id), 'Draft rejected.')}>Reject</button>
            <select
              disabled={busy}
              value=""
              onChange={(e) => act(() => service.regenerateDraft(session, draft.id, (e.target.value || draft.tone) as Tone), 'Regenerated.')}
            >
              <option value="">Regenerate as…</option>
              {TONES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            {draft.status === 'drafted' && <button disabled={busy} onClick={copy}>Copy</button>}
          </>
        )}
        {draft.status === 'approved' && <button className="primary" disabled={busy} onClick={copy}>Copy to clipboard</button>}
      </div>
    </div>
  );
}
