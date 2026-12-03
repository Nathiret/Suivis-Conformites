// ============================================================
// T.I.S – Suivi Conformités Électriques
// Google Apps Script – Web App API  (v4 : notifications OneSignal, étape 1)
//
// PREMIÈRE INSTALLATION :
//   1. Extensions > Apps Script > coller ce code > Enregistrer
//   2. Colonne de gauche « Services » > + > « Google Sheets API » > Ajouter
//      (nécessaire pour lire les liens des puces de fichier des colonnes S et T)
//   3. Dans la barre du haut, choisir la fonction « initialiserAcces »
//      puis cliquer « Exécuter » (autoriser si demandé).
//      → crée l'onglet « Accès » dans le Google Sheet.
//   4. Remplir l'onglet « Accès » : un Code et un Rôle par technicien.
//   5. Déployer > Nouveau déploiement > Application Web
//      Exécuter : Moi   |   Accès : Tout le monde
//
// NOTIFICATIONS (OneSignal) :
//   ⚙️ Paramètres du projet > Propriétés du script :
//      ONESIGNAL_APP_ID   = l'App ID OneSignal
//      ONESIGNAL_REST_KEY = la clé API OneSignal (secrète : JAMAIS dans ce fichier,
//                           le dépôt GitHub est public)
//   Test : choisir la fonction « testerNotification » puis « Exécuter ».
//   La 1re fois, Google demande d'autoriser « un service externe » : accepter.
//
// MISE À JOUR DU CODE (garde la même URL) :
//   Déployer > Gérer les déploiements > ✏️ (crayon)
//   > Version : « Nouvelle version » > Déployer
//   ⚠️ Ne PAS faire « Nouveau déploiement » : cela crée une nouvelle URL.
// ============================================================

const SHEET_ID       = '1_mk54Zxuo3pdH3f29ves36L2i7SJSNI3OtTN6wFJl_s';
const SHEET_NAME     = 'Conformités';
const ACCESS_SHEET   = 'Accès';
const DATA_START_ROW = 2;
const TOKEN_DAYS     = 60;   // durée pendant laquelle un téléphone reste connecté
const MAX_FAILS      = 5;    // tentatives de code ratées avant blocage
const LOCK_MINUTES   = 10;   // durée du blocage

const DEFAULT_TECHS  = ['Nathan','Melvyn','Gary','Gabriel','Eddy','Logan','Théo'];
const WRITE_ACTIONS  = ['add','update','delete'];
const FACTEURS_CHOIX = ['NON', 'OUI !'];   // seules valeurs que l'app peut écrire en colonne T
const APP_URL        = 'https://nathiret.github.io/Suivis-Conformites/';
// notifOn / notifOff ne sont pas des écritures de chantier : autorisées aussi en Lecture.

// ── Point d'entrée ──────────────────────────────────────────
// Tout passe par doGet (évite les blocages CORS de doPost).
function doGet(e) {
  const p = (e && e.parameter) || {};
  const action = p.action || 'getAll';
  let result;

  try {
    if (action === 'login') {
      result = login(p.user, p.code);
    } else {
      const me = checkToken(p.token);
      if (WRITE_ACTIONS.indexOf(action) >= 0 && me.role !== 'ecriture') {
        fail('FORBIDDEN', 'Ton accès est en lecture seule.');
      }
      if      (action === 'getAll') result = getAllChantiers();
      else if (action === 'add')    result = withLock(() => addChantier(JSON.parse(p.payload)));
      else if (action === 'update') result = withLock(() => updateChantier(parseInt(p.row, 10), p.expect, JSON.parse(p.payload)));
      else if (action === 'delete') result = withLock(() => deleteChantier(parseInt(p.row, 10), p.expect));
      else if (action === 'notifOn')  result = withLock(() => noterNotif(me, p.appareil, true));
      else if (action === 'notifOff') result = withLock(() => noterNotif(me, p.appareil, false));
      else fail('BAD_ACTION', 'Action inconnue : ' + action);
      result.me = { user: me.user, role: me.role };
    }
  } catch (err) {
    result = { error: err.message, code: err.code || 'ERROR' };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function fail(code, message) {
  const e = new Error(message);
  e.code = code;
  throw e;
}

function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail('BUSY', 'Le Sheet est occupé, réessaie dans quelques secondes.');
  try { return fn(); } finally { lock.releaseLock(); }
}

// ── Accès / connexion ───────────────────────────────────────

// À exécuter une fois depuis l'éditeur : crée l'onglet « Accès ».
function initialiserAcces() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(ACCESS_SHEET);
  if (sh) { Logger.log('L\'onglet « Accès » existe déjà.'); return; }
  sh = ss.insertSheet(ACCESS_SHEET);
  sh.getRange(1, 1, 1, 3).setValues([['Technicien', 'Code', 'Rôle']])
    .setFontWeight('bold').setBackground('#214486').setFontColor('#ffffff');
  const rows = DEFAULT_TECHS.map(t => [t, '', 'Lecture']);
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
  sh.getRange('B2:B200').setNumberFormat('@'); // codes en texte (garde les 0 de tête)
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(['Écriture', 'Lecture'], true).build();
  sh.getRange('C2:C200').setDataValidation(rule);
  sh.setColumnWidth(1, 160); sh.setColumnWidth(2, 120); sh.setColumnWidth(3, 110);
  sh.setFrozenRows(1);
  sh.getRange('E1').setValue('Un code vide = pas d\'accès. Changer le code d\'un technicien le déconnecte de tous ses appareils.');
  Logger.log('Onglet « Accès » créé. Remplis les codes et les rôles.');
}

function norm(s) {
  return (s || '').toString().trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Retourne { user, code, role } ou null
function findAccess(userName) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ACCESS_SHEET);
  if (!sh) fail('NO_ACCESS_SHEET', 'L\'onglet « Accès » n\'existe pas. Exécute « initialiserAcces » dans Apps Script.');
  const last = sh.getLastRow();
  if (last < 2) return null;
  const vals = sh.getRange(2, 1, last - 1, 3).getDisplayValues();
  const target = norm(userName);
  for (let i = 0; i < vals.length; i++) {
    if (norm(vals[i][0]) === target && vals[i][0]) {
      const code = vals[i][1].toString().trim();
      if (!code) return null;
      return { user: vals[i][0].toString().trim(), code: code, role: norm(vals[i][2]).indexOf('ecr') === 0 ? 'ecriture' : 'lecture' };
    }
  }
  return null;
}

function login(user, code) {
  if (!user || !code) fail('AUTH', 'Identifiant et code requis.');
  const cache = CacheService.getScriptCache();
  const key = 'fail_' + norm(user);
  const fails = parseInt(cache.get(key) || '0', 10);
  if (fails >= MAX_FAILS) fail('LOCKED', 'Trop de tentatives. Réessaie dans ' + LOCK_MINUTES + ' minutes.');

  const acc = findAccess(user);
  if (!acc || acc.code !== code.toString().trim()) {
    cache.put(key, String(fails + 1), LOCK_MINUTES * 60);
    fail('AUTH', 'Identifiant ou code incorrect.');
  }
  cache.remove(key);
  const exp = Date.now() + TOKEN_DAYS * 86400000;
  const payload = [acc.user, exp, fingerprint(acc.code)].join('|');
  return { token: b64(payload) + '.' + sign(payload), me: { user: acc.user, role: acc.role } };
}

function checkToken(token) {
  if (!token) fail('AUTH', 'Connexion requise.');
  const parts = token.split('.');
  if (parts.length !== 2) fail('AUTH', 'Session invalide.');
  let payload;
  try { payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); }
  catch (e) { fail('AUTH', 'Session invalide.'); }
  if (sign(payload) !== parts[1]) fail('AUTH', 'Session invalide.');
  const f = payload.split('|');
  if (Date.now() > Number(f[1])) fail('AUTH', 'Session expirée, reconnecte-toi.');
  // Relit l'onglet Accès : un code changé ou supprimé coupe l'accès immédiatement,
  // et un changement de rôle s'applique tout de suite.
  const acc = findAccess(f[0]);
  if (!acc || fingerprint(acc.code) !== f[2]) fail('AUTH', 'Accès révoqué ou code modifié, reconnecte-toi.');
  return acc;
}

function secret() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('TIS_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('TIS_SECRET', s); }
  return s;
}
function sign(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret())).replace(/=+$/, '');
}
function fingerprint(code) {
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'tis:' + code);
  return Utilities.base64EncodeWebSafe(d).slice(0, 10);
}
function b64(s) {
  return Utilities.base64EncodeWebSafe(Utilities.newBlob(s).getBytes()).replace(/=+$/, '');
}

// ── Helpers Sheet ───────────────────────────────────────────

function getSheet() {
  return SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
}

function formatDate(val) {
  if (!val) return '';
  // Test « canard » plutôt que instanceof : plus fiable selon l'origine de la valeur
  if (typeof val.getTime === 'function' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, 'Europe/Brussels', 'dd/MM/yyyy');
  }
  return val.toString().trim();
}

function isLegendRow(name) {
  if (!name) return true;
  const n = name.toString().trim();
  return !n || n === 'LEGENDE' || n.startsWith('CONTROLES') || n.startsWith('CHANTIER A');
}

// Vérifie que la ligne contient toujours le chantier attendu.
// Si des lignes ont bougé (insertion/suppression dans le Sheet), retrouve le chantier par son nom.
function resolveRow(sheet, rowIndex, expect) {
  if (expect === undefined || expect === null) fail('CONFLICT', 'Vérification impossible : actualise l\'app et réessaie.');
  const want = expect.toString().trim();
  const last = sheet.getLastRow();
  if (rowIndex >= DATA_START_ROW && rowIndex <= last) {
    const cur = sheet.getRange(rowIndex, 2).getValue().toString().trim();
    if (cur === want) return rowIndex;
  }
  const names = sheet.getRange(DATA_START_ROW, 2, last - DATA_START_ROW + 1, 1).getValues();
  const hits = [];
  names.forEach((r, i) => { if (r[0].toString().trim() === want) hits.push(DATA_START_ROW + i); });
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) fail('CONFLICT', 'Plusieurs chantiers portent le nom « ' + want + ' » et les lignes ont bougé. Actualise l\'app et réessaie.');
  fail('CONFLICT', 'Ce chantier a été renommé ou supprimé dans le Sheet entre-temps. Actualise l\'app et réessaie.');
}

// Formule de la colonne T (comme dans le Sheet) : « OUI ! » pour Communs / Tertiaire / Commerce.
// Apps Script attend la syntaxe anglaise (virgules) ; le Sheet l'affiche avec des points-virgules.
function formuleFacteurs(row) {
  const f = 'F' + row;
  return '=IF(' + f + '="","",IF(OR(' + f + '="Communs",' + f + '="Tertiaire",' + f + '="Commerce"),"OUI !","NON"))';
}

// ── Liens des fichiers (colonnes S et T) ────────────────────
// Les fichiers sont insérés comme « puces » Drive : leur lien n'est lisible
// qu'avec le service avancé « Google Sheets API » (à activer dans Services).

// Identifiant Drive dans un lien (…/d/ID/… ou …?id=ID)
function driveId(url) {
  const m = String(url).match(/\/d\/([\w-]{10,})/) || String(url).match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : '';
}

// Une cellule → liste [{ nom, url, dl }] (dl = lien de téléchargement, vide pour un Google Doc)
function liensCellule(cell) {
  const texte = (cell && cell.formattedValue) || '';
  const runs = (cell && cell.chipRuns) || [];
  const liens = [];
  runs.forEach((r, k) => {
    const p = r.chip && r.chip.richLinkProperties;
    if (!p || !p.uri) return;
    const debut = r.startIndex || 0;
    const fin = k + 1 < runs.length ? (runs[k + 1].startIndex || 0) : texte.length;
    const nom = texte.slice(debut, fin).replace(/[\s\-–—]+$/, '').trim() || 'Fichier';
    const id = driveId(p.uri);
    const estFichier = /drive\.google\.com/.test(p.uri) && id;
    liens.push({
      nom: nom,
      url: estFichier ? 'https://drive.google.com/file/d/' + id + '/view' : p.uri,
      dl:  estFichier ? 'https://drive.google.com/uc?export=download&id=' + id : '',
    });
  });
  return liens;
}

// Liens des colonnes S et T pour toutes les lignes : { numéroDeLigne: { s: [...], t: [...] } }
// En cas de problème (service non activé…), renvoie {} : l'app fonctionne sans les liens.
function lireLiens(lastRow) {
  const out = {};
  try {
    const res = Sheets.Spreadsheets.get(SHEET_ID, {
      ranges: ["'" + SHEET_NAME + "'!S" + DATA_START_ROW + ':T' + lastRow],
      fields: 'sheets.data.rowData.values(formattedValue,chipRuns)',
    });
    const rows = (res.sheets && res.sheets[0].data && res.sheets[0].data[0].rowData) || [];
    rows.forEach((row, i) => {
      const v = (row && row.values) || [];
      const s = liensCellule(v[0]), t = liensCellule(v[1]);
      if (s.length || t.length) out[DATA_START_ROW + i] = { s: s, t: t };
    });
  } catch (err) {
    console.warn('Liens des fichiers non lus : ' + err.message);
  }
  return out;
}

// ── Mapping ligne ↔ objet ───────────────────────────────────
// Colonnes (0-based) : 0=case à cocher, 1=Chantier, 2=Contact, 3=Accès, 4=Adresse,
// 5=Type, 6=Statut, 7=Technicien, 8=Plans, 9=Début, 10=Fin, 11=Temps estimé,
// 12=Temps restant, 13=Contrôle, 14=Date ctrl, 15=Heure ctrl, 16=Note,
// 17=Étiquettes, 18=Plans PDF, 19=Facteurs

function rowToObject(row, disp, rowIndex, liens) {
  const t = i => (row[i] === null || row[i] === undefined ? '' : row[i]).toString().trim();
  return {
    _row:           rowIndex,
    chantier:       t(1),  contact: t(2), acces: t(3), adresse: t(4),
    type:           t(5),  statut: t(6), technicien: t(7), plans: t(8),
    debut:          formatDate(row[9]),
    fin:            formatDate(row[10]),
    temps_estime:   disp[11].toString().trim(),
    temps_restant:  disp[12].toString().trim(),
    controle:       t(13),
    date_controle:  formatDate(row[14]),
    heure_controle: disp[15].toString().trim(),   // texte affiché (ex. 10:00:00)
    note:           t(16),
    etiquettes:     t(17),
    plans_pdf:      t(18),
    facteurs:       t(19),
    plans_pdf_liens: (liens && liens.s) || [],
    facteurs_liens:  (liens && liens.t) || [],
  };
}

// Colonnes B → R (Chantier … Étiquettes). La case A et Plans PDF (S) ne sont jamais écrasées.
function objectToRowBtoR(d) {
  return [
    d.chantier || '', d.contact || '', d.acces || '', d.adresse || '',
    d.type || '', d.statut || '', d.technicien || '', d.plans || '',
    d.debut || '', d.fin || '', d.temps_estime || '', d.temps_restant || '',
    d.controle || '', d.date_controle || '', d.heure_controle || '',
    d.note || '', d.etiquettes || '',
  ];
}

// ── CRUD ────────────────────────────────────────────────────

function getAllChantiers() {
  const sheet   = getSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < DATA_START_ROW) return { data: [], count: 0 };

  const range = sheet.getRange(DATA_START_ROW, 1, lastRow - DATA_START_ROW + 1, 20);
  const values = range.getValues();
  const disp   = range.getDisplayValues();
  const liens  = lireLiens(lastRow);
  const chantiers = [];
  values.forEach((row, idx) => {
    if (isLegendRow(row[1])) return;
    const r = DATA_START_ROW + idx;
    chantiers.push(rowToObject(row, disp[idx], r, liens[r]));
  });
  return { data: chantiers, count: chantiers.length, lastSync: new Date().toISOString() };
}

function addChantier(data) {
  if (!data || !data.chantier) fail('BAD_DATA', 'Le nom du chantier est obligatoire.');
  const sheet   = getSheet();
  const lastRow = sheet.getLastRow();
  const values  = sheet.getRange(DATA_START_ROW, 2, Math.max(lastRow - DATA_START_ROW + 1, 1), 1).getValues();

  // Insérer juste avant la première ligne vide ou de légende
  let insertRow = lastRow + 1;
  for (let i = 0; i < values.length; i++) {
    if (isLegendRow(values[i][0])) { insertRow = DATA_START_ROW + i; break; }
  }
  sheet.insertRowBefore(insertRow);
  sheet.getRange(insertRow, 1).setValue(false);
  sheet.getRange(insertRow, 2, 1, 17).setValues([objectToRowBtoR(data)]);
  // Colonne T : la formule calcule « OUI ! » / « NON » selon le Type (colonne F)
  sheet.getRange(insertRow, 20).setFormula(formuleFacteurs(insertRow));
  return { success: true, row: insertRow, message: 'Chantier ajouté' };
}

function updateChantier(rowIndex, expect, data) {
  const sheet = getSheet();
  const row = resolveRow(sheet, rowIndex, expect);
  // Colonne T lue AVANT d'écrire B→R (la formule se recalcule si le Type change)
  const ancienT = sheet.getRange(row, 20).getDisplayValue().toString().trim();
  sheet.getRange(row, 2, 1, 17).setValues([objectToRowBtoR(data)]);
  // Colonne T réécrite SEULEMENT si on a vraiment choisi une autre valeur NON / OUI !
  // → une puce de fichier (lien) ou une formule ne sont jamais écrasées par erreur.
  const nouveauT = (data.facteurs || '').toString().trim();
  const tModifiable = ancienT === '' || FACTEURS_CHOIX.indexOf(ancienT) >= 0;
  if (tModifiable && FACTEURS_CHOIX.indexOf(nouveauT) >= 0 && nouveauT !== ancienT) {
    sheet.getRange(row, 20).setValue(nouveauT);
  }
  return { success: true, row: row, message: 'Chantier mis à jour' };
}

function deleteChantier(rowIndex, expect) {
  const sheet = getSheet();
  const row = resolveRow(sheet, rowIndex, expect);
  sheet.deleteRow(row);
  return { success: true, message: 'Chantier supprimé' };
}

// ── Notifications (OneSignal) ───────────────────────────────

// Identifiant d'une personne pour OneSignal : prénom de l'onglet Accès (avant « ( »),
// sans accents ni majuscules. « Théo (Stagiaire) » → « theo ». Le même calcul est fait dans l'app.
function prenomId(user) {
  return norm((user || '').toString().split('(')[0]);
}

// Qui a activé les notifications, sur quel appareil et quand (Propriétés du script).
// { "nathan": { "nom": "Nathan (…)", "appareils": { "iPhone": { "etat": "on", "date": "03/12/2026 20:30" } } } }
function lireActivations() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('NOTIF_ACTIVATIONS') || '{}'); }
  catch (e) { return {}; }
}

function noterNotif(me, appareil, actif) {
  const id = prenomId(me.user);
  if (!id) fail('BAD_USER', 'Prénom introuvable.');
  const nomAppareil = (appareil || 'Appareil').toString().slice(0, 30);
  const act = lireActivations();
  const pers = act[id] || { nom: me.user, appareils: {} };
  pers.nom = me.user;
  pers.appareils[nomAppareil] = {
    etat: actif ? 'on' : 'off',
    date: Utilities.formatDate(new Date(), 'Europe/Brussels', 'dd/MM/yyyy HH:mm')
  };
  act[id] = pers;
  PropertiesService.getScriptProperties().setProperty('NOTIF_ACTIVATIONS', JSON.stringify(act));
  return { success: true, id: id };
}

// Envoie une notification aux prénoms donnés (ex. ['nathan', 'david']).
// Ne jamais y mettre la colonne Contact (codes de boîtiers à clés).
function envoyerNotification(prenoms, titre, message, url) {
  const props = PropertiesService.getScriptProperties();
  const appId = props.getProperty('ONESIGNAL_APP_ID');
  const cle   = props.getProperty('ONESIGNAL_REST_KEY');
  if (!appId || !cle) fail('NO_ONESIGNAL', 'Propriétés du script ONESIGNAL_APP_ID / ONESIGNAL_REST_KEY manquantes.');
  const corps = {
    app_id: appId,
    target_channel: 'push',
    include_aliases: { external_id: prenoms },
    headings: { en: titre, fr: titre },
    contents: { en: message, fr: message },
    url: url || APP_URL
  };
  const rep = UrlFetchApp.fetch('https://api.onesignal.com/notifications?c=push', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Key ' + cle },
    payload: JSON.stringify(corps),
    muteHttpExceptions: true
  });
  let res = {};
  try { res = JSON.parse(rep.getContentText()); } catch (e) { res = { brut: rep.getContentText() }; }
  res.http = rep.getResponseCode();
  return res;
}

// À lancer depuis l'éditeur (bouton « Exécuter ») : envoie une notification test.
// Pour tester quelqu'un d'autre, remplacer 'nathan' par son prénom (sans accent, en minuscules).
function testerNotification() {
  const qui = 'nathan';
  const res = envoyerNotification([qui], '🔔 Test T.I.S', 'Les notifications de Suivi Confo. fonctionnent sur cet appareil.');
  Logger.log('Réponse OneSignal : ' + JSON.stringify(res));
  if (res.http !== 200) {
    Logger.log('❌ Erreur ' + res.http + ' : vérifie la clé ONESIGNAL_REST_KEY et l\'App ID dans les Propriétés du script.');
  } else if (!res.id || res.errors) {
    Logger.log('⚠️ Rien envoyé à « ' + qui + ' » : les notifications ne sont activées sur aucun de ses appareils (bouton 🔔 dans l\'app).');
  } else {
    Logger.log('✅ Notification envoyée à « ' + qui + ' ». Elle doit arriver dans quelques secondes.');
  }
  voirActivations();
}

// À lancer depuis l'éditeur : liste qui a activé les notifications, sur quel appareil et quand.
function voirActivations() {
  const act = lireActivations();
  const ids = Object.keys(act);
  if (!ids.length) { Logger.log('Personne n\'a encore activé les notifications.'); return; }
  ids.forEach(id => {
    const ap = act[id].appareils || {};
    Logger.log(act[id].nom + ' → ' + Object.keys(ap).map(k => k + ' : ' + (ap[k].etat === 'on' ? 'activé' : 'désactivé') + ' le ' + ap[k].date).join(' | '));
  });
}
