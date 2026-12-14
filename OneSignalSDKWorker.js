// T.I.S : service worker des notifications (OneSignal).
// V44 : quand on touche une notification, on note la page demandée (?page=taches / ?page=controles)
// et on la transmet à l'app déjà ouverte. Sur iPhone (app de l'écran d'accueil), OneSignal ramène l'app
// au premier plan sans changer de page : l'app lit ce message (ou la réserve « tis-notif ») et change de vue.
// V45 : la nouvelle version remplace l'ancienne tout de suite + diagnostic (dernier toucher, version active).
var TIS_SW = 'V45';
function tisNoter(cle, obj) {
  return caches.open('tis-notif').then(function (c) { return c.put(cle, new Response(JSON.stringify(obj))); });
}
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  var p = Promise.all([self.clients.claim(), tisNoter('sw-version', { v: TIS_SW, t: Date.now() })]).catch(function () {});
  try { event.waitUntil(p); } catch (e) {}
});
self.addEventListener('notificationclick', function (event) {
  var page = '', lien = '', cles = '';
  try {
    var n = event.notification || {};
    var txt = JSON.stringify([n.data || null, n.tag || '']);
    var m = txt.match(/[?&]page=([a-z]+)/);
    if (m) page = m[1];
    var u = txt.match(/https?:\/\/[^"\\\s]+/);
    if (u) lien = u[0].slice(0, 120);
    if (n.data && typeof n.data === 'object') cles = Object.keys(n.data).join(', ').slice(0, 120);
  } catch (e) {}
  var t = Date.now();
  var travaux = [tisNoter('derniere-notif', { sw: TIS_SW, t: t, page: page, lien: lien, cles: cles })];
  if (page) {
    var msg = { tisPage: page, t: t };
    travaux.push(tisNoter('page-en-attente', msg));
    travaux.push(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (liste) {
      liste.forEach(function (c) { c.postMessage(msg); });
    }));
  }
  var travail = Promise.all(travaux).catch(function () {});
  try { event.waitUntil(travail); } catch (e) {}
});

importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");
