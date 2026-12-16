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
        alwaysShowGasFilter: true,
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

  function socialDefaults() {
    return {
      schemaVersion: 1,
      chat: {
        enabled: true,
        enableGlobal: true,
        enableDirect: true,
        enableParty: true,
        directRangeMeters: 45.0,
        maxMessageLength: 180,
        cooldownMs: 1200,
        historyLimit: 40,
        fadeAfterSec: 12.0,
        hideVanillaChat: true,
        tagGlobal: '[GLOBAL]',
        tagDirect: '[LOCAL]',
        tagParty: '[PARTY]',
        tagSystem: '[SYSTEM]',
      },
      party: {
        enabled: true,
        maxMembers: 6,
        inviteTimeoutSec: 45,
        persistAcrossRelog: true,
      },
      markers: {
        enabled: true,
        maxDistanceMeters: 1500.0,
        showThroughWalls: true,
        showDistance: true,
        showHealthBar: true,
        posSyncIntervalMs: 500,
        enablePings: true,
        pingDurationSec: 10.0,
        pingCooldownSec: 2.0,
        pingMaxRangeMeters: 800.0,
      },
      playerList: {
        enabled: true,
        showPlayerCount: true,
        showPlayerNames: true,
        allowInviteFromList: true,
      },
    };
  }

  function mergeSocial(obj) {
    const def = socialDefaults();
    const src = obj || {};
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      chat: Object.assign({}, def.chat, src.chat || {}),
      party: Object.assign({}, def.party, src.party || {}),
      markers: Object.assign({}, def.markers, src.markers || {}),
      playerList: Object.assign({}, def.playerList, src.playerList || {}),
    };
  }

  window.VATRA_PLUGINS.Social = {
    titleKey: 'plg.social.title',
    files: ['config.json'],
    defaults: socialDefaults,
    render(obj) {
      const d = mergeSocial(obj);
      const c = d.chat;
      const p = d.party;
      const m = d.markers;
      const pl = d.playerList;
      return `
        <h3 style="margin:0 0 8px">${t('plg.social.sec.chat')}</h3>
        <div class="form">
          <div class="field full check"><input type="checkbox" id="socChatEn" ${c.enabled ? 'checked' : ''}><label for="socChatEn">${t('plg.social.chat.enabled')}</label></div>
          <div class="field check"><input type="checkbox" id="socChatG" ${c.enableGlobal ? 'checked' : ''}><label for="socChatG">${t('plg.social.chat.global')}</label></div>
          <div class="field check"><input type="checkbox" id="socChatD" ${c.enableDirect ? 'checked' : ''}><label for="socChatD">${t('plg.social.chat.direct')}</label></div>
          <div class="field check"><input type="checkbox" id="socChatP" ${c.enableParty ? 'checked' : ''}><label for="socChatP">${t('plg.social.chat.party')}</label></div>
          <div class="field check"><input type="checkbox" id="socChatHide" ${c.hideVanillaChat ? 'checked' : ''}><label for="socChatHide">${t('plg.social.chat.hideVan')}</label></div>
          <div class="field"><label for="socChatRange">${t('plg.social.chat.range')}</label><input type="number" id="socChatRange" min="5" max="300" value="${Number(c.directRangeMeters)}"></div>
          <div class="field"><label for="socChatLen">${t('plg.social.chat.maxLen')}</label><input type="number" id="socChatLen" min="40" max="400" value="${Number(c.maxMessageLength)}"></div>
          <div class="field"><label for="socChatCd">${t('plg.social.chat.cooldown')}</label><input type="number" id="socChatCd" min="200" max="10000" step="100" value="${Number(c.cooldownMs)}"></div>
          <div class="field"><label for="socChatFade">${t('plg.social.chat.fade')}</label><input type="number" id="socChatFade" min="3" max="60" value="${Number(c.fadeAfterSec)}"></div>
          <div class="field"><label for="socTagG">${t('plg.social.chat.tagG')}</label><input type="text" id="socTagG" maxlength="16" value="${esc(c.tagGlobal)}"></div>
          <div class="field"><label for="socTagD">${t('plg.social.chat.tagD')}</label><input type="text" id="socTagD" maxlength="16" value="${esc(c.tagDirect)}"></div>
          <div class="field"><label for="socTagP">${t('plg.social.chat.tagP')}</label><input type="text" id="socTagP" maxlength="16" value="${esc(c.tagParty)}"></div>
          <div class="field"><label for="socTagS">${t('plg.social.chat.tagS')}</label><input type="text" id="socTagS" maxlength="16" value="${esc(c.tagSystem)}"></div>
        </div>

        <h3 style="margin:14px 0 8px">${t('plg.social.sec.party')}</h3>
        <div class="form">
          <div class="field full check"><input type="checkbox" id="socPtyEn" ${p.enabled ? 'checked' : ''}><label for="socPtyEn">${t('plg.social.party.enabled')}</label></div>
          <div class="field"><label for="socPtyMax">${t('plg.social.party.max')}</label><input type="number" id="socPtyMax" min="2" max="16" value="${Number(p.maxMembers)}"></div>
          <div class="field"><label for="socPtyInv">${t('plg.social.party.invSec')}</label><input type="number" id="socPtyInv" min="10" max="180" value="${Number(p.inviteTimeoutSec)}"></div>
          <div class="field full check"><input type="checkbox" id="socPtyPersist" ${p.persistAcrossRelog ? 'checked' : ''}><label for="socPtyPersist">${t('plg.social.party.persist')}</label></div>
        </div>

        <h3 style="margin:14px 0 8px">${t('plg.social.sec.markers')}</h3>
        <div class="form">
          <div class="field full check"><input type="checkbox" id="socMkEn" ${m.enabled ? 'checked' : ''}><label for="socMkEn">${t('plg.social.mk.enabled')}</label></div>
          <div class="field check"><input type="checkbox" id="socMkWalls" ${m.showThroughWalls ? 'checked' : ''}><label for="socMkWalls">${t('plg.social.mk.walls')}</label></div>
          <div class="field check"><input type="checkbox" id="socMkDist" ${m.showDistance ? 'checked' : ''}><label for="socMkDist">${t('plg.social.mk.dist')}</label></div>
          <div class="field check"><input type="checkbox" id="socMkHp" ${m.showHealthBar ? 'checked' : ''}><label for="socMkHp">${t('plg.social.mk.hp')}</label></div>
          <div class="field check"><input type="checkbox" id="socMkPingEn" ${m.enablePings ? 'checked' : ''}><label for="socMkPingEn">${t('plg.social.mk.pings')}</label></div>
          <div class="field"><label for="socMkMaxD">${t('plg.social.mk.maxDist')}</label><input type="number" id="socMkMaxD" min="50" max="5000" value="${Number(m.maxDistanceMeters)}"></div>
          <div class="field"><label for="socMkSync">${t('plg.social.mk.sync')}</label><input type="number" id="socMkSync" min="200" max="3000" step="50" value="${Number(m.posSyncIntervalMs)}"></div>
          <div class="field"><label for="socMkPingDur">${t('plg.social.mk.pingDur')}</label><input type="number" id="socMkPingDur" min="3" max="30" value="${Number(m.pingDurationSec)}"></div>
          <div class="field"><label for="socMkPingRange">${t('plg.social.mk.pingRange')}</label><input type="number" id="socMkPingRange" min="50" max="3000" value="${Number(m.pingMaxRangeMeters)}"></div>
        </div>

        <h3 style="margin:14px 0 8px">${t('plg.social.sec.players')}</h3>
        <div class="form">
          <div class="field full check"><input type="checkbox" id="socPlEn" ${pl.enabled ? 'checked' : ''}><label for="socPlEn">${t('plg.social.pl.enabled')}</label></div>
          <div class="field check"><input type="checkbox" id="socPlCnt" ${pl.showPlayerCount ? 'checked' : ''}><label for="socPlCnt">${t('plg.social.pl.count')}</label></div>
          <div class="field check"><input type="checkbox" id="socPlNames" ${pl.showPlayerNames ? 'checked' : ''}><label for="socPlNames">${t('plg.social.pl.names')}</label></div>
          <div class="field full check"><input type="checkbox" id="socPlInv" ${pl.allowInviteFromList ? 'checked' : ''}><label for="socPlInv">${t('plg.social.pl.invite')}</label></div>
        </div>`;
    },
    wire(root, obj, onChange) {
      const read = () => {
        const cur = mergeSocial(obj);
        cur.chat.enabled = $('#socChatEn').checked;
        cur.chat.enableGlobal = $('#socChatG').checked;
        cur.chat.enableDirect = $('#socChatD').checked;
        cur.chat.enableParty = $('#socChatP').checked;
        cur.chat.hideVanillaChat = $('#socChatHide').checked;
        cur.chat.directRangeMeters = Math.min(300, Math.max(5, parseFloat($('#socChatRange').value) || 45));
        cur.chat.maxMessageLength = Math.min(400, Math.max(40, parseInt($('#socChatLen').value, 10) || 180));
        cur.chat.cooldownMs = Math.min(10000, Math.max(200, parseInt($('#socChatCd').value, 10) || 1200));
        cur.chat.fadeAfterSec = Math.min(60, Math.max(3, parseFloat($('#socChatFade').value) || 12));
        cur.chat.tagGlobal = ($('#socTagG').value || '[GLOBAL]').trim();
        cur.chat.tagDirect = ($('#socTagD').value || '[LOCAL]').trim();
        cur.chat.tagParty = ($('#socTagP').value || '[PARTY]').trim();
        cur.chat.tagSystem = ($('#socTagS').value || '[SYSTEM]').trim();

        cur.party.enabled = $('#socPtyEn').checked;
        cur.party.maxMembers = Math.min(16, Math.max(2, parseInt($('#socPtyMax').value, 10) || 6));
        cur.party.inviteTimeoutSec = Math.min(180, Math.max(10, parseInt($('#socPtyInv').value, 10) || 45));
        cur.party.persistAcrossRelog = $('#socPtyPersist').checked;

        cur.markers.enabled = $('#socMkEn').checked;
        cur.markers.showThroughWalls = $('#socMkWalls').checked;
        cur.markers.showDistance = $('#socMkDist').checked;
        cur.markers.showHealthBar = $('#socMkHp').checked;
        cur.markers.enablePings = $('#socMkPingEn').checked;
        cur.markers.maxDistanceMeters = Math.min(5000, Math.max(50, parseFloat($('#socMkMaxD').value) || 1500));
        cur.markers.posSyncIntervalMs = Math.min(3000, Math.max(200, parseInt($('#socMkSync').value, 10) || 500));
        cur.markers.pingDurationSec = Math.min(30, Math.max(3, parseFloat($('#socMkPingDur').value) || 10));
        cur.markers.pingMaxRangeMeters = Math.min(3000, Math.max(50, parseFloat($('#socMkPingRange').value) || 800));

        cur.playerList.enabled = $('#socPlEn').checked;
        cur.playerList.showPlayerCount = $('#socPlCnt').checked;
        cur.playerList.showPlayerNames = $('#socPlNames').checked;
        cur.playerList.allowInviteFromList = $('#socPlInv').checked;

        onChange(cur);
      };
      root.querySelectorAll('input,select').forEach(el => {
        el.onchange = read;
        el.oninput = read;
      });
    },
  };

  const SKILLS_BRANCH_META = [
    ['immunity', 35],
    ['medicine', 35],
    ['endurance', 25],
    ['strength', 25],
    ['survival', 30],
    ['stealth', 30],
    ['metabolism', 25],
    ['hunting', 30],
    ['fishing', 30],
    ['farming', 35],
  ];

  function skillsMedDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      maxLevel: 20,
      baseXpPerLevel: 100.0,
      xpExponent: 1.25,
      globalXpMultiplier: 1.0,
      notifyLevelUp: true,
      passiveTickSec: 5,
      branches: SKILLS_BRANCH_META.map(([id, maxBonusPct]) => ({
        id,
        enabled: true,
        startLevel: 1,
        maxLevel: 20,
        xpMultiplier: 1.0,
        maxBonusPct,
      })),
      medicine: {
        enableCustomItems: true,
        enableMedicalCrafting: true,
        tabletPowerMult: 1.0,
        solutionPowerMult: 1.0,
        injectorPowerMult: 1.0,
        medicalUseXpReward: 25.0,
        craftingXpReward: 40.0,
      },
    };
  }

  function mergeSkillsMed(obj) {
    const def = skillsMedDefaults();
    const src = obj || {};
    const byId = {};
    (Array.isArray(src.branches) ? src.branches : []).forEach(b => {
      if (b && b.id) byId[b.id] = b;
    });
    const branches = def.branches.map(d => Object.assign({}, d, byId[d.id] || {}));
    const extraBranches = (Array.isArray(src.branches) ? src.branches : []).filter(b => b && b.id && !def.branches.some(d => d.id === b.id));
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      enabled: src.enabled ?? true,
      maxLevel: Number(src.maxLevel ?? 20),
      baseXpPerLevel: Number(src.baseXpPerLevel ?? 100.0),
      xpExponent: Number(src.xpExponent ?? 1.25),
      globalXpMultiplier: Number(src.globalXpMultiplier ?? 1.0),
      notifyLevelUp: src.notifyLevelUp ?? true,
      passiveTickSec: Number(src.passiveTickSec ?? 5),
      branches: branches.concat(extraBranches),
      medicine: Object.assign({}, def.medicine, src.medicine || {}),
    };
  }

  window.VATRA_PLUGINS.SkillsMed = {
    titleKey: 'plg.skills.title',
    files: ['config.json'],
    defaults: skillsMedDefaults,
    render(obj) {
      const d = mergeSkillsMed(obj);
      const m = d.medicine;
      const cards = (d.branches || []).map(b => {
        const id = esc(b.id);
        const label = t('plg.skills.b.' + b.id);
        return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
          <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
            <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
              <input type="checkbox" data-skb-en="${id}" ${b.enabled ? 'checked' : ''}>
              <span>${esc(label)}</span>
            </label>
            <span class="tag mono">${id}</span>
          </div>
          <div class="form" style="gap:8px">
            <div class="field"><label>${t('plg.skills.b.start')}</label><input type="number" min="1" max="100" data-skb-start="${id}" value="${Number(b.startLevel)}"></div>
            <div class="field"><label>${t('plg.skills.b.max')}</label><input type="number" min="2" max="100" data-skb-max="${id}" value="${Number(b.maxLevel)}"></div>
            <div class="field"><label>${t('plg.skills.b.xp')}</label><input type="number" step="0.1" min="0.05" max="20" data-skb-xp="${id}" value="${Number(b.xpMultiplier)}"></div>
            <div class="field"><label>${t('plg.skills.b.bonus')}</label><input type="number" step="1" min="0" max="200" data-skb-bon="${id}" value="${Number(b.maxBonusPct)}"></div>
          </div>
        </div>`;
      }).join('');

      return `
        <h3 style="margin:0 0 8px">${t('plg.skills.sec.global')}</h3>
        <div class="form">
          <div class="field check"><input type="checkbox" id="skEn" ${d.enabled ? 'checked' : ''}><label for="skEn">${t('plg.skills.enabled')}</label></div>
          <div class="field check"><input type="checkbox" id="skNotify" ${d.notifyLevelUp ? 'checked' : ''}><label for="skNotify">${t('plg.skills.notify')}</label></div>
          <div class="field"><label for="skMax">${t('plg.skills.maxLevel')}</label><input type="number" id="skMax" min="2" max="100" value="${Number(d.maxLevel)}"></div>
          <div class="field"><label for="skBaseXp">${t('plg.skills.baseXp')}</label><input type="number" id="skBaseXp" min="10" max="10000" step="10" value="${Number(d.baseXpPerLevel)}"></div>
          <div class="field"><label for="skExp">${t('plg.skills.exp')}</label><input type="number" id="skExp" min="1.0" max="2.5" step="0.05" value="${Number(d.xpExponent)}"></div>
          <div class="field"><label for="skMult">${t('plg.skills.mult')}</label><input type="number" id="skMult" min="0.1" max="20" step="0.1" value="${Number(d.globalXpMultiplier)}"></div>
          <div class="field"><label for="skTick">${t('plg.skills.tick')}</label><input type="number" id="skTick" min="2" max="30" value="${Number(d.passiveTickSec)}"></div>
        </div>

        <h3 style="margin:14px 0 8px">${t('plg.skills.sec.branches')}</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;margin-bottom:14px">${cards}</div>

        <h3 style="margin:14px 0 8px">${t('plg.skills.sec.med')}</h3>
        <div class="form">
          <div class="field check"><input type="checkbox" id="skMedItems" ${m.enableCustomItems ? 'checked' : ''}><label for="skMedItems">${t('plg.skills.med.items')}</label></div>
          <div class="field check"><input type="checkbox" id="skMedCraft" ${m.enableMedicalCrafting ? 'checked' : ''}><label for="skMedCraft">${t('plg.skills.med.craft')}</label></div>
          <div class="field"><label for="skMedTab">${t('plg.skills.med.tab')}</label><input type="number" id="skMedTab" min="0.1" max="10" step="0.1" value="${Number(m.tabletPowerMult)}"></div>
          <div class="field"><label for="skMedSol">${t('plg.skills.med.sol')}</label><input type="number" id="skMedSol" min="0.1" max="10" step="0.1" value="${Number(m.solutionPowerMult)}"></div>
          <div class="field"><label for="skMedInj">${t('plg.skills.med.inj')}</label><input type="number" id="skMedInj" min="0.1" max="10" step="0.1" value="${Number(m.injectorPowerMult)}"></div>
          <div class="field"><label for="skMedUseXp">${t('plg.skills.med.useXp')}</label><input type="number" id="skMedUseXp" min="0" max="1000" step="5" value="${Number(m.medicalUseXpReward)}"></div>
          <div class="field"><label for="skMedCraftXp">${t('plg.skills.med.craftXp')}</label><input type="number" id="skMedCraftXp" min="0" max="1000" step="5" value="${Number(m.craftingXpReward)}"></div>
        </div>`;
    },
    wire(root, obj, onChange) {
      const read = () => {
        const cur = mergeSkillsMed(obj);
        cur.enabled = $('#skEn').checked;
        cur.notifyLevelUp = $('#skNotify').checked;
        cur.maxLevel = Math.min(100, Math.max(2, parseInt($('#skMax').value, 10) || 20));
        cur.baseXpPerLevel = Math.min(10000, Math.max(10, parseFloat($('#skBaseXp').value) || 100));
        cur.xpExponent = Math.min(2.5, Math.max(1.0, parseFloat($('#skExp').value) || 1.25));
        cur.globalXpMultiplier = Math.min(20, Math.max(0.1, parseFloat($('#skMult').value) || 1.0));
        cur.passiveTickSec = Math.min(30, Math.max(2, parseInt($('#skTick').value, 10) || 5));

        const byId = {};
        (cur.branches || []).forEach(b => { if (b && b.id) byId[b.id] = b; });
        root.querySelectorAll('[data-skb-en]').forEach(el => {
          const b = byId[el.dataset.skbEn];
          if (b) b.enabled = el.checked;
        });
        root.querySelectorAll('[data-skb-start]').forEach(el => {
          const b = byId[el.dataset.skbStart];
          if (b) b.startLevel = Math.min(100, Math.max(1, parseInt(el.value, 10) || 1));
        });
        root.querySelectorAll('[data-skb-max]').forEach(el => {
          const b = byId[el.dataset.skbMax];
          if (b) b.maxLevel = Math.min(100, Math.max(2, parseInt(el.value, 10) || 20));
        });
        root.querySelectorAll('[data-skb-xp]').forEach(el => {
          const b = byId[el.dataset.skbXp];
          if (b) b.xpMultiplier = Math.min(20, Math.max(0.05, parseFloat(el.value) || 1.0));
        });
        root.querySelectorAll('[data-skb-bon]').forEach(el => {
          const b = byId[el.dataset.skbBon];
          if (b) b.maxBonusPct = Math.min(200, Math.max(0, parseFloat(el.value) || 0));
        });

        cur.medicine.enableCustomItems = $('#skMedItems').checked;
        cur.medicine.enableMedicalCrafting = $('#skMedCraft').checked;
        cur.medicine.tabletPowerMult = Math.min(10, Math.max(0.1, parseFloat($('#skMedTab').value) || 1.0));
        cur.medicine.solutionPowerMult = Math.min(10, Math.max(0.1, parseFloat($('#skMedSol').value) || 1.0));
        cur.medicine.injectorPowerMult = Math.min(10, Math.max(0.1, parseFloat($('#skMedInj').value) || 1.0));
        cur.medicine.medicalUseXpReward = Math.min(1000, Math.max(0, parseFloat($('#skMedUseXp').value) || 0));
        cur.medicine.craftingXpReward = Math.min(1000, Math.max(0, parseFloat($('#skMedCraftXp').value) || 0));

        onChange(cur);
      };
      root.querySelectorAll('input,select').forEach(el => {
        el.onchange = read;
        el.oninput = read;
      });
    },
  };

  /* ---------------- Classname suggestions & Crafting editor ---------------- */
  const CRAFT_SEED_CLASSES = [
    'Vatra_Ore_Iron', 'Vatra_Ore_Copper', 'Vatra_Ore_Gold', 'Vatra_Ore_Titanium',
    'Vatra_Ingot_Iron', 'Vatra_Ingot_Copper', 'Vatra_Ingot_Gold', 'Vatra_Ingot_Titanium',
    'Vatra_Mineral_Sulfur', 'Vatra_Gem_Jade', 'Vatra_Gem_Ruby', 'Vatra_Gem_Diamond',
    'Vatra_Cut_Jade', 'Vatra_Cut_Ruby', 'Vatra_Cut_Diamond',
    'Vatra_Part_MetalPlate', 'Vatra_Part_ReinforcedFrame', 'Vatra_Part_AlloyBar', 'Vatra_Part_PrecisionGear', 'Vatra_Part_CircuitBoard',
    'Vatra_Workbench_Kit', 'Vatra_Furnace_Kit', 'Vatra_Press_Kit',
    'Vatra_Workbench', 'Vatra_Furnace', 'Vatra_Press',
    'WoodenPlank', 'Nail', 'NailBox', 'Stone', 'SmallStone', 'MetalPlate', 'Pipe',
    'Hammer', 'Pickaxe', 'SledgeHammer', 'Whetstone', 'Rag', 'WeaponCleaningKit',
    'MetalWire', 'DuctTape', 'Pliers', 'Crowbar', 'Shovel', 'Hatchet', 'WoodAxe', 'Rope',
    'Vatra_KitchenTable_Kit', 'Vatra_MoonshineStill_Kit', 'Vatra_KitchenTable', 'Vatra_MoonshineStill',
    'Vatra_Crop_Hops', 'Vatra_Crop_Coffee', 'Vatra_Crop_Barley', 'Vatra_Crop_Herbs',
    'Vatra_Seeds_Hops', 'Vatra_Seeds_Coffee', 'Vatra_Seeds_Barley', 'Vatra_Seeds_Herbs',
    'Vatra_SeedsPack_Hops', 'Vatra_SeedsPack_Coffee', 'Vatra_SeedsPack_Barley', 'Vatra_SeedsPack_Herbs',
    'Vatra_Food_Borscht', 'Vatra_Food_MushroomSoup', 'Vatra_Food_FishSoup',
    'Vatra_Food_SmokedSausage', 'Vatra_Food_HunterSausage', 'Vatra_Food_GarlicSausage',
    'Vatra_Food_Tushonka', 'Vatra_Food_VegStewCan', 'Vatra_Food_BerryJam',
    'Vatra_Drink_Blanche', 'Vatra_Drink_NonStopStalker', 'Vatra_Drink_Jameson',
    'Vatra_Drink_Chivas', 'Vatra_Drink_DidoviySam', 'Vatra_Drink_CraftCoffee',
    'Tomato', 'GreenBellPepper', 'Potato', 'Zucchini', 'Plum', 'Honey', 'Lard', 'Pot', 'WaterBottle',
    'CowSteakMeat', 'PigSteakMeat', 'DeerSteakMeat', 'CarpFilletMeat', 'BoletusMushroom',
    'Vatra_Currency_Note', 'Vatra_Currency_Pack', 'Vatra_GarageTerminal_Kit'
  ];

  let clsSearchTimer = null;
  function ensureClassDatalist(extra) {
    let dl = $('#plgClassList');
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = 'plgClassList';
      document.body.appendChild(dl);
    }
    const set = new Set(CRAFT_SEED_CLASSES);
    (extra || []).forEach(c => { if (c) set.add(c); });
    dl.innerHTML = Array.from(set).map(c => `<option value="${esc(c)}"></option>`).join('');
  }

  function wireClassAutocomplete(root) {
    ensureClassDatalist();
    root.querySelectorAll('input[list="plgClassList"]').forEach(inp => {
      inp.addEventListener('input', () => {
        const q = (inp.value || '').trim();
        clearTimeout(clsSearchTimer);
        if (q.length < 2) return;
        clsSearchTimer = setTimeout(async () => {
          try {
            const r = await api('/api/items/search?limit=35&q=' + encodeURIComponent(q));
            const found = (r && r.items || []).map(x => x.cls);
            if (found.length) ensureClassDatalist(found);
          } catch (e) { }
        }, 180);
      });
    });
  }

  const CRAFT_SKILL_IDS = ['', 'survival', 'strength', 'medicine', 'immunity', 'endurance', 'stealth', 'metabolism', 'hunting', 'fishing', 'farming'];
  const CRAFT_STATIONS = ['workbench', 'furnace', 'press', 'any'];
  const C_UI = { idx: 0, q: '', station: 'all', nodeIdx: 0 };

  function craftConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      interactionDistanceMeters: 4.0,
      craftSpeedMultiplier: 1.0,
      enableMining: true,
      useSkillsIntegration: true,
      stationLifetimeSec: 3888000,
      allowPortableCraftFallback: true,
    };
  }

  function craftRecipesDefaults() {
    return {
      schemaVersion: 1,
      recipes: [
        { id: 'workbench_kit', name: 'Vatra Workbench Kit', category: 'Stations', station: 'any', craftTimeSec: 5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 35, ingredients: [{ classname: 'WoodenPlank', count: 4, consume: true }, { classname: 'Nail', count: 20, consume: true }, { classname: 'Hammer', count: 1, consume: false }], results: [{ classname: 'Vatra_Workbench_Kit', count: 1 }] },
        { id: 'furnace_kit', name: 'Vatra Furnace Kit', category: 'Stations', station: 'any', craftTimeSec: 6, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 40, ingredients: [{ classname: 'Stone', count: 6, consume: true }, { classname: 'MetalPlate', count: 2, consume: true }], results: [{ classname: 'Vatra_Furnace_Kit', count: 1 }] },
        { id: 'press_kit', name: 'Vatra Press Kit', category: 'Stations', station: 'any', craftTimeSec: 6, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 40, ingredients: [{ classname: 'MetalPlate', count: 4, consume: true }, { classname: 'Pipe', count: 2, consume: true }, { classname: 'Hammer', count: 1, consume: false }], results: [{ classname: 'Vatra_Press_Kit', count: 1 }] },
        { id: 'smelt_iron', name: 'Smelt Iron Ingot', category: 'Smelting', station: 'furnace', craftTimeSec: 5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 20, ingredients: [{ classname: 'Vatra_Ore_Iron', count: 2, consume: true }], results: [{ classname: 'Vatra_Ingot_Iron', count: 1 }] },
        { id: 'smelt_copper', name: 'Smelt Copper Ingot', category: 'Smelting', station: 'furnace', craftTimeSec: 5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 20, ingredients: [{ classname: 'Vatra_Ore_Copper', count: 2, consume: true }], results: [{ classname: 'Vatra_Ingot_Copper', count: 1 }] },
        { id: 'smelt_gold', name: 'Smelt Gold Ingot', category: 'Smelting', station: 'furnace', craftTimeSec: 6, minSkillId: 'survival', minSkillLevel: 2, xpSkillId: 'survival', xpReward: 30, ingredients: [{ classname: 'Vatra_Ore_Gold', count: 2, consume: true }], results: [{ classname: 'Vatra_Ingot_Gold', count: 1 }] },
        { id: 'smelt_titanium', name: 'Smelt Titanium Ingot', category: 'Smelting', station: 'furnace', craftTimeSec: 7, minSkillId: 'survival', minSkillLevel: 3, xpSkillId: 'survival', xpReward: 45, ingredients: [{ classname: 'Vatra_Ore_Titanium', count: 2, consume: true }], results: [{ classname: 'Vatra_Ingot_Titanium', count: 1 }] },
        { id: 'smelt_alloy_bar', name: 'Smelt Alloy Bar', category: 'Smelting', station: 'furnace', craftTimeSec: 5.5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 28, ingredients: [{ classname: 'Vatra_Ingot_Iron', count: 1, consume: true }, { classname: 'Vatra_Ingot_Copper', count: 1, consume: true }], results: [{ classname: 'Vatra_Part_AlloyBar', count: 1 }] },
        { id: 'cut_jade', name: 'Cut Jade', category: 'Gems', station: 'press', craftTimeSec: 4, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 25, ingredients: [{ classname: 'Vatra_Gem_Jade', count: 1, consume: true }], results: [{ classname: 'Vatra_Cut_Jade', count: 1 }] },
        { id: 'cut_ruby', name: 'Cut Ruby', category: 'Gems', station: 'press', craftTimeSec: 5, minSkillId: 'survival', minSkillLevel: 2, xpSkillId: 'survival', xpReward: 35, ingredients: [{ classname: 'Vatra_Gem_Ruby', count: 1, consume: true }], results: [{ classname: 'Vatra_Cut_Ruby', count: 1 }] },
        { id: 'cut_diamond', name: 'Cut Diamond', category: 'Gems', station: 'press', craftTimeSec: 6, minSkillId: 'survival', minSkillLevel: 4, xpSkillId: 'survival', xpReward: 50, ingredients: [{ classname: 'Vatra_Gem_Diamond', count: 1, consume: true }], results: [{ classname: 'Vatra_Cut_Diamond', count: 1 }] },
        { id: 'press_metal_plate', name: 'Stamp Metal Plate', category: 'Parts', station: 'press', craftTimeSec: 4.5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'strength', xpReward: 22, ingredients: [{ classname: 'Vatra_Ingot_Iron', count: 2, consume: true }], results: [{ classname: 'Vatra_Part_MetalPlate', count: 1 }] },
        { id: 'press_reinforced_frame', name: 'Press Reinforced Frame', category: 'Parts', station: 'press', craftTimeSec: 6.5, minSkillId: 'strength', minSkillLevel: 2, xpSkillId: 'strength', xpReward: 38, ingredients: [{ classname: 'Vatra_Part_MetalPlate', count: 2, consume: true }, { classname: 'Vatra_Part_AlloyBar', count: 1, consume: true }], results: [{ classname: 'Vatra_Part_ReinforcedFrame', count: 1 }] },
        { id: 'craft_precision_gear', name: 'Precision Gears (x2)', category: 'Parts', station: 'workbench', craftTimeSec: 4, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 24, ingredients: [{ classname: 'Vatra_Ingot_Iron', count: 1, consume: true }, { classname: 'Vatra_Ingot_Copper', count: 1, consume: true }], results: [{ classname: 'Vatra_Part_PrecisionGear', count: 2 }] },
        { id: 'craft_circuit_board', name: 'Circuit Board', category: 'Electronics', station: 'workbench', craftTimeSec: 5, minSkillId: 'survival', minSkillLevel: 2, xpSkillId: 'survival', xpReward: 34, ingredients: [{ classname: 'Vatra_Ingot_Gold', count: 1, consume: true }, { classname: 'Vatra_Ingot_Copper', count: 1, consume: true }, { classname: 'Vatra_Mineral_Sulfur', count: 1, consume: true }], results: [{ classname: 'Vatra_Part_CircuitBoard', count: 1 }] },
        { id: 'craft_pickaxe', name: 'Forge Pickaxe', category: 'Tools', station: 'workbench', craftTimeSec: 5.5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'strength', xpReward: 30, ingredients: [{ classname: 'Vatra_Ingot_Iron', count: 2, consume: true }, { classname: 'WoodenPlank', count: 1, consume: true }], results: [{ classname: 'Pickaxe', count: 1 }] },
        { id: 'craft_sledgehammer', name: 'Forge Sledgehammer', category: 'Tools', station: 'workbench', craftTimeSec: 6, minSkillId: '', minSkillLevel: 0, xpSkillId: 'strength', xpReward: 35, ingredients: [{ classname: 'Vatra_Ingot_Iron', count: 3, consume: true }, { classname: 'WoodenPlank', count: 1, consume: true }], results: [{ classname: 'SledgeHammer', count: 1 }] },
        { id: 'craft_nailbox', name: 'Box of Nails', category: 'Parts', station: 'workbench', craftTimeSec: 3.5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 18, ingredients: [{ classname: 'Vatra_Ingot_Iron', count: 1, consume: true }], results: [{ classname: 'NailBox', count: 1 }] },
        { id: 'craft_whetstone', name: 'Sharpening Stone', category: 'Tools', station: 'workbench', craftTimeSec: 3.5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 18, ingredients: [{ classname: 'SmallStone', count: 2, consume: true }, { classname: 'Vatra_Mineral_Sulfur', count: 1, consume: true }], results: [{ classname: 'Whetstone', count: 1 }] },
        { id: 'craft_weapon_cleaning_kit', name: 'Weapon Cleaning Kit', category: 'Tools', station: 'workbench', craftTimeSec: 4.5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 25, ingredients: [{ classname: 'Vatra_Part_AlloyBar', count: 1, consume: true }, { classname: 'Rag', count: 2, consume: true }], results: [{ classname: 'WeaponCleaningKit', count: 1 }] },
      ],
    };
  }

  function craftMiningDefaults() {
    return {
      schemaVersion: 1,
      tools: ['Pickaxe', 'SledgeHammer'],
      strikeDurationSec: 4.0,
      toolDamagePerStrike: 15.0,
      strikesPerNode: 5,
      respawnCooldownSec: 600,
      allowVanillaRocks: true,
      miningXpSkillId: 'strength',
      miningXpReward: 15.0,
      oreNodes: [
        { nodeType: 'iron', drops: [{ classname: 'Vatra_Ore_Iron', weight: 70, minCount: 1, maxCount: 2 }, { classname: 'Vatra_Mineral_Sulfur', weight: 15, minCount: 1, maxCount: 1 }, { classname: 'SmallStone', weight: 15, minCount: 1, maxCount: 2 }] },
        { nodeType: 'copper', drops: [{ classname: 'Vatra_Ore_Copper', weight: 70, minCount: 1, maxCount: 2 }, { classname: 'Vatra_Mineral_Sulfur', weight: 15, minCount: 1, maxCount: 1 }, { classname: 'SmallStone', weight: 15, minCount: 1, maxCount: 2 }] },
        { nodeType: 'gold', drops: [{ classname: 'Vatra_Ore_Gold', weight: 65, minCount: 1, maxCount: 2 }, { classname: 'Vatra_Ore_Copper', weight: 20, minCount: 1, maxCount: 1 }, { classname: 'SmallStone', weight: 15, minCount: 1, maxCount: 1 }] },
        { nodeType: 'titanium', drops: [{ classname: 'Vatra_Ore_Titanium', weight: 60, minCount: 1, maxCount: 2 }, { classname: 'Vatra_Ore_Iron', weight: 25, minCount: 1, maxCount: 1 }, { classname: 'SmallStone', weight: 15, minCount: 1, maxCount: 1 }] },
        { nodeType: 'gem', drops: [{ classname: 'Vatra_Gem_Jade', weight: 40, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Gem_Ruby', weight: 30, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Gem_Diamond', weight: 12, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Mineral_Sulfur', weight: 18, minCount: 1, maxCount: 2 }] },
        { nodeType: 'mixed', drops: [{ classname: 'Vatra_Ore_Iron', weight: 32, minCount: 1, maxCount: 2 }, { classname: 'Vatra_Ore_Copper', weight: 26, minCount: 1, maxCount: 2 }, { classname: 'Vatra_Mineral_Sulfur', weight: 14, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Ore_Gold', weight: 10, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Ore_Titanium', weight: 6, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Gem_Jade', weight: 5, minCount: 1, maxCount: 1 }, { classname: 'Vatra_Gem_Ruby', weight: 2, minCount: 1, maxCount: 1 }, { classname: 'SmallStone', weight: 5, minCount: 1, maxCount: 2 }] },
      ],
    };
  }

  function mergeCraftConfig(obj) {
    return Object.assign(craftConfigDefaults(), obj || {});
  }

  function mergeCraftRecipes(obj) {
    const src = obj || {};
    const list = Array.isArray(src.recipes) ? src.recipes : craftRecipesDefaults().recipes;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      recipes: list.map(r => ({
        id: String((r && r.id) || ''),
        name: String((r && r.name) || ''),
        category: String((r && r.category) || 'General'),
        station: String((r && r.station) || 'workbench'),
        craftTimeSec: Number((r && r.craftTimeSec) ?? 4),
        minSkillId: String((r && r.minSkillId) || ''),
        minSkillLevel: Number((r && r.minSkillLevel) ?? 0),
        xpSkillId: String((r && r.xpSkillId) || 'survival'),
        xpReward: Number((r && r.xpReward) ?? 20),
        ingredients: Array.isArray(r && r.ingredients) ? r.ingredients.map(i => ({ classname: String((i && i.classname) || ''), count: Number((i && i.count) ?? 1), consume: i && i.consume !== undefined ? !!i.consume : true })) : [],
        results: Array.isArray(r && r.results) ? r.results.map(x => ({ classname: String((x && x.classname) || ''), count: Number((x && x.count) ?? 1) })) : [],
      })),
    };
  }

  function mergeCraftMining(obj) {
    const def = craftMiningDefaults();
    const src = obj || {};
    const nodes = Array.isArray(src.oreNodes) ? src.oreNodes : def.oreNodes;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      tools: Array.isArray(src.tools) ? src.tools.map(String) : def.tools.slice(),
      strikeDurationSec: Number(src.strikeDurationSec ?? def.strikeDurationSec),
      toolDamagePerStrike: Number(src.toolDamagePerStrike ?? def.toolDamagePerStrike),
      strikesPerNode: Number(src.strikesPerNode ?? def.strikesPerNode),
      respawnCooldownSec: Number(src.respawnCooldownSec ?? def.respawnCooldownSec),
      allowVanillaRocks: src.allowVanillaRocks !== undefined ? !!src.allowVanillaRocks : true,
      miningXpSkillId: String(src.miningXpSkillId ?? 'strength'),
      miningXpReward: Number(src.miningXpReward ?? 15),
      oreNodes: nodes.map(n => ({
        nodeType: String((n && n.nodeType) || 'mixed'),
        drops: Array.isArray(n && n.drops) ? n.drops.map(d => ({
          classname: String((d && d.classname) || ''),
          weight: Number((d && d.weight) ?? 10),
          minCount: Number((d && d.minCount) ?? 1),
          maxCount: Number((d && d.maxCount) ?? 1),
        })) : [],
      })),
    };
  }

  function skillSelectOptions(cur) {
    return CRAFT_SKILL_IDS.map(s => `<option value="${esc(s)}" ${s === (cur || '') ? 'selected' : ''}>${s ? esc(t('plg.skills.b.' + s) || s) : '—'}</option>`).join('');
  }

  function renderCraftingConfig(obj) {
    const d = mergeCraftConfig(obj);
    return `
      <h3 style="margin:0 0 8px">${t('plg.craft.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="crEn" ${d.enabled ? 'checked' : ''}><label for="crEn">${t('plg.craft.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="crMine" ${d.enableMining ? 'checked' : ''}><label for="crMine">${t('plg.craft.enableMining')}</label></div>
        <div class="field check"><input type="checkbox" id="crSkills" ${d.useSkillsIntegration ? 'checked' : ''}><label for="crSkills">${t('plg.craft.useSkills')}</label></div>
        <div class="field check"><input type="checkbox" id="crPort" ${d.allowPortableCraftFallback ? 'checked' : ''}><label for="crPort">${t('plg.craft.portable')}</label></div>
        <div class="field"><label>${t('plg.craft.dist')}</label><input type="number" id="crDist" step="0.5" min="1.5" max="15" value="${Number(d.interactionDistanceMeters)}"></div>
        <div class="field"><label>${t('plg.craft.speed')}</label><input type="number" id="crSpeed" step="0.1" min="0.1" max="10" value="${Number(d.craftSpeedMultiplier)}"></div>
        <div class="field"><label>${t('plg.craft.life')}</label><input type="number" id="crLife" step="3600" min="3600" max="31536000" value="${Number(d.stationLifetimeSec)}"></div>
      </div>`;
  }

  function wireCraftingConfig(root, obj, onChange) {
    const read = () => {
      const cur = mergeCraftConfig(obj);
      cur.enabled = $('#crEn').checked;
      cur.enableMining = $('#crMine').checked;
      cur.useSkillsIntegration = $('#crSkills').checked;
      cur.allowPortableCraftFallback = $('#crPort').checked;
      cur.interactionDistanceMeters = Math.min(15, Math.max(1.5, parseFloat($('#crDist').value) || 4));
      cur.craftSpeedMultiplier = Math.min(10, Math.max(0.1, parseFloat($('#crSpeed').value) || 1));
      cur.stationLifetimeSec = Math.min(31536000, Math.max(3600, parseInt($('#crLife').value, 10) || 3888000));
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderCraftingRecipes(obj, stations = CRAFT_STATIONS, uiState = C_UI, stPrefix = 'plg.craft.st.') {
    const d = mergeCraftRecipes(obj);
    const list = d.recipes;
    const q = uiState.q.trim().toLowerCase();
    const filtered = list.map((r, i) => ({ r, i })).filter(({ r }) => {
      if (uiState.station !== 'all' && r.station !== uiState.station) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)
        || (r.results || []).some(x => x.classname.toLowerCase().includes(q))
        || (r.ingredients || []).some(x => x.classname.toLowerCase().includes(q));
    });

    if (uiState.idx >= list.length) uiState.idx = Math.max(0, list.length - 1);
    if (filtered.length && !filtered.some(x => x.i === uiState.idx)) uiState.idx = filtered[0].i;

    const r = list[uiState.idx] || null;
    const stOpts = [['all', t('plg.craft.st.all')], ...stations.map(s => [s, t(stPrefix + s)])]
      .map(([v, l]) => `<option value="${v}" ${uiState.station === v ? 'selected' : ''}>${esc(l)}</option>`).join('');

    const cards = filtered.length ? filtered.map(({ r: item, i }) => {
      const resTxt = (item.results || []).map(x => `${x.count}× ${x.classname}`).join(', ') || '—';
      return `<button type="button" class="plg-craft-item ${i === uiState.idx ? 'on' : ''}" data-cr-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.name || item.id || ('#' + (i + 1)))}</b>
          <span class="tag">${esc(t(stPrefix + item.station) || item.station)}</span>
        </div>
        <div class="dim mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(resTxt)} · ${Number(item.craftTimeSec)}s</div>
      </button>`;
    }).join('') : `<div class="empty">${t('plg.craft.noRecipes')}</div>`;

    let detHtml = `<div class="empty">${t('plg.craft.pickRecipe')}</div>`;
    if (r) {
      const stSel = stations.map(s => `<option value="${s}" ${r.station === s ? 'selected' : ''}>${esc(t(stPrefix + s))}</option>`).join('');
      const ingRows = (r.ingredients || []).map((ing, idx) => `
        <div class="plg-craft-sub" data-cr-ing="${idx}">
          <div class="row" style="gap:6px;min-width:0">
            <input type="text" class="mono" list="plgClassList" data-ing-cls="${idx}" value="${esc(ing.classname)}" placeholder="Classname" style="flex:1;min-width:0">
            ${ing.classname ? `<span class="tag mono" data-cls="${esc(ing.classname)}" title="Preview">?</span>` : ''}
          </div>
          <input type="number" min="1" max="999" data-ing-cnt="${idx}" value="${Number(ing.count)}">
          <label class="row" style="gap:4px;font-size:12px;cursor:pointer"><input type="checkbox" data-ing-con="${idx}" ${ing.consume ? 'checked' : ''}><span>${t('plg.craft.consume')}</span></label>
          <button type="button" class="btn sm danger" data-ing-del="${idx}">×</button>
        </div>`).join('');

      const resRows = (r.results || []).map((res, idx) => `
        <div class="plg-craft-res" data-cr-res="${idx}">
          <div class="row" style="gap:6px;min-width:0">
            <input type="text" class="mono" list="plgClassList" data-res-cls="${idx}" value="${esc(res.classname)}" placeholder="Classname" style="flex:1;min-width:0">
            ${res.classname ? `<span class="tag mono" data-cls="${esc(res.classname)}" title="Preview">?</span>` : ''}
          </div>
          <input type="number" min="1" max="999" data-res-cnt="${idx}" value="${Number(res.count)}">
          <button type="button" class="btn sm danger" data-res-del="${idx}">×</button>
        </div>`).join('');

      detHtml = `
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px">
          <b class="mono" style="font-size:13px">${esc(r.id || 'recipe')}</b>
          <div class="row" style="gap:6px">
            <button type="button" class="btn sm" id="crDupBtn">${t('plg.craft.dup')}</button>
            <button type="button" class="btn sm danger" id="crDelBtn">${t('plg.craft.del')}</button>
          </div>
        </div>
        <div class="form">
          <div class="field"><label>${t('plg.craft.r.id')}</label><input type="text" class="mono" id="crRId" value="${esc(r.id)}"></div>
          <div class="field"><label>${t('plg.craft.r.name')}</label><input type="text" id="crRName" value="${esc(r.name)}"></div>
          <div class="field"><label>${t('plg.craft.r.cat')}</label><input type="text" id="crRCat" value="${esc(r.category)}"></div>
          <div class="field"><label>${t('plg.craft.r.station')}</label><select id="crRSt">${stSel}</select></div>
          <div class="field"><label>${t('plg.craft.r.time')}</label><input type="number" step="0.5" min="0.5" max="300" id="crRTime" value="${Number(r.craftTimeSec)}"></div>
          <div class="field"><label>${t('plg.craft.r.minSkill')}</label><select id="crRMinSk">${skillSelectOptions(r.minSkillId)}</select></div>
          <div class="field"><label>${t('plg.craft.r.minLv')}</label><input type="number" min="0" max="100" id="crRMinLv" value="${Number(r.minSkillLevel)}"></div>
          <div class="field"><label>${t('plg.craft.r.xpSkill')}</label><select id="crRXpSk">${skillSelectOptions(r.xpSkillId)}</select></div>
          <div class="field"><label>${t('plg.craft.r.xpRew')}</label><input type="number" min="0" max="5000" step="5" id="crRXp" value="${Number(r.xpReward)}"></div>
        </div>
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.craft.ingredients')}</b>
          <button type="button" class="btn sm" id="crAddIngBtn">${t('plg.craft.addIng')}</button>
        </div>
        ${ingRows || `<div class="dim" style="font-size:12px;margin-bottom:8px">—</div>`}
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.craft.results')}</b>
          <button type="button" class="btn sm" id="crAddResBtn">${t('plg.craft.addRes')}</button>
        </div>
        ${resRows || `<div class="dim" style="font-size:12px">—</div>`}`;
    }

    return `
      <div class="row" style="gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <input type="text" id="crSearch" value="${esc(uiState.q)}" placeholder="${esc(t('plg.craft.search'))}" style="flex:1;min-width:160px">
        <select id="crStFilter" style="min-width:150px">${stOpts}</select>
        <button type="button" class="btn sm filled" id="crAddRecBtn">${t('plg.craft.addRecipe')}</button>
      </div>
      <div class="plg-craft-grid">
        <div class="plg-craft-list">${cards}</div>
        <div class="plg-craft-det">${detHtml}</div>
      </div>`;
  }

  function wireCraftingRecipes(root, obj, onChange, stations = CRAFT_STATIONS, uiState = C_UI, stPrefix = 'plg.craft.st.') {
    let cur = mergeCraftRecipes(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderCraftingRecipes(cur, stations, uiState, stPrefix);
      wireCraftingRecipes(root, cur, onChange, stations, uiState, stPrefix);
    };

    wireClassAutocomplete(root);

    const search = $('#crSearch');
    if (search) search.oninput = () => {
      uiState.q = search.value;
      const pos = search.selectionStart;
      root.innerHTML = renderCraftingRecipes(cur, stations, uiState, stPrefix);
      wireCraftingRecipes(root, cur, onChange, stations, uiState, stPrefix);
      const s2 = $('#crSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { } }
    };
    const stF = $('#crStFilter');
    if (stF) stF.onchange = () => { uiState.station = stF.value; rerender(); };

    const addRec = $('#crAddRecBtn');
    if (addRec) addRec.onclick = () => {
      const n = cur.recipes.length + 1;
      const defSt = uiState.station === 'all' ? stations[0] : uiState.station;
      cur.recipes.push({
        id: 'recipe_' + n, name: 'New Recipe ' + n, category: 'General',
        station: defSt,
        craftTimeSec: 5, minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 20,
        ingredients: [{ classname: 'Tomato', count: 1, consume: true }],
        results: [{ classname: 'Vatra_Food_Borscht', count: 1 }],
      });
      uiState.idx = cur.recipes.length - 1;
      rerender();
    };

    root.querySelectorAll('[data-cr-pick]').forEach(b => b.onclick = () => {
      uiState.idx = parseInt(b.dataset.crPick, 10) || 0;
      rerender();
    });

    const r = cur.recipes[uiState.idx];
    if (!r) return;

    const readActive = () => {
      r.id = ($('#crRId').value || '').trim();
      r.name = $('#crRName').value || '';
      r.category = ($('#crRCat').value || 'General').trim();
      r.station = $('#crRSt').value || stations[0];
      r.craftTimeSec = Math.min(300, Math.max(0.5, parseFloat($('#crRTime').value) || 4));
      r.minSkillId = $('#crRMinSk').value || '';
      r.minSkillLevel = Math.min(100, Math.max(0, parseInt($('#crRMinLv').value, 10) || 0));
      r.xpSkillId = $('#crRXpSk').value || '';
      r.xpReward = Math.min(5000, Math.max(0, parseFloat($('#crRXp').value) || 0));

      root.querySelectorAll('[data-ing-cls]').forEach(el => {
        const i = parseInt(el.dataset.ingCls, 10);
        if (r.ingredients[i]) r.ingredients[i].classname = el.value.trim();
      });
      root.querySelectorAll('[data-ing-cnt]').forEach(el => {
        const i = parseInt(el.dataset.ingCnt, 10);
        if (r.ingredients[i]) r.ingredients[i].count = Math.min(999, Math.max(1, parseInt(el.value, 10) || 1));
      });
      root.querySelectorAll('[data-ing-con]').forEach(el => {
        const i = parseInt(el.dataset.ingCon, 10);
        if (r.ingredients[i]) r.ingredients[i].consume = el.checked;
      });
      root.querySelectorAll('[data-res-cls]').forEach(el => {
        const i = parseInt(el.dataset.resCls, 10);
        if (r.results[i]) r.results[i].classname = el.value.trim();
      });
      root.querySelectorAll('[data-res-cnt]').forEach(el => {
        const i = parseInt(el.dataset.resCnt, 10);
        if (r.results[i]) r.results[i].count = Math.min(999, Math.max(1, parseInt(el.value, 10) || 1));
      });
      onChange(cur);
    };

    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select').forEach(el => {
      el.onchange = readActive;
      el.oninput = readActive;
    });

    const dupBtn = $('#crDupBtn');
    if (dupBtn) dupBtn.onclick = () => {
      const copy = JSON.parse(JSON.stringify(r));
      copy.id = (copy.id || 'recipe') + '_copy';
      copy.name = (copy.name || 'Recipe') + ' (Copy)';
      cur.recipes.splice(uiState.idx + 1, 0, copy);
      uiState.idx += 1;
      rerender();
    };
    const delBtn = $('#crDelBtn');
    if (delBtn) delBtn.onclick = () => {
      cur.recipes.splice(uiState.idx, 1);
      uiState.idx = Math.max(0, uiState.idx - 1);
      rerender();
    };
    const addIngBtn = $('#crAddIngBtn');
    if (addIngBtn) addIngBtn.onclick = () => { r.ingredients.push({ classname: '', count: 1, consume: true }); rerender(); };
    const addResBtn = $('#crAddResBtn');
    if (addResBtn) addResBtn.onclick = () => { r.results.push({ classname: '', count: 1 }); rerender(); };
    root.querySelectorAll('[data-ing-del]').forEach(b => b.onclick = () => {
      r.ingredients.splice(parseInt(b.dataset.ingDel, 10), 1);
      rerender();
    });
    root.querySelectorAll('[data-res-del]').forEach(b => b.onclick = () => {
      r.results.splice(parseInt(b.dataset.resDel, 10), 1);
      rerender();
    });
  }

  function renderCraftingMining(obj) {
    const d = mergeCraftMining(obj);
    if (C_UI.nodeIdx >= d.oreNodes.length) C_UI.nodeIdx = Math.max(0, d.oreNodes.length - 1);

    const toolRows = d.tools.map((tool, i) => `
      <div class="row" style="gap:6px;margin-bottom:6px">
        <input type="text" class="mono" list="plgClassList" data-mn-tool="${i}" value="${esc(tool)}" style="flex:1">
        ${tool ? `<span class="tag mono" data-cls="${esc(tool)}">?</span>` : ''}
        <button type="button" class="btn sm danger" data-mn-tool-del="${i}">×</button>
      </div>`).join('');

    const nodeTabs = d.oreNodes.map((n, i) => `<button type="button" class="btn sm ${i === C_UI.nodeIdx ? 'filled' : ''}" data-mn-node="${i}">${esc(n.nodeType)}</button>`).join('');
    const activeNode = d.oreNodes[C_UI.nodeIdx] || null;
    const dropRows = activeNode ? activeNode.drops.map((dr, i) => `
      <div class="plg-craft-drop">
        <div class="row" style="gap:6px;min-width:0">
          <input type="text" class="mono" list="plgClassList" data-dr-cls="${i}" value="${esc(dr.classname)}" placeholder="Classname" style="flex:1;min-width:0">
          ${dr.classname ? `<span class="tag mono" data-cls="${esc(dr.classname)}">?</span>` : ''}
        </div>
        <input type="number" step="1" min="0.1" max="10000" data-dr-w="${i}" value="${Number(dr.weight)}" title="${esc(t('plg.craft.drop.weight'))}">
        <input type="number" min="1" max="50" data-dr-min="${i}" value="${Number(dr.minCount)}" title="${esc(t('plg.craft.drop.min'))}">
        <input type="number" min="1" max="50" data-dr-max="${i}" value="${Number(dr.maxCount)}" title="${esc(t('plg.craft.drop.max'))}">
        <button type="button" class="btn sm danger" data-dr-del="${i}">×</button>
      </div>`).join('') : '';

    return `
      <h3 style="margin:0 0 8px">${t('plg.craft.sec.mining')}</h3>
      <div class="form">
        <div class="field check full"><input type="checkbox" id="mnRocks" ${d.allowVanillaRocks ? 'checked' : ''}><label for="mnRocks">${t('plg.craft.mn.rocks')}</label></div>
        <div class="field"><label>${t('plg.craft.mn.dur')}</label><input type="number" step="0.5" min="1" max="30" id="mnDur" value="${Number(d.strikeDurationSec)}"></div>
        <div class="field"><label>${t('plg.craft.mn.dmg')}</label><input type="number" step="1" min="0" max="200" id="mnDmg" value="${Number(d.toolDamagePerStrike)}"></div>
        <div class="field"><label>${t('plg.craft.mn.strikes')}</label><input type="number" min="1" max="50" id="mnStrikes" value="${Number(d.strikesPerNode)}"></div>
        <div class="field"><label>${t('plg.craft.mn.cd')}</label><input type="number" step="30" min="10" max="86400" id="mnCd" value="${Number(d.respawnCooldownSec)}"></div>
        <div class="field"><label>${t('plg.craft.mn.xpSkill')}</label><select id="mnXpSk">${skillSelectOptions(d.miningXpSkillId)}</select></div>
        <div class="field"><label>${t('plg.craft.mn.xpRew')}</label><input type="number" step="1" min="0" max="1000" id="mnXp" value="${Number(d.miningXpReward)}"></div>
      </div>

      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 6px">
        <h3 style="margin:0">${t('plg.craft.mn.tools')}</h3>
        <button type="button" class="btn sm" id="mnAddToolBtn">${t('plg.craft.mn.addTool')}</button>
      </div>
      <div>${toolRows}</div>

      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px;flex-wrap:wrap;gap:8px">
        <h3 style="margin:0">${t('plg.craft.mn.nodes')}</h3>
        <button type="button" class="btn sm" id="mnAddNodeBtn">${t('plg.craft.mn.addNode')}</button>
      </div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">${nodeTabs}</div>
      ${activeNode ? `<div class="plg-craft-det">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px">
          <div class="row" style="gap:8px;align-items:center">
            <label style="font-size:12px">${t('plg.craft.mn.nodeType')}</label>
            <input type="text" class="mono" id="mnNodeType" value="${esc(activeNode.nodeType)}" style="width:140px">
          </div>
          <div class="row" style="gap:6px">
            <button type="button" class="btn sm" id="mnAddDropBtn">${t('plg.craft.mn.addDrop')}</button>
            <button type="button" class="btn sm danger" id="mnDelNodeBtn">${t('plg.craft.del')}</button>
          </div>
        </div>
        <div class="plg-craft-drop dim" style="font-size:11px;margin-bottom:4px">
          <span>${t('plg.craft.drop.cls')}</span><span>${t('plg.craft.drop.weight')}</span><span>${t('plg.craft.drop.min')}</span><span>${t('plg.craft.drop.max')}</span><span></span>
        </div>
        ${dropRows || `<div class="dim" style="font-size:12px">—</div>`}
      </div>` : `<div class="empty">—</div>`}`;
  }

  function wireCraftingMining(root, obj, onChange) {
    let cur = mergeCraftMining(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderCraftingMining(cur);
      wireCraftingMining(root, cur, onChange);
    };

    wireClassAutocomplete(root);

    const read = () => {
      cur.allowVanillaRocks = $('#mnRocks').checked;
      cur.strikeDurationSec = Math.min(30, Math.max(1, parseFloat($('#mnDur').value) || 4));
      cur.toolDamagePerStrike = Math.min(200, Math.max(0, parseFloat($('#mnDmg').value) || 15));
      cur.strikesPerNode = Math.min(50, Math.max(1, parseInt($('#mnStrikes').value, 10) || 5));
      cur.respawnCooldownSec = Math.min(86400, Math.max(10, parseInt($('#mnCd').value, 10) || 600));
      cur.miningXpSkillId = $('#mnXpSk').value || '';
      cur.miningXpReward = Math.min(1000, Math.max(0, parseFloat($('#mnXp').value) || 0));

      root.querySelectorAll('[data-mn-tool]').forEach(el => {
        const i = parseInt(el.dataset.mnTool, 10);
        cur.tools[i] = el.value.trim();
      });

      const node = cur.oreNodes[C_UI.nodeIdx];
      if (node) {
        const nt = $('#mnNodeType');
        if (nt) node.nodeType = nt.value.trim();
        root.querySelectorAll('[data-dr-cls]').forEach(el => {
          const i = parseInt(el.dataset.drCls, 10);
          if (node.drops[i]) node.drops[i].classname = el.value.trim();
        });
        root.querySelectorAll('[data-dr-w]').forEach(el => {
          const i = parseInt(el.dataset.drW, 10);
          if (node.drops[i]) node.drops[i].weight = Math.max(0.1, parseFloat(el.value) || 10);
        });
        root.querySelectorAll('[data-dr-min]').forEach(el => {
          const i = parseInt(el.dataset.drMin, 10);
          if (node.drops[i]) node.drops[i].minCount = Math.min(50, Math.max(1, parseInt(el.value, 10) || 1));
        });
        root.querySelectorAll('[data-dr-max]').forEach(el => {
          const i = parseInt(el.dataset.drMax, 10);
          if (node.drops[i]) node.drops[i].maxCount = Math.min(50, Math.max(1, parseInt(el.value, 10) || 1));
        });
      }
      onChange(cur);
    };

    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addTool = $('#mnAddToolBtn');
    if (addTool) addTool.onclick = () => { cur.tools.push(''); rerender(); };
    root.querySelectorAll('[data-mn-tool-del]').forEach(b => b.onclick = () => {
      cur.tools.splice(parseInt(b.dataset.mnToolDel, 10), 1);
      rerender();
    });
    root.querySelectorAll('[data-mn-node]').forEach(b => b.onclick = () => {
      C_UI.nodeIdx = parseInt(b.dataset.mnNode, 10) || 0;
      rerender();
    });
    const addNode = $('#mnAddNodeBtn');
    if (addNode) addNode.onclick = () => {
      cur.oreNodes.push({ nodeType: 'custom_' + (cur.oreNodes.length + 1), drops: [{ classname: 'Vatra_Ore_Iron', weight: 50, minCount: 1, maxCount: 2 }] });
      C_UI.nodeIdx = cur.oreNodes.length - 1;
      rerender();
    };
    const delNode = $('#mnDelNodeBtn');
    if (delNode) delNode.onclick = () => {
      cur.oreNodes.splice(C_UI.nodeIdx, 1);
      C_UI.nodeIdx = Math.max(0, C_UI.nodeIdx - 1);
      rerender();
    };
    const addDrop = $('#mnAddDropBtn');
    if (addDrop) addDrop.onclick = () => {
      const node = cur.oreNodes[C_UI.nodeIdx];
      if (node) node.drops.push({ classname: '', weight: 10, minCount: 1, maxCount: 1 });
      rerender();
    };
    root.querySelectorAll('[data-dr-del]').forEach(b => b.onclick = () => {
      const node = cur.oreNodes[C_UI.nodeIdx];
      if (node) node.drops.splice(parseInt(b.dataset.drDel, 10), 1);
      rerender();
    });
  }

  window.VATRA_PLUGINS.Crafting = {
    titleKey: 'plg.craft.title',
    files: ['config.json', 'recipes.json', 'mining.json'],
    defaults(file) {
      if (file === 'recipes.json') return craftRecipesDefaults();
      if (file === 'mining.json') return craftMiningDefaults();
      return craftConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'recipes.json') return renderCraftingRecipes(obj);
      if (file === 'mining.json') return renderCraftingMining(obj);
      return renderCraftingConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'recipes.json') return wireCraftingRecipes(root, obj, onChange);
      if (file === 'mining.json') return wireCraftingMining(root, obj, onChange);
      return wireCraftingConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra_Skills (10 branches x 10-12 perks = 102 perks) ---------------- */
  const SK2_UI = { branch: 'immunity' };

  function skills2ConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      maxLevel: 50,
      baseXpPerLevel: 100.0,
      xpExponent: 1.25,
      globalXpMultiplier: 1.0,
      pointsPerLevel: 1,
      notifyLevelUp: true,
      passiveTickSec: 5,
      branches: SKILLS_BRANCH_META.map(([id, maxBonusPct]) => ({
        id, enabled: true, startLevel: 1, maxLevel: 50, xpMultiplier: 1.0, maxBonusPct,
      })),
    };
  }

  function mergeSkills2Config(obj) {
    const def = skills2ConfigDefaults();
    const src = obj || {};
    const byId = {};
    (Array.isArray(src.branches) ? src.branches : []).forEach(b => { if (b && b.id) byId[b.id] = b; });
    const branches = def.branches.map(d => Object.assign({}, d, byId[d.id] || {}));
    const extra = (Array.isArray(src.branches) ? src.branches : []).filter(b => b && b.id && !def.branches.some(d => d.id === b.id));
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      enabled: src.enabled ?? true,
      maxLevel: Number(src.maxLevel ?? 50),
      baseXpPerLevel: Number(src.baseXpPerLevel ?? 100.0),
      xpExponent: Number(src.xpExponent ?? 1.25),
      globalXpMultiplier: Number(src.globalXpMultiplier ?? 1.0),
      pointsPerLevel: Number(src.pointsPerLevel ?? 1),
      notifyLevelUp: src.notifyLevelUp ?? true,
      passiveTickSec: Number(src.passiveTickSec ?? 5),
      branches: branches.concat(extra),
    };
  }

  function renderSkills2Config(obj) {
    const d = mergeSkills2Config(obj);
    const cards = (d.branches || []).map(b => {
      const id = esc(b.id);
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-sk2b-en="${id}" ${b.enabled ? 'checked' : ''}>
            <span>${esc(t('plg.skills.b.' + b.id))}</span>
          </label>
          <span class="tag mono">${id}</span>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.skills.b.start')}</label><input type="number" min="1" max="100" data-sk2b-start="${id}" value="${Number(b.startLevel)}"></div>
          <div class="field"><label>${t('plg.skills.b.max')}</label><input type="number" min="2" max="100" data-sk2b-max="${id}" value="${Number(b.maxLevel)}"></div>
          <div class="field"><label>${t('plg.skills.b.xp')}</label><input type="number" step="0.1" min="0.05" max="20" data-sk2b-xp="${id}" value="${Number(b.xpMultiplier)}"></div>
          <div class="field"><label>${t('plg.skills.b.bonus')}</label><input type="number" step="1" min="0" max="200" data-sk2b-bon="${id}" value="${Number(b.maxBonusPct)}"></div>
        </div>
      </div>`;
    }).join('');
    return `
      <h3 style="margin:0 0 8px">${t('plg.skills.sec.global')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="sk2En" ${d.enabled ? 'checked' : ''}><label for="sk2En">${t('plg.skills.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="sk2Notify" ${d.notifyLevelUp ? 'checked' : ''}><label for="sk2Notify">${t('plg.skills.notify')}</label></div>
        <div class="field"><label for="sk2Max">${t('plg.skills.maxLevel')}</label><input type="number" id="sk2Max" min="2" max="100" value="${Number(d.maxLevel)}"></div>
        <div class="field"><label for="sk2Pts">${t('plg.skills2.ptsPerLvl')}</label><input type="number" id="sk2Pts" min="1" max="10" value="${Number(d.pointsPerLevel)}"></div>
        <div class="field"><label for="sk2BaseXp">${t('plg.skills.baseXp')}</label><input type="number" id="sk2BaseXp" min="10" max="10000" step="10" value="${Number(d.baseXpPerLevel)}"></div>
        <div class="field"><label for="sk2Exp">${t('plg.skills.exp')}</label><input type="number" id="sk2Exp" min="1.0" max="2.5" step="0.05" value="${Number(d.xpExponent)}"></div>
        <div class="field"><label for="sk2Mult">${t('plg.skills.mult')}</label><input type="number" id="sk2Mult" min="0.1" max="20" step="0.1" value="${Number(d.globalXpMultiplier)}"></div>
        <div class="field"><label for="sk2Tick">${t('plg.skills.tick')}</label><input type="number" id="sk2Tick" min="2" max="30" value="${Number(d.passiveTickSec)}"></div>
      </div>
      <h3 style="margin:14px 0 8px">${t('plg.skills.sec.branches')}</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px">${cards}</div>`;
  }

  function wireSkills2Config(root, obj, onChange) {
    const read = () => {
      const cur = mergeSkills2Config(obj);
      cur.enabled = $('#sk2En').checked;
      cur.notifyLevelUp = $('#sk2Notify').checked;
      cur.maxLevel = Math.min(100, Math.max(2, parseInt($('#sk2Max').value, 10) || 50));
      cur.pointsPerLevel = Math.min(10, Math.max(1, parseInt($('#sk2Pts').value, 10) || 1));
      cur.baseXpPerLevel = Math.min(10000, Math.max(10, parseFloat($('#sk2BaseXp').value) || 100));
      cur.xpExponent = Math.min(2.5, Math.max(1.0, parseFloat($('#sk2Exp').value) || 1.25));
      cur.globalXpMultiplier = Math.min(20, Math.max(0.1, parseFloat($('#sk2Mult').value) || 1.0));
      cur.passiveTickSec = Math.min(30, Math.max(2, parseInt($('#sk2Tick').value, 10) || 5));

      const byId = {};
      (cur.branches || []).forEach(b => { if (b && b.id) byId[b.id] = b; });
      root.querySelectorAll('[data-sk2b-en]').forEach(el => { const b = byId[el.dataset.sk2bEn]; if (b) b.enabled = el.checked; });
      root.querySelectorAll('[data-sk2b-start]').forEach(el => { const b = byId[el.dataset.sk2bStart]; if (b) b.startLevel = Math.min(100, Math.max(1, parseInt(el.value, 10) || 1)); });
      root.querySelectorAll('[data-sk2b-max]').forEach(el => { const b = byId[el.dataset.sk2bMax]; if (b) b.maxLevel = Math.min(100, Math.max(2, parseInt(el.value, 10) || 50)); });
      root.querySelectorAll('[data-sk2b-xp]').forEach(el => { const b = byId[el.dataset.sk2bXp]; if (b) b.xpMultiplier = Math.min(20, Math.max(0.05, parseFloat(el.value) || 1.0)); });
      root.querySelectorAll('[data-sk2b-bon]').forEach(el => { const b = byId[el.dataset.sk2bBon]; if (b) b.maxBonusPct = Math.min(200, Math.max(0, parseFloat(el.value) || 0)); });
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderSkills2Perks(obj) {
    const data = obj && Array.isArray(obj.perks) ? obj : { schemaVersion: 1, perks: [] };
    if (!data.perks.length) {
      return `<div class="note">${ic('info')}<span>${t('plg.skills2.noPerksYet')}</span></div>`;
    }
    const opts = SKILLS_BRANCH_META.map(([id]) => `<option value="${id}" ${SK2_UI.branch === id ? 'selected' : ''}>${esc(t('plg.skills.b.' + id))} (${id})</option>`).join('');
    const list = data.perks.filter(p => p && p.branchId === SK2_UI.branch);
    const cards = list.map((p, idx) => {
      const pid = esc(p.id);
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-pk-en="${pid}" ${p.enabled ? 'checked' : ''}>
            <span>#${idx + 1} · ${esc(p.name)}</span>
          </label>
          <span class="tag mono">${pid}</span>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.skills2.pk.name')}</label><input type="text" data-pk-name="${pid}" value="${esc(p.name)}"></div>
          <div class="field"><label>${t('plg.skills2.pk.req')}</label><input type="number" min="1" max="100" data-pk-req="${pid}" value="${Number(p.reqLevel ?? 1)}"></div>
          <div class="field"><label>${t('plg.skills2.pk.rank')}</label><input type="number" min="1" max="20" data-pk-max="${pid}" value="${Number(p.maxRank ?? 5)}"></div>
          <div class="field"><label>${t('plg.skills2.pk.bon')}</label><input type="number" step="0.5" min="0" max="100" data-pk-bon="${pid}" value="${Number(p.bonusPerRank ?? 4)}"></div>
          <div class="field full"><label>${t('plg.skills2.pk.desc')}</label><input type="text" data-pk-desc="${pid}" value="${esc(p.desc || '')}"></div>
        </div>
      </div>`;
    }).join('');
    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap">
        <div class="field" style="min-width:240px;margin:0"><label>${t('plg.skills2.pickBranch')}</label><select id="sk2PerkBranch">${opts}</select></div>
        <span class="dim mono" style="font-size:12px">${list.length} / ${data.perks.length} perks</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">${cards}</div>`;
  }

  function wireSkills2Perks(root, obj, onChange) {
    const cur = obj && Array.isArray(obj.perks) ? obj : { schemaVersion: 1, perks: [] };
    const sel = $('#sk2PerkBranch');
    if (sel) sel.onchange = () => {
      SK2_UI.branch = sel.value;
      root.innerHTML = renderSkills2Perks(cur);
      wireSkills2Perks(root, cur, onChange);
    };
    const byId = {};
    cur.perks.forEach(p => { if (p && p.id) byId[p.id] = p; });
    const sync = () => {
      root.querySelectorAll('[data-pk-en]').forEach(el => { if (byId[el.dataset.pkEn]) byId[el.dataset.pkEn].enabled = el.checked; });
      root.querySelectorAll('[data-pk-name]').forEach(el => { if (byId[el.dataset.pkName]) byId[el.dataset.pkName].name = el.value; });
      root.querySelectorAll('[data-pk-req]').forEach(el => { if (byId[el.dataset.pkReq]) byId[el.dataset.pkReq].reqLevel = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-pk-max]').forEach(el => { if (byId[el.dataset.pkMax]) byId[el.dataset.pkMax].maxRank = Math.max(1, parseInt(el.value, 10) || 5); });
      root.querySelectorAll('[data-pk-bon]').forEach(el => { if (byId[el.dataset.pkBon]) byId[el.dataset.pkBon].bonusPerRank = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-pk-desc]').forEach(el => { if (byId[el.dataset.pkDesc]) byId[el.dataset.pkDesc].desc = el.value; });
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = sync; el.oninput = sync; });
  }

  window.VATRA_PLUGINS.Skills = {
    titleKey: 'plg.skills2.title',
    files: ['config.json', 'perks.json'],
    defaults(file) {
      if (file === 'perks.json') return { schemaVersion: 1, perks: [] };
      return skills2ConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'perks.json') return renderSkills2Perks(obj);
      return renderSkills2Config(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'perks.json') return wireSkills2Perks(root, obj, onChange);
      return wireSkills2Config(root, obj, onChange);
    },
  };

  /* ---------------- Vatra_Med (Diseases, Wounds, Containers & Microscope) ---------------- */
  function medConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      enableDiseases: true,
      enableLacerations: true,
      enableBulletWounds: true,
      enableMicroscopeCrafting: true,
      showStatusHud: true,
      showStatusNotifications: true,
      useSkillsIntegration: true,
      hudOffsetX: 20,
      hudOffsetY: 92,
      tickIntervalSec: 5,
      interactionDistanceMeters: 4.0,
      microscopeLifetimeSec: 3888000,
      tabletPowerMult: 1.0,
      injectorPowerMult: 1.0,
      medicalContainerWhitelist: ['Vatra_Tab_', 'Vatra_Sol_', 'Vatra_Inj_', 'Vatra_SurgicalKit', 'Vatra_FieldSurgicalKit', 'BandageDressing', 'Rag', 'SalineBag', 'SalineBagIV', 'BloodBagEmpty', 'BloodBagFull', 'BloodBagIV', 'StartKitIV', 'BloodTestKit', 'Epinephrine', 'Morphine', 'AntiChemInjector', 'PainkillerTablets', 'CharcoalTablets', 'TetracyclineAntibiotics', 'PurificationTablets', 'VitaminBottle', 'ChelatingTablets', 'DisinfectantAlcohol', 'DisinfectantSpray', 'IodineTincture', 'Thermometer', 'Splint', 'SewingKit', 'Heatpack'],
    };
  }

  function medDiseasesDefaults() {
    return {
      schemaVersion: 1,
      diseases: [
        { id: 'flu', name: 'Influenza', enabled: true, stage2DelaySec: 720, stage1CureItem: 'Vatra_Tab_Antiviral', stage2CureItem: 'Vatra_Inj_Antiviral', contractionChancePct: 18, stage1DrainMult: 1.0, stage2HpLossPerMin: 2.5, stage2BloodLossPerMin: 30, stage2ShockLossPerMin: 3, recoveryImmunitySec: 600 },
        { id: 'salmonella', name: 'Salmonella', enabled: true, stage2DelaySec: 660, stage1CureItem: 'Vatra_Tab_Sorbent', stage2CureItem: 'Vatra_Inj_Gastro', contractionChancePct: 25, stage1DrainMult: 1.2, stage2HpLossPerMin: 3.5, stage2BloodLossPerMin: 50, stage2ShockLossPerMin: 5, recoveryImmunitySec: 540 },
        { id: 'cholera', name: 'Cholera', enabled: true, stage2DelaySec: 660, stage1CureItem: 'Vatra_Tab_Sorbent', stage2CureItem: 'Vatra_Inj_Gastro', contractionChancePct: 25, stage1DrainMult: 1.3, stage2HpLossPerMin: 4.0, stage2BloodLossPerMin: 60, stage2ShockLossPerMin: 6, recoveryImmunitySec: 540 },
        { id: 'sepsis', name: 'Wound Sepsis', enabled: true, stage2DelaySec: 720, stage1CureItem: 'Vatra_Tab_Antibiotic', stage2CureItem: 'Vatra_Inj_Sepsis', contractionChancePct: 35, stage1DrainMult: 1.1, stage2HpLossPerMin: 5.0, stage2BloodLossPerMin: 110, stage2ShockLossPerMin: 8, recoveryImmunitySec: 480 },
        { id: 'toxic', name: 'Toxic Poisoning', enabled: true, stage2DelaySec: 600, stage1CureItem: 'Vatra_Tab_Antitoxin', stage2CureItem: 'Vatra_Inj_Antidote', contractionChancePct: 30, stage1DrainMult: 1.2, stage2HpLossPerMin: 5.5, stage2BloodLossPerMin: 130, stage2ShockLossPerMin: 7, recoveryImmunitySec: 480 },
        { id: 'z_virus', name: 'Z-Virus', enabled: true, stage2DelaySec: 840, stage1CureItem: 'Vatra_Tab_Suppressant', stage2CureItem: 'Vatra_Inj_CureZ', contractionChancePct: 12, stage1DrainMult: 1.2, stage2HpLossPerMin: 7.0, stage2BloodLossPerMin: 160, stage2ShockLossPerMin: 9, recoveryImmunitySec: 900 },
      ],
    };
  }

  function medWoundsDefaults() {
    return {
      schemaVersion: 1,
      zombieLacerationChancePct: 20,
      bandageTempStopSec: 90,
      lacerationBloodLossPerMin: 180,
      sutureTimeSec: 6,
      requireDisinfectedTool: true,
      sewingKitCleanSepsisPct: 20,
      sewingKitDirtySepsisPct: 70,
      surgicalKitSepsisPct: 0,
      fieldKitMaxUses: 5,
      fieldKitCleanSepsisPct: 2,
      fieldKitDirtySepsisPct: 45,
      dirtyBandageSepsisPct: 35,
      bulletWoundChancePct: 35,
      throughAndThroughPct: 45,
      lodgedBloodLossPerMin: 240,
      lodgedShockLossPerMin: 4,
      extractKnifeTimeSec: 8,
      extractKitTimeSec: 4.5,
      extractKnifeCleanSepsisPct: 15,
      extractKnifeDirtySepsisPct: 65,
      extractKitSepsisPct: 0,
      extractKnifeShockCost: 28,
    };
  }

  function renderMedConfig(obj) {
    const d = Object.assign(medConfigDefaults(), obj || {});
    return `
      <h3 style="margin:0 0 8px">${t('plg.med.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="mdEn" ${d.enabled ? 'checked' : ''}><label for="mdEn">${t('plg.med.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="mdDis" ${d.enableDiseases ? 'checked' : ''}><label for="mdDis">${t('plg.med.enDis')}</label></div>
        <div class="field check"><input type="checkbox" id="mdLac" ${d.enableLacerations ? 'checked' : ''}><label for="mdLac">${t('plg.med.enLac')}</label></div>
        <div class="field check"><input type="checkbox" id="mdBlt" ${d.enableBulletWounds ? 'checked' : ''}><label for="mdBlt">${t('plg.med.enBlt')}</label></div>
        <div class="field check"><input type="checkbox" id="mdMic" ${d.enableMicroscopeCrafting ? 'checked' : ''}><label for="mdMic">${t('plg.med.enMic')}</label></div>
        <div class="field check"><input type="checkbox" id="mdHud" ${d.showStatusHud ? 'checked' : ''}><label for="mdHud">${t('plg.med.hud')}</label></div>
        <div class="field check"><input type="checkbox" id="mdNotif" ${d.showStatusNotifications ? 'checked' : ''}><label for="mdNotif">${t('plg.med.notif')}</label></div>
        <div class="field check"><input type="checkbox" id="mdSk" ${d.useSkillsIntegration ? 'checked' : ''}><label for="mdSk">${t('plg.med.skills')}</label></div>
        <div class="field"><label for="mdHudX">${t('plg.med.hudX')}</label><input type="number" id="mdHudX" min="0" max="600" value="${Number(d.hudOffsetX)}"></div>
        <div class="field"><label for="mdHudY">${t('plg.med.hudY')}</label><input type="number" id="mdHudY" min="0" max="600" value="${Number(d.hudOffsetY)}"></div>
        <div class="field"><label for="mdTick">${t('plg.med.tick')}</label><input type="number" id="mdTick" min="2" max="30" value="${Number(d.tickIntervalSec)}"></div>
        <div class="field"><label for="mdTabMult">${t('plg.med.tabMult')}</label><input type="number" step="0.1" min="0.1" max="10" id="mdTabMult" value="${Number(d.tabletPowerMult)}"></div>
        <div class="field"><label for="mdInjMult">${t('plg.med.injMult')}</label><input type="number" step="0.1" min="0.1" max="10" id="mdInjMult" value="${Number(d.injectorPowerMult)}"></div>
        <div class="field full"><label for="mdWl">${t('plg.med.whitelist')}</label><textarea id="mdWl" rows="3" class="mono">${esc((d.medicalContainerWhitelist || []).join(', '))}</textarea></div>
      </div>`;
  }

  function wireMedConfig(root, obj, onChange) {
    const read = () => {
      const cur = Object.assign(medConfigDefaults(), obj || {});
      cur.enabled = $('#mdEn').checked;
      cur.enableDiseases = $('#mdDis').checked;
      cur.enableLacerations = $('#mdLac').checked;
      cur.enableBulletWounds = $('#mdBlt').checked;
      cur.enableMicroscopeCrafting = $('#mdMic').checked;
      cur.showStatusHud = $('#mdHud').checked;
      cur.showStatusNotifications = $('#mdNotif').checked;
      cur.useSkillsIntegration = $('#mdSk').checked;
      cur.hudOffsetX = Math.max(0, parseInt($('#mdHudX').value, 10) || 0);
      cur.hudOffsetY = Math.max(0, parseInt($('#mdHudY').value, 10) || 0);
      cur.tickIntervalSec = Math.min(30, Math.max(2, parseInt($('#mdTick').value, 10) || 5));
      cur.tabletPowerMult = Math.max(0.1, parseFloat($('#mdTabMult').value) || 1.0);
      cur.injectorPowerMult = Math.max(0.1, parseFloat($('#mdInjMult').value) || 1.0);
      cur.medicalContainerWhitelist = String($('#mdWl').value || '').split(',').map(s => s.trim()).filter(Boolean);
      onChange(cur);
    };
    root.querySelectorAll('input,textarea').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderMedDiseases(obj) {
    const def = medDiseasesDefaults();
    const list = (obj && Array.isArray(obj.diseases) && obj.diseases.length) ? obj.diseases : def.diseases;
    return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px">` + list.map(d => {
      const id = esc(d.id);
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600"><input type="checkbox" data-ds-en="${id}" ${d.enabled ? 'checked' : ''}><span>${esc(d.name)}</span></label>
          <span class="tag mono">${id}</span>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.med.d.s2sec')}</label><input type="number" min="60" max="7200" data-ds-s2="${id}" value="${Number(d.stage2DelaySec ?? 720)}"></div>
          <div class="field"><label>${t('plg.med.d.chance')}</label><input type="number" min="0" max="100" data-ds-ch="${id}" value="${Number(d.contractionChancePct ?? 20)}"></div>
          <div class="field"><label>${t('plg.med.d.tab')}</label><input type="text" class="mono" data-ds-t="${id}" value="${esc(d.stage1CureItem || '')}"></div>
          <div class="field"><label>${t('plg.med.d.inj')}</label><input type="text" class="mono" data-ds-i="${id}" value="${esc(d.stage2CureItem || '')}"></div>
          <div class="field"><label>${t('plg.med.d.hp')}</label><input type="number" step="0.5" min="0" data-ds-hp="${id}" value="${Number(d.stage2HpLossPerMin ?? 4)}"></div>
          <div class="field"><label>${t('plg.med.d.bld')}</label><input type="number" step="10" min="0" data-ds-bl="${id}" value="${Number(d.stage2BloodLossPerMin ?? 100)}"></div>
        </div>
      </div>`;
    }).join('') + `</div>`;
  }

  function wireMedDiseases(root, obj, onChange) {
    const cur = (obj && Array.isArray(obj.diseases) && obj.diseases.length) ? obj : medDiseasesDefaults();
    const byId = {}; cur.diseases.forEach(d => { if (d && d.id) byId[d.id] = d; });
    const read = () => {
      root.querySelectorAll('[data-ds-en]').forEach(el => { if (byId[el.dataset.dsEn]) byId[el.dataset.dsEn].enabled = el.checked; });
      root.querySelectorAll('[data-ds-s2]').forEach(el => { if (byId[el.dataset.dsS2]) byId[el.dataset.dsS2].stage2DelaySec = Math.max(60, parseInt(el.value, 10) || 720); });
      root.querySelectorAll('[data-ds-ch]').forEach(el => { if (byId[el.dataset.dsCh]) byId[el.dataset.dsCh].contractionChancePct = Math.min(100, Math.max(0, parseFloat(el.value) || 0)); });
      root.querySelectorAll('[data-ds-t]').forEach(el => { if (byId[el.dataset.dsT]) byId[el.dataset.dsT].stage1CureItem = el.value.trim(); });
      root.querySelectorAll('[data-ds-i]').forEach(el => { if (byId[el.dataset.dsI]) byId[el.dataset.dsI].stage2CureItem = el.value.trim(); });
      root.querySelectorAll('[data-ds-hp]').forEach(el => { if (byId[el.dataset.dsHp]) byId[el.dataset.dsHp].stage2HpLossPerMin = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-ds-bl]').forEach(el => { if (byId[el.dataset.dsBl]) byId[el.dataset.dsBl].stage2BloodLossPerMin = Math.max(0, parseFloat(el.value) || 0); });
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderMedWounds(obj) {
    const w = Object.assign(medWoundsDefaults(), obj || {});
    return `
      <h3 style="margin:0 0 8px">${t('plg.med.sec.lac')}</h3>
      <div class="form">
        <div class="field"><label>${t('plg.med.w.zChance')}</label><input type="number" id="mwZCh" min="0" max="100" value="${Number(w.zombieLacerationChancePct)}"></div>
        <div class="field"><label>${t('plg.med.w.bndStop')}</label><input type="number" id="mwBndSec" min="15" max="600" value="${Number(w.bandageTempStopSec)}"></div>
        <div class="field"><label>${t('plg.med.w.lacBld')}</label><input type="number" id="mwLacBld" min="10" max="1000" value="${Number(w.lacerationBloodLossPerMin)}"></div>
        <div class="field"><label>${t('plg.med.w.sutSec')}</label><input type="number" id="mwSutSec" step="0.5" min="1" max="30" value="${Number(w.sutureTimeSec)}"></div>
        <div class="field"><label>${t('plg.med.w.sewClean')}</label><input type="number" id="mwSewC" min="0" max="100" value="${Number(w.sewingKitCleanSepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.sewDirty')}</label><input type="number" id="mwSewD" min="0" max="100" value="${Number(w.sewingKitDirtySepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.surgSep')}</label><input type="number" id="mwSurgS" min="0" max="100" value="${Number(w.surgicalKitSepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.fldUses')}</label><input type="number" id="mwFldU" min="1" max="20" value="${Number(w.fieldKitMaxUses)}"></div>
        <div class="field"><label>${t('plg.med.w.fldClean')}</label><input type="number" id="mwFldC" min="0" max="100" value="${Number(w.fieldKitCleanSepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.fldDirty')}</label><input type="number" id="mwFldD" min="0" max="100" value="${Number(w.fieldKitDirtySepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.dirtyBnd')}</label><input type="number" id="mwBndSep" min="0" max="100" value="${Number(w.dirtyBandageSepsisPct)}"></div>
      </div>
      <h3 style="margin:14px 0 8px">${t('plg.med.sec.blt')}</h3>
      <div class="form">
        <div class="field"><label>${t('plg.med.w.bChance')}</label><input type="number" id="mwBCh" min="0" max="100" value="${Number(w.bulletWoundChancePct)}"></div>
        <div class="field"><label>${t('plg.med.w.through')}</label><input type="number" id="mwThru" min="0" max="100" value="${Number(w.throughAndThroughPct)}"></div>
        <div class="field"><label>${t('plg.med.w.lodBld')}</label><input type="number" id="mwLodBld" min="10" max="1200" value="${Number(w.lodgedBloodLossPerMin)}"></div>
        <div class="field"><label>${t('plg.med.w.extKnSec')}</label><input type="number" id="mwKnSec" step="0.5" min="1" max="30" value="${Number(w.extractKnifeTimeSec)}"></div>
        <div class="field"><label>${t('plg.med.w.extKitSec')}</label><input type="number" id="mwKitSec" step="0.5" min="1" max="20" value="${Number(w.extractKitTimeSec)}"></div>
        <div class="field"><label>${t('plg.med.w.knClean')}</label><input type="number" id="mwKnC" min="0" max="100" value="${Number(w.extractKnifeCleanSepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.knDirty')}</label><input type="number" id="mwKnD" min="0" max="100" value="${Number(w.extractKnifeDirtySepsisPct)}"></div>
        <div class="field"><label>${t('plg.med.w.knShock')}</label><input type="number" id="mwKnShk" min="0" max="90" value="${Number(w.extractKnifeShockCost)}"></div>
      </div>`;
  }

  function wireMedWounds(root, obj, onChange) {
    const read = () => {
      const cur = Object.assign(medWoundsDefaults(), obj || {});
      cur.zombieLacerationChancePct = Math.min(100, Math.max(0, parseFloat($('#mwZCh').value) || 0));
      cur.bandageTempStopSec = Math.max(15, parseInt($('#mwBndSec').value, 10) || 90);
      cur.lacerationBloodLossPerMin = Math.max(10, parseFloat($('#mwLacBld').value) || 180);
      cur.sutureTimeSec = Math.max(1, parseFloat($('#mwSutSec').value) || 6);
      cur.sewingKitCleanSepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwSewC').value) || 0));
      cur.sewingKitDirtySepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwSewD').value) || 0));
      cur.surgicalKitSepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwSurgS').value) || 0));
      cur.fieldKitMaxUses = Math.min(20, Math.max(1, parseInt($('#mwFldU').value, 10) || 5));
      cur.fieldKitCleanSepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwFldC').value) || 0));
      cur.fieldKitDirtySepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwFldD').value) || 0));
      cur.dirtyBandageSepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwBndSep').value) || 0));

      cur.bulletWoundChancePct = Math.min(100, Math.max(0, parseFloat($('#mwBCh').value) || 0));
      cur.throughAndThroughPct = Math.min(100, Math.max(0, parseFloat($('#mwThru').value) || 0));
      cur.lodgedBloodLossPerMin = Math.max(10, parseFloat($('#mwLodBld').value) || 240);
      cur.extractKnifeTimeSec = Math.max(1, parseFloat($('#mwKnSec').value) || 8);
      cur.extractKitTimeSec = Math.max(1, parseFloat($('#mwKitSec').value) || 4.5);
      cur.extractKnifeCleanSepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwKnC').value) || 0));
      cur.extractKnifeDirtySepsisPct = Math.min(100, Math.max(0, parseFloat($('#mwKnD').value) || 0));
      cur.extractKnifeShockCost = Math.min(90, Math.max(0, parseFloat($('#mwKnShk').value) || 28));
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  window.VATRA_PLUGINS.Med = {
    titleKey: 'plg.med.title',
    files: ['config.json', 'diseases.json', 'wounds.json', 'med_recipes.json'],
    defaults(file) {
      if (file === 'diseases.json') return medDiseasesDefaults();
      if (file === 'wounds.json') return medWoundsDefaults();
      if (file === 'med_recipes.json') return { schemaVersion: 1, recipes: [] };
      return medConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'diseases.json') return renderMedDiseases(obj);
      if (file === 'wounds.json') return renderMedWounds(obj);
      if (file === 'med_recipes.json') return renderCraftingRecipes(obj);
      return renderMedConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'diseases.json') return wireMedDiseases(root, obj, onChange);
      if (file === 'wounds.json') return wireMedWounds(root, obj, onChange);
      if (file === 'med_recipes.json') return wireCraftingRecipes(root, obj, onChange);
      return wireMedConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra_Homestead (Farming, Cooking, Moonshine & Drinks) ---------------- */
  const HS_STATIONS = ['kitchen', 'still'];
  const HS_UI = { idx: 0, q: '', station: 'all' };

  function hsConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      enableFarmingOverrides: true,
      enableCooking: true,
      enableBrewing: true,
      enableAlcoholEffects: true,
      useSkillsIntegration: true,
      interactionDistanceMeters: 4.0,
      craftSpeedMultiplier: 1.0,
      stationLifetimeSec: 3888000,
      foodEffectMult: 1.0,
      drinkEffectMult: 1.0,
      alcoholDecayPerMin: 15.0,
      showNotifications: true,
    };
  }

  function hsFarmingDefaults() {
    return {
      schemaVersion: 1,
      globalGrowthTimeMult: 0.75,
      globalYieldMult: 1.0,
      globalSpoilTimeMult: 1.5,
      fertilizerYieldBonusMult: 1.25,
      seedReturnChancePct: 25.0,
      crops: [
        { plantType: 'Plant_Tomato', enabled: true, growthTimeSec: 1650, spoilTimeSec: 14400, yieldMultiplier: 1.0, bonusDropClass: 'TomatoSeeds', bonusDropChancePct: 15 },
        { plantType: 'Plant_Pepper', enabled: true, growthTimeSec: 2250, spoilTimeSec: 14400, yieldMultiplier: 1.0, bonusDropClass: 'PepperSeeds', bonusDropChancePct: 15 },
        { plantType: 'Plant_Zucchini', enabled: true, growthTimeSec: 1350, spoilTimeSec: 14400, yieldMultiplier: 1.0, bonusDropClass: 'ZucchiniSeeds', bonusDropChancePct: 15 },
        { plantType: 'Plant_Pumpkin', enabled: true, growthTimeSec: 2850, spoilTimeSec: 18000, yieldMultiplier: 1.0, bonusDropClass: 'PumpkinSeeds', bonusDropChancePct: 15 },
        { plantType: 'Plant_Potato', enabled: true, growthTimeSec: 1800, spoilTimeSec: 18000, yieldMultiplier: 1.0, bonusDropClass: 'PotatoSeed', bonusDropChancePct: 12 },
        { plantType: 'Vatra_Plant_Hops', enabled: true, growthTimeSec: 1600, spoilTimeSec: 18000, yieldMultiplier: 1.1, bonusDropClass: 'Vatra_Seeds_Hops', bonusDropChancePct: 20 },
        { plantType: 'Vatra_Plant_Coffee', enabled: true, growthTimeSec: 1900, spoilTimeSec: 18000, yieldMultiplier: 1.0, bonusDropClass: 'Vatra_Seeds_Coffee', bonusDropChancePct: 20 },
        { plantType: 'Vatra_Plant_Barley', enabled: true, growthTimeSec: 1500, spoilTimeSec: 21600, yieldMultiplier: 1.15, bonusDropClass: 'Vatra_Seeds_Barley', bonusDropChancePct: 22 },
        { plantType: 'Vatra_Plant_Herbs', enabled: true, growthTimeSec: 1400, spoilTimeSec: 18000, yieldMultiplier: 1.1, bonusDropClass: 'Vatra_Seeds_Herbs', bonusDropChancePct: 20 },
      ],
    };
  }

  function hsDrinksDefaults() {
    return {
      schemaVersion: 1,
      drinks: [
        { classname: 'Vatra_Drink_Blanche', name: 'Blanche Craft Beer', enabled: true, energyBonus: 60, waterBonus: 180, staminaBonus: 12, healthBonus: 2, shockBonus: 10, warmthBonus: 0.15, alcoholLevel: 18, cleanseFluAmount: 0 },
        { classname: 'Vatra_Drink_NonStopStalker', name: 'Non Stop Stalker Energy', enabled: true, energyBonus: 120, waterBonus: 110, staminaBonus: 55, healthBonus: 0, shockBonus: 22, warmthBonus: 0.05, alcoholLevel: 0, cleanseFluAmount: 0 },
        { classname: 'Vatra_Drink_Jameson', name: 'Jameson Irish Whiskey', enabled: true, energyBonus: 40, waterBonus: 40, staminaBonus: 8, healthBonus: 3, shockBonus: 20, warmthBonus: 0.45, alcoholLevel: 42, cleanseFluAmount: 40 },
        { classname: 'Vatra_Drink_Chivas', name: 'Chivas Regal Whiskey', enabled: true, energyBonus: 50, waterBonus: 45, staminaBonus: 10, healthBonus: 5, shockBonus: 25, warmthBonus: 0.45, alcoholLevel: 40, cleanseFluAmount: 50 },
        { classname: 'Vatra_Drink_DidoviySam', name: 'Didoviy Sam Moonshine', enabled: true, energyBonus: 35, waterBonus: 20, staminaBonus: 15, healthBonus: 4, shockBonus: 30, warmthBonus: 0.70, alcoholLevel: 62, cleanseFluAmount: 110 },
        { classname: 'Vatra_Drink_CraftCoffee', name: 'Vatra Roasted Coffee', enabled: true, energyBonus: 45, waterBonus: 150, staminaBonus: 35, healthBonus: 1, shockBonus: 12, warmthBonus: 0.35, alcoholLevel: 0, cleanseFluAmount: 0 },
      ],
    };
  }

  function mergeHsFarming(obj) {
    const def = hsFarmingDefaults();
    const src = obj || {};
    const crops = Array.isArray(src.crops) && src.crops.length ? src.crops : def.crops;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      globalGrowthTimeMult: Number(src.globalGrowthTimeMult ?? def.globalGrowthTimeMult),
      globalYieldMult: Number(src.globalYieldMult ?? def.globalYieldMult),
      globalSpoilTimeMult: Number(src.globalSpoilTimeMult ?? def.globalSpoilTimeMult),
      fertilizerYieldBonusMult: Number(src.fertilizerYieldBonusMult ?? def.fertilizerYieldBonusMult),
      seedReturnChancePct: Number(src.seedReturnChancePct ?? def.seedReturnChancePct),
      crops: crops.map(c => ({
        plantType: String((c && c.plantType) || ''),
        enabled: c && c.enabled !== undefined ? !!c.enabled : true,
        growthTimeSec: Number((c && c.growthTimeSec) ?? 1600),
        spoilTimeSec: Number((c && c.spoilTimeSec) ?? 14400),
        yieldMultiplier: Number((c && c.yieldMultiplier) ?? 1.0),
        bonusDropClass: String((c && c.bonusDropClass) || ''),
        bonusDropChancePct: Number((c && c.bonusDropChancePct) ?? 0),
      })),
    };
  }

  function mergeHsDrinks(obj) {
    const def = hsDrinksDefaults();
    const src = obj || {};
    const list = Array.isArray(src.drinks) && src.drinks.length ? src.drinks : def.drinks;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      drinks: list.map(d => ({
        classname: String((d && d.classname) || ''),
        name: String((d && d.name) || ''),
        enabled: d && d.enabled !== undefined ? !!d.enabled : true,
        energyBonus: Number((d && d.energyBonus) ?? 0),
        waterBonus: Number((d && d.waterBonus) ?? 0),
        staminaBonus: Number((d && d.staminaBonus) ?? 0),
        healthBonus: Number((d && d.healthBonus) ?? 0),
        shockBonus: Number((d && d.shockBonus) ?? 0),
        warmthBonus: Number((d && d.warmthBonus) ?? 0),
        alcoholLevel: Number((d && d.alcoholLevel) ?? 0),
        cleanseFluAmount: Number((d && d.cleanseFluAmount) ?? 0),
      })),
    };
  }

  function renderHsConfig(obj) {
    const d = Object.assign(hsConfigDefaults(), obj || {});
    return `
      <h3 style="margin:0 0 8px">${t('plg.hs.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="hsEn" ${d.enabled ? 'checked' : ''}><label for="hsEn">${t('plg.hs.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="hsFarm" ${d.enableFarmingOverrides ? 'checked' : ''}><label for="hsFarm">${t('plg.hs.enFarm')}</label></div>
        <div class="field check"><input type="checkbox" id="hsCook" ${d.enableCooking ? 'checked' : ''}><label for="hsCook">${t('plg.hs.enCook')}</label></div>
        <div class="field check"><input type="checkbox" id="hsBrew" ${d.enableBrewing ? 'checked' : ''}><label for="hsBrew">${t('plg.hs.enBrew')}</label></div>
        <div class="field check"><input type="checkbox" id="hsAlc" ${d.enableAlcoholEffects ? 'checked' : ''}><label for="hsAlc">${t('plg.hs.enAlc')}</label></div>
        <div class="field check"><input type="checkbox" id="hsSk" ${d.useSkillsIntegration ? 'checked' : ''}><label for="hsSk">${t('plg.hs.skills')}</label></div>
        <div class="field check"><input type="checkbox" id="hsNotif" ${d.showNotifications ? 'checked' : ''}><label for="hsNotif">${t('plg.hs.notif')}</label></div>
        <div class="field"><label for="hsDist">${t('plg.hs.dist')}</label><input type="number" step="0.5" min="1.5" max="15" id="hsDist" value="${Number(d.interactionDistanceMeters)}"></div>
        <div class="field"><label for="hsSpd">${t('plg.hs.speed')}</label><input type="number" step="0.1" min="0.1" max="10" id="hsSpd" value="${Number(d.craftSpeedMultiplier)}"></div>
        <div class="field"><label for="hsLife">${t('plg.hs.life')}</label><input type="number" step="3600" min="3600" max="31536000" id="hsLife" value="${Number(d.stationLifetimeSec)}"></div>
        <div class="field"><label for="hsFoodM">${t('plg.hs.foodMult')}</label><input type="number" step="0.1" min="0.1" max="5" id="hsFoodM" value="${Number(d.foodEffectMult)}"></div>
        <div class="field"><label for="hsDrkM">${t('plg.hs.drinkMult')}</label><input type="number" step="0.1" min="0.1" max="5" id="hsDrkM" value="${Number(d.drinkEffectMult)}"></div>
        <div class="field"><label for="hsAlcDec">${t('plg.hs.alcDecay')}</label><input type="number" step="1" min="1" max="100" id="hsAlcDec" value="${Number(d.alcoholDecayPerMin)}"></div>
      </div>`;
  }

  function wireHsConfig(root, obj, onChange) {
    const read = () => {
      const cur = Object.assign(hsConfigDefaults(), obj || {});
      cur.enabled = $('#hsEn').checked;
      cur.enableFarmingOverrides = $('#hsFarm').checked;
      cur.enableCooking = $('#hsCook').checked;
      cur.enableBrewing = $('#hsBrew').checked;
      cur.enableAlcoholEffects = $('#hsAlc').checked;
      cur.useSkillsIntegration = $('#hsSk').checked;
      cur.showNotifications = $('#hsNotif').checked;
      cur.interactionDistanceMeters = Math.min(15, Math.max(1.5, parseFloat($('#hsDist').value) || 4));
      cur.craftSpeedMultiplier = Math.min(10, Math.max(0.1, parseFloat($('#hsSpd').value) || 1));
      cur.stationLifetimeSec = Math.min(31536000, Math.max(3600, parseInt($('#hsLife').value, 10) || 3888000));
      cur.foodEffectMult = Math.min(5, Math.max(0.1, parseFloat($('#hsFoodM').value) || 1));
      cur.drinkEffectMult = Math.min(5, Math.max(0.1, parseFloat($('#hsDrkM').value) || 1));
      cur.alcoholDecayPerMin = Math.min(100, Math.max(1, parseFloat($('#hsAlcDec').value) || 15));
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderHsFarming(obj) {
    const d = mergeHsFarming(obj);
    const cards = d.crops.map((c, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-hfc-en="${i}" ${c.enabled ? 'checked' : ''}>
            <span class="mono">${esc(c.plantType || 'Plant')}</span>
          </label>
          <button type="button" class="btn sm danger" data-hfc-del="${i}">×</button>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.hs.f.plant')}</label><input type="text" class="mono" data-hfc-pt="${i}" value="${esc(c.plantType)}"></div>
          <div class="field"><label>${t('plg.hs.f.grow')}</label><input type="number" min="30" max="86400" step="30" data-hfc-gr="${i}" value="${Number(c.growthTimeSec)}"></div>
          <div class="field"><label>${t('plg.hs.f.spoil')}</label><input type="number" min="60" max="172800" step="60" data-hfc-sp="${i}" value="${Number(c.spoilTimeSec)}"></div>
          <div class="field"><label>${t('plg.hs.f.yield')}</label><input type="number" min="0.1" max="10" step="0.05" data-hfc-ym="${i}" value="${Number(c.yieldMultiplier)}"></div>
          <div class="field"><label>${t('plg.hs.f.bonusCls')}</label><input type="text" class="mono" list="plgClassList" data-hfc-bc="${i}" value="${esc(c.bonusDropClass)}"></div>
          <div class="field"><label>${t('plg.hs.f.bonusPct')}</label><input type="number" min="0" max="100" step="1" data-hfc-bp="${i}" value="${Number(c.bonusDropChancePct)}"></div>
        </div>
      </div>`).join('');

    return `
      <h3 style="margin:0 0 8px">${t('plg.hs.sec.farming')}</h3>
      <div class="form">
        <div class="field"><label>${t('plg.hs.f.gGrow')}</label><input type="number" step="0.05" min="0.05" max="10" id="hfGrowM" value="${Number(d.globalGrowthTimeMult)}"></div>
        <div class="field"><label>${t('plg.hs.f.gYield')}</label><input type="number" step="0.05" min="0.1" max="10" id="hfYieldM" value="${Number(d.globalYieldMult)}"></div>
        <div class="field"><label>${t('plg.hs.f.gSpoil')}</label><input type="number" step="0.1" min="0.1" max="20" id="hfSpoilM" value="${Number(d.globalSpoilTimeMult)}"></div>
        <div class="field"><label>${t('plg.hs.f.fert')}</label><input type="number" step="0.05" min="1" max="5" id="hfFertM" value="${Number(d.fertilizerYieldBonusMult)}"></div>
        <div class="field"><label>${t('plg.hs.f.seedPct')}</label><input type="number" step="1" min="0" max="100" id="hfSeedP" value="${Number(d.seedReturnChancePct)}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('plg.hs.f.crops')} (${d.crops.length})</h3>
        <button type="button" class="btn sm" id="hfAddCropBtn">${t('plg.hs.f.addCrop')}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">${cards}</div>`;
  }

  function wireHsFarming(root, obj, onChange) {
    let cur = mergeHsFarming(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderHsFarming(cur);
      wireHsFarming(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const read = () => {
      cur.globalGrowthTimeMult = Math.min(10, Math.max(0.05, parseFloat($('#hfGrowM').value) || 0.75));
      cur.globalYieldMult = Math.min(10, Math.max(0.1, parseFloat($('#hfYieldM').value) || 1.0));
      cur.globalSpoilTimeMult = Math.min(20, Math.max(0.1, parseFloat($('#hfSpoilM').value) || 1.5));
      cur.fertilizerYieldBonusMult = Math.min(5, Math.max(1, parseFloat($('#hfFertM').value) || 1.25));
      cur.seedReturnChancePct = Math.min(100, Math.max(0, parseFloat($('#hfSeedP').value) || 0));

      root.querySelectorAll('[data-hfc-en]').forEach(el => { const c = cur.crops[+el.dataset.hfcEn]; if (c) c.enabled = el.checked; });
      root.querySelectorAll('[data-hfc-pt]').forEach(el => { const c = cur.crops[+el.dataset.hfcPt]; if (c) c.plantType = el.value.trim(); });
      root.querySelectorAll('[data-hfc-gr]').forEach(el => { const c = cur.crops[+el.dataset.hfcGr]; if (c) c.growthTimeSec = Math.max(30, parseFloat(el.value) || 1600); });
      root.querySelectorAll('[data-hfc-sp]').forEach(el => { const c = cur.crops[+el.dataset.hfcSp]; if (c) c.spoilTimeSec = Math.max(60, parseFloat(el.value) || 14400); });
      root.querySelectorAll('[data-hfc-ym]').forEach(el => { const c = cur.crops[+el.dataset.hfcYm]; if (c) c.yieldMultiplier = Math.max(0.1, parseFloat(el.value) || 1); });
      root.querySelectorAll('[data-hfc-bc]').forEach(el => { const c = cur.crops[+el.dataset.hfcBc]; if (c) c.bonusDropClass = el.value.trim(); });
      root.querySelectorAll('[data-hfc-bp]').forEach(el => { const c = cur.crops[+el.dataset.hfcBp]; if (c) c.bonusDropChancePct = Math.min(100, Math.max(0, parseFloat(el.value) || 0)); });
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#hfAddCropBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.crops.push({ plantType: 'Plant_Custom', enabled: true, growthTimeSec: 1600, spoilTimeSec: 14400, yieldMultiplier: 1.0, bonusDropClass: '', bonusDropChancePct: 0 });
      rerender();
    };
    root.querySelectorAll('[data-hfc-del]').forEach(b => b.onclick = () => {
      cur.crops.splice(parseInt(b.dataset.hfcDel, 10), 1);
      rerender();
    });
  }

  function renderHsDrinks(obj) {
    const d = mergeHsDrinks(obj);
    const cards = d.drinks.map((dr, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-hsd-en="${i}" ${dr.enabled ? 'checked' : ''}>
            <span>${esc(dr.name || dr.classname || 'Drink')}</span>
          </label>
          <button type="button" class="btn sm danger" data-hsd-del="${i}">×</button>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.hs.d.cls')}</label><input type="text" class="mono" list="plgClassList" data-hsd-cls="${i}" value="${esc(dr.classname)}"></div>
          <div class="field"><label>${t('plg.hs.d.name')}</label><input type="text" data-hsd-nm="${i}" value="${esc(dr.name)}"></div>
          <div class="field"><label>${t('plg.hs.d.en')}</label><input type="number" step="5" data-hsd-e="${i}" value="${Number(dr.energyBonus)}"></div>
          <div class="field"><label>${t('plg.hs.d.wat')}</label><input type="number" step="5" data-hsd-w="${i}" value="${Number(dr.waterBonus)}"></div>
          <div class="field"><label>${t('plg.hs.d.stam')}</label><input type="number" step="1" min="0" max="100" data-hsd-st="${i}" value="${Number(dr.staminaBonus)}"></div>
          <div class="field"><label>${t('plg.hs.d.hp')}</label><input type="number" step="1" data-hsd-hp="${i}" value="${Number(dr.healthBonus)}"></div>
          <div class="field"><label>${t('plg.hs.d.shk')}</label><input type="number" step="1" data-hsd-sh="${i}" value="${Number(dr.shockBonus)}"></div>
          <div class="field"><label>${t('plg.hs.d.warm')}</label><input type="number" step="0.05" min="0" max="1" data-hsd-wm="${i}" value="${Number(dr.warmthBonus)}"></div>
          <div class="field"><label>${t('plg.hs.d.alc')}</label><input type="number" step="1" min="0" max="100" data-hsd-al="${i}" value="${Number(dr.alcoholLevel)}"></div>
          <div class="field"><label>${t('plg.hs.d.flu')}</label><input type="number" step="5" min="0" max="1000" data-hsd-fl="${i}" value="${Number(dr.cleanseFluAmount)}"></div>
        </div>
      </div>`).join('');

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.hs.sec.drinks')} (${d.drinks.length})</h3>
        <button type="button" class="btn sm" id="hsAddDrinkBtn">${t('plg.hs.d.add')}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px">${cards}</div>`;
  }

  function wireHsDrinks(root, obj, onChange) {
    let cur = mergeHsDrinks(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderHsDrinks(cur);
      wireHsDrinks(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const read = () => {
      root.querySelectorAll('[data-hsd-en]').forEach(el => { const d = cur.drinks[+el.dataset.hsdEn]; if (d) d.enabled = el.checked; });
      root.querySelectorAll('[data-hsd-cls]').forEach(el => { const d = cur.drinks[+el.dataset.hsdCls]; if (d) d.classname = el.value.trim(); });
      root.querySelectorAll('[data-hsd-nm]').forEach(el => { const d = cur.drinks[+el.dataset.hsdNm]; if (d) d.name = el.value; });
      root.querySelectorAll('[data-hsd-e]').forEach(el => { const d = cur.drinks[+el.dataset.hsdE]; if (d) d.energyBonus = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-hsd-w]').forEach(el => { const d = cur.drinks[+el.dataset.hsdW]; if (d) d.waterBonus = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-hsd-st]').forEach(el => { const d = cur.drinks[+el.dataset.hsdSt]; if (d) d.staminaBonus = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-hsd-hp]').forEach(el => { const d = cur.drinks[+el.dataset.hsdHp]; if (d) d.healthBonus = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-hsd-sh]').forEach(el => { const d = cur.drinks[+el.dataset.hsdSh]; if (d) d.shockBonus = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-hsd-wm]').forEach(el => { const d = cur.drinks[+el.dataset.hsdWm]; if (d) d.warmthBonus = Math.min(1, Math.max(0, parseFloat(el.value) || 0)); });
      root.querySelectorAll('[data-hsd-al]').forEach(el => { const d = cur.drinks[+el.dataset.hsdAl]; if (d) d.alcoholLevel = Math.min(100, Math.max(0, parseFloat(el.value) || 0)); });
      root.querySelectorAll('[data-hsd-fl]').forEach(el => { const d = cur.drinks[+el.dataset.hsdFl]; if (d) d.cleanseFluAmount = Math.max(0, parseInt(el.value, 10) || 0); });
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#hsAddDrinkBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.drinks.push({ classname: 'Vatra_Drink_Custom', name: 'New Drink', enabled: true, energyBonus: 40, waterBonus: 120, staminaBonus: 10, healthBonus: 0, shockBonus: 10, warmthBonus: 0.1, alcoholLevel: 0, cleanseFluAmount: 0 });
      rerender();
    };
    root.querySelectorAll('[data-hsd-del]').forEach(b => b.onclick = () => {
      cur.drinks.splice(parseInt(b.dataset.hsdDel, 10), 1);
      rerender();
    });
  }

  window.VATRA_PLUGINS.Homestead = {
    titleKey: 'plg.hs.title',
    files: ['config.json', 'farming.json', 'recipes.json', 'drinks.json'],
    defaults(file) {
      if (file === 'farming.json') return hsFarmingDefaults();
      if (file === 'recipes.json') return { schemaVersion: 1, recipes: [] };
      if (file === 'drinks.json') return hsDrinksDefaults();
      return hsConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'farming.json') return renderHsFarming(obj);
      if (file === 'recipes.json') return renderCraftingRecipes(obj, HS_STATIONS, HS_UI, 'plg.hs.st.');
      if (file === 'drinks.json') return renderHsDrinks(obj);
      return renderHsConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'farming.json') return wireHsFarming(root, obj, onChange);
      if (file === 'recipes.json') return wireCraftingRecipes(root, obj, onChange, HS_STATIONS, HS_UI, 'plg.hs.st.');
      if (file === 'drinks.json') return wireHsDrinks(root, obj, onChange);
      return wireHsConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra_Economy (Traders, Catalog, Mail, Auction, P2P, Garage) ---------------- */
  const ECO_UI = { trIdx: 0, catIdx: 0 };

  function ecoConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      showNotifications: true,
      useSkillsIntegration: true,
      enableStaticTraders: true,
      enableWanderingTraders: true,
      enableSundayMarket: true,
      enableP2P: true,
      enableAuction: true,
      enableMail: true,
      enableGarage: true,
      interactionDistanceMeters: 4.5,
      p2pMaxDistanceMeters: 8.0,
      allowRemoteMail: true,
      allowRemoteAuction: true,
      allowRemoteP2P: true,
      sellConditionPenalty: true,
      p2pTaxPct: 0.0,
      p2pRequestTimeoutSec: 30,
      mailTransferFeePct: 2.0,
      mailExpirationDays: 14,
      maxInboxMessages: 50,
      maxAttachmentsPerMail: 4,
      currencyNoteValue: 1,
      currencyPackValue: 1000,
    };
  }

  function ecoTradersDefaults() {
    return {
      schemaVersion: 1,
      traders: [
        { id: 'trader_general_stary', name: 'Stary Sobor General Trader', type: 'static', enabled: true, position: '6052.0 301.0 7735.0', orientation: '0 0 0', spawnObject: true, buyPriceMult: 1.0, sellPriceMult: 1.0, catalogIds: ['food_agro', 'medical', 'tools_gear', 'currency'], waypoints: [], moveIntervalMin: 45, announceMove: true, activeDayOfWeek: 0, openHourUtc: 0, closeHourUtc: 24, discountPct: 20.0, forceOpen: false, markerLabel: 'Stary Sobor General Trader' },
        { id: 'trader_industrial_berezino', name: 'Berezino Industrial Trader', type: 'static', enabled: true, position: '12895.0 6.0 10095.0', orientation: '90 0 0', spawnObject: true, buyPriceMult: 1.0, sellPriceMult: 1.0, catalogIds: ['resources_craft', 'tools_gear', 'ammo_arms', 'currency'], waypoints: [], moveIntervalMin: 45, announceMove: true, activeDayOfWeek: 0, openHourUtc: 0, closeHourUtc: 24, discountPct: 20.0, forceOpen: false, markerLabel: 'Berezino Industrial Trader' },
        { id: 'trader_nomad', name: 'Nomad Caravan Merchant', type: 'wandering', enabled: true, position: '4530.0 339.0 10240.0', orientation: '0 0 0', spawnObject: true, buyPriceMult: 0.95, sellPriceMult: 1.05, catalogIds: ['medical', 'resources_craft', 'ammo_arms'], waypoints: ['4530.0 339.0 10240.0', '6560.0 303.0 6035.0', '9640.0 212.0 8850.0', '11950.0 54.0 9120.0'], moveIntervalMin: 45, announceMove: true, activeDayOfWeek: 0, openHourUtc: 0, closeHourUtc: 24, discountPct: 20.0, forceOpen: false, markerLabel: 'Nomad Caravan Merchant' },
        { id: 'trader_sunday_altar', name: 'Sunday Bazaar (Altar)', type: 'sunday', enabled: true, position: '8155.0 473.0 9085.0', orientation: '0 0 0', spawnObject: true, buyPriceMult: 0.8, sellPriceMult: 1.15, catalogIds: ['food_agro', 'medical', 'resources_craft', 'tools_gear', 'ammo_arms', 'currency'], waypoints: [], moveIntervalMin: 45, announceMove: true, activeDayOfWeek: 0, openHourUtc: 0, closeHourUtc: 24, discountPct: 20.0, forceOpen: false, markerLabel: 'Sunday Bazaar (Altar)' },
      ],
    };
  }

  function ecoCatalogDefaults() {
    return {
      schemaVersion: 1,
      categories: [
        {
          id: 'food_agro',
          name: 'Food & Farming',
          items: [
            { classname: 'TacticalBaconCan', displayName: 'Tactical Bacon', buyPrice: 140, sellPrice: 55, quantity: 1, minSkillId: '', minSkillLevel: 0, stockLimit: 0 },
            { classname: 'Canteen', displayName: 'Canteen', buyPrice: 120, sellPrice: 45, quantity: 1, minSkillId: '', minSkillLevel: 0, stockLimit: 0 },
          ],
        },
        {
          id: 'currency',
          name: 'Currency Exchange',
          items: [
            { classname: 'Vatra_Currency_Note', displayName: 'Vatra Note', buyPrice: 1, sellPrice: 1, quantity: 1, minSkillId: '', minSkillLevel: 0, stockLimit: 0 },
            { classname: 'Vatra_Currency_Pack', displayName: 'Vatra Currency Pack (1000)', buyPrice: 1000, sellPrice: 1000, quantity: 1, minSkillId: '', minSkillLevel: 0, stockLimit: 0 },
          ],
        },
      ],
    };
  }

  function ecoAuctionDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      listingFeePct: 3.0,
      saleTaxPct: 5.0,
      minBidStepPct: 5.0,
      maxListingsPerPlayer: 10,
      defaultDurationHours: 24,
      maxDurationHours: 72,
      minPrice: 10,
      maxPrice: 10000000,
      blacklist: [],
    };
  }

  function ecoGarageDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      maxVehiclesPerPlayer: 3,
      storeFee: 0,
      retrieveFee: 100,
      searchRadiusMeters: 18.0,
      spawnClearRadiusMeters: 4.5,
      saveAttachments: true,
      saveCargo: true,
      saveFluids: true,
      allowPlayerGarageKit: false,
      terminals: [
        { id: 'garage_stary', name: 'Stary Sobor Garage', position: '6042.0 301.0 7742.0', orientation: '0 0 0', spawnPosition: '6034.0 301.0 7742.0', spawnOrientation: '0 0 0', spawnObject: true },
        { id: 'garage_berezino', name: 'Berezino Garage', position: '12904.0 6.0 10104.0', orientation: '90 0 0', spawnPosition: '12912.0 6.0 10104.0', spawnOrientation: '90 0 0', spawnObject: true },
      ],
      blacklistVehicles: [],
    };
  }

  function mergeEcoTraders(obj) {
    const def = ecoTradersDefaults();
    const src = obj || {};
    const list = Array.isArray(src.traders) ? src.traders : def.traders;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      traders: list.map(tr => ({
        id: String((tr && tr.id) || ''),
        name: String((tr && tr.name) || ''),
        type: String((tr && tr.type) || 'static'),
        enabled: tr && tr.enabled !== undefined ? !!tr.enabled : true,
        position: String((tr && tr.position) || '0 0 0'),
        orientation: String((tr && tr.orientation) || '0 0 0'),
        spawnObject: tr && tr.spawnObject !== undefined ? !!tr.spawnObject : true,
        buyPriceMult: Number((tr && tr.buyPriceMult) ?? 1.0),
        sellPriceMult: Number((tr && tr.sellPriceMult) ?? 1.0),
        catalogIds: Array.isArray(tr && tr.catalogIds) ? tr.catalogIds.map(String) : [],
        waypoints: Array.isArray(tr && tr.waypoints) ? tr.waypoints.map(String) : [],
        moveIntervalMin: Number((tr && tr.moveIntervalMin) ?? 45),
        announceMove: tr && tr.announceMove !== undefined ? !!tr.announceMove : true,
        activeDayOfWeek: Number((tr && tr.activeDayOfWeek) ?? 0),
        openHourUtc: Number((tr && tr.openHourUtc) ?? 0),
        closeHourUtc: Number((tr && tr.closeHourUtc) ?? 24),
        discountPct: Number((tr && tr.discountPct) ?? 20.0),
        forceOpen: !!(tr && tr.forceOpen),
        markerLabel: String((tr && tr.markerLabel) || ''),
      })),
    };
  }

  function mergeEcoCatalog(obj) {
    const def = ecoCatalogDefaults();
    const src = obj || {};
    const cats = Array.isArray(src.categories) ? src.categories : def.categories;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      categories: cats.map(c => ({
        id: String((c && c.id) || ''),
        name: String((c && c.name) || ''),
        items: Array.isArray(c && c.items) ? c.items.map(it => ({
          classname: String((it && it.classname) || ''),
          displayName: String((it && it.displayName) || ''),
          buyPrice: Number((it && it.buyPrice) ?? 0),
          sellPrice: Number((it && it.sellPrice) ?? 0),
          quantity: Number((it && it.quantity) ?? 1),
          minSkillId: String((it && it.minSkillId) || ''),
          minSkillLevel: Number((it && it.minSkillLevel) ?? 0),
          stockLimit: Number((it && it.stockLimit) ?? 0),
        })) : [],
      })),
    };
  }

  function mergeEcoGarage(obj) {
    const def = ecoGarageDefaults();
    const src = obj || {};
    const terms = Array.isArray(src.terminals) ? src.terminals : def.terminals;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      enabled: src.enabled !== undefined ? !!src.enabled : true,
      maxVehiclesPerPlayer: Number(src.maxVehiclesPerPlayer ?? 3),
      storeFee: Number(src.storeFee ?? 0),
      retrieveFee: Number(src.retrieveFee ?? 100),
      searchRadiusMeters: Number(src.searchRadiusMeters ?? 18.0),
      spawnClearRadiusMeters: Number(src.spawnClearRadiusMeters ?? 4.5),
      saveAttachments: src.saveAttachments !== undefined ? !!src.saveAttachments : true,
      saveCargo: src.saveCargo !== undefined ? !!src.saveCargo : true,
      saveFluids: src.saveFluids !== undefined ? !!src.saveFluids : true,
      allowPlayerGarageKit: !!src.allowPlayerGarageKit,
      terminals: terms.map(tm => ({
        id: String((tm && tm.id) || ''),
        name: String((tm && tm.name) || ''),
        position: String((tm && tm.position) || '0 0 0'),
        orientation: String((tm && tm.orientation) || '0 0 0'),
        spawnPosition: String((tm && tm.spawnPosition) || '0 0 0'),
        spawnOrientation: String((tm && tm.spawnOrientation) || '0 0 0'),
        spawnObject: tm && tm.spawnObject !== undefined ? !!tm.spawnObject : true,
      })),
      blacklistVehicles: Array.isArray(src.blacklistVehicles) ? src.blacklistVehicles.map(String) : [],
    };
  }

  function renderEcoConfig(obj) {
    const d = Object.assign(ecoConfigDefaults(), obj || {});
    return `
      <h3 style="margin:0 0 8px">${t('plg.eco.sec.modules')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="ecEn" ${d.enabled ? 'checked' : ''}><label for="ecEn">${t('plg.eco.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="ecSt" ${d.enableStaticTraders ? 'checked' : ''}><label for="ecSt">${t('plg.eco.enStatic')}</label></div>
        <div class="field check"><input type="checkbox" id="ecWnd" ${d.enableWanderingTraders ? 'checked' : ''}><label for="ecWnd">${t('plg.eco.enWandering')}</label></div>
        <div class="field check"><input type="checkbox" id="ecSun" ${d.enableSundayMarket ? 'checked' : ''}><label for="ecSun">${t('plg.eco.enSunday')}</label></div>
        <div class="field check"><input type="checkbox" id="ecP2P" ${d.enableP2P ? 'checked' : ''}><label for="ecP2P">${t('plg.eco.enP2P')}</label></div>
        <div class="field check"><input type="checkbox" id="ecAuc" ${d.enableAuction ? 'checked' : ''}><label for="ecAuc">${t('plg.eco.enAuction')}</label></div>
        <div class="field check"><input type="checkbox" id="ecMail" ${d.enableMail ? 'checked' : ''}><label for="ecMail">${t('plg.eco.enMail')}</label></div>
        <div class="field check"><input type="checkbox" id="ecGar" ${d.enableGarage ? 'checked' : ''}><label for="ecGar">${t('plg.eco.enGarage')}</label></div>
        <div class="field check"><input type="checkbox" id="ecNotif" ${d.showNotifications ? 'checked' : ''}><label for="ecNotif">${t('plg.eco.notif')}</label></div>
        <div class="field check"><input type="checkbox" id="ecSk" ${d.useSkillsIntegration ? 'checked' : ''}><label for="ecSk">${t('plg.eco.skills')}</label></div>
      </div>
      <h3 style="margin:14px 0 8px">${t('plg.eco.sec.rules')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="ecRemMail" ${d.allowRemoteMail ? 'checked' : ''}><label for="ecRemMail">${t('plg.eco.remMail')}</label></div>
        <div class="field check"><input type="checkbox" id="ecRemAuc" ${d.allowRemoteAuction ? 'checked' : ''}><label for="ecRemAuc">${t('plg.eco.remAuc')}</label></div>
        <div class="field check"><input type="checkbox" id="ecRemP2P" ${d.allowRemoteP2P ? 'checked' : ''}><label for="ecRemP2P">${t('plg.eco.remP2P')}</label></div>
        <div class="field check"><input type="checkbox" id="ecCond" ${d.sellConditionPenalty ? 'checked' : ''}><label for="ecCond">${t('plg.eco.condPen')}</label></div>
        <div class="field"><label>${t('plg.eco.dist')}</label><input type="number" step="0.5" min="1.5" max="15" id="ecDist" value="${Number(d.interactionDistanceMeters)}"></div>
        <div class="field"><label>${t('plg.eco.p2pDist')}</label><input type="number" step="0.5" min="2" max="25" id="ecP2PDist" value="${Number(d.p2pMaxDistanceMeters)}"></div>
        <div class="field"><label>${t('plg.eco.p2pTax')}</label><input type="number" step="0.5" min="0" max="50" id="ecP2PTax" value="${Number(d.p2pTaxPct)}"></div>
        <div class="field"><label>${t('plg.eco.p2pTo')}</label><input type="number" min="10" max="120" id="ecP2PTo" value="${Number(d.p2pRequestTimeoutSec)}"></div>
        <div class="field"><label>${t('plg.eco.mailFee')}</label><input type="number" step="0.5" min="0" max="50" id="ecMailFee" value="${Number(d.mailTransferFeePct)}"></div>
        <div class="field"><label>${t('plg.eco.mailDays')}</label><input type="number" min="1" max="90" id="ecMailDays" value="${Number(d.mailExpirationDays)}"></div>
        <div class="field"><label>${t('plg.eco.mailMax')}</label><input type="number" min="10" max="200" id="ecMailMax" value="${Number(d.maxInboxMessages)}"></div>
        <div class="field"><label>${t('plg.eco.mailAtt')}</label><input type="number" min="1" max="10" id="ecMailAtt" value="${Number(d.maxAttachmentsPerMail)}"></div>
        <div class="field"><label>${t('plg.eco.noteVal')}</label><input type="number" min="1" max="10000" id="ecNoteVal" value="${Number(d.currencyNoteValue)}"></div>
        <div class="field"><label>${t('plg.eco.packVal')}</label><input type="number" min="10" max="1000000" id="ecPackVal" value="${Number(d.currencyPackValue)}"></div>
      </div>`;
  }

  function wireEcoConfig(root, obj, onChange) {
    const read = () => {
      const cur = Object.assign(ecoConfigDefaults(), obj || {});
      cur.enabled = $('#ecEn').checked;
      cur.enableStaticTraders = $('#ecSt').checked;
      cur.enableWanderingTraders = $('#ecWnd').checked;
      cur.enableSundayMarket = $('#ecSun').checked;
      cur.enableP2P = $('#ecP2P').checked;
      cur.enableAuction = $('#ecAuc').checked;
      cur.enableMail = $('#ecMail').checked;
      cur.enableGarage = $('#ecGar').checked;
      cur.showNotifications = $('#ecNotif').checked;
      cur.useSkillsIntegration = $('#ecSk').checked;
      cur.allowRemoteMail = $('#ecRemMail').checked;
      cur.allowRemoteAuction = $('#ecRemAuc').checked;
      cur.allowRemoteP2P = $('#ecRemP2P').checked;
      cur.sellConditionPenalty = $('#ecCond').checked;
      cur.interactionDistanceMeters = Math.min(15, Math.max(1.5, parseFloat($('#ecDist').value) || 4.5));
      cur.p2pMaxDistanceMeters = Math.min(25, Math.max(2, parseFloat($('#ecP2PDist').value) || 8));
      cur.p2pTaxPct = Math.min(50, Math.max(0, parseFloat($('#ecP2PTax').value) || 0));
      cur.p2pRequestTimeoutSec = Math.min(120, Math.max(10, parseInt($('#ecP2PTo').value, 10) || 30));
      cur.mailTransferFeePct = Math.min(50, Math.max(0, parseFloat($('#ecMailFee').value) || 0));
      cur.mailExpirationDays = Math.min(90, Math.max(1, parseInt($('#ecMailDays').value, 10) || 14));
      cur.maxInboxMessages = Math.min(200, Math.max(10, parseInt($('#ecMailMax').value, 10) || 50));
      cur.maxAttachmentsPerMail = Math.min(10, Math.max(1, parseInt($('#ecMailAtt').value, 10) || 4));
      cur.currencyNoteValue = Math.max(1, parseInt($('#ecNoteVal').value, 10) || 1);
      cur.currencyPackValue = Math.max(10, parseInt($('#ecPackVal').value, 10) || 1000);
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderEcoTraders(obj) {
    const d = mergeEcoTraders(obj);
    const list = d.traders;
    if (ECO_UI.trIdx >= list.length) ECO_UI.trIdx = Math.max(0, list.length - 1);
    const tr = list[ECO_UI.trIdx] || null;
    const days = [0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${tr && Number(tr.activeDayOfWeek) === n ? 'selected' : ''}>${t('plg.eco.day.' + n)}</option>`).join('');

    const cards = list.length ? list.map((item, i) => `
      <button type="button" class="plg-craft-item ${i === ECO_UI.trIdx ? 'on' : ''}" data-ectr-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.name || item.id)}</b>
          <span class="tag">${esc(item.type)}</span>
        </div>
        <div class="dim mono" style="font-size:11px">${esc(item.position)} · ${item.enabled ? 'ON' : 'OFF'}</div>
      </button>`).join('') : `<div class="empty">${t('plg.eco.tr.none')}</div>`;

    const det = tr ? `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px">
        <b class="mono">${esc(tr.id || 'trader')}</b>
        <div class="row" style="gap:6px">
          <button type="button" class="btn sm" id="ecTrDup">${t('plg.craft.dup')}</button>
          <button type="button" class="btn sm danger" id="ecTrDel">${t('plg.craft.del')}</button>
        </div>
      </div>
      <div class="form">
        <div class="field check"><input type="checkbox" id="ecTrEn" ${tr.enabled ? 'checked' : ''}><label for="ecTrEn">${t('plg.eco.tr.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="ecTrSp" ${tr.spawnObject ? 'checked' : ''}><label for="ecTrSp">${t('plg.eco.tr.spawn')}</label></div>
        <div class="field"><label>${t('plg.eco.tr.id')}</label><input type="text" class="mono" id="ecTrId" value="${esc(tr.id)}"></div>
        <div class="field"><label>${t('plg.eco.tr.name')}</label><input type="text" id="ecTrName" value="${esc(tr.name)}"></div>
        <div class="field"><label>${t('plg.eco.tr.type')}</label><select id="ecTrType">
          <option value="static" ${tr.type === 'static' ? 'selected' : ''}>static</option>
          <option value="wandering" ${tr.type === 'wandering' ? 'selected' : ''}>wandering</option>
          <option value="sunday" ${tr.type === 'sunday' ? 'selected' : ''}>sunday</option>
        </select></div>
        <div class="field"><label>${t('plg.eco.tr.pos')}</label><input type="text" class="mono" id="ecTrPos" value="${esc(tr.position)}"></div>
        <div class="field"><label>${t('plg.eco.tr.ori')}</label><input type="text" class="mono" id="ecTrOri" value="${esc(tr.orientation)}"></div>
        <div class="field"><label>${t('plg.eco.tr.buyM')}</label><input type="number" step="0.05" min="0.1" max="10" id="ecTrBM" value="${Number(tr.buyPriceMult)}"></div>
        <div class="field"><label>${t('plg.eco.tr.sellM')}</label><input type="number" step="0.05" min="0.05" max="10" id="ecTrSM" value="${Number(tr.sellPriceMult)}"></div>
        <div class="field full"><label>${t('plg.eco.tr.cats')}</label><input type="text" class="mono" id="ecTrCats" value="${esc((tr.catalogIds || []).join(', '))}"></div>
        <div class="field full"><label>${t('plg.eco.tr.way')}</label><textarea rows="3" class="mono" id="ecTrWay">${esc((tr.waypoints || []).join('\n'))}</textarea></div>
        <div class="field"><label>${t('plg.eco.tr.moveMin')}</label><input type="number" min="5" max="1440" id="ecTrMv" value="${Number(tr.moveIntervalMin)}"></div>
        <div class="field check"><input type="checkbox" id="ecTrAnn" ${tr.announceMove ? 'checked' : ''}><label for="ecTrAnn">${t('plg.eco.tr.ann')}</label></div>
        <div class="field"><label>${t('plg.eco.tr.day')}</label><select id="ecTrDay">${days}</select></div>
        <div class="field"><label>${t('plg.eco.tr.openHr')}</label><input type="number" min="0" max="23" id="ecTrOH" value="${Number(tr.openHourUtc)}"></div>
        <div class="field"><label>${t('plg.eco.tr.closeHr')}</label><input type="number" min="1" max="24" id="ecTrCH" value="${Number(tr.closeHourUtc)}"></div>
        <div class="field"><label>${t('plg.eco.tr.disc')}</label><input type="number" step="1" min="0" max="90" id="ecTrDisc" value="${Number(tr.discountPct)}"></div>
        <div class="field check"><input type="checkbox" id="ecTrForce" ${tr.forceOpen ? 'checked' : ''}><label for="ecTrForce">${t('plg.eco.tr.force')}</label></div>
      </div>` : `<div class="empty">—</div>`;

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.eco.sec.traders')} (${list.length})</h3>
        <button type="button" class="btn sm filled" id="ecAddTraderBtn">${t('plg.eco.tr.add')}</button>
      </div>
      <div class="plg-craft-grid">
        <div class="plg-craft-list">${cards}</div>
        <div class="plg-craft-det">${det}</div>
      </div>`;
  }

  function wireEcoTraders(root, obj, onChange) {
    let cur = mergeEcoTraders(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderEcoTraders(cur);
      wireEcoTraders(root, cur, onChange);
    };

    const addBtn = $('#ecAddTraderBtn');
    if (addBtn) addBtn.onclick = () => {
      const n = cur.traders.length + 1;
      cur.traders.push({ id: 'trader_' + n, name: 'Trader ' + n, type: 'static', enabled: true, position: '6000.0 300.0 7700.0', orientation: '0 0 0', spawnObject: true, buyPriceMult: 1.0, sellPriceMult: 1.0, catalogIds: ['food_agro', 'medical'], waypoints: [], moveIntervalMin: 45, announceMove: true, activeDayOfWeek: 0, openHourUtc: 0, closeHourUtc: 24, discountPct: 20, forceOpen: false, markerLabel: 'Trader ' + n });
      ECO_UI.trIdx = cur.traders.length - 1;
      rerender();
    };

    root.querySelectorAll('[data-ectr-pick]').forEach(b => b.onclick = () => {
      ECO_UI.trIdx = parseInt(b.dataset.ectrPick, 10) || 0;
      rerender();
    });

    const tr = cur.traders[ECO_UI.trIdx];
    if (!tr) return;

    const read = () => {
      tr.enabled = $('#ecTrEn').checked;
      tr.spawnObject = $('#ecTrSp').checked;
      tr.id = ($('#ecTrId').value || '').trim();
      tr.name = $('#ecTrName').value || '';
      tr.markerLabel = tr.name;
      tr.type = $('#ecTrType').value || 'static';
      tr.position = ($('#ecTrPos').value || '0 0 0').trim();
      tr.orientation = ($('#ecTrOri').value || '0 0 0').trim();
      tr.buyPriceMult = Math.max(0.1, parseFloat($('#ecTrBM').value) || 1);
      tr.sellPriceMult = Math.max(0.05, parseFloat($('#ecTrSM').value) || 1);
      tr.catalogIds = String($('#ecTrCats').value || '').split(',').map(s => s.trim()).filter(Boolean);
      tr.waypoints = String($('#ecTrWay').value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      tr.moveIntervalMin = Math.max(5, parseInt($('#ecTrMv').value, 10) || 45);
      tr.announceMove = $('#ecTrAnn').checked;
      tr.activeDayOfWeek = parseInt($('#ecTrDay').value, 10) || 0;
      tr.openHourUtc = Math.min(23, Math.max(0, parseInt($('#ecTrOH').value, 10) || 0));
      tr.closeHourUtc = Math.min(24, Math.max(1, parseInt($('#ecTrCH').value, 10) || 24));
      tr.discountPct = Math.min(90, Math.max(0, parseFloat($('#ecTrDisc').value) || 0));
      tr.forceOpen = $('#ecTrForce').checked;
      onChange(cur);
    };
    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select, .plg-craft-det textarea').forEach(el => {
      el.onchange = read; el.oninput = read;
    });

    const dup = $('#ecTrDup');
    if (dup) dup.onclick = () => {
      const cpy = JSON.parse(JSON.stringify(tr));
      cpy.id += '_copy'; cpy.name += ' (Copy)';
      cur.traders.splice(ECO_UI.trIdx + 1, 0, cpy);
      ECO_UI.trIdx += 1;
      rerender();
    };
    const del = $('#ecTrDel');
    if (del) del.onclick = () => {
      cur.traders.splice(ECO_UI.trIdx, 1);
      ECO_UI.trIdx = Math.max(0, ECO_UI.trIdx - 1);
      rerender();
    };
  }

  function renderEcoCatalog(obj) {
    const d = mergeEcoCatalog(obj);
    const cats = d.categories;
    if (ECO_UI.catIdx >= cats.length) ECO_UI.catIdx = Math.max(0, cats.length - 1);
    const cat = cats[ECO_UI.catIdx] || null;

    const catBtns = cats.length ? cats.map((c, i) => `
      <button type="button" class="plg-craft-item ${i === ECO_UI.catIdx ? 'on' : ''}" data-ecc-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b style="font-size:13px">${esc(c.name || c.id)}</b>
          <span class="tag">${(c.items || []).length}</span>
        </div>
        <div class="dim mono" style="font-size:11px">${esc(c.id)}</div>
      </button>`).join('') : `<div class="empty">—</div>`;

    const itemRows = cat ? (cat.items || []).map((it, idx) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:8px;padding:8px;margin-bottom:8px;background:var(--card2,rgba(255,255,255,.02))">
        <div class="row" style="gap:6px;margin-bottom:6px;align-items:center">
          <input type="text" class="mono" list="plgClassList" data-eci-cls="${idx}" value="${esc(it.classname)}" placeholder="Classname" style="flex:1">
          <input type="text" data-eci-dn="${idx}" value="${esc(it.displayName)}" placeholder="${esc(t('plg.eco.cat.dn'))}" style="flex:1">
          <button type="button" class="btn sm danger" data-eci-del="${idx}">×</button>
        </div>
        <div class="form" style="gap:6px">
          <div class="field"><label>${t('plg.eco.cat.buy')}</label><input type="number" min="0" data-eci-buy="${idx}" value="${Number(it.buyPrice)}"></div>
          <div class="field"><label>${t('plg.eco.cat.sell')}</label><input type="number" min="0" data-eci-sell="${idx}" value="${Number(it.sellPrice)}"></div>
          <div class="field"><label>${t('plg.eco.cat.qty')}</label><input type="number" min="1" max="1000" data-eci-qty="${idx}" value="${Number(it.quantity)}"></div>
          <div class="field"><label>${t('plg.eco.cat.stock')}</label><input type="number" min="0" data-eci-stk="${idx}" value="${Number(it.stockLimit)}"></div>
          <div class="field"><label>${t('plg.craft.r.minSkill')}</label><select data-eci-sk="${idx}">${skillSelectOptions(it.minSkillId)}</select></div>
          <div class="field"><label>${t('plg.craft.r.minLv')}</label><input type="number" min="0" max="100" data-eci-lv="${idx}" value="${Number(it.minSkillLevel)}"></div>
        </div>
      </div>`).join('') : '';

    const det = cat ? `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px">
        <b class="mono">${esc(cat.id)}</b>
        <button type="button" class="btn sm danger" id="ecDelCatBtn">${t('plg.craft.del')}</button>
      </div>
      <div class="form" style="margin-bottom:10px">
        <div class="field"><label>${t('plg.eco.cat.id')}</label><input type="text" class="mono" id="ecCatId" value="${esc(cat.id)}"></div>
        <div class="field"><label>${t('plg.eco.cat.name')}</label><input type="text" id="ecCatName" value="${esc(cat.name)}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
        <b style="font-size:13px">${t('plg.eco.cat.items')} (${(cat.items || []).length})</b>
        <button type="button" class="btn sm filled" id="ecAddItemBtn">${t('plg.eco.cat.addItem')}</button>
      </div>
      ${itemRows || `<div class="dim" style="font-size:12px">—</div>`}` : `<div class="empty">—</div>`;

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.eco.sec.catalog')} (${cats.length})</h3>
        <button type="button" class="btn sm filled" id="ecAddCatBtn">${t('plg.eco.cat.addCat')}</button>
      </div>
      <div class="plg-craft-grid">
        <div class="plg-craft-list">${catBtns}</div>
        <div class="plg-craft-det">${det}</div>
      </div>`;
  }

  function wireEcoCatalog(root, obj, onChange) {
    let cur = mergeEcoCatalog(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderEcoCatalog(cur);
      wireEcoCatalog(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const addCat = $('#ecAddCatBtn');
    if (addCat) addCat.onclick = () => {
      const n = cur.categories.length + 1;
      cur.categories.push({ id: 'cat_' + n, name: 'Category ' + n, items: [] });
      ECO_UI.catIdx = cur.categories.length - 1;
      rerender();
    };
    root.querySelectorAll('[data-ecc-pick]').forEach(b => b.onclick = () => {
      ECO_UI.catIdx = parseInt(b.dataset.eccPick, 10) || 0;
      rerender();
    });

    const cat = cur.categories[ECO_UI.catIdx];
    if (!cat) return;

    const read = () => {
      cat.id = ($('#ecCatId').value || '').trim();
      cat.name = $('#ecCatName').value || '';
      root.querySelectorAll('[data-eci-cls]').forEach(el => { const it = cat.items[+el.dataset.eciCls]; if (it) it.classname = el.value.trim(); });
      root.querySelectorAll('[data-eci-dn]').forEach(el => { const it = cat.items[+el.dataset.eciDn]; if (it) it.displayName = el.value; });
      root.querySelectorAll('[data-eci-buy]').forEach(el => { const it = cat.items[+el.dataset.eciBuy]; if (it) it.buyPrice = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-eci-sell]').forEach(el => { const it = cat.items[+el.dataset.eciSell]; if (it) it.sellPrice = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-eci-qty]').forEach(el => { const it = cat.items[+el.dataset.eciQty]; if (it) it.quantity = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-eci-stk]').forEach(el => { const it = cat.items[+el.dataset.eciStk]; if (it) it.stockLimit = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-eci-sk]').forEach(el => { const it = cat.items[+el.dataset.eciSk]; if (it) it.minSkillId = el.value || ''; });
      root.querySelectorAll('[data-eci-lv]').forEach(el => { const it = cat.items[+el.dataset.eciLv]; if (it) it.minSkillLevel = Math.max(0, parseInt(el.value, 10) || 0); });
      onChange(cur);
    };
    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select').forEach(el => {
      el.onchange = read; el.oninput = read;
    });

    const delCat = $('#ecDelCatBtn');
    if (delCat) delCat.onclick = () => {
      cur.categories.splice(ECO_UI.catIdx, 1);
      ECO_UI.catIdx = Math.max(0, ECO_UI.catIdx - 1);
      rerender();
    };
    const addIt = $('#ecAddItemBtn');
    if (addIt) addIt.onclick = () => {
      cat.items.push({ classname: 'BandageDressing', displayName: '', buyPrice: 100, sellPrice: 40, quantity: 1, minSkillId: '', minSkillLevel: 0, stockLimit: 0 });
      rerender();
    };
    root.querySelectorAll('[data-eci-del]').forEach(b => b.onclick = () => {
      cat.items.splice(parseInt(b.dataset.eciDel, 10), 1);
      rerender();
    });
  }

  function renderEcoAuction(obj) {
    const d = Object.assign(ecoAuctionDefaults(), obj || {});
    return `
      <h3 style="margin:0 0 8px">${t('plg.eco.sec.auction')}</h3>
      <div class="form">
        <div class="field check full"><input type="checkbox" id="eaEn" ${d.enabled ? 'checked' : ''}><label for="eaEn">${t('plg.eco.a.en')}</label></div>
        <div class="field"><label>${t('plg.eco.a.listFee')}</label><input type="number" step="0.5" min="0" max="50" id="eaLFee" value="${Number(d.listingFeePct)}"></div>
        <div class="field"><label>${t('plg.eco.a.saleTax')}</label><input type="number" step="0.5" min="0" max="50" id="eaSTax" value="${Number(d.saleTaxPct)}"></div>
        <div class="field"><label>${t('plg.eco.a.bidStep')}</label><input type="number" step="0.5" min="1" max="50" id="eaStep" value="${Number(d.minBidStepPct)}"></div>
        <div class="field"><label>${t('plg.eco.a.maxLots')}</label><input type="number" min="1" max="50" id="eaMaxL" value="${Number(d.maxListingsPerPlayer)}"></div>
        <div class="field"><label>${t('plg.eco.a.defHrs')}</label><input type="number" min="1" max="168" id="eaDefH" value="${Number(d.defaultDurationHours)}"></div>
        <div class="field"><label>${t('plg.eco.a.maxHrs')}</label><input type="number" min="1" max="336" id="eaMaxH" value="${Number(d.maxDurationHours)}"></div>
        <div class="field"><label>${t('plg.eco.a.minP')}</label><input type="number" min="1" id="eaMinP" value="${Number(d.minPrice)}"></div>
        <div class="field"><label>${t('plg.eco.a.maxP')}</label><input type="number" min="10" id="eaMaxP" value="${Number(d.maxPrice)}"></div>
        <div class="field full"><label>${t('plg.eco.a.bl')}</label><textarea rows="3" class="mono" id="eaBl">${esc((d.blacklist || []).join(', '))}</textarea></div>
      </div>`;
  }

  function wireEcoAuction(root, obj, onChange) {
    const read = () => {
      const cur = Object.assign(ecoAuctionDefaults(), obj || {});
      cur.enabled = $('#eaEn').checked;
      cur.listingFeePct = Math.min(50, Math.max(0, parseFloat($('#eaLFee').value) || 0));
      cur.saleTaxPct = Math.min(50, Math.max(0, parseFloat($('#eaSTax').value) || 0));
      cur.minBidStepPct = Math.min(50, Math.max(1, parseFloat($('#eaStep').value) || 5));
      cur.maxListingsPerPlayer = Math.min(50, Math.max(1, parseInt($('#eaMaxL').value, 10) || 10));
      cur.defaultDurationHours = Math.max(1, parseInt($('#eaDefH').value, 10) || 24);
      cur.maxDurationHours = Math.max(cur.defaultDurationHours, parseInt($('#eaMaxH').value, 10) || 72);
      cur.minPrice = Math.max(1, parseInt($('#eaMinP').value, 10) || 10);
      cur.maxPrice = Math.max(cur.minPrice, parseInt($('#eaMaxP').value, 10) || 10000000);
      cur.blacklist = String($('#eaBl').value || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean);
      onChange(cur);
    };
    root.querySelectorAll('input,textarea').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderEcoGarage(obj) {
    const d = mergeEcoGarage(obj);
    const terms = d.terminals.map((tm, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-eg-sp="${i}" ${tm.spawnObject ? 'checked' : ''}>
            <span>${esc(tm.name || tm.id || 'Terminal')}</span>
          </label>
          <button type="button" class="btn sm danger" data-eg-del="${i}">×</button>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.eco.g.tid')}</label><input type="text" class="mono" data-eg-id="${i}" value="${esc(tm.id)}"></div>
          <div class="field"><label>${t('plg.eco.g.tname')}</label><input type="text" data-eg-nm="${i}" value="${esc(tm.name)}"></div>
          <div class="field"><label>${t('plg.eco.g.pos')}</label><input type="text" class="mono" data-eg-pos="${i}" value="${esc(tm.position)}"></div>
          <div class="field"><label>${t('plg.eco.g.ori')}</label><input type="text" class="mono" data-eg-ori="${i}" value="${esc(tm.orientation)}"></div>
          <div class="field"><label>${t('plg.eco.g.spPos')}</label><input type="text" class="mono" data-eg-spos="${i}" value="${esc(tm.spawnPosition)}"></div>
          <div class="field"><label>${t('plg.eco.g.spOri')}</label><input type="text" class="mono" data-eg-sori="${i}" value="${esc(tm.spawnOrientation)}"></div>
        </div>
      </div>`).join('');

    return `
      <h3 style="margin:0 0 8px">${t('plg.eco.sec.garage')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="egEn" ${d.enabled ? 'checked' : ''}><label for="egEn">${t('plg.eco.g.en')}</label></div>
        <div class="field check"><input type="checkbox" id="egAtt" ${d.saveAttachments ? 'checked' : ''}><label for="egAtt">${t('plg.eco.g.att')}</label></div>
        <div class="field check"><input type="checkbox" id="egCg" ${d.saveCargo ? 'checked' : ''}><label for="egCg">${t('plg.eco.g.cargo')}</label></div>
        <div class="field check"><input type="checkbox" id="egFl" ${d.saveFluids ? 'checked' : ''}><label for="egFl">${t('plg.eco.g.fluids')}</label></div>
        <div class="field check"><input type="checkbox" id="egKit" ${d.allowPlayerGarageKit ? 'checked' : ''}><label for="egKit">${t('plg.eco.g.kit')}</label></div>
        <div class="field"><label>${t('plg.eco.g.maxV')}</label><input type="number" min="1" max="25" id="egMaxV" value="${Number(d.maxVehiclesPerPlayer)}"></div>
        <div class="field"><label>${t('plg.eco.g.sFee')}</label><input type="number" min="0" id="egSFee" value="${Number(d.storeFee)}"></div>
        <div class="field"><label>${t('plg.eco.g.rFee')}</label><input type="number" min="0" id="egRFee" value="${Number(d.retrieveFee)}"></div>
        <div class="field"><label>${t('plg.eco.g.sRad')}</label><input type="number" step="1" min="5" max="50" id="egSRad" value="${Number(d.searchRadiusMeters)}"></div>
        <div class="field"><label>${t('plg.eco.g.cRad')}</label><input type="number" step="0.5" min="2" max="12" id="egCRad" value="${Number(d.spawnClearRadiusMeters)}"></div>
        <div class="field full"><label>${t('plg.eco.g.bl')}</label><textarea rows="2" class="mono" id="egBl">${esc((d.blacklistVehicles || []).join(', '))}</textarea></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('plg.eco.g.terms')} (${d.terminals.length})</h3>
        <button type="button" class="btn sm filled" id="ecAddTermBtn">${t('plg.eco.g.addTerm')}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px">${terms}</div>`;
  }

  function wireEcoGarage(root, obj, onChange) {
    let cur = mergeEcoGarage(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderEcoGarage(cur);
      wireEcoGarage(root, cur, onChange);
    };

    const read = () => {
      cur.enabled = $('#egEn').checked;
      cur.saveAttachments = $('#egAtt').checked;
      cur.saveCargo = $('#egCg').checked;
      cur.saveFluids = $('#egFl').checked;
      cur.allowPlayerGarageKit = $('#egKit').checked;
      cur.maxVehiclesPerPlayer = Math.min(25, Math.max(1, parseInt($('#egMaxV').value, 10) || 3));
      cur.storeFee = Math.max(0, parseInt($('#egSFee').value, 10) || 0);
      cur.retrieveFee = Math.max(0, parseInt($('#egRFee').value, 10) || 0);
      cur.searchRadiusMeters = Math.min(50, Math.max(5, parseFloat($('#egSRad').value) || 18));
      cur.spawnClearRadiusMeters = Math.min(12, Math.max(2, parseFloat($('#egCRad').value) || 4.5));
      cur.blacklistVehicles = String($('#egBl').value || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean);

      root.querySelectorAll('[data-eg-sp]').forEach(el => { const tm = cur.terminals[+el.dataset.egSp]; if (tm) tm.spawnObject = el.checked; });
      root.querySelectorAll('[data-eg-id]').forEach(el => { const tm = cur.terminals[+el.dataset.egId]; if (tm) tm.id = el.value.trim(); });
      root.querySelectorAll('[data-eg-nm]').forEach(el => { const tm = cur.terminals[+el.dataset.egNm]; if (tm) tm.name = el.value; });
      root.querySelectorAll('[data-eg-pos]').forEach(el => { const tm = cur.terminals[+el.dataset.egPos]; if (tm) tm.position = el.value.trim(); });
      root.querySelectorAll('[data-eg-ori]').forEach(el => { const tm = cur.terminals[+el.dataset.egOri]; if (tm) tm.orientation = el.value.trim(); });
      root.querySelectorAll('[data-eg-spos]').forEach(el => { const tm = cur.terminals[+el.dataset.egSpos]; if (tm) tm.spawnPosition = el.value.trim(); });
      root.querySelectorAll('[data-eg-sori]').forEach(el => { const tm = cur.terminals[+el.dataset.egSori]; if (tm) tm.spawnOrientation = el.value.trim(); });
      onChange(cur);
    };
    root.querySelectorAll('input,textarea').forEach(el => { el.onchange = read; el.oninput = read; });

    const addTerm = $('#ecAddTermBtn');
    if (addTerm) addTerm.onclick = () => {
      const n = cur.terminals.length + 1;
      cur.terminals.push({ id: 'garage_' + n, name: 'Garage ' + n, position: '6000.0 300.0 7700.0', orientation: '0 0 0', spawnPosition: '6010.0 300.0 7700.0', spawnOrientation: '0 0 0', spawnObject: true });
      rerender();
    };
    root.querySelectorAll('[data-eg-del]').forEach(b => b.onclick = () => {
      cur.terminals.splice(parseInt(b.dataset.egDel, 10), 1);
      rerender();
    });
  }

  window.VATRA_PLUGINS.Economy = {
    titleKey: 'plg.eco.title',
    files: ['config.json', 'traders.json', 'catalog.json', 'auction.json', 'garage.json'],
    defaults(file) {
      if (file === 'traders.json') return ecoTradersDefaults();
      if (file === 'catalog.json') return ecoCatalogDefaults();
      if (file === 'auction.json') return ecoAuctionDefaults();
      if (file === 'garage.json') return ecoGarageDefaults();
      return ecoConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'traders.json') return renderEcoTraders(obj);
      if (file === 'catalog.json') return renderEcoCatalog(obj);
      if (file === 'auction.json') return renderEcoAuction(obj);
      if (file === 'garage.json') return renderEcoGarage(obj);
      return renderEcoConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'traders.json') return wireEcoTraders(root, obj, onChange);
      if (file === 'catalog.json') return wireEcoCatalog(root, obj, onChange);
      if (file === 'auction.json') return wireEcoAuction(root, obj, onChange);
      if (file === 'garage.json') return wireEcoGarage(root, obj, onChange);
      return wireEcoConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra Progression (Quests / Battle Pass / Events) ---------------- */
  const PROG_Q_TYPES = ['story', 'side', 'daily', 'weekly', 'event'];
  const PROG_OBJ_TYPES = [
    'kill_zombie', 'kill_animal', 'kill_ai', 'kill_player',
    'craft_item', 'harvest_crop', 'catch_fish', 'skin_animal',
    'trade', 'collect_item', 'visit_location', 'interact_event',
  ];
  const PROG_UI = { qType: 'all', qSearch: '', qIdx: 0, evIdx: 0 };

  function progConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      enableQuests: true,
      enableBattlePass: true,
      enableSeasonalEvents: true,
      enableFishingEvent: true,
      maxActiveQuests: 5,
      useSkillsIntegration: true,
      useEconomyMail: true,
      deliverRewardsViaMail: false,
      allowManualEventOverride: false,
      forcedEventIds: [],
      aiClassPrefixes: ['eAI_', 'ExpansionAI'],
      eventObjectCooldownMin: 60,
      fishingTopRewardCurrency: 5000,
      fishingTopRewardItem: 'Vatra_Event_GiftBox',
      showNotifications: true,
      questBoards: [
        { id: 'board_cherno', name: 'Chernogorsk Quest Board', position: '6580.0 0 2450.0', orientation: '0 0 0', spawnObject: true },
        { id: 'board_stary', name: 'Stary Sobor Quest Board', position: '6060.0 0 7730.0', orientation: '45 0 0', spawnObject: true },
      ],
    };
  }

  function mergeProgConfig(obj) {
    const def = progConfigDefaults();
    const src = Object.assign({}, def, obj || {});
    src.forcedEventIds = Array.isArray(src.forcedEventIds) ? src.forcedEventIds.map(String) : [];
    src.aiClassPrefixes = Array.isArray(src.aiClassPrefixes) && src.aiClassPrefixes.length ? src.aiClassPrefixes.map(String) : def.aiClassPrefixes;
    src.questBoards = Array.isArray(src.questBoards) ? src.questBoards.map(b => ({
      id: String((b && b.id) || ''),
      name: String((b && b.name) || ''),
      position: String((b && b.position) || ''),
      orientation: String((b && b.orientation) || '0 0 0'),
      spawnObject: b && b.spawnObject !== undefined ? !!b.spawnObject : true,
    })) : def.questBoards;
    return src;
  }

  function progQuestsDefaults() {
    const mk = (id, title, desc, type, objs, rew, extra) => Object.assign({
      id, title, description: desc, type, chainId: '', prereqQuestId: '', requiredEventId: '',
      enabled: true, repeatable: false, cooldownHours: 0, autoAccept: false,
      objectives: objs, reward: Object.assign({ currency: 0, battlePassXp: 0, skillBranch: '', skillXp: 0, items: [] }, rew),
    }, extra || {});
    return {
      schemaVersion: 1,
      quests: [
        mk('story_01', 'First Footsteps', 'Clear infected near your camp and craft essential survival gear.', 'story',
          [{ type: 'kill_zombie', targetClass: '', count: 5, label: 'Eliminate 5 Infected', pos: '', radius: 25 },
           { type: 'craft_item', targetClass: '', count: 1, label: 'Craft 1 item', pos: '', radius: 25 }],
          { currency: 400, battlePassXp: 250, skillBranch: 'survival', skillXp: 40, items: [{ classname: 'BandageDressing', count: 2 }] },
          { chainId: 'chernarus_dawn', autoAccept: true }),
        mk('story_02', 'Rogue Patrols', 'Hostile AI squads and infected roam the roads. Push them back.', 'story',
          [{ type: 'kill_ai', targetClass: '', count: 3, label: 'Neutralize 3 AI Hostiles', pos: '', radius: 25 },
           { type: 'kill_zombie', targetClass: '', count: 8, label: 'Eliminate 8 Infected', pos: '', radius: 25 }],
          { currency: 900, battlePassXp: 450, skillBranch: 'strength', skillXp: 60, items: [{ classname: 'TacticalBaconCan', count: 2 }] },
          { chainId: 'chernarus_dawn', prereqQuestId: 'story_01' }),
        mk('story_03', 'Roots & Commerce', 'Establish self-sufficiency: harvest crops and conduct trade with merchants.', 'story',
          [{ type: 'harvest_crop', targetClass: '', count: 3, label: 'Harvest 3 crops', pos: '', radius: 25 },
           { type: 'trade', targetClass: '', count: 1, label: 'Complete 1 trade deal', pos: '', radius: 25 }],
          { currency: 1500, battlePassXp: 650, skillBranch: 'farming', skillXp: 80, items: [{ classname: 'Vatra_Event_GiftBox', count: 1 }] },
          { chainId: 'chernarus_dawn', prereqQuestId: 'story_02' }),
        mk('side_hunter', 'Wilderness Tracker', 'Hunt wildlife and skin carcasses to supply camp provisions.', 'side',
          [{ type: 'kill_animal', targetClass: '', count: 3, label: 'Hunt 3 wild animals', pos: '', radius: 25 },
           { type: 'skin_animal', targetClass: '', count: 3, label: 'Skin 3 animals', pos: '', radius: 25 }],
          { currency: 600, battlePassXp: 300, skillBranch: 'hunting', skillXp: 55 }),
        mk('side_supplier', 'Medical Relief', 'Deliver spare bandages and canned rations to support outpost medics.', 'side',
          [{ type: 'collect_item', targetClass: 'BandageDressing', count: 3, label: 'Deliver 3 Bandages', pos: '', radius: 25 },
           { type: 'collect_item', targetClass: 'BakedBeansCan', count: 2, label: 'Deliver 2 Canned Beans', pos: '', radius: 25 }],
          { currency: 750, battlePassXp: 320, skillBranch: 'medicine', skillXp: 50 }),
        mk('daily_zombies', 'Daily: Street Sweeper', 'Thin out the infected horde around towns and checkpoints.', 'daily',
          [{ type: 'kill_zombie', targetClass: '', count: 15, label: 'Eliminate 15 Infected', pos: '', radius: 25 }],
          { currency: 500, battlePassXp: 350 }, { repeatable: true, cooldownHours: 24 }),
        mk('daily_ai_patrol', 'Daily: Patrol Ambush', 'Engage and eliminate 5 hostile AI fighters.', 'daily',
          [{ type: 'kill_ai', targetClass: '', count: 5, label: 'Eliminate 5 AI Hostiles', pos: '', radius: 25 }],
          { currency: 1000, battlePassXp: 500 }, { repeatable: true, cooldownHours: 24 }),
        mk('daily_crafter', 'Daily: Workshop Shift', 'Produce 3 crafted items on stations or in the field.', 'daily',
          [{ type: 'craft_item', targetClass: '', count: 3, label: 'Craft 3 items', pos: '', radius: 25 }],
          { currency: 450, battlePassXp: 300, skillBranch: 'survival', skillXp: 35 }, { repeatable: true, cooldownHours: 24 }),
        mk('weekly_fisher', 'Weekly: Master Angler', 'Spend time along the coast or ponds and haul in a big weekly catch.', 'weekly',
          [{ type: 'catch_fish', targetClass: '', count: 10, label: 'Catch 10 fish', pos: '', radius: 25 }],
          { currency: 1800, battlePassXp: 900, skillBranch: 'fishing', skillXp: 100, items: [{ classname: 'Vatra_Event_GiftBox', count: 1 }] },
          { repeatable: true, cooldownHours: 168 }),
        mk('weekly_trader', 'Weekly: Caravan Partner', 'Keep trade flowing across Chernarus by finishing 5 market deals.', 'weekly',
          [{ type: 'trade', targetClass: '', count: 5, label: 'Complete 5 trade transactions', pos: '', radius: 25 }],
          { currency: 2000, battlePassXp: 850 }, { repeatable: true, cooldownHours: 168 }),
        mk('event_winter_01', 'Winter Spirit', 'Visit a Winter Holiday Tree and deliver festive ornaments.', 'event',
          [{ type: 'interact_event', targetClass: 'Vatra_Event_WinterTree', count: 1, label: 'Loot a Winter Holiday Tree', pos: '', radius: 25 },
           { type: 'collect_item', targetClass: 'Vatra_Event_Ornament', count: 2, label: 'Deliver 2 Holiday Ornaments', pos: '', radius: 25 }],
          { currency: 1200, battlePassXp: 600, items: [{ classname: 'Vatra_Event_BaseTree_Kit', count: 1 }] },
          { requiredEventId: 'winter_holidays', repeatable: true, cooldownHours: 24 }),
        mk('event_easter_01', 'Easter Egg Hunt', 'Find a Hidden Easter Chest and gather painted eggs.', 'event',
          [{ type: 'interact_event', targetClass: 'Vatra_Event_EasterChest', count: 1, label: 'Open a Hidden Easter Chest', pos: '', radius: 25 },
           { type: 'collect_item', targetClass: 'Vatra_Event_EasterEgg', count: 3, label: 'Deliver 3 Painted Easter Eggs', pos: '', radius: 25 }],
          { currency: 1200, battlePassXp: 600, items: [{ classname: 'Vatra_Event_GiftBox', count: 1 }] },
          { requiredEventId: 'easter_prep', repeatable: true, cooldownHours: 24 }),
      ],
    };
  }

  function mergeProgReward(r) {
    const src = r || {};
    return {
      currency: Number(src.currency ?? 0),
      battlePassXp: Number(src.battlePassXp ?? 0),
      skillBranch: String(src.skillBranch || ''),
      skillXp: Number(src.skillXp ?? 0),
      items: Array.isArray(src.items) ? src.items.map(it => ({
        classname: String((it && it.classname) || ''),
        count: Math.max(1, Number((it && it.count) ?? 1)),
      })) : [],
    };
  }

  function mergeProgQuests(obj) {
    const def = progQuestsDefaults();
    const src = obj || {};
    const list = Array.isArray(src.quests) && src.quests.length ? src.quests : def.quests;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      quests: list.map(q => ({
        id: String((q && q.id) || ''),
        title: String((q && q.title) || ''),
        description: String((q && q.description) || ''),
        type: String((q && q.type) || 'side'),
        chainId: String((q && q.chainId) || ''),
        prereqQuestId: String((q && q.prereqQuestId) || ''),
        requiredEventId: String((q && q.requiredEventId) || ''),
        enabled: q && q.enabled !== undefined ? !!q.enabled : true,
        repeatable: !!(q && q.repeatable),
        cooldownHours: Number((q && q.cooldownHours) ?? 0),
        autoAccept: !!(q && q.autoAccept),
        objectives: Array.isArray(q && q.objectives) ? q.objectives.map(o => ({
          type: String((o && o.type) || 'kill_zombie'),
          targetClass: String((o && o.targetClass) || ''),
          count: Math.max(1, Number((o && o.count) ?? 1)),
          label: String((o && o.label) || ''),
          pos: String((o && o.pos) || ''),
          radius: Number((o && o.radius) ?? 25),
        })) : [],
        reward: mergeProgReward(q && q.reward),
      })),
    };
  }

  function progBpDefaults() {
    const items = ['BandageDressing', 'TacticalBaconCan', 'SalineBagIV', 'AmmoBox_556x45_20Rnd'];
    const branches = ['survival', 'endurance', 'strength', 'medicine'];
    const tiers = [];
    for (let lvl = 1; lvl <= 20; lvl++) {
      const milestone = (lvl % 5) === 0;
      tiers.push({
        level: lvl,
        title: 'Tier ' + lvl,
        reward: {
          currency: 150 + lvl * 75 + (milestone ? 500 : 0),
          battlePassXp: 0,
          skillBranch: milestone ? branches[(lvl / 5 - 1) % 4] : '',
          skillXp: milestone ? 75 : 0,
          items: [{ classname: milestone ? 'Vatra_Event_GiftBox' : items[(lvl - 1) % 4], count: 1 }],
        },
      });
    }
    return {
      schemaVersion: 1,
      seasonId: 'season_1',
      seasonName: 'Vatra Season 1: Awakening',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      maxLevel: 20,
      xpPerLevel: 1000,
      xpStepPerLevel: 100,
      xpSources: {
        zombieKillXp: 10, animalKillXp: 15, aiKillXp: 45, playerKillXp: 50,
        craftXp: 20, harvestXp: 15, fishXp: 25, skinXp: 20,
        tradeXp: 15, eventLootXp: 40, playtimePer10MinXp: 30,
      },
      tiers,
    };
  }

  function mergeProgBp(obj) {
    const def = progBpDefaults();
    const src = obj || {};
    const xs = Object.assign({}, def.xpSources, src.xpSources || {});
    const tiers = Array.isArray(src.tiers) && src.tiers.length ? src.tiers : def.tiers;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      seasonId: String(src.seasonId || def.seasonId),
      seasonName: String(src.seasonName || def.seasonName),
      startDate: String(src.startDate || def.startDate),
      endDate: String(src.endDate || def.endDate),
      maxLevel: Number(src.maxLevel ?? def.maxLevel),
      xpPerLevel: Number(src.xpPerLevel ?? def.xpPerLevel),
      xpStepPerLevel: Number(src.xpStepPerLevel ?? def.xpStepPerLevel),
      xpSources: xs,
      tiers: tiers.map(tr => ({
        level: Number((tr && tr.level) ?? 1),
        title: String((tr && tr.title) || ''),
        reward: mergeProgReward(tr && tr.reward),
      })),
    };
  }

  function progEventsDefaults() {
    return {
      schemaVersion: 1,
      events: [
        { id: 'winter_holidays', name: 'Winter Holidays', description: 'Holiday trees appear in major towns with festive gifts, ornaments, and base trees.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 12, startDay: 15, endMonth: 1, endDay: 2, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.25, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_WinterTree', spawnPoints: ['6568.0 0 2456.0', '6052.0 0 7735.0'], lootPool: [{ classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 35 }, { classname: 'Vatra_Event_Ornament', minCount: 1, maxCount: 3, weight: 35 }, { classname: 'Vatra_Event_BaseTree_Kit', minCount: 1, maxCount: 1, weight: 10 }, { classname: 'BandageDressing', minCount: 1, maxCount: 2, weight: 20 }], announceOnStart: true },
        { id: 'love_fever', name: 'Love Fever', description: 'Romantic stashes holding Cupid Wings and sweet supplies.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 2, startDay: 1, endMonth: 2, endDay: 14, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.20, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_SpringCache', spawnPoints: ['6574.0 0 2462.0'], lootPool: [{ classname: 'Vatra_Event_CupidWings', minCount: 1, maxCount: 1, weight: 25 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 45 }, { classname: 'SodaCan_Cola', minCount: 1, maxCount: 2, weight: 30 }], announceOnStart: true },
        { id: 'spring_thaw', name: 'Spring Thaw: Pathfinder', description: 'Pathfinder supply caches with seeds, field tools, and bonus hunting trophies.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 3, startDay: 15, endMonth: 3, endDay: 30, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.15, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_SpringCache', spawnPoints: ['6048.0 0 7722.0'], lootPool: [{ classname: 'TomatoSeedsPack', minCount: 1, maxCount: 2, weight: 30 }, { classname: 'PumpkinSeedsPack', minCount: 1, maxCount: 2, weight: 25 }, { classname: 'HuntingKnife', minCount: 1, maxCount: 1, weight: 20 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 25 }], announceOnStart: true },
        { id: 'easter_prep', name: 'Easter Preparations', description: 'Hidden Easter Chests appear with painted eggs and festive treats.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 4, startDay: 17, endMonth: 5, endDay: 2, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.20, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_EasterChest', spawnPoints: ['6585.0 0 2448.0', '6070.0 0 7740.0'], lootPool: [{ classname: 'Vatra_Event_EasterEgg', minCount: 1, maxCount: 3, weight: 50 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 30 }, { classname: 'TacticalBaconCan', minCount: 1, maxCount: 1, weight: 20 }], announceOnStart: true },
        { id: 'fire_games', name: 'Fire Games', description: 'Midsummer celebration crates filled with flares, chemlights, and rewards.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 6, startDay: 15, endMonth: 6, endDay: 30, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.20, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_FireCrate', spawnPoints: ['6562.0 0 2450.0'], lootPool: [{ classname: 'Roadflare', minCount: 2, maxCount: 4, weight: 35 }, { classname: 'Matchbox', minCount: 1, maxCount: 2, weight: 25 }, { classname: 'Chemlight_Red', minCount: 2, maxCount: 4, weight: 20 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 20 }], announceOnStart: true },
        { id: 'solar_storm', name: 'Solar Storm', description: 'Scorching heatwave increases thirst drain while emergency hydration crates spawn.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 7, startDay: 20, endMonth: 8, endDay: 5, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.25, extraThirstPerMin: 18.0, spawnObjectClass: 'Vatra_Event_SummerCrate', spawnPoints: ['6578.0 0 2440.0'], lootPool: [{ classname: 'WaterBottle', minCount: 1, maxCount: 2, weight: 35 }, { classname: 'Canteen', minCount: 1, maxCount: 1, weight: 25 }, { classname: 'SodaCan_Kvass', minCount: 1, maxCount: 2, weight: 20 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 20 }], announceOnStart: true },
        { id: 'hop_festival', name: 'Hop Festival', description: 'Autumn beer barrels across towns stocked with drinks and festival surprises.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 9, startDay: 15, endMonth: 9, endDay: 30, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.20, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_BeerBarrel', spawnPoints: ['6570.0 0 2445.0'], lootPool: [{ classname: 'SodaCan_Kvass', minCount: 2, maxCount: 3, weight: 45 }, { classname: 'Canteen', minCount: 1, maxCount: 1, weight: 25 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 30 }], announceOnStart: true },
        { id: 'halloween', name: 'Halloween', description: 'Spooky lantern pumpkins grant bonus Battle Pass XP and medical/festive loot.', enabled: true, forceActive: false, scheduleType: 'annual', startMonth: 10, startDay: 20, endMonth: 11, endDay: 5, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 1.35, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_HalloweenPumpkin', spawnPoints: ['6582.0 0 2452.0', '6062.0 0 7725.0'], lootPool: [{ classname: 'Pumpkin', minCount: 1, maxCount: 1, weight: 30 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 35 }, { classname: 'BandageDressing', minCount: 1, maxCount: 2, weight: 20 }, { classname: 'Morphine', minCount: 1, maxCount: 1, weight: 15 }], announceOnStart: true },
        { id: 'fishing_weekly', name: 'Weekly Fishing Tournament', description: 'Saturday tournament with 2x Battle Pass XP and top-3 angler prizes.', enabled: true, forceActive: false, scheduleType: 'weekly', startMonth: 1, startDay: 1, endMonth: 1, endDay: 2, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23, xpMultiplier: 2.0, extraThirstPerMin: 0, spawnObjectClass: '', spawnPoints: [], lootPool: [{ classname: 'Mackerel', minCount: 1, maxCount: 2, weight: 50 }, { classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 50 }], announceOnStart: true },
      ],
    };
  }

  function mergeProgEvents(obj) {
    const def = progEventsDefaults();
    const src = obj || {};
    const list = Array.isArray(src.events) && src.events.length ? src.events : def.events;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      events: list.map(ev => ({
        id: String((ev && ev.id) || ''),
        name: String((ev && ev.name) || ''),
        description: String((ev && ev.description) || ''),
        enabled: ev && ev.enabled !== undefined ? !!ev.enabled : true,
        forceActive: !!(ev && ev.forceActive),
        scheduleType: String((ev && ev.scheduleType) || 'annual'),
        startMonth: Number((ev && ev.startMonth) ?? 1),
        startDay: Number((ev && ev.startDay) ?? 1),
        endMonth: Number((ev && ev.endMonth) ?? 1),
        endDay: Number((ev && ev.endDay) ?? 2),
        dayOfWeek: Number((ev && ev.dayOfWeek) ?? 6),
        startHourUtc: Number((ev && ev.startHourUtc) ?? 0),
        endHourUtc: Number((ev && ev.endHourUtc) ?? 23),
        xpMultiplier: Number((ev && ev.xpMultiplier) ?? 1.0),
        extraThirstPerMin: Number((ev && ev.extraThirstPerMin) ?? 0.0),
        spawnObjectClass: String((ev && ev.spawnObjectClass) || ''),
        spawnPoints: Array.isArray(ev && ev.spawnPoints) ? ev.spawnPoints.map(String) : [],
        lootPool: Array.isArray(ev && ev.lootPool) ? ev.lootPool.map(lp => ({
          classname: String((lp && lp.classname) || ''),
          minCount: Math.max(1, Number((lp && lp.minCount) ?? 1)),
          maxCount: Math.max(1, Number((lp && lp.maxCount) ?? 1)),
          weight: Math.max(1, Number((lp && lp.weight) ?? 10)),
        })) : [],
        announceOnStart: ev && ev.announceOnStart !== undefined ? !!ev.announceOnStart : true,
      })),
    };
  }

  function renderProgConfig(obj) {
    const d = mergeProgConfig(obj);
    const boards = d.questBoards.map((b, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-pgb-sp="${i}" ${b.spawnObject ? 'checked' : ''}>
            <span>${esc(b.name || b.id || 'Board')}</span>
          </label>
          <button type="button" class="btn sm danger" data-pgb-del="${i}">×</button>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.prog.b.id')}</label><input type="text" class="mono" data-pgb-id="${i}" value="${esc(b.id)}"></div>
          <div class="field"><label>${t('plg.prog.b.name')}</label><input type="text" data-pgb-nm="${i}" value="${esc(b.name)}"></div>
          <div class="field"><label>${t('plg.prog.b.pos')}</label><input type="text" class="mono" data-pgb-pos="${i}" value="${esc(b.position)}"></div>
          <div class="field"><label>${t('plg.prog.b.ori')}</label><input type="text" class="mono" data-pgb-ori="${i}" value="${esc(b.orientation)}"></div>
        </div>
      </div>`).join('');

    return `
      <h3 style="margin:0 0 8px">${t('plg.prog.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="pgEn" ${d.enabled ? 'checked' : ''}><label for="pgEn">${t('plg.prog.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="pgQ" ${d.enableQuests ? 'checked' : ''}><label for="pgQ">${t('plg.prog.enQuests')}</label></div>
        <div class="field check"><input type="checkbox" id="pgBp" ${d.enableBattlePass ? 'checked' : ''}><label for="pgBp">${t('plg.prog.enBp')}</label></div>
        <div class="field check"><input type="checkbox" id="pgEv" ${d.enableSeasonalEvents ? 'checked' : ''}><label for="pgEv">${t('plg.prog.enEvents')}</label></div>
        <div class="field check"><input type="checkbox" id="pgFish" ${d.enableFishingEvent ? 'checked' : ''}><label for="pgFish">${t('plg.prog.enFish')}</label></div>
        <div class="field check"><input type="checkbox" id="pgSk" ${d.useSkillsIntegration ? 'checked' : ''}><label for="pgSk">${t('plg.prog.useSkills')}</label></div>
        <div class="field check"><input type="checkbox" id="pgMail" ${d.useEconomyMail ? 'checked' : ''}><label for="pgMail">${t('plg.prog.useMail')}</label></div>
        <div class="field check"><input type="checkbox" id="pgMailDel" ${d.deliverRewardsViaMail ? 'checked' : ''}><label for="pgMailDel">${t('plg.prog.viaMail')}</label></div>
        <div class="field check"><input type="checkbox" id="pgOvr" ${d.allowManualEventOverride ? 'checked' : ''}><label for="pgOvr">${t('plg.prog.ovr')}</label></div>
        <div class="field check"><input type="checkbox" id="pgNotif" ${d.showNotifications ? 'checked' : ''}><label for="pgNotif">${t('plg.prog.notif')}</label></div>
        <div class="field"><label>${t('plg.prog.maxActive')}</label><input type="number" min="1" max="20" id="pgMaxQ" value="${Number(d.maxActiveQuests)}"></div>
        <div class="field"><label>${t('plg.prog.objCd')}</label><input type="number" min="1" max="10080" id="pgObjCd" value="${Number(d.eventObjectCooldownMin)}"></div>
        <div class="field"><label>${t('plg.prog.fishCur')}</label><input type="number" min="0" step="100" id="pgFishCur" value="${Number(d.fishingTopRewardCurrency)}"></div>
        <div class="field"><label>${t('plg.prog.fishItem')}</label><input type="text" class="mono" list="plgClassList" id="pgFishItem" value="${esc(d.fishingTopRewardItem)}"></div>
        <div class="field full"><label>${t('plg.prog.forcedIds')}</label><input type="text" class="mono" id="pgForced" value="${esc((d.forcedEventIds || []).join(', '))}"></div>
        <div class="field full"><label>${t('plg.prog.aiPref')}</label><input type="text" class="mono" id="pgAiPref" value="${esc((d.aiClassPrefixes || []).join(', '))}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('plg.prog.boards')} (${d.questBoards.length})</h3>
        <button type="button" class="btn sm filled" id="pgAddBoardBtn">${t('plg.prog.addBoard')}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">${boards}</div>`;
  }

  function wireProgConfig(root, obj, onChange) {
    let cur = mergeProgConfig(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderProgConfig(cur);
      wireProgConfig(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const read = () => {
      cur.enabled = $('#pgEn').checked;
      cur.enableQuests = $('#pgQ').checked;
      cur.enableBattlePass = $('#pgBp').checked;
      cur.enableSeasonalEvents = $('#pgEv').checked;
      cur.enableFishingEvent = $('#pgFish').checked;
      cur.useSkillsIntegration = $('#pgSk').checked;
      cur.useEconomyMail = $('#pgMail').checked;
      cur.deliverRewardsViaMail = $('#pgMailDel').checked;
      cur.allowManualEventOverride = $('#pgOvr').checked;
      cur.showNotifications = $('#pgNotif').checked;
      cur.maxActiveQuests = Math.min(20, Math.max(1, parseInt($('#pgMaxQ').value, 10) || 5));
      cur.eventObjectCooldownMin = Math.min(10080, Math.max(1, parseInt($('#pgObjCd').value, 10) || 60));
      cur.fishingTopRewardCurrency = Math.max(0, parseInt($('#pgFishCur').value, 10) || 0);
      cur.fishingTopRewardItem = $('#pgFishItem').value.trim();
      cur.forcedEventIds = String($('#pgForced').value || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean);
      cur.aiClassPrefixes = String($('#pgAiPref').value || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean);

      root.querySelectorAll('[data-pgb-sp]').forEach(el => { const b = cur.questBoards[+el.dataset.pgbSp]; if (b) b.spawnObject = el.checked; });
      root.querySelectorAll('[data-pgb-id]').forEach(el => { const b = cur.questBoards[+el.dataset.pgbId]; if (b) b.id = el.value.trim(); });
      root.querySelectorAll('[data-pgb-nm]').forEach(el => { const b = cur.questBoards[+el.dataset.pgbNm]; if (b) b.name = el.value; });
      root.querySelectorAll('[data-pgb-pos]').forEach(el => { const b = cur.questBoards[+el.dataset.pgbPos]; if (b) b.position = el.value.trim(); });
      root.querySelectorAll('[data-pgb-ori]').forEach(el => { const b = cur.questBoards[+el.dataset.pgbOri]; if (b) b.orientation = el.value.trim(); });
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });

    const addB = $('#pgAddBoardBtn');
    if (addB) addB.onclick = () => {
      const n = cur.questBoards.length + 1;
      cur.questBoards.push({ id: 'board_' + n, name: 'Quest Board ' + n, position: '6500.0 0 2500.0', orientation: '0 0 0', spawnObject: true });
      rerender();
    };
    root.querySelectorAll('[data-pgb-del]').forEach(b => b.onclick = () => {
      cur.questBoards.splice(parseInt(b.dataset.pgbDel, 10), 1);
      rerender();
    });
  }

  function renderProgQuests(obj) {
    const d = mergeProgQuests(obj);
    const list = d.quests;
    const s = PROG_UI.qSearch.trim().toLowerCase();
    const filtered = list.map((q, i) => ({ q, i })).filter(({ q }) => {
      if (PROG_UI.qType !== 'all' && q.type !== PROG_UI.qType) return false;
      if (!s) return true;
      return q.title.toLowerCase().includes(s) || q.id.toLowerCase().includes(s) || q.chainId.toLowerCase().includes(s);
    });
    if (PROG_UI.qIdx >= list.length) PROG_UI.qIdx = Math.max(0, list.length - 1);
    if (filtered.length && !filtered.some(x => x.i === PROG_UI.qIdx)) PROG_UI.qIdx = filtered[0].i;

    const q = list[PROG_UI.qIdx] || null;
    const typeFilterOpts = [['all', t('plg.prog.q.all')], ...PROG_Q_TYPES.map(tp => [tp, t('plg.prog.qt.' + tp) || tp])]
      .map(([v, l]) => `<option value="${v}" ${PROG_UI.qType === v ? 'selected' : ''}>${esc(l)}</option>`).join('');

    const cards = filtered.length ? filtered.map(({ q: item, i }) => `
      <button type="button" class="plg-craft-item ${i === PROG_UI.qIdx ? 'on' : ''}" data-pq-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.title || item.id)}</b>
          <span class="tag">${esc(t('plg.prog.qt.' + item.type) || item.type)}</span>
        </div>
        <div class="dim mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.id)} · ${item.objectives.length} obj</div>
      </button>`).join('') : `<div class="empty">${t('plg.prog.q.none')}</div>`;

    let det = `<div class="empty">${t('plg.prog.q.pick')}</div>`;
    if (q) {
      const qtOpts = PROG_Q_TYPES.map(tp => `<option value="${tp}" ${q.type === tp ? 'selected' : ''}>${esc(t('plg.prog.qt.' + tp) || tp)}</option>`).join('');
      const objRows = q.objectives.map((o, idx) => {
        const otOpts = PROG_OBJ_TYPES.map(ot => `<option value="${ot}" ${o.type === ot ? 'selected' : ''}>${esc(ot)}</option>`).join('');
        return `<div style="border:1px solid var(--line,rgba(255,255,255,.1));border-radius:8px;padding:8px;margin-bottom:6px;background:rgba(255,255,255,.02)">
          <div class="row" style="gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap">
            <select data-pqo-type="${idx}" style="min-width:140px">${otOpts}</select>
            <input type="text" class="mono" list="plgClassList" data-pqo-cls="${idx}" value="${esc(o.targetClass)}" placeholder="Target class (opt)" style="flex:1;min-width:120px">
            <input type="number" min="1" max="10000" data-pqo-cnt="${idx}" value="${Number(o.count)}" style="width:76px">
            <button type="button" class="btn sm danger" data-pqo-del="${idx}">×</button>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <input type="text" data-pqo-lbl="${idx}" value="${esc(o.label)}" placeholder="${esc(t('plg.prog.q.objLbl'))}" style="flex:2;min-width:160px">
            <input type="text" class="mono" data-pqo-pos="${idx}" value="${esc(o.pos)}" placeholder="x y z (visit_location)" style="flex:1;min-width:120px">
            <input type="number" min="2" max="500" step="1" data-pqo-rad="${idx}" value="${Number(o.radius)}" title="Radius (m)" style="width:72px">
          </div>
        </div>`;
      }).join('');

      const itemRows = (q.reward.items || []).map((ri, idx) => `
        <div class="plg-craft-res" data-pqr-row="${idx}">
          <div class="row" style="gap:6px;min-width:0">
            <input type="text" class="mono" list="plgClassList" data-pqri-cls="${idx}" value="${esc(ri.classname)}" placeholder="Classname" style="flex:1;min-width:0">
            ${ri.classname ? `<span class="tag mono" data-cls="${esc(ri.classname)}">?</span>` : ''}
          </div>
          <input type="number" min="1" max="999" data-pqri-cnt="${idx}" value="${Number(ri.count)}">
          <button type="button" class="btn sm danger" data-pqri-del="${idx}">×</button>
        </div>`).join('');

      det = `
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px">
          <b class="mono">${esc(q.id || 'quest')}</b>
          <div class="row" style="gap:6px">
            <button type="button" class="btn sm" id="pqDupBtn">${t('plg.craft.dup')}</button>
            <button type="button" class="btn sm danger" id="pqDelBtn">${t('plg.craft.del')}</button>
          </div>
        </div>
        <div class="form">
          <div class="field"><label>${t('plg.prog.q.id')}</label><input type="text" class="mono" id="pqId" value="${esc(q.id)}"></div>
          <div class="field"><label>${t('plg.prog.q.title')}</label><input type="text" id="pqTitle" value="${esc(q.title)}"></div>
          <div class="field full"><label>${t('plg.prog.q.desc')}</label><input type="text" id="pqDesc" value="${esc(q.description)}"></div>
          <div class="field"><label>${t('plg.prog.q.type')}</label><select id="pqType">${qtOpts}</select></div>
          <div class="field"><label>${t('plg.prog.q.chain')}</label><input type="text" class="mono" id="pqChain" value="${esc(q.chainId)}"></div>
          <div class="field"><label>${t('plg.prog.q.prereq')}</label><input type="text" class="mono" id="pqPre" value="${esc(q.prereqQuestId)}"></div>
          <div class="field"><label>${t('plg.prog.q.reqEv')}</label><input type="text" class="mono" id="pqReqEv" value="${esc(q.requiredEventId)}"></div>
          <div class="field"><label>${t('plg.prog.q.cd')}</label><input type="number" min="0" max="8760" id="pqCd" value="${Number(q.cooldownHours)}"></div>
          <div class="field check"><input type="checkbox" id="pqEn" ${q.enabled ? 'checked' : ''}><label for="pqEn">${t('plg.prog.q.en')}</label></div>
          <div class="field check"><input type="checkbox" id="pqRep" ${q.repeatable ? 'checked' : ''}><label for="pqRep">${t('plg.prog.q.rep')}</label></div>
          <div class="field check"><input type="checkbox" id="pqAuto" ${q.autoAccept ? 'checked' : ''}><label for="pqAuto">${t('plg.prog.q.auto')}</label></div>
        </div>
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.prog.q.objs')}</b>
          <button type="button" class="btn sm" id="pqAddObjBtn">${t('plg.prog.q.addObj')}</button>
        </div>
        <div>${objRows}</div>
        <h4 style="margin:12px 0 6px">${t('plg.prog.reward')}</h4>
        <div class="form">
          <div class="field"><label>${t('plg.prog.r.cur')}</label><input type="number" min="0" id="pqrCur" value="${Number(q.reward.currency)}"></div>
          <div class="field"><label>${t('plg.prog.r.bpXp')}</label><input type="number" min="0" id="pqrBp" value="${Number(q.reward.battlePassXp)}"></div>
          <div class="field"><label>${t('plg.prog.r.skBr')}</label><select id="pqrSk">${skillSelectOptions(q.reward.skillBranch)}</select></div>
          <div class="field"><label>${t('plg.prog.r.skXp')}</label><input type="number" min="0" step="5" id="pqrSkXp" value="${Number(q.reward.skillXp)}"></div>
        </div>
        <div class="row" style="justify-content:space-between;align-items:center;margin:10px 0 6px">
          <b style="font-size:12px">${t('plg.prog.r.items')}</b>
          <button type="button" class="btn sm" id="pqAddRewItemBtn">${t('plg.prog.r.addItem')}</button>
        </div>
        <div>${itemRows}</div>`;
    }

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap">
        <div class="row" style="gap:8px;flex:1;min-width:220px">
          <input type="text" id="pqSearch" value="${esc(PROG_UI.qSearch)}" placeholder="${esc(t('plg.craft.search'))}" style="flex:1;min-width:140px">
          <select id="pqFilter" style="width:auto">${typeFilterOpts}</select>
        </div>
        <button type="button" class="btn sm filled" id="pqAddBtn">${t('plg.prog.q.add')}</button>
      </div>
      <div class="plg-craft-wrap">
        <div class="plg-craft-list">${cards}</div>
        <div class="plg-craft-det">${det}</div>
      </div>`;
  }

  function wireProgQuests(root, obj, onChange) {
    let cur = mergeProgQuests(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderProgQuests(cur);
      wireProgQuests(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const sr = $('#pqSearch');
    if (sr) sr.oninput = () => {
      PROG_UI.qSearch = sr.value;
      const pos = sr.selectionStart;
      rerender();
      const s2 = $('#pqSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) {} }
    };
    const fl = $('#pqFilter');
    if (fl) fl.onchange = () => { PROG_UI.qType = fl.value; rerender(); };

    const addB = $('#pqAddBtn');
    if (addB) addB.onclick = () => {
      cur.quests.push({
        id: 'quest_' + (cur.quests.length + 1), title: 'New Quest', description: '', type: 'side',
        chainId: '', prereqQuestId: '', requiredEventId: '', enabled: true, repeatable: false, cooldownHours: 0, autoAccept: false,
        objectives: [{ type: 'kill_zombie', targetClass: '', count: 5, label: 'Eliminate 5 Infected', pos: '', radius: 25 }],
        reward: { currency: 300, battlePassXp: 200, skillBranch: '', skillXp: 0, items: [] },
      });
      PROG_UI.qIdx = cur.quests.length - 1;
      rerender();
    };
    root.querySelectorAll('[data-pq-pick]').forEach(b => b.onclick = () => {
      PROG_UI.qIdx = parseInt(b.dataset.pqPick, 10);
      rerender();
    });

    const q = cur.quests[PROG_UI.qIdx];
    if (!q) return;

    const read = () => {
      q.id = $('#pqId').value.trim();
      q.title = $('#pqTitle').value;
      q.description = $('#pqDesc').value;
      q.type = $('#pqType').value;
      q.chainId = $('#pqChain').value.trim();
      q.prereqQuestId = $('#pqPre').value.trim();
      q.requiredEventId = $('#pqReqEv').value.trim();
      q.cooldownHours = Math.max(0, parseInt($('#pqCd').value, 10) || 0);
      q.enabled = $('#pqEn').checked;
      q.repeatable = $('#pqRep').checked;
      q.autoAccept = $('#pqAuto').checked;

      root.querySelectorAll('[data-pqo-type]').forEach(el => { const o = q.objectives[+el.dataset.pqoType]; if (o) o.type = el.value; });
      root.querySelectorAll('[data-pqo-cls]').forEach(el => { const o = q.objectives[+el.dataset.pqoCls]; if (o) o.targetClass = el.value.trim(); });
      root.querySelectorAll('[data-pqo-cnt]').forEach(el => { const o = q.objectives[+el.dataset.pqoCnt]; if (o) o.count = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-pqo-lbl]').forEach(el => { const o = q.objectives[+el.dataset.pqoLbl]; if (o) o.label = el.value; });
      root.querySelectorAll('[data-pqo-pos]').forEach(el => { const o = q.objectives[+el.dataset.pqoPos]; if (o) o.pos = el.value.trim(); });
      root.querySelectorAll('[data-pqo-rad]').forEach(el => { const o = q.objectives[+el.dataset.pqoRad]; if (o) o.radius = Math.max(2, parseFloat(el.value) || 25); });

      q.reward.currency = Math.max(0, parseInt($('#pqrCur').value, 10) || 0);
      q.reward.battlePassXp = Math.max(0, parseInt($('#pqrBp').value, 10) || 0);
      q.reward.skillBranch = $('#pqrSk').value;
      q.reward.skillXp = Math.max(0, parseFloat($('#pqrSkXp').value) || 0);
      root.querySelectorAll('[data-pqri-cls]').forEach(el => { const ri = q.reward.items[+el.dataset.pqriCls]; if (ri) ri.classname = el.value.trim(); });
      root.querySelectorAll('[data-pqri-cnt]').forEach(el => { const ri = q.reward.items[+el.dataset.pqriCnt]; if (ri) ri.count = Math.max(1, parseInt(el.value, 10) || 1); });
      onChange(cur);
    };
    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select').forEach(el => { el.onchange = read; el.oninput = read; });

    const dupB = $('#pqDupBtn');
    if (dupB) dupB.onclick = () => {
      const cp = JSON.parse(JSON.stringify(q));
      cp.id = (cp.id || 'quest') + '_copy';
      cp.title = (cp.title || 'Quest') + ' (Copy)';
      cur.quests.splice(PROG_UI.qIdx + 1, 0, cp);
      PROG_UI.qIdx += 1;
      rerender();
    };
    const delB = $('#pqDelBtn');
    if (delB) delB.onclick = () => {
      cur.quests.splice(PROG_UI.qIdx, 1);
      PROG_UI.qIdx = Math.max(0, PROG_UI.qIdx - 1);
      rerender();
    };
    const addObj = $('#pqAddObjBtn');
    if (addObj) addObj.onclick = () => {
      q.objectives.push({ type: 'kill_zombie', targetClass: '', count: 5, label: '', pos: '', radius: 25 });
      rerender();
    };
    root.querySelectorAll('[data-pqo-del]').forEach(b => b.onclick = () => { q.objectives.splice(+b.dataset.pqoDel, 1); rerender(); });
    const addRi = $('#pqAddRewItemBtn');
    if (addRi) addRi.onclick = () => { q.reward.items.push({ classname: 'BandageDressing', count: 1 }); rerender(); };
    root.querySelectorAll('[data-pqri-del]').forEach(b => b.onclick = () => { q.reward.items.splice(+b.dataset.pqriDel, 1); rerender(); });
  }

  function renderProgBp(obj) {
    const d = mergeProgBp(obj);
    const xs = d.xpSources;
    const tierCards = d.tiers.map((tr, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <b>${t('plg.prog.bp.tier')} #${Number(tr.level)}</b>
          <button type="button" class="btn sm danger" data-pbp-del="${i}">×</button>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.prog.bp.lvl')}</label><input type="number" min="1" max="100" data-pbp-lvl="${i}" value="${Number(tr.level)}"></div>
          <div class="field"><label>${t('plg.prog.bp.ttitle')}</label><input type="text" data-pbp-ttl="${i}" value="${esc(tr.title)}"></div>
          <div class="field"><label>${t('plg.prog.r.cur')}</label><input type="number" min="0" data-pbp-cur="${i}" value="${Number(tr.reward.currency)}"></div>
          <div class="field"><label>${t('plg.prog.r.skBr')}</label><select data-pbp-sk="${i}">${skillSelectOptions(tr.reward.skillBranch)}</select></div>
          <div class="field"><label>${t('plg.prog.r.skXp')}</label><input type="number" min="0" step="5" data-pbp-skxp="${i}" value="${Number(tr.reward.skillXp)}"></div>
          <div class="field full"><label>${t('plg.prog.bp.item1')}</label><input type="text" class="mono" list="plgClassList" data-pbp-icls="${i}" value="${esc((tr.reward.items[0] && tr.reward.items[0].classname) || '')}"></div>
          <div class="field"><label>${t('plg.prog.bp.cnt1')}</label><input type="number" min="1" max="999" data-pbp-icnt="${i}" value="${Number((tr.reward.items[0] && tr.reward.items[0].count) ?? 1)}"></div>
        </div>
      </div>`).join('');

    return `
      <h3 style="margin:0 0 8px">${t('plg.prog.sec.bp')}</h3>
      <div class="form">
        <div class="field"><label>${t('plg.prog.bp.sid')}</label><input type="text" class="mono" id="pbSid" value="${esc(d.seasonId)}"></div>
        <div class="field"><label>${t('plg.prog.bp.sname')}</label><input type="text" id="pbSname" value="${esc(d.seasonName)}"></div>
        <div class="field"><label>${t('plg.prog.bp.sdate')}</label><input type="text" class="mono" id="pbSdate" value="${esc(d.startDate)}"></div>
        <div class="field"><label>${t('plg.prog.bp.edate')}</label><input type="text" class="mono" id="pbEdate" value="${esc(d.endDate)}"></div>
        <div class="field"><label>${t('plg.prog.bp.maxLvl')}</label><input type="number" min="5" max="100" id="pbMaxL" value="${Number(d.maxLevel)}"></div>
        <div class="field"><label>${t('plg.prog.bp.xpLvl')}</label><input type="number" min="50" step="50" id="pbXpL" value="${Number(d.xpPerLevel)}"></div>
        <div class="field"><label>${t('plg.prog.bp.xpStep')}</label><input type="number" min="0" step="25" id="pbXpS" value="${Number(d.xpStepPerLevel)}"></div>
      </div>
      <h4 style="margin:14px 0 6px">${t('plg.prog.bp.sources')}</h4>
      <div class="form">
        <div class="field"><label>${t('plg.prog.xp.zmb')}</label><input type="number" min="0" id="pxZmb" value="${Number(xs.zombieKillXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.ani')}</label><input type="number" min="0" id="pxAni" value="${Number(xs.animalKillXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.ai')}</label><input type="number" min="0" id="pxAi" value="${Number(xs.aiKillXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.ply')}</label><input type="number" min="0" id="pxPly" value="${Number(xs.playerKillXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.cr')}</label><input type="number" min="0" id="pxCr" value="${Number(xs.craftXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.hrv')}</label><input type="number" min="0" id="pxHrv" value="${Number(xs.harvestXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.fsh')}</label><input type="number" min="0" id="pxFsh" value="${Number(xs.fishXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.skn')}</label><input type="number" min="0" id="pxSkn" value="${Number(xs.skinXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.trd')}</label><input type="number" min="0" id="pxTrd" value="${Number(xs.tradeXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.evt')}</label><input type="number" min="0" id="pxEvt" value="${Number(xs.eventLootXp)}"></div>
        <div class="field"><label>${t('plg.prog.xp.time')}</label><input type="number" min="0" id="pxTime" value="${Number(xs.playtimePer10MinXp)}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('plg.prog.bp.tiers')} (${d.tiers.length})</h3>
        <button type="button" class="btn sm filled" id="pbAddTierBtn">${t('plg.prog.bp.addTier')}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">${tierCards}</div>`;
  }

  function wireProgBp(root, obj, onChange) {
    let cur = mergeProgBp(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderProgBp(cur);
      wireProgBp(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const read = () => {
      cur.seasonId = $('#pbSid').value.trim();
      cur.seasonName = $('#pbSname').value;
      cur.startDate = $('#pbSdate').value.trim();
      cur.endDate = $('#pbEdate').value.trim();
      cur.maxLevel = Math.min(100, Math.max(5, parseInt($('#pbMaxL').value, 10) || 20));
      cur.xpPerLevel = Math.max(50, parseInt($('#pbXpL').value, 10) || 1000);
      cur.xpStepPerLevel = Math.max(0, parseInt($('#pbXpS').value, 10) || 100);

      cur.xpSources.zombieKillXp = Math.max(0, parseInt($('#pxZmb').value, 10) || 0);
      cur.xpSources.animalKillXp = Math.max(0, parseInt($('#pxAni').value, 10) || 0);
      cur.xpSources.aiKillXp = Math.max(0, parseInt($('#pxAi').value, 10) || 0);
      cur.xpSources.playerKillXp = Math.max(0, parseInt($('#pxPly').value, 10) || 0);
      cur.xpSources.craftXp = Math.max(0, parseInt($('#pxCr').value, 10) || 0);
      cur.xpSources.harvestXp = Math.max(0, parseInt($('#pxHrv').value, 10) || 0);
      cur.xpSources.fishXp = Math.max(0, parseInt($('#pxFsh').value, 10) || 0);
      cur.xpSources.skinXp = Math.max(0, parseInt($('#pxSkn').value, 10) || 0);
      cur.xpSources.tradeXp = Math.max(0, parseInt($('#pxTrd').value, 10) || 0);
      cur.xpSources.eventLootXp = Math.max(0, parseInt($('#pxEvt').value, 10) || 0);
      cur.xpSources.playtimePer10MinXp = Math.max(0, parseInt($('#pxTime').value, 10) || 0);

      root.querySelectorAll('[data-pbp-lvl]').forEach(el => { const tr = cur.tiers[+el.dataset.pbpLvl]; if (tr) tr.level = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-pbp-ttl]').forEach(el => { const tr = cur.tiers[+el.dataset.pbpTtl]; if (tr) tr.title = el.value; });
      root.querySelectorAll('[data-pbp-cur]').forEach(el => { const tr = cur.tiers[+el.dataset.pbpCur]; if (tr) tr.reward.currency = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-pbp-sk]').forEach(el => { const tr = cur.tiers[+el.dataset.pbpSk]; if (tr) tr.reward.skillBranch = el.value; });
      root.querySelectorAll('[data-pbp-skxp]').forEach(el => { const tr = cur.tiers[+el.dataset.pbpSkxp]; if (tr) tr.reward.skillXp = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-pbp-icls]').forEach(el => {
        const i = +el.dataset.pbpIcls;
        const tr = cur.tiers[i];
        if (!tr) return;
        const cls = el.value.trim();
        const cntEl = root.querySelector(`[data-pbp-icnt="${i}"]`);
        const cnt = Math.max(1, parseInt(cntEl ? cntEl.value : '1', 10) || 1);
        tr.reward.items = cls ? [{ classname: cls, count: cnt }] : [];
      });
      root.querySelectorAll('[data-pbp-icnt]').forEach(el => {
        const tr = cur.tiers[+el.dataset.pbpIcnt];
        if (tr && tr.reward.items[0]) tr.reward.items[0].count = Math.max(1, parseInt(el.value, 10) || 1);
      });
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addT = $('#pbAddTierBtn');
    if (addT) addT.onclick = () => {
      const n = cur.tiers.length + 1;
      cur.tiers.push({ level: n, title: 'Tier ' + n, reward: { currency: 200, battlePassXp: 0, skillBranch: '', skillXp: 0, items: [] } });
      rerender();
    };
    root.querySelectorAll('[data-pbp-del]').forEach(b => b.onclick = () => { cur.tiers.splice(+b.dataset.pbpDel, 1); rerender(); });
  }

  function renderProgEvents(obj) {
    const d = mergeProgEvents(obj);
    if (PROG_UI.evIdx >= d.events.length) PROG_UI.evIdx = Math.max(0, d.events.length - 1);
    const ev = d.events[PROG_UI.evIdx] || null;

    const cards = d.events.map((e, i) => {
      const sch = e.scheduleType === 'weekly' ? `W${e.dayOfWeek}` : `${String(e.startDay).padStart(2, '0')}.${String(e.startMonth).padStart(2, '0')}-${String(e.endDay).padStart(2, '0')}.${String(e.endMonth).padStart(2, '0')}`;
      return `<button type="button" class="plg-craft-item ${i === PROG_UI.evIdx ? 'on' : ''}" data-pev-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(e.name || e.id)}</b>
          ${e.forceActive ? `<span class="tag ok">FORCE</span>` : `<span class="tag">${esc(sch)}</span>`}
        </div>
        <div class="dim mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(e.id)} · x${Number(e.xpMultiplier)} XP</div>
      </button>`;
    }).join('');

    let det = `<div class="empty">${t('plg.prog.ev.pick')}</div>`;
    if (ev) {
      const days = [0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${ev.dayOfWeek === n ? 'selected' : ''}>${esc(t('plg.eco.day.' + n) || ('Day ' + n))}</option>`).join('');
      const lootRows = (ev.lootPool || []).map((lp, idx) => `
        <div class="plg-craft-drop">
          <div class="row" style="gap:6px;min-width:0">
            <input type="text" class="mono" list="plgClassList" data-pvl-cls="${idx}" value="${esc(lp.classname)}" placeholder="Classname" style="flex:1;min-width:0">
            ${lp.classname ? `<span class="tag mono" data-cls="${esc(lp.classname)}">?</span>` : ''}
          </div>
          <input type="number" min="1" max="1000" data-pvl-w="${idx}" value="${Number(lp.weight)}" title="${esc(t('plg.craft.drop.weight'))}">
          <input type="number" min="1" max="50" data-pvl-min="${idx}" value="${Number(lp.minCount)}" title="${esc(t('plg.craft.drop.min'))}">
          <input type="number" min="1" max="50" data-pvl-max="${idx}" value="${Number(lp.maxCount)}" title="${esc(t('plg.craft.drop.max'))}">
          <button type="button" class="btn sm danger" data-pvl-del="${idx}">×</button>
        </div>`).join('');

      det = `
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px">
          <b class="mono">${esc(ev.id || 'event')}</b>
          <button type="button" class="btn sm danger" id="pevDelBtn">${t('plg.craft.del')}</button>
        </div>
        <div class="form">
          <div class="field"><label>${t('plg.prog.ev.id')}</label><input type="text" class="mono" id="pevId" value="${esc(ev.id)}"></div>
          <div class="field"><label>${t('plg.prog.ev.name')}</label><input type="text" id="pevName" value="${esc(ev.name)}"></div>
          <div class="field full"><label>${t('plg.prog.ev.desc')}</label><input type="text" id="pevDesc" value="${esc(ev.description)}"></div>
          <div class="field check"><input type="checkbox" id="pevEn" ${ev.enabled ? 'checked' : ''}><label for="pevEn">${t('plg.prog.ev.en')}</label></div>
          <div class="field check"><input type="checkbox" id="pevForce" ${ev.forceActive ? 'checked' : ''}><label for="pevForce">${t('plg.prog.ev.force')}</label></div>
          <div class="field check"><input type="checkbox" id="pevAnn" ${ev.announceOnStart ? 'checked' : ''}><label for="pevAnn">${t('plg.prog.ev.ann')}</label></div>
          <div class="field"><label>${t('plg.prog.ev.sch')}</label><select id="pevSch"><option value="annual" ${ev.scheduleType === 'annual' ? 'selected' : ''}>annual</option><option value="weekly" ${ev.scheduleType === 'weekly' ? 'selected' : ''}>weekly</option></select></div>
          <div class="field"><label>${t('plg.prog.ev.sm')}</label><input type="number" min="1" max="12" id="pevSm" value="${Number(ev.startMonth)}"></div>
          <div class="field"><label>${t('plg.prog.ev.sd')}</label><input type="number" min="1" max="31" id="pevSd" value="${Number(ev.startDay)}"></div>
          <div class="field"><label>${t('plg.prog.ev.em')}</label><input type="number" min="1" max="12" id="pevEm" value="${Number(ev.endMonth)}"></div>
          <div class="field"><label>${t('plg.prog.ev.ed')}</label><input type="number" min="1" max="31" id="pevEd" value="${Number(ev.endDay)}"></div>
          <div class="field"><label>${t('plg.prog.ev.dow')}</label><select id="pevDow">${days}</select></div>
          <div class="field"><label>${t('plg.prog.ev.sh')}</label><input type="number" min="0" max="23" id="pevSh" value="${Number(ev.startHourUtc)}"></div>
          <div class="field"><label>${t('plg.prog.ev.eh')}</label><input type="number" min="0" max="23" id="pevEh" value="${Number(ev.endHourUtc)}"></div>
          <div class="field"><label>${t('plg.prog.ev.xpM')}</label><input type="number" step="0.05" min="0.5" max="10" id="pevXpM" value="${Number(ev.xpMultiplier)}"></div>
          <div class="field"><label>${t('plg.prog.ev.thirst')}</label><input type="number" step="1" min="0" max="100" id="pevThirst" value="${Number(ev.extraThirstPerMin)}"></div>
          <div class="field"><label>${t('plg.prog.ev.obj')}</label><input type="text" class="mono" list="plgClassList" id="pevObj" value="${esc(ev.spawnObjectClass)}"></div>
          <div class="field full"><label>${t('plg.prog.ev.pts')}</label><textarea rows="3" class="mono" id="pevPts">${esc((ev.spawnPoints || []).join('\n'))}</textarea></div>
        </div>
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.prog.ev.loot')}</b>
          <button type="button" class="btn sm" id="pevAddLootBtn">${t('plg.craft.mn.addDrop')}</button>
        </div>
        <div class="plg-craft-drop dim" style="font-size:11px;margin-bottom:4px">
          <span>${t('plg.craft.drop.cls')}</span><span>${t('plg.craft.drop.weight')}</span><span>${t('plg.craft.drop.min')}</span><span>${t('plg.craft.drop.max')}</span><span></span>
        </div>
        <div>${lootRows}</div>`;
    }

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.prog.sec.events')} (${d.events.length})</h3>
        <button type="button" class="btn sm filled" id="pevAddBtn">${t('plg.prog.ev.add')}</button>
      </div>
      <div class="plg-craft-wrap">
        <div class="plg-craft-list">${cards}</div>
        <div class="plg-craft-det">${det}</div>
      </div>`;
  }

  function wireProgEvents(root, obj, onChange) {
    let cur = mergeProgEvents(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderProgEvents(cur);
      wireProgEvents(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const addEv = $('#pevAddBtn');
    if (addEv) addEv.onclick = () => {
      cur.events.push({
        id: 'event_' + (cur.events.length + 1), name: 'New Seasonal Event', description: '',
        enabled: true, forceActive: false, scheduleType: 'annual',
        startMonth: 1, startDay: 1, endMonth: 1, endDay: 7, dayOfWeek: 6, startHourUtc: 0, endHourUtc: 23,
        xpMultiplier: 1.25, extraThirstPerMin: 0, spawnObjectClass: 'Vatra_Event_GiftBox', spawnPoints: [], lootPool: [], announceOnStart: true,
      });
      PROG_UI.evIdx = cur.events.length - 1;
      rerender();
    };
    root.querySelectorAll('[data-pev-pick]').forEach(b => b.onclick = () => { PROG_UI.evIdx = +b.dataset.pevPick; rerender(); });

    const ev = cur.events[PROG_UI.evIdx];
    if (!ev) return;

    const read = () => {
      ev.id = $('#pevId').value.trim();
      ev.name = $('#pevName').value;
      ev.description = $('#pevDesc').value;
      ev.enabled = $('#pevEn').checked;
      ev.forceActive = $('#pevForce').checked;
      ev.announceOnStart = $('#pevAnn').checked;
      ev.scheduleType = $('#pevSch').value;
      ev.startMonth = Math.min(12, Math.max(1, parseInt($('#pevSm').value, 10) || 1));
      ev.startDay = Math.min(31, Math.max(1, parseInt($('#pevSd').value, 10) || 1));
      ev.endMonth = Math.min(12, Math.max(1, parseInt($('#pevEm').value, 10) || 1));
      ev.endDay = Math.min(31, Math.max(1, parseInt($('#pevEd').value, 10) || 1));
      ev.dayOfWeek = Math.min(6, Math.max(0, parseInt($('#pevDow').value, 10) || 0));
      ev.startHourUtc = Math.min(23, Math.max(0, parseInt($('#pevSh').value, 10) || 0));
      ev.endHourUtc = Math.min(23, Math.max(0, parseInt($('#pevEh').value, 10) || 23));
      ev.xpMultiplier = Math.min(10, Math.max(0.5, parseFloat($('#pevXpM').value) || 1.0));
      ev.extraThirstPerMin = Math.max(0, parseFloat($('#pevThirst').value) || 0);
      ev.spawnObjectClass = $('#pevObj').value.trim();
      ev.spawnPoints = String($('#pevPts').value || '').split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);

      root.querySelectorAll('[data-pvl-cls]').forEach(el => { const lp = ev.lootPool[+el.dataset.pvlCls]; if (lp) lp.classname = el.value.trim(); });
      root.querySelectorAll('[data-pvl-w]').forEach(el => { const lp = ev.lootPool[+el.dataset.pvlW]; if (lp) lp.weight = Math.max(1, parseInt(el.value, 10) || 10); });
      root.querySelectorAll('[data-pvl-min]').forEach(el => { const lp = ev.lootPool[+el.dataset.pvlMin]; if (lp) lp.minCount = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-pvl-max]').forEach(el => { const lp = ev.lootPool[+el.dataset.pvlMax]; if (lp) lp.maxCount = Math.max(1, parseInt(el.value, 10) || 1); });
      onChange(cur);
    };
    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select, .plg-craft-det textarea').forEach(el => { el.onchange = read; el.oninput = read; });

    const delEv = $('#pevDelBtn');
    if (delEv) delEv.onclick = () => { cur.events.splice(PROG_UI.evIdx, 1); PROG_UI.evIdx = Math.max(0, PROG_UI.evIdx - 1); rerender(); };
    const addLp = $('#pevAddLootBtn');
    if (addLp) addLp.onclick = () => { ev.lootPool.push({ classname: 'Vatra_Event_GiftBox', minCount: 1, maxCount: 1, weight: 20 }); rerender(); };
    root.querySelectorAll('[data-pvl-del]').forEach(b => b.onclick = () => { ev.lootPool.splice(+b.dataset.pvlDel, 1); rerender(); });
  }

  window.VATRA_PLUGINS.Progression = {
    titleKey: 'plg.prog.title',
    files: ['config.json', 'quests.json', 'battlepass.json', 'events.json'],
    defaults(file) {
      if (file === 'quests.json') return progQuestsDefaults();
      if (file === 'battlepass.json') return progBpDefaults();
      if (file === 'events.json') return progEventsDefaults();
      return progConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'quests.json') return renderProgQuests(obj);
      if (file === 'battlepass.json') return renderProgBp(obj);
      if (file === 'events.json') return renderProgEvents(obj);
      return renderProgConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'quests.json') return wireProgQuests(root, obj, onChange);
      if (file === 'battlepass.json') return wireProgBp(root, obj, onChange);
      if (file === 'events.json') return wireProgEvents(root, obj, onChange);
      return wireProgConfig(root, obj, onChange);
    },
  };

  function pluginFiles(pl, renderer) {
    const seen = new Set();
    const out = [];
    const push = f => {
      const k = String(f || '').trim();
      if (!k) return;
      const low = k.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
      out.push(k);
    };
    if (renderer && Array.isArray(renderer.files)) renderer.files.forEach(push);
    if (pl && Array.isArray(pl.configFiles)) pl.configFiles.forEach(push);
    if (!out.length) out.push('config.json');
    return out;
  }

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
    const renderer = window.VATRA_PLUGINS[pl.id] || null;
    const files = pluginFiles(pl, renderer);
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

    $$('[data-plg]').forEach(b => b.onclick = () => {
      P.selected = b.dataset.plg;
      const pl = list.find(x => x.id === P.selected);
      P.file = pluginFiles(pl, window.VATRA_PLUGINS[P.selected] || null)[0];
      renderList();
      loadConfig();
    });
  }

  function renderEmptyEditor() {
    $('#plgEditor').innerHTML = `<div class="empty">${t('plg.pick')}</div>`;
  }

  /* ---------------- Render Plugin Editor ---------------- */
  function renderEditor(pl, res) {
    const renderer = window.VATRA_PLUGINS[pl.id] || null;
    const files = pluginFiles(pl, renderer);
    const online = !!(P.data && P.data.bridge && P.data.bridge.online);

    let parsed = null;
    let parseErr = null;
    if (P.raw.trim()) {
      try { parsed = JSON.parse(P.raw); }
      catch (e) { parseErr = e.message; }
    } else if (renderer && renderer.defaults) {
      const defObj = typeof renderer.defaults === 'function' ? renderer.defaults(P.file) : renderer.defaults;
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
        ? renderer.render(parsed, () => {}, P.file)
        : `<textarea class="plg-json" id="plgRawArea" spellcheck="false">${esc(P.raw || '{\n  "schemaVersion": 1\n}\n')}</textarea>`}</div>
      <div class="row mt" style="justify-content:flex-end;gap:8px">
        <button class="btn" id="plgSaveBtn">${t('plg.save')}</button>
        <button class="btn filled" id="plgSaveReloadBtn" ${online ? '' : 'disabled'}>${t('plg.saveReload')}</button>
      </div>`;

    if (useVisual) {
      renderer.wire($('#plgBody'), parsed || { schemaVersion: 1 }, next => {
        P.raw = JSON.stringify(next, null, 2) + '\n';
      }, P.file);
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
