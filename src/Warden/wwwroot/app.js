// Warden - panel logic
'use strict';
const TOKEN = window.WARDEN.token;
const I = window.I18N;
let LANG = (() => { try { return localStorage.getItem('warden.lang') || window.WARDEN.lang; } catch (e) { return window.WARDEN.lang; } })();
if (!['uk', 'en'].includes(LANG)) LANG = 'uk';

function t(k, p) { let s = (I[LANG] && I[LANG][k]) ?? I.uk[k] ?? k; if (p) for (const [a, b] of Object.entries(p)) s = s.split('{' + a + '}').join(b); return s; }
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, cls = '') => `<svg class="i ${cls}"><use href="#i-${n}"/></svg>`;

let status = null, pending = null, stats = null, settings = null, view = 'dash';

/* ---------------- i18n / theme ---------------- */
function applyI18n() {
  document.documentElement.lang = LANG === 'uk' ? 'uk' : 'en';
  $$('[data-i]').forEach(el => { el.textContent = t(el.dataset.i); });
  $$('[data-i-ph]').forEach(el => { el.placeholder = t(el.dataset.iPh); });
  $$('[data-i-title]').forEach(el => { el.title = t(el.dataset.iTitle); });
  $$('[data-tipk]').forEach(el => { el.dataset.tip = t(el.dataset.tipk); });
  $$('#langSeg button').forEach(b => b.classList.toggle('on', b.dataset.l === LANG));
  $('#rcText').textContent = t('rc.text');
  if (status) renderStatus(status);
  if (settings) renderSettings(); else $('#sSub').textContent = t('st.sub', { f: 'serverWarden.cfg' });
  if (stats) renderStats();
  if (view === 'backups') loadBackups();
  if (view === 'logs') loadLogList();
  if (window.lootLangChanged) window.lootLangChanged();
  if (window.pluginsLangChanged) window.pluginsLangChanged();
  if (window.expAiLangChanged) window.expAiLangChanged();
  footVer = null; renderFoot(status);
  if (window.navLangChanged) window.navLangChanged();
}
$$('#langSeg button').forEach(b => b.onclick = () => {
  LANG = b.dataset.l; try { localStorage.setItem('warden.lang', LANG); } catch (e) { }
  api('/api/lang', { lang: LANG }).catch(() => { }); applyI18n();
});
const THEMES = [
  ['ocean', 'Ocean', ['#08141c', '#152a38', '#5fd4e7']], ['ember', 'Ember', ['#0f1114', '#20242a', '#ff7a1a']],
  ['glass', 'Glass', ['#06080c', '#151a22', '#4c8dff']], ['midnight', 'Midnight', ['#0b0b12', '#1b1b2b', '#a78bfa']], ['olive', 'Olive Drab', ['#0e100c', '#1f2319', '#b9c86c']],
  ['graphite', 'Graphite', ['#09090b', '#1b1b1f', '#f4f4f5']], ['ocean-light', 'Ocean Light', ['#eef5f8', '#ffffff', '#00687a']],
  ['sand', 'Sand', ['#f3f0e9', '#ffffff', '#c2410c']],
];
let THEME = (() => { try { return localStorage.getItem('warden.theme') || 'ocean'; } catch (e) { return 'ocean'; } })();
if (THEME === 'dark') THEME = 'ocean'; if (THEME === 'light') THEME = 'ocean-light';
if (!THEMES.some(x => x[0] === THEME)) THEME = 'ocean';
function applyTheme() {
  document.documentElement.dataset.theme = THEME;
  $('#themeMenu').innerHTML = `<div class="tm-h">${t('theme')}</div>` + THEMES.map(([k, n, c]) => `<button data-th="${k}" class="${k === THEME ? 'on' : ''}"><span class="sw">${c.map(x => `<i style="background:${x}"></i>`).join('')}</span><span>${n}</span></button>`).join('');
  $$('#themeMenu [data-th]').forEach(b => b.onclick = e => { e.stopPropagation(); THEME = b.dataset.th; try { localStorage.setItem('warden.theme', THEME); } catch (x) { } applyTheme(); });
  if (stats) renderStats();
}
$('#themeBtn').onclick = e => { e.stopPropagation(); $('#mainMenu').classList.remove('on'); $('#themeMenu').classList.toggle('on'); };
document.addEventListener('click', e => { if (!e.target.closest('#themeMenu')) $('#themeMenu').classList.remove('on'); });

/* ---------------- api + reconnect ---------------- */
let fails = 0, online = true, quitting = false;
async function api(path, body) {
  const opt = { headers: { 'X-Warden-Token': TOKEN } };
  if (body !== undefined) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 12000); opt.signal = ctl.signal;
    r = await fetch(path, opt); clearTimeout(tm);
  } catch (e) { fails++; if (fails >= 2) setOnline(false); throw new Error(t('rc.text')); }
  fails = 0; setOnline(true);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { toast(t('err.sessionExpired')); setTimeout(() => location.reload(), 600); throw new Error(t('err.sessionExpired')); }
  if (!r.ok) { const k = data.errorKey ? 'err.' + data.errorKey : null, tr = k ? t(k) : null; throw new Error(tr && tr !== k ? tr : (data.error || ('HTTP ' + r.status))); }
  return data;
}
function msgOf(r) { return r && r.msgKey ? t('msg.' + r.msgKey, r.msgKey === 'logsCleaned' ? { n: r.removed, s: fmtBytes(r.bytes), k: r.skipped } : null) : 'OK'; }
function setOnline(v) {
  if (quitting || v === online) return; online = v;
  $('#reconnect').classList.toggle('on', !v);
  if (v) { toast(t('rc.ok'), 'ok'); pollStatus(); if (view === 'settings' && !settings) loadSettings(); }
}
async function reconnect() {
  if (quitting) return;
  $('#rcText').textContent = t('rc.text');
  try {
    const r = await fetch('/api/ping', { cache: 'no-store' });
    if (r.ok) {
      const s = await fetch('/api/status', { headers: { 'X-Warden-Token': TOKEN } });
      if (s.status === 401) { location.reload(); return; }   // a new backend: reload to get its token
      fails = 0; setOnline(true); return;
    }
  } catch (e) { }
  $('#rcText').textContent = t('rc.dead');
}
$('#rcBtn').onclick = reconnect;
setInterval(() => { if (!online) reconnect(); }, 4000);

/* ---------------- toasts & modal ---------------- */
function toast(msg, kind = '') { const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = msg; $('#toasts').appendChild(el); setTimeout(() => el.remove(), kind === 'err' ? 7000 : 3800); }
let modalTimer = null;
function modal({ title, body, yes, no, danger, wide, onOpen }) {
  return new Promise(res => {
    $('#mTitle').textContent = title; $('#mBody').innerHTML = body;
    $('#modalBox').className = 'modal' + (wide ? ' wide' : '');
    const y = $('#mYes'), n = $('#mNo');
    y.disabled = false;
    y.style.display = yes ? '' : 'none'; y.textContent = yes || ''; y.className = 'btn ' + (danger ? 'danger' : 'filled');
    n.textContent = no || t('b.cancel');
    const m = $('#modal'); m.classList.add('on');
    const done = v => { m.classList.remove('on'); y.onclick = n.onclick = m.onclick = null; if (modalTimer) { clearInterval(modalTimer); modalTimer = null; } res(v); };
    y.onclick = () => done(true); n.onclick = () => done(false);
    m.onclick = e => { if (e.target === m) done(false); };
    if (onOpen) onOpen();
  });
}
const confirmBox = (title, body, yes, danger) => modal({ title, body, yes: yes || t('b.yes'), danger });

/* ---------------- format helpers ---------------- */
const fmtBytes = b => b == null ? '—' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB';
function fmtDur(s) { if (s == null) return '—'; s = Math.floor(s); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (d ? d + (LANG === 'uk' ? 'д ' : 'd ') : '') + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); }
const loc = () => LANG === 'uk' ? 'uk-UA' : 'en-GB';
const fmtDate = iso => { if (!iso) return '—'; const d = new Date(iso); if (isNaN(d)) return '—'; return d.toLocaleDateString(loc(), { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }); };
const fmtTime = ms => new Date(ms).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/* ---------------- navigation & menu ---------------- */
function show(v) {
  if (view !== v) { const m = document.querySelector('main'); if (m) m.scrollTop = 0; }
  view = v;
  $$('#nav button[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'v-' + v));
  try { localStorage.setItem('warden.view', v); } catch (e) { }
  if (v === 'stats' || v === 'dash') loadStats();
  if (v === 'logs') loadLogList();
  if (v === 'backups') loadBackups();
  if (v === 'settings' && !settings) loadSettings();
  if (v === 'mods') loadMods();
  if (window.onShowView) window.onShowView(v);
}
$$('#nav button[data-view]').forEach(b => b.onclick = () => show(b.dataset.view));
$('#menuBtn').onclick = e => { e.stopPropagation(); $('#mainMenu').classList.toggle('on'); };
document.addEventListener('click', () => $('#mainMenu').classList.remove('on'));
$('#mOpenFolder').onclick = () => act('open-folder');
$('#mQuit').onclick = async () => {
  if (!await confirmBox(t('q.quit'), t('q.quitD'), t('menu.quit'), true)) return;
  quitting = true;
  try { await api('/api/quit', {}); } catch (e) { }
  online = false; $('#reconnect').classList.remove('on');
  $('#quitScreen').classList.add('on');
  // a browser only lets a page close a tab it opened itself; otherwise say so
  $('#qsClose').onclick = () => { window.close(); setTimeout(() => { $('#qsHint').style.display = ''; }, 300); };
  // when Warden is started again this window comes back to life (Warden brings an open panel to the front instead of opening another)
  setInterval(async () => { try { const r = await fetch('/api/ping', { cache: 'no-store' }); if (r.ok) location.reload(); } catch (e) { } }, 3000);
};

/* ---------------- status ---------------- */
function stateOf(s) {
  if (!s) return { k: 'off', t: '—', i: 'stop' };
  if (pending && Date.now() < pending.until) {
    if (pending.kind === 'stop') return { k: 'warn', t: t('st.stopping'), i: 'spin' };
    if (pending.kind === 'restart') return { k: 'warn', t: t('st.restarting'), i: 'spin' };
    if (pending.kind === 'start' && !s.server) return { k: 'warn', t: t('st.starting'), i: 'spin' };
  }
  if (s.server) return { k: 'ok', t: t('st.running'), i: 'play' };
  if (s.crashLoop) return { k: 'err', t: t('st.crashLoop'), i: 'alert' };
  if (s.supervisor) return { k: 'warn', t: t(s.supervisor.state === 'stopping' ? 'st.stopping' : s.supervisor.state === 'restarting' ? 'st.restarting' : 'st.starting'), i: 'spin' };
  if (s.service && s.service.status === 'Running') return { k: 'warn', t: t('st.service'), i: 'spin' };
  return { k: 'off', t: t('st.stopped'), i: 'stop' };
}
function renderStatus(s) {
  status = s;
  if (pending) {
    if (pending.kind === 'start' && s.server) pending = null;
    else if (pending.kind === 'restart' && s.server && s.server.pid !== pending.pid) pending = null;
    else if (pending.kind === 'stop' && !s.server && !s.supervisor) pending = null;
    if (pending && Date.now() > pending.until) pending = null;
  }
  const st = stateOf(s);
  const chip = $('#hState'); chip.className = 'chip ' + st.k; chip.lastElementChild.textContent = st.t;
  $('#hHost').textContent = s.hostname || '';
  $('#hDev').style.display = s.mode === 'dev' ? '' : 'none';
  renderFoot(s);
  document.title = (s.server ? '● ' : '') + 'Warden';

  $('#heroCard').className = 'card st-' + st.k;
  $('#dState').textContent = st.t;
  const si = $('#dStateIcon'); si.innerHTML = `<use href="#i-${st.i}"/>`; si.classList.toggle('spin', st.i === 'spin');
  $('#dStateSub').textContent = s.server ? '' : (s.serverExeFound === false && s.serverDir ? t('noExe', { d: s.serverDir }) : s.crashLoop ? t('st.crashLoopD') : '');

  const busy = !!pending;
  $('#bStart').disabled = !!(s.server || s.supervisor) || busy || !!s.setupNeeded;
  $('#bRestart').disabled = !s.server || busy;
  $('#bStop').disabled = !(s.server || s.supervisor) || (pending && pending.kind === 'stop');
  $('#bKill').disabled = !s.server;

  $('#sayBtn').disabled = !s.server || s.mode === 'dev';
  $('#sayText').title = s.mode === 'dev' ? t('err.rconDev') : '';
  if (window.onStatusSetup) window.onStatusSetup(s);
  if (window.onStatusNav) window.onStatusNav(s);

  const dev = s.mode === 'dev';
  const modeMismatch = !!(s.server && s.runningMode && s.runningMode !== s.mode);
  $('#devSwitch').checked = dev;
  $('#modeTitle').textContent = t(dev ? 'mode.devT' : 'mode.normT');
  $('#modeDesc').textContent = t(dev ? 'mode.devD' : 'mode.normD');
  $('#modeRestart').style.display = modeMismatch ? '' : 'none';
  if ($('#devModeRestart')) $('#devModeRestart').style.display = modeMismatch ? '' : 'none';
  if ($('#clientDevTag')) $('#clientDevTag').style.display = (!dev || (s.server && s.runningMode && s.runningMode !== 'dev')) ? '' : 'none';

  renderVersions(s.versions);

  const pl = s.players || [], max = s.maxPlayers || '—';
  if (window.onStatusDash) window.onStatusDash(s);
  $('#tCpu').innerHTML = s.server && s.server.cpu != null ? `${s.server.cpu.toFixed(1)}<small>%</small>` : '—';
  $('#tRam').innerHTML = !s.server ? '—' : s.server.ramMB >= 1024 ? `${(s.server.ramMB / 1024).toFixed(2)}<small>GB</small>` : `${s.server.ramMB}<small>MB</small>`;
  $('#tPl').innerHTML = s.server ? `${pl.length}<small>/ ${max}</small>` : '—';
  renderJobs(s.jobs || []);
  $('#bkWarn').style.display = s.server ? '' : 'none';
  handleWardenUpdate(s.wardenUpdate);
}
/* ---------------- warden self-update ---------------- */
let wuWasBusy = false, wuUpdating = false, wuOldPid = null;
function showUpdateOverlay(ver) {
  quitting = true;
  online = false;
  $('#reconnect').classList.remove('on');
  $('#usTitle').textContent = t('upd.wScreenT', { v: ver || '' });
  $('#usText').textContent = t('upd.wScreenD');
  $('#updateScreen').classList.add('on');
  let seenDown = false;
  const iv = setInterval(async () => {
    try {
      const r = await fetch('/api/ping', { cache: 'no-store' });
      if (!r.ok) { seenDown = true; return; }
      const d = await r.json().catch(() => ({}));
      if (seenDown || (wuOldPid != null && d.pid != null && d.pid !== wuOldPid)) {
        clearInterval(iv);
        location.reload();
      }
    } catch (e) { seenDown = true; }
  }, 1500);
}
function handleWardenUpdate(wu) {
  if (!wu) return;
  if (wu.phase === 'restarting' && !wuUpdating) {
    wuUpdating = true;
    showUpdateOverlay(wu.latest ? wu.latest.version : '');
  } else if (wu.phase === 'error' && wuWasBusy) {
    toast(wu.error || t('err.wuFailed'), 'err');
  }
  wuWasBusy = !!wu.busy;
}
window.checkWardenUpdate = async () => {
  try { const r = await api('/api/warden/check', {}); toast(msgOf(r), r.update && r.update.available ? 'ok' : ''); pollStatus(); }
  catch (e) { toast(e.message, 'err'); }
};
window.startWardenUpdate = async () => {
  const wu = status && status.wardenUpdate;
  if (!wu || !wu.latest) return;
  const v = wu.latest.version;
  if (!await confirmBox(t('upd.wConfirmT', { v }), t('upd.wConfirmD', { v }), t('upd.wBtn', { v }))) return;
  try {
    const p = await fetch('/api/ping', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
    if (p && p.pid != null) wuOldPid = p.pid;
    const r = await api('/api/warden/update', {});
    toast(msgOf(r), 'ok');
    pollStatus();
  } catch (e) { toast(e.message, 'err'); }
};
// author links (shown under the version in the left panel)
const LINKS = { discord: 'https://discord.gg/VYKxFh5Z5v', github: 'https://github.com/rndmdev/warden' };
let footVer = null;
function renderFoot(s) {
  const v = s && s.app ? s.app.version : (footVer ? footVer.split('|')[0] : '');
  const wu = s && s.wardenUpdate && s.wardenUpdate.available && s.wardenUpdate.latest ? s.wardenUpdate.latest.version : '';
  const key = v + '|' + wu;
  if (s && key === footVer && $('#navFoot').innerHTML) return; footVer = key;
  const pill = wu ? `<button type="button" class="upd-pill" id="navUpdPill" title="${esc(t('att.warden', { v: wu }))}">→ v${esc(wu)}</button>` : '';
  $('#navFoot').innerHTML = `<div class="fr"><span class="ft">Warden ${esc(v)}</span>${pill}<button class="coll" id="navColl" title="${esc(t('nav.collapse'))}"><svg class="i" style="width:16px;height:16px"><use href="#i-chevl"/></svg></button></div>
    <div class="links">`
    + (LINKS.discord ? `<a href="${LINKS.discord}" target="_blank" rel="noopener" title="Discord"><svg><use href="#b-discord"/></svg></a>` : '')
    + (LINKS.github ? `<a href="${LINKS.github}" target="_blank" rel="noopener" title="GitHub"><svg><use href="#b-github"/></svg></a>` : '') + '</div>';
  const pb = $('#navUpdPill'); if (pb) pb.onclick = () => show('updates');
  if (window.onFootRendered) window.onFootRendered();
}
function renderVersions(v) {
  if (!v || !$('#verBox')) { if ($('#verBox')) $('#verBox').innerHTML = ''; if (!v) return; }
  const sv = v.server || {}, cl = v.client, lt = v.latest;
  let h = `<b>${t('v.server')}</b><span>${esc(sv.version || '—')}</span><b>${t('v.build')}</b><span>${esc(sv.build || '—')}</span><b>${t('v.updated')}</b><span>${fmtDate(sv.updated)}</span>`;
  if (cl) h += `<b>${t('v.client')}</b><span>${esc(cl.version || '—')}${cl.build ? ' · ' + esc(cl.build) : ''}</span>`;
  if (lt) h += `<b>${t('v.latest')}</b><span>${esc(lt.build)} <span class="dim">· ${t('v.checked')} ${fmtDate(lt.checked)}</span></span>`;
  if ($('#verBox')) $('#verBox').innerHTML = h;
  let n = '', cls = 'note mt';
  const short = x => String(x || '').split('.').slice(0, 3).join('.');
  if (lt && String(lt.build) !== String(sv.build)) { n = ic('cloud') + `<span>${t('v.updateAvail')}</span>`; }
  else if (cl && cl.version && sv.version && short(cl.version) !== short(sv.version)) { n = ic('alert') + `<span>${t('v.mismatch')}</span>`; cls = 'note err mt'; }
  else if (lt) { n = ic('ok') + `<span>${t('v.upToDate')}</span>`; cls = 'note info mt'; }
  const note = $('#verNote'); if (note) { note.className = cls; note.innerHTML = n; note.style.display = n ? '' : 'none'; }
  const uv = $('#updVer'), un = $('#updVerNote');
  if (uv) { uv.innerHTML = h; un.className = cls; un.innerHTML = n; un.style.display = n ? '' : 'none'; }
}

/* ---------------- jobs ---------------- */
const lastJobs = {}, askedJobs = {};
function jobIcon(j) {
  if (j.state === 'running') return `<span class="ji ${j.input ? 'warn' : 'run'}">${ic(j.input ? 'alert' : 'spin', j.input ? '' : 'spin')}</span>`;
  if (j.state === 'failed' || j.errors > 0) return `<span class="ji err">${ic('alert')}${j.errors ? `<span class="cnt">${j.errors}</span>` : ''}</span>`;
  if (j.warnings > 0) return `<span class="ji warn">${ic('alert')}<span class="cnt">${j.warnings}</span></span>`;
  return `<span class="ji ok">${ic('ok')}</span>`;
}
function jobTip(j) {
  return j.state === 'running' ? (j.input ? t('job.in.' + j.input) : t('jobs.running')) : j.state === 'failed' ? t('jobs.failed', { c: j.exitCode }) :
    j.errors ? t('jobs.errors', { n: j.errors }) : j.warnings ? t('jobs.warnings', { n: j.warnings }) : t('jobs.ok');
}
function renderJobs(jobs) {
  for (const j of jobs) {
    const prev = lastJobs[j.id];
    if (prev === 'running' && j.state !== 'running') {
      toast(`${t('job.' + j.key)}: ${jobTip(j)}`, (j.state === 'failed' || j.errors) ? 'err' : 'ok');
      if (view === 'backups') loadBackups();
      if (['checkUpdate', 'updateServer', 'install'].includes(j.key)) setTimeout(pollStatus, 300);
      if (['checkModUpdates', 'updateMods'].includes(j.key)) { setTimeout(pollStatus, 300); loadMods(); }
    }
    if (j.input && !askedJobs[j.id]) { askedJobs[j.id] = 1; if (!$('#jobPre')) openJob(j.id); }
    lastJobs[j.id] = j.state;
  }
  $('#dJobs').innerHTML = jobs.length
    ? jobs.slice(0, 6).map(j => `<button class="job" data-job="${esc(j.id)}" title="${esc(jobTip(j))}">${jobIcon(j)}<span class="jt">${esc(t('job.' + j.key))}</span><span class="jd">${fmtDate(j.started)}</span>${ic('chev')}</button>`).join('')
    : `<div class="empty">${t('jobs.none')}</div>`;
  $$('#dJobs .job').forEach(b => b.onclick = () => openJob(b.dataset.job));
}
function openJob(id) {
  const load = async () => {
    try {
      const r = await api('/api/jobs/log?id=' + encodeURIComponent(id));
      const pre = $('#jobPre'); if (!pre) return;
      const atB = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
      pre.innerHTML = colorLog(r.text || '—');
      if (atB) pre.scrollTop = pre.scrollHeight;
      $('#mTitle').textContent = `${t('job.' + r.key)} · ${fmtDate(r.started)}`;
      const box = $('#jobIn');
      if (box) {
        const want = r.state === 'running' && r.input;
        if (want && box.style.display === 'none') { $('#jobInLabel').textContent = t('job.in.' + r.input); box.style.display = ''; $('#jobInText').value = ''; $('#jobInText').focus(); }
        if (!want) box.style.display = 'none';
      }
      const cb = $('#jobCancel'); if (cb) cb.style.display = r.state === 'running' ? '' : 'none';
      if (r.state !== 'running' && modalTimer) { clearInterval(modalTimer); modalTimer = null; }
    } catch (e) { }
  };
  const send = async () => {
    const v = $('#jobInText').value.trim(); if (!v) return;
    try { await api('/api/jobs/input', { id, text: v }); $('#jobIn').style.display = 'none'; load(); } catch (e) { toast(e.message, 'err'); }
  };
  const body = `<pre class="logtext" id="jobPre"></pre>
    <div class="row nw" id="jobIn" style="display:none;gap:8px;align-items:center">
      <span id="jobInLabel" style="white-space:nowrap"></span>
      <input type="password" id="jobInText" style="flex:1" autocomplete="one-time-code" spellcheck="false">
      <button class="btn filled" id="jobInSend">${t('b.send')}</button>
    </div>
    <div class="row" style="justify-content:flex-end;min-height:0"><button class="btn text sm" id="jobCancel" style="display:none;color:var(--err)">${t('b.cancelJob')}</button></div>`;
  modal({
    title: t('job.title'), body, no: t('b.close'), wide: true, onOpen: () => {
      $('#jobInSend').onclick = send;
      $('#jobInText').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
      $('#jobCancel').onclick = async () => { try { await api('/api/jobs/cancel', { id }); load(); } catch (e) { toast(e.message, 'err'); } };
      load(); modalTimer = setInterval(load, 1500);
    }
  });
}
async function pollStatus() { try { renderStatus(await api('/api/status')); } catch (e) { } }

/* ---------------- actions ---------------- */
async function act(name) { try { const r = await api('/api/action', { name }); toast(msgOf(r), 'ok'); pollStatus(); return true; } catch (e) { toast(e.message, 'err'); return false; } }
$('#bStart').onclick = async () => { pending = { kind: 'start', until: Date.now() + 90000 }; renderStatus(status); if (!await act('start')) { pending = null; renderStatus(status); } };
async function doRestart() { pending = { kind: 'restart', pid: status && status.server && status.server.pid, until: Date.now() + 180000 }; renderStatus(status); if (!await act('restart')) { pending = null; renderStatus(status); } }
$('#bRestart').onclick = async () => { if (!await confirmBox(t('q.restart'), t('q.restartD'), t('b.restart'))) return; doRestart(); };
$('#modeRestartBtn').onclick = async () => { if (!await confirmBox(t('q.restart'), t('q.restartD'), t('b.restart'))) return; doRestart(); };
if ($('#devModeRestartBtn')) $('#devModeRestartBtn').onclick = async () => { if (!await confirmBox(t('q.restart'), t('q.restartD'), t('b.restart'))) return; doRestart(); };
async function launchClient() {
  if (status && status.mode !== 'dev') {
    const running = !!status.server;
    if (!await confirmBox(t('dev.clientNeedDevT'), t(running ? 'dev.clientNeedDevRunningD' : 'dev.clientNeedDevStoppedD'), t(running ? 'dev.switchDevRestart' : 'dev.switchDev'))) return;
    try {
      await api('/api/mode', { mode: 'dev' });
      if (running) { doRestart(); }
      else { toast(t('msg.modeSet'), 'ok'); pollStatus(); }
    } catch (err) { toast(err.message, 'err'); }
    return;
  }
  if (status && status.server && status.runningMode && status.runningMode !== 'dev') {
    if (await confirmBox(t('dev.clientRestartDevT'), t('dev.clientRestartDevD'), t('b.restart'))) doRestart();
    return;
  }
  act('client');
}
$('#bStop').onclick = async () => { if (!await confirmBox(t('q.stop'), t('q.stopD'), t('b.stop'), true)) return; pending = { kind: 'stop', until: Date.now() + 120000 }; renderStatus(status); if (!await act('stop')) { pending = null; renderStatus(status); } };
$('#bKill').onclick = async () => { if (!await confirmBox(t('q.kill'), t('q.killD'), t('b.kill'), true)) return; act('kill'); };
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.confirm && !await confirmBox(b.textContent.trim(), t(b.dataset.confirm), t('b.run'))) return;
  if (b.dataset.act === 'client') { launchClient(); return; }
  act(b.dataset.act);
});
$('#devSwitch').onchange = async e => {
  const m = e.target.checked ? 'dev' : 'normal';
  try { const r = await api('/api/mode', { mode: m }); toast(msgOf(r), 'ok'); pollStatus(); }
  catch (err) { toast(err.message, 'err'); e.target.checked = !e.target.checked; }
};

/* ---------------- charts / stats ---------------- */
let range = (() => { try { return localStorage.getItem('warden.range') || '1h'; } catch (e) { return '1h'; } })();
$$('#rangeSeg button').forEach(b => b.onclick = () => { range = b.dataset.r; try { localStorage.setItem('warden.range', range); } catch (e) { } loadStats(); });
function spark(el, vals, color) {
  const w = el.clientWidth || 200, h = el.clientHeight || 40; el.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const v = vals.filter(x => x != null); if (v.length < 2) { el.innerHTML = ''; return; }
  const max = Math.max(...v) * 1.15 || 1;
  const pts = vals.map((x, i) => x == null ? null : [i / (vals.length - 1) * w, h - 2 - (x / max) * (h - 4)]).filter(Boolean);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  el.innerHTML = `<path d="${d} L${pts[pts.length - 1][0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z" fill="${color}" opacity=".16"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
}
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }
function fmtAxis(v) { return v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : (Math.round(v * 10) / 10).toString(); }
function chart(el, ser, key, color, minMax) {
  const w = el.clientWidth || 400, h = el.clientHeight || 200, pl = 42, pr = 10, pt = 8, pb = 22;
  el.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const pts = ser.points || [], t0 = ser.from, t1 = ser.to;
  const vals = pts.map(s => s[key]).filter(v => v != null);
  const max = niceMax(Math.max(...vals, minMax || 1));
  const X = tt => pl + (tt - t0) / (t1 - t0) * (w - pl - pr), Y = v => pt + (1 - v / max) * (h - pt - pb);
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = max * i / 4, y = Y(v); g += `<line class="gl" x1="${pl}" x2="${w - pr}" y1="${y}" y2="${y}"/><text x="${pl - 6}" y="${y + 4}" text-anchor="end">${fmtAxis(v)}</text>`; }
  for (let i = 0; i <= 4; i++) { const tt = t0 + (t1 - t0) * i / 4; g += `<text x="${X(tt)}" y="${h - 5}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${fmtTime(tt)}</text>`; }
  const gap = (t1 - t0) / 360 * 3 + 15000;
  const segs = []; let cur = [], prevT = null;
  for (const s of pts) { if (s[key] == null || (prevT && s.t - prevT > gap)) { if (cur.length) segs.push(cur); cur = []; } if (s[key] != null) cur.push(s); prevT = s.t; }
  if (cur.length) segs.push(cur);
  for (const sg of segs) {
    const d = sg.map((s, i) => (i ? 'L' : 'M') + X(s.t).toFixed(1) + ' ' + Y(s[key]).toFixed(1)).join(' ');
    if (sg.length > 1) g += `<path d="${d} L${X(sg[sg.length - 1].t).toFixed(1)} ${Y(0)} L${X(sg[0].t).toFixed(1)} ${Y(0)} Z" fill="${color}" opacity=".14"/>`;
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
    if (sg.length === 1) g += `<circle cx="${X(sg[0].t)}" cy="${Y(sg[0][key])}" r="2.5" fill="${color}"/>`;
  }
  if (!vals.length) g += `<text x="${(w + pl) / 2}" y="${h / 2}" text-anchor="middle" style="font-size:12px">${t('s.nodata')}</text>`;
  el.innerHTML = g;
}
async function loadStats() {
  const r = view === 'stats' ? range : '1h';
  try { stats = await api('/api/stats?range=' + r); } catch (e) { return; }
  renderStats();
}
function renderStats() {
  if (!stats) return;
  const ser = stats.series || { points: [] }, P = ser.points || [];
  const tail = P.slice(-60);
  spark($('#sCpu'), tail.map(s => s.cpu), css('--primary'));
  spark($('#sRam'), tail.map(s => s.ram), css('--tertiary'));
  spark($('#sPl'), tail.map(s => s.players), css('--ok'));
  const ev = stats.events || {};
  if (window.onStatsDash) window.onStatsDash(stats);
  if ($('#dEvents')) $('#dEvents').innerHTML = (ev.last || []).map(l => esc(l)
    .replace(/\[(ERROR)\]/, '<span style="color:var(--err)">[$1]</span>')
    .replace(/\[(WARN)\]/, '<span style="color:var(--warn)">[$1]</span>')
    .replace(/\[(OK)\]/, '<span style="color:var(--ok)">[$1]</span>')).join('\n') || '<span class="dim">—</span>';
  if (view !== 'stats') return;
  $$('#rangeSeg button').forEach(b => b.classList.toggle('on', b.dataset.r === range));
  $('#cStarts').textContent = ev.starts || 0; $('#cCrashes').textContent = ev.crashes || 0;
  $('#cRestarts').textContent = ev.restarts || 0; $('#cBackups').textContent = ev.backups || 0;
  $('#cCrashes').style.color = ev.crashes ? 'var(--err)' : '';
  chart($('#chCpu'), ser, 'cpu', css('--primary'), 10);
  chart($('#chRam'), ser, 'ram', css('--tertiary'), 1024);
  chart($('#chPl'), ser, 'players', css('--ok'), 5);
  const last = [...P].reverse().find(s => s.cpu != null || s.ram != null) || {};
  $('#nCpu').textContent = last.cpu != null ? last.cpu.toFixed(1) + '%' : '—';
  $('#nRam').textContent = last.ram != null ? Math.round(last.ram) + ' MB' : '—';
  $('#nPl').textContent = last.players != null ? last.players : '—';
  const z = stats.sizes || {};
  $('#stSizes').innerHTML = [['s.storage', z.storage], ['s.logs', z.logs], ['s.bk', z.backups], ['s.free', z.diskFree]]
    .map(([k, v]) => `<div class="it"><span>${t(k)}</span><span class="sp"></span><b class="mono">${fmtBytes(v)}</b></div>`).join('')
    + (stats.ramTotalMB ? `<div class="dim" style="font-size:12px;padding-top:8px">${t('s.sys', { g: (stats.ramTotalMB / 1024).toFixed(0), c: stats.cores })}</div>` : '');
  const pe = stats.players || [];
  $('#stPEvents').innerHTML = pe.length
    ? pe.slice().reverse().map(e => `<div class="it"><span class="dim mono" style="font-size:12px;width:64px">${esc(e.time)}</span><span class="tag ${e.kind === 'join' ? 'ok' : e.kind === 'leave' ? '' : 'err'}">${t('pe.' + e.kind)}</span><span>${esc(e.name)}</span></div>`).join('')
    : `<div class="empty">${t('pe.none')}</div>`;
}

/* ---------------- logs ---------------- */
let logFiles = [], logType = 'script', logId = null, logBytes = 262144, logRaw = '';
const LT = { console: null, rpt: 'RPT', script: 'Script', adm: 'ADM', crash: 'Crash', vpp: 'VPP', diag: null, client: null, manager: null };
const ltName = k => k === 'manager' ? t('logs.manager') : k === 'console' ? t('con.logType') : k === 'diag' ? t('logs.diag') : k === 'client' ? t('logs.client') : LT[k];
async function loadLogList() {
  try { logFiles = await api('/api/logs'); } catch (e) { return; }
  const types = Object.keys(LT).filter(k => logFiles.some(f => f.type === k));
  if (!types.includes(logType) && types.length) logType = types[0];
  $('#lChips').innerHTML = types.map(k => `<button class="fchip ${k === logType ? 'on' : ''}" data-t="${k}">${ltName(k)} <span class="dim">${logFiles.filter(f => f.type === k).length}</span></button>`).join('') || `<span class="dim">${t('logs.empty')}</span>`;
  $$('#lChips .fchip').forEach(c => c.onclick = () => { logType = c.dataset.t; logId = null; loadLogList(); });
  const fl = logFiles.filter(f => f.type === logType);
  $('#lFiles').innerHTML = fl.map(f => `<button class="file ${f.id === logId ? 'on' : ''}" data-id="${esc(f.id)}"><div class="n">${esc(f.name)}</div><div class="m"><span>${fmtDate(f.modified)}</span><span>${fmtBytes(f.size)}</span></div></button>`).join('') || `<div class="empty">${t('logs.none')}</div>`;
  $$('#lFiles .file').forEach(b => b.onclick = () => openLog(b.dataset.id, true));
  if (logId && !logFiles.some(f => f.id === logId)) logId = null;
  if (!logId && fl.length) openLog(fl[0].id, true);
  if (!fl.length) { $('#lText').innerHTML = `<span class="dim">${t('logs.pick')}</span>`; $('#lInfo').innerHTML = '<span class="dim">—</span>'; }
}
async function openLog(id, inView) {
  if (!inView && view !== 'logs') { logType = id.split(':')[0]; logId = id; show('logs'); return; }
  if (id !== logId) logBytes = 262144;
  logId = id; $$('#lFiles .file').forEach(b => b.classList.toggle('on', b.dataset.id === id));
  await refreshLog(true);
}

async function refreshLog(scroll) {
  if (!logId) return;
  let r; try { r = await api('/api/logs/tail?id=' + encodeURIComponent(logId) + '&bytes=' + logBytes); } catch (e) { return; }
  const box = $('#lText'); const atB = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  logRaw = r.text || ''; renderLog();
  $('#lInfo').innerHTML = `<span class="mono">${esc(r.name)}</span><span class="dim">${t('logs.info', { s: fmtBytes(r.size), d: fmtDate(r.modified) })}${r.truncated ? t('logs.partial', { b: fmtBytes(logBytes) }) : ''}</span>`;
  $('#lMore').disabled = !r.truncated;
  if (scroll || ($('#lFollow').checked && atB)) box.scrollTop = box.scrollHeight;
}
const reE = /error|exception|fail|cannot|can't|crash|null pointer|\(E\)/i, reW = /warn|\(W\)/i, reS = /\[OK\]|^\$ /;
function colorLine(l, qre) { let h = esc(l); if (qre) h = h.replace(qre, m => `<mark>${m}</mark>`); const c = reE.test(l) ? 'e' : reW.test(l) ? 'w' : reS.test(l) ? 's' : ''; return c ? `<span class="${c}">${h}</span>` : h; }
function colorLog(text) { return text.split(/\r?\n/).map(l => colorLine(l)).join('\n'); }
function renderLog() {
  const q = $('#lSearch').value.trim().toLowerCase(), onlyErr = $('#lErr').checked;
  let lines = logRaw.split(/\r?\n/);
  if (onlyErr) lines = lines.filter(l => reE.test(l) || reW.test(l));
  if (q) lines = lines.filter(l => l.toLowerCase().includes(q));
  const MAX = 6000, cut = lines.length > MAX; if (cut) lines = lines.slice(-MAX);
  const qre = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
  $('#lText').innerHTML = (cut ? `<span class="dim">${t('logs.cut', { n: MAX })}</span>\n` : '') + (lines.map(l => colorLine(l, qre)).join('\n') || `<span class="dim">${t('logs.nothing')}</span>`);
}
$('#lSearch').oninput = renderLog; $('#lErr').onchange = renderLog;
$('#lWrap').onchange = () => $('#lText').classList.toggle('wrap', $('#lWrap').checked);
$('#lMore').onclick = () => { logBytes = Math.min(logBytes * 4, 8388608); refreshLog(false); };
$('#cleanBtn').onclick = async () => {
  const srvFiles = logFiles.filter(f => f.type !== 'manager' && f.type !== 'client');
  const cliFiles = logFiles.filter(f => f.type === 'client');
  const sumSize = xs => fmtBytes(xs.reduce((a, f) => a + (f.size || 0), 0));
  const srvChecked = logType !== 'client' && srvFiles.length > 0;
  const cliChecked = logType === 'client' || srvFiles.length === 0;
  const targets = cliFiles.length ? `
    <div style="border-top:1px solid var(--outline-v);margin-top:10px;padding-top:10px">
      <div class="dim" style="font-size:12px;font-weight:700;margin-bottom:4px">${t('logs.cleanWhat')}</div>
      <label class="radio"><input type="checkbox" id="clServer" ${srvChecked ? 'checked' : ''}><span><b>${t('logs.cleanServer')}</b> (${srvFiles.length} · ${sumSize(srvFiles)})<small>${t('logs.cleanServerD')}</small></span></label>
      <label class="radio"><input type="checkbox" id="clClient" ${cliChecked ? 'checked' : ''}><span><b>${t('logs.cleanClient')}</b> (${cliFiles.length} · ${sumSize(cliFiles)})<small>${t('logs.cleanClientD')}</small></span></label>
    </div>` : '';
  const ok = await modal({
    title: t('logs.cleanTitle'), yes: t('b.delete'), danger: true, body: `
    <label class="radio"><input type="radio" name="cl" value="old" checked><span><b>${t('logs.cleanOld')}</b><small>${t('logs.cleanOldD')}</small></span></label>
    <label class="radio"><input type="radio" name="cl" value="all"><span><b>${t('logs.cleanAll')}</b><small>${t('logs.cleanAllD')}</small></span></label>${targets}`,
    onOpen: () => {
      if (!cliFiles.length) return;
      const sync = () => { $('#mYes').disabled = !$('#clServer').checked && !$('#clClient').checked; };
      $('#clServer').onchange = sync;
      $('#clClient').onchange = sync;
      sync();
    }
  });
  if (!ok) return;
  const scope = (document.querySelector('input[name=cl]:checked') || {}).value || 'old';
  const includeServer = cliFiles.length ? $('#clServer').checked : true;
  const includeClient = cliFiles.length ? $('#clClient').checked : false;
  try { const r = await api('/api/logs/clean', { scope, includeServer, includeClient }); toast(msgOf(r), 'ok'); logId = null; loadLogList(); } catch (e) { toast(e.message, 'err'); }
};

/* ---------------- backups ---------------- */
async function loadBackups() {
  let r; try { r = await api('/api/backups'); } catch (e) { return; }
  $('#bkDir').textContent = t('bk.dir', { d: r.dir });
  const items = r.items || [];
  $('#bkList').innerHTML = items.length ? items.map(b => `<tr>
    <td class="mono">${fmtDate(b.created)}</td>
    <td>${b.reason ? `<span class="tag ${b.reason.startsWith('auto') ? 'info' : b.reason === 'pre-restore' ? 'warn' : ''}">${esc(b.reason)}</span>` : ''}</td>
    <td class="r mono">${fmtBytes(b.size)}</td>
    <td class="r"><div class="row" style="justify-content:flex-end;gap:4px;flex-wrap:nowrap">
      <a class="btn sm text" href="/api/backups/download?name=${encodeURIComponent(b.name)}&t=${TOKEN}" title="${t('b.download')}">${ic('download')}</a>
      <button class="btn sm tonal" data-restore="${esc(b.name)}" ${r.running ? `disabled title="${t('bk.stopFirst')}"` : ''}>${ic('restore')}<span>${t('b.restore')}</span></button>
      <button class="btn sm text" data-del="${esc(b.name)}" title="${t('b.delete')}" style="color:var(--err)">${ic('trash')}</button>
    </div></td></tr>`).join('') : `<tr><td colspan="4" class="empty">${t('bk.none')}</td></tr>`;
  $$('[data-restore]').forEach(b => b.onclick = () => restoreBackup(b.dataset.restore));
  $$('[data-del]').forEach(b => b.onclick = async () => {
    if (!await confirmBox(t('bk.delTitle'), `<span class="mono">${esc(b.dataset.del)}</span>`, t('b.delete'), true)) return;
    try { toast(msgOf(await api('/api/backups/delete', { name: b.dataset.del })), 'ok'); loadBackups(); } catch (e) { toast(e.message, 'err'); }
  });
  if (settings) fillAutoBackup(); else loadSettings();
}
async function restoreBackup(name) {
  const ok = await modal({
    title: t('bk.restoreTitle'), yes: t('b.restore'), danger: true, body: `<div class="mono" style="margin-bottom:12px;color:var(--text)">${esc(name)}</div>
    <label class="radio"><input type="checkbox" id="rpM" checked><span>${t('bk.pMission')}</span></label>
    <label class="radio"><input type="checkbox" id="rpP" checked><span>${t('bk.pProfiles')}</span></label>
    <label class="radio"><input type="checkbox" id="rpC"><span>${t('bk.pCfg')}</span></label>
    <div class="dim" style="margin-top:10px;font-size:12.5px">${t('bk.preNote')}</div>`
  });
  if (!ok) return;
  const parts = []; if ($('#rpM').checked) parts.push('mission'); if ($('#rpP').checked) parts.push('profiles'); if ($('#rpC').checked) parts.push('cfg');
  try { toast(msgOf(await api('/api/backups/restore', { name, parts }))); pollStatus(); } catch (e) { toast(e.message, 'err'); }
}
$('#bkCreate').onclick = async () => {
  const reason = $('#bkReason').value.trim().replace(/[^A-Za-z0-9-]/g, '-') || 'manual';
  try { toast(msgOf(await api('/api/backups/create', { reason }))); $('#bkReason').value = ''; pollStatus(); } catch (e) { toast(e.message, 'err'); }
};
function fillAutoBackup() { const m = settings.manager; $('#abOnStart').checked = !!m.backupOnStart; $('#abEvery').value = m.backupEveryHours; $('#abKeep').value = m.backupKeep; }
$('#abSave').onclick = async () => {
  try {
    await api('/api/settings', { values: {}, manager: { backupOnStart: $('#abOnStart').checked, backupEveryHours: +$('#abEvery').value || 0, backupKeep: Math.max(1, +$('#abKeep').value || 20) } });
    toast(t('bk.autoSaved'), 'ok'); settings = null; loadSettings();
  } catch (e) { toast(e.message, 'err'); }
};

/* ---------------- settings ---------------- */
const FIELDS = {
  fMain: [{ k: 'hostname', t: 'text', full: 1 }, { k: 'description', t: 'text', full: 1 }, { k: 'password', t: 'password', h: 'f.passwordH' }, { k: 'passwordAdmin', t: 'password' }, { k: 'maxPlayers', t: 'int', min: 1, max: 127 }, { k: 'template', t: 'mission' }, { k: 'enableWhitelist', t: 'bool' }, { k: 'instanceId', t: 'int', min: 1, h: 'f.instanceIdH' }],
  fPlay: [{ k: 'disable3rdPerson', t: 'bool' }, { k: 'disableCrosshair', t: 'bool' }, { k: 'disablePersonalLight', t: 'bool' }, { k: 'disableRespawnDialog', t: 'bool' }, { k: 'disableBaseDamage', t: 'bool' }, { k: 'disableContainerDamage', t: 'bool' }, { k: 'forceSameBuild', t: 'bool' }, { k: 'storageAutoFix', t: 'bool' }, { k: 'respawnTime', t: 'int', min: 0, h: 'f.respawnH' }, { k: 'lightingConfig', t: 'select', o: [['0', 'f.light0'], ['1', 'f.light1']] }, { k: 'verifySignatures', t: 'select', o: [['2', 'f.vs2'], ['0', 'f.vs0']] }],
  fTime: [{ k: 'serverTime', t: 'text', h: 'f.serverTimeH', full: 1 }, { k: 'serverTimeAcceleration', t: 'num', min: 0, max: 24, step: 0.1, h: 'f.stAccH' }, { k: 'serverNightTimeAcceleration', t: 'num', min: 0.1, max: 64, step: 0.1, h: 'f.nightH' }, { k: 'serverTimePersistent', t: 'bool', full: 1 }],
  fNet: [{ k: 'disableVoN', t: 'bool' }, { k: 'vonCodecQuality', t: 'int', min: 0, max: 30, h: 'f.vonH' }, { k: 'loginQueueConcurrentPlayers', t: 'int', min: 1 }, { k: 'loginQueueMaxPlayers', t: 'int', min: 1 }, { k: 'shardId', t: 'text', h: 'f.shardH' }]
};
const ALLF = Object.values(FIELDS).flat();
let orig = {}, extraOrig = '', restartOrig = '';
function readRestart() {
  const nums = v => v.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  return { times: nums($('#rTimes').value), everyHours: +$('#mAuto').value || 0, warnMinutes: nums($('#rWarn').value).map(Number).filter(x => x > 0),
    kickMinutes: +$('#rKick').value || 0, message: $('#rMsg').value, kickMessage: $('#rKickMsg').value };
}
function fieldHtml(f, v) {
  const tipKey = 'tip.' + f.k, tip = (I.uk[tipKey] ? `<span class="tip" data-tip="${esc(t(tipKey))}">?</span>` : '');
  const ov = !!(settings && settings.gameplayEnabled && (settings.gameplayOverridden || []).includes(f.k));
  const ovTag = ov ? `<button type="button" class="st-ov" data-go-gp title="${esc(t('st.ovTip'))}">cfggameplay.json</button>` : '';
  const id = 'f_' + f.k, cls = 'field' + (f.full ? ' full' : '') + (f.t === 'bool' ? ' check' : '') + (ov ? ' gp-ov' : ''), L = t('f.' + f.k) + tip + ovTag;
  if (f.t === 'bool') { const ndb = settings.defaults && String(settings.defaults[f.k]) !== String(v) ? ' nondef' : ''; return `<div class="${cls}${ndb}"><input type="checkbox" id="${id}" data-k="${f.k}" ${v === '1' ? 'checked' : ''}><label for="${id}">${L}</label></div>`; }
  let input;
  if (f.t === 'select') input = `<select id="${id}" data-k="${f.k}">${f.o.map(([a, b]) => `<option value="${a}" ${String(v) === a ? 'selected' : ''}>${t(b)}</option>`).join('')}</select>`;
  else if (f.t === 'mission') input = `<select id="${id}" data-k="${f.k}">${[...new Set([v, ...(settings.missions || [])])].filter(Boolean).map(m => `<option ${m === v ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>`;
  else if (f.t === 'password') input = `<div class="pw"><input type="password" id="${id}" data-k="${f.k}" value="${esc(v)}" autocomplete="off"><button class="btn sm text" type="button" data-peek>${ic('eye')}</button></div>`;
  else if (f.t === 'int' || f.t === 'num') input = `<input type="number" id="${id}" data-k="${f.k}" value="${esc(v)}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} step="${f.step || 1}">`;
  else input = `<input type="text" id="${id}" data-k="${f.k}" value="${esc(v)}">`;
  const nd = settings.defaults && String(settings.defaults[f.k]) !== String(v) ? ' nondef' : '';
  return `<div class="${cls}${nd}" title="${nd ? esc(t('st.default', { v: settings.defaults[f.k] })) : ''}"><label for="${id}">${L}</label>${input}${f.h ? `<span class="hint">${t(f.h)}</span>` : ''}</div>`;
}
document.addEventListener('click', e => { const p = e.target.closest('[data-peek]'); if (!p) return; const i = p.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; });
function clearForms() { ['fMain', 'fPlay', 'fTime', 'fNet'].forEach(id => $('#' + id).innerHTML = ''); }
async function loadSettings() {
  try { settings = await api('/api/settings'); $('#sErr').style.display = 'none'; }
  catch (e) { $('#sErrText').textContent = t('st.loadErr', { e: e.message }); $('#sErr').style.display = ''; return; }
  const v = settings.values || {}; orig = {};
  for (const f of ALLF) orig[f.k] = v[f.k] ?? '';
  clearForms();
  $('#sExtra').value = (settings.extra || '').replace(/\r\n/g, '\n'); extraOrig = $('#sExtra').value;
  $('#sPreview').innerHTML = colorCfg(settings.preview || '');
  $('#previewTitle').textContent = settings.file;
  const m = settings.manager; $('#mPort').value = m.port; $('#mConsole').value = m.consoleWindow || 'minimized';
  const rc = m.restart || {};
  $('#mAuto').value = rc.everyHours ?? m.autoRestartHours ?? 0;
  $('#rTimes').value = [].concat(rc.times || []).join(', ');
  $('#rWarn').value = [].concat(rc.warnMinutes || []).join(', ');
  $('#rKick').value = rc.kickMinutes ?? 2;
  $('#rMsg').value = rc.message || '';
  $('#rKickMsg').value = rc.kickMessage || '';
  $('#mModsCheck').value = m.modsCheckHours ?? 1;
  $('#pServerDir').value = m.serverDir || ''; $('#pSteamCmd').value = m.steamCmd || ''; $('#pSteamUser').value = m.steamUser || '';
  $('#pTools').value = m.dayzToolsDir || ''; $('#pClient').value = m.clientDir || '';
  restartOrig = JSON.stringify(readRestart());
  renderSettings(); fillAutoBackup();
}
function renderSettings() {
  if (!settings) return;
  const cur = {}; $$('#st-form [data-k]').forEach(el => cur[el.dataset.k] = readVal(el));   // keep edits across language switch
  for (const [box, list] of Object.entries(FIELDS)) $('#' + box).innerHTML = list.map(f => fieldHtml(f, cur[f.k] ?? orig[f.k])).join('');
  const fn = $('#fPlayNote');
  if (fn) fn.innerHTML = settings.gameplayEnabled
    ? `<div class="note info" style="margin-bottom:12px">${ic('info')}<span>${t('st.ovNote')}</span><span class="sp"></span><button type="button" class="btn sm text" data-go-gp>${t('nav.gameplay')} →</button></div>`
    : '';
  $$('#v-settings [data-go-gp]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); if (window.openGameplayTab) window.openGameplayTab('cfg'); show('gameplay'); });
  $('#sSub').textContent = t('st.sub', { f: settings.file });
  renderMods(settings.mods || [], settings.manager.modsChecked);
  $$('#v-settings [data-k], #mPort, #mAuto, #sExtra, #rTimes, #rWarn, #rKick, #rMsg, #rKickMsg, #mModsCheck, #mConsole, #pServerDir, #pSteamCmd, #pSteamUser, #pTools, #pClient').forEach(el => { el.oninput = markDirty; el.onchange = markDirty; });
  markDirty();
}
window.invalidateSettings = () => { settings = null; };
function readVal(el) { return el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value; }
function collect() {
  const vals = {};
  $$('#st-form [data-k]').forEach(el => {
    const k = el.dataset.k, nv = readVal(el), ch = String(orig[k]) !== nv;
    el.classList.toggle('changed', ch && el.type !== 'checkbox');
    if (ch) { const f = ALLF.find(x => x.k === k); vals[k] = ['int', 'num', 'bool', 'select'].includes(f.t) ? Number(nv) : nv; }
  });
  const mgr = {}, m = settings.manager;
  if (+$('#mPort').value !== +m.port) mgr.port = +$('#mPort').value;
  if (JSON.stringify(readRestart()) !== restartOrig) mgr.restart = readRestart();
  if (+$('#mModsCheck').value !== +(m.modsCheckHours ?? 1)) mgr.modsCheckHours = +$('#mModsCheck').value || 0;
  if ($('#mConsole').value !== (m.consoleWindow || 'minimized')) mgr.consoleWindow = $('#mConsole').value;
  for (const [id, k] of [['#pServerDir', 'serverDir'], ['#pSteamCmd', 'steamCmd'], ['#pSteamUser', 'steamUser'], ['#pTools', 'dayzToolsDir'], ['#pClient', 'clientDir']])
    if ($(id).value.trim() !== (m[k] || '')) mgr[k] = $(id).value.trim();
  const raw = $('#sExtra').value !== extraOrig ? $('#sExtra').value : null;
  return { vals, mgr, raw };
}
function markDirty() {
  if (!settings) return;
  const { vals, mgr, raw } = collect(), n = Object.keys(vals).length + Object.keys(mgr).length + (raw != null ? 1 : 0);
  $('#sDirty').textContent = n ? t('st.dirty', { n }) : t('st.clean'); $('#sDirty').style.color = n ? 'var(--primary)' : '';
  $('#sSave').disabled = $('#sSaveRestart').disabled = $('#sReset').disabled = !n;
}
async function saveSettings(restart) {
  const { vals, mgr, raw } = collect();
  try {
    if (raw != null) toast(msgOf(await api('/api/settings/extra', { text: raw })), 'ok');
    if (Object.keys(vals).length || Object.keys(mgr).length) toast(msgOf(await api('/api/settings', { values: vals, manager: Object.keys(mgr).length ? mgr : null })), 'ok');
    settings = null; await loadSettings(); pollStatus();
    if (restart) { if (status && status.server) doRestart(); else toast(t('st.notRunning')); }
  } catch (e) { toast(e.message, 'err'); }
}
$('#sSave').onclick = () => saveSettings(false);
$('#sSaveRestart').onclick = () => saveSettings(true);
$('#sReset').onclick = () => { settings = null; loadSettings(); };
$('#sDefaults').onclick = async () => {
  if (!await confirmBox(t('st.defaultsQ'), t('st.defaultsD'), t('st.defaults'), true)) return;
  try { toast(msgOf(await api('/api/settings/reset', {})), 'ok'); settings = null; await loadSettings(); } catch (e) { toast(e.message, 'err'); }
};
function colorCfg(text) {
  return esc(text).split('\n').map(l => l.trim().startsWith('//') ? `<span class="dim">${l}</span>` : l.replace(/^(\s*)([A-Za-z0-9_]+)(\s*=)/, '$1<span style="color:var(--primary)">$2</span>$3')).join('\n');
}
$('#sRetry').onclick = () => loadSettings();
$$('#sTabs button').forEach(b => b.onclick = () => {
  $$('#sTabs button').forEach(x => x.classList.toggle('on', x === b));
  ['form', 'mgr', 'raw'].forEach(k => $('#st-' + k).style.display = k === b.dataset.t ? '' : 'none');
});

/* ---------------- start ---------------- */
applyTheme(); applyI18n();
pollStatus(); loadStats();
setInterval(pollStatus, 2000);
setInterval(() => { if (view === 'dash' || view === 'stats') loadStats(); }, 5000);
setInterval(() => { if (view === 'logs' && $('#lFollow').checked) refreshLog(false); }, 2500);
setInterval(() => { if (view === 'logs') loadLogList(); }, 15000);
window.addEventListener('resize', () => renderStats());
window.addEventListener('beforeunload', e => { if (settings && $('#sDirty').textContent !== t('st.clean')) { e.preventDefault(); e.returnValue = ''; } });
try { const v = localStorage.getItem('warden.view'); if (v && v !== 'dash') show(v); } catch (e) { }

/* ---------------- mods ---------------- */
function renderMods(mods, checked) {
  $('#modsChecked').textContent = checked ? t('mods.checked', { d: fmtDate(checked) }) : t('mods.never');
  $('#mList').innerHTML = mods.map(x => {
    const kind = t(x.kind === 'workshop' ? 'mods.ws' : x.kind === 'server' ? 'mods.srv' : 'mods.proj');
    let state;
    if (x.kind === 'project') state = x.installed ? `<span class="tag ok">${t('mods.built')}</span>` : `<span class="tag err">${t('mods.notBuilt')}</span>`;
    else if (!x.installed) state = `<span class="tag err">${t('mods.missing')}</span>`;
    else if (x.update) state = `<span class="tag warn">${t('mods.hasUpdate')}</span>`;
    else state = `<span class="tag ok">${t('mods.inst')}</span>`;
    return `<tr style="${x.enabled === false ? 'opacity:.55' : ''}">
      <td><label class="switch sm"><input type="checkbox" data-mtoggle="${esc(x.name)}" ${x.enabled !== false ? 'checked' : ''}><span class="tr"></span><span class="th"></span></label></td>
      <td class="mono">${esc(x.name)}</td>
      <td><span class="tag ${x.kind === 'project' ? 'info' : ''}">${kind}</span>${x.kind === 'project' && x.serverOnly ? ' <span class="tag warn">-serverMod</span>' : ''}</td>
      <td class="mono">${x.id ? `<a href="https://steamcommunity.com/sharedfiles/filedetails/?id=${esc(x.id)}" target="_blank">${esc(x.id)}</a>` : '—'}</td>
      <td class="mono dim" style="font-size:12px">${x.localUpdated ? fmtDate(x.localUpdated) : '—'}</td>
      <td class="r">${state}</td>
      <td class="r">${x.kind !== 'project' ? `<button class="btn sm text" data-mdel="${esc(x.id)}" data-mname="${esc(x.name)}" title="${t('b.delete')}" style="color:var(--err)">${ic('trash')}</button>` : ''}</td></tr>`;
  }).join('') || `<tr><td colspan="7" class="empty">—</td></tr>`;
  $$('[data-mtoggle]').forEach(el => el.onchange = async () => {
    try { toast(msgOf(await api('/api/mods/toggle', { name: el.dataset.mtoggle, enabled: el.checked })), 'ok'); loadMods(); }
    catch (e) { toast(e.message, 'err'); el.checked = !el.checked; }
  });
  $$('[data-mdel]').forEach(b => b.onclick = async () => {
    const ok = await modal({ title: t('mods.delQ'), yes: t('b.delete'), danger: true, body: `<div class="mono" style="color:var(--text);margin-bottom:10px">${esc(b.dataset.mname)}</div>
      <label class="radio"><input type="checkbox" id="mdelFiles"><span>${t('mods.delFiles')}<small>${t('mods.delFilesD')}</small></span></label>` });
    if (!ok) return;
    try { toast(msgOf(await api('/api/mods/remove', { id: b.dataset.mdel, name: b.dataset.mname, deleteFiles: $('#mdelFiles').checked })), 'ok'); loadMods(); }
    catch (e) { toast(e.message, 'err'); }
  });
}
async function loadMods() {
  try { const r = await api('/api/mods'); renderMods([].concat(r.mods || []), r.updates && r.updates.checked); } catch (e) { }
}
async function searchMods() {
  const q = $('#modQ').value.trim(); if (q.length < 2) return;
  const box = $('#modResults'); box.innerHTML = `<div class="empty">${ic('spin', 'spin')}</div>`;
  let r; try { r = await api('/api/mods/search?q=' + encodeURIComponent(q)); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const res = [].concat(r.results || []);
  box.innerHTML = res.length ? res.map(m => `<div class="mres">
      ${m.preview ? `<img src="${esc(m.preview)}" alt="" loading="lazy" onerror="this.removeAttribute('src')">` : '<img alt="">'}
      <div class="ti"><b>${esc(m.title)}</b><span class="dim mono" style="font-size:12px">${esc(m.id)} · ${fmtBytes(m.size)} · ${t('mods.upd')} ${fmtDate(new Date(m.updated * 1000).toISOString())} · ${(m.subscriptions || 0).toLocaleString(loc())} ${t('mods.subs')}</span></div>
      ${m.added ? `<span class="tag ok">${t('mods.already')}</span>` : `<input type="text" value="${esc(m.folder)}" data-mfolder="${esc(m.id)}" title="${t('mods.folder')}">
      <select data-mside="${esc(m.id)}"><option value="0">${t('mods.ws')}</option><option value="1">${t('mods.srv')}</option></select>
      <button class="btn sm filled" data-madd="${esc(m.id)}" style="height:34px">${ic('plus')}<span>${t('mods.add')}</span></button>`}
    </div>`).join('') : `<div class="empty">${t('mods.noResults')}</div>`;
  $$('[data-madd]').forEach(b => b.onclick = async () => {
    const id = b.dataset.madd;
    try {
      toast(msgOf(await api('/api/mods/add', { id, name: $(`[data-mfolder="${id}"]`).value, serverOnly: $(`[data-mside="${id}"]`).value === '1' })), 'ok');
      b.outerHTML = `<span class="tag ok">${t('mods.already')}</span>`; loadMods();
    } catch (e) { toast(e.message, 'err'); }
  });
}
$('#modSearch').onclick = searchMods;
$('#modQ').addEventListener('keydown', e => { if (e.key === 'Enter') searchMods(); });

/* ---------------- in-game message ---------------- */
async function sayNow() {
  const text = $('#sayText').value.trim(); if (!text) return;
  const to = window.chatTarget ? window.chatTarget() : null;
  const body = to && to.guid ? { guid: to.guid, text } : { text };
  try { toast(msgOf(await api('/api/chat/say', body)), 'ok'); $('#sayText').value = ''; if (window.chatPoll) window.chatPoll(); } catch (e) { toast(e.message, 'err'); }
}
$('#sayBtn').onclick = sayNow;
$('#sayText').addEventListener('keydown', e => { if (e.key === 'Enter') sayNow(); });

// floating tooltip for every .tip[data-tip] (placed on <body>, so no container can clip it)
(() => {
  const pop = $('#tipPop'); let cur = null;
  const place = el => {
    pop.textContent = el.dataset.tip || ''; pop.classList.add('on');
    const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, m = 8;
    let x = r.left + r.width / 2 - w / 2, y = r.top - h - 8;
    if (y < m) y = r.bottom + 8;
    x = Math.max(m, Math.min(x, innerWidth - w - m));
    pop.style.left = x + 'px'; pop.style.top = y + 'px';
  };
  document.addEventListener('mouseover', e => { const el = e.target.closest && e.target.closest('.tip[data-tip]'); if (el === cur) return; cur = el; if (el) place(el); else pop.classList.remove('on'); });
  addEventListener('scroll', () => { cur = null; pop.classList.remove('on'); }, true);
})();
