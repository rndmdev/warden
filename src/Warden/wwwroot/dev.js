// Warden - modder tools: getting ready (Steam, DayZ, DayZ Tools, work drive, game data, keys), my mods, Workbench, Workshop
'use strict';
(() => {
  const D = { d: null, mods: [], loading: false };
  const STEAM_DAYZ = 'steam://install/221100', STEAM_TOOLS = 'steam://install/830640';

  async function load() {
    if (D.loading) return; D.loading = true;
    try {
      const [d, m] = await Promise.all([api('/api/dev/setup'), api('/api/mods').catch(() => ({ mods: [] }))]);
      D.d = d; D.mods = [].concat(m.mods || []).filter(x => x.kind === 'project');
      render();
    } catch (e) {
      $('#devPrep').innerHTML = `<div class="note err">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    } finally { D.loading = false; }
  }

  const mono = s => `<span class="mono">${esc(s)}</span>`;
  const st = (k, n) => `<span class="st ${k}">${k === 'ok' ? ic('ok') : k === 'warn' ? '!' : n}</span>`;
  const btn = (id, key, cls = '', extra = '') => `<button class="btn sm ${cls}" data-dv="${id}" ${extra}>${t(key)}</button>`;
  const link = (href, key, cls = '') => `<a class="btn sm ${cls}" href="${href}">${t(key)}</a>`;
  const fmtD = iso => iso ? fmtDate(iso) : '—';

  /* ---------------- getting ready: one row per step, the text says what to do ---------------- */
  function steps() {
    const d = D.d, rows = [];
    const add = (state, n, title, text, acts = '', more = '', na = false) => rows.push(`<div class="dev-step ${na ? 'na' : ''}">${st(state, n)}<div><b>${title}</b><div class="d">${text}</div></div><div class="acts">${acts}</div>${more ? `<div class="more">${more}</div>` : ''}</div>`);

    // 1. Steam + the game
    if (d.game.dir) add(d.game.diag ? 'ok' : 'warn', 1, t('dv.s1'), t('dv.s1.ok', { p: mono(d.game.dir) }) + (d.game.diag ? '' : ' ' + t('dv.s1.noDiag')));
    else if (!d.steam.installed) add('todo', 1, t('dv.s1'), t('dv.s1.noSteam'), `<a class="btn sm filled" href="https://store.steampowered.com/about/" target="_blank" rel="noopener">${t('dv.getSteam')}</a>`);
    else add('todo', 1, t('dv.s1'), t('dv.s1.noGame'), link(STEAM_DAYZ, 'dv.installDayZ', 'filled') + btn('settings', 'dv.setPath', 'text'));

    // 2. DayZ Tools
    if (!d.tools.dir) add('todo', 2, t('dv.s2'), t('dv.s2.no'), link(STEAM_TOOLS, 'dv.installTools', 'filled') + btn('settings', 'dv.setPath', 'text'));
    else if (!d.tools.workDrive) add('warn', 2, t('dv.s2'), t('dv.s2.broken', { p: mono(d.tools.dir) }), link(STEAM_TOOLS, 'dv.repairTools'));
    else add('ok', 2, t('dv.s2'), t('dv.s2.ok', { p: mono(d.tools.dir) }));

    // a running job of this page: its button turns into "running… n%" that opens the log again
    const running = k => (typeof status !== 'undefined' && status && status.jobs || []).find(j => j.state === 'running' && j.key === k);
    const busy = (k, key) => { const j = running(k); return j ? `<button class="btn sm tonal" data-job-open="${esc(j.id)}"><span class="spin" style="display:inline-flex">${ic('spin')}</span><span>${t(key)}${j.progress != null ? ' ' + Math.floor(j.progress) + '%' : ''}</span></button>` : null; };
    const prog = k => { const j = running(k); return j && j.progress != null ? `<div class="dev-prog"><span style="width:${Math.max(2, j.progress)}%"></span></div>` : ''; };
    const elsewhereHint = `<div class="dim" style="font-size:12px">${t('dv.s4.elsewhere')} <button class="btn sm text" data-dv="driveForm" style="height:24px;padding:0 6px">${t('dv.s4.pick')}</button></div>`;

    // 3. Work drive
    const drv = d.drive, L = drv.letter + ':';
    const noTools = !d.tools.dir || !d.tools.workDrive;
    if (noTools) add('todo', 3, t('dv.s3'), t('dv.s3.needTools'), '', '', true);
    else if (running('workdrive')) add('todo', 3, t('dv.s3'), t('dv.s3.running'), busy('workdrive', 'dv.s3.busy'));
    else if (drv.elsewhere) add('warn', 3, t('dv.s3'), t('dv.s3.elsewhere', { l: L, p: mono(drv.mountedTo), f: mono(drv.folder || '—') }), btn('driveForm', 'dv.s3.change'));
    else if (drv.mounted) add('ok', 3, t('dv.s3'), t('dv.s3.ok', { l: L, p: mono(drv.folder) }), btn('unmount', 'dv.unmount', 'text') + btn('driveForm', 'dv.s3.change', 'text'));
    else if (drv.folder) add('warn', 3, t('dv.s3'), t('dv.s3.notMounted', { l: L, p: mono(drv.folder) }), btn('mount', 'dv.mount', 'filled') + btn('driveForm', 'dv.s3.change', 'text'));
    else add('todo', 3, t('dv.s3'), t('dv.s3.none'), '', driveForm(drv.suggested, 'P'));

    // 4. Vanilla data on the work drive
    const ready3 = !noTools && drv.folder;
    if (!ready3) add('todo', 4, t('dv.s4'), t('dv.s4.needDrive'), '', '', true);
    else if (!d.game.dir) add('todo', 4, t('dv.s4'), t('dv.s4.needGame'), '', '', true);
    else if (running('extract')) add('todo', 4, t('dv.s4'), t('dv.s4.running', { p: mono(drv.folder) }), busy('extract', 'dv.s4.busy'), prog('extract'));
    else if (d.data.partial) add('warn', 4, t('dv.s4'), t('dv.s4.partial', { p: mono(drv.folder) }), btn('extract', 'dv.extract', 'filled'), elsewhereHint);
    else if (!d.data.has) add('todo', 4, t('dv.s4'), t('dv.s4.none', { p: mono(drv.folder) }), btn('extract', 'dv.extract', 'filled'), elsewhereHint);
    else if (d.data.outdated) add('warn', 4, t('dv.s4'), t('dv.s4.old', { a: fmtD(d.data.at), g: fmtD(d.data.gameAt) }), btn('extract', 'dv.extractUpd', 'filled'));
    else add('ok', 4, t('dv.s4'), t('dv.s4.ok', { a: fmtD(d.data.at), p: mono(drv.folder) }), btn('extract', 'dv.extractUpd', 'text'));

    // 5. Signing keys
    if (!d.tools.dir) add('todo', 5, t('dv.s5'), t('dv.s5.needTools'), '', '', true);
    else if (!d.keys.has) add('todo', 5, t('dv.s5'), t('dv.s5.no'), `<button class="btn sm filled" data-act="keys">${t('dv.s5.make')}</button>`);
    else add('ok', 5, t('dv.s5'), t('dv.s5.ok', { p: mono(d.keys.dir) }));

    // 6. First mod
    const n = d.projects.length;
    if (n) {
      const off = d.projects.filter(p => !p.onDrive && drv.folder).length;
      add(off ? 'warn' : 'ok', 6, t('dv.s6'), t('dv.s6.ok', { n }) + (off ? ' ' + t('dv.s6.notOnDrive', { n: off, l: L }) : ''), off ? btn('linkDrive', 'dv.s6.link') : '');
    } else add('todo', 6, t('dv.s6'), d.found.length ? t('dv.s6.found', { n: d.found.length }) : t('dv.s6.none'), (drv.folder ? btn('new', 'dev.newMod', 'filled') : '') + btn('addOwn', 'dv.s6.own', 'text'));

    // 7. Steam account for the Workshop
    if (d.steam.user) add('ok', 7, t('dv.s7'), t('dv.s7.ok', { u: esc(d.steam.user) }));
    else add('todo', 7, t('dv.s7'), t('dv.s7.no'), btn('settings', 'dv.s7.set'));
    return rows;
  }

  function driveForm(folder, letter) {
    const letters = 'PQRSTUVWXYZ'.split('').map(l => `<option ${l === letter ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="row" style="align-items:flex-end">
        <div class="field" style="flex:1;min-width:260px"><label>${t('dv.folder')}</label><div class="pathin"><input type="text" id="dvFolder" spellcheck="false" value="${esc(folder || '')}"><button class="btn" data-browse="#dvFolder">${ic('folder')}</button></div></div>
        <div class="field" style="width:90px"><label>${t('dv.letter')}</label><select id="dvLetter">${letters}</select></div>
        <button class="btn filled" data-dv="mountNew">${t('dv.mountNew')}</button></div>
      <div class="dim" style="font-size:12px;margin-top:6px">${t('dv.folderH')}</div>`;
  }

  function render() {
    const d = D.d, rows = steps();
    const todo = rows.filter(r => !r.includes('st ok')).length;
    $('#devPrep').innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">${t('dv.title')}</h2>
        <span class="tag ${todo ? 'warn' : 'ok'}">${todo ? t('dv.left', { n: todo }) : t('dv.allOk')}</span></div>
      ${d.windows ? '' : `<div class="note mt">${ic('alert')}<span>${t('dv.notWindows')}</span></div>`}
      <details ${todo ? 'open' : ''}><summary class="dim" style="cursor:pointer;font-size:12.5px;margin-top:8px">${t(todo ? 'dv.intro' : 'dv.show')}</summary><div class="dev-steps">${rows.join('')}</div></details>`;
    renderMods();
    wire($('#v-dev'));
  }

  /* ---------------- my mods ---------------- */
  function renderMods() {
    const d = D.d, byName = Object.fromEntries((d.projects || []).map(p => [p.name, p]));
    $('#devFound').innerHTML = d.found.length ? `<div class="note info mt">${ic('info')}<span>${t('dv.found', { l: d.drive.letter + ':' })}</span></div>
      <div class="list">${d.found.map(f => `<div class="it"><b class="mono" style="flex:1">${esc(f.name)}</b><span class="dim mono" style="font-size:11.5px">${esc(f.path)}</span><button class="btn sm" data-imp="${esc(f.name)}" data-path="${esc(f.path)}">${t('dv.import')}</button></div>`).join('')}</div>` : '';
    $('#devList').innerHTML = D.mods.length ? `<div class="list">${D.mods.map(m => {
      const p = byName[m.name] || {};
      return `<div class="it" style="flex-wrap:wrap;row-gap:8px">
        <label class="switch sm"><input type="checkbox" data-dtg="${esc(m.name)}" ${m.enabled !== false ? 'checked' : ''}><span class="tr"></span><span class="th"></span></label>
        <div style="flex:1 1 200px;min-width:0"><b class="mono">${esc(m.name)}</b><div class="dim mono" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(m.source || '')}">${esc(m.source || '')}</div></div>
        <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center;margin-left:auto">
        ${checkTag(m.name)}
        <button class="tag ${m.serverOnly ? 'warn' : ''}" data-dso="${esc(m.name)}" data-so="${m.serverOnly ? '1' : '0'}" style="border:0;cursor:pointer" title="${esc(t('dev.serverOnlyTip'))}">${m.serverOnly ? '-serverMod' : '-mod'}</button>
        ${m.name === D.building ? `<span class="tag info">${t('mods.building')}</span>` : m.installed ? `<span class="tag ok">${t('mods.built')}</span>` : `<span class="tag err">${t('mods.notBuilt')}</span>`}
        ${d.drive.folder ? (p.onDrive ? `<span class="tag info" title="${esc(t('dv.onDriveT'))}">${esc(d.drive.letter)}:</span>` : '') : ''}
        <button class="btn sm" data-ws="${esc(m.name)}">${ic('cloud')}<span>Workshop</span></button>
        <button class="btn sm text" data-ddel="${esc(m.name)}" title="${esc(t('b.delete'))}" style="color:var(--err)">${ic('trash')}</button></div></div>`;
    }).join('')}</div>` : `<div class="empty">${t('dev.none')}</div>`;
    $$('[data-dtg]').forEach(el => el.onchange = async () => { try { await api('/api/mods/toggle', { name: el.dataset.dtg, enabled: el.checked }); load(); } catch (e) { toast(e.message, 'err'); } });
    $$('[data-dso]').forEach(b => b.onclick = async () => { try { toast(msgOf(await api('/api/mods/serveronly', { name: b.dataset.dso, serverOnly: b.dataset.so !== '1' })), 'ok'); load(); } catch (e) { toast(e.message, 'err'); } });
    $$('[data-ddel]').forEach(b => b.onclick = async () => {
      if (!await confirmBox(t('dev.delQ'), `<span class="mono">${esc(b.dataset.ddel)}</span><br>${t('dev.delD')}`, t('b.delete'), true)) return;
      try { await api('/api/mods/remove', { name: b.dataset.ddel, deleteFiles: false }); load(); } catch (e) { toast(e.message, 'err'); }
    });
    $$('[data-imp]').forEach(b => b.onclick = async () => { try { toast(msgOf(await api('/api/dev/import', { name: b.dataset.imp, path: b.dataset.path })), 'ok'); load(); pollStatus(); } catch (e) { toast(e.message, 'err'); } });
    $$('[data-ws]').forEach(b => b.onclick = () => workshop(b.dataset.ws));
    $$('[data-chk]').forEach(b => b.onclick = () => showChecks(b.dataset.chk));
    renderDiag();
  }

  /* ---------------- config.cpp checks ---------------- */
  const checkText = i => t('mc.' + i.key, { d: esc(i.detail || '') });
  function checkTag(name) {
    const list = (D.d.checks || {})[name] || [];
    const err = list.filter(i => i.error).length, warn = list.length - err;
    if (!list.length) return `<span class="tag ok" title="${esc(t('mc.allOk'))}">config.cpp ✓</span>`;
    return `<button class="tag ${err ? 'err' : 'warn'}" data-chk="${esc(name)}" style="border:0;cursor:pointer">${err ? t('mc.errors', { n: err }) : t('mc.warns', { n: warn })}</button>`;
  }
  function showChecks(name) {
    const list = (D.d.checks || {})[name] || [];
    modal({ title: `config.cpp · ${esc(name)}`, no: t('b.close'),
      body: `<div class="ws-issues">${list.map(i => `<div class="note ${i.error ? 'err' : ''}">${ic('alert')}<span>${checkText(i)}</span></div>`).join('')}</div>
        <div class="dim" style="font-size:12.5px">${t('mc.hint')}</div>` });
  }

  /* ---------------- script debugging (DayZDiag) ---------------- */
  function renderDiag() {
    const d = D.d, g = d.diag || {}, on = g.server || g.client;
    const running = (typeof status !== 'undefined' && status && status.jobs || []).find(j => j.state === 'running' && j.key === 'diag');
    const state = running ? `<span class="tag warn">${t('dv.dbgStarting')}</span>` : on ? `<span class="tag ok">${t('dv.dbgOn', { s: g.server ? '✓' : '✗', c: g.client ? '✓' : '✗' })}</span>` : '';
    $('#devDiag').innerHTML = `<div class="dim" style="font-size:12.5px;line-height:1.55">${t('dv.dbgD')}</div>
      <ol class="dim" style="font-size:12.5px;line-height:1.6;margin:8px 0 0;padding-left:18px">${t('dv.dbgSteps')}</ol>
      ${d.game.diag ? '' : `<div class="note err mt">${ic('alert')}<span>${t('dv.dbgNoDiag')}</span></div>`}
      ${d.running ? `<div class="note mt">${ic('alert')}<span>${t('dv.dbgStopServer')}</span></div>` : ''}
      <div class="row mt" style="gap:8px;flex-wrap:wrap;align-items:center">
        ${running ? `<button class="btn sm tonal" data-job-open="${esc(running.id)}"><span class="spin" style="display:inline-flex">${ic('spin')}</span><span>${t('dv.dbgStarting')}</span></button>`
          : on ? `<button class="btn sm danger" data-dv="diagStop">${t('dv.dbgStop')}</button>`
          : `<button class="btn sm filled" data-dv="diagStart" ${d.running || !d.game.diag ? 'disabled' : ''}>${t('dv.dbgStart')}</button><button class="btn sm" data-dv="diagServer" ${d.running || !d.game.diag ? 'disabled' : ''}>${t('dv.dbgServerOnly')}</button>`}
        ${state}<span class="sp" style="flex:1"></span><button class="btn sm text" data-dv="logs">${t('dv.dbgLogs')}</button></div>`;
    wire($('#devDiag'));
  }

  /* ---------------- actions ---------------- */
  const job = async (url, body) => {
    try { const r = await api(url, body || {}); if (r.jobId) openJob(r.jobId); else toast(msgOf(r), 'ok'); pollStatus(); setTimeout(load, 800); }
    catch (e) { toast(e.message, 'err'); }
  };
  function wire(root) {
    root.querySelectorAll('[data-dv]').forEach(b => b.onclick = () => act(b.dataset.dv));
    root.querySelectorAll('[data-job-open]').forEach(b => b.onclick = () => openJob(b.dataset.jobOpen));
  }
  async function act(a) {
    const d = D.d;
    if (a === 'mount') return job('/api/dev/drive/mount', { folder: d.drive.folder, letter: d.drive.letter });
    if (a === 'mountNew') {
      const folder = $('#dvFolder').value.trim(); if (!folder) { toast(t('dv.folderNeed'), 'err'); return; }
      return job('/api/dev/drive/mount', { folder, letter: $('#dvLetter').value });
    }
    if (a === 'driveForm') {
      const ok = await modal({ title: t('dv.s3'), yes: t('dv.mountNew'), body: `<div class="dim" style="font-size:13px;margin-bottom:10px">${t('dv.changeD')}</div>` + driveForm(d.drive.folder || d.drive.suggested, d.drive.letter).replace(/<button class="btn filled" data-dv="mountNew">[^<]*<\/button>/, '') });
      if (!ok) return;
      return job('/api/dev/drive/mount', { folder: $('#dvFolder').value.trim(), letter: $('#dvLetter').value });
    }
    if (a === 'unmount') { if (await confirmBox(t('dv.unmountQ', { l: d.drive.letter + ':' }), t('dv.unmountD'), t('dv.unmount'))) job('/api/dev/drive/unmount'); return; }
    if (a === 'extract') {
      const first = !d.data.has;
      if (await confirmBox(t(first ? 'dv.extractQ' : 'dv.extractUpdQ'), t(first ? 'dv.extractD' : 'dv.extractUpdD', { p: esc(d.drive.folder) }), t(first ? 'dv.extract' : 'dv.extractUpd'))) job('/api/dev/drive/extract');
      return;
    }
    if (a === 'linkDrive') return job('/api/dev/drive/link');
    if (a === 'new') return newMod();
    if (a === 'addOwn') { const x = $('.dev-add'); x.open = true; x.scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#devName').focus(); return; }
    if (a === 'settings') { show('settings'); return; }
    if (a === 'logs') { show('logs'); return; }
    if (a === 'cycle') {
      if (typeof status !== 'undefined' && status && status.mode !== 'dev') {
        if (!await confirmBox(t('dev.clientNeedDevT'), t('dv.cycleNeedDevD'), t('dv.switchDevCycle'))) return;
        try { await api('/api/mode', { mode: 'dev' }); pollStatus(); } catch (e) { toast(e.message, 'err'); return; }
        job('/api/dev/cycle');
        return;
      }
      if (await confirmBox(t('dv.cycleQ'), t(d.running ? 'dv.cycleRestartD' : 'dv.cycleStartD'), t('b.run'))) job('/api/dev/cycle');
      return;
    }
    if (a === 'diagStart' || a === 'diagServer') return job('/api/dev/diag/start', { client: a === 'diagStart' });
    if (a === 'diagStop') { try { toast(msgOf(await api('/api/dev/diag/stop', {})), 'ok'); load(); } catch (e) { toast(e.message, 'err'); } return; }
  }

  async function newMod() {
    const d = D.d;
    if (!d.drive.folder) { toast(t('err.noWorkDrive'), 'err'); return; }
    const ok = await modal({ title: t('dev.newMod'), yes: t('dv.create'),
      body: `<div class="field"><label>${t('dv.modName')}</label><input type="text" id="nmName" class="mono" placeholder="MyMod" maxlength="40" spellcheck="false"></div>
        <div class="field mt"><label>${t('dv.author')}</label><input type="text" id="nmAuthor" maxlength="60"></div>
        <div class="dim" style="font-size:12.5px;margin-top:10px;line-height:1.5">${t('dv.newD', { p: mono(d.drive.folder + '\\…'), l: d.drive.letter + ':' })}</div>`,
      onOpen: () => setTimeout(() => $('#nmName').focus(), 50) });
    if (!ok) return;
    try { const r = await api('/api/dev/template', { name: $('#nmName').value.trim(), author: $('#nmAuthor').value.trim() }); toast(t('msg.devCreated') + ': ' + r.dir, 'ok'); load(); pollStatus(); }
    catch (e) { toast(e.message, 'err'); }
  }

  /* ---------------- Workshop ---------------- */
  const VIS = [[2, 'ws.v.hidden'], [3, 'ws.v.unlisted'], [1, 'ws.v.friends'], [0, 'ws.v.public']];
  async function workshop(name) {
    let w; try { w = await api('/api/dev/workshop?name=' + encodeURIComponent(name)); } catch (e) { toast(e.message, 'err'); return; }
    const issues = w.issues.map(i => `<div class="note ${i.blocking ? 'err' : ''}">${ic('alert')}<span>${t('ws.i.' + i.key)}${i.detail ? ` <span class="mono">${esc(i.detail)}</span>` : ''}</span></div>`).join('');
    const page = w.id ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${encodeURIComponent(w.id)}` : null;
    const form = () => ({ name: w.name, title: $('#wsTitle').value, description: $('#wsDesc').value, preview: $('#wsPrev').value, id: $('#wsId').value, visibility: +$('#wsVis').value });
    const blocked = w.issues.some(i => i.blocking && i.key !== 'wsNoTitle');
    const ok = await modal({ title: `Workshop · ${esc(w.name)}`, yes: t(w.id ? 'ws.update' : 'ws.publish'), wide: true,
      body: `<div class="ws-form">
        <div class="note info" style="margin-bottom:12px">${ic('info')}<span>${w.id ? t('ws.existing', { id: esc(w.id), d: w.lastUpload ? fmtDate(w.lastUpload) : '—' }) + (page ? ` <a href="${page}" target="_blank" rel="noopener">${t('ws.open')}</a>` : '') : t('ws.new')}</span></div>
        ${issues ? `<div class="ws-issues">${issues}</div>` : ''}
        <div class="grid g2" style="gap:10px 14px">
          <div class="field"><label>${t('ws.title')}</label><input type="text" id="wsTitle" maxlength="128" value="${esc(w.title || '')}"></div>
          <div class="field"><label>${t('ws.vis')}</label><select id="wsVis">${VIS.map(([v, k]) => `<option value="${v}" ${v === w.visibility ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label>${t('ws.desc')}</label><textarea id="wsDesc" placeholder="${esc(t('ws.descH'))}">${esc(w.description || '')}</textarea></div>
        <div class="grid g2" style="gap:10px 14px">
          <div class="field"><label>${t('ws.preview')}</label><input type="text" id="wsPrev" class="mono" spellcheck="false" placeholder="C:\\…\\preview.png" value="${esc(w.preview || '')}"><div class="dim" style="font-size:12px;margin-top:4px">${t('ws.previewH')}</div></div>
          <div class="field"><label>${t('ws.id')}</label><input type="text" id="wsId" class="mono" spellcheck="false" placeholder="${esc(t('ws.idH'))}" value="${esc(w.id || '')}"></div>
        </div>
        <div class="field"><label>${t('ws.note')}</label><input type="text" id="wsNote" maxlength="500" placeholder="${esc(t('ws.noteH'))}"></div>
        <div class="dim" style="font-size:12px;line-height:1.5">${t('ws.how', { u: esc(w.user || '—'), p: mono(w.dir) })}</div>
        <div class="row" style="justify-content:flex-start;margin-top:12px"><button class="btn sm" id="wsSaveOnly">${t('ws.saveOnly')}</button></div>
      </div>`,
      onOpen: () => {
        $('#wsSaveOnly').onclick = async () => {
          try { await api('/api/dev/workshop/save', form()); toast(t('ws.saved'), 'ok'); $('#mNo').click(); } catch (e) { toast(e.message, 'err'); }
        };
        if (blocked) { $('#mYes').disabled = true; $('#mYes').title = t('ws.blocked'); }
      } });
    $('#mYes').disabled = false; $('#mYes').title = '';
    if (!ok) return;
    const body = form(), note = $('#wsNote').value;
    try { await api('/api/dev/workshop/save', body); } catch (e) { toast(e.message, 'err'); return; }
    if (!w.id && body.visibility === 0 && !await confirmBox(t('ws.publicQ'), t('ws.publicD'), t('ws.publish'))) return;
    job('/api/dev/workshop/upload', { name: w.name, changeNote: note });
  }

  /* ---------------- wiring ---------------- */
  const wb = async () => { try { toast(msgOf(await api('/api/dev/workbench', {})), 'ok'); } catch (e) { toast(e.message, 'err'); } };
  $('#devWb').onclick = wb; $('#devWb2').onclick = wb;
  $('#devReload').onclick = load;
  $('#devNew').onclick = newMod;
  $('#devAdd').onclick = async () => {
    const name = $('#devName').value.trim(), source = $('#devSrc').value.trim();
    if (!name || !source) { toast(t('dev.fill'), 'err'); return; }
    try { toast(msgOf(await api('/api/mods/project', { name, source })), 'ok'); $('#devName').value = ''; $('#devSrc').value = ''; load(); pollStatus(); }
    catch (e) { toast(e.message, 'err'); }
  };

  const prevView = window.onShowView;
  window.onShowView = v => { if (prevView) prevView(v); if (v === 'dev') load(); };
  // a finished job (mount, extraction, build, upload) changes what this page shows
  let lastJob = '';
  const prevNav = window.onStatusNav;
  window.onStatusNav = s => {
    if (prevNav) prevNav(s);
    const j = (s.jobs || [])[0], sig = j ? j.id + j.state + (j.step || '') : '';
    D.building = j && j.state === 'running' ? j.step : null;
    if (sig !== lastJob) { const had = lastJob; lastJob = sig; if (had && view === 'dev') load(); }
    else if (j && j.state === 'running' && view === 'dev' && D.d && !$('#modal').classList.contains('on')) render();
  };
  try { if (localStorage.getItem('warden.view') === 'dev') load(); } catch (e) { }
})();
