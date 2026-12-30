// @ts-check
/**
 * Preload עם בידוד הקשר (contextIsolation). חושף גשר קליקרי RF317: אירועי
 * לחיצה + סטטוס תוכנת הריסיבר מגיעים מתהליך ה-main (דרך ipcRenderer) ומועברים
 * למנוי ב-renderer. ה-adapter שבתוך האפליקציה מזרים אותם למנוע — בדיוק מאחורי
 * אותו VoteAdapter הקיים.
 */

const { contextBridge, ipcRenderer } = require('electron');

/** @type {Set<(ev: unknown) => void>} */
const eventSubs = new Set();
/** @type {Set<(info: unknown) => void>} */
const clientSubs = new Set();
/** @type {Set<(info: unknown) => void>} */
const serverSubs = new Set();

/**
 * הסטטוס האחרון של כל אחד משני הזרמים, כדי לשדר אותו למנויים חדשים. הרכיבים
 * שמאזינים מתמזגים מחדש כשעוברים ממסך ההגדרות אל המשחק — ובלי השידור החוזר
 * הם היו חוזרים למצב ההתחלתי (חיווי אדום "ממתין לריסיבר…", ואזהרת "אין חיבור
 * לריסיבר") למרות שהריסיבר מחובר, עד לאירוע הבא שיגיע מהדונגל.
 *
 * כל זרם משודר בנפרד ותמיד: הם מזינים צרכנים שונים (סטטוס הדונגל מזין את
 * מתאם ההצבעות, חיבור התוכנה מזין את החיווי), ולכן אין להשתיק אחד בגלל השני.
 * @type {unknown}
 */
let lastStatusEvent = null;
/** @type {unknown} */
let lastClientInfo = null;
/** מצב שרת הקליקרים שלנו (מאזין / הפורט תפוס). @type {unknown} */
let lastServerInfo = null;

ipcRenderer.on('rf317:event', (_e, ev) => {
  // לחיצות אינן "מצב" — רק סטטוס הדונגל נשמר לשידור חוזר.
  if (ev !== null && typeof ev === 'object' && /** @type {{type?: string}} */ (ev).type === 'status') {
    lastStatusEvent = ev;
  }
  for (const cb of eventSubs) cb(ev);
});
ipcRenderer.on('rf317:client', (_e, info) => {
  lastClientInfo = info;
  for (const cb of clientSubs) cb(info);
});
/** מנויי מסך «בדיקת ריסיברים» — אירועי הרכיב החדש ומצבו. */
const rfLabEventSubs = new Set();
const rfLabStateSubs = new Set();
ipcRenderer.on('rflab:event', (_e, ev) => {
  for (const cb of rfLabEventSubs) cb(ev);
});
ipcRenderer.on('rflab:state', (_e, state) => {
  for (const cb of rfLabStateSubs) cb(state);
});
ipcRenderer.on('rf317:server', (_e, info) => {
  lastServerInfo = info;
  for (const cb of serverSubs) cb(info);
});

/**
 * שידור חוזר של הסטטוס הידוע האחרון — למנוי החדש בלבד, ואחרי הרינדור הנוכחי
 * (queueMicrotask) כדי לא לעדכן state תוך כדי הרכבת הרכיב.
 * @param {unknown} last
 * @param {(v: unknown) => void} cb
 */
function replayLastStatus(last, cb) {
  if (last === null) return;
  queueMicrotask(() => cb(last));
}

contextBridge.exposeInMainWorld('triviaDesktop', {
  isDesktop: true,
  platform: process.platform,
  /** מנוי לאירועי לחיצה/סטטוס מהקליקרים. מחזיר פונקציית ביטול-מנוי. */
  onClicker(/** @type {(ev: unknown) => void} */ cb) {
    eventSubs.add(cb);
    replayLastStatus(lastStatusEvent, cb);
    return () => eventSubs.delete(cb);
  },
  /** מנוי להתחברות/ניתוק של תוכנת הריסיבר לסוקט. מחזיר פונקציית ביטול-מנוי. */
  onReceiver(/** @type {(info: unknown) => void} */ cb) {
    clientSubs.add(cb);
    replayLastStatus(lastClientInfo, cb);
    return () => clientSubs.delete(cb);
  },
  /** מנוי למצב שרת הקליקרים שלנו — { listening, port, busy? }. */
  onClickerServer(/** @type {(info: unknown) => void} */ cb) {
    serverSubs.add(cb);
    replayLastStatus(lastServerInfo, cb);
    return () => serverSubs.delete(cb);
  },
  /** הפעלת תוכנת הקליטה RF317SocketForm המצורפת (בבחירת "שחק עם שלטים"). */
  launchReceiver() {
    void ipcRenderer.invoke('rf317:launch');
  },
  /** הקפצת חלון הקליטה לחזית — להגדרת טווח שלטים / לחיצת Connect. */
  showReceiver() {
    void ipcRenderer.invoke('rf317:show');
  },
  /** סגירת תוכנת הקליטה — במעבר לדמה/טלפונים (אין בה צורך). */
  stopReceiver() {
    void ipcRenderer.invoke('rf317:stop');
  },
  /**
   * מסך «בדיקת ריסיברים» (electron/rfReceiver.cjs): הפעלת רכיב הקליטה החדש
   * (עוצר בינתיים את RF317SocketForm), פקודה אליו, סגירה, ומנויים לאירועים.
   */
  rfLab: {
    start() {
      return ipcRenderer.invoke('rflab:start');
    },
    stop() {
      return ipcRenderer.invoke('rflab:stop');
    },
    send(/** @type {Record<string, unknown>} */ cmd) {
      return ipcRenderer.invoke('rflab:cmd', cmd);
    },
    onEvent(/** @type {(ev: unknown) => void} */ cb) {
      rfLabEventSubs.add(cb);
      return () => rfLabEventSubs.delete(cb);
    },
    onState(/** @type {(state: unknown) => void} */ cb) {
      rfLabStateSubs.add(cb);
      return () => rfLabStateSubs.delete(cb);
    },
    /** «הרכיב החדש במשחק» במחשב הזה: { enabled, slots }. */
    getGameMode() {
      return ipcRenderer.invoke('rfgame:get');
    },
    setGameMode(/** @type {unknown} */ cfg) {
      return ipcRenderer.invoke('rfgame:set', cfg);
    },
  },
  /** זכירת המשחק האחרון (בייטי ZIP + שם) לטעינה אוטומטית בפתיחה הבאה. */
  rememberGame(/** @type {string} */ name, /** @type {Uint8Array} */ bytes) {
    // הקוד בספרייה (‎file-…‎), או null.
    return ipcRenderer.invoke('game:remember', name, bytes);
  },
  /** שליפת המשחק האחרון שנשמר — { name, bytes } או null. */
  getLastGame() {
    return ipcRenderer.invoke('game:getLast');
  },
  /** משחק מוטבע ("סגור") ב-EXE — { config, size } או null (בלי הבייטים; ראו loadSavedGame). */
  getSealedGame() {
    return ipcRenderer.invoke('game:sealed');
  },
  /** בייטי ה-ZIP של המשחק המוטבע — רק לנפילה האחורה כש-loadSavedGame('sealed') נכשל. */
  getSealedGameBytes() {
    return ipcRenderer.invoke('game:sealedBytes');
  },
  /** ביטול בחירת המשחק הנוכחי ("טען משחק אחר"). הספרייה נשארת. */
  forgetGame() {
    void ipcRenderer.invoke('game:forget');
  },
  /** המשחקים שכבר הורדו או נבנו במחשב — [{ code, name, savedAt, size, local }], החדש קודם. */
  gameLibrary() {
    return ipcRenderer.invoke('game:library');
  },
  /** בחירת משחק שכבר הורד כמשחק הנוכחי — בלי הורדה מחדש. */
  gameLibrarySelect(/** @type {string} */ code) {
    return ipcRenderer.invoke('game:librarySelect', code);
  },
  /** מחיקת משחק מהספרייה. */
  gameLibraryDelete(/** @type {string} */ code) {
    return ipcRenderer.invoke('game:libraryDelete', code);
  },
  /** מצב קוד הגישה — { configured, enabled }. */
  gateStatus() {
    return ipcRenderer.invoke('gate:status');
  },
  /** קביעת קוד הגישה בפעם הראשונה. null/ריק = ויתור על קוד. */
  gateSet(/** @type {string|null} */ code) {
    return ipcRenderer.invoke('gate:set', code);
  },
  /** בדיקת קוד. true גם כשאין קוד מוגדר. */
  gateVerify(/** @type {string} */ code) {
    return ipcRenderer.invoke('gate:verify', code);
  },
  /** החלפת/הסרת הקוד — דורשת את הנוכחי. */
  gateChange(/** @type {string} */ current, /** @type {string|null} */ next) {
    return ipcRenderer.invoke('gate:change', current, next);
  },
  /** גיבוי אופליין לדיסק — שמירת מצב המשחק (JSON) לפי מזהה. */
  backupSave(/** @type {string} */ id, /** @type {string} */ json) {
    return ipcRenderer.invoke('backup:save', id, json);
  },
  /** שליפת גיבוי אופליין (JSON) לפי מזהה, או null. */
  backupLoad(/** @type {string} */ id) {
    return ipcRenderer.invoke('backup:load', id);
  },
  /** מחיקת גיבוי אופליין לפי מזהה. */
  backupClear(/** @type {string} */ id) {
    void ipcRenderer.invoke('backup:clear', id);
  },
  /** שמירת קובץ תוצאות (אקסל) לדיסק; מחזיר את הנתיב המלא. */
  saveReport(/** @type {string} */ name, /** @type {Uint8Array} */ bytes) {
    return ipcRenderer.invoke('report:save', name, bytes);
  },
  /** תוצאת הפעלה שהגיעה לסוף — לתור, ומשם למערכת כשיש רשת. */
  queueResult(/** @type {unknown} */ entry) {
    return ipcRenderer.invoke('results:queue', entry);
  },
  /** פתיחת תיקיית התוצאות בסייר הקבצים. */
  openReports() {
    void ipcRenderer.invoke('report:open');
  },
  /**
   * "שמירה בשם" (דיאלוג של Windows). מחזיר { ok, path }, { ok: false, canceled }
   * או { ok: false, error }.
   */
  saveFileAs(/** @type {string} */ name, /** @type {Uint8Array} */ bytes) {
    return ipcRenderer.invoke('file:saveAs', name, bytes);
  },
  /** המהדורה החינמית: שמירת המייל של מי שמפעיל את התוכנה ואישור תנאי השימוש (הגרסה שאושרה). מחזיר { ok, email } או { ok: false, error }. */
  setFreeEmail(/** @type {string} */ email, /** @type {string} */ termsVersion) {
    return ipcRenderer.invoke('free:setEmail', email, termsVersion);
  },
  /** «ייצוא המשחק לקובץ» — חבילת המשחק הנוכחי כ-ZIP (דיאלוג שמירה), עם השמות מ«שמות וקבוצות» (`roster`, JSON). */
  exportGame(/** @type {string} */ name, /** @type {string | null | undefined} */ roster) {
    return ipcRenderer.invoke('game:export', name, roster ?? null);
  },
  /** יציאה מהמשחק (סגירת ה-EXE) — אחרי אישור המשתמש. */
  quit() {
    void ipcRenderer.invoke('app:quit');
  },
  /** חילוץ מדיית ה-ZIP לדיסק (מצב זרימה) — מחזיר { cacheKey } או null. */
  mediaExtract(/** @type {Uint8Array} */ bytes) {
    return ipcRenderer.invoke('media:extract', bytes);
  },
  /** ניקוי מדיה זמנית מהדיסק (לא נוגע בגיבויים/בתוצאות). ריק = כל המטמון. */
  mediaClear(/** @type {string=} */ cacheKey) {
    return ipcRenderer.invoke('media:clear', cacheKey);
  },
  /**
   * טעינת המשחק השמור ('last') או המוטבע ('sealed') ישירות מהדיסק ב-main:
   * מחזיר { cacheKey, dataPath, dataJson, names, name, config?, signature } — בלי בייטי ZIP.
   */
  loadSavedGame(/** @type {'last'|'sealed'} */ source) {
    return ipcRenderer.invoke('game:loadSaved', source);
  },
  /**
   * בדיקת החתימה של משחק שנטען כאן (קובץ ZIP מהדיסק): הטקסט של data.json →
   * { state, demoOnly, why, config? }, או null.
   */
  checkGameSignature(/** @type {string} */ dataJson) {
    return ipcRenderer.invoke('game:checkSignature', dataJson);
  },
  /** פתיחת חלון "מסך המנחה" הנפרד. */
  openHostWindow() {
    void ipcRenderer.invoke('host:open');
  },
  /** שליחת הודעת שליטה לחלונות האחרים (ממסר דרך main). */
  controlPost(/** @type {unknown} */ msg) {
    ipcRenderer.send('control:post', msg);
  },
  /** מנוי להודעות שליטה מחלונות אחרים. מחזיר פונקציית ביטול-מנוי. */
  onControl(/** @type {(msg: unknown) => void} */ cb) {
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ msg) => cb(msg);
    ipcRenderer.on('control:msg', listener);
    return () => ipcRenderer.removeListener('control:msg', listener);
  },
  /** שמירת קובץ מדיה (עריכה חיה) לדיסק; מחזיר trivia-media:// או null. */
  mediaAddFile(/** @type {string} */ name, /** @type {Uint8Array} */ bytes) {
    return ipcRenderer.invoke('media:addFile', name, bytes);
  },
  /** מעבר לתצוגת מסכים מורחבת (Windows). */
  extendDisplay() {
    void ipcRenderer.invoke('display:extend');
  },
  /** מצב חלון המשחק: { fullscreen, minimizable }. */
  windowState() {
    return ipcRenderer.invoke('win:state');
  },
  /** כניסה/יציאה ממסך מלא של *חלון Electron* (לא Fullscreen API של הדפדפן). */
  setWindowFullscreen(/** @type {boolean} */ on) {
    return ipcRenderer.invoke('win:setFullscreen', on);
  },
  /** מזעור חלון המשחק (יוצא ממסך מלא קודם, כדי שיהיה ניתן לגרירה). */
  minimizeWindow() {
    return ipcRenderer.invoke('win:minimize');
  },
  /** מנוי לשינויי מצב החלון (גם F11 ומנהל החלונות). מחזיר ביטול-מנוי. */
  onWindowState(/** @type {(s: unknown) => void} */ cb) {
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ s) => cb(s);
    ipcRenderer.on('win:state', listener);
    return () => ipcRenderer.removeListener('win:state', listener);
  },
  /** מספר הגרסה של התוכנה הרצה. */
  appVersion() {
    return ipcRenderer.invoke('app:version');
  },
  /** מצב החתימה: { capable, tool } — ראו seal:mode ב-main. */
  sealMode() {
    return ipcRenderer.invoke('seal:mode');
  },
  /** חתימת ZIP ל-EXE חדש; מחזיר { ok, path } או { ok:false, error|canceled }. */
  sealGame(
    /** @type {Uint8Array} */ zipBytes,
    /** @type {unknown} */ config,
    /** @type {string} */ suggested,
    /** @type {unknown} */ opts,
  ) {
    return ipcRenderer.invoke('seal:create', zipBytes, config, suggested, opts);
  },
  /** שמירת משחק ערוך לתוך חבילת ה-ZIP שעל הדיסק. */
  saveEditedGame(/** @type {string} */ dataJson) {
    return ipcRenderer.invoke('game:saveEdited', dataJson);
  },
  /** בניית משחק חדש מאפס — נשמר בספרייה ונבחר כמשחק הנוכחי. */
  createGame(/** @type {string} */ name, /** @type {string} */ dataJson) {
    return ipcRenderer.invoke('game:create', name, dataJson);
  },
  /** הורדת משחק מהשרת לפי קוד; נשמר כ"משחק אחרון" ונטען משם. */
  downloadGameByCode(/** @type {string} */ code) {
    return ipcRenderer.invoke('game:downloadByCode', code);
  },
  /** מנוי להתקדמות ההורדה מהשרת. מחזיר פונקציית ביטול-מנוי. */
  onDownloadProgress(/** @type {(p: unknown) => void} */ cb) {
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ p) => cb(p);
    ipcRenderer.on('game:downloadProgress', listener);
    return () => ipcRenderer.removeListener('game:downloadProgress', listener);
  },
  /** מנוי למצב העדכון האוטומטי. מחזיר פונקציית ביטול-מנוי. */
  onUpdateStatus(/** @type {(s: unknown) => void} */ cb) {
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ s) => cb(s);
    ipcRenderer.on('app:update', listener);
    // שידור חוזר: החלון עלול להיפתח אחרי שהאירוע כבר נשלח.
    void ipcRenderer.invoke('app:updateState').then((s) => {
      if (s !== null && s !== undefined) cb(s);
    });
    return () => ipcRenderer.removeListener('app:update', listener);
  },
  /** דיווח שהמחשב חזר לרשת — הזדמנות לבדוק עדכון. */
  reportOnline() {
    void ipcRenderer.invoke('app:online');
  },
  /** מנוי להתקדמות החתימה (הורדת הבסיס/כתיבה). מחזיר פונקציית ביטול-מנוי. */
  onSealProgress(/** @type {(p: unknown) => void} */ cb) {
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ p) => cb(p);
    ipcRenderer.on('seal:progress', listener);
    return () => ipcRenderer.removeListener('seal:progress', listener);
  },
  /**
   * מנוי למצב המחשב מול מערכת יצירת המשחקים: המזהה והשם, האישורים, והמשחקים
   * שנשלחו אליו. המצב הנוכחי משודר מיד גם למנוי חדש; `seq` מבטיח שתשובה
   * ישנה לא תדרוס שידור חדש יותר.
   */
  onDeviceState(/** @type {(s: unknown) => void} */ cb) {
    let lastSeq = -1;
    const deliver = (/** @type {unknown} */ s) => {
      const seq = Number(/** @type {{ seq?: unknown } | null} */ (s)?.seq) || 0;
      if (s === null || s === undefined || seq < lastSeq) return;
      lastSeq = seq;
      cb(s);
    };
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ s) => deliver(s);
    ipcRenderer.on('device:state', listener);
    void ipcRenderer.invoke('device:info').then(deliver);
    return () => ipcRenderer.removeListener('device:state', listener);
  },
  /** בדיקה עכשיו מול המערכת; מחזיר את המצב שאחריה. */
  deviceSync() {
    return ipcRenderer.invoke('device:sync');
  },
  /** שם שהמפעיל הקליד למחשב ('' = בלי שם). נשלח למערכת בבדיקה הבאה. */
  deviceRename(/** @type {string} */ name) {
    return ipcRenderer.invoke('device:rename', name);
  },
  /** הורדת משחק שנשלח למחשב — בלי להחליף את המשחק הנוכחי. */
  deviceDownload(/** @type {unknown} */ request) {
    return ipcRenderer.invoke('device:download', request);
  },
  /** הפסקת ההורדה של משחק שנשלח למחשב (מה שירד נשמר להמשך). */
  deviceCancel() {
    void ipcRenderer.invoke('device:cancel');
  },
  /** מנוי להתקדמות ההורדה של משחק שנשלח למחשב. מחזיר פונקציית ביטול-מנוי. */
  onDeviceDownloadProgress(/** @type {(p: unknown) => void} */ cb) {
    const listener = (/** @type {unknown} */ _e, /** @type {unknown} */ p) => cb(p);
    ipcRenderer.on('device:downloadProgress', listener);
    return () => ipcRenderer.removeListener('device:downloadProgress', listener);
  },
});
