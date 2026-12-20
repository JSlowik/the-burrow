import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { WallViewHost } from '../client/src/wall/views/WallViewHost.tsx';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser, setGrants } from '../server/auth.ts';
import { sha256 } from '../server/lib/ids.ts';
import { MODULES } from '../server/modules/index.ts';
import { writeExport } from '../server/export.ts';
import { restore } from '../server/restore-drill.ts';
import { seed } from '../server/seed.ts';
import { disabledTiles } from '../server/portal-tiles.ts';
import { adminViewFromHash } from '../client/src/screens/Admin.tsx';
import { portalPathAllowed } from '../client/src/App.tsx';
import { PORTAL_TILES } from '../client/src/nav.ts';

const settings = '/api/admin/portal-tiles';
const grocery = '/api/m/grocery';
function setup() {
  const app = createApp(':memory:');
  function session(role: 'admin' | 'member' | 'guest') {
    const user = createUser(app.db, { name: `Test ${role}`, username: `test.${role}`, role, auth_kind: 'password', glyph: 'X', sort: 10 });
    if (role === 'guest') setGrants(app.db, user.id, ['grocery']);
    const raw = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
    app.db.query('INSERT INTO sessions (id,user_id,created_at,expires_at,user_agent) VALUES (?,?,?,?,?)')
      .run(sha256(raw), user.id, new Date().toISOString(), new Date(Date.now() + 60000).toISOString(), 'tiles');
    return (path: string, method = 'GET', body?: unknown) => app.fetch(new Request(`http://burrow.local${path}`, {
      method, headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie: `${COOKIE}=${raw}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }));
  }
  return { app, admin: session('admin'), member: session('member'), guest: session('guest') };
}

test('only Keepers can change portal access; existing sessions lose reads, writes, navigation and widgets together', async () => {
  const { app, admin, member, guest } = setup();
  try {
    const change = { before: [], disabled: ['grocery'] };
    const stamp = (await member('/api/session')).headers.get('x-burrow-as');
    for (const call of [member, guest]) {
      expect((await call(settings)).status).toBe(403);
      expect((await call(settings, 'PUT', change)).status).toBe(403);
      expect((await call(`${grocery}/state`)).status).toBe(200);
    }
    expect((await admin(settings)).status).toBe(200);
    expect(await (await admin(settings)).json()).toEqual({ disabled: [], patEnabled: false });
    expect((await admin(settings, 'PUT', { before: [], disabled: ['admin'] })).status).toBe(400);
    expect((await admin(settings, 'PUT', change)).status).toBe(200);
    expect((await admin(settings, 'PUT', { before: [], disabled: [] })).status).toBe(409);
    expect((await admin(`${grocery}/state`)).status).toBe(200);
    for (const call of [member, guest]) {
      expect((await call(`${grocery}/state`)).status).toBe(403);
      expect((await call(`${grocery}/items`, 'POST', { name: 'Milk' })).status).toBe(403);
      const home = await (await call('/api/home')).json();
      expect(home.widgets).not.toHaveProperty('grocery');
      expect(home.nav.map((n: { href: string }) => n.href)).not.toContain('/grocery');
    }
    expect(stamp).toBeTruthy();
    expect((await member('/api/session')).headers.get('x-burrow-as')).not.toBe(stamp);
    expect((await admin(settings, 'PUT', { before: ['grocery'], disabled: [] })).status).toBe(200);
    expect((await guest(`${grocery}/state`)).status).toBe(200);
    expect((await member(`${grocery}/state`)).status).toBe(200);
    expect((await guest('/api/m/owlery/mailbox')).status).toBe(403);
  } finally { app.db.close(); }
});

test('all optional features can be off without losing Today, Family, Keeper or the wall', async () => {
  const { app, admin, member } = setup();
  try {
    const disabled = MODULES.map(m => m.id);
    expect((await admin(settings, 'PUT', { before: [], disabled })).status).toBe(200);
    expect((await (await member('/api/home')).json()).widgets).toEqual({});
    const session = await (await member('/api/session')).json();
    expect(session.nav.map((n: { href: string }) => n.href)).toEqual(['/', '/family']);
    for (const mod of MODULES) {
      const route = mod.routes.find(r => r.method === 'GET')!;
      expect((await member(`/api/m/${mod.id}${route.path}`)).status).toBe(403);
    }
    expect((await member('/api/perch/seen', 'POST', { channel: 'letters' })).status).toBe(403);
    const wall = await admin('/api/panel');
    expect(wall.status).toBe(200);
    const panel = await wall.json();
    expect(Object.keys(panel.blocks)).toEqual([]);
    expect(panel.disabledTiles).toEqual([...disabled].sort());
    expect((await admin('/api/m/grocery/state')).status).toBe(200);
  } finally { app.db.close(); }
});

test('wall reads and actions follow the switches without a login, including separately loaded music', async () => {
  const { app, admin } = setup();
  const read = (path: string) => app.fetch(new Request(`http://burrow.local/api/panel${path}`));
  try {
    const disabled = ['grocery', 'music', 'tasks'];
    expect((await read('/m/grocery/state')).status).toBe(200);
    expect((await admin(settings, 'PUT', { before: [], disabled })).status).toBe(200);
    for (const path of ['/m/grocery/state', '/m/music/state', '/m/tasks/today']) {
      expect((await read(path)).status).toBe(404);
    }
    expect((await admin('/api/panel/m/grocery/items', 'POST', { name: 'Milk' })).status).toBe(404);
    expect((await admin('/panel/tasks')).status).toBe(404);
    const { blocks } = await (await read('')).json();
    expect(blocks).toHaveProperty('calendar');
    expect(blocks).not.toHaveProperty('grocery');
    expect((await admin(settings, 'PUT', { before: disabled, disabled: [] })).status).toBe(200);
    expect((await read('/m/grocery/state')).status).toBe(200);
    expect((await (await read('')).json()).blocks).toHaveProperty('grocery');
  } finally { app.db.close(); }
});

function home(panel: WallPanel | null) {
  return renderToStaticMarkup(createElement(HomeBoard, {
    panel, now: new Date(), lost: null, pat: 'PAT', onDoor() {}, onRing() {},
    music: { busy: false, problem: '', onMedia() {} },
  }));
}

test('PAT is a Keeper opt-in, independent of the module switches, including an otherwise empty dock', async () => {
  const { app, admin, member } = setup();
  const wall = async () => home(await (await admin('/api/panel')).json());
  try {
    expect(await wall()).not.toContain('PAT');
    const disabled = MODULES.map(m => m.id);
    const enable = { before: [], disabled, beforePatEnabled: false, patEnabled: true };
    expect((await member(settings, 'PUT', enable)).status).toBe(403);
    expect((await admin(settings, 'PUT', { ...enable, patEnabled: 'false' })).status).toBe(400);
    expect((await admin(settings, 'PUT', enable)).status).toBe(200);
    const patOnly = await wall();
    expect(patOnly).toContain('PAT');
    expect(patOnly).not.toContain('data-wall-door=');
    expect((await admin(settings, 'PUT', { ...enable, before: disabled })).status).toBe(409);
    expect((await admin(settings, 'PUT', { before: disabled, disabled: [] })).status).toBe(200);
    expect(await (await admin(settings)).json()).toEqual({ disabled: [], patEnabled: true });
    expect((await admin(settings, 'PUT', { before: [], disabled: [], beforePatEnabled: true, patEnabled: false })).status).toBe(200);
    const noPat = await wall();
    expect(noPat).not.toContain('PAT');
    expect(noPat).toContain('THE DAY');
  } finally { app.db.close(); }
});

test('the wall shows only its header before settings arrive and when all tiles are off', async () => {
  const { app, admin } = setup();
  try {
    const disabled = MODULES.map(m => m.id);
    expect((await admin(settings, 'PUT', { before: [], disabled })).status).toBe(200);
    for (const html of [home(await (await admin('/api/panel')).json()), home(null)]) {
      expect(html.match(/data-wall-card="[^"]+"/g)).toEqual(['data-wall-card="header"']);
      expect(html).not.toContain('data-place=');
      expect(html).not.toContain('<button');
    }
    expect((await admin(settings, 'PUT', { before: disabled, disabled: disabled.filter(id => id !== 'music') })).status).toBe(200);
    const music = home(await (await admin('/api/panel')).json());
    expect(music).toContain('aria-label="Music"');
    expect(music).not.toContain('data-wall-door=');
  } finally { app.db.close(); }
});

test('partial wall settings keep enabled destinations without disabled panes and shortcuts', () => {
  const panel = { today: new Date().toISOString(), blocks: {}, disabledTiles: ['calendar', 'tasks', 'grocery', 'owlery', 'map'] };
  const door = (view: 'day' | 'family' | 'house' | 'note') => renderToStaticMarkup(createElement(WallViewHost, {
    view, panel, reload: async () => {}, onHome() {}, focusPerson: null,
  }));
  expect(home(panel)).toContain('THE DAY');
  expect(home(panel)).not.toContain('THE HOUSE');
  expect(door('day')).toContain('The Pensieve');
  expect(door('day')).not.toMatch(/Month|calendar|Groceries|The house list/);
  expect(door('family')).toContain('The Remembrall');
  expect(door('family')).not.toMatch(/tasks|Tasks/);
  expect(door('house')).toBe('');
  expect(door('note')).toBe('');
});

test('disabled features survive a content export and restore', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-portal-'));
  const { app, admin } = setup();
  try {
    seed(app.db);
    const disabled = ['grocery', 'music'];
    expect((await admin(settings, 'PUT', { before: [], disabled, beforePatEnabled: false, patEnabled: true })).status).toBe(200);
    const out = join(dir, 'export');
    const target = join(dir, 'restored.sqlite');
    writeExport(app.db, out);
    restore(out, target);
    const restored = createApp(target);
    try {
      expect(disabledTiles(restored.db)).toEqual(disabled);
      expect((await (await restored.fetch(new Request('http://burrow.local/api/panel'))).json()).patEnabled).toBe(true);
    }
    finally { restored.db.close(); }
  } finally { app.db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('the Keeper desk can open directly to Portal tiles', () => {
  expect(adminViewFromHash('#portal-tiles')).toBe('portal-tiles');
});

test('the controls cover the registry and blocked bookmarks cannot mount a feature', () => {
  expect(PORTAL_TILES.map(t => t.id).sort()).toEqual(MODULES.map(m => m.id).sort());
  for (const mod of MODULES) {
    expect(PORTAL_TILES.find(t => t.id === mod.id)?.href).toBe(mod.nav.href);
    expect(portalPathAllowed(mod.nav.href, [])).toBe(false);
    expect(portalPathAllowed(mod.nav.href, [mod.nav])).toBe(true);
  }
  for (const path of ['/review', '/decks/test', '/remembrall/stats', '/tasks/family', '/calendar/keeper']) {
    expect(portalPathAllowed(path, [])).toBe(false);
  }
  expect(portalPathAllowed('/', [])).toBe(true);
});
