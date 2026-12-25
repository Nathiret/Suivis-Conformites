/* ═══ T.I.S : js/commun.js ═══
 * état, démarrage (init), connexion, panneau Compte + thème, API, synchro et copie locale,
 * fermeture des fenêtres (clic sur le fond), utilitaires, actualisation automatique.
 * Ordre de chargement (index.html) : commun → notifications → reglages → conformites → conformites-fiche → taches → demarrage.
 * Toutes les fonctions et variables sont globales et partagées entre les fichiers.
 */

// ═══════════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════════
let API_URL = '';
let TOKEN = '';
let ME = null;            // { user, role: 'admin' | 'ecriture' | 'lecture' }  (admin = écriture + réglages, V40)
let allData = [];
let filtered = [];
let view = 'table';
let sortKey = null;
let sortDir = 1;
let curRow = null;
let curOrig = '';         // nom du chantier tel qu'il était à l'ouverture (vérifié par le script)
let editing = false;
let mineOnly = false;
let showDone = false;
let showOverdue = false;   // vue Contrôles : contrôles « Prévu » à date dépassée affichés      // section « Chantiers archivés » dépliée
let mainRows = [];         // chantiers affichés dans la liste principale
let doneRows = [];         // chantiers dont le contrôle est fait (section repliable)
let loading = false;
let loaded = false;
let lastSync = 0;
let TACHES = null;         // rubriques de « Mes tâches » de la personne (envoyées par Code.gs v6), null = profil par défaut
let pendingPage = null;
let MODULE = 'conf';       // V43 : partie affichée ('conf' = Conformités, 'devis' = Devis) ; pas retenue : l'app rouvre sur Conformités
// V43 : numéro de version = le ?v= des liens d'index.html (vérifie que le téléphone a bien chargé les nouveaux fichiers)
const APP_VERSION = (() => { try { return 'V' + (new URL(document.currentScript.src).searchParams.get('v') || '?'); } catch(e) { return ''; } })();    // vue demandée par une notification (?page=…), ouverte après la connexion

const STATUT_ORDER = ['En cours','Plannifié','À plannifier','Attente acompte','Terminé'];
const TYPE_CATEGORIES = ['Appartement','Maison','Communs','Commerce','Tertiaire','Borne de Recharge'];
const DATE_KEYS = ['debut','fin','date_controle'];
const MAX_URL = 7500;     // au-delà, Google refuse la requête

const LS = { url:'tis_api_url', token:'tis_token', me:'tis_me', cache:'tis_cache', mine:'tis_mine', lastUser:'tis_last_user', view:'tis_view', taches:'tis_taches' };
function lsGet(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }
function lsSet(k,v){ try { localStorage.setItem(k,v); } catch(e){} }
function lsDel(k){ try { localStorage.removeItem(k); } catch(e){} }

const ICON_SAVE = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
const ICON_PLUS = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>';
const SAVE_LABEL = ICON_SAVE + ' Enregistrer dans Sheets';
const ADD_LABEL  = ICON_PLUS + ' Créer dans Google Sheets';

// ═══════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════
// (appelée tout en bas du script, une fois toutes les constantes définies)
function init() {
  document.getElementById('appVer').textContent = APP_VERSION ? 'Version ' + APP_VERSION : '';
  document.getElementById('saveBtn').innerHTML = SAVE_LABEL;
  document.getElementById('addBtn').innerHTML = ADD_LABEL;

  lireLienConnexion();   // V46 : lien reçu de Nathan (#s=…&u=…)
  API_URL  = lsGet(LS.url) || '';
  TOKEN    = lsGet(LS.token) || '';
  try { ME = JSON.parse(lsGet(LS.me) || 'null'); } catch(e) { ME = null; }
  mineOnly = lsGet(LS.mine) === '1';
  view     = lsGet(LS.view) || (window.innerWidth < 640 ? 'cards' : 'table');
  if (!VUES.includes(view)) view = 'table';
  lirePageUrl();

  document.getElementById('searchInput').addEventListener('input', debounce(filter, 200));
  document.getElementById('loginCode').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  document.getElementById('loginUser').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('loginCode').focus(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (document.getElementById('regModal').style.display !== 'none') closeReglages();
      else if (document.getElementById('compteModal').style.display !== 'none') closeCompte();
      else if (document.getElementById('addModal').style.display !== 'none') closeAdd();
      else if (document.getElementById('dOverlay').style.display !== 'none') closeDet();
    }
    if (!TOKEN || MODULE !== 'conf') return;   // raccourcis Ctrl+K / Ctrl+N : Conformités seulement
    if ((e.ctrlKey||e.metaKey) && e.key === 'k') { e.preventDefault(); document.getElementById('searchInput').focus(); }
    if ((e.ctrlKey||e.metaKey) && e.key === 'n' && canWrite()) { e.preventDefault(); openAddModal(); }
  });
  // Actualise quand on revient sur l'app (téléphone sorti de veille, onglet réactivé)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && TOKEN && !editing && Date.now() - lastSync > 60000) loadData();
  });

  notifInit();

  if (API_URL && TOKEN && ME) {
    loadTaches();
    applyMe(ME);
    showApp();
    renderFromCache();
    loadData();
  } else {
    showSetup();
  }
}

// ═══════════════════════════════════════════════
//  CONNEXION
// ═══════════════════════════════════════════════
// V46 : lien de connexion personnel « https://app.tech-immo.be/#s=<identifiant du script>&u=<prénom> ».
// L'adresse du script n'est jamais écrite dans l'app (dépôt public) : elle arrive par ce lien, est gardée sur
// l'appareil, puis effacée de la barre d'adresse. Ce qui suit # n'est jamais envoyé à l'hébergeur.
function lienConnexion(txt) {
  const m = String(txt || '').match(/#(.*)$/);
  if (!m) return null;
  const p = new URLSearchParams(m[1]);
  const s = p.get('s') || '';
  if (!/^[A-Za-z0-9_-]{40,120}$/.test(s)) return null;
  return { url: 'https://script.google.com/macros/s/' + s + '/exec', user: (p.get('u') || '').trim().slice(0, 40) };
}
// Lit le lien dans l'adresse de la page. Ignoré si on est déjà connecté (un lien ne peut pas détourner une session).
function lireLienConnexion() {
  const l = lienConnexion(location.hash);
  if (!l) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch(e) {}
  if (lsGet(LS.token)) return false;
  lsSet(LS.url, l.url);
  if (l.user) lsSet(LS.lastUser, l.user);
  return true;
}
// Lien collé dans un onglet où l'app est déjà ouverte (la page ne se recharge pas)
window.addEventListener('hashchange', () => {
  if (lireLienConnexion()) { API_URL = lsGet(LS.url) || ''; showSetup(); }
});

function showSetup(msg) {
  document.getElementById('app').style.display = 'none';
  document.getElementById('setupScreen').style.display = 'flex';
  document.body.classList.add('setup-mode');
  document.getElementById('urlBlock').style.display = API_URL ? 'none' : 'block';
  document.getElementById('changeUrlLink').style.display = API_URL ? 'inline' : 'none';
  document.getElementById('apiUrlInput').value = API_URL || '';
  document.getElementById('loginUser').value = lsGet(LS.lastUser) || '';
  document.getElementById('loginCode').value = '';
  setSetupMsg(msg || '');
}

function setSetupMsg(msg) {
  const b = document.getElementById('setupMsg');
  b.style.display = msg ? 'flex' : 'none';
  b.querySelector('span').textContent = msg;
}

function changeUrl() {
  document.getElementById('urlBlock').style.display = 'block';
  document.getElementById('changeUrlLink').style.display = 'none';
  document.getElementById('apiUrlInput').focus();
}

async function doLogin() {
  const urlVisible = document.getElementById('urlBlock').style.display !== 'none';
  let url = API_URL;
  if (urlVisible) {
    url = document.getElementById('apiUrlInput').value.trim();
    const lien = lienConnexion(url);   // V46 : on peut aussi coller le lien de connexion entier (iPhone)
    if (lien) url = lien.url;
    if (!url.startsWith('https://script.google.com/')) { setSetupMsg("Colle le lien de connexion reçu de Nathan (ou l'URL du script)."); return; }
  }
  const user = document.getElementById('loginUser').value.trim();
  const code = document.getElementById('loginCode').value.trim();
  if (!user || !code) { setSetupMsg('Entre ton identifiant et ton code.'); return; }

  const btn = document.getElementById('loginBtn');
  const label = btn.innerHTML;
  btn.disabled = true; btn.textContent = '⏳ Connexion…';
  setSetupMsg('');
  try {
    API_URL = url;
    const res = await apiGet({ action: 'login', user, code });
    if (res.error) {
      if (/Action inconnue/.test(res.error)) throw new Error("Le script Apps Script n'est pas à jour : colle la nouvelle version de Code.gs et redéploie.");
      throw new Error(res.error);
    }
    lsSet(LS.url, url);
    TOKEN = res.token; lsSet(LS.token, TOKEN);
    lsSet(LS.lastUser, user);
    loadTaches();
    applyMe(res.me);
    showApp();
    renderFromCache();
    loadData();
  } catch(e) {
    setSetupMsg(e.message);
  } finally {
    btn.disabled = false; btn.innerHTML = label;
  }
}

function showApp() {
  document.getElementById('setupScreen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.body.classList.remove('setup-mode');
  updateMineChips();
  if (pendingPage) { view = pendingPage; pendingPage = null; }
  setView(view);
}

function applyMe(me) {
  if (!me) return;
  ME = me;
  lsSet(LS.me, JSON.stringify(me));
  const ro = !canWrite();
  document.body.classList.toggle('ro', ro);
  document.getElementById('userName').textContent = me.user;
  document.getElementById('roleTag').style.display = ro ? '' : 'none';
  if (ro && editing) { editing = false; renderDet(); }
  if (!isAdmin()) { forceCloseReglages(); document.getElementById('admZone').style.display = 'none'; }
  notifLogin();
  notifRefresh();
}

function canWrite() { return !!ME && (ME.role === 'ecriture' || ME.role === 'admin'); }
function isAdmin() { return !!ME && ME.role === 'admin'; }
const ROLE_LIB = { admin: 'Admin', ecriture: 'Écriture', lecture: 'Lecture' };

// Panneau « Compte » : nom, rôle, notifications, déconnexion
// V42 : thème (gardé sur cet appareil, clé tis_theme ; « auto » suit le réglage du téléphone / de l'ordinateur)
const THEMES = ['dark', 'light', 'auto'];
const themeMq = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
function themeChoix() { const t = lsGet('tis_theme'); return THEMES.includes(t) ? t : 'dark'; }
function applyTheme() {
  const t = themeChoix();
  const light = t === 'light' || (t === 'auto' && !!themeMq && themeMq.matches);
  document.documentElement.toggleAttribute('data-theme', light);
  if (light) document.documentElement.setAttribute('data-theme', 'light');
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', light ? '#ffffff' : '#161b22');
  document.querySelectorAll('#themeSeg [data-th]').forEach(b => b.classList.toggle('on', b.dataset.th === t));
}
function setTheme(t) { if (!THEMES.includes(t)) return; lsSet('tis_theme', t); applyTheme(); }
if (themeMq) { const f = () => { if (themeChoix() === 'auto') applyTheme(); }; themeMq.addEventListener ? themeMq.addEventListener('change', f) : themeMq.addListener(f); }
applyTheme();   // couleur de la barre Android (meta theme-color) dès le démarrage

function userMenu() {
  applyTheme();
  document.getElementById('cptUser').textContent = ME ? ME.user : '?';
  document.getElementById('cptRole').textContent = ROLE_LIB[ME && ME.role] || 'Lecture';
  document.getElementById('admZone').style.display = isAdmin() ? '' : 'none';
  notifRefresh();
  document.getElementById('compteModal').style.display = 'flex';
}
function closeCompte(e) {
  if (!e || e.target === document.getElementById('compteModal'))
    document.getElementById('compteModal').style.display = 'none';
}
function askLogout() {
  if (confirm('Se déconnecter ?')) { closeCompte(); logout(); }
}

function logout(msg) {
  notifLogout();
  TOKEN = '';
  lsDel(LS.token); lsDel(LS.me); lsDel(LS.cache); lsDel(LS.taches);
  ME = null; allData = []; filtered = []; loaded = false; TACHES = null;
  document.body.classList.remove('ro');
  closeDet(); closeAdd(); closeCompte(); forceCloseReglages();
  notifRefresh();
  showSetup(msg);
}

// Appelé quand le script refuse le jeton (expiré, code changé, accès supprimé)
function authLost(msg) { logout(msg || 'Session expirée, reconnecte-toi.'); }

// ═══════════════════════════════════════════════
//  API
// ═══════════════════════════════════════════════
// Toutes les opérations passent par GET (évite les blocages CORS de POST).
async function apiGet(params = {}) {
  const url = new URL(API_URL);
  if (TOKEN && params.action !== 'login') url.searchParams.set('token', TOKEN);
  Object.entries(params).forEach(([k,v]) => url.searchParams.set(k, v));
  const href = url.toString();
  if (href.length > MAX_URL) {
    throw new Error('Trop de texte à envoyer en une fois (probablement la note). Raccourcis-la puis réessaie.');
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let r;
  try {
    r = await fetch(href, { method: 'GET', cache: 'no-store', redirect: 'follow', signal: ctrl.signal });
  } catch(e) {
    throw new Error(e.name === 'AbortError'
      ? 'Le serveur ne répond pas (délai dépassé). Vérifie ta connexion.'
      : "Connexion impossible. Vérifie ta connexion internet ou l'URL du script.");
  } finally { clearTimeout(timer); }
  if (!r.ok) throw new Error(`Erreur serveur (HTTP ${r.status})` + (href.length > 2000 ? ' : le texte envoyé est peut-être trop long.' : '.'));
  let res;
  try { res = await r.json(); }
  catch(e) { throw new Error("Réponse illisible du script. Vérifie que le déploiement est accessible à « Tout le monde »."); }
  if (res && res.code === 'AUTH' && params.action !== 'login') {
    authLost(res.error);
    const err = new Error(res.error); err.code = 'AUTH'; throw err;
  }
  return res;
}

async function apiWrite({ action, row, expect, data }) {
  const params = { action };
  if (row    != null) params.row     = row;
  if (expect != null) params.expect  = expect;
  if (data   != null) params.payload = JSON.stringify(data);
  const res = await apiGet(params);
  if (res.error) { const e = new Error(res.error); e.code = res.code; throw e; }
  if (res.me) applyMe(res.me);
  return res;
}

// ═══════════════════════════════════════════════
//  DATA
// ═══════════════════════════════════════════════
async function loadData() {
  if (loading || !TOKEN) return;
  loading = true;
  // Si la copie locale est déjà affichée, on garde son libellé pendant la mise à jour
  if (!/^Copie/.test(document.getElementById('syncTxt').textContent)) sync('load', 'Synchronisation…');
  try {
    const res = await apiGet({ action: 'getAll' });
    if (res.error) throw new Error(res.error);
    applyMe(res.me);
    if ('taches' in res) setTaches(res.taches);
    setData(res.data || []);
    saveCache(res.data || []);
    lastSync = Date.now();
    sync('ok', `Sync ${hhmm()}`);
  } catch(e) {
    if (e.code === 'AUTH') return;
    console.error(e);
    if (allData.length) {
      sync('err', 'Hors ligne');
      toast('⚠️ ' + e.message, 'err');
    } else {
      sync('err', 'Erreur de lecture');
      showErr(e.message);
    }
  } finally {
    loading = false;
  }
}

function setData(rows) {
  allData = rows.map(r => ({
    ...r,
    debut:         sanitizeDate(r.debut),
    fin:           sanitizeDate(r.fin),
    date_controle: sanitizeDate(r.date_controle),
  }));
  loaded = true;
  populateFilters();
  filter();
}

function refresh() { loadData(); }

// Ouverture instantanée : on affiche la dernière copie connue pendant la synchro
function saveCache(rows) {
  lsSet(LS.cache, JSON.stringify({ user: ME && ME.user, ts: Date.now(), data: rows }));
}
function renderFromCache() {
  try {
    const c = JSON.parse(lsGet(LS.cache) || 'null');
    if (!c || !Array.isArray(c.data) || !ME || c.user !== ME.user) return;
    setData(c.data);
    const d = new Date(c.ts);
    const sameDay = d.toDateString() === new Date().toDateString();
    sync('load', sameDay ? `Copie ${hhmm(d)} · màj…` : 'Mise à jour…');
  } catch(e) { console.warn('Copie locale illisible', e); }
}

// V41 : une fenêtre (fiche, Nouveau, Compte, Réglages) ne se ferme par un clic sur le fond sombre que si
// le clic a COMMENCÉ et FINI sur le fond (une sélection de texte relâchée sur le fond ne ferme plus rien).
let ovDown = null;
document.addEventListener('pointerdown', e => { ovDown = e.target; }, true);
document.addEventListener('click', e => {
  const t = e.target;
  if (!t || !t.classList || !(t.classList.contains('d-overlay') || t.classList.contains('m-overlay'))) return;
  if (ovDown !== t) e.stopPropagation();
}, true);


// ═══════════════════════════════════════════════
//  MODULES (V43) : sélecteur « Conformités | Devis » en haut
// ═══════════════════════════════════════════════
function setModule(m) {
  MODULE = m === 'devis' ? 'devis' : 'conf';
  document.querySelectorAll('#modSeg [data-mod]').forEach(b => b.classList.toggle('on', b.dataset.mod === MODULE));
  document.body.classList.toggle('m-devis', MODULE === 'devis');
  document.getElementById('mainContent').style.display = MODULE === 'conf' ? '' : 'none';
  document.getElementById('devisContent').style.display = MODULE === 'devis' ? '' : 'none';
  if (MODULE === 'devis') document.getElementById('toolbar').classList.remove('mob-open');
}

// ═══════════════════════════════════════════════
//  UTILS
// ═══════════════════════════════════════════════
function sync(state, txt) {
  document.getElementById('syncDot').className = 'sync-dot '+state;
  document.getElementById('syncTxt').textContent = txt;
}

function showErr(msg) {
  const c = document.getElementById('mainContent');
  c.innerHTML = `<div class="err-box"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg><span>${esc(msg)}</span></div>
    <button class="btn btn-secondary" onclick="refresh()">Réessayer</button>`;
}

function toast(msg, type='ok', dur=3500) {
  const wrap = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className=`toast ${type}`;
  el.textContent=msg;
  wrap.appendChild(el);
  setTimeout(()=>{ el.style.transition='all .25s'; el.style.opacity='0'; el.style.transform='translateY(8px)'; setTimeout(()=>el.remove(),250); }, dur);
}

// Convertit une chaîne de type JS Date en dd/MM/yyyy ; laisse le reste tel quel
function sanitizeDate(v) {
  if (!v) return '';
  const s = String(v).trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
  if (/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)|GMT/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d)) return dmy(d);
  }
  return s;
}

function dmy(d) {
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}
// dd/MM/yyyy → nombre triable aaaammjj (0 si vide ou invalide)
function dateNum(s) {
  const m = String(s||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? +m[3]*10000 + +m[2]*100 + +m[1] : 0;
}
function longDate(s) {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return s;
  const d = new Date(+m[3], +m[2]-1, +m[1]);
  const opts = { weekday:'long', day:'numeric', month:'long' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  const t = d.toLocaleDateString('fr-BE', opts);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function norm(s) { return String(s||'').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,''); }
function esc(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function hhmm(d) { return (d || new Date()).toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit'}); }
function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }
function debounce(fn, ms) { let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a),ms); }; }

// Auto-actualisation toutes les 3 minutes (sauf pendant une modification)
setInterval(() => {
  if (TOKEN && !editing && document.visibilityState === 'visible') loadData();
}, 180000);
