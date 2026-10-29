// Warden - events editor (db/events.xml and mod events files from cfgeconomycore.xml)
'use strict';
(() => {
  const NUMS = ['nominal', 'min', 'max', 'lifetime', 'restock', 'safeRadius', 'distanceRadius', 'cleanupRadius'];
  const FLAGS = ['deletable', 'init_random', 'remove_damaged'];
  const POS = ['fixed', 'player', 'uniform'];
  const LIMITS = ['child', 'parent', 'mixed', 'custom'];
  const GROUPS = ['Static', 'Vehicle', 'Infected', 'Animal', 'Ambient', 'Trajectory', 'Item', 'Loot'];
  const E = { data: null, items: [], byKey: new Map(), orig: new Map(), q: '', grp: '*', state: 'all', pos: new Set(), sort: { k: 'name', d: 1 }, active: null, checked: new Set(), loading: false };
  const key = it => it.file + '|' + it.ev.name;
  const clone = o => JSON.parse(JSON.stringify(o));
  const strip = it => ({ file: it.file, ev: it.ev });
  const same = (a, b) => JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  const groupOf = n => GROUPS.find(g => n.startsWith(g)) || 'Other';

  /* ---------------- loading ---------------- */
  async function load(keepUi) {
    if (E.loading) return; E.loading = true;
    try {
      const d = await api('/api/events');
      E.data = d; E.items = d.events.map(x => ({ file: x.file, ev: x.ev })); E.byKey = new Map(E.items.map(it => [key(it), it])); E.orig.clear();
      if (!keepUi) { E.active = null; E.checked.clear(); }
      else { if (E.active && !E.byKey.has(E.active)) E.active = null; for (const k of [...E.checked]) if (!E.byKey.has(k)) E.checked.delete(k); }
      $('#evErr').style.display = 'none'; $('#evMain').style.display = '';
      renderAll();
    } catch (e) {
      $('#evErrText').textContent = e.message; $('#evErr').style.display = ''; $('#evMain').style.display = 'none';
    } finally { E.loading = false; }
  }

  /* ---------------- helpers ---------------- */
  function human(sec) {
    if (sec == null) return '—';
    if (sec === 0) return '0';
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    const U = LANG === 'uk' ? { d: 'д', h: 'год', m: 'хв', s: 'с' } : { d: 'd', h: 'h', m: 'min', s: 's' };
    if (d) return d + U.d + (h ? ' ' + h + U.h : '');
    if (h) return h + U.h + (m ? ' ' + m + U.m : '');
    if (m) return m + U.m + (sec % 60 ? ' ' + sec % 60 + U.s : '');
    return sec + U.s;
  }
  const territory = n => n.startsWith('Animal') || n.startsWith('Ambient');
  const names = () => new Set(E.items.map(it => it.ev.name));
  function warnings(it) {
    const e = it.ev, w = [];
    if (e.min != null && e.max != null && e.max > 0 && e.min > e.max) w.push(t('ev.w.minmax'));
    // animals live in env/*_territories.xml, static events may spawn cfgeventgroups.xml groups instead of children
    if (e.active && e.nominal > 0 && e.position === 'fixed' && !territory(e.name) && !(E.data.spawns[e.name] > 0)) w.push(t('ev.w.nospawn'));
    if (e.active && e.nominal > 0 && e.children && !e.children.length && !e.name.startsWith('Static')) w.push(t('ev.w.nochildren'));
    for (const c of e.children || []) {
      if (c.max > 0 && c.min > c.max) w.push(t('ev.w.child', { c: c.type }));
      if (c.lootMax > 0 && c.lootMin > c.lootMax) w.push(t('ev.w.loot', { c: c.type }));
    }
    if (e.secondary && !names().has(e.secondary)) w.push(t('ev.w.secondary', { s: e.secondary }));
    return w;
  }

  /* ---------------- edits ---------------- */
  function edit(it, fn) {
    const k = key(it);
    if (!E.orig.has(k) && !it._add) E.orig.set(k, clone(strip(it)));
    fn(it.ev, it);
    if (!it._add && !it._del && E.orig.has(k) && same(it, E.orig.get(k))) E.orig.delete(k);
  }
  const changed = it => it._add || it._del || E.orig.has(key(it));
  const dirtyList = () => E.items.filter(changed);
  function revert(it) {
    const k = key(it);
    if (it._add) { E.items = E.items.filter(x => x !== it); E.byKey.delete(k); if (E.active === k) E.active = null; E.checked.delete(k); return; }
    const o = E.orig.get(k);
    if (o) it.ev = clone(o.ev);
    delete it._del; E.orig.delete(k);
  }

  /* ---------------- filtering ---------------- */
  function filtered() {
    const q = E.q.trim().toLowerCase();
    const list = E.items.filter(it => {
      const e = it.ev;
      if (E.file !== undefined && E.file !== '*' && it.file !== E.file) return false;
      if (E.grp !== '*' && groupOf(e.name) !== E.grp) return false;
      if (q && !e.name.toLowerCase().includes(q) && !(e.children || []).some(c => c.type.toLowerCase().includes(q))) return false;
      if (E.state === 'on' && !e.active) return false;
      if (E.state === 'off' && e.active) return false;
      if (E.state === 'warn' && !warnings(it).length) return false;
      if (E.state === 'chg' && !changed(it)) return false;
      if (E.pos.size && !E.pos.has(e.position)) return false;
      return true;
    });
    const { k, d } = E.sort;
    list.sort((a, b) => {
      if (k === 'name') return d * a.ev.name.localeCompare(b.ev.name);
      const v = it => k === 'children' ? (it.ev.children || []).length : k === 'spawns' ? (E.data.spawns[it.ev.name] || 0) : (it.ev[k] ?? -Infinity);
      return d * (v(a) - v(b)) || a.ev.name.localeCompare(b.ev.name);
    });
    return list;
  }

  /* ---------------- render ---------------- */
  function renderAll() { renderTop(); renderSide(); renderTable(); renderPanel(); renderBar(); }

  function renderTop() {
    const d = E.data;
    $('#evSub').textContent = t('ev.sub', { m: (d.mission || '').replace('dayzOffline.', ''), n: E.items.length, f: d.files.length });
    $('#evFile').innerHTML = `<option value="*">${t('lt.allFiles')}</option>` + d.files.map(f => `<option value="${esc(f.id)}" ${E.file === f.id ? 'selected' : ''}>${esc(f.rel)} (${f.count})</option>`).join('');
    $('#evMission').innerHTML = d.vanillaMission ? `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${t('lt.vanillaWarn', { m: esc(d.mission) })}</span><span class="sp" style="flex:1"></span><button class="btn sm filled" id="evOwn">${t('lt.ownMission')}</button></div>` : '';
    const own = $('#evOwn'); if (own) own.onclick = () => window.lootOpen && window.lootOpen('own');
    const errs = d.files.flatMap(f => f.errors.map(e => f.rel + ': ' + e));
    if (errs.length) { $('#evErrText').textContent = t('lt.parseErr', { n: errs.length }) + ' ' + errs.slice(0, 3).join('; '); $('#evErr').style.display = ''; }
    // child types seen in all events, for the type field suggestions
    $('#evTypes').innerHTML = [...new Set(E.items.flatMap(it => (it.ev.children || []).map(c => c.type)))].sort().map(x => `<option value="${esc(x)}">`).join('');
  }

  function renderSide() {
    const base = E.items.filter(it => !E.file || E.file === '*' || it.file === E.file);
    const cnt = new Map(); for (const it of base) { const g = groupOf(it.ev.name); cnt.set(g, (cnt.get(g) || 0) + 1); }
    let h = `<button class="lt-cat ${E.grp === '*' ? 'on' : ''}" data-g="*">${t('lt.c.all')}<span class="n">${base.length}</span></button>`;
    for (const g of [...GROUPS, 'Other']) if (cnt.get(g)) h += `<button class="lt-cat ${E.grp === g ? 'on' : ''}" data-g="${g}">${t('ev.g.' + g)}<span class="n">${cnt.get(g)}</span></button>`;
    $('#evGroups').innerHTML = h;
    $$('#evGroups .lt-cat').forEach(b => b.onclick = () => { E.grp = b.dataset.g; renderSide(); renderTable(); renderPanel(); });
    const st = [['all', 'lt.st.all'], ['on', 'ev.st.on'], ['off', 'ev.st.off'], ['warn', 'lt.st.warn'], ['chg', 'lt.st.chg']];
    $('#evState').innerHTML = st.map(([k, l]) => `<button class="lt-chip ${E.state === k ? 'on' : ''}" data-st="${k}">${t(l)}</button>`).join('');
    $$('#evState .lt-chip').forEach(b => b.onclick = () => { E.state = b.dataset.st; renderSide(); renderTable(); renderPanel(); });
    $('#evPos').innerHTML = POS.map(p => `<button class="lt-chip ${E.pos.has(p) ? 'on' : ''}" data-p="${p}" title="${esc(t('ev.pos.' + p))}">${p}</button>`).join('');
    $$('#evPos .lt-chip').forEach(b => b.onclick = () => { const p = b.dataset.p; E.pos.has(p) ? E.pos.delete(p) : E.pos.add(p); renderSide(); renderTable(); renderPanel(); });
  }
  $('#evQ').oninput = () => { E.q = $('#evQ').value; renderTable(); renderPanel(); };
  $('#evFile').onchange = () => { E.file = $('#evFile').value; renderSide(); renderTable(); renderPanel(); };

  const COLS = [['name', 'lt.f.name'], ['nominal', 'lt.f.nominal', 1], ['max', 'ev.f.minmax', 1], ['lifetime', 'lt.f.lifetime', 1, 'opt'], ['restock', 'lt.f.restock', 1, 'opt'], ['position', 'ev.f.position'], ['children', 'ev.f.children', 1], ['spawns', 'ev.f.spawns', 1]];
  let lastList = [];
  function renderTable() {
    const list = filtered(); lastList = list;
    const allOn = list.length > 0 && list.every(it => E.checked.has(key(it)));
    const ar = k => E.sort.k === k ? `<span class="ar">${E.sort.d > 0 ? '▲' : '▼'}</span>` : '';
    let h = `<table><thead><tr><th style="width:28px"><input type="checkbox" id="evAll" ${allOn ? 'checked' : ''}></th>`
      + COLS.map(([k, l, r, o]) => `<th class="${r ? 'r' : ''} ${o || ''}" data-sort="${k}">${t(l)} ${ar(k)}</th>`).join('') + '<th></th></tr></thead><tbody>';
    for (const it of list) {
      const e = it.ev, k = key(it), w = warnings(it), sp = E.data.spawns[e.name];
      const cls = [E.active === k ? 'act' : '', !e.active ? 'off' : '', changed(it) ? 'chg' : '', it._del ? 'del' : ''].join(' ');
      h += `<tr class="${cls}" data-k="${esc(k)}"><td><input type="checkbox" data-ck="${esc(k)}" ${E.checked.has(k) ? 'checked' : ''}></td>
        <td class="nm" title="${esc(e.name)}">${esc(e.name)}</td>
        <td class="r mono">${e.nominal ?? '—'}</td><td class="r mono">${e.min ?? '—'}–${e.max ?? '—'}</td>
        <td class="r mono opt">${human(e.lifetime)}</td><td class="r mono opt">${human(e.restock)}</td>
        <td><span class="lt-mini">${esc(e.position || '—')}</span></td>
        <td class="r mono" title="${esc((e.children || []).map(c => c.type).join(', '))}">${(e.children || []).length}</td>
        <td class="r mono">${e.position === 'fixed' && !territory(e.name) ? (sp || 0) : '<span class="dim">—</span>'}</td>
        <td>${w.length ? `<span class="lt-warn" title="${esc(w.join('\n'))}">${ic('alert')}</span>` : ''}</td></tr>`;
    }
    h += '</tbody></table>' + (list.length ? '' : `<div class="empty">${t('lt.none')}</div>`);
    const box = $('#evTbl'), top = box.scrollTop; box.innerHTML = h; box.scrollTop = top;
    $('#evCount').textContent = t('ev.count', { n: list.length, s: E.checked.size });
    $$('#evTbl th[data-sort]').forEach(th => th.onclick = () => { const k = th.dataset.sort; E.sort = { k, d: E.sort.k === k ? -E.sort.d : (k === 'name' ? 1 : -1) }; renderTable(); });
    $('#evAll').onchange = e => { for (const it of list) e.target.checked ? E.checked.add(key(it)) : E.checked.delete(key(it)); renderTable(); renderPanel(); };
    box.onclick = e => {
      const ck = e.target.closest('[data-ck]');
      if (ck) { ck.checked ? E.checked.add(ck.dataset.ck) : E.checked.delete(ck.dataset.ck); $('#evCount').textContent = t('ev.count', { n: list.length, s: E.checked.size }); renderPanel(); return; }
      const tr = e.target.closest('tr[data-k]'); if (!tr) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const k = tr.dataset.k; E.checked.has(k) ? E.checked.delete(k) : E.checked.add(k); renderTable(); renderPanel(); return; }
      E.active = tr.dataset.k; $$('#evTbl tr.act').forEach(x => x.classList.remove('act')); tr.classList.add('act');
      if (E.checked.size) { E.checked.clear(); renderTable(); }
      renderPanel();
    };
  }

  /* ---------------- right panel ---------------- */
  function renderPanel() {
    const p = $('#evPanel');
    if (E.checked.size) return renderBulk(p);
    const it = E.active && E.byKey.get(E.active);
    if (it) return renderItem(p, it);
    renderSummary(p);
  }

  function renderSummary(p) {
    const list = lastList;
    const on = list.filter(it => it.ev.active);
    const byG = new Map(); for (const it of on) { const g = groupOf(it.ev.name); byG.set(g, (byG.get(g) || 0) + (it.ev.nominal || 0)); }
    const max = Math.max(1, ...byG.values());
    p.innerHTML = `<h2>${t('lt.sumT')}</h2>
      <div class="ver" style="margin-bottom:14px"><b>${t('ev.sum.all')}</b><span>${list.length}</span><b>${t('ev.sum.on')}</b><span>${on.length}</span><b>${t('ev.sum.nominal')}</b><span>${on.reduce((s, it) => s + (it.ev.nominal || 0), 0)}</span></div>
      <div class="lt-sum">${[...byG.entries()].sort((a, b) => b[1] - a[1]).map(([g, n]) => `<span>${t('ev.g.' + g)}</span><div class="lt-bar" style="width:${Math.max(3, n / max * 100)}%"></div><b class="mono">${n}</b>`).join('')}</div>
      <div class="note info mt">${ic('info')}<span>${t('ev.howto')}</span></div>`;
  }

  const numField = (f, v) => `<div class="field"><label>${t('ev.f.' + f)}<span class="tip" data-tip="${esc(t('ev.tip.' + f))}">?</span>${f === 'lifetime' || f === 'restock' ? `<span class="dim" style="float:right;font-weight:500" data-h="${f}">${human(v)}</span>` : ''}</label><input type="number" data-num="${f}" value="${v ?? ''}" min="0" step="1"></div>`;

  function renderItem(p, it) {
    const e = it.ev, w = warnings(it), chg = changed(it), sp = E.data.spawns[e.name];
    const others = [...names()].filter(n => n !== e.name).sort();
    p.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0;color:var(--text);font-size:15px;font-family:var(--mono);overflow:hidden;text-overflow:ellipsis" title="${esc(e.name)}">${esc(e.name)}</h2>${chg ? `<span class="tag info">${t(it._add ? 'lt.added' : it._del ? 'lt.deleted' : 'lt.changed')}</span>` : ''}</div>
      <div class="dim" style="font-size:12px;margin:4px 0 10px">${esc(it.file)} · ${t('ev.g.' + groupOf(e.name))}${e.position === 'fixed' && !territory(e.name) ? ' · ' + t('ev.spawnsN', { n: sp || 0 }) : ''}</div>
      ${w.length ? `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${w.map(esc).join('<br>')}</span></div>` : ''}
      <div class="row" style="margin-bottom:12px"><label class="switch"><input type="checkbox" id="evAct" ${e.active ? 'checked' : ''}><span class="tr"></span><span class="th"></span></label><b>${t(e.active ? 'ev.on' : 'ev.off')}</b><span class="tip" data-tip="${esc(t('ev.tip.active'))}">?</span></div>
      <div class="form">${NUMS.map(f => numField(f, e[f])).join('')}</div>
      <div class="form" style="margin-top:10px">
        <div class="field"><label>${t('ev.f.position')}<span class="tip ml" data-tip="${esc(POS.map(x => x + ': ' + t('ev.pos.' + x)).join('\n'))}">?</span></label><select data-sel="position">${[...new Set([...POS, e.position].filter(Boolean))].map(x => `<option ${x === e.position ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
        <div class="field"><label>${t('ev.f.limit')}<span class="tip ml" data-tip="${esc(LIMITS.map(x => x + ': ' + t('ev.lim.' + x)).join('\n'))}">?</span></label><select data-sel="limit">${[...new Set([...LIMITS, e.limit].filter(Boolean))].map(x => `<option ${x === e.limit ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
        <div class="field full"><label>${t('ev.f.secondary')}<span class="tip" data-tip="${esc(t('ev.tip.secondary'))}">?</span></label><select data-sel="secondary"><option value="">—</option>${others.map(n => `<option ${n === e.secondary ? 'selected' : ''}>${esc(n)}</option>`).join('')}${e.secondary && !others.includes(e.secondary) ? `<option selected>${esc(e.secondary)}</option>` : ''}</select></div>
      </div>
      <div class="grp"><label>${t('lt.f.flags')}</label><div class="lt-flags">${FLAGS.map(f => `<label title="${esc(t('ev.fl.' + f))}"><input type="checkbox" data-flag="${f}" ${e.flags && e.flags[f] ? 'checked' : ''}>${f}</label>`).join('')}</div></div>
      <div class="grp"><label>${t('ev.f.children')}<span class="tip" data-tip="${esc(t('ev.tip.children'))}">?</span></label>
        ${(e.children || []).map((c, i) => `<div class="ev-chi"><div class="top"><input type="text" list="evTypes" data-ci="${i}" data-cf="type" value="${esc(c.type)}" spellcheck="false" title="${esc(t('ev.c.type'))}"><button class="x" data-cdel="${i}" title="${esc(t('b.delete'))}">${ic('trash')}</button></div><div class="nums">${[['min', 'min'], ['max', 'max'], ['lootMin', 'loot min'], ['lootMax', 'loot max']].map(([f, l]) => `<label${f.startsWith('loot') ? ` title="${esc(t('ev.tip.loot'))}"` : ''}><span>${l}</span><input type="number" min="0" data-ci="${i}" data-cf="${f}" value="${c[f]}"></label>`).join('')}</div></div>`).join('')}
        <button class="btn sm mt" id="evAddChild" style="margin-top:6px">${ic('plus')}<span>${t('ev.addChild')}</span></button></div>
      <div class="row mt" style="gap:6px">
        ${chg ? `<button class="btn sm" id="evRevert">${ic('restore')}<span>${t('lt.revert')}</span></button>` : ''}
        <button class="btn sm" id="evDup">${ic('plus')}<span>${t('lt.duplicate')}</span></button>
        <span style="flex:1"></span>
        ${it._del ? '' : `<button class="btn sm text" id="evDel" style="color:var(--err)">${ic('trash')}<span>${t('b.delete')}</span></button>`}
      </div>`;
    const after = () => { renderTable(); renderBar(); renderPanel(); };
    $('#evAct').onchange = ev => { edit(it, x => x.active = ev.target.checked ? 1 : 0); after(); };
    $$('#evPanel [data-num]').forEach(inp => inp.onchange = () => {
      const f = inp.dataset.num, v = inp.value.trim() === '' ? null : Math.round(+inp.value);
      if (v != null && (isNaN(v) || v < 0)) { toast(t('err.badValue'), 'err'); inp.value = e[f] ?? ''; return; }
      edit(it, x => x[f] = v); after();
    });
    $$('#evPanel [data-num="lifetime"], #evPanel [data-num="restock"]').forEach(inp => inp.oninput = () => { const h = $(`#evPanel [data-h="${inp.dataset.num}"]`); if (h) h.textContent = human(+inp.value); });
    $$('#evPanel [data-sel]').forEach(s => s.onchange = () => { edit(it, x => x[s.dataset.sel] = s.value || null); after(); });
    $$('#evPanel [data-flag]').forEach(c => c.onchange = () => { edit(it, x => { x.flags = x.flags || Object.fromEntries(FLAGS.map(f => [f, 0])); x.flags[c.dataset.flag] = c.checked ? 1 : 0; }); after(); });
    $$('#evPanel [data-ci]').forEach(inp => inp.onchange = () => {
      const i = +inp.dataset.ci, f = inp.dataset.cf;
      let v = inp.value.trim();
      if (f === 'type') { if (!/^[A-Za-z0-9_\-.]+$/.test(v)) { toast(t('lt.badName'), 'err'); inp.value = e.children[i].type; return; } }
      else { v = Math.round(+v); if (isNaN(v) || v < 0) { toast(t('err.badValue'), 'err'); inp.value = e.children[i][f]; return; } }
      edit(it, x => x.children[i][f] = v); renderTable(); renderBar();
      const w2 = warnings(it); if (w2.length) after();
    });
    $$('#evPanel [data-cdel]').forEach(b => b.onclick = () => { const i = +b.dataset.cdel; edit(it, x => x.children.splice(i, 1)); after(); });
    $('#evAddChild').onclick = () => { edit(it, x => { x.children = x.children || []; x.children.push({ type: 'NewType', min: 1, max: 1, lootMin: 0, lootMax: 0, attrs: [], other: {} }); }); after(); setTimeout(() => { const ins = $$('#evPanel [data-cf="type"]'); const last = ins[ins.length - 1]; if (last) { last.focus(); last.select(); } }, 30); };
    const rv = $('#evRevert'); if (rv) rv.onclick = () => { revert(it); after(); };
    $('#evDup').onclick = () => newEvent(it);
    const dl = $('#evDel'); if (dl) dl.onclick = () => { if (it._add) revert(it); else edit(it, (x, w) => w._del = true); after(); };
  }

  /* ---------------- bulk ---------------- */
  function renderBulk(p) {
    const sel = E.items.filter(it => E.checked.has(key(it)));
    p.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0;color:var(--text);font-size:15px">${t('lt.bulkT', { n: sel.length })}</h2><button class="btn sm text" id="ebClr">${t('lt.unselect')}</button></div>
      <p class="dim" style="font-size:12.5px;margin:6px 0 4px">${t('lt.bulkHint')}</p>
      <div class="lt-bulk">
        <div class="blk"><label>${t('ev.f.active')}</label><div class="row" style="gap:6px"><button class="btn sm" data-act1="1">${t('ev.enable')}</button><button class="btn sm" data-act1="0">${t('ev.disable')}</button></div></div>
        <div class="blk"><label>${t('lt.b.nums')}</label>
          <select id="ebN" class="full">${NUMS.map(f => `<option value="${f}">${t('ev.f.' + f)}</option>`).join('')}</select>
          <div class="row" style="gap:6px;flex-wrap:nowrap"><select id="ebM" style="width:76px"><option value="set">=</option><option value="mul">×</option><option value="add">+</option></select>
          <input type="number" id="ebV" style="flex:1;width:60px" step="any" value="1"><button class="btn sm filled" id="ebGo">${t('lt.apply')}</button></div>
          <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm" data-scale="0.5">×0.5</button><button class="btn sm" data-scale="1.5">×1.5</button><button class="btn sm" data-scale="2">×2</button><span class="dim" style="font-size:12px">nominal</span></div>
        </div>
        <div class="blk row" style="gap:6px"><button class="btn sm" id="ebRevert">${ic('restore')}<span>${t('lt.revertSel')}</span></button><span style="flex:1"></span><button class="btn sm text" id="ebDel" style="color:var(--err)">${ic('trash')}<span>${t('lt.delSel')}</span></button></div>
      </div>`;
    const done = n => { toast(t('lt.applied', { n }), 'ok'); renderTable(); renderBar(); renderPanel(); };
    const each = fn => { let n = 0; for (const it of sel) { if (it._del) continue; const b = JSON.stringify(it.ev); edit(it, fn); if (JSON.stringify(it.ev) !== b) n++; } done(n); };
    $('#ebClr').onclick = () => { E.checked.clear(); renderTable(); renderPanel(); };
    $$('[data-act1]').forEach(b => b.onclick = () => { const v = +b.dataset.act1; each(x => x.active = v); });
    $('#ebGo').onclick = () => {
      const f = $('#ebN').value, m = $('#ebM').value, v = +$('#ebV').value; if (isNaN(v)) return;
      each(x => { if (m !== 'set' && x[f] == null) return; x[f] = Math.max(0, Math.round(m === 'set' ? v : m === 'mul' ? x[f] * v : x[f] + v)); });
    };
    $$('[data-scale]').forEach(b => b.onclick = () => { const k = +b.dataset.scale; each(x => { if (x.nominal != null) x.nominal = Math.max(0, Math.round(x.nominal * k)); }); });
    $('#ebRevert').onclick = () => { for (const it of sel) if (changed(it)) revert(it); done(sel.length); };
    $('#ebDel').onclick = async () => {
      if (!await confirmBox(t('lt.delQ', { n: sel.length }), t('lt.delD'), t('b.delete'), true)) return;
      for (const it of sel) { if (it._add) revert(it); else edit(it, (x, w) => w._del = true); }
      done(sel.length);
    };
  }

  /* ---------------- new / duplicate ---------------- */
  async function newEvent(from) {
    const files = E.data.files;
    if (!files.length) { toast(t('lt.noFiles'), 'err'); return; }
    const ok = await modal({
      title: t(from ? 'lt.duplicate' : 'ev.new'), yes: t('lt.create'), body: `<div class="form" style="grid-template-columns:1fr">
        <div class="field"><label>${t('lt.f.name')}</label><input type="text" id="neName" spellcheck="false" style="font-family:var(--mono)" value="${from ? esc(from.ev.name) + 'Copy' : 'Static'}"><span class="hint">${t('ev.nameHint')}</span></div>
        <div class="field"><label>${t('lt.file')}</label><select id="neFile">${files.map(f => `<option value="${esc(f.id)}" ${(from ? from.file : E.file) === f.id ? 'selected' : ''}>${esc(f.rel)}</option>`).join('')}</select></div></div>`,
      onOpen: () => setTimeout(() => $('#neName').focus(), 50),
    });
    if (!ok) return;
    const name = $('#neName').value.trim(), file = $('#neFile').value;
    if (!/^[A-Za-z0-9_\-.]+$/.test(name)) { toast(t('lt.badName'), 'err'); return; }
    if (E.items.some(it => it.file === file && it.ev.name === name)) { toast(t('err.lootExists'), 'err'); return; }
    const ev = from ? Object.assign(clone(from.ev), { name, layout: from.ev.layout }) : {
      name, nominal: 0, min: 1, max: 1, lifetime: 1800, restock: 0, safeRadius: 500, distanceRadius: 500, cleanupRadius: 200,
      flags: { deletable: 1, init_random: 0, remove_damaged: 1 }, position: 'fixed', limit: 'child', active: 1, children: [], extra: [], layout: [],
    };
    const it = { file, ev, _add: true };
    E.items.push(it); E.byKey.set(key(it), it);
    E.active = key(it); E.checked.clear(); E.q = name; $('#evQ').value = name; E.grp = '*';
    renderSide(); renderTable(); renderPanel(); renderBar();
  }
  $('#evNew').onclick = () => newEvent(null);

  /* ---------------- save bar ---------------- */
  function renderBar() {
    const n = dirtyList().length;
    $('#evDirty').textContent = n ? t('st.dirty', { n }) : t('st.clean');
    $('#evDirty').style.color = n ? 'var(--primary)' : '';
    $('#evSave').disabled = $('#evDiscard').disabled = !n;
    $('#evRunNote').textContent = n && E.data && E.data.running ? t('lt.runNote') : '';
    const bd = $('#bdEvents'); if (bd && E.data) bd.style.display = E.items.some(it => !it._del && warnings(it).length) ? '' : 'none'; if (bd) bd.title = t('nav.evWarn');
  }
  $('#evDiscard').onclick = async () => {
    if (!await confirmBox(t('lt.discardQ'), t('lt.discardD', { n: dirtyList().length }), t('lt.discard'), true)) return;
    load(true);
  };
  $('#evSave').onclick = async () => {
    const list = dirtyList(); if (!list.length) return;
    const changes = list.map(it => ({ file: it.file, name: (E.orig.get(key(it)) || it).ev.name, event: it._del ? null : it.ev, delete: !!it._del, add: !!it._add }));
    const versions = Object.fromEntries(E.data.files.map(f => [f.id, f.version]));
    $('#evSave').disabled = true;
    try {
      const r = await api('/api/events/save', { versions, changes });
      toast(t('lt.saved', { n: r.saved }) + (r.running ? ' ' + t('lt.runNote') : ''), 'ok');
      await load(true);
    } catch (e) {
      toast(e.message, 'err'); renderBar();
      if (/changed outside|змінено поза/i.test(e.message) && await confirmBox(t('lt.conflictQ'), t('lt.conflictD'), t('lt.reload'), true)) load(false);
    }
  };
  $('#evReload').onclick = async () => {
    if (dirtyList().length && !await confirmBox(t('lt.discardQ'), t('lt.discardD', { n: dirtyList().length }), t('lt.reload'), true)) return;
    load(true);
  };

  /* ---------------- history ---------------- */
  $('#evHistory').onclick = async () => {
    let h; try { h = await api('/api/events/history'); } catch (e) { toast(e.message, 'err'); return; }
    const body = h.length ? `<p class="dim" style="font-size:12.5px;margin:0 0 10px">${t('lt.histHint')}</p><table><thead><tr><th>${t('lt.file')}</th><th>${t('lt.when')}</th><th class="r">${t('lt.size')}</th><th></th></tr></thead><tbody>${h.map(x => `<tr><td class="mono">${esc(x.file)}</td><td class="mono">${fmtDate(x.time)}</td><td class="r mono">${fmtBytes(x.size)}</td><td class="r"><button class="btn sm tonal" data-hr="${esc(x.name)}">${ic('restore')}<span>${t('b.restore')}</span></button></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${t('lt.histNone')}</div>`;
    modal({
      title: t('lt.history'), body, no: t('b.close'), wide: true, onOpen: () => $$('[data-hr]').forEach(b => b.onclick = async () => {
        if (dirtyList().length) { toast(t('lt.saveFirst'), 'err'); return; }
        if (!await confirmBox(t('lt.restoreQ'), `<span class="mono">${esc(b.dataset.hr)}</span><br>${t('lt.restoreD')}`, t('b.restore'), true)) return;
        try { toast(msgOf(await api('/api/events/restore', { name: b.dataset.hr })), 'ok'); load(true); } catch (e) { toast(e.message, 'err'); }
      }),
    });
  };

  /* ---------------- integration ---------------- */
  E.file = '*';
  window.vanillaMount('#evVan', ['events'], () => load(true), () => E.data && dirtyList().length);
  $('#nav button[data-view="events"]').addEventListener('click', () => { if (!E.data) load(); });
  window.addEventListener('beforeunload', e => { if (E.data && dirtyList().length) { e.preventDefault(); e.returnValue = ''; } });
  const prevLang = window.navLangChanged;
  window.navLangChanged = () => { if (prevLang) prevLang(); if (E.data) renderAll(); };
  try { if (localStorage.getItem('warden.view') === 'events') load(); } catch (e) { }
})();
