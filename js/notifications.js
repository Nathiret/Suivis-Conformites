/* ═══ T.I.S : js/notifications.js ═══
 * notifications OneSignal (🔔 / 🔕) et ouverture de l'app par une notification (?page=…).
 * Ordre de chargement (index.html) : commun → notifications → reglages → conformites → conformites-fiche → taches → demarrage.
 * Toutes les fonctions et variables sont globales et partagées entre les fichiers.
 */

// ═══════════════════════════════════════════════
//  NOTIFICATIONS (OneSignal, web push)
// ═══════════════════════════════════════════════
// L'App ID est public. La clé secrète est uniquement dans les Propriétés du script Apps Script.
// V46 : une app OneSignal par adresse (nouvelle adresse app.tech-immo.be ; ancienne adresse GitHub jusqu'au renvoi).
const OS_APPS = {
  'app.tech-immo.be': { id: '6619f5f1-fd1d-446c-ac5b-d233ba118a2d', safari: 'web.onesignal.auto.2487def5-35e2-42f0-bbb7-1e786c35cbb1' },
  '': { id: '9f980152-c011-4128-b4c4-426c4898fbae', safari: 'web.onesignal.auto.41aef4b6-51a4-4778-92bc-f3aa3e26acde' },
};
const OS_APP = OS_APPS[location.hostname] || OS_APPS[''];
const ONESIGNAL_APP_ID = OS_APP.id;
const ONESIGNAL_SAFARI_ID = OS_APP.safari;
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
let OS = null;          // objet OneSignal une fois prêt
let osFailed = false;   // SDK pas chargé (hors ligne, bloqueur…)
let osBusy = false;     // activation / désactivation en cours
let osLoggedAs = '';    // prénom lié à cet appareil chez OneSignal

// Prénom envoyé à OneSignal : « Théo (Stagiaire) » → « theo » (même calcul que prenomId() dans Code.gs)
function notifId() { return ME ? norm(String(ME.user).split('(')[0]) : ''; }
function notifDevice() { return IS_IOS ? 'iPhone' : /Android/i.test(navigator.userAgent) ? 'Android' : 'Ordinateur'; }

function notifInit() {
  // Sans le SDK (hors ligne, bloqueur de pub), l'app marche normalement, sans notifications
  setTimeout(() => { if (!OS) { osFailed = true; notifRefresh(); } }, 15000);
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function(OneSignal) {
    try {
      const base = location.pathname.replace(/[^/]*$/, '');   // « /Suivis-Conformites/ »
      await OneSignal.init({
        appId: ONESIGNAL_APP_ID,
        safari_web_id: ONESIGNAL_SAFARI_ID,
        serviceWorkerPath: base.slice(1) + 'OneSignalSDKWorker.js',
        serviceWorkerParam: { scope: base },
        notifyButton: { enable: false },
        welcomeNotification: { disable: true },   // pas de « Thanks for subscribing! » de OneSignal
        // Toucher une notification : réutilise la fenêtre de l'app déjà ouverte (pas de 2e fenêtre) et y charge le lien (?page=…)
        notificationClickHandlerMatch: 'origin',
        notificationClickHandlerAction: 'navigate',
      });
      OS = OneSignal; osFailed = false;
      OS.User.PushSubscription.addEventListener('change', notifRefresh);
      OS.Notifications.addEventListener('permissionChange', notifRefresh);
      OS.Notifications.addEventListener('click', notifClic);
      notifLogin();
    } catch(e) {
      console.warn('OneSignal', e);
      osFailed = true;
    }
    notifRefresh();
  });
}

function notifState() {
  if (IS_IOS && !IS_STANDALONE) return 'ios-browser';
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  if (!OS) return osFailed ? 'error' : 'loading';
  if (OS.Notifications.isPushSupported && !OS.Notifications.isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (OS.Notifications.permission && OS.User.PushSubscription.optedIn) ? 'on' : 'off';
}

// Lie cet appareil au prénom de la personne connectée (seulement si les notifications sont actives)
async function notifLogin() {
  const id = notifId();
  if (!OS || !id || id === osLoggedAs || !OS.User.PushSubscription.optedIn) return;
  try { await OS.login(id); osLoggedAs = id; } catch(e) { console.warn('OneSignal login', e); }
}
async function notifLogout() {
  if (!OS || !osLoggedAs) return;
  osLoggedAs = '';
  try { await OS.logout(); } catch(e) { console.warn('OneSignal logout', e); }
}

// Met à jour le bouton 🔔 de la barre du haut et le panneau « Compte »
function notifRefresh() {
  const st = notifState();
  document.getElementById('notifBtn').style.display = (TOKEN && ME && !osBusy && (st === 'off' || st === 'ios-browser')) ? '' : 'none';
  const z = document.getElementById('notifZone');
  if (!z) return;
  const btn = (fn, cls, label) => `<button class="btn ${cls}" onclick="${fn}()"${osBusy ? ' disabled' : ''}>${osBusy ? '⏳ Un instant…' : label}</button>`;
  const T = {
    'on': `✅ <b>Activées</b> sur cet appareil (${esc(notifDevice())}).` + btn('notifDisable', 'btn-secondary', '🔕 Désactiver les notifications'),
    'off': `Reçois sur cet appareil les rappels de l'app (contrôles du lendemain, plans à faire, tâches de la semaine).` + btn('notifEnable', 'btn-primary', '🔔 Activer les notifications'),
    'ios-browser': `Sur iPhone, les notifications ne marchent que dans l'app ouverte <b>depuis son icône de l'écran d'accueil</b> (« Suivi Confo. »).<br><br>Si l'icône n'y est pas : dans Safari, bouton <b>Partager</b> → <b>Sur l'écran d'accueil</b>. Ouvre ensuite l'app depuis l'icône et reviens ici.`,
    'denied': `🚫 Les notifications sont <b>bloquées</b> pour cette app.<br>` + (IS_IOS
        ? `Pour les autoriser : <b>Réglages</b> de l'iPhone → <b>Notifications</b> → <b>Suivi Confo.</b>, puis reviens ici.`
        : `Pour les autoriser : touche le <b>cadenas</b> (ou ⓘ) à gauche de l'adresse → <b>Notifications</b> → <b>Autoriser</b>, puis reviens ici.`),
    'unsupported': `Ce navigateur ne gère pas les notifications.` + (/Android/i.test(navigator.userAgent) ? ` Sur Android, ouvre l'app avec <b>Chrome</b>.` : ''),
    'loading': `⏳ Chargement du service de notifications…`,
    'error': `Le service de notifications n'a pas pu se charger (connexion ?). Ferme et rouvre l'app pour réessayer.`,
  };
  z.innerHTML = T[st] || '';
  notifDiag();
}

async function notifEnable() {
  if (!OS || osBusy) return;
  osBusy = true; notifRefresh();
  try {
    // La demande d'autorisation doit partir directement du toucher (obligatoire sur iPhone)
    if (Notification.permission !== 'granted') await OS.Notifications.requestPermission();
    if (Notification.permission !== 'granted') { osBusy = false; notifRefresh(); return; }
    await OS.User.PushSubscription.optIn();
    osLoggedAs = ''; await notifLogin();
    try { await apiGet({ action: 'notifOn', appareil: notifDevice() }); } catch(e) { console.warn('notifOn', e); }
    toast('🔔 Notifications activées sur cet appareil', 'ok');
  } catch(e) {
    toast('❌ Activation impossible : ' + (e.message || e), 'err', 6000);
  }
  osBusy = false; notifRefresh();
}

async function notifDisable() {
  if (!OS || osBusy) return;
  osBusy = true; notifRefresh();
  try {
    await OS.User.PushSubscription.optOut();
    try { await apiGet({ action: 'notifOff', appareil: notifDevice() }); } catch(e) { console.warn('notifOff', e); }
    toast('🔕 Notifications désactivées sur cet appareil', 'ok');
  } catch(e) {
    toast('❌ ' + (e.message || e), 'err', 6000);
  }
  osBusy = false; notifRefresh();
}

// ── Ouverture par une notification : ?page=taches → Mes tâches, ?page=controles → vue Contrôles ──
const PAGE_VUES = { taches: 'taches', controles: 'ctrl' };
function pageDepuisUrl(href) {
  try { return PAGE_VUES[new URL(href, location.href).searchParams.get('page')] || null; } catch(e) { return null; }
}
// Au démarrage : retient la vue demandée et retire le paramètre de l'adresse (une actualisation ne la force plus)
function lirePageUrl() {
  const v = pageDepuisUrl(location.href);
  try {
    const u = new URL(location.href);
    if (u.searchParams.has('page')) { u.searchParams.delete('page'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
  } catch(e) {}
  if (v) { pendingPage = v; effacerPageNotif(); }   // V44 : la page vient de l'adresse, la réserve du service worker ne sert plus
}
// App déjà ouverte : toucher la notification change de vue (fiche ou fenêtre ouverte refermée)
function notifClic(ev) {
  const href = (ev && ((ev.result && ev.result.url) || (ev.notification && ev.notification.launchURL))) || '';
  allerVueNotif(pageDepuisUrl(href));
}
function allerVueNotif(v) {
  if (!v) return;
  if (!TOKEN || !ME) { pendingPage = v; return; }
  if (!editing) closeDet();
  closeAdd(); closeCompte();
  setView(v);
}

// ── V44 : iPhone, app déjà ouverte en arrière-plan ──
// OneSignal remet l'app au premier plan sans charger ?page=… : le service worker (OneSignalSDKWorker.js)
// envoie alors la page demandée par un message, et la garde aussi en réserve (cache « tis-notif », 60 s)
// au cas où l'app était endormie. Lue au retour sur l'app, puis effacée.
const NOTIF_MAX_MS = 60000;
let notifDernierT = 0;   // évite d'appliquer deux fois le même toucher (message + réserve)
function appliquerPageNotif(m) {
  if (!m || !m.tisPage || !m.t || m.t === notifDernierT || Date.now() - m.t > NOTIF_MAX_MS) return;
  notifDernierT = m.t;
  const v = PAGE_VUES[m.tisPage] || null;
  allerVueNotif(v);
  try { caches.open('tis-notif').then(c => c.put('diag-app', new Response(JSON.stringify({ t: Date.now(), tisT: m.t, vue: v })))).catch(() => {}); } catch(e) {}   // V45 : diagnostic
}
function effacerPageNotif() {
  try { if ('caches' in window) caches.open('tis-notif').then(c => c.delete('page-en-attente')).catch(() => {}); } catch(e) {}
}
function lirePageNotif() {
  try {
    if (!('caches' in window)) return;
    caches.open('tis-notif')
      .then(c => c.match('page-en-attente').then(r => r ? r.json().then(m => { c.delete('page-en-attente'); appliquerPageNotif(m); }) : null))
      .catch(() => {});
  } catch(e) {}
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', ev => {
    const m = ev.data;
    if (m && m.tisPage) { effacerPageNotif(); appliquerPageNotif(m); }
  });
  try { navigator.serviceWorker.startMessages(); } catch(e) {}
}
// V45 : relu au retour sur l'app (visibilitychange, focus, pageshow), puis 1,5 s et 4 s plus tard
// (le service worker peut écrire la réserve juste après le retour sur l'app)
function retourSurApp() {
  if (document.visibilityState !== 'visible') return;
  lirePageNotif();
  setTimeout(lirePageNotif, 1500);
  setTimeout(lirePageNotif, 4000);
}
document.addEventListener('visibilitychange', retourSurApp);
window.addEventListener('focus', retourSurApp);
window.addEventListener('pageshow', retourSurApp);

// V45 : diagnostic (Admin, panneau Compte) : version du service worker, dernier toucher reçu, lecture par l'app
function notifDiag() {
  const el = document.getElementById('notifDiag');
  if (!el) return;
  if (!isAdmin() || !('caches' in window)) { el.innerHTML = ''; return; }
  const h = t => { try { return new Date(t).toLocaleTimeString('fr-BE'); } catch(e) { return '?'; } };
  const lire = (c, k) => c.match(k).then(r => r ? r.json() : null).catch(() => null);
  caches.open('tis-notif').then(c => Promise.all([lire(c, 'sw-version'), lire(c, 'derniere-notif'), lire(c, 'diag-app')]))
    .then(([sv, dn, da]) => {
      const l = [];
      l.push('Programme de notifications : ' + (sv ? '<b>' + esc(sv.v) + '</b>' : 'ancien (avant V45)'));
      if (!dn) l.push('Dernier toucher : aucun enregistré');
      else {
        l.push('Dernier toucher : ' + h(dn.t) + ' · page : <b>' + esc(dn.page || 'aucune trouvée') + '</b>');
        if (!dn.page) l.push('Lien : ' + esc(dn.lien || '—') + ' · clés : ' + esc(dn.cles || '—'));
        l.push('Lu par l\'app : ' + (da && da.tisT === dn.t ? h(da.t) + ' → vue ' + esc(da.vue || '?') : 'non'));
      }
      el.innerHTML = '🔎 ' + l.join('<br>');
    }).catch(() => {});
}
