// Warden - @WardenBridge & modular Vatra plugins config editor
'use strict';
(() => {
  window.VATRA_PLUGINS = window.VATRA_PLUGINS || {};

  const P = { data: null, selected: null, file: 'config.json', mode: 'visual', raw: '', loading: false };

  /* ---------------- Modular plugin renderers (extensible by future plugins) ---------------- */
  window.VATRA_PLUGINS.Core = {
    titleKey: 'plg.core.title',
    files: ['config.json'],
    defaults: { schemaVersion: 1, debugMode: false, autosaveIntervalSec: 300, currencyName: 'Vatra', defaultLanguage: 'uk', startingBalance: 0, enabledModules: [] },
    render(obj, onChange) {
      const d = obj || {};
      const langOpts = [['uk', 'Українська'], ['en', 'English']]
        .map(([v, l]) => `<option value="${v}" ${(d.defaultLanguage || 'uk') === v ? 'selected' : ''}>${l}</option>`).join('');
      return `<div class="form">
        <div class="field full check"><input type="checkbox" id="plgCoreDbg" ${d.debugMode ?? d.debug ? 'checked' : ''}><label for="plgCoreDbg">${t('plg.core.debug')}</label></div>
        <div class="field"><label for="plgCoreAuto">${t('plg.core.autosave')}</label><input type="number" id="plgCoreAuto" min="30" max="3600" value="${Number(d.autosaveIntervalSec ?? 300)}"></div>
        <div class="field"><label for="plgCoreCur">${t('plg.core.currency')}</label><input type="text" id="plgCoreCur" maxlength="32" value="${esc(d.currencyName ?? 'Vatra')}"></div>
        <div class="field"><label for="plgCoreLang">${t('plg.core.lang')}</label><select id="plgCoreLang">${langOpts}</select></div>
        <div class="field"><label for="plgCoreBal">${t('plg.core.startBal')}</label><input type="number" id="plgCoreBal" min="0" value="${Number(d.startingBalance ?? 0)}"></div>
      </div>
      <div class="dim mt" style="font-size:12px">${t('plg.core.schema')}: <span class="mono">${Number(d.schemaVersion ?? 1)}</span></div>`;
    },
    wire(root, obj, onChange) {
      const read = () => {
        const next = Object.assign({ schemaVersion: 1, enabledModules: [] }, obj || {});
        delete next.debug;
        next.debugMode = $('#plgCoreDbg').checked;
        next.autosaveIntervalSec = Math.max(30, parseInt($('#plgCoreAuto').value, 10) || 300);
        next.currencyName = ($('#plgCoreCur').value || 'Vatra').trim();
        next.defaultLanguage = $('#plgCoreLang').value || 'uk';
        next.startingBalance = Math.max(0, parseInt($('#plgCoreBal').value, 10) || 0);
        onChange(next);
      };
      root.querySelectorAll('input,select').forEach(el => {
        el.onchange = read;
        el.oninput = read;
      });
    },
  };

  const UI_HUD_MODULES = [
    ['gasFilter', 'plg.ui.m.gasFilter'],
    ['chemProtection', 'plg.ui.m.chemProtection'],
    ['armor', 'plg.ui.m.armor'],
    ['water', 'plg.ui.m.water'],
    ['food', 'plg.ui.m.food'],
    ['temperature', 'plg.ui.m.temperature'],
    ['blood', 'plg.ui.m.blood'],
    ['health', 'plg.ui.m.health'],
    ['stamina', 'plg.ui.m.stamina'],
    ['stomach', 'plg.ui.m.stomach'],
  ];

  const UI_ROUTE_CATS = ['Medical', 'Ammo', 'Food', 'Tools', 'Misc'];

  function uiDefaults() {
    return {
      schemaVersion: 1,
      hud: {
        enabled: true,
        hideVanillaRightHud: true,
        hideVanillaStamina: true,
        showNumbers: true,
        alwaysShowGasFilter: false,
        opacity: 0.88,
        scale: 1.0,
        rightOffsetX: 20,
        rightOffsetY: 24,
        leftOffsetX: 20,
        leftOffsetY: 24,
        statsSyncIntervalMs: 500,
        modules: {
          gasFilter: true, chemProtection: true, armor: true,
          water: true, food: true, temperature: true,
          blood: true, health: true, stamina: true, stomach: true,
        },
      },
      tooltips: {
        enabled: true, showWeight: true, showSlots: true, showConditionPct: true,
        showQuantity: true, showTemperature: true, showProtection: true, showNutrition: true,
      },
      inventory: {
        enableAutoPickupPriority: true,
        enableSortButton: true,
        enableSortHotkey: true,
        combineStacksOnSort: true,
        routeByCategoryOnSort: true,
        containerOrder: ['Vest', 'Body', 'Legs', 'Back'],
        categoryRoutes: [
          { category: 'Medical', containers: ['Body', 'Vest', 'Legs', 'Back'] },
          { category: 'Ammo', containers: ['Vest', 'Legs', 'Body', 'Back'] },
          { category: 'Food', containers: ['Back', 'Body', 'Legs', 'Vest'] },
          { category: 'Tools', containers: ['Legs', 'Back', 'Body', 'Vest'] },
          { category: 'Misc', containers: ['Back', 'Legs', 'Body', 'Vest'] },
        ],
      },
    };
  }

  function mergeUi(obj) {
    const def = uiDefaults();
    const src = obj || {};
    const hud = Object.assign({}, def.hud, src.hud || {});
    hud.modules = Object.assign({}, def.hud.modules, (src.hud && src.hud.modules) || {});
    const tooltips = Object.assign({}, def.tooltips, src.tooltips || {});
    const inventory = Object.assign({}, def.inventory, src.inventory || {});
    if (!Array.isArray(inventory.containerOrder) || !inventory.containerOrder.length)
      inventory.containerOrder = def.inventory.containerOrder.slice();
    if (!Array.isArray(inventory.categoryRoutes) || !inventory.categoryRoutes.length)
      inventory.categoryRoutes = def.inventory.categoryRoutes.map(r => ({ category: r.category, containers: r.containers.slice() }));
    return { schemaVersion: Number(src.schemaVersion ?? 1), hud, tooltips, inventory };
  }

  function parseSlotList(val, fallback) {
    const arr = String(val || '').split(',').map(s => s.trim()).filter(Boolean);
    return arr.length ? arr : fallback;
  }

  window.VATRA_PLUGINS.UI = {
    titleKey: 'plg.ui.title',
    files: ['config.json'],
    defaults: uiDefaults,
    render(obj) {
      const d = mergeUi(obj);
      const h = d.hud;
      const tt = d.tooltips;
      const inv = d.inventory;
      const routeMap = {};
      (inv.categoryRoutes || []).forEach(r => { if (r && r.category) routeMap[r.category] = r.containers || []; });

      const modBoxes = UI_HUD_MODULES.map(([k, lk]) =>
        `<label class="row" style="gap:6px;cursor:pointer;font-size:13px"><input type="checkbox" data-uimod="${k}" ${h.modules[k] ? 'checked' : ''}><span>${t(lk)}</span></label>`
      ).join('');

      const ttBoxes = [
        ['showWeight', 'plg.ui.tt.weight'],
        ['showSlots', 'plg.ui.tt.slots'],
        ['showConditionPct', 'plg.ui.tt.condPct'],
        ['showQuantity', 'plg.ui.tt.qty'],
        ['showTemperature', 'plg.ui.tt.temp'],
        ['showProtection', 'plg.ui.tt.prot'],
        ['showNutrition', 'plg.ui.tt.nutr'],
      ].map(([k, lk]) =>
        `<label class="row" style="gap:6px;cursor:pointer;font-size:13px"><input type="checkbox" data-uitt="${k}" ${tt[k] ? 'checked' : ''}><span>${t(lk)}</span></label>`
      ).join('');

      const routeRows = UI_ROUTE_CATS.map(cat => {
        const cur = (routeMap[cat] || inv.containerOrder).join(', ');
        return `<div class="field"><label>${t('plg.ui.inv.cat.' + cat)}</label><input type="text" class="mono" data-uiroute="${cat}" value="${esc(cur)}" placeholder="Vest, Body, Legs, Back"></div>`;
      }).join('');

      return `
        <h3 style="margin:0 0 8px">${t('plg.ui.sec.hud')}</h3>
        <div class="form">
          <div class="field full check"><input type="checkbox" id="uiHudEn" ${h.enabled ? 'checked' : ''}><label for="uiHudEn">${t('plg.ui.hud.enabled')}</label></div>
          <div class="field check"><input type="checkbox" id="uiHudHideR" ${h.hideVanillaRightHud ? 'checked' : ''}><label for="uiHudHideR">${t('plg.ui.hud.hideR')}</label></div>
          <div class="field check"><input type="checkbox" id="uiHudHideS" ${h.hideVanillaStamina ? 'checked' : ''}><label for="uiHudHideS">${t('plg.ui.hud.hideS')}</label></div>
          <div class="field check"><input type="checkbox" id="uiHudNums" ${h.showNumbers ? 'checked' : ''}><label for="uiHudNums">${t('plg.ui.hud.nums')}</label></div>
          <div class="field check"><input type="checkbox" id="uiHudGasAlways" ${h.alwaysShowGasFilter ? 'checked' : ''}><label for="uiHudGasAlways">${t('plg.ui.hud.gasAlways')}</label></div>
          <div class="field"><label for="uiHudOp">${t('plg.ui.hud.opacity')}</label><input type="number" id="uiHudOp" step="0.05" min="0.25" max="1" value="${Number(h.opacity)}"></div>
          <div class="field"><label for="uiHudSc">${t('plg.ui.hud.scale')}</label><input type="number" id="uiHudSc" step="0.05" min="0.75" max="1.35" value="${Number(h.scale)}"></div>
          <div class="field"><label for="uiHudRX">${t('plg.ui.hud.rx')}</label><input type="number" id="uiHudRX" min="0" max="400" value="${Number(h.rightOffsetX)}"></div>
          <div class="field"><label for="uiHudRY">${t('plg.ui.hud.ry')}</label><input type="number" id="uiHudRY" min="0" max="400" value="${Number(h.rightOffsetY)}"></div>
          <div class="field"><label for="uiHudLX">${t('plg.ui.hud.lx')}</label><input type="number" id="uiHudLX" min="0" max="400" value="${Number(h.leftOffsetX)}"></div>
          <div class="field"><label for="uiHudLY">${t('plg.ui.hud.ly')}</label><input type="number" id="uiHudLY" min="0" max="400" value="${Number(h.leftOffsetY)}"></div>
          <div class="field"><label for="uiHudSync">${t('plg.ui.hud.sync')}</label><input type="number" id="uiHudSync" step="50" min="250" max="5000" value="${Number(h.statsSyncIntervalMs)}"></div>
        </div>
        <div class="dim mt" style="font-size:12px;margin-bottom:6px">${t('plg.ui.hud.modules')}</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;margin-bottom:16px">${modBoxes}</div>

        <h3 style="margin:12px 0 8px">${t('plg.ui.sec.tt')}</h3>
        <div class="form">
          <div class="field full check"><input type="checkbox" id="uiTtEn" ${tt.enabled ? 'checked' : ''}><label for="uiTtEn">${t('plg.ui.tt.enabled')}</label></div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;margin:8px 0 16px">${ttBoxes}</div>

        <h3 style="margin:12px 0 8px">${t('plg.ui.sec.inv')}</h3>
        <div class="form">
          <div class="field check"><input type="checkbox" id="uiInvAuto" ${inv.enableAutoPickupPriority ? 'checked' : ''}><label for="uiInvAuto">${t('plg.ui.inv.auto')}</label></div>
          <div class="field check"><input type="checkbox" id="uiInvBtn" ${inv.enableSortButton ? 'checked' : ''}><label for="uiInvBtn">${t('plg.ui.inv.btn')}</label></div>
          <div class="field check"><input type="checkbox" id="uiInvKey" ${inv.enableSortHotkey ? 'checked' : ''}><label for="uiInvKey">${t('plg.ui.inv.key')}</label></div>
          <div class="field check"><input type="checkbox" id="uiInvComb" ${inv.combineStacksOnSort ? 'checked' : ''}><label for="uiInvComb">${t('plg.ui.inv.combine')}</label></div>
          <div class="field full check"><input type="checkbox" id="uiInvRoute" ${inv.routeByCategoryOnSort ? 'checked' : ''}><label for="uiInvRoute">${t('plg.ui.inv.route')}</label></div>
          <div class="field full"><label for="uiInvOrder">${t('plg.ui.inv.order')}</label><input type="text" id="uiInvOrder" class="mono" value="${esc((inv.containerOrder || []).join(', '))}" placeholder="Vest, Body, Legs, Back"></div>
          ${routeRows}
        </div>
        <div class="dim mt" style="font-size:12px">${t('plg.ui.inv.slotsHint')}</div>`;
    },
    wire(root, obj, onChange) {
      const read = () => {
        const cur = mergeUi(obj);
        cur.hud.enabled = $('#uiHudEn').checked;
        cur.hud.hideVanillaRightHud = $('#uiHudHideR').checked;
        cur.hud.hideVanillaStamina = $('#uiHudHideS').checked;
        cur.hud.showNumbers = $('#uiHudNums').checked;
        cur.hud.alwaysShowGasFilter = $('#uiHudGasAlways').checked;
        cur.hud.opacity = Math.min(1, Math.max(0.25, parseFloat($('#uiHudOp').value) || 0.88));
        cur.hud.scale = Math.min(1.35, Math.max(0.75, parseFloat($('#uiHudSc').value) || 1.0));
        cur.hud.rightOffsetX = Math.max(0, parseInt($('#uiHudRX').value, 10) || 0);
        cur.hud.rightOffsetY = Math.max(0, parseInt($('#uiHudRY').value, 10) || 0);
        cur.hud.leftOffsetX = Math.max(0, parseInt($('#uiHudLX').value, 10) || 0);
        cur.hud.leftOffsetY = Math.max(0, parseInt($('#uiHudLY').value, 10) || 0);
        cur.hud.statsSyncIntervalMs = Math.min(5000, Math.max(250, parseInt($('#uiHudSync').value, 10) || 500));

        root.querySelectorAll('[data-uimod]').forEach(el => {
          cur.hud.modules[el.dataset.uimod] = el.checked;
        });

        cur.tooltips.enabled = $('#uiTtEn').checked;
        root.querySelectorAll('[data-uitt]').forEach(el => {
          cur.tooltips[el.dataset.uitt] = el.checked;
        });

        cur.inventory.enableAutoPickupPriority = $('#uiInvAuto').checked;
        cur.inventory.enableSortButton = $('#uiInvBtn').checked;
        cur.inventory.enableSortHotkey = $('#uiInvKey').checked;
        cur.inventory.combineStacksOnSort = $('#uiInvComb').checked;
        cur.inventory.routeByCategoryOnSort = $('#uiInvRoute').checked;
        cur.inventory.containerOrder = parseSlotList($('#uiInvOrder').value, ['Vest', 'Body', 'Legs', 'Back']);

        const extraRoutes = (cur.inventory.categoryRoutes || []).filter(r => r && !UI_ROUTE_CATS.includes(r.category));
        const nextRoutes = [];
        root.querySelectorAll('[data-uiroute]').forEach(el => {
          nextRoutes.push({ category: el.dataset.uiroute, containers: parseSlotList(el.value, cur.inventory.containerOrder.slice()) });
        });
        cur.inventory.categoryRoutes = nextRoutes.concat(extraRoutes);

        onChange(cur);
      };
      root.querySelectorAll('input,select').forEach(el => {
        el.onchange = read;
        el.oninput = read;
      });
    },
  };

  /* ---------------- Data loading ---------------- */
  async function load() {
    if (P.loading) return;
    P.loading = true;
    try {
      P.data = await api('/api/plugins');
      const list = P.data.plugins || [];
      if (!P.selected || !list.some(x => x.id === P.selected))
        P.selected = list.length ? list[0].id : null;
      renderBridge();
      renderList();
      if (P.selected) await loadConfig();
      else renderEmptyEditor();
    } catch (e) {
      $('#plgBridgeCard').innerHTML = `<div class="note err">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    } finally {
      P.loading = false;
    }
  }

  async function loadConfig() {
    const pl = (P.data && P.data.plugins || []).find(x => x.id === P.selected);
    if (!pl) { renderEmptyEditor(); return; }
    const files = pl.configFiles && pl.configFiles.length ? pl.configFiles : ['config.json'];
    if (!files.includes(P.file)) P.file = files[0];
    try {
      const res = await api(`/api/plugins/${encodeURIComponent(pl.id)}/config?file=${encodeURIComponent(P.file)}`);
      P.raw = res.exists ? (res.content || '') : '';
      renderEditor(pl, res);
    } catch (e) {
      $('#plgEditor').innerHTML = `<div class="note err">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    }
  }

  /* ---------------- Render Bridge Card ---------------- */
  function renderBridge() {
    const b = (P.data && P.data.bridge) || {};
    const cmds = [].concat(b.commands || []);
    const notes = [];
    if (!b.modEnabled) notes.push(`<div class="note mt">${ic('alert')}<span>${t('plg.modOff')}</span></div>`);
    if (!b.configExists) notes.push(`<div class="note mt">${ic('info')}<span>${t('plg.cfgMissing')}</span></div>`);
    else if (!b.configured) notes.push(`<div class="note mt">${ic('alert')}<span>${t('plg.cfgMismatch')}</span></div>`);
    else notes.push(`<div class="note info mt">${ic('ok')}<span>${t('plg.cfgOk')} (<span class="mono">${esc(b.endpoint || '')}</span>)</span></div>`);

    $('#plgBridgeCard').innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center">
        <div class="row" style="gap:10px;align-items:center">
          <h2 style="margin:0">${t('plg.bridge')}</h2>
          <span class="chip ${b.online ? 'ok' : 'off'}"><span class="dot"></span><span>${t(b.online ? 'plg.online' : 'plg.offline')}</span></span>
          ${b.bridgeVersion ? `<span class="tag info mono">v${esc(b.bridgeVersion)}</span>` : ''}
        </div>
        <div class="row" style="gap:8px">
          <button class="btn sm ${b.configured ? '' : 'filled'}" id="plgSetupBtn">${t(b.configExists ? 'plg.recheck' : 'plg.setup')}</button>
          <button class="btn sm" id="plgPingBtn" ${b.online ? '' : 'disabled'}>${t('plg.ping')}</button>
          <button class="btn sm tonal" id="plgReloadAllBtn" ${b.online ? '' : 'disabled'}>${t('plg.reloadAll')}</button>
        </div>
      </div>
      <div class="kv mt" style="margin-bottom:0">
        <div><b>${t('plg.fps')}</b><span>${b.serverFps != null ? Number(b.serverFps).toFixed(1) : '—'}</span></div>
        <div><b>${t('plg.players')}</b><span>${b.players ? b.players.length : 0}</span></div>
        <div><b>${t('plg.time')}</b><span>${esc(b.gameTime || '—')}</span></div>
        <div><b>${t('plg.lastHb')}</b><span>${b.lastHeartbeat ? fmtDate(b.lastHeartbeat) : '—'}</span></div>
      </div>
      ${notes.join('')}
      ${cmds.length ? `<details class="mt"><summary class="dim" style="cursor:pointer;font-size:12.5px">${t('plg.cmds')} (${cmds.length})</summary>
        <div class="list plg-cmds mt">${cmds.map(c => `<div class="it" style="padding:6px 0;font-size:12.5px">
          <span class="tag ${c.acked ? (c.ok ? 'ok' : 'err') : 'warn'}">${c.acked ? (c.ok ? 'OK' : 'ERR') : '…'}</span>
          <b class="mono">${esc(c.cmd)}</b>
          ${c.plugin ? `<span class="tag info">${esc(c.plugin)}</span>` : ''}
          <span class="dim" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.resultMessage || c.payload || '')}</span>
          <span class="dim mono" style="font-size:11.5px">${fmtDate(c.createdAt)}</span>
        </div>`).join('')}</div></details>` : ''}`;

    $('#plgSetupBtn').onclick = async () => {
      try { toast(msgOf(await api('/api/plugins/bridge/setup', {})), 'ok'); load(); }
      catch (e) { toast(e.message, 'err'); }
    };
    $('#plgPingBtn').onclick = async () => {
      try { toast(msgOf(await api('/api/plugins/bridge/command', { cmd: 'ping', plugin: '', payload: 'ui' })), 'ok'); setTimeout(load, 1200); }
      catch (e) { toast(e.message, 'err'); }
    };
    $('#plgReloadAllBtn').onclick = async () => {
      try { toast(msgOf(await api('/api/plugins/bridge/command', { cmd: 'reload', plugin: '*', payload: '' })), 'ok'); setTimeout(load, 1200); }
      catch (e) { toast(e.message, 'err'); }
    };
  }

  /* ---------------- Render Plugin List ---------------- */
  function renderList() {
    const list = (P.data && P.data.plugins) || [];
    const hasCoreCfg = list.some(x => x.id.toLowerCase() === 'core' && x.hasConfig);
    $('#plgInitCore').style.display = hasCoreCfg ? 'none' : '';
    $('#plgInitCore').onclick = async () => {
      try { toast(msgOf(await api('/api/plugins/Core/init', {})), 'ok'); P.selected = 'Core'; P.file = 'config.json'; load(); }
      catch (e) { toast(e.message, 'err'); }
    };

    $('#plgList').innerHTML = list.length ? `<div class="plg-list">${list.map(x => `
      <button class="plg-item ${x.id === P.selected ? 'on' : ''}" data-plg="${esc(x.id)}">
        <div class="plg-item-top">
          <div class="mono" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.id)}</div>
          ${x.live ? `<span class="tag ok">${t('plg.live')}</span>` : ''}
        </div>
        <div class="plg-item-meta">
          <div class="dim mono" style="font-size:11.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.modName)}${x.version ? ' · v' + esc(x.version) : ''}</div>
          <div class="row" style="gap:4px;flex-wrap:wrap">
            ${x.installed ? `<span class="tag info">${t('plg.mod')}</span>` : ''}
            ${x.hasConfig ? `<span class="tag">${t('plg.cfg')}</span>` : ''}
          </div>
        </div>
      </button>`).join('')}</div>` : `<div class="empty">${t('plg.none')}</div>`;

    $$('[data-plg]').forEach(b => b.onclick = () => { P.selected = b.dataset.plg; P.file = 'config.json'; renderList(); loadConfig(); });
  }

  function renderEmptyEditor() {
    $('#plgEditor').innerHTML = `<div class="empty">${t('plg.pick')}</div>`;
  }

  /* ---------------- Render Plugin Editor ---------------- */
  function renderEditor(pl, res) {
    const renderer = window.VATRA_PLUGINS[pl.id] || null;
    const files = pl.configFiles && pl.configFiles.length ? pl.configFiles : ['config.json'];
    const online = !!(P.data && P.data.bridge && P.data.bridge.online);

    let parsed = null;
    let parseErr = null;
    if (P.raw.trim()) {
      try { parsed = JSON.parse(P.raw); }
      catch (e) { parseErr = e.message; }
    } else if (renderer && renderer.defaults) {
      const defObj = typeof renderer.defaults === 'function' ? renderer.defaults() : renderer.defaults;
      parsed = defObj;
      P.raw = JSON.stringify(parsed, null, 2) + '\n';
    }
    const useVisual = !!(renderer && P.mode === 'visual' && !parseErr && (res.exists || renderer.defaults));
    const title = renderer && renderer.titleKey ? t(renderer.titleKey) : pl.modName;

    $('#plgEditor').innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px">
        <div style="min-width:0;flex:1">
          <h2 style="margin:0">${esc(title)}</h2>
          <div class="dim mono plg-path">${esc(P.data.profilesDir || '')}\\${esc(pl.id)}\\${esc(P.file)}</div>
        </div>
        <div class="row" style="gap:8px;flex-shrink:0">
          ${renderer ? `<div class="seg" id="plgModeSeg">
            <button data-pm="visual" class="${useVisual ? 'on' : ''}">${t('plg.visual')}</button>
            <button data-pm="raw" class="${!useVisual ? 'on' : ''}">${t('plg.raw')}</button>
          </div>` : ''}
          <button class="btn sm" id="plgReloadOne" ${online ? '' : 'disabled'}>${t('plg.reloadOne')}</button>
        </div>
      </div>
      ${files.length > 1 ? `<div class="field mb" style="margin-bottom:12px"><label>${t('plg.file')}</label><select id="plgFileSel">${files.map(f => `<option value="${esc(f)}" ${f === P.file ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></div>` : ''}
      ${!res.exists && !P.raw ? `<div class="note mt" style="margin-bottom:12px">${ic('info')}<span>${t('plg.noFile')}</span></div>` : ''}
      ${parseErr ? `<div class="note err" style="margin-bottom:12px">${ic('alert')}<span>${t('err.badJson')}: ${esc(parseErr)}</span></div>` : ''}
      <div id="plgBody">${useVisual
        ? renderer.render(parsed, () => {})
        : `<textarea class="plg-json" id="plgRawArea" spellcheck="false">${esc(P.raw || '{\n  "schemaVersion": 1\n}\n')}</textarea>`}</div>
      <div class="row mt" style="justify-content:flex-end;gap:8px">
        <button class="btn" id="plgSaveBtn">${t('plg.save')}</button>
        <button class="btn filled" id="plgSaveReloadBtn" ${online ? '' : 'disabled'}>${t('plg.saveReload')}</button>
      </div>`;

    if (useVisual) {
      renderer.wire($('#plgBody'), parsed || { schemaVersion: 1 }, next => {
        P.raw = JSON.stringify(next, null, 2) + '\n';
      });
    } else {
      const ta = $('#plgRawArea');
      if (ta) {
        if (!P.raw) P.raw = ta.value;
        ta.oninput = () => { P.raw = ta.value; };
      }
    }

    $$('#plgModeSeg button').forEach(b => b.onclick = () => {
      P.mode = b.dataset.pm;
      renderEditor(pl, res);
    });
    const fsel = $('#plgFileSel');
    if (fsel) fsel.onchange = () => { P.file = fsel.value; loadConfig(); };

    const save = async reload => {
      try {
        JSON.parse(P.raw);
      } catch (e) {
        toast(t('err.badJson') + ': ' + e.message, 'err');
        return;
      }
      try {
        const r = await api(`/api/plugins/${encodeURIComponent(pl.id)}/config`, { file: P.file, content: P.raw, reload });
        toast(msgOf(r), 'ok');
        load();
      } catch (e) {
        toast(e.message, 'err');
      }
    };
    $('#plgSaveBtn').onclick = () => save(false);
    $('#plgSaveReloadBtn').onclick = () => save(true);
    $('#plgReloadOne').onclick = async () => {
      try { toast(msgOf(await api(`/api/plugins/${encodeURIComponent(pl.id)}/reload`, {})), 'ok'); setTimeout(load, 1000); }
      catch (e) { toast(e.message, 'err'); }
    };
  }

  /* ---------------- Wiring ---------------- */
  $('#plgReload').onclick = load;

  window.pluginsLangChanged = () => { if (view === 'plugins') load(); };

  const prevView = window.onShowView;
  window.onShowView = v => { if (prevView) prevView(v); if (v === 'plugins') load(); };

  const prevNav = window.onStatusNav;
  window.onStatusNav = s => {
    if (prevNav) prevNav(s);
    const bd = $('#bdPlugins');
    if (bd) {
      const online = !!(s.bridge && s.bridge.online);
      bd.style.display = online ? '' : 'none';
      bd.style.background = online ? 'var(--ok)' : '';
    }
  };

  try { if (localStorage.getItem('warden.view') === 'plugins') load(); } catch (e) { }
})();
