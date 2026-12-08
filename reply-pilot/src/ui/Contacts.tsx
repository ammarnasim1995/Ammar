import { useState } from 'react';
import { AUTO_ELIGIBLE_CATEGORIES, TONES, type AutomationMode, type Contact, type MessageCategory, type RelationshipCategory, type Tone } from '../core/types';
import { service, type ViewProps } from './appState';

const RELATIONSHIPS: RelationshipCategory[] = ['family', 'friend', 'colleague', 'manager', 'recruiter', 'client', 'professional_contact', 'service_provider', 'other'];

export function ContactsView(props: ViewProps) {
  const { session } = props;
  const contacts = service.listContacts(session);
  const [form, setForm] = useState({ name: '', handle: '', relationship: 'friend' as RelationshipCategory, contextNotes: '' });

  const add = () => {
    try {
      service.createContact(session, { ...form, handle: form.handle || `sim:${form.name.toLowerCase().replace(/\W+/g, '-')}` });
      setForm({ name: '', handle: '', relationship: 'friend', contextNotes: '' });
      props.notify('Fictional contact added to the simulated inbox.');
      props.refresh();
    } catch (e) {
      props.notify((e as Error).message, 'error');
    }
  };

  return (
    <div>
      <section className="card">
        <h3>Add a contact (fictional for the demo)</h3>
        <div className="row">
          <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Handle (optional)" value={form.handle} onChange={(e) => setForm({ ...form, handle: e.target.value })} />
          <select value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value as RelationshipCategory })}>
            {RELATIONSHIPS.map((r) => <option key={r}>{r}</option>)}
          </select>
          <input placeholder="Context you want the assistant to know" value={form.contextNotes} onChange={(e) => setForm({ ...form, contextNotes: e.target.value })} />
          <button className="primary" onClick={add}>Add</button>
        </div>
        <p className="small muted">Relationship sets a starting tone and mode (e.g. recruiters and managers need approval). You can change them below.</p>
      </section>
      {contacts.map((c) => <ContactRow key={c.id} {...props} contact={c} />)}
    </div>
  );
}

function ContactRow({ contact: c, session, refresh, notify }: ViewProps & { contact: Contact }) {
  const [fact, setFact] = useState('');
  const upd = (patch: Parameters<typeof service.updateContact>[2]) => {
    try {
      service.updateContact(session, c.id, patch);
      refresh();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };
  const a = c.automation;
  const toggleCat = (cat: MessageCategory) =>
    upd({ automation: { autoCategories: a.autoCategories.includes(cat) ? a.autoCategories.filter((x) => x !== cat) : [...a.autoCategories, cat] } });

  return (
    <section className={`card contact ${a.excluded ? 'excluded' : ''}`}>
      <div className="row between">
        <h4>
          {c.name} <span className="muted small">{c.relationship} · {c.handle}</span>
        </h4>
        <button
          className="danger small"
          onClick={() => {
            if (confirm(`Delete ${c.name} and all their messages?`)) {
              service.deleteContact(session, c.id);
              refresh();
            }
          }}
        >
          Delete
        </button>
      </div>
      <div className="row">
        <label>
          Tone
          <select value={c.toneOverride ?? ''} onChange={(e) => upd({ toneOverride: (e.target.value || undefined) as Tone | undefined })}>
            <option value="">profile default</option>
            {TONES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>
          Language
          <input size={4} value={c.languageOverride ?? ''} placeholder="inherit" onChange={(e) => upd({ languageOverride: e.target.value || undefined })} />
        </label>
        <label>
          Reply mode
          <select value={a.mode} onChange={(e) => upd({ automation: { mode: e.target.value as AutomationMode } })}>
            <option value="draft_only">Draft only</option>
            <option value="approval_required">Every reply needs approval</option>
            <option value="restricted_auto">Allow restricted auto-reply</option>
          </select>
        </label>
        <label><input type="checkbox" checked={a.excluded} onChange={() => upd({ automation: { excluded: !a.excluded } })} /> Exclude from automation</label>
        <label><input type="checkbox" checked={a.paused} onChange={() => upd({ automation: { paused: !a.paused } })} /> Pause</label>
        <label><input type="checkbox" checked={a.memoryEnabled} onChange={() => upd({ automation: { memoryEnabled: !a.memoryEnabled } })} /> Remember facts</label>
      </div>
      {a.mode === 'restricted_auto' && (
        <div className="row small">
          Auto-reply allowed for:
          {AUTO_ELIGIBLE_CATEGORIES.map((cat) => (
            <label key={cat}><input type="checkbox" checked={a.autoCategories.includes(cat)} onChange={() => toggleCat(cat)} /> {cat.replace('_', ' ')}</label>
          ))}
          <span className="muted">Money, legal, medical, job, emotional, private, commitments, bookings and ambiguous messages always need approval.</span>
        </div>
      )}
      <label className="block">
        Context notes
        <input value={c.contextNotes} onChange={(e) => upd({ contextNotes: e.target.value })} />
      </label>
      {a.memoryEnabled && (
        <div className="small">
          Remembered facts:{' '}
          {c.facts.filter((f) => f.status === 'approved').map((f) => (
            <span key={f.id} className="tag">
              {f.text} <button className="link" onClick={() => { service.approveFact(session, c.id, f.id, false); refresh(); }}>×</button>
            </span>
          ))}
          {c.facts.filter((f) => f.status === 'proposed').map((f) => (
            <span key={f.id} className="tag proposed">
              proposed: {f.text}{' '}
              <button className="link" onClick={() => { service.approveFact(session, c.id, f.id, true); refresh(); }}>✓</button>
              <button className="link" onClick={() => { service.approveFact(session, c.id, f.id, false); refresh(); }}>×</button>
            </span>
          ))}
          <input size={30} placeholder="Add a fact you approve" value={fact} onChange={(e) => setFact(e.target.value)} />
          <button className="small" onClick={() => { if (fact.trim()) { service.addFact(session, c.id, fact); setFact(''); refresh(); } }}>Add</button>
        </div>
      )}
    </section>
  );
}
