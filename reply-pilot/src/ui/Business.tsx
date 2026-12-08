import { AuthorizationError } from '../core/auth';
import { service, type ViewProps } from './appState';

/**
 * Minimal business workspace view. Its main job in this release is to prove
 * separation: it has its own contacts and knowledge, and attempts to reach
 * personal data are refused by the service layer.
 */
export function BusinessView({ session, notify, refresh }: ViewProps) {
  const contacts = service.listContacts(session);
  const knowledge = service.getBusinessKnowledge(session);
  const conversations = service.listConversations(session);

  const probe = () => {
    const tries: [string, () => unknown][] = [
      ['Read personal profile', () => service.getProfile(session)],
      ['Search for personal messages', () => service.search(session, 'Hello')],
    ];
    const results = tries.map(([label, fn]) => {
      try {
        const r = fn();
        return `${label}: ${Array.isArray(r) ? `${r.length} results (business workspace only)` : 'allowed?!'}`;
      } catch (e) {
        return `${label}: refused (${e instanceof AuthorizationError ? e.message : 'error'})`;
      }
    });
    notify(results.join(' · '));
    refresh();
  };

  return (
    <div className="business">
      <section className="card">
        <h3>Business workspace</h3>
        <p className="small">
          Separate contacts, catalogue, FAQs and automation settings. Business customer messaging uses the official WhatsApp
          Business Platform (adapter in <code>src/providers/whatsappCloud.ts</code>, not connected in the local build).
        </p>
        <button onClick={probe}>Check: can business see personal data?</button>
      </section>
      <div className="grid2">
        <section className="card">
          <h4>Customers</h4>
          <ul>{contacts.map((c) => <li key={c.id}>{c.name} <span className="muted small">{c.handle}</span></li>)}</ul>
          <h4>Conversations</h4>
          <p className="small muted">{conversations.length} (personal conversations are not visible here)</p>
        </section>
        <section className="card">
          <h4>Catalogue</h4>
          <ul>{knowledge.catalogue.map((i) => <li key={i.item}>{i.item}: {i.price}</li>)}</ul>
          <h4>FAQs</h4>
          <ul>{knowledge.faqs.map((f) => <li key={f.q}><strong>{f.q}</strong> {f.a}</li>)}</ul>
        </section>
      </div>
    </div>
  );
}
