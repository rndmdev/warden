// Warden - item tooltip: hover a class name ([data-cls]) to see the in-game name, description, weight, size and a picture
'use strict';
(() => {
  const info = new Map();   // class -> ItemInfo | null
  const imgs = new Map();   // class -> { url, from } | null | Promise
  let state = null, cur = null, timer = null, pending = null;
  const pop = document.createElement('div');
  pop.id = 'itemTip';
  document.body.appendChild(pop);

  async function getInfo(cls) {
    if (info.has(cls) && state === 'ready') return info.get(cls);
    try {
      const r = await api('/api/items/info?c=' + encodeURIComponent(cls));
      state = r.state;
      for (const [k, v] of Object.entries(r.items || {})) if (v || r.state === 'ready') info.set(k, v);
      return r.items ? r.items[cls] : null;
    } catch (e) { return null; }
  }
  function getImg(cls) {
    if (imgs.has(cls)) return imgs.get(cls);
    const p = fetch('/api/items/img/' + encodeURIComponent(cls), { headers: { 'X-Warden-Token': TOKEN } })
      .then(async r => r.ok ? { url: URL.createObjectURL(await r.blob()), from: r.headers.get('X-Image-From') } : null)
      .catch(() => null)
      .then(v => { imgs.set(cls, v); return v; });
    imgs.set(cls, p);
    return p;
  }

  const kindLabel = (i, cat) => {
    const c = cat && t('lt.c.' + cat) !== 'lt.c.' + cat ? t('lt.c.' + cat) : null;
    return c || t('it.k.' + (i.kind || 'vehicles'));
  };
  const row = (k, v) => v == null || v === '' ? '' : `<div class="r"><span>${k}</span><b>${v}</b></div>`;
  function render(cls, i, img, cat) {
    const imgHtml = img === undefined ? `<div class="im load"><span class="spin">${ic('spin')}</span></div>`
      : img ? `<div class="im"><img src="${img.url}" alt="">${img.from === 'wiki' ? '<span class="src">dayz.wiki.gg</span>' : ''}</div>` : '';
    if (!i) {
      pop.innerHTML = imgHtml + `<div class="hd"><b class="mono">${esc(cls)}</b></div><div class="ds">${t(state === 'building' ? 'it.building' : state === 'noserver' ? 'it.noServer' : 'it.unknown')}</div>`;
      return;
    }
    const kg = i.weight != null ? (i.weight >= 1000 ? String(parseFloat((i.weight / 1000).toFixed(2))) + ' ' + t('it.kg') : i.weight + ' ' + t('it.g')) : null;
    pop.innerHTML = imgHtml + `<div class="hd"><b>${esc(i.name || cls)}</b>${i.name && i.name !== cls ? `<span class="mono">${esc(cls)}</span>` : ''}</div>
      ${i.desc ? `<div class="ds">${esc(i.desc)}</div>` : ''}
      <div class="rows">${row(t('it.type'), esc(kindLabel(i, cat)))}${row(t('it.weight'), i.weight ? kg : null)}${row(t('it.size'), i.w ? `${i.w} × ${i.h}` : null)}
        ${row(t('it.capacity'), i.capacity)}${row(t('it.ammo'), i.ammo ? esc(i.ammo.join(', ')) : null)}${row(t('it.mags'), i.mags ? esc(i.mags.slice(0, 4).join(', ')) + (i.mags.length > 4 ? ' …' : '') : null)}
        ${row(t('it.source'), esc(i.source === 'DayZ' ? t('it.vanilla') : i.source))}</div>`;
  }
  function place(el) {
    const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, m = 8;
    let x = Math.min(r.left + 24, innerWidth - w - m), y = r.bottom + 6;
    if (y + h > innerHeight - m) y = Math.max(m, r.top - h - 6);
    pop.style.left = Math.max(m, x) + 'px'; pop.style.top = y + 'px';
  }
  async function show(el) {
    const cls = el.dataset.cls, cat = el.dataset.cat || '';
    const token = pending = {};
    const cachedImg = imgs.get(cls);
    render(cls, info.get(cls), cachedImg instanceof Promise ? undefined : cachedImg, cat);
    pop.classList.add('on'); place(el);
    const [i, img] = await Promise.all([getInfo(cls), getImg(cls)]);
    if (pending !== token || cur !== el) return;
    render(cls, i, img, cat); place(el);
    if (img) { const im = pop.querySelector('img'); if (im && !im.complete) im.onload = () => { if (cur === el) place(el); }; }
  }
  function hide() { cur = null; pending = null; clearTimeout(timer); pop.classList.remove('on'); }

  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('[data-cls]');
    if (el === cur) return;
    hide();
    if (!el || !el.dataset.cls) return;
    cur = el;
    timer = setTimeout(() => { if (cur === el) show(el); }, 380);
  });
  addEventListener('scroll', hide, true);
  document.addEventListener('mousedown', hide);
  document.addEventListener('keydown', hide);

  /* ---------------- settings: wiki pictures switch ---------------- */
  async function settings() {
    const box = $('#mItems'); if (!box) return;
    try {
      const s = await api('/api/items/status');
      $('#mWiki').checked = !!s.wiki;
      $('#mItemsDir').textContent = s.imagesDir;
      $('#mItemsState').textContent = s.state === 'ready' ? t('it.ready', { n: s.count }) : s.state === 'building' ? t('it.building') : s.state === 'noserver' ? t('it.noServer') : (s.error || '');
      if (s.state === 'building') setTimeout(() => { if (view === 'settings') settings(); }, 3000);
    } catch (e) { }
  }
  const wiki = $('#mWiki');
  if (wiki) wiki.onchange = async () => {
    try { await api('/api/items/wiki', { on: wiki.checked }); imgs.clear(); toast(t(wiki.checked ? 'it.wikiOn' : 'it.wikiOff'), 'ok'); } catch (e) { toast(e.message, 'err'); wiki.checked = !wiki.checked; }
  };
  const prev = window.onShowView;
  window.onShowView = v => { if (prev) prev(v); if (v === 'settings') settings(); if (v === 'loot' || v === 'spawnable') api('/api/items/status').then(s => { state = s.state; }).catch(() => { }); };
  try { const v = localStorage.getItem('warden.view'); if (v === 'settings') settings(); } catch (e) { }
})();
