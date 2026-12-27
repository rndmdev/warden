// Warden - player inspector detail panel, inventory/garage trees, rankings, bases preview, permanent ban history
'use strict';
(() => {
  const S = {
    sub: 'overview',
    invQ: '',
    rankSort: 'wealth',
    rankings: null,
    rankLoading: false,
    banView: 'active',
    detail: null,
    detailId: null,
    detailLoading: false,
    openNodes: new Set(),
  };

  try {
    const sub = localStorage.getItem('warden.plSub');
    if (['overview', 'inv', 'garage', 'progress', 'history'].includes(sub)) S.sub = sub;
    const bv = localStorage.getItem('warden.plBanView');
    if (['active', 'history'].includes(bv)) S.banView = bv;
    const rs = localStorage.getItem('warden.plRankSort');
    if (['wealth', 'balance', 'loot', 'quests', 'skills', 'playtime', 'vehicles'].includes(rs)) S.rankSort = rs;
  } catch (e) { }

  const steamUrl = id => 'https://steamcommunity.com/profiles/' + id;
  const num = v => v == null ? '0' : Number(v).toLocaleString(loc());
  const pct = (v, max) => {
    if (v == null || !isFinite(v)) return 0;
    const m = max && max > 0 ? max : 100;
    return Math.max(0, Math.min(100, Math.round(v / m * 100)));
  };
  const pct01 = v => v == null || !isFinite(v) ? 0 : Math.max(0, Math.min(100, Math.round(v * 100)));
  const hlDot = (h01, lvl) => {
    let l = lvl;
    if (l == null || l < 0 || l > 4) {
      if (h01 == null) l = 0;
      else if (h01 >= 0.7) l = 0;
      else if (h01 >= 0.5) l = 1;
      else if (h01 >= 0.3) l = 2;
      else if (h01 > 0.05) l = 3;
      else l = 4;
    }
    const labels = [t('pl.hl.0'), t('pl.hl.1'), t('pl.hl.2'), t('pl.hl.3'), t('pl.hl.4')];
    return `<span class="pl-hl pl-hl${l}" title="${esc(labels[l])}"></span>`;
  };
  const barCls = p => p >= 65 ? '' : p >= 35 ? 'warn' : 'err';
  const vitBar = (label, valText, p, forceCls) =>
    `<div class="pl-vit"><div class="pl-vit-hd"><span>${label}</span><b>${esc(valText)}</b></div><div class="pl-bar"><i class="${forceCls || barCls(p)}" style="width:${p}%"></i></div></div>`;

  const hm = sec => {
    if (sec == null) return '—';
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
    return h ? `${h} ${t('pl.h')} ${m} ${t('pl.m')}` : `${m} ${t('pl.m')}`;
  };
  const ago = iso => {
    if (!iso) return '—';
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 90) return t('pl.now');
    if (s < 3600) return t('pl.minAgo', { n: Math.round(s / 60) });
    if (s < 86400) return t('pl.hAgo', { n: Math.round(s / 3600) });
    return fmtDate(iso);
  };
  const fmtEpoch = ep => {
    if (!ep) return '—';
    // Vatra epochs may be game seconds since 2020 or unix seconds
    if (ep > 1600000000) return fmtDate(new Date(ep * 1000).toISOString());
    if (ep > 1000000) return fmtDate(new Date((ep + 1577836800) * 1000).toISOString());
    return String(ep);
  };
  const copyBtn = v => `<button class="btn sm text" data-copy="${esc(v)}" style="height:22px;padding:0 6px">${t('pl.copy')}</button>`;
  const btn = (act, key, data, dis, cls = '') => `<button class="btn sm ${cls}" data-pa="${act}" ${data} ${dis ? 'disabled' : ''}>${t(key)}</button>`;

  async function loadDetail(id, silent) {
    if (!id) { S.detail = null; S.detailId = null; return null; }
    if (S.detailLoading && S.detailId === id) return S.detail;
    S.detailId = id;
    S.detailLoading = true;
    try {
      const d = await api('/api/players/' + encodeURIComponent(id) + '/detail');
      if (S.detailId === id) S.detail = d;
      return d;
    } catch (e) {
      if (!silent) toast(e.message, 'err');
      if (S.detailId === id) S.detail = null;
      return null;
    } finally {
      S.detailLoading = false;
    }
  }

  async function loadRankings(sort) {
    if (sort) {
      S.rankSort = sort;
      try { localStorage.setItem('warden.plRankSort', sort); } catch (e) { }
    }
    S.rankLoading = true;
    try {
      S.rankings = await api('/api/players/rankings?sort=' + encodeURIComponent(S.rankSort));
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      S.rankLoading = false;
    }
  }

  function renderVitals(v, online) {
    if (!v) return `<div class="dim" style="font-size:12.5px">${t(online ? 'pl.noBridgeVitals' : 'pl.noSnapshot')}</div>`;
    const hp = pct(v.health, 100), bl = pct(v.blood, 5000), sh = pct(v.shock, 100);
    const en = pct(v.energy, 5000), wt = pct(v.water, 5000), st = pct01(v.stamina);
    const tp = v.temp != null ? Number(v.temp).toFixed(1) : '—';
    const badges = [];
    if (v.unconscious) badges.push(`<span class="tag err">${t('pl.st.uncon')}</span>`);
    if (v.bleedCount > 0) badges.push(`<span class="tag err">${t('pl.st.bleed', { n: v.bleedCount })}</span>`);
    if (v.brokenLegs > 0) badges.push(`<span class="tag warn">${t('pl.st.broken')}</span>`);
    if (v.inVehicle) badges.push(`<span class="tag info" data-cls="${esc(v.vehicleType || '')}">${esc(v.vehicleType || t('pl.st.veh'))}</span>`);
    if (v.handsItem) badges.push(`<span class="lt-mini" data-cls="${esc(v.handsItem)}">${esc(v.handsItem)}${v.handsAmmo >= 0 ? ` (${v.handsAmmo})` : ''}</span>`);
    return `<div class="pl-vitals">
      ${vitBar(t('pl.v.health'), `${Math.round(v.health ?? 0)}`, hp)}
      ${vitBar(t('pl.v.blood'), `${Math.round(v.blood ?? 0)}`, bl)}
      ${vitBar(t('pl.v.energy'), `${Math.round(v.energy ?? 0)}`, en)}
      ${vitBar(t('pl.v.water'), `${Math.round(v.water ?? 0)}`, wt)}
      ${vitBar(t('pl.v.shock'), `${Math.round(v.shock ?? 0)}`, sh)}
      ${vitBar(t('pl.v.stamina'), `${st}%`, st, 'info')}
    </div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;font-size:12px">
      <span class="dim">${t('pl.v.temp')}: <b class="mono">${esc(tp)}</b></span>
      ${badges.join('')}
    </div>`;
  }

  function itemMatches(node, q) {
    if (!q) return true;
    if ((node.type || node.classname || '').toLowerCase().includes(q)) return true;
    const kids = [...(node.attachments || []), ...(node.children || []), ...(node.cargo || [])];
    return kids.some(k => itemMatches(k, q));
  }

  function renderTreeNode(node, pathKey, canDelete, q) {
    const cls = node.type || node.classname || '';
    if (!itemMatches(node, q)) return '';
    const atts = node.attachments || node.children || [];
    const cargo = node.cargo || [];
    const kids = [
      ...atts.map((a, i) => ({ n: a, k: `${pathKey}/a${i}`, tag: a.slot || 'Att' })),
      ...cargo.map((c, i) => ({ n: c, k: `${pathKey}/c${i}`, tag: '' })),
    ];
    const hasKids = kids.length > 0;
    const isOpen = S.openNodes.has(pathKey) || !!q;
    const h01 = node.health != null ? node.health : node.health01;
    const hPct = h01 != null ? `${Math.round(h01 * 100)}%` : '';
    const meta = [];
    if (node.ammo != null && node.ammo >= 0) meta.push(node.ammoMax > 0 ? `${node.ammo}/${node.ammoMax}` : `${node.ammo}`);
    else if ((node.qty || node.quantity) > 1 || (node.qtyMax > 1)) meta.push(node.qtyMax > 0 ? `${Math.round(node.qty || 0)}/${Math.round(node.qtyMax)}` : `×${Math.round(node.qty || node.quantity || 0)}`);
    if (node.wet > 0.2) meta.push(`💧${Math.round(node.wet * 100)}%`);
    if (hPct) meta.push(hPct);
    const delBtn = canDelete && node.id ? `<button class="btn sm text del" data-del-item="${esc(node.id)}" data-del-cls="${esc(cls)}" title="${esc(t('pl.delItem'))}">×</button>` : '';
    const tog = hasKids ? `<span class="pl-tog" data-tog="${esc(pathKey)}">${isOpen ? '▼' : '▶'}</span>` : `<span class="pl-tog"></span>`;
    const slotTag = node.slot && node.slot !== 'Cargo' ? `<span class="slot">${esc(node.slot)}</span>` : '';
    return `<div>
      <div class="pl-item">${tog}${hlDot(h01, node.healthLevel)}<span class="nm mono" data-cls="${esc(cls)}">${esc(cls)}</span>${slotTag}<span class="meta">${esc(meta.join(' · '))}</span>${delBtn}</div>
      ${hasKids && isOpen ? `<div class="pl-kids">${kids.map(x => renderTreeNode(x.n, x.k, canDelete, q)).join('')}</div>` : ''}
    </div>`;
  }

  function renderSubOverview(d, k, canBe, bridgeOn) {
    const ids = [
      ['GUID', d.guid],
      ['Steam64', d.steam64],
      ['DayZ ID', d.uid],
      ['IP', d.ip],
      [t('pl.c.pos'), d.live?.pos || d.inventorySnapshot?.pos],
    ];
    const vitSrc = d.live || d.inventorySnapshot;
    return `
      <div class="grp"><div class="pl-ids">${ids.map(([l, v]) => `<span>${l}</span>${v ? `<b title="${esc(v)}">${l === 'Steam64' ? `<a href="${steamUrl(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)}</b>${copyBtn(v)}` : `<b class="dim">—</b><span></span>`}`).join('')}</div>
        ${!d.steam64 ? `<div class="dim" style="font-size:12px;margin-top:6px">${t('pl.noSteam')}</div>` : ''}</div>
      <div class="grp"><label>${d.live ? t('pl.vitalsLive') : t('pl.vitalsLast')}</label>${renderVitals(vitSrc, d.online)}</div>
      <div class="grp"><div class="pl-kv">
        <div><span>${t('pl.first')}</span><b>${d.firstSeen ? fmtDate(d.firstSeen) : '—'}</b></div>
        <div><span>${t('pl.c.last')}</span><b>${d.online ? t('pl.now') : ago(d.lastSeen)}</b></div>
        <div><span>${t('pl.c.sessions')}</span><b>${d.sessions}</b></div>
        <div><span>${t('pl.c.total')}</span><b>${hm(d.playSec)}</b></div>
        <div><span>${t('pl.c.balance')}</span><b>${num(d.vatra?.balance ?? 0)}</b></div>
        <div><span>${t('pl.c.lootVal')}</span><b>${num((d.inventoryValueEstimate || 0) + (d.garageValueEstimate || 0))}</b></div>
      </div></div>
      <div class="grp"><label>${t('pl.actions')}</label><div class="pl-act">
        ${d.online && d.steam64 ? btn('heal', 'pl.a.heal', `data-s="${esc(d.steam64)}" data-g="${esc(d.guid)}"`, !bridgeOn) : ''}
        ${d.online && d.steam64 ? btn('teleport', 'pl.a.tp', `data-s="${esc(d.steam64)}" data-g="${esc(d.guid)}"`, !bridgeOn) : ''}
        ${d.online && d.steam64 ? btn('give_item', 'pl.a.give', `data-s="${esc(d.steam64)}" data-g="${esc(d.guid)}"`, !bridgeOn) : ''}
        ${d.steam64 ? btn('adjust_balance', 'pl.a.bal', `data-s="${esc(d.steam64)}" data-g="${esc(d.guid)}" data-bal="${d.vatra?.balance ?? 0}"`, false) : ''}
        ${d.online ? btn('say', 'pl.say', `data-g="${esc(d.guid)}"`, !canBe) + btn('kick', 'pl.kick', `data-g="${esc(d.guid)}"`, !canBe) : ''}
        ${k && k.banned ? btn('unban', 'pl.unban', `data-t="${esc(d.guid)}"`) : btn('ban', 'pl.ban', `data-g="${esc(d.guid)}"`, false, 'danger-t')}
        ${d.steam64 ? (k && k.whitelisted ? btn('unwl', 'pl.wlRemove', `data-s="${esc(d.steam64)}"`) : btn('wl', 'pl.wlAdd', `data-s="${esc(d.steam64)}" data-n="${esc(d.name)}"`)) : ''}
        ${!d.online ? btn('forget', 'pl.forget', `data-g="${esc(d.guid)}"`, false, 'text') : ''}
      </div></div>
      <div class="grp"><label>${t('pl.note')}</label><textarea id="plNoteT" rows="2" style="width:100%;resize:vertical" data-i-ph="pl.noteH" placeholder="${esc(t('pl.noteH'))}">${esc(d.note || '')}</textarea>
        <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn sm" id="plNoteSave">${t('b.save')}</button></div></div>`;
  }

  function renderSubInventory(d, bridgeOn) {
    const sn = d.inventorySnapshot;
    const canDel = !!(d.online && bridgeOn && d.steam64);
    const q = S.invQ.trim().toLowerCase();
    const head = `<div class="row" style="gap:8px;margin-bottom:8px">
      <input type="search" id="plInvQ" value="${esc(S.invQ)}" placeholder="${esc(t('pl.invSearch'))}" style="flex:1;min-width:0">
      ${d.steam64 ? `<button class="btn sm" data-pa="snapshot_player" data-s="${esc(d.steam64)}" data-g="${esc(d.guid)}" ${d.online && bridgeOn ? '' : 'disabled'}>${t('pl.snapRefresh')}</button>` : ''}
    </div>`;
    if (!sn) {
      return head + `<div class="dim" style="font-size:12.5px;padding:12px 0">${t(d.online && bridgeOn ? 'pl.invEmptyLive' : 'pl.noSnapshot')}</div>`;
    }
    const meta = `<div class="row dim" style="justify-content:space-between;font-size:11.5px;margin-bottom:8px">
      <span class="dim">${t('pl.snapInfo', { t: fmtDate(sn.capturedAtUtc), r: sn.reason || '—' })}</span>
      <span class="mono dim">${sn.totalItems} ${t('pl.items')} · ${sn.weaponsCount} ${t('pl.weapons')}</span>
    </div>`;
    const parts = [];
    if (sn.hands) parts.push(renderTreeNode(sn.hands, 'hands', canDel, q));
    (sn.equipment || []).forEach((eq, i) => parts.push(renderTreeNode(eq, `eq${i}`, canDel, q)));
    const treeHtml = parts.filter(Boolean).join('');
    return head + meta + (treeHtml ? `<div class="pl-tree">${treeHtml}</div>` : `<div class="dim" style="font-size:12.5px">${t('pl.noMatch')}</div>`);
  }

  function renderSubGarage(d) {
    const vehs = d.garage || [];
    if (!vehs.length) return `<div class="dim" style="font-size:12.5px;padding:12px 0">${t('pl.noGarage')}</div>`;
    return vehs.map((v, vi) => {
      const hp = pct01(v.health01), fuel = pct01(v.fuel), oil = pct01(v.oil), cool = pct01(v.coolant), brk = pct01(v.brake);
      const attHtml = (v.attachments || []).map((a, ai) => renderTreeNode(a, `g${vi}/a${ai}`, false, '')).join('');
      const cgHtml = (v.cargo || []).map((c, ci) => renderTreeNode(c, `g${vi}/c${ci}`, false, '')).join('');
      const attOpen = S.openNodes.has(`g${vi}/atts`);
      const cgOpen = S.openNodes.has(`g${vi}/cargo`);
      return `<div class="pl-card-mini">
        <div class="pl-card-mini-hd">
          <div><b data-cls="${esc(v.classname)}">${esc(v.displayName || v.classname)}</b> <span class="mono dim" style="font-size:11px">${esc(v.classname)}</span></div>
          ${v.shared ? `<span class="tag info">${t('pl.shared')}</span>` : `<span class="lt-mini">${t('pl.personal')}</span>`}
        </div>
        <div class="pl-vitals" style="margin-bottom:6px">
          ${vitBar(t('pl.v.health'), `${hp}%`, hp)}
          ${vitBar(t('pl.veh.fuel'), `${fuel}%`, fuel, 'info')}
          ${vitBar(t('pl.veh.oil'), `${oil}%`, oil)}
          ${vitBar(t('pl.veh.cool'), `${cool}%`, cool)}
          ${vitBar(t('pl.veh.brake'), `${brk}%`, brk)}
          <div class="pl-vit"><div class="pl-vit-hd"><span>${t('pl.veh.stored')}</span><b>${esc(fmtEpoch(v.storedAtEpoch))}</b></div></div>
        </div>
        <div class="pl-tree">
          <div class="pl-item" style="cursor:pointer" data-tog="g${vi}/atts"><span class="pl-tog">${attOpen ? '▼' : '▶'}</span><b>${t('pl.veh.atts')} (${(v.attachments || []).length})</b></div>
          ${attOpen ? `<div class="pl-kids">${attHtml || `<span class="dim">—</span>`}</div>` : ''}
          <div class="pl-item" style="cursor:pointer" data-tog="g${vi}/cargo"><span class="pl-tog">${cgOpen ? '▼' : '▶'}</span><b>${t('pl.veh.cargo')} (${(v.cargo || []).length})</b></div>
          ${cgOpen ? `<div class="pl-kids">${cgHtml || `<span class="dim">—</span>`}</div>` : ''}
        </div>
      </div>`;
    }).join('');
  }

  function renderSubProgress(d) {
    const v = d.vatra;
    if (!v) return `<div class="dim" style="font-size:12.5px;padding:12px 0">${t('pl.noVatra')}</div>`;
    const cl = d.clan;
    const mail = d.mail;
    const pr = v.progression;
    const sk = v.skills;
    const md = v.med;
    const completed = pr && pr.completedQuests ? Object.entries(pr.completedQuests) : [];
    return `
      <div class="pl-card-mini">
        <div class="pl-kv">
          <div><span>${t('pl.c.balance')}</span><b>${num(v.balance)}</b></div>
          <div><span>${t('pl.pr.bp')}</span><b>Lv ${pr ? pr.bpLevel : 0} (${pr ? pr.bpXp : 0} XP)</b></div>
          <div><span>${t('pl.pr.fish')}</span><b>${pr ? pr.weeklyFishCount : 0}</b></div>
          <div><span>${t('pl.pr.mail')}</span><b>${mail ? mail.count : 0}${mail && mail.unclaimedMoney ? ` (+${num(mail.unclaimedMoney)})` : ''}</b></div>
        </div>
      </div>
      ${cl ? `<div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.pr.clan')}: ${esc(cl.partyName)}</b>${cl.isLeader ? `<span class="tag info">${t('pl.pr.leader')}</span>` : ''}</div>
        <div class="row" style="gap:6px;flex-wrap:wrap;font-size:12px">${cl.members.map(m => `<span class="lt-mini">${m.online ? '● ' : ''}${esc(m.name || m.steamId)}</span>`).join('')}</div>
      </div>` : ''}
      ${md && (md.diseases.length || md.lacerations || md.lodgedBullets) ? `<div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.pr.med')}</b></div>
        <div class="row" style="gap:6px;flex-wrap:wrap;font-size:12px">
          ${md.diseases.map(x => `<span class="tag err">${esc(x.id)} st.${x.stage}</span>`).join('')}
          ${md.lacerations ? `<span class="tag warn">${t('pl.pr.lac')}: ${md.lacerations}</span>` : ''}
          ${md.lodgedBullets ? `<span class="tag err">${t('pl.pr.bul')}: ${md.lodgedBullets}</span>` : ''}
        </div>
      </div>` : ''}
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.pr.activeQ')} (${pr ? pr.activeQuests.length : 0})</b><span class="dim" style="font-size:12px">${t('pl.pr.doneQ')}: ${completed.length}</span></div>
        ${pr && pr.activeQuests.length ? pr.activeQuests.map(q => `<div class="row" style="justify-content:space-between;font-size:12px;padding:2px 0"><span class="mono">${esc(q.questId)}</span><span class="mono dim">${esc((q.progress || []).join('/'))}</span></div>`).join('') : `<div class="dim" style="font-size:12px">—</div>`}
        ${completed.length ? `<div style="margin-top:6px;border-top:1px solid var(--outline-v);padding-top:6px"><div class="dim" style="font-size:11.5px;margin-bottom:3px">${t('pl.pr.doneQ')}</div><div class="row" style="gap:4px;flex-wrap:wrap">${completed.map(([qid]) => `<span class="lt-mini mono">${esc(qid)}</span>`).join('')}</div></div>` : ''}
      </div>
      ${sk ? `<div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.pr.skills')} (Σ ${sk.totalLevel})</b><span class="dim" style="font-size:12px">${t('pl.pr.perks')}: ${sk.perks.length}</span></div>
        <div class="pl-kv">${sk.skills.map(g => `<div><span>${esc(g.id)}</span><b>Lv ${g.level}${g.points ? ` (+${g.points})` : ''}</b></div>`).join('')}</div>
      </div>` : ''}`;
  }

  function renderSubHistory(d) {
    const bases = d.bases || [];
    const bh = d.banHistory || [];
    const au = d.auditLog || [];
    const al = d.alerts || [];
    return `
      ${al.length ? `<div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('ac.p.title')} (${al.length})</b></div>
        ${al.map(a => `<div style="border-top:1px solid var(--outline-v);padding:4px 0;font-size:11.5px">
          <div class="row" style="justify-content:space-between"><span class="ac-sev ac-sev-${esc(a.severity || 'low')}">${esc(a.severity)}</span><span class="dim">${fmtDate(a.timestampUtc)}</span></div>
          <div><b>${esc(a.rule)}</b> — ${esc(a.summary)}</div>
        </div>`).join('')}
      </div>` : ''}
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.h.bases')} (${bases.length})</b></div>
        ${bases.length ? bases.map(b => `<div class="row" style="justify-content:space-between;font-size:12px;padding:3px 0">
          <span><b>${esc(b.name || b.id)}</b>${b.clanName ? ` <span class="dim">[${esc(b.clanName)}]</span>` : ''}</span>
          <span class="mono dim">${Math.round(b.x)} / ${Math.round(b.z)} (${Math.round(b.radiusM)}m) ${b.hasFlagVerified ? '✓' : ''}</span>
        </div>`).join('') : `<div class="dim" style="font-size:12px">${t('pl.noBases')}</div>`}
      </div>
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.h.bans')} (${bh.length})</b></div>
        ${bh.length ? bh.map(b => `<div style="border-top:1px solid var(--outline-v);padding:5px 0;font-size:12px">
          <div class="row" style="justify-content:space-between"><span><b>${esc(b.action === 'unban' ? t('pl.unban') : t('pl.ban'))}</b> · ${fmtDate(b.createdAtUtc)}</span>
            ${b.active ? `<span class="tag err">${t('pl.active')}</span>` : `<span class="dim">${t('pl.closed')}</span>`}</div>
          ${b.reason ? `<div class="dim">${t('pl.reason')}: ${esc(b.reason)}</div>` : ''}
          ${b.note ? `<div class="pl-ban-note">${esc(b.note)}</div>` : ''}
        </div>`).join('') : `<div class="dim" style="font-size:12px">${t('pl.noBanHist')}</div>`}
      </div>
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.recent')}</b></div>
        ${d.recent && d.recent.length ? `<div class="pl-ses">${d.recent.map(s => `<span>${fmtDate(s.start)}${s.end ? ' – ' + new Date(s.end).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) : ''}</span><span class="dim">${s.end ? hm((new Date(s.end) - new Date(s.start)) / 1000) : `<span class="tag ok">${t('pl.online')}</span>`}</span>`).join('')}</div>` : `<div class="dim" style="font-size:12px">${t('pl.noSessions')}</div>`}
      </div>
      <div class="pl-card-mini">
        <div class="pl-card-mini-hd"><b>${t('pl.h.audit')} (${au.length})</b></div>
        ${au.length ? au.map(a => `<div style="border-top:1px solid var(--outline-v);padding:4px 0;font-size:11.5px">
          <div class="row" style="justify-content:space-between"><b class="mono">${esc(a.action)}</b><span class="dim">${fmtDate(a.timestampUtc)}</span></div>
          <div class="dim">${esc(a.details || '')}${a.resultMessage ? ` → ${esc(a.resultMessage)}` : ''}</div>
        </div>`).join('') : `<div class="dim" style="font-size:12px">${t('pl.noAudit')}</div>`}
      </div>`;
  }

  function renderPanel(box, selGuid, overview, wireCb, onRefresh) {
    const active = document.activeElement;
    if (box.contains(active) && (active.tagName === 'TEXTAREA' || active.id === 'plInvQ')) return;
    if (!selGuid) {
      box.innerHTML = `<h2>${t('pl.p.title')}</h2><p class="muted" style="font-size:13px;line-height:1.5">${t('pl.p.' + window._plMode)}</p>`;
      return;
    }
    const k = overview.known.find(x => x.guid === selGuid);
    const d = S.detail && (S.detail.guid === selGuid || S.detail.steam64 === selGuid) ? S.detail : null;
    if (!d) {
      box.innerHTML = `<div class="dim" style="padding:18px;font-size:13px">${S.detailLoading ? t('pl.loading') : t('pl.noMatch')}</div>`;
      if (!S.detailLoading) loadDetail(selGuid, true).then(() => renderPanel(box, selGuid, overview, wireCb, onRefresh));
      return;
    }
    const canBe = overview.rcon === 'ok';
    const bridgeOn = !!overview.bridgeOnline;
    const tabs = [
      ['overview', 'pl.st.overview'],
      ['inv', 'pl.st.inv'],
      ['garage', 'pl.st.garage'],
      ['progress', 'pl.st.progress'],
      ['history', 'pl.st.history'],
    ];
    let body = '';
    if (S.sub === 'overview') body = renderSubOverview(d, k, canBe, bridgeOn);
    else if (S.sub === 'inv') body = renderSubInventory(d, bridgeOn);
    else if (S.sub === 'garage') body = renderSubGarage(d);
    else if (S.sub === 'progress') body = renderSubProgress(d);
    else body = renderSubHistory(d);

    box.innerHTML = `<div class="row" style="gap:8px;align-items:center">
        <h2 style="margin:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(d.name || '—')}</h2>
        ${d.online ? `<span class="tag ok">${t('pl.online')}</span>` : ''}${k && k.banned ? `<span class="tag err">${t('pl.banned')}</span>` : ''}${k && k.whitelisted ? `<span class="tag info">WL</span>` : ''}
      </div>
      ${d.names && d.names.length > 1 ? `<div class="dim" style="font-size:12px;margin-top:2px">${t('pl.aka', { n: esc(d.names.slice(1).join(', ')) })}</div>` : ''}
      <div class="pl-tabs">${tabs.map(([id, key]) => `<button class="btn sm ${S.sub === id ? 'on' : ''}" data-sub="${id}">${t(key)}</button>`).join('')}</div>
      <div style="flex:1;min-height:0;overflow:auto">${body}</div>`;

    box.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => {
      S.sub = b.dataset.sub;
      try { localStorage.setItem('warden.plSub', S.sub); } catch (e) { }
      renderPanel(box, selGuid, overview, wireCb, onRefresh);
    });
    box.querySelectorAll('[data-tog]').forEach(el => el.onclick = () => {
      const key = el.dataset.tog;
      if (S.openNodes.has(key)) S.openNodes.delete(key); else S.openNodes.add(key);
      renderPanel(box, selGuid, overview, wireCb, onRefresh);
    });
    box.querySelectorAll('[data-del-item]').forEach(el => el.onclick = async () => {
      const itemId = el.dataset.delItem, cls = el.dataset.delCls;
      if (!await confirmBox(t('pl.delItemQ', { c: esc(cls) }), t('pl.delItemD'), t('pl.remove'), true)) return;
      try {
        const r = await api('/api/players/action', { action: 'delete_item', steam64: d.steam64, guid: d.guid, itemId });
        toast(r.message || (r.ok ? t('msg.saved') : t('pl.actionFail')), r.ok ? 'ok' : 'err');
        setTimeout(() => { loadDetail(selGuid, true).then(onRefresh); }, 700);
      } catch (e) { toast(e.message, 'err'); }
    });
    const invQ = $('#plInvQ');
    if (invQ) invQ.oninput = () => {
      S.invQ = invQ.value;
      const pos = invQ.selectionStart;
      renderPanel(box, selGuid, overview, wireCb, onRefresh);
      const nf = $('#plInvQ');
      if (nf) { nf.focus(); try { nf.setSelectionRange(pos, pos); } catch (e) { } }
    };
    const saveNote = $('#plNoteSave');
    if (saveNote) saveNote.onclick = async () => {
      try {
        await api('/api/players/note', { guid: d.guid, note: $('#plNoteT').value });
        toast(t('msg.saved'), 'ok');
        $('#plNoteT').blur();
        await loadDetail(selGuid, true);
        onRefresh();
      } catch (e) { toast(e.message, 'err'); }
    };
    wireCb(box);
  }

  function renderRankings(matchFn, selGuid) {
    const sorts = [
      ['wealth', 'pl.rk.wealth'],
      ['balance', 'pl.rk.balance'],
      ['loot', 'pl.rk.loot'],
      ['quests', 'pl.rk.quests'],
      ['skills', 'pl.rk.skills'],
      ['playtime', 'pl.rk.playtime'],
      ['vehicles', 'pl.rk.vehicles'],
    ];
    const bar = `<div class="pl-subtabs">${sorts.map(([id, key]) => `<button class="btn sm ${S.rankSort === id ? 'tonal' : ''}" data-rks="${id}">${t(key)}</button>`).join('')}</div>`;
    if (!S.rankings || S.rankings.sort !== S.rankSort) {
      if (!S.rankLoading) loadRankings(S.rankSort).then(() => window._plRender && window._plRender());
      return bar + `<div class="empty" style="padding:28px 16px">${t('pl.loading')}</div>`;
    }
    const rows = (S.rankings.items || []).filter(r => matchFn(r.name, r.steam64, r.guid));
    if (!rows.length) return bar + `<div class="empty" style="padding:28px 16px">${t('pl.noMatch')}</div>`;
    const medal = rk => rk <= 3 ? `<span class="pl-medal m${rk}">#${rk}</span>` : `<span class="mono dim">${rk}</span>`;
    return bar + `<table><thead><tr>
      <th style="width:52px">#</th><th>${t('pl.c.name')}</th><th class="r">${t('pl.rk.wealth')}</th>
      <th class="r">${t('pl.c.balance')}</th><th class="r">${t('pl.c.lootVal')}</th><th class="r">${t('pl.rk.quests')}</th>
      <th class="r">${t('pl.rk.skills')}</th><th class="r">${t('pl.rk.vehicles')}</th><th class="r">${t('pl.c.total')}</th>
    </tr></thead><tbody>${rows.map(r => `<tr data-g="${esc(r.guid)}" class="${selGuid === r.guid ? 'act' : ''}">
      <td>${medal(r.rank)}</td>
      <td><span class="pl-dot ${r.online ? 'on' : ''}"></span><b>${esc(r.name)}</b></td>
      <td class="r mono"><b>${num(r.wealthTotal)}</b></td>
      <td class="r mono">${num(r.balance)}</td>
      <td class="r mono">${num(r.lootValue)}</td>
      <td class="r mono">${r.questsCompleted}</td>
      <td class="r mono">${r.skillsTotalLevel} / BP ${r.bpLevel}</td>
      <td class="r mono">${r.vehiclesCount}</td>
      <td class="r">${hm(r.playSec)}</td>
    </tr>`).join('')}</tbody></table>`;
  }

  function renderBasesPreview(bases, matchFn) {
    const info = `<div class="note info" style="margin:12px 16px">${ic('info')}<span>${t('pl.basesStage1B')}</span></div>`;
    const rows = (bases || []).filter(b => matchFn(b.name, b.ownerName, b.ownerSteamId, b.clanName));
    if (!rows.length) return info + `<div class="empty" style="padding:28px 16px">${t('pl.noBases')}</div>`;
    return info + `<table><thead><tr>
      <th>${t('pl.c.name')}</th><th>${t('pl.b.owner')}</th><th>${t('pl.pr.clan')}</th>
      <th class="r">${t('pl.c.pos')}</th><th class="r">${t('pl.b.radius')}</th><th>${t('pl.b.flag')}</th>
    </tr></thead><tbody>${rows.map(b => `<tr ${b.ownerSteamId ? `data-s="${esc(b.ownerSteamId)}"` : ''}>
      <td><b>${esc(b.name || b.id)}</b></td>
      <td>${esc(b.ownerName || b.ownerSteamId || '—')}</td>
      <td>${b.clanName ? `<span class="tag info">${esc(b.clanName)}</span>` : '<span class="dim">—</span>'}</td>
      <td class="r mono">${Math.round(b.x)} / ${Math.round(b.z)}</td>
      <td class="r mono">${Math.round(b.radiusM)} m</td>
      <td>${b.hasFlagVerified ? `<span class="tag ok">✓</span>` : `<span class="tag warn">—</span>`}</td>
    </tr>`).join('')}</tbody></table>`;
  }

  function renderAnticheatPlaceholder() {
    return `<div class="note info" style="margin:16px">${ic('info')}<span>${t('pl.acStage1C')}</span></div>
      <div class="empty" style="padding:24px 16px;text-align:left;max-width:640px">
        <ul style="line-height:1.8;font-size:13px;margin:0;padding-left:20px">
          <li>${t('pl.ac.i1')}</li>
          <li>${t('pl.ac.i2')}</li>
          <li>${t('pl.ac.i3')}</li>
          <li>${t('pl.ac.i4')}</li>
        </ul>
      </div>`;
  }

  function renderBanHistory(history, matchFn) {
    const rows = (history || []).filter(h => matchFn(h.target, h.steam64, h.playerName, h.reason, h.note));
    if (!rows.length) return `<div class="empty" style="padding:28px 16px">${t('pl.noBanHist')}</div>`;
    return `<table><thead><tr>
      <th>${t('pl.c.who')}</th><th>${t('pl.bh.date')}</th><th>${t('pl.duration')}</th>
      <th>${t('pl.c.reason')}</th><th>${t('pl.bh.note')}</th><th>${t('pl.bh.status')}</th><th class="r"></th>
    </tr></thead><tbody>${rows.map(h => `<tr>
      <td>${h.playerName ? `<b>${esc(h.playerName)}</b> ` : ''}<span class="mono dim" style="font-size:11.5px">${esc(h.steam64 || h.target)}</span></td>
      <td class="mono" style="font-size:11.5px">${fmtDate(h.createdAtUtc)}</td>
      <td>${h.action === 'unban' ? '—' : h.minutes > 0 ? `${h.minutes} ${t('pl.m')}` : `<span class="tag err">${t('pl.forever')}</span>`}</td>
      <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis">${esc(h.reason || '—')}</td>
      <td class="pl-ban-note">${esc(h.note || '—')}</td>
      <td>${h.action === 'unban' ? `<span class="tag info">${t('pl.unban')}</span>` : h.active ? `<span class="tag err">${t('pl.active')}</span>` : `<span class="dim">${t('pl.closed')}</span>`}</td>
      <td class="pl-btns"><button class="btn sm" data-pa="editBanNote" data-id="${esc(h.id)}" data-note="${esc(h.note || '')}">${t('pl.bh.editNote')}</button></td>
    </tr>`).join('')}</tbody></table>`;
  }

  window.PlDetail = {
    state: S,
    loadDetail,
    loadRankings,
    renderPanel,
    renderRankings,
    renderBasesPreview,
    renderAnticheatPlaceholder,
    renderBanHistory,
    setBanView(v) {
      S.banView = v;
      try { localStorage.setItem('warden.plBanView', v); } catch (e) { }
    },
    clearDetail() { S.detail = null; S.detailId = null; },
  };
})();
