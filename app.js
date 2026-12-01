'use strict';
/* ================= FAMILY WARS ================= */
const SB_URL = 'https://yqrhpxbmslqzpkqbhzap.supabase.co';
const SB_KEY = 'sb_publishable_stVG8BoG6Za5jt-ALEiARg_XlmqIBUe';
const SITE_URL = 'https://sammoury2009.github.io/family-game/';
const sb = supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const RES = ['wood', 'clay', 'iron', 'crop'];
const RICON = { wood: '🪵', clay: '🧱', iron: '⛏️', crop: '🌾' };
const BINFO = {
  woodcutter: ['🪵', 'Woodcutter', 'Produces wood'], claypit: ['🧱', 'Clay Pit', 'Produces clay'],
  ironmine: ['⛏️', 'Iron Mine', 'Produces iron'], cropland: ['🌾', 'Cropland', 'Produces crop (troops eat it)'],
  main: ['🏛️', 'Main Building', 'Faster construction'], warehouse: ['📦', 'Warehouse', 'Stores wood, clay, iron'],
  granary: ['🌽', 'Granary', 'Stores crop'], barracks: ['⚔️', 'Barracks', 'Trains troops, faster with level'],
  smithy: ['🔨', 'Smithy', '+1.5% attack per level'], residence: ['🏰', 'Residence', 'Level 10 unlocks Settlers'],
  marketplace: ['🏪', 'Marketplace', 'Send resources (500 per level)']
};
const UICON = { infantry: '🗡️', spearman: '🔱', scout: '👁️', cavalry: '🐎', settler: '🏕️' };
const MICON = { attack: '⚔️', raid: '🏴‍☠️', scout: '👁️', settle: '🏕️', trade: '📦', return: '🏠' };

let S = null, MAP = null, ALLI = null, REPORTS = [], MSGS = [], PROFILES = {}, CFG = { speed: 1 };
let tab = 'village', vid = null, offset = 0, sel = null, order = null, chatWith = 'global', me = null;
let loading = false, reloadTimer = null, rt = null, mapScroll = [0, 0];
const $ = s => document.querySelector(s);
const app = $('#app');

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowMs = () => Date.now() + offset;
const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + x + 's'; };
const num = n => Math.floor(n).toLocaleString();
const costStr = c => RES.map(r => `${RICON[r]}${num(c[r])}`).join(' ');
const uname = code => (S && S.units.find(u => u.code === code) || {}).name || code;
const fmtUnits = o => { const e = Object.entries(o || {}).filter(([, q]) => q > 0);
  return e.length ? e.map(([k, q]) => `<span class="pill">${UICON[k] || ''} ${num(q)}× ${esc(uname(k))}</span>`).join('') : '<span class="dim">none</span>'; };
const fmtRes = o => o && RES.some(r => o[r] > 0) ? RES.map(r => `<span class="pill">${RICON[r]} ${num(o[r] || 0)}</span>`).join('') : '<span class="dim">nothing</span>';
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', 3500); }
async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args || {});
  if (error) { toast(error.message); return null; }
  return data === null ? true : data;
}
const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes((document.activeElement || {}).tagName);

/* ---------- auth ---------- */
function showAuth(msg) {
  app.innerHTML = `<div class="auth card"><h1>⚔️ Family Wars</h1>
    <input id="em" type="email" placeholder="Email" autocomplete="email">
    <input id="pw" type="password" placeholder="Password (6+ characters)" autocomplete="current-password">
    <div class="row" style="margin-top:8px"><button class="grow" data-act="login">Log in</button><button class="grow alt" data-act="signup">Sign up</button></div>
    <p class="dim" id="amsg">${esc(msg || '')}</p></div>`;
}
async function doAuth(kind) {
  const email = $('#em').value.trim(), password = $('#pw').value;
  if (!email || password.length < 6) return ($('#amsg').textContent = 'Enter email and a password of 6+ characters.');
  $('#amsg').textContent = 'Working…';
  const r = kind === 'login' ? await sb.auth.signInWithPassword({ email, password })
    : await sb.auth.signUp({ email, password, options: { emailRedirectTo: SITE_URL } });
  if (r.error) return ($('#amsg').textContent = r.error.message);
  if (kind === 'signup' && !r.data.session) $('#amsg').textContent = 'Check your email to confirm, then log in.';
}
sb.auth.onAuthStateChange((ev, session) => {
  if (session) { if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') setTimeout(start, 0); }
  else { S = null; if (rt) { sb.removeChannel(rt); rt = null; } showAuth(); }
});

/* ---------- data ---------- */
async function start() {
  const { data: cfg } = await sb.from('game_config').select('*');
  (cfg || []).forEach(c => CFG[c.key] = Number(c.value));
  await load();
  if (!rt && S) {
    rt = sb.channel('live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, p => onMessage(p.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reports' }, () => { toast('📜 New report!'); load(); if (tab === 'reports') loadReports(); })
      .subscribe();
  }
}
async function load(force) {
  if (loading) return; loading = true;
  try {
    const { data, error } = await sb.rpc('get_state', { p_village: vid });
    if (error) { if (/Not logged/.test(error.message)) showAuth(); else toast(error.message); return; }
    S = data; me = S.me; vid = S.village.id; offset = Date.parse(S.now) - Date.now();
    if (force || !typing()) render();
  } finally { loading = false; }
}
async function loadMap() { const d = await rpc('get_map'); if (d) { MAP = d; offset = Date.parse(d.now) - Date.now(); if (tab === 'map') { renderPanel(); } } }
async function loadReports() { const { data } = await sb.from('reports').select('*').order('created_at', { ascending: false }).limit(50); REPORTS = data || []; if (tab === 'reports') render(); }
async function loadAlliance() { const d = await rpc('alliance_overview'); if (d) { ALLI = d; if (tab === 'alliance') render(); } }
async function loadChat() {
  const [{ data: p }, { data: m }] = await Promise.all([sb.from('profiles').select('id,username'), sb.from('messages').select('*').order('created_at', { ascending: false }).limit(200)]);
  (p || []).forEach(x => PROFILES[x.id] = x.username); MSGS = (m || []).reverse(); if (tab === 'chat') render();
}
function onMessage(m) {
  MSGS.push(m);
  const mine = m.sender === me.id;
  if (m.recipient === me.id && !(tab === 'chat' && chatWith === m.sender)) toast('💬 DM from ' + (PROFILES[m.sender] || 'someone'));
  if (tab === 'chat') { const box = $('#msgs'); if (box) { box.innerHTML = chatHtml(); box.scrollTop = box.scrollHeight; } }
}
function setTab(t) {
  tab = t; order = null;
  if (t === 'map') { loadMap(); } if (t === 'reports') loadReports();
  if (t === 'alliance') loadAlliance(); if (t === 'chat') loadChat();
  render();
}

/* ---------- render ---------- */
function render() {
  if (!S) return;
  const w = $('.mapwrap'); if (w) mapScroll = [w.scrollLeft, w.scrollTop];
  app.innerHTML = header() + '<main>' + ({ village: vVillage, troops: vTroops, hero: vHero, map: vMap, reports: vReports, alliance: vAlliance, chat: vChat }[tab])() + '</main>' + nav();
  if (tab === 'map') { initMap(); } if (tab === 'chat') { const b = $('#msgs'); if (b) b.scrollTop = b.scrollHeight; }
  tick();
}
function header() {
  const v = S.village;
  return `<header><div class="top"><select id="vsel">${S.villages.map(x => `<option value="${x.id}" ${x.id === v.id ? 'selected' : ''}>${esc(x.name)} (${x.x}|${x.y})</option>`).join('')}</select>
  <span class="dim">${esc(me.username)}</span></div>
  <div class="resbar">${RES.map(r => `<div class="res" id="r_${r}"><span>${RICON[r]}</span><b>0</b><small>0/h</small></div>`).join('')}</div></header>`;
}
function nav() {
  const T = [['village', '🏘️', 'Village'], ['troops', '⚔️', 'Troops'], ['hero', '🦸', 'Hero'], ['map', '🗺️', 'Map'], ['reports', '📜', 'Reports'], ['alliance', '🛡️', 'Alliance'], ['chat', '💬', 'Chat']];
  return '<nav>' + T.map(([k, i, l]) => `<button data-act="tab" data-k="${k}" class="${tab === k ? 'on' : ''}"><span>${i}</span>${l}${k === 'reports' && S.unread > 0 ? `<i class="badge">${S.unread}</i>` : ''}</button>`).join('') + '</nav>';
}
function vVillage() {
  const b = S.buildings, n = S.next; let h = '<div class="grid">';
  for (const k in BINFO) {
    const [ic, nm, ds] = BINFO[k], nx = n[k], queued = nx.next - 1 > b[k];
    h += `<div class="card"><div class="row"><span class="big">${ic}</span><b>${nm}</b><span class="lvl">Lv ${b[k]}${queued ? ' → ' + (nx.next - 1) : ''}</span></div>
      <div class="dim">${ds}</div>${nx.maxed ? '<div class="dim">Max level</div>' :
      `<div class="cost">${costStr(nx.cost)} · ⏱ ${fmt(nx.secs)}</div><button data-act="up" data-k="${k}">Upgrade to ${nx.next}</button>`}</div>`;
  }
  h += '</div><h3>🔨 Construction</h3>';
  h += S.build_queue.length ? S.build_queue.map(q => `<div class="card row"><b>${BINFO[q.kind][1]} → Lv ${q.to_level}</b><span class="lvl" data-cd="${q.finish_time}"></span></div>`).join('') : '<div class="dim">Nothing is being built.</div>';
  h += `<p class="dim">Crop upkeep: ${num(S.upkeep)}/h · Server speed ×${CFG.speed}</p>`;
  return h;
}
function vTroops() {
  let h = '<h3>🏠 At home</h3><div class="card">' + fmtUnits(S.troops) + '</div><h3>🏋️ Train</h3>';
  h += S.units.map(u => {
    const ok = (S.buildings[u.req_building] || 0) >= u.req_level;
    return `<div class="card"><div class="row"><span class="big">${UICON[u.code] || ''}</span><b>${esc(u.name)}</b><span class="dim lvl">${esc(u.descr)}</span></div>
    <div class="dim">⚔️${u.attack} · 🛡️inf ${u.idef} · 🐎def ${u.cdef} · 👣${u.speed} tiles/h · 🎒${u.carry} · 🌾upkeep ${u.upkeep}</div>
    <div class="cost">${costStr(u)} each · ⏱ ${fmt(u.secs / (1 + 0.1 * (S.buildings.barracks || 0)) / CFG.speed)}</div>
    ${ok ? `<div class="row"><input id="q_${u.code}" type="number" min="1" value="${u.code === 'settler' ? 3 : 5}" style="width:80px"><button data-act="train" data-k="${u.code}">Train</button></div>`
      : `<div class="dim">🔒 Needs ${BINFO[u.req_building][1]} level ${u.req_level}</div>`}</div>`;
  }).join('');
  h += '<h3>⏳ Training queue</h3>' + (S.train_queue.length ? S.train_queue.map(q => `<div class="card row"><b>${num(q.qty)}× ${esc(uname(q.unit))}</b><span class="lvl" data-cd="${q.finish_time}"></span></div>`).join('') : '<div class="dim">Idle.</div>');
  return h;
}
function vHero() {
  const h = S.hero; if (!h) return '<div class="card">No hero.</div>';
  const where = h.at_home ? '🏠 at home' : '🚶 out on a mission';
  return `<div class="card"><div class="row"><span class="big">🦸</span><b>${esc(h.name)}</b><span class="lvl">Level ${h.level}</span></div>
  <div class="dim">${where} · ⚔️ ${num(h.att)} attack · 🛡️ ${num(h.def)} defense</div>
  <p class="dim" style="margin-bottom:2px">❤️ Health ${Math.round(h.health)}/100 (heals 3/h; needs 20 to march)</p><div class="bar"><i style="width:${h.health}%"></i></div>
  <p class="dim" style="margin-bottom:2px">✨ XP ${h.xp}/${h.next_xp}</p><div class="bar xp"><i style="width:${Math.min(100, h.xp / h.next_xp * 100)}%"></i></div>
  <p>Points: ⚔️ ${h.att_pts} · 🛡️ ${h.def_pts} · <b>${h.free_pts} free</b></p>
  ${h.free_pts > 0 ? '<div class="row"><button data-act="pts" data-a="1" data-d="0">+1 Attack</button><button data-act="pts" data-a="0" data-d="1">+1 Defense</button></div>' : ''}</div>
  <h3>🎒 Items</h3>${h.items.length ? h.items.map(i => `<div class="card row"><b>${esc(i.name)}</b><span class="dim">${i.att_bonus ? '⚔️+' + i.att_bonus : ''} ${i.def_bonus ? '🛡️+' + i.def_bonus : ''} (${i.slot})</span>
    <button class="${i.equipped ? '' : 'alt'} lvl" data-act="equip" data-id="${i.id}">${i.equipped ? 'Equipped' : 'Equip'}</button></div>`).join('') : '<div class="dim">Raid oases with your hero to find items.</div>'}`;
}
function vReports() {
  if (!REPORTS.length) return '<div class="dim">No reports yet.</div>';
  return '<div class="row" style="margin-bottom:8px"><button class="alt" data-act="readall">Mark all read</button></div>' + REPORTS.map(r => `<div class="card rep ${r.read ? '' : 'unread'}" data-act="rep" data-id="${r.id}">
    <b class="${r.body.result === 'win' ? 'win' : r.body.result === 'loss' ? 'loss' : ''}">${esc(r.title)}</b><div class="dim">${new Date(r.created_at).toLocaleString()}</div>
    <div id="rb_${r.id}" style="display:none">${reportBody(r)}</div></div>`).join('');
}
function reportBody(r) {
  const b = r.body;
  if (r.kind === 'battle') return `<p><b>Attacker</b> (${esc(b.attacker.village)})<br>${fmtUnits(b.attacker.units)}<br><span class="dim">Lost:</span> ${fmtUnits(b.attacker.lost)}</p>
    <p><b>Defender</b> (${esc(b.defender.name)})<br>${fmtUnits(b.defender.units)}<br><span class="dim">Lost:</span> ${fmtUnits(b.defender.lost)}</p>
    <p>💰 Loot: ${fmtRes(b.loot || b.loot_stolen)}</p>${b.xp ? `<p>✨ Hero XP +${b.xp}</p>` : ''}${b.hero_fell ? '<p class="loss">🦸 Your hero was knocked out!</p>' : ''}`;
  if (r.kind === 'scout') return b.result === 'success' ? `<p>Troops: ${fmtUnits(b.troops)}</p><p>Resources: ${fmtRes(b.resources)}</p><pre class="small">${esc(JSON.stringify(b.buildings))}</pre>` : `<p>${esc(JSON.stringify(b))}</p>`;
  if (r.kind === 'trade') return `<p>${esc(b.from)} → ${esc(b.to)}</p>${fmtRes(b.cargo)}`;
  return `<pre class="small">${esc(JSON.stringify(b, null, 1))}</pre>`;
}
function vAlliance() {
  if (!ALLI) return '<div class="dim">Loading…</div>';
  if (ALLI.mine) { const a = ALLI.mine;
    return `<div class="card"><b>🛡️ ${esc(a.name)}</b> <span class="dim">led by ${esc(a.leader)}</span></div>` + a.members.map(m => `<div class="card"><b>${esc(m.username)}</b><br>${m.villages.map(v => `<span class="pill">${esc(v.name)} (${v.x}|${v.y})</span>`).join('')}</div>`).join('')
      + '<button class="bad" data-act="leave">Leave alliance</button>'; }
  return `<div class="card"><b>Create an alliance</b><div class="row"><input id="an" placeholder="Name" maxlength="24" class="grow"><button data-act="mkally">Create</button></div></div><h3>Join one</h3>` +
    (ALLI.alliances.length ? ALLI.alliances.map(a => `<div class="card row"><b>${esc(a.name)}</b><span class="dim">${a.members} members</span><button class="lvl" data-act="join" data-id="${a.id}">Join</button></div>`).join('') : '<div class="dim">No alliances yet.</div>');
}
function chatList() { const ids = Object.keys(PROFILES).filter(i => i !== me.id); return `<option value="global">🌍 Family chat</option>` + ids.map(i => `<option value="${i}" ${chatWith === i ? 'selected' : ''}>💬 ${esc(PROFILES[i])}</option>`).join(''); }
function chatHtml() {
  const L = MSGS.filter(m => chatWith === 'global' ? !m.recipient : (m.sender === me.id && m.recipient === chatWith) || (m.sender === chatWith && m.recipient === me.id));
  return L.map(m => `<div class="msg ${m.sender === me.id ? 'me' : ''}"><b>${esc(PROFILES[m.sender] || '?')}</b> <small>${new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small><br>${esc(m.body)}</div>`).join('') || '<div class="dim">No messages yet. Say hi 👋</div>';
}
function vChat() {
  return `<select id="chatTo" style="width:100%">${chatList()}</select><div class="msgs" id="msgs">${chatHtml()}</div>
  <div class="row"><input id="cin" class="grow" placeholder="Message…" maxlength="500"><button data-act="say">Send</button></div>`;
}

/* ---------- map ---------- */
const T = 34; let raf = null, mapReload = 0;
function vMap() { return `<div class="mapwrap"><canvas id="cv"></canvas></div><div id="panel"></div><p class="dim">Tap a tile. 🏠 yours · 🔵 family · 🔴 AI · 🌿 oasis. Moving icons are armies in real time.</p>`; }
function initMap() {
  const cv = $('#cv'); if (!cv) return;
  const r = MAP ? MAP.radius : 12, n = 2 * r + 1; cv.width = n * T; cv.height = n * T;
  const w = $('.mapwrap'); if (mapScroll[0] || mapScroll[1]) { w.scrollLeft = mapScroll[0]; w.scrollTop = mapScroll[1]; }
  else { w.scrollLeft = (S.village.x + r) * T - w.clientWidth / 2; w.scrollTop = (S.village.y + r) * T - w.clientHeight / 2; }
  cv.onclick = e => { const b = cv.getBoundingClientRect(), x = Math.floor((e.clientX - b.left) / (b.width / n)) - r, y = Math.floor((e.clientY - b.top) / (b.height / n)) - r; sel = { x, y }; order = null; renderPanel(); };
  renderPanel(); cancelAnimationFrame(raf); frame();
}
function tileAt(x, y) {
  if (!MAP) return {};
  return { v: MAP.villages.find(v => v.x === x && v.y === y), o: MAP.oases.find(o => o.x === x && o.y === y) };
}
function frame() {
  const cv = $('#cv'); if (!cv || tab !== 'map') return; const g = cv.getContext('2d');
  const r = MAP ? MAP.radius : 12, n = 2 * r + 1, P = (x, y) => [(x + r + .5) * T, (y + r + .5) * T];
  g.fillStyle = '#16210f'; g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = '#ffffff12'; g.lineWidth = 1; g.beginPath();
  for (let i = 0; i <= n; i++) { g.moveTo(i * T, 0); g.lineTo(i * T, n * T); g.moveTo(0, i * T); g.lineTo(n * T, i * T); } g.stroke();
  g.fillStyle = '#ffffff40'; g.font = '9px sans-serif'; g.textAlign = 'left';
  for (let i = -r; i <= r; i += 4) { g.fillText(i, (i + r) * T + 2, 9); g.fillText(i, 2, (i + r) * T + 20); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (sel) { const [px, py] = P(sel.x, sel.y); g.strokeStyle = '#e8b44c'; g.lineWidth = 2; g.strokeRect(px - T / 2 + 1, py - T / 2 + 1, T - 2, T - 2); }
  if (MAP) {
    for (const o of MAP.oases) { const [px, py] = P(o.x, o.y); g.font = '20px sans-serif'; g.fillText('🌿', px, py); }
    for (const v of MAP.villages) {
      const [px, py] = P(v.x, v.y); const mine = v.owner_id === me.id;
      g.fillStyle = mine ? '#e8b44c' : v.ai ? '#d9534f' : '#4a90d9'; g.beginPath(); g.arc(px, py, 11, 0, 7); g.fill();
      g.font = '14px sans-serif'; g.fillText(v.ai ? '🏰' : '🏠', px, py + 1);
    }
    const t = nowMs(); let ended = false;
    for (const m of MAP.movements) {
      const d0 = Date.parse(m.depart), d1 = Date.parse(m.arrive), p = Math.min(1, Math.max(0, (t - d0) / (d1 - d0)));
      if (t > d1 + 500) ended = true;
      const [ax, ay] = P(m.ox, m.oy), [bx, by] = P(m.tx, m.ty), x = ax + (bx - ax) * p, y = ay + (by - ay) * p;
      g.strokeStyle = m.mine ? '#e8b44c99' : '#d9534f99'; g.setLineDash([4, 4]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
      g.fillStyle = m.mine ? '#e8b44c' : '#d9534f'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.font = '12px sans-serif'; g.fillText(MICON[m.kind] || '•', x, y + 1);
    }
    if (ended && Date.now() - mapReload > 3000) { mapReload = Date.now(); setTimeout(() => { loadMap(); load(); }, 800); }
  }
  tick(); raf = requestAnimationFrame(frame);
}
function renderPanel() {
  const p = $('#panel'); if (!p) return;
  if (!sel) { p.innerHTML = '<div class="card dim">Select a tile on the map.</div>'; return; }
  const { v, o } = tileAt(sel.x, sel.y), dist = Math.hypot(sel.x - S.village.x, sel.y - S.village.y);
  let h = `<div class="card"><b>(${sel.x}|${sel.y})</b> <span class="dim">· ${dist.toFixed(1)} tiles away</span><br>`;
  const own = v && v.owner_id === me.id, here = sel.x === S.village.x && sel.y === S.village.y;
  if (v) h += `${v.ai ? '🏰 AI village' : '🏠 Village'} <b>${esc(v.name)}</b>${v.owner ? ' · ' + esc(v.owner) : ''}${v.alliance ? ' [' + esc(v.alliance) + ']' : ''}`;
  else if (o) h += `🌿 <b>${esc(o.name)}</b> · beast strength ${o.power}`;
  else h += 'Empty land';
  h += '</div>';
  if (own && !here) h += `<div class="row"><button data-act="goto" data-id="${v.id}">Switch to this village</button><button class="alt" data-act="ord" data-kind="trade">📦 Send resources</button></div>`;
  else if (!here) {
    const bt = []; if (v && !own) bt.push(['attack', '⚔️ Attack'], ['raid', '🏴‍☠️ Raid'], ['scout', '👁️ Scout'], ['trade', '📦 Send resources']);
    if (o) bt.push(['attack', '⚔️ Attack'], ['raid', '🏴‍☠️ Raid']);
    if (!v && !o) bt.push(['settle', '🏕️ Settle (3 settlers)']);
    h += '<div class="row">' + bt.map(([k, l]) => `<button class="${order && order.kind === k ? '' : 'alt'}" data-act="ord" data-kind="${k}">${l}</button>`).join('') + '</div>';
  } else if (here) h += '<div class="dim">This is the selected village.</div>';
  if (order && !here) h += orderForm(order.kind, dist);
  p.innerHTML = h;
}
function orderForm(k, dist) {
  let h = `<div class="card"><b>${MICON[k]} ${k[0].toUpperCase() + k.slice(1)}</b>`;
  let spd = 99;
  if (k === 'settle') { const n = S.troops.settler || 0; h += `<p>Needs exactly 3 settlers (you have ${n}).</p>`; spd = 5; }
  else if (k === 'trade') { h += RES.map(r => `<div class="unitrow">${RICON[r]}<input id="t_${r}" type="number" min="0" value="0" data-act="eta"></div>`).join('') + `<div class="dim">Marketplace carries ${(S.buildings.marketplace || 0) * 500} total.</div>`; spd = 12; }
  else {
    const codes = Object.keys(S.troops).filter(c => k === 'scout' ? c === 'scout' : c !== 'settler');
    h += codes.length ? codes.map(c => `<div class="unitrow">${UICON[c]} <span class="grow">${esc(uname(c))} (${S.troops[c]})</span><input type="number" min="0" max="${S.troops[c]}" value="0" id="u_${c}" data-act="eta"></div>`).join('') : '<p class="dim">No suitable troops at home.</p>';
    const hr = S.hero; if (k !== 'scout' && hr && hr.at_home && hr.home_village === vid && hr.health >= 20) h += `<label class="unitrow"><input type="checkbox" id="u_hero" style="width:auto" data-act="eta"> 🦸 Bring hero (slow: 7 tiles/h)</label>`;
  }
  h += `<div class="dim" id="eta" data-dist="${dist}" data-spd="${spd}">Travel time depends on slowest unit.</div><button data-act="send" style="margin-top:8px">Send</button></div>`;
  return h;
}
function updateEta() {
  const e = $('#eta'); if (!e || !order) return; const dist = +e.dataset.dist; let spd = +e.dataset.spd;
  if (!['settle', 'trade'].includes(order.kind)) {
    spd = 99; for (const u of S.units) { const i = $('#u_' + u.code); if (i && +i.value > 0) spd = Math.min(spd, u.speed); }
    const hb = $('#u_hero'); if (hb && hb.checked) spd = Math.min(spd, 7);
  }
  e.textContent = spd < 99 ? `⏱ One way: ${fmt(dist / spd * 3600 / CFG.speed)}` : 'Select units to see travel time.';
}
async function sendOrder() {
  const k = order.kind; let units = {}, cargo = {}, hero = false;
  if (k === 'settle') units = { settler: 3 };
  else if (k === 'trade') RES.forEach(r => cargo[r] = Math.max(0, +($('#t_' + r).value) || 0));
  else { S.units.forEach(u => { const i = $('#u_' + u.code); if (i && +i.value > 0) units[u.code] = Math.floor(+i.value); }); hero = !!($('#u_hero') && $('#u_hero').checked); }
  const ok = await rpc('send_movement', { p_village: vid, p_kind: k, p_units: units, p_tx: sel.x, p_ty: sel.y, p_hero: hero, p_cargo: cargo });
  if (ok) { toast('Sent! Watch them walk on the map 🚶'); order = null; await load(true); await loadMap(); }
}

/* ---------- ticking (resources & countdowns) ---------- */
function tick() {
  if (!S) return; const v = S.village, hrs = Math.max(0, (nowMs() - Date.parse(v.last_updated)) / 3.6e6);
  for (const r of RES) {
    const el = $('#r_' + r); if (!el) continue;
    const cap = r === 'crop' ? v.granary_capacity : v.warehouse_capacity, rate = S.rates[r];
    const val = Math.max(0, Math.min(cap, Math.max(v[r], v[r] + rate * hrs)));
    el.querySelector('b').textContent = num(val); el.querySelector('small').textContent = (rate >= 0 ? '+' : '') + num(rate) + '/h · cap ' + num(cap);
    el.classList.toggle('full', val >= cap - 1); el.classList.toggle('neg', rate < 0);
  }
  let due = false;
  document.querySelectorAll('[data-cd]').forEach(el => { const s = (Date.parse(el.dataset.cd) - nowMs()) / 1000; el.textContent = s > 0 ? fmt(s) : 'done…'; if (s <= 0) due = true; });
  if (due && !reloadTimer) reloadTimer = setTimeout(() => { reloadTimer = null; load(); }, 1500);
}
setInterval(() => { if (tab !== 'map') tick(); }, 1000);
setInterval(() => { if (S) { load(); if (tab === 'map') loadMap(); } }, 20000);

/* ---------- events ---------- */
document.addEventListener('change', e => {
  if (e.target.id === 'vsel') { vid = +e.target.value; sel = null; order = null; load(true); }
  if (e.target.id === 'chatTo') { chatWith = e.target.value; const b = $('#msgs'); b.innerHTML = chatHtml(); b.scrollTop = b.scrollHeight; }
  if (e.target.dataset && e.target.dataset.act === 'eta') updateEta();
});
document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.act === 'eta') updateEta(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'cin') say(); if (e.key === 'Enter' && e.target.id === 'pw') doAuth('login'); });
async function say() {
  const i = $('#cin'); const body = i.value.trim(); if (!body) return;
  const { error } = await sb.from('messages').insert({ sender: me.id, recipient: chatWith === 'global' ? null : chatWith, body });
  if (error) toast(error.message); else i.value = '';
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t || t.tagName === 'INPUT') return;
  const a = t.dataset.act, d = t.dataset;
  if (a === 'login' || a === 'signup') return doAuth(a);
  if (a === 'tab') return setTab(d.k);
  if (a === 'up') { if (await rpc('upgrade_building', { p_village: vid, p_kind: d.k })) load(true); }
  if (a === 'train') { const q = parseInt($('#q_' + d.k).value, 10); if (await rpc('train_units', { p_village: vid, p_unit: d.k, p_qty: q })) { toast('Training started'); load(true); } }
  if (a === 'pts') { if (await rpc('hero_assign', { p_att: +d.a, p_def: +d.d })) load(true); }
  if (a === 'equip') { if (await rpc('equip_item', { p_id: +d.id })) load(true); }
  if (a === 'goto') { vid = +d.id; sel = null; order = null; await load(true); }
  if (a === 'ord') { order = { kind: d.kind }; renderPanel(); updateEta(); }
  if (a === 'send') sendOrder();
  if (a === 'rep') { const b = $('#rb_' + d.id); b.style.display = b.style.display === 'none' ? 'block' : 'none'; const r = REPORTS.find(x => x.id == d.id);
    if (r && !r.read) { r.read = true; t.classList.remove('unread'); await rpc('mark_reports_read', { p_id: r.id }); load(); } }
  if (a === 'readall') { await rpc('mark_reports_read', {}); REPORTS.forEach(r => r.read = true); load(true); }
  if (a === 'mkally') { if (await rpc('create_alliance', { p_name: $('#an').value })) loadAlliance(); }
  if (a === 'join') { if (await rpc('join_alliance', { p_id: +d.id })) loadAlliance(); }
  if (a === 'leave') { if (confirm('Leave your alliance?') && await rpc('leave_alliance')) loadAlliance(); }
  if (a === 'say') say();
});

/* ---------- boot ---------- */
sb.auth.getSession().then(({ data }) => { if (!data.session) showAuth(); });
