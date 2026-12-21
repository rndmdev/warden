// Warden - left panel (badges, collapse), Updates page, Modder tools page
'use strict';
(() => {
  /* ---------------- collapse to icons ---------------- */
  let rail = (() => { try { return localStorage.getItem('warden.nav') === 'rail'; } catch (e) { return false; } })();
  function applyRail() {
    $('.app').classList.toggle('rail', rail);
    const b = $('#navColl'); if (b) { b.title = t(rail ? 'nav.expand' : 'nav.collapse'); b.firstElementChild.style.transform = rail ? 'rotate(180deg)' : ''; }
    // labels as tooltips when collapsed
    $$('#nav button.nv').forEach(x => { const l = x.querySelector('.l'); x.title = rail && l ? l.textContent : ''; });
  }
  window.onFootRendered = () => {
    const b = $('#navColl'); if (!b) return;
    b.onclick = () => { rail = !rail; try { localStorage.setItem('warden.nav', rail ? 'rail' : 'wide'); } catch (e) { } applyRail(); };
    applyRail();
  };
  window.navLangChanged = () => { applyRail(); if (status) window.onStatusNav(status); };
  applyRail();

  /* ---------------- badges + server name ---------------- */
  const badge = (id, n) => { const el = $(id); if (!el) return; el.style.display = n ? '' : 'none'; el.textContent = n || ''; };
  window.onStatusNav = s => {
    const st = s.server ? 'ok' : s.crashLoop ? 'err' : s.supervisor ? 'warn' : '';
    $('#nvSrv').className = 'nv-srv ' + st;
    $('#nvSrvName').textContent = s.hostname || 'DayZ Server';
    $('#nvSrv').title = s.hostname || '';
    const mu = s.modUpdates && s.modUpdates.updates ? s.modUpdates.updates.length : 0;
    badge('#bdMods', mu);
    const vc = s.vanillaChanges || 0;
    badge('#bdLoot', vc);
    // one style for "needs attention" (a warning dot, like events / item contents / gameplay); numbers are only for counts
    const lb = $('#bdLoot');
    if (s.vanillaMission) { lb.className = 'dt warn'; lb.style.display = ''; lb.textContent = ''; lb.title = t('lt.vanillaWarnShort'); }
    else { lb.className = 'bd'; lb.title = vc ? t('nav.vanillaN', { n: vc }) : ''; }
    const logs = $('#bdLogs'); logs.style.display = s.crashLoop || s.crashesToday ? '' : 'none'; logs.title = s.crashesToday ? t('nav.crashes', { n: s.crashesToday }) : '';
    const v = s.versions || {}, srvUpd = v.latest && v.server && v.latest.build && String(v.latest.build) !== String(v.server.build) ? 1 : 0;
    const vm = s.vanillaMore ? Object.values(s.vanillaMore).reduce((x, y) => x + y, 0) : 0;
    const wUpd = s.wardenUpdate && s.wardenUpdate.available ? 1 : 0;
    badge('#bdUpd', wUpd + srvUpd + mu + vc + vm);
    const ea = $('#nvExpAi'); if (ea) ea.style.display = s.hasExpansionAi ? '' : 'none';
    if (view === 'updates') renderUpdates(s);
  };

  /* ---------------- Updates page ---------------- */
  function renderWardenUpdate(s) {
    const box = $('#updWarden'), note = $('#updWardenNote'), prog = $('#updWardenProg'), acts = $('#updWardenActs');
    if (!box || !note || !prog || !acts) return;
    const wu = s.wardenUpdate || { current: (s.app && s.app.version) || '—', phase: 'idle' };
    const lt = wu.latest;
    let vh = `<b>${t('upd.wCur')}</b><span>v${esc(wu.current)}</span>`;
    if (lt) vh += `<b>${t('upd.wLat')}</b><span>v${esc(lt.version)}${lt.size ? ` <span class="dim">· ${fmtBytes(lt.size)}</span>` : ''}</span>`;
    if (wu.checked) vh += `<b>${t('v.checked')}</b><span>${fmtDate(wu.checked)}</span>`;
    box.innerHTML = vh;

    let n = '', cls = 'note mt';
    if (wu.phase === 'downloading') { n = ic('spin', 'spin') + `<span>${t('upd.wDownloading', { p: Math.round(wu.progress || 0) })}</span>`; cls = 'note info mt'; }
    else if (wu.phase === 'verifying') { n = ic('spin', 'spin') + `<span>${t('upd.wVerifying')}</span>`; cls = 'note info mt'; }
    else if (wu.phase === 'restarting') { n = ic('spin', 'spin') + `<span>${t('upd.wRestarting')}</span>`; cls = 'note info mt'; }
    else if (wu.phase === 'error' && wu.error) { n = ic('alert') + `<span>${esc(wu.error)}</span>`; cls = 'note err mt'; }
    else if (wu.available && lt) { n = ic('cloud') + `<span>${t('upd.wAvail', { v: esc(lt.version) })}${wu.canApply ? '' : ' · ' + t('upd.wManual')}</span>`; }
    else if (wu.checked) { n = ic('ok') + `<span>${t('upd.wUpToDate')}</span>`; cls = 'note info mt'; }
    note.className = cls; note.innerHTML = n; note.style.display = n ? '' : 'none';

    const showProg = wu.phase === 'downloading' || wu.phase === 'verifying' || wu.phase === 'restarting';
    prog.style.display = showProg ? '' : 'none';
    prog.classList.toggle('ind', wu.phase === 'verifying' || wu.phase === 'restarting');
    if (wu.phase === 'downloading') prog.firstElementChild.style.width = `${Math.max(2, Math.min(100, wu.progress || 0))}%`;

    const busy = !!wu.busy;
    let ah = `<button class="btn sm" id="wuCheck" ${busy ? 'disabled' : ''}>${ic(wu.phase === 'checking' ? 'spin' : 'cloud', wu.phase === 'checking' ? 'spin' : '')}<span>${t('b.checkUpdate')}</span></button>`;
    if (wu.available && lt) {
      if (wu.canApply) ah += `<button class="btn sm filled" id="wuApply" ${busy ? 'disabled' : ''}>${ic('download')}<span>${t('upd.wBtn', { v: esc(lt.version) })}</span></button>`;
      else if (lt.url) ah += `<a class="btn sm filled" href="${esc(lt.url)}" target="_blank" rel="noopener">${ic('download')}<span>${t('upd.wDownload')}</span></a>`;
    }
    if (lt && lt.url) ah += `<a class="btn sm text" href="${esc(lt.url)}" target="_blank" rel="noopener">${t('upd.wNotes')}</a>`;
    acts.innerHTML = ah;
    const cb = $('#wuCheck'); if (cb) cb.onclick = () => window.checkWardenUpdate && window.checkWardenUpdate();
    const ab = $('#wuApply'); if (ab) ab.onclick = () => window.startWardenUpdate && window.startWardenUpdate();
  }

  function renderUpdates(s) {
    renderWardenUpdate(s);
    const mu = s.modUpdates && s.modUpdates.updates ? [].concat(s.modUpdates.updates) : [];
    const checked = s.modUpdates && s.modUpdates.checked;
    $('#updMods').innerHTML = (mu.length
      ? `<div class="list">${mu.map(u => `<div class="it"><b class="mono" style="flex:1">${esc(u.name)}</b>${u.missing ? `<span class="tag err">${t('mods.missing')}</span>` : `<span class="tag warn">${t('mods.hasUpdate')}</span>`}</div>`).join('')}</div>`
      : `<div class="note info">${ic('ok')}<span>${t('upd.modsOk')}</span></div>`)
      + `<div class="dim" style="font-size:12px;margin-top:8px">${checked ? t('mods.checked', { d: fmtDate(checked) }) : t('mods.never')}</div>`;
    let m;
    if (s.vanillaMission) m = `<div class="note">${ic('alert')}<span>${t('upd.vanillaMission', { m: esc(s.mission || '') })}</span></div><div class="row mt"><button class="btn sm filled" id="updOwn">${t('lt.ownMission')}</button></div>`;
    else if (s.vanillaChanges) m = `<div class="ver"><b>${t('upd.missionName')}</b><span>${esc(s.mission || '')}</span></div><div class="note info mt">${ic('cloud')}<span>${t('lt.vanillaUpd', { n: s.vanillaChanges })}</span></div><div class="row mt"><button class="btn sm filled" id="updVan">${t('lt.vanillaShow')}</button></div>`;
    else m = `<div class="ver"><b>${t('upd.missionName')}</b><span>${esc(s.mission || '')}</span></div>` + (s.vanillaMore && Object.values(s.vanillaMore).some(x => x > 0) ? '' : `<div class="note info mt">${ic('ok')}<span>${t('upd.missionOk')}</span></div>`);
    if (!s.vanillaMission) m += '<div class="mt" id="updVanMore"></div>';
    $('#updMission').innerHTML = m;
    const more = $('#updVanMore');
    if (more) {
      more.innerHTML = window.vanillaNote(['events', 'spawnable', 'presets'], true);
      more.querySelectorAll('[data-van]').forEach(b => b.onclick = () => window.vanillaOpen(b.dataset.van, null));
    }
    const o = $('#updOwn'); if (o) o.onclick = () => window.lootOpen('own');
    const vb = $('#updVan'); if (vb) vb.onclick = () => window.lootOpen('vanilla');
  }

  /* ---------------- phones: tab bar + side panel as a drawer ---------------- */
  const drawer = on => { $('#nav').classList.toggle('open', on); $('#navScrim').classList.toggle('on', on); };
  $$('#tabbar [data-tab]').forEach(b => b.onclick = () => { if (b.dataset.tab === 'more') drawer(!$('#nav').classList.contains('open')); else { drawer(false); show(b.dataset.tab); } });
  $('#navScrim').onclick = () => drawer(false);
  $$('#nav button[data-view]').forEach(b => b.addEventListener('click', () => drawer(false)));
  const tabs = v => $$('#tabbar [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === v || (b.dataset.tab === 'more' && !['dash', 'players', 'logs', 'loot'].includes(v))));

  window.onShowView = v => {
    if (v === 'updates' && status) renderUpdates(status);
    tabs(v);
  };
  try { tabs(localStorage.getItem('warden.view') || 'dash'); } catch (e) { tabs('dash'); }
})();
