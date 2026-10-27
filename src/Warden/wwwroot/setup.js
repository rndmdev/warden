// Warden - setup wizard: new server from scratch or connect an existing one
'use strict';
(() => {
  const W = {
    mode: null, step: 0, st: null, loginOk: false, loginJob: null,
    map: 'dayzOffline.chernarusplus', mods: [], found: null, job: null, done: false,
  };
  const FLOWS = { new: ['choose', 'steam', 'server', 'mods', 'run'], existing: ['choose', 'folder', 'run'] };
  const flow = () => FLOWS[W.mode || 'new'];
  const pane = () => flow()[W.step];
  const genPass = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; const r = crypto.getRandomValues(new Uint32Array(14)); return Array.from(r, x => a[x % a.length]).join(''); };

  /* ---------------- entry points ---------------- */
  async function open() {
    try { W.st = await api('/api/setup/state'); } catch (e) { toast(e.message, 'err'); return; }
    W.step = 0; W.mode = null; W.done = false; W.job = null;
    const d = W.st.defaults;
    if (!$('#wzDir').value) $('#wzDir').value = d.serverDir;
    if (!$('#wzSteamCmd').value) $('#wzSteamCmd').value = d.steamCmdDir || '';
    if (!$('#wzSteamUser').value) $('#wzSteamUser').value = W.st.steamUser && W.st.steamUser !== 'anonymous' ? W.st.steamUser : '';
    if (!$('#wzAdmin').value) $('#wzAdmin').value = genPass();
    if (!$('#wzExDir').value && W.st.serverDir) $('#wzExDir').value = W.st.serverDir;
    renderMaps(); renderChosen();
    show('setup');
    render();
  }
  window.openSetup = open;
  $('#mSetup').onclick = () => open();
  $('#setupOpen').onclick = () => open();

  // first visit with nothing set up: open the wizard once per session
  window.onStatusSetup = s => {
    $('#setupNote').style.display = s.setupNeeded ? '' : 'none';
    let seen = false; try { seen = sessionStorage.getItem('warden.wz') === '1'; } catch (e) { }
    if (s.setupNeeded && !seen && view !== 'setup') { try { sessionStorage.setItem('warden.wz', '1'); } catch (e) { } open(); }
  };

  /* ---------------- render ---------------- */
  function render() {
    const steps = flow();
    $('#wzSteps').innerHTML = steps.map((k, i) => `<div class="wz-step ${i === W.step ? 'on' : i < W.step ? 'done' : ''}"><b>${i < W.step ? '✓' : i + 1}</b><span>${t('wz.s.' + (k === 'run' && W.mode === 'existing' ? 'apply' : k))}</span></div>`).join('');
    $$('#v-setup .wz-pane').forEach(p => p.classList.toggle('on', p.dataset.p === pane()));
    $$('#v-setup .pick[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === W.mode));
    const rep = W.st && W.st.configured;
    $('#wzReplace').style.display = rep ? '' : 'none';
    if (rep) $('#wzReplaceText').textContent = t('wz.replace', { d: W.st.serverDir });
    $('#wzBack').style.visibility = W.step > 0 && !(pane() === 'run' && (W.job || W.done)) ? '' : 'hidden';
    $('#wzProgT').textContent = t(W.mode === 'existing' ? 'wz.resT' : 'wz.progT');
    const next = $('#wzNext'); next.disabled = false; $('#wzFootNote').textContent = '';
    const p = pane();
    if (p === 'choose') { next.disabled = !W.mode; next.lastElementChild.textContent = t('wz.next'); }
    else if (p === 'steam') { next.lastElementChild.textContent = t('wz.next'); next.disabled = !W.loginOk; if (!W.loginOk) $('#wzFootNote').textContent = t('wz.loginFirst'); renderLogin(); }
    else if (p === 'run') {
      if (W.done) { next.lastElementChild.textContent = t('wz.toDash'); }
      else if (W.job) { next.lastElementChild.textContent = t('wz.installing'); next.disabled = true; }
      else { next.lastElementChild.textContent = t(W.mode === 'existing' ? 'wz.apply' : 'wz.install'); }
      renderSummary();
    }
    else if (p === 'folder') { next.lastElementChild.textContent = t('wz.next'); next.disabled = !(W.found && W.found.exeFound); }
    else next.lastElementChild.textContent = t('wz.next');
    if (p === 'server') checkDir();
  }

  $$('#v-setup .pick[data-mode]').forEach(b => b.onclick = () => { W.mode = b.dataset.mode; render(); });
  $('#wzBack').onclick = () => { if (W.step > 0) { W.step--; render(); } };
  $('#wzNext').onclick = async () => {
    const p = pane();
    if (p === 'server') { const err = validateServer(); if (err) { toast(err, 'err'); return; } }
    if (p === 'run') {
      if (W.done) { show('dash'); pollStatus(); return; }
      if (W.mode === 'existing') return applyExisting();
      return install();
    }
    if (W.step < flow().length - 1) { W.step++; render(); window.scrollTo(0, 0); }
  };

  /* ---------------- steam login ---------------- */
  function renderLogin() {
    const el = $('#wzLoginState');
    el.innerHTML = W.loginOk ? `<span style="color:var(--ok)">${ic('ok')} ${t('wz.loginOk')}</span>` : W.loginJob ? `${ic('spin', 'spin')} ${t('wz.loginWait')}` : '';
    $('#wzSteamCmdHint').textContent = W.st && W.st.steamCmdFound ? t('wz.steamCmdFound') : t('wz.steamCmdAuto');
  }
  $('#wzSteamUser').oninput = () => { W.loginOk = false; render(); };
  $('#wzLogin').onclick = async () => {
    const user = $('#wzSteamUser').value.trim();
    if (!user) { toast(t('err.steamUserNeeded'), 'err'); return; }
    try {
      const r = await api('/api/setup/steam-login', { steamCmd: $('#wzSteamCmd').value.trim(), steamUser: user, console: !!(W.st && W.st.windows) });
      W.loginJob = r.job; W.loginOk = false; render();
      if (!(W.st && W.st.windows)) openJob(r.job);
      watchLogin();
    } catch (e) { toast(e.message, 'err'); }
  };
  async function watchLogin() {
    while (W.loginJob) {
      await new Promise(r => setTimeout(r, 1500));
      let j; try { j = await api('/api/jobs/log?id=' + encodeURIComponent(W.loginJob)); } catch (e) { continue; }
      if (j.state === 'running') continue;
      W.loginJob = null;
      W.loginOk = j.state === 'done';
      if (!W.loginOk) { toast(t('wz.loginFail'), 'err'); openJob(j.id); }
      try { W.st = await api('/api/setup/state'); } catch (e) { }
      render();
    }
  }

  /* ---------------- server basics ---------------- */
  function renderMaps() {
    const maps = (W.st && W.st.maps) || [];
    $('#wzMaps').innerHTML = maps.map(m => `<button class="pick ${m.template === W.map ? 'on' : ''}" data-map="${esc(m.template)}"><span class="pt">${esc(m.name)}</span><span class="pd">${t('wz.map.' + m.name.toLowerCase())}</span></button>`).join('');
    $$('#wzMaps .pick').forEach(b => b.onclick = () => { W.map = b.dataset.map; renderMaps(); });
  }
  $('#wzGen').onclick = () => { $('#wzAdmin').value = genPass(); };
  let dirTimer = null;
  $('#wzDir').oninput = () => { clearTimeout(dirTimer); dirTimer = setTimeout(checkDir, 400); };
  async function checkDir() {
    const d = $('#wzDir').value.trim(), h = $('#wzDirHint');
    if (!d) { h.textContent = ''; return; }
    const free = W.st && W.st.diskFree;
    h.textContent = t('wz.dirHint') + (free ? ' · ' + t('wz.free', { s: fmtBytes(free) }) : '');
    try { const r = await api('/api/fs/list?path=' + encodeURIComponent(d)); if (r.server) h.innerHTML = `<span style="color:var(--warn)">${t('wz.dirHasServer')}</span>`; } catch (e) { }
  }
  function validateServer() {
    if (!$('#wzDir').value.trim()) return t('err.badFolder');
    if (!$('#wzHost').value.trim()) return t('err.hostnameNeeded');
    const mx = +$('#wzMax').value; if (!(mx >= 1 && mx <= 127)) return t('f.maxPlayers') + ': 1-127';
    const pt = +$('#wzPort').value; if (!(pt >= 1024 && pt <= 65000)) return t('err.badPort');
    return null;
  }

  /* ---------------- mods ---------------- */
  async function searchMods() {
    const q = $('#wzModQ').value.trim(); if (q.length < 2) return;
    const box = $('#wzModResults'); box.innerHTML = `<div class="empty">${ic('spin', 'spin')}</div>`;
    let r; try { r = await api('/api/mods/search?q=' + encodeURIComponent(q)); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const res = [].concat(r.results || []);
    box.innerHTML = res.length ? res.map(m => {
      const has = W.mods.some(x => x.id === m.id);
      return `<div class="mres">${m.preview ? `<img src="${esc(m.preview)}" alt="" loading="lazy" onerror="this.removeAttribute('src')">` : '<img alt="">'}
        <div class="ti"><b>${esc(m.title)}</b><span class="dim mono" style="font-size:12px">${esc(m.id)} · ${fmtBytes(m.size)} · ${(m.subscriptions || 0).toLocaleString(loc())} ${t('mods.subs')}</span></div>
        ${has ? `<span class="tag ok">${t('mods.already')}</span>` : `<select data-wzside="${esc(m.id)}"><option value="0">${t('mods.ws')}</option><option value="1">${t('mods.srv')}</option></select>
        <button class="btn sm filled" data-wzadd="${esc(m.id)}" data-folder="${esc(m.folder)}" style="height:34px">${ic('plus')}<span>${t('mods.add')}</span></button>`}</div>`;
    }).join('') : `<div class="empty">${t('mods.noResults')}</div>`;
    $$('[data-wzadd]').forEach(b => b.onclick = () => {
      W.mods.push({ id: b.dataset.wzadd, name: b.dataset.folder, serverOnly: $(`[data-wzside="${b.dataset.wzadd}"]`).value === '1' });
      b.outerHTML = `<span class="tag ok">${t('mods.already')}</span>`; renderChosen();
    });
  }
  $('#wzModSearch').onclick = searchMods;
  $('#wzModQ').addEventListener('keydown', e => { if (e.key === 'Enter') searchMods(); });
  function renderChosen() {
    $('#wzModList').innerHTML = W.mods.length ? `<div class="list">${W.mods.map((m, i) => `<div class="it"><b class="mono" style="flex:1">${esc(m.name)}</b><span class="tag">${t(m.serverOnly ? 'mods.srv' : 'mods.ws')}</span><span class="dim mono" style="font-size:12px">${esc(m.id)}</span><button class="btn sm text" data-wzrm="${i}" style="color:var(--err)">${ic('trash')}</button></div>`).join('')}</div>`
      : `<div class="empty">${t('wz.noMods')}</div>`;
    $$('[data-wzrm]').forEach(b => b.onclick = () => { W.mods.splice(+b.dataset.wzrm, 1); renderChosen(); });
  }

  /* ---------------- existing server ---------------- */
  $('#wzInspect').onclick = inspect;
  $('#wzExDir').addEventListener('keydown', e => { if (e.key === 'Enter') inspect(); });
  async function inspect() {
    const path = $('#wzExDir').value.trim(); if (!path) return;
    const box = $('#wzFound'); box.innerHTML = `<div class="empty">${ic('spin', 'spin')}</div>`;
    try { W.found = await api('/api/setup/inspect', { path }); } catch (e) { W.found = null; box.innerHTML = `<div class="note err">${ic('alert')}<span>${esc(e.message)}</span></div>`; render(); return; }
    const f = W.found;
    if (!f.exeFound) { box.innerHTML = `<div class="note err">${ic('alert')}<span>${t('wz.noExe')}</span></div>`; render(); return; }
    const rows = [
      [t('wz.f.exe'), esc(f.executable)],
      [t('f.hostname'), esc(f.hostname || '—')],
      [t('wz.f.map'), esc((f.template || '—').replace('dayzOffline.', ''))],
      [t('f.maxPlayers'), esc(f.maxPlayers ?? '—')],
      [t('m.port'), esc(f.port ?? 2302)],
      [t('wz.f.script'), esc(f.launchScript || '—')],
    ];
    box.innerHTML = `<div class="grid g2">
      <div class="card"><h2>${t('wz.foundT')}</h2><div class="ver">${rows.map(([a, b]) => `<b>${a}</b><span>${b}</span>`).join('')}</div>
        <div class="field mt"><label>${t('wz.f.cfg')}</label><select id="wzCfg">${(f.configs || []).map(c => `<option ${c === f.config ? 'selected' : ''}>${esc(c)}</option>`).join('') || `<option value="">${t('wz.noCfg')}</option>`}</select><span class="hint">${t('wz.cfgHint')}</span></div>
      </div>
      <div class="card"><h2>${t('wz.foundMods', { n: f.mods.length })}</h2>
        ${f.mods.length ? `<div class="list">${f.mods.map(m => `<label class="it" style="cursor:pointer"><input type="checkbox" data-wzmod="${esc(m.folder)}" ${m.enabled ? 'checked' : ''} style="accent-color:var(--primary)"><b class="mono" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(m.folder)}</b>${m.serverOnly ? `<span class="tag">${t('mods.srv')}</span>` : ''}${m.workshopId ? `<span class="dim mono" style="font-size:12px">${esc(m.workshopId)}</span>` : `<span class="tag warn">${t('wz.noId')}</span>`}</label>`).join('')}</div>` : `<div class="empty">${t('wz.noMods')}</div>`}
        <div class="hint" style="font-size:12px;color:var(--dim);margin-top:8px">${t('wz.modsFoundHint')}</div>
      </div></div>`;
    render();
  }
  async function applyExisting() {
    const f = W.found; if (!f) return;
    const mods = $$('[data-wzmod]').filter(x => x.checked).map(x => x.dataset.wzmod);
    const ok = await confirmBox(t('wz.applyQ'), t('wz.applyD', { d: esc(f.path) }), t('wz.apply'));
    if (!ok) return;
    try {
      await api('/api/setup/existing', { path: f.path, config: ($('#wzCfg') || {}).value || null, mods });
      W.done = true; toast(t('msg.setupDone'), 'ok');
      $('#wzRunText').textContent = t('msg.setupDone');
      $('#wzRunSteps').innerHTML = `<div class="st ok">${ic('ok')}<span>${t('wz.connected')}</span></div>`;
      $('#wzProg').firstElementChild.style.width = '100%';
      settings = null; pollStatus(); render();
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ---------------- summary + install ---------------- */
  function renderSummary() {
    if (W.mode === 'existing') {
      const f = W.found || {};
      $('#wzSummary').innerHTML = [[t('p.serverDir'), esc(f.path)], [t('wz.f.cfg'), esc(($('#wzCfg') || {}).value || '—')], [t('wz.f.mods'), $$('[data-wzmod]').filter(x => x.checked).length]].map(([a, b]) => `<b>${a}</b><span>${b}</span>`).join('');
      if (!W.done) { $('#wzRunSteps').innerHTML = `<div class="st">${ic('chev')}<span>${t('wz.applyNote')}</span></div>`; }
      return;
    }
    const mapName = ((W.st && W.st.maps) || []).find(m => m.template === W.map);
    $('#wzSummary').innerHTML = [
      [t('p.serverDir'), esc($('#wzDir').value.trim())],
      ['SteamCMD', esc($('#wzSteamCmd').value.trim())],
      [t('p.steamUser'), esc($('#wzSteamUser').value.trim())],
      [t('f.hostname'), esc($('#wzHost').value.trim())],
      [t('wz.f.map'), esc(mapName ? mapName.name : W.map)],
      [t('f.maxPlayers'), esc($('#wzMax').value)],
      [t('m.port'), esc($('#wzPort').value)],
      [t('f.passwordAdmin'), esc($('#wzAdmin').value)],
      [t('wz.f.mods'), W.mods.length ? esc(W.mods.map(m => m.name).join(', ')) : '—'],
    ].map(([a, b]) => `<b>${a}</b><span title="${b}">${b}</span>`).join('');
    if (!W.job && !W.done) renderRun(null);
  }
  const RUN = ['steamcmd', 'server', 'mission', 'mods', 'config', 'check'];
  function renderRun(j) {
    const cur = j ? j.step : null, idx = cur === 'done' ? RUN.length : RUN.indexOf(cur);
    const failed = j && j.state === 'failed';
    $('#wzRunSteps').innerHTML = RUN.filter(k => k !== 'mods' || W.mods.length).map(k => {
      const i = RUN.indexOf(k);
      const cls = !j ? '' : i < idx || (j.state === 'done') ? 'ok' : i === idx ? (failed ? 'err' : 'cur') : '';
      const icon = cls === 'ok' ? ic('ok') : cls === 'err' ? ic('alert') : cls === 'cur' ? ic('spin', 'spin') : ic('chev');
      return `<div class="st ${cls}">${icon}<span>${t('wz.r.' + k)}</span></div>`;
    }).join('');
    const bar = $('#wzProg');
    const running = j && j.state === 'running';
    bar.classList.toggle('ind', !!(running && j.progress == null));
    bar.firstElementChild.style.width = j ? (j.state === 'done' ? '100%' : j.progress != null ? j.progress + '%' : '') : '0%';
    $('#wzRunText').textContent = !j ? t('wz.ready') : j.input ? t('job.in.' + j.input) : running ? (j.progress != null ? `${t('wz.r.' + j.step)} · ${j.progress.toFixed(1)}%` : t('wz.r.' + (j.step || 'steamcmd'))) : j.state === 'done' ? t('wz.doneText') : t('wz.failText');
    $('#wzRunLog').style.display = j ? '' : 'none';
    const tail = $('#wzTail');
    tail.style.display = j ? '' : 'none';
    if (j) { tail.innerHTML = colorLog((j.text || '').split('\n').slice(-12).join('\n')); tail.scrollTop = tail.scrollHeight; }
  }
  $('#wzRunLog').onclick = () => { if (W.job) openJob(W.job); };
  async function install() {
    const body = {
      serverDir: $('#wzDir').value.trim(), steamCmdDir: $('#wzSteamCmd').value.trim(), steamUser: $('#wzSteamUser').value.trim(),
      hostname: $('#wzHost').value.trim(), maxPlayers: +$('#wzMax').value, map: W.map, password: $('#wzPass').value,
      passwordAdmin: $('#wzAdmin').value, port: +$('#wzPort').value, mods: W.mods,
    };
    if (W.st && W.st.configured && !await confirmBox(t('wz.replaceQ'), t('wz.replace', { d: esc(W.st.serverDir) }), t('wz.install'), true)) return;
    try { const r = await api('/api/setup/install', body); W.job = r.job; render(); watchInstall(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function watchInstall() {
    while (W.job) {
      let j; try { j = await api('/api/jobs/log?id=' + encodeURIComponent(W.job)); } catch (e) { await new Promise(r => setTimeout(r, 2000)); continue; }
      renderRun(j);
      if (j.state !== 'running') {
        if (j.state === 'done') { W.done = true; settings = null; pollStatus(); }
        else { toast(t('wz.failText'), 'err'); }
        const id = W.job; W.job = j.state === 'done' ? id : null; render();
        if (j.state !== 'done') { $('#wzRunLog').style.display = ''; $('#wzRunLog').onclick = () => openJob(id); }
        return;
      }
      await new Promise(r => setTimeout(r, 1500));
    }
  }

  /* ---------------- folder picker ---------------- */
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-browse]'); if (!b) return;
    const input = $(b.dataset.browse);
    const p = await pickFolder(input.value.trim());
    if (p != null) { input.value = p; input.dispatchEvent(new Event('input')); }
  });
  async function pickFolder(start) {
    let cur = '';
    const load = async path => {
      let r;
      try { r = await api('/api/fs/list?path=' + encodeURIComponent(path || '')); }
      catch (e) {
        // the typed folder may not exist yet: walk up to the nearest existing parent
        if (path) { const up = path.replace(/[\\/][^\\/]*[\\/]?$/, ''); if (up && up !== path) return load(up); }
        try { r = await api('/api/fs/list?path='); } catch (e2) { return; }
      }
      cur = r.path;
      $('#fpPath').value = r.path;
      $('#fpUp').disabled = !r.path;
      $('#fpNew').disabled = !r.path;
      $('#fpList').innerHTML = (r.dirs || []).map(d => `<button data-fp="${esc(d.path)}">${ic('folder')}<span>${esc(d.name)}</span>${d.server ? `<span class="tag ok">DayZ Server</span>` : ''}</button>`).join('') || `<div class="empty">${t('fp.empty')}</div>`;
      $$('#fpList [data-fp]').forEach(x => x.ondblclick = x.onclick = () => load(x.dataset.fp));
      $('#fpUp').onclick = () => load(r.parent || '');
    };
    const body = `<div class="fp-path"><button class="btn sm" id="fpUp" type="button">↑</button><input type="text" id="fpPath" spellcheck="false"><button class="btn sm" id="fpNew" type="button">${ic('plus')}<span>${t('fp.new')}</span></button></div><div class="fp-path" id="fpNewRow" style="display:none"><input type="text" id="fpNewName" spellcheck="false" placeholder="${t('fp.newName')}"><button class="btn sm filled" id="fpNewOk" type="button">${t('fp.create')}</button></div><div class="fp-list" id="fpList"></div>`;
    const ok = await modal({
      title: t('fp.title'), body, yes: t('fp.pick'), wide: false, onOpen: () => {
        $('#modalBox').style.width = 'min(640px,100%)';
        $('#fpPath').addEventListener('keydown', e => { if (e.key === 'Enter') load($('#fpPath').value.trim()); });
        $('#fpNew').onclick = () => { $('#fpNewRow').style.display = ''; $('#fpNewName').value = ''; $('#fpNewName').focus(); };
        const mk = async () => {
          const name = $('#fpNewName').value.trim(); if (!name) return;
          try { const r = await api('/api/fs/mkdir', { path: cur, name }); $('#fpNewRow').style.display = 'none'; load(r.path); } catch (e) { toast(e.message, 'err'); }
        };
        $('#fpNewOk').onclick = mk;
        $('#fpNewName').addEventListener('keydown', e => { if (e.key === 'Enter') mk(); });
        load(start);
      }
    });
    $('#modalBox').style.width = '';
    return ok ? (cur || null) : null;
  }
})();
