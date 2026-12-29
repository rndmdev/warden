// Warden - @WardenBridge & modular Vatra plugins config editor
'use strict';
(() => {
  window.VATRA_PLUGINS = window.VATRA_PLUGINS || {};

  const P = { data: null, selected: null, file: 'config.json', mode: 'visual', raw: '', loading: false };

  /* ---------------- Modular plugin renderers (extensible by future plugins) ---------------- */
  window.VATRA_PLUGINS.Core = {
    titleKey: 'plg.core.title',
    files: ['config.json'],
    defaults: { schemaVersion: 1, debugMode: false, autosaveIntervalSec: 300, defaultLanguage: 'uk', playerDamage: true, playerRobbery: true, enabledModules: [] },
    render(obj, onChange) {
      const d = obj || {};
      const langOpts = [['uk', 'Українська'], ['en', 'English']]
        .map(([v, l]) => `<option value="${v}" ${(d.defaultLanguage || 'uk') === v ? 'selected' : ''}>${l}</option>`).join('');
      return `<div class="form">
        <div class="field full check"><input type="checkbox" id="plgCoreDbg" ${d.debugMode ?? d.debug ? 'checked' : ''}><label for="plgCoreDbg">${t('plg.core.debug')}</label></div>
        <div class="field"><label for="plgCoreAuto">${t('plg.core.autosave')}</label><input type="number" id="plgCoreAuto" min="30" max="3600" value="${Number(d.autosaveIntervalSec ?? 300)}"></div>
        <div class="field"><label for="plgCoreLang">${t('plg.core.lang')}</label><select id="plgCoreLang">${langOpts}</select></div>
        <div class="field full check"><input type="checkbox" id="plgCorePvp" ${d.playerDamage ?? true ? 'checked' : ''}><label for="plgCorePvp">${t('plg.core.pvp')}</label></div>
        <div class="field full check"><input type="checkbox" id="plgCoreRob" ${d.playerRobbery ?? true ? 'checked' : ''}><label for="plgCoreRob">${t('plg.core.rob')}</label></div>
      </div>
      <div class="dim mt" style="font-size:12px">${t('plg.core.schema')}: <span class="mono">${Number(d.schemaVersion ?? 1)}</span></div>`;
    },
    wire(root, obj, onChange) {
      const read = () => {
        const next = Object.assign({ schemaVersion: 1, enabledModules: [] }, obj || {});
        delete next.debug;
        delete next.currencyName;
        delete next.startingBalance;
        next.debugMode = $('#plgCoreDbg').checked;
        next.autosaveIntervalSec = Math.max(30, parseInt($('#plgCoreAuto').value, 10) || 300);
        next.defaultLanguage = $('#plgCoreLang').value || 'uk';
        next.playerDamage = $('#plgCorePvp').checked;
        next.playerRobbery = $('#plgCoreRob').checked;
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
      schemaVersion: 3,
      hud: {
        enabled: true,
        hideVanillaRightHud: true,
        hideVanillaStamina: true,
        embedStance: true,
        showNumbers: true,
        alwaysShowGasFilter: true,
        opacity: 0.88,
        scale: 1.0,
        rightOffsetX: 30,
        rightOffsetY: 56,
        leftOffsetX: 30,
        leftOffsetY: 56,
        statsSyncIntervalMs: 500,
        modules: {
          gasFilter: true, chemProtection: false, armor: true,
          water: true, food: true, temperature: true,
          blood: true, health: true, stamina: true, stomach: true,
        },
      },
      tooltips: {
        enabled: true, language: 'uk', showWeight: true, showSlots: true, showConditionPct: true,
        showQuantity: true, showTemperature: true, showProtection: true, showNutrition: true,
      },
    };
  }

  function mergeUi(obj) {
    const def = uiDefaults();
    const src = obj || {};
    const hud = Object.assign({}, def.hud, src.hud || {});
    hud.modules = Object.assign({}, def.hud.modules, (src.hud && src.hud.modules) || {});
    const tooltips = Object.assign({}, def.tooltips, src.tooltips || {});
    // Sections without fields in this editor (loading screen) are kept as they are in the file
    return Object.assign({}, src, { schemaVersion: Number(src.schemaVersion ?? def.schemaVersion), hud, tooltips });
  }

  function parseSlotList(val, fallback) {
    const arr = String(val || '').split(',').map(s => s.trim()).filter(Boolean);
    return arr.length ? arr : fallback;
  }

  function uiTranslationsDefaults() {
    return { schemaVersion: 1, items: [] };
  }

  function mergeUiTranslations(obj) {
    const src = obj || {};
    const items = Array.isArray(src.items)
      ? src.items.map(it => ({
        classname: String((it && it.classname) || ''),
        name: String((it && it.name) || ''),
        desc: String((it && it.desc) || ''),
      }))
      : [];
    return { schemaVersion: Number(src.schemaVersion ?? 1), items };
  }

  function renderUiConfig(obj) {
    const d = mergeUi(obj);
    const h = d.hud;
    const tt = d.tooltips;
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

    const lang = tt.language === 'en' ? 'en' : 'uk';

    return `
      <h3 style="margin:0 0 8px">${t('plg.ui.sec.hud')}</h3>
      <div class="form">
        <div class="field full check"><input type="checkbox" id="uiHudEn" ${h.enabled ? 'checked' : ''}><label for="uiHudEn">${t('plg.ui.hud.enabled')}</label></div>
        <div class="field check"><input type="checkbox" id="uiHudHideR" ${h.hideVanillaRightHud ? 'checked' : ''}><label for="uiHudHideR">${t('plg.ui.hud.hideR')}</label></div>
        <div class="field check"><input type="checkbox" id="uiHudHideS" ${h.hideVanillaStamina ? 'checked' : ''}><label for="uiHudHideS">${t('plg.ui.hud.hideS')}</label></div>
        <div class="field check"><input type="checkbox" id="uiHudEmbedStance" ${h.embedStance ? 'checked' : ''}><label for="uiHudEmbedStance">${t('plg.ui.hud.embedStance')}</label></div>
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
        <div class="field check"><input type="checkbox" id="uiTtEn" ${tt.enabled ? 'checked' : ''}><label for="uiTtEn">${t('plg.ui.tt.enabled')}</label></div>
        <div class="field"><label for="uiTtLang">${t('plg.ui.tt.lang')}</label><select id="uiTtLang"><option value="uk" ${lang === 'uk' ? 'selected' : ''}>${t('plg.ui.tt.lang.uk')}</option><option value="en" ${lang === 'en' ? 'selected' : ''}>${t('plg.ui.tt.lang.en')}</option></select></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;margin:8px 0 16px">${ttBoxes}</div>`;
  }

  function wireUiConfig(root, obj, onChange) {
    const read = () => {
      const cur = mergeUi(obj);
      cur.hud.enabled = $('#uiHudEn').checked;
      cur.hud.hideVanillaRightHud = $('#uiHudHideR').checked;
      cur.hud.hideVanillaStamina = $('#uiHudHideS').checked;
      cur.hud.embedStance = $('#uiHudEmbedStance').checked;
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
      cur.tooltips.language = $('#uiTtLang').value === 'en' ? 'en' : 'uk';
      root.querySelectorAll('[data-uitt]').forEach(el => {
        cur.tooltips[el.dataset.uitt] = el.checked;
      });

      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => {
      el.onchange = read;
      el.oninput = read;
    });
  }

  function renderUiTranslations(obj) {
    const cur = mergeUiTranslations(obj);
    const rows = cur.items.map((it, i) => `
      <div class="plg-tr-row" style="display:grid;grid-template-columns:minmax(140px,1fr) minmax(140px,1fr) minmax(180px,2fr) auto;gap:6px;align-items:center;margin-bottom:6px">
        <input type="text" class="mono" list="plgClassList" data-uitr-cls="${i}" value="${esc(it.classname)}" placeholder="Vatra_Food_Borscht">
        <input type="text" data-uitr-name="${i}" value="${esc(it.name)}" placeholder="${t('plg.ui.tr.name')}">
        <input type="text" data-uitr-desc="${i}" value="${esc(it.desc)}" placeholder="${t('plg.ui.tr.desc')}">
        <button type="button" class="btn sm" data-uitr-del="${i}" title="Remove">×</button>
      </div>`).join('');

    return `
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">${t('plg.ui.tr.title')}</h3>
        <button type="button" class="btn sm" id="uiTrAddBtn">${t('plg.ui.tr.add')}</button>
      </div>
      <div class="dim" style="font-size:12px;margin-bottom:10px">${t('plg.ui.tr.hint')}</div>
      ${cur.items.length ? `
        <div class="plg-tr-head dim" style="display:grid;grid-template-columns:minmax(140px,1fr) minmax(140px,1fr) minmax(180px,2fr) 34px;gap:6px;font-size:11px;margin-bottom:4px">
          <span>${t('plg.ui.tr.cls')}</span>
          <span>${t('plg.ui.tr.name')}</span>
          <span>${t('plg.ui.tr.desc')}</span>
          <span></span>
        </div>
        <div>${rows}</div>
      ` : `<div class="empty">${t('plg.ui.tr.empty')}</div>`}`;
  }

  function wireUiTranslations(root, obj, onChange) {
    let cur = mergeUiTranslations(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderUiTranslations(cur);
      wireUiTranslations(root, cur, onChange);
    };

    root.querySelectorAll('[data-uitr-cls]').forEach(el => {
      const i = +el.dataset.uitrCls;
      el.oninput = () => { cur.items[i].classname = el.value.trim(); onChange(cur); };
    });
    root.querySelectorAll('[data-uitr-name]').forEach(el => {
      const i = +el.dataset.uitrName;
      el.oninput = () => { cur.items[i].name = el.value; onChange(cur); };
    });
    root.querySelectorAll('[data-uitr-desc]').forEach(el => {
      const i = +el.dataset.uitrDesc;
      el.oninput = () => { cur.items[i].desc = el.value; onChange(cur); };
    });
    root.querySelectorAll('[data-uitr-del]').forEach(btn => {
      btn.onclick = () => { cur.items.splice(+btn.dataset.uitrDel, 1); rerender(); };
    });
    const addBtn = root.querySelector('#uiTrAddBtn');
    if (addBtn) {
      addBtn.onclick = () => { cur.items.push({ classname: '', name: '', desc: '' }); rerender(); };
    }
    wireClassAutocomplete(root);
  }

  window.VATRA_PLUGINS.UI = {
    titleKey: 'plg.ui.title',
    files: ['config.json', 'translations_uk.json'],
    defaults(file) { return file === 'translations_uk.json' ? uiTranslationsDefaults() : uiDefaults(); },
    render(obj, onChange, file) { return file === 'translations_uk.json' ? renderUiTranslations(obj) : renderUiConfig(obj); },
    wire(root, obj, onChange, file) { return file === 'translations_uk.json' ? wireUiTranslations(root, obj, onChange) : wireUiConfig(root, obj, onChange); },
  };

  /* ---------------- Vatra Tweaks (sorting, quick loot, vehicles) ---------------- */
  const TWEAKS_FLAGS = {
    inv: ['enablePickupPriority', 'enableSortHotkey', 'enableSortButton', 'enableDropAllButton', 'enableTakeAllButton', 'combineStacks'],
    loot: ['enableQuickLoot', 'enableQuickUnload'],
    car: ['enableVehicleCamera', 'enableFlipVehicle'],
  };
  const TWEAKS_NUMS = {
    inv: [['takeAllRadius', 0.5, 4, 0.5]],
    loot: [['quickLootRange', 1, 4, 0.5], ['quickUnloadRange', 0.5, 4, 0.5], ['quickLootStepSec', 0.05, 2, 0.05], ['quickLootQueue', 1, 60, 1]],
    car: [['cameraMaxCloser', 0, 3, 0.5], ['cameraMaxFarther', 0, 15, 0.5], ['cameraStep', 0.1, 3, 0.1], ['flipDelaySec', 0, 60, 1], ['flipCooldownSec', 1, 3600, 1]],
  };

  function tweaksDefaults() {
    return {
      schemaVersion: 1,
      enablePickupPriority: true, enableSortHotkey: true, enableSortButton: true,
      enableDropAllButton: true, enableTakeAllButton: true, combineStacks: true, takeAllRadius: 2,
      enableQuickLoot: true, quickLootRange: 2.5,
      enableQuickUnload: true, quickUnloadRange: 2, quickLootStepSec: 0.25, quickLootQueue: 30,
      enableVehicleCamera: true, cameraMaxCloser: 1.5, cameraMaxFarther: 6, cameraStep: 0.5,
      enableFlipVehicle: true, flipDelaySec: 5, flipCooldownSec: 30,
      containerOrder: ['Vest', 'Body', 'Legs', 'Back'],
      categoryRoutes: [
        { category: 'Medical', containers: ['Body', 'Vest', 'Legs', 'Back'] },
        { category: 'Ammo', containers: ['Vest', 'Legs', 'Body', 'Back'] },
        { category: 'Food', containers: ['Back', 'Body', 'Legs', 'Vest'] },
        { category: 'Tools', containers: ['Legs', 'Back', 'Body', 'Vest'] },
        { category: 'Misc', containers: ['Back', 'Legs', 'Body', 'Vest'] },
      ],
    };
  }

  function mergeTweaks(obj) {
    const def = tweaksDefaults();
    const next = Object.assign({}, def, obj || {});
    if (!Array.isArray(next.containerOrder) || !next.containerOrder.length) next.containerOrder = def.containerOrder;
    if (!Array.isArray(next.categoryRoutes) || !next.categoryRoutes.length) next.categoryRoutes = def.categoryRoutes;
    return next;
  }

  window.VATRA_PLUGINS.Tweaks = {
    titleKey: 'plg.tweaks.title',
    files: ['config.json'],
    defaults() { return tweaksDefaults(); },
    render(obj) {
      const d = mergeTweaks(obj);
      const block = id => `
        ${TWEAKS_FLAGS[id].map(k => `<div class="field check"><input type="checkbox" id="plgTw_${k}" ${d[k] ? 'checked' : ''}><label for="plgTw_${k}">${t('plg.tweaks.' + k)}</label></div>`).join('')}
        ${TWEAKS_NUMS[id].map(([k, min, max, step]) => `<div class="field"><label for="plgTw_${k}">${t('plg.tweaks.' + k)}</label><input type="number" id="plgTw_${k}" min="${min}" max="${max}" step="${step}" value="${Number(d[k])}"></div>`).join('')}`;
      const routes = UI_ROUTE_CATS.map(cat => {
        const r = d.categoryRoutes.find(x => x && x.category === cat);
        return `<div class="field"><label for="plgTwR_${cat}">${t('plg.tweaks.cat.' + cat)}</label><input type="text" class="mono" id="plgTwR_${cat}" data-twroute="${cat}" value="${esc(((r && r.containers) || d.containerOrder).join(', '))}"></div>`;
      }).join('');
      return `
        <h3 style="margin:0 0 8px">${t('plg.tweaks.sec.inv')}</h3>
        <div class="form">${block('inv')}
          <div class="field full"><label for="plgTw_order">${t('plg.tweaks.order')}</label><input type="text" class="mono" id="plgTw_order" value="${esc(d.containerOrder.join(', '))}"></div>
          ${routes}
        </div>
        <div class="dim mt" style="font-size:12px">${t('plg.tweaks.slotsHint')}</div>
        <h3 style="margin:16px 0 8px">${t('plg.tweaks.sec.loot')}</h3>
        <div class="form">${block('loot')}</div>
        <h3 style="margin:16px 0 8px">${t('plg.tweaks.sec.car')}</h3>
        <div class="form">${block('car')}</div>
        <div class="dim mt" style="font-size:12px">${t('plg.tweaks.keysHint')}</div>`;
    },
    wire(root, obj, onChange) {
      const def = tweaksDefaults();
      const read = () => {
        const next = mergeTweaks(obj);
        Object.values(TWEAKS_FLAGS).flat().forEach(k => { next[k] = root.querySelector('#plgTw_' + k).checked; });
        Object.values(TWEAKS_NUMS).flat().forEach(([k, min, max]) => {
          const n = parseFloat(root.querySelector('#plgTw_' + k).value);
          next[k] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def[k];
        });
        next.containerOrder = parseSlotList(root.querySelector('#plgTw_order').value, def.containerOrder);
        const extra = next.categoryRoutes.filter(r => r && !UI_ROUTE_CATS.includes(r.category));
        next.categoryRoutes = [...root.querySelectorAll('[data-twroute]')]
          .map(el => ({ category: el.dataset.twroute, containers: parseSlotList(el.value, next.containerOrder.slice()) }))
          .concat(extra);
        onChange(next);
      };
      root.querySelectorAll('input').forEach(el => el.addEventListener('input', read));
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
        <div class="plg-cards-2" style="margin-bottom:14px">${cards}</div>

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
    'Vatra_CoffeeMachine', 'Vatra_CoffeeMachine_Kit', 'Vatra_CoffeeVendingMachine',
    'Vatra_MashBarrel', 'Vatra_MashBarrel_Kit', 'Vatra_MoonshineStill', 'Vatra_MoonshineStill_Kit',
    'Vatra_Smokehouse', 'Vatra_Smokehouse_Kit', 'Vatra_Coffee_Roasted', 'Vatra_GlassJar',
    'Vatra_Mash_Blanche', 'Vatra_Mash_NonStop', 'Vatra_Mash_Jameson', 'Vatra_Mash_Chivas', 'Vatra_Mash_DidoviySam',
    'Vatra_Crop_Hops', 'Vatra_Crop_Coffee', 'Vatra_Crop_Barley', 'Vatra_Crop_Herbs',
    'Vatra_Seeds_Hops', 'Vatra_Seeds_Coffee', 'Vatra_Seeds_Barley', 'Vatra_Seeds_Herbs',
    'Vatra_SeedsPack_Hops', 'Vatra_SeedsPack_Coffee', 'Vatra_SeedsPack_Barley', 'Vatra_SeedsPack_Herbs',
    'Vatra_Food_Borscht', 'Vatra_Food_MushroomSoup', 'Vatra_Food_FishSoup',
    'Vatra_Food_SmokedSausage', 'Vatra_Food_HunterSausage', 'Vatra_Food_GarlicSausage',
    'Vatra_Food_SmokedFish', 'Vatra_Food_Jerky',
    'Vatra_Food_Tushonka', 'Vatra_Food_CannedFish', 'Vatra_Food_VegStewCan', 'Vatra_Food_BerryJam',
    'Vatra_Drink_Blanche', 'Vatra_Drink_NonStopStalker', 'Vatra_Drink_Jameson',
    'Vatra_Drink_Chivas', 'Vatra_Drink_DidoviySam', 'Vatra_Drink_CraftCoffee',
    'Battery9V', 'GlassBottle', 'Tomato', 'GreenBellPepper', 'Potato', 'Zucchini', 'Plum', 'Honey', 'Lard', 'Pot', 'WaterBottle',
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
  const MED_STATIONS = [...CRAFT_STATIONS]; // same stations, but Vatra_Med recipes have no modules
  // Tools mounted on the workbench; recipe.modules lists the ones a recipe needs
  const CRAFT_MODULES = ['Vatra_Module_Vise', 'Vatra_Module_Grinder', 'Vatra_Module_DrillPress', 'Vatra_Module_SewingMachine', 'Vatra_Module_SolderingStation'];
  const CRAFT_DEFAULT_MODULES = {
    craft_pickaxe: 'Vatra_Module_Vise', craft_sledgehammer: 'Vatra_Module_Vise', craft_nailbox: 'Vatra_Module_Vise',
    craft_precision_gear: 'Vatra_Module_DrillPress', craft_whetstone: 'Vatra_Module_Grinder', craft_circuit_board: 'Vatra_Module_SolderingStation',
  };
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
    const d = craftRecipesBase();
    d.recipes.forEach(r => { r.modules = CRAFT_DEFAULT_MODULES[r.id] ? [CRAFT_DEFAULT_MODULES[r.id]] : []; });
    return d;
  }

  function craftRecipesBase() {
    return {
      schemaVersion: 2,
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
      schemaVersion: 2,
      tools: ['Pickaxe', 'SledgeHammer'],
      strikeDurationSec: 4.0,
      toolWearPercent: 15.0,
      strikesPerNode: 1,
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
    // fields the editor does not know (variants, newer mod versions) must survive a save
    return {
      ...src,
      schemaVersion: Number(src.schemaVersion ?? (Array.isArray(src.recipes) ? 1 : 2)),
      recipes: list.map(r => ({
        ...r,
        id: String((r && r.id) || ''),
        name: String((r && r.name) || ''),
        category: String((r && r.category) || 'General'),
        station: String((r && r.station) || 'workbench'),
        craftTimeSec: Number((r && r.craftTimeSec) ?? 4),
        minSkillId: String((r && r.minSkillId) || ''),
        minSkillLevel: Number((r && r.minSkillLevel) ?? 0),
        xpSkillId: String((r && r.xpSkillId) || 'survival'),
        xpReward: Number((r && r.xpReward) ?? 20),
        ingredients: Array.isArray(r && r.ingredients) ? r.ingredients.map(i => ({ ...i, classname: String((i && i.classname) || ''), count: Number((i && i.count) ?? 1), consume: i && i.consume !== undefined ? !!i.consume : true })) : [],
        results: Array.isArray(r && r.results) ? r.results.map(x => ({ ...x, classname: String((x && x.classname) || ''), count: Number((x && x.count) ?? 1) })) : [],
      })),
    };
  }

  function mergeCraftMining(obj) {
    const def = craftMiningDefaults();
    const src = obj || {};
    const nodes = Array.isArray(src.oreNodes) ? src.oreNodes : def.oreNodes;
    // toolDamagePerStrike (HP) was replaced by toolWearPercent in Vatra_Crafting 0.4.0
    const { toolDamagePerStrike, ...rest } = src;
    return {
      ...rest,
      schemaVersion: Number(src.schemaVersion ?? 1),
      tools: Array.isArray(src.tools) ? src.tools.map(String) : def.tools.slice(),
      strikeDurationSec: Number(src.strikeDurationSec ?? def.strikeDurationSec),
      toolWearPercent: Number(src.toolWearPercent ?? def.toolWearPercent),
      strikesPerNode: Number(src.strikesPerNode ?? def.strikesPerNode),
      respawnCooldownSec: Number(src.respawnCooldownSec ?? def.respawnCooldownSec),
      allowVanillaRocks: src.allowVanillaRocks !== undefined ? !!src.allowVanillaRocks : true,
      miningXpSkillId: String(src.miningXpSkillId ?? 'strength'),
      miningXpReward: Number(src.miningXpReward ?? 15),
      oreNodes: nodes.map(n => ({
        ...n,
        nodeType: String((n && n.nodeType) || 'mixed'),
        drops: Array.isArray(n && n.drops) ? n.drops.map(d => ({
          ...d,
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

  // Only the workbench has slots for modules; a leftover list on another station stays visible so it can be cleared
  function craftModulesHtml(r, stations) {
    if (stations !== CRAFT_STATIONS) return '';
    const have = Array.isArray(r.modules) ? r.modules.map(String).filter(Boolean) : [];
    if (r.station !== 'workbench' && !have.length) return '';
    const all = CRAFT_MODULES.concat(have.filter(m => !CRAFT_MODULES.includes(m)));
    const label = m => CRAFT_MODULES.includes(m) ? t('plg.craft.mod.' + m.replace('Vatra_Module_', '')) : `<span class="mono">${esc(m)}</span>`;
    return `
        <b style="display:block;font-size:13px;margin:12px 0 2px">${t('plg.craft.modules')}</b>
        <div class="dim" style="font-size:12px;margin-bottom:6px">${t('plg.craft.modulesHint')}</div>
        <div class="row" style="gap:6px 14px;flex-wrap:wrap">
          ${all.map(m => `<label class="row" style="gap:5px;flex-wrap:nowrap;font-size:13px;cursor:pointer" title="${esc(m)}"><input type="checkbox" data-cr-mod="${esc(m)}" ${have.includes(m) ? 'checked' : ''}><span>${label(m)}</span></label>`).join('')}
        </div>`;
  }

  function craftVariantsHtml(r) {
    if (!Array.isArray(r.variants) || !r.variants.length) return '';
    return `
        <b style="display:block;font-size:13px;margin:12px 0 2px">${t('plg.craft.variants')}</b>
        <div class="dim" style="font-size:12px;margin-bottom:6px">${t('plg.craft.variantsHint')}</div>
        <div class="row" style="gap:6px;flex-wrap:wrap">${r.variants.map(v => `<span class="tag">${esc((v && (v.label || v.name || v.id)) || '—')}</span>`).join('')}</div>`;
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
        ${craftModulesHtml(r, stations)}
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.craft.ingredients')}</b>
          <button type="button" class="btn sm" id="crAddIngBtn">${t('plg.craft.addIng')}</button>
        </div>
        ${ingRows || `<div class="dim" style="font-size:12px;margin-bottom:8px">—</div>`}
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.craft.results')}</b>
          <button type="button" class="btn sm" id="crAddResBtn">${t('plg.craft.addRes')}</button>
        </div>
        ${resRows || `<div class="dim" style="font-size:12px">—</div>`}
        ${craftVariantsHtml(r)}`;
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
      const mods = root.querySelectorAll('[data-cr-mod]');
      if (mods.length) r.modules = [...mods].filter(el => el.checked).map(el => el.dataset.crMod);
      onChange(cur);
    };

    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select').forEach(el => {
      el.onchange = readActive;
      el.oninput = readActive;
    });
    const stEl = $('#crRSt');
    if (stEl) stEl.onchange = () => { readActive(); rerender(); }; // the module block depends on the station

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
        <div class="field"><label>${t('plg.craft.mn.dmg')}</label><input type="number" step="1" min="0" max="100" id="mnDmg" value="${Number(d.toolWearPercent)}"></div>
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
      cur.toolWearPercent = Math.min(100, Math.max(0, parseFloat($('#mnDmg').value) || 0));
      cur.strikesPerNode = Math.min(50, Math.max(1, parseInt($('#mnStrikes').value, 10) || 1));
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
      <div class="plg-cards-2">${cards}</div>`;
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
      <div class="plg-cards-2">${cards}</div>`;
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
      schemaVersion: 2,
      enabled: true,
      enableDiseases: true,
      enableLacerations: true,
      enableBulletWounds: true,
      enableMicroscopeCrafting: true,
      showStatusHud: true,
      showStatusNotifications: true,
      useSkillsIntegration: true,
      hudOffsetX: 30,
      hudOffsetY: 129,
      tickIntervalSec: 5,
      interactionDistanceMeters: 4.0,
      microscopeLifetimeSec: 3888000,
      tabletPowerMult: 1.0,
      injectorPowerMult: 1.0,
      medicalContainerWhitelist: ['Vatra_Tab_', 'Vatra_Sol_', 'Vatra_Inj_', 'Vatra_SurgicalKit', 'Vatra_FieldSurgicalKit', 'BandageDressing', 'Rag', 'SalineBag', 'SalineBagIV', 'BloodBagEmpty', 'BloodBagFull', 'BloodBagIV', 'StartKitIV', 'BloodTestKit', 'Epinephrine', 'Morphine', 'AntiChemInjector', 'PainkillerTablets', 'CharcoalTablets', 'TetracyclineAntibiotics', 'PurificationTablets', 'VitaminBottle', 'ChelatingTablets', 'DisinfectantAlcohol', 'DisinfectantSpray', 'IodineTincture', 'Thermometer', 'Splint', 'SewingKit', 'Heatpack'],
    };
  }

  function medChemZoneDefaults() {
    return {
      agentsPerSec: 5,
      stage1Threshold: 1,
      stage2Threshold: 100,
      stage3Threshold: 400,
      dieOffPerSec: 0.1,
      stage1SelfRecovers: true,
      graceSecNoMask: 0,
      graceSecEmptyMask: 0,
      extraHpLossPerMin: 0,
      extraBloodLossPerMin: 0,
      enableGasBleeding: true,
      bleedIntervalMinSec: 13,
      bleedIntervalMaxSec: 18,
    };
  }

  function medDiseasesDefaults() {
    return {
      schemaVersion: 2,
      chemZone: medChemZoneDefaults(),
      diseases: [
        { id: 'flu', name: 'Influenza', enabled: true, stage2DelaySec: 720, stage1CureItem: 'Vatra_Tab_Antiviral', stage2CureItem: 'Vatra_Inj_Antiviral', contractionChancePct: 18, stage1DrainMult: 1.0, stage2HpLossPerMin: 2.5, stage2BloodLossPerMin: 30, stage2ShockLossPerMin: 3, recoveryImmunitySec: 600, selfRecovers: true, selfRecoverySec: 300, stage2ChancePct: 10, stage2Condition: 'cold_or_hungry' },
        { id: 'salmonella', name: 'Salmonella', enabled: true, stage2DelaySec: 660, stage1CureItem: 'Vatra_Tab_Sorbent', stage2CureItem: 'Vatra_Inj_Gastro', contractionChancePct: 25, stage1DrainMult: 1.2, stage2HpLossPerMin: 3.5, stage2BloodLossPerMin: 50, stage2ShockLossPerMin: 5, recoveryImmunitySec: 540, selfRecovers: true, selfRecoverySec: 360, stage2ChancePct: 20, stage2Condition: 'thirsty_or_hungry' },
        { id: 'cholera', name: 'Cholera', enabled: true, stage2DelaySec: 1200, stage1CureItem: 'Vatra_Tab_Sorbent', stage2CureItem: 'Vatra_Inj_Gastro', contractionChancePct: 25, stage1DrainMult: 1.3, stage2HpLossPerMin: 4.0, stage2BloodLossPerMin: 60, stage2ShockLossPerMin: 6, recoveryImmunitySec: 540, selfRecovers: false, selfRecoverySec: 0, stage2ChancePct: 100, stage2Condition: 'always' },
        { id: 'sepsis', name: 'Wound Sepsis', enabled: true, stage2DelaySec: 1200, stage1CureItem: 'Vatra_Tab_Antibiotic', stage2CureItem: 'Vatra_Inj_Sepsis', contractionChancePct: 25, stage1DrainMult: 1.1, stage2HpLossPerMin: 5.0, stage2BloodLossPerMin: 110, stage2ShockLossPerMin: 8, recoveryImmunitySec: 480, selfRecovers: false, selfRecoverySec: 0, stage2ChancePct: 100, stage2Condition: 'always' },
        { id: 'toxic', name: 'Toxic Poisoning', enabled: true, stage2DelaySec: 600, stage1CureItem: 'Vatra_Tab_Antitoxin', stage2CureItem: 'Vatra_Inj_Antidote', contractionChancePct: 30, stage1DrainMult: 1.2, stage2HpLossPerMin: 5.5, stage2BloodLossPerMin: 130, stage2ShockLossPerMin: 7, recoveryImmunitySec: 480, selfRecovers: true, selfRecoverySec: 0, stage2ChancePct: 100, stage2Condition: 'vanilla' },
        { id: 'z_virus', name: 'Z-Virus', enabled: true, stage2DelaySec: 1800, stage1CureItem: 'Vatra_Tab_Suppressant', stage2CureItem: 'Vatra_Inj_CureZ', contractionChancePct: 3, stage1DrainMult: 1.2, stage2HpLossPerMin: 7.0, stage2BloodLossPerMin: 160, stage2ShockLossPerMin: 9, recoveryImmunitySec: 900, selfRecovers: false, selfRecoverySec: 0, stage2ChancePct: 100, stage2Condition: 'always' },
      ],
    };
  }

  function medWoundsDefaults() {
    return {
      schemaVersion: 2,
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
      dirtyBandageSepsisPct: 10,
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
    const cz = Object.assign(medChemZoneDefaults(), (obj && obj.chemZone) || {});
    const conds = ['always', 'cold_or_hungry', 'thirsty_or_hungry', 'vanilla', 'never'];
    const cards = `<div class="plg-cards-2">` + list.map(d => {
      const id = esc(d.id);
      const curCond = d.stage2Condition || 'always';
      const condOpts = conds.map(c => `<option value="${c}" ${curCond === c ? 'selected' : ''}>${t('plg.med.d.cond.' + c)}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600"><input type="checkbox" data-ds-en="${id}" ${d.enabled ? 'checked' : ''}><span>${esc(d.name)}</span></label>
          <span class="tag mono">${id}</span>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.med.d.s2sec')}</label><input type="number" min="60" max="7200" data-ds-s2="${id}" value="${Number(d.stage2DelaySec ?? 720)}"></div>
          <div class="field"><label>${t('plg.med.d.chance')}</label><input type="number" min="0" max="100" step="0.5" data-ds-ch="${id}" value="${Number(d.contractionChancePct ?? 20)}"></div>
          <div class="field"><label>${t('plg.med.d.tab')}</label><input type="text" class="mono" data-ds-t="${id}" value="${esc(d.stage1CureItem || '')}"></div>
          <div class="field"><label>${t('plg.med.d.inj')}</label><input type="text" class="mono" data-ds-i="${id}" value="${esc(d.stage2CureItem || '')}"></div>
          <div class="field"><label>${t('plg.med.d.hp')}</label><input type="number" step="0.5" min="0" data-ds-hp="${id}" value="${Number(d.stage2HpLossPerMin ?? 4)}"></div>
          <div class="field"><label>${t('plg.med.d.bld')}</label><input type="number" step="10" min="0" data-ds-bl="${id}" value="${Number(d.stage2BloodLossPerMin ?? 100)}"></div>
          <div class="field check"><input type="checkbox" id="dsSr_${id}" data-ds-sr="${id}" ${d.selfRecovers ? 'checked' : ''}><label for="dsSr_${id}">${t('plg.med.d.selfRec')}</label></div>
          <div class="field"><label>${t('plg.med.d.selfRecSec')}</label><input type="number" min="0" max="7200" data-ds-srsec="${id}" value="${Number(d.selfRecoverySec ?? 0)}"></div>
          <div class="field"><label>${t('plg.med.d.s2Chance')}</label><input type="number" min="0" max="100" step="1" data-ds-s2ch="${id}" value="${Number(d.stage2ChancePct ?? 100)}"></div>
          <div class="field"><label>${t('plg.med.d.s2Cond')}</label><select data-ds-s2cond="${id}">${condOpts}</select></div>
        </div>
      </div>`;
    }).join('') + `</div>`;
    const czHtml = `
      <h3 style="margin:16px 0 8px">${t('plg.med.sec.chem')}</h3>
      <div class="form">
        <div class="field"><label>${t('plg.med.cz.agentsPerSec')}</label><input type="number" step="0.1" min="0" max="50" id="mczRate" value="${Number(cz.agentsPerSec)}"></div>
        <div class="field"><label>${t('plg.med.cz.dieOff')}</label><input type="number" step="0.05" min="0" max="10" id="mczDie" value="${Number(cz.dieOffPerSec)}"></div>
        <div class="field"><label>${t('plg.med.cz.thr1')}</label><input type="number" min="1" max="500" id="mczT1" value="${Number(cz.stage1Threshold)}"></div>
        <div class="field"><label>${t('plg.med.cz.thr2')}</label><input type="number" min="2" max="500" id="mczT2" value="${Number(cz.stage2Threshold)}"></div>
        <div class="field"><label>${t('plg.med.cz.thr3')}</label><input type="number" min="3" max="500" id="mczT3" value="${Number(cz.stage3Threshold)}"></div>
        <div class="field check"><input type="checkbox" id="mczS1Rec" ${cz.stage1SelfRecovers ? 'checked' : ''}><label for="mczS1Rec">${t('plg.med.cz.s1SelfRec')}</label></div>
        <div class="field"><label>${t('plg.med.cz.graceNoMask')}</label><input type="number" min="0" max="600" id="mczGN" value="${Number(cz.graceSecNoMask)}"></div>
        <div class="field"><label>${t('plg.med.cz.graceEmpty')}</label><input type="number" min="0" max="600" id="mczGE" value="${Number(cz.graceSecEmptyMask)}"></div>
        <div class="field"><label>${t('plg.med.cz.extraHp')}</label><input type="number" step="0.5" min="0" max="60" id="mczHp" value="${Number(cz.extraHpLossPerMin)}"></div>
        <div class="field"><label>${t('plg.med.cz.extraBld')}</label><input type="number" step="10" min="0" max="1000" id="mczBld" value="${Number(cz.extraBloodLossPerMin)}"></div>
        <div class="field check"><input type="checkbox" id="mczGasBleed" ${cz.enableGasBleeding ? 'checked' : ''}><label for="mczGasBleed">${t('plg.med.cz.bleed')}</label></div>
        <div class="field"><label>${t('plg.med.cz.bleedMin')}</label><input type="number" step="1" min="2" max="120" id="mczBMin" value="${Number(cz.bleedIntervalMinSec)}"></div>
        <div class="field"><label>${t('plg.med.cz.bleedMax')}</label><input type="number" step="1" min="2" max="180" id="mczBMax" value="${Number(cz.bleedIntervalMaxSec)}"></div>
      </div>`;
    return cards + czHtml;
  }

  function wireMedDiseases(root, obj, onChange) {
    const cur = (obj && Array.isArray(obj.diseases) && obj.diseases.length) ? obj : medDiseasesDefaults();
    if (!cur.chemZone) cur.chemZone = medChemZoneDefaults();
    const byId = {}; cur.diseases.forEach(d => { if (d && d.id) byId[d.id] = d; });
    const read = () => {
      root.querySelectorAll('[data-ds-en]').forEach(el => { if (byId[el.dataset.dsEn]) byId[el.dataset.dsEn].enabled = el.checked; });
      root.querySelectorAll('[data-ds-s2]').forEach(el => { if (byId[el.dataset.dsS2]) byId[el.dataset.dsS2].stage2DelaySec = Math.max(60, parseInt(el.value, 10) || 720); });
      root.querySelectorAll('[data-ds-ch]').forEach(el => { if (byId[el.dataset.dsCh]) byId[el.dataset.dsCh].contractionChancePct = Math.min(100, Math.max(0, parseFloat(el.value) || 0)); });
      root.querySelectorAll('[data-ds-t]').forEach(el => { if (byId[el.dataset.dsT]) byId[el.dataset.dsT].stage1CureItem = el.value.trim(); });
      root.querySelectorAll('[data-ds-i]').forEach(el => { if (byId[el.dataset.dsI]) byId[el.dataset.dsI].stage2CureItem = el.value.trim(); });
      root.querySelectorAll('[data-ds-hp]').forEach(el => { if (byId[el.dataset.dsHp]) byId[el.dataset.dsHp].stage2HpLossPerMin = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-ds-bl]').forEach(el => { if (byId[el.dataset.dsBl]) byId[el.dataset.dsBl].stage2BloodLossPerMin = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-ds-sr]').forEach(el => { if (byId[el.dataset.dsSr]) byId[el.dataset.dsSr].selfRecovers = el.checked; });
      root.querySelectorAll('[data-ds-srsec]').forEach(el => { if (byId[el.dataset.dsSrsec]) byId[el.dataset.dsSrsec].selfRecoverySec = Math.min(7200, Math.max(0, parseInt(el.value, 10) || 0)); });
      root.querySelectorAll('[data-ds-s2ch]').forEach(el => { if (byId[el.dataset.dsS2ch]) byId[el.dataset.dsS2ch].stage2ChancePct = Math.min(100, Math.max(0, parseFloat(el.value) || 0)); });
      root.querySelectorAll('[data-ds-s2cond]').forEach(el => { if (byId[el.dataset.dsS2cond]) byId[el.dataset.dsS2cond].stage2Condition = el.value || 'always'; });

      const cz = Object.assign(medChemZoneDefaults(), cur.chemZone || {});
      cz.agentsPerSec = Math.min(50, Math.max(0, parseFloat($('#mczRate').value) || 0));
      cz.dieOffPerSec = Math.min(10, Math.max(0, parseFloat($('#mczDie').value) || 0));
      cz.stage1Threshold = Math.min(500, Math.max(1, parseInt($('#mczT1').value, 10) || 1));
      cz.stage2Threshold = Math.min(500, Math.max(cz.stage1Threshold + 1, parseInt($('#mczT2').value, 10) || 100));
      cz.stage3Threshold = Math.min(500, Math.max(cz.stage2Threshold + 1, parseInt($('#mczT3').value, 10) || 400));
      cz.stage1SelfRecovers = $('#mczS1Rec').checked;
      cz.graceSecNoMask = Math.min(600, Math.max(0, parseInt($('#mczGN').value, 10) || 0));
      cz.graceSecEmptyMask = Math.min(600, Math.max(0, parseInt($('#mczGE').value, 10) || 0));
      cz.extraHpLossPerMin = Math.min(60, Math.max(0, parseFloat($('#mczHp').value) || 0));
      cz.extraBloodLossPerMin = Math.min(1000, Math.max(0, parseFloat($('#mczBld').value) || 0));
      cz.enableGasBleeding = $('#mczGasBleed').checked;
      cz.bleedIntervalMinSec = Math.min(120, Math.max(2, parseFloat($('#mczBMin').value) || 13));
      cz.bleedIntervalMaxSec = Math.min(180, Math.max(cz.bleedIntervalMinSec, parseFloat($('#mczBMax').value) || 18));
      cur.chemZone = cz;
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });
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
      if (file === 'med_recipes.json') return renderCraftingRecipes(obj, MED_STATIONS);
      return renderMedConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'diseases.json') return wireMedDiseases(root, obj, onChange);
      if (file === 'wounds.json') return wireMedWounds(root, obj, onChange);
      if (file === 'med_recipes.json') return wireCraftingRecipes(root, obj, onChange, MED_STATIONS);
      return wireMedConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra_Homestead v0.2.0 (Physical Cooking, Canning, Smokehouse, Coffee, Brewing & Vending) ---------------- */
  const HS_METHODS = ['pot', 'pan', 'canning', 'smokehouse', 'mash', 'still'];
  const HS_UI = { idx: 0, q: '', method: 'all' };

  function hsConfigDefaults() {
    return {
      schemaVersion: 2,
      enabled: true,
      enableFarmingOverrides: true,
      enablePhysicalCooking: true,
      enableWaterBathCanning: true,
      enableSmokehouse: true,
      enableCoffeeMachine: true,
      enableCoffeeVending: true,
      enableBrewing: true,
      enableAlcoholEffects: true,
      useSkillsIntegration: true,
      interactionDistanceMeters: 4.0,
      stationLifetimeSec: 3888000,
      foodEffectMult: 1.0,
      drinkEffectMult: 1.0,
      alcoholDecayPerMin: 15.0,
      showNotifications: true,
      coffeeRoastTimeSec: 15.0,
      coffeeBrewWaterMl: 250,
      coffeeMaxBeans: 20,
      coffeeMaxWaterMl: 2000,
      canningTimeSec: 25.0,
      canningMinWaterMl: 250,
      returnEmptyJarOnEat: true,
      smokehouseDurationSec: 360,
      smokehouseRequireIgniter: false,
      mashMaxWaterMl: 2000,
      requireEmptyBottleToPour: true,
    };
  }

  function hsVendingDefaults() {
    return {
      schemaVersion: 1,
      defaultPrice: 80,
      currencyName: 'Vatra',
      defaultDrinkClass: 'Vatra_Drink_CraftCoffee',
      machines: [
        { id: 'klen_coffee', name: 'Гора Клен · Кавовий автомат', enabled: false, pos: '11450.0 342.0 11360.0', ori: '0 0 0', price: 80, drinkClassname: 'Vatra_Drink_CraftCoffee' },
        { id: 'gm_coffee', name: 'Зелена Гора · Кавовий автомат', enabled: false, pos: '3706.0 402.0 5985.0', ori: '90 0 0', price: 80, drinkClassname: 'Vatra_Drink_CraftCoffee' },
      ],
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
        <div class="field check"><input type="checkbox" id="hsCook" ${d.enablePhysicalCooking ? 'checked' : ''}><label for="hsCook">${t('plg.hs.enCook')}</label></div>
        <div class="field check"><input type="checkbox" id="hsCan" ${d.enableWaterBathCanning ? 'checked' : ''}><label for="hsCan">${t('plg.hs.enCan')}</label></div>
        <div class="field check"><input type="checkbox" id="hsSmoke" ${d.enableSmokehouse ? 'checked' : ''}><label for="hsSmoke">${t('plg.hs.enSmoke')}</label></div>
        <div class="field check"><input type="checkbox" id="hsCoffeeM" ${d.enableCoffeeMachine ? 'checked' : ''}><label for="hsCoffeeM">${t('plg.hs.enCoffeeM')}</label></div>
        <div class="field check"><input type="checkbox" id="hsVend" ${d.enableCoffeeVending ? 'checked' : ''}><label for="hsVend">${t('plg.hs.enVend')}</label></div>
        <div class="field check"><input type="checkbox" id="hsBrew" ${d.enableBrewing ? 'checked' : ''}><label for="hsBrew">${t('plg.hs.enBrew')}</label></div>
        <div class="field check"><input type="checkbox" id="hsAlc" ${d.enableAlcoholEffects ? 'checked' : ''}><label for="hsAlc">${t('plg.hs.enAlc')}</label></div>
        <div class="field check"><input type="checkbox" id="hsSk" ${d.useSkillsIntegration ? 'checked' : ''}><label for="hsSk">${t('plg.hs.skills')}</label></div>
        <div class="field check"><input type="checkbox" id="hsNotif" ${d.showNotifications ? 'checked' : ''}><label for="hsNotif">${t('plg.hs.notif')}</label></div>
        <div class="field check"><input type="checkbox" id="hsJarRet" ${d.returnEmptyJarOnEat ? 'checked' : ''}><label for="hsJarRet">${t('plg.hs.jarRet')}</label></div>
        <div class="field check"><input type="checkbox" id="hsSmIgn" ${d.smokehouseRequireIgniter ? 'checked' : ''}><label for="hsSmIgn">${t('plg.hs.smIgn')}</label></div>
        <div class="field check"><input type="checkbox" id="hsReqBtl" ${d.requireEmptyBottleToPour ? 'checked' : ''}><label for="hsReqBtl">${t('plg.hs.reqBtl')}</label></div>
        <div class="field"><label for="hsDist">${t('plg.hs.dist')}</label><input type="number" step="0.5" min="1.5" max="15" id="hsDist" value="${Number(d.interactionDistanceMeters)}"></div>
        <div class="field"><label for="hsLife">${t('plg.hs.life')}</label><input type="number" step="3600" min="3600" max="31536000" id="hsLife" value="${Number(d.stationLifetimeSec)}"></div>
        <div class="field"><label for="hsFoodM">${t('plg.hs.foodMult')}</label><input type="number" step="0.1" min="0.1" max="5" id="hsFoodM" value="${Number(d.foodEffectMult)}"></div>
        <div class="field"><label for="hsDrkM">${t('plg.hs.drinkMult')}</label><input type="number" step="0.1" min="0.1" max="5" id="hsDrkM" value="${Number(d.drinkEffectMult)}"></div>
        <div class="field"><label for="hsAlcDec">${t('plg.hs.alcDecay')}</label><input type="number" step="1" min="1" max="100" id="hsAlcDec" value="${Number(d.alcoholDecayPerMin)}"></div>
        <div class="field"><label for="hsRoast">${t('plg.hs.roastSec')}</label><input type="number" step="1" min="3" max="180" id="hsRoast" value="${Number(d.coffeeRoastTimeSec)}"></div>
        <div class="field"><label for="hsBrewW">${t('plg.hs.brewWater')}</label><input type="number" step="50" min="50" max="1000" id="hsBrewW" value="${Number(d.coffeeBrewWaterMl)}"></div>
        <div class="field"><label for="hsMaxB">${t('plg.hs.maxBeans')}</label><input type="number" step="1" min="1" max="100" id="hsMaxB" value="${Number(d.coffeeMaxBeans)}"></div>
        <div class="field"><label for="hsMaxCW">${t('plg.hs.maxCoffeeW')}</label><input type="number" step="100" min="250" max="10000" id="hsMaxCW" value="${Number(d.coffeeMaxWaterMl)}"></div>
        <div class="field"><label for="hsCanSec">${t('plg.hs.canSec')}</label><input type="number" step="1" min="5" max="300" id="hsCanSec" value="${Number(d.canningTimeSec)}"></div>
        <div class="field"><label for="hsCanW">${t('plg.hs.canWater')}</label><input type="number" step="50" min="50" max="1500" id="hsCanW" value="${Number(d.canningMinWaterMl)}"></div>
        <div class="field"><label for="hsSmSec">${t('plg.hs.smSec')}</label><input type="number" step="15" min="15" max="7200" id="hsSmSec" value="${Number(d.smokehouseDurationSec)}"></div>
        <div class="field"><label for="hsMashW">${t('plg.hs.mashMaxW')}</label><input type="number" step="100" min="500" max="10000" id="hsMashW" value="${Number(d.mashMaxWaterMl)}"></div>
      </div>`;
  }

  function wireHsConfig(root, obj, onChange) {
    const read = () => {
      const cur = Object.assign(hsConfigDefaults(), obj || {});
      cur.schemaVersion = 2;
      cur.enabled = $('#hsEn').checked;
      cur.enableFarmingOverrides = $('#hsFarm').checked;
      cur.enablePhysicalCooking = $('#hsCook').checked;
      cur.enableWaterBathCanning = $('#hsCan').checked;
      cur.enableSmokehouse = $('#hsSmoke').checked;
      cur.enableCoffeeMachine = $('#hsCoffeeM').checked;
      cur.enableCoffeeVending = $('#hsVend').checked;
      cur.enableBrewing = $('#hsBrew').checked;
      cur.enableAlcoholEffects = $('#hsAlc').checked;
      cur.useSkillsIntegration = $('#hsSk').checked;
      cur.showNotifications = $('#hsNotif').checked;
      cur.returnEmptyJarOnEat = $('#hsJarRet').checked;
      cur.smokehouseRequireIgniter = $('#hsSmIgn').checked;
      cur.requireEmptyBottleToPour = $('#hsReqBtl').checked;
      cur.interactionDistanceMeters = Math.min(15, Math.max(1.5, parseFloat($('#hsDist').value) || 4));
      cur.stationLifetimeSec = Math.min(31536000, Math.max(3600, parseInt($('#hsLife').value, 10) || 3888000));
      cur.foodEffectMult = Math.min(5, Math.max(0.1, parseFloat($('#hsFoodM').value) || 1));
      cur.drinkEffectMult = Math.min(5, Math.max(0.1, parseFloat($('#hsDrkM').value) || 1));
      cur.alcoholDecayPerMin = Math.min(100, Math.max(1, parseFloat($('#hsAlcDec').value) || 15));
      cur.coffeeRoastTimeSec = Math.min(180, Math.max(3, parseFloat($('#hsRoast').value) || 15));
      cur.coffeeBrewWaterMl = Math.min(1000, Math.max(50, parseInt($('#hsBrewW').value, 10) || 250));
      cur.coffeeMaxBeans = Math.min(100, Math.max(1, parseInt($('#hsMaxB').value, 10) || 20));
      cur.coffeeMaxWaterMl = Math.min(10000, Math.max(250, parseInt($('#hsMaxCW').value, 10) || 2000));
      cur.canningTimeSec = Math.min(300, Math.max(5, parseFloat($('#hsCanSec').value) || 25));
      cur.canningMinWaterMl = Math.min(1500, Math.max(50, parseInt($('#hsCanW').value, 10) || 250));
      cur.smokehouseDurationSec = Math.min(7200, Math.max(15, parseInt($('#hsSmSec').value, 10) || 360));
      cur.mashMaxWaterMl = Math.min(10000, Math.max(500, parseInt($('#hsMashW').value, 10) || 2000));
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
      <div class="plg-cards-2">${cards}</div>`;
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
      <div class="plg-cards-2">${cards}</div>`;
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

  function mergeHsRecipes(obj) {
    const src = obj || {};
    const list = Array.isArray(src.recipes) ? src.recipes : [];
    return {
      schemaVersion: Number(src.schemaVersion ?? 2),
      recipes: list.map(r => ({
        id: String((r && r.id) || ''),
        name: String((r && r.name) || ''),
        category: String((r && r.category) || 'Soups'),
        method: String((r && r.method) || 'pot'),
        requireWater: !!(r && r.requireWater),
        waterMl: Number((r && r.waterMl) ?? 0),
        processTimeSec: Number((r && (r.processTimeSec ?? r.craftTimeSec)) ?? 15),
        minSkillId: String((r && r.minSkillId) || ''),
        minSkillLevel: Number((r && r.minSkillLevel) ?? 0),
        xpSkillId: String((r && r.xpSkillId) || 'survival'),
        xpReward: Number((r && r.xpReward) ?? 20),
        ingredients: Array.isArray(r && r.ingredients) ? r.ingredients.map(i => ({ classname: String((i && i.classname) || ''), count: Number((i && i.count) ?? 1), consume: i && i.consume !== undefined ? !!i.consume : true })) : [],
        results: Array.isArray(r && r.results) ? r.results.map(x => ({ classname: String((x && x.classname) || ''), count: Number((x && x.count) ?? 1) })) : [],
      })),
    };
  }

  function renderHsRecipes(obj) {
    const d = mergeHsRecipes(obj);
    const list = d.recipes;
    const q = HS_UI.q.trim().toLowerCase();
    const filtered = list.map((r, i) => ({ r, i })).filter(({ r }) => {
      if (HS_UI.method !== 'all' && r.method !== HS_UI.method) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)
        || (r.results || []).some(x => x.classname.toLowerCase().includes(q))
        || (r.ingredients || []).some(x => x.classname.toLowerCase().includes(q));
    });
    if (HS_UI.idx >= list.length) HS_UI.idx = Math.max(0, list.length - 1);
    if (filtered.length && !filtered.some(x => x.i === HS_UI.idx)) HS_UI.idx = filtered[0].i;
    const r = list[HS_UI.idx] || null;
    const mOpts = [['all', t('plg.hs.m.all')], ...HS_METHODS.map(m => [m, t('plg.hs.m.' + m)])]
      .map(([v, l]) => `<option value="${v}" ${HS_UI.method === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const cards = filtered.length ? filtered.map(({ r: item, i }) => {
      const resTxt = (item.results || []).map(x => `${x.count}× ${x.classname}`).join(', ') || '—';
      return `<button type="button" class="plg-craft-item ${i === HS_UI.idx ? 'on' : ''}" data-hsr-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.name || item.id || ('#' + (i + 1)))}</b>
          <span class="tag">${esc(t('plg.hs.m.' + item.method) || item.method)}</span>
        </div>
        <div class="dim mono" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(resTxt)} · ${Number(item.processTimeSec)}s</div>
      </button>`;
    }).join('') : `<div class="empty">${t('plg.craft.noRecipes')}</div>`;

    let detHtml = `<div class="empty">${t('plg.craft.pickRecipe')}</div>`;
    if (r) {
      const mSel = HS_METHODS.map(m => `<option value="${m}" ${r.method === m ? 'selected' : ''}>${esc(t('plg.hs.m.' + m))}</option>`).join('');
      const ingRows = (r.ingredients || []).map((ing, idx) => `
        <div class="plg-craft-sub" data-hsr-ing="${idx}">
          <input type="text" class="mono" list="plgClassList" data-hsi-cls="${idx}" value="${esc(ing.classname)}" placeholder="Classname">
          <input type="number" min="1" max="999" data-hsi-cnt="${idx}" value="${Number(ing.count)}">
          <label class="row" style="gap:4px;font-size:12px;cursor:pointer"><input type="checkbox" data-hsi-con="${idx}" ${ing.consume ? 'checked' : ''}><span>${t('plg.craft.consume')}</span></label>
          <button type="button" class="btn sm danger" data-hsi-del="${idx}">×</button>
        </div>`).join('');
      const resRows = (r.results || []).map((res, idx) => `
        <div class="plg-craft-res" data-hsr-res="${idx}">
          <input type="text" class="mono" list="plgClassList" data-hsres-cls="${idx}" value="${esc(res.classname)}" placeholder="Classname">
          <input type="number" min="1" max="999" data-hsres-cnt="${idx}" value="${Number(res.count)}">
          <button type="button" class="btn sm danger" data-hsres-del="${idx}">×</button>
        </div>`).join('');
      detHtml = `
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px">
          <b class="mono" style="font-size:13px">${esc(r.id || 'recipe')}</b>
          <div class="row" style="gap:6px">
            <button type="button" class="btn sm" id="hsrDupBtn">${t('plg.craft.dup')}</button>
            <button type="button" class="btn sm danger" id="hsrDelBtn">${t('plg.craft.del')}</button>
          </div>
        </div>
        <div class="form">
          <div class="field"><label>${t('plg.craft.r.id')}</label><input type="text" class="mono" id="hsrId" value="${esc(r.id)}"></div>
          <div class="field"><label>${t('plg.craft.r.name')}</label><input type="text" id="hsrName" value="${esc(r.name)}"></div>
          <div class="field"><label>${t('plg.craft.r.cat')}</label><input type="text" id="hsrCat" value="${esc(r.category)}"></div>
          <div class="field"><label>${t('plg.hs.r.method')}</label><select id="hsrMethod">${mSel}</select></div>
          <div class="field"><label>${t('plg.hs.r.time')}</label><input type="number" step="1" min="1" max="7200" id="hsrTime" value="${Number(r.processTimeSec)}"></div>
          <div class="field"><label>${t('plg.hs.r.waterMl')}</label><input type="number" step="50" min="0" max="5000" id="hsrWaterMl" value="${Number(r.waterMl)}"></div>
          <div class="field check full"><input type="checkbox" id="hsrReqWater" ${r.requireWater ? 'checked' : ''}><label for="hsrReqWater">${t('plg.hs.r.reqWater')}</label></div>
          <div class="field"><label>${t('plg.craft.r.minSkill')}</label><select id="hsrMinSk">${skillSelectOptions(r.minSkillId)}</select></div>
          <div class="field"><label>${t('plg.craft.r.minLv')}</label><input type="number" min="0" max="100" id="hsrMinLv" value="${Number(r.minSkillLevel)}"></div>
          <div class="field"><label>${t('plg.craft.r.xpSkill')}</label><select id="hsrXpSk">${skillSelectOptions(r.xpSkillId)}</select></div>
          <div class="field"><label>${t('plg.craft.r.xpRew')}</label><input type="number" min="0" max="5000" step="5" id="hsrXp" value="${Number(r.xpReward)}"></div>
        </div>
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.craft.ingredients')}</b>
          <button type="button" class="btn sm" id="hsrAddIngBtn">${t('plg.craft.addIng')}</button>
        </div>
        ${ingRows || `<div class="dim" style="font-size:12px;margin-bottom:8px">—</div>`}
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">${t('plg.craft.results')}</b>
          <button type="button" class="btn sm" id="hsrAddResBtn">${t('plg.craft.addRes')}</button>
        </div>
        ${resRows || `<div class="dim" style="font-size:12px">—</div>`}`;
    }

    return `
      <div class="row" style="gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <input type="text" id="hsrSearch" value="${esc(HS_UI.q)}" placeholder="${esc(t('plg.craft.search'))}" style="flex:1;min-width:160px">
        <select id="hsrMethodFilter" style="min-width:170px">${mOpts}</select>
        <button type="button" class="btn sm filled" id="hsrAddRecBtn">${t('plg.craft.addRecipe')}</button>
      </div>
      <div class="plg-craft-grid">
        <div class="plg-craft-list">${cards}</div>
        <div class="plg-craft-det">${detHtml}</div>
      </div>`;
  }

  function wireHsRecipes(root, obj, onChange) {
    let cur = mergeHsRecipes(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderHsRecipes(cur);
      wireHsRecipes(root, cur, onChange);
    };
    wireClassAutocomplete(root);

    const search = $('#hsrSearch');
    if (search) search.oninput = () => {
      HS_UI.q = search.value;
      const pos = search.selectionStart;
      root.innerHTML = renderHsRecipes(cur);
      wireHsRecipes(root, cur, onChange);
      const s2 = $('#hsrSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { } }
    };
    const mF = $('#hsrMethodFilter');
    if (mF) mF.onchange = () => { HS_UI.method = mF.value; rerender(); };
    const addRec = $('#hsrAddRecBtn');
    if (addRec) addRec.onclick = () => {
      const n = cur.recipes.length + 1;
      cur.recipes.push({
        id: 'hs_recipe_' + n, name: 'Новий рецепт ' + n, category: 'General',
        method: HS_UI.method === 'all' ? 'pot' : HS_UI.method,
        requireWater: false, waterMl: 0, processTimeSec: 20,
        minSkillId: '', minSkillLevel: 0, xpSkillId: 'survival', xpReward: 20,
        ingredients: [{ classname: 'Tomato', count: 1, consume: true }],
        results: [{ classname: 'Vatra_Food_Borscht', count: 1 }],
      });
      HS_UI.idx = cur.recipes.length - 1;
      rerender();
    };
    root.querySelectorAll('[data-hsr-pick]').forEach(b => b.onclick = () => {
      HS_UI.idx = parseInt(b.dataset.hsrPick, 10) || 0;
      rerender();
    });
    const r = cur.recipes[HS_UI.idx];
    if (!r) return;
    const read = () => {
      r.id = ($('#hsrId').value || '').trim();
      r.name = $('#hsrName').value || '';
      r.category = ($('#hsrCat').value || 'General').trim();
      r.method = $('#hsrMethod').value || 'pot';
      r.processTimeSec = Math.min(7200, Math.max(1, parseFloat($('#hsrTime').value) || 15));
      r.waterMl = Math.min(5000, Math.max(0, parseInt($('#hsrWaterMl').value, 10) || 0));
      r.requireWater = $('#hsrReqWater').checked;
      r.minSkillId = $('#hsrMinSk').value || '';
      r.minSkillLevel = Math.min(100, Math.max(0, parseInt($('#hsrMinLv').value, 10) || 0));
      r.xpSkillId = $('#hsrXpSk').value || '';
      r.xpReward = Math.min(5000, Math.max(0, parseFloat($('#hsrXp').value) || 0));
      root.querySelectorAll('[data-hsi-cls]').forEach(el => { if (r.ingredients[+el.dataset.hsiCls]) r.ingredients[+el.dataset.hsiCls].classname = el.value.trim(); });
      root.querySelectorAll('[data-hsi-cnt]').forEach(el => { if (r.ingredients[+el.dataset.hsiCnt]) r.ingredients[+el.dataset.hsiCnt].count = Math.min(999, Math.max(1, parseInt(el.value, 10) || 1)); });
      root.querySelectorAll('[data-hsi-con]').forEach(el => { if (r.ingredients[+el.dataset.hsiCon]) r.ingredients[+el.dataset.hsiCon].consume = el.checked; });
      root.querySelectorAll('[data-hsres-cls]').forEach(el => { if (r.results[+el.dataset.hsresCls]) r.results[+el.dataset.hsresCls].classname = el.value.trim(); });
      root.querySelectorAll('[data-hsres-cnt]').forEach(el => { if (r.results[+el.dataset.hsresCnt]) r.results[+el.dataset.hsresCnt].count = Math.min(999, Math.max(1, parseInt(el.value, 10) || 1)); });
      onChange(cur);
    };
    root.querySelectorAll('.plg-craft-det input, .plg-craft-det select').forEach(el => { el.onchange = read; el.oninput = read; });
    const dup = $('#hsrDupBtn');
    if (dup) dup.onclick = () => { const c = JSON.parse(JSON.stringify(r)); c.id = (c.id || 'recipe') + '_copy'; c.name = (c.name || 'Recipe') + ' (Copy)'; cur.recipes.splice(HS_UI.idx + 1, 0, c); HS_UI.idx += 1; rerender(); };
    const del = $('#hsrDelBtn');
    if (del) del.onclick = () => { cur.recipes.splice(HS_UI.idx, 1); HS_UI.idx = Math.max(0, HS_UI.idx - 1); rerender(); };
    const ai = $('#hsrAddIngBtn');
    if (ai) ai.onclick = () => { r.ingredients.push({ classname: '', count: 1, consume: true }); rerender(); };
    const ar = $('#hsrAddResBtn');
    if (ar) ar.onclick = () => { r.results.push({ classname: '', count: 1 }); rerender(); };
    root.querySelectorAll('[data-hsi-del]').forEach(b => b.onclick = () => { r.ingredients.splice(parseInt(b.dataset.hsiDel, 10), 1); rerender(); });
    root.querySelectorAll('[data-hsres-del]').forEach(b => b.onclick = () => { r.results.splice(parseInt(b.dataset.hsresDel, 10), 1); rerender(); });
  }

  function mergeHsVending(obj) {
    const def = hsVendingDefaults();
    const src = obj || {};
    const list = Array.isArray(src.machines) ? src.machines : def.machines;
    return {
      schemaVersion: Number(src.schemaVersion ?? 1),
      defaultPrice: Number(src.defaultPrice ?? def.defaultPrice),
      currencyName: String(src.currencyName || def.currencyName),
      defaultDrinkClass: String(src.defaultDrinkClass || def.defaultDrinkClass),
      machines: list.map(m => ({
        id: String((m && m.id) || ''),
        name: String((m && m.name) || ''),
        enabled: !!(m && m.enabled),
        pos: String((m && m.pos) || '0 0 0'),
        ori: String((m && m.ori) || '0 0 0'),
        price: Number((m && m.price) ?? 80),
        drinkClassname: String((m && m.drinkClassname) || 'Vatra_Drink_CraftCoffee'),
      })),
    };
  }

  function renderHsVending(obj) {
    const d = mergeHsVending(obj);
    const cards = d.machines.map((m, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-hsv-en="${i}" ${m.enabled ? 'checked' : ''}>
            <span>${esc(m.name || m.id || ('#' + (i + 1)))}</span>
          </label>
          <button type="button" class="btn sm danger" data-hsv-del="${i}">×</button>
        </div>
        <div class="form" style="gap:8px">
          <div class="field"><label>${t('plg.hs.v.id')}</label><input type="text" class="mono" data-hsv-id="${i}" value="${esc(m.id)}"></div>
          <div class="field"><label>${t('plg.hs.v.name')}</label><input type="text" data-hsv-nm="${i}" value="${esc(m.name)}"></div>
          <div class="field"><label>${t('plg.hs.v.pos')}</label><input type="text" class="mono" data-hsv-pos="${i}" value="${esc(m.pos)}"></div>
          <div class="field"><label>${t('plg.hs.v.ori')}</label><input type="text" class="mono" data-hsv-ori="${i}" value="${esc(m.ori)}"></div>
          <div class="field"><label>${t('plg.hs.v.price')}</label><input type="number" min="0" max="1000000" data-hsv-pr="${i}" value="${Number(m.price)}"></div>
          <div class="field"><label>${t('plg.hs.v.drink')}</label><input type="text" class="mono" list="plgClassList" data-hsv-dr="${i}" value="${esc(m.drinkClassname)}"></div>
        </div>
      </div>`).join('');

    return `
      <h3 style="margin:0 0 8px">${t('plg.hs.sec.vending')}</h3>
      <div class="form" style="margin-bottom:12px">
        <div class="field"><label>${t('plg.hs.v.defPrice')}</label><input type="number" min="0" max="1000000" id="hsvDefPr" value="${Number(d.defaultPrice)}"></div>
        <div class="field"><label>${t('plg.hs.v.currency')}</label><input type="text" id="hsvCur" value="${esc(d.currencyName)}"></div>
        <div class="field full"><label>${t('plg.hs.v.defDrink')}</label><input type="text" class="mono" list="plgClassList" id="hsvDefDr" value="${esc(d.defaultDrinkClass)}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.hs.v.machines')} (${d.machines.length})</h3>
        <button type="button" class="btn sm filled" id="hsvAddBtn">${t('plg.hs.v.add')}</button>
      </div>
      <div class="plg-cards-2">${cards}</div>`;
  }

  function wireHsVending(root, obj, onChange) {
    let cur = mergeHsVending(obj);
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderHsVending(cur);
      wireHsVending(root, cur, onChange);
    };
    wireClassAutocomplete(root);
    const read = () => {
      cur.defaultPrice = Math.max(0, parseInt($('#hsvDefPr').value, 10) || 80);
      cur.currencyName = ($('#hsvCur').value || 'Vatra').trim();
      cur.defaultDrinkClass = ($('#hsvDefDr').value || 'Vatra_Drink_CraftCoffee').trim();
      root.querySelectorAll('[data-hsv-en]').forEach(el => { if (cur.machines[+el.dataset.hsvEn]) cur.machines[+el.dataset.hsvEn].enabled = el.checked; });
      root.querySelectorAll('[data-hsv-id]').forEach(el => { if (cur.machines[+el.dataset.hsvId]) cur.machines[+el.dataset.hsvId].id = el.value.trim(); });
      root.querySelectorAll('[data-hsv-nm]').forEach(el => { if (cur.machines[+el.dataset.hsvNm]) cur.machines[+el.dataset.hsvNm].name = el.value; });
      root.querySelectorAll('[data-hsv-pos]').forEach(el => { if (cur.machines[+el.dataset.hsvPos]) cur.machines[+el.dataset.hsvPos].pos = el.value.trim(); });
      root.querySelectorAll('[data-hsv-ori]').forEach(el => { if (cur.machines[+el.dataset.hsvOri]) cur.machines[+el.dataset.hsvOri].ori = el.value.trim(); });
      root.querySelectorAll('[data-hsv-pr]').forEach(el => { if (cur.machines[+el.dataset.hsvPr]) cur.machines[+el.dataset.hsvPr].price = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-hsv-dr]').forEach(el => { if (cur.machines[+el.dataset.hsvDr]) cur.machines[+el.dataset.hsvDr].drinkClassname = el.value.trim(); });
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });
    const add = $('#hsvAddBtn');
    if (add) add.onclick = () => {
      cur.machines.push({ id: 'coffee_' + (cur.machines.length + 1), name: 'Новий кавовий автомат', enabled: true, pos: '0 0 0', ori: '0 0 0', price: cur.defaultPrice, drinkClassname: cur.defaultDrinkClass });
      rerender();
    };
    root.querySelectorAll('[data-hsv-del]').forEach(b => b.onclick = () => {
      cur.machines.splice(parseInt(b.dataset.hsvDel, 10), 1);
      rerender();
    });
  }

  window.VATRA_PLUGINS.Homestead = {
    titleKey: 'plg.hs.title',
    files: ['config.json', 'farming.json', 'recipes.json', 'drinks.json', 'vending.json'],
    defaults(file) {
      if (file === 'farming.json') return hsFarmingDefaults();
      if (file === 'recipes.json') return { schemaVersion: 2, recipes: [] };
      if (file === 'drinks.json') return hsDrinksDefaults();
      if (file === 'vending.json') return hsVendingDefaults();
      return hsConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'farming.json') return renderHsFarming(obj);
      if (file === 'recipes.json') return renderHsRecipes(obj);
      if (file === 'drinks.json') return renderHsDrinks(obj);
      if (file === 'vending.json') return renderHsVending(obj);
      return renderHsConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'farming.json') return wireHsFarming(root, obj, onChange);
      if (file === 'recipes.json') return wireHsRecipes(root, obj, onChange);
      if (file === 'drinks.json') return wireHsDrinks(root, obj, onChange);
      if (file === 'vending.json') return wireHsVending(root, obj, onChange);
      return wireHsConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra_Economy (Traders, Catalog, Mail, Auction, P2P, Garage) ---------------- */
  const ECO_UI = { trIdx: 0, catIdx: 0 };

  function ecoConfigDefaults() {
    return {
      schemaVersion: 2,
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
      maxAttachmentsPerMail: 5,
      emptyMailDeleteHours: 24,
      currencyName: 'Vatra',
      startingBalance: 0,
      maxPersonalBalance: 2000000,
      maxClanBalance: 20000000,
      currencyNoteValue: 1,
      currencyPackValue: 1000,
    };
  }

  // Same migration as in Vatra_EconomyConfig.ClampValues: the old default was 4 attachments
  function mergeEcoConfig(obj) {
    const d = Object.assign(ecoConfigDefaults(), obj || {});
    if (obj && Number(obj.schemaVersion || 1) < 2) {
      if (Number(d.maxAttachmentsPerMail) === 4) d.maxAttachmentsPerMail = 5;
      d.schemaVersion = 2;
    }
    return d;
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
      allowPlayerGarageKit: true,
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
        tradeText: String((tr && tr.tradeText) || ''),
        npcClass: String((tr && tr.npcClass) || ''),
        npcItems: Array.isArray(tr && tr.npcItems) ? tr.npcItems.map(String) : [],
        exactHeight: !!(tr && tr.exactHeight),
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
      ...src, // fields without a form control (vehicle shop, shared garage) must survive a save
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
      allowPlayerGarageKit: src.allowPlayerGarageKit !== undefined ? !!src.allowPlayerGarageKit : true,
      terminals: terms.map(tm => ({
        ...tm,
        id: String((tm && tm.id) || ''),
        name: String((tm && tm.name) || ''),
        position: String((tm && tm.position) || '0 0 0'),
        orientation: String((tm && tm.orientation) || '0 0 0'),
        spawnPosition: String((tm && tm.spawnPosition) || '0 0 0'),
        spawnOrientation: String((tm && tm.spawnOrientation) || '0 0 0'),
        zoneWidth: Number((tm && tm.zoneWidth) ?? 4),
        zoneLength: Number((tm && tm.zoneLength) ?? 7),
        showMarks: tm && tm.showMarks !== undefined ? !!tm.showMarks : true,
        spawnObject: tm && tm.spawnObject !== undefined ? !!tm.spawnObject : true,
      })),
      blacklistVehicles: Array.isArray(src.blacklistVehicles) ? src.blacklistVehicles.map(String) : [],
    };
  }

  function renderEcoConfig(obj) {
    const d = mergeEcoConfig(obj);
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
        <div class="field"><label>${t('plg.eco.mailAtt')}</label><input type="number" min="1" max="5" id="ecMailAtt" value="${Number(d.maxAttachmentsPerMail)}"></div>
        <div class="field"><label for="ecMailEmpty">${t('plg.eco.mailEmpty')}</label><input type="number" min="0" max="2160" id="ecMailEmpty" value="${Number(d.emptyMailDeleteHours)}"></div>
        <div class="field"><label for="ecCurName">${t('plg.eco.currency')}</label><input type="text" id="ecCurName" maxlength="32" value="${esc(d.currencyName ?? 'Vatra')}"></div>
        <div class="field"><label for="ecStartBal">${t('plg.eco.startBal')}</label><input type="number" min="0" id="ecStartBal" value="${Number(d.startingBalance ?? 0)}"></div>
        <div class="field"><label for="ecMaxPers">${t('plg.eco.maxPers')}</label><input type="number" min="1000" max="2000000000" id="ecMaxPers" value="${Number(d.maxPersonalBalance)}"></div>
        <div class="field"><label for="ecMaxClan">${t('plg.eco.maxClan')}</label><input type="number" min="1000" max="2000000000" id="ecMaxClan" value="${Number(d.maxClanBalance)}"></div>
        <div class="field"><label>${t('plg.eco.noteVal')}</label><input type="number" min="1" max="10000" id="ecNoteVal" value="${Number(d.currencyNoteValue)}"></div>
        <div class="field"><label>${t('plg.eco.packVal')}</label><input type="number" min="10" max="1000000" id="ecPackVal" value="${Number(d.currencyPackValue)}"></div>
      </div>`;
  }

  function wireEcoConfig(root, obj, onChange) {
    const read = () => {
      const cur = mergeEcoConfig(obj);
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
      cur.maxAttachmentsPerMail = Math.min(5, Math.max(1, parseInt($('#ecMailAtt').value, 10) || 5));
      cur.emptyMailDeleteHours = Math.min(2160, Math.max(0, parseInt($('#ecMailEmpty').value, 10) || 0));
      cur.currencyName = ($('#ecCurName').value || 'Vatra').trim() || 'Vatra';
      cur.startingBalance = Math.max(0, parseInt($('#ecStartBal').value, 10) || 0);
      cur.maxPersonalBalance = Math.min(2000000000, Math.max(1000, parseInt($('#ecMaxPers').value, 10) || 2000000));
      cur.maxClanBalance = Math.min(2000000000, Math.max(1000, parseInt($('#ecMaxClan').value, 10) || 20000000));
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
          <option value="resident" ${tr.type === 'resident' ? 'selected' : ''}>resident</option>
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
        <div class="field"><label>${t('plg.eco.tr.tradeText')}</label><input type="text" id="ecTrText" value="${esc(tr.tradeText)}"></div>
        <div class="field"><label>${t('plg.eco.tr.npc')}</label><input type="text" class="mono" id="ecTrNpc" placeholder="SurvivorM_Quinn" value="${esc(tr.npcClass)}"></div>
        <div class="field check"><input type="checkbox" id="ecTrExact" ${tr.exactHeight ? 'checked' : ''}><label for="ecTrExact">${t('plg.eco.tr.exact')}</label></div>
        <div class="field full"><label>${t('plg.eco.tr.npcItems')}</label><input type="text" class="mono" id="ecTrNpcItems" value="${esc((tr.npcItems || []).join(', '))}"></div>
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
      tr.tradeText = ($('#ecTrText').value || '').trim();
      tr.npcClass = ($('#ecTrNpc').value || '').trim();
      tr.npcItems = String($('#ecTrNpcItems').value || '').split(',').map(s => s.trim()).filter(Boolean);
      tr.exactHeight = $('#ecTrExact').checked;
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

  // The same sizes as in Vatra_GarageConfig.c: each has its own model of marks
  const ECO_ZONES = [[4, 7], [4.5, 10], [8, 7]];
  function ecoZoneIndex(tm) {
    if (tm.zoneWidth < 3 || tm.zoneLength < 5) return -1;
    let best = 0;
    ECO_ZONES.forEach(([w, l], i) => {
      const diff = k => Math.abs(ECO_ZONES[k][0] - tm.zoneWidth) + Math.abs(ECO_ZONES[k][1] - tm.zoneLength);
      if (diff(i) < diff(best)) best = i;
    });
    return best;
  }
  function ecoZoneOptions(tm) {
    const cur = ecoZoneIndex(tm);
    const opts = ECO_ZONES.map(([w, l], i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${w} × ${l}</option>`);
    return `<option value="-1" ${cur < 0 ? 'selected' : ''}>${t('plg.eco.g.zoneNone')}</option>` + opts.join('');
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
          <div class="field"><label for="egZs${i}">${t('plg.eco.g.zoneSize')}</label><select id="egZs${i}" data-eg-zs="${i}">${ecoZoneOptions(tm)}</select></div>
          <div class="field full check"><input type="checkbox" id="egZm${i}" data-eg-zm="${i}" ${tm.showMarks ? 'checked' : ''}><label for="egZm${i}">${t('plg.eco.g.marks')}</label></div>
          <div class="field full mut">${t('plg.eco.g.zoneHint')}</div>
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
      <div class="plg-cards-2">${terms}</div>`;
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
      root.querySelectorAll('[data-eg-zs]').forEach(el => { const tm = cur.terminals[+el.dataset.egZs]; if (tm) [tm.zoneWidth, tm.zoneLength] = ECO_ZONES[+el.value] || [0, 0]; });
      root.querySelectorAll('[data-eg-zm]').forEach(el => { const tm = cur.terminals[+el.dataset.egZm]; if (tm) tm.showMarks = el.checked; });
      onChange(cur);
    };
    root.querySelectorAll('input,textarea,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addTerm = $('#ecAddTermBtn');
    if (addTerm) addTerm.onclick = () => {
      const n = cur.terminals.length + 1;
      cur.terminals.push({ id: 'garage_' + n, name: 'Garage ' + n, position: '6000.0 300.0 7700.0', orientation: '0 0 0', spawnPosition: '6010.0 300.0 7700.0', spawnOrientation: '0 0 0', zoneWidth: 4, zoneLength: 7, showMarks: true, spawnObject: true });
      rerender();
    };
    root.querySelectorAll('[data-eg-del]').forEach(b => b.onclick = () => {
      cur.terminals.splice(parseInt(b.dataset.egDel, 10), 1);
      rerender();
    });
  }

  // The mod itself writes the first zones: it knows where the traders stand
  function ecoSafeDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      leaveDelaySec: 10,
      vehicleToGarageMin: 20,
      removeZombies: true,
      showHud: true,
      showOnMap: true,
      adminSteamIds: [],
      zones: [],
    };
  }

  function renderEcoSafe(obj) {
    const d = Object.assign(ecoSafeDefaults(), obj || {});
    const chk = (id, on, key) => `<div class="field check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><label for="${id}">${t(key)}</label></div>`;
    const zones = (d.zones || []).map((z, i) => `
      <div class="card" style="padding:12px;margin-bottom:10px" data-esz="${i}">
        <div class="form">
          <div class="field check"><input type="checkbox" id="eszEn${i}" data-f="enabled" ${z.enabled !== false ? 'checked' : ''}><label for="eszEn${i}">${t('plg.eco.sz.zoneOn')}</label></div>
          <div class="field" style="text-align:right"><button type="button" class="btn sm danger" data-esz-del="${i}">${t('plg.craft.del')}</button></div>
          <div class="field"><label>${t('plg.eco.sz.name')}</label><input type="text" data-f="name" value="${esc(z.name || '')}"></div>
          <div class="field"><label>${t('plg.eco.sz.radius')}</label><input type="number" min="5" max="1000" data-f="radiusM" value="${Number(z.radiusM ?? 100)}"></div>
          <div class="field"><label>${t('plg.eco.sz.x')}</label><input type="number" step="0.1" data-f="x" value="${Number(z.x || 0)}" ${z.traderId ? 'disabled' : ''}></div>
          <div class="field"><label>${t('plg.eco.sz.z')}</label><input type="number" step="0.1" data-f="z" value="${Number(z.z || 0)}" ${z.traderId ? 'disabled' : ''}></div>
          <div class="field full"><label>${t('plg.eco.sz.trader')}</label><input type="text" class="mono" data-f="traderId" value="${esc(z.traderId || '')}"></div>
        </div>
      </div>`).join('') || `<div class="empty">${t('plg.eco.sz.none')}</div>`;
    return `
      <h3 style="margin:0 0 8px">${t('plg.eco.sec.safe')}</h3>
      <div class="form">
        ${chk('eszOn', d.enabled, 'plg.eco.sz.en')}
        ${chk('eszZmb', d.removeZombies, 'plg.eco.sz.zmb')}
        ${chk('eszHud', d.showHud, 'plg.eco.sz.hud')}
        ${chk('eszMap', d.showOnMap, 'plg.eco.sz.map')}
        <div class="field"><label>${t('plg.eco.sz.leave')}</label><input type="number" min="0" max="300" id="eszLeave" value="${Number(d.leaveDelaySec)}"></div>
        <div class="field"><label>${t('plg.eco.sz.car')}</label><input type="number" min="0" max="1440" id="eszCar" value="${Number(d.vehicleToGarageMin)}"></div>
        <div class="field full"><label>${t('plg.eco.sz.admins')}</label><textarea rows="2" class="mono" id="eszAdm">${esc((d.adminSteamIds || []).join('\n'))}</textarea></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 10px">
        <h3 style="margin:0">${t('plg.eco.sz.zones')} (${(d.zones || []).length})</h3>
        <button type="button" class="btn sm filled" id="eszAdd">${t('plg.eco.sz.add')}</button>
      </div>
      ${zones}`;
  }

  function wireEcoSafe(root, obj, onChange) {
    const cur = Object.assign(ecoSafeDefaults(), JSON.parse(JSON.stringify(obj || {})));
    if (!Array.isArray(cur.zones)) cur.zones = [];
    const num = (el, min, max, def) => {
      const v = parseFloat(el.value);
      return Math.min(max, Math.max(min, Number.isFinite(v) ? v : def));
    };
    const rerender = () => {
      onChange(cur);
      root.innerHTML = renderEcoSafe(cur);
      wireEcoSafe(root, cur, onChange);
    };
    const read = () => {
      cur.enabled = $('#eszOn').checked;
      cur.removeZombies = $('#eszZmb').checked;
      cur.showHud = $('#eszHud').checked;
      cur.showOnMap = $('#eszMap').checked;
      cur.leaveDelaySec = Math.round(num($('#eszLeave'), 0, 300, 10));
      cur.vehicleToGarageMin = Math.round(num($('#eszCar'), 0, 1440, 20));
      cur.adminSteamIds = String($('#eszAdm').value || '').split(/[\s,;]+/).filter(Boolean);
      root.querySelectorAll('[data-esz]').forEach(card => {
        const z = cur.zones[parseInt(card.dataset.esz, 10)];
        const f = name => card.querySelector(`[data-f="${name}"]`);
        z.enabled = f('enabled').checked;
        z.name = f('name').value || '';
        z.radiusM = num(f('radiusM'), 5, 1000, 100);
        z.x = num(f('x'), 0, 30000, 0);
        z.z = num(f('z'), 0, 30000, 0);
        z.traderId = (f('traderId').value || '').trim();
        f('x').disabled = f('z').disabled = !!z.traderId;
      });
      onChange(cur);
    };
    root.querySelectorAll('input,textarea').forEach(el => { el.onchange = read; el.oninput = read; });
    $('#eszAdd').onclick = () => {
      let n = cur.zones.length + 1;
      while (cur.zones.some(z => z.id === 'zone_' + n)) n++;
      cur.zones.push({ id: 'zone_' + n, name: t('plg.eco.sz.newName') + ' ' + n, enabled: true, x: 0, z: 0, radiusM: 100, traderId: '' });
      rerender();
    };
    root.querySelectorAll('[data-esz-del]').forEach(b => b.onclick = () => {
      cur.zones.splice(parseInt(b.dataset.eszDel, 10), 1);
      rerender();
    });
  }

  window.VATRA_PLUGINS.Economy = {
    titleKey: 'plg.eco.title',
    files: ['config.json', 'traders.json', 'catalog.json', 'auction.json', 'garage.json', 'safezones.json'],
    defaults(file) {
      if (file === 'traders.json') return ecoTradersDefaults();
      if (file === 'catalog.json') return ecoCatalogDefaults();
      if (file === 'auction.json') return ecoAuctionDefaults();
      if (file === 'garage.json') return ecoGarageDefaults();
      if (file === 'safezones.json') return ecoSafeDefaults();
      return ecoConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'traders.json') return renderEcoTraders(obj);
      if (file === 'catalog.json') return renderEcoCatalog(obj);
      if (file === 'auction.json') return renderEcoAuction(obj);
      if (file === 'garage.json') return renderEcoGarage(obj);
      if (file === 'safezones.json') return renderEcoSafe(obj);
      return renderEcoConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'traders.json') return wireEcoTraders(root, obj, onChange);
      if (file === 'catalog.json') return wireEcoCatalog(root, obj, onChange);
      if (file === 'auction.json') return wireEcoAuction(root, obj, onChange);
      if (file === 'garage.json') return wireEcoGarage(root, obj, onChange);
      if (file === 'safezones.json') return wireEcoSafe(root, obj, onChange);
      return wireEcoConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra Progression (Quests / Battle Pass / Events) ---------------- */
  const PROG_Q_TYPES = ['story', 'side', 'daily', 'weekly', 'event'];
  const PROG_OBJ_TYPES = [
    'kill_zombie', 'kill_animal', 'kill_ai', 'kill_player',
    'craft_item', 'harvest_crop', 'catch_fish', 'skin_animal',
    'trade', 'collect_item', 'visit_location', 'interact_event', 'claim_drop',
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
      showQuestTracker: true,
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
      id, title, description: desc, type, chainId: '', prereqQuestId: '', requiredEventId: '', giverId: '',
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
        giverId: String((q && q.giverId) || ''),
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
        <div class="field check"><input type="checkbox" id="pgTracker" ${d.showQuestTracker ? 'checked' : ''}><label for="pgTracker">${t('plg.prog.tracker')}</label></div>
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
      <div class="plg-cards-2">${boards}</div>`;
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
      cur.showQuestTracker = $('#pgTracker').checked;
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
          <div class="field"><label>${t('plg.prog.q.giver')}</label><input type="text" class="mono" id="pqGiver" placeholder="trader_galya_food" value="${esc(q.giverId || '')}"></div>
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
      q.giverId = $('#pqGiver').value.trim();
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
      <div class="plg-cards-2">${tierCards}</div>`;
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

  /* ---------------- Vatra Notification (Toasts / Scheduled / News) ---------------- */
  const NOTIF_CHANNELS = ['server', 'event', 'news', 'drop', 'trade', 'warning', 'quest'];
  const NOTIF_ICONS = ['info', 'warning', 'news', 'drop', 'quest', 'trade', 'danger', 'event'];
  const NOTIF_ZONES = ['topCenter', 'topLeft', 'both'];

  function notifConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      defaultDurationSec: 6.0,
      maxVisiblePerZone: 4,
      dedupWindowSec: 4.0,
      playSound: true,
      soundSet: 'UI_Menu_Enter_SoundSet',
      interceptVanillaNotifications: true,
      historyLimit: 50,
      topCenter: { enabled: true, offsetX: 0, offsetY: 88, width: 460 },
      topLeft: { enabled: true, offsetX: 18, offsetY: 18, width: 360 },
      channelRoutes: [
        { channel: 'server', zone: 'topCenter', defaultIcon: 'info', accentHex: '#E87A24' },
        { channel: 'event', zone: 'topCenter', defaultIcon: 'event', accentHex: '#A855F7' },
        { channel: 'news', zone: 'topCenter', defaultIcon: 'news', accentHex: '#38BDF8' },
        { channel: 'drop', zone: 'topCenter', defaultIcon: 'drop', accentHex: '#F59E0B' },
        { channel: 'trade', zone: 'topLeft', defaultIcon: 'trade', accentHex: '#4ADE80' },
        { channel: 'warning', zone: 'topCenter', defaultIcon: 'warning', accentHex: '#EF4444' },
        { channel: 'quest', zone: 'topLeft', defaultIcon: 'quest', accentHex: '#FACC15' },
      ],
    };
  }

  function mergeNotifConfig(obj) {
    const def = notifConfigDefaults();
    const src = Object.assign({}, def, obj || {});
    src.topCenter = Object.assign({}, def.topCenter, (obj && obj.topCenter) || {});
    src.topLeft = Object.assign({}, def.topLeft, (obj && obj.topLeft) || {});
    src.channelRoutes = Array.isArray(obj && obj.channelRoutes) && obj.channelRoutes.length
      ? obj.channelRoutes.map(r => ({
        channel: String((r && r.channel) || 'server'),
        zone: String((r && r.zone) || 'topCenter'),
        defaultIcon: String((r && r.defaultIcon) || 'info'),
        accentHex: String((r && r.accentHex) || '#E87A24'),
      }))
      : def.channelRoutes.map(r => Object.assign({}, r));
    return src;
  }

  function notifSchedDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      entries: [
        { id: 'tip_news', enabled: true, mode: 'interval', intervalMin: 45, timeUtc: '18:00', channel: 'news', title: 'Server News & Events', body: 'Type /news in chat or press Esc -> Vatra News to view server updates and active events.', icon: 'news', zone: '', durationSec: 7.0 },
        { id: 'tip_hud', enabled: true, mode: 'interval', intervalMin: 60, timeUtc: '20:00', channel: 'server', title: 'HUD Customization', body: 'Customize your HUD layout anytime from the pause menu (Esc -> HUD Layout) or /hud in chat.', icon: 'info', zone: '', durationSec: 7.0 },
      ],
    };
  }

  function mergeNotifSched(obj) {
    const def = notifSchedDefaults();
    const src = Object.assign({}, def, obj || {});
    src.entries = Array.isArray(obj && obj.entries)
      ? obj.entries.map(e => ({
        id: String((e && e.id) || ''),
        enabled: e && e.enabled !== undefined ? !!e.enabled : true,
        mode: String((e && e.mode) || 'interval'),
        intervalMin: Math.max(1, Number((e && e.intervalMin) ?? 30)),
        timeUtc: String((e && e.timeUtc) || '18:00'),
        channel: String((e && e.channel) || 'server'),
        title: String((e && e.title) || ''),
        body: String((e && e.body) || ''),
        icon: String((e && e.icon) || 'info'),
        zone: String((e && e.zone) || ''),
        durationSec: Math.max(2, Number((e && e.durationSec) ?? 7.0)),
      }))
      : def.entries.map(e => Object.assign({}, e));
    return src;
  }

  function notifNewsDefaults() {
    return {
      schemaVersion: 1,
      newsVersion: 1,
      showOnConnect: true,
      showOnlyOncePerVersion: true,
      showActiveCalendarEvents: true,
      serverTitle: 'Vatra Server',
      subtitle: 'Latest server updates, rules & active seasonal events',
      entries: [
        { id: 'welcome_1', date: '2026-12-17', title: 'Welcome to Vatra Ecosystem', body: 'Press [N] for Skills, [J] for Crafting, [B] for Economy, [U] for Quests/BattlePass, [M] for Map, and [Shift+M] for Mini-Map.', icon: 'news', tag: 'GUIDE' },
        { id: 'hud_editor_1', date: '2026-12-17', title: 'HUD Layout Editor', body: 'Open Esc -> HUD Layout or type /hud to move, resize, or toggle any Vatra HUD widget.', icon: 'info', tag: 'UI' },
      ],
    };
  }

  function mergeNotifNews(obj) {
    const def = notifNewsDefaults();
    const src = Object.assign({}, def, obj || {});
    src.entries = Array.isArray(obj && obj.entries)
      ? obj.entries.map(e => ({
        id: String((e && e.id) || ''),
        date: String((e && e.date) || ''),
        title: String((e && e.title) || ''),
        body: String((e && e.body) || ''),
        icon: String((e && e.icon) || 'news'),
        tag: String((e && e.tag) || 'UPDATE'),
      }))
      : def.entries.map(e => Object.assign({}, e));
    return src;
  }

  function renderNotifLiveCard() {
    const online = !!(P.data && P.data.bridge && P.data.bridge.online);
    const chOpts = NOTIF_CHANNELS.map(c => `<option value="${c}">${c}</option>`).join('');
    const icOpts = NOTIF_ICONS.map(icName => `<option value="${icName}">${icName}</option>`).join('');
    const znOpts = NOTIF_ZONES.map(z => `<option value="${z}">${z}</option>`).join('');
    return `
      <div style="border:1px solid var(--line,rgba(255,255,255,.14));border-radius:10px;padding:12px;margin-bottom:14px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <b>${t('plg.notif.liveCard')}</b>
          ${online ? `<span class="tag ok">${t('plg.online')}</span>` : `<span class="tag">${t('plg.notif.needBridge')}</span>`}
        </div>
        <div class="form">
          <div class="field"><label>${t('plg.notif.ch')}</label><select id="ntLiveCh">${chOpts}</select></div>
          <div class="field"><label>${t('plg.notif.icon')}</label><select id="ntLiveIc">${icOpts}</select></div>
          <div class="field"><label>${t('plg.notif.zone')}</label><select id="ntLiveZn">${znOpts}</select></div>
          <div class="field"><label>${t('plg.notif.dur')}</label><input type="number" min="2" max="25" id="ntLiveDur" value="8"></div>
          <div class="field full"><label>${t('plg.notif.liveTitle')}</label><input type="text" id="ntLiveTitle" value="Server Announcement"></div>
          <div class="field full"><label>${t('plg.notif.liveBody')}</label><input type="text" id="ntLiveBody" placeholder="${esc(t('plg.notif.liveBody'))}"></div>
        </div>
        <div class="row" style="justify-content:flex-end;margin-top:8px">
          <button type="button" class="btn sm filled" id="ntLiveSendBtn" ${online ? '' : 'disabled'}>${t('plg.notif.sendNow')}</button>
        </div>
      </div>`;
  }

  function wireNotifLiveCard() {
    const btn = $('#ntLiveSendBtn');
    if (!btn) return;
    btn.onclick = async () => {
      const payloadObj = {
        channel: $('#ntLiveCh').value || 'server',
        icon: $('#ntLiveIc').value || 'info',
        zone: $('#ntLiveZn').value || 'topCenter',
        durationSec: Math.max(2, parseFloat($('#ntLiveDur').value) || 8),
        title: $('#ntLiveTitle').value.trim() || 'Server Notice',
        body: $('#ntLiveBody').value.trim(),
      };
      if (!payloadObj.body && !payloadObj.title) return;
      try {
        const res = await api('/api/plugins/bridge/command', { cmd: 'notify', plugin: 'Notification', payload: JSON.stringify(payloadObj) });
        toast(msgOf(res), 'ok');
      } catch (e) { toast(e.message, 'err'); }
    };
  }

  function renderNotifConfig(obj) {
    const d = mergeNotifConfig(obj);
    const routesHtml = d.channelRoutes.map((r, i) => {
      const znOpts = NOTIF_ZONES.map(z => `<option value="${z}" ${r.zone === z ? 'selected' : ''}>${z}</option>`).join('');
      const icOpts = NOTIF_ICONS.map(icName => `<option value="${icName}" ${r.defaultIcon === icName ? 'selected' : ''}>${icName}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.1));border-radius:8px;padding:8px;margin-bottom:6px;display:grid;grid-template-columns:1fr 1fr 1fr 110px auto;gap:8px;align-items:center">
        <input type="text" class="mono" data-ntr-ch="${i}" value="${esc(r.channel)}" placeholder="channel">
        <select data-ntr-zn="${i}">${znOpts}</select>
        <select data-ntr-ic="${i}">${icOpts}</select>
        <input type="text" class="mono" data-ntr-col="${i}" value="${esc(r.accentHex)}" placeholder="#E87A24">
        <button type="button" class="btn sm danger" data-ntr-del="${i}">×</button>
      </div>`;
    }).join('');

    return `
      ${renderNotifLiveCard()}
      <h3 style="margin:0 0 8px">${t('plg.notif.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="ntEn" ${d.enabled ? 'checked' : ''}><label for="ntEn">${t('plg.notif.en')}</label></div>
        <div class="field check"><input type="checkbox" id="ntSnd" ${d.playSound ? 'checked' : ''}><label for="ntSnd">${t('plg.notif.sound')}</label></div>
        <div class="field check"><input type="checkbox" id="ntInt" ${d.interceptVanillaNotifications ? 'checked' : ''}><label for="ntInt">${t('plg.notif.intercept')}</label></div>
        <div class="field"><label>${t('plg.notif.dur')}</label><input type="number" step="0.5" min="2" max="25" id="ntDur" value="${Number(d.defaultDurationSec)}"></div>
        <div class="field"><label>${t('plg.notif.maxVis')}</label><input type="number" min="1" max="8" id="ntMaxVis" value="${Number(d.maxVisiblePerZone)}"></div>
        <div class="field"><label>${t('plg.notif.dedup')}</label><input type="number" step="0.5" min="0" max="30" id="ntDedup" value="${Number(d.dedupWindowSec)}"></div>
        <div class="field"><label>${t('plg.notif.histLim')}</label><input type="number" min="10" max="200" id="ntHist" value="${Number(d.historyLimit)}"></div>
        <div class="field"><label>${t('plg.notif.soundSet')}</label><input type="text" class="mono" id="ntSndSet" value="${esc(d.soundSet)}"></div>
      </div>
      <h3 style="margin:14px 0 8px">${t('plg.notif.zones')}</h3>
      <div class="plg-cards-2">
        <div style="border:1px solid var(--line,rgba(255,255,255,.1));border-radius:10px;padding:10px">
          <div class="field check" style="margin-bottom:8px"><input type="checkbox" id="ntTcEn" ${d.topCenter.enabled ? 'checked' : ''}><label for="ntTcEn"><b>${t('plg.notif.zTopCenter')}</b></label></div>
          <div class="form">
            <div class="field"><label>${t('plg.notif.ox')}</label><input type="number" id="ntTcX" value="${Number(d.topCenter.offsetX)}"></div>
            <div class="field"><label>${t('plg.notif.oy')}</label><input type="number" id="ntTcY" value="${Number(d.topCenter.offsetY)}"></div>
            <div class="field"><label>${t('plg.notif.w')}</label><input type="number" min="240" max="720" id="ntTcW" value="${Number(d.topCenter.width)}"></div>
          </div>
        </div>
        <div style="border:1px solid var(--line,rgba(255,255,255,.1));border-radius:10px;padding:10px">
          <div class="field check" style="margin-bottom:8px"><input type="checkbox" id="ntTlEn" ${d.topLeft.enabled ? 'checked' : ''}><label for="ntTlEn"><b>${t('plg.notif.zTopLeft')}</b></label></div>
          <div class="form">
            <div class="field"><label>${t('plg.notif.ox')}</label><input type="number" id="ntTlX" value="${Number(d.topLeft.offsetX)}"></div>
            <div class="field"><label>${t('plg.notif.oy')}</label><input type="number" id="ntTlY" value="${Number(d.topLeft.offsetY)}"></div>
            <div class="field"><label>${t('plg.notif.w')}</label><input type="number" min="220" max="600" id="ntTlW" value="${Number(d.topLeft.width)}"></div>
          </div>
        </div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('plg.notif.routes')} (${d.channelRoutes.length})</h3>
        <button type="button" class="btn sm filled" id="ntAddRouteBtn">${t('plg.notif.addRoute')}</button>
      </div>
      <div>${routesHtml}</div>`;
  }

  function wireNotifConfig(root, obj, onChange) {
    let cur = mergeNotifConfig(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderNotifConfig(cur); wireNotifConfig(root, cur, onChange); };
    wireNotifLiveCard();

    const read = () => {
      cur.enabled = $('#ntEn').checked;
      cur.playSound = $('#ntSnd').checked;
      cur.interceptVanillaNotifications = $('#ntInt').checked;
      cur.defaultDurationSec = Math.min(25, Math.max(2, parseFloat($('#ntDur').value) || 6));
      cur.maxVisiblePerZone = Math.min(8, Math.max(1, parseInt($('#ntMaxVis').value, 10) || 4));
      cur.dedupWindowSec = Math.min(30, Math.max(0, parseFloat($('#ntDedup').value) || 4));
      cur.historyLimit = Math.min(200, Math.max(10, parseInt($('#ntHist').value, 10) || 50));
      cur.soundSet = $('#ntSndSet').value.trim();

      cur.topCenter.enabled = $('#ntTcEn').checked;
      cur.topCenter.offsetX = parseInt($('#ntTcX').value, 10) || 0;
      cur.topCenter.offsetY = parseInt($('#ntTcY').value, 10) || 88;
      cur.topCenter.width = Math.min(720, Math.max(240, parseInt($('#ntTcW').value, 10) || 460));

      cur.topLeft.enabled = $('#ntTlEn').checked;
      cur.topLeft.offsetX = parseInt($('#ntTlX').value, 10) || 18;
      cur.topLeft.offsetY = parseInt($('#ntTlY').value, 10) || 18;
      cur.topLeft.width = Math.min(600, Math.max(220, parseInt($('#ntTlW').value, 10) || 360));

      root.querySelectorAll('[data-ntr-ch]').forEach(el => { const r = cur.channelRoutes[+el.dataset.ntrCh]; if (r) r.channel = el.value.trim().toLowerCase(); });
      root.querySelectorAll('[data-ntr-zn]').forEach(el => { const r = cur.channelRoutes[+el.dataset.ntrZn]; if (r) r.zone = el.value; });
      root.querySelectorAll('[data-ntr-ic]').forEach(el => { const r = cur.channelRoutes[+el.dataset.ntrIc]; if (r) r.defaultIcon = el.value; });
      root.querySelectorAll('[data-ntr-col]').forEach(el => { const r = cur.channelRoutes[+el.dataset.ntrCol]; if (r) r.accentHex = el.value.trim(); });
      onChange(cur);
    };
    root.querySelectorAll('input:not([id^="ntLive"]), select:not([id^="ntLive"])').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#ntAddRouteBtn');
    if (addBtn) addBtn.onclick = () => { cur.channelRoutes.push({ channel: 'custom', zone: 'topCenter', defaultIcon: 'info', accentHex: '#E87A24' }); rerender(); };
    root.querySelectorAll('[data-ntr-del]').forEach(b => b.onclick = () => { cur.channelRoutes.splice(+b.dataset.ntrDel, 1); rerender(); });
  }

  function renderNotifSched(obj) {
    const d = mergeNotifSched(obj);
    const cards = d.entries.map((e, i) => {
      const chOpts = NOTIF_CHANNELS.map(c => `<option value="${c}" ${e.channel === c ? 'selected' : ''}>${c}</option>`).join('');
      const icOpts = NOTIF_ICONS.map(icName => `<option value="${icName}" ${e.icon === icName ? 'selected' : ''}>${icName}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-nts-en="${i}" ${e.enabled ? 'checked' : ''}>
            <span class="mono">${esc(e.id || ('sched_' + i))}</span>
          </label>
          <button type="button" class="btn sm danger" data-nts-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-nts-id="${i}" value="${esc(e.id)}"></div>
          <div class="field"><label>${t('plg.notif.mode')}</label><select data-nts-mode="${i}"><option value="interval" ${e.mode === 'interval' ? 'selected' : ''}>interval</option><option value="daily_utc" ${e.mode === 'daily_utc' ? 'selected' : ''}>daily_utc</option></select></div>
          <div class="field"><label>${t('plg.notif.intMin')}</label><input type="number" min="1" max="1440" data-nts-int="${i}" value="${Number(e.intervalMin)}"></div>
          <div class="field"><label>${t('plg.notif.timeUtc')}</label><input type="text" class="mono" data-nts-utc="${i}" value="${esc(e.timeUtc)}"></div>
          <div class="field"><label>${t('plg.notif.ch')}</label><select data-nts-ch="${i}">${chOpts}</select></div>
          <div class="field"><label>${t('plg.notif.icon')}</label><select data-nts-ic="${i}">${icOpts}</select></div>
          <div class="field"><label>${t('plg.notif.dur')}</label><input type="number" min="2" max="25" data-nts-dur="${i}" value="${Number(e.durationSec)}"></div>
          <div class="field"><label>${t('plg.notif.liveTitle')}</label><input type="text" data-nts-ttl="${i}" value="${esc(e.title)}"></div>
          <div class="field full"><label>${t('plg.notif.liveBody')}</label><input type="text" data-nts-body="${i}" value="${esc(e.body)}"></div>
        </div>
      </div>`;
    }).join('');

    return `
      ${renderNotifLiveCard()}
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" id="ntsEn" ${d.enabled ? 'checked' : ''}><h3 style="margin:0">${t('plg.notif.sec.sched')} (${d.entries.length})</h3></label>
        <button type="button" class="btn sm filled" id="ntsAddBtn">${t('plg.notif.addSched')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireNotifSched(root, obj, onChange) {
    let cur = mergeNotifSched(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderNotifSched(cur); wireNotifSched(root, cur, onChange); };
    wireNotifLiveCard();

    const read = () => {
      cur.enabled = $('#ntsEn').checked;
      root.querySelectorAll('[data-nts-en]').forEach(el => { const e = cur.entries[+el.dataset.ntsEn]; if (e) e.enabled = el.checked; });
      root.querySelectorAll('[data-nts-id]').forEach(el => { const e = cur.entries[+el.dataset.ntsId]; if (e) e.id = el.value.trim(); });
      root.querySelectorAll('[data-nts-mode]').forEach(el => { const e = cur.entries[+el.dataset.ntsMode]; if (e) e.mode = el.value; });
      root.querySelectorAll('[data-nts-int]').forEach(el => { const e = cur.entries[+el.dataset.ntsInt]; if (e) e.intervalMin = Math.max(1, parseInt(el.value, 10) || 30); });
      root.querySelectorAll('[data-nts-utc]').forEach(el => { const e = cur.entries[+el.dataset.ntsUtc]; if (e) e.timeUtc = el.value.trim(); });
      root.querySelectorAll('[data-nts-ch]').forEach(el => { const e = cur.entries[+el.dataset.ntsCh]; if (e) e.channel = el.value; });
      root.querySelectorAll('[data-nts-ic]').forEach(el => { const e = cur.entries[+el.dataset.ntsIc]; if (e) e.icon = el.value; });
      root.querySelectorAll('[data-nts-dur]').forEach(el => { const e = cur.entries[+el.dataset.ntsDur]; if (e) e.durationSec = Math.max(2, parseFloat(el.value) || 7); });
      root.querySelectorAll('[data-nts-ttl]').forEach(el => { const e = cur.entries[+el.dataset.ntsTtl]; if (e) e.title = el.value; });
      root.querySelectorAll('[data-nts-body]').forEach(el => { const e = cur.entries[+el.dataset.ntsBody]; if (e) e.body = el.value; });
      onChange(cur);
    };
    root.querySelectorAll('input:not([id^="ntLive"]), select:not([id^="ntLive"])').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#ntsAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.entries.push({ id: 'sched_' + (cur.entries.length + 1), enabled: true, mode: 'interval', intervalMin: 30, timeUtc: '18:00', channel: 'server', title: 'Server Tip', body: '', icon: 'info', zone: '', durationSec: 7 });
      rerender();
    };
    root.querySelectorAll('[data-nts-del]').forEach(b => b.onclick = () => { cur.entries.splice(+b.dataset.ntsDel, 1); rerender(); });
  }

  function renderNotifNews(obj) {
    const d = mergeNotifNews(obj);
    const cards = d.entries.map((e, i) => {
      const icOpts = NOTIF_ICONS.map(icName => `<option value="${icName}" ${e.icon === icName ? 'selected' : ''}>${icName}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <b class="mono">${esc(e.id || ('news_' + i))}</b>
          <button type="button" class="btn sm danger" data-ntn-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-ntn-id="${i}" value="${esc(e.id)}"></div>
          <div class="field"><label>${t('plg.notif.date')}</label><input type="text" class="mono" data-ntn-dt="${i}" value="${esc(e.date)}"></div>
          <div class="field"><label>${t('plg.notif.tag')}</label><input type="text" class="mono" data-ntn-tag="${i}" value="${esc(e.tag)}"></div>
          <div class="field"><label>${t('plg.notif.icon')}</label><select data-ntn-ic="${i}">${icOpts}</select></div>
          <div class="field full"><label>${t('plg.notif.liveTitle')}</label><input type="text" data-ntn-ttl="${i}" value="${esc(e.title)}"></div>
          <div class="field full"><label>${t('plg.notif.liveBody')}</label><input type="text" data-ntn-body="${i}" value="${esc(e.body)}"></div>
        </div>
      </div>`;
    }).join('');

    return `
      <h3 style="margin:0 0 8px">${t('plg.notif.sec.news')}</h3>
      <div class="form">
        <div class="field"><label>${t('plg.notif.newsVer')}</label><input type="number" min="1" id="ntnVer" value="${Number(d.newsVersion)}"></div>
        <div class="field"><label>${t('plg.notif.srvTitle')}</label><input type="text" id="ntnTitle" value="${esc(d.serverTitle)}"></div>
        <div class="field full"><label>${t('plg.notif.srvSub')}</label><input type="text" id="ntnSub" value="${esc(d.subtitle)}"></div>
        <div class="field check"><input type="checkbox" id="ntnShow" ${d.showOnConnect ? 'checked' : ''}><label for="ntnShow">${t('plg.notif.showConnect')}</label></div>
        <div class="field check"><input type="checkbox" id="ntnOnce" ${d.showOnlyOncePerVersion ? 'checked' : ''}><label for="ntnOnce">${t('plg.notif.onceVer')}</label></div>
        <div class="field check"><input type="checkbox" id="ntnCal" ${d.showActiveCalendarEvents ? 'checked' : ''}><label for="ntnCal">${t('plg.notif.showCal')}</label></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">Entries (${d.entries.length})</h3>
        <button type="button" class="btn sm filled" id="ntnAddBtn">${t('plg.notif.addNews')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireNotifNews(root, obj, onChange) {
    let cur = mergeNotifNews(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderNotifNews(cur); wireNotifNews(root, cur, onChange); };

    const read = () => {
      cur.newsVersion = Math.max(1, parseInt($('#ntnVer').value, 10) || 1);
      cur.serverTitle = $('#ntnTitle').value;
      cur.subtitle = $('#ntnSub').value;
      cur.showOnConnect = $('#ntnShow').checked;
      cur.showOnlyOncePerVersion = $('#ntnOnce').checked;
      cur.showActiveCalendarEvents = $('#ntnCal').checked;
      root.querySelectorAll('[data-ntn-id]').forEach(el => { const e = cur.entries[+el.dataset.ntnId]; if (e) e.id = el.value.trim(); });
      root.querySelectorAll('[data-ntn-dt]').forEach(el => { const e = cur.entries[+el.dataset.ntnDt]; if (e) e.date = el.value.trim(); });
      root.querySelectorAll('[data-ntn-tag]').forEach(el => { const e = cur.entries[+el.dataset.ntnTag]; if (e) e.tag = el.value.trim(); });
      root.querySelectorAll('[data-ntn-ic]').forEach(el => { const e = cur.entries[+el.dataset.ntnIc]; if (e) e.icon = el.value; });
      root.querySelectorAll('[data-ntn-ttl]').forEach(el => { const e = cur.entries[+el.dataset.ntnTtl]; if (e) e.title = el.value; });
      root.querySelectorAll('[data-ntn-body]').forEach(el => { const e = cur.entries[+el.dataset.ntnBody]; if (e) e.body = el.value; });
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#ntnAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.entries.unshift({ id: 'news_' + (cur.entries.length + 1), date: new Date().toISOString().slice(0, 10), title: 'Server Update', body: '', icon: 'news', tag: 'UPDATE' });
      rerender();
    };
    root.querySelectorAll('[data-ntn-del]').forEach(b => b.onclick = () => { cur.entries.splice(+b.dataset.ntnDel, 1); rerender(); });
  }

  window.VATRA_PLUGINS.Notification = {
    titleKey: 'plg.notif.title',
    files: ['config.json', 'scheduled.json', 'news.json'],
    defaults(file) {
      if (file === 'scheduled.json') return notifSchedDefaults();
      if (file === 'news.json') return notifNewsDefaults();
      return notifConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'scheduled.json') return renderNotifSched(obj);
      if (file === 'news.json') return renderNotifNews(obj);
      return renderNotifConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'scheduled.json') return wireNotifSched(root, obj, onChange);
      if (file === 'news.json') return wireNotifNews(root, obj, onChange);
      return wireNotifConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra Map (Full Map & Mini-Map) ---------------- */
  const MAP_ICONS = ['home', 'skull', 'loot', 'car', 'anchor', 'flag', 'med', 'target', 'star', 'trader'];

  function mapConfigDefaults() {
    return {
      schemaVersion: 2,
      enabled: true,
      requireMapItem: false,
      requireCompassForDirection: false,
      showSelfPosition: true,
      showSelfDirection: true,
      allowPersonalMarkers: true,
      allowPersonal3DMarkers: true,
      maxPersonalMarkers: 40,
      allowPartySync: true,
      minimapEnabled: true,
      minimapDefaultVisible: true,
      minimapZoom: 0.14,
      minimapWidth: 220,
      minimapHeight: 220,
      minimapOffsetX: 30,
      minimapOffsetY: 187,
    };
  }

  function mergeMapConfig(obj) {
    return Object.assign({}, mapConfigDefaults(), obj || {});
  }

  function mapMarkersDefaults() {
    return {
      schemaVersion: 1,
      serverMarkers: [
        { id: 'srv_cherno', label: 'Chernogorsk Trader Hub', x: 6580, z: 2450, icon: 'trader', colorHex: '#4ADE80', radiusMeters: 120, showIn3D: true, enabled: true },
        { id: 'srv_stary', label: 'Stary Sobor Camp', x: 6060, z: 7730, icon: 'flag', colorHex: '#38BDF8', radiusMeters: 80, showIn3D: false, enabled: true },
        { id: 'srv_nwaf', label: 'NWAF PvP Zone', x: 4550, z: 10250, icon: 'skull', colorHex: '#EF4444', radiusMeters: 600, showIn3D: false, enabled: true },
      ],
    };
  }

  function mergeMapMarkers(obj) {
    const def = mapMarkersDefaults();
    const list = obj && Array.isArray(obj.serverMarkers) ? obj.serverMarkers : def.serverMarkers;
    return {
      schemaVersion: Number((obj && obj.schemaVersion) ?? 1),
      serverMarkers: list.map(m => ({
        id: String((m && m.id) || ''),
        label: String((m && m.label) || ''),
        x: Number((m && m.x) ?? 0),
        z: Number((m && m.z) ?? 0),
        icon: String((m && m.icon) || 'flag'),
        colorHex: String((m && m.colorHex) || '#E87A24'),
        radiusMeters: Number((m && m.radiusMeters) ?? 0),
        showIn3D: !!(m && m.showIn3D),
        enabled: m && m.enabled !== undefined ? !!m.enabled : true,
      })),
    };
  }

  function renderMapConfig(obj) {
    const d = mergeMapConfig(obj);
    return `
      <h3 style="margin:0 0 8px">${t('plg.map.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="mpEn" ${d.enabled ? 'checked' : ''}><label for="mpEn">${t('plg.map.en')}</label></div>
        <div class="field check"><input type="checkbox" id="mpReqM" ${d.requireMapItem ? 'checked' : ''}><label for="mpReqM">${t('plg.map.reqMap')}</label></div>
        <div class="field check"><input type="checkbox" id="mpReqC" ${d.requireCompassForDirection ? 'checked' : ''}><label for="mpReqC">${t('plg.map.reqComp')}</label></div>
        <div class="field check"><input type="checkbox" id="mpSelfP" ${d.showSelfPosition ? 'checked' : ''}><label for="mpSelfP">${t('plg.map.selfPos')}</label></div>
        <div class="field check"><input type="checkbox" id="mpSelfD" ${d.showSelfDirection ? 'checked' : ''}><label for="mpSelfD">${t('plg.map.selfDir')}</label></div>
        <div class="field check"><input type="checkbox" id="mpPers" ${d.allowPersonalMarkers ? 'checked' : ''}><label for="mpPers">${t('plg.map.pers')}</label></div>
        <div class="field check"><input type="checkbox" id="mpPers3d" ${d.allowPersonal3DMarkers ? 'checked' : ''}><label for="mpPers3d">${t('plg.map.pers3d')}</label></div>
        <div class="field check"><input type="checkbox" id="mpParty" ${d.allowPartySync ? 'checked' : ''}><label for="mpParty">${t('plg.map.partySync')}</label></div>
        <div class="field"><label>${t('plg.map.maxPers')}</label><input type="number" min="1" max="200" id="mpMaxPers" value="${Number(d.maxPersonalMarkers)}"></div>
      </div>
      <h3 style="margin:14px 0 8px">${t('plg.map.sec.mini')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="mpMmEn" ${d.minimapEnabled ? 'checked' : ''}><label for="mpMmEn">${t('plg.map.miniEn')}</label></div>
        <div class="field check"><input type="checkbox" id="mpMmDef" ${d.minimapDefaultVisible ? 'checked' : ''}><label for="mpMmDef">${t('plg.map.miniDef')}</label></div>
        <div class="field"><label>${t('plg.map.miniZoom')}</label><input type="number" step="0.02" min="0.05" max="0.60" id="mpMmZoom" value="${Number(d.minimapZoom)}"></div>
        <div class="field"><label>${t('plg.map.miniW')}</label><input type="number" min="140" max="420" id="mpMmW" value="${Number(d.minimapWidth)}"></div>
        <div class="field"><label>${t('plg.map.miniH')}</label><input type="number" min="140" max="420" id="mpMmH" value="${Number(d.minimapHeight)}"></div>
        <div class="field"><label>${t('plg.map.miniOx')}</label><input type="number" min="0" max="1600" id="mpMmOx" value="${Number(d.minimapOffsetX)}"></div>
        <div class="field"><label>${t('plg.map.miniOy')}</label><input type="number" min="0" max="1000" id="mpMmOy" value="${Number(d.minimapOffsetY)}"></div>
      </div>`;
  }

  function wireMapConfig(root, obj, onChange) {
    let cur = mergeMapConfig(obj);
    const read = () => {
      cur.enabled = $('#mpEn').checked;
      cur.requireMapItem = $('#mpReqM').checked;
      cur.requireCompassForDirection = $('#mpReqC').checked;
      cur.showSelfPosition = $('#mpSelfP').checked;
      cur.showSelfDirection = $('#mpSelfD').checked;
      cur.allowPersonalMarkers = $('#mpPers').checked;
      cur.allowPersonal3DMarkers = $('#mpPers3d').checked;
      cur.allowPartySync = $('#mpParty').checked;
      cur.maxPersonalMarkers = Math.min(200, Math.max(1, parseInt($('#mpMaxPers').value, 10) || 40));
      cur.minimapEnabled = $('#mpMmEn').checked;
      cur.minimapDefaultVisible = $('#mpMmDef').checked;
      cur.minimapZoom = Math.min(0.60, Math.max(0.05, parseFloat($('#mpMmZoom').value) || 0.14));
      cur.minimapWidth = Math.min(420, Math.max(140, parseInt($('#mpMmW').value, 10) || 220));
      cur.minimapHeight = Math.min(420, Math.max(140, parseInt($('#mpMmH').value, 10) || 220));
      cur.minimapOffsetX = Math.max(0, parseInt($('#mpMmOx').value, 10) || 0);
      cur.minimapOffsetY = Math.max(0, parseInt($('#mpMmOy').value, 10) || 0);
      onChange(cur);
    };
    root.querySelectorAll('input').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function renderMapMarkers(obj) {
    const d = mergeMapMarkers(obj);
    const cards = d.serverMarkers.map((m, i) => {
      const icOpts = MAP_ICONS.map(icName => `<option value="${icName}" ${m.icon === icName ? 'selected' : ''}>${icName}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-mpm-en="${i}" ${m.enabled ? 'checked' : ''}>
            <span>${esc(m.label || m.id || 'Marker')}</span>
          </label>
          <button type="button" class="btn sm danger" data-mpm-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-mpm-id="${i}" value="${esc(m.id)}"></div>
          <div class="field"><label>${t('plg.map.label')}</label><input type="text" data-mpm-lbl="${i}" value="${esc(m.label)}"></div>
          <div class="field"><label>X</label><input type="number" step="1" data-mpm-x="${i}" value="${Number(m.x)}"></div>
          <div class="field"><label>Z</label><input type="number" step="1" data-mpm-z="${i}" value="${Number(m.z)}"></div>
          <div class="field"><label>${t('plg.notif.icon')}</label><select data-mpm-ic="${i}">${icOpts}</select></div>
          <div class="field"><label>${t('plg.notif.color')}</label><input type="text" class="mono" data-mpm-col="${i}" value="${esc(m.colorHex)}"></div>
          <div class="field"><label>${t('plg.map.rad')}</label><input type="number" min="0" data-mpm-rad="${i}" value="${Number(m.radiusMeters)}"></div>
          <div class="field check"><input type="checkbox" data-mpm-3d="${i}" ${m.showIn3D ? 'checked' : ''}><label>${t('plg.map.show3d')}</label></div>
        </div>
      </div>`;
    }).join('');

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.map.sec.markers')} (${d.serverMarkers.length})</h3>
        <button type="button" class="btn sm filled" id="mpmAddBtn">${t('plg.map.addMarker')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireMapMarkers(root, obj, onChange) {
    let cur = mergeMapMarkers(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderMapMarkers(cur); wireMapMarkers(root, cur, onChange); };

    const read = () => {
      root.querySelectorAll('[data-mpm-en]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmEn]; if (m) m.enabled = el.checked; });
      root.querySelectorAll('[data-mpm-id]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmId]; if (m) m.id = el.value.trim(); });
      root.querySelectorAll('[data-mpm-lbl]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmLbl]; if (m) m.label = el.value; });
      root.querySelectorAll('[data-mpm-x]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmX]; if (m) m.x = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-mpm-z]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmZ]; if (m) m.z = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-mpm-ic]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmIc]; if (m) m.icon = el.value; });
      root.querySelectorAll('[data-mpm-col]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmCol]; if (m) m.colorHex = el.value.trim(); });
      root.querySelectorAll('[data-mpm-rad]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpmRad]; if (m) m.radiusMeters = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-mpm-3d]').forEach(el => { const m = cur.serverMarkers[+el.dataset.mpm3d]; if (m) m.showIn3D = el.checked; });
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#mpmAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.serverMarkers.push({ id: 'srv_' + (cur.serverMarkers.length + 1), label: 'Server Marker', x: 6500, z: 2500, icon: 'flag', colorHex: '#E87A24', radiusMeters: 0, showIn3D: true, enabled: true });
      rerender();
    };
    root.querySelectorAll('[data-mpm-del]').forEach(b => b.onclick = () => { cur.serverMarkers.splice(+b.dataset.mpmDel, 1); rerender(); });
  }

  window.VATRA_PLUGINS.Map = {
    titleKey: 'plg.map.title',
    files: ['config.json', 'markers.json'],
    defaults(file) { return file === 'markers.json' ? mapMarkersDefaults() : mapConfigDefaults(); },
    render(obj, onChange, file) { return file === 'markers.json' ? renderMapMarkers(obj) : renderMapConfig(obj); },
    wire(root, obj, onChange, file) { return file === 'markers.json' ? wireMapMarkers(root, obj, onChange) : wireMapConfig(root, obj, onChange); },
  };

  /* ---------------- Vatra Drops (Airdrops / Loot / Points) ---------------- */
  const DROPS_UI = { tblIdx: 0 };
  const SMOKE_COLORS = ['yellow', 'red', 'green', 'purple', 'white'];

  function dropsConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      intervalSec: 2400,
      intervalJitterSec: 600,
      minPlayersForDrop: 1,
      maxActiveDrops: 2,
      planeSpeedMps: 85,
      planeAltitudeM: 280,
      descentSpeedMps: 7,
      lockTimeSec: 180,
      despawnAfterSec: 1800,
      flareEnabled: true,
      flareGlobalCooldownSec: 900,
      flareBlockInSafezone: true,
      flareSafezones: [{ name: 'Cherno Trader Safezone', x: 6580, z: 2450, radiusM: 180 }],
      useSkillsIntegration: true,
      useExpansionAi: true,
    };
  }

  function mergeDropsConfig(obj) {
    const def = dropsConfigDefaults();
    const src = Object.assign({}, def, obj || {});
    src.flareSafezones = Array.isArray(obj && obj.flareSafezones)
      ? obj.flareSafezones.map(s => ({ name: String((s && s.name) || 'Safezone'), x: Number((s && s.x) ?? 0), z: Number((s && s.z) ?? 0), radiusM: Number((s && s.radiusM) ?? 150) }))
      : def.flareSafezones.map(s => Object.assign({}, s));
    return src;
  }

  function dropsTypesDefaults() {
    return {
      schemaVersion: 1,
      dropTypes: [
        { id: 'supply', name: 'Supply Airdrop', enabled: true, weight: 40, containerClass: 'Vatra_DropContainer_Supply', lootTableId: 'tbl_supply', zombieWaves: 1, zombieCount: 5, aiGuardCount: 0, aiLoadoutPreset: 'HumanLoadout', smokeColor: 'yellow', notifyTitle: 'Supply Airdrop Inbound', mapIcon: 'loot', mapColorHex: '#FACC15', mapRadiusM: 120 },
        { id: 'military', name: 'Military Airdrop', enabled: true, weight: 30, containerClass: 'Vatra_DropContainer_Military', lootTableId: 'tbl_military', zombieWaves: 2, zombieCount: 6, aiGuardCount: 3, aiLoadoutPreset: 'BanditLoadout', smokeColor: 'red', notifyTitle: 'Military Airdrop Inbound', mapIcon: 'target', mapColorHex: '#EF4444', mapRadiusM: 150 },
        { id: 'medical', name: 'Medical Airdrop', enabled: true, weight: 20, containerClass: 'Vatra_DropContainer_Medical', lootTableId: 'tbl_medical', zombieWaves: 1, zombieCount: 5, aiGuardCount: 0, aiLoadoutPreset: 'HumanLoadout', smokeColor: 'green', notifyTitle: 'Medical Relief Drop Inbound', mapIcon: 'med', mapColorHex: '#4ADE80', mapRadiusM: 100 },
        { id: 'elite', name: 'Elite Spec-Ops Drop', enabled: true, weight: 10, containerClass: 'Vatra_DropContainer_Elite', lootTableId: 'tbl_elite', zombieWaves: 2, zombieCount: 8, aiGuardCount: 4, aiLoadoutPreset: 'MercenaryLoadout', smokeColor: 'purple', notifyTitle: 'HIGH-VALUE ELITE AIRDROP!', mapIcon: 'star', mapColorHex: '#A855F7', mapRadiusM: 180 },
      ],
    };
  }

  function mergeDropsTypes(obj) {
    const def = dropsTypesDefaults();
    const list = obj && Array.isArray(obj.dropTypes) && obj.dropTypes.length ? obj.dropTypes : def.dropTypes;
    return {
      schemaVersion: Number((obj && obj.schemaVersion) ?? 1),
      dropTypes: list.map(dt => ({
        id: String((dt && dt.id) || ''),
        name: String((dt && dt.name) || ''),
        enabled: dt && dt.enabled !== undefined ? !!dt.enabled : true,
        weight: Math.max(1, Number((dt && dt.weight) ?? 20)),
        containerClass: String((dt && dt.containerClass) || 'Vatra_DropContainer_Supply'),
        lootTableId: String((dt && dt.lootTableId) || 'tbl_supply'),
        zombieWaves: Math.max(0, Number((dt && dt.zombieWaves) ?? 1)),
        zombieCount: Math.max(0, Number((dt && dt.zombieCount) ?? 5)),
        aiGuardCount: Math.max(0, Number((dt && dt.aiGuardCount) ?? 0)),
        aiLoadoutPreset: String((dt && dt.aiLoadoutPreset) || 'HumanLoadout'),
        smokeColor: String((dt && dt.smokeColor) || 'yellow'),
        notifyTitle: String((dt && dt.notifyTitle) || 'Airdrop Incoming'),
        mapIcon: String((dt && dt.mapIcon) || 'loot'),
        mapColorHex: String((dt && dt.mapColorHex) || '#F59E0B'),
        mapRadiusM: Math.max(0, Number((dt && dt.mapRadiusM) ?? 120)),
      })),
    };
  }

  function dropsLootDefaults() {
    return {
      schemaVersion: 1,
      tables: [
        { id: 'tbl_supply', minItems: 5, maxItems: 8, items: [{ classname: 'TacticalBaconCan', weight: 30, minQty: 1, maxQty: 3, attachments: [] }, { classname: 'Canteen', weight: 25, minQty: 1, maxQty: 1, attachments: [] }, { classname: 'DuctTape', weight: 25, minQty: 1, maxQty: 2, attachments: [] }] },
        { id: 'tbl_military', minItems: 5, maxItems: 8, items: [{ classname: 'M4A1', weight: 15, minQty: 1, maxQty: 1, attachments: ['M4_CarryHandleOptic', 'Mag_STANAG_30Rnd', 'M4_OEBttstck'] }, { classname: 'PlateCarrierVest', weight: 15, minQty: 1, maxQty: 1, attachments: [] }, { classname: 'AmmoBox_556x45_20Rnd', weight: 30, minQty: 1, maxQty: 3, attachments: [] }] },
        { id: 'tbl_medical', minItems: 5, maxItems: 8, items: [{ classname: 'SalineBagIV', weight: 30, minQty: 1, maxQty: 2, attachments: [] }, { classname: 'Morphine', weight: 25, minQty: 1, maxQty: 2, attachments: [] }, { classname: 'BandageDressing', weight: 35, minQty: 2, maxQty: 4, attachments: [] }] },
        { id: 'tbl_elite', minItems: 6, maxItems: 10, items: [{ classname: 'FAL', weight: 15, minQty: 1, maxQty: 1, attachments: ['Fal_FoldingBttstck', 'Mag_FAL_20Rnd'] }, { classname: 'NVGoggles', weight: 15, minQty: 1, maxQty: 1, attachments: ['Battery9V'] }, { classname: 'M67Grenade', weight: 20, minQty: 1, maxQty: 3, attachments: [] }] },
      ],
    };
  }

  function mergeDropsLoot(obj) {
    const def = dropsLootDefaults();
    const list = obj && Array.isArray(obj.tables) && obj.tables.length ? obj.tables : def.tables;
    return {
      schemaVersion: Number((obj && obj.schemaVersion) ?? 1),
      tables: list.map(tb => ({
        id: String((tb && tb.id) || ''),
        minItems: Math.max(1, Number((tb && tb.minItems) ?? 4)),
        maxItems: Math.max(1, Number((tb && tb.maxItems) ?? 7)),
        items: Array.isArray(tb && tb.items) ? tb.items.map(it => ({
          classname: String((it && it.classname) || ''),
          weight: Math.max(1, Number((it && it.weight) ?? 20)),
          minQty: Math.max(1, Number((it && it.minQty) ?? 1)),
          maxQty: Math.max(1, Number((it && it.maxQty) ?? 1)),
          attachments: Array.isArray(it && it.attachments) ? it.attachments.map(String).filter(Boolean) : [],
        })) : [],
      })),
    };
  }

  function dropsPointsDefaults() {
    return {
      schemaVersion: 1,
      points: [
        { id: 'balota', name: 'Balota Airfield', enabled: true, x: 4950, z: 2450, radiusM: 120, allowedDropTypes: [] },
        { id: 'vybor', name: 'Vybor Field', enabled: true, x: 3850, z: 8850, radiusM: 150, allowedDropTypes: [] },
        { id: 'nwaf', name: 'NWAF Runway', enabled: true, x: 4600, z: 10300, radiusM: 160, allowedDropTypes: [] },
        { id: 'stary', name: 'Stary Sobor Meadow', enabled: true, x: 6150, z: 7750, radiusM: 130, allowedDropTypes: [] },
        { id: 'zeleno', name: 'Zelenogorsk Outskirts', enabled: true, x: 2650, z: 5250, radiusM: 130, allowedDropTypes: [] },
        { id: 'krasno', name: 'Krasnostav Airfield', enabled: true, x: 12100, z: 12650, radiusM: 150, allowedDropTypes: [] },
        { id: 'gorka', name: 'Gorka Valley', enabled: true, x: 9650, z: 8800, radiusM: 130, allowedDropTypes: [] },
        { id: 'tisy', name: 'Tisy Approach', enabled: true, x: 1650, z: 13850, radiusM: 140, allowedDropTypes: [] },
      ],
    };
  }

  function mergeDropsPoints(obj) {
    const def = dropsPointsDefaults();
    const list = obj && Array.isArray(obj.points) && obj.points.length ? obj.points : def.points;
    return {
      schemaVersion: Number((obj && obj.schemaVersion) ?? 1),
      points: list.map(p => ({
        id: String((p && p.id) || ''),
        name: String((p && p.name) || ''),
        enabled: p && p.enabled !== undefined ? !!p.enabled : true,
        x: Number((p && p.x) ?? 0),
        z: Number((p && p.z) ?? 0),
        radiusM: Math.max(10, Number((p && p.radiusM) ?? 120)),
        allowedDropTypes: Array.isArray(p && p.allowedDropTypes) ? p.allowedDropTypes.map(String).filter(Boolean) : [],
      })),
    };
  }

  function renderDropsLiveCard() {
    const online = !!(P.data && P.data.bridge && P.data.bridge.online);
    const players = (P.data && P.data.bridge && Array.isArray(P.data.bridge.players)) ? P.data.bridge.players : [];
    const typeOpts = ['<option value="">' + esc(t('plg.drops.random')) + '</option>', 'supply', 'military', 'medical', 'elite']
      .map((x, idx) => idx === 0 ? x : `<option value="${x}">${x}</option>`).join('');
    const plOpts = ['<option value="">' + esc(t('plg.drops.fillPlayerNone')) + '</option>']
      .concat(players.filter(p => p && Array.isArray(p.pos) && p.pos.length >= 3).map((p, idx) =>
        `<option value="${idx}">${esc(p.name || p.steamId || ('Player ' + (idx + 1)))} (${Math.round(Number(p.pos[0]) || 0)} / ${Math.round(Number(p.pos[2]) || 0)})</option>`
      )).join('');
    return `
      <div style="border:1px solid var(--line,rgba(255,255,255,.14));border-radius:10px;padding:12px;margin-bottom:14px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <b>${t('plg.drops.liveCard')}</b>
          ${online ? `<span class="tag ok">${t('plg.online')}</span>` : `<span class="tag">${t('plg.notif.needBridge')}</span>`}
        </div>
        <div class="form">
          <div class="field"><label>${t('plg.drops.pickType')}</label><select id="drLiveType">${typeOpts}</select></div>
          <div class="field"><label>${t('plg.drops.targetMode')}</label><select id="drLiveMode"><option value="point">${t('plg.drops.modePoint')}</option><option value="coords">${t('plg.drops.modeCoords')}</option></select></div>
          <div class="field full" id="drLivePtWrap"><label>${t('plg.drops.pickPoint')}</label><input type="text" class="mono" id="drLivePt" placeholder="e.g. nwaf"></div>
          <div class="field" id="drLiveXWrap" style="display:none"><label>${t('plg.drops.coordX')}</label><input type="number" step="1" min="0" id="drLiveX" placeholder="6500"></div>
          <div class="field" id="drLiveZWrap" style="display:none"><label>${t('plg.drops.coordZ')}</label><input type="number" step="1" min="0" id="drLiveZ" placeholder="2500"></div>
          <div class="field" id="drLiveRadWrap" style="display:none"><label>${t('plg.drops.scatter')}</label><input type="number" min="0" max="500" id="drLiveRad" value="0"></div>
          <div class="field" id="drLiveLocWrap" style="display:none"><label>${t('plg.drops.locName')}</label><input type="text" id="drLiveLoc" placeholder="Admin Event"></div>
          <div class="field full" id="drLivePlWrap" style="display:none"><label>${t('plg.drops.fillPlayer')}</label><select id="drLivePlSel">${plOpts}</select></div>
        </div>
        <div class="dim" id="drLiveHint" style="display:none;font-size:12px;margin-top:6px">${esc(t('plg.drops.coordsHint'))}</div>
        <div class="row" style="justify-content:flex-end;margin-top:8px">
          <button type="button" class="btn sm filled" id="drLiveBtn" ${online ? '' : 'disabled'}>${t('plg.drops.spawnNow')}</button>
        </div>
      </div>`;
  }

  function wireDropsLiveCard() {
    const modeSel = $('#drLiveMode');
    const ptWrap = $('#drLivePtWrap');
    const coordWraps = ['#drLiveXWrap', '#drLiveZWrap', '#drLiveRadWrap', '#drLiveLocWrap', '#drLivePlWrap', '#drLiveHint'].map(sel => $(sel));
    const applyMode = () => {
      const isCoords = modeSel && modeSel.value === 'coords';
      if (ptWrap) ptWrap.style.display = isCoords ? 'none' : '';
      coordWraps.forEach(el => { if (el) el.style.display = isCoords ? '' : 'none'; });
    };
    if (modeSel) { modeSel.onchange = applyMode; applyMode(); }

    const plSel = $('#drLivePlSel');
    if (plSel) {
      plSel.onchange = () => {
        const players = (P.data && P.data.bridge && Array.isArray(P.data.bridge.players))
          ? P.data.bridge.players.filter(p => p && Array.isArray(p.pos) && p.pos.length >= 3)
          : [];
        const p = plSel.value === '' ? null : players[+plSel.value];
        if (p) {
          const xEl = $('#drLiveX'), zEl = $('#drLiveZ');
          if (xEl) xEl.value = String(Math.round((Number(p.pos[0]) || 0) + 150));
          if (zEl) zEl.value = String(Math.round(Number(p.pos[2]) || 0));
        }
      };
    }

    const btn = $('#drLiveBtn');
    if (!btn) return;
    btn.onclick = async () => {
      const isCoords = modeSel && modeSel.value === 'coords';
      const payloadObj = { typeId: $('#drLiveType').value || '' };
      if (isCoords) {
        const x = parseFloat($('#drLiveX').value);
        const z = parseFloat($('#drLiveZ').value);
        if (!Number.isFinite(x) || !Number.isFinite(z) || x <= 0 || z <= 0) {
          toast(t('plg.drops.badCoords'), 'err');
          return;
        }
        payloadObj.hasCoords = true;
        payloadObj.x = x;
        payloadObj.z = z;
        payloadObj.scatterRadiusM = Math.max(0, Math.min(500, parseFloat($('#drLiveRad').value) || 0));
        payloadObj.locationName = ($('#drLiveLoc').value || '').trim();
      } else {
        payloadObj.pointId = ($('#drLivePt').value || '').trim();
      }
      try {
        const res = await api('/api/plugins/bridge/command', { cmd: 'spawn_drop', plugin: 'Drops', payload: JSON.stringify(payloadObj) });
        toast(msgOf(res), 'ok');
      } catch (e) { toast(e.message, 'err'); }
    };
  }

  function renderDropsConfig(obj) {
    const d = mergeDropsConfig(obj);
    const szRows = d.flareSafezones.map((s, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.1));border-radius:8px;padding:8px;margin-bottom:6px;display:grid;grid-template-columns:1.2fr 90px 90px 90px auto;gap:8px;align-items:center">
        <input type="text" data-drsz-nm="${i}" value="${esc(s.name)}">
        <input type="number" data-drsz-x="${i}" value="${Number(s.x)}" title="X">
        <input type="number" data-drsz-z="${i}" value="${Number(s.z)}" title="Z">
        <input type="number" min="10" data-drsz-r="${i}" value="${Number(s.radiusM)}" title="R (m)">
        <button type="button" class="btn sm danger" data-drsz-del="${i}">×</button>
      </div>`).join('');

    return `
      ${renderDropsLiveCard()}
      <h3 style="margin:0 0 8px">${t('plg.drops.sec.general')}</h3>
      <div class="form">
        <div class="field check"><input type="checkbox" id="drEn" ${d.enabled ? 'checked' : ''}><label for="drEn">${t('plg.drops.en')}</label></div>
        <div class="field check"><input type="checkbox" id="drFlEn" ${d.flareEnabled ? 'checked' : ''}><label for="drFlEn">${t('plg.drops.flareEn')}</label></div>
        <div class="field check"><input type="checkbox" id="drFlSz" ${d.flareBlockInSafezone ? 'checked' : ''}><label for="drFlSz">${t('plg.drops.flareSz')}</label></div>
        <div class="field check"><input type="checkbox" id="drSk" ${d.useSkillsIntegration ? 'checked' : ''}><label for="drSk">${t('plg.drops.useSk')}</label></div>
        <div class="field check"><input type="checkbox" id="drAi" ${d.useExpansionAi ? 'checked' : ''}><label for="drAi">${t('plg.drops.useAi')}</label></div>
        <div class="field"><label>${t('plg.drops.int')}</label><input type="number" min="120" id="drInt" value="${Number(d.intervalSec)}"></div>
        <div class="field"><label>${t('plg.drops.jit')}</label><input type="number" min="0" id="drJit" value="${Number(d.intervalJitterSec)}"></div>
        <div class="field"><label>${t('plg.drops.minPl')}</label><input type="number" min="0" id="drMinPl" value="${Number(d.minPlayersForDrop)}"></div>
        <div class="field"><label>${t('plg.drops.maxAct')}</label><input type="number" min="1" max="8" id="drMaxAct" value="${Number(d.maxActiveDrops)}"></div>
        <div class="field"><label>${t('plg.drops.spd')}</label><input type="number" min="30" max="250" id="drSpd" value="${Number(d.planeSpeedMps)}"></div>
        <div class="field"><label>${t('plg.drops.alt')}</label><input type="number" min="120" max="800" id="drAlt" value="${Number(d.planeAltitudeM)}"></div>
        <div class="field"><label>${t('plg.drops.dsc')}</label><input type="number" min="2" max="35" id="drDsc" value="${Number(d.descentSpeedMps)}"></div>
        <div class="field"><label>${t('plg.drops.lock')}</label><input type="number" min="0" max="1800" id="drLock" value="${Number(d.lockTimeSec)}"></div>
        <div class="field"><label>${t('plg.drops.desp')}</label><input type="number" min="120" max="7200" id="drDesp" value="${Number(d.despawnAfterSec)}"></div>
        <div class="field"><label>${t('plg.drops.flareCd')}</label><input type="number" min="0" max="7200" id="drFlCd" value="${Number(d.flareGlobalCooldownSec)}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('plg.drops.szList')} (${d.flareSafezones.length})</h3>
        <button type="button" class="btn sm filled" id="drAddSzBtn">${t('plg.drops.addSz')}</button>
      </div>
      <div>${szRows}</div>`;
  }

  function wireDropsConfig(root, obj, onChange) {
    let cur = mergeDropsConfig(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderDropsConfig(cur); wireDropsConfig(root, cur, onChange); };
    wireDropsLiveCard();

    const read = () => {
      cur.enabled = $('#drEn').checked;
      cur.flareEnabled = $('#drFlEn').checked;
      cur.flareBlockInSafezone = $('#drFlSz').checked;
      cur.useSkillsIntegration = $('#drSk').checked;
      cur.useExpansionAi = $('#drAi').checked;
      cur.intervalSec = Math.max(120, parseInt($('#drInt').value, 10) || 2400);
      cur.intervalJitterSec = Math.max(0, parseInt($('#drJit').value, 10) || 0);
      cur.minPlayersForDrop = Math.max(0, parseInt($('#drMinPl').value, 10) || 0);
      cur.maxActiveDrops = Math.min(8, Math.max(1, parseInt($('#drMaxAct').value, 10) || 2));
      cur.planeSpeedMps = Math.min(250, Math.max(30, parseFloat($('#drSpd').value) || 85));
      cur.planeAltitudeM = Math.min(800, Math.max(120, parseFloat($('#drAlt').value) || 280));
      cur.descentSpeedMps = Math.min(35, Math.max(2, parseFloat($('#drDsc').value) || 7));
      cur.lockTimeSec = Math.max(0, parseInt($('#drLock').value, 10) || 0);
      cur.despawnAfterSec = Math.max(120, parseInt($('#drDesp').value, 10) || 1800);
      cur.flareGlobalCooldownSec = Math.max(0, parseInt($('#drFlCd').value, 10) || 0);

      root.querySelectorAll('[data-drsz-nm]').forEach(el => { const s = cur.flareSafezones[+el.dataset.drszNm]; if (s) s.name = el.value; });
      root.querySelectorAll('[data-drsz-x]').forEach(el => { const s = cur.flareSafezones[+el.dataset.drszX]; if (s) s.x = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-drsz-z]').forEach(el => { const s = cur.flareSafezones[+el.dataset.drszZ]; if (s) s.z = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-drsz-r]').forEach(el => { const s = cur.flareSafezones[+el.dataset.drszR]; if (s) s.radiusM = Math.max(10, parseFloat(el.value) || 150); });
      onChange(cur);
    };
    root.querySelectorAll('input:not([id^="drLive"]), select:not([id^="drLive"])').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#drAddSzBtn');
    if (addBtn) addBtn.onclick = () => { cur.flareSafezones.push({ name: 'Safezone', x: 6500, z: 2500, radiusM: 150 }); rerender(); };
    root.querySelectorAll('[data-drsz-del]').forEach(b => b.onclick = () => { cur.flareSafezones.splice(+b.dataset.drszDel, 1); rerender(); });
  }

  function renderDropsTypes(obj) {
    const d = mergeDropsTypes(obj);
    const cards = d.dropTypes.map((dt, i) => {
      const smOpts = SMOKE_COLORS.map(c => `<option value="${c}" ${dt.smokeColor === c ? 'selected' : ''}>${c}</option>`).join('');
      const icOpts = MAP_ICONS.map(icName => `<option value="${icName}" ${dt.mapIcon === icName ? 'selected' : ''}>${icName}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-drt-en="${i}" ${dt.enabled ? 'checked' : ''}>
            <span>${esc(dt.name || dt.id)}</span>
          </label>
          <button type="button" class="btn sm danger" data-drt-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-drt-id="${i}" value="${esc(dt.id)}"></div>
          <div class="field"><label>${t('plg.map.label')}</label><input type="text" data-drt-nm="${i}" value="${esc(dt.name)}"></div>
          <div class="field"><label>${t('plg.craft.drop.weight')}</label><input type="number" min="1" data-drt-w="${i}" value="${Number(dt.weight)}"></div>
          <div class="field"><label>${t('plg.drops.cntCls')}</label><input type="text" class="mono" data-drt-cls="${i}" value="${esc(dt.containerClass)}"></div>
          <div class="field"><label>${t('plg.drops.tbl')}</label><input type="text" class="mono" data-drt-tbl="${i}" value="${esc(dt.lootTableId)}"></div>
          <div class="field"><label>${t('plg.drops.smoke')}</label><select data-drt-smk="${i}">${smOpts}</select></div>
          <div class="field"><label>${t('plg.drops.zWaves')}</label><input type="number" min="0" max="5" data-drt-zw="${i}" value="${Number(dt.zombieWaves)}"></div>
          <div class="field"><label>${t('plg.drops.zCnt')}</label><input type="number" min="0" max="30" data-drt-zc="${i}" value="${Number(dt.zombieCount)}"></div>
          <div class="field"><label>${t('plg.drops.aiCnt')}</label><input type="number" min="0" max="20" data-drt-ac="${i}" value="${Number(dt.aiGuardCount)}"></div>
          <div class="field"><label>${t('plg.drops.aiLoad')}</label><input type="text" class="mono" data-drt-al="${i}" value="${esc(dt.aiLoadoutPreset)}"></div>
          <div class="field"><label>${t('plg.notif.icon')}</label><select data-drt-mic="${i}">${icOpts}</select></div>
          <div class="field"><label>${t('plg.notif.color')}</label><input type="text" class="mono" data-drt-mcol="${i}" value="${esc(dt.mapColorHex)}"></div>
          <div class="field"><label>${t('plg.map.rad')}</label><input type="number" min="0" data-drt-mrad="${i}" value="${Number(dt.mapRadiusM)}"></div>
          <div class="field"><label>${t('plg.drops.ntfTitle')}</label><input type="text" data-drt-ntf="${i}" value="${esc(dt.notifyTitle)}"></div>
        </div>
      </div>`;
    }).join('');

    return `
      ${renderDropsLiveCard()}
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.drops.sec.types')} (${d.dropTypes.length})</h3>
        <button type="button" class="btn sm filled" id="drtAddBtn">${t('plg.drops.addType')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireDropsTypes(root, obj, onChange) {
    let cur = mergeDropsTypes(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderDropsTypes(cur); wireDropsTypes(root, cur, onChange); };
    wireDropsLiveCard();

    const read = () => {
      root.querySelectorAll('[data-drt-en]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtEn]; if (dt) dt.enabled = el.checked; });
      root.querySelectorAll('[data-drt-id]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtId]; if (dt) dt.id = el.value.trim(); });
      root.querySelectorAll('[data-drt-nm]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtNm]; if (dt) dt.name = el.value; });
      root.querySelectorAll('[data-drt-w]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtW]; if (dt) dt.weight = Math.max(1, parseInt(el.value, 10) || 20); });
      root.querySelectorAll('[data-drt-cls]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtCls]; if (dt) dt.containerClass = el.value.trim(); });
      root.querySelectorAll('[data-drt-tbl]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtTbl]; if (dt) dt.lootTableId = el.value.trim(); });
      root.querySelectorAll('[data-drt-smk]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtSmk]; if (dt) dt.smokeColor = el.value; });
      root.querySelectorAll('[data-drt-zw]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtZw]; if (dt) dt.zombieWaves = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-drt-zc]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtZc]; if (dt) dt.zombieCount = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-drt-ac]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtAc]; if (dt) dt.aiGuardCount = Math.max(0, parseInt(el.value, 10) || 0); });
      root.querySelectorAll('[data-drt-al]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtAl]; if (dt) dt.aiLoadoutPreset = el.value.trim(); });
      root.querySelectorAll('[data-drt-mic]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtMic]; if (dt) dt.mapIcon = el.value; });
      root.querySelectorAll('[data-drt-mcol]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtMcol]; if (dt) dt.mapColorHex = el.value.trim(); });
      root.querySelectorAll('[data-drt-mrad]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtMrad]; if (dt) dt.mapRadiusM = Math.max(0, parseFloat(el.value) || 0); });
      root.querySelectorAll('[data-drt-ntf]').forEach(el => { const dt = cur.dropTypes[+el.dataset.drtNtf]; if (dt) dt.notifyTitle = el.value; });
      onChange(cur);
    };
    root.querySelectorAll('input:not([id^="drLive"]), select:not([id^="drLive"])').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#drtAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.dropTypes.push({ id: 'drop_' + (cur.dropTypes.length + 1), name: 'Custom Drop', enabled: true, weight: 20, containerClass: 'Vatra_DropContainer_Supply', lootTableId: 'tbl_supply', zombieWaves: 1, zombieCount: 5, aiGuardCount: 0, aiLoadoutPreset: 'HumanLoadout', smokeColor: 'yellow', notifyTitle: 'Airdrop Inbound', mapIcon: 'loot', mapColorHex: '#F59E0B', mapRadiusM: 120 });
      rerender();
    };
    root.querySelectorAll('[data-drt-del]').forEach(b => b.onclick = () => { cur.dropTypes.splice(+b.dataset.drtDel, 1); rerender(); });
  }

  function renderDropsLoot(obj) {
    const d = mergeDropsLoot(obj);
    if (DROPS_UI.tblIdx >= d.tables.length) DROPS_UI.tblIdx = Math.max(0, d.tables.length - 1);
    const tbl = d.tables[DROPS_UI.tblIdx] || null;

    const listHtml = d.tables.map((tb, i) => `
      <button type="button" class="plg-craft-item ${i === DROPS_UI.tblIdx ? 'on' : ''}" data-drl-pick="${i}">
        <div class="row" style="justify-content:space-between;gap:6px">
          <b class="mono" style="font-size:13px">${esc(tb.id)}</b>
          <span class="tag">${tb.items.length}</span>
        </div>
        <div class="dim" style="font-size:11px">${tb.minItems}–${tb.maxItems} items</div>
      </button>`).join('');

    let det = `<div class="empty">${t('plg.drops.pickTbl')}</div>`;
    if (tbl) {
      const itemsHtml = tbl.items.map((it, idx) => `
        <div style="border:1px solid var(--line,rgba(255,255,255,.1));border-radius:8px;padding:8px;margin-bottom:6px;background:rgba(255,255,255,.02)">
          <div class="plg-craft-drop">
            <div class="row" style="gap:6px;min-width:0">
              <input type="text" class="mono" list="plgClassList" data-drli-cls="${idx}" value="${esc(it.classname)}" placeholder="Classname" style="flex:1;min-width:0">
              ${it.classname ? `<span class="tag mono" data-cls="${esc(it.classname)}">?</span>` : ''}
            </div>
            <input type="number" min="1" data-drli-w="${idx}" value="${Number(it.weight)}" title="${esc(t('plg.craft.drop.weight'))}">
            <input type="number" min="1" data-drli-min="${idx}" value="${Number(it.minQty)}" title="${esc(t('plg.craft.drop.min'))}">
            <input type="number" min="1" data-drli-max="${idx}" value="${Number(it.maxQty)}" title="${esc(t('plg.craft.drop.max'))}">
            <button type="button" class="btn sm danger" data-drli-del="${idx}">×</button>
          </div>
          <div class="field" style="margin-top:6px"><label>${t('plg.drops.atts')}</label><input type="text" class="mono" data-drli-att="${idx}" value="${esc((it.attachments || []).join(', '))}" placeholder="Mag_STANAG_30Rnd, M4_OEBttstck"></div>
        </div>`).join('');

      det = `
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px">
          <b class="mono">${esc(tbl.id)}</b>
          <button type="button" class="btn sm danger" id="drlDelTblBtn">${t('plg.craft.del')}</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" id="drlId" value="${esc(tbl.id)}"></div>
          <div class="field"><label>${t('plg.drops.minIt')}</label><input type="number" min="1" max="30" id="drlMin" value="${Number(tbl.minItems)}"></div>
          <div class="field"><label>${t('plg.drops.maxIt')}</label><input type="number" min="1" max="40" id="drlMax" value="${Number(tbl.maxItems)}"></div>
        </div>
        <div class="row" style="justify-content:space-between;align-items:center;margin:12px 0 6px">
          <b style="font-size:13px">Items (${tbl.items.length})</b>
          <button type="button" class="btn sm" id="drlAddItemBtn">${t('plg.drops.addItem')}</button>
        </div>
        <div class="plg-craft-drop dim" style="font-size:11px;margin-bottom:4px">
          <span>${t('plg.craft.drop.cls')}</span><span>${t('plg.craft.drop.weight')}</span><span>${t('plg.craft.drop.min')}</span><span>${t('plg.craft.drop.max')}</span><span></span>
        </div>
        <div>${itemsHtml}</div>`;
    }

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.drops.sec.loot')} (${d.tables.length})</h3>
        <button type="button" class="btn sm filled" id="drlAddTblBtn">${t('plg.drops.addTbl')}</button>
      </div>
      <div class="plg-craft-wrap">
        <div class="plg-craft-list">${listHtml}</div>
        <div class="plg-craft-det">${det}</div>
      </div>`;
  }

  function wireDropsLoot(root, obj, onChange) {
    let cur = mergeDropsLoot(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderDropsLoot(cur); wireDropsLoot(root, cur, onChange); };
    wireClassAutocomplete(root);

    const addTbl = $('#drlAddTblBtn');
    if (addTbl) addTbl.onclick = () => { cur.tables.push({ id: 'tbl_' + (cur.tables.length + 1), minItems: 4, maxItems: 7, items: [] }); DROPS_UI.tblIdx = cur.tables.length - 1; rerender(); };
    root.querySelectorAll('[data-drl-pick]').forEach(b => b.onclick = () => { DROPS_UI.tblIdx = +b.dataset.drlPick; rerender(); });

    const tbl = cur.tables[DROPS_UI.tblIdx];
    if (!tbl) return;

    const read = () => {
      tbl.id = $('#drlId').value.trim();
      tbl.minItems = Math.max(1, parseInt($('#drlMin').value, 10) || 4);
      tbl.maxItems = Math.max(tbl.minItems, parseInt($('#drlMax').value, 10) || tbl.minItems);
      root.querySelectorAll('[data-drli-cls]').forEach(el => { const it = tbl.items[+el.dataset.drliCls]; if (it) it.classname = el.value.trim(); });
      root.querySelectorAll('[data-drli-w]').forEach(el => { const it = tbl.items[+el.dataset.drliW]; if (it) it.weight = Math.max(1, parseInt(el.value, 10) || 10); });
      root.querySelectorAll('[data-drli-min]').forEach(el => { const it = tbl.items[+el.dataset.drliMin]; if (it) it.minQty = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-drli-max]').forEach(el => { const it = tbl.items[+el.dataset.drliMax]; if (it) it.maxQty = Math.max(1, parseInt(el.value, 10) || 1); });
      root.querySelectorAll('[data-drli-att]').forEach(el => { const it = tbl.items[+el.dataset.drliAtt]; if (it) it.attachments = String(el.value || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean); });
      onChange(cur);
    };
    root.querySelectorAll('.plg-craft-det input').forEach(el => { el.onchange = read; el.oninput = read; });

    const delTbl = $('#drlDelTblBtn');
    if (delTbl) delTbl.onclick = () => { cur.tables.splice(DROPS_UI.tblIdx, 1); DROPS_UI.tblIdx = Math.max(0, DROPS_UI.tblIdx - 1); rerender(); };
    const addIt = $('#drlAddItemBtn');
    if (addIt) addIt.onclick = () => { tbl.items.push({ classname: 'BandageDressing', weight: 20, minQty: 1, maxQty: 2, attachments: [] }); rerender(); };
    root.querySelectorAll('[data-drli-del]').forEach(b => b.onclick = () => { tbl.items.splice(+b.dataset.drliDel, 1); rerender(); });
  }

  function renderDropsPoints(obj) {
    const d = mergeDropsPoints(obj);
    const cards = d.points.map((p, i) => `
      <div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-drp-en="${i}" ${p.enabled ? 'checked' : ''}>
            <span>${esc(p.name || p.id)}</span>
          </label>
          <button type="button" class="btn sm danger" data-drp-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-drp-id="${i}" value="${esc(p.id)}"></div>
          <div class="field"><label>${t('plg.map.label')}</label><input type="text" data-drp-nm="${i}" value="${esc(p.name)}"></div>
          <div class="field"><label>X</label><input type="number" data-drp-x="${i}" value="${Number(p.x)}"></div>
          <div class="field"><label>Z</label><input type="number" data-drp-z="${i}" value="${Number(p.z)}"></div>
          <div class="field"><label>${t('plg.map.rad')}</label><input type="number" min="10" data-drp-r="${i}" value="${Number(p.radiusM)}"></div>
          <div class="field full"><label>${t('plg.drops.allowed')}</label><input type="text" class="mono" data-drp-alw="${i}" value="${esc((p.allowedDropTypes || []).join(', '))}" placeholder="supply, military"></div>
        </div>
      </div>`).join('');

    return `
      ${renderDropsLiveCard()}
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.drops.sec.points')} (${d.points.length})</h3>
        <button type="button" class="btn sm filled" id="drpAddBtn">${t('plg.drops.addPoint')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireDropsPoints(root, obj, onChange) {
    let cur = mergeDropsPoints(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderDropsPoints(cur); wireDropsPoints(root, cur, onChange); };
    wireDropsLiveCard();

    const read = () => {
      root.querySelectorAll('[data-drp-en]').forEach(el => { const p = cur.points[+el.dataset.drpEn]; if (p) p.enabled = el.checked; });
      root.querySelectorAll('[data-drp-id]').forEach(el => { const p = cur.points[+el.dataset.drpId]; if (p) p.id = el.value.trim(); });
      root.querySelectorAll('[data-drp-nm]').forEach(el => { const p = cur.points[+el.dataset.drpNm]; if (p) p.name = el.value; });
      root.querySelectorAll('[data-drp-x]').forEach(el => { const p = cur.points[+el.dataset.drpX]; if (p) p.x = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-drp-z]').forEach(el => { const p = cur.points[+el.dataset.drpZ]; if (p) p.z = parseFloat(el.value) || 0; });
      root.querySelectorAll('[data-drp-r]').forEach(el => { const p = cur.points[+el.dataset.drpR]; if (p) p.radiusM = Math.max(10, parseFloat(el.value) || 120); });
      root.querySelectorAll('[data-drp-alw]').forEach(el => { const p = cur.points[+el.dataset.drpAlw]; if (p) p.allowedDropTypes = String(el.value || '').split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean); });
      onChange(cur);
    };
    root.querySelectorAll('input:not([id^="drLive"]), select:not([id^="drLive"])').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#drpAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.points.push({ id: 'point_' + (cur.points.length + 1), name: 'New Drop Point', enabled: true, x: 6500, z: 2500, radiusM: 120, allowedDropTypes: [] });
      rerender();
    };
    root.querySelectorAll('[data-drp-del]').forEach(b => b.onclick = () => { cur.points.splice(+b.dataset.drpDel, 1); rerender(); });
  }

  window.VATRA_PLUGINS.Drops = {
    titleKey: 'plg.drops.title',
    files: ['config.json', 'drops.json', 'loot.json', 'points.json'],
    defaults(file) {
      if (file === 'drops.json') return dropsTypesDefaults();
      if (file === 'loot.json') return dropsLootDefaults();
      if (file === 'points.json') return dropsPointsDefaults();
      return dropsConfigDefaults();
    },
    render(obj, onChange, file) {
      if (file === 'drops.json') return renderDropsTypes(obj);
      if (file === 'loot.json') return renderDropsLoot(obj);
      if (file === 'points.json') return renderDropsPoints(obj);
      return renderDropsConfig(obj);
    },
    wire(root, obj, onChange, file) {
      if (file === 'drops.json') return wireDropsTypes(root, obj, onChange);
      if (file === 'loot.json') return wireDropsLoot(root, obj, onChange);
      if (file === 'points.json') return wireDropsPoints(root, obj, onChange);
      return wireDropsConfig(root, obj, onChange);
    },
  };

  /* ---------------- Vatra Infected ---------------- */
  const INFECTED_DEFAULTS = { schemaVersion: 1, enabled: true, playerNoise: 1, damageNormal: 1.3, damageMilitary: 1.6, waitAtCarSec: 60 };
  const INFECTED_NUMS = [
    ['playerNoise', 0, 3, 0.05],
    ['damageNormal', 1, 5, 0.1],
    ['damageMilitary', 1, 5, 0.1],
    ['waitAtCarSec', 0, 600, 5],
  ];
  window.VATRA_PLUGINS.Infected = {
    titleKey: 'plg.infected.title',
    files: ['config.json'],
    defaults: { ...INFECTED_DEFAULTS },
    render(obj) {
      const d = { ...INFECTED_DEFAULTS, ...(obj || {}) };
      return `<div class="grid2">
        <div class="field full check"><input type="checkbox" id="plgInf_enabled" ${d.enabled ? 'checked' : ''}><label for="plgInf_enabled">${t('plg.infected.enabled')}</label></div>
        ${INFECTED_NUMS.map(([k, min, max, step]) => `<div class="field"><label for="plgInf_${k}">${t('plg.infected.' + k)}</label><input type="number" id="plgInf_${k}" min="${min}" max="${max}" step="${step}" value="${Number(d[k])}"></div>`).join('')}
      </div>
      <div class="dim mt" style="font-size:12px">${t('plg.infected.hint')}</div>`;
    },
    wire(root, obj, onChange) {
      const read = () => {
        const next = { ...INFECTED_DEFAULTS, ...(obj || {}) };
        next.enabled = root.querySelector('#plgInf_enabled').checked;
        for (const [k, min, max] of INFECTED_NUMS) {
          const n = parseFloat(root.querySelector('#plgInf_' + k).value);
          next[k] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : INFECTED_DEFAULTS[k];
        }
        next.waitAtCarSec = Math.round(next.waitAtCarSec);
        onChange(next);
      };
      root.querySelectorAll('input').forEach(el => el.addEventListener('input', read));
    },
  };

  /* ---------------- Shared helpers for BaseReg & DungeonBooking ---------------- */
  function parseSteamIds(val) {
    return String(val || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
  }
  function fmtSteamIds(arr) {
    return Array.isArray(arr) ? arr.map(s => String(s || '').trim()).filter(Boolean).join('\n') : '';
  }
  function parseNum(val, fallback) {
    const n = parseFloat(val);
    return Number.isFinite(n) ? n : fallback;
  }
  function parseIntSafe(val, fallback) {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? n : fallback;
  }

  /* ---------------- Vatra BaseReg (Base Registration / Zones) ---------------- */
  const BASEREG_ZONE_CATS = ['military', 'trader', 'safezone', 'dungeon', 'special', 'custom'];

  function baseRegConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      defaultFlagRadiusM: 60,
      minBufferDistanceM: 20,
      maxBasesPerPlayer: 1,
      maxBasesPerClan: 2,
      requireTerritoryFlagNearby: false,
      flagCheckRadiusM: 15,
      maxRegisterDistanceFromPlayerM: 0,
      deleteHoldSeconds: 10,
      allowClanDelete: false,
      showAllBasesOnMap: true,
      showOwnerNames: true,
      adminSteamIds: [],
    };
  }

  function mergeBaseRegConfig(obj) {
    const def = baseRegConfigDefaults();
    const src = obj || {};
    const out = Object.assign({}, def, src);
    out.schemaVersion = Math.max(1, parseIntSafe(out.schemaVersion, 1));
    out.enabled = !!out.enabled;
    out.defaultFlagRadiusM = Math.min(500, Math.max(10, parseNum(out.defaultFlagRadiusM, 60)));
    out.minBufferDistanceM = Math.min(500, Math.max(0, parseNum(out.minBufferDistanceM, 20)));
    out.maxBasesPerPlayer = Math.min(20, Math.max(1, parseIntSafe(out.maxBasesPerPlayer, 1)));
    out.maxBasesPerClan = Math.min(50, Math.max(1, parseIntSafe(out.maxBasesPerClan, 2)));
    out.requireTerritoryFlagNearby = !!out.requireTerritoryFlagNearby;
    out.flagCheckRadiusM = Math.min(200, Math.max(2, parseNum(out.flagCheckRadiusM, 15)));
    out.maxRegisterDistanceFromPlayerM = Math.max(0, parseNum(out.maxRegisterDistanceFromPlayerM, 0));
    out.deleteHoldSeconds = Math.min(60, Math.max(1, parseNum(out.deleteHoldSeconds, 10)));
    out.allowClanDelete = !!out.allowClanDelete;
    out.showAllBasesOnMap = !!out.showAllBasesOnMap;
    out.showOwnerNames = !!out.showOwnerNames;
    out.adminSteamIds = Array.isArray(src.adminSteamIds)
      ? src.adminSteamIds.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    return out;
  }

  function renderBaseRegConfig(obj) {
    const d = mergeBaseRegConfig(obj);
    return `
      <h3 style="margin:0 0 8px">${t('plg.basereg.sec.general')}</h3>
      <div class="form">
        <div class="field full check"><input type="checkbox" id="brEn" ${d.enabled ? 'checked' : ''}><label for="brEn">${t('plg.basereg.en')}</label></div>
        <div class="field"><label for="brRad">${t('plg.basereg.radius')}</label><input type="number" id="brRad" min="10" max="500" step="1" value="${d.defaultFlagRadiusM}"></div>
        <div class="field"><label for="brBuf">${t('plg.basereg.buffer')}</label><input type="number" id="brBuf" min="0" max="500" step="1" value="${d.minBufferDistanceM}"></div>
        <div class="field"><label for="brMaxPl">${t('plg.basereg.maxPl')}</label><input type="number" id="brMaxPl" min="1" max="20" value="${d.maxBasesPerPlayer}"></div>
        <div class="field"><label for="brMaxCl">${t('plg.basereg.maxCl')}</label><input type="number" id="brMaxCl" min="1" max="50" value="${d.maxBasesPerClan}"></div>
        <div class="field"><label for="brHold">${t('plg.basereg.hold')}</label><input type="number" id="brHold" min="1" max="60" step="0.5" value="${d.deleteHoldSeconds}"></div>
        <div class="field"><label for="brDist">${t('plg.basereg.maxDist')}</label><input type="number" id="brDist" min="0" max="20000" step="10" value="${d.maxRegisterDistanceFromPlayerM}"></div>
      </div>
      <h3 style="margin:14px 0 8px">${t('plg.basereg.sec.rules')}</h3>
      <div class="form">
        <div class="field full check"><input type="checkbox" id="brReqFlag" ${d.requireTerritoryFlagNearby ? 'checked' : ''}><label for="brReqFlag">${t('plg.basereg.reqFlag')}</label></div>
        <div class="field"><label for="brFlagRad">${t('plg.basereg.flagRad')}</label><input type="number" id="brFlagRad" min="2" max="200" step="1" value="${d.flagCheckRadiusM}"></div>
        <div class="field full check"><input type="checkbox" id="brClanDel" ${d.allowClanDelete ? 'checked' : ''}><label for="brClanDel">${t('plg.basereg.clanDel')}</label></div>
        <div class="field check"><input type="checkbox" id="brShowAll" ${d.showAllBasesOnMap ? 'checked' : ''}><label for="brShowAll">${t('plg.basereg.showAll')}</label></div>
        <div class="field check"><input type="checkbox" id="brShowOwn" ${d.showOwnerNames ? 'checked' : ''}><label for="brShowOwn">${t('plg.basereg.showOwners')}</label></div>
        <div class="field full"><label for="brAdmins">${t('plg.basereg.admins')}</label><textarea id="brAdmins" rows="2" class="mono" placeholder="76561198000000000">${esc(fmtSteamIds(d.adminSteamIds))}</textarea></div>
      </div>`;
  }

  function wireBaseRegConfig(root, obj, onChange) {
    const cur = mergeBaseRegConfig(obj);
    const read = () => {
      cur.enabled = $('#brEn').checked;
      cur.defaultFlagRadiusM = Math.min(500, Math.max(10, parseNum($('#brRad').value, 60)));
      cur.minBufferDistanceM = Math.min(500, Math.max(0, parseNum($('#brBuf').value, 20)));
      cur.maxBasesPerPlayer = Math.min(20, Math.max(1, parseIntSafe($('#brMaxPl').value, 1)));
      cur.maxBasesPerClan = Math.min(50, Math.max(1, parseIntSafe($('#brMaxCl').value, 2)));
      cur.deleteHoldSeconds = Math.min(60, Math.max(1, parseNum($('#brHold').value, 10)));
      cur.maxRegisterDistanceFromPlayerM = Math.max(0, parseNum($('#brDist').value, 0));
      cur.requireTerritoryFlagNearby = $('#brReqFlag').checked;
      cur.flagCheckRadiusM = Math.min(200, Math.max(2, parseNum($('#brFlagRad').value, 15)));
      cur.allowClanDelete = $('#brClanDel').checked;
      cur.showAllBasesOnMap = $('#brShowAll').checked;
      cur.showOwnerNames = $('#brShowOwn').checked;
      cur.adminSteamIds = parseSteamIds($('#brAdmins').value);
      onChange(cur);
    };
    root.querySelectorAll('input,textarea').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function baseRegZonesDefaults() {
    return {
      schemaVersion: 1,
      zones: [
        { id: 'zone_nwaf', name: 'Авіабаза NWAF', x: 4520, z: 10200, radiusM: 500, category: 'military', enabled: true },
        { id: 'zone_tisy', name: 'Військова база Тіси', x: 1650, z: 14100, radiusM: 420, category: 'military', enabled: true },
        { id: 'zone_pavlovo', name: 'Військова база Павлово', x: 2150, z: 3360, radiusM: 280, category: 'military', enabled: true },
        { id: 'zone_krasnostav', name: 'Аеродром Красностав', x: 12050, z: 12620, radiusM: 320, category: 'military', enabled: true },
        { id: 'zone_green_mtn', name: 'Зелена Гора', x: 3705, z: 5985, radiusM: 220, category: 'special', enabled: true },
      ],
    };
  }

  function mergeBaseRegZones(obj) {
    const def = baseRegZonesDefaults();
    const src = obj || {};
    const zones = Array.isArray(src.zones)
      ? src.zones.map((z, idx) => ({
        id: String((z && z.id) || ('zone_' + (idx + 1))),
        name: String((z && z.name) || 'Forbidden Zone'),
        x: parseNum(z && z.x, 0),
        z: parseNum(z && z.z, 0),
        radiusM: Math.max(10, parseNum(z && z.radiusM, 200)),
        category: String((z && z.category) || 'military'),
        enabled: z ? z.enabled !== false : true,
      }))
      : def.zones.map(z => Object.assign({}, z));
    return { schemaVersion: Math.max(1, parseIntSafe(src.schemaVersion, 1)), zones };
  }

  function renderBaseRegZones(obj) {
    const d = mergeBaseRegZones(obj);
    const cards = d.zones.map((z, i) => {
      const catOpts = BASEREG_ZONE_CATS.map(c => `<option value="${c}" ${z.category === c ? 'selected' : ''}>${c}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-brz-en="${i}" ${z.enabled ? 'checked' : ''}>
            <span>${esc(z.name || z.id || 'Zone')}</span>
          </label>
          <button type="button" class="btn sm danger" data-brz-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-brz-id="${i}" value="${esc(z.id)}"></div>
          <div class="field"><label>${t('plg.basereg.zoneName')}</label><input type="text" data-brz-name="${i}" value="${esc(z.name)}"></div>
          <div class="field"><label>X</label><input type="number" step="1" data-brz-x="${i}" value="${Number(z.x)}"></div>
          <div class="field"><label>Z</label><input type="number" step="1" data-brz-z="${i}" value="${Number(z.z)}"></div>
          <div class="field"><label>${t('plg.basereg.zoneRad')}</label><input type="number" min="10" step="1" data-brz-rad="${i}" value="${Number(z.radiusM)}"></div>
          <div class="field"><label>${t('plg.basereg.zoneCat')}</label><select data-brz-cat="${i}">${catOpts}</select></div>
        </div>
      </div>`;
    }).join('');

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.basereg.sec.zones')} (${d.zones.length})</h3>
        <button type="button" class="btn sm filled" id="brzAddBtn">${t('plg.basereg.addZone')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireBaseRegZones(root, obj, onChange) {
    const cur = mergeBaseRegZones(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderBaseRegZones(cur); wireBaseRegZones(root, cur, onChange); };

    const read = () => {
      root.querySelectorAll('[data-brz-en]').forEach(el => { const z = cur.zones[+el.dataset.brzEn]; if (z) z.enabled = el.checked; });
      root.querySelectorAll('[data-brz-id]').forEach(el => { const z = cur.zones[+el.dataset.brzId]; if (z) z.id = el.value.trim(); });
      root.querySelectorAll('[data-brz-name]').forEach(el => { const z = cur.zones[+el.dataset.brzName]; if (z) z.name = el.value; });
      root.querySelectorAll('[data-brz-x]').forEach(el => { const z = cur.zones[+el.dataset.brzX]; if (z) z.x = parseNum(el.value, 0); });
      root.querySelectorAll('[data-brz-z]').forEach(el => { const z = cur.zones[+el.dataset.brzZ]; if (z) z.z = parseNum(el.value, 0); });
      root.querySelectorAll('[data-brz-rad]').forEach(el => { const z = cur.zones[+el.dataset.brzRad]; if (z) z.radiusM = Math.max(10, parseNum(el.value, 200)); });
      root.querySelectorAll('[data-brz-cat]').forEach(el => { const z = cur.zones[+el.dataset.brzCat]; if (z) z.category = el.value; });
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#brzAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.zones.push({ id: 'zone_' + (cur.zones.length + 1), name: 'Нова зона', x: 6500, z: 2500, radiusM: 200, category: 'custom', enabled: true });
      rerender();
    };
    root.querySelectorAll('[data-brz-del]').forEach(b => b.onclick = () => { cur.zones.splice(+b.dataset.brzDel, 1); rerender(); });
  }

  window.VATRA_PLUGINS.BaseReg = {
    titleKey: 'plg.basereg.title',
    files: ['config.json', 'zones.json'],
    defaults(file) { return file === 'zones.json' ? baseRegZonesDefaults() : baseRegConfigDefaults(); },
    render(obj, onChange, file) { return file === 'zones.json' ? renderBaseRegZones(obj) : renderBaseRegConfig(obj); },
    wire(root, obj, onChange, file) { return file === 'zones.json' ? wireBaseRegZones(root, obj, onChange) : wireBaseRegConfig(root, obj, onChange); },
  };

  /* ---------------- Vatra DungeonBooking (Slots / Cooldown / Dungeons) ---------------- */
  const DUNGEON_KEYCARDS = [
    ['green', 'plg.dungeon.kc.green'],
    ['yellow', 'plg.dungeon.kc.yellow'],
    ['red', 'plg.dungeon.kc.red'],
  ];

  function dungeonConfigDefaults() {
    return {
      schemaVersion: 1,
      enabled: true,
      slotDurationMinutes: 60,
      bookingDaysAhead: 3,
      cooldownHours: 24,
      reminderMinutesBefore: 10,
      notifyOnSlotStart: true,
      allowTransferCurrent: false,
      adminSteamIds: [],
    };
  }

  function mergeDungeonConfig(obj) {
    const def = dungeonConfigDefaults();
    const src = obj || {};
    const out = Object.assign({}, def, src);
    out.schemaVersion = Math.max(1, parseIntSafe(out.schemaVersion, 1));
    out.enabled = !!out.enabled;
    const rawSlot = parseIntSafe(out.slotDurationMinutes, 60);
    out.slotDurationMinutes = rawSlot <= 45 ? 30 : (rawSlot <= 90 ? 60 : 120);
    out.bookingDaysAhead = Math.min(3, Math.max(1, parseIntSafe(out.bookingDaysAhead, 3)));
    out.cooldownHours = Math.min(168, Math.max(0, parseIntSafe(out.cooldownHours, 24)));
    out.reminderMinutesBefore = Math.min(60, Math.max(0, parseIntSafe(out.reminderMinutesBefore, 10)));
    out.notifyOnSlotStart = out.notifyOnSlotStart !== false;
    out.allowTransferCurrent = !!out.allowTransferCurrent;
    out.adminSteamIds = Array.isArray(src.adminSteamIds)
      ? src.adminSteamIds.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    return out;
  }

  function renderDungeonConfig(obj) {
    const d = mergeDungeonConfig(obj);
    const slotOpts = [30, 60, 120].map(v => `<option value="${v}" ${d.slotDurationMinutes === v ? 'selected' : ''}>${v} хв</option>`).join('');
    const daysOpts = [1, 2, 3].map(v => `<option value="${v}" ${d.bookingDaysAhead === v ? 'selected' : ''}>${v}</option>`).join('');
    return `
      <h3 style="margin:0 0 8px">${t('plg.dungeon.sec.general')}</h3>
      <div class="form">
        <div class="field full check"><input type="checkbox" id="dngEn" ${d.enabled ? 'checked' : ''}><label for="dngEn">${t('plg.dungeon.en')}</label></div>
        <div class="field"><label for="dngSlot">${t('plg.dungeon.slotDur')}</label><select id="dngSlot">${slotOpts}</select></div>
        <div class="field"><label for="dngDays">${t('plg.dungeon.daysAhead')}</label><select id="dngDays">${daysOpts}</select></div>
        <div class="field"><label for="dngCd">${t('plg.dungeon.cdHours')}</label><input type="number" id="dngCd" min="0" max="168" value="${d.cooldownHours}"></div>
        <div class="field"><label for="dngRem">${t('plg.dungeon.remBefore')}</label><input type="number" id="dngRem" min="0" max="60" value="${d.reminderMinutesBefore}"></div>
        <div class="field check"><input type="checkbox" id="dngNtfStart" ${d.notifyOnSlotStart ? 'checked' : ''}><label for="dngNtfStart">${t('plg.dungeon.ntfStart')}</label></div>
        <div class="field full check"><input type="checkbox" id="dngTrCur" ${d.allowTransferCurrent ? 'checked' : ''}><label for="dngTrCur">${t('plg.dungeon.transferCur')}</label></div>
        <div class="field full"><label for="dngAdmins">${t('plg.dungeon.admins')}</label><textarea id="dngAdmins" rows="2" class="mono" placeholder="76561198000000000">${esc(fmtSteamIds(d.adminSteamIds))}</textarea></div>
      </div>`;
  }

  function wireDungeonConfig(root, obj, onChange) {
    const cur = mergeDungeonConfig(obj);
    const read = () => {
      cur.enabled = $('#dngEn').checked;
      const rawSlot = parseIntSafe($('#dngSlot').value, 60);
      cur.slotDurationMinutes = rawSlot <= 45 ? 30 : (rawSlot <= 90 ? 60 : 120);
      cur.bookingDaysAhead = Math.min(3, Math.max(1, parseIntSafe($('#dngDays').value, 3)));
      cur.cooldownHours = Math.min(168, Math.max(0, parseIntSafe($('#dngCd').value, 24)));
      cur.reminderMinutesBefore = Math.min(60, Math.max(0, parseIntSafe($('#dngRem').value, 10)));
      cur.notifyOnSlotStart = $('#dngNtfStart').checked;
      cur.allowTransferCurrent = $('#dngTrCur').checked;
      cur.adminSteamIds = parseSteamIds($('#dngAdmins').value);
      onChange(cur);
    };
    root.querySelectorAll('input,select,textarea').forEach(el => { el.onchange = read; el.oninput = read; });
  }

  function dungeonListDefaults() {
    return {
      schemaVersion: 1,
      dungeons: [
        { id: 'tisy_bunker', name: 'Бункер Тіси', description: 'Високонебезпечний бункер із рідкісною зброєю та хімзагрозою.', keycardTier: 'red', maxGroupSize: 4, slotDurationMinutes: 0, cooldownHours: -1, x: 1650, z: 14100, enabled: true },
        { id: 'pavlovo_lab', name: 'Лабораторія Павлово', description: 'Закрита медлабораторія з унікальними ін’єкторами та даними.', keycardTier: 'yellow', maxGroupSize: 4, slotDurationMinutes: 0, cooldownHours: -1, x: 2150, z: 3360, enabled: true },
        { id: 'nwaf_underground', name: 'Підземелля Авіабази', description: 'Командний комплекс під NWAF для великої штурмової групи.', keycardTier: 'yellow', maxGroupSize: 6, slotDurationMinutes: 0, cooldownHours: -1, x: 4520, z: 10200, enabled: true },
        { id: 'green_vault', name: 'Об’єкт «Зоря»', description: 'Стартовий підземний об’єкт біля Зеленої Гори.', keycardTier: 'green', maxGroupSize: 4, slotDurationMinutes: 0, cooldownHours: -1, x: 3705, z: 5985, enabled: true },
      ],
    };
  }

  function mergeDungeonList(obj) {
    const def = dungeonListDefaults();
    const src = obj || {};
    const dungeons = Array.isArray(src.dungeons)
      ? src.dungeons.map((dg, idx) => ({
        id: String((dg && dg.id) || ('dungeon_' + (idx + 1))),
        name: String((dg && dg.name) || 'Dungeon'),
        description: String((dg && dg.description) || ''),
        keycardTier: String((dg && dg.keycardTier) || 'green'),
        maxGroupSize: Math.min(20, Math.max(1, parseIntSafe(dg && dg.maxGroupSize, 4))),
        slotDurationMinutes: parseIntSafe(dg && dg.slotDurationMinutes, 0),
        cooldownHours: parseIntSafe(dg && dg.cooldownHours, -1),
        x: parseNum(dg && dg.x, 0),
        z: parseNum(dg && dg.z, 0),
        enabled: dg ? dg.enabled !== false : true,
      }))
      : def.dungeons.map(dg => Object.assign({}, dg));
    return { schemaVersion: Math.max(1, parseIntSafe(src.schemaVersion, 1)), dungeons };
  }

  function renderDungeonList(obj) {
    const d = mergeDungeonList(obj);
    const cards = d.dungeons.map((dg, i) => {
      const kcOpts = DUNGEON_KEYCARDS.map(([v, lk]) => `<option value="${v}" ${dg.keycardTier === v ? 'selected' : ''}>${t(lk)}</option>`).join('');
      const slotOpts = [
        [0, t('plg.dungeon.useGlobal')],
        [30, '30'],
        [60, '60'],
        [120, '120'],
      ].map(([v, lbl]) => `<option value="${v}" ${dg.slotDurationMinutes === v ? 'selected' : ''}>${lbl}</option>`).join('');
      return `<div style="border:1px solid var(--line,rgba(255,255,255,.12));border-radius:10px;padding:10px;margin-bottom:10px;background:var(--card2,rgba(255,255,255,.03))">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
          <label class="row" style="gap:6px;cursor:pointer;font-weight:600">
            <input type="checkbox" data-dgl-en="${i}" ${dg.enabled ? 'checked' : ''}>
            <span>${esc(dg.name || dg.id || 'Dungeon')}</span>
          </label>
          <button type="button" class="btn sm danger" data-dgl-del="${i}">×</button>
        </div>
        <div class="form">
          <div class="field"><label>ID</label><input type="text" class="mono" data-dgl-id="${i}" value="${esc(dg.id)}"></div>
          <div class="field"><label>${t('plg.dungeon.name')}</label><input type="text" data-dgl-name="${i}" value="${esc(dg.name)}"></div>
          <div class="field full"><label>${t('plg.dungeon.desc')}</label><input type="text" data-dgl-desc="${i}" value="${esc(dg.description)}"></div>
          <div class="field"><label>${t('plg.dungeon.keycard')}</label><select data-dgl-kc="${i}">${kcOpts}</select></div>
          <div class="field"><label>${t('plg.dungeon.maxGrp')}</label><input type="number" min="1" max="20" data-dgl-grp="${i}" value="${dg.maxGroupSize}"></div>
          <div class="field"><label>${t('plg.dungeon.slotOvr')}</label><select data-dgl-slot="${i}">${slotOpts}</select></div>
          <div class="field"><label>${t('plg.dungeon.cdOvr')}</label><input type="number" min="-1" max="168" data-dgl-cd="${i}" value="${dg.cooldownHours}"></div>
          <div class="field"><label>X</label><input type="number" step="1" data-dgl-x="${i}" value="${Number(dg.x)}"></div>
          <div class="field"><label>Z</label><input type="number" step="1" data-dgl-z="${i}" value="${Number(dg.z)}"></div>
        </div>
      </div>`;
    }).join('');

    return `
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">${t('plg.dungeon.sec.list')} (${d.dungeons.length})</h3>
        <button type="button" class="btn sm filled" id="dngAddBtn">${t('plg.dungeon.addDungeon')}</button>
      </div>
      <div>${cards}</div>`;
  }

  function wireDungeonList(root, obj, onChange) {
    const cur = mergeDungeonList(obj);
    const rerender = () => { onChange(cur); root.innerHTML = renderDungeonList(cur); wireDungeonList(root, cur, onChange); };

    const read = () => {
      root.querySelectorAll('[data-dgl-en]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglEn]; if (dg) dg.enabled = el.checked; });
      root.querySelectorAll('[data-dgl-id]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglId]; if (dg) dg.id = el.value.trim(); });
      root.querySelectorAll('[data-dgl-name]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglName]; if (dg) dg.name = el.value; });
      root.querySelectorAll('[data-dgl-desc]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglDesc]; if (dg) dg.description = el.value; });
      root.querySelectorAll('[data-dgl-kc]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglKc]; if (dg) dg.keycardTier = el.value; });
      root.querySelectorAll('[data-dgl-grp]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglGrp]; if (dg) dg.maxGroupSize = Math.min(20, Math.max(1, parseIntSafe(el.value, 4))); });
      root.querySelectorAll('[data-dgl-slot]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglSlot]; if (dg) dg.slotDurationMinutes = parseIntSafe(el.value, 0); });
      root.querySelectorAll('[data-dgl-cd]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglCd]; if (dg) dg.cooldownHours = Math.min(168, Math.max(-1, parseIntSafe(el.value, -1))); });
      root.querySelectorAll('[data-dgl-x]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglX]; if (dg) dg.x = parseNum(el.value, 0); });
      root.querySelectorAll('[data-dgl-z]').forEach(el => { const dg = cur.dungeons[+el.dataset.dglZ]; if (dg) dg.z = parseNum(el.value, 0); });
      onChange(cur);
    };
    root.querySelectorAll('input,select').forEach(el => { el.onchange = read; el.oninput = read; });

    const addBtn = $('#dngAddBtn');
    if (addBtn) addBtn.onclick = () => {
      cur.dungeons.push({ id: 'dungeon_' + (cur.dungeons.length + 1), name: 'Новий данж', description: '', keycardTier: 'green', maxGroupSize: 4, slotDurationMinutes: 0, cooldownHours: -1, x: 6500, z: 2500, enabled: true });
      rerender();
    };
    root.querySelectorAll('[data-dgl-del]').forEach(b => b.onclick = () => { cur.dungeons.splice(+b.dataset.dglDel, 1); rerender(); });
  }

  window.VATRA_PLUGINS.DungeonBooking = {
    titleKey: 'plg.dungeon.title',
    files: ['config.json', 'dungeons.json'],
    defaults(file) { return file === 'dungeons.json' ? dungeonListDefaults() : dungeonConfigDefaults(); },
    render(obj, onChange, file) { return file === 'dungeons.json' ? renderDungeonList(obj) : renderDungeonConfig(obj); },
    wire(root, obj, onChange, file) { return file === 'dungeons.json' ? wireDungeonList(root, obj, onChange) : wireDungeonConfig(root, obj, onChange); },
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
        <div class="mono" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.id)}</div>
        <div class="dim mono" style="font-size:11.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.modName)}${x.version ? ' · v' + esc(x.version) : ''}</div>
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
          <div class="row" style="gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px">
            <h2 style="margin:0">${esc(title)}</h2>
            ${pl.version ? `<span class="dim mono" style="font-size:12px">v${esc(pl.version)}</span>` : ''}
            ${pl.live ? `<span class="tag ok">${t('plg.live')}</span>` : ''}
            ${pl.installed ? `<span class="tag info">${t('plg.mod')}</span>` : ''}
            ${pl.hasConfig ? `<span class="tag">${t('plg.cfg')}</span>` : ''}
          </div>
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
