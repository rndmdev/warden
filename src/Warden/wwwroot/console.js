// Warden - dashboard console: the server console output (same text as the DayZ console window) with Warden's events
'use strict';
(() => {
  const C = { filter: 'all', data: null, key: '', busy: false };
  try { C.filter = localStorage.getItem('warden.conFilter') || 'all'; } catch (e) { }

  // highlights inside a line: [TAGS], "CATEGORY (W):" prefixes, quoted names
  function fmt(x) {
    let h = esc(x);
    h = h.replace(/^(\s*)([A-Z][A-Za-z]+)(\s+\((?:E|W)\))?(\s*):/, (m, sp, cat, lv, sp2) => `${sp}<span class="cat">${cat}${lv || ''}</span>${sp2}:`);
    h = h.replace(/(\[[A-Za-z][\w ]{0,24}\])+/g, m => `<span class="tg">${m}</span>`);
    h = h.replace(/&quot;([^&]{1,64})&quot;/g, '&quot;<span class="q">$1</span>&quot;');
    return h;
  }
  const pass = l => C.filter === 'all' || (C.filter === 'srv' && l.s === 'srv') || (C.filter === 'warden' && l.s === 'warden') || (C.filter === 'err' && (l.l === 'error' || l.l === 'warn'));

  function render(force) {
    const d = C.data; if (!d) return;
    const lines = d.lines.filter(pass);
    const key = C.filter + '|' + lines.length + '|' + (lines.length ? lines[lines.length - 1].t + lines[lines.length - 1].x : '');
    if (!force && key === C.key) return;
    C.key = key;
    const box = $('#conBox'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    let h = '', day = null;
    const multiDay = new Set(lines.map(l => l.d)).size > 1;
    for (const l of lines) {
      if (multiDay && l.d !== day) { day = l.d; h += `<div class="day">${esc(day.split('-').reverse().join('.'))}</div>`; }
      h += `<div class="cl ${l.s === 'warden' ? 'warden ' : ''}${l.l}"><span class="ts">${l.t}</span>${l.s === 'warden' ? '<span class="src">WARDEN</span>' : ''}<span class="tx">${fmt(l.x)}</span></div>`;
    }
    box.innerHTML = h || `<div class="empty">${t(d.source === 'none' ? 'con.none' : 'lt.none')}</div>`;
    if (atBottom || force) box.scrollTop = box.scrollHeight;
  }

  function renderHead() {
    const d = C.data; if (!d) return;
    $('#conSrc').textContent = d.source === 'console' ? t('con.fromConsole', { f: d.file }) : d.source === 'rpt' ? t('con.fromRpt', { f: d.file }) : '';
    $('#conSrc').title = d.source === 'rpt' ? t('con.rptTip') : '';
    $$('#conFilter button').forEach(b => b.classList.toggle('on', b.dataset.f === C.filter));
    const w = $('#conWin');
    if (d.running && d.winState) {
      w.style.display = '';
      w.innerHTML = d.winState === 'shown' ? `${ic('download')}<span>${t(d.window === 'hidden' ? 'con.hideWin' : 'con.minWin')}</span>` : `${ic('eye')}<span>${t('con.showWin')}</span>`;
      w.dataset.action = d.winState === 'shown' ? (d.window === 'hidden' ? 'hide' : 'minimize') : 'show';
    } else w.style.display = 'none';
  }

  async function load(force) {
    if (C.busy) return; C.busy = true;
    try { C.data = await api('/api/console?n=400'); renderHead(); render(force); }
    catch (e) { } finally { C.busy = false; }
  }

  $$('#conFilter button').forEach(b => b.onclick = () => { C.filter = b.dataset.f; try { localStorage.setItem('warden.conFilter', C.filter); } catch (e) { } renderHead(); render(true); });
  $('#openMlog').onclick = () => openLog(C.data && C.data.logId ? C.data.logId : 'manager:warden.log');
  $('#conWin').onclick = async () => {
    try { await api('/api/server/window', { action: $('#conWin').dataset.action }); setTimeout(() => load(false), 400); }
    catch (e) { toast(e.message, 'err'); }
  };

  const prev = window.onShowView;
  window.onShowView = v => { if (prev) prev(v); if (v === 'dash') load(true); };
  setInterval(() => { if (view === 'dash' && !document.hidden) load(false); }, 2500);
  load(true);
})();
