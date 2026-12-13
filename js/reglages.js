/* ═══ T.I.S : js/reglages.js ═══
 * écran « ⚙️ Réglages notifications » (rôle Admin seulement, V40).
 * Ordre de chargement (index.html) : commun → notifications → reglages → conformites → conformites-fiche → taches → demarrage.
 * Toutes les fonctions et variables sont globales et partagées entre les fichiers.
 */

// ═══════════════════════════════════════════════
//  RÉGLAGES NOTIFICATIONS (rôle Admin seulement, V40)
// ═══════════════════════════════════════════════
// Les réglages restent dans l'onglet « Notifications » du Sheet. Ils sont lus à l'ouverture de la
// fenêtre (getReglages) ; seules les cases modifiées sont envoyées (setReglages). Code.gs v7 refuse
// ces actions (FORBIDDEN) à tout autre rôle que Admin.
let REG = null;          // réponse de getReglages
let regOrig = {};        // valeurs lues   : { 'CODE|qui': valeur }  (qui = 'valeur' ou prénom)
let regCur = {};         // valeurs à l'écran
let regBusy = false;
let regPv = null;        // dernier aperçu reçu
const REG_JOURS = [['lun','lundi'],['mar','mardi'],['mer','mercredi'],['jeu','jeudi'],['ven','vendredi'],['sam','samedi'],['dim','dimanche']];
const REG_N = [
  { n: 'N1', titre: '📅 N1 · Contrôles de demain', aide: "La veille, à l'heure choisie. Le dernier jour d'envoi de la semaine couvre aussi les jours suivants (vendredi → samedi, dimanche, lundi).", heure: true },
  { n: 'N2', titre: '🆕 N2 · Nouveau contrôle à planifier', aide: "Dès que ça arrive (vérifié toutes les 15 minutes). En dehors des jours et heures d'envoi : reporté au jour d'envoi suivant, à l'heure de report." },
  { n: 'N3', titre: '📐 N3 · Plans à faire', aide: 'Une fois par semaine, au jour et à l\'heure choisis.', jour: true, heure: true },
  { n: 'N4', titre: '📋 N4 · Tâches en attente', aide: 'Une fois par semaine : résumé de « Mes tâches » (+ contrôles de la semaine s\'il y en a).', jour: true, heure: true },
];
const REG_PERS_N = [
  { code: 'N1', lib: '📅 Contrôles de demain', choix: true },
  { code: 'N2', lib: '🆕 Nouveau contrôle à planifier' },
  { code: 'N3', lib: '📐 Plans à faire', choix: true },
  { code: 'N4', lib: '📋 Tâches en attente' },
];
const regKey = (code, qui) => code + '|' + qui;
function regGen(code) { return ((REG && REG.general) || []).find(g => g.code === code) || {}; }

async function openReglages() {
  if (!isAdmin()) return;
  closeCompte();
  REG = null; regOrig = {}; regCur = {}; regPv = null;
  document.getElementById('regModal').style.display = 'flex';
  document.querySelector('#regModal .modal').scrollTop = 0;
  regBody('<div class="loading"><div class="spin"></div> Lecture des réglages…</div>');
  regMsg();
  try {
    const res = await apiGet({ action: 'getReglages' });
    if (res.error) throw new Error(res.error);
    if (res.me) applyMe(res.me);
    if (document.getElementById('regModal').style.display === 'none') return;
    regCharger(res);
  } catch(e) {
    if (e.code === 'AUTH') return;
    regBody(`<div class="err-box">❌ ${esc(e.message)}</div><button class="btn btn-secondary" onclick="openReglages()">Réessayer</button>`);
  }
}

function closeReglages(e) {
  if (e && e.target !== document.getElementById('regModal')) return;
  const n = regDiff().length;
  if (n && !confirm(`Fermer sans enregistrer ${n > 1 ? 'les ' + n + ' modifications' : 'la modification'} ?`)) return;
  forceCloseReglages();
}
function forceCloseReglages() {
  const m = document.getElementById('regModal');
  if (m) m.style.display = 'none';
  REG = null; regOrig = {}; regCur = {}; regPv = null;
}
function regGo(id) { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function regBody(html) { document.getElementById('regBody').innerHTML = html; }

function regCharger(res) {
  REG = res;
  regOrig = {};
  (res.general || []).forEach(g => { regOrig[regKey(g.code, 'valeur')] = g.valeur; });
  (res.personnes || []).forEach(p => {
    ['N1', 'N2', 'N3', 'N4'].forEach(k => { regOrig[regKey(k, p.nom)] = p[k]; });
    Object.keys(p.T || {}).forEach(k => { regOrig[regKey(k, p.nom)] = p.T[k]; });
  });
  regCur = Object.assign({}, regOrig);
  regRender();
  regMsg();
}

// Champs (data-k = 'CODE|qui', data-t = type)
function regSelect(code, qui, opts) {
  const k = regKey(code, qui), v = regCur[k];
  const o = opts.map(x => Array.isArray(x) ? x : [x, x]);
  if (v != null && !o.some(x => x[0] === v)) o.unshift([v, v]);
  return `<select class="finput" data-k="${esc(k)}" onchange="regSet(this)">${o.map(x => `<option value="${esc(x[0])}"${x[0] === v ? ' selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`;
}
function regTime(code) {
  const k = regKey(code, 'valeur');
  return `<input type="time" class="finput" data-k="${esc(k)}" value="${esc(regCur[k] || '')}" onchange="regSet(this)">`;
}
function regChk(code, qui) {
  const k = regKey(code, qui);
  return `<input type="checkbox" data-t="bool" data-k="${esc(k)}"${regCur[k] ? ' checked' : ''} onchange="regSet(this)">`;
}
function regDays() {
  const k = regKey('ENVOI_JOURS', 'valeur');
  const pris = String(regCur[k] || '').split(/\s*,\s*/);
  return `<div class="rg-days">${REG_JOURS.map(j => `<label class="rg-day"><input type="checkbox" data-t="jours" data-k="${k}" data-jour="${j[0]}"${pris.includes(j[0]) ? ' checked' : ''} onchange="regSet(this)"><span>${j[0]}</span></label>`).join('')}</div>`;
}
function regFld(code, input, full) {
  const g = regGen(code);
  return `<div class="fld${full ? ' full' : ''}"><div class="flbl">${esc(g.lib || code)}</div>${input}${g.explication ? `<div class="rg-help">${esc(g.explication)}</div>` : ''}${g.present === false ? '<div class="rg-note">Ligne absente de l\'onglet : non modifiable.</div>' : ''}</div>`;
}

function regSet(el) {
  const k = el.dataset.k;
  if (el.dataset.t === 'bool') regCur[k] = el.checked;
  else if (el.dataset.t === 'jours') regCur[k] = [...document.querySelectorAll('#regBody [data-jour]')].filter(x => x.checked).map(x => x.dataset.jour).join(', ');
  else regCur[k] = el.value;
  if (el.dataset.n) document.getElementById('rgN_' + el.dataset.n).classList.toggle('off', !el.checked);
  regMsg();
}
function regDiff() {
  if (!REG) return [];
  return Object.keys(regCur).filter(k => regCur[k] !== regOrig[k]).map(k => {
    const i = k.indexOf('|');
    return { code: k.slice(0, i), qui: k.slice(i + 1), valeur: regCur[k] };
  });
}
function regMsg(txt) {
  const m = document.getElementById('regMsg'), b = document.getElementById('regSave');
  const n = regDiff().length;
  m.textContent = txt || (n ? `✏️ ${n} modification${n > 1 ? 's' : ''}` : (REG ? 'Aucune modification' : ''));
  m.classList.toggle('dirty', !txt && n > 0);
  b.disabled = regBusy || !n;
  b.textContent = regBusy ? '⏳ Enregistrement…' : 'Enregistrer';
}
function regErreur(msg) {
  const z = document.getElementById('regErr');
  if (z) { z.innerHTML = msg ? `<div class="err-box">❌ ${esc(msg)}</div>` : ''; if (msg) document.getElementById('regBody').closest('.modal').scrollTop = 0; }
}

function regActif(id) {
  const a = REG.activations && REG.activations[id];
  const ap = a && a.appareils ? Object.keys(a.appareils) : [];
  if (!ap.length) return '🔕 Notifications jamais activées';
  const on = ap.filter(x => a.appareils[x].etat === 'on');
  return on.length ? '🔔 Activées sur : ' + esc(on.join(', ')) : '🔕 Désactivées (' + esc(ap.join(', ')) + ')';
}
function regBoutonTest(nom, id) {
  return `<button class="btn btn-secondary btn-sm" data-qui="${esc(nom)}" data-id="${esc(id)}" onclick="regTest(this)">🔔 Envoyer un test</button>`;
}

function regRender() {
  const R = REG;
  if (!R.onglet) {
    regBody(`<div class="err-box">L'onglet « Notifications » n'existe pas encore dans le Google Sheet. Dans Apps Script, lance « installerNotifications ».</div>`);
    return;
  }
  const h = ['<div id="regErr"></div>'];
  h.push(`<div class="rg-info">Les changements comptent dès le prochain passage (dans les 15 minutes). Les rubriques de « Mes tâches » changent à la synchronisation suivante de chacun.</div>`);

  // Général
  h.push(`<div class="dsec rg-sec" id="rgGen"><div class="dsec-ttl">Général</div><div class="fg2">`);
  h.push(regFld('ENVOI_MODE', regSelect('ENVOI_MODE', 'valeur', [['TEST', 'TEST (tout à une seule personne)'], ['RÉEL', 'RÉEL (chacun reçoit les siens)']])));
  h.push(regFld('TEST_PERSONNE', regSelect('TEST_PERSONNE', 'valeur', (R.acces || []).map(p => p.nom))));
  h.push(regFld('ENVOI_JOURS', regDays(), true));
  h.push(regFld('ENVOI_DEBUT', regTime('ENVOI_DEBUT')));
  h.push(regFld('ENVOI_FIN', regTime('ENVOI_FIN')));
  h.push(regFld('REPORT_HEURE', regTime('REPORT_HEURE')));
  h.push(`</div></div>`);

  // N1 à N4
  h.push(`<div class="dsec rg-sec" id="rgNotif"><div class="dsec-ttl">Notifications N1 à N4</div>`);
  REG_N.forEach(x => {
    const on = regCur[regKey(x.n + '_ACTIF', 'valeur')] !== false;
    const row = (x.jour || x.heure) ? `<div class="rg-n-row">${x.jour ? `<div class="fld"><div class="flbl">Jour</div>${regSelect(x.n + '_JOUR', 'valeur', REG_JOURS)}</div>` : ''}${x.heure ? `<div class="fld"><div class="flbl">Heure</div>${regTime(x.n + '_HEURE')}</div>` : ''}</div>` : '';
    h.push(`<div class="rg-n${on ? '' : ' off'}" id="rgN_${x.n}"><div class="rg-n-top"><label class="rg-sw"><input type="checkbox" data-t="bool" data-n="${x.n}" data-k="${x.n}_ACTIF|valeur"${on ? ' checked' : ''} onchange="regSet(this)"><span>✓</span></label><div><div class="rg-n-ttl">${x.titre}</div><div class="rg-help">${esc(x.aide)}</div></div></div>${row}</div>`);
  });
  h.push(`</div>`);

  // Une carte par personne
  h.push(`<div class="dsec rg-sec" id="rgPers"><div class="dsec-ttl">Personnes</div>`);
  h.push(`<div class="rg-help" style="margin:-4px 0 12px">« Tous » : tous les chantiers ; « Les siens » : seulement ceux où la personne est le technicien. Rubriques : « Plans … (tous) » remplace « Mes plans », « Prochains contrôles (tous) » remplace « Mes prochains contrôles ».</div><div class="rg-cards">`);
  (R.personnes || []).forEach(p => {
    const ligneN = x => x.choix
      ? `<div class="rg-line"><span class="lbl">${x.lib}</span>${regSelect(x.code, p.nom, ['Tous', 'Les siens', 'Non'])}</div>`
      : `<label class="rg-chk">${regChk(x.code, p.nom)}<span>${x.lib}</span></label>`;
    const rub = partie => (R.rubriques || []).filter(r => r.partie === partie).map(r => `<label class="rg-chk">${regChk(r.code, p.nom)}<span>${esc(r.lib)}</span></label>`).join('');
    h.push(`<div class="rg-card"><div class="rg-card-hdr"><span class="rg-card-nom">${esc(p.nom)}</span>${p.acces ? regBoutonTest(p.nom, p.id) : ''}</div>
      <div class="rg-test" id="rgT_${esc(p.id)}"></div>
      <div class="rg-act">${regActif(p.id)}</div>
      ${p.acces ? '' : '<div class="rg-note">⚠️ Pas de code dans l\'onglet Accès : ne reçoit rien.</div>'}
      <div class="rg-sub">Notifications</div>${REG_PERS_N.map(ligneN).join('')}
      <div class="rg-sub">Mes tâches · À faire</div>${rub('À faire')}
      <div class="rg-sub">Mes tâches · Pour info</div>${rub('Pour info')}</div>`);
  });
  (R.sansColonne || []).forEach(p => {
    h.push(`<div class="rg-card"><div class="rg-card-hdr"><span class="rg-card-nom">${esc(p.nom)}</span>${regBoutonTest(p.nom, p.id)}</div>
      <div class="rg-test" id="rgT_${esc(p.id)}"></div>
      <div class="rg-act">${regActif(p.id)}</div>
      <div class="rg-note">Pas encore de colonne dans l'onglet « Notifications » : profil technicien par défaut. Pour régler ses notifications ici, lance « installerNotifications » dans Apps Script.</div></div>`);
  });
  h.push(`</div></div>`);

  // Activations
  const vus = {}, lignes = [];
  const ajoutAct = (id, nom) => {
    if (vus[id]) return; vus[id] = true;
    const a = R.activations && R.activations[id];
    const ap = a && a.appareils ? Object.keys(a.appareils) : [];
    if (!ap.length) { lignes.push(`<tr><td>${esc(nom)}</td><td colspan="2" style="color:var(--txt3)">jamais activé</td></tr>`); return; }
    ap.forEach((x, i) => {
      const d = a.appareils[x];
      lignes.push(`<tr><td>${i ? '' : esc(nom)}</td><td>${esc(x)}</td><td>${d.etat === 'on' ? '✅ activé' : '🔕 désactivé'}${d.date ? `<small>depuis le ${esc(d.date)}</small>` : ''}</td></tr>`);
    });
  };
  (R.personnes || []).concat(R.sansColonne || []).forEach(p => ajoutAct(p.id, p.nom));
  Object.keys(R.activations || {}).forEach(id => ajoutAct(id, (R.activations[id].nom || id).split('(')[0].trim()));
  h.push(`<div class="dsec rg-sec" id="rgAct"><div class="dsec-ttl">Activations</div>
    <div class="rg-help" style="margin:-4px 0 10px">D'après l'app (bouton 🔔 de chacun). Pour être sûr qu'une personne reçoit bien : « Envoyer un test » sur sa carte.</div>
    <div class="tbl-wrap"><table class="rg-tbl"><thead><tr><th>Personne</th><th>Appareil</th><th>État</th></tr></thead><tbody>${lignes.join('')}</tbody></table></div></div>`);

  // Aperçu
  h.push(`<div class="dsec rg-sec" id="rgPv"><div class="dsec-ttl">Aperçu</div>
    <div class="rg-help" style="margin:-4px 0 10px">Ce que chacun recevrait si chaque notification partait maintenant, avec les réglages <b>enregistrés</b> (en vrai, N1, N3 et N4 partent à leur jour et heure). Rien n'est envoyé.</div>
    <button class="btn btn-secondary" id="regPvBtn" onclick="regApercu()">👁 Voir ce que chacun recevrait</button>
    <div id="regPvZone" style="margin-top:12px"></div></div>`);
  regBody(h.join(''));
  regRenderPv();
}

async function regTest(btn) {
  const z = document.getElementById('rgT_' + btn.dataset.id), nom = btn.dataset.qui;
  btn.disabled = true; z.className = 'rg-test'; z.textContent = '⏳ Envoi…';
  try {
    const res = await apiGet({ action: 'testNotif', qui: nom });
    if (res.error) throw new Error(res.error);
    if (res.statut === 'envoye') { z.className = 'rg-test ok'; z.textContent = '✅ Envoyée à ' + nom + ' : elle doit arriver dans quelques secondes.'; }
    else if (res.statut === 'aucun') { z.className = 'rg-test warn'; z.textContent = '⚠️ Rien envoyé : aucun appareil abonné. ' + nom + ' doit activer 🔔 dans son app.'; }
    else { z.className = 'rg-test err'; z.textContent = '❌ ' + (res.detail || 'Erreur d\'envoi'); }
  } catch(e) {
    if (e.code === 'AUTH') return;
    z.className = 'rg-test err'; z.textContent = '❌ ' + e.message;
  }
  btn.disabled = false;
}

async function regApercu() {
  const b = document.getElementById('regPvBtn');
  b.disabled = true; b.textContent = '⏳ Calcul…';
  try {
    const res = await apiGet({ action: 'apercu' });
    if (res.error) throw new Error(res.error);
    regPv = res;
    regRenderPv();
  } catch(e) {
    if (e.code === 'AUTH') return;
    document.getElementById('regPvZone').innerHTML = `<div class="err-box">❌ ${esc(e.message)}</div>`;
  }
  const b2 = document.getElementById('regPvBtn');
  if (b2) { b2.disabled = false; b2.textContent = regPv ? '🔄 Recalculer' : '👁 Voir ce que chacun recevrait'; }
}

function regRenderPv() {
  const z = document.getElementById('regPvZone');
  if (!z) return;
  const P = regPv;
  if (!P) { z.innerHTML = ''; return; }
  if (P.absent) { z.innerHTML = '<div class="rg-pv-rien">Onglet « Notifications » absent.</div>'; return; }
  const h = [`<div class="rg-help" style="margin-bottom:10px">Calculé le ${esc(P.quand || '')}. ` + (P.mode === 'REEL'
    ? 'Mode RÉEL : chacun reçoit les siens.'
    : `<b style="color:var(--warn)">Mode TEST</b> : en vrai, tout irait à ${esc(P.testNom || '?')}, titre précédé de « [pour …] ».`) + '</div>'];
  const pers = ((REG && REG.acces) || []).slice();
  const ids = pers.map(p => p.id);
  P.sections.forEach(s => s.messages.forEach(m => { if (!ids.includes(m.id)) { ids.push(m.id); pers.push({ id: m.id, nom: m.pour }); } }));
  pers.forEach(p => {
    const msgs = [];
    P.sections.forEach(s => s.messages.filter(m => m.id === p.id).forEach(m => msgs.push(
      `<div class="rg-pv-msg${s.actif ? '' : ' off'}"><div class="rg-pv-ttl">${esc(s.code)} · ${esc(m.titre)}${s.actif ? '' : ' <span style="color:var(--txt3);font-weight:400">(désactivée : ne partirait pas)</span>'}</div><div class="rg-pv-txt">${esc(m.lignes.join('\n'))}</div></div>`)));
    h.push(`<div class="rg-pv"><div class="rg-pv-nom">${esc(p.nom)}</div>${msgs.length ? msgs.join('') : '<div class="rg-pv-rien">Rien à recevoir pour l\'instant.</div>'}</div>`);
  });
  if (P.file) h.push(`<div class="rg-help">En attente de report : ${P.file} contrôle(s) à planifier.</div>`);
  z.innerHTML = h.join('');
}

async function saveReglages() {
  const ch = regDiff();
  if (!ch.length || regBusy) return;
  if (regCur['ENVOI_JOURS|valeur'] === '') { regErreur('Choisis au moins un jour d\'envoi.'); return; }
  regBusy = true; regErreur(''); regMsg();
  let n = 0;
  try {
    // Réglages généraux d'abord, dans le même envoi (les heures et les jours sont contrôlés ensemble),
    // puis par paquets de 40 cases (limite de longueur d'adresse).
    const gen = ch.filter(c => c.qui === 'valeur'), pers = ch.filter(c => c.qui !== 'valeur');
    const paquets = [gen.concat(pers.splice(0, Math.max(0, 40 - gen.length)))];
    while (pers.length) paquets.push(pers.splice(0, 40));
    for (const p of paquets) {
      if (!p.length) continue;
      const res = await apiGet({ action: 'setReglages', payload: JSON.stringify(p) });
      if (res.error) { const e = new Error(res.error); e.code = res.code; throw e; }
      p.forEach(c => { regOrig[regKey(c.code, c.qui)] = c.valeur; });
      n += res.ecrits || p.length;
    }
    toast(`✅ Réglages enregistrés (${n} case${n > 1 ? 's' : ''})`, 'ok');
    regPv = null; regRenderPv();
    const b = document.getElementById('regPvBtn'); if (b) b.textContent = '👁 Voir ce que chacun recevrait';
    loadData();   // met à jour mes propres rubriques de « Mes tâches »
  } catch(e) {
    if (e.code !== 'AUTH') regErreur(e.message + (n ? ` (${n} case${n > 1 ? 's' : ''} déjà enregistrée${n > 1 ? 's' : ''})` : ''));
  }
  regBusy = false;
  if (REG) regMsg();
}
