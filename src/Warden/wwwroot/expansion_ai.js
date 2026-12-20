// Warden - @DayZ-Expansion-AI configuration editor (4 tabs: General, Patrols & Limits, Locations, Loadouts)
'use strict';
(() => {
  const E = {
    status: null,
    tab: 'ai',
    mode: 'visual',
    raw: '',
    parsed: null,
    fullPath: '',
    exists: false,
    loadoutFile: '',
    patIdx: 0,
    patQ: '',
    locQ: '',
    locType: '',
    clsTimer: null,
  };

  const FACTIONS = ['West', 'East', 'Raiders', 'Guards', 'Mercenaries', 'Shamans', 'Civilian', 'Passive', 'Brawlers', 'Infected', 'Observers', 'YeetBrigade', 'InvincibleGuards', 'InvincibleObservers'];
  const BEHAVIOURS = ['LOOP_OR_ALTERNATE', 'ALTERNATE', 'LOOP', 'ONCE', 'HALT', 'ROAMING', 'ROAMING_LOCAL'];
  const SPEEDS = ['STATIC', 'WALK', 'JOG', 'SPRINT', 'RANDOM', 'RANDOM_NONSTATIC'];
  const STANCES = ['STANDING', 'CROUCHED', 'PRONE', 'RANDOM', 'RANDOM_NONSTATIC'];
  const SLOTS = ['Body', 'Legs', 'Feet', 'Headgear', 'Mask', 'Eyewear', 'Gloves', 'Vest', 'Back', 'Hips', 'Shoulder', 'Melee', 'Hands'];

  function clone(o) {
    return o ? JSON.parse(JSON.stringify(o)) : {};
  }

  function defaultObj(tab) {
    if (tab === 'ai') {
      return {
        m_Version: 20,
        AccuracyMin: 0.35,
        AccuracyMax: 0.95,
        ThreatDistanceLimit: 1000.0,
        NoiseInvestigationDistanceLimit: 500.0,
        MaxFlankingDistance: 200.0,
        EnableFlankingOutsideCombat: 0,
        DamageMultiplier: 1.0,
        DamageReceivedMultiplier: 1.0,
        Admins: [],
        Vaulting: 1,
        SniperProneDistanceThreshold: 0.0,
        AggressionTimeout: 120.0,
        GuardAggressionTimeout: 150.0,
        CanRecruitFriendly: 1,
        CanRecruitGuards: 0,
        MaxRecruitableAI: 1,
        FormationScale: 1.0,
        PlayerFactions: [],
        LogAIHitBy: 1,
        LogAIKilled: 1,
        EnableZombieVehicleAttackHandler: 0,
        EnableZombieVehicleAttackPhysics: 0,
        OverrideClientWeaponFiring: 1,
        RecreateWeaponNetworkRepresentation: 1,
      };
    }
    if (tab === 'patrols') {
      return {
        m_Version: 32,
        Enabled: 1,
        DespawnTime: 600.0,
        RespawnTime: 600.0,
        MinDistRadius: 1.0,
        MaxDistRadius: 1000.0,
        DespawnRadius: 1100.0,
        LoadBalancingCategories: {
          Global: [{ MinPlayers: 0, MaxPlayers: 10, MaxPatrols: 6 }],
          Survivor: [{ MinPlayers: 0, MaxPlayers: 255, MaxPatrols: 4 }],
        },
        Patrols: [],
      };
    }
    if (tab === 'locations') {
      return { m_Version: 4, RoamingLocations: [] };
    }
    return {
      ClassName: '',
      Include: '',
      Chance: 1.0,
      Quantity: { Min: 0.0, Max: 0.0 },
      Health: [],
      InventoryAttachments: [],
      InventoryCargo: [],
      ConstructionPartsBuilt: [],
      Sets: [],
    };
  }

  function newPatrolTemplate() {
    return {
      Name: 'New Patrol',
      Persist: 0,
      Faction: 'Raiders',
      Formation: '',
      FormationScale: 1.5,
      FormationLooseness: 0.0,
      Loadout: 'BanditLoadout',
      Units: [],
      NumberOfAI: 1,
      NumberOfAIMax: 2,
      Behaviour: 'LOOP_OR_ALTERNATE',
      LootingBehaviour: 'DEFAULT',
      Speed: 'WALK',
      UnderThreatSpeed: 'SPRINT',
      DefaultStance: 'STANDING',
      DefaultLookAngle: 0.0,
      CanBeLooted: 1,
      LootDropOnDeath: '',
      UnlimitedReload: 6,
      SniperProneDistanceThreshold: 0.0,
      AccuracyMin: -1.0,
      AccuracyMax: -1.0,
      ThreatDistanceLimit: -1.0,
      NoiseInvestigationDistanceLimit: -1.0,
      MaxFlankingDistance: -1.0,
      EnableFlankingOutsideCombat: -1,
      DamageMultiplier: -1.0,
      DamageReceivedMultiplier: -1.0,
      HeadshotResistance: 0.0,
      ShoryukenChance: 0.0,
      ShoryukenDamageMultiplier: 0.0,
      CanSpawnInContaminatedArea: 0,
      CanBeTriggeredByAI: 0,
      MinDistRadius: -1.0,
      MaxDistRadius: -1.0,
      DespawnRadius: -1.0,
      MinSpreadRadius: 10.0,
      MaxSpreadRadius: 20.0,
      Chance: 1.0,
      DespawnTime: -1.0,
      RespawnTime: -2.0,
      LoadBalancingCategory: 'Patrol',
      ObjectClassName: '',
      WaypointInterpolation: '',
      UseRandomWaypointAsStartPoint: 0,
      Waypoints: [],
    };
  }

  function newLoadoutItem(cls) {
    return {
      ClassName: cls || '',
      Include: '',
      Chance: 1.0,
      Quantity: { Min: 0.0, Max: 0.0 },
      Health: [{ Min: 0.7, Max: 1.0, Zone: '' }],
      InventoryAttachments: [],
      InventoryCargo: [],
      ConstructionPartsBuilt: [],
      Sets: [],
    };
  }

  function parseList(v) {
    return String(v || '').split(',').map(s => s.trim()).filter(Boolean);
  }

  function numVal(sel, fb) {
    const el = $(sel);
    if (!el) return fb;
    const n = parseFloat(el.value);
    return Number.isFinite(n) ? n : fb;
  }

  function syncRaw() {
    if (E.parsed !== null) E.raw = JSON.stringify(E.parsed, null, 2) + '\n';
  }

  function ensureDatalist(id, items) {
    let dl = document.getElementById(id);
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = id;
      document.body.appendChild(dl);
    }
    const uniq = Array.from(new Set((items || []).filter(Boolean)));
    dl.innerHTML = uniq.map(x => `<option value="${esc(x)}"></option>`).join('');
  }

  function wireItemAutocomplete(root) {
    ensureDatalist('eaiItemList', []);
    root.querySelectorAll('input[list="eaiItemList"]').forEach(inp => {
      inp.addEventListener('input', () => {
        const q = (inp.value || '').trim();
        clearTimeout(E.clsTimer);
        if (q.length < 2) return;
        E.clsTimer = setTimeout(async () => {
          try {
            const r = await api('/api/items/search?limit=35&q=' + encodeURIComponent(q));
            const found = (r && r.items || []).map(x => x.cls);
            if (found.length) ensureDatalist('eaiItemList', found);
          } catch (e) { }
        }, 180);
      });
    });
  }

  async function loadStatusAndFile() {
    try {
      E.status = await api('/api/expansion-ai');
      if (E.status.loadouts && E.status.loadouts.length) {
        if (!E.loadoutFile || !E.status.loadouts.includes(E.loadoutFile)) {
          E.loadoutFile = E.status.loadouts[0];
        }
      } else {
        E.loadoutFile = '';
      }
      renderMeta();
      await loadFile();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  async function loadFile() {
    const kind = E.tab === 'loadouts' ? 'loadout' : E.tab;
    if (kind === 'loadout' && !E.loadoutFile) {
      E.exists = false;
      E.fullPath = '';
      E.parsed = defaultObj('loadouts');
      E.raw = '';
      renderBody();
      return;
    }
    try {
      const qs = kind === 'loadout'
        ? `?kind=loadout&file=${encodeURIComponent(E.loadoutFile)}`
        : `?kind=${encodeURIComponent(kind)}`;
      const res = await api('/api/expansion-ai/file' + qs);
      E.exists = !!res.exists;
      E.fullPath = res.fullPath || '';
      E.raw = res.content || '';
      if (E.raw.trim()) {
        try { E.parsed = JSON.parse(E.raw); }
        catch (err) { E.parsed = null; }
      } else {
        E.parsed = defaultObj(E.tab);
        E.raw = JSON.stringify(E.parsed, null, 2) + '\n';
      }
      renderBody();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  function renderMeta() {
    const s = E.status;
    const el = $('#expAiMeta');
    if (!el || !s) return;
    el.innerHTML = `
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
        <span class="tag ${s.modPresent ? 'ok' : 'warn'}">${t(s.modPresent ? 'expai.modFound' : 'expai.modMissing')}</span>
        ${s.modPresent ? `<span class="tag ${s.modEnabled ? 'ok' : 'warn'}">${t(s.modEnabled ? 'expai.modEnabled' : 'expai.modDisabled')}</span>` : ''}
        <span class="tag ${s.hasAiSettings ? 'info' : ''}">AISettings.json</span>
        <span class="tag ${s.hasPatrolSettings ? 'info' : ''}">AIPatrolSettings.json</span>
        <span class="tag ${s.hasLocationSettings ? 'info' : ''}">AILocationSettings.json</span>
        <span class="tag info">${t('expai.tab.loadouts')}: ${(s.loadouts || []).length}</span>
      </div>`;
  }

  function updateTabButtons() {
    $$('#expAiTabs button').forEach(b => b.classList.toggle('on', b.dataset.et === E.tab));
    $$('#expAiModeSeg button').forEach(b => b.classList.toggle('on', b.dataset.em === E.mode));
  }

  function renderBody() {
    updateTabButtons();
    const body = $('#expAiBody');
    const pathEl = $('#expAiPath');
    if (!body) return;
    if (pathEl) pathEl.textContent = E.fullPath || '';

    let parseErr = null;
    if (E.raw.trim() && E.parsed === null) {
      try { E.parsed = JSON.parse(E.raw); }
      catch (err) { parseErr = err.message; }
    }

    const useVisual = E.mode === 'visual' && !parseErr && E.parsed !== null;
    let html = '';
    if (!E.exists && E.tab !== 'loadouts') {
      html += `<div class="note" style="margin-bottom:12px">${ic('info')}<span>${t('expai.noFile')}</span></div>`;
    }
    if (parseErr) {
      html += `<div class="note err" style="margin-bottom:12px">${ic('alert')}<span>${t('err.badJson')}: ${esc(parseErr)}</span></div>`;
    }

    if (E.tab === 'loadouts') {
      html += renderLoadoutBar();
    }

    if (!useVisual) {
      html += `<textarea class="plg-json" id="eaiRawArea" spellcheck="false">${esc(E.raw || JSON.stringify(defaultObj(E.tab), null, 2) + '\n')}</textarea>`;
      body.innerHTML = html;
      wireLoadoutBar(body);
      const ta = $('#eaiRawArea');
      if (ta) {
        if (!E.raw) E.raw = ta.value;
        ta.oninput = () => {
          E.raw = ta.value;
          try { E.parsed = JSON.parse(E.raw); } catch (e) { E.parsed = null; }
        };
      }
      return;
    }

    if (E.tab === 'ai') {
      body.innerHTML = html + renderAi(E.parsed);
      wireAi(body);
    } else if (E.tab === 'patrols') {
      body.innerHTML = html + renderPatrols(E.parsed);
      wirePatrols(body);
    } else if (E.tab === 'locations') {
      body.innerHTML = html + renderLocations(E.parsed);
      wireLocations(body);
    } else {
      body.innerHTML = html + (E.loadoutFile ? renderLoadoutVisual(E.parsed) : `<div class="empty">${t('expai.ld.none')}</div>`);
      wireLoadoutBar(body);
      if (E.loadoutFile) wireLoadoutVisual(body);
    }
  }

  /* ---------------- Tab 1: AISettings.json ---------------- */
  function numField(id, label, val, step = '0.05', min = '', max = '') {
    const attrs = `${min !== '' ? ` min="${min}"` : ''}${max !== '' ? ` max="${max}"` : ''}`;
    return `<div class="field"><label for="${id}">${label}</label><input type="number" id="${id}" step="${step}"${attrs} value="${Number(val ?? 0)}"></div>`;
  }

  function chkField(id, label, val) {
    return `<div class="field check"><input type="checkbox" id="${id}" ${Number(val) ? 'checked' : ''}><label for="${id}">${label}</label></div>`;
  }

  function renderAi(d) {
    return `
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <h3 style="margin:0">${t('expai.ai.secCombat')}</h3>
        <button type="button" class="btn sm tonal" id="eaiSafePreset" title="${esc(t('expai.safePresetTip'))}">${ic('alert')}<span>${t('expai.safePreset')}</span></button>
      </div>
      <div class="form">
        ${numField('eaAccMin', t('expai.ai.accMin'), d.AccuracyMin, '0.05', '0', '1')}
        ${numField('eaAccMax', t('expai.ai.accMax'), d.AccuracyMax, '0.05', '0', '1')}
        ${numField('eaThreat', t('expai.ai.threat'), d.ThreatDistanceLimit, '10', '0')}
        ${numField('eaNoise', t('expai.ai.noise'), d.NoiseInvestigationDistanceLimit, '10', '0')}
        ${numField('eaFlank', t('expai.ai.flank'), d.MaxFlankingDistance, '10', '0')}
        ${chkField('eaFlankOut', t('expai.ai.flankOut'), d.EnableFlankingOutsideCombat)}
        ${numField('eaDmg', t('expai.ai.dmg'), d.DamageMultiplier, '0.05', '0')}
        ${numField('eaDmgRx', t('expai.ai.dmgRx'), d.DamageReceivedMultiplier, '0.05', '0')}
        ${numField('eaSniper', t('expai.ai.sniper'), d.SniperProneDistanceThreshold, '5', '0')}
        ${numField('eaAggro', t('expai.ai.aggro'), d.AggressionTimeout, '5', '0')}
        ${numField('eaGuardAggro', t('expai.ai.guardAggro'), d.GuardAggressionTimeout, '5', '0')}
        ${numField('eaFormScale', t('expai.ai.formScale'), d.FormationScale, '0.1', '0.1')}
      </div>
      <h3 style="margin:16px 0 8px">${t('expai.ai.secStability')}</h3>
      <div class="form">
        ${chkField('eaVault', t('expai.ai.vaulting'), d.Vaulting)}
        ${chkField('eaOverFire', t('expai.ai.overrideFire'), d.OverrideClientWeaponFiring)}
        ${chkField('eaRecWep', t('expai.ai.recreateWep'), d.RecreateWeaponNetworkRepresentation)}
        ${chkField('eaZVeh', t('expai.ai.zVeh'), d.EnableZombieVehicleAttackHandler)}
        ${chkField('eaZVehPhys', t('expai.ai.zVehPhys'), d.EnableZombieVehicleAttackPhysics)}
      </div>
      <h3 style="margin:16px 0 8px">${t('expai.ai.secRecruit')}</h3>
      <div class="form">
        ${chkField('eaRecF', t('expai.ai.recFriend'), d.CanRecruitFriendly)}
        ${chkField('eaRecG', t('expai.ai.recGuard'), d.CanRecruitGuards)}
        ${numField('eaRecMax', t('expai.ai.recMax'), d.MaxRecruitableAI, '1', '0')}
        ${chkField('eaLogHit', t('expai.ai.logHit'), d.LogAIHitBy)}
        ${chkField('eaLogKill', t('expai.ai.logKill'), d.LogAIKilled)}
        <div class="field full"><label for="eaAdmins">${t('expai.ai.admins')}</label><input type="text" class="mono" id="eaAdmins" value="${esc((d.Admins || []).join(', '))}" placeholder="76561198000000000"></div>
        <div class="field full"><label for="eaPFact">${t('expai.ai.playerFactions')}</label><input type="text" class="mono" id="eaPFact" value="${esc((d.PlayerFactions || []).join(', '))}"></div>
      </div>`;
  }

  function wireAi(root) {
    const read = () => {
      const d = E.parsed;
      d.AccuracyMin = parseFloat($('#eaAccMin').value) || 0;
      d.AccuracyMax = parseFloat($('#eaAccMax').value) || 0;
      d.ThreatDistanceLimit = parseFloat($('#eaThreat').value) || 0;
      d.NoiseInvestigationDistanceLimit = parseFloat($('#eaNoise').value) || 0;
      d.MaxFlankingDistance = parseFloat($('#eaFlank').value) || 0;
      d.EnableFlankingOutsideCombat = $('#eaFlankOut').checked ? 1 : 0;
      d.DamageMultiplier = parseFloat($('#eaDmg').value) || 0;
      d.DamageReceivedMultiplier = parseFloat($('#eaDmgRx').value) || 0;
      d.SniperProneDistanceThreshold = parseFloat($('#eaSniper').value) || 0;
      d.AggressionTimeout = parseFloat($('#eaAggro').value) || 0;
      d.GuardAggressionTimeout = parseFloat($('#eaGuardAggro').value) || 0;
      d.FormationScale = parseFloat($('#eaFormScale').value) || 1;
      d.Vaulting = $('#eaVault').checked ? 1 : 0;
      d.OverrideClientWeaponFiring = $('#eaOverFire').checked ? 1 : 0;
      d.RecreateWeaponNetworkRepresentation = $('#eaRecWep').checked ? 1 : 0;
      d.EnableZombieVehicleAttackHandler = $('#eaZVeh').checked ? 1 : 0;
      d.EnableZombieVehicleAttackPhysics = $('#eaZVehPhys').checked ? 1 : 0;
      d.CanRecruitFriendly = $('#eaRecF').checked ? 1 : 0;
      d.CanRecruitGuards = $('#eaRecG').checked ? 1 : 0;
      d.MaxRecruitableAI = parseInt($('#eaRecMax').value, 10) || 0;
      d.LogAIHitBy = $('#eaLogHit').checked ? 1 : 0;
      d.LogAIKilled = $('#eaLogKill').checked ? 1 : 0;
      d.Admins = parseList($('#eaAdmins').value);
      d.PlayerFactions = parseList($('#eaPFact').value);
      syncRaw();
    };
    root.querySelectorAll('input').forEach(el => {
      el.onchange = read;
      el.oninput = read;
    });
    const presetBtn = $('#eaiSafePreset');
    if (presetBtn) {
      presetBtn.onclick = () => {
        E.parsed.Vaulting = 0;
        E.parsed.RecreateWeaponNetworkRepresentation = 0;
        syncRaw();
        renderBody();
        toast(t('expai.safePresetApplied'), 'ok');
      };
    }
  }

  /* ---------------- Tab 2: AIPatrolSettings.json ---------------- */
  function renderPatrols(d) {
    const lbObj = d.LoadBalancingCategories && typeof d.LoadBalancingCategories === 'object' ? d.LoadBalancingCategories : {};
    const lbRows = [];
    Object.keys(lbObj).forEach(cat => {
      const arr = Array.isArray(lbObj[cat]) ? lbObj[cat] : [];
      arr.forEach((r, i) => lbRows.push({ cat, i, r }));
    });

    const patrols = Array.isArray(d.Patrols) ? d.Patrols : [];
    const q = E.patQ.trim().toLowerCase();
    const filtered = patrols.map((p, idx) => ({ p, idx })).filter(({ p }) => {
      if (!q) return true;
      const hay = `${p.Name || ''} ${p.Faction || ''} ${p.LoadBalancingCategory || ''} ${p.Loadout || ''} ${p.ObjectClassName || ''}`.toLowerCase();
      return hay.includes(q);
    });
    if (E.patIdx >= patrols.length) E.patIdx = Math.max(0, patrols.length - 1);
    const cur = patrols[E.patIdx] || null;
    const loadoutNames = (E.status && E.status.loadouts || []).map(f => f.replace(/\.json$/i, ''));

    return `
      <h3 style="margin:0 0 8px">${t('expai.pat.secGlobal')}</h3>
      <div class="form">
        ${chkField('epEn', t('expai.pat.enabled'), d.Enabled)}
        ${numField('epDesp', t('expai.pat.despawn'), d.DespawnTime, '10', '-2')}
        ${numField('epResp', t('expai.pat.respawn'), d.RespawnTime, '10', '-2')}
        ${numField('epMinD', t('expai.pat.minDist'), d.MinDistRadius, '10', '-1')}
        ${numField('epMaxD', t('expai.pat.maxDist'), d.MaxDistRadius, '50', '-1')}
        ${numField('epDRad', t('expai.pat.despRad'), d.DespawnRadius, '50', '-1')}
      </div>

      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:16px 0 8px">
        <h3 style="margin:0">${t('expai.pat.secLb')}</h3>
        <button type="button" class="btn sm" id="epAddLb">${t('expai.pat.addLb')}</button>
      </div>
      <div class="eai-tbl">
        <div class="eai-lb-row dim" style="font-size:11px">
          <span>${t('expai.pat.lbCat')}</span><span>${t('expai.pat.lbMin')}</span><span>${t('expai.pat.lbMax')}</span><span>${t('expai.pat.lbLimit')}</span><span></span>
        </div>
        ${lbRows.map(({ cat, i, r }) => `
          <div class="eai-lb-row">
            <input type="text" class="mono" data-lb-cat="${esc(cat)}" data-lb-idx="${i}" value="${esc(cat)}">
            <input type="number" data-lb-f="MinPlayers" data-lb-cat="${esc(cat)}" data-lb-idx="${i}" value="${Number(r.MinPlayers ?? 0)}">
            <input type="number" data-lb-f="MaxPlayers" data-lb-cat="${esc(cat)}" data-lb-idx="${i}" value="${Number(r.MaxPlayers ?? 255)}">
            <input type="number" data-lb-f="MaxPatrols" data-lb-cat="${esc(cat)}" data-lb-idx="${i}" value="${Number(r.MaxPatrols ?? -1)}">
            <button type="button" class="btn sm" data-lb-del="${esc(cat)}" data-lb-idx="${i}">×</button>
          </div>`).join('')}
      </div>

      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:18px 0 8px">
        <h3 style="margin:0">${t('expai.pat.secList')} (${patrols.length})</h3>
        <div class="row" style="gap:6px;flex-wrap:wrap">
          <button type="button" class="btn sm tonal" id="epPersistOff">${t('expai.pat.persistOff')}</button>
          <button type="button" class="btn sm filled" id="epAddPat">${t('expai.pat.add')}</button>
        </div>
      </div>
      <div class="eai-split">
        <div>
          <input type="search" id="epSearch" placeholder="${esc(t('expai.pat.search'))}" value="${esc(E.patQ)}" style="width:100%;margin-bottom:8px">
          <div class="eai-list">
            ${filtered.length ? filtered.map(({ p, idx }) => `
              <button type="button" class="eai-item ${idx === E.patIdx ? 'on' : ''}" data-pat-idx="${idx}">
                <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.Name || p.ObjectClassName || p.Faction || ('#' + (idx + 1)))}</b>
                <div class="row" style="gap:5px;flex-wrap:wrap">
                  <span class="tag">${esc(p.Faction || '—')}</span>
                  <span class="tag">${Number(p.NumberOfAI ?? 0)}–${Number(p.NumberOfAIMax ?? 0)}</span>
                  ${p.LoadBalancingCategory ? `<span class="tag info">${esc(p.LoadBalancingCategory)}</span>` : ''}
                  ${Number(p.Persist) ? `<span class="tag warn">Persist</span>` : ''}
                </div>
              </button>`).join('') : `<div class="empty">${t('expai.pat.none')}</div>`}
          </div>
        </div>
        <div class="eai-det">
          ${cur ? renderPatrolDetail(cur, loadoutNames) : `<div class="empty">${t('expai.pat.pick')}</div>`}
        </div>
      </div>`;
  }

  function selectField(id, label, val, opts) {
    const cur = String(val ?? '');
    const list = opts.includes(cur) || !cur ? opts : [cur].concat(opts);
    return `<div class="field"><label for="${id}">${label}</label><select id="${id}">${list.map(o => `<option value="${esc(o)}" ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
  }

  function renderPatrolDetail(p, loadoutNames) {
    const wps = Array.isArray(p.Waypoints) ? p.Waypoints : [];
    return `
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <b class="mono">${esc(p.Name || p.ObjectClassName || ('Patrol #' + (E.patIdx + 1)))}</b>
        <div class="row" style="gap:6px">
          <button type="button" class="btn sm" id="epDupPat">${t('expai.pat.dup')}</button>
          <button type="button" class="btn sm danger" id="epDelPat">${t('expai.pat.del')}</button>
        </div>
      </div>
      <div class="form">
        <div class="field"><label for="pdName">${t('expai.pat.name')}</label><input type="text" id="pdName" value="${esc(p.Name || '')}"></div>
        <div class="field"><label for="pdFact">${t('expai.pat.faction')}</label><input type="text" list="eaiFactList" id="pdFact" value="${esc(p.Faction || '')}"></div>
        <div class="field"><label for="pdLoad">${t('expai.pat.loadout')}</label><input type="text" list="eaiLoadList" id="pdLoad" value="${esc(p.Loadout || '')}"></div>
        <div class="field"><label for="pdCat">${t('expai.pat.category')}</label><input type="text" id="pdCat" value="${esc(p.LoadBalancingCategory || '')}"></div>
        ${numField('pdMin', t('expai.pat.numMin'), p.NumberOfAI, '1', '0')}
        ${numField('pdMax', t('expai.pat.numMax'), p.NumberOfAIMax, '1', '0')}
        ${numField('pdChance', t('expai.pat.chance'), p.Chance, '0.05', '0', '1')}
        ${chkField('pdPersist', t('expai.pat.persist'), p.Persist)}
        ${selectField('pdBeh', t('expai.pat.behaviour'), p.Behaviour, BEHAVIOURS)}
        ${selectField('pdSpd', t('expai.pat.speed'), p.Speed, SPEEDS)}
        ${selectField('pdTSpd', t('expai.pat.threatSpeed'), p.UnderThreatSpeed, SPEEDS)}
        ${selectField('pdStance', t('expai.pat.stance'), p.DefaultStance, STANCES)}
        ${chkField('pdLoot', t('expai.pat.lootable'), p.CanBeLooted)}
        ${numField('pdReload', t('expai.pat.unlimReload'), p.UnlimitedReload, '1', '0')}
        ${numField('pdAccMin', t('expai.ai.accMin'), p.AccuracyMin, '0.05', '-1', '1')}
        ${numField('pdAccMax', t('expai.ai.accMax'), p.AccuracyMax, '0.05', '-1', '1')}
        ${numField('pdDmg', t('expai.ai.dmg'), p.DamageMultiplier, '0.05', '-1')}
        ${numField('pdDmgRx', t('expai.ai.dmgRx'), p.DamageReceivedMultiplier, '0.05', '-1')}
        ${numField('pdHs', t('expai.pat.headshotRes'), p.HeadshotResistance, '0.05', '0', '1')}
        ${numField('pdSprMin', t('expai.pat.spreadMin'), p.MinSpreadRadius, '1', '0')}
        ${numField('pdSprMax', t('expai.pat.spreadMax'), p.MaxSpreadRadius, '1', '0')}
        ${numField('pdDesp', t('expai.pat.despawn'), p.DespawnTime, '10', '-2')}
        ${numField('pdResp', t('expai.pat.respawn'), p.RespawnTime, '10', '-2')}
        <div class="field full"><label for="pdObj">${t('expai.pat.objCls')}</label><input type="text" class="mono" id="pdObj" value="${esc(p.ObjectClassName || '')}"></div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 6px">
        <b style="font-size:13px">${t('expai.pat.waypoints')} (${wps.length})</b>
        <button type="button" class="btn sm" id="pdAddWp">${t('expai.pat.addWp')}</button>
      </div>
      <div>
        ${wps.map((wp, i) => `
          <div class="eai-wp-row">
            <input type="number" step="0.1" class="mono" data-wp="${i}" data-wc="0" value="${Number((wp && wp[0]) ?? 0)}">
            <input type="number" step="0.1" class="mono" data-wp="${i}" data-wc="1" value="${Number((wp && wp[1]) ?? 0)}">
            <input type="number" step="0.1" class="mono" data-wp="${i}" data-wc="2" value="${Number((wp && wp[2]) ?? 0)}">
            <button type="button" class="btn sm" data-wp-del="${i}">×</button>
          </div>`).join('')}
      </div>
      <datalist id="eaiFactList">${FACTIONS.map(f => `<option value="${esc(f)}"></option>`).join('')}</datalist>
      <datalist id="eaiLoadList">${loadoutNames.map(f => `<option value="${esc(f)}"></option>`).join('')}</datalist>`;
  }

  function wirePatrols(root) {
    const d = E.parsed;
    if (!d.LoadBalancingCategories || typeof d.LoadBalancingCategories !== 'object') d.LoadBalancingCategories = {};
    if (!Array.isArray(d.Patrols)) d.Patrols = [];

    const readGlobal = () => {
      d.Enabled = $('#epEn').checked ? 1 : 0;
      d.DespawnTime = numVal('#epDesp', 600);
      d.RespawnTime = numVal('#epResp', 600);
      d.MinDistRadius = numVal('#epMinD', 1);
      d.MaxDistRadius = numVal('#epMaxD', 1000);
      d.DespawnRadius = numVal('#epDRad', 1100);
      syncRaw();
    };
    ['#epEn', '#epDesp', '#epResp', '#epMinD', '#epMaxD', '#epDRad'].forEach(sel => {
      const el = $(sel);
      if (el) { el.onchange = readGlobal; el.oninput = readGlobal; }
    });

    root.querySelectorAll('[data-lb-f]').forEach(el => {
      el.oninput = () => {
        const cat = el.dataset.lbCat;
        const idx = +el.dataset.lbIdx;
        if (d.LoadBalancingCategories[cat] && d.LoadBalancingCategories[cat][idx]) {
          d.LoadBalancingCategories[cat][idx][el.dataset.lbF] = parseInt(el.value, 10) || 0;
          syncRaw();
        }
      };
    });
    root.querySelectorAll('[data-lb-cat]:not([data-lb-f]):not([data-lb-del])').forEach(el => {
      el.onchange = () => {
        const oldCat = el.dataset.lbCat;
        const newCat = el.value.trim();
        const idx = +el.dataset.lbIdx;
        if (!newCat || newCat === oldCat) return;
        const row = d.LoadBalancingCategories[oldCat].splice(idx, 1)[0];
        if (!d.LoadBalancingCategories[oldCat].length) delete d.LoadBalancingCategories[oldCat];
        if (!d.LoadBalancingCategories[newCat]) d.LoadBalancingCategories[newCat] = [];
        d.LoadBalancingCategories[newCat].push(row);
        syncRaw();
        renderBody();
      };
    });
    root.querySelectorAll('[data-lb-del]').forEach(btn => {
      btn.onclick = () => {
        const cat = btn.dataset.lbDel;
        const idx = +btn.dataset.lbIdx;
        if (d.LoadBalancingCategories[cat]) {
          d.LoadBalancingCategories[cat].splice(idx, 1);
          if (!d.LoadBalancingCategories[cat].length) delete d.LoadBalancingCategories[cat];
          syncRaw();
          renderBody();
        }
      };
    });
    const addLb = $('#epAddLb');
    if (addLb) addLb.onclick = () => {
      if (!d.LoadBalancingCategories.Patrol) d.LoadBalancingCategories.Patrol = [];
      d.LoadBalancingCategories.Patrol.push({ MinPlayers: 0, MaxPlayers: 255, MaxPatrols: 5 });
      syncRaw();
      renderBody();
    };

    const search = $('#epSearch');
    if (search) search.oninput = () => {
      E.patQ = search.value;
      const pos = search.selectionStart;
      renderBody();
      const s2 = $('#epSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { } }
    };

    root.querySelectorAll('[data-pat-idx]').forEach(b => {
      b.onclick = () => { E.patIdx = +b.dataset.patIdx; renderBody(); };
    });

    const addPat = $('#epAddPat');
    if (addPat) addPat.onclick = () => {
      d.Patrols.push(newPatrolTemplate());
      E.patIdx = d.Patrols.length - 1;
      syncRaw();
      renderBody();
    };

    const persOff = $('#epPersistOff');
    if (persOff) persOff.onclick = () => {
      d.Patrols.forEach(p => { if (p) p.Persist = 0; });
      syncRaw();
      renderBody();
      toast(t('expai.pat.persistDone'), 'ok');
    };

    const p = d.Patrols[E.patIdx];
    if (!p) return;

    const readPat = () => {
      p.Name = $('#pdName').value;
      p.Faction = $('#pdFact').value.trim();
      p.Loadout = $('#pdLoad').value.trim();
      p.LoadBalancingCategory = $('#pdCat').value.trim();
      p.NumberOfAI = parseInt($('#pdMin').value, 10) || 0;
      p.NumberOfAIMax = parseInt($('#pdMax').value, 10) || 0;
      p.Chance = numVal('#pdChance', 1);
      p.Persist = $('#pdPersist').checked ? 1 : 0;
      p.Behaviour = $('#pdBeh').value;
      p.Speed = $('#pdSpd').value;
      p.UnderThreatSpeed = $('#pdTSpd').value;
      p.DefaultStance = $('#pdStance').value;
      p.CanBeLooted = $('#pdLoot').checked ? 1 : 0;
      p.UnlimitedReload = parseInt($('#pdReload').value, 10) || 0;
      p.AccuracyMin = numVal('#pdAccMin', -1);
      p.AccuracyMax = numVal('#pdAccMax', -1);
      p.DamageMultiplier = numVal('#pdDmg', -1);
      p.DamageReceivedMultiplier = numVal('#pdDmgRx', -1);
      p.HeadshotResistance = numVal('#pdHs', 0);
      p.MinSpreadRadius = numVal('#pdSprMin', 0);
      p.MaxSpreadRadius = numVal('#pdSprMax', 0);
      p.DespawnTime = numVal('#pdDesp', -1);
      p.RespawnTime = numVal('#pdResp', -2);
      p.ObjectClassName = $('#pdObj').value.trim();
      syncRaw();
    };
    root.querySelectorAll('.eai-det input:not([data-wp]), .eai-det select').forEach(el => {
      el.onchange = readPat;
      el.oninput = readPat;
    });

    const dup = $('#epDupPat');
    if (dup) dup.onclick = () => {
      const c = clone(p);
      c.Name = (c.Name || 'Patrol') + ' (copy)';
      d.Patrols.splice(E.patIdx + 1, 0, c);
      E.patIdx++;
      syncRaw();
      renderBody();
    };
    const del = $('#epDelPat');
    if (del) del.onclick = () => {
      d.Patrols.splice(E.patIdx, 1);
      E.patIdx = Math.max(0, E.patIdx - 1);
      syncRaw();
      renderBody();
    };
    const addWp = $('#pdAddWp');
    if (addWp) addWp.onclick = () => {
      if (!Array.isArray(p.Waypoints)) p.Waypoints = [];
      p.Waypoints.push([0.0, 0.0, 0.0]);
      syncRaw();
      renderBody();
    };
    root.querySelectorAll('[data-wp]').forEach(el => {
      el.oninput = () => {
        const i = +el.dataset.wp, c = +el.dataset.wc;
        if (!Array.isArray(p.Waypoints[i])) p.Waypoints[i] = [0, 0, 0];
        p.Waypoints[i][c] = parseFloat(el.value) || 0;
        syncRaw();
      };
    });
    root.querySelectorAll('[data-wp-del]').forEach(btn => {
      btn.onclick = () => {
        p.Waypoints.splice(+btn.dataset.wpDel, 1);
        syncRaw();
        renderBody();
      };
    });
  }

  /* ---------------- Tab 3: AILocationSettings.json ---------------- */
  function renderLocations(d) {
    const locs = Array.isArray(d.RoamingLocations) ? d.RoamingLocations : [];
    const types = Array.from(new Set(locs.map(l => l && l.Type).filter(Boolean))).sort();
    const q = E.locQ.trim().toLowerCase();
    const filtered = locs.map((l, idx) => ({ l, idx })).filter(({ l }) => {
      if (!l) return false;
      if (E.locType && l.Type !== E.locType) return false;
      if (q && !(String(l.Name || '').toLowerCase().includes(q) || String(l.Type || '').toLowerCase().includes(q))) return false;
      return true;
    });

    return `
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <input type="search" id="elSearch" placeholder="${esc(t('expai.loc.search'))}" value="${esc(E.locQ)}" style="flex:1;min-width:180px">
        <select id="elType">
          <option value="">${t('expai.loc.allTypes')}</option>
          ${types.map(tp => `<option value="${esc(tp)}" ${tp === E.locType ? 'selected' : ''}>${esc(tp)}</option>`).join('')}
        </select>
        <button type="button" class="btn sm" id="elEnFilt">${t('expai.loc.enableFilt')}</button>
        <button type="button" class="btn sm" id="elDisFilt">${t('expai.loc.disableFilt')}</button>
        <button type="button" class="btn sm filled" id="elAdd">${t('expai.loc.add')}</button>
      </div>
      <div class="dim" style="font-size:12px;margin-bottom:8px">${filtered.length} / ${locs.length}</div>
      <div style="max-height:580px;overflow:auto">
        <div class="eai-loc-row dim" style="font-size:11px;border-top:0">
          <span>On</span><span>${t('expai.loc.name')}</span><span>${t('expai.loc.type')}</span><span>${t('expai.loc.radius')}</span><span>X</span><span>Y</span><span>Z</span><span></span>
        </div>
        ${filtered.length ? filtered.map(({ l, idx }) => {
          const pos = Array.isArray(l.Position) ? l.Position : [0, 0, 0];
          return `
            <div class="eai-loc-row">
              <input type="checkbox" data-loc-en="${idx}" ${Number(l.Enabled) ? 'checked' : ''} style="accent-color:var(--primary)">
              <input type="text" data-loc-name="${idx}" value="${esc(l.Name || '')}">
              <input type="text" data-loc-type="${idx}" value="${esc(l.Type || '')}">
              <input type="number" step="10" data-loc-rad="${idx}" value="${Number(l.Radius ?? 200)}">
              <input type="number" step="1" class="mono" data-loc-pos="${idx}" data-lc="0" value="${Math.round(Number(pos[0] ?? 0))}">
              <input type="number" step="1" class="mono" data-loc-pos="${idx}" data-lc="1" value="${Math.round(Number(pos[1] ?? 0))}">
              <input type="number" step="1" class="mono" data-loc-pos="${idx}" data-lc="2" value="${Math.round(Number(pos[2] ?? 0))}">
              <button type="button" class="btn sm" data-loc-del="${idx}">×</button>
            </div>`;
        }).join('') : `<div class="empty">${t('expai.loc.none')}</div>`}
      </div>`;
  }

  function wireLocations(root) {
    const d = E.parsed;
    if (!Array.isArray(d.RoamingLocations)) d.RoamingLocations = [];
    const getFilteredIdxs = () => {
      const q = E.locQ.trim().toLowerCase();
      return d.RoamingLocations.map((l, idx) => ({ l, idx })).filter(({ l }) => {
        if (!l) return false;
        if (E.locType && l.Type !== E.locType) return false;
        if (q && !(String(l.Name || '').toLowerCase().includes(q) || String(l.Type || '').toLowerCase().includes(q))) return false;
        return true;
      }).map(x => x.idx);
    };

    const s = $('#elSearch');
    if (s) s.oninput = () => {
      E.locQ = s.value;
      const pos = s.selectionStart;
      renderBody();
      const s2 = $('#elSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { } }
    };
    const tp = $('#elType');
    if (tp) tp.onchange = () => { E.locType = tp.value; renderBody(); };

    const enF = $('#elEnFilt');
    if (enF) enF.onclick = () => { getFilteredIdxs().forEach(i => d.RoamingLocations[i].Enabled = 1); syncRaw(); renderBody(); };
    const disF = $('#elDisFilt');
    if (disF) disF.onclick = () => { getFilteredIdxs().forEach(i => d.RoamingLocations[i].Enabled = 0); syncRaw(); renderBody(); };
    const add = $('#elAdd');
    if (add) add.onclick = () => {
      d.RoamingLocations.unshift({ Name: 'New Location', Position: [0.0, 0.0, 0.0], Radius: 200.0, Type: 'Town', Enabled: 1 });
      syncRaw();
      renderBody();
    };

    root.querySelectorAll('[data-loc-en]').forEach(el => { el.onchange = () => { d.RoamingLocations[+el.dataset.locEn].Enabled = el.checked ? 1 : 0; syncRaw(); }; });
    root.querySelectorAll('[data-loc-name]').forEach(el => { el.oninput = () => { d.RoamingLocations[+el.dataset.locName].Name = el.value; syncRaw(); }; });
    root.querySelectorAll('[data-loc-type]').forEach(el => { el.oninput = () => { d.RoamingLocations[+el.dataset.locType].Type = el.value; syncRaw(); }; });
    root.querySelectorAll('[data-loc-rad]').forEach(el => { el.oninput = () => { d.RoamingLocations[+el.dataset.locRad].Radius = parseFloat(el.value) || 0; syncRaw(); }; });
    root.querySelectorAll('[data-loc-pos]').forEach(el => {
      el.oninput = () => {
        const i = +el.dataset.locPos, c = +el.dataset.lc;
        if (!Array.isArray(d.RoamingLocations[i].Position)) d.RoamingLocations[i].Position = [0, 0, 0];
        d.RoamingLocations[i].Position[c] = parseFloat(el.value) || 0;
        syncRaw();
      };
    });
    root.querySelectorAll('[data-loc-del]').forEach(b => { b.onclick = () => { d.RoamingLocations.splice(+b.dataset.locDel, 1); syncRaw(); renderBody(); }; });
  }

  /* ---------------- Tab 4: Loadouts/*.json ---------------- */
  function renderLoadoutBar() {
    const list = (E.status && E.status.loadouts) || [];
    return `
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
        <select id="ldSelect" style="min-width:220px">
          ${list.length ? list.map(f => `<option value="${esc(f)}" ${f === E.loadoutFile ? 'selected' : ''}>${esc(f)}</option>`).join('') : `<option value="">—</option>`}
        </select>
        <button type="button" class="btn sm filled" id="ldNewBtn">${t('expai.ld.new')}</button>
        ${E.loadoutFile ? `<button type="button" class="btn sm danger" id="ldDelBtn">${t('expai.ld.del')}</button>` : ''}
      </div>`;
  }

  function wireLoadoutBar(root) {
    const sel = $('#ldSelect');
    if (sel) sel.onchange = () => { E.loadoutFile = sel.value; loadFile(); };
    const nw = $('#ldNewBtn');
    if (nw) nw.onclick = async () => {
      const name = (prompt(t('expai.ld.newPrompt'), 'CustomLoadout') || '').trim().replace(/\.json$/i, '');
      if (!name) return;
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) { toast(t('err.badValue'), 'err'); return; }
      const file = name + '.json';
      try {
        const skeleton = JSON.stringify(defaultObj('loadouts'), null, 2) + '\n';
        await api('/api/expansion-ai/file', { kind: 'loadout', file, content: skeleton });
        E.loadoutFile = file;
        await loadStatusAndFile();
        toast(t('msg.expAiSaved'), 'ok');
      } catch (e) { toast(e.message, 'err'); }
    };
    const dl = $('#ldDelBtn');
    if (dl) dl.onclick = async () => {
      if (!E.loadoutFile) return;
      const ok = await confirmBox(t('expai.ld.del'), t('expai.ld.delConfirm', { f: esc(E.loadoutFile) }), t('expai.ld.del'), true);
      if (!ok) return;
      try {
        await api('/api/expansion-ai/loadout/delete', { file: E.loadoutFile });
        E.loadoutFile = '';
        await loadStatusAndFile();
        toast(t('msg.expAiDeleted'), 'ok');
      } catch (e) { toast(e.message, 'err'); }
    };
  }

  function renderLoadoutVisual(d) {
    const atts = Array.isArray(d.InventoryAttachments) ? d.InventoryAttachments : [];
    const cargo = Array.isArray(d.InventoryCargo) ? d.InventoryCargo : [];

    return `
      <div class="dim" style="font-size:12px;margin-bottom:10px">${t('expai.ld.hint')}</div>
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 style="margin:0">InventoryAttachments (${atts.length})</h3>
        <button type="button" class="btn sm" id="ldAddSlot">${t('expai.ld.addSlot')}</button>
      </div>
      ${atts.map((slot, si) => {
        const items = Array.isArray(slot.Items) ? slot.Items : [];
        return `
          <div class="eai-slot">
            <div class="row" style="gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap">
              <label class="dim" style="font-size:12px">${t('expai.ld.slotName')}</label>
              <input type="text" list="eaiSlotList" class="mono" data-sl-name="${si}" value="${esc(slot.SlotName || '')}" style="width:160px">
              <button type="button" class="btn sm" data-sl-add="${si}">${t('expai.ld.addItem')}</button>
              <button type="button" class="btn sm danger" style="margin-left:auto" data-sl-del="${si}">×</button>
            </div>
            ${items.map((it, ii) => `
              <div class="eai-slot-item">
                <input type="text" list="eaiItemList" class="mono" data-sli-cls="${si}:${ii}" value="${esc(it.ClassName || '')}" placeholder="${esc(t('expai.ld.cls'))}">
                <input type="number" step="0.05" min="0" max="1" data-sli-ch="${si}:${ii}" value="${Number(it.Chance ?? 1)}" title="${esc(t('expai.ld.chance'))}">
                <button type="button" class="btn sm" data-sli-del="${si}:${ii}">×</button>
              </div>`).join('')}
          </div>`;
      }).join('')}
      <div class="row" style="justify-content:space-between;align-items:center;margin:14px 0 8px">
        <h3 style="margin:0">${t('expai.ld.cargo')} (${cargo.length})</h3>
        <button type="button" class="btn sm" id="ldAddCargo">${t('expai.ld.addItem')}</button>
      </div>
      <div>
        ${cargo.map((it, ci) => `
          <div class="eai-slot-item">
            <input type="text" list="eaiItemList" class="mono" data-cg-cls="${ci}" value="${esc(it.ClassName || '')}" placeholder="${esc(t('expai.ld.cls'))}">
            <input type="number" step="0.05" min="0" max="1" data-cg-ch="${ci}" value="${Number(it.Chance ?? 1)}" title="${esc(t('expai.ld.chance'))}">
            <button type="button" class="btn sm" data-cg-del="${ci}">×</button>
          </div>`).join('')}
      </div>
      <datalist id="eaiSlotList">${SLOTS.map(s => `<option value="${esc(s)}"></option>`).join('')}</datalist>`;
  }

  function wireLoadoutVisual(root) {
    const d = E.parsed;
    if (!Array.isArray(d.InventoryAttachments)) d.InventoryAttachments = [];
    if (!Array.isArray(d.InventoryCargo)) d.InventoryCargo = [];

    const addSlot = $('#ldAddSlot');
    if (addSlot) addSlot.onclick = () => { d.InventoryAttachments.push({ SlotName: 'Body', Items: [] }); syncRaw(); renderBody(); };
    const addCargo = $('#ldAddCargo');
    if (addCargo) addCargo.onclick = () => { d.InventoryCargo.push(newLoadoutItem('')); syncRaw(); renderBody(); };

    root.querySelectorAll('[data-sl-name]').forEach(el => {
      el.oninput = () => { d.InventoryAttachments[+el.dataset.slName].SlotName = el.value.trim(); syncRaw(); };
    });
    root.querySelectorAll('[data-sl-add]').forEach(b => {
      b.onclick = () => {
        const sl = d.InventoryAttachments[+b.dataset.slAdd];
        if (!Array.isArray(sl.Items)) sl.Items = [];
        sl.Items.push(newLoadoutItem(''));
        syncRaw();
        renderBody();
      };
    });
    root.querySelectorAll('[data-sl-del]').forEach(b => {
      b.onclick = () => { d.InventoryAttachments.splice(+b.dataset.slDel, 1); syncRaw(); renderBody(); };
    });
    root.querySelectorAll('[data-sli-cls]').forEach(el => {
      const [si, ii] = el.dataset.sliCls.split(':').map(Number);
      el.oninput = () => { d.InventoryAttachments[si].Items[ii].ClassName = el.value.trim(); syncRaw(); };
    });
    root.querySelectorAll('[data-sli-ch]').forEach(el => {
      const [si, ii] = el.dataset.sliCh.split(':').map(Number);
      el.oninput = () => {
        const n = parseFloat(el.value);
        d.InventoryAttachments[si].Items[ii].Chance = Number.isFinite(n) ? n : 1;
        syncRaw();
      };
    });
    root.querySelectorAll('[data-sli-del]').forEach(b => {
      const [si, ii] = b.dataset.sliDel.split(':').map(Number);
      b.onclick = () => { d.InventoryAttachments[si].Items.splice(ii, 1); syncRaw(); renderBody(); };
    });
    root.querySelectorAll('[data-cg-cls]').forEach(el => {
      el.oninput = () => { d.InventoryCargo[+el.dataset.cgCls].ClassName = el.value.trim(); syncRaw(); };
    });
    root.querySelectorAll('[data-cg-ch]').forEach(el => {
      el.oninput = () => {
        const n = parseFloat(el.value);
        d.InventoryCargo[+el.dataset.cgCh].Chance = Number.isFinite(n) ? n : 1;
        syncRaw();
      };
    });
    root.querySelectorAll('[data-cg-del]').forEach(b => {
      b.onclick = () => { d.InventoryCargo.splice(+b.dataset.cgDel, 1); syncRaw(); renderBody(); };
    });

    wireItemAutocomplete(root);
  }

  /* ---------------- Save & Wiring ---------------- */
  async function saveCurrent() {
    const kind = E.tab === 'loadouts' ? 'loadout' : E.tab;
    if (kind === 'loadout' && !E.loadoutFile) return;
    if (E.mode === 'visual' && E.parsed !== null) syncRaw();
    try { JSON.parse(E.raw); }
    catch (err) { toast(t('err.badJson') + ': ' + err.message, 'err'); return; }

    try {
      const r = await api('/api/expansion-ai/file', {
        kind,
        file: kind === 'loadout' ? E.loadoutFile : undefined,
        content: E.raw,
      });
      E.exists = true;
      E.fullPath = r.data.fullPath || E.fullPath;
      E.raw = r.data.content || E.raw;
      E.parsed = JSON.parse(E.raw);
      toast(msgOf(r), 'ok');
      renderMeta();
      renderBody();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  $$('#expAiTabs button').forEach(b => b.onclick = () => {
    E.tab = b.dataset.et;
    loadFile();
  });
  $$('#expAiModeSeg button').forEach(b => b.onclick = () => {
    if (b.dataset.em === 'raw' && E.mode === 'visual' && E.parsed !== null) syncRaw();
    E.mode = b.dataset.em;
    renderBody();
  });
  const rel = $('#expAiReload'); if (rel) rel.onclick = loadStatusAndFile;
  const sv = $('#expAiSave'); if (sv) sv.onclick = saveCurrent;

  window.expAiLangChanged = () => { if (view === 'expansion-ai') { renderMeta(); renderBody(); } };

  const prevView = window.onShowView;
  window.onShowView = v => { if (prevView) prevView(v); if (v === 'expansion-ai') loadStatusAndFile(); };

  try { if (localStorage.getItem('warden.view') === 'expansion-ai') loadStatusAndFile(); } catch (e) { }
})();
