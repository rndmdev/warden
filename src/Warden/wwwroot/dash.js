// Warden - dashboard: facts line, "needs attention", disk tile, activity feed, in-game chat
'use strict';
(() => {
  const agoShort = iso => {
    if (!iso) return '—';
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 90) return t('ago.now');
    if (s < 3600) return t('ago.min', { n: Math.round(s / 60) });
    if (s < 86400) return t('ago.h', { n: Math.round(s / 3600) });
    return t('ago.d', { n: Math.round(s / 86400) });
  };
  const until = iso => {
    const s = Math.max(0, (new Date(iso) - Date.now()) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h ? `${h}:${String(m).padStart(2, '0')}` : t('ago.minOnly', { n: m });
  };
  const hhmm = iso => new Date(iso).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });

  /* ---------------- hero facts + mode chip ---------------- */
  function facts(s) {
    const f = [];
    if (s.server) f.push(`<span>${t('k.uptime')} <b>${fmtDur(s.server.uptimeSec)}</b></span>`);
    f.push(`<a href="#" data-go="players">${t('f.online')} <b>${s.server ? (s.players || []).length : '—'} / ${s.maxPlayers || '—'}</b></a>`);
    f.push(`<span>${t('k.map')} <b>${esc((s.template || '—').replace('dayzOffline.', ''))}</b></span>`);
    if (s.server && s.nextRestart) f.push(`<span>${t('f.restart')} <b>${until(s.nextRestart)}</b> (${hhmm(s.nextRestart)})</span>`);
    const addr = s.address ? `${s.address}:${s.port}` : null;
    f.push(addr ? `<span>${t('f.addr')} <span class="addr">${esc(addr)}</span> <button class="btn sm text" data-copy-addr="${esc(addr)}">${t('pl.copy')}</button><button class="btn sm text" data-addr title="${esc(t('f.addrEdit'))}">✎</button></span>`
      : `<span>${t('f.addr')} <button class="btn sm text" data-addr>${t('f.addrSet')}</button></span>`);
    $('#dFacts').innerHTML = f.join('');
    $$('#dFacts [data-go]').forEach(a => a.onclick = e => { e.preventDefault(); show(a.dataset.go); });
    $$('#dFacts [data-copy-addr]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copyAddr); toast(t('pl.copied'), 'ok'); } catch (e) { toast(b.dataset.copyAddr); } });
    $$('#dFacts [data-addr]').forEach(b => b.onclick = () => editAddress(s));
    const m = $('#dMode'); const dev = s.mode === 'dev';
    m.textContent = dev ? 'DEV' : 'NORMAL'; m.className = 'chip ' + (dev ? 'dev' : '');
    if (s.server || !$('#dStateSub').textContent) $('#dStateSub').textContent = s.hostname || '';
  }

  async function editAddress(s) {
    const ok = await modal({ title: t('f.addrT'), yes: t('b.save'),
      body: `<div class="dim" style="font-size:13px;line-height:1.5;margin-bottom:10px">${t('f.addrD', { p: s.port })}</div>
        <div class="field"><label>${t('f.addrL')}</label><div class="row nw" style="gap:8px"><input type="text" id="adIn" class="mono" style="flex:1" placeholder="185.12.44.7 / play.myserver.com" value="${esc(s.address || '')}"><button class="btn" id="adIp">${t('f.addrMine')}</button></div></div>
        <div class="dim" id="adHint" style="font-size:12.5px;margin-top:8px;line-height:1.5"></div>`,
      onOpen: () => {
        $('#adIp').onclick = async () => {
          $('#adIp').disabled = true;
          try { const r = await (await fetch('https://api.ipify.org?format=json', { cache: 'no-store' })).json(); $('#adIn').value = r.ip; $('#adHint').innerHTML = t('f.addrHome', { p: s.port, q: s.port + 3 }); }
          catch (e) { toast(t('f.addrFail'), 'err'); } finally { $('#adIp').disabled = false; }
        };
      } });
    if (!ok) return;
    try { await api('/api/address', { address: $('#adIn').value.trim() }); toast(t('ws.saved'), 'ok'); pollStatus(); } catch (e) { toast(e.message, 'err'); }
  }

  /* ---------------- needs attention ---------------- */
  function attention(s) {
    const it = [];
    const add = (cls, icon, title, sub, btn) => it.push({ cls, icon, title, sub, btn });
    if (s.setupNeeded) add('info', 'info', t('att.setup'), t('att.setupD'), `<button class="btn sm filled" data-att="setup">${t('wz.open')}</button>`);
    if (s.crashLoop) add('err', 'alert', t('st.crashLoop'), t('st.crashLoopD'), `<button class="btn sm" data-att="logs">${t('nav.logs')}</button>`);
    else if (s.crashesToday) add('err', 'alert', t('att.crashes', { n: s.crashesToday }), t('att.crashesD'), `<button class="btn sm text" data-att="logs">${t('nav.logs')}</button>`);
    const last = k => (s.jobs || []).find(j => j.key === k);
    const bj = last('build'), mj = last('updateMods');
    const building = bj && bj.state === 'running', updating = mj && mj.state === 'running';
    if (building) add('info', 'hammer', bj.total ? t('att.building', { i: bj.index, n: bj.total }) : t('job.build'), esc(bj.step || ''), '');
    if (updating) add('info', 'cloud', mj.total ? t('att.updating', { i: mj.index, n: mj.total }) : t('job.updateMods'), esc(mj.step || ''), '');
    else for (const f of (mj && mj.failedMods) || [])
      add('err', 'cloud', t('att.modFailed', { m: esc(f.name) }), t('mf.' + f.reason), `<a class="btn sm" href="https://steamcommunity.com/sharedfiles/filedetails/?id=${encodeURIComponent(f.id)}" target="_blank" rel="noopener">${t('att.modPage')}</a>`);
    const mu = s.modUpdates && s.modUpdates.updates ? [].concat(s.modUpdates.updates) : [];
    if (mu.length && !updating) add('warn', 'cloud', t('att.mods', { n: mu.length }), esc(mu.map(u => u.name).join(', ')), `<button class="btn sm filled" data-act="update-mods" data-confirm="cf.updateMods">${t('att.update')}</button>`);
    const v = s.versions || {}, sv = v.server || {}, lt = v.latest, cl = v.client;
    const short = x => String(x || '').split('.').slice(0, 3).join('.');
    const wu = s.wardenUpdate;
    if (wu && wu.available && wu.latest) add('info', 'download', t('att.warden', { v: esc(wu.latest.version) }), `v${esc(wu.current)} → v${esc(wu.latest.version)}`,
      wu.canApply ? `<button class="btn sm filled" data-att="warden-update" ${wu.busy ? 'disabled' : ''}>${t('att.update')}</button>`
        : `<button class="btn sm text" data-att="updates">${t('nav.updates')}</button>`);
    if (lt && sv.build && String(lt.build) !== String(sv.build)) add('info', 'download', t('att.dayz'), `${esc(sv.build)} → ${esc(lt.build)}`, `<button class="btn sm" data-act="update-server" data-confirm="cf.updateServer">${t('t.updateServer')}</button>`);
    else if (cl && cl.version && sv.version && short(cl.version) !== short(sv.version)) add('warn', 'alert', t('att.mismatch'), `${esc(sv.version)} / ${esc(cl.version)}`, `<button class="btn sm text" data-att="updates">${t('nav.updates')}</button>`);
    if (s.vanillaMission) add('warn', 'alert', t('att.vanillaMission'), t('att.vanillaMissionD'), `<button class="btn sm" data-att="own">${t('lt.ownMission')}</button>`);
    else {
      const vm = (s.vanillaChanges || 0) + (s.vanillaMore ? Object.values(s.vanillaMore).reduce((a, b) => a + b, 0) : 0);
      if (vm) add('info', 'cloud', t('att.vanilla', { n: vm }), t('att.vanillaD'), `<button class="btn sm text" data-att="updates">${t('att.review')}</button>`);
    }
    const um = s.unbuiltMods || [];
    if (um.length && !building) add('info', 'hammer', t('att.unbuilt', { n: um.length }), esc(um.join(', ')), `<button class="btn sm" data-act="build">${t('t.build')}</button>`);
    if (s.diskFree != null && s.diskFree < 10 * 1073741824) add(s.diskFree < 3 * 1073741824 ? 'err' : 'warn', 'db', t('att.disk', { s: fmtBytes(s.diskFree) }), t('att.diskD'), `<button class="btn sm text" data-att="logs">${t('att.clean')}</button>`);
    if (!s.setupNeeded && !s.address) add('info', 'link', t('att.addr'), t('att.addrD'), `<button class="btn sm text" data-att="addr">${t('f.addrSet')}</button>`);
    $('#attCount').textContent = it.length || '';
    $('#attCount').className = 'tag ' + (it.some(x => x.cls === 'err') ? 'err' : it.length ? 'warn' : '');
    $('#attCount').style.display = it.length ? '' : 'none';
    $('#attList').innerHTML = it.length ? it.map(x => `<div class="it"><span class="ic ${x.cls}">${ic(x.icon)}</span><div style="flex:1;min-width:0"><b>${x.title}</b><div class="dim" style="font-size:12px;overflow:hidden;text-overflow:ellipsis">${x.sub}</div></div>${x.btn}</div>`).join('')
      : `<div class="it"><span class="ic ok">${ic('ok')}</span><div style="flex:1"><b>${t('att.ok')}</b><div class="dim" style="font-size:12px">${t('att.okD')}</div></div></div>`;
    $$('#attList [data-att]').forEach(b => b.onclick = () => {
      const a = b.dataset.att;
      if (a === 'setup') window.openSetup && window.openSetup();
      else if (a === 'warden-update') window.startWardenUpdate && window.startWardenUpdate();
      else if (a === 'own') window.lootOpen && window.lootOpen('own');
      else if (a === 'addr') editAddress(s);
      else show(a);
    });
  }

  /* ---------------- tiles ---------------- */
  function tiles(s) {
    $('#tDisk').innerHTML = s.diskFree != null ? fmtBytes(s.diskFree).replace(/ (\w+)$/, '<small> $1</small>') : '—';
    const lb = s.lastBackup;
    $('#tDiskSub').innerHTML = (lb ? t('tile.lastBk', { a: agoShort(lb.created) }) : t('tile.noBk')) + ` · <a href="#" id="tBkNow">${t('dq.backup')}</a>`;
    $('#tBkNow').onclick = e => { e.preventDefault(); backupNow(); };
  }
  async function backupNow() {
    try { const r = await api('/api/backups/create', { reason: 'manual' }); toast(msgOf(r), 'ok'); pollStatus(); } catch (e) { toast(e.message, 'err'); }
  }
  $('#tPlTile').onclick = () => show('players');

  /* ---------------- quick menu ---------------- */
  $('#dMore').onclick = e => { e.stopPropagation(); $('#dMoreMenu').classList.toggle('on'); };
  document.addEventListener('click', () => $('#dMoreMenu').classList.remove('on'));
  $$('#dMoreMenu [data-dq]').forEach(b => b.onclick = () => {
    const a = b.dataset.dq;
    if (a === 'backup') backupNow();
    else if (a === 'check') act('check-update');
    else if (a === 'doctor') act('doctor');
    else if (a === 'folder') act('open-folder');
  });
  $('#dMode').onclick = () => show('dev');

  /* ---------------- activity feed ---------------- */
  const FEED = { start: 'ok', stop: '', crash: 'err', restart: 'info', backup: 'info', job: 'info', jobFailed: 'err', admin: 'warn', message: '', update: 'warn', join: 'ok', leave: '', kick: 'err' };
  window.onStatsDash = st => {
    const f = st.feed || [], today = new Date().toDateString();
    $('#dFeed').innerHTML = f.length ? f.map(i => {
      const d = new Date(i.time);
      const tm = d.toDateString() === today ? hhmm(i.time) : d.toLocaleDateString(loc(), { day: '2-digit', month: '2-digit' });
      return `<div class="it"><span class="tm">${tm}</span><span class="tag ${FEED[i.kind] || ''}">${t('feed.' + i.kind)}</span><span class="tx" title="${esc(i.text)}">${esc(i.text)}</span></div>`;
    }).join('') : `<div class="empty">${t('feed.none')}</div>`;
  };

  window.onStatusDash = s => { facts(s); attention(s); tiles(s); chatState(s); renderOnline(s); renderTarget(); };

  /* ---------------- in-game chat + online players ---------------- */
  const C = { last: 0, lines: [], filter: 'all', state: 'off', to: null };
  try { const f = localStorage.getItem('warden.chatFilter'); if (f) C.filter = f; } catch (e) { }
  function chatState(s) {
    const why = !s.server ? t('chat.off') : s.mode === 'dev' || s.runningMode === 'dev' ? t('chat.dev') : s.chat === 'ok' ? t('chat.live') : t('chat.connecting');
    $('#chatSrc').textContent = why;
    C.state = s.chat;
  }
  function renderTarget() {
    const box = $('#chatTarget'), inp = $('#sayText');
    if (!box || !inp) return;
    if (C.to) {
      box.style.display = '';
      box.innerHTML = `<span>${t('chat.toLabel')}</span><b>${esc(C.to.name)}</b><button type="button" class="x" id="chatTargetClr" title="${esc(t('chat.toAll'))}">×</button>`;
      $('#chatTargetClr').onclick = () => { C.to = null; renderTarget(); renderOnline(status); };
      inp.placeholder = t('chat.phTo', { n: C.to.name });
    } else {
      box.style.display = 'none';
      box.innerHTML = '';
      inp.placeholder = t('chat.ph');
    }
  }
  function renderOnline(s) {
    const cnt = $('#chatOnlineCount'), box = $('#chatPlayers');
    if (!cnt || !box || !s) return;
    const pl = s.server ? (s.players || []) : [];
    const max = s.maxPlayers || '—';
    cnt.style.display = s.server ? '' : 'none';
    if (s.server) cnt.textContent = `${pl.length} / ${max}`;
    const canPm = s.server && s.rcon === 'ok';
    if (C.to && (!canPm || !pl.some(p => p.guid && p.guid === C.to.guid))) {
      C.to = null;
      renderTarget();
    }
    if (!s.server) { box.innerHTML = `<div class="empty">${t('players.off')}</div>`; return; }
    if (!pl.length) { box.innerHTML = `<div class="empty">${t('pl.nobody')}</div>`; return; }
    box.innerHTML = pl.map(p => {
      const hasGuid = canPm && !!p.guid;
      const on = C.to && p.guid && C.to.guid === p.guid;
      return `<button type="button" class="chat-p${on ? ' on' : ''}" data-guid="${esc(p.guid || '')}" data-name="${esc(p.name)}" ${hasGuid ? '' : `disabled title="${esc(t('pl.needBe'))}"`}>
        <span class="pl-dot on"></span>
        <span class="nm">${esc(p.name)}</span>
        ${p.lobby ? `<span class="lt-mini">${t('pl.lobby')}</span>` : ''}
        <span class="pg">${p.ping >= 0 ? `${p.ping} ms` : ''}</span>
        <span class="pm">${t('chat.pm')}</span>
      </button>`;
    }).join('');
    box.querySelectorAll('.chat-p').forEach(b => b.onclick = () => {
      if (!b.dataset.guid) return;
      if (C.to && C.to.guid === b.dataset.guid) C.to = null;
      else { C.to = { guid: b.dataset.guid, name: b.dataset.name }; $('#sayText').focus(); }
      renderTarget();
      renderOnline(status);
    });
  }
  function chatRender() {
    const box = $('#chatBox');
    const atB = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
    const show = C.lines.filter(l => C.filter === 'all' || (C.filter === 'players' ? l.kind === 'chat' : l.kind === 'admin'));
    box.innerHTML = show.length ? show.map(l => {
      const tm = `<span class="t">${hhmm(l.time)}</span>`;
      if (l.kind === 'chat') return `<div>${tm}<span class="ch">${esc(l.channel)}</span><span class="n">${esc(l.name)}</span>${esc(l.text)}</div>`;
      if (l.kind === 'admin') {
        const to = l.channel && l.channel !== 'Global' ? `<span class="to">→ ${esc(l.channel.replace(/^To\s+/i, ''))}</span>` : '';
        return `<div class="adm">${tm}<span class="ch">${t('chat.adminCh')}</span>${to}<span class="n">${esc(l.name)}</span>${esc(l.text)}</div>`;
      }
      return `<div class="sys">${tm}${t('chat.' + l.kind, { n: esc(l.name), r: esc(l.text) })}</div>`;
    }).join('') : `<div class="empty">${t('chat.empty')}</div>`;
    if (atB) box.scrollTop = box.scrollHeight;
    $$('#chatFilter button').forEach(b => b.classList.toggle('on', b.dataset.f === C.filter));
  }
  async function chatPoll() {
    try {
      const r = await api('/api/chat?after=' + C.last);
      if (r.lines && r.lines.length) {
        C.lines = C.lines.concat(r.lines).slice(-500);
        C.last = r.lines[r.lines.length - 1].id;
        chatRender();
      } else if (!$('#chatBox').innerHTML) chatRender();
    } catch (e) { }
  }
  window.chatPoll = chatPoll;
  window.chatTarget = () => C.to;
  $('#chatOnlineAll').onclick = () => show('players');
  $('#sayText').addEventListener('keydown', e => {
    if (e.key === 'Escape' && C.to && !$('#sayText').value) { C.to = null; renderTarget(); renderOnline(status); }
  });
  $$('#chatFilter button').forEach(b => b.onclick = () => { C.filter = b.dataset.f; try { localStorage.setItem('warden.chatFilter', C.filter); } catch (e) { } chatRender(); });
  chatPoll();
  setInterval(() => { if (view === 'dash') chatPoll(); }, 3000);
})();
