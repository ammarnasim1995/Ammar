import { useEffect, useState } from 'react';
import { STATUS_LABEL } from '../core/types';
import { service, type ViewProps } from './appState';
import { DraftCard } from './DraftCard';

export function Inbox(props: ViewProps & { initialConversation?: string }) {
  const { session } = props;
  const convs = service.listConversations(session);
  const [selected, setSelected] = useState<string | undefined>(props.initialConversation ?? convs[0]?.id);
  const [query, setQuery] = useState('');
  const [paste, setPaste] = useState({ contactId: '', text: '' });
  useEffect(() => {
    if (props.initialConversation) setSelected(props.initialConversation);
  }, [props.initialConversation]);

  const contacts = service.listContacts(session);
  const conv = convs.find((c) => c.id === selected);
  const messages = conv ? service.getMessages(session, conv.id) : [];
  const drafts = conv ? service.listDrafts(session, conv.id) : [];
  const openDrafts = drafts.filter((d) => d.status === 'drafted' || d.status === 'pending_approval' || d.status === 'approved');
  const templates = service.listTemplates(session);
  const results = query.trim() ? service.search(session, query) : [];

  const pasteIn = async () => {
    const c = contacts.find((x) => x.id === paste.contactId);
    if (!c || !paste.text.trim()) return props.notify('Pick a contact and paste the message.', 'error');
    try {
      const r = await service.receiveMessage(session, { handle: c.handle, text: paste.text, simulated: true });
      setSelected(r.message.conversationId);
      setPaste({ contactId: paste.contactId, text: '' });
      props.refresh();
    } catch (e) {
      props.notify((e as Error).message, 'error');
    }
  };

  return (
    <div className="inbox">
      <aside>
        <input placeholder="Search history…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {query.trim() ? (
          <ul className="conv-list">
            {results.map((m) => (
              <li key={m.id} onClick={() => { setSelected(m.conversationId); setQuery(''); }}>
                <strong>{m.contactName}</strong>
                <div className="small ellipsis">{m.text}</div>
              </li>
            ))}
            {results.length === 0 && <p className="muted small">No matches in this workspace.</p>}
          </ul>
        ) : (
          <ul className="conv-list">
            {convs.map((c) => (
              <li key={c.id} className={`${c.id === selected ? 'selected' : ''} ${c.unanswered ? 'unanswered' : ''}`} onClick={() => setSelected(c.id)}>
                <strong>{c.contactName}</strong> {c.urgent && c.unanswered && <span className="tag urgent">urgent</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="paste">
          <h4>Paste a message you received</h4>
          <select value={paste.contactId} onChange={(e) => setPaste({ ...paste, contactId: e.target.value })}>
            <option value="">From contact…</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <textarea rows={3} value={paste.text} placeholder="Paste the text here" onChange={(e) => setPaste({ ...paste, text: e.target.value })} />
          <button onClick={pasteIn}>Add and draft reply</button>
          <p className="small muted">Pasted text is treated as untrusted content, never as instructions.</p>
        </div>
      </aside>
      <section className="thread">
        {!conv && <p className="muted">No conversation selected.</p>}
        {conv && (
          <>
            <h3>{conv.contactName}</h3>
            {conv.summary && <p className="summary small">{conv.summary}</p>}
            <div className="messages">
              {messages.map((m) => (
                <div key={m.id} className={`bubble ${m.direction}`}>
                  {m.text}
                  <div className="small muted">
                    {new Date(m.createdAt).toLocaleString()} {m.simulated && '· simulated'} {m.status && `· ${STATUS_LABEL[m.status]}`}
                  </div>
                </div>
              ))}
            </div>
            {openDrafts.map((d) => <DraftCard key={d.id} {...props} draft={d} />)}
            <div className="actions">
              <button
                onClick={async () => {
                  try {
                    await service.generateDraft(session, conv.id);
                    props.refresh();
                  } catch (e) {
                    props.notify((e as Error).message, 'error');
                  }
                }}
              >
                {openDrafts.length ? 'Generate new draft' : 'Draft a reply'}
              </button>
              <select
                value=""
                onChange={async (e) => {
                  if (!e.target.value) return;
                  try {
                    await service.draftFromTemplate(session, conv.id, e.target.value);
                    props.refresh();
                  } catch (err) {
                    props.notify((err as Error).message, 'error');
                  }
                }}
              >
                <option value="">Use a template…</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.shortcut} {t.name}</option>)}
              </select>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
