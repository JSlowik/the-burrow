import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from '../icons.tsx';
import { NAV_GROUPS, navIcon, PORTAL_TILES } from '../nav.ts';
import '../portal-tiles.css';

const menu = NAV_GROUPS.flatMap(group => group.hrefs);

export function PortalTiles() {
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof api.portalTiles>> | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [patEnabled, setPatEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  const preview = useRef<HTMLElement>(null);
  const tools = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let current = true;
    api.portalTiles().then(settings => {
      if (!current) return;
      setSaved(settings);
      setDraft(settings.disabled);
      setPatEnabled(settings.patEnabled);
    }).catch(() => { if (current) setError('Could not load portal access.'); });
    return () => { current = false; };
  }, [retry]);

  function edit(next: string[], message = '', pat = patEnabled) {
    setDraft(next);
    setPatEnabled(pat);
    setNotice(message);
    setError('');
  }

  async function save() {
    if (!saved || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await api.setPortalTiles(saved.disabled, draft, saved.patEnabled, patEnabled);
      setSaved(result);
      edit(result.disabled, 'Changes saved', result.patEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save portal access.');
    } finally { setSaving(false); }
  }

  const changes = PORTAL_TILES.filter(t => saved && draft.includes(t.id) !== saved.disabled.includes(t.id)).length
    + (saved && saved.patEnabled !== patEnabled ? 1 : 0);
  const on = PORTAL_TILES.filter(t => !draft.includes(t.id)).length;
  const allOn = on === PORTAL_TILES.length;
  return (
    <section className="pt-area" aria-labelledby="pt-heading">
      <div className="pt-heading">
        <h1 id="pt-heading">Portal tiles</h1>
        {saved && <button className="pt-jump" onClick={() => preview.current?.focus()}>See menu ↓</button>}
      </div>
      <p>Turning a feature off removes it from the kitchen wall and blocks portal access for members and guests. Keepers still have access in the portal.</p>
      {!saved && !error ? <p role="status">Loading portal access…</p> : null}
      {error && <p role="alert">{error} <button className="pt-retry" onClick={() => {
        setSaved(null); edit([]); setRetry(n => n + 1);
      }}>Reload settings</button></p>}
      {saved && <div className="pt-columns">
        <div className="card pt-sheet">
          <div className="pt-tools">
            <span>{on} of {PORTAL_TILES.length} on</span>
            <button ref={tools} disabled={saving} onClick={() => edit(allOn ? PORTAL_TILES.map(t => t.id) : [])}>
              {allOn ? 'Turn all tiles off' : 'Turn all tiles on'}
            </button>
          </div>
          {PORTAL_TILES.map(({ id, href, label, note }) => {
            const enabled = !draft.includes(id);
            return (
              <button key={id} role="switch" aria-checked={enabled} aria-label={label} aria-describedby={`pt-${id}`}
                disabled={saving} onClick={() => edit(enabled ? [...draft, id] : draft.filter(key => key !== id))}>
                <Icon name={navIcon(href)} />
                <span><strong>{label}</strong><small id={`pt-${id}`}>{note}</small></span>
                <em aria-hidden="true">{enabled ? 'On' : 'Off'}</em><i aria-hidden="true" />
              </button>
            );
          })}
          <button role="switch" aria-label="PAT" aria-checked={patEnabled} aria-describedby="pt-pat"
            disabled={saving} onClick={() => edit(draft, '', !patEnabled)}>
            <Icon name="microphone" />
            <span><strong>PAT</strong><small id="pt-pat">Wall voice assistant · separate from tiles</small></span>
            <em aria-hidden="true">{patEnabled ? 'On' : 'Off'}</em><i aria-hidden="true" />
          </button>
          <footer>
            <span role="status">{saving ? 'Saving…' : changes ? `${changes} unsaved` : notice || 'No changes'}</span>
            {changes > 0 && <button className="pt-undo" disabled={saving} onClick={() => edit(saved.disabled, 'Changes undone', saved.patEnabled)}>Undo</button>}
            <button className="cta" disabled={saving || !changes} onClick={save}>Save changes</button>
          </footer>
        </div>
        <aside tabIndex={-1} ref={preview} aria-label="Member preview">
          <span>Member preview</span>
          <h2>What members will see</h2>
          <ul>{menu.map(href => {
            const tile = PORTAL_TILES.find(t => t.href === href);
            const label = href === '/' ? 'Today' : href === '/family' ? 'Family' : tile?.label;
            if (!label || (tile && draft.includes(tile.id))) return null;
            return <li key={href}><Icon name={navIcon(href)} />{label}</li>;
          })}</ul>
          {!on && <p>All optional tiles are off. Today and Family stay available.</p>}
          <strong>Guest access</strong>
          <p>Guests still need individual permission. Turning a tile back on restores only the access they already had.</p>
          <p>Changes appear on the wall at its next refresh. Turning a feature off keeps its data.</p>
          <button className="pt-jump" onClick={() => tools.current?.focus()}>Back to switches ↑</button>
        </aside>
      </div>}
    </section>
  );
}
