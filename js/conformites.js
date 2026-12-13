/* ═══ T.I.S : js/conformites.js ═══
 * Conformités : filtres, rendu Tableau / Fiches / Contrôles, badges, fichiers (plans, influences).
 * Ordre de chargement (index.html) : commun → notifications → reglages → conformites → conformites-fiche → taches → demarrage.
 * Toutes les fonctions et variables sont globales et partagées entre les fichiers.
 */

function normalizeType(t) {
  if (!t) return '';
  const lc = t.toLowerCase();
  if (lc.startsWith('appartement')) return 'Appartement';
  if (lc.startsWith('maison')) return 'Maison';
  if (lc.startsWith('commun')) return 'Communs';
  if (lc.startsWith('commerce')) return 'Commerce';
  if (lc.startsWith('tertiaire')) return 'Tertiaire';
  if (lc.includes('borne') || lc.includes('recharge')) return 'Borne de Recharge';
  return t;
}

function populateFilters() {
  const techs = uniq(allData.map(r => r.technicien)).filter(t => norm(t) !== 'eddy').sort((a,b) => a.localeCompare(b,'fr'));
  const usedCats = TYPE_CATEGORIES.filter(cat => allData.some(r => normalizeType(r.type) === cat));
  sel('fTech', techs);
  sel('fType', usedCats);
}

function sel(id, vals) {
  const el = document.getElementById(id);
  const prev = el.value;
  el.innerHTML = '<option value="">Tous</option>' + vals.map(v => `<option${v===prev?' selected':''}>${esc(v)}</option>`).join('');
}

function isMine(r) {
  if (!ME) return true;
  const t = norm(r.technicien);
  return t === norm(ME.user) || t === 'multi';
}

function filter() {
  const q   = document.getElementById('searchInput').value.toLowerCase();
  const fS  = document.getElementById('fStatut').value;
  const fT  = document.getElementById('fTech').value;
  const fTy = document.getElementById('fType').value;
  const fC  = document.getElementById('fCtrl').value;
  const fE  = document.getElementById('fEtiq').value;
  const fP  = document.getElementById('fPlans').value;

  filtered = allData.filter(r => {
    if (mineOnly && !isMine(r)) return false;
    if (fS && r.statut !== fS) return false;
    if (fT && r.technicien !== fT) return false;
    if (fTy && normalizeType(r.type) !== fTy) return false;
    if (fC && (r.controle === 'Planifié' ? 'Prévu' : r.controle) !== fC) return false;
    if (fE && !(r.etiquettes || '').includes(fE)) return false;
    if (fP && norm(r.plans) !== norm(fP)) return false;
    if (q) {
      const hay = `${r.chantier} ${r.adresse} ${r.contact} ${r.technicien} ${r.type} ${r.etiquettes} ${r.note}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sortKey) {
    filtered.sort((a,b) => {
      if (sortKey === 'statut') {
        const ai = STATUT_ORDER.indexOf(a.statut), bi = STATUT_ORDER.indexOf(b.statut);
        return ((ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi)) * sortDir;
      }
      if (DATE_KEYS.includes(sortKey)) {
        // Tri chronologique ; les dates vides restent toujours en bas
        const an = dateNum(a[sortKey]), bn = dateNum(b[sortKey]);
        if (!an && !bn) return 0;
        if (!an) return 1;
        if (!bn) return -1;
        return (an - bn) * sortDir;
      }
      const av = (a[sortKey] || '').trim(), bv = (b[sortKey] || '').trim();
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return av.localeCompare(bv, 'fr', { sensitivity: 'base', numeric: true }) * sortDir;
    });
  }

  mainRows = filtered.filter(r => !isDone(r));
  doneRows = filtered.filter(isDone);
  renderStats();
  updateDoneBtn();
  updateTkPin();
  render();
  updateFilterBadge();
}

// Chantier archivé : contrôle fait ET plans / étiquettes en ordre
function isDone(r) {
  if (r.controle !== 'Fait') return false;
  const plansOk = !norm(r.plans) || norm(r.plans) === 'fait';
  const etiqOk = !/a faire|a placer|a modifier/.test(norm(r.etiquettes));
  return plansOk && etiqOk;
}
// La section est dépliée si on l'a demandé, ou si une recherche / le filtre Contrôle « Fait » est actif
function isDoneOpen() {
  return showDone || !!document.getElementById('searchInput').value || document.getElementById('fCtrl').value === 'Fait';
}
function updateDoneBtn() {
  const b = document.getElementById('btnDone');
  if (!b) return;
  b.classList.toggle('on', isDoneOpen());
  document.getElementById('doneCount').textContent = doneRows.length;
}
function toggleDone(fromBtn) {
  // fermé -> on déplie ; dépliée seulement par recherche / filtre -> on la fixe ouverte ; sinon on replie
  showDone = (isDoneOpen() && showDone) ? false : true;
  filter();
  if (showDone) {
    if (fromBtn) document.getElementById('toolbar').classList.remove('mob-open');
    updateFilterBadge();
    if (fromBtn) {
      const sec = document.getElementById('doneSec');
      if (sec) setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  }
}

function clearFilters() {
  showDone = false;
  ['searchInput','fStatut','fTech','fType','fPlans','fCtrl','fEtiq'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  filter();
}

function toggleMine() {
  mineOnly = !mineOnly;
  lsSet(LS.mine, mineOnly ? '1' : '0');
  updateMineChips();
  filter();
}
function updateMineChips() {
  document.querySelectorAll('.chip-mine').forEach(b => b.classList.toggle('on', mineOnly));
}

/* ── Bouton filtres mobile ── */
function toggleMobFilters() {
  const open = document.getElementById('toolbar').classList.toggle('mob-open');
  document.getElementById('filterToggleBtn').classList.toggle('active', open || activeFilterCount() > 0);
}

function activeFilterCount() {
  return ['fStatut','fTech','fType','fPlans','fCtrl','fEtiq']
    .filter(id => document.getElementById(id).value).length
    + (document.getElementById('searchInput').value ? 1 : 0)
    + (showDone ? 1 : 0);
}

function updateFilterBadge() {
  const n = activeFilterCount();
  const badge = document.getElementById('filterBadge');
  badge.textContent = n;
  badge.style.display = n ? '' : 'none';
  document.getElementById('btnClear').style.display = n ? '' : 'none';
  const open = document.getElementById('toolbar').classList.contains('mob-open');
  document.getElementById('filterToggleBtn').classList.toggle('active', open || n > 0);
}

// ═══════════════════════════════════════════════
//  RENDER
// ═══════════════════════════════════════════════
function renderStats() {
  // Les chantiers archivés ne comptent que si leur section est dépliée
  const rows = isDoneOpen() ? filtered : mainRows;
  const counts = {};
  rows.forEach(r => { counts[r.statut] = (counts[r.statut]||0)+1; });
  const colors = {'En cours':'#e3b341','Terminé':'#3fb950','Plannifié':'#8ec5d6','À plannifier':'#c084fc','Attente acompte':'#ff7b72'}; // = couleurs des badges
  const order = s => { const i = STATUT_ORDER.indexOf(s); return i < 0 ? 99 : i; };
  document.getElementById('stats').innerHTML =
    `<div class="stat stat-lbl" title="Les pastilles comptent des chantiers, selon leur statut">Chantiers :</div>` +
    Object.entries(counts).sort((a,b) => order(a[0]) - order(b[0])).map(([s,c]) =>
      `<div class="stat"><div class="sdot" style="background:${colors[s]||'#8b949e'}"></div><span>${esc(s||'Sans statut')} <span class="cbadge">${c}</span></span></div>`
    ).join('') + `<div class="stat" style="color:var(--txt3)">Total <span class="cbadge">${rows.length}</span></div>`;
}

function setView(v) {
  if (!VUES.includes(v)) v = 'table';
  if (MODULE !== 'conf') setModule('conf');   // V43 : ex. notification touchée pendant que Devis est affiché
  view = v;
  lsSet(LS.view, v);
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  // Mes tâches : les filtres, la recherche et « Mes chantiers » n'ont pas d'effet → masqués
  document.body.classList.toggle('v-taches', v === 'taches');
  if (v === 'taches') document.getElementById('toolbar').classList.remove('mob-open');
  const w = document.querySelector('#mainContent .tbl-wrap');
  if (w) w.scrollTop = 0;   // V41 : changer de vue repart en haut du tableau
  render();
  document.getElementById('mainContent').scrollTop = 0;
}

function render() {
  const el = document.getElementById('mainContent');
  if (view !== 'table' || !loaded || !filtered.length) el.classList.remove('v-tbl');   // V41 : seul le tableau défile dans sa zone
  if (!loaded) {
    el.innerHTML = '<div class="loading"><div class="spin"></div>Chargement…</div>';
    return;
  }
  if (view === 'taches') { renderTaches(el); return; }   // ignore les filtres
  if (filtered.length === 0) {
    el.innerHTML = allData.length
      ? `<div class="empty"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><h3>Aucun résultat</h3><p>${mineOnly ? 'Le filtre « Mes chantiers » est actif. ' : ''}Essaie d'ajuster les filtres.</p><button class="btn btn-secondary" onclick="${mineOnly ? 'toggleMine()' : 'clearFilters()'}" style="margin-top:12px">${mineOnly ? 'Voir tous les chantiers' : 'Réinitialiser'}</button></div>`
      : '<div class="empty"><h3>Aucun chantier</h3><p>Le Sheet ne contient encore aucun chantier.</p></div>';
    return;
  }
  if (view === 'cards') renderCards(el);
  else if (view === 'ctrl') renderControls(el);
  else renderTable(el);
}

const cols = [
  {k:'chantier',l:'Chantier'},{k:'adresse',l:'Adresse'},
  {k:'type',l:'Type'},{k:'statut',l:'Statut'},
  {k:'technicien',l:'Technicien'},{k:'plans',l:'Plans'},
  {k:'debut',l:'Début'},{k:'controle',l:'Contrôle'},
  {k:'etiquettes',l:'Étiquettes'},{k:'facteurs',l:'Infl. ext.'},
];

function renderTable(el) {
  const arr = k => !sortKey||k!==sortKey?'':sortDir>0?' ↑':' ↓';
  const open = isDoneOpen();
  const sep = doneRows.length ? `<tr class="done-sep${open?' open':''}" id="doneSec" onclick="toggleDone()"><td colspan="${cols.length}"><div class="done-h"><span class="chev">▾</span>📦 Chantiers archivés <span class="cbadge">${doneRows.length}</span><span class="done-hint">contrôle fait, plans et étiquettes en ordre</span></div></td></tr>` : '';
  const rowHtml = r => `
    <tr onclick="openDet(${r._row})">
      <td class="cn"><div class="cn-t">${esc(r.chantier)}</div></td>
      <td class="addr" title="${esc(r.adresse)}">${esc(r.adresse)}</td>
      <td>${esc(r.type)}</td>
      <td>${bStatut(r.statut)}</td>
      <td>${r.technicien?`<span class="tech-tag">${esc(r.technicien)}</span>`:''}</td>
      <td>${bPlans(r.plans)}</td>
      <td style="font-size:12px;color:var(--txt3);font-family:monospace">${esc(r.debut)}</td>
      <td>${bCtrl(r.controle)}</td>
      <td>${bEtiq(r.etiquettes)}</td>
      <td>${bExt(r.facteurs)}</td>
    </tr>`;
  // V41 : le tableau défile dans sa propre zone → on garde la position lors d'un nouveau rendu (synchro, filtre)
  const old = el.querySelector('.tbl-wrap');
  const keep = old ? [old.scrollTop, old.scrollLeft] : null;
  el.classList.add('v-tbl');
  el.innerHTML = `<div class="tbl-outer at-start"><div class="tbl-wrap"><table><thead><tr>${cols.map(c=>
    `<th class="${c.k===sortKey?'sorted':''}" onclick="sortBy('${c.k}')">${c.l}${arr(c.k)}</th>`
  ).join('')}</tr></thead><tbody>${mainRows.map(rowHtml).join('')}${sep}${open ? doneRows.map(rowHtml).join('') : ''}</tbody></table></div></div>`;
  // Ombres gauche/droite fixes : indiquent qu'il reste du tableau à faire défiler ; ombre sous les titres s'il y a des lignes au-dessus
  const wrap = el.querySelector('.tbl-wrap');
  const outer = el.querySelector('.tbl-outer');
  if (keep) { wrap.scrollTop = keep[0]; wrap.scrollLeft = keep[1]; }
  const updateShadow = () => {
    outer.classList.toggle('at-end', wrap.scrollLeft + wrap.clientWidth >= wrap.scrollWidth - 2);
    outer.classList.toggle('at-start', wrap.scrollLeft <= 2);
    outer.classList.toggle('scrolled', wrap.scrollTop > 2);
  };
  wrap.addEventListener('scroll', updateShadow, { passive: true });
  updateShadow();
}

function renderCards(el) {
  const open = isDoneOpen();
  const sep = doneRows.length ? `<div class="done-sep${open?' open':''}" id="doneSec" onclick="toggleDone()"><div class="done-h"><span class="chev">▾</span>📦 Chantiers archivés <span class="cbadge">${doneRows.length}</span><span class="done-hint">contrôle fait, plans et étiquettes en ordre</span></div></div>` : '';
  const cardHtml = r => `
    <div class="card" onclick="openDet(${r._row})">
      <div class="card-top"><div class="card-name">${esc(r.chantier)}</div>${bStatutCard(r.statut)}</div>
      ${r.adresse?`<div class="card-addr">📍 ${esc(r.adresse)}</div>`:''}
      ${(r.type||r.technicien)?`<div class="card-meta" style="margin-bottom:5px">
        ${r.type?`<span class="badge b-def">${esc(r.type)}</span>`:''}
        ${r.technicien?`<span class="tech-tag">${esc(r.technicien)}</span>`:''}
      </div>`:''}
      <div class="card-meta">
        ${bPlanExt(r)}${bCtrlCard(r.controle)}${bEtiqCard(r.etiquettes)}
      </div>
      ${r.note?`<div class="card-note">${esc(r.note)}</div>`:''}
      <div class="card-ft">
        <span class="card-contact">${r.contact?'👤 '+esc(r.contact):''}</span>
        <span class="card-date">${esc(r.debut)}</span>
      </div>
    </div>`;
  el.innerHTML = `<div class="grid">${mainRows.map(cardHtml).join('')}${sep}${open ? doneRows.map(cardHtml).join('') : ''}</div>`;
}

// Vue « Contrôles » : contrôles datés à venir, puis contrôles sans date à fixer
// Regroupements de la vue Contrôles : repliables en cliquant sur le titre (mémorisé)
function ctlCollapsed() { try { return JSON.parse(lsGet('tis_ctl_collapsed') || '[]'); } catch(e) { return []; } }
function secOpen(id, title, n) {
  const col = ctlCollapsed().includes(id);
  return `<div class="ctl-sec${col ? ' collapsed' : ''}" data-sec="${id}"><div class="ctl-h" onclick="toggleSec('${id}')"><span class="chev">▾</span>${title} <span class="cbadge">${n}</span></div><div class="ctl-body">`;
}
function toggleSec(id) {
  let list = ctlCollapsed();
  list = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
  lsSet('tis_ctl_collapsed', JSON.stringify(list));
  const sec = document.querySelector(`.ctl-sec[data-sec="${id}"]`);
  if (sec) sec.classList.toggle('collapsed', list.includes(id));
}

// Bouton ⏰❗ : affiche / masque les contrôles passés à confirmer (déplie la section si elle était repliée)
function toggleOverdue() {
  showOverdue = !showOverdue;
  if (showOverdue && ctlCollapsed().includes('upcoming')) lsSet('tis_ctl_collapsed', JSON.stringify(ctlCollapsed().filter(x => x !== 'upcoming')));
  render();
}

// V41 : « 🏁 Fini le 12/11/2026 · il y a 5 sem. » pour les chantiers « Terminé » qui ont une date de fin (rien sinon)
function finTxt(r) {
  if (!tTermine(r)) return '';
  const m = String(r.fin || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const j = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(+m[3], +m[2] - 1, +m[1], 12)) / 86400000);
  const age = j < 0 ? '' : j === 0 ? "aujourd'hui" : j === 1 ? 'hier' : j < 14 ? `il y a ${j} j`
    : j < 61 ? `il y a ${Math.floor(j / 7)} sem.` : `il y a ${Math.floor(j / 30.44)} mois`;
  return `<div class="ctl-fin">🏁 Fini le ${esc(r.fin)}${age ? ' · ' + age : ''}</div>`;
}
// Tri « fini depuis le plus longtemps d'abord » ; sans date de fin : à la fin, par nom
function parFin(a, b) {
  return ((dateNum(a.fin) || 99999999) - (dateNum(b.fin) || 99999999)) || a.chantier.localeCompare(b.chantier, 'fr');
}

function renderControls(el) {
  const today = dateNum(dmy(new Date()));
  const tomorrow = dateNum(dmy(new Date(Date.now() + 86400000)));
  const isPrevu = r => r.controle === 'Prévu' || r.controle === 'Planifié';
  const upcoming = filtered
    .filter(r => (dateNum(r.date_controle) >= today && r.controle !== 'Fait') || (isPrevu(r) && !dateNum(r.date_controle)))
    .sort((a,b) => ((dateNum(a.date_controle) || 99999999) - (dateNum(b.date_controle) || 99999999)) || (a.heure_controle||'99').localeCompare(b.heure_controle||'99') || a.chantier.localeCompare(b.chantier,'fr'));
  // Contrôles « Prévu » dont la date est passée mais pas encore marqués « Fait »
  const overdue = filtered
    .filter(r => isPrevu(r) && dateNum(r.date_controle) && dateNum(r.date_controle) < today)
    .sort((a,b) => (dateNum(a.date_controle) - dateNum(b.date_controle)) || (a.heure_controle||'99').localeCompare(b.heure_controle||'99') || a.chantier.localeCompare(b.chantier,'fr'));
  const toPlan = filtered
    .filter(r => (r.controle === 'À prévoir' || r.controle === 'En attente') && !(dateNum(r.date_controle) >= today))
    .sort((a,b) => (STATUT_ORDER.indexOf(a.statut) - STATUT_ORDER.indexOf(b.statut)) || a.chantier.localeCompare(b.chantier,'fr'));

  // Plans prêts (« Fait », « À Imprimer » ou pas de plans) : le contrôle peut être planifié
  const plansReady = r => { const p = norm(r.plans); return !p || p === 'fait' || p === 'a imprimer'; };

  const item = (r, withTime) => {
    let acts = '', done = '';
    if (withTime) {
      const tel = phoneOf(r.contact), q = encodeURIComponent(r.adresse || '');
      acts = `<div class="ctl-acts" onclick="event.stopPropagation()">` +
        (r.adresse ? `<a class="ctl-act" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">📍 Maps</a><a class="ctl-act" href="https://waze.com/ul?q=${q}&navigate=yes" target="_blank" rel="noopener">🚗 Waze</a>` : '') +
        (tel ? `<a class="ctl-act" href="tel:${esc(tel.href)}">📞 Appeler</a>` : '') + planBtn(r) + `</div>`;
      done = `<button type="button" class="ctl-act ctl-done w-only" title="Contrôle fait" onclick="event.stopPropagation();markDone(${r._row})">✓</button>`;
    }
    const info = withTime ? [r.acces ? `🔑 ${esc(r.acces)}` : '', r.contact ? `👤 ${esc(r.contact)}` : ''].filter(Boolean).join(' · ') : '';
    return `
    <div class="ctl-item${withTime ? ' rich' : ''}" onclick="openDet(${r._row})">
      ${withTime ? `<div class="ctl-time${r.heure_controle ? '' : ' none'}">${r.heure_controle ? esc(r.heure_controle.slice(0,5)) : '—'}</div>` : ''}
      <div class="ctl-main">
        <div class="ctl-name">${esc(r.chantier)}</div>
        <div class="ctl-addr">📍 ${esc(r.adresse) || '—'}</div>
        ${finTxt(r)}
        ${info ? `<div class="ctl-info">${info}</div>` : ''}
        ${withTime ? (isExt(r) ? `<div class="ctl-badges">${bPlanExt(r)}</div>` : '') : `<div class="ctl-badges">${bCtrlCard(r.controle)}${bPlanExt(r)}${bEtiqCard(r.etiquettes)}</div>`}
        ${acts}
      </div>
      <div class="ctl-side">${done}${bStatutCard(r.statut)}${r.technicien?`<span class="tech-tag">${esc(r.technicien)}</span>`:''}</div>
    </div>`;
  };

  const odBtn = overdue.length ? ` <button type="button" class="od-btn${showOverdue ? ' on' : ''}" onclick="event.stopPropagation();toggleOverdue()" title="${showOverdue ? 'Masquer' : 'Afficher'} les contrôles passés à confirmer">⏰❗ ${overdue.length}</button>` : '';
  let html = secOpen('upcoming', '📅 Contrôles planifiés à venir' + odBtn, upcoming.length);
  if (showOverdue && overdue.length) {
    html += `<div class="od-box"><div class="od-h">⏰❗ Contrôles passés à confirmer : date dépassée, pas encore marqués « Fait »</div>`;
    let d = null, o = false;
    overdue.forEach(r => {
      const n = dateNum(r.date_controle);
      if (n !== d) { if (o) html += '</div>'; d = n; html += `<div class="ctl-day od-day">${longDate(r.date_controle)}</div><div class="ctl-list">`; o = true; }
      html += item(r, true);
    });
    if (o) html += '</div>';
    html += '</div>';
  }
  if (!upcoming.length) {
    html += `<div class="ctl-list"><div class="ctl-empty">Aucun contrôle daté à venir${activeFilterCount()||mineOnly ? ' avec les filtres actuels' : ''}.</div></div>`;
  } else {
    let curDay = null, open = false;
    upcoming.forEach(r => {
      const n = dateNum(r.date_controle);
      if (n !== curDay) {
        if (open) html += '</div>';
        curDay = n;
        const lbl = !n ? 'Date à fixer' : n === today ? "Aujourd'hui" : n === tomorrow ? 'Demain' : longDate(r.date_controle);
        html += `<div class="ctl-day${n===today?' today':''}">${lbl}</div><div class="ctl-list">`;
        open = true;
      }
      html += item(r, true);
    });
    if (open) html += '</div>';
  }
  html += '</div></div>';

  const byName = (x, y) => x.chantier.localeCompare(y.chantier, 'fr');
  const section = (id, title, rows, empty, limit) => {
    let h = secOpen(id, title, rows.length);
    if (!rows.length) return h + `<div class="ctl-list"><div class="ctl-empty">${empty}</div></div></div></div>`;
    const first = limit ? rows.slice(0, limit) : rows, rest = limit ? rows.slice(limit) : [];
    h += `<div class="ctl-list">${first.map(r => item(r, false)).join('')}</div>`;
    if (rest.length) h += `<details class="ctl-more"><summary>Afficher les ${rest.length} autres</summary><div class="ctl-list">${rest.map(r => item(r, false)).join('')}</div></details>`;
    return h + '</div></div>';
  };

  // 2) Contrôles à planifier (chantiers Terminés uniquement) : « À prévoir » dont les plans sont prêts, et les « Non-conforme » (à recontrôler)
  const toBook = filtered
    .filter(r => r.statut === 'Terminé' && !(dateNum(r.date_controle) >= today) && ((r.controle === 'À prévoir' && plansReady(r)) || String(r.controle).startsWith('Non-conforme')))
    .sort(parFin);   // V41 : fini depuis le plus longtemps en haut
  html += section('tobook', '📝 Contrôles à planifier', toBook, 'Aucun contrôle à planifier.');

  // 3) Chantiers terminés dont il reste du back-office : contrôle à planifier dès que c'est fini
  // (un chantier n'apparaît jamais dans les deux sections : « À prévoir » + plans prêts → section 2 ; plans pas prêts → ici)
  // (+ chantiers Terminés sans valeur dans la colonne Contrôle, pour qu'ils ne soient jamais invisibles)
  const backRows = [...toPlan, ...filtered.filter(r => !String(r.controle||'').trim())]
    .filter(r => r.statut === 'Terminé' && !(r.controle === 'À prévoir' && plansReady(r)))
    .sort((a,b) => a.chantier.localeCompare(b.chantier,'fr'));
  const nPrev = backRows.filter(r => r.controle === 'À prévoir').length;
  const backTitle = '🧾 Chantiers terminés : en attente / back-office' + (nPrev ? ` <span class="ctl-sub">dont ${nPrev} contrôle${nPrev > 1 ? 's' : ''} à prévoir</span>` : '');
  html += section('backoffice', backTitle, backRows, 'Aucun chantier terminé en attente de back-office.');

  // 4) Chantiers en cours  5) Chantiers à planifier (pour le patron)
  html += section('encours', '🚧 Chantiers en cours', filtered.filter(r => r.statut === 'En cours').sort(byName), 'Aucun chantier en cours.');
  html += section('toschedule', '🗓 Chantiers à planifier', filtered.filter(r => r.statut === 'À plannifier').sort(byName), 'Aucun chantier à planifier.');
  el.innerHTML = html;
}

function sortBy(k) {
  if (sortKey === k) {
    if (sortDir === 1) sortDir = -1;
    else { sortKey = null; sortDir = 1; } // 3e clic = ordre du Sheet
  } else { sortKey = k; sortDir = 1; }
  filter();
}

// ═══════════════════════════════════════════════
//  BADGES
// ═══════════════════════════════════════════════
// Couleurs = celles du Google Sheet. Clé normalisée (sans « ! », minuscules)
const _nk = v => String(v||'').replace(/!/g,'').trim().toLowerCase();
const COUL_STATUT = {'terminé':'b-vert','en cours':'b-jaune','à plannifier':'b-violet','plannifié':'b-bleugris','attente acompte':'b-rouge'};
const COUL_PLANS  = {'à faire':'b-rouge','commencé':'b-bleu','en attente':'b-gris','à imprimer':'b-orange','fait':'b-vert'};
const COUL_CTRL   = {'à prévoir':'b-rouge','en attente':'b-gris','prévu':'b-jaune','planifié':'b-jaune','fait':'b-vert','non-conforme':'b-rougefonce'};
const COUL_ETIQ   = {'faites':'b-vert','à faire':'b-rouge','à placer':'b-orange','à modifier':'b-bleu'};
function badge(map, v, emoji) {
  if (!v) return '';
  return `<span class="badge ${map[_nk(v)]||'b-def'}">${emoji?emoji+' ':''}${esc(v)}</span>`;
}
// Vue TABLEAU / contrôles : couleur seule, sans émoji
function bStatut(s) { return badge(COUL_STATUT, s); }
function bPlans(p)  { return badge(COUL_PLANS, p); }
function bCtrl(c)   { return badge(COUL_CTRL, c); }
function bEtiq(e)   { return badge(COUL_ETIQ, e); }
function bExt(f) {
  if (!f||f==='NON') return `<span class="ext-non">NON</span>`;
  if (f === 'OUI !') return `<span class="ext-oui">OUI!</span>`;
  return `<span class="ext-doc" title="Facteurs d'influences faits (fichier joint)">📄</span>`;
}

// ── Fichiers des colonnes S (plans) et T (facteurs d'influences) ──
// Liens envoyés par le script (v3). Une cellule peut contenir plusieurs fichiers.
function isFileT(r) { const f = String(r.facteurs || '').trim(); return !!f && f !== 'NON' && f !== 'OUI !'; }
function planLinks(r) { return Array.isArray(r.plans_pdf_liens) ? r.plans_pdf_liens : []; }
function extLinks(r)  { return Array.isArray(r.facteurs_liens) ? r.facteurs_liens : []; }
function docGroup(titre, liens, texte) {
  if (!liens.length && !texte) return '';
  const rows = liens.length
    ? liens.map(l => `<div class="doc-row"><span class="doc-name">📄 ${esc(l.nom)}</span><span class="doc-acts">` +
        `<a class="ctl-act" href="${esc(l.url)}" target="_blank" rel="noopener">Ouvrir</a>` +
        (l.dl ? `<a class="ctl-act" href="${esc(l.dl)}" target="_blank" rel="noopener" title="Télécharger">⬇️</a>` : '') +
        `</span></div>`).join('')
    : `<div class="fval">📄 ${esc(texte)}</div>`;   // pas de lien reçu : nom seul (comme avant)
  return `<div class="doc-grp"><div class="flbl">${titre}</div>${rows}</div>`;
}
// Vue Contrôles : bouton 📐 Plan (1 fichier → ouvert directement ; plusieurs → fiche, rubrique Documents)
function planBtn(r) {
  const l = planLinks(r);
  if (!l.length) return '';
  if (l.length === 1) return `<a class="ctl-act" href="${esc(l[0].url)}" target="_blank" rel="noopener">📐 Plan</a>`;
  return `<button type="button" class="ctl-act" onclick="openDocs(${r._row})">📐 Plans (${l.length})</button>`;
}
function openDocs(rowNum) {
  openDet(rowNum);
  const d = document.getElementById('docsSec');
  if (d) setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
}

// ── Vue CARTES : avec émojis ──────────────
function bPlanCard(p) { return badge(COUL_PLANS, p, '📐'); }
function bCtrlCard(c) { return badge(COUL_CTRL, c, '🔍'); }
function bEtiqCard(e) { return badge(COUL_ETIQ, e, '🏷️'); }
// Influences externes à faire : pastille rouge sur le badge Plans, bulle au survol (ordinateur) ou au toucher (téléphone)
function isExt(r) { return r.facteurs === 'OUI !'; }
function bPlanExt(r) {
  if (!isExt(r)) return bPlanCard(r.plans);
  const pin = `<span class="ext-pin" role="button" tabindex="0" data-tip="⚠️ Influences externes à faire" onclick="event.stopPropagation();tipToggle(this)"></span>`;
  const b = r.plans ? bPlanCard(r.plans) : `<span class="badge b-def">📐 —</span>`;
  return b.replace('class="badge ', 'class="badge has-ext ').replace(/<\/span>$/, pin + '</span>');
}
function tipToggle(el) {
  const on = !el.classList.contains('show');
  document.querySelectorAll('.ext-pin.show').forEach(x => x.classList.remove('show'));
  if (on) el.classList.add('show');
}
// Bulle ouverte : un toucher / clic ailleurs la ferme SEULEMENT (n'ouvre pas la fiche ni un lien en dessous)
document.addEventListener('click', e => {
  const open = document.querySelector('.ext-pin.show');
  if (!open || e.target.closest('.ext-pin')) return;
  open.classList.remove('show');
  e.preventDefault(); e.stopPropagation();
}, true);
function bStatutCard(s) { return badge(COUL_STATUT, s, '🏗️'); }
