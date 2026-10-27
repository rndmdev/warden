// Warden - loot editor (types.xml and the mod types files listed in cfgeconomycore.xml)
'use strict';
(() => {
  const NUMS = ['nominal', 'min', 'lifetime', 'restock', 'quantmin', 'quantmax', 'cost'];
  const FLAGS = ['count_in_cargo', 'count_in_hoarder', 'count_in_map', 'count_in_player', 'crafted', 'deloot'];
  const L = {
    data: null, items: [], byKey: new Map(), orig: new Map(),   // orig: key -> snapshot before the first edit
    q: '', cat: '*', sub: null, file: '*', state: 'all', usage: new Set(), tier: new Set(), tag: new Set(),
    sort: { k: 'name', d: 1 }, limit: 400, active: null, checked: new Set(), loading: false,
  };
  const key = it => it.file + '|' + it.name;
  const clone = o => JSON.parse(JSON.stringify(o));
  const same = (a, b) => JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  const strip = it => { const { _add, _del, _warn, ...r } = it; return r; };

  /* ---------------- loading ---------------- */
  async function load(keepUi) {
    if (L.loading) return; L.loading = true;
    try {
      const d = await api('/api/loot');
      L.data = d; L.items = d.types; L.byKey = new Map(L.items.map(it => [key(it), it])); L.orig.clear();
      if (!keepUi) { L.active = null; L.checked.clear(); }
      else { if (L.active && !L.byKey.has(L.active)) L.active = null; for (const k of [...L.checked]) if (!L.byKey.has(k)) L.checked.delete(k); }
      $('#ltErr').style.display = 'none'; $('#ltMain').style.display = '';
      dupIndex(); renderAll();
    } catch (e) {
      $('#ltErrText').textContent = e.message; $('#ltErr').style.display = ''; $('#ltMain').style.display = 'none';
    } finally { L.loading = false; }
  }
  let dups = new Map();
  function dupIndex() { dups = new Map(); for (const it of L.items) { const a = dups.get(it.name) || []; a.push(it.file); dups.set(it.name, a); } }

  /* ---------------- helpers ---------------- */
  const catName = c => c ? (t('lt.c.' + c) !== 'lt.c.' + c ? t('lt.c.' + c) : c) : t('lt.c.none');
  function subOf(it) {
    if (it.category !== 'weapons') return null;
    const n = it.name.toLowerCase();
    if (/^ammo_|^ammobox_/.test(n)) return 'ammo';
    if (/^mag_|_mag$|magazine/.test(n)) return 'mags';
    if (/optic|scope|sight|reddot|acog|pso|kobra|m68|m4_t3nrds|fnp45_mrdsoptic|pistoloptic|huntingoptic|longrangeoptic/.test(n)) return 'optics';
    if (/suppressor|compensator|buttstock|bttstck|hndgrd|handguard|bayonet|light$|universallight|tlrlight|rail|bipod|_bttstck|_hndgrd|stock$/.test(n)) return 'attach';
    return 'guns';
  }
  function human(sec) {
    if (sec == null) return '—';
    if (sec === 0) return '0';
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    const U = LANG === 'uk' ? { d: 'д', h: 'год', m: 'хв', s: 'с' } : { d: 'd', h: 'h', m: 'min', s: 's' };
    if (d) return d + U.d + (h ? ' ' + h + U.h : '');
    if (h) return h + U.h + (m ? ' ' + m + U.m : '');
    if (m) return m + U.m;
    return sec + U.s;
  }
  const refName = v => v.startsWith('user:') ? v.slice(5) : v;
  function warnings(it) {
    const w = [], lim = L.data.limits;
    if (it.nominal != null && it.min != null && it.min > it.nominal) w.push(t('lt.w.min'));
    if (it.quantmin != null && it.quantmax != null && it.quantmin !== -1 && it.quantmax !== -1 && it.quantmin > it.quantmax) w.push(t('lt.w.quant'));
    if ((it.quantmin === -1) !== (it.quantmax === -1) && it.quantmin != null && it.quantmax != null) w.push(t('lt.w.quant1'));
    if (it.category && lim.categories.length && !lim.categories.includes(it.category)) w.push(t('lt.w.unknown', { v: it.category }));
    for (const u of it.usage) if (u.startsWith('user:') ? !(refName(u) in lim.userUsages) : (lim.usages.length && !lim.usages.includes(u))) w.push(t('lt.w.unknown', { v: refName(u) }));
    for (const v of it.value) if (v.startsWith('user:') ? !(refName(v) in lim.userValues) : (lim.values.length && !lim.values.includes(v))) w.push(t('lt.w.unknown', { v: refName(v) }));
    for (const g of it.tag) if (lim.tags.length && !lim.tags.includes(g)) w.push(t('lt.w.unknown', { v: g }));
    if (it.nominal > 0 && !it.usage.length && !it.tag.length && it.category !== 'lootdispatch') w.push(t('lt.w.nowhere'));
    return w;
  }
  // usage / value with user groups expanded, for filtering
  function expanded(list, groups) { const s = new Set(); for (const v of list) { if (v.startsWith('user:')) (groups[refName(v)] || []).forEach(x => s.add(x)); else s.add(v); } return s; }

  /* ---------------- edits ---------------- */
  function edit(it, fn) {
    const k = key(it);
    if (!L.orig.has(k) && !it._add) L.orig.set(k, clone(strip(it)));
    fn(it);
    if (!it._add && !it._del && L.orig.has(k) && same(it, L.orig.get(k))) L.orig.delete(k);
  }
  const changed = it => it._add || it._del || L.orig.has(key(it));
  function dirtyList() { return L.items.filter(changed); }
  function revert(it) {
    const k = key(it);
    if (it._add) { L.items = L.items.filter(x => x !== it); L.byKey.delete(k); if (L.active === k) L.active = null; L.checked.delete(k); dupIndex(); return; }
    const o = L.orig.get(k);
    if (o) { Object.keys(it).forEach(x => delete it[x]); Object.assign(it, clone(o)); }
    delete it._del; L.orig.delete(k);
  }

  /* ---------------- filtering ---------------- */
  function filtered() {
    const q = L.q.trim().toLowerCase(), lim = L.data.limits;
    let list = L.items.filter(it => {
      if (L.file !== '*' && it.file !== L.file) return false;
      if (L.cat !== '*' && (it.category || '') !== L.cat) return false;
      if (L.sub && subOf(it) !== L.sub) return false;
      if (q && !it.name.toLowerCase().includes(q)) return false;
      if (L.state === 'on' && !(it.nominal > 0)) return false;
      if (L.state === 'off' && it.nominal > 0) return false;
      if (L.state === 'warn' && !warnings(it).length) return false;
      if (L.state === 'chg' && !changed(it)) return false;
      if (L.usage.size) { const s = expanded(it.usage, lim.userUsages); if (![...L.usage].some(u => s.has(u))) return false; }
      if (L.tier.size) { const s = expanded(it.value, lim.userValues); if (![...L.tier].some(u => s.has(u))) return false; }
      if (L.tag.size && ![...L.tag].some(g => it.tag.includes(g))) return false;
      return true;
    });
    const { k, d } = L.sort;
    list.sort((a, b) => {
      let x = a[k], y = b[k];
      if (k === 'name') return d * a.name.localeCompare(b.name);
      if (k === 'usage' || k === 'value') { x = a[k].join(','); y = b[k].join(','); return d * x.localeCompare(y); }
      x = x ?? -Infinity; y = y ?? -Infinity;
      return d * (x - y) || a.name.localeCompare(b.name);
    });
    return list;
  }

  /* ---------------- render ---------------- */
  function renderAll() { renderTop(); renderMission(); renderSide(); renderTable(); renderPanel(); renderBar(); }

  function renderTop() {
    const d = L.data;
    $('#ltSub').textContent = t('lt.sub', { m: (d.mission || '').replace('dayzOffline.', ''), n: L.items.length, f: d.files.length });
    $('#ltFile').innerHTML = `<option value="*">${t('lt.allFiles')}</option>` + d.files.map(f => `<option value="${esc(f.id)}" ${L.file === f.id ? 'selected' : ''}>${esc(f.rel)} (${f.count})</option>`).join('');
    const errs = d.files.flatMap(f => f.errors.map(e => f.rel + ': ' + e));
    if (errs.length) { $('#ltErrText').textContent = t('lt.parseErr', { n: errs.length }) + ' ' + errs.slice(0, 3).join('; '); $('#ltErr').style.display = ''; }
  }

  function renderSide() {
    const base = L.items.filter(it => L.file === '*' || it.file === L.file);
    const cats = new Map();
    for (const it of base) { const c = it.category || ''; cats.set(c, (cats.get(c) || 0) + 1); }
    const order = [...cats.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : catName(a).localeCompare(catName(b))));
    let h = `<button class="lt-cat ${L.cat === '*' ? 'on' : ''}" data-cat="*">${t('lt.c.all')}<span class="n">${base.length}</span></button>`;
    for (const c of order) {
      h += `<button class="lt-cat ${L.cat === c && !L.sub ? 'on' : ''}" data-cat="${esc(c)}">${esc(catName(c))}<span class="n">${cats.get(c)}</span></button>`;
      if (c === 'weapons' && L.cat === 'weapons') {
        const subs = new Map(); for (const it of base) if (it.category === 'weapons') { const s = subOf(it); subs.set(s, (subs.get(s) || 0) + 1); }
        for (const s of ['guns', 'ammo', 'mags', 'optics', 'attach']) if (subs.get(s))
          h += `<button class="lt-cat sub ${L.sub === s ? 'on' : ''}" data-cat="weapons" data-sub="${s}">${t('lt.s.' + s)}<span class="n">${subs.get(s)}</span></button>`;
      }
    }
    $('#ltCats').innerHTML = h;
    $$('#ltCats .lt-cat').forEach(b => b.onclick = () => { L.cat = b.dataset.cat; L.sub = b.dataset.sub || null; L.limit = 400; renderSide(); renderTable(); renderPanel(); });

    const st = [['all', 'lt.st.all'], ['on', 'lt.st.on'], ['off', 'lt.st.off'], ['warn', 'lt.st.warn'], ['chg', 'lt.st.chg']];
    $('#ltState').innerHTML = st.map(([k, l]) => `<button class="lt-chip ${L.state === k ? 'on' : ''}" data-st="${k}">${t(l)}</button>`).join('');
    $$('#ltState .lt-chip').forEach(b => b.onclick = () => { L.state = b.dataset.st; L.limit = 400; renderSide(); renderTable(); renderPanel(); });
    const lim = L.data.limits;
    const chips = (id, list, set) => {
      $(id).innerHTML = list.map(v => `<button class="lt-chip ${set.has(v) ? 'on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('') || '<span class="dim" style="font-size:12px">—</span>';
      $$(id + ' .lt-chip').forEach(b => b.onclick = () => { const v = b.dataset.v; set.has(v) ? set.delete(v) : set.add(v); L.limit = 400; renderSide(); renderTable(); renderPanel(); });
    };
    chips('#ltUsage', lim.usages, L.usage); chips('#ltTier', lim.values, L.tier); chips('#ltTag', lim.tags, L.tag);
  }
  $('#ltQ').oninput = () => { L.q = $('#ltQ').value; L.limit = 400; renderTable(); renderPanel(); };
  $('#ltFile').onchange = () => { L.file = $('#ltFile').value; L.limit = 400; renderSide(); renderTable(); renderPanel(); };
  $('#ltClearF').onclick = () => { L.q = ''; $('#ltQ').value = ''; L.cat = '*'; L.sub = null; L.state = 'all'; L.usage.clear(); L.tier.clear(); L.tag.clear(); L.file = '*'; $('#ltFile').value = '*'; L.limit = 400; renderSide(); renderTable(); renderPanel(); };

  const COLS = [['name', 'lt.f.name'], ['nominal', 'lt.f.nominal', 1], ['min', 'lt.f.min', 1], ['lifetime', 'lt.f.lifetime', 1], ['restock', 'lt.f.restock', 1, 'opt'], ['quantmin', 'lt.f.quant', 1, 'opt'], ['usage', 'lt.f.usage'], ['value', 'lt.f.value']];
  let lastList = [];
  function renderTable() {
    const list = filtered(); lastList = list;
    const shown = list.slice(0, L.limit);
    const allOn = list.length > 0 && list.every(it => L.checked.has(key(it)));
    const ar = k => L.sort.k === k ? `<span class="ar">${L.sort.d > 0 ? '▲' : '▼'}</span>` : '';
    let h = `<table><thead><tr><th style="width:28px"><input type="checkbox" id="ltAll" ${allOn ? 'checked' : ''} title="${esc(t('lt.selAll'))}"></th>`
      + COLS.map(([k, l, r, o]) => `<th class="${r ? 'r' : ''} ${o || ''}" data-sort="${k}">${t(l)} ${ar(k)}</th>`).join('') + '<th></th></tr></thead><tbody>';
    for (const it of shown) {
      const k = key(it), w = warnings(it);
      const cls = [L.active === k ? 'act' : '', !(it.nominal > 0) ? 'off' : '', changed(it) ? 'chg' : '', it._del ? 'del' : ''].join(' ');
      const tagz = list => list.map(v => `<span class="lt-mini">${esc(refName(v).replace(/^Tier/, 'T'))}</span>`).join('');
      h += `<tr class="${cls}" data-k="${esc(k)}"><td><input type="checkbox" data-ck="${esc(k)}" ${L.checked.has(k) ? 'checked' : ''}></td>
        <td class="nm" data-cls="${esc(it.name)}" data-cat="${esc(it.category || '')}">${esc(it.name)}</td>
        <td class="r mono">${it.nominal ?? '—'}</td><td class="r mono">${it.min ?? '—'}</td>
        <td class="r mono" title="${it.lifetime ?? ''} s">${human(it.lifetime)}</td><td class="r mono opt" title="${it.restock ?? ''} s">${human(it.restock)}</td>
        <td class="r mono opt">${it.quantmin == null || it.quantmin === -1 ? '—' : it.quantmin + '–' + it.quantmax + '%'}</td>
        <td class="us" title="${esc(it.usage.map(refName).join(', '))}">${tagz(it.usage.slice(0, 2))}${it.usage.length > 2 ? `<span class="dim">+${it.usage.length - 2}</span>` : ''}</td>
        <td class="us" title="${esc(it.value.map(refName).join(', '))}">${tagz(it.value.slice(0, 2))}${it.value.length > 2 ? `<span class="dim">+${it.value.length - 2}</span>` : ''}</td>
        <td>${w.length ? `<span class="lt-warn" title="${esc(w.join('\n'))}">${ic('alert')}</span>` : (dups.get(it.name) || []).length > 1 ? `<span class="dim" title="${esc(t('lt.dup', { f: dups.get(it.name).join(', ') }))}">${ic('info')}</span>` : ''}</td></tr>`;
    }
    h += '</tbody></table>';
    if (list.length > shown.length) h += `<div class="lt-more"><button class="btn sm" id="ltMore">${t('lt.more', { n: list.length - shown.length })}</button></div>`;
    if (!list.length) h += `<div class="empty">${t('lt.none')}</div>`;
    const box = $('#ltTbl'), top = box.scrollTop; box.innerHTML = h; box.scrollTop = top;
    $('#ltCount').textContent = t('lt.count', { n: list.length, s: L.checked.size });
    $$('#ltTbl th[data-sort]').forEach(th => th.onclick = () => { const k = th.dataset.sort; L.sort = { k, d: L.sort.k === k ? -L.sort.d : (k === 'name' ? 1 : -1) }; renderTable(); });
    $('#ltAll').onchange = e => { for (const it of list) e.target.checked ? L.checked.add(key(it)) : L.checked.delete(key(it)); renderTable(); renderPanel(); };
    const more = $('#ltMore'); if (more) more.onclick = () => { L.limit += 600; renderTable(); };
    box.onclick = e => {
      const ck = e.target.closest('[data-ck]');
      if (ck) { ck.checked ? L.checked.add(ck.dataset.ck) : L.checked.delete(ck.dataset.ck); $('#ltCount').textContent = t('lt.count', { n: list.length, s: L.checked.size }); renderPanel(); return; }
      const tr = e.target.closest('tr[data-k]'); if (!tr) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const k = tr.dataset.k; L.checked.has(k) ? L.checked.delete(k) : L.checked.add(k); renderTable(); renderPanel(); return; }
      L.active = tr.dataset.k; $$('#ltTbl tr.act').forEach(x => x.classList.remove('act')); tr.classList.add('act');
      if (L.checked.size) L.checked.clear(), renderTable();
      renderPanel();
    };
  }

  /* ---------------- right panel ---------------- */
  function renderPanel() {
    const p = $('#ltPanel');
    if (L.checked.size) return renderBulk(p);
    const it = L.active && L.byKey.get(L.active);
    if (it) return renderItem(p, it);
    renderSummary(p);
  }

  function renderSummary(p) {
    const list = lastList.length || L.q || L.cat !== '*' ? lastList : L.items;
    const on = list.filter(it => it.nominal > 0);
    const byCat = new Map(); for (const it of on) { const c = it.category || ''; byCat.set(c, (byCat.get(c) || 0) + (it.nominal || 0)); }
    const max = Math.max(1, ...byCat.values());
    const total = on.reduce((s, it) => s + (it.nominal || 0), 0);
    p.innerHTML = `<h2>${t('lt.sumT')}</h2>
      <div class="ver" style="margin-bottom:14px"><b>${t('lt.sum.types')}</b><span>${list.length}</span><b>${t('lt.sum.on')}</b><span>${on.length}</span><b>${t('lt.sum.nominal')}</b><span>${total.toLocaleString(loc())}</span></div>
      <div class="lt-sum">${[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `<span>${esc(catName(c))}</span><div class="lt-bar" style="width:${Math.max(3, n / max * 100)}%"></div><b class="mono">${n.toLocaleString(loc())}</b>`).join('')}</div>
      <div class="note info mt">${ic('info')}<span>${t('lt.howto')}</span></div>`;
  }

  function numField(f, v) {
    return `<div class="field"><label>${t('lt.f.' + f)}<span class="tip" data-tip="${esc(t('lt.tip.' + f))}">?</span></label><input type="number" data-num="${f}" value="${v ?? ''}" ${f.startsWith('quant') ? 'min="-1" max="100"' : 'min="0"'} step="1">${f === 'lifetime' || f === 'restock' ? `<span class="hint" data-h="${f}">${human(v)}</span>` : ''}</div>`;
  }
  function chipToggles(kind, list, sel, groups) {
    const all = [...list, ...Object.keys(groups || {}).map(g => 'user:' + g)];
    for (const v of sel) if (!all.includes(v)) all.push(v);
    return all.map(v => `<button class="lt-chip ${sel.includes(v) ? 'on' : ''} ${v.startsWith('user:') ? 'user' : ''}" data-tg="${kind}" data-v="${esc(v)}" title="${v.startsWith('user:') ? esc(t('lt.group', { v: (groups[refName(v)] || []).join(', ') })) : ''}">${esc(refName(v))}</button>`).join('');
  }

  function renderItem(p, it) {
    const lim = L.data.limits, w = warnings(it), chg = changed(it);
    const cats = [...new Set([...(lim.categories || []), ...(it.category ? [it.category] : [])])];
    p.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0;color:var(--text);font-size:15px;font-family:var(--mono);overflow:hidden;text-overflow:ellipsis" data-cls="${esc(it.name)}" data-cat="${esc(it.category || '')}">${esc(it.name)}</h2>${chg ? `<span class="tag info">${t(it._add ? 'lt.added' : it._del ? 'lt.deleted' : 'lt.changed')}</span>` : ''}</div>
      <div class="dim" style="font-size:12px;margin:4px 0 12px">${esc(it.file)}${(dups.get(it.name) || []).length > 1 ? ' · ' + esc(t('lt.dup', { f: dups.get(it.name).join(', ') })) : ''}</div>
      ${w.length ? `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${w.map(esc).join('<br>')}</span></div>` : ''}
      <div class="form">${NUMS.map(f => numField(f, it[f])).join('')}</div>
      <div class="grp"><label>${t('lt.f.category')}</label><select data-cat>${['', ...cats].map(c => `<option value="${esc(c)}" ${(it.category || '') === c ? 'selected' : ''}>${esc(c ? catName(c) + ' (' + c + ')' : t('lt.c.none'))}</option>`).join('')}</select></div>
      <div class="grp"><label>${t('lt.f.usage')}<span class="tip" data-tip="${esc(t('lt.tip.usage'))}">?</span></label><div class="lt-chips">${chipToggles('usage', lim.usages, it.usage, lim.userUsages)}</div></div>
      <div class="grp"><label>${t('lt.f.value')}<span class="tip" data-tip="${esc(t('lt.tip.value'))}">?</span></label><div class="lt-chips">${chipToggles('value', lim.values, it.value, lim.userValues)}</div></div>
      <div class="grp"><label>${t('lt.f.tag')}<span class="tip" data-tip="${esc(t('lt.tip.tag'))}">?</span></label><div class="lt-chips">${chipToggles('tag', lim.tags, it.tag, {})}</div></div>
      <div class="grp"><label>${t('lt.f.flags')}<span class="tip" data-tip="${esc(t('lt.tip.flags'))}">?</span></label><div class="lt-flags">${FLAGS.map(f => `<label title="${esc(t('lt.fl.' + f))}"><input type="checkbox" data-flag="${f}" ${it.flags && it.flags[f] ? 'checked' : ''}>${f}</label>`).join('')}</div></div>
      <div class="row mt" style="gap:6px">
        ${chg ? `<button class="btn sm" id="ltRevert">${ic('restore')}<span>${t('lt.revert')}</span></button>` : ''}
        <button class="btn sm" id="ltDup">${ic('plus')}<span>${t('lt.duplicate')}</span></button>
        <span class="sp" style="flex:1"></span>
        ${it._del ? '' : `<button class="btn sm text" id="ltDel" style="color:var(--err)">${ic('trash')}<span>${t('b.delete')}</span></button>`}
      </div>`;
    const after = () => { renderTable(); renderBar(); renderPanel(); };
    $$('#ltPanel [data-num]').forEach(inp => inp.onchange = () => {
      const f = inp.dataset.num, v = inp.value.trim() === '' ? null : Math.round(+inp.value);
      if (v != null && (isNaN(v) || (f.startsWith('quant') ? v < -1 || v > 100 : v < 0))) { toast(t('err.badValue'), 'err'); inp.value = it[f] ?? ''; return; }
      edit(it, x => x[f] = v); after();
    });
    $$('#ltPanel [data-num="lifetime"], #ltPanel [data-num="restock"]').forEach(inp => inp.oninput = () => { const h = $(`#ltPanel [data-h="${inp.dataset.num}"]`); if (h) h.textContent = human(+inp.value); });
    $('#ltPanel [data-cat]').onchange = e => { edit(it, x => x.category = e.target.value || null); after(); };
    $$('#ltPanel [data-tg]').forEach(b => b.onclick = () => {
      const k = b.dataset.tg, v = b.dataset.v;
      edit(it, x => { const i = x[k].indexOf(v); i >= 0 ? x[k].splice(i, 1) : x[k].push(v); }); after();
    });
    $$('#ltPanel [data-flag]').forEach(c => c.onchange = () => { edit(it, x => { x.flags = x.flags || Object.fromEntries(FLAGS.map(f => [f, 0])); x.flags[c.dataset.flag] = c.checked ? 1 : 0; }); after(); });
    const rv = $('#ltRevert'); if (rv) rv.onclick = () => { revert(it); after(); };
    $('#ltDup').onclick = () => newItem(it);
    const dl = $('#ltDel'); if (dl) dl.onclick = () => { if (it._add) { revert(it); } else edit(it, x => x._del = true); after(); };
  }

  /* ---------------- bulk ---------------- */
  function renderBulk(p) {
    const sel = L.items.filter(it => L.checked.has(key(it)));
    const lim = L.data.limits;
    const opts = (list, groups) => list.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('') + Object.keys(groups || {}).map(g => `<option value="user:${esc(g)}">${esc(g)} (${t('lt.groupShort')})</option>`).join('');
    p.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0;color:var(--text);font-size:15px">${t('lt.bulkT', { n: sel.length })}</h2><button class="btn sm text" id="bkClr">${t('lt.unselect')}</button></div>
      <p class="dim" style="font-size:12.5px;margin:6px 0 4px">${t('lt.bulkHint')}</p>
      <div class="lt-bulk">
        <div class="blk"><label>${t('lt.b.nums')}</label>
          <select id="bN" class="full">${NUMS.map(f => `<option value="${f}">${t('lt.f.' + f)}</option>`).join('')}</select>
          <div class="row" style="gap:6px;flex-wrap:nowrap"><select id="bM" style="width:76px"><option value="set">=</option><option value="mul">×</option><option value="add">+</option></select>
          <input type="number" id="bV" style="flex:1;width:60px" step="any" value="1"><button class="btn sm filled" id="bNumGo">${t('lt.apply')}</button></div>
          <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm" data-scale="0.5">×0.5</button><button class="btn sm" data-scale="0.75">×0.75</button><button class="btn sm" data-scale="1.5">×1.5</button><button class="btn sm" data-scale="2">×2</button><span class="dim" style="font-size:12px">${t('lt.b.scaleHint')}</span></div>
        </div>
        <div class="blk"><label>${t('lt.f.category')}</label>
          <div class="row" style="gap:6px;flex-wrap:nowrap"><select id="bC" style="flex:1;width:60px"><option value="">${t('lt.c.none')}</option>${(lim.categories || []).map(c => `<option value="${esc(c)}">${esc(catName(c))}</option>`).join('')}</select><button class="btn sm filled" id="bCatGo">${t('lt.apply')}</button></div>
        </div>
        ${[['usage', lim.usages, lim.userUsages], ['value', lim.values, lim.userValues], ['tag', lim.tags, {}]].map(([k, l, g]) => `<div class="blk"><label>${t('lt.f.' + k)}</label>
          <select id="b_${k}" class="full">${opts(l, g)}</select>
          <div class="row" style="gap:6px"><button class="btn sm" data-addk="${k}">${ic('plus')}<span>${t('lt.addTo')}</span></button><button class="btn sm" data-remk="${k}">${t('lt.removeFrom')}</button><button class="btn sm text" data-clrk="${k}">${ic('trash')}<span>${t('lt.clearAll')}</span></button></div></div>`).join('')}
        <div class="blk"><label>${t('lt.f.flags')}</label>
          <select id="bF" class="full">${FLAGS.map(f => `<option value="${f}">${f} - ${esc(t('lt.fl.' + f))}</option>`).join('')}</select>
          <div class="row" style="gap:6px"><button class="btn sm" data-flagv="1">${t('lt.on')}</button><button class="btn sm" data-flagv="0">${t('lt.off')}</button></div>
        </div>
        <div class="blk row" style="gap:6px"><button class="btn sm" id="bRevert">${ic('restore')}<span>${t('lt.revertSel')}</span></button><span style="flex:1"></span><button class="btn sm text" id="bDel" style="color:var(--err)">${ic('trash')}<span>${t('lt.delSel')}</span></button></div>
      </div>`;
    const done = n => { toast(t('lt.applied', { n }), 'ok'); renderTable(); renderBar(); renderPanel(); };
    const each = fn => { let n = 0; for (const it of sel) { if (it._del) continue; const before = JSON.stringify(strip(it)); edit(it, fn); if (JSON.stringify(strip(it)) !== before) n++; } done(n); };
    const num = (f, mode, v) => each(it => {
      if (mode !== 'set' && it[f] == null) return;
      let x = mode === 'set' ? v : mode === 'mul' ? it[f] * v : it[f] + v;
      if ((f === 'quantmin' || f === 'quantmax') && it[f] === -1 && mode !== 'set') return;
      x = Math.round(x);
      x = f.startsWith('quant') ? Math.max(-1, Math.min(100, x)) : Math.max(0, x);
      it[f] = x;
    });
    $('#bkClr').onclick = () => { L.checked.clear(); renderTable(); renderPanel(); };
    $('#bNumGo').onclick = () => { const v = +$('#bV').value; if (isNaN(v)) return; num($('#bN').value, $('#bM').value, v); };
    $$('[data-scale]').forEach(b => b.onclick = () => {
      const f = +b.dataset.scale;
      each(it => { if (it.nominal != null) it.nominal = Math.max(0, Math.round(it.nominal * f)); if (it.min != null) it.min = Math.max(0, Math.round(it.min * f)); if (it.min > it.nominal) it.min = it.nominal; });
    });
    $('#bCatGo').onclick = () => { const c = $('#bC').value || null; each(it => it.category = c); };
    $$('[data-addk]').forEach(b => b.onclick = () => { const k = b.dataset.addk, v = $('#b_' + k).value; if (!v) return; each(it => { if (!it[k].includes(v)) it[k].push(v); }); });
    $$('[data-remk]').forEach(b => b.onclick = () => { const k = b.dataset.remk, v = $('#b_' + k).value; each(it => { it[k] = it[k].filter(x => x !== v); }); });
    $$('[data-clrk]').forEach(b => b.onclick = () => { const k = b.dataset.clrk; each(it => { it[k] = []; }); });
    $$('[data-flagv]').forEach(b => b.onclick = () => { const f = $('#bF').value, v = +b.dataset.flagv; each(it => { it.flags = it.flags || Object.fromEntries(FLAGS.map(x => [x, 0])); it.flags[f] = v; }); });
    $('#bRevert').onclick = () => { for (const it of sel) if (changed(it)) revert(it); done(sel.length); };
    $('#bDel').onclick = async () => {
      if (!await confirmBox(t('lt.delQ', { n: sel.length }), t('lt.delD'), t('b.delete'), true)) return;
      for (const it of sel) { if (it._add) revert(it); else edit(it, x => x._del = true); }
      done(sel.length);
    };
  }

  /* ---------------- new item ---------------- */
  async function newItem(from) {
    const files = L.data.files;
    if (!files.length) { toast(t('lt.noFiles'), 'err'); return; }
    const ok = await modal({
      title: t(from ? 'lt.duplicate' : 'lt.new'), yes: t('lt.create'), body: `<div class="form" style="grid-template-columns:1fr">
        <div class="field"><label>${t('lt.f.name')}</label><input type="text" id="niName" spellcheck="false" style="font-family:var(--mono)" value="${from ? esc(from.name) + '_copy' : ''}"><span class="hint">${t('lt.nameHint')}</span></div>
        <div class="field"><label>${t('lt.file')}</label><select id="niFile">${files.map(f => `<option value="${esc(f.id)}" ${(from ? from.file : L.file) === f.id ? 'selected' : ''}>${esc(f.rel)}</option>`).join('')}</select></div></div>`,
      onOpen: () => setTimeout(() => $('#niName').focus(), 50),
    });
    if (!ok) return;
    const name = $('#niName').value.trim(), file = $('#niFile').value;
    if (!/^[A-Za-z0-9_\-.]+$/.test(name)) { toast(t('lt.badName'), 'err'); return; }
    if (L.byKey.has(file + '|' + name)) { toast(t('err.lootExists'), 'err'); return; }
    const base = from ? clone(strip(from)) : { nominal: 0, lifetime: 3600, restock: 0, min: 0, quantmin: -1, quantmax: -1, cost: 100, flags: Object.fromEntries(FLAGS.map(f => [f, f === 'count_in_map' ? 1 : 0])), category: L.cat !== '*' && L.cat ? L.cat : null, usage: [], value: [], tag: [], extra: [], layout: [] };
    const it = Object.assign(base, { name, file, _add: true });
    L.items.push(it); L.byKey.set(key(it), it); dupIndex();
    L.active = key(it); L.checked.clear(); L.q = name; $('#ltQ').value = name; L.cat = '*'; L.sub = null;
    renderSide(); renderTable(); renderPanel(); renderBar();
  }
  $('#ltNew').onclick = () => newItem(null);

  /* ---------------- save bar ---------------- */
  function renderBar() {
    const n = dirtyList().length;
    $('#ltDirty').textContent = n ? t('st.dirty', { n }) : t('st.clean');
    $('#ltDirty').style.color = n ? 'var(--primary)' : '';
    $('#ltSave').disabled = $('#ltDiscard').disabled = !n;
    $('#ltRunNote').textContent = n && L.data && L.data.running ? t('lt.runNote') : '';
  }
  $('#ltDiscard').onclick = async () => {
    if (!await confirmBox(t('lt.discardQ'), t('lt.discardD', { n: dirtyList().length }), t('lt.discard'), true)) return;
    load(true);
  };
  $('#ltSave').onclick = async () => {
    const list = dirtyList();
    if (!list.length) return;
    const changes = list.map(it => ({ file: it.file, name: it.name, type: it._del ? null : strip(it), delete: !!it._del, add: !!it._add }));
    const versions = Object.fromEntries(L.data.files.map(f => [f.id, f.version]));
    $('#ltSave').disabled = true;
    try {
      const r = await api('/api/loot/save', { versions, changes });
      toast(t('lt.saved', { n: r.saved }) + (r.running ? ' ' + t('lt.runNote') : ''), 'ok');
      await load(true);
    } catch (e) {
      toast(e.message, 'err'); renderBar();
      if (/changed outside|змінено поза/i.test(e.message) && await confirmBox(t('lt.conflictQ'), t('lt.conflictD'), t('lt.reload'), true)) load(false);
    }
  };
  $('#ltReload').onclick = async () => {
    if (dirtyList().length && !await confirmBox(t('lt.discardQ'), t('lt.discardD', { n: dirtyList().length }), t('lt.reload'), true)) return;
    load(true);
  };

  /* ---------------- history ---------------- */
  $('#ltHistory').onclick = async () => {
    let h; try { h = await api('/api/loot/history'); } catch (e) { toast(e.message, 'err'); return; }
    const body = h.length ? `<p class="dim" style="font-size:12.5px;margin:0 0 10px">${t('lt.histHint')}</p><table><thead><tr><th>${t('lt.file')}</th><th>${t('lt.when')}</th><th class="r">${t('lt.size')}</th><th></th></tr></thead><tbody>${h.map(x => `<tr><td class="mono">${esc(x.file)}</td><td class="mono">${fmtDate(x.time)}</td><td class="r mono">${fmtBytes(x.size)}</td><td class="r"><button class="btn sm tonal" data-hr="${esc(x.name)}">${ic('restore')}<span>${t('b.restore')}</span></button></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${t('lt.histNone')}</div>`;
    modal({
      title: t('lt.history'), body, no: t('b.close'), wide: true, onOpen: () => $$('[data-hr]').forEach(b => b.onclick = async () => {
        if (dirtyList().length) { toast(t('lt.saveFirst'), 'err'); return; }
        if (!await confirmBox(t('lt.restoreQ'), `<span class="mono">${esc(b.dataset.hr)}</span><br>${t('lt.restoreD')}`, t('b.restore'), true)) return;
        try { toast(msgOf(await api('/api/loot/restore', { name: b.dataset.hr })), 'ok'); load(true); } catch (e) { toast(e.message, 'err'); }
      }),
    });
  };

  /* ---------------- own mission / vanilla updates ---------------- */
  function renderMission() {
    const d = L.data, box = $('#ltMission');
    if (d.vanillaMission) {
      box.innerHTML = `<div class="note">${ic('alert')}<span>${t('lt.vanillaWarn', { m: esc(d.mission) })}</span><span class="sp"></span><button class="btn sm filled" id="ltOwn">${t('lt.ownMission')}</button></div>`;
      $('#ltOwn').onclick = ownMission;
    } else if (d.vanillaChanges > 0) {
      box.innerHTML = `<div class="note info">${ic('cloud')}<span>${t('lt.vanillaUpd', { n: d.vanillaChanges })}</span><span class="sp"></span><button class="btn sm filled" id="ltVan">${t('lt.vanillaShow')}</button></div>`;
      $('#ltVan').onclick = vanillaDialog;
    } else box.innerHTML = '';
  }

  async function waitJob(id) {
    while (true) {
      await new Promise(r => setTimeout(r, 1200));
      let j; try { j = await api('/api/jobs/log?id=' + encodeURIComponent(id)); } catch (e) { continue; }
      if (j.state !== 'running') return j.state === 'done';
    }
  }

  async function ownMission() {
    if (dirtyList().length) { toast(t('lt.saveFirst'), 'err'); return; }
    if (status && status.server) { toast(t('err.stopFirst'), 'err'); return; }
    const world = (L.data.mission.split('.').slice(1).join('.')) || 'chernarusplus';
    const def = ((status && status.hostname) || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'server';
    const ok = await modal({
      title: t('lt.ownMission'), yes: t('lt.ownCreate'), body: `<p style="margin:0 0 12px">${t('lt.ownD')}</p>
        <div class="field"><label>${t('lt.ownName')}</label><div class="row nw" style="gap:6px"><input type="text" id="omName" value="${esc(def)}" spellcheck="false" style="flex:1;font-family:var(--mono)"><span class="mono dim">.${esc(world)}</span></div><span class="hint">${t('lt.ownHint')}</span></div>`,
      onOpen: () => setTimeout(() => $('#omName').select(), 50),
    });
    if (!ok) return;
    try {
      const r = await api('/api/mission/custom', { name: $('#omName').value.trim() });
      openJob(r.job);
      if (await waitJob(r.job)) { toast(t('lt.ownDone'), 'ok'); settings = null; pollStatus(); load(false); }
    } catch (e) { toast(e.message, 'err'); }
  }

  const DF = ['nominal', 'min', 'lifetime', 'restock', 'quantmin', 'quantmax', 'cost', 'category'];
  function diffText(a, b) {
    if (!a) return `nominal ${b.nominal ?? '—'} · ${b.category || t('lt.c.none')}${b.usage.length ? ' · ' + b.usage.map(refName).join(', ') : ''}`;
    const out = [];
    for (const f of DF) if ((a[f] ?? null) !== (b[f] ?? null)) out.push(`${f} ${a[f] ?? '—'}→${b[f] ?? '—'}`);
    for (const f of ['usage', 'value', 'tag']) {
      const add = b[f].filter(x => !a[f].includes(x)), rem = a[f].filter(x => !b[f].includes(x));
      if (add.length || rem.length) out.push(`${f} ${add.map(x => '+' + refName(x)).concat(rem.map(x => '−' + refName(x))).join(' ')}`);
    }
    if (JSON.stringify(a.flags) !== JSON.stringify(b.flags)) out.push('flags');
    return out.join(' · ') || '—';
  }

  async function vanillaDialog() {
    if (dirtyList().length) { toast(t('lt.saveFirst'), 'err'); return; }
    let list; try { list = await api('/api/loot/vanilla'); } catch (e) { toast(e.message, 'err'); return; }
    if (!list.length) { toast(t('lt.vanillaNone'), 'ok'); load(true); return; }
    const grp = k => list.filter(c => c.kind === k);
    const rows = (k, on) => grp(k).map(c => `<label class="vd-row"><input type="checkbox" data-vn="${esc(c.name)}" ${on ? 'checked' : ''}><span class="nm">${esc(c.name)}</span><span class="df">${esc(diffText(k === 'new' ? null : c.mine, c.vanilla))}${k === 'conflict' ? `<br><span style="color:var(--warn)">${esc(t('lt.vd.yours'))}: ${esc(diffText(c.base, c.mine))}</span>` : ''}</span></label>`).join('');
    const sect = (k, on) => grp(k).length ? `<div class="vd-grp">${t('lt.vd.' + k)} (${grp(k).length})</div><div class="dim" style="font-size:12px;margin-bottom:4px">${t('lt.vd.' + k + 'D')}</div>${rows(k, on)}` : '';
    const body = `<div class="vd-list">${sect('new', true)}${sect('update', true)}${sect('conflict', false)}</div>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn sm text" id="vdNone">${t('lt.vd.none')}</button><button class="btn sm text" id="vdAll">${t('lt.vd.all')}</button><button class="btn sm" id="vdSkip">${t('lt.vd.skip')}</button></div>`;
    const picked = () => $$('[data-vn]').filter(x => x.checked).map(x => x.dataset.vn);
    let skipped = false;
    const ok = await modal({
      title: t('lt.vanillaT'), body, yes: t('lt.vd.apply'), wide: true, onOpen: () => {
        $('#vdAll').onclick = () => $$('[data-vn]').forEach(x => x.checked = true);
        $('#vdNone').onclick = () => $$('[data-vn]').forEach(x => x.checked = false);
        $('#vdSkip').onclick = async () => {
          const names = picked(); if (!names.length) return;
          try { const r = await api('/api/loot/vanilla/apply', { names, skip: true }); toast(t('lt.vd.skipped', { n: r.n }), 'ok'); skipped = true; $('#mNo').click(); } catch (e) { toast(e.message, 'err'); }
        };
      },
    });
    if (ok) {
      const names = picked();
      if (names.length) {
        try { const r = await api('/api/loot/vanilla/apply', { names }); toast(t('lt.vd.applied', { n: r.n }) + (L.data.running ? ' ' + t('lt.runNote') : ''), 'ok'); } catch (e) { toast(e.message, 'err'); }
      }
    }
    if (ok || skipped) load(true);
  }

  /* ---------------- integration ---------------- */
  // load when the view is opened the first time; warn about unsaved edits on leaving the page
  const navBtn = $('#nav button[data-view="loot"]');
  navBtn.addEventListener('click', () => { if (!L.data) load(); });
  window.addEventListener('beforeunload', e => { if (L.data && dirtyList().length) { e.preventDefault(); e.returnValue = ''; } });
  window.lootLangChanged = () => { if (L.data) renderAll(); };
  // used by the Updates page: open the loot view and run one of its dialogs
  window.lootOpen = async what => {
    show('loot');
    if (!L.data) await load();
    if (!L.data) return;
    if (what === 'vanilla') vanillaDialog(); else if (what === 'own') ownMission();
  };
  try { if (localStorage.getItem('warden.view') === 'loot') load(); } catch (e) { }
})();
