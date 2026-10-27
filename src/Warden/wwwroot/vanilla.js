// Warden - vanilla updates for events, item contents and presets (the loot has its own dialog in loot.js)
'use strict';
(() => {
  // line diff: lines of a that are not in b (by content, in order)
  function marks(a, b) {
    const left = (a || '').split('\n'), right = (b || '').split('\n');
    const count = new Map(); right.forEach(l => count.set(l.trim(), (count.get(l.trim()) || 0) + 1));
    return left.map(l => { const k = l.trim(), n = count.get(k) || 0; if (n) { count.set(k, n - 1); return [l, false]; } return [l, true]; });
  }
  const pre = (rows, cls) => `<pre class="vd-pre">${rows.map(([l, ch]) => ch ? `<span class="${cls}">${esc(l)}</span>` : esc(l)).join('\n')}</pre>`;
  function details(c) {
    if (c.kind === 'new') return `<div class="vd-cmp one"><div><b>${t('vd.vanilla')}</b>${pre(marks(c.vanilla, ''), 'add')}</div></div>`;
    return `<div class="vd-cmp"><div><b>${t(c.kind === 'conflict' ? 'vd.yoursNow' : 'vd.current')}</b>${pre(marks(c.mine, c.vanilla), 'del')}</div><div><b>${t('vd.vanilla')}</b>${pre(marks(c.vanilla, c.mine), 'add')}</div></div>`;
  }

  /** kind: events | spawnable | presets. after(): reload the page that opened it. */
  window.vanillaOpen = async (kind, after, dirty) => {
    if (dirty) { toast(t('lt.saveFirst'), 'err'); return; }
    let list; try { list = await api('/api/vanilla/' + kind); } catch (e) { toast(e.message, 'err'); return; }
    if (!list.length) { toast(t('lt.vanillaNone'), 'ok'); if (after) after(); pollStatus && pollStatus(); return; }
    const grp = k => list.filter(c => c.kind === k);
    const label = n => kind === 'presets' ? n.replace(/^(cargo|attachments):/, (m, k) => t('sp.k.' + k) + ': ') : n;
    const rows = (k, on) => grp(k).map((c, i) => `<div class="vd-row2"><label><input type="checkbox" data-vn="${esc(c.name)}" ${on ? 'checked' : ''}><span class="nm">${esc(label(c.name))}</span></label>
        <button class="btn sm text" data-vx="${esc(k)}:${i}">${t('vd.show')}</button><div class="vd-x" id="vdx-${esc(k)}-${i}" style="display:none"></div></div>`).join('');
    const sect = (k, on) => grp(k).length ? `<div class="vd-grp">${t('vd.g.' + k)} (${grp(k).length})</div><div class="dim" style="font-size:12px;margin-bottom:4px">${t('vd.' + kind + '.' + k + 'D')}</div>${rows(k, on)}` : '';
    const body = `<div class="vd-list">${sect('new', true)}${sect('update', true)}${sect('conflict', false)}</div>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn sm text" id="vdNone">${t('lt.vd.none')}</button><button class="btn sm text" id="vdAll">${t('lt.vd.all')}</button><button class="btn sm" id="vdSkip">${t('lt.vd.skip')}</button></div>`;
    const picked = () => $$('[data-vn]').filter(x => x.checked).map(x => x.dataset.vn);
    let skipped = false;
    const ok = await modal({
      title: t('vd.' + kind + '.title'), body, yes: t('lt.vd.apply'), wide: true, onOpen: () => {
        $('#vdAll').onclick = () => $$('[data-vn]').forEach(x => x.checked = true);
        $('#vdNone').onclick = () => $$('[data-vn]').forEach(x => x.checked = false);
        $$('[data-vx]').forEach(b => b.onclick = () => {
          const [k, i] = b.dataset.vx.split(':'), box = $(`#vdx-${k}-${i}`);
          if (!box.innerHTML) box.innerHTML = details(grp(k)[+i]);
          const open = box.style.display === 'none'; box.style.display = open ? '' : 'none'; b.textContent = t(open ? 'vd.hide' : 'vd.show');
        });
        $('#vdSkip').onclick = async () => {
          const names = picked(); if (!names.length) return;
          try { const r = await api(`/api/vanilla/${kind}/apply`, { names, skip: true }); toast(t('lt.vd.skipped', { n: r.n }), 'ok'); skipped = true; $('#mNo').click(); } catch (e) { toast(e.message, 'err'); }
        };
      },
    });
    if (ok) {
      const names = picked();
      if (names.length) {
        try { const r = await api(`/api/vanilla/${kind}/apply`, { names }); toast(t('lt.vd.applied', { n: r.n }) + (status && status.server ? ' ' + t('lt.runNote') : ''), 'ok'); } catch (e) { toast(e.message, 'err'); }
      }
    }
    if (ok || skipped) { if (after) after(); if (typeof pollStatus === 'function') pollStatus(); }
  };

  /** A notice for a page: "vanilla has N changes [Review]" for the given kinds, or ''. */
  window.vanillaNote = (kinds, stack) => {
    const s = typeof status !== 'undefined' ? status : null;
    if (!s || s.vanillaMission || !s.vanillaMore) return '';
    const parts = kinds.filter(k => s.vanillaMore[k] > 0);
    if (!parts.length) return '';
    const text = t('vd.note', { w: parts.map(k => t('vd.k.' + k) + ': ' + s.vanillaMore[k]).join(', ') });
    const btns = parts.map(k => `<button class="btn sm filled" data-van="${k}">${t('vd.review', { k: t('vd.k.' + k) })}</button>`).join('');
    if (stack) return `<div class="note info">${ic('cloud')}<span>${text}</span></div><div class="row mt" style="gap:6px;flex-wrap:wrap">${btns}</div>`;
    return `<div class="note info" style="margin-bottom:12px">${ic('cloud')}<span>${text}</span><span class="sp" style="flex:1"></span>${btns}</div>`;
  };

  // pages mount a notice box: it follows the status (counts refresh every minute on the server)
  const mounts = [];
  window.vanillaMount = (sel, kinds, after, dirty) => mounts.push({ sel, kinds, after, dirty });
  function refresh() {
    for (const m of mounts) {
      const el = $(m.sel); if (!el) continue;
      const h = window.vanillaNote(m.kinds);
      if (el.dataset.h === h) continue;
      el.dataset.h = h; el.innerHTML = h;
      el.querySelectorAll('[data-van]').forEach(b => b.onclick = () => window.vanillaOpen(b.dataset.van, m.after, m.dirty && m.dirty()));
    }
  }
  window.vanillaRefresh = refresh;
  const prev = window.onStatusNav;
  window.onStatusNav = s => { if (prev) prev(s); refresh(); };
})();
