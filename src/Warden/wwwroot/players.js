// Warden - players: online list (BattlEye), history, kick / ban / message, BattlEye bans and whitelist.txt
'use strict';
(() => {
  const P = { d: null, mode: 'online', q: '', sel: null, loading: false, timer: null };
  try { const m = localStorage.getItem('warden.plMode'); if (['online', 'all', 'bans', 'wl'].includes(m)) P.mode = m; } catch (e) { }

  const steamUrl = id => 'https://steamcommunity.com/profiles/' + id;
  const ago = iso => {
    if (!iso) return '—';
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 90) return t('pl.now');
    if (s < 3600) return t('pl.minAgo', { n: Math.round(s / 60) });
    if (s < 86400) return t('pl.hAgo', { n: Math.round(s / 3600) });
    return fmtDate(iso);
  };
  const hm = sec => { if (sec == null) return '—'; sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h} ${t('pl.h')} ${m} ${t('pl.m')}` : `${m} ${t('pl.m')}`; };
  const since = iso => iso ? (Date.now() - new Date(iso)) / 1000 : null;
  const rec = guid => P.d && guid ? P.d.known.find(k => k.guid === guid) : null;
  const canBe = () => P.d && P.d.rcon === 'ok';
  const match = (...xs) => !P.q || xs.some(x => x && String(x).toLowerCase().includes(P.q));

  async function load(refresh) {
    if (P.loading) return; P.loading = true;
    try {
      P.d = await api('/api/players' + (refresh ? '?refresh=true' : ''));
      render();
    } catch (e) {
      $('#plTbl').innerHTML = `<div class="note err" style="margin:12px 16px">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    } finally { P.loading = false; }
  }

  /* ---------------- top ---------------- */
  function renderTop() {
    const d = P.d, n = d.online.length;
    $('#plSub').textContent = t('pl.sub', { n, m: d.maxPlayers || '—', k: d.known.length });
    const notes = {
      off: ['info', 'pl.n.off'], dev: ['', 'pl.n.dev'], starting: ['info', 'pl.n.starting'], error: ['err', 'pl.n.error'],
    }[d.rcon];
    $('#plNote').innerHTML = notes ? `<div class="note ${notes[0]}" style="margin-bottom:12px">${ic(notes[0] === 'info' ? 'info' : 'alert')}<span>${t(notes[1], { e: esc(d.rconError || '') })}</span></div>` : '';
    const banN = d.bans.items.filter(b => !b.expired).length;
    const lab = { online: t('pl.tOnline') + ` (${n})`, all: t('pl.tAll') + ` (${d.known.length})`, bans: t('pl.tBans') + ` (${banN})`, wl: t('pl.tWl') + ` (${d.whitelist.items.length})` };
    $$('#plMode button').forEach(b => { b.textContent = lab[b.dataset.m]; b.classList.toggle('on', b.dataset.m === P.mode); });
    $('#plSayAll').disabled = !canBe();
    $('#plSayAll').title = canBe() ? '' : t('pl.needBe');
  }

  /* ---------------- tables ---------------- */
  const th = cols => `<thead><tr>${cols.map(c => `<th class="${c[1] || ''}" style="cursor:default">${c[0]}</th>`).join('')}</tr></thead>`;
  const empty = k => `<div class="empty" style="padding:28px 16px">${t(k)}</div>`;
  const btn = (act, key, data, dis, cls = '') => `<button class="btn sm ${cls}" data-pa="${act}" ${data} ${dis ? 'disabled' : ''}>${t(key)}</button>`;

  function tblOnline() {
    const rows = P.d.online.filter(p => match(p.name, p.ip, p.guid));
    $('#plCount').textContent = '';
    $('#plTblTools').innerHTML = P.d.onlineAt ? `<span class="dim" style="font-size:12px">${t('pl.updated', { t: fmtTime(new Date(P.d.onlineAt).getTime()) })}</span>` : '';
    if (!rows.length) return empty(P.d.rcon === 'ok' ? (P.q ? 'pl.noMatch' : 'pl.nobody') : P.d.rcon === 'off' ? 'players.off' : 'pl.noList');
    return `<table>${th([[t('pl.c.name')], [t('pl.c.ping'), 'r'], ['IP'], [t('pl.c.session'), 'r'], [t('pl.c.total'), 'r'], ['', 'r']])}<tbody>${rows.map(p => {
      const r = rec(p.guid), g = p.guid ? `data-g="${esc(p.guid)}"` : '';
      return `<tr ${g} class="${P.sel && P.sel === p.guid ? 'act' : ''}">
        <td><span class="pl-dot on"></span><b>${esc(p.name)}</b>${p.lobby ? ` <span class="lt-mini">${t('pl.lobby')}</span>` : ''}${r && r.banned ? ` <span class="tag err">${t('pl.banned')}</span>` : ''}</td>
        <td class="r mono">${p.ping >= 0 ? p.ping : '—'}</td><td class="mono">${esc(p.ip)}</td>
        <td class="r">${hm(since(p.since))}</td><td class="r">${r ? hm(r.playSec) : '—'}</td>
        <td class="pl-btns">${btn('say', 'pl.say', g, !p.guid)} ${btn('kick', 'pl.kick', g, !p.guid)} ${btn('ban', 'pl.ban', g, !p.guid, 'danger-t')}</td></tr>`;
    }).join('')}</tbody></table>`;
  }

  function tblAll() {
    const rows = P.d.known.filter(k => match(k.name, k.steam64, k.guid, k.ip, ...(k.names || []), k.note));
    $('#plCount').textContent = P.q ? t('pl.found', { n: rows.length }) : '';
    $('#plTblTools').innerHTML = `<button class="btn sm" data-pa="addPlayer"><svg class="i"><use href="#i-plus"/></svg><span>${t('pl.addSteam')}</span></button>`;
    if (!rows.length) return empty(P.q ? 'pl.noMatch' : 'pl.noKnown');
    return `<table>${th([[t('pl.c.name')], [t('pl.c.last')], [t('pl.c.sessions'), 'r'], [t('pl.c.total'), 'r'], ['Steam64'], ['']])}<tbody>${rows.map(k => `<tr data-g="${esc(k.guid)}" class="${P.sel === k.guid ? 'act' : ''} ${!k.online && !k.lastSeen ? 'off' : ''}">
        <td><span class="pl-dot ${k.online ? 'on' : ''}"></span><b>${esc(k.name || '—')}</b>${k.names && k.names.length > 1 ? ` <span class="dim" style="font-size:12px">${t('pl.aka', { n: esc(k.names.slice(1, 3).join(', ')) })}</span>` : ''}</td>
        <td>${k.online ? `<span class="tag ok">${t('pl.online')}</span>` : k.lastSeen ? ago(k.lastSeen) : `<span class="dim">${t('pl.never')}</span>`}</td>
        <td class="r">${k.sessions}</td><td class="r">${hm(k.playSec)}</td>
        <td class="mono">${k.steam64 ? esc(k.steam64) : '<span class="dim">—</span>'}</td>
        <td>${k.banned ? `<span class="tag err">${t('pl.banned')}</span> ` : ''}${k.whitelisted ? `<span class="tag info">WL</span>` : ''}${k.note ? ` <span class="lt-mini" title="${esc(k.note)}">${t('pl.noteMini')}</span>` : ''}</td></tr>`).join('')}</tbody></table>`;
  }

  function tblBans() {
    const b = P.d.bans;
    const rows = b.items.filter(x => match(x.target, x.name, x.reason));
    $('#plCount').textContent = b.from === 'rcon' ? t('pl.bansLive') : t('pl.bansFile');
    $('#plTblTools').innerHTML = `<button class="btn sm" data-pa="addBan"><svg class="i"><use href="#i-plus"/></svg><span>${t('pl.addBan')}</span></button>`;
    if (!rows.length) return empty(P.q ? 'pl.noMatch' : 'pl.noBans');
    return `<table>${th([[t('pl.c.who')], [t('pl.c.until')], [t('pl.c.reason')], ['', 'r']])}<tbody>${rows.map(x => `<tr ${!x.ip && rec(x.target) ? `data-g="${esc(x.target)}"` : ''} class="${x.expired ? 'off' : ''}">
        <td>${x.name ? `<b>${esc(x.name)}</b> ` : ''}<span class="mono dim" style="font-size:12px">${esc(x.ip ? 'IP ' + x.target : x.target)}</span></td>
        <td>${x.expired ? `<span class="dim">${t('pl.expired')}</span>` : x.until ? fmtDate(x.until) : `<span class="tag err">${t('pl.forever')}</span>`}</td>
        <td style="max-width:280px;overflow:hidden;text-overflow:ellipsis">${esc(x.reason || '')}</td>
        <td class="pl-btns">${btn('unban', 'pl.unban', `data-t="${esc(x.target)}"`)}</td></tr>`).join('')}</tbody></table>`;
  }

  function tblWl() {
    const w = P.d.whitelist;
    const rows = w.items.filter(x => match(x.id, x.name, x.comment));
    $('#plCount').textContent = '';
    $('#plTblTools').innerHTML = `<label class="row" style="gap:6px;font-size:13px;cursor:pointer"><input type="checkbox" id="plWlOn" ${w.enabled ? 'checked' : ''} style="accent-color:var(--primary)">${t('pl.wlOn')}</label>
      <button class="btn sm" data-pa="addWl"><svg class="i"><use href="#i-plus"/></svg><span>${t('pl.addWl')}</span></button>`;
    const note = `<div class="note ${w.enabled ? 'info' : ''}" style="margin:12px 16px">${ic(w.enabled ? 'info' : 'alert')}<span>${t(w.enabled ? 'pl.wlEnabledD' : 'pl.wlDisabledD')}</span></div>`;
    if (!rows.length) return note + empty(P.q ? 'pl.noMatch' : 'pl.noWl');
    return note + `<table>${th([[t('pl.c.name')], ['Steam64'], ['', 'r']])}<tbody>${rows.map(x => `<tr ${rec(x.guid) ? `data-g="${esc(x.guid)}"` : ''}>
        <td><b>${esc(x.name || x.comment || '—')}</b>${x.name && x.comment && x.comment !== x.name ? ` <span class="dim" style="font-size:12px">// ${esc(x.comment)}</span>` : ''}</td>
        <td class="mono">${esc(x.id)}</td>
        <td class="pl-btns">${btn('unwl', 'pl.remove', `data-s="${esc(x.id)}"`)}</td></tr>`).join('')}</tbody></table>`;
  }

  /* ---------------- side panel ---------------- */
  const copyBtn = v => `<button class="btn sm text" data-copy="${esc(v)}" style="height:22px;padding:0 6px">${t('pl.copy')}</button>`;
  function panel() {
    const box = $('#plPanel');
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return;   // typing a note
    const k = rec(P.sel);
    if (!k) {
      box.innerHTML = `<h2>${t('pl.p.title')}</h2><p class="muted" style="font-size:13px;line-height:1.5">${t('pl.p.' + P.mode)}</p>`;
      return;
    }
    const on = P.d.online.find(p => p.guid === k.guid);
    const ids = [['GUID', k.guid], ['Steam64', k.steam64], ['DayZ ID', k.uid], ['IP', on ? on.ip : k.ip]];
    box.innerHTML = `<div class="row" style="gap:8px;align-items:center"><h2 style="margin:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(k.name || '—')}</h2>
        ${k.online ? `<span class="tag ok">${t('pl.online')}</span>` : ''}${k.banned ? `<span class="tag err">${t('pl.banned')}</span>` : ''}${k.whitelisted ? `<span class="tag info">WL</span>` : ''}</div>
      ${k.names && k.names.length > 1 ? `<div class="dim" style="font-size:12.5px;margin-top:4px">${t('pl.aka', { n: esc(k.names.slice(1).join(', ')) })}</div>` : ''}
      <div class="grp"><div class="pl-ids">${ids.map(([l, v]) => `<span>${l}</span>${v ? `<b title="${esc(v)}">${l === 'Steam64' ? `<a href="${steamUrl(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)}</b>${copyBtn(v)}` : `<b class="dim">—</b><span></span>`}`).join('')}</div>
        ${!k.steam64 ? `<div class="dim" style="font-size:12px;margin-top:6px">${t('pl.noSteam')}</div>` : ''}</div>
      <div class="grp"><div class="lt-sum">
        <span class="muted">${t('pl.first')}</span><b>${k.firstSeen ? fmtDate(k.firstSeen) : '—'}</b><span></span>
        <span class="muted">${t('pl.c.last')}</span><b>${k.online ? t('pl.now') : ago(k.lastSeen)}</b><span></span>
        <span class="muted">${t('pl.c.sessions')}</span><b>${k.sessions}</b><span></span>
        <span class="muted">${t('pl.c.total')}</span><b>${hm(k.playSec)}</b><span></span></div></div>
      <div class="grp"><label>${t('pl.actions')}</label><div class="pl-act">
        ${k.online ? btn('say', 'pl.say', `data-g="${esc(k.guid)}"`, !canBe()) + btn('kick', 'pl.kick', `data-g="${esc(k.guid)}"`, !canBe()) : ''}
        ${k.banned ? btn('unban', 'pl.unban', `data-t="${esc(k.guid)}"`) : btn('ban', 'pl.ban', `data-g="${esc(k.guid)}"`, false, 'danger-t')}
        ${k.steam64 ? (k.whitelisted ? btn('unwl', 'pl.wlRemove', `data-s="${esc(k.steam64)}"`) : btn('wl', 'pl.wlAdd', `data-s="${esc(k.steam64)}" data-n="${esc(k.name)}"`)) : ''}
        ${!k.online ? btn('forget', 'pl.forget', `data-g="${esc(k.guid)}"`, false, 'text') : ''}</div></div>
      <div class="grp"><label>${t('pl.note')}</label><textarea id="plNoteT" rows="3" style="width:100%;resize:vertical" data-i-ph="pl.noteH" placeholder="${esc(t('pl.noteH'))}">${esc(k.note || '')}</textarea>
        <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn sm" id="plNoteSave">${t('b.save')}</button></div></div>
      <div class="grp"><label>${t('pl.recent')}</label>${k.recent && k.recent.length ? `<div class="pl-ses">${k.recent.map(s => `<span>${fmtDate(s.start)}${s.end ? ' – ' + new Date(s.end).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) : ''}</span><span class="dim">${s.end ? hm((new Date(s.end) - new Date(s.start)) / 1000) : `<span class="tag ok">${t('pl.online')}</span>`}</span>`).join('')}</div>` : `<div class="dim" style="font-size:12.5px">${t('pl.noSessions')}</div>`}</div>`;
    wire(box);
    $('#plNoteSave').onclick = async () => {
      try { await api('/api/players/note', { guid: k.guid, note: $('#plNoteT').value }); toast(t('msg.saved'), 'ok'); $('#plNoteT').blur(); load(); } catch (e) { toast(e.message, 'err'); }
    };
  }

  function render() {
    renderTop();
    const tbl = $('#plTbl');
    const top = tbl.scrollTop;
    tbl.innerHTML = { online: tblOnline, all: tblAll, bans: tblBans, wl: tblWl }[P.mode]();
    tbl.scrollTop = top;
    tbl.querySelectorAll('tr[data-g]').forEach(tr => tr.onclick = e => { if (e.target.closest('button,a,input')) return; P.sel = tr.dataset.g; render(); });
    wire(tbl); wire($('#plTblTools'));
    const wlOn = $('#plWlOn'); if (wlOn) wlOn.onchange = () => setWlEnabled(wlOn.checked);
    panel();
  }

  /* ---------------- actions ---------------- */
  function wire(root) {
    root.querySelectorAll('[data-pa]').forEach(b => b.onclick = e => { e.stopPropagation(); act(b.dataset.pa, b.dataset); });
    root.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast(t('pl.copied'), 'ok'); } catch (e) { toast(b.dataset.copy); } });
  }
  const nameOf = guid => (P.d.online.find(p => p.guid === guid) || rec(guid) || {}).name || guid;
  const run = async (url, body, extra) => {
    try { const r = await api(url, body); toast(msgOf(r) + (extra && r.running ? '. ' + t(extra) : ''), 'ok'); await load(); return true; }
    catch (e) { toast(e.message, 'err'); return false; }
  };

  async function act(a, ds) {
    if (a === 'say') return say(ds.g);
    if (a === 'kick') {
      const ok = await modal({ title: t('pl.kickQ', { n: esc(nameOf(ds.g)) }), yes: t('pl.kick'), danger: true,
        body: `<div class="field"><label>${t('pl.reason')}</label><input type="text" id="plWhy" maxlength="120" placeholder="${esc(t('pl.reasonH'))}"></div>`, onOpen: () => setTimeout(() => $('#plWhy').focus(), 50) });
      if (ok) run('/api/players/kick', { guid: ds.g, reason: $('#plWhy').value });
      return;
    }
    if (a === 'ban' || a === 'addBan') return ban(a === 'ban' ? ds.g : null);
    if (a === 'unban') {
      const who = rec(ds.t) ? rec(ds.t).name : ds.t;
      if (await confirmBox(t('pl.unbanQ', { n: esc(who) }), t('pl.unbanD'), t('pl.unban'))) run('/api/players/unban', { target: ds.t });
      return;
    }
    if (a === 'wl') return run('/api/players/whitelist', { steam64: ds.s, name: ds.n || '', on: true }, 'pl.wlRestart');
    if (a === 'unwl') {
      if (await confirmBox(t('pl.wlRemoveQ'), t('pl.wlRemoveD', { s: esc(ds.s) }), t('pl.remove'), true)) run('/api/players/whitelist', { steam64: ds.s, on: false }, 'pl.wlRestart');
      return;
    }
    if (a === 'addWl' || a === 'addPlayer') return addSteam(a === 'addWl');
    if (a === 'forget') {
      if (await confirmBox(t('pl.forgetQ', { n: esc(nameOf(ds.g)) }), t('pl.forgetD'), t('pl.forget'), true)) { P.sel = null; run('/api/players/forget', { guid: ds.g }); }
    }
  }

  async function say(guid) {
    const to = guid ? nameOf(guid) : null;
    const ok = await modal({ title: to ? t('pl.sayTo', { n: esc(to) }) : t('pl.sayAll'), yes: t('pl.send'),
      body: `<div class="field"><label>${t('pl.text')}</label><textarea id="plMsg" rows="3" maxlength="300" style="width:100%;resize:vertical"></textarea></div>
        <div class="dim" style="font-size:12px;margin-top:6px">${t(to ? 'pl.sayToD' : 'pl.sayAllD')}</div>`,
      onOpen: () => setTimeout(() => $('#plMsg').focus(), 50) });
    if (!ok) return;
    const text = $('#plMsg').value.trim();
    if (!text) { toast(t('pl.emptyMsg'), 'err'); return; }
    run('/api/players/say', { guid: guid || '', text });
  }

  const DUR = [[60, 'pl.d.1h'], [1440, 'pl.d.1d'], [10080, 'pl.d.7d'], [43200, 'pl.d.30d'], [0, 'pl.d.perm']];
  async function ban(guid) {
    const who = guid ? nameOf(guid) : null;
    const online = guid && P.d.online.some(p => p.guid === guid);
    const ok = await modal({ title: who ? t('pl.banQ', { n: esc(who) }) : t('pl.addBan'), yes: t('pl.ban'), danger: true,
      body: `${who ? '' : `<div class="field"><label>${t('pl.target')}</label><input type="text" id="plTgt" class="mono" placeholder="7656… / GUID / IP"><div class="dim" style="font-size:12px;margin-top:4px">${t('pl.targetH')}</div></div>`}
        <div class="field mt"><label>${t('pl.duration')}</label><select id="plDur">${DUR.map(([m, k]) => `<option value="${m}" ${m === 0 ? 'selected' : ''}>${t(k)}</option>`).join('')}<option value="x">${t('pl.d.custom')}</option></select>
          <input id="plDurX" type="number" min="1" placeholder="${esc(t('pl.minutes'))}" style="display:none;margin-top:6px"></div>
        <div class="field mt"><label>${t('pl.reason')}</label><input type="text" id="plWhy" maxlength="120" placeholder="${esc(t('pl.reasonH'))}"></div>
        <div class="dim" style="font-size:12px;margin-top:8px">${t(online ? 'pl.banOnlineD' : P.d.rcon === 'ok' ? 'pl.banLiveD' : 'pl.banFileD')}</div>`,
      onOpen: () => { $('#plDur').onchange = () => { $('#plDurX').style.display = $('#plDur').value === 'x' ? '' : 'none'; }; } });
    if (!ok) return;
    const d = $('#plDur').value, minutes = d === 'x' ? parseInt($('#plDurX').value, 10) || 0 : +d;
    if (d === 'x' && minutes <= 0) { toast(t('pl.badMinutes'), 'err'); return; }
    const target = guid || $('#plTgt').value.trim();
    if (!target) { toast(t('err.plBadId'), 'err'); return; }
    run('/api/players/ban', { target, minutes, reason: $('#plWhy').value });
  }

  async function addSteam(toWl) {
    const ok = await modal({ title: t(toWl ? 'pl.addWl' : 'pl.addSteam'), yes: t(toWl ? 'pl.wlAdd' : 'pl.add'),
      body: `<div class="field"><label>Steam64</label><input type="text" id="plSid" class="mono" maxlength="17" placeholder="7656119…"></div>
        <div class="field mt"><label>${t('pl.c.name')}</label><input type="text" id="plSn" maxlength="60"></div>
        <div class="dim" style="font-size:12px;margin-top:8px">${t('pl.steamH')}</div>`,
      onOpen: () => setTimeout(() => $('#plSid').focus(), 50) });
    if (!ok) return;
    const steam64 = $('#plSid').value.trim(), name = $('#plSn').value.trim();
    if (!/^7656\d{13}$/.test(steam64)) { toast(t('err.plBadSteam'), 'err'); return; }
    if (toWl) run('/api/players/whitelist', { steam64, name, on: true }, 'pl.wlRestart');
    else { try { const r = await api('/api/players/add', { steam64, name }); P.sel = r.guid; toast(t('pl.added'), 'ok'); load(); } catch (e) { toast(e.message, 'err'); } }
  }

  async function setWlEnabled(on) {
    if (on && !P.d.whitelist.items.length && !await confirmBox(t('pl.wlEmptyQ'), t('pl.wlEmptyD'), t('pl.wlOn'), true)) { $('#plWlOn').checked = false; return; }
    run('/api/players/whitelist/enabled', { on }, 'pl.wlRestart');
  }

  /* ---------------- wiring ---------------- */
  $$('#plMode button').forEach(b => b.onclick = () => { P.mode = b.dataset.m; try { localStorage.setItem('warden.plMode', P.mode); } catch (e) { } if (P.d) render(); });
  $('#plQ').oninput = () => { P.q = $('#plQ').value.trim().toLowerCase(); if (P.d) render(); };
  $('#plReload').onclick = () => load(true);
  $('#plSayAll').onclick = () => say(null);

  const prevView = window.onShowView;
  window.onShowView = v => {
    if (prevView) prevView(v);
    clearInterval(P.timer); P.timer = null;
    if (v === 'players') { load(); P.timer = setInterval(() => { if (view === 'players' && !$('#modal').classList.contains('on')) load(); }, 10000); }
  };
  const prevNav = window.onStatusNav;
  window.onStatusNav = s => {
    if (prevNav) prevNav(s);
    const n = s.server && s.players ? s.players.length : 0, el = $('#bdPlayers');
    if (el) { el.style.display = n ? '' : 'none'; el.textContent = n || ''; }
  };
  try { if (localStorage.getItem('warden.view') === 'players') window.onShowView('players'); } catch (e) { }
})();
