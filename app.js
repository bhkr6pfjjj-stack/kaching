'use strict';
// Kaching : simulateur personnel de notifications de vente. Tout reste sur l'appareil.
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const KEY = 'kaching-v1', DEFAULT_ICON = 'icon-192.png';
const RELAY_URL = 'https://kaching-relais.kz-apps-26.workers.dev'; // adresse du relais push (Cloudflare)
const VAPID_PUB = 'BDL8ZLovTCu9sKSHqWES9a4kbHFu8K0SJUilJI-DQD_H_gneYMPKU8DhrE4JOlfKTHie3nNVScomGDV_ZHJ7wwg';
let syncT, relayInfo = null, soundMsg = '';
const DEF = {
  store: 'Ma boutique', currency: 'EUR', min: 29, max: 89, psy: true, next: 1001,
  title: '{boutique}', body: 'Nouvelle commande n° {numero} : {articles} pour {montant}.',
  sound: 'caisse', vibrate: true, icon: '', customSound: '', customName: '', appName: '', akey: '', defIcon: '', assetsFor: '',
  mode: 'single', duration: 10, count: 20, pacing: 'variable',
  baseTotal: 0, baseOrders: 0, sessions: 1240, delta: 18, accent: '#3ddc84',
  slots: [], plan: { day: '', items: [] }, relay: { on: false, id: '' },
  day: '', orders: []
};
let S = Object.assign({}, DEF);
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
// Code privé (lien ?k=…) : l'icône et le son personnels rangés sur le relais deviennent ceux par défaut.
const KQ = new URLSearchParams(location.search).get('k');
if (KQ && /^[A-Za-z0-9_-]{16,64}$/.test(KQ) && S.akey !== KQ) { S.akey = KQ; S.assetsFor = ''; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} }
const AKEY = S.akey || '', aurl = f => RELAY_URL + '/a/' + AKEY + '/' + f;
const save = () => { localStorage.setItem(KEY, JSON.stringify(S)); syncSoon(); };
const today = () => new Date().toLocaleDateString('fr-CA');
if (S.day !== today()) { S.day = today(); S.orders = []; save(); }

const NAMES = ['Camille D.', 'Sarah M.', 'Inès B.', 'Léa R.', 'Nora K.', 'Julie P.', 'Emma L.', 'Yasmine A.', 'Chloé T.', 'Manon G.', 'Sofia H.', 'Lina F.'];
const CITIES = ['Paris', 'Lyon', 'Marseille', 'Lille', 'Bordeaux', 'Nantes', 'Toulouse', 'Bruxelles', 'Genève', 'Montréal', 'Strasbourg', 'Nice'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const money = n => { try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: S.currency }).format(n); } catch (_) { return n.toFixed(2) + ' ' + S.currency; } };
const icon = () => S.icon || S.defIcon || DEFAULT_ICON;

function newOrder() {
  const lo = Math.min(+S.min, +S.max) || 0, hi = Math.max(+S.min, +S.max) || lo;
  let amount = lo + Math.random() * (hi - lo);
  if (S.psy) amount = Math.max(lo, Math.floor(amount) + (Math.random() < 0.5 ? 0.9 : 0.99));
  amount = Math.round(amount * 100) / 100;
  const n = 1 + (Math.random() < 0.25 ? 1 : 0) + (Math.random() < 0.08 ? 1 : 0);
  const o = { num: +S.next || 1, amount, items: n, client: pick(NAMES), city: pick(CITIES), t: Date.now() };
  S.next = o.num + 1; S.orders.unshift(o); S.orders = S.orders.slice(0, 500); save();
  return o;
}
function fill(tpl, o) {
  return String(tpl).replace(/\{boutique\}/g, S.store).replace(/\{montant\}/g, money(o.amount))
    .replace(/\{numero\}/g, o.num).replace(/\{articles\}/g, o.items + (o.items > 1 ? ' articles' : ' article'))
    .replace(/\{client\}/g, o.client).replace(/\{ville\}/g, o.city);
}

// ---- Sons (synthèse, aucun fichier)
let ctx;
function audio() { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; }
function tone(f, t0, d, type = 'sine', g = 0.25) {
  const c = audio(), o = c.createOscillator(), a = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, c.currentTime + t0);
  a.gain.setValueAtTime(0.0001, c.currentTime + t0);
  a.gain.exponentialRampToValueAtTime(g, c.currentTime + t0 + 0.01);
  a.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + d);
  o.connect(a).connect(c.destination); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + d + 0.05);
}
function play(name = S.sound) {
  if (name === 'none') return;
  if (name === 'perso') return playCustom();
  try {
    if (name === 'caisse') { tone(1318, 0, 0.12, 'square', 0.08); tone(1976, 0.09, 0.5, 'triangle', 0.3); tone(2637, 0.09, 0.6, 'sine', 0.2); tone(3951, 0.1, 0.35, 'sine', 0.08); }
    else if (name === 'ding') { tone(1568, 0, 0.9, 'sine', 0.3); tone(3136, 0, 0.5, 'sine', 0.1); }
    else if (name === 'pop') { tone(520, 0, 0.09, 'sine', 0.35); tone(880, 0.07, 0.14, 'sine', 0.3); }
  } catch (_) {}
}

let customBuf, customSrc, customEl;
async function decodeCustom() {
  const c = audio();
  if (customBuf && customSrc === S.customSound) return customBuf;
  const bin = atob(S.customSound.split(',')[1]), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  customBuf = await new Promise((ok, ko) => c.decodeAudioData(u.buffer, ok, ko)); customSrc = S.customSound;
  return customBuf;
}
async function playCustom() {
  if (!S.customSound) return;
  try { const b = await decodeCustom(), c = audio(), n = c.createBufferSource(); n.buffer = b; n.connect(c.destination); n.start(); }
  catch (_) { // secours : lecteur audio classique
    try { customEl = customEl || new Audio(); if (customEl.src !== S.customSound) customEl.src = S.customSound; customEl.currentTime = 0; await customEl.play(); }
    catch (e) { $('#soundState').textContent = 'Lecture impossible : ' + (e && e.message || e); }
  }
}

// ---- Envoi d'une notification
function fire() {
  const o = newOrder(), title = fill(S.title, o), body = fill(S.body, o);
  play();
  if (S.vibrate && navigator.vibrate) navigator.vibrate(120);
  banner(title, body);
  renderDash(true);
}
function banner(title, body) {
  const el = document.createElement('div'); el.className = 'notif';
  el.innerHTML = '<img alt=""><div><div class="nrow"><b></b><span>maintenant</span></div><p></p></div>';
  el.querySelector('img').src = icon(); el.querySelector('b').textContent = title; el.querySelector('p').textContent = body;
  const box = $('#banners'); box.prepend(el);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 3800);
}

// ---- Session
let timers = [], endAt = 0, tick;
function schedule() {
  const total = (+S.duration || 1) * 60000, n = Math.max(1, Math.min(500, +S.count || 1)), times = [];
  if (S.pacing === 'linear') for (let i = 0; i < n; i++) times.push(total * (i + 0.5) / n);
  else { // rafales : quelques grappes serrées, espacées au hasard
    let left = n;
    while (left > 0) { const size = Math.min(left, 1 + Math.floor(Math.random() * 4)), start = Math.random() * total; for (let i = 0; i < size; i++) times.push(Math.min(total, start + i * (800 + Math.random() * 3500))); left -= size; }
    times.sort((a, b) => a - b); times[0] = Math.min(times[0], 1500);
  }
  return { total, times };
}
function startSession() {
  const { total, times } = schedule(); let done = 0;
  endAt = Date.now() + total;
  const viaRelay = relayOn(), n0 = S.orders.length;
  if (viaRelay) relay('/fg').catch(() => {}).then(() => relay('/session', { cfg: relayCfg(), times })).catch(() => { stopSession(); $('#status').textContent = 'Relais injoignable : session non lancée.'; });
  else timers = times.map(t => setTimeout(() => { fire(); done++; }, t));
  timers.push(setTimeout(stopSession, total + 500));
  tick = setInterval(() => { const s = Math.max(0, Math.round((endAt - Date.now()) / 1000)); if (viaRelay) done = Math.min(times.length, S.orders.length - n0); $('#status').textContent = (viaRelay ? 'Via le relais, tu peux verrouiller l\'écran · ' : '') + done + ' / ' + times.length + ' envoyées · reste ' + Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; }, 500);
  $('#btnGo').textContent = 'Arrêter'; $('#btnGo').classList.add('stop');
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => (window._wl = l)).catch(() => {});
}
function stopSession() {
  if (relayOn() && endAt) relay('/session', { times: [] }).catch(() => {});
  timers.forEach(clearTimeout); timers = []; clearInterval(tick); endAt = 0;
  $('#status').textContent = ''; renderGo();
  if (window._wl) { window._wl.release().catch(() => {}); window._wl = null; }
}
function renderGo() { const b = $('#btnGo'); b.classList.remove('stop'); b.textContent = S.mode === 'single' ? 'Envoyer une notification' : 'Lancer la session'; }

// ---- Créneaux programmés (tournent tant que l'app est ouverte)
const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];           // index 0 = lundi
const dow = d => (d.getDay() + 6) % 7;
const hm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
function slotTimes(sl) { // minutes -> horodatages du jour, en ms
  const base = new Date(); base.setHours(0, 0, 0, 0);
  let a = hm(sl.start), b = hm(sl.end); if (b <= a) b = a + 1;
  const span = (b - a) * 60000, t0 = base.getTime() + a * 60000, n = Math.max(1, Math.min(200, +sl.count || 1)), out = [];
  if (sl.pacing === 'linear') for (let i = 0; i < n; i++) out.push(t0 + span * (i + 0.5) / n);
  else { let left = n; while (left > 0) { const size = Math.min(left, 1 + Math.floor(Math.random() * 3)), st = Math.random() * span; for (let i = 0; i < size; i++) out.push(t0 + Math.min(span - 1, st + i * (1500 + Math.random() * 6000))); left -= size; } }
  return out;
}
function buildPlan() {
  const d = dow(new Date()), items = [];
  S.slots.forEach(sl => { if (sl.on && sl.days.includes(d)) slotTimes(sl).forEach(t => items.push({ t: Math.round(t), id: sl.id })); });
  items.sort((x, y) => x.t - y.t);
  const now = Date.now(); // ce qui est déjà passé ne sera pas rattrapé
  S.plan = { day: today(), items: items.filter(i => i.t > now) }; save();
}
function planTick() {
  if (S.plan.day !== today()) { if (S.day !== today()) { S.day = today(); S.orders = []; } buildPlan(); renderDash(); renderSlots(); }
  if (relayOn()) return; // le relais envoie les créneaux, pas l'app
  const now = Date.now(); let fired = 0, changed = false;
  while (S.plan.items.length && S.plan.items[0].t <= now) {
    const it = S.plan.items.shift(); changed = true;
    if (now - it.t < 90000 && fired < 5) { fire(); fired++; } // en retard de plus de 90 s : ignorée
  }
  if (changed) { save(); renderSlots(); }
}
function renderSlots() {
  const box = $('#slotList'); box.innerHTML = '';
  if (!S.slots.length) box.innerHTML = '<div class="empty">Aucun créneau programmé.</div>';
  S.slots.forEach(sl => {
    const r = document.createElement('div'); r.className = 'row' + (sl.on ? '' : ' off');
    r.innerHTML = '<div><div class="who"></div><small></small></div><div class="acts"><button data-a="t"></button><button data-a="d">Suppr.</button></div>';
    r.querySelector('.who').textContent = sl.start + ' à ' + sl.end + ' · ' + sl.count + ' notif' + (sl.count > 1 ? 's' : '');
    r.querySelector('small').textContent = (sl.days.length === 7 ? 'Tous les jours' : sl.days.map(i => ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'][i]).join(', ')) + ' · ' + (sl.pacing === 'linear' ? 'régulier' : 'par rafales');
    r.querySelector('[data-a=t]').textContent = sl.on ? 'Actif' : 'En pause';
    r.querySelector('[data-a=t]').onclick = () => { sl.on = !sl.on; buildPlan(); renderSlots(); };
    r.querySelector('[data-a=d]').onclick = () => { S.slots = S.slots.filter(x => x !== sl); buildPlan(); renderSlots(); };
    box.append(r);
  });
  const R = relayOn() && relayInfo, nx = R ? (R.nextAt ? { t: R.nextAt } : null) : S.plan.items[0], left = R ? R.left : S.plan.items.length;
  $('#slotHint').textContent = relayOn() ? 'Relais actif : sessions et créneaux arrivent même écran verrouillé ou app fermée.' : 'Relais désactivé : sessions et créneaux s\'arrêtent dès que l\'écran se verrouille. Active le relais dans Réglages.';
  $('#slotNext').textContent = !S.slots.length ? '' : nx ? 'Prochaine notification programmée : ' + new Date(nx.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' · ' + left + ' restantes aujourd\'hui' : 'Plus rien de programmé aujourd\'hui.';
}
function bindSlots() {
  const days = $('#slDays');
  DAYS.forEach((d, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = d; b.dataset.i = i; b.className = 'on'; b.onclick = () => b.classList.toggle('on'); days.append(b); });
  $('#slAdd').addEventListener('click', () => {
    audio();
    const start = $('#slStart').value, end = $('#slEnd').value, sel = [...days.children].filter(b => b.classList.contains('on')).map(b => +b.dataset.i);
    if (!start || !end || hm(end) <= hm(start)) return alert('L\'heure de fin doit être après l\'heure de début.');
    if (!sel.length) return alert('Choisis au moins un jour.');
    S.slots.push({ id: Date.now(), start, end, count: Math.max(1, Math.min(200, +$('#slCount').value || 1)), days: sel, pacing: $('#slPacing').value, on: true });
    S.slots.sort((x, y) => hm(x.start) - hm(y.start)); buildPlan(); renderSlots();
  });
}

// ---- Relais push (notifications app fermée)
function relayOn() { return !!(RELAY_URL && S.relay && S.relay.on && S.relay.id); }
async function relay(path, extra) {
  const r = await fetch(RELAY_URL + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ id: S.relay.id }, extra)) });
  return r.json();
}
function relayCfg() { return ({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, store: S.store, currency: S.currency, min: S.min, max: S.max, psy: S.psy, next: S.next, title: S.title, body: S.body, slots: S.slots }); }
function syncSoon() { if (!relayOn()) return; clearTimeout(syncT); syncT = setTimeout(() => syncNow(), 1200); }
async function syncNow(sub) { if (!relayOn()) return; try { merge(await relay('/sync', { cfg: relayCfg(), sub })); } catch (_) { relayInfo = null; renderRelay('Relais injoignable (pas de réseau ?).'); } }
function merge(d) {
  if (!d || !d.ok) return; let ch = false; const have = new Set(S.orders.map(o => o.rid));
  (d.orders || []).forEach(o => { if (!have.has(o.rid)) { S.orders.push(o); ch = true; } });
  if (ch) S.orders.sort((x, y) => y.t - x.t);
  if (d.next > (+S.next || 0)) { S.next = d.next; ch = true; const el = document.querySelector('[data-key=next]'); if (el) el.value = S.next; }
  relayInfo = d; if (ch) { save(); renderDash(); } renderSlots(); renderRelay();
}
function addRemote(d) { // notification du relais reçue pendant que l'app est ouverte
  const o = d.order; if (!o || S.orders.some(x => x.rid === o.rid)) return;
  S.orders.unshift(o); S.next = Math.max(+S.next || 1, o.num + 1); if (relayInfo && relayInfo.left) relayInfo.left--; save(); play(); if (S.vibrate && navigator.vibrate) navigator.vibrate(120); banner(d.title || fill(S.title, o), d.body || fill(S.body, o)); renderDash(true); renderSlots();
}
function renderRelay(msg) {
  const on = relayOn();
  $('#relayState').textContent = msg || (!RELAY_URL ? 'Relais pas encore installé.' : on ? (relayInfo && !relayInfo.hasSub ? 'Relais actif mais abonnement perdu : désactive puis réactive.' : 'Relais actif sur cet appareil.') : 'Relais désactivé : rien n\'arrive écran verrouillé. Appuie sur « Activer le relais ».');
  $('#relayOn').style.display = on ? 'none' : ''; $('#relayTest').style.display = $('#relayOff').style.display = on ? '' : 'none';
}
function keyBytes(s) { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
async function relayEnable() {
  if (!RELAY_URL) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return alert('Sur iPhone, installe d\'abord l\'app sur l\'écran d\'accueil (Partager, puis « Sur l\'écran d\'accueil »), et ouvre-la depuis son icône.');
  try {
    if (await Notification.requestPermission() !== 'granted') return alert('Notifications refusées. À réactiver dans Réglages de l\'iPhone, puis Notifications.');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUB) });
    if (!S.relay.id) S.relay.id = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    S.relay.on = true; localStorage.setItem(KEY, JSON.stringify(S)); await syncNow(sub.toJSON()); heartbeat(); renderRelay(); renderPreview();
  } catch (e) { renderRelay('Activation impossible : ' + (e && e.message || e)); }
}
// Signal de vie : tant que l'app est à l'écran, le relais lui confie les notifications (icône et son importés).
function heartbeat() { if (!relayOn() || document.hidden) return; relay('/fg').then(d => (d.items || []).forEach(addRemote)).catch(() => {}); }
function goBackground() { if (!relayOn()) return; try { fetch(RELAY_URL + '/bg', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: S.relay.id }) }); } catch (_) {} }
async function relayDisable() {
  try { await relay('/off'); } catch (_) {}
  try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await s.unsubscribe(); } catch (_) {}
  S.relay.on = false; relayInfo = null; save(); buildPlan(); renderRelay(); renderSlots();
}
async function relayTest() {
  renderRelay('Test lancé : verrouille l\'écran, la notification arrive dans 10 secondes.');
  try { const d = await relay('/test', { delay: 10 }); const st = d.push && d.push.status; renderRelay(st >= 200 && st < 300 ? 'Test envoyé (accepté par le service de notifications).' : 'Échec du test : ' + JSON.stringify(d.push || d)); syncNow(); }
  catch (e) { renderRelay('Test impossible : relais injoignable.'); }
}

// ---- Rendu
function renderDash(bump) {
  document.documentElement.style.setProperty('--acc', S.accent);
  const sum = S.orders.reduce((a, o) => a + o.amount, 0), total = (+S.baseTotal || 0) + sum, orders = (+S.baseOrders || 0) + S.orders.length;
  $('#dStore').textContent = S.store; $('#dIcon').src = icon();
  $('#dTotal').textContent = money(total);
  if (bump) { const e = $('#dTotal'); e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); }
  const d = +S.delta || 0; $('#dDelta').textContent = (d >= 0 ? '↑ ' : '↓ ') + Math.abs(d) + ' % par rapport à hier'; $('#dDelta').classList.toggle('neg', d < 0);
  $('#dOrders').textContent = orders.toLocaleString('fr-FR');
  $('#dAov').textContent = orders ? money(total / orders) : money(0);
  const sess = Math.max(+S.sessions || 0, orders); $('#dSessions').textContent = sess.toLocaleString('fr-FR');
  $('#dCvr').textContent = sess ? (orders / sess * 100).toFixed(2).replace('.', ',') + ' %' : '0 %';
  // Courbe cumulée par heure
  const h = new Array(24).fill(0); S.orders.forEach(o => h[new Date(o.t).getHours()] += o.amount);
  const now = new Date().getHours(), base = +S.baseTotal || 0, pts = []; let acc = 0;
  for (let i = 0; i <= now; i++) { acc += h[i] + base / (now + 1); pts.push(acc); }
  const max = Math.max(1, ...pts), X = i => (i + 1) / 24 * 320, Y = v => 104 - v / max * 94;
  const line = 'M0,104 ' + pts.map((v, i) => 'L' + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
  $('#chart').innerHTML = '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + S.accent + '" stop-opacity=".35"/><stop offset="1" stop-color="' + S.accent + '" stop-opacity="0"/></linearGradient></defs>'
    + '<path d="' + line + ' L' + X(pts.length - 1).toFixed(1) + ',104 Z" fill="url(#g)"/><path d="' + line + '" fill="none" stroke="' + S.accent + '" stroke-width="2.5" stroke-linejoin="round"/>';
  const list = $('#dList'); list.innerHTML = '';
  if (!S.orders.length) list.innerHTML = '<div class="empty">Aucune commande simulée aujourd\'hui.</div>';
  S.orders.slice(0, 12).forEach((o, i) => {
    const r = document.createElement('div'); r.className = 'row' + (bump && i === 0 ? ' new' : '');
    const t = new Date(o.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    r.innerHTML = '<div><div class="who"></div><small></small></div><b></b>';
    r.querySelector('.who').textContent = 'N° ' + o.num + ' · ' + o.client;
    r.querySelector('small').textContent = t + ' · ' + o.city + ' · ' + o.items + (o.items > 1 ? ' articles' : ' article');
    r.querySelector('b').textContent = money(o.amount); list.append(r);
  });
}
function touchIcon() { // l'icône importée sert aussi d'icône d'installation (écran d'accueil)
  const l = document.querySelector('link[rel=apple-touch-icon]'), ti = S.icon || (AKEY ? aurl('icone-180.png') : 'icon-180.png'); if (l && l.getAttribute('href') !== ti) l.href = ti;
  const m = document.querySelector('link[rel=manifest]'), mh = AKEY ? aurl('manifest.webmanifest') + (S.appName ? '?n=' + encodeURIComponent(S.appName) : '') : 'manifest.webmanifest';
  if (m && m.getAttribute('href') !== mh) m.href = mh;
  const t = document.querySelector('meta[name=apple-mobile-web-app-title]'); if (t && S.appName) t.content = S.appName;
}
async function loadAssets() { // récupère l'icône et le son personnels depuis le relais
  if (!AKEY) return; const st = $('#akeyState');
  const data = async f => { const r = await fetch(aurl(f)); if (!r.ok || !/^(image|audio)\//.test(r.headers.get('content-type') || '')) throw 0; const b = await r.blob();
    return new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = ko; fr.readAsDataURL(b); }); };
  try {
    S.defIcon = await data('icone-180.png');
    if (S.assetsFor !== AKEY) { S.customSound = await data('son.m4a'); S.customName = 'mon son'; S.sound = 'perso'; S.assetsFor = AKEY; customBuf = null; document.querySelector('[data-key=sound]').value = 'perso'; }
    save(); renderPreview(); renderDash(); if (st) st.textContent = 'Icône et son personnels chargés.';
  } catch (_) { if (st) st.textContent = S.defIcon ? 'Icône et son personnels chargés.' : 'Code privé non reconnu, ou pas de réseau.'; }
}
function renderPreview() {
  touchIcon();
  const o = { num: +S.next || 1, amount: Math.round(((+S.min + +S.max) / 2 || 0) * 100) / 100, items: 1, client: NAMES[0], city: CITIES[0] };
  $('#pTitle').textContent = fill(S.title, o); $('#pBody').textContent = fill(S.body, o);
  $('#pIcon').src = icon(); $('#sIcon').src = icon();
  $('#lClock').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#sessionOpts').style.display = S.mode === 'session' ? 'contents' : 'none';
  if (!endAt) renderGo();
  const p = !('Notification' in window) ? 'Notifications système non disponibles ici : sur iPhone, installe d\'abord l\'app sur l\'écran d\'accueil (Partager, puis « Sur l\'écran d\'accueil »).'
    : Notification.permission === 'granted' ? 'Notifications système autorisées.' : Notification.permission === 'denied' ? 'Notifications refusées : à réactiver dans Réglages de l\'iPhone.' : 'Pas encore autorisées.';
  $('#permState').textContent = p;
  $('#soundState').textContent = S.customSound ? 'Son importé : ' + (S.customName || 'fichier') + soundMsg : 'Aucun son importé.';
}
function bind() {
  $$('[data-key]').forEach(el => {
    const k = el.dataset.key;
    if (el.classList.contains('seg')) {
      const sync = () => [...el.children].forEach(b => b.classList.toggle('on', b.dataset.v === S[k])); sync();
      el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S[k] = b.dataset.v; save(); sync(); renderPreview(); });
    } else {
      if (el.type === 'checkbox') el.checked = !!S[k]; else el.value = S[k];
      el.addEventListener('input', () => { S[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value; save(); renderPreview(); renderDash(); });
    }
  });
  $$('nav button').forEach(b => b.addEventListener('click', () => {
    $$('nav button').forEach(x => x.classList.toggle('on', x === b)); $$('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab)); scrollTo(0, 0);
  }));
  $('#btnGo').addEventListener('click', () => { audio(); if (endAt) return stopSession(); S.mode === 'single' ? fire() : startSession(); });
  $('#btnSound').addEventListener('click', () => play());
  $('#btnPerm').addEventListener('click', async () => { if ('Notification' in window) await Notification.requestPermission(); renderPreview(); });
  $('#btnResetDay').addEventListener('click', () => { if (confirm('Effacer les commandes simulées du jour ?')) { S.orders = []; save(); renderDash(); } });
  $('#iconReset').addEventListener('click', () => { S.icon = ''; save(); renderPreview(); renderDash(); });
  $('#soundFile').addEventListener('change', e => {
    const f = e.target.files[0], st = $('#soundState'); if (!f) return;
    if (f.size > 1048576) { st.textContent = 'Fichier trop lourd (' + Math.round(f.size / 1024) + ' Ko, 1 Mo max). Coupe-le à quelques secondes.'; return; }
    st.textContent = 'Lecture du fichier…';
    const r = new FileReader();
    r.onerror = () => { st.textContent = 'Fichier illisible. S\'il vient d\'iCloud, attends qu\'il soit téléchargé puis réessaie.'; };
    r.onload = async () => {
      if (!r.result || String(r.result).indexOf(',') < 0 || String(r.result).length < 200) { st.textContent = 'Fichier vide. S\'il vient d\'iCloud, attends qu\'il soit téléchargé puis réessaie.'; return; }
      const prev = [S.customSound, S.customName, S.sound];
      S.customSound = r.result; S.customName = f.name; S.sound = 'perso'; customBuf = null;
      try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { [S.customSound, S.customName, S.sound] = prev; st.textContent = 'Pas assez de place pour ce son.'; return; }
      document.querySelector('[data-key=sound]').value = 'perso'; soundMsg = '';
      try { const b = await decodeCustom(); soundMsg = ' (' + b.duration.toFixed(1).replace('.', ',') + ' s). Appuie sur « Écouter le son ».'; }
      catch (_) { soundMsg = ' : enregistré, mais ce format se lit mal ici. Appuie sur « Écouter le son » pour vérifier.'; }
      renderPreview(); e.target.value = '';
    };
    r.readAsDataURL(f);
  });
  const ak = $('#akey'); if (ak) ak.value = AKEY; // absent si une ancienne page est encore en cache
  if (ak) ak.addEventListener('change', e => { const v = e.target.value.trim().replace(/^.*[?&]k=/, ''); if (v && !/^[A-Za-z0-9_-]{16,64}$/.test(v)) { $('#akeyState').textContent = 'Code invalide.'; return; }
    S.akey = v; S.assetsFor = ''; if (!v) S.defIcon = ''; save(); location.replace(location.pathname + (v ? '?k=' + v : '')); });
  $('#iconFile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return; const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 192; const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 192, 192);
      S.icon = c.toDataURL('image/png'); save(); $('#iconState').textContent = 'Icône importée.'; renderPreview(); renderDash(); URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(f);
  });
}
bind(); renderDash(); renderPreview(); setInterval(renderPreview, 30000);
bindSlots(); if (S.plan.day !== today()) buildPlan(); renderSlots(); setInterval(planTick, 3000);
document.addEventListener('visibilitychange', () => { if (document.hidden) goBackground(); else { planTick(); heartbeat(); syncNow(); } });
window.addEventListener('pagehide', goBackground); setInterval(heartbeat, 3000); heartbeat();
$('#relayOn').addEventListener('click', relayEnable); $('#relayOff').addEventListener('click', relayDisable); $('#relayTest').addEventListener('click', relayTest);
renderRelay(); syncNow(); loadAssets();
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.order) addRemote(e.data); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
