// ============================================================
// T.I.S – Suivi Conformités Électriques
// Google Apps Script – Web App API  (v9 : notifications test → ouvrent Mes tâches ; v8 : adresse de l'app lue dans les Propriétés du script ; v7 : rôle Admin + écran « Réglages notifications »)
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
//      APP_URL            = (facultatif, v8) adresse de l'app utilisée dans les liens des
//                           notifications, ex. https://app.tech-immo.be/ ; si absente :
//                           https://nathiret.github.io/Suivis-Conformites/
//   Test : choisir la fonction « testerNotification » puis « Exécuter ».
//   La 1re fois, Google demande d'autoriser « un service externe » : accepter.
//
// NOTIFICATIONS AUTOMATIQUES (v5) :
//   Choisir « installerNotifications » puis « Exécuter » (une seule fois ; Google demande
//   d'autoriser les déclencheurs). Crée l'onglet « Notifications » (réglages) et lance une
//   vérification toutes les 15 minutes. L'onglet démarre en mode TEST (tout va à une seule
//   personne) : passer « Mode d'envoi » à RÉEL quand tout est bon.
//   « simulerNotifications » : affiche ce que chacun recevrait, sans rien envoyer.
//   « desinstallerNotifications » : arrête tout (l'onglet est gardé).
//   Nouvelle personne dans l'onglet Accès : relancer « installerNotifications »
//   (ajoute sa colonne avec le profil technicien ; rien n'est envoyé à l'installation).
//
// RÔLE ADMIN (v7) :
//   Choisir « ajouterRoleAdmin » puis « Exécuter » (une seule fois) : ajoute « Admin » à la
//   liste déroulante de la colonne Rôle de l'onglet Accès. Admin = Écriture + écran
//   « Réglages notifications » dans l'app (panneau Compte). Mettre « Admin » dans l'onglet
//   SEULEMENT APRÈS avoir déployé cette version (sinon la personne passe en Lecture).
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
const ADMIN_ACTIONS  = ['getReglages','setReglages','testNotif','apercu'];   // v7 : réservées au rôle Admin
const ROLES_LISTE    = ['Écriture', 'Lecture', 'Admin'];
const FACTEURS_CHOIX = ['NON', 'OUI !'];   // seules valeurs que l'app peut écrire en colonne T
const APP_URL_DEFAUT = 'https://nathiret.github.io/Suivis-Conformites/';   // v8 : remplacée par la propriété APP_URL si elle existe
// notifOn / notifOff ne sont pas des écritures de chantier : autorisées aussi en Lecture.

// v8 : adresse de l'app (liens des notifications). Propriété du script « APP_URL » (ex. https://app.tech-immo.be/),
// sinon l'adresse actuelle. Au changement d'adresse : modifier la propriété, pas ce fichier.
function appUrl() {
  try {
    const u = String(PropertiesService.getScriptProperties().getProperty('APP_URL') || '').trim();
    if (/^https:\/\/[^\s?#]+$/.test(u)) return u.replace(/\/*$/, '/');
  } catch (e) {}
  return APP_URL_DEFAUT;
}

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
      if (WRITE_ACTIONS.indexOf(action) >= 0 && !peutEcrire(me)) {
        fail('FORBIDDEN', 'Ton accès est en lecture seule.');
      }
      if (ADMIN_ACTIONS.indexOf(action) >= 0 && me.role !== 'admin') {
        fail('FORBIDDEN', 'Réservé à l\'administrateur (rôle « Admin » dans l\'onglet Accès).');
      }
      if      (action === 'getAll') { result = getAllChantiers(); result.taches = rubriquesDe(me); }
      else if (action === 'add')    result = withLock(() => addChantier(JSON.parse(p.payload)));
      else if (action === 'update') result = withLock(() => updateChantier(parseInt(p.row, 10), p.expect, JSON.parse(p.payload)));
      else if (action === 'delete') result = withLock(() => deleteChantier(parseInt(p.row, 10), p.expect));
      else if (action === 'notifOn')  result = withLock(() => noterNotif(me, p.appareil, true));
      else if (action === 'notifOff') result = withLock(() => noterNotif(me, p.appareil, false));
      else if (action === 'getReglages') result = getReglages();
      else if (action === 'setReglages') result = withLock(() => setReglages(JSON.parse(p.payload || '[]')));
      else if (action === 'testNotif')   result = testNotif(p.qui, me);
      else if (action === 'apercu')      result = apercuNotifications(new Date());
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
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(ROLES_LISTE, true).build();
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

// Rôle de l'onglet Accès → 'admin' | 'ecriture' | 'lecture' (v7)
function roleDe(texte) {
  const r = norm(texte);
  if (r.indexOf('admin') === 0) return 'admin';
  if (r.indexOf('ecr') === 0) return 'ecriture';
  return 'lecture';
}
// Admin = Écriture + réglages
function peutEcrire(me) { return !!me && (me.role === 'ecriture' || me.role === 'admin'); }

// v7, à lancer une fois depuis l'éditeur : ajoute « Admin » à la liste déroulante de la colonne Rôle.
// Ne change aucun rôle : écrire ensuite « Admin » à la main pour la personne voulue.
function ajouterRoleAdmin() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ACCESS_SHEET);
  if (!sh) { Logger.log('L\'onglet « Accès » n\'existe pas.'); return; }
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(ROLES_LISTE, true).build();
  sh.getRange('C2:C200').setDataValidation(rule);
  Logger.log('✅ Liste de la colonne Rôle : ' + ROLES_LISTE.join(' / ') + '. Tu peux maintenant choisir « Admin » pour toi dans l\'onglet Accès.');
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
      return { user: vals[i][0].toString().trim(), code: code, role: roleDe(vals[i][2]) };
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
    url: url || appUrl()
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
  const res = envoyerNotification([qui], '🔔 Test T.I.S', 'Les notifications de Suivi Confo. fonctionnent sur cet appareil.', appUrl() + '?page=taches');   // v9 : ouvre Mes tâches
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

// ════════════════════════════════════════════════════════════
// ── Notifications automatiques (v5, étape 2) ────────────────
// ════════════════════════════════════════════════════════════
// Un seul déclencheur (toutes les 15 min) lance tickNotifications :
//   - N2 : compare la liste des « contrôles à planifier » avec celle du passage précédent ;
//   - N1, N3, N4 : envoyées une fois par jour, au 1er passage après l'heure réglée ;
//   - hors plage d'envoi, N2 est mise en attente jusqu'au jour d'envoi suivant (heure de report) ;
//   - une seule notification par personne et par passage (tout est regroupé).
// État (Propriétés du script, NOTIF_ETAT) : liste précédente, créneaux déjà faits, file d'attente.
// Ne jamais lire ni envoyer la colonne Contact (codes de boîtiers à clés).

const NOTIF_SHEET = 'Notifications';
const TZ          = 'Europe/Brussels';
const JOURS       = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];   // 1 = lundi … 7 = dimanche
const MAX_LIGNES  = 12;   // lignes de chantiers par bloc avant « … et N autres »

// Réglages généraux : [code, libellé, valeur par défaut, explication]
const REGLAGES_GENERAUX = [
  ['ENVOI_MODE',    'Mode d\'envoi',                                  'TEST',  'TEST : tous les messages vont seulement au destinataire de test, précédés de « [pour …] ». RÉEL : chacun reçoit les siens.'],
  ['TEST_PERSONNE', 'Destinataire en mode TEST',                      'Nathan', 'Prénom tel qu\'écrit dans l\'onglet Accès.'],
  ['ENVOI_JOURS',   'Jours d\'envoi',                                 'lun, mar, mer, jeu, ven', 'Jours fériés ignorés (envois normaux).'],
  ['ENVOI_DEBUT',   'Envois à partir de',                             '06:00', ''],
  ['ENVOI_FIN',     'Envois jusqu\'à',                                '19:00', 'Un message déclenché en dehors part le jour d\'envoi suivant, à l\'heure de report.'],
  ['REPORT_HEURE',  'Heure de report',                                '07:00', ''],
  ['N1_ACTIF',      'N1 · Contrôles de demain : activée',             true,    'La veille. Le dernier jour d\'envoi de la semaine couvre aussi les jours suivants (vendredi → samedi, dimanche, lundi).'],
  ['N1_HEURE',      'N1 · heure',                                     '15:00', ''],
  ['N2_ACTIF',      'N2 · Nouveau contrôle à planifier : activée',    true,    'Vérifié toutes les 15 minutes, aussi pour les changements faits directement dans le Sheet.'],
  ['N3_ACTIF',      'N3 · Plans à faire : activée',                   true,    ''],
  ['N3_JOUR',       'N3 · jour',                                      'ven',   ''],
  ['N3_HEURE',      'N3 · heure',                                     '15:00', ''],
  ['N4_ACTIF',      'N4 · Tâches en attente : activée',               true,    'Partie « Pour info » ajoutée seulement s\'il y a des contrôles prévus cette semaine.'],
  ['N4_JOUR',       'N4 · jour',                                      'lun',   ''],
  ['N4_HEURE',      'N4 · heure',                                     '07:00', ''],
];

// Rubriques de la page « Mes tâches » (12.6). un / plusieurs : texte du résumé N4.
const RUBRIQUES = [
  { code: 'T_CTRL_A_PLANIFIER', partie: 'À faire',   lib: 'Contrôles à planifier',                            un: 'contrôle à planifier',            plusieurs: 'contrôles à planifier' },
  { code: 'T_PLANS_TOUS',       partie: 'À faire',   lib: 'Plans « À faire » (tous, + infl. ext.)',           un: 'plan à faire',                    plusieurs: 'plans à faire' },
  { code: 'T_PLANS_MIENS',      partie: 'À faire',   lib: 'Mes plans « À faire » (+ infl. ext.)',             un: 'plan à faire',                    plusieurs: 'plans à faire' },
  { code: 'T_PLANS_IMPRIMER',   partie: 'À faire',   lib: 'Plans « À Imprimer » (Terminé)',                   un: 'plan à imprimer',                 plusieurs: 'plans à imprimer' },
  { code: 'T_ETIQUETTES',       partie: 'À faire',   lib: 'Étiquettes à faire / placer / modifier (Terminé)', un: 'étiquette à traiter',             plusieurs: 'étiquettes à traiter' },
  { code: 'T_A_PLANNIFIER',     partie: 'À faire',   lib: 'Chantiers « À plannifier »',                       un: 'chantier à planifier',            plusieurs: 'chantiers à planifier' },
  { code: 'T_ACOMPTE',          partie: 'À faire',   lib: 'Chantiers « Attente acompte »',                    un: 'chantier en attente d\'acompte',  plusieurs: 'chantiers en attente d\'acompte' },
  { code: 'T_EN_COURS',         partie: 'À faire',   lib: 'Mes chantiers en cours',                           un: 'chantier en cours',               plusieurs: 'chantiers en cours' },
  { code: 'T_CTRL_TOUS',        partie: 'Pour info', lib: 'Prochains contrôles (tous)' },
  { code: 'T_CTRL_MIENS',       partie: 'Pour info', lib: 'Mes prochains contrôles' },
];

// Profils par défaut (utilisés seulement pour remplir l'onglet à sa création).
const PROFILS_DEFAUT = {
  nathan:  { N1: 'Tous',      N2: true,  N3: 'Tous',      N4: true, T: ['T_CTRL_A_PLANIFIER', 'T_PLANS_TOUS', 'T_PLANS_IMPRIMER', 'T_ETIQUETTES', 'T_A_PLANNIFIER', 'T_ACOMPTE', 'T_EN_COURS', 'T_CTRL_TOUS'] },
  david:   { N1: 'Tous',      N2: true,  N3: 'Non',       N4: true, T: ['T_CTRL_A_PLANIFIER', 'T_A_PLANNIFIER', 'T_ACOMPTE', 'T_PLANS_IMPRIMER', 'T_ETIQUETTES', 'T_CTRL_TOUS'] },
  gabriel: { N1: 'Les siens', N2: false, N3: 'Les siens', N4: true, T: ['T_A_PLANNIFIER', 'T_PLANS_MIENS', 'T_EN_COURS', 'T_CTRL_TOUS'] },
};
const PROFIL_TECHNICIEN = { N1: 'Les siens', N2: false, N3: 'Les siens', N4: true, T: ['T_PLANS_MIENS', 'T_EN_COURS', 'T_CTRL_MIENS'] };

// ── Petits outils ───────────────────────────────────────────

function estOui(v, d) {
  if (v === true) return true;
  return ['true', 'vrai', 'oui', 'x', '✓', '✔', '1'].indexOf(norm(d !== undefined ? d : v)) >= 0;
}
function portee(d) {
  const n = norm(d);
  if (n.indexOf('tous') === 0) return 'tous';
  if (n.indexOf('sien') >= 0) return 'siens';
  return 'non';
}
function enMinutes(d, defaut) {
  const m = String(d || '').trim().match(/^(\d{1,2})\s*(?:[:hH]\s*(\d{2})?)?/);
  if (!m) return defaut;
  const h = +m[1], mi = +(m[2] || 0);
  return h <= 24 && mi < 60 ? h * 60 + mi : defaut;
}
function numJour(d) {
  const i = JOURS.indexOf(norm(d).slice(0, 3));
  return i >= 0 ? i + 1 : 0;
}
// « lun, mar, mer » ou « lun-ven » → [1, 2, 3, 4, 5]
function listeJours(d, defaut) {
  const out = [];
  String(d || '').split(/[,;\/]+/).forEach(morceau => {
    const p = morceau.split(/\s*(?:-|–|à)\s*/).map(numJour);
    if (p.length === 2 && p[0] && p[1]) {
      for (let j = p[0]; ; j = j % 7 + 1) { out.push(j); if (j === p[1] || out.length > 7) break; }
    } else if (p[0]) out.push(p[0]);
  });
  return out.length ? out : defaut;
}
function pluriel(n, un, plusieurs) { return n + ' ' + (n > 1 ? plusieurs : un); }

// Date/heure de Bruxelles : { iso: '2026-12-04', jour: 1..7 (lundi = 1), min: minutes depuis minuit }
function maintenant(date) {
  const s = Utilities.formatDate(date || new Date(), TZ, 'yyyy-MM-dd HH:mm').split(' ');
  return { iso: s[0], jour: jourSemaine(s[0]), min: +s[1].slice(0, 2) * 60 + +s[1].slice(3, 5) };
}
function ajouterJours(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function jourSemaine(iso) { const j = new Date(iso + 'T12:00:00Z').getUTCDay(); return j === 0 ? 7 : j; }
function libJour(iso) { return JOURS[jourSemaine(iso) - 1] + '. ' + iso.slice(8, 10) + '/' + iso.slice(5, 7); }
function prochainJourEnvoi(iso, jours) {
  for (let k = 1; k <= 7; k++) { const d = ajouterJours(iso, k); if (jours.indexOf(jourSemaine(d)) >= 0) return d; }
  return ajouterJours(iso, 1);
}
function isoDate(val, disp) {
  if (val && typeof val.getTime === 'function' && !isNaN(val.getTime())) return Utilities.formatDate(val, TZ, 'yyyy-MM-dd');
  const m = String(disp || val || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
}
function heureCourte(d) {
  const m = String(d || '').trim().match(/^(\d{1,2}):(\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}

// ── Lecture des données ─────────────────────────────────────

// Personnes ayant un accès (code rempli) : [{ id: 'theo', nom: 'Théo' }]
function lirePersonnes() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ACCESS_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues();
  const vus = {}, out = [];
  vals.forEach(r => {
    const nom = String(r[0]).split('(')[0].trim(), id = prenomId(r[0]);
    if (!id || !String(r[1]).trim() || vus[id]) return;
    vus[id] = true;
    out.push({ id: id, nom: nom });
  });
  return out;
}

// Chantiers, sans la colonne Contact. Dates en 'aaaa-mm-jj', heures en 'HH:MM'.
function lireChantiersNotif() {
  const sheet = getSheet();
  const last = sheet.getLastRow();
  if (last < DATA_START_ROW) return [];
  const rg = sheet.getRange(DATA_START_ROW, 1, last - DATA_START_ROW + 1, 20);
  const v = rg.getValues(), d = rg.getDisplayValues();
  const out = [];
  v.forEach((r, i) => {
    if (isLegendRow(r[1])) return;
    const s = k => String(d[i][k] || '').trim();
    out.push({
      row: DATA_START_ROW + i, nom: s(1), adresse: s(4), type: s(5), statut: s(6), tech: s(7),
      plans: s(8), controle: s(13), date: isoDate(r[14], d[i][14]), heure: heureCourte(d[i][15]),
      etiq: s(17), t: s(19)
    });
  });
  return out;
}

// ── Définitions (12.5) : mêmes règles que la vue Contrôles et la future page « Mes tâches » ──

function estTermine(c)      { return norm(c.statut) === 'termine'; }
function ctrlPrevu(c)       { return ['prevu', 'planifie'].indexOf(norm(c.controle)) >= 0; }
function ctrlAVenir(c, auj) { return ctrlPrevu(c) && !!c.date && c.date >= auj; }
function plansPrets(c)      { const p = norm(c.plans); return !p || p === 'fait' || p === 'a imprimer'; }
function ctrlAPlanifier(c, auj) {
  const k = norm(c.controle);
  return estTermine(c) && !(c.date && c.date >= auj) &&
    ((k === 'a prevoir' && plansPrets(c)) || k.indexOf('non-conforme') === 0);
}
function planAFaire(c)     { return norm(c.plans) === 'a faire' && (norm(c.statut) === 'en cours' || estTermine(c)); }
function inflExt(c)        { return norm(c.t).replace(/\s/g, '') === 'oui!'; }
function planAImprimer(c)  { return norm(c.plans) === 'a imprimer' && estTermine(c); }
function etiqATraiter(c)   { return estTermine(c) && ['afaire', 'aplacer', 'amodifier'].indexOf(norm(c.etiq).replace(/[\s!]/g, '')) >= 0; }
function chantierAPlannifier(c) { return ['aplannifier', 'aplanifier'].indexOf(norm(c.statut).replace(/\s/g, '')) >= 0; }
function attenteAcompte(c) { return norm(c.statut) === 'attente acompte'; }
function estAMoi(c, id)    { return prenomId(c.tech) === id; }   // « Multi », vide, Eddy, Logan → personne

// Rubriques de « Mes tâches » d'une personne : [{ code, liste }]
function tachesDe(id, profil, chantiers, auj) {
  const T = profil.T, out = [];
  const ajout = (code, filtre) => { if (T[code]) out.push({ code: code, liste: chantiers.filter(filtre) }); };
  ajout('T_CTRL_A_PLANIFIER', c => ctrlAPlanifier(c, auj));
  ajout('T_PLANS_TOUS',       planAFaire);
  if (!T.T_PLANS_TOUS) ajout('T_PLANS_MIENS', c => planAFaire(c) && estAMoi(c, id));
  ajout('T_PLANS_IMPRIMER',   planAImprimer);
  ajout('T_ETIQUETTES',       etiqATraiter);
  ajout('T_A_PLANNIFIER',     chantierAPlannifier);
  ajout('T_ACOMPTE',          attenteAcompte);
  ajout('T_EN_COURS',         c => norm(c.statut) === 'en cours' && estAMoi(c, id));
  ajout('T_CTRL_TOUS',        c => ctrlAVenir(c, auj));
  if (!T.T_CTRL_TOUS) ajout('T_CTRL_MIENS', c => ctrlAVenir(c, auj) && estAMoi(c, id));
  return out;
}

// ── Onglet « Notifications » ────────────────────────────────

function profilVersCellules(p) {
  const T = {};
  RUBRIQUES.forEach(r => { T[r.code] = p.T.indexOf(r.code) >= 0; });
  return { N1: p.N1, N2: p.N2, N3: p.N3, N4: p.N4, T: T };
}
function profilDefaut(id) {
  const c = profilVersCellules(PROFILS_DEFAUT[id] || PROFIL_TECHNICIEN);
  return { N1: portee(c.N1), N2: c.N2, N3: portee(c.N3), N4: c.N4, T: c.T };
}

function styleEntete(rg) {
  rg.setFontWeight('bold').setBackground('#214486').setFontColor('#ffffff');
}

function creerOngletNotifications(ss) {
  const sh = ss.insertSheet(NOTIF_SHEET);
  const g = REGLAGES_GENERAUX;
  sh.getRange(1, 1, 1, 4).setValues([['Code', 'Réglage', 'Valeur', 'Explication']]);
  styleEntete(sh.getRange(1, 1, 1, 4));
  // Ordre important : format texte (sinon « 06:00 » devient une heure) et cases à cocher AVANT les valeurs
  g.forEach((l, i) => {
    const cell = sh.getRange(2 + i, 3);
    if (typeof l[2] === 'boolean') cell.insertCheckboxes(); else cell.setNumberFormat('@');
  });
  sh.getRange(2, 1, g.length, 4).setValues(g);
  const liste = vals => SpreadsheetApp.newDataValidation().requireValueInList(vals, true).build();
  g.forEach((l, i) => {
    if (l[0] === 'ENVOI_MODE') sh.getRange(2 + i, 3).setDataValidation(liste(['TEST', 'RÉEL']));
    if (/_JOUR$/.test(l[0]))   sh.getRange(2 + i, 3).setDataValidation(liste(JOURS));
  });

  // Zone « qui reçoit quoi » : une colonne par personne (ajoutées par ajouterColonnesPersonnes)
  let r = 2 + g.length + 1;
  sh.getRange(r, 1, 1, 2).setValues([['PERSONNES', 'Qui reçoit quoi']]);
  styleEntete(sh.getRange(r, 1, 1, 2));
  const lignes = [
    ['N1', 'N1 · Contrôles de demain (Tous / Les siens / Non)'],
    ['N2', 'N2 · Nouveau contrôle à planifier'],
    ['N3', 'N3 · Plans à faire (Tous / Les siens / Non)'],
    ['N4', 'N4 · Tâches en attente'],
    ['RUBRIQUES', 'Page « Mes tâches » : rubriques de chacun'],
  ].concat(RUBRIQUES.map(x => [x.code, x.partie + ' · ' + x.lib]));
  sh.getRange(r + 1, 1, lignes.length, 2).setValues(lignes);
  sh.getRange(r + 5, 1, 1, 2).setFontWeight('bold').setBackground('#dfe6f3');
  const fin = r + lignes.length + 2;
  sh.getRange(fin, 2).setValue('Colonne A : codes techniques, ne pas modifier. Nouvelle personne dans l\'onglet Accès : relancer « installerNotifications » dans Apps Script.');
  sh.getRange(fin, 2).setFontStyle('italic');

  sh.getRange(1, 1, fin, 1).setFontColor('#999999');
  sh.getRange(1, 1, 1, 1).setFontColor('#ffffff');
  sh.getRange(r, 1, 1, 1).setFontColor('#ffffff');
  sh.setColumnWidth(1, 160); sh.setColumnWidth(2, 380); sh.setColumnWidth(3, 110);
  return sh;
}

// Repère les lignes par leur code (colonne A) : { ENVOI_MODE: 2, …, PERSONNES: 18, N1: 19, … }
function lignesParCode(sh) {
  const vals = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  const out = {};
  vals.forEach((r, i) => { const c = String(r[0]).trim(); if (c && !out[c]) out[c] = i + 1; });
  return out;
}

// Ajoute une colonne (profil par défaut) pour chaque personne de l'onglet Accès qui n'en a pas.
function ajouterColonnesPersonnes(sh) {
  const L = lignesParCode(sh);
  if (!L.PERSONNES) return [];
  const larg = Math.max(sh.getLastColumn(), 2);
  const entetes = sh.getRange(L.PERSONNES, 1, 1, larg).getDisplayValues()[0];
  const deja = {};
  entetes.forEach((h, j) => { if (j >= 2 && String(h).trim()) deja[prenomId(h)] = true; });
  let col = 3;
  while (col <= entetes.length && String(entetes[col - 1]).trim()) col++;
  const ajoutes = [];
  const listePortee = SpreadsheetApp.newDataValidation().requireValueInList(['Tous', 'Les siens', 'Non'], true).build();
  lirePersonnes().forEach(p => {
    if (deja[p.id]) return;
    const c = profilVersCellules(PROFILS_DEFAUT[p.id] || PROFIL_TECHNICIEN);
    sh.getRange(L.PERSONNES, col).setValue(p.nom);
    styleEntete(sh.getRange(L.PERSONNES, col));
    ['N1', 'N3'].forEach(k => { if (L[k]) sh.getRange(L[k], col).setDataValidation(listePortee).setValue(c[k]); });
    ['N2', 'N4'].forEach(k => { if (L[k]) sh.getRange(L[k], col).insertCheckboxes().setValue(c[k]); });
    RUBRIQUES.forEach(x => { if (L[x.code]) sh.getRange(L[x.code], col).insertCheckboxes().setValue(c.T[x.code]); });
    sh.setColumnWidth(col, 110);
    ajoutes.push(p.nom);
    col++;
  });
  return ajoutes;
}

// Lit l'onglet. Renvoie null s'il n'existe pas.
function lireReglages() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(NOTIF_SHEET);
  if (!sh || sh.getLastRow() < 2) return null;
  const rg = sh.getRange(1, 1, sh.getLastRow(), Math.max(sh.getLastColumn(), 3));
  const v = rg.getValues(), d = rg.getDisplayValues();
  const g = {}, lignes = {};
  let entetes = null;
  v.forEach((r, i) => {
    const code = String(r[0]).trim();
    if (!code) return;
    if (code === 'PERSONNES') { entetes = d[i]; return; }
    if (entetes && (/^N[1-4]$/.test(code) || code.slice(0, 2) === 'T_')) { lignes[code] = { v: r, d: d[i] }; return; }
    if (!entetes) g[code] = { v: r[2], d: d[i][2] };
  });
  const txt = (k, def) => (g[k] && String(g[k].d).trim()) || def;
  const oui = (k, def) => (g[k] ? estOui(g[k].v, g[k].d) : def);
  const reg = {
    mode:      norm(txt('ENVOI_MODE', 'TEST')).indexOf('reel') === 0 ? 'REEL' : 'TEST',
    testId:    prenomId(txt('TEST_PERSONNE', '')),
    jours:     listeJours(txt('ENVOI_JOURS', ''), [1, 2, 3, 4, 5]),
    debut:     enMinutes(txt('ENVOI_DEBUT', ''), 360),
    fin:       enMinutes(txt('ENVOI_FIN', ''), 1140),
    report:    enMinutes(txt('REPORT_HEURE', ''), 420),
    n1: { actif: oui('N1_ACTIF', true), heure: enMinutes(txt('N1_HEURE', ''), 900) },
    n2: { actif: oui('N2_ACTIF', true) },
    n3: { actif: oui('N3_ACTIF', true), jour: numJour(txt('N3_JOUR', 'ven')) || 5, heure: enMinutes(txt('N3_HEURE', ''), 900) },
    n4: { actif: oui('N4_ACTIF', true), jour: numJour(txt('N4_JOUR', 'lun')) || 1, heure: enMinutes(txt('N4_HEURE', ''), 420) },
    profils: {}
  };
  if (entetes) {
    entetes.forEach((h, j) => {
      const id = j >= 2 ? prenomId(h) : '';
      if (!id) return;
      const def = profilDefaut(id);
      const cel = k => lignes[k] ? { v: lignes[k].v[j], d: lignes[k].d[j] } : null;
      const p = { T: {} };
      ['N1', 'N3'].forEach(k => { const c = cel(k); p[k] = c ? portee(c.d) : def[k]; });
      ['N2', 'N4'].forEach(k => { const c = cel(k); p[k] = c ? estOui(c.v, c.d) : def[k]; });
      RUBRIQUES.forEach(x => { const c = cel(x.code); p.T[x.code] = c ? estOui(c.v, c.d) : def.T[x.code]; });
      reg.profils[id] = p;
    });
  }
  return reg;
}
function profilDe(reg, id) { return reg.profils[id] || profilDefaut(id); }

// v6 : rubriques de la page « Mes tâches » de la personne connectée (cases T_… de l'onglet
// Notifications) : { T_PLANS_MIENS: true, … }. Onglet absent → profil par défaut.
// En cas d'erreur, null : l'app utilise alors ses profils par défaut.
function rubriquesDe(me) {
  try {
    const id = prenomId(me.user), reg = lireReglages();
    return (reg ? profilDe(reg, id) : profilDefaut(id)).T;
  } catch (e) {
    return null;
  }
}

// ── Contenu des messages ────────────────────────────────────
// Un bloc = { titre, court, lignes: [...], page: 'controles' | 'taches' }

function limiter(lignes) {
  if (lignes.length <= MAX_LIGNES) return lignes;
  return lignes.slice(0, MAX_LIGNES - 1).concat('… et ' + (lignes.length - MAX_LIGNES + 1) + ' autres');
}
function parDateHeure(a, b) {
  return (a.date || '9').localeCompare(b.date || '9') || (a.heure || '99').localeCompare(b.heure || '99') || a.nom.localeCompare(b.nom, 'fr');
}
function avecTech(c, montrer) { return montrer && c.tech ? ' (' + c.tech + ')' : ''; }
function ligneControle(c, avecDate, montrerTech) {
  return '• ' + (avecDate ? libJour(c.date) + ' ' : '') + (c.heure || 'heure à confirmer') + ' – ' + c.nom + avecTech(c, montrerTech);
}

// N1 : contrôles « Prévu » du lendemain jusqu'au prochain jour d'envoi inclus
function blocN1(id, prof, chantiers, du, au) {
  if (prof.N1 === 'non') return null;
  const tous = prof.N1 === 'tous';
  const l = chantiers.filter(c => ctrlPrevu(c) && c.date && c.date >= du && c.date <= au && (tous || estAMoi(c, id))).sort(parDateHeure);
  if (!l.length) return null;
  const unJour = du === au;
  return {
    titre: (unJour ? '📅 Contrôles de demain' : '📅 Contrôles ' + libJour(du) + ' → ' + libJour(au)) + ' (' + l.length + ')',
    court: '📅 Contrôles (' + l.length + ')',
    lignes: limiter(l.map(c => ligneControle(c, !unJour, tous))),
    page: 'controles'
  };
}

// N2 : nouveaux contrôles à planifier
function blocN2(liste) {
  if (!liste.length) return null;
  return {
    titre: liste.length === 1 ? '🆕 Contrôle à planifier' : '🆕 ' + liste.length + ' contrôles à planifier',
    court: '🆕 À planifier (' + liste.length + ')',
    lignes: limiter(liste.map(c => '• ' + c.nom + (c.type ? ' (' + c.type + ')' : '') + (norm(c.controle).indexOf('non-conforme') === 0 ? ' – Non-conforme !' : ''))),
    page: 'taches'
  };
}

// N3 : plans « À faire »
function blocN3(id, prof, chantiers) {
  if (prof.N3 === 'non') return null;
  const tous = prof.N3 === 'tous';
  const l = chantiers.filter(c => planAFaire(c) && (tous || estAMoi(c, id))).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  if (!l.length) return null;
  return {
    titre: '📐 Plans à faire (' + l.length + ')',
    court: '📐 Plans (' + l.length + ')',
    lignes: limiter(l.map(c => '• ' + c.nom + (inflExt(c) ? ' + infl. ext.' : '') + avecTech(c, tous))),
    page: 'taches'
  };
}

// N4 : résumé « À faire » + « Pour info » (contrôles de cette semaine, seulement s'il y en a)
function blocN4(id, prof, chantiers, auj) {
  if (!prof.N4) return null;
  const finSemaine = ajouterJours(auj, 7 - jourSemaine(auj));
  const parties = [];
  let info = null;
  tachesDe(id, prof, chantiers, auj).forEach(t => {
    const rub = RUBRIQUES.filter(x => x.code === t.code)[0];
    if (rub.partie === 'Pour info') { info = t; return; }
    if (!t.liste.length) return;
    let txt = pluriel(t.liste.length, rub.un, rub.plusieurs);
    if (t.code === 'T_PLANS_TOUS' || t.code === 'T_PLANS_MIENS') {
      const e = t.liste.filter(inflExt).length;
      if (e) txt += ' (dont ' + e + ' + infl. ext.)';
    }
    parties.push(txt);
  });
  const lignes = [];
  if (parties.length) lignes.push(parties.join(' · '));
  if (info) {
    const tous = info.code === 'T_CTRL_TOUS';
    const sem = info.liste.filter(c => c.date <= finSemaine).sort(parDateHeure);
    if (sem.length) {
      lignes.push('📅 Pour info, ' + pluriel(sem.length, 'contrôle', 'contrôles') + ' cette semaine :');
      limiter(sem.map(c => ligneControle(c, true, tous))).forEach(x => lignes.push(x));
    }
  }
  if (!lignes.length) return null;
  return {
    titre: parties.length ? '📋 Tâches en attente' : '📅 Contrôles de la semaine',
    court: '📋 Tâches',
    lignes: lignes,
    page: 'taches'
  };
}

// Plusieurs blocs pour une même personne → un seul message
function assembler(blocs) {
  if (blocs.length === 1) return { titre: blocs[0].titre, corps: blocs[0].lignes.join('\n'), page: blocs[0].page };
  return {
    titre: blocs.map(b => b.court).join(' · '),
    corps: blocs.map(b => b.titre + '\n' + b.lignes.join('\n')).join('\n\n'),
    page: blocs.every(b => b.page === 'controles') ? 'controles' : 'taches'
  };
}

// ── N2 : reconnaître un même chantier d'un passage à l'autre ──
// Clé = [nom, type, adresse]. Un chantier est reconnu si les 3 champs sont identiques,
// ou à défaut si 2 champs sur 3 (non vides) sont identiques : renommer un chantier, ou
// changer son type ou son adresse, ne déclenche donc pas de fausse notification.
function cleChantier(c) { return [norm(c.nom), norm(c.type), norm(c.adresse)]; }
function memesChamps(a, b) {
  let n = 0;
  for (let i = 0; i < 3; i++) if (a[i] && a[i] === b[i]) n++;
  return n;
}
// Renvoie les positions (dans « apres ») des chantiers absents de « avant »
function nouveauxIndices(avant, apres) {
  const pris = avant.map(() => false);
  const chercher = (k, min) => {
    for (let j = 0; j < avant.length; j++) {
      if (pris[j]) continue;
      const ok = min === 3 ? (avant[j][0] === k[0] && avant[j][1] === k[1] && avant[j][2] === k[2]) : memesChamps(avant[j], k) >= 2;
      if (ok) { pris[j] = true; return true; }
    }
    return false;
  };
  const reste = [];
  apres.forEach((k, i) => { if (!chercher(k, 3)) reste.push(i); });   // 1er passage : identiques
  return reste.filter(i => !chercher(apres[i], 2));                     // 2e passage : 2 champs sur 3
}

// ── État (Propriétés du script) ─────────────────────────────

function lireEtat() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('NOTIF_ETAT') || '{}'); }
  catch (e) { return {}; }
}
function ecrireEtat(etat) {
  PropertiesService.getScriptProperties().setProperty('NOTIF_ETAT', JSON.stringify(etat));
}

// ── Le passage (toutes les 15 min) ──────────────────────────

// Fonction appelée par le déclencheur.
function tickNotifications() {
  passageNotifications(new Date(), false);
}

// date : moment du passage ; simulation : true = rien n'est envoyé ni enregistré.
// Renvoie la liste des messages préparés [{ pour, a, titre, corps, url, reponse }].
function passageNotifications(date, simulation) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { console.warn('Notifications : passage sauté (script occupé).'); return []; }
  let messages, reg, personnes;
  try {
    reg = lireReglages();
    if (!reg) { console.warn('Notifications : onglet « ' + NOTIF_SHEET + ' » absent. Lancer installerNotifications.'); return []; }
    const now = maintenant(date), auj = now.iso;
    const chantiers = lireChantiersNotif();
    personnes = lirePersonnes();
    const etat = lireEtat();
    etat.faits = etat.faits || {};
    etat.file = etat.file || [];
    const blocs = {};
    const ajouter = (id, b) => { if (b) (blocs[id] = blocs[id] || []).push(b); };
    const dansPlage = reg.jours.indexOf(now.jour) >= 0 && now.min >= reg.debut && now.min < reg.fin;

    // N2 : nouveaux contrôles à planifier depuis le passage précédent
    const aPlan = chantiers.filter(c => ctrlAPlanifier(c, auj));
    const cles = aPlan.map(cleChantier);
    let n2 = [];
    if (etat.aPlanifier && reg.n2.actif) {
      const nouv = nouveauxIndices(etat.aPlanifier, cles).map(i => aPlan[i]);
      if (dansPlage) n2 = nouv;
      else etat.file = etat.file.concat(nouv.map(cleChantier));      // reporté
    }
    etat.aPlanifier = cles;   // toujours mis à jour (pas de rafale si N2 est réactivée)
    // File d'attente : jour d'envoi suivant, à partir de l'heure de report
    if (dansPlage && etat.file.length && now.min >= reg.report) {
      aPlan.forEach(c => {
        const k = cleChantier(c);
        if (n2.indexOf(c) < 0 && etat.file.some(f => memesChamps(f, k) >= 2)) n2.push(c);   // encore à planifier
      });
      etat.file = [];
    }
    if (n2.length) personnes.forEach(p => { if (profilDe(reg, p.id).N2) ajouter(p.id, blocN2(n2)); });

    // N1, N3, N4 : une fois par jour, au 1er passage après l'heure réglée (et dans la plage)
    if (dansPlage) {
      if (reg.n1.actif && now.min >= reg.n1.heure && etat.faits.N1 !== auj) {
        etat.faits.N1 = auj;
        const du = ajouterJours(auj, 1), au = prochainJourEnvoi(auj, reg.jours);
        personnes.forEach(p => ajouter(p.id, blocN1(p.id, profilDe(reg, p.id), chantiers, du, au)));
      }
      if (reg.n3.actif && now.jour === reg.n3.jour && now.min >= reg.n3.heure && etat.faits.N3 !== auj) {
        etat.faits.N3 = auj;
        personnes.forEach(p => ajouter(p.id, blocN3(p.id, profilDe(reg, p.id), chantiers)));
      }
      if (reg.n4.actif && now.jour === reg.n4.jour && now.min >= reg.n4.heure && etat.faits.N4 !== auj) {
        etat.faits.N4 = auj;
        personnes.forEach(p => ajouter(p.id, blocN4(p.id, profilDe(reg, p.id), chantiers, auj)));
      }
    }
    if (!simulation) ecrireEtat(etat);
    messages = preparerMessages(blocs, reg, personnes);
  } finally {
    lock.releaseLock();
  }
  if (!simulation) messages.forEach(m => envoyerMessage(m));
  return messages;
}

function nomDe(personnes, id) {
  const p = personnes.filter(x => x.id === id)[0];
  return p ? p.nom : id;
}

// Applique le mode TEST : tout va au destinataire de test, avec « [pour …] » devant le titre.
function preparerMessages(blocs, reg, personnes) {
  return personnes.filter(p => blocs[p.id]).map(p => {
    const m = assembler(blocs[p.id]);
    const test = reg.mode !== 'REEL';
    return {
      pour: p.nom,
      a: test ? reg.testId : p.id,
      titre: (test ? '[pour ' + p.nom + '] ' : '') + m.titre,
      corps: m.corps,
      url: appUrl() + '?page=' + m.page
    };
  });
}

function envoyerMessage(m) {
  if (!m.a) { console.warn('Notifications : destinataire de test vide (réglage TEST_PERSONNE).'); return; }
  try {
    const res = envoyerNotification([m.a], m.titre, m.corps, m.url);
    m.reponse = res.http !== 200 ? 'erreur ' + res.http : (!res.id || res.errors ? 'personne d\'abonné' : 'envoyé');
  } catch (err) {
    m.reponse = 'erreur : ' + err.message;
  }
  console.log('Notification pour ' + m.pour + ' (→ ' + m.a + ') : ' + m.reponse + ' | ' + m.titre);
}

// ── Fonctions à lancer depuis l'éditeur ─────────────────────

// Une seule fois (et à chaque nouvelle personne dans l'onglet Accès).
function installerNotifications() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(NOTIF_SHEET);
  const nouveau = !sh;
  if (nouveau) sh = creerOngletNotifications(ss);
  const ajoutes = ajouterColonnesPersonnes(sh);
  const reg = lireReglages();
  const now = maintenant(new Date());

  // Point de départ : les contrôles déjà à planifier ne déclenchent rien.
  const etat = lireEtat();
  etat.aPlanifier = lireChantiersNotif().filter(c => ctrlAPlanifier(c, now.iso)).map(cleChantier);
  etat.file = [];
  etat.faits = etat.faits || {};
  // Créneaux déjà passés aujourd'hui : pas de rattrapage le jour de l'installation.
  if (now.min >= reg.n1.heure) etat.faits.N1 = now.iso;
  if (now.jour === reg.n3.jour && now.min >= reg.n3.heure) etat.faits.N3 = now.iso;
  if (now.jour === reg.n4.jour && now.min >= reg.n4.heure) etat.faits.N4 = now.iso;
  ecrireEtat(etat);

  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'tickNotifications') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tickNotifications').timeBased().everyMinutes(15).create();

  Logger.log(nouveau ? '✅ Onglet « ' + NOTIF_SHEET + ' » créé avec les réglages par défaut.' : 'Onglet « ' + NOTIF_SHEET + ' » déjà présent : réglages gardés.');
  if (ajoutes.length) Logger.log('Colonnes ajoutées : ' + ajoutes.join(', '));
  Logger.log('✅ Vérification automatique installée (toutes les 15 minutes).');
  Logger.log('Point de départ : ' + etat.aPlanifier.length + ' contrôle(s) déjà à planifier (aucune notification pour eux).');
  Logger.log('Mode d\'envoi : ' + (reg.mode === 'REEL' ? 'RÉEL' : 'TEST (tout va à « ' + reg.testId + ' »)') + '.');
}

// Arrête tout. L'onglet et ses réglages sont gardés ; relancer installerNotifications pour reprendre.
function desinstallerNotifications() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'tickNotifications') { ScriptApp.deleteTrigger(t); n++; } });
  Logger.log(n ? '🛑 Notifications automatiques arrêtées.' : 'Aucune vérification automatique n\'était installée.');
}

// Ce que chacun recevrait, comme si chaque notification partait maintenant (v7 : partagé par
// simulerNotifications et l'aperçu de l'app). N'envoie rien et ne change rien. null si l'onglet manque.
function calculerApercu(date) {
  const reg = lireReglages();
  if (!reg) return null;
  const now = maintenant(date), auj = now.iso;
  const chantiers = lireChantiersNotif();
  const personnes = lirePersonnes();
  const etat = lireEtat();
  const du = ajouterJours(auj, 1), au = prochainJourEnvoi(auj, reg.jours);
  const aPlan = chantiers.filter(c => ctrlAPlanifier(c, auj));
  const nouv = etat.aPlanifier ? nouveauxIndices(etat.aPlanifier, aPlan.map(cleChantier)).map(i => aPlan[i]) : [];
  const section = (code, titre, actif, blocParPersonne) => ({
    code: code, titre: titre, actif: actif,
    messages: personnes.map(p => {
      const b = blocParPersonne(p);
      return b ? { pour: p.nom, id: p.id, titre: b.titre, lignes: b.lignes } : null;
    }).filter(m => m)
  });
  return {
    mode: reg.mode,
    testNom: reg.testId ? nomDe(personnes, reg.testId) : '',
    quand: Utilities.formatDate(date || new Date(), TZ, 'dd/MM/yyyy HH:mm'),
    sections: [
      section('N1', 'N1 · Contrôles ' + (du === au ? 'de demain (' + libJour(du) + ')' : 'du ' + libJour(du) + ' au ' + libJour(au)), reg.n1.actif,
        p => blocN1(p.id, profilDe(reg, p.id), chantiers, du, au)),
      section('N2', 'N2 · Nouveaux contrôles à planifier depuis le dernier passage', reg.n2.actif,
        p => profilDe(reg, p.id).N2 ? blocN2(nouv) : null),
      section('N3', 'N3 · Plans à faire', reg.n3.actif,
        p => blocN3(p.id, profilDe(reg, p.id), chantiers)),
      section('N4', 'N4 · Tâches en attente', reg.n4.actif,
        p => blocN4(p.id, profilDe(reg, p.id), chantiers, auj)),
    ],
    file: (etat.file || []).length
  };
}

// Affiche dans le journal ce que chacun recevrait, comme si chaque notification partait maintenant.
// N'envoie rien et ne change rien.
function simulerNotifications() {
  const a = calculerApercu(new Date());
  if (!a) { Logger.log('Onglet « ' + NOTIF_SHEET + ' » absent : lancer d\'abord installerNotifications.'); return; }
  Logger.log('Mode d\'envoi : ' + (a.mode === 'REEL' ? 'RÉEL' : 'TEST : en vrai, tout irait à « ' + a.testNom + ' »'));
  a.sections.forEach(s => {
    Logger.log('════ ' + s.titre + (s.actif ? '' : ' (DÉSACTIVÉE)') + ' ════');
    s.messages.forEach(m => Logger.log('→ ' + m.pour + ' : ' + m.titre + '\n' + m.lignes.join('\n')));
    if (!s.messages.length) Logger.log('(personne ne recevrait rien)');
  });
  if (a.file) Logger.log('En attente de report : ' + a.file + ' contrôle(s) à planifier.');
}

// ════════════════════════════════════════════════════════════
// ── Écran « Réglages notifications » de l'app (v7, étape 4) ──
// ════════════════════════════════════════════════════════════
// Actions réservées au rôle Admin (contrôlé dans doGet). Les réglages restent dans l'onglet
// « Notifications » : l'app ne fait que les lire et modifier les cases voulues.
// La colonne A (codes techniques) n'est jamais écrite.

const CODES_HEURES = ['ENVOI_DEBUT', 'ENVOI_FIN', 'REPORT_HEURE', 'N1_HEURE', 'N3_HEURE', 'N4_HEURE'];
const LIB_PORTEE   = { tous: 'Tous', siens: 'Les siens', non: 'Non' };
const CODES_PERSONNE = ['N1', 'N2', 'N3', 'N4'].concat(RUBRIQUES.map(r => r.code));

function enHeure(min) { return ('0' + Math.floor(min / 60)).slice(-2) + ':' + ('0' + (min % 60)).slice(-2); }
// « 7:05 » / « 07:05 » → « 07:05 » ; sinon ''
function heureValide(x) {
  const m = String(x === null || x === undefined ? '' : x).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h = +m[1], mi = +m[2];
  return h < 24 && mi < 60 ? enHeure(h * 60 + mi) : '';
}
function joursEnTexte(liste) {
  const vus = {};
  liste.forEach(j => { vus[j] = true; });
  return JOURS.filter((x, i) => vus[i + 1]).join(', ');
}
// Valeur d'un réglage général présentée proprement à l'app
function generalPourApp(code, brut, def) {
  if (typeof def === 'boolean') return brut;
  if (code === 'ENVOI_MODE') return norm(brut).indexOf('reel') === 0 ? 'RÉEL' : 'TEST';
  if (CODES_HEURES.indexOf(code) >= 0) return enHeure(enMinutes(brut, enMinutes(def, 0)));
  if (code === 'ENVOI_JOURS') return joursEnTexte(listeJours(brut, listeJours(def, [])));
  if (/_JOUR$/.test(code)) return JOURS[(numJour(brut) || numJour(def)) - 1];
  return String(brut === null || brut === undefined ? '' : brut).trim();
}

// Repère les lignes : zone 1 (avant PERSONNES) et zone 2 (après), par le code de la colonne A
function zonesOnglet(colA) {
  const pers = colA.indexOf('PERSONNES');
  const z1 = {}, z2 = {};
  colA.forEach((c, i) => {
    if (!c || c === 'PERSONNES') return;
    const z = pers >= 0 && i > pers ? z2 : z1;
    if (!(c in z)) z[c] = i;
  });
  return { pers: pers, z1: z1, z2: z2 };
}

// Action « getReglages » : tout ce que l'écran affiche
function getReglages() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(NOTIF_SHEET);
  const acces = lirePersonnes();
  const out = {
    success: true, onglet: !!sh, jours: JOURS,
    rubriques: RUBRIQUES.map(r => ({ code: r.code, partie: r.partie, lib: r.lib })),
    general: [], personnes: [], sansColonne: [], acces: acces, activations: lireActivations()
  };
  if (!sh || sh.getLastRow() < 2) { out.onglet = false; return out; }
  const rg = sh.getRange(1, 1, sh.getLastRow(), Math.max(sh.getLastColumn(), 3));
  const v = rg.getValues(), d = rg.getDisplayValues();
  const Z = zonesOnglet(v.map(r => String(r[0]).trim()));
  REGLAGES_GENERAUX.forEach(l => {
    const i = Z.z1[l[0]], present = i !== undefined;
    const bool = typeof l[2] === 'boolean';
    const brut = !present ? l[2] : bool ? estOui(v[i][2], d[i][2]) : String(d[i][2]).trim();
    out.general.push({ code: l[0], lib: l[1], valeur: generalPourApp(l[0], brut, l[2]), explication: l[3], present: present });
  });
  if (Z.pers >= 0) {
    const vus = {};
    d[Z.pers].forEach((h, j) => {
      const id = j >= 2 ? prenomId(h) : '';
      if (!id || vus[id]) return;
      vus[id] = true;
      const def = profilDefaut(id);
      const cel = k => { const i = Z.z2[k]; return i === undefined ? null : { v: v[i][j], d: d[i][j] }; };
      const p = { id: id, nom: String(h).split('(')[0].trim(), acces: acces.some(x => x.id === id), T: {} };
      ['N1', 'N3'].forEach(k => { const c = cel(k); p[k] = LIB_PORTEE[c ? portee(c.d) : def[k]]; });
      ['N2', 'N4'].forEach(k => { const c = cel(k); p[k] = c ? estOui(c.v, c.d) : def[k]; });
      RUBRIQUES.forEach(x => { const c = cel(x.code); p.T[x.code] = c ? estOui(c.v, c.d) : def.T[x.code]; });
      out.personnes.push(p);
    });
    out.sansColonne = acces.filter(p => !vus[p.id]);
  }
  return out;
}

// Contrôle un réglage général → { valeur, texte } ou { erreur }
function valeurGenerale(code, val, personnes) {
  const def = REGLAGES_GENERAUX.filter(l => l[0] === code)[0][2];
  if (typeof def === 'boolean') return typeof val === 'boolean' ? { valeur: val } : { erreur: 'case à cocher attendue' };
  const s = String(val === null || val === undefined ? '' : val).trim();
  if (code === 'ENVOI_MODE') {
    const n = norm(s);
    if (n === 'test') return { valeur: 'TEST', texte: true };
    if (n === 'reel') return { valeur: 'RÉEL', texte: true };
    return { erreur: 'TEST ou RÉEL attendu' };
  }
  if (code === 'TEST_PERSONNE') {
    const p = personnes.filter(x => x.id === prenomId(s))[0];
    return p ? { valeur: p.nom, texte: true } : { erreur: 'prénom inconnu dans l\'onglet Accès (ou sans code)' };
  }
  if (CODES_HEURES.indexOf(code) >= 0) {
    const h = heureValide(s);
    return h ? { valeur: h, texte: true } : { erreur: 'heure attendue au format HH:MM' };
  }
  if (code === 'ENVOI_JOURS') {
    const morceaux = s.split(/[,;\/]+/).map(x => x.trim()).filter(x => x);
    if (!morceaux.length || morceaux.some(m => !listeJours(m, []).length)) return { erreur: 'jours non reconnus (ex. « lun, mar, mer »)' };
    return { valeur: joursEnTexte(listeJours(s, [])), texte: true };
  }
  if (/_JOUR$/.test(code)) {
    const n = JOURS.indexOf(norm(s).slice(0, 3));
    return n >= 0 && norm(s).length <= 8 ? { valeur: JOURS[n], texte: true } : { erreur: 'jour non reconnu' };
  }
  return { erreur: 'réglage non modifiable' };
}

// Action « setReglages » : changes = [{ code, qui: 'valeur' | prénom, valeur }] (seulement les cases modifiées).
// Tout est contrôlé AVANT d'écrire : une seule erreur → rien n'est enregistré.
function setReglages(changes) {
  if (!Array.isArray(changes) || !changes.length) fail('BAD_DATA', 'Aucune modification reçue.');
  if (changes.length > 300) fail('BAD_DATA', 'Trop de modifications en une fois.');
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(NOTIF_SHEET);
  if (!sh || sh.getLastRow() < 2) fail('NO_NOTIF_SHEET', 'L\'onglet « ' + NOTIF_SHEET + ' » n\'existe pas : lancer installerNotifications dans Apps Script.');
  const rg = sh.getRange(1, 1, sh.getLastRow(), Math.max(sh.getLastColumn(), 3));
  const v = rg.getValues(), d = rg.getDisplayValues();
  const Z = zonesOnglet(v.map(r => String(r[0]).trim()));
  const personnes = lirePersonnes();
  const colonnes = {};
  if (Z.pers >= 0) d[Z.pers].forEach((h, j) => { const id = j >= 2 ? prenomId(h) : ''; if (id && !colonnes[id]) colonnes[id] = j + 1; });
  const gen = {};
  REGLAGES_GENERAUX.forEach(l => { gen[l[0]] = l; });

  const ecritures = [], erreurs = [], nouveauxGeneraux = {};
  changes.forEach(ch => {
    const code = String((ch && ch.code) || '').trim();
    const qui = String((ch && ch.qui) || '').trim();
    const val = ch ? ch.valeur : undefined;
    const err = m => { erreurs.push((gen[code] ? gen[code][1] : code || '?') + (qui && qui !== 'valeur' ? ' (' + qui + ')' : '') + ' : ' + m); };
    if (qui === 'valeur') {
      if (!gen[code]) return err('réglage inconnu');
      const i = Z.z1[code];
      if (i === undefined) return err('ligne absente de l\'onglet');
      const ok = valeurGenerale(code, val, personnes);
      if (ok.erreur) return err(ok.erreur);
      nouveauxGeneraux[code] = ok.valeur;
      ecritures.push({ row: i + 1, col: 3, valeur: ok.valeur, texte: !!ok.texte });
    } else {
      if (CODES_PERSONNE.indexOf(code) < 0) return err('réglage inconnu');
      const col = colonnes[prenomId(qui)];
      if (!col) return err('personne sans colonne dans l\'onglet');
      const i = Z.z2[code];
      if (i === undefined) return err('ligne absente de l\'onglet');
      if (code === 'N1' || code === 'N3') {
        const n = norm(val);
        const lib = n === 'tous' ? 'Tous' : n === 'les siens' ? 'Les siens' : n === 'non' ? 'Non' : '';
        if (!lib) return err('Tous, Les siens ou Non attendu');
        ecritures.push({ row: i + 1, col: col, valeur: lib });
      } else {
        if (typeof val !== 'boolean') return err('case à cocher attendue');
        ecritures.push({ row: i + 1, col: col, valeur: val });
      }
    }
  });

  // Cohérence des heures et des jours, avec les nouvelles valeurs (sinon une notification ne partirait jamais)
  if (!erreurs.length) {
    const actuel = code => {
      if (code in nouveauxGeneraux) return nouveauxGeneraux[code];
      const i = Z.z1[code];
      return i === undefined ? gen[code][2] : (typeof gen[code][2] === 'boolean' ? estOui(v[i][2], d[i][2]) : String(d[i][2]).trim());
    };
    const mn = (code, def) => enMinutes(actuel(code), def);
    const debut = mn('ENVOI_DEBUT', 360), fin = mn('ENVOI_FIN', 1140);
    const jours = listeJours(actuel('ENVOI_JOURS'), [1, 2, 3, 4, 5]);
    if (debut >= fin) erreurs.push('Le début des envois doit être avant la fin');
    else if (mn('REPORT_HEURE', 420) >= fin) erreurs.push('L\'heure de report doit être avant la fin des envois');
    [['N1', 900], ['N3', 900], ['N4', 420]].forEach(n => {
      if (debut < fin && actuel(n[0] + '_ACTIF') !== false && mn(n[0] + '_HEURE', n[1]) >= fin) erreurs.push(n[0] + ' : l\'heure doit être avant la fin des envois (' + enHeure(fin) + ')');
    });
    ['N3', 'N4'].forEach(n => {
      if (actuel(n + '_ACTIF') !== false && jours.indexOf(numJour(actuel(n + '_JOUR'))) < 0) erreurs.push(n + ' : le jour choisi ne fait pas partie des jours d\'envoi');
    });
  }
  if (erreurs.length) fail('BAD_DATA', 'Rien n\'a été enregistré. ' + erreurs.join(' ; ') + '.');

  ecritures.forEach(e => { if (e.col < 3 || e.row < 1) fail('BAD_DATA', 'Écriture refusée (colonne protégée).'); });
  ecritures.forEach(e => {
    const cell = sh.getRange(e.row, e.col);
    if (e.texte) cell.setNumberFormat('@');   // « 06:00 » reste du texte
    cell.setValue(e.valeur);
  });
  return { success: true, ecrits: ecritures.length };
}

// Action « testNotif » : notification test à une personne (même en mode TEST, elle va à cette personne).
function testNotif(qui, me) {
  const id = prenomId(qui);
  const p = lirePersonnes().filter(x => x.id === id)[0];
  if (!p) fail('BAD_DATA', 'Personne inconnue, ou sans code dans l\'onglet Accès.');
  const de = String(me.user).split('(')[0].trim();
  const res = envoyerNotification([id], '🔔 Test T.I.S', 'Notification test envoyée par ' + de + '. Si tu la vois, les notifications fonctionnent sur cet appareil.', appUrl() + '?page=taches');   // v9 : ouvre Mes tâches, comme les vraies notifications
  const statut = res.http !== 200 ? 'erreur' : (!res.id || res.errors ? 'aucun' : 'envoye');
  return { success: true, qui: p.nom, statut: statut, detail: statut === 'erreur' ? 'Erreur OneSignal ' + res.http : '' };
}

// Action « apercu » : ce que chacun recevrait maintenant (comme simulerNotifications)
function apercuNotifications(date) {
  const a = calculerApercu(date);
  if (!a) return { success: true, absent: true };
  a.success = true;
  return a;
}
