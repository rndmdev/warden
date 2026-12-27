// Warden - players: online list, detailed inspector, rankings, bases preview, anti-cheat placeholder, bans + permanent history, whitelist
'use strict';
(() => {
  const P = { d: null, mode: 'online', q: '', sel: null, loading: false, timer: null };
  const giveImgCache = new Map();
  try {
    const m = localStorage.getItem('warden.plMode');
    if (['online', 'all', 'bases', 'rankings', 'anticheat', 'bans', 'wl'].includes(m)) P.mode = m;
  } catch (e) { }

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
  const recBySteam = s => P.d && s ? P.d.known.find(k => k.steam64 === s) : null;
  const canBe = () => P.d && P.d.rcon === 'ok';
  const match = (...xs) => !P.q || xs.some(x => x && String(x).toLowerCase().includes(P.q));
  const num = v => v == null ? '0' : Number(v).toLocaleString(loc());

  async function load(refresh) {
    if (P.loading) return; P.loading = true;
    try {
      P.d = await api('/api/players' + (refresh ? '?refresh=true' : ''));
      if (P.sel && window.PlDetail) await window.PlDetail.loadDetail(P.sel, true);
      if (P.mode === 'rankings' && window.PlDetail) await window.PlDetail.loadRankings();
      if (P.mode === 'bases' && window.BasesUI) await window.BasesUI.loadSummary(true);
      if (P.mode === 'anticheat' && window.AntiCheatUI) await window.AntiCheatUI.loadAlerts(true);
      render();
    } catch (e) {
      $('#plTbl').innerHTML = `<div class="note err" style="margin:12px 16px">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    } finally { P.loading = false; }
  }

  /* ---------------- top ---------------- */
  function renderTop() {
    const d = P.d, n = d.online.length;
    const bridgeTxt = d.bridgeOnline ? ` · Bridge v${esc(d.bridgeVersion || '?')}` : '';
    $('#plSub').textContent = t('pl.sub', { n, m: d.maxPlayers || '—', k: d.known.length }) + bridgeTxt;
    const notes = {
      off: ['info', 'pl.n.off'], dev: ['', 'pl.n.dev'], starting: ['info', 'pl.n.starting'], error: ['err', 'pl.n.error'],
    }[d.rcon];
    $('#plNote').innerHTML = notes && !(d.rcon === 'dev' && d.bridgeOnline)
      ? `<div class="note ${notes[0]}" style="margin-bottom:12px">${ic(notes[0] === 'info' ? 'info' : 'alert')}<span>${t(notes[1], { e: esc(d.rconError || '') })}</span></div>`
      : '';
    const banN = d.bans.items.filter(b => !b.expired).length;
    const bsSum = window.BasesUI && window.BasesUI.state.summary;
    const basesN = bsSum ? ((bsSum.registered || []).length + (bsSum.unregistered || []).length) : (d.registeredBases || []).length;
    const acN = (window.AntiCheatUI && window.AntiCheatUI.state.data ? window.AntiCheatUI.state.data.openCount : d.openAlerts) || 0;
    const lab = {
      online: t('pl.tOnline') + ` (${n})`,
      all: t('pl.tAll') + ` (${d.known.length})`,
      bases: t('pl.tBases') + ` (${basesN})`,
      rankings: t('pl.tRankings'),
      anticheat: t('pl.tAc') + (acN > 0 ? ` (${acN})` : ''),
      bans: t('pl.tBans') + ` (${banN})`,
      wl: t('pl.tWl') + ` (${d.whitelist.items.length})`,
    };
    $$('#plMode button').forEach(b => { b.textContent = lab[b.dataset.m]; b.classList.toggle('on', b.dataset.m === P.mode); });
    $('#plSayAll').disabled = !canBe();
    $('#plSayAll').title = canBe() ? '' : t('pl.needBe');
  }

  /* ---------------- tables ---------------- */
  const th = cols => `<thead><tr>${cols.map(c => `<th class="${c[1] || ''}" style="cursor:default">${c[0]}</th>`).join('')}</tr></thead>`;
  const empty = k => `<div class="empty" style="padding:28px 16px">${t(k)}</div>`;
  const btn = (act, key, data, dis, cls = '') => `<button class="btn sm ${cls}" data-pa="${act}" ${data} ${dis ? 'disabled' : ''}>${t(key)}</button>`;

  function tblOnline() {
    const rows = P.d.online.filter(p => match(p.name, p.ip, p.guid, p.steam64));
    $('#plCount').textContent = '';
    $('#plTblTools').innerHTML = P.d.onlineAt ? `<span class="dim" style="font-size:12px">${t('pl.updated', { t: fmtTime(new Date(P.d.onlineAt).getTime()) })}</span>` : '';
    if (!rows.length) return empty((P.d.rcon === 'ok' || P.d.bridgeOnline) ? (P.q ? 'pl.noMatch' : 'pl.nobody') : P.d.rcon === 'off' ? 'players.off' : 'pl.noList');
    return `<table>${th([[t('pl.c.name')], [t('pl.v.health'), 'r'], [t('pl.c.ping'), 'r'], [t('pl.c.session'), 'r'], [t('pl.c.total'), 'r'], ['', 'r']])}<tbody>${rows.map(p => {
      const r = rec(p.guid), g = p.guid ? `data-g="${esc(p.guid)}"` : '';
      const hp = p.vitals && p.vitals.health != null ? Math.round(p.vitals.health) : null;
      return `<tr ${g} class="${P.sel && P.sel === p.guid ? 'act' : ''}">
        <td><span class="pl-dot on"></span><b>${esc(p.name)}</b>${p.lobby ? ` <span class="lt-mini">${t('pl.lobby')}</span>` : ''}${r && r.clanName ? ` <span class="lt-mini">${esc(r.clanName)}</span>` : ''}${r && r.banned ? ` <span class="tag err">${t('pl.banned')}</span>` : ''}</td>
        <td class="r mono">${hp != null ? hp : '—'}</td>
        <td class="r mono">${p.ping >= 0 ? p.ping : '—'}</td>
        <td class="r">${hm(since(p.since))}</td><td class="r">${r ? hm(r.playSec) : '—'}</td>
        <td class="pl-btns">${btn('say', 'pl.say', g, !p.guid || !canBe())} ${btn('kick', 'pl.kick', g, !p.guid || !canBe())} ${btn('ban', 'pl.ban', g, !p.guid, 'danger-t')}</td></tr>`;
    }).join('')}</tbody></table>`;
  }

  function tblAll() {
    const rows = P.d.known.filter(k => match(k.name, k.steam64, k.guid, k.ip, ...(k.names || []), k.note, k.clanName));
    $('#plCount').textContent = P.q ? t('pl.found', { n: rows.length }) : '';
    $('#plTblTools').innerHTML = `<button class="btn sm" data-pa="addPlayer"><svg class="i"><use href="#i-plus"/></svg><span>${t('pl.addSteam')}</span></button>`;
    if (!rows.length) return empty(P.q ? 'pl.noMatch' : 'pl.noKnown');
    return `<table>${th([[t('pl.c.name')], [t('pl.c.last')], [t('pl.c.balance'), 'r'], [t('pl.rk.quests'), 'r'], [t('pl.c.total'), 'r'], ['']])}<tbody>${rows.map(k => `<tr data-g="${esc(k.guid)}" class="${P.sel === k.guid ? 'act' : ''} ${!k.online && !k.lastSeen ? 'off' : ''}">
        <td><span class="pl-dot ${k.online ? 'on' : ''}"></span><b>${esc(k.name || '—')}</b>${k.clanName ? ` <span class="lt-mini">${esc(k.clanName)}</span>` : ''}${k.names && k.names.length > 1 ? ` <span class="dim" style="font-size:12px">${t('pl.aka', { n: esc(k.names.slice(1, 2).join(', ')) })}</span>` : ''}</td>
        <td>${k.online ? `<span class="tag ok">${t('pl.online')}</span>` : k.lastSeen ? ago(k.lastSeen) : `<span class="dim">${t('pl.never')}</span>`}</td>
        <td class="r mono">${k.balance ? num(k.balance) : '<span class="dim">0</span>'}</td>
        <td class="r mono">${k.questsCompleted || 0}</td>
        <td class="r">${hm(k.playSec)}</td>
        <td>${k.banned ? `<span class="tag err">${t('pl.banned')}</span> ` : ''}${k.whitelisted ? `<span class="tag info">WL</span> ` : ''}${k.bansCount > 0 ? `<span class="tag warn" title="${esc(t('pl.h.bans'))}">${k.bansCount}×</span> ` : ''}${k.hasSnapshot ? `<span class="lt-mini" title="${esc(t('pl.st.inv'))}">${k.itemsCount}</span>` : ''}</td></tr>`).join('')}</tbody></table>`;
  }

  function tblBans() {
    const bv = window.PlDetail ? window.PlDetail.state.banView : 'active';
    const sub = `<div class="pl-subtabs">
      <button class="btn sm ${bv === 'active' ? 'tonal' : ''}" data-bv="active">${t('pl.bh.activeTab')} (${P.d.bans.items.filter(b => !b.expired).length})</button>
      <button class="btn sm ${bv === 'history' ? 'tonal' : ''}" data-bv="history">${t('pl.bh.histTab')} (${(P.d.banHistory || []).length})</button>
    </div>`;
    $('#plTblTools').innerHTML = `<button class="btn sm" data-pa="addBan"><svg class="i"><use href="#i-plus"/></svg><span>${t('pl.addBan')}</span></button>`;
    if (bv === 'history' && window.PlDetail) {
      $('#plCount').textContent = t('pl.bh.foreverNote');
      return sub + window.PlDetail.renderBanHistory(P.d.banHistory, match);
    }
    const b = P.d.bans;
    const rows = b.items.filter(x => match(x.target, x.name, x.reason));
    $('#plCount').textContent = b.from === 'rcon' ? t('pl.bansLive') : t('pl.bansFile');
    if (!rows.length) return sub + empty(P.q ? 'pl.noMatch' : 'pl.noBans');
    return sub + `<table>${th([[t('pl.c.who')], [t('pl.c.until')], [t('pl.c.reason')], ['', 'r']])}<tbody>${rows.map(x => `<tr ${!x.ip && rec(x.target) ? `data-g="${esc(x.target)}"` : ''} class="${x.expired ? 'off' : ''}">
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

  function render() {
    window._plMode = P.mode;
    window._plRender = render;
    renderTop();
    const tbl = $('#plTbl');
    const top = tbl.scrollTop;
    if (P.mode === 'rankings' && window.PlDetail) {
      $('#plCount').textContent = '';
      $('#plTblTools').innerHTML = '';
      tbl.innerHTML = window.PlDetail.renderRankings(match, P.sel);
    } else if (P.mode === 'bases' && window.BasesUI) {
      window.BasesUI.renderMain(tbl, $('#plTblTools'), $('#plCount'), match, render);
      wire(tbl); wire($('#plTblTools'));
      window.BasesUI.renderPanel($('#plPanel'), wire, render);
      return;
    } else if (P.mode === 'anticheat' && window.AntiCheatUI) {
      window.AntiCheatUI.renderMain(tbl, $('#plTblTools'), $('#plCount'), match, render);
      wire(tbl); wire($('#plTblTools'));
      window.AntiCheatUI.renderPanel($('#plPanel'), P.d, wire, render, {
        openPlayer: g => {
          P.mode = 'all'; P.sel = g;
          try { localStorage.setItem('warden.plMode', P.mode); } catch (e) { }
          if (window.PlDetail) window.PlDetail.loadDetail(g, true).then(render);
          render();
        },
        kick: g => act('kick', { g }),
        ban: (tgt, reason, note, alertId, afterOk) => ban(tgt, { reason, note, alertId, afterOk }),
      });
      return;
    } else if (P.mode === 'anticheat' && window.PlDetail) {
      $('#plCount').textContent = '';
      $('#plTblTools').innerHTML = '';
      tbl.innerHTML = window.PlDetail.renderAnticheatPlaceholder();
    } else {
      tbl.innerHTML = { online: tblOnline, all: tblAll, bans: tblBans, wl: tblWl }[P.mode]();
    }
    tbl.scrollTop = top;
    tbl.querySelectorAll('tr[data-g]').forEach(tr => tr.onclick = e => {
      if (e.target.closest('button,a,input')) return;
      P.sel = tr.dataset.g;
      if (window.PlDetail) window.PlDetail.loadDetail(P.sel, true).then(() => render());
      render();
    });
    tbl.querySelectorAll('tr[data-s]').forEach(tr => tr.onclick = e => {
      if (e.target.closest('button,a,input')) return;
      const r = recBySteam(tr.dataset.s);
      if (r) {
        P.sel = r.guid;
        if (window.PlDetail) window.PlDetail.loadDetail(P.sel, true).then(() => render());
        render();
      }
    });
    tbl.querySelectorAll('[data-rks]').forEach(b => b.onclick = () => {
      if (window.PlDetail) window.PlDetail.loadRankings(b.dataset.rks).then(() => render());
    });
    tbl.querySelectorAll('[data-bv]').forEach(b => b.onclick = () => {
      if (window.PlDetail) window.PlDetail.setBanView(b.dataset.bv);
      render();
    });
    wire(tbl); wire($('#plTblTools'));
    const wlOn = $('#plWlOn'); if (wlOn) wlOn.onchange = () => setWlEnabled(wlOn.checked);
    if (window.PlDetail) window.PlDetail.renderPanel($('#plPanel'), P.sel, P.d, wire, () => load());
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

  async function runBridgeAction(payload) {
    try {
      const r = await api('/api/players/action', payload);
      toast(r.message || (r.ok ? t('msg.saved') : t('pl.actionFail')), r.ok ? 'ok' : 'err');
      await load();
      return r.ok;
    } catch (e) {
      toast(e.message, 'err');
      return false;
    }
  }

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
      const ok = await modal({ title: t('pl.unbanQ', { n: esc(who) }), yes: t('pl.unban'),
        body: `<div class="field"><label>${t('pl.reason')}</label><input type="text" id="plUnbWhy" maxlength="160" placeholder="${esc(t('pl.reasonH'))}"></div><div class="dim" style="font-size:12px;margin-top:6px">${t('pl.unbanD')}</div>` });
      if (ok) run('/api/players/unban', { target: ds.t, reason: $('#plUnbWhy').value });
      return;
    }
    if (a === 'editBanNote') {
      const ok = await modal({ title: t('pl.bh.editNote'), yes: t('b.save'),
        body: `<div class="field"><label>${t('pl.bh.note')}</label><textarea id="plBhNote" rows="4" style="width:100%;resize:vertical">${esc(ds.note || '')}</textarea></div>`,
        onOpen: () => setTimeout(() => $('#plBhNote').focus(), 50) });
      if (ok) run('/api/players/ban-history/note', { id: ds.id, note: $('#plBhNote').value });
      return;
    }
    if (a === 'heal') return runBridgeAction({ action: 'heal', steam64: ds.s, guid: ds.g });
    if (a === 'snapshot_player') return runBridgeAction({ action: 'snapshot_player', steam64: ds.s, guid: ds.g });
    if (a === 'teleport') {
      const mapSize = (window.BasesUI && window.BasesUI.state.summary && window.BasesUI.state.summary.mapSize) || 15360;
      const onlineOpts = P.d.online.filter(p => p.steam64 && p.steam64 !== ds.s)
        .map(p => `<option value="${esc(p.steam64)}">${esc(p.name)}</option>`).join('');
      const parsePair = txt => {
        const m = String(txt || '').match(/(-?\d+(?:[.,]\d+)?)\s*[\s\/,;|]+\s*(-?\d+(?:[.,]\d+)?)/);
        if (!m) return null;
        return [parseFloat(m[1].replace(',', '.')), parseFloat(m[2].replace(',', '.'))];
      };
      const towns = [
        ['Cherno', 6700, 2600], ['Elektro', 10300, 2200], ['Berezino', 12400, 9600],
        ['Altar', 8100, 9100], ['NWAF', 4500, 10200], ['Tisy', 1700, 14000],
        ['Zelenogorsk', 2700, 5300], ['Stary', 6100, 7700], ['Severograd', 8100, 12600],
        ['Krasnostav', 11200, 12200], ['Vybor', 3800, 8900], ['Balota', 4500, 2400],
      ];
      let drawMap = () => { };
      const ok = await modal({
        title: t('pl.a.tp'), yes: t('pl.send'),
        body: `<div class="field"><label>${t('pl.tp.toPlayer')}</label><select id="plTpTo"><option value="">—</option>${onlineOpts}</select></div>
          <div class="field mt"><label>${t('pl.tp.pair')}</label><input id="plTpPair" type="text" class="mono" placeholder="${esc(t('pl.tp.pairPh'))}"></div>
          <div class="row mt" style="gap:8px">
            <div class="field" style="flex:1"><label>${t('pl.tp.x')}</label><input id="plTpX" type="number" step="any" min="1" max="${mapSize}"></div>
            <div class="field" style="flex:1"><label>${t('pl.tp.z')}</label><input id="plTpZ" type="number" step="any" min="1" max="${mapSize}"></div>
          </div>
          <div class="dim" style="font-size:11.5px;margin-top:4px">${t('pl.tp.autoY')} ${t('pl.tp.mapHint')}</div>
          <canvas id="plTpMap" class="pl-tp-map" width="420" height="210"></canvas>`,
        onOpen: () => {
          const cv = $('#plTpMap'), ctx = cv ? cv.getContext('2d') : null;
          const xEl = $('#plTpX'), zEl = $('#plTpZ'), pairEl = $('#plTpPair');
          drawMap = () => {
            if (!cv || !ctx) return;
            const w = cv.width, h = cv.height;
            ctx.fillStyle = '#0e151a';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = 'rgba(255,255,255,.07)';
            ctx.lineWidth = 1;
            for (let g = 1; g < 10; g++) {
              const gx = (g / 10) * w, gy = (g / 10) * h;
              ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
            }
            ctx.font = '10px sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,.45)';
            towns.forEach(([nm, tx, tz]) => {
              if (tx > mapSize || tz > mapSize) return;
              const px = (tx / mapSize) * w, py = h - (tz / mapSize) * h;
              ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
              ctx.fillText(nm, px + 4, py + 3);
            });
            (P.d.online || []).forEach(pl => {
              const parts = pl.pos ? pl.pos.split(/\s+/) : null;
              if (!parts || parts.length < 3) return;
              const px = (+parts[0] / mapSize) * w, py = h - (+parts[2] / mapSize) * h;
              if (!isFinite(px) || !isFinite(py)) return;
              ctx.fillStyle = pl.steam64 === ds.s ? '#3fb950' : '#58a6ff';
              ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill();
            });
            const vx = parseFloat(xEl.value), vz = parseFloat(zEl.value);
            if (isFinite(vx) && isFinite(vz) && vx > 0 && vz > 0 && vx <= mapSize && vz <= mapSize) {
              const px = (vx / mapSize) * w, py = h - (vz / mapSize) * h;
              ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 2;
              ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.stroke();
              ctx.fillStyle = '#ff7a1a';
              ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill();
            }
          };
          const applyPair = txt => {
            const pair = parsePair(txt);
            if (!pair) return false;
            xEl.value = Math.round(pair[0]);
            zEl.value = Math.round(pair[1]);
            drawMap();
            return true;
          };
          if (pairEl) {
            pairEl.oninput = () => applyPair(pairEl.value);
            pairEl.onpaste = e => {
              const txt = (e.clipboardData || window.clipboardData)?.getData('text') || '';
              if (applyPair(txt)) { e.preventDefault(); pairEl.value = txt.trim(); }
            };
            setTimeout(() => pairEl.focus(), 50);
          }
          xEl.oninput = drawMap;
          zEl.oninput = drawMap;
          xEl.onpaste = e => {
            const txt = (e.clipboardData || window.clipboardData)?.getData('text') || '';
            if (applyPair(txt)) { e.preventDefault(); if (pairEl) pairEl.value = txt.trim(); }
          };
          if (cv) cv.onclick = e => {
            const r = cv.getBoundingClientRect();
            const nx = Math.max(1, Math.min(mapSize, Math.round(((e.clientX - r.left) / r.width) * mapSize)));
            const nz = Math.max(1, Math.min(mapSize, Math.round((1 - (e.clientY - r.top) / r.height) * mapSize)));
            xEl.value = nx; zEl.value = nz;
            if (pairEl) pairEl.value = `${nx} / ${nz}`;
            drawMap();
          };
          drawMap();
        },
      });
      if (!ok) return;
      const targetSteam64 = $('#plTpTo').value;
      if (targetSteam64) return runBridgeAction({ action: 'teleport', steam64: ds.s, guid: ds.g, targetSteam64 });
      const x = parseFloat($('#plTpX').value), z = parseFloat($('#plTpZ').value);
      if (!isFinite(x) || !isFinite(z) || x <= 0 || z <= 0 || x > mapSize || z > mapSize) {
        toast(t('pl.tp.badCoords', { m: mapSize }), 'err');
        return;
      }
      return runBridgeAction({ action: 'teleport', steam64: ds.s, guid: ds.g, x, y: 0, z });
    }
    if (a === 'give_item') {
      let searchTimer = null, searchSeq = 0;
      const loadThumb = (cls, slotEl) => {
        if (giveImgCache.has(cls)) {
          const cached = giveImgCache.get(cls);
          if (typeof cached === 'string') { slotEl.innerHTML = `<img src="${cached}" alt="">`; return; }
          if (cached === null) return;
        }
        const p = fetch('/api/items/img/' + encodeURIComponent(cls), { headers: { 'X-Warden-Token': TOKEN } })
          .then(async r => r.ok ? URL.createObjectURL(await r.blob()) : null)
          .catch(() => null)
          .then(url => { giveImgCache.set(cls, url); return url; });
        giveImgCache.set(cls, p);
        p.then(url => { if (url && slotEl.isConnected) slotEl.innerHTML = `<img src="${url}" alt="">`; });
      };
      const ok = await modal({
        title: t('pl.a.give'), yes: t('pl.send'),
        body: `<div class="field"><label>${t('pl.give.search')}</label><input id="plGiveQ" type="search" placeholder="${esc(t('pl.give.searchPh'))}"></div>
          <div id="plGiveList" class="pl-give-list"><div class="dim" style="padding:10px;font-size:12px">${t('pl.loading')}</div></div>
          <div class="row mt" style="gap:8px">
            <div class="field" style="flex:2"><label>${t('pl.give.cls')}</label><input id="plGiveCls" type="text" class="mono" placeholder="TacticalBaconCan"></div>
            <div class="field" style="flex:1"><label>${t('pl.give.qty')}</label><input id="plGiveQty" type="number" min="0" value="0"></div>
          </div>`,
        onOpen: () => {
          const qEl = $('#plGiveQ'), listEl = $('#plGiveList'), clsEl = $('#plGiveCls');
          const highlight = () => {
            const cur = clsEl.value.trim().toLowerCase();
            listEl.querySelectorAll('.pl-give-row').forEach(row => row.classList.toggle('on', row.dataset.cls.toLowerCase() === cur));
          };
          const doSearch = async q => {
            const seq = ++searchSeq;
            try {
              const r = await api('/api/items/search?limit=25&q=' + encodeURIComponent(q));
              if (seq !== searchSeq || !listEl.isConnected) return;
              const items = r && r.items ? r.items : [];
              if (!items.length) {
                listEl.innerHTML = `<div class="dim" style="padding:10px;font-size:12px">${t(r && r.state === 'building' ? 'pl.give.building' : 'pl.give.empty')}</div>`;
                return;
              }
              listEl.innerHTML = items.map(it => `<div class="pl-give-row" data-cls="${esc(it.cls)}">
                <div class="pl-give-img" data-img-cls="${esc(it.cls)}">·</div>
                <div class="pl-give-meta"><b>${esc(it.name || it.cls)}</b><span class="mono">${esc(it.cls)}</span></div>
                ${it.source && it.source !== 'DayZ' ? `<span class="lt-mini">${esc(it.source)}</span>` : ''}
              </div>`).join('');
              listEl.querySelectorAll('.pl-give-row').forEach(row => {
                row.onclick = () => { clsEl.value = row.dataset.cls; highlight(); };
                const imgSlot = row.querySelector('[data-img-cls]');
                if (imgSlot) loadThumb(row.dataset.cls, imgSlot);
              });
              highlight();
            } catch (e) {
              if (seq === searchSeq && listEl.isConnected)
                listEl.innerHTML = `<div class="dim" style="padding:10px;font-size:12px">${esc(e.message)}</div>`;
            }
          };
          qEl.oninput = () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => doSearch(qEl.value.trim()), 180);
          };
          clsEl.oninput = highlight;
          doSearch('');
          setTimeout(() => qEl.focus(), 50);
        },
      });
      if (!ok) return;
      const classname = $('#plGiveCls').value.trim();
      if (!classname) return;
      return runBridgeAction({ action: 'give_item', steam64: ds.s, guid: ds.g, classname, qty: parseInt($('#plGiveQty').value, 10) || 0 });
    }
    if (a === 'adjust_balance') {
      const ok = await modal({ title: t('pl.a.bal'), yes: t('b.save'),
        body: `<div class="dim" style="font-size:12px;margin-bottom:8px">${t('pl.c.balance')}: <b class="mono">${num(ds.bal || 0)}</b></div>
          <div class="field"><label>${t('pl.bal.delta')}</label><input id="plBalDelta" type="number" step="100" placeholder="5000 / -1000"></div>`,
        onOpen: () => setTimeout(() => $('#plBalDelta').focus(), 50) });
      if (!ok) return;
      const delta = parseInt($('#plBalDelta').value, 10) || 0;
      if (!delta) return;
      return runBridgeAction({ action: 'adjust_balance', steam64: ds.s, guid: ds.g, delta });
    }
    if (a === 'wl') return run('/api/players/whitelist', { steam64: ds.s, name: ds.n || '', on: true }, 'pl.wlRestart');
    if (a === 'unwl') {
      if (await confirmBox(t('pl.wlRemoveQ'), t('pl.wlRemoveD', { s: esc(ds.s) }), t('pl.remove'), true)) run('/api/players/whitelist', { steam64: ds.s, on: false }, 'pl.wlRestart');
      return;
    }
    if (a === 'addWl' || a === 'addPlayer') return addSteam(a === 'addWl');
    if (a === 'forget') {
      if (await confirmBox(t('pl.forgetQ', { n: esc(nameOf(ds.g)) }), t('pl.forgetD'), t('pl.forget'), true)) {
        P.sel = null;
        if (window.PlDetail) window.PlDetail.clearDetail();
        run('/api/players/forget', { guid: ds.g });
      }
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
  async function ban(guid, preset) {
    preset = preset || {};
    const knownPlayer = guid && (P.d.online.find(p => p.guid === guid) || rec(guid));
    const who = knownPlayer ? knownPlayer.name : null;
    const online = guid && P.d.online.some(p => p.guid === guid);
    const ok = await modal({ title: who ? t('pl.banQ', { n: esc(who) }) : t('pl.addBan'), yes: t('pl.ban'), danger: true,
      body: `${who ? '' : `<div class="field"><label>${t('pl.target')}</label><input type="text" id="plTgt" class="mono" value="${esc(guid || '')}" placeholder="7656… / GUID / IP"><div class="dim" style="font-size:12px;margin-top:4px">${t('pl.targetH')}</div></div>`}
        <div class="field mt"><label>${t('pl.duration')}</label><select id="plDur">${DUR.map(([m, k]) => `<option value="${m}" ${m === 0 ? 'selected' : ''}>${t(k)}</option>`).join('')}<option value="x">${t('pl.d.custom')}</option></select>
          <input id="plDurX" type="number" min="1" placeholder="${esc(t('pl.minutes'))}" style="display:none;margin-top:6px"></div>
        <div class="field mt"><label>${t('pl.reason')}</label><input type="text" id="plWhy" maxlength="120" value="${esc(preset.reason || '')}" placeholder="${esc(t('pl.reasonH'))}"></div>
        <div class="field mt"><label>${t('pl.bh.note')}</label><textarea id="plBanNote" rows="3" style="width:100%;resize:vertical" placeholder="${esc(t('pl.bh.noteH'))}">${esc(preset.note || '')}</textarea></div>
        <div class="dim" style="font-size:12px;margin-top:8px">${t(online ? 'pl.banOnlineD' : P.d.rcon === 'ok' ? 'pl.banLiveD' : 'pl.banFileD')}</div>`,
      onOpen: () => { $('#plDur').onchange = () => { $('#plDurX').style.display = $('#plDur').value === 'x' ? '' : 'none'; }; } });
    if (!ok) return;
    const d = $('#plDur').value, minutes = d === 'x' ? parseInt($('#plDurX').value, 10) || 0 : +d;
    if (d === 'x' && minutes <= 0) { toast(t('pl.badMinutes'), 'err'); return; }
    const target = (knownPlayer ? guid : $('#plTgt').value.trim()) || guid;
    if (!target) { toast(t('err.plBadId'), 'err'); return; }
    const done = await run('/api/players/ban', { target, minutes, reason: $('#plWhy').value, note: $('#plBanNote').value, alertId: preset.alertId || '' });
    if (done && preset.afterOk) preset.afterOk();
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
  $$('#plMode button').forEach(b => b.onclick = () => {
    P.mode = b.dataset.m;
    try { localStorage.setItem('warden.plMode', P.mode); } catch (e) { }
    if (P.mode === 'rankings' && window.PlDetail && !window.PlDetail.state.rankings) {
      window.PlDetail.loadRankings().then(() => { if (P.d) render(); });
    }
    if (P.mode === 'bases' && window.BasesUI && !window.BasesUI.state.summary) {
      window.BasesUI.loadSummary(true).then(() => { if (P.d) render(); });
    }
    if (P.mode === 'anticheat' && window.AntiCheatUI && !window.AntiCheatUI.state.data) {
      window.AntiCheatUI.loadAlerts(true).then(() => { if (P.d) render(); });
    }
    if (P.d) render();
  });
  $('#plQ').oninput = () => { P.q = $('#plQ').value.trim().toLowerCase(); if (P.d) render(); };
  $('#plReload').onclick = () => load(true);
  $('#plSayAll').onclick = () => say(null);

  const prevView = window.onShowView;
  window.onShowView = v => {
    if (prevView) prevView(v);
    clearInterval(P.timer); P.timer = null;
    if (v === 'players') { load(); P.timer = setInterval(() => { if (view === 'players' && !$('#modal').classList.contains('on')) load(); }, 10000); }
  };
  window.onAcCountChanged = n => { if (P.d) { P.d.openAlerts = n; renderTop(); } };
  const prevNav = window.onStatusNav;
  window.onStatusNav = s => {
    if (prevNav) prevNav(s);
    const n = s.server && s.players ? s.players.length : 0, ac = s.openAlerts || 0, el = $('#bdPlayers');
    if (el) {
      if (ac > 0) { el.style.display = ''; el.textContent = `!${ac}`; el.title = t('ac.openBadge', { n: ac }); }
      else { el.style.display = n ? '' : 'none'; el.textContent = n || ''; el.title = ''; }
    }
  };
  try { if (localStorage.getItem('warden.view') === 'players') window.onShowView('players'); } catch (e) { }
})();
