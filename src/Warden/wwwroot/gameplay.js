// Warden - gameplay editor: cfggameplay.json and db/globals.xml of the active mission
'use strict';
(() => {
  const G = { data: null, vals: {}, orig: {}, q: '', loading: false };
  const GL = { data: null, vals: {}, orig: {}, loading: false };
  let tab = 'cfg';
  try { const sv = localStorage.getItem('warden.gpTab'); if (sv === 'cfg' || sv === 'globals') tab = sv; } catch (e) { }

  const SECTIONS = ['GeneralData', 'PlayerData', 'WorldsData', 'BaseBuildingData', 'UIData', 'MapData', 'VehicleData'];
  const MONTHS = 12;
  // select-like numbers: value -> label key
  const OPTIONS = {
    'UIData.HitIndicationData.hitDirectionBehaviour': [[0, 'gp.o.off'], [1, 'gp.o.static'], [2, 'gp.o.dynamic']],
    'UIData.HitIndicationData.hitDirectionStyle': [[0, 'gp.o.splash'], [1, 'gp.o.spike'], [2, 'gp.o.arrow']],
  };
  const SPECIAL = new Set(['WorldsData.environmentMinTemps', 'WorldsData.environmentMaxTemps', 'WorldsData.wetnessWeightModifiers']);
  const FILELISTS = new Set(['WorldsData.objectSpawnersArr', 'WorldsData.playerRestrictedAreaFiles']);

  const GL_GROUPS = [
    ['timers', ['TimeLogin', 'TimeLogout', 'TimeHopping', 'TimePenalty']],
    ['world', ['ZombieMaxCount', 'AnimalMaxCount', 'FoodDecay', 'WorldWetTempUpdate', 'FlagRefreshFrequency', 'FlagRefreshMaxDuration']],
    ['cleanup', ['CleanupLifetimeDeadPlayer', 'CleanupLifetimeDeadInfected', 'CleanupLifetimeDeadAnimal', 'CleanupLifetimeRuined', 'CleanupLifetimeDefault', 'CleanupLifetimeLimit', 'CleanupAvoidance']],
    ['loot', ['LootDamageMin', 'LootDamageMax', 'LootSpawnAvoidance', 'LootProxyPlacement', 'ZoneSpawnDist', 'SpawnInitial', 'InitialSpawn', 'RestartSpawn', 'RespawnAttempt', 'RespawnLimit', 'RespawnTypes', 'IdleModeStartup', 'IdleModeCountdown']],
  ];
  const GL_BOOL = new Set(['FoodDecay', 'IdleModeStartup', 'LootProxyPlacement', 'WorldWetTempUpdate']);

  const tk = (pre, key) => { const k = pre + key; const v = t(k); return v === k ? null : v; };
  const label = path => { const key = path.split('.').pop(); return tk('gp.f.', key) || key; };
  const groupLabel = g => tk('gp.g.', g) || g;
  const glLabel = name => tk('gl.f.', name) || name;
  const glGroupLabel = g => tk('gl.g.', g) || g;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const changedPaths = () => Object.keys(G.vals).filter(p => !same(G.vals[p], G.orig[p]));
  const changedGlobals = () => Object.keys(GL.vals).filter(k => String(GL.vals[k]) !== String(GL.orig[k]));
  const anyDirty = () => (G.data ? changedPaths().length : 0) + (GL.data ? changedGlobals().length : 0);

  async function loadCfg() {
    if (G.loading) return; G.loading = true;
    try {
      const d = await api('/api/gameplay');
      G.data = d; G.vals = {}; G.orig = {};
      for (const [p, v] of Object.entries(d.values || {})) { G.vals[p] = JSON.parse(JSON.stringify(v.value)); G.orig[p] = JSON.parse(JSON.stringify(v.value)); }
      if (tab === 'cfg') render(); else renderTabs();
    } catch (e) {
      if (tab === 'cfg') $('#gpBody').innerHTML = `<div class="note err">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    } finally { G.loading = false; }
  }

  async function loadGlobals() {
    if (GL.loading) return; GL.loading = true;
    try {
      const d = await api('/api/gameplay/globals');
      GL.data = d; GL.vals = {}; GL.orig = {};
      for (const v of d.vars || []) { GL.vals[v.name] = String(v.value); GL.orig[v.name] = String(v.value); }
      if (tab === 'globals') render(); else renderTabs();
    } catch (e) {
      if (tab === 'globals') $('#gpBody').innerHTML = `<div class="note err">${ic('alert')}<span>${esc(e.message)}</span></div>`;
    } finally { GL.loading = false; }
  }

  const loadActive = () => tab === 'globals' ? loadGlobals() : loadCfg();

  function renderTabs() {
    const cfgD = G.data ? changedPaths().length : 0;
    const glD = GL.data ? changedGlobals().length : 0;
    $$('#gpTabs button').forEach(b => {
      const tname = b.dataset.t;
      b.classList.toggle('on', tname === tab);
      const base = tname === 'globals' ? 'globals.xml' : 'cfggameplay.json';
      const dirty = tname === 'globals' ? glD : cfgD;
      b.innerHTML = base + (dirty ? '<span class="dot"></span>' : '');
    });
    const raw = $('#gpRawLbl');
    if (raw) raw.textContent = tab === 'globals' ? 'XML' : 'JSON';
  }

  /* ---------------- top: status of the file and the cfg switch ---------------- */
  function renderTopCfg() {
    const d = G.data;
    $('#gpSub').textContent = t('gp.sub', { m: (d.mission || '').replace('dayzOffline.', ''), v: (d.values && d.values.version) ? d.values.version.value : '—' });
    let h = '';
    if (d.vanillaMission) h += `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${t('lt.vanillaWarn', { m: esc(d.mission) })}</span><span class="sp" style="flex:1"></span><button class="btn sm filled" id="gpOwn">${t('lt.ownMission')}</button></div>`;
    if (d.exists) h += d.enabled
      ? `<div class="note info" style="margin-bottom:12px">${ic('ok')}<span>${t('gp.on', { k: d.overridden.join(', ') })}</span><span class="sp" style="flex:1"></span><button class="btn sm text" id="gpOff">${t('gp.disable')}</button></div>`
      : `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${t('gp.off')}</span><span class="sp" style="flex:1"></span><button class="btn sm filled" id="gpOn">${t('gp.enable')}</button></div>`;
    if (d.missing && d.missing.length) h += `<div class="note err" style="margin-bottom:12px">${ic('alert')}<span>${t('gp.missing', { f: d.missing.map(esc).join(', ') })}</span></div>`;
    if (d.errors && d.errors.length) h += `<div class="note err" style="margin-bottom:12px">${ic('alert')}<span>${t('gp.bad')} ${esc(d.errors.join('; '))}</span></div>`;
    $('#gpTop').innerHTML = h;
    const own = $('#gpOwn'); if (own) own.onclick = () => window.lootOpen && window.lootOpen('own');
    const sw = async on => {
      if (!on && !await confirmBox(t('gp.disableQ'), t('gp.disableD'), t('gp.disable'), true)) return;
      try {
        const r = await api('/api/gameplay/enable', { on });
        if (window.invalidateSettings) window.invalidateSettings();
        toast(t(on ? 'gp.enabled' : 'gp.disabled') + (r.running ? ' ' + t('lt.runNote') : ''), 'ok');
        loadCfg();
      } catch (e) { toast(e.message, 'err'); }
    };
    const on = $('#gpOn'); if (on) on.onclick = () => sw(true);
    const off = $('#gpOff'); if (off) off.onclick = () => sw(false);
  }

  function renderTopGlobals() {
    const d = GL.data;
    $('#gpSub').textContent = t('gl.sub', { m: (d.mission || '').replace('dayzOffline.', ''), n: (d.vars || []).length });
    let h = '';
    if (d.vanillaMission) h += `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${t('lt.vanillaWarn', { m: esc(d.mission) })}</span><span class="sp" style="flex:1"></span><button class="btn sm filled" id="gpOwn">${t('lt.ownMission')}</button></div>`;
    if (d.errors && d.errors.length) h += `<div class="note err" style="margin-bottom:12px">${ic('alert')}<span>${t('gl.bad')} ${esc(d.errors.join('; '))}</span></div>`;
    $('#gpTop').innerHTML = h;
    const own = $('#gpOwn'); if (own) own.onclick = () => window.lootOpen && window.lootOpen('own');
  }

  /* ---------------- cfggameplay.json fields ---------------- */
  function input(path) {
    const v = G.vals[path], kind = G.data.values[path].kind, ch = !same(v, G.orig[path]) ? ' chg' : '';
    const tip = tk('gp.t.', path.split('.').pop());
    const lab = `<label>${esc(label(path))}${tip ? `<span class="tip" data-tip="${esc(tip)}">?</span>` : ''}</label>`;
    if (kind === 'bool') return `<div class="field check gp-f${ch}" data-p="${esc(path)}"><input type="checkbox" data-gp="${esc(path)}" ${v ? 'checked' : ''}><label>${esc(label(path))}</label>${tip ? `<span class="tip" data-tip="${esc(tip)}">?</span>` : ''}</div>`;
    if (OPTIONS[path]) return `<div class="field gp-f${ch}" data-p="${esc(path)}">${lab}<select data-gp="${esc(path)}" data-num="1">${OPTIONS[path].map(([o, l]) => `<option value="${o}" ${o === v ? 'selected' : ''}>${o} - ${t(l)}</option>`).join('')}${OPTIONS[path].some(o => o[0] === v) ? '' : `<option selected value="${esc(v)}">${esc(v)}</option>`}</select></div>`;
    if (kind === 'number') return `<div class="field gp-f${ch}" data-p="${esc(path)}">${lab}<input type="number" step="any" data-gp="${esc(path)}" data-num="1" value="${v}"></div>`;
    if (kind === 'string') {
      const color = /ColorStr$/.test(path);
      const css = color && /^0x[0-9a-f]{8}$/i.test(v) ? '#' + v.slice(4) : null;
      return `<div class="field gp-f${ch}" data-p="${esc(path)}">${lab}<div class="row" style="gap:6px;flex-wrap:nowrap">${css ? `<span class="gp-sw" style="background:${css}"></span>` : ''}<input type="text" data-gp="${esc(path)}" value="${esc(v)}" spellcheck="false" style="font-family:var(--mono)"></div>${color ? `<span class="hint">${t('gp.colorHint')}</span>` : ''}</div>`;
    }
    if (kind === 'array') {
      const arr = Array.isArray(v) ? v : [];
      if (FILELISTS.has(path) || arr.every(x => typeof x === 'string')) {
        const miss = new Set(G.data.missing || []);
        return `<div class="field full gp-f${ch}" data-p="${esc(path)}">${lab}<div class="lt-chips">${arr.map((x, i) => `<span class="lt-chip on gp-chip ${miss.has(x) ? 'bad' : ''}" title="${miss.has(x) ? esc(t('gp.notFound')) : ''}">${esc(x)}<button data-arrdel="${esc(path)}" data-ix="${i}" title="${esc(t('b.delete'))}">×</button></span>`).join('')}${arr.length ? '' : `<span class="dim" style="font-size:12px">${t('gp.empty')}</span>`}</div>
          <div class="row" style="gap:6px;flex-wrap:nowrap"><input type="text" data-arradd="${esc(path)}" spellcheck="false" placeholder="${esc(FILELISTS.has(path) ? t('gp.addFile') : t('gp.addItem'))}" style="font-family:var(--mono);flex:1;min-width:0"><button class="btn sm" data-arraddbtn="${esc(path)}">${ic('plus')}</button></div></div>`;
      }
      if (arr.every(x => typeof x === 'number')) return `<div class="field full gp-f${ch}" data-p="${esc(path)}">${lab}<div class="gp-nums">${arr.map((x, i) => `<input type="number" step="any" data-gpa="${esc(path)}" data-ix="${i}" value="${x}">`).join('')}</div></div>`;
      return `<div class="field full gp-f" data-p="${esc(path)}">${lab}<code class="mono dim" style="font-size:12px">${esc(JSON.stringify(arr))}</code><span class="hint">${t('gp.readonly')}</span></div>`;
    }
    return `<div class="field gp-f" data-p="${esc(path)}">${lab}<code class="mono dim">${esc(JSON.stringify(v))}</code></div>`;
  }

  function temps() {
    const mn = G.vals['WorldsData.environmentMinTemps'], mx = G.vals['WorldsData.environmentMaxTemps'];
    if (!Array.isArray(mn) || !Array.isArray(mx) || mn.length !== MONTHS || mx.length !== MONTHS) return '';
    const months = t('gp.months').split(',');
    const chMin = !same(mn, G.orig['WorldsData.environmentMinTemps']), chMax = !same(mx, G.orig['WorldsData.environmentMaxTemps']);
    return `<div class="field full gp-f ${chMin || chMax ? 'chg' : ''}" data-p="WorldsData.environmentMinTemps WorldsData.environmentMaxTemps"><label>${t('gp.temps')}<span class="tip" data-tip="${esc(t('gp.t.temps'))}">?</span></label>
      <div class="gp-temps"><span></span>${months.map(m => `<b>${esc(m)}</b>`).join('')}
        <span>${t('gp.tmin')}</span>${mn.map((x, i) => `<input type="number" step="any" data-gpa="WorldsData.environmentMinTemps" data-ix="${i}" value="${x}" class="${x > mx[i] ? 'bad' : ''}">`).join('')}
        <span>${t('gp.tmax')}</span>${mx.map((x, i) => `<input type="number" step="any" data-gpa="WorldsData.environmentMaxTemps" data-ix="${i}" value="${x}" class="${x < mn[i] ? 'bad' : ''}">`).join('')}</div></div>`;
  }
  function wetness() {
    const p = 'WorldsData.wetnessWeightModifiers', w = G.vals[p];
    if (!Array.isArray(w)) return '';
    const names = t('gp.wetLevels').split(',');
    return `<div class="field full gp-f ${!same(w, G.orig[p]) ? 'chg' : ''}" data-p="${p}"><label>${label(p)}<span class="tip" data-tip="${esc(t('gp.t.wetnessWeightModifiers'))}">?</span></label>
      <div class="gp-wet">${w.map((x, i) => `<div><span>${esc(names[i] || '#' + (i + 1))}</span><input type="number" step="any" data-gpa="${p}" data-ix="${i}" value="${x}"></div>`).join('')}</div></div>`;
  }

  function renderCfg() {
    const d = G.data;
    if (!d) { $('#gpBody').innerHTML = ''; $('#gpTop').innerHTML = ''; $('#gpSub').textContent = ''; renderBar(); return; }
    renderTopCfg();
    if (!d.exists) { $('#gpBody').innerHTML = `<div class="empty">${t('gp.noFile', { m: esc(d.mission) })}</div>`; renderBar(); return; }
    if (d.errors && d.errors.length) { $('#gpBody').innerHTML = ''; renderBar(); return; }
    // group leaves: section -> sub-object -> paths, in file order
    const groups = new Map();
    for (const p of d.order) {
      if (p === 'version') continue;
      const parts = p.split('.');
      const sec = parts[0], sub = parts.length > 2 ? parts.slice(1, -1).join('.') : '';
      if (!groups.has(sec)) groups.set(sec, new Map());
      const g = groups.get(sec); if (!g.has(sub)) g.set(sub, []); g.get(sub).push(p);
    }
    const order = [...SECTIONS.filter(s => groups.has(s)), ...[...groups.keys()].filter(s => !SECTIONS.includes(s))];
    const q = G.q.trim().toLowerCase();
    const hit = p => !q || p.toLowerCase().includes(q) || label(p).toLowerCase().includes(q) || (tk('gp.t.', p.split('.').pop()) || '').toLowerCase().includes(q);
    let h = '';
    for (const sec of order) {
      let body = '';
      for (const [sub, paths] of groups.get(sec)) {
        let f = '';
        for (const p of paths) {
          if (!hit(p)) continue;
          if (p === 'WorldsData.environmentMinTemps') { f += temps(); continue; }
          if (p === 'WorldsData.environmentMaxTemps') { if (!hit('WorldsData.environmentMinTemps')) f += temps(); continue; }
          if (p === 'WorldsData.wetnessWeightModifiers') { f += wetness(); continue; }
          f += input(p);
        }
        if (!f) continue;
        body += (sub ? `<h3 class="gp-sub">${esc(sub.split('.').map(groupLabel).join(' · '))}${tk('gp.gt.', sub) ? `<span class="tip" data-tip="${esc(tk('gp.gt.', sub))}">?</span>` : ''}</h3>` : '') + `<div class="form">${f}</div>`;
      }
      if (body) h += `<div class="card gp-card"><h2>${esc(groupLabel(sec))}</h2>${body}</div>`;
    }
    $('#gpBody').innerHTML = h || `<div class="empty">${t('lt.none')}</div>`;
    bindCfg();
    renderBar();
  }

  /* ---------------- globals.xml fields ---------------- */
  function glInput(v) {
    const cur = GL.vals[v.name], ch = String(cur) !== String(GL.orig[v.name]) ? ' chg' : '';
    const tip = tk('gl.t.', v.name);
    const lblText = glLabel(v.name);
    const id = 'gl_' + v.name;
    if (GL_BOOL.has(v.name) && v.type === 0 && (cur === '0' || cur === '1')) {
      return `<div class="field check gp-f${ch}" data-glp="${esc(v.name)}"><input type="checkbox" id="${esc(id)}" data-gl="${esc(v.name)}" data-glt="bool" ${cur === '1' ? 'checked' : ''}><label for="${esc(id)}">${esc(lblText)}</label>${tip ? `<span class="tip" data-tip="${esc(tip)}">?</span>` : ''}</div>`;
    }
    const lab = `<label for="${esc(id)}">${esc(lblText)}${tip ? `<span class="tip" data-tip="${esc(tip)}">?</span>` : ''}</label>`;
    const hint = lblText !== v.name ? `<span class="hint mono">${esc(v.name)}</span>` : '';
    if (v.type === 0) return `<div class="field gp-f${ch}" data-glp="${esc(v.name)}">${lab}<input type="number" step="1" id="${esc(id)}" data-gl="${esc(v.name)}" data-glt="int" value="${esc(cur)}">${hint}</div>`;
    if (v.type === 1) return `<div class="field gp-f${ch}" data-glp="${esc(v.name)}">${lab}<input type="number" step="any" id="${esc(id)}" data-gl="${esc(v.name)}" data-glt="float" value="${esc(cur)}">${hint}</div>`;
    return `<div class="field gp-f${ch}" data-glp="${esc(v.name)}">${lab}<input type="text" id="${esc(id)}" data-gl="${esc(v.name)}" data-glt="str" value="${esc(cur)}" spellcheck="false" style="font-family:var(--mono)">${hint}</div>`;
  }

  function renderGlobals() {
    const d = GL.data;
    if (!d) { $('#gpBody').innerHTML = ''; $('#gpTop').innerHTML = ''; $('#gpSub').textContent = ''; renderBar(); return; }
    renderTopGlobals();
    if (!d.exists) { $('#gpBody').innerHTML = `<div class="empty">${t('gl.noFile', { m: esc(d.mission) })}</div>`; renderBar(); return; }
    if (d.errors && d.errors.length) { $('#gpBody').innerHTML = ''; renderBar(); return; }
    const vars = d.vars || [];
    const byName = new Map(vars.map(v => [v.name, v]));
    const used = new Set();
    const q = G.q.trim().toLowerCase();
    const hit = v => !q || v.name.toLowerCase().includes(q) || glLabel(v.name).toLowerCase().includes(q) || (tk('gl.t.', v.name) || '').toLowerCase().includes(q);
    let h = '';
    for (const [gk, names] of GL_GROUPS) {
      let f = '';
      for (const name of names) {
        const v = byName.get(name); if (!v) continue;
        used.add(name);
        if (hit(v)) f += glInput(v);
      }
      if (f) h += `<div class="card gp-card"><h2>${esc(glGroupLabel(gk))}</h2><div class="form">${f}</div></div>`;
    }
    const rest = vars.filter(v => !used.has(v.name) && hit(v));
    if (rest.length) h += `<div class="card gp-card"><h2>${esc(glGroupLabel('other'))}</h2><div class="form">${rest.map(glInput).join('')}</div></div>`;
    $('#gpBody').innerHTML = h || `<div class="empty">${t('lt.none')}</div>`;
    bindGlobals();
    renderBar();
  }

  function render() {
    renderTabs();
    if (tab === 'globals') renderGlobals();
    else renderCfg();
  }

  function setVal(path, v) {
    G.vals[path] = v;
    const el = $(`#gpBody .gp-f[data-p~="${CSS.escape(path)}"]`);
    if (el) el.classList.toggle('chg', !same(v, G.orig[path]) || (el.dataset.p.split(' ').some(p => !same(G.vals[p], G.orig[p]))));
    renderBar();
  }
  function setGlVal(name, v) {
    GL.vals[name] = String(v);
    const el = $(`#gpBody .gp-f[data-glp="${CSS.escape(name)}"]`);
    if (el) el.classList.toggle('chg', String(GL.vals[name]) !== String(GL.orig[name]));
    renderBar();
  }

  function bindCfg() {
    $$('#gpBody [data-gp]').forEach(el => el.onchange = () => {
      const p = el.dataset.gp, kind = G.data.values[p].kind;
      let v;
      if (kind === 'bool') v = el.checked;
      else if (el.dataset.num) { v = parseFloat(String(el.value).replace(',', '.')); if (!isFinite(v)) { toast(t('err.badValue'), 'err'); el.value = G.vals[p]; return; } }
      else v = el.value;
      setVal(p, v);
      if (/ColorStr$/.test(p)) render();
    });
    $$('#gpBody [data-gpa]').forEach(el => el.onchange = () => {
      const p = el.dataset.gpa, i = +el.dataset.ix, v = parseFloat(String(el.value).replace(',', '.'));
      if (!isFinite(v)) { toast(t('err.badValue'), 'err'); el.value = G.vals[p][i]; return; }
      const arr = [...G.vals[p]]; arr[i] = v; setVal(p, arr);
      if (p.includes('Temps')) render();
    });
    $$('#gpBody [data-arrdel]').forEach(b => b.onclick = () => { const p = b.dataset.arrdel; const arr = [...G.vals[p]]; arr.splice(+b.dataset.ix, 1); setVal(p, arr); render(); });
    const add = p => {
      const inp = $(`#gpBody [data-arradd="${CSS.escape(p)}"]`); const v = inp.value.trim().replace(/\\/g, '/');
      if (!v) return;
      if (FILELISTS.has(p) && (v.includes('..') || /^([a-z]:|\/)/i.test(v))) { toast(t('gp.badPath'), 'err'); return; }
      if (G.vals[p].includes(v)) { inp.value = ''; return; }
      setVal(p, [...G.vals[p], v]); render();
    };
    $$('#gpBody [data-arraddbtn]').forEach(b => b.onclick = () => add(b.dataset.arraddbtn));
    $$('#gpBody [data-arradd]').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') add(i.dataset.arradd); });
  }

  function bindGlobals() {
    $$('#gpBody [data-gl]').forEach(el => el.onchange = () => {
      const name = el.dataset.gl, kind = el.dataset.glt;
      if (kind === 'bool') { setGlVal(name, el.checked ? '1' : '0'); return; }
      if (kind === 'int') {
        const s = String(el.value).trim();
        if (!/^-?\d+$/.test(s)) { toast(t('err.badValue'), 'err'); el.value = GL.vals[name]; return; }
        setGlVal(name, String(parseInt(s, 10)));
        return;
      }
      if (kind === 'float') {
        const s = String(el.value).trim().replace(',', '.');
        const n = parseFloat(s);
        if (!s || !isFinite(n)) { toast(t('err.badValue'), 'err'); el.value = GL.vals[name]; return; }
        setGlVal(name, s);
        return;
      }
      setGlVal(name, el.value);
    });
  }

  function switchTab(next) {
    if (next !== 'cfg' && next !== 'globals') return;
    tab = next;
    try { localStorage.setItem('warden.gpTab', tab); } catch (e) { }
    render();
    if (tab === 'globals' && !GL.data) loadGlobals();
    if (tab === 'cfg' && !G.data) loadCfg();
  }
  window.openGameplayTab = switchTab;

  $$('#gpTabs button').forEach(b => b.onclick = () => switchTab(b.dataset.t));
  $('#gpQ').oninput = () => { G.q = $('#gpQ').value; if ((tab === 'cfg' ? G.data : GL.data)) render(); };

  /* ---------------- save bar ---------------- */
  function activeDirty() {
    return tab === 'globals' ? (GL.data ? changedGlobals().length : 0) : (G.data ? changedPaths().length : 0);
  }
  function renderBar() {
    renderTabs();
    const d = tab === 'globals' ? GL.data : G.data;
    const n = activeDirty();
    $('#gpDirty').textContent = n ? t('st.dirty', { n }) : t('st.clean');
    $('#gpDirty').style.color = n ? 'var(--primary)' : '';
    $('#gpSave').disabled = $('#gpDiscard').disabled = !n;
    $('#gpRunNote').textContent = n && d && d.running ? t('lt.runNote') : '';
    const bd = $('#bdGameplay'); if (bd && G.data) bd.style.display = (G.data.missing || []).length ? '' : 'none'; if (bd) bd.title = t('nav.gpWarn');
  }
  $('#gpDiscard').onclick = async () => {
    const n = activeDirty(); if (!n) return;
    if (!await confirmBox(t('lt.discardQ'), t('lt.discardD', { n }), t('lt.discard'), true)) return;
    loadActive();
  };
  $('#gpSave').onclick = async () => {
    if (tab === 'globals') {
      const ch = changedGlobals(); if (!ch.length) return;
      $('#gpSave').disabled = true;
      try {
        const r = await api('/api/gameplay/globals/save', { version: GL.data.version, changes: Object.fromEntries(ch.map(k => [k, GL.vals[k]])) });
        toast(t('lt.saved', { n: r.saved }) + (r.running ? ' ' + t('lt.runNote') : ''), 'ok');
        loadGlobals();
      } catch (e) {
        toast(e.message, 'err'); renderBar();
        if (/changed outside|змінено поза/i.test(e.message) && await confirmBox(t('lt.conflictQ'), t('lt.conflictD'), t('lt.reload'), true)) loadGlobals();
      }
      return;
    }
    const ch = changedPaths(); if (!ch.length) return;
    const bad = [];
    const mn = G.vals['WorldsData.environmentMinTemps'], mx = G.vals['WorldsData.environmentMaxTemps'];
    if (Array.isArray(mn) && Array.isArray(mx)) mn.forEach((x, i) => { if (x > mx[i]) bad.push(t('gp.months').split(',')[i]); });
    if (bad.length && !await confirmBox(t('gp.tempsQ'), t('gp.tempsD', { m: bad.join(', ') }), t('b.save'), true)) return;
    $('#gpSave').disabled = true;
    try {
      const r = await api('/api/gameplay/save', { version: G.data.version, changes: Object.fromEntries(ch.map(p => [p, G.vals[p]])) });
      toast(t('lt.saved', { n: r.saved }) + (r.running ? ' ' + t('lt.runNote') : '') + (G.data.enabled ? '' : ' ' + t('gp.savedOff')), 'ok');
      loadCfg();
    } catch (e) {
      toast(e.message, 'err'); renderBar();
      if (/changed outside|змінено поза/i.test(e.message) && await confirmBox(t('lt.conflictQ'), t('lt.conflictD'), t('lt.reload'), true)) loadCfg();
    }
  };
  $('#gpReload').onclick = async () => {
    const n = activeDirty();
    if (n && !await confirmBox(t('lt.discardQ'), t('lt.discardD', { n }), t('lt.reload'), true)) return;
    loadActive();
  };
  $('#gpJson').onclick = () => {
    const d = tab === 'globals' ? GL.data : G.data;
    if (!d || !d.text) return;
    modal({ title: tab === 'globals' ? 'db/globals.xml' : 'cfggameplay.json', body: `<pre class="gp-json">${esc(d.text)}</pre>`, no: t('b.close'), wide: true });
  };
  $('#gpHistory').onclick = async () => {
    const isGl = tab === 'globals';
    let h; try { h = await api(isGl ? '/api/gameplay/globals/history' : '/api/gameplay/history'); } catch (e) { toast(e.message, 'err'); return; }
    const body = h.length ? `<p class="dim" style="font-size:12.5px;margin:0 0 10px">${t('lt.histHint')}</p><table><thead><tr><th>${t('lt.file')}</th><th>${t('lt.when')}</th><th class="r">${t('lt.size')}</th><th></th></tr></thead><tbody>${h.map(x => `<tr><td class="mono">${esc(x.file)}</td><td class="mono">${fmtDate(x.time)}</td><td class="r mono">${fmtBytes(x.size)}</td><td class="r"><button class="btn sm tonal" data-hr="${esc(x.name)}">${ic('restore')}<span>${t('b.restore')}</span></button></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${t('lt.histNone')}</div>`;
    modal({
      title: t('lt.history'), body, no: t('b.close'), wide: true, onOpen: () => $$('[data-hr]').forEach(b => b.onclick = async () => {
        if (activeDirty()) { toast(t('lt.saveFirst'), 'err'); return; }
        if (!await confirmBox(t('lt.restoreQ'), `<span class="mono">${esc(b.dataset.hr)}</span><br>${t('lt.restoreD')}`, t('b.restore'), true)) return;
        try { toast(msgOf(await api(isGl ? '/api/gameplay/globals/restore' : '/api/gameplay/restore', { name: b.dataset.hr })), 'ok'); loadActive(); } catch (e) { toast(e.message, 'err'); }
      }),
    });
  };

  /* ---------------- integration ---------------- */
  const prevShow = window.onShowView;
  window.onShowView = v => {
    if (prevShow) prevShow(v);
    if (v === 'gameplay') {
      renderTabs();
      if (tab === 'globals' && !GL.data) loadGlobals();
      else if (tab === 'cfg' && !G.data) loadCfg();
      else render();
    }
  };
  window.addEventListener('beforeunload', e => { if (anyDirty()) { e.preventDefault(); e.returnValue = ''; } });
  const prevLang = window.navLangChanged;
  window.navLangChanged = () => { if (prevLang) prevLang(); if ((tab === 'cfg' ? G.data : GL.data)) render(); else renderTabs(); };
  try {
    renderTabs();
    if (localStorage.getItem('warden.view') === 'gameplay') loadActive();
  } catch (e) { }
})();
