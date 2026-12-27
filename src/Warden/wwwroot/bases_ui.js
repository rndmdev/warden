// Warden - Bases tab: world scanner, registered vs unregistered clustering, interactive canvas map, build/container audit, live container inspector
'use strict';
(() => {
  const CHERNARUS_MARKS = [
    ['Cherno', 6700, 2600], ['Elektro', 10300, 2200], ['Berezino', 12400, 9600],
    ['Altar', 8100, 9100], ['NWAF', 4500, 10200], ['Tisy', 1700, 14000],
    ['Zelenogorsk', 2700, 5300], ['Stary', 6100, 7700], ['Severograd', 8100, 12600],
    ['Svetlo', 13900, 13200], ['Vybor', 3800, 8900], ['Balota', 4500, 2400],
    ['Krasnostav', 11200, 12200], ['Pavlovo', 1700, 3800], ['Gorka', 9500, 8800],
    ['Novodmitrovsk', 11500, 14500],
  ];

  const B = {
    view: 'map',          // map | list | audit
    cat: 'all',           // all | registered | unregistered | stash
    evKind: '',
    evQ: '',
    selId: null,
    panelTab: 'overview', // overview | containers | audit
    summary: null,
    detail: null,
    events: null,
    loading: false,
    scanning: false,
    containers: new Map(), // containerId -> snapshot
    openNodes: new Set(),
    layers: { reg: true, unreg: true, stash: true, players: true },
    cam: { zoom: 1, ox: 0, oy: 0 }, // normalized view
    drag: null,
    hover: null,
  };

  try {
    const v = localStorage.getItem('warden.bsView');
    if (['map', 'list', 'audit'].includes(v)) B.view = v;
    const pt = localStorage.getItem('warden.bsPanelTab');
    if (['overview', 'containers', 'audit'].includes(pt)) B.panelTab = pt;
  } catch (e) { }

  const pct01 = v => v == null || !isFinite(v) ? 0 : Math.max(0, Math.min(100, Math.round(v * 100)));
  const hlDot = h01 => {
    const l = h01 == null ? 0 : h01 >= 0.7 ? 0 : h01 >= 0.5 ? 1 : h01 >= 0.3 ? 2 : h01 > 0.05 ? 3 : 4;
    return `<span class="pl-hl pl-hl${l}"></span>`;
  };
  const evBadge = k => {
    const label = t('bs.ev.' + k);
    return `<span class="bs-ev-tag bs-ev-${esc(k)}">${esc(label === 'bs.ev.' + k ? k : label)}</span>`;
  };
  const catBadge = c => c === 'registered'
    ? `<span class="tag ok">${t('bs.cat.reg')}</span>`
    : c === 'unregistered'
      ? `<span class="tag warn">${t('bs.cat.unreg')}</span>`
      : `<span class="lt-mini">${t('bs.cat.stash')}</span>`;

  async function loadSummary(silent) {
    if (B.loading) return B.summary;
    B.loading = true;
    try {
      B.summary = await api('/api/bases');
      if (B.selId) await loadDetail(B.selId, true);
      if (B.view === 'audit') await loadEvents(true);
      return B.summary;
    } catch (e) {
      if (!silent) toast(e.message, 'err');
      return null;
    } finally {
      B.loading = false;
    }
  }

  async function loadDetail(id, silent) {
    if (!id) { B.detail = null; return null; }
    try {
      const d = await api('/api/bases/' + encodeURIComponent(id) + '/detail');
      if (B.selId === id) B.detail = d;
      return d;
    } catch (e) {
      if (!silent) toast(e.message, 'err');
      if (B.selId === id) B.detail = null;
      return null;
    }
  }

  async function loadEvents(silent) {
    try {
      const qs = new URLSearchParams({ limit: '250' });
      if (B.evKind) qs.set('kind', B.evKind);
      if (B.evQ.trim()) qs.set('q', B.evQ.trim());
      const r = await api('/api/bases/events?' + qs.toString());
      B.events = r.items || [];
    } catch (e) {
      if (!silent) toast(e.message, 'err');
    }
  }

  async function triggerScan(onDone) {
    if (B.scanning) return;
    B.scanning = true;
    if (onDone) onDone();
    try {
      const r = await api('/api/bases/scan', {});
      if (r.summary) B.summary = r.summary;
      toast(r.message || (r.ok ? t('bs.scanOk') : t('pl.actionFail')), r.ok ? 'ok' : 'err');
      if (B.selId) await loadDetail(B.selId, true);
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      B.scanning = false;
      if (onDone) onDone();
    }
  }

  function allBasesList() {
    const s = B.summary;
    if (!s) return [];
    return [...(s.registered || []), ...(s.unregistered || []), ...(s.stashes || [])];
  }

  function renderTreeNode(node, pathKey) {
    if (!node) return '';
    const cls = node.type || node.classname || '';
    const atts = node.attachments || [];
    const cargo = node.cargo || [];
    const kids = [
      ...atts.map((a, i) => ({ n: a, k: `${pathKey}/a${i}` })),
      ...cargo.map((c, i) => ({ n: c, k: `${pathKey}/c${i}` })),
    ];
    const hasKids = kids.length > 0;
    const isOpen = B.openNodes.has(pathKey) || pathKey.indexOf('/') === -1;
    const meta = [];
    if (node.ammo != null && node.ammo >= 0) meta.push(node.ammoMax > 0 ? `${node.ammo}/${node.ammoMax}` : `${node.ammo}`);
    else if (node.qty > 1 || node.qtyMax > 1) meta.push(node.qtyMax > 0 ? `${Math.round(node.qty)}/${Math.round(node.qtyMax)}` : `×${Math.round(node.qty)}`);
    if (node.health != null) meta.push(`${pct01(node.health)}%`);
    const tog = hasKids ? `<span class="pl-tog" data-btog="${esc(pathKey)}">${isOpen ? '▼' : '▶'}</span>` : `<span class="pl-tog"></span>`;
    return `<div>
      <div class="pl-item">${tog}${hlDot(node.health)}<span class="nm mono" data-cls="${esc(cls)}">${esc(cls)}</span><span class="meta">${esc(meta.join(' · '))}</span></div>
      ${hasKids && isOpen ? `<div class="pl-kids">${kids.map(x => renderTreeNode(x.n, x.k)).join('')}</div>` : ''}
    </div>`;
  }

  /* ---------------- Canvas Map ---------------- */
  function mapTransform(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 460;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const size = B.summary?.mapSize || 15360;
    const baseScale = Math.min(w, h) / size;
    const scale = baseScale * B.cam.zoom;
    const cx = w / 2 + B.cam.ox;
    const cy = h / 2 + B.cam.oy;
    const toScreen = (wx, wz) => [cx + (wx - size / 2) * scale, cy - (wz - size / 2) * scale];
    return { dpr, w, h, size, scale, toScreen };
  }

  function drawMap(canvas) {
    if (!canvas || !B.summary) return;
    const ctx = canvas.getContext('2d');
    const { dpr, w, h, size, scale, toScreen } = mapTransform(canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Map bounds
    const [x0, y0] = toScreen(0, size);
    const [x1, y1] = toScreen(size, 0);
    ctx.fillStyle = 'rgba(20, 32, 42, 0.92)';
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

    // 1km grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.font = '10px monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    for (let km = 0; km <= size; km += 1000) {
      const [gx, gyTop] = toScreen(km, size);
      const [, gyBot] = toScreen(km, 0);
      ctx.beginPath(); ctx.moveTo(gx, gyTop); ctx.lineTo(gx, gyBot); ctx.stroke();
      const [gxL, gy] = toScreen(0, km);
      const [gxR] = toScreen(size, km);
      ctx.beginPath(); ctx.moveTo(gxL, gy); ctx.lineTo(gxR, gy); ctx.stroke();
      if (km % 2000 === 0 || B.cam.zoom >= 2) {
        const lbl = String(Math.round(km / 1000)).padStart(2, '0');
        ctx.fillText(lbl, gx + 2, y0 + 11);
        ctx.fillText(lbl, x0 + 3, gy - 2);
      }
    }

    // Outer frame
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);

    // Chernarus landmarks
    if ((B.summary.mapName || '').includes('chernarus')) {
      ctx.font = B.cam.zoom >= 2 ? '11px sans-serif' : '10px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.36)';
      for (const [name, lx, lz] of CHERNARUS_MARKS) {
        const [sx, sy] = toScreen(lx, lz);
        if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 20) continue;
        ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fill();
        ctx.fillText(name, sx + 4, sy + 3);
      }
    }

    const drawMarker = (b, color, radiusPx) => {
      const [sx, sy] = toScreen(b.x, b.z);
      if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) return;
      const worldR = Math.max(radiusPx, (b.radiusM || 45) * scale);
      if (b.category !== 'stash') {
        ctx.beginPath();
        ctx.arc(sx, sy, worldR, 0, Math.PI * 2);
        ctx.fillStyle = color.replace('1)', '0.16)');
        ctx.fill();
        ctx.lineWidth = B.selId === b.id ? 2.5 : 1.2;
        ctx.strokeStyle = B.selId === b.id ? '#ffffff' : color.replace('1)', '0.75)');
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(sx, sy, B.selId === b.id ? 6 : radiusPx, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (B.selId === b.id || B.hover?.id === b.id) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (B.cam.zoom >= 1.8 || B.selId === b.id) {
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = '#fff';
        ctx.fillText(b.name, sx + 8, sy + 4);
      }
    };

    if (B.layers.stash) for (const b of B.summary.stashes || []) drawMarker(b, 'rgba(227, 179, 65, 1)', 4);
    if (B.layers.unreg) for (const b of B.summary.unregistered || []) drawMarker(b, 'rgba(240, 136, 62, 1)', 5.5);
    if (B.layers.reg) for (const b of B.summary.registered || []) drawMarker(b, 'rgba(63, 185, 80, 1)', 6);

    if (B.layers.players) {
      for (const p of B.summary.onlinePlayers || []) {
        const [sx, sy] = toScreen(p.x, p.z);
        ctx.beginPath();
        ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#58a6ff';
        ctx.fill();
        ctx.strokeStyle = '#0d1117';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = '10px sans-serif';
        ctx.fillStyle = '#a5d6ff';
        ctx.fillText(p.name || '?', sx + 6, sy + 3);
      }
    }
  }

  function findHitAt(canvas, mx, my) {
    if (!canvas || !B.summary) return null;
    const { toScreen } = mapTransform(canvas);
    const list = [];
    if (B.layers.reg) list.push(...(B.summary.registered || []));
    if (B.layers.unreg) list.push(...(B.summary.unregistered || []));
    if (B.layers.stash) list.push(...(B.summary.stashes || []));
    let best = null, bestD = 16;
    for (const b of list) {
      const [sx, sy] = toScreen(b.x, b.z);
      const d = Math.hypot(mx - sx, my - sy);
      if (d <= bestD) { bestD = d; best = b; }
    }
    return best;
  }

  /* ---------------- Main Area Render ---------------- */
  function renderMain(tbl, toolsEl, countEl, matchFn, onRender) {
    if (!B.summary) {
      if (!B.loading) loadSummary(true).then(onRender);
      tbl.innerHTML = `<div class="empty" style="padding:28px 16px">${t('pl.loading')}</div>`;
      return;
    }
    const s = B.summary;
    toolsEl.innerHTML = `
      <span class="dim" style="font-size:12px">${s.lastScanAtUtc ? t('bs.lastScan', { t: fmtDate(s.lastScanAtUtc) }) : t('bs.noScan')}</span>
      <button class="btn sm tonal" id="bsScanBtn" ${!s.bridgeOnline || B.scanning ? 'disabled' : ''}>${B.scanning ? t('bs.scanning') : t('bs.scanNow')}</button>`;
    countEl.textContent = `${(s.registered || []).length} / ${(s.unregistered || []).length} / ${(s.stashes || []).length}`;
    const scanBtn = $('#bsScanBtn');
    if (scanBtn) scanBtn.onclick = () => triggerScan(onRender);

    const subTabs = `<div class="pl-subtabs">
      <button class="btn sm ${B.view === 'map' ? 'tonal' : ''}" data-bsv="map">${t('bs.v.map')}</button>
      <button class="btn sm ${B.view === 'list' ? 'tonal' : ''}" data-bsv="list">${t('bs.v.list')} (${allBasesList().length})</button>
      <button class="btn sm ${B.view === 'audit' ? 'tonal' : ''}" data-bsv="audit">${t('bs.v.audit')} (${s.recentEventsCount || 0})</button>
    </div>`;

    let html = subTabs;
    if (!s.bridgeOnline) {
      html += `<div class="note info" style="margin:6px 16px 8px">${ic('info')}<span>${t('bs.bridgeNote')}</span></div>`;
    }

    if (B.view === 'map') {
      html += `<div class="bs-legend">
        <label><input type="checkbox" data-bsl="reg" ${B.layers.reg ? 'checked' : ''}><span class="bs-swatch" style="background:#3fb950"></span>${t('bs.cat.reg')} (${(s.registered || []).length})</label>
        <label><input type="checkbox" data-bsl="unreg" ${B.layers.unreg ? 'checked' : ''}><span class="bs-swatch" style="background:#f0883e"></span>${t('bs.cat.unreg')} (${(s.unregistered || []).length})</label>
        <label><input type="checkbox" data-bsl="stash" ${B.layers.stash ? 'checked' : ''}><span class="bs-swatch" style="background:#e3b341"></span>${t('bs.cat.stash')} (${(s.stashes || []).length})</label>
        <label><input type="checkbox" data-bsl="players" ${B.layers.players ? 'checked' : ''}><span class="bs-swatch" style="background:#58a6ff"></span>${t('bs.onlinePl')} (${(s.onlinePlayers || []).length})</label>
        <span style="flex:1"></span>
        <button class="btn sm text" id="bsResetCam">${t('bs.resetView')}</button>
      </div>
      <div class="bs-map-wrap">
        <canvas class="bs-map-canvas" id="bsCanvas"></canvas>
        <div class="bs-map-tip" id="bsTip"></div>
      </div>`;
    } else if (B.view === 'list') {
      const filters = [
        ['all', t('bs.f.all')],
        ['registered', t('bs.cat.reg')],
        ['unregistered', t('bs.cat.unreg')],
        ['stash', t('bs.cat.stash')],
      ];
      html += `<div class="pl-subtabs" style="margin-top:4px">${filters.map(([id, lbl]) => `<button class="btn sm ${B.cat === id ? 'on' : ''}" data-bsc="${id}">${lbl}</button>`).join('')}</div>`;
      const rows = allBasesList().filter(b =>
        (B.cat === 'all' || b.category === B.cat) &&
        matchFn(b.name, b.ownerName, b.ownerSteamId, b.clanName, ...(b.builders || []).map(x => x.name)));
      if (!rows.length) {
        html += `<div class="empty" style="padding:28px 16px">${t('bs.empty')}</div>`;
      } else {
        html += `<table><thead><tr>
          <th>${t('pl.c.name')}</th><th>${t('bs.c.who')}</th><th class="r">${t('pl.c.pos')}</th>
          <th class="r">${t('bs.c.struct')}</th><th class="r">${t('bs.c.cont')}</th><th>${t('bs.c.last')}</th>
        </tr></thead><tbody>${rows.map(b => `<tr data-bid="${esc(b.id)}" class="${B.selId === b.id ? 'act' : ''}">
          <td>${catBadge(b.category)} <b>${esc(b.name)}</b></td>
          <td>${b.ownerName ? `${esc(b.ownerName)}${b.clanName ? ` <span class="dim">[${esc(b.clanName)}]</span>` : ''}` : (b.builders && b.builders.length ? esc(b.builders.slice(0, 2).map(x => x.name).join(', ')) : '<span class="dim">—</span>')}</td>
          <td class="r mono">${Math.round(b.x)} / ${Math.round(b.z)}</td>
          <td class="r mono">${b.flagsCount ? `🚩${b.flagsCount} ` : ''}${b.wallsCount}W ${b.gatesCount}G ${b.towersCount}T ${b.tentsCount}⛺</td>
          <td class="r mono">${b.containersCount} (${b.totalItemsInContainers})</td>
          <td class="dim" style="font-size:12px">${b.lastActivityAtUtc ? fmtDate(b.lastActivityAtUtc) : '—'}</td>
        </tr>`).join('')}</tbody></table>`;
      }
    } else {
      const kinds = ['', 'place', 'build', 'dismantle', 'destroy', 'cargo_in', 'cargo_out'];
      html += `<div class="row" style="gap:8px;margin:4px 16px 8px">
        <select id="bsEvKind">${kinds.map(k => `<option value="${k}" ${B.evKind === k ? 'selected' : ''}>${k ? t('bs.ev.' + k) : t('bs.f.all')}</option>`).join('')}</select>
        <input type="search" id="bsEvQ" value="${esc(B.evQ)}" placeholder="${esc(t('bs.evSearch'))}" style="flex:1;max-width:300px">
      </div>`;
      if (!B.events) {
        loadEvents(true).then(onRender);
        html += `<div class="empty" style="padding:28px 16px">${t('pl.loading')}</div>`;
      } else if (!B.events.length) {
        html += `<div class="empty" style="padding:28px 16px">${t('bs.noEvents')}</div>`;
      } else {
        html += `<table><thead><tr>
          <th>${t('pl.bh.date')}</th><th>${t('bs.c.action')}</th><th>${t('pl.c.who')}</th>
          <th>${t('bs.c.item')}</th><th>${t('bs.c.base')}</th><th class="r">${t('pl.c.pos')}</th>
        </tr></thead><tbody>${B.events.map(e => `<tr ${e.baseId ? `data-bid="${esc(e.baseId)}"` : ''}>
          <td class="mono" style="font-size:11.5px">${fmtDate(e.timestampUtc)}</td>
          <td>${evBadge(e.kind)}</td>
          <td><b>${esc(e.playerName || e.steam64 || '—')}</b></td>
          <td class="mono" data-cls="${esc(e.itemType || e.objType)}">${esc(e.itemType || e.objType)}${e.itemQty > 1 ? ` ×${e.itemQty}` : ''}</td>
          <td>${e.baseName ? esc(e.baseName) : '<span class="dim">—</span>'}</td>
          <td class="r mono">${Math.round(e.x)} / ${Math.round(e.z)}</td>
        </tr>`).join('')}</tbody></table>`;
      }
    }

    tbl.innerHTML = html;

    tbl.querySelectorAll('[data-bsv]').forEach(btn => btn.onclick = () => {
      B.view = btn.dataset.bsv;
      try { localStorage.setItem('warden.bsView', B.view); } catch (e) { }
      if (B.view === 'audit') loadEvents(true).then(onRender);
      onRender();
    });
    tbl.querySelectorAll('[data-bsc]').forEach(btn => btn.onclick = () => { B.cat = btn.dataset.bsc; onRender(); });
    tbl.querySelectorAll('[data-bsl]').forEach(chk => chk.onchange = () => { B.layers[chk.dataset.bsl] = chk.checked; drawMap($('#bsCanvas')); });
    tbl.querySelectorAll('tr[data-bid]').forEach(tr => tr.onclick = () => {
      B.selId = tr.dataset.bid;
      loadDetail(B.selId, true).then(onRender);
      onRender();
    });
    const evK = $('#bsEvKind');
    if (evK) evK.onchange = () => { B.evKind = evK.value; loadEvents(true).then(onRender); };
    const evQ = $('#bsEvQ');
    if (evQ) evQ.oninput = () => {
      B.evQ = evQ.value;
      clearTimeout(B._evDeb);
      B._evDeb = setTimeout(() => loadEvents(true).then(() => {
        const nf = $('#bsEvQ');
        if (document.activeElement !== nf) onRender();
      }), 300);
    };
    const rst = $('#bsResetCam');
    if (rst) rst.onclick = () => { B.cam = { zoom: 1, ox: 0, oy: 0 }; drawMap($('#bsCanvas')); };

    const canvas = $('#bsCanvas');
    if (canvas) {
      drawMap(canvas);
      canvas.onwheel = e => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.25 : 0.8;
        const nextZoom = Math.max(1, Math.min(12, B.cam.zoom * factor));
        const ratio = nextZoom / B.cam.zoom;
        B.cam.ox = (mx - rect.width / 2) - ((mx - rect.width / 2) - B.cam.ox) * ratio;
        B.cam.oy = (my - rect.height / 2) - ((my - rect.height / 2) - B.cam.oy) * ratio;
        B.cam.zoom = nextZoom;
        drawMap(canvas);
      };
      canvas.onmousedown = e => {
        B.drag = { x: e.clientX, y: e.clientY, ox: B.cam.ox, oy: B.cam.oy, moved: false };
        canvas.classList.add('drag');
      };
      window.addEventListener('mouseup', () => {
        if (B.drag) { B.drag = null; canvas.classList.remove('drag'); }
      });
      canvas.onmousemove = e => {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;
        if (B.drag) {
          const dx = e.clientX - B.drag.x, dy = e.clientY - B.drag.y;
          if (Math.hypot(dx, dy) > 4) B.drag.moved = true;
          B.cam.ox = B.drag.ox + dx;
          B.cam.oy = B.drag.oy + dy;
          drawMap(canvas);
          return;
        }
        const hit = findHitAt(canvas, mx, my);
        B.hover = hit;
        const tip = $('#bsTip');
        if (tip) {
          if (hit) {
            tip.style.display = 'block';
            tip.style.left = Math.min(rect.width - 220, mx + 12) + 'px';
            tip.style.top = Math.max(8, my - 10) + 'px';
            tip.innerHTML = `<b>${esc(hit.name)}</b><div class="dim">${Math.round(hit.x)} / ${Math.round(hit.z)} · ${t('bs.cat.' + (hit.category === 'registered' ? 'reg' : hit.category === 'unregistered' ? 'unreg' : 'stash'))}</div>
              <div class="mono" style="margin-top:3px">W:${hit.wallsCount} G:${hit.gatesCount} T:${hit.towersCount} C:${hit.containersCount} (${hit.totalItemsInContainers})</div>`;
          } else tip.style.display = 'none';
        }
        drawMap(canvas);
      };
      canvas.onclick = e => {
        if (B.drag?.moved) return;
        const rect = canvas.getBoundingClientRect();
        const hit = findHitAt(canvas, e.clientX - rect.left, e.clientY - rect.top);
        if (hit) {
          B.selId = hit.id;
          loadDetail(B.selId, true).then(onRender);
          onRender();
        }
      };
    }
  }

  /* ---------------- Right Detail Panel ---------------- */
  function renderPanel(box, wireCb, onRender) {
    if (!B.selId) {
      box.innerHTML = `<h2>${t('bs.p.title')}</h2><p class="muted" style="font-size:13px;line-height:1.5">${t('bs.p.desc')}</p>`;
      return;
    }
    const d = B.detail && B.detail.base?.id === B.selId ? B.detail : null;
    if (!d) {
      box.innerHTML = `<div class="dim" style="padding:18px;font-size:13px">${t('pl.loading')}</div>`;
      loadDetail(B.selId, true).then(onRender);
      return;
    }
    const b = d.base;
    const tabs = [['overview', 'pl.st.overview'], ['containers', 'bs.pt.cont'], ['audit', 'bs.pt.audit']];
    const containers = (b.objects || []).filter(o => o.kind === 'container' || o.kind === 'tent');
    const structs = (b.objects || []).filter(o => o.kind !== 'container' && o.kind !== 'tent');
    let body = '';

    if (B.panelTab === 'overview') {
      body = `<div class="pl-card-mini">
        <div class="pl-kv">
          <div><span>${t('pl.c.pos')}</span><b>${Math.round(b.x)} / ${Math.round(b.z)}</b></div>
          <div><span>${t('pl.b.radius')}</span><b>${Math.round(b.radiusM)} m</b></div>
          <div><span>${t('bs.k.flags')}</span><b>${b.flagsCount}</b></div>
          <div><span>${t('bs.k.walls')}</span><b>${b.wallsCount} / G ${b.gatesCount}</b></div>
          <div><span>${t('bs.k.towers')}</span><b>${b.towersCount}</b></div>
          <div><span>${t('bs.k.cont')}</span><b>${b.containersCount} (${b.totalItemsInContainers})</b></div>
        </div>
      </div>
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('bs.builders')}</b></div>
        ${b.builders && b.builders.length ? b.builders.map(x => `<div class="row" style="justify-content:space-between;font-size:12px;padding:2px 0">
          <span><b>${esc(x.name)}</b> <span class="mono dim">${esc(x.steam64.slice(-6))}</span></span>
          <span class="mono dim">B:${x.buildEvents} C:${x.cargoEvents}</span>
        </div>`).join('') : `<div class="dim" style="font-size:12px">${t('bs.noBuilders')}</div>`}
      </div>
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('bs.structs')} (${structs.length})</b></div>
        ${structs.length ? structs.slice(0, 40).map(o => `<div class="row" style="justify-content:space-between;font-size:12px;padding:2px 0">
          <span>${hlDot(o.health01)} <span class="mono">${esc(o.type)}</span>${o.locked ? ' 🔒' : ''}</span>
          <span class="mono dim">${o.kind}${o.flagHeight >= 0 ? ` ${Math.round(o.flagHeight * 100)}%` : ''}</span>
        </div>`).join('') : `<div class="dim" style="font-size:12px">—</div>`}
      </div>`;
    } else if (B.panelTab === 'containers') {
      body = containers.length ? containers.map(c => {
        const snap = B.containers.get(c.id);
        return `<div class="pl-card-mini">
          <div class="pl-card-mini-hd">
            <span class="mono" data-cls="${esc(c.type)}">${hlDot(c.health01)} <b>${esc(c.type)}</b> <span class="dim">(${c.itemCount})</span></span>
            <button class="btn sm" data-inspect="${esc(c.id)}" ${d.bridgeOnline ? '' : 'disabled'}>${t('bs.inspect')}</button>
          </div>
          ${snap && snap.root ? `<div class="pl-tree">${renderTreeNode(snap.root, c.id)}</div>` : ''}
        </div>`;
      }).join('') : `<div class="dim" style="font-size:12.5px;padding:10px 0">${t('bs.noCont')}</div>`;
    } else {
      const evs = d.events || [];
      body = evs.length ? evs.map(e => `<div style="border-top:1px solid var(--outline-v);padding:5px 0;font-size:12px">
        <div class="row" style="justify-content:space-between"><span>${evBadge(e.kind)} <b>${esc(e.playerName || e.steam64 || '—')}</b></span><span class="dim">${fmtDate(e.timestampUtc)}</span></div>
        <div class="mono dim" data-cls="${esc(e.itemType || e.objType)}">${esc(e.itemType || e.objType)}${e.itemQty > 1 ? ` ×${e.itemQty}` : ''} → ${esc(e.objType)}</div>
      </div>`).join('') : `<div class="dim" style="font-size:12.5px;padding:10px 0">${t('bs.noEvents')}</div>`;
    }

    box.innerHTML = `<div class="row" style="gap:8px;align-items:center">
        <h2 style="margin:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(b.name)}</h2>
        ${catBadge(b.category)}
      </div>
      ${b.ownerName ? `<div class="dim" style="font-size:12px;margin-top:3px">${t('pl.b.owner')}: ${esc(b.ownerName)}${b.clanName ? ` [${esc(b.clanName)}]` : ''}</div>` : ''}
      <div class="pl-tabs">${tabs.map(([id, key]) => `<button class="btn sm ${B.panelTab === id ? 'on' : ''}" data-bpt="${id}">${t(key)}</button>`).join('')}</div>
      <div style="flex:1;min-height:0;overflow:auto">${body}</div>`;

    box.querySelectorAll('[data-bpt]').forEach(btn => btn.onclick = () => {
      B.panelTab = btn.dataset.bpt;
      try { localStorage.setItem('warden.bsPanelTab', B.panelTab); } catch (e) { }
      renderPanel(box, wireCb, onRender);
    });
    box.querySelectorAll('[data-btog]').forEach(el => el.onclick = () => {
      const k = el.dataset.btog;
      if (B.openNodes.has(k)) B.openNodes.delete(k); else B.openNodes.add(k);
      renderPanel(box, wireCb, onRender);
    });
    box.querySelectorAll('[data-inspect]').forEach(btn => btn.onclick = async () => {
      const cid = btn.dataset.inspect;
      btn.disabled = true;
      try {
        const r = await api('/api/bases/inspect-container', { containerId: cid });
        if (r.snapshot) B.containers.set(cid, r.snapshot);
        toast(r.message || (r.ok ? t('bs.inspectOk') : t('pl.actionFail')), r.ok ? 'ok' : 'err');
      } catch (e) { toast(e.message, 'err'); }
      finally { btn.disabled = false; renderPanel(box, wireCb, onRender); }
    });
    wireCb(box);
  }

  window.BasesUI = {
    state: B,
    loadSummary,
    renderMain,
    renderPanel,
  };
})();
