// Relais Kaching : garde le planning d'un appareil et envoie les notifications à l'heure.
import { sendPush } from './push.js';
import ICON512 from './prive/icone-512.png';
import ICON180 from './prive/icone-180.png';
import SON from './prive/son.m4a';
// Fichiers personnels (icône, son) : servis seulement derrière le code privé ASSET_KEY.
const FILES = { 'icone.png': [ICON512, 'image/png'], 'icone-180.png': [ICON180, 'image/png'], 'son.m4a': [SON, 'audio/mp4'] };
function asset(req, env) {
  const u = new URL(req.url), m = u.pathname.match(/^\/a\/([A-Za-z0-9_-]{16,64})\/([a-z0-9.-]+)$/);
  if (!m || !env.ASSET_KEY || m[1] !== env.ASSET_KEY) return null;
  const h = { ...CORS, 'cache-control': 'private, max-age=3600' }, base = u.origin + '/a/' + m[1] + '/';
  if (m[2] === 'manifest.webmanifest') {
    const name = (u.searchParams.get('n') || 'Kaching').slice(0, 30);
    return new Response(JSON.stringify({ name, short_name: name, start_url: env.SUBJECT + '?k=' + m[1], scope: env.SUBJECT, display: 'standalone',
      background_color: '#0b0d0c', theme_color: '#0b0d0c',
      icons: [{ src: base + 'icone-180.png', sizes: '180x180', type: 'image/png' }, { src: base + 'icone.png', sizes: '512x512', type: 'image/png' }] }),
      { headers: { ...h, 'content-type': 'application/manifest+json' } });
  }
  const f = FILES[m[2]]; return f ? new Response(f[0], { headers: { ...h, 'content-type': f[1] } }) : null;
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method === 'GET') { const a = asset(req, env); if (a) return a; }
    if (req.method !== 'POST') return json({ ok: true, service: 'kaching-relais' });
    let body; try { body = await req.json(); } catch (_) { return json({ error: 'json' }, 400); }
    if (!body.id || !/^[A-Za-z0-9_-]{24,64}$/.test(body.id)) return json({ error: 'id' }, 400);
    const stub = env.RELAY.get(env.RELAY.idFromName(body.id));
    const r = await stub.fetch('https://relay' + new URL(req.url).pathname, { method: 'POST', body: JSON.stringify(body) });
    return new Response(r.body, { status: r.status, headers: { ...CORS, 'content-type': 'application/json' } });
  }
};

const NAMES = ['Camille D.', 'Sarah M.', 'Inès B.', 'Léa R.', 'Nora K.', 'Julie P.', 'Emma L.', 'Yasmine A.', 'Chloé T.', 'Manon G.', 'Sofia H.', 'Lina F.'];
const CITIES = ['Paris', 'Lyon', 'Marseille', 'Lille', 'Bordeaux', 'Nantes', 'Toulouse', 'Bruxelles', 'Genève', 'Montréal', 'Strasbourg', 'Nice'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const FG_MS = 8000; // durée de validité du signal « app ouverte »
const hm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };

function local(ms, tz) { // jour, jour de semaine (0 = lundi) et minuit local, dans le fuseau de l'appareil
  let p; try { p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' }).formatToParts(new Date(ms)); }
  catch (_) { return local(ms, 'Europe/Paris'); }
  const g = t => p.find(x => x.type === t).value, secs = +g('hour') * 3600 + +g('minute') * 60 + +g('second');
  return { day: g('year') + '-' + g('month') + '-' + g('day'), dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(g('weekday')), midnight: Math.floor(ms / 1000) * 1000 - secs * 1000 };
}
function slotTimes(sl, midnight) {
  let a = hm(sl.start), b = hm(sl.end); if (b <= a) b = a + 1;
  const span = (b - a) * 60000, t0 = midnight + a * 60000, n = Math.max(1, Math.min(200, +sl.count || 1)), out = [];
  if (sl.pacing === 'linear') for (let i = 0; i < n; i++) out.push(t0 + span * (i + 0.5) / n);
  else { let left = n; while (left > 0) { const size = Math.min(left, 1 + Math.floor(Math.random() * 3)), st = Math.random() * span; for (let i = 0; i < size; i++) out.push(t0 + Math.min(span - 1, st + i * (1500 + Math.random() * 6000))); left -= size; } }
  return out;
}
function money(n, cur) { try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur }).format(n); } catch (_) { return n.toFixed(2) + ' ' + cur; } }

export class Relay {
  constructor(state, env) { this.s = state.storage; this.env = env; }

  async plan(cfg, now) { // notifications restantes aujourd'hui, puis réveil au prochain événement
    const L = local(now, cfg.tz), items = [];
    for (const sl of cfg.slots || []) if (sl.on && sl.days.includes(L.dow)) for (const t of slotTimes(sl, L.midnight)) if (t > now) items.push(Math.round(t));
    items.sort((a, b) => a - b);
    await this.s.put('plan', { day: L.day, items: items.slice(0, 1000) });
    await this.wake(items, L, now);
  }
  async wake(items, L, now) {
    const active = (await this.s.get('cfg'))?.slots?.some(s => s.on), sess = (await this.s.get('sess')) || [];
    const pend = (await this.s.get('pending')) || [];
    const first = Math.min(items.length ? items[0] : Infinity, sess.length ? sess[0] : Infinity, pend.length ? pend[0].order.t + FG_MS + 500 : Infinity);
    if (first < Infinity) await this.s.setAlarm(Math.max(now + 200, first));
    else if (active) await this.s.setAlarm(L.midnight + 86400000 + 5000); // demain : nouveau tirage
    else await this.s.deleteAlarm();
  }
  async order(cfg) {
    const lo = Math.min(+cfg.min, +cfg.max) || 0, hi = Math.max(+cfg.min, +cfg.max) || lo;
    let amount = lo + Math.random() * (hi - lo);
    if (cfg.psy) amount = Math.max(lo, Math.floor(amount) + (Math.random() < 0.5 ? 0.9 : 0.99));
    amount = Math.round(amount * 100) / 100;
    const num = Math.max((await this.s.get('next')) || 1, +cfg.next || 1); await this.s.put('next', num + 1);
    const items = 1 + (Math.random() < 0.25 ? 1 : 0) + (Math.random() < 0.08 ? 1 : 0), t = Date.now();
    return { rid: 'r' + t + '-' + num, num, amount, items, client: pick(NAMES), city: pick(CITIES), t };
  }
  fill(tpl, o, cfg) {
    return String(tpl || '').slice(0, 300).replace(/\{boutique\}/g, cfg.store).replace(/\{montant\}/g, money(o.amount, cfg.currency))
      .replace(/\{numero\}/g, o.num).replace(/\{articles\}/g, o.items + (o.items > 1 ? ' articles' : ' article')).replace(/\{client\}/g, o.client).replace(/\{ville\}/g, o.city);
  }
  async record(o, cfg) {
    const day = local(o.t, cfg.tz).day; let sent = (await this.s.get('sent')) || { day, orders: [] };
    if (sent.day !== day) sent = { day, orders: [] };
    sent.orders.push(o); sent.orders = sent.orders.slice(-500); await this.s.put('sent', sent);
  }
  async push(p, cfg) { // envoi par le service de notifications (app fermée ou écran verrouillé)
    const sub = await this.s.get('sub'); if (!sub) return { status: 0, text: 'pas d\'abonnement' };
    const r = await sendPush(sub, p, this.env);
    if (r.status === 404 || r.status === 410) await this.s.delete('sub'); // abonnement expiré
    if (r.status >= 200 && r.status < 300) await this.record(p.order, cfg);
    return r;
  }
  async send(cfg, force) {
    const o = await this.order(cfg), p = { title: this.fill(cfg.title, o, cfg), body: this.fill(cfg.body, o, cfg), order: o };
    // App ouverte à l'écran (signal de vie récent) : on la laisse afficher elle-même, avec son icône et son son.
    if (!force && Date.now() - ((await this.s.get('fg')) || 0) < FG_MS) {
      const q = (await this.s.get('pending')) || []; q.push(p); await this.s.put('pending', q.slice(-50)); return { status: 202, text: 'app ouverte' };
    }
    return this.push(p, cfg);
  }
  async flush(cfg, all) { // ce que l'app n'est pas venue chercher part en notification classique
    const q = (await this.s.get('pending')) || [], now = Date.now(), keep = [];
    for (const p of q) { if (all || now - p.order.t > FG_MS) await this.push(p, cfg); else keep.push(p); }
    await this.s.put('pending', keep); return keep;
  }
  async alarm() {
    const cfg = await this.s.get('cfg'); if (!cfg) return;
    const now = Date.now(), L = local(now, cfg.tz); let plan = (await this.s.get('plan')) || { day: '', items: [] };
    if (plan.day !== L.day) { await this.plan(cfg, now); plan = await this.s.get('plan'); }
    await this.flush(cfg, false);
    const sess = (await this.s.get('sess')) || []; let fired = 0;
    for (const list of [sess, plan.items]) while (list.length && list[0] <= now && fired < 5) { const t = list.shift(); if (now - t < 300000) { await this.send(cfg); fired++; } }
    await this.s.put('plan', plan); await this.s.put('sess', sess); await this.wake(plan.items, L, Date.now());
  }
  async fetch(req) {
    const path = new URL(req.url).pathname, b = await req.json(), now = Date.now();
    if (path === '/sync') {
      if (b.sub && /^https:\/\//.test(b.sub.endpoint || '') && b.sub.keys) await this.s.put('sub', { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } });
      const c = b.cfg || {};
      const cfg = { tz: String(c.tz || 'Europe/Paris').slice(0, 64), store: String(c.store || '').slice(0, 80), currency: String(c.currency || 'EUR').slice(0, 3),
        min: +c.min || 0, max: +c.max || 0, psy: !!c.psy, next: +c.next || 1, title: String(c.title || ''), body: String(c.body || ''),
        slots: (Array.isArray(c.slots) ? c.slots : []).slice(0, 30).map(s => ({ start: String(s.start), end: String(s.end), count: +s.count || 1, days: (s.days || []).map(Number), pacing: s.pacing === 'linear' ? 'linear' : 'variable', on: !!s.on })) };
      const old = await this.s.get('cfg');
      await this.s.put('cfg', cfg);
      const plan = await this.s.get('plan');
      // on ne retire le planning que si les créneaux ont changé (ou nouveau jour)
      if (!plan || plan.day !== local(now, cfg.tz).day || JSON.stringify(old?.slots) !== JSON.stringify(cfg.slots) || old?.tz !== cfg.tz) await this.plan(cfg, now);
    } else if (path === '/session') { // session lancée depuis l'app : horaires relatifs, 1 h max
      const cfg = await this.s.get('cfg'); if (!cfg) return json({ error: 'sync' }, 400);
      const sess = (Array.isArray(b.times) ? b.times : []).slice(0, 500).map(Number).filter(x => x >= 0 && x <= 3600000).map(x => Math.round(now + x)).sort((x, y) => x - y);
      await this.s.put('sess', sess);
      await this.wake(((await this.s.get('plan')) || { items: [] }).items, local(now, cfg.tz), now);
      return json({ ok: true, session: sess.length });
    } else if (path === '/fg') { // l'app est ouverte : elle récupère ce qui l'attend
      await this.s.put('fg', now);
      const q = (await this.s.get('pending')) || [], cfg = await this.s.get('cfg');
      if (q.length) { await this.s.put('pending', []); if (cfg) for (const p of q) await this.record(p.order, cfg); }
      return json({ ok: true, items: q });
    } else if (path === '/bg') { // l'app passe en arrière-plan ou l'écran se verrouille
      await this.s.delete('fg'); const cfg = await this.s.get('cfg'); if (cfg) await this.flush(cfg, true);
      return json({ ok: true });
    } else if (path === '/test') {
      const cfg = await this.s.get('cfg'); if (!cfg) return json({ error: 'sync' }, 400);
      if (b.delay) await new Promise(r => setTimeout(r, Math.min(20, +b.delay) * 1000));
      return json({ push: await this.send(cfg, true) });
    } else if (path === '/off') { await this.s.deleteAll(); await this.s.deleteAlarm(); return json({ ok: true }); }
    else if (path !== '/orders') return json({ error: 'route' }, 404);
    const cfg = await this.s.get('cfg'), plan = (await this.s.get('plan')) || { items: [] }, sent = await this.s.get('sent');
    const day = cfg ? local(now, cfg.tz).day : '';
    return json({ ok: true, hasSub: !!(await this.s.get('sub')), next: (await this.s.get('next')) || 1, orders: sent && sent.day === day ? sent.orders : [], left: plan.items.length, nextAt: plan.items[0] || null, session: ((await this.s.get('sess')) || []).length });
  }
}
