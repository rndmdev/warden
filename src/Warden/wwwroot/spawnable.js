// Warden - item contents editor: cfgspawnabletypes.xml (attachments, cargo, damage) and cfgrandompresets.xml (presets)
'use strict';
(() => {
  const S = { data: null, items: [], byKey: new Map(), orig: new Map(), mode: 'types', file: '*', q: '', cat: '*', state: 'all', sort: { k: 'name', d: 1 }, active: null, checked: new Set(), loading: false, seq: 0, limit: 400 };
  const clone = o => JSON.parse(JSON.stringify(o));
  const key = it => it.file + '#' + (it.idx ?? 'n' + it.seq);
  const nameOf = n => attr(n, 'name') || '';
  function attr(n, a) { const x = (n.attrs || []).find(p => p[0] === a); return x ? x[1] : null; }
  function setAttr(n, a, v) {
    n.attrs = n.attrs || [];
    const i = n.attrs.findIndex(p => p[0] === a);
    if (v == null || v === '') { if (i >= 0) n.attrs.splice(i, 1); return; }
    if (i >= 0) n.attrs[i][1] = String(v); else n.attrs.push([a, String(v)]);
  }
  const el = (tag, attrs, kids) => ({ tag, attrs: attrs || [], kids: kids || [], text: null, id: null });
  const pct = v => { const d = parseFloat(v); return isNaN(d) ? '' : +(d * 100).toFixed(1); };
  const fromPct = v => { const d = parseFloat(String(v).replace(',', '.')); if (isNaN(d)) return null; return (Math.max(0, Math.min(100, d)) / 100).toFixed(2); };
  const kindOf = it => (S.data.files.find(f => f.id === it.file) || {}).kind;
  const blocks = n => (n.kids || []).filter(k => k.tag === 'attachments' || k.tag === 'cargo');

  /* ---------------- loading ---------------- */
  async function load(keepUi) {
    if (S.loading) return; S.loading = true;
    try {
      const d = await api('/api/spawnable');
      S.data = d; S.orig.clear();
      S.items = d.nodes.map(x => ({ file: x.file, idx: x.idx, node: x.node }));
      S.byKey = new Map(S.items.map(it => [key(it), it]));
      if (!keepUi) { S.active = null; S.checked.clear(); }
      else { if (S.active && !S.byKey.has(S.active)) S.active = null; for (const k of [...S.checked]) if (!S.byKey.has(k)) S.checked.delete(k); }
      if (S.file !== '*' && !d.files.some(f => f.id === S.file)) S.file = '*';
      $('#spErr').style.display = 'none'; $('#spMain').style.display = '';
      renderAll();
    } catch (e) {
      $('#spErrText').textContent = e.message; $('#spErr').style.display = ''; $('#spMain').style.display = 'none';
    } finally { S.loading = false; }
  }

  /* ---------------- derived data ---------------- */
  function presets() {
    const m = { cargo: new Map(), attachments: new Map() };
    for (const it of S.items) if (!it._del && kindOf(it) === 'presets' && m[it.node.tag]) m[it.node.tag].set(nameOf(it.node), it);
    return m;
  }
  function presetUse() {
    const use = new Map();
    for (const it of S.items) if (!it._del && kindOf(it) === 'types')
      for (const b of blocks(it.node)) { const p = attr(b, 'preset'); if (p) { const k = b.tag + ':' + p; if (!use.has(k)) use.set(k, []); use.get(k).push(it); } }
    return use;
  }
  const lootInfo = n => (S.data.loot || {})[n] || null;
  const catOf = it => kindOf(it) === 'presets' ? it.node.tag : ((lootInfo(nameOf(it.node)) || [])[0] || '');
  function dupCount(it) {
    const n = nameOf(it.node); let c = 0;
    for (const x of S.items) if (!x._del && x.file === it.file && x.node.tag === it.node.tag && nameOf(x.node) === n) c++;
    return c;
  }
  function origItemNames(it) {
    const o = S.orig.get(key(it)); const n = o ? o.node : (it._add ? null : it.node);
    const set = new Set(); if (!n) return set;
    const walk = x => { if (x.tag === 'item') set.add(attr(x, 'name')); (x.kids || []).forEach(walk); }; walk(n); return set;
  }
  function warnings(it) {
    const w = [], n = it.node, P = presets(), kind = kindOf(it);
    if (kind === 'types') {
      if (dupCount(it) > 1) w.push(t('sp.w.dup'));
      const dmg = (n.kids || []).find(k => k.tag === 'damage');
      if (dmg && parseFloat(attr(dmg, 'min')) > parseFloat(attr(dmg, 'max'))) w.push(t('sp.w.damage'));
      for (const b of blocks(n)) {
        const p = attr(b, 'preset');
        if (p && !P[b.tag].has(p)) w.push(t('sp.w.preset', { p }));
        if (!p && !(b.kids || []).some(k => k.tag === 'item')) w.push(t('sp.w.empty'));
      }
    } else {
      if (dupCount(it) > 1) w.push(t('sp.w.dupPreset'));
      if (!(n.kids || []).some(k => k.tag === 'item')) w.push(t('sp.w.empty'));
    }
    // class names typed in the editor that the loot table does not know: probably a typo
    const before = origItemNames(it);
    const walk = x => { if (x.tag === 'item') { const nm = attr(x, 'name'); if (nm && !before.has(nm) && !lootInfo(nm)) w.push(t('sp.w.unknown', { c: nm })); } (x.kids || []).forEach(walk); };
    walk(n);
    return w;
  }

  /* ---------------- edits ---------------- */
  function edit(it, fn) {
    const k = key(it);
    if (!S.orig.has(k) && !it._add) S.orig.set(k, clone({ node: it.node }));
    fn(it.node, it);
    if (!it._add && !it._del && S.orig.has(k) && JSON.stringify(S.orig.get(k).node) === JSON.stringify(it.node)) S.orig.delete(k);
  }
  const changed = it => it._add || it._del || S.orig.has(key(it));
  const dirtyList = () => S.items.filter(changed);
  function revert(it) {
    const k = key(it);
    if (it._add) { S.items = S.items.filter(x => x !== it); S.byKey.delete(k); if (S.active === k) S.active = null; S.checked.delete(k); return; }
    const o = S.orig.get(k); if (o) it.node = clone(o.node);
    delete it._del; S.orig.delete(k);
  }

  /* ---------------- filtering ---------------- */
  const inMode = it => kindOf(it) === S.mode && (S.file === '*' || it.file === S.file);
  function filtered() {
    const q = S.q.trim().toLowerCase();
    const list = S.items.filter(it => {
      if (!inMode(it)) return false;
      const n = it.node;
      if (S.cat !== '*' && (catOf(it) || '-') !== S.cat) return false;
      if (q) {
        let hit = nameOf(n).toLowerCase().includes(q);
        if (!hit) { const walk = x => { if (hit) return; const v = attr(x, 'name') || attr(x, 'preset'); if (v && v.toLowerCase().includes(q)) hit = true; (x.kids || []).forEach(walk); }; (n.kids || []).forEach(walk); }
        if (!hit) return false;
      }
      const has = tag => (n.kids || []).some(k => k.tag === tag);
      switch (S.state) {
        case 'att': if (!has('attachments')) return false; break;
        case 'cargo': if (!has('cargo')) return false; break;
        case 'dmg': if (!has('damage')) return false; break;
        case 'hoard': if (!has('hoarder')) return false; break;
        case 'warn': if (!warnings(it).length) return false; break;
        case 'chg': if (!changed(it)) return false; break;
      }
      return true;
    });
    const { k, d } = S.sort, use = S.mode === 'presets' ? presetUse() : null;
    const val = it => {
      const n = it.node;
      switch (k) {
        case 'cat': return catOf(it);
        case 'att': return blocks(n).filter(b => b.tag === 'attachments').length;
        case 'cargo': return blocks(n).filter(b => b.tag === 'cargo').length;
        case 'chance': return parseFloat(attr(n, 'chance')) || 0;
        case 'items': return (n.kids || []).filter(x => x.tag === 'item').length;
        case 'used': return (use.get(n.tag + ':' + nameOf(n)) || []).length;
        default: return null;
      }
    };
    list.sort((a, b) => {
      if (k === 'name') return d * nameOf(a.node).localeCompare(nameOf(b.node)) || (a.idx ?? 1e9) - (b.idx ?? 1e9);
      const va = val(a), vb = val(b);
      return d * (typeof va === 'string' ? va.localeCompare(vb) : va - vb) || nameOf(a.node).localeCompare(nameOf(b.node));
    });
    return list;
  }

  /* ---------------- render ---------------- */
  function renderAll() { renderTop(); renderSide(); renderTable(); renderPanel(); renderBar(); }

  function renderTop() {
    const d = S.data, files = d.files.filter(f => f.kind === S.mode);
    const nTypes = S.items.filter(it => kindOf(it) === 'types').length, nPres = S.items.filter(it => kindOf(it) === 'presets').length;
    $('#spSub').textContent = t('sp.sub', { m: (d.mission || '').replace('dayzOffline.', ''), n: nTypes, p: nPres });
    $$('#spMode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.mode));
    $('#spFile').innerHTML = `<option value="*">${t('lt.allFiles')}</option>` + files.map(f => `<option value="${esc(f.id)}" ${S.file === f.id ? 'selected' : ''}>${esc(f.rel)} (${f.count})</option>`).join('');
    $('#spNew span').textContent = t(S.mode === 'types' ? 'sp.new' : 'sp.newPreset');
    $('#spMission').innerHTML = d.vanillaMission ? `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${t('lt.vanillaWarn', { m: esc(d.mission) })}</span><span class="sp" style="flex:1"></span><button class="btn sm filled" id="spOwn">${t('lt.ownMission')}</button></div>` : '';
    const own = $('#spOwn'); if (own) own.onclick = () => window.lootOpen && window.lootOpen('own');
    const errs = d.files.flatMap(f => f.errors.map(e => f.rel + ': ' + e));
    if (errs.length) { $('#spErrText').textContent = t('lt.parseErr', { n: errs.length }) + ' ' + errs.slice(0, 3).join('; '); $('#spErr').style.display = ''; }
    $('#spClasses').innerHTML = Object.keys(d.loot || {}).sort().map(x => `<option value="${esc(x)}">`).join('');
  }

  function renderSide() {
    const base = S.items.filter(inMode);
    const cnt = new Map(); for (const it of base) { const c = catOf(it) || '-'; cnt.set(c, (cnt.get(c) || 0) + 1); }
    const label = c => S.mode === 'presets' ? t('sp.k.' + c) : c === '-' ? t('lt.c.none') : (t('lt.c.' + c) !== 'lt.c.' + c ? t('lt.c.' + c) : c);
    let h = `<button class="lt-cat ${S.cat === '*' ? 'on' : ''}" data-c="*">${t('lt.c.all')}<span class="n">${base.length}</span></button>`;
    for (const c of [...cnt.keys()].sort((a, b) => (a === '-') - (b === '-') || label(a).localeCompare(label(b)))) h += `<button class="lt-cat ${S.cat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(label(c))}<span class="n">${cnt.get(c)}</span></button>`;
    $('#spCats').innerHTML = h;
    $('#spCatsT').textContent = t(S.mode === 'types' ? 'lt.cats' : 'sp.kind');
    $$('#spCats .lt-cat').forEach(b => b.onclick = () => { S.cat = b.dataset.c; S.limit = 400; renderSide(); renderTable(); renderPanel(); });
    const st = S.mode === 'types'
      ? [['all', 'lt.st.all'], ['att', 'sp.st.att'], ['cargo', 'sp.st.cargo'], ['dmg', 'sp.st.dmg'], ['hoard', 'sp.st.hoard'], ['warn', 'lt.st.warn'], ['chg', 'lt.st.chg']]
      : [['all', 'lt.st.all'], ['warn', 'lt.st.warn'], ['chg', 'lt.st.chg']];
    if (!st.some(x => x[0] === S.state)) S.state = 'all';
    $('#spState').innerHTML = st.map(([k, l]) => `<button class="lt-chip ${S.state === k ? 'on' : ''}" data-st="${k}">${t(l)}</button>`).join('');
    $$('#spState .lt-chip').forEach(b => b.onclick = () => { S.state = b.dataset.st; S.limit = 400; renderSide(); renderTable(); renderPanel(); });
  }
  $('#spQ').oninput = () => { S.q = $('#spQ').value; S.limit = 400; renderTable(); renderPanel(); };
  $('#spFile').onchange = () => { S.file = $('#spFile').value; S.cat = '*'; renderSide(); renderTable(); renderPanel(); };
  $$('#spMode button').forEach(b => b.onclick = () => setMode(b.dataset.m));
  function setMode(m, activeKey) {
    if (S.mode !== m) { S.mode = m; S.file = '*'; S.cat = '*'; S.state = 'all'; S.checked.clear(); S.active = null; S.q = ''; $('#spQ').value = ''; }
    if (activeKey) S.active = activeKey;
    renderAll();
  }

  function dmgText(n) {
    const d = (n.kids || []).find(k => k.tag === 'damage');
    return d ? `${pct(attr(d, 'min'))}–${pct(attr(d, 'max'))}%` : '';
  }
  function blockSummary(n, tag) {
    const bs = blocks(n).filter(b => b.tag === tag);
    if (!bs.length) return '<span class="dim">—</span>';
    const pres = bs.map(b => attr(b, 'preset')).filter(Boolean);
    const own = bs.length - pres.length;
    return (own ? `<span class="mono">${own}</span>` : '') + pres.slice(0, 2).map(p => ` <span class="lt-mini">${esc(p)}</span>`).join('') + (pres.length > 2 ? ` <span class="dim">+${pres.length - 2}</span>` : '');
  }

  let lastList = [];
  function renderTable() {
    const list = filtered(); lastList = list;
    const shown = list.slice(0, S.limit);
    const allOn = list.length > 0 && list.every(it => S.checked.has(key(it)));
    const ar = k => S.sort.k === k ? `<span class="ar">${S.sort.d > 0 ? '▲' : '▼'}</span>` : '';
    const types = S.mode === 'types', use = types ? null : presetUse();
    const cols = types
      ? [['name', 'lt.f.name'], ['cat', 'lt.f.category'], ['dmg', 'sp.f.damage', 1, 0, 1], ['att', 'sp.f.att'], ['cargo', 'sp.f.cargo']]
      : [['name', 'lt.f.name'], ['cat', 'sp.kind'], ['chance', 'sp.f.chance', 1], ['items', 'sp.f.items', 1], ['used', 'sp.f.used', 1]];
    let h = `<table><thead><tr><th style="width:28px"><input type="checkbox" id="spAll" ${allOn ? 'checked' : ''}></th>`
      + cols.map(([k, l, r, , ns]) => `<th class="${r ? 'r' : ''}" ${ns ? '' : `data-sort="${k}"`}>${t(l)} ${ar(k)}</th>`).join('') + '<th></th></tr></thead><tbody>';
    for (const it of shown) {
      const n = it.node, k = key(it), w = warnings(it);
      const cls = [S.active === k ? 'act' : '', changed(it) ? 'chg' : '', it._del ? 'del' : ''].join(' ');
      const hoard = (n.kids || []).some(x => x.tag === 'hoarder') ? ` <span class="lt-mini" title="${esc(t('sp.tip.hoarder'))}">hoarder</span>` : '';
      h += `<tr class="${cls}" data-k="${esc(k)}"><td><input type="checkbox" data-ck="${esc(k)}" ${S.checked.has(k) ? 'checked' : ''}></td>
        <td class="nm" ${kindOf(it) === 'types' ? `data-cls="${esc(nameOf(n))}" data-cat="${esc(catOf(it))}"` : `title="${esc(nameOf(n))}"`}>${esc(nameOf(n))}</td>`;
      if (types) {
        const c = catOf(it);
        h += `<td class="dim">${c ? esc(t('lt.c.' + c) !== 'lt.c.' + c ? t('lt.c.' + c) : c) : '—'}${hoard}</td><td class="r mono">${dmgText(n) || '<span class="dim">—</span>'}</td>
          <td class="us">${blockSummary(n, 'attachments')}</td><td class="us">${blockSummary(n, 'cargo')}</td>`;
      } else {
        const items = (n.kids || []).filter(x => x.tag === 'item').length;
        h += `<td><span class="lt-mini">${esc(t('sp.k.' + n.tag))}</span></td><td class="r mono">${attr(n, 'chance') != null ? pct(attr(n, 'chance')) + '%' : '—'}</td>
          <td class="r mono">${items}</td><td class="r mono">${(use.get(n.tag + ':' + nameOf(n)) || []).length}</td>`;
      }
      h += `<td>${w.length ? `<span class="lt-warn" title="${esc(w.join('\n'))}">${ic('alert')}</span>` : ''}</td></tr>`;
    }
    h += '</tbody></table>' + (list.length ? '' : `<div class="empty">${t('lt.none')}</div>`)
      + (list.length > shown.length ? `<div style="text-align:center;padding:10px"><button class="btn sm tonal" id="spMore">${t('lt.more', { n: list.length - shown.length })}</button></div>` : '');
    const box = $('#spTbl'), top = box.scrollTop; box.innerHTML = h; box.scrollTop = top;
    $('#spCount').textContent = t(types ? 'sp.count' : 'sp.countP', { n: list.length, s: S.checked.size });
    const more = $('#spMore'); if (more) more.onclick = () => { S.limit += 400; renderTable(); };
    $$('#spTbl th[data-sort]').forEach(th => th.onclick = () => { const k = th.dataset.sort; S.sort = { k, d: S.sort.k === k ? -S.sort.d : (k === 'name' || k === 'cat' ? 1 : -1) }; renderTable(); });
    $('#spAll').onchange = e => { for (const it of list) e.target.checked ? S.checked.add(key(it)) : S.checked.delete(key(it)); renderTable(); renderPanel(); };
    box.onclick = e => {
      const ck = e.target.closest('[data-ck]');
      if (ck) { ck.checked ? S.checked.add(ck.dataset.ck) : S.checked.delete(ck.dataset.ck); $('#spCount').textContent = t(types ? 'sp.count' : 'sp.countP', { n: list.length, s: S.checked.size }); renderPanel(); return; }
      const tr = e.target.closest('tr[data-k]'); if (!tr) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const k = tr.dataset.k; S.checked.has(k) ? S.checked.delete(k) : S.checked.add(k); renderTable(); renderPanel(); return; }
      S.active = tr.dataset.k; $$('#spTbl tr.act').forEach(x => x.classList.remove('act')); tr.classList.add('act');
      if (S.checked.size) { S.checked.clear(); renderTable(); }
      renderPanel();
    };
  }

  /* ---------------- right panel ---------------- */
  function renderPanel() {
    const p = $('#spPanel');
    if (S.checked.size) return renderBulk(p);
    const it = S.active && S.byKey.get(S.active);
    if (it && inMode(it)) return S.mode === 'types' ? renderType(p, it) : renderPreset(p, it);
    renderSummary(p);
  }

  function renderSummary(p) {
    p.dataset.k = '';
    const list = lastList, types = S.mode === 'types';
    const count = tag => list.filter(it => (it.node.kids || []).some(k => k.tag === tag)).length;
    p.innerHTML = `<h2>${t('lt.sumT')}</h2>
      <div class="ver" style="margin-bottom:14px">${types
        ? `<b>${t('sp.sum.types')}</b><span>${list.length}</span><b>${t('sp.st.att')}</b><span>${count('attachments')}</span><b>${t('sp.st.cargo')}</b><span>${count('cargo')}</span><b>${t('sp.st.dmg')}</b><span>${count('damage')}</span>`
        : `<b>${t('sp.sum.presets')}</b><span>${list.length}</span>`}</div>
      <div class="note info mt">${ic('info')}<span>${t(types ? 'sp.howto' : 'sp.howtoP')}</span></div>`;
  }

  const chanceInput = (v, data, ph) => `<span class="sp-pct"><input type="number" min="0" max="100" step="1" ${data} value="${v == null ? '' : pct(v)}" placeholder="${ph || ''}"><i>%</i></span>`;

  function itemsHtml(list, path) {
    return list.map((x, i) => {
      if (x.tag == null) return `<div class="sp-it sp-cm"><span title="${esc(t('sp.comment'))}">// ${esc((x.text || '').trim())}</span><button class="x" data-del="${path}.${i}" title="${esc(t('b.delete'))}">${ic('trash')}</button></div>`;
      if (x.tag !== 'item') return `<div class="sp-it sp-cm"><span class="mono">&lt;${esc(x.tag)}&gt;</span></div>`;
      return `<div class="sp-it"><input type="text" list="spClasses" spellcheck="false" data-iname="${path}.${i}" value="${esc(attr(x, 'name') || '')}">${chanceInput(attr(x, 'chance'), `data-ich="${path}.${i}"`, t('sp.noChance'))}<button class="x" data-del="${path}.${i}" title="${esc(t('b.delete'))}">${ic('trash')}</button></div>`;
    }).join('');
  }

  function renderType(p, it) {
    const n = it.node, w = warnings(it), chg = changed(it), P = presets();
    const li = lootInfo(nameOf(n)), dmg = (n.kids || []).find(k => k.tag === 'damage');
    const hoard = (n.kids || []).some(k => k.tag === 'hoarder');
    const tags = (n.kids || []).filter(k => k.tag === 'tag').map(k => attr(k, 'name'));
    const others = S.items.filter(x => x !== it && !x._del && kindOf(x) === 'types' && nameOf(x.node) === nameOf(n) && x.file !== it.file).map(x => x.file);
    let h = `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0;color:var(--text);font-size:15px;font-family:var(--mono);overflow:hidden;text-overflow:ellipsis" data-cls="${esc(nameOf(n))}" data-cat="${esc(catOf(it))}">${esc(nameOf(n))}</h2>${chg ? `<span class="tag info">${t(it._add ? 'lt.added' : it._del ? 'lt.deleted' : 'lt.changed')}</span>` : ''}</div>
      <div class="dim" style="font-size:12px;margin:4px 0 10px">${esc(it.file)}${li ? ` · ${esc(li[0] ? (t('lt.c.' + li[0]) !== 'lt.c.' + li[0] ? t('lt.c.' + li[0]) : li[0]) : t('lt.c.none'))} · nominal ${li[1] ?? '—'}` : ' · ' + t('sp.notInTypes')}${others.length ? ' · ' + t('sp.alsoIn', { f: others.join(', ') }) : ''}</div>
      ${w.length ? `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${w.map(esc).join('<br>')}</span></div>` : ''}
      <div class="grp" style="margin-top:0"><label><input type="checkbox" id="spDmgOn" ${dmg ? 'checked' : ''}> ${t('sp.f.damage')}<span class="tip" data-tip="${esc(t('sp.tip.damage'))}">?</span></label>
        ${dmg ? `<div class="row" style="gap:6px;flex-wrap:nowrap"><span class="dim" style="font-size:12px">${t('sp.from')}</span>${chanceInput(attr(dmg, 'min'), 'data-dmg="min"')}<span class="dim" style="font-size:12px">${t('sp.to')}</span>${chanceInput(attr(dmg, 'max'), 'data-dmg="max"')}</div>` : ''}</div>
      <div class="grp"><label class="row" style="gap:6px;margin:0"><input type="checkbox" id="spHoard" ${hoard ? 'checked' : ''}> hoarder<span class="tip" data-tip="${esc(t('sp.tip.hoarder'))}">?</span></label></div>
      ${tags.length ? `<div class="grp"><label>${t('lt.f.tag')}</label><div class="lt-chips">${tags.map(g => `<span class="lt-chip on">${esc(g)}</span>`).join('')}</div></div>` : ''}
      <div class="grp"><label>${t('sp.blocks')}<span class="tip" data-tip="${esc(t('sp.tip.blocks'))}">?</span></label>`;
    const kids = n.kids || [];
    kids.forEach((b, bi) => {
      if (b.tag !== 'attachments' && b.tag !== 'cargo') {
        if (b.tag == null) h += `<div class="sp-it sp-cm" style="margin:6px 0"><span>// ${esc((b.text || '').trim())}</span><button class="x" data-del="${bi}" title="${esc(t('b.delete'))}">${ic('trash')}</button></div>`;
        return;
      }
      const pr = attr(b, 'preset'), list = [...P[b.tag].keys()].sort((a, b) => a.localeCompare(b));
      const pv = pr && P[b.tag].get(pr);
      h += `<div class="sp-blk ${b.tag}"><div class="hd"><b>${t('sp.k.' + b.tag)}</b>`
        + (pr != null
          ? `<select data-preset="${bi}">${[...new Set([...list, pr])].map(x => `<option ${x === pr ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`
          : `<span class="dim" style="font-size:12px">${t('sp.chance')}</span>${chanceInput(attr(b, 'chance'), `data-bch="${bi}"`, '100')}<span style="flex:1"></span>`)
        + `<button class="x up" data-mv="${bi}:-1" title="${esc(t('sp.up'))}" ${bi === 0 ? 'disabled' : ''}>▲</button><button class="x up" data-mv="${bi}:1" title="${esc(t('sp.down'))}" ${bi === kids.length - 1 ? 'disabled' : ''}>▼</button><button class="x" data-del="${bi}" title="${esc(t('b.delete'))}">${ic('trash')}</button></div>`;
      if (pr != null) {
        const pn = pv ? pv.node : null;
        h += pn ? `<div class="sp-pv">${pn.kids.filter(x => x.tag === 'item').slice(0, 8).map(x => `<span data-cls="${esc(attr(x, 'name'))}">${esc(attr(x, 'name'))}${attr(x, 'chance') != null ? ` <i>${pct(attr(x, 'chance'))}%</i>` : ''}</span>`).join('')}${pn.kids.filter(x => x.tag === 'item').length > 8 ? `<span class="dim">+${pn.kids.filter(x => x.tag === 'item').length - 8}</span>` : ''}
          <button class="btn sm text" data-open="${esc(key(pv))}">${t('sp.openPreset')}</button></div>` : '';
      } else {
        h += itemsHtml(b.kids || [], String(bi)) + `<button class="btn sm text" data-additem="${bi}" style="margin-top:4px">${ic('plus')}<span>${t('sp.addItem')}</span></button>`;
      }
      h += '</div>';
    });
    h += `<div class="row" style="gap:6px;margin-top:8px">
        <button class="btn sm" data-addb="attachments">${ic('plus')}<span>${t('sp.k.attachments')}</span></button>
        <button class="btn sm" data-addb="cargo">${ic('plus')}<span>${t('sp.k.cargo')}</span></button>
        <button class="btn sm" data-addp="attachments">${ic('plus')}<span>${t('sp.presetOf', { k: t('sp.k.attachments') })}</span></button>
        <button class="btn sm" data-addp="cargo">${ic('plus')}<span>${t('sp.presetOf', { k: t('sp.k.cargo') })}</span></button></div></div>
      <div class="row mt" style="gap:6px">
        ${chg ? `<button class="btn sm" id="spRevert">${ic('restore')}<span>${t('lt.revert')}</span></button>` : ''}
        <button class="btn sm" id="spDup">${ic('plus')}<span>${t('lt.duplicate')}</span></button>
        <span style="flex:1"></span>
        ${it._del ? '' : `<button class="btn sm text" id="spDel" style="color:var(--err)">${ic('trash')}<span>${t('b.delete')}</span></button>`}
      </div>`;
    const top = p.dataset.k === key(it) ? p.scrollTop : 0; p.innerHTML = h; p.scrollTop = top; p.dataset.k = key(it);
    bindCommon(p, it);
    const after = () => { renderTable(); renderBar(); renderPanel(); };
    $('#spDmgOn').onchange = e => { edit(it, x => { if (e.target.checked) { x.kids.unshift(el('damage', [['min', '0.00'], ['max', '0.50']])); } else x.kids = x.kids.filter(k => k.tag !== 'damage'); }); after(); };
    $$('#spPanel [data-dmg]').forEach(i => i.onchange = () => { const v = fromPct(i.value); if (v == null) { i.value = pct(attr(dmg, i.dataset.dmg)); return; } edit(it, x => setAttr(x.kids.find(k => k.tag === 'damage'), i.dataset.dmg, v)); after(); });
    $('#spHoard').onchange = e => { edit(it, x => { if (e.target.checked) x.kids.unshift(el('hoarder')); else x.kids = x.kids.filter(k => k.tag !== 'hoarder'); }); after(); };
    $$('#spPanel [data-bch]').forEach(i => i.onchange = () => { const v = i.value.trim() === '' ? null : fromPct(i.value); edit(it, x => setAttr(x.kids[+i.dataset.bch], 'chance', v)); after(); });
    $$('#spPanel [data-preset]').forEach(s => s.onchange = () => { edit(it, x => setAttr(x.kids[+s.dataset.preset], 'preset', s.value)); after(); });
    $$('#spPanel [data-mv]').forEach(b => b.onclick = () => { const [i, d] = b.dataset.mv.split(':').map(Number); edit(it, x => { const j = i + d; if (j < 0 || j >= x.kids.length) return; [x.kids[i], x.kids[j]] = [x.kids[j], x.kids[i]]; }); after(); });
    $$('#spPanel [data-addb]').forEach(b => b.onclick = () => { edit(it, x => x.kids.push(el(b.dataset.addb, [['chance', '0.50']], [el('item', [['name', ''], ['chance', '1.00']])]))); after(); focusLast(); });
    $$('#spPanel [data-addp]').forEach(b => b.onclick = () => {
      const list = [...P[b.dataset.addp].keys()].sort((a, b) => a.localeCompare(b));
      if (!list.length) { toast(t('sp.noPresets'), 'err'); return; }
      edit(it, x => x.kids.push(el(b.dataset.addp, [['preset', list[0]]]))); after();
    });
    $$('#spPanel [data-open]').forEach(b => b.onclick = () => setMode('presets', b.dataset.open));
    const rv = $('#spRevert'); if (rv) rv.onclick = () => { revert(it); after(); };
    $('#spDup').onclick = () => newNode(it);
    const dl = $('#spDel'); if (dl) dl.onclick = () => { if (it._add) revert(it); else edit(it, (x, w) => w._del = true); after(); };
  }

  function renderPreset(p, it) {
    const n = it.node, w = warnings(it), chg = changed(it);
    const users = presetUse().get(n.tag + ':' + nameOf(n)) || [];
    let h = `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0;color:var(--text);font-size:15px;font-family:var(--mono)">${esc(nameOf(n))}</h2>${chg ? `<span class="tag info">${t(it._add ? 'lt.added' : it._del ? 'lt.deleted' : 'lt.changed')}</span>` : ''}</div>
      <div class="dim" style="font-size:12px;margin:4px 0 10px">${esc(it.file)} · ${t('sp.k.' + n.tag)}</div>
      ${w.length ? `<div class="note" style="margin-bottom:12px">${ic('alert')}<span>${w.map(esc).join('<br>')}</span></div>` : ''}
      <div class="sp-blk ${n.tag}"><div class="hd"><span class="dim" style="font-size:12px">${t('sp.chance')}</span>${chanceInput(attr(n, 'chance'), 'data-bch="-1"', '100')}<span class="tip" data-tip="${esc(t('sp.tip.blocks'))}">?</span></div>
        ${itemsHtml(n.kids || [], 'r')}<button class="btn sm text" data-additem="r" style="margin-top:4px">${ic('plus')}<span>${t('sp.addItem')}</span></button></div>
      <div class="grp"><label>${t('sp.usedBy', { n: users.length })}</label><div class="lt-chips">${users.slice(0, 60).map(u => `<button class="lt-chip" data-user="${esc(key(u))}">${esc(nameOf(u.node))}</button>`).join('')}${users.length > 60 ? `<span class="dim">+${users.length - 60}</span>` : ''}</div></div>
      <div class="row mt" style="gap:6px">
        ${chg ? `<button class="btn sm" id="spRevert">${ic('restore')}<span>${t('lt.revert')}</span></button>` : ''}
        <button class="btn sm" id="spDup">${ic('plus')}<span>${t('lt.duplicate')}</span></button>
        <span style="flex:1"></span>
        ${it._del ? '' : `<button class="btn sm text" id="spDel" style="color:var(--err)">${ic('trash')}<span>${t('b.delete')}</span></button>`}
      </div>`;
    const top = p.dataset.k === key(it) ? p.scrollTop : 0; p.innerHTML = h; p.scrollTop = top; p.dataset.k = key(it);
    bindCommon(p, it);
    const after = () => { renderTable(); renderBar(); renderPanel(); };
    $('#spPanel [data-bch]').onchange = e => { const v = e.target.value.trim() === '' ? null : fromPct(e.target.value); edit(it, x => setAttr(x, 'chance', v)); after(); };
    $$('#spPanel [data-user]').forEach(b => b.onclick = () => setMode('types', b.dataset.user));
    const rv = $('#spRevert'); if (rv) rv.onclick = () => { revert(it); after(); };
    $('#spDup').onclick = () => newNode(it);
    const dl = $('#spDel'); if (dl) dl.onclick = async () => {
      if (users.length && !await confirmBox(t('sp.delUsedQ'), t('sp.delUsedD', { n: users.length }), t('b.delete'), true)) return;
      if (it._add) revert(it); else edit(it, (x, w) => w._del = true); after();
    };
  }

  // paths: "2.1" = kids[2].kids[1] of a type; "r.1" = kids[1] of a preset; "3" = kids[3]
  function at(node, path) {
    const parts = String(path).split('.'); let parent = node, i;
    if (parts[0] === 'r') parts.shift();
    for (let k = 0; k < parts.length - 1; k++) parent = parent.kids[+parts[k]];
    i = +parts[parts.length - 1];
    return { parent, i };
  }
  function bindCommon(p, it) {
    const after = () => { renderTable(); renderBar(); renderPanel(); };
    $$('#spPanel [data-iname]').forEach(inp => inp.onchange = () => {
      const v = inp.value.trim();
      if (!/^[A-Za-z0-9_.\-]+$/.test(v)) { toast(t('lt.badName'), 'err'); const { parent, i } = at(it.node, inp.dataset.iname); inp.value = attr(parent.kids[i], 'name') || ''; return; }
      edit(it, x => { const { parent, i } = at(x, inp.dataset.iname); setAttr(parent.kids[i], 'name', v); }); renderTable(); renderBar();
      if (warnings(it).length || $('#spPanel .note')) after();
    });
    $$('#spPanel [data-ich]').forEach(inp => inp.onchange = () => {
      const v = inp.value.trim() === '' ? null : fromPct(inp.value);
      edit(it, x => { const { parent, i } = at(x, inp.dataset.ich); setAttr(parent.kids[i], 'chance', v); }); renderTable(); renderBar();
    });
    $$('#spPanel [data-del]').forEach(b => b.onclick = () => { edit(it, x => { const { parent, i } = at(x, b.dataset.del); parent.kids.splice(i, 1); }); after(); });
    $$('#spPanel [data-additem]').forEach(b => b.onclick = () => {
      edit(it, x => { const blk = b.dataset.additem === 'r' ? x : x.kids[+b.dataset.additem]; blk.kids = blk.kids || []; blk.kids.push(el('item', [['name', ''], ['chance', '0.50']])); });
      after(); focusLast();
    });
  }
  function focusLast() {
    setTimeout(() => { const ins = $$('#spPanel [data-iname]').filter(i => !i.value); const last = ins[ins.length - 1]; if (last) { last.scrollIntoView({ block: 'nearest' }); last.focus(); } }, 30);
  }

  /* ---------------- bulk ---------------- */
  function renderBulk(p) {
    p.dataset.k = '';
    const sel = S.items.filter(it => S.checked.has(key(it)));
    const types = S.mode === 'types', P = presets();
    p.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0;color:var(--text);font-size:15px">${t('lt.bulkT', { n: sel.length })}</h2><button class="btn sm text" id="sbClr">${t('lt.unselect')}</button></div>
      <p class="dim" style="font-size:12.5px;margin:6px 0 4px">${t('lt.bulkHint')}</p>
      <div class="lt-bulk">
        ${types ? `<div class="blk"><label>${t('sp.f.damage')}</label>
          <div class="row" style="gap:6px;flex-wrap:nowrap">${chanceInput('0', 'id="sbMin"')}<span class="dim">–</span>${chanceInput('0.5', 'id="sbMax"')}<button class="btn sm filled" id="sbDmg">${t('lt.apply')}</button></div>
          <button class="btn sm text" id="sbDmgOff" style="margin-top:6px">${t('sp.dmgOff')}</button></div>
        <div class="blk"><label>${t('sp.b.preset')}</label>
          <div class="row" style="gap:6px;flex-wrap:nowrap"><select id="sbPk" style="width:110px"><option value="cargo">${t('sp.k.cargo')}</option><option value="attachments">${t('sp.k.attachments')}</option></select><select id="sbP" style="flex:1;min-width:0"></select></div>
          <div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" id="sbPAdd">${t('lt.addTo')}</button><button class="btn sm" id="sbPDel">${t('lt.removeFrom')}</button></div></div>` : `
        <div class="blk"><label>${t('sp.chance')}</label><div class="row" style="gap:6px;flex-wrap:nowrap">${chanceInput('0.5', 'id="sbCh"')}<button class="btn sm filled" id="sbChGo">${t('lt.apply')}</button></div></div>`}
        <div class="blk row" style="gap:6px"><button class="btn sm" id="sbRevert">${ic('restore')}<span>${t('lt.revertSel')}</span></button><span style="flex:1"></span><button class="btn sm text" id="sbDel" style="color:var(--err)">${ic('trash')}<span>${t('lt.delSel')}</span></button></div>
      </div>`;
    const done = n => { toast(t('lt.applied', { n }), 'ok'); renderTable(); renderBar(); renderPanel(); };
    const each = fn => { let n = 0; for (const it of sel) { if (it._del) continue; const b = JSON.stringify(it.node); edit(it, fn); if (JSON.stringify(it.node) !== b) n++; } done(n); };
    $('#sbClr').onclick = () => { S.checked.clear(); renderTable(); renderPanel(); };
    if (types) {
      const fill = () => { $('#sbP').innerHTML = [...P[$('#sbPk').value].keys()].sort((a, b) => a.localeCompare(b)).map(x => `<option>${esc(x)}</option>`).join(''); };
      fill(); $('#sbPk').onchange = fill;
      $('#sbDmg').onclick = () => {
        const a = fromPct($('#sbMin').value), b = fromPct($('#sbMax').value); if (a == null || b == null) return;
        each(x => { let d = x.kids.find(k => k.tag === 'damage'); if (!d) { d = el('damage'); x.kids.unshift(d); } setAttr(d, 'min', a); setAttr(d, 'max', b); });
      };
      $('#sbDmgOff').onclick = () => each(x => { x.kids = x.kids.filter(k => k.tag !== 'damage'); });
      $('#sbPAdd').onclick = () => { const k = $('#sbPk').value, v = $('#sbP').value; if (!v) return; each(x => { if (!x.kids.some(b => b.tag === k && attr(b, 'preset') === v)) x.kids.push(el(k, [['preset', v]])); }); };
      $('#sbPDel').onclick = () => { const k = $('#sbPk').value, v = $('#sbP').value; each(x => { x.kids = x.kids.filter(b => !(b.tag === k && attr(b, 'preset') === v)); }); };
    } else {
      $('#sbChGo').onclick = () => { const v = fromPct($('#sbCh').value); if (v == null) return; each(x => setAttr(x, 'chance', v)); };
    }
    $('#sbRevert').onclick = () => { for (const it of sel) if (changed(it)) revert(it); done(sel.length); };
    $('#sbDel').onclick = async () => {
      if (!await confirmBox(t('lt.delQ', { n: sel.length }), t('lt.delD'), t('b.delete'), true)) return;
      for (const it of sel) { if (it._add) revert(it); else edit(it, (x, w) => w._del = true); }
      done(sel.length);
    };
  }

  /* ---------------- new / duplicate ---------------- */
  async function newNode(from) {
    const types = S.mode === 'types';
    const files = S.data.files.filter(f => f.kind === S.mode && !f.errors.length);
    if (!files.length) { toast(t('sp.noFile'), 'err'); return; }
    const ok = await modal({
      title: t(from ? 'lt.duplicate' : types ? 'sp.new' : 'sp.newPreset'), yes: t('lt.create'), body: `<div class="form" style="grid-template-columns:1fr">
        <div class="field"><label>${t('lt.f.name')}</label><input type="text" id="snName" list="${types ? 'spClasses' : ''}" spellcheck="false" style="font-family:var(--mono)" value="${from ? esc(nameOf(from.node)) + (types ? '' : 'Copy') : ''}"><span class="hint">${t(types ? 'sp.nameHint' : 'sp.nameHintP')}</span></div>
        ${!types && !from ? `<div class="field"><label>${t('sp.kind')}</label><select id="snKind"><option value="cargo">${t('sp.k.cargo')}</option><option value="attachments">${t('sp.k.attachments')}</option></select></div>` : ''}
        <div class="field"><label>${t('lt.file')}</label><select id="snFile">${files.map(f => `<option value="${esc(f.id)}" ${(from ? from.file : S.file) === f.id ? 'selected' : ''}>${esc(f.rel)}</option>`).join('')}</select></div></div>`,
      onOpen: () => setTimeout(() => $('#snName').focus(), 50),
    });
    if (!ok) return;
    const name = $('#snName').value.trim(), file = $('#snFile').value;
    if (!/^[A-Za-z0-9_.\-]+$/.test(name)) { toast(t('lt.badName'), 'err'); return; }
    const tag = types ? 'type' : from ? from.node.tag : $('#snKind').value;
    if (S.items.some(it => !it._del && it.file === file && it.node.tag === tag && nameOf(it.node) === name)) { toast(t(types ? 'sp.exists' : 'sp.existsP'), 'err'); return; }
    let node;
    if (from) { node = clone(from.node); const strip = x => { x.id = null; (x.kids || []).forEach(strip); }; strip(node); setAttr(node, 'name', name); }
    else node = types ? el('type', [['name', name]]) : el(tag, [['chance', '1.00'], ['name', name]]);
    const it = { file, idx: null, seq: ++S.seq, node, _add: true };
    S.items.push(it); S.byKey.set(key(it), it);
    S.active = key(it); S.checked.clear(); S.q = name; $('#spQ').value = name; S.cat = '*'; S.file = '*';
    renderAll();
  }
  $('#spNew').onclick = () => newNode(null);

  /* ---------------- save bar ---------------- */
  function renderBar() {
    const n = dirtyList().length;
    $('#spDirty').textContent = n ? t('st.dirty', { n }) : t('st.clean');
    $('#spDirty').style.color = n ? 'var(--primary)' : '';
    $('#spSave').disabled = $('#spDiscard').disabled = !n;
    $('#spRunNote').textContent = n && S.data && S.data.running ? t('lt.runNote') : '';
    const bd = $('#bdSpawn'); if (bd && S.data) bd.style.display = S.items.some(it => !it._del && warnings(it).length) ? '' : 'none'; if (bd) bd.title = t('nav.spWarn');
  }
  $('#spDiscard').onclick = async () => {
    if (!await confirmBox(t('lt.discardQ'), t('lt.discardD', { n: dirtyList().length }), t('lt.discard'), true)) return;
    load(true);
  };
  $('#spSave').onclick = async () => {
    const list = dirtyList(); if (!list.length) return;
    for (const it of list) if (!it._del && JSON.stringify(it.node).includes('"name",""')) { toast(t('sp.emptyName', { n: nameOf(it.node) }), 'err'); S.active = key(it); renderPanel(); return; }
    const changes = list.map(it => ({ file: it.file, idx: it.idx, name: nameOf((S.orig.get(key(it)) || it).node), node: it._del ? null : it.node, delete: !!it._del }));
    const versions = Object.fromEntries(S.data.files.map(f => [f.id, f.version]));
    $('#spSave').disabled = true;
    try {
      const r = await api('/api/spawnable/save', { versions, changes });
      toast(t('lt.saved', { n: r.saved }) + (r.running ? ' ' + t('lt.runNote') : ''), 'ok');
      // new elements get their places in the file now: show the saved one again
      const act = S.active && S.byKey.get(S.active), actName = act && act.idx == null ? [act.file, act.node.tag, nameOf(act.node)] : null;
      await load(true);
      if (actName) { const f = S.items.filter(x => x.file === actName[0] && x.node.tag === actName[1] && nameOf(x.node) === actName[2]).pop(); if (f) { S.active = key(f); renderAll(); } }
    } catch (e) {
      toast(e.message, 'err'); renderBar();
      if (/changed outside|змінено поза/i.test(e.message) && await confirmBox(t('lt.conflictQ'), t('lt.conflictD'), t('lt.reload'), true)) load(false);
    }
  };
  $('#spReload').onclick = async () => {
    if (dirtyList().length && !await confirmBox(t('lt.discardQ'), t('lt.discardD', { n: dirtyList().length }), t('lt.reload'), true)) return;
    load(true);
  };

  /* ---------------- history ---------------- */
  $('#spHistory').onclick = async () => {
    let h; try { h = await api('/api/spawnable/history'); } catch (e) { toast(e.message, 'err'); return; }
    const body = h.length ? `<p class="dim" style="font-size:12.5px;margin:0 0 10px">${t('lt.histHint')}</p><table><thead><tr><th>${t('lt.file')}</th><th>${t('lt.when')}</th><th class="r">${t('lt.size')}</th><th></th></tr></thead><tbody>${h.map(x => `<tr><td class="mono">${esc(x.file)}</td><td class="mono">${fmtDate(x.time)}</td><td class="r mono">${fmtBytes(x.size)}</td><td class="r"><button class="btn sm tonal" data-hr="${esc(x.name)}">${ic('restore')}<span>${t('b.restore')}</span></button></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${t('lt.histNone')}</div>`;
    modal({
      title: t('lt.history'), body, no: t('b.close'), wide: true, onOpen: () => $$('[data-hr]').forEach(b => b.onclick = async () => {
        if (dirtyList().length) { toast(t('lt.saveFirst'), 'err'); return; }
        if (!await confirmBox(t('lt.restoreQ'), `<span class="mono">${esc(b.dataset.hr)}</span><br>${t('lt.restoreD')}`, t('b.restore'), true)) return;
        try { toast(msgOf(await api('/api/spawnable/restore', { name: b.dataset.hr })), 'ok'); load(true); } catch (e) { toast(e.message, 'err'); }
      }),
    });
  };

  /* ---------------- integration ---------------- */
  window.vanillaMount('#spVan', ['spawnable', 'presets'], () => load(true), () => S.data && dirtyList().length);
  $('#nav button[data-view="spawnable"]').addEventListener('click', () => { if (!S.data) load(); });
  window.addEventListener('beforeunload', e => { if (S.data && dirtyList().length) { e.preventDefault(); e.returnValue = ''; } });
  const prevLang = window.navLangChanged;
  window.navLangChanged = () => { if (prevLang) prevLang(); if (S.data) renderAll(); };
  try { if (localStorage.getItem('warden.view') === 'spawnable') load(); } catch (e) { }
})();
