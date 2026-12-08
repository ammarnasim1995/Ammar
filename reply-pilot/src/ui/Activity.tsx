import { useState } from 'react';
import { service, type ViewProps } from './appState';

export function ActivityView({ session }: ViewProps) {
  const [filter, setFilter] = useState('');
  const log = service.auditLog(session).filter((a) => !filter || a.action.includes(filter));
  const actions = [...new Set(service.auditLog(session).map((a) => a.action))].sort();
  return (
    <section className="card">
      <h3>Audit log</h3>
      <p className="small muted">Every draft, approval, rejection, copy and automatic action is recorded. Message text is not stored in the log.</p>
      <select value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="">All actions</option>
        {actions.map((a) => <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>)}
      </select>
      <table className="audit-table">
        <thead>
          <tr><th>Time</th><th>Actor</th><th>Action</th><th>Detail</th><th>Simulated</th></tr>
        </thead>
        <tbody>
          {log.map((a) => (
            <tr key={a.id}>
              <td className="nowrap">{new Date(a.at).toLocaleString()}</td>
              <td>{a.actorKind}</td>
              <td className="nowrap">{a.action.replace(/_/g, ' ')}</td>
              <td>{a.detail}</td>
              <td>{a.simulated ? 'yes' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
