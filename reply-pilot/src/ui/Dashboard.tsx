import { service, type ViewProps } from './appState';
import { DraftCard } from './DraftCard';

const MODE_LABEL = { draft_only: 'Draft only', approval_required: 'Approval required', restricted_auto: 'Restricted auto-reply' };

export function Dashboard(props: ViewProps) {
  const d = service.dashboard(props.session);
  const contactName = (id: string) => service.listContacts(props.session).find((c) => c.id === id)?.name;

  return (
    <div className="dashboard">
      <section className="kpis">
        <Kpi label="Unanswered" value={d.unanswered} />
        <Kpi label="Urgent" value={d.urgent} tone={d.urgent ? 'bad' : undefined} />
        <Kpi label="Pending approval" value={d.pendingApprovals.length} />
        <Kpi label="Suggested drafts" value={d.suggested.length} />
        <Kpi label="Auto-handled" value={d.autoHandled.length} />
        <div className="kpi">
          <div className="kpi-label">Automation</div>
          <div className={`kpi-value small ${d.settings.paused ? 'bad' : ''}`}>
            {d.settings.paused ? 'Paused' : MODE_LABEL[d.settings.mode]}
          </div>
          <div className="small muted">{d.settings.autoSendOptIn.confirmed ? 'Auto-send opted in' : 'No auto-send opt-in'}</div>
        </div>
      </section>

      <div className="grid2">
        <section>
          <h3>Pending approvals</h3>
          {d.pendingApprovals.length === 0 && <p className="muted">Nothing waiting for approval.</p>}
          {d.pendingApprovals.map((dr) => <DraftCard key={dr.id} {...props} draft={dr} contactName={contactName(dr.contactId)} />)}

          <h3>Suggested replies (draft only)</h3>
          {d.suggested.length === 0 && <p className="muted">No open suggestions.</p>}
          {d.suggested.map((dr) => <DraftCard key={dr.id} {...props} draft={dr} contactName={contactName(dr.contactId)} />)}
        </section>

        <section>
          <h3>Conversations</h3>
          <ul className="conv-list">
            {d.conversations.map((c) => (
              <li key={c.id} onClick={() => props.openConversation?.(c.id)} className={c.unanswered ? 'unanswered' : ''}>
                <div>
                  <strong>{c.contactName}</strong>
                  {c.urgent && c.unanswered && <span className="tag urgent">urgent</span>}
                  {c.unanswered && <span className="tag">unanswered</span>}
                </div>
                <div className="small muted ellipsis">{c.lastText}</div>
                {c.summary && <div className="small summary">{c.summary}</div>}
              </li>
            ))}
            {d.conversations.length === 0 && <p className="muted">Use the simulated inbox buttons above to receive a message.</p>}
          </ul>

          <h3>Automatically handled</h3>
          {d.autoHandled.length === 0 ? <p className="muted">None.</p> : d.autoHandled.map((dr) => <DraftCard key={dr.id} {...props} draft={dr} contactName={contactName(dr.contactId)} />)}

          <h3>Facts waiting for your approval</h3>
          {d.pendingFacts.length === 0 && <p className="muted">None. ReplyPilot only remembers facts you approve.</p>}
          {d.pendingFacts.map((f) => (
            <div key={f.factId} className="fact-row">
              <span><strong>{f.contactName}:</strong> {f.text}</span>
              <button onClick={() => { service.approveFact(props.session, f.contactId, f.factId, true); props.refresh(); }}>Remember</button>
              <button onClick={() => { service.approveFact(props.session, f.contactId, f.factId, false); props.refresh(); }}>Discard</button>
            </div>
          ))}

          <h3>Excluded / paused contacts</h3>
          <p className="small">
            Excluded: {d.excludedContacts.map((c) => c.name).join(', ') || 'none'}
            <br />
            Paused: {d.pausedContacts.map((c) => c.name).join(', ') || 'none'}
          </p>

          <h3>Recent activity</h3>
          <ul className="audit small">
            {d.recentAudit.slice(0, 8).map((a) => (
              <li key={a.id}>
                <span className="muted">{new Date(a.at).toLocaleTimeString()}</span> {a.action.replace(/_/g, ' ')}
                {a.simulated && <span className="tag">simulated</span>} <span className="muted">{a.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number; tone?: 'bad' }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value ${tone ?? ''}`}>{value}</div>
    </div>
  );
}
