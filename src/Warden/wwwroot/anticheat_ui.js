// Warden - Anti-Cheat / Anti-Dupe tab: passive alerts feed, evidence panel, manual admin actions (zero auto-bans)
'use strict';
(() => {
  const A = {
    status: 'open',   // open | all | reviewed | dismissed | actioned
    severity: 'all',  // all | critical | high | med | low
    category: 'all',  // all | dupe | movement | combat | container
    selId: null,
    data: null,
    loading: false,
  };

  const sevTag = s => `<span class="ac-sev ac-sev-${esc(s || 'low')}">${esc(s || 'low')}</span>`;
  const stTag = st => {
    const cls = st === 'open' ? 'warn' : st === 'actioned' ? 'err' : st === 'reviewed' ? 'ok' : '';
    const lbl = t('ac.st.' + st);
    return cls ? `<span class="tag ${cls}">${esc(lbl)}</span>` : `<span class="dim">${esc(lbl)}</span>`;
  };
  const ruleLabel = r => {
    const k = 'ac.r.' + r;
    const v = t(k);
    return v === k ? r : v;
  };
  const catLabel = c => {
    const k = 'ac.cat.' + c;
    const v = t(k);
    return v === k ? c : v;
  };

  async function loadAlerts(silent) {
    if (A.loading) return A.data;
    A.loading = true;
    try {
      const qs = new URLSearchParams({ limit: '250', status: A.status, severity: A.severity, category: A.category });
      A.data = await api('/api/anticheat?' + qs.toString());
      return A.data;
    } catch (e) {
      if (!silent) toast(e.message, 'err');
      return null;
    } finally {
      A.loading = false;
    }
  }

  async function setStatus(id, status, adminNote, onRender) {
    try {
      const r = await api('/api/anticheat/status', { id, status, adminNote });
      toast(t('msg.saved'), 'ok');
      await loadAlerts(true);
      if (window.onAcCountChanged) window.onAcCountChanged(r.openCount);
      if (onRender) onRender();
      return true;
    } catch (e) {
      toast(e.message, 'err');
      return false;
    }
  }

  function renderMain(tbl, toolsEl, countEl, matchFn, onRender) {
    if (!A.data) {
      if (!A.loading) loadAlerts(true).then(onRender);
      tbl.innerHTML = `<div class="empty" style="padding:28px 16px">${t('pl.loading')}</div>`;
      return;
    }
    const items = (A.data.items || []).filter(a => matchFn(a.playerName, a.steam64, a.rule, a.summary, a.category));
    toolsEl.innerHTML = `<button class="btn sm" id="acRefreshBtn">${t('ac.refresh')}</button>`;
    countEl.textContent = t('ac.openBadge', { n: A.data.openCount || 0 });
    const ref = $('#acRefreshBtn');
    if (ref) ref.onclick = () => loadAlerts(false).then(onRender);

    const note = `<div class="note info" style="margin:8px 16px 6px">${ic('info')}<span>${t('ac.passiveNote')}</span></div>`;
    const filters = `<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 16px 8px">
      <select id="acFStatus">
        <option value="open" ${A.status === 'open' ? 'selected' : ''}>${t('ac.st.open')}</option>
        <option value="all" ${A.status === 'all' ? 'selected' : ''}>${t('ac.f.all')}</option>
        <option value="reviewed" ${A.status === 'reviewed' ? 'selected' : ''}>${t('ac.st.reviewed')}</option>
        <option value="actioned" ${A.status === 'actioned' ? 'selected' : ''}>${t('ac.st.actioned')}</option>
        <option value="dismissed" ${A.status === 'dismissed' ? 'selected' : ''}>${t('ac.st.dismissed')}</option>
      </select>
      <select id="acFSev">
        <option value="all" ${A.severity === 'all' ? 'selected' : ''}>${t('ac.f.sevAll')}</option>
        <option value="critical" ${A.severity === 'critical' ? 'selected' : ''}>CRITICAL</option>
        <option value="high" ${A.severity === 'high' ? 'selected' : ''}>HIGH</option>
        <option value="med" ${A.severity === 'med' ? 'selected' : ''}>MED</option>
        <option value="low" ${A.severity === 'low' ? 'selected' : ''}>LOW</option>
      </select>
      <select id="acFCat">
        <option value="all" ${A.category === 'all' ? 'selected' : ''}>${t('ac.f.catAll')}</option>
        <option value="dupe" ${A.category === 'dupe' ? 'selected' : ''}>${t('ac.cat.dupe')}</option>
        <option value="movement" ${A.category === 'movement' ? 'selected' : ''}>${t('ac.cat.movement')}</option>
        <option value="combat" ${A.category === 'combat' ? 'selected' : ''}>${t('ac.cat.combat')}</option>
        <option value="container" ${A.category === 'container' ? 'selected' : ''}>${t('ac.cat.container')}</option>
      </select>
    </div>`;

    let body = '';
    if (!items.length) {
      body = `<div class="empty" style="padding:28px 16px">${t('ac.empty')}</div>`;
    } else {
      body = `<table><thead><tr>
        <th>${t('pl.bh.date')}</th><th>${t('ac.c.sev')}</th><th>${t('ac.c.rule')}</th>
        <th>${t('pl.c.who')}</th><th>${t('ac.c.summary')}</th><th>${t('pl.bh.status')}</th>
      </tr></thead><tbody>${items.map(a => `<tr data-aid="${esc(a.id)}" class="${A.selId === a.id ? 'act' : ''}">
        <td class="mono" style="font-size:11.5px">${fmtDate(a.timestampUtc)}</td>
        <td>${sevTag(a.severity)}</td>
        <td><b>${esc(ruleLabel(a.rule))}</b> <span class="dim" style="font-size:11px">${esc(catLabel(a.category))}</span></td>
        <td><b>${esc(a.playerName || '—')}</b></td>
        <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis">${esc(a.summary)}</td>
        <td>${stTag(a.status)}</td>
      </tr>`).join('')}</tbody></table>`;
    }

    tbl.innerHTML = note + filters + body;

    const fs = $('#acFStatus');
    if (fs) fs.onchange = () => { A.status = fs.value; loadAlerts(true).then(onRender); };
    const fsv = $('#acFSev');
    if (fsv) fsv.onchange = () => { A.severity = fsv.value; loadAlerts(true).then(onRender); };
    const fc = $('#acFCat');
    if (fc) fc.onchange = () => { A.category = fc.value; loadAlerts(true).then(onRender); };
    tbl.querySelectorAll('tr[data-aid]').forEach(tr => tr.onclick = () => {
      A.selId = tr.dataset.aid;
      onRender();
    });
  }

  function renderPanel(box, overview, wireCb, onRender, actions) {
    const active = document.activeElement;
    if (box.contains(active) && active.tagName === 'TEXTAREA') return;
    const item = A.data && A.selId ? (A.data.items || []).find(x => x.id === A.selId) : null;
    if (!item) {
      box.innerHTML = `<h2>${t('ac.p.title')}</h2><p class="muted" style="font-size:13px;line-height:1.5">${t('ac.p.desc')}</p>`;
      return;
    }
    const online = overview && item.guid && overview.online.some(p => p.guid === item.guid);
    const canBe = overview && overview.rcon === 'ok';
    const evRows = Object.entries(item.evidence || {}).map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join('');

    box.innerHTML = `<div class="row" style="gap:8px;align-items:center">
        <h2 style="margin:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(ruleLabel(item.rule))}</h2>
        ${sevTag(item.severity)}
      </div>
      <div class="row" style="gap:8px;font-size:12px;margin-top:4px">
        <span><b>${esc(item.playerName || '—')}</b></span>
        <span class="mono dim">${esc(item.steam64 || '')}</span>
        ${stTag(item.status)}
      </div>
      <div class="grp"><div style="font-size:13px;line-height:1.45">${esc(item.summary)}</div>
        <div class="dim" style="font-size:11.5px;margin-top:4px">${fmtDate(item.timestampUtc)}</div></div>
      ${evRows ? `<div class="grp"><label>${t('ac.evidence')}</label><div class="ac-ev">${evRows}</div></div>` : ''}
      <div class="grp"><label>${t('ac.adminNote')}</label><textarea id="acNoteT" rows="2" style="width:100%;resize:vertical" placeholder="${esc(t('ac.noteH'))}">${esc(item.adminNote || '')}</textarea></div>
      <div class="grp"><label>${t('pl.actions')}</label><div class="pl-act">
        ${item.guid ? `<button class="btn sm" id="acOpenPl">${t('ac.openProfile')}</button>` : ''}
        ${online && item.guid ? `<button class="btn sm" id="acKick" ${canBe ? '' : 'disabled'}>${t('pl.kick')}</button>` : ''}
        ${(item.guid || item.steam64) ? `<button class="btn sm danger-t" id="acBan">${t('pl.ban')}</button>` : ''}
        <button class="btn sm tonal" id="acReviewed">${t('ac.markReviewed')}</button>
        <button class="btn sm text" id="acDismiss">${t('ac.dismiss')}</button>
      </div></div>`;

    const op = $('#acOpenPl');
    if (op) op.onclick = () => actions.openPlayer(item.guid);
    const kk = $('#acKick');
    if (kk) kk.onclick = () => actions.kick(item.guid);
    const bn = $('#acBan');
    if (bn) bn.onclick = () => {
      const noteText = `[AC:${item.rule}] ${item.summary}` + ($('#acNoteT')?.value ? ` | ${$('#acNoteT').value}` : '');
      actions.ban(item.guid || item.steam64, ruleLabel(item.rule), noteText, item.id, () => {
        setStatus(item.id, 'actioned', $('#acNoteT')?.value || '', onRender);
      });
    };
    const rv = $('#acReviewed');
    if (rv) rv.onclick = () => setStatus(item.id, 'reviewed', $('#acNoteT')?.value || '', onRender);
    const dm = $('#acDismiss');
    if (dm) dm.onclick = () => setStatus(item.id, 'dismissed', $('#acNoteT')?.value || '', onRender);
    wireCb(box);
  }

  window.AntiCheatUI = {
    state: A,
    loadAlerts,
    renderMain,
    renderPanel,
  };
})();
