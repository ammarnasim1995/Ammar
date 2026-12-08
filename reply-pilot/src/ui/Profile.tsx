import { useState } from 'react';
import { TONES, type PersonalProfile, type Tone } from '../core/types';
import { service, type ViewProps } from './appState';

const list = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function ProfileView({ session, refresh, notify }: ViewProps) {
  const [p, setP] = useState<PersonalProfile>(() => service.getProfile(session));
  const set = <K extends keyof PersonalProfile>(k: K, v: PersonalProfile[K]) => setP({ ...p, [k]: v });

  const save = () => {
    const { workspaceId: _w, updatedAt: _u, ...patch } = p;
    service.updateProfile(session, patch);
    notify('Profile saved.');
    refresh();
  };

  return (
    <section className="card profile">
      <h3>Personal communication profile</h3>
      <p className="small muted">The assistant only uses what you enter here and facts you approve. It never invents personal facts.</p>
      <div className="form-grid">
        <label>Display name<input value={p.displayName} onChange={(e) => set('displayName', e.target.value)} /></label>
        <label>Preferred language<input value={p.primaryLanguage} onChange={(e) => set('primaryLanguage', e.target.value)} placeholder="en" /></label>
        <label>Other languages (comma separated)<input value={p.otherLanguages.join(', ')} onChange={(e) => set('otherLanguages', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></label>
        <label>
          Default tone
          <select value={p.styleDescriptors[0]} onChange={(e) => set('styleDescriptors', [e.target.value as Tone, ...p.styleDescriptors.filter((t) => t !== e.target.value)])}>
            {TONES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>
          Formality (1 casual – 5 formal)
          <input type="range" min={1} max={5} value={p.formality} onChange={(e) => set('formality', Number(e.target.value) as PersonalProfile['formality'])} /> {p.formality}
        </label>
        <label>
          Typical length
          <select value={p.lengthTarget} onChange={(e) => set('lengthTarget', e.target.value as PersonalProfile['lengthTarget'])}>
            <option>short</option><option>medium</option><option>long</option>
          </select>
        </label>
        <label>Max words<input type="number" value={p.maxWords} onChange={(e) => set('maxWords', Number(e.target.value))} /></label>
        <label>
          Emoji
          <select value={p.emojiUse} onChange={(e) => set('emojiUse', e.target.value as PersonalProfile['emojiUse'])}>
            <option>none</option><option>light</option><option>frequent</option>
          </select>
        </label>
        <label>Greeting<input value={p.greeting} onChange={(e) => set('greeting', e.target.value)} placeholder="e.g. Hi" /></label>
        <label>Sign-off<input value={p.signOff} onChange={(e) => set('signOff', e.target.value)} placeholder="e.g. Best, Sam" /></label>
      </div>
      <label className="block">Professional background (your own words)<textarea rows={2} value={p.background} onChange={(e) => set('background', e.target.value)} /></label>
      <div className="form-grid">
        <label>Approved facts about you (one per line)<textarea rows={4} value={p.approvedFacts.join('\n')} onChange={(e) => set('approvedFacts', list(e.target.value))} /></label>
        <label>Favourite phrases (one per line)<textarea rows={4} value={p.favouritePhrases.join('\n')} onChange={(e) => set('favouritePhrases', list(e.target.value))} /></label>
        <label>Phrases to avoid (one per line)<textarea rows={4} value={p.avoidPhrases.join('\n')} onChange={(e) => set('avoidPhrases', list(e.target.value))} /></label>
        <label>Topics that always need my approval (one per line)<textarea rows={4} value={p.restrictedTopics.join('\n')} onChange={(e) => set('restrictedTopics', list(e.target.value))} /></label>
      </div>
      <button className="primary" onClick={save}>Save profile</button>
    </section>
  );
}
