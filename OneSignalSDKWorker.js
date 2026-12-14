// T.I.S : service worker des notifications (OneSignal).
// V44 : quand on touche une notification, on note la page demandée (?page=taches / ?page=controles)
// et on la transmet à l'app déjà ouverte. Sur iPhone (app de l'écran d'accueil), OneSignal ramène l'app
// au premier plan sans changer de page : l'app lit ce message (ou la réserve « tis-notif ») et change de vue.
self.addEventListener('notificationclick', function (event) {
  var page = '';
  try {
    var n = event.notification || {};
    var m = JSON.stringify([n.data || null, n.tag || '']).match(/[?&]page=([a-z]+)/);
    if (m) page = m[1];
  } catch (e) {}
  if (!page) return;
  var msg = { tisPage: page, t: Date.now() };
  var travail = Promise.all([
    caches.open('tis-notif').then(function (c) { return c.put('page-en-attente', new Response(JSON.stringify(msg))); }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (liste) {
      liste.forEach(function (c) { c.postMessage(msg); });
    })
  ]).catch(function () {});
  try { event.waitUntil(travail); } catch (e) {}
});

importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");
