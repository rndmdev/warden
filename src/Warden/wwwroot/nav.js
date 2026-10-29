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
    badge('#bdUpd', srvUpd + mu + vc + vm);
    if (view === 'updates') renderUpdates(s);
  };

  /* ---------------- Updates page ---------------- */
  function renderUpdates(s) {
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

  /* ---------------- Modder tools page ---------------- */
  async function loadDev() {
    let r; try { r = await api('/api/mods'); } catch (e) { return; }
    const mine = [].concat(r.mods || []).filter(m => m.kind === 'project');
    $('#devList').innerHTML = mine.length ? `<div class="list">${mine.map(m => `<div class="it">
        <label class="switch sm"><input type="checkbox" data-dtg="${esc(m.name)}" ${m.enabled !== false ? 'checked' : ''}><span class="tr"></span><span class="th"></span></label>
        <div style="flex:1;min-width:0"><b class="mono">${esc(m.name)}</b><div class="dim mono" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis" title="${esc(m.source || '')}">${esc(m.source || '')}</div></div>
        ${m.installed ? `<span class="tag ok">${t('mods.built')}</span>` : `<span class="tag err">${t('mods.notBuilt')}</span>`}
        <button class="btn sm text" data-ddel="${esc(m.name)}" title="${esc(t('b.delete'))}" style="color:var(--err)">${ic('trash')}</button></div>`).join('')}</div>`
      : `<div class="empty">${t('dev.none')}</div>`;
    $$('[data-dtg]').forEach(el => el.onchange = async () => { try { await api('/api/mods/toggle', { name: el.dataset.dtg, enabled: el.checked }); loadDev(); } catch (e) { toast(e.message, 'err'); } });
    $$('[data-ddel]').forEach(b => b.onclick = async () => {
      if (!await confirmBox(t('dev.delQ'), `<span class="mono">${esc(b.dataset.ddel)}</span><br>${t('dev.delD')}`, t('b.delete'), true)) return;
      try { await api('/api/mods/remove', { name: b.dataset.ddel, deleteFiles: false }); loadDev(); } catch (e) { toast(e.message, 'err'); }
    });
  }
  $('#devAdd').onclick = async () => {
    const name = $('#devName').value.trim(), source = $('#devSrc').value.trim();
    if (!name || !source) { toast(t('dev.fill'), 'err'); return; }
    try { toast(msgOf(await api('/api/mods/project', { name, source })), 'ok'); $('#devName').value = ''; $('#devSrc').value = ''; loadDev(); pollStatus(); }
    catch (e) { toast(e.message, 'err'); }
  };

  window.onShowView = v => {
    if (v === 'updates' && status) renderUpdates(status);
    if (v === 'dev') loadDev();
  };
  try { const v = localStorage.getItem('warden.view'); if (v === 'dev') loadDev(); } catch (e) { }
})();
