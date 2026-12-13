/* ═══ T.I.S : js/conformites-fiche.js ═══
 * Conformités : fiche d'un chantier (consultation, modification, Documents, ⧉ Copier) et fenêtre « Nouveau chantier ».
 * Ordre de chargement (index.html) : commun → notifications → reglages → conformites → conformites-fiche → taches → demarrage.
 * Toutes les fonctions et variables sont globales et partagées entre les fichiers.
 */

// ═══════════════════════════════════════════════
//  DETAIL PANEL
// ═══════════════════════════════════════════════
// V41 : bouton ⧉ « Copier » (Chantier, Adresse) dans la fiche
const ICON_COPY = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 4.5V4a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 21 4v9a1.5 1.5 0 0 1-1.5 1.5H19"/><rect x="3" y="8.5" width="12.5" height="12.5" rx="2"/></svg>';
async function copyFld(btn, key) {
  const v = String((curRow && curRow[key]) || '');
  if (!v) return;
  let ok = false;
  try { await navigator.clipboard.writeText(v); ok = true; }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = v; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, v.length);
    try { ok = document.execCommand('copy'); } catch (_) {}
    ta.remove();
  }
  btn.classList.add('done');
  btn.dataset.tip = ok ? 'Copié ✓' : 'Copie impossible';
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.classList.remove('done'); btn.dataset.tip = 'Copier'; }, 1500);
}

function openDet(rowNum) {
  const r = allData.find(x => x._row === rowNum);
  if (!r) return;
  curRow = { ...r };
  curOrig = r.chantier;
  editing = false;
  renderDet();
  document.getElementById('dOverlay').style.display = 'flex';
  document.querySelector('.d-panel').scrollTop = 0;
}

function closeDet(e) {
  if (!e || e.target === document.getElementById('dOverlay')) {
    document.getElementById('dOverlay').style.display = 'none';
    editing = false;
  }
}

function toggleEdit() {
  if (!canWrite()) return;
  editing = !editing;
  renderDet();
}
function cancelEdit() { editing = false; renderDet(); }

// Repère un numéro de téléphone dans le champ contact
function phoneOf(s) {
  const m = (s || '').match(/(\+?\d[\d\s.\/-]{6,}\d)/);
  if (!m) return null;
  const digits = m[1].replace(/[^\d+]/g, '');
  if (digits.replace('+','').length < 9) return null;
  return { href: digits, label: m[1].trim() };
}

function renderDet() {
  if (!curRow) return;
  document.getElementById('dTitle').textContent = curRow.chantier || 'Chantier';
  document.getElementById('editBtn').textContent = editing ? '👁 Consulter' : '✏️ Modifier';
  document.getElementById('dAct').style.display = editing ? 'flex' : 'none';

  const toInputDate = s => {
    if (!s) return '';
    const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
  };

  const f = (lbl, key, type='text', opts=null, copy=false) => {
    const v = curRow[key] || '';
    if (!editing && copy && v) return `<div class="fld"><div class="flbl">${lbl}</div>
      <div class="fval cp-fld"><span class="cp-txt">${esc(v)}</span><button type="button" class="cp-btn" data-tip="Copier" aria-label="Copier ${lbl.toLowerCase()}" onclick="copyFld(this,'${key}')">${ICON_COPY}</button></div></div>`;
    if (!editing) return `<div class="fld${type==='textarea'?' full':''}"><div class="flbl">${lbl}</div>
      <div class="fval${v?'':' empty'}">${v?esc(v):'—'}</div></div>`;
    if (opts) {
      // Garde une valeur existante même si elle n'est pas dans la liste
      const list = v && !opts.includes(v) ? [v, ...opts] : opts;
      return `<div class="fld"><div class="flbl">${lbl}</div>
      <select class="finput" data-key="${key}"><option value="">—</option>${list.map(o=>`<option${v===o?' selected':''}>${esc(o)}</option>`).join('')}</select></div>`;
    }
    if (type==='textarea') return `<div class="fld full"><div class="flbl">${lbl}</div>
      <textarea class="finput ta" data-key="${key}">${esc(v)}</textarea></div>`;
    if (type==='date') return `<div class="fld"><div class="flbl">${lbl}</div>
      <div class="dt-wrap"><input type="date" class="finput" data-key="${key}" data-datetype="dmy" value="${esc(toInputDate(v))}"><button type="button" class="dt-clear" onclick="clearDt(this)" title="Effacer">✕</button></div></div>`;
    if (type==='time') return `<div class="fld"><div class="flbl">${lbl}</div>
      <div class="dt-wrap"><input type="time" step="1" class="finput" data-key="${key}" value="${esc(v)}"><button type="button" class="dt-clear" onclick="clearDt(this)" title="Effacer">✕</button></div></div>`;
    return `<div class="fld"><div class="flbl">${lbl}</div>
      <input type="text" class="finput" data-key="${key}" value="${esc(v)}"></div>`;
  };

  // Raccourcis : itinéraire et appel
  let quick = '';
  if (!editing) {
    const q = [];
    if (curRow.adresse) {
      const a = encodeURIComponent(curRow.adresse);
      q.push(`<a class="qa" href="https://www.google.com/maps/search/?api=1&query=${a}" target="_blank" rel="noopener">📍 Google Maps</a>`);
      q.push(`<a class="qa" href="https://waze.com/ul?q=${a}&navigate=yes" target="_blank" rel="noopener">🚗 Waze</a>`);
    }
    const tel = phoneOf(curRow.contact);
    if (tel) q.push(`<a class="qa" href="tel:${esc(tel.href)}">📞 ${esc(tel.label)}</a>`);
    if (q.length) quick = `<div class="d-quick">${q.join('')}</div>`;
  }

  document.getElementById('dBody').innerHTML = quick + `
    <div class="dsec"><div class="dsec-ttl">Identification</div><div class="fg2">
      ${f('Chantier','chantier','text',null,true)}
      ${f('Type','type','text',TYPE_CATEGORIES)}
      ${f('Adresse','adresse','text',null,true)} ${f('Contact client','contact')}
      ${f('Accès','acces','text',['Client','Clés','Contact'])}
    </div></div>
    <div class="dsec"><div class="dsec-ttl">Statut & Affectation</div><div class="fg2">
      ${f('Statut','statut','text',STATUT_ORDER)}
      ${f('Technicien','technicien','text',['Nathan','Melvyn','Gary','Gabriel','Logan','Multi','Théo'])}
      ${f('Plans','plans','text',['À faire','Commencé','En attente','À Imprimer','Fait'])}
      ${f('Étiquettes','etiquettes','text',['À Faire !','À Placer !','À Modifier !','Faites'])}
    </div></div>
    <div class="dsec"><div class="dsec-ttl">Planification & Temps</div><div class="fg2">
      ${f('Date début','debut','date')} ${f('Date fin réelle','fin','date')}
      ${f('Temps estimé','temps_estime')} ${f('Temps restant','temps_restant')}
    </div></div>
    <div class="dsec"><div class="dsec-ttl">Contrôle</div><div class="fg2">
      ${f('Contrôle','controle','text',['À prévoir','En attente','Prévu','Fait','Non-conforme !'])}
      ${f('Date contrôle','date_controle','date')} ${f('Heure contrôle','heure_controle','time')}
      ${isFileT(curRow) ? `<div class="fld"><div class="flbl">Facteurs externes</div><div class="fval">📄 Faits (voir Documents)</div></div>` : f('Facteurs externes','facteurs','text',['NON','OUI !'])}
    </div></div>
    ${(curRow.plans_pdf || isFileT(curRow)) ? `<div class="dsec" id="docsSec"><div class="dsec-ttl">Documents</div>
      ${docGroup('Plans PDF', planLinks(curRow), curRow.plans_pdf)}
      ${isFileT(curRow) ? docGroup("Facteurs d'influences", extLinks(curRow), curRow.facteurs) : ''}
    </div>` : ''}
    <div class="dsec"><div class="dsec-ttl">Notes</div><div class="fg2">
      ${f('Note','note','textarea')}
    </div></div>`;
}

async function markDone(rowNum) {
  if (!canWrite()) return;
  const r = allData.find(x => x._row === rowNum);
  if (!r) return;
  if (!confirm(`Marquer le contrôle de « ${r.chantier} » comme fait ?`)) return;
  sync('load', 'Écriture…');
  try {
    const { _row, plans_pdf_liens, facteurs_liens, ...data } = { ...r, controle: 'Fait' };
    const res = await apiWrite({ action:'update', row:_row, expect:r.chantier, data });
    const idx = allData.findIndex(x => x._row === _row);
    if (idx >= 0) allData[idx] = { ...r, controle: 'Fait', _row: res.row || _row };
    filter();
    toast('✅ Contrôle marqué comme fait', 'ok');
    loadData();
  } catch(e) {
    if (e.code === 'AUTH') return;
    sync('err', 'Erreur écriture');
    toast('❌ ' + e.message, 'err', 6000);
    if (e.code === 'CONFLICT') loadData();
  }
}

function clearDt(btn) {
  const inp = btn.previousElementSibling;
  inp.value = '';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}

async function saveDet() {
  if (!canWrite()) return;
  document.querySelectorAll('#dBody [data-key]').forEach(el => {
    let v = el.value;
    if (el.dataset.datetype === 'dmy' && v) {
      const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) v = `${m[3]}/${m[2]}/${m[1]}`;
    }
    curRow[el.dataset.key] = v;
  });
  if (!curRow.chantier.trim()) { toast('⚠️ Le nom du chantier est obligatoire', 'err'); return; }
  const btn = document.getElementById('saveBtn');
  btn.disabled = true; btn.textContent = '⏳ Enregistrement…';
  sync('load', 'Écriture…');
  try {
    const { _row, plans_pdf_liens, facteurs_liens, ...data } = curRow;
    const res = await apiWrite({ action:'update', row:_row, expect:curOrig, data });
    // Mise à jour locale immédiate, puis resynchro complète en arrière-plan
    const idx = allData.findIndex(r => r._row === _row);
    if (res.row) curRow._row = res.row;
    if (idx >= 0) allData[idx] = { ...curRow };
    curOrig = curRow.chantier;
    editing = false; renderDet(); filter();
    toast('✅ Chantier mis à jour dans Google Sheets', 'ok');
    loadData();
  } catch(e) {
    if (e.code === 'AUTH') return;
    sync('err', 'Erreur écriture');
    toast('❌ ' + e.message, 'err', 6000);
    if (e.code === 'CONFLICT') loadData();
  } finally {
    btn.disabled = false;
    btn.innerHTML = SAVE_LABEL;
  }
}

async function confirmDelete() {
  if (!canWrite() || !curRow) return;
  if (!confirm(`Supprimer « ${curRow.chantier} » du Google Sheets ?\n\nCette action est définitive.`)) return;
  sync('load','Suppression…');
  try {
    await apiWrite({ action:'delete', row:curRow._row, expect:curOrig });
    closeDet();
    toast('🗑 Chantier supprimé', 'ok');
    // Les lignes du dessous ont remonté d'un cran : on recharge tout
    loadData();
  } catch(e) {
    if (e.code === 'AUTH') return;
    sync('err', 'Erreur suppression');
    toast('❌ ' + e.message, 'err', 6000);
    if (e.code === 'CONFLICT') loadData();
  }
}

// ═══════════════════════════════════════════════
//  ADD MODAL
// ═══════════════════════════════════════════════
function openAddModal() {
  if (!canWrite()) return;
  document.getElementById('addModal').style.display='flex';
  ['n_chantier','n_adresse','n_contact','n_note','n_debut','n_fin','n_temps'].forEach(id => { document.getElementById(id).value=''; });
  ['n_acces','n_type','n_statut','n_tech','n_plans','n_ctrl','n_etiq'].forEach(id => { document.getElementById(id).selectedIndex=0; });
  // Pré-sélectionne le technicien connecté
  const t = document.getElementById('n_tech');
  const mine = ME && [...t.options].find(o => norm(o.text) === norm(ME.user));
  if (mine) t.value = mine.text;
}

function closeAdd(e) {
  if (!e || e.target === document.getElementById('addModal'))
    document.getElementById('addModal').style.display='none';
}

async function addChantier() {
  if (!canWrite()) return;
  const g = id => document.getElementById(id)?.value?.trim()||'';
  const isoToDmy = s => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : s; };
  const chantier = g('n_chantier'), adresse = g('n_adresse');
  if (!chantier) { toast('⚠️ Le nom du chantier est obligatoire', 'err'); return; }
  if (!adresse) { toast("⚠️ L'adresse est obligatoire", 'err'); return; }

  const btn = document.getElementById('addBtn');
  btn.disabled=true; btn.textContent='⏳ Création…';
  sync('load','Ajout en cours…');

  const data = {
    chantier, adresse,
    contact: g('n_contact'), acces: g('n_acces'), type: g('n_type'),
    statut: g('n_statut'), technicien: g('n_tech'), plans: g('n_plans'),
    debut: isoToDmy(g('n_debut')), fin: isoToDmy(g('n_fin')), temps_estime: g('n_temps'),
    temps_restant: '', controle: g('n_ctrl'), date_controle: '', heure_controle: '',
    note: g('n_note'), etiquettes: g('n_etiq'),
  };

  try {
    await apiWrite({ action:'add', data });
    closeAdd();
    toast('✅ Chantier ajouté dans Google Sheets !', 'ok');
    await loadData();
  } catch(e) {
    if (e.code === 'AUTH') return;
    sync('err','Erreur ajout');
    toast('❌ ' + e.message, 'err', 6000);
  } finally {
    btn.disabled=false;
    btn.innerHTML = ADD_LABEL;
  }
}
