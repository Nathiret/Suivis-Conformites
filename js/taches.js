/* ═══ T.I.S : js/taches.js ═══
 * page « 📋 Mes tâches ». Les définitions (12.5) existent en double dans Code.gs : toujours les garder identiques.
 * Ordre de chargement (index.html) : commun → notifications → reglages → conformites → conformites-fiche → taches → demarrage.
 * Toutes les fonctions et variables sont globales et partagées entre les fichiers.
 */

// ═══════════════════════════════════════════════
//  MES TÂCHES (étape 3, section 12.6)
// ═══════════════════════════════════════════════
// Mêmes rubriques et mêmes règles que Code.gs (RUBRIQUES, définitions 12.5, tachesDe) : les garder identiques.
const VUES = ['table', 'cards', 'ctrl', 'taches'];
const RUBRIQUES_T = [
  { code: 'T_CTRL_A_PLANIFIER', info: false, lib: '📝 Contrôles à planifier',                    tous: true  },
  { code: 'T_PLANS_TOUS',       info: false, lib: '📐 Plans à faire',                            tous: true  },
  { code: 'T_PLANS_MIENS',      info: false, lib: '📐 Mes plans à faire',                        tous: false },
  { code: 'T_PLANS_IMPRIMER',   info: false, lib: '🖨️ Plans à imprimer',                         tous: true  },
  { code: 'T_ETIQUETTES',       info: false, lib: '🏷️ Étiquettes à faire / placer / modifier',   tous: true  },
  { code: 'T_A_PLANNIFIER',     info: false, lib: '🗓 Chantiers à planifier',                     tous: true  },
  { code: 'T_ACOMPTE',          info: false, lib: '💶 Chantiers en attente d\'acompte',           tous: true  },
  { code: 'T_EN_COURS',         info: false, lib: '🚧 Mes chantiers en cours',                    tous: false },
  { code: 'T_CTRL_TOUS',        info: true,  lib: '📅 Prochains contrôles',                       tous: true  },
  { code: 'T_CTRL_MIENS',       info: true,  lib: '📅 Mes prochains contrôles',                   tous: false },
];
// Profils par défaut (= PROFILS_DEFAUT de Code.gs) : utilisés seulement si le script ne renvoie pas les rubriques
const PROFILS_T = {
  nathan:  ['T_CTRL_A_PLANIFIER', 'T_PLANS_TOUS', 'T_PLANS_IMPRIMER', 'T_ETIQUETTES', 'T_A_PLANNIFIER', 'T_ACOMPTE', 'T_EN_COURS', 'T_CTRL_TOUS'],
  david:   ['T_CTRL_A_PLANIFIER', 'T_A_PLANNIFIER', 'T_ACOMPTE', 'T_PLANS_IMPRIMER', 'T_ETIQUETTES', 'T_CTRL_TOUS'],
  gabriel: ['T_A_PLANNIFIER', 'T_PLANS_MIENS', 'T_EN_COURS', 'T_CTRL_TOUS'],
};
const PROFIL_TECH_T = ['T_PLANS_MIENS', 'T_EN_COURS', 'T_CTRL_MIENS'];

// Rubriques reçues du script, gardées pour l'ouverture instantanée (copie locale)
function setTaches(T) {
  TACHES = (T && typeof T === 'object') ? T : null;
  if (TACHES) lsSet(LS.taches, JSON.stringify({ user: ME && ME.user, T: TACHES }));
  else lsDel(LS.taches);
  updateTkPin();
}
function loadTaches() {
  TACHES = null;
  try {
    const c = JSON.parse(lsGet(LS.taches) || 'null');
    if (c && c.T && ME && c.user === ME.user) TACHES = c.T;
  } catch(e) {}
}
function rubriquesMoi() {
  if (TACHES) return TACHES;
  const T = {};
  (PROFILS_T[notifId()] || PROFIL_TECH_T).forEach(c => { T[c] = true; });
  return T;
}

// Définitions 12.5 (mêmes noms que dans Code.gs, préfixe t)
function tTermine(r)      { return norm(r.statut) === 'termine'; }
function tCtrlPrevu(r)    { return ['prevu', 'planifie'].includes(norm(r.controle)); }
function tCtrlAVenir(r, auj) { const d = dateNum(r.date_controle); return tCtrlPrevu(r) && !!d && d >= auj; }
function tPlansPrets(r)   { const p = norm(r.plans); return !p || p === 'fait' || p === 'a imprimer'; }
function tCtrlAPlanifier(r, auj) {
  const k = norm(r.controle), d = dateNum(r.date_controle);
  return tTermine(r) && !(d && d >= auj) && ((k === 'a prevoir' && tPlansPrets(r)) || k.indexOf('non-conforme') === 0);
}
function tPlanAFaire(r)   { return norm(r.plans) === 'a faire' && (norm(r.statut) === 'en cours' || tTermine(r)); }
function tInflExt(r)      { return norm(r.facteurs).replace(/\s/g, '') === 'oui!'; }
function tPlanAImprimer(r){ return norm(r.plans) === 'a imprimer' && tTermine(r); }
function tEtiqATraiter(r) { return tTermine(r) && ['afaire', 'aplacer', 'amodifier'].includes(norm(r.etiquettes).replace(/[\s!]/g, '')); }
function tAPlannifier(r)  { return ['aplannifier', 'aplanifier'].includes(norm(r.statut).replace(/\s/g, '')); }
function tAcompte(r)      { return norm(r.statut) === 'attente acompte'; }
function tAMoi(r, id)     { return norm(String(r.technicien || '').split('(')[0]) === id; }   // « Multi », vide, Eddy, Logan → personne

// Rubriques de la personne connectée : [{ code, info, lib, tous, liste }] (= tachesDe de Code.gs)
function mesTaches() {
  const T = rubriquesMoi(), id = notifId(), auj = dateNum(dmy(new Date()));
  const regles = {
    T_CTRL_A_PLANIFIER: r => tCtrlAPlanifier(r, auj),
    T_PLANS_TOUS:       tPlanAFaire,
    T_PLANS_MIENS:      r => tPlanAFaire(r) && tAMoi(r, id),
    T_PLANS_IMPRIMER:   tPlanAImprimer,
    T_ETIQUETTES:       tEtiqATraiter,
    T_A_PLANNIFIER:     tAPlannifier,
    T_ACOMPTE:          tAcompte,
    T_EN_COURS:         r => norm(r.statut) === 'en cours' && tAMoi(r, id),
    T_CTRL_TOUS:        r => tCtrlAVenir(r, auj),
    T_CTRL_MIENS:       r => tCtrlAVenir(r, auj) && tAMoi(r, id),
  };
  const parDate = (a, b) => ((dateNum(a.date_controle) || 99999999) - (dateNum(b.date_controle) || 99999999)) ||
    (a.heure_controle || '99').localeCompare(b.heure_controle || '99') || a.chantier.localeCompare(b.chantier, 'fr');
  return RUBRIQUES_T.filter(x => T[x.code] &&
      !(x.code === 'T_PLANS_MIENS' && T.T_PLANS_TOUS) && !(x.code === 'T_CTRL_MIENS' && T.T_CTRL_TOUS))
    .map(x => {
      const liste = allData.filter(regles[x.code]);
      if (x.info) liste.sort(parDate);
      else if (x.code === 'T_CTRL_A_PLANIFIER') liste.sort(parFin);   // V41 : même ordre que la vue Contrôles
      return { ...x, liste };
    });
}
function nbAFaire(rubs) { return rubs.filter(x => !x.info).reduce((n, x) => n + x.liste.length, 0); }

// Pastille rouge du bouton 📋 : nombre de lignes « À faire »
function updateTkPin() {
  const n = (loaded && ME) ? nbAFaire(mesTaches()) : 0;
  document.querySelectorAll('.tk-pin').forEach(p => {
    p.textContent = n > 99 ? '99+' : n;
    p.style.display = n ? '' : 'none';
  });
  document.querySelectorAll('.tk-btn').forEach(b => { b.title = 'Mes tâches' + (n ? ` : ${n} à faire` : ''); });
}

function jourCourt(s) {
  const n = dateNum(s);
  if (!n) return '';
  const auj = dateNum(dmy(new Date())), dem = dateNum(dmy(new Date(Date.now() + 86400000)));
  if (n === auj) return "Aujourd'hui";
  if (n === dem) return 'Demain';
  const d = new Date(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100);
  return ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getDay()] + ' ' + s.slice(0, 5);
}

function tacheItem(r, x) {
  const ext = tInflExt(r) ? `<span class="badge b-rouge">⚠️ + influences externes à faire</span>` : '';
  const c = x.code;
  let badges = '';
  if (c === 'T_CTRL_A_PLANIFIER')    badges = bCtrlCard(r.controle) + bPlanCard(r.plans) + ext;
  else if (c.startsWith('T_PLANS_')) badges = bPlanCard(r.plans) + (c === 'T_PLANS_IMPRIMER' ? '' : ext);
  else if (c === 'T_ETIQUETTES')     badges = bEtiqCard(r.etiquettes);
  else if (c === 'T_EN_COURS')       badges = bPlanCard(r.plans) + ext;
  else if (!x.info && r.type)        badges = `<span class="badge b-def">${esc(r.type)}</span>`;
  const auj = dateNum(dmy(new Date()));
  const when = x.info ? `<div class="tk-when${dateNum(r.date_controle) === auj ? ' today' : ''}"><b>${esc(jourCourt(r.date_controle))}</b>` +
    (r.heure_controle ? `<span>${esc(r.heure_controle.slice(0, 5))}</span>` : `<span class="none">heure à confirmer</span>`) + `</div>` : '';
  const tech = (x.tous && r.technicien) ? `<span class="tech-tag">${esc(r.technicien)}</span>` : '';
  return `
    <div class="ctl-item" onclick="openDet(${r._row})">
      ${when}
      <div class="ctl-main">
        <div class="ctl-name">${esc(r.chantier)}</div>
        <div class="ctl-addr">📍 ${esc(r.adresse) || '—'}</div>
        ${finTxt(r)}
        ${badges ? `<div class="ctl-badges">${badges}</div>` : ''}
      </div>
      <div class="ctl-side">${tech}</div>
    </div>`;
}

function renderTaches(el) {
  const rubs = mesTaches();
  const faire = rubs.filter(x => !x.info && x.liste.length), info = rubs.filter(x => x.info && x.liste.length);
  const n = nbAFaire(rubs);
  const prenom = ME ? String(ME.user).split('(')[0].trim() : '';
  const bloc = x => secOpen('tk_' + x.code, x.lib, x.liste.length) +
    `<div class="ctl-list">${x.liste.map(r => tacheItem(r, x)).join('')}</div></div></div>`;
  let html = `<div class="tk-page"><div class="tk-title">📋 Mes tâches${prenom ? ' · ' + esc(prenom) : ''}</div>`;
  if (!rubs.length) {
    el.innerHTML = html + `<div class="tk-sub">Aucune rubrique n'est cochée pour toi dans les réglages des notifications.</div></div>`;
    return;
  }
  html += `<div class="tk-sub">Toutes les tâches en attente, sans tenir compte des filtres. Touche une ligne pour ouvrir le chantier.</div>`;
  if (rubs.some(x => !x.info)) {
    html += `<div class="tk-part faire">À faire <span class="cbadge">${n}</span></div>`;
    html += faire.length ? faire.map(bloc).join('') : `<div class="tk-ok">Rien à faire 👍</div>`;
  }
  if (info.length) html += `<div class="tk-part info">Pour info</div>` + info.map(bloc).join('');
  el.innerHTML = html + '</div>';
}
