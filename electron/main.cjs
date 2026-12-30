// @ts-check
/**
 * תהליך ה-main של Electron — עוטף את מנוע הטריוויה כאפליקציית שולחן עבודה
 * אופליין לגמרי. טוען את הבנייה הסטטית (dist) מהדיסק דרך file://, בלי שרת
 * ובלי אינטרנט. חלון קיוסק במסך מלא לאירועים חיים.
 *
 * שליטה: F11 מסך מלא/יציאה · Ctrl+Shift+I כלי פיתוח · Ctrl+Q יציאה.
 */

const edition = require('./edition.cjs');
const { app, BrowserWindow, dialog, globalShortcut, ipcMain, shell, protocol, net } = require('electron');
const { nextZoomFactor, zoomActionFor } = require('./zoom.cjs');
const { MEDIA_SCHEME_PRIVILEGES, withCors } = require('./mediaScheme.cjs');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { spawn, spawnSync } = require('node:child_process');
const JSZip = require('jszip');
const { createClickerServer, DEFAULT_PORT } = require('./clickerServer.cjs');
const { readSealedFromFile, sealToFile } = require('./sealPayload.cjs');
const { canAutoUpdate } = require('./updateGate.cjs');
const { isDevRun, remoteOverride, testSigningKeys } = require('./runMode.cjs');
const { findGameEntryName, mapStrings, ROSTER_ENTRY } = require('./gameZip.cjs');
const { copyZipWithFile } = require('./zipAppend.cjs');
const { sameFile, replaceSelf, cleanupOldSelf } = require('./selfUpdate.cjs');
const { remoteErrorMessage } = require('./remoteErrors.cjs');
const { hasZipEndRecord, tailLength } = require('./zipIntegrity.cjs');
const { downloadGameDirect } = require('./remoteGame.cjs');
const { downloadToFile, downloadRange } = require('./netDownload.cjs');
const { downloadUpdate, parseBlockMap, oldBlockMapUrl, installerCandidates, pickOldInstaller } = require('./updateDownload.cjs');
const {
  writeEncryptedMedia,
  readEncryptedMediaRange,
  encryptedMediaSize,
  isEncryptedMedia,
} = require('./contentCrypto.cjs');

/**
 * הרצת פיתוח (`electron .` מתיקיית הקוד), ולא app.isPackaged לבדו: עותק של
 * התוכנה בשם electron.exe הוא "לא ארוז" בעיני Electron (runMode.cjs).
 */
const DEV_RUN = isDevRun({ isPackaged: app.isPackaged, defaultApp: process.defaultApp });

/**
 * רשת ביטחון להגירה: אם תיקיית היעד עדיין לא קיימת אבל קיימת תיקייה מהשמות
 * הישנים/החלופיים — משתמשים בה. מריצים *לפני* הנעילה שלמטה, כך שמשתמש שהתקין
 * גרסה שבה נגזר שם אחר לא "מאבד" את המשחק האחרון, המרשמים והגיבויים.
 */
function migrateLegacyUserData(appData, target) {
  try {
    const targetPath = path.join(appData, target);
    if (fs.existsSync(targetPath)) return; // כבר יש נתונים במקום הנכון
    for (const legacy of ['Trivia Engine', 'חוויה בקליק']) {
      const legacyPath = path.join(appData, legacy);
      if (fs.existsSync(legacyPath)) {
        fs.renameSync(legacyPath, targetPath);
        console.log('[userData] הועברה תיקיית נתונים ישנה:', legacy, '→', target);
        return;
      }
    }
  } catch (err) {
    // כישלון הגירה אינו מפיל את התוכנה — פשוט מתחילים מתיקייה חדשה.
    console.warn('[userData] הגירת תיקיית נתונים נכשלה:', /** @type {Error} */ (err).message);
  }
}

/**
 * תיקיית הנתונים ננעלת לשם הקבוע 'trivia-engine'.
 *
 * שם התוכנה שמוצג למשתמש הוא "חוויה בקליק", ו-Electron גוזר את נתיב ה-userData
 * משם האפליקציה — כלומר שינוי שם היה מעביר את התיקייה, ועם ההתקנה החדשה היו
 * "נעלמים" המשחק האחרון, המרשמים, הגיבויים והתוצאות של המשתמש. הנעילה
 * המפורשת מנתקת את הקשר בין השם המוצג לבין מיקום הנתונים, לתמיד.
 */
// המהדורה החינמית שומרת בתיקייה משלה, כדי שתותקן ליד המהדורה המלאה בלי
// לחלוק איתה משחקים, קוד גישה או מספר מחשב, ושתי התוכנות יוכלו לרוץ יחד.
if (edition.IS_FREE) {
  app.setPath('userData', path.join(app.getPath('appData'), 'trivia-engine-free'));
} else {
  migrateLegacyUserData(app.getPath('appData'), 'trivia-engine');
  app.setPath('userData', path.join(app.getPath('appData'), 'trivia-engine'));
}

// סכימת מדיה מהדיסק (trivia-media://) — חייבת להירשם כ"מיוחסת" לפני app.ready
// כדי ש-<video>/<img> יוכלו לטעון ממנה, ותמיכת fetch/זרימה (Range) תעבוד.
// ההרשאות (כולל CORS לקטעי הקריינות) — ראו mediaScheme.cjs.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'trivia-media',
    privileges: MEDIA_SCHEME_PRIVILEGES,
  },
]);

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {BrowserWindow | null} חלון "מסך המנחה" הנפרד (שליטה ויזואלית). */
let hostWindow = null;
/** מזהה מטמון המדיה של המשחק הנוכחי — יעד לקבצי מדיה שנוספים בעריכה חיה. */
let currentMediaCacheKey = '';

// מופע יחיד: התוכנה מחזיקה שרת TCP (פורט 8090), תהליך ריסיבר וקובצי גיבוי
// משותפים — שני מופעים במקביל היו מפצלים את זרם הקליקרים ביניהם בשקט. לחיצה
// כפולה על ה-EXE (נפוץ כשהחילוץ איטי) רק מקפיצה את החלון של המופע הקיים.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow !== null && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}
/** @type {import('node:net').Server | null} */
let clickerServer = null;
/** @type {import('node:child_process').ChildProcess | null} */
let receiverProc = null;
/** @type {{ bytes: Uint8Array, config: object } | null} משחק "סגור" מוטבע ב-EXE. */
let sealedGame = null;

/**
 * נתיב קובץ ה-EXE *הנייד* של התוכנה עצמה — הקובץ הבודד שאפשר להעתיק, לחתום
 * ולשלוח הלאה. בגרסה הניידת האפליקציה רצה מתיקייה זמנית, ולכן process.execPath
 * מצביע על עותק פנימי שאינו עומד בפני עצמו; הנתיב האמיתי נמצא במשתנה הסביבה
 * שהמעטפת הניידת מגדירה. null = לא רצים מגרסה ניידת (פיתוח או התקנה NSIS).
 * @returns {string | null}
 */
function portableExePath() {
  const p = process.env.PORTABLE_EXECUTABLE_FILE;
  return typeof p === 'string' && p !== '' ? p : null;
}

/** @type {Map<string, boolean>} האם יש משחק מוטבע בקובץ — לפי נתיב, ראו fileIsSealed. */
const sealedFiles = new Map();

/**
 * האם בסוף הקובץ יש משחק מוטבע. נקרא מהדיסק פעם אחת לכל קובץ: בכל קריאה
 * readSealedFromFile קוראת (ומפענחת) את *כל* המטען, וב-EXE עם משחק של מאות MB
 * הבדיקה הזו רצה בעלייה כ-7 פעמים, סינכרונית ב-main — שניות של קריאה, וזיכרון
 * כפול, בכל פתיחה. loadSealedGame ממלא את התשובה כבר בקריאה שלו.
 * @param {string} file
 */
function fileIsSealed(file) {
  let sealed = sealedFiles.get(file);
  if (sealed === undefined) {
    sealed = readSealedFromFile(file) !== null;
    sealedFiles.set(file, sealed);
  }
  return sealed;
}

/**
 * האם אפשר לחתום מהתוכנה הזו: קובץ נייד ארוז, שאינו חתום בעצמו. (התקנת NSIS
 * אינה קובץ בודד ולכן אינה יכולה לשמש בסיס; EXE חתום כבר טוען משחק משלו.)
 */
function sealCapable() {
  // המהדורה החינמית אינה חותמת משחקים (גם אין בה קובץ נייד).
  if (edition.IS_FREE) return false;
  const selfPath = portableExePath();
  if (!app.isPackaged || selfPath === null) return false;
  return !fileIsSealed(selfPath);
}

/**
 * האם הקובץ שרץ הוא **כלי החתימה** (‏SealEXE.exe) ולא נגן המשחקים.
 *
 * למה לפי שם הקובץ: כלי החתימה והנגן הנייד הם אותו בינארי בדיוק (הכלי חותם על
 * עצמו), ולכן אין בהם שום הבדל פנימי להיתלות בו — רק השם שבו הורידו אותו.
 *
 * למה זה חשוב: תיקיית ה-userData משותפת לכל העותקים (אותו appId), וביניהם גם
 * "המשחק האחרון" שנשמר. בלי ההבחנה הזו, הרצת כלי החתימה הייתה טוענת אוטומטית
 * משחק ישן שנשמר במחשב ומציגה אותו במקום את הכלי.
 */
function isSealerBuild() {
  const selfPath = portableExePath();
  if (selfPath === null || !sealCapable()) return false;
  return /seal/i.test(path.basename(selfPath));
}

// ---------------------------------------------------------------------------
// עדכון אוטומטי (גרסת ההתקנה בלבד)
// ---------------------------------------------------------------------------

/** מצב העדכון האחרון שנשלח ל-renderer — לשידור חוזר לחלון שנפתח מאוחר. */
let lastUpdateState = null;
/** מתי נבדק עדכון לאחרונה — מונע הצפה כשהרשת מתחברת ומתנתקת שוב ושוב. */
let lastUpdateCheck = 0;
const UPDATE_CHECK_GAP_MS = 10 * 60 * 1000;
/** @type {import('electron-updater').AppUpdater | null} */
let updater = null;

/** האם מותר לעדכן את התוכנה הזו אוטומטית — הכלל עצמו ב-updateGate.cjs. */
function updateAllowed() {
  return canAutoUpdate({
    packaged: app.isPackaged,
    sealed: sealedGame !== null,
    portable: portableExePath() !== null,
  });
}

/** משדר מצב עדכון ל-renderer ושומר אותו לשידור חוזר. */
function pushUpdateState(state) {
  lastUpdateState = state;
  sendToRenderer('app:update', state);
}

/**
 * מפעיל את בדיקת העדכונים: פעם אחת זמן קצר אחרי הפתיחה (לא מיד — שלא תתחרה
 * בטעינת המשחק), כל שש שעות, ובכל פעם שהמחשב חוזר לרשת (ה-renderer מדווח).
 *
 * ההתקנה עצמה קורית *בסגירת התוכנה* (autoInstallOnAppQuit) ולא באמצע — אירוע
 * חי לעולם לא ייקטע בהתקנה או בהפעלה מחדש.
 */
function startAutoUpdate() {
  if (!updateAllowed()) {
    // לא כישלון — פשוט אין עדכון אוטומטי לקובץ הזה. חשוב לומר את זה למשתמש,
    // אחרת אין לו שום דרך לדעת אם התוכנה מתעדכנת או לא. שני סייגים:
    //   • כלי החתימה כן מתעדכן (selfUpdateSealer) — הודעת "נייד לא מתעדכן"
    //     שם הייתה שקרית.
    //   • לא דורסים מצב שכבר שודר (למשל 'sealer' מהעדכון העצמי שרץ קודם).
    if (isSealerBuild() || lastUpdateState !== null) return;
    pushUpdateState({
      state: 'unsupported',
      version: app.getVersion(),
      reason: sealedGame !== null ? 'sealed' : portableExePath() !== null ? 'portable' : 'dev',
    });
    return;
  }
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (err) {
    console.warn('[update] מודול העדכון אינו זמין:', /** @type {Error} */ (err).message);
    return;
  }
  if (updater === null) return;
  // ההורדה עצמה בידינו — הפרשית וניתנת להמשך (updateDownload.cjs). electron-updater
  // רק בודק, מאמת את הקובץ המוכן ומתקין בסגירה.
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => {
    pushUpdateState({ state: 'checking', version: app.getVersion() });
  });
  updater.on('update-not-available', () => {
    pushUpdateState({ state: 'current', version: app.getVersion() });
  });
  updater.on('update-available', (info) => {
    console.log('[update] נמצאה גרסה חדשה:', info.version);
    pushUpdateState({ state: 'downloading', version: String(info.version), percent: 0 });
    void downloadUpdateResumable(info);
  });
  updater.on('download-progress', (p) => {
    // transferred/total — כדי שאפשר יהיה *לראות* שהעדכון ההפרשי עובד: סך
    // ההורדה הוא כמה MB במקום המתקין המלא.
    pushUpdateState({
      state: 'downloading',
      percent: Math.round(p.percent),
      transferred: Math.round(p.transferred),
      total: Math.round(p.total),
    });
  });
  updater.on('update-downloaded', (info) => {
    console.log('[update] הגרסה החדשה מוכנה ותותקן בסגירה:', info.version);
    pushUpdateState({ state: 'ready', version: String(info.version) });
  });
  updater.on('error', (err) => {
    // אין רשת / המהדורה לא זמינה — לא שגיאה שדורשת פעולה, אבל כן מדווחת:
    // "לא הצלחנו לבדוק" זו תשובה שימושית יותר מחיווי ריק.
    console.warn('[update] בדיקת עדכון נכשלה:', err.message);
    pushUpdateState({ state: 'offline', version: app.getVersion() });
  });
  checkForUpdate();
  setInterval(checkForUpdate, 6 * 60 * 60 * 1000);
}

/** ניסיון חוזר אחרי הורדת עדכון שנקטעה (בנוסף לבדיקה כשהרשת חוזרת). */
const UPDATE_RETRY_MS = 2 * 60 * 1000;
let updateDownloadRunning = false;
/** @type {NodeJS.Timeout | null} */
let updateRetryTimer = null;
/**
 * ההתקדמות האחרונה שדווחה — מוצגת גם כשההורדה נעצרה.
 * @type {{ transferred: number, total: number, differential?: boolean, fullReason?: string | null }}
 */
let lastUpdateProgress = { transferred: 0, total: 0 };
const UPDATE_LOG_MAX = 256 * 1024;

/** «ייצוא המשחק לקובץ»: רשימת שמות גדולה מזה לא נכנסת לקובץ (אלפי שמות הם בערך 1MB). */
const ROSTER_EXPORT_MAX = 8 * 1024 * 1024;

/**
 * יומן העדכונים במחשב (userData/update.log): מה הותקן, מה הורד, ולמה הורדה מלאה.
 * electron-updater ו-console.log אינם נכתבים לשום קובץ בתוכנה המותקנת, ולכן בלי
 * היומן הזה אין דרך לדעת בדיעבד מה קרה במחשב של לקוח. נחתך כשהוא גדל.
 * @param {string} msg
 */
function updateLog(msg) {
  console.log(msg);
  try {
    const file = path.join(app.getPath('userData'), 'update.log');
    if (fileSizeOrZero(file) > UPDATE_LOG_MAX) {
      const tail = fs.readFileSync(file, 'utf8').slice(-UPDATE_LOG_MAX / 2);
      fs.writeFileSync(file, tail.slice(tail.indexOf('\n') + 1));
    }
    fs.appendFileSync(file, `${new Date().toISOString()} ${msg}\n`);
  } catch {
    /* היומן אינו חיוני */
  }
}

/** תיקיית משתמש (הורדות), או null כשאין. @param {'downloads'} name */
function userFolder(name) {
  try {
    return app.getPath(name);
  } catch {
    return null;
  }
}

/** GET קטן (מפת בלוקים): Buffer, או null על 404/כשל — המשמעות היא "בלי הפרש". */
function fetchSmall(url) {
  return new Promise((resolve) => {
    let req;
    try {
      req = net.request({ method: 'GET', url });
    } catch {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => {
      try {
        req.abort();
      } catch {
        /* נסגר */
      }
      resolve(null);
    }, REMOTE_IDLE_MS);
    req.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    req.on('response', (res) => {
      /** @type {Buffer[]} */
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
      res.on('end', () => {
        clearTimeout(timer);
        resolve(res.statusCode === 200 ? Buffer.concat(chunks) : null);
      });
    });
    req.end();
  });
}

/** @param {string} file */
function readFileOrNull(file) {
  try {
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}

/** @param {string} file */
function fileSizeOrZero(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function scheduleUpdateRetry() {
  if (updateRetryTimer !== null) return;
  updateRetryTimer = setTimeout(() => {
    updateRetryTimer = null;
    lastUpdateCheck = 0; // עוקפים את המרווח המינימלי — זה המשך, לא בדיקה חדשה
    checkForUpdate();
  }, UPDATE_RETRY_MS);
}

/**
 * הורדת העדכון בידינו (updateDownload.cjs): רק הבלוקים שהשתנו מול המתקין
 * הקודם, ועם המשך מאותה נקודה אחרי ניתוק. בסיום electron-updater מוצא את הקובץ
 * המוכן ב-pending, מדלג על ההורדה שלו ומכריז update-downloaded כרגיל.
 * כשההורדה שלנו אינה אפשרית (פיד בלי גודל, שגיאה שאינה רשת) — ההורדה הרגילה.
 * @param {import('electron-updater').UpdateInfo} info
 */
async function downloadUpdateResumable(info) {
  if (updater === null || updateDownloadRunning) return;
  updateDownloadRunning = true;
  if (updateRetryTimer !== null) {
    clearTimeout(updateRetryTimer);
    updateRetryTimer = null;
  }
  const version = String(info.version);
  const u = updater;
  try {
    const files = Array.isArray(info.files) ? info.files : [];
    const fileInfo = files.find((f) => String(f.url).toLowerCase().endsWith('.exe')) ?? files[0] ?? null;
    const fileName = path.basename(String(fileInfo?.url ?? info.path ?? ''));
    const newUrl = `${UPDATE_BASE_URL}/${fileName}`;
    // המטמון של electron-updater: pending/ לקובץ המוכן, ו-installer.exe — המתקין של הגרסה המותקנת
    // (NSIS מעתיק את עצמו לשם בכל התקנה, גם בהתקנה נקייה).
    const helper = await /** @type {any} */ (u).getOrCreateDownloadHelper();
    const pendingDir = String(helper.cacheDirForPendingUpdate);
    const cacheDir = String(helper.cacheDir);
    const installed = app.getVersion();
    updateLog(`[update] ${installed} → ${version}: ${fileName}`);
    // המפה של הגרסה המותקנת מהשרת קודמת; current.blockmap שבמטמון רק כגיבוי (גרסה ישנה
    // מ-12 בניות), כי הוא מתאר את מה ש*הורד* אחרון ולא בהכרח את מה שהותקן: electron-updater
    // מעתיק אותו בסיום הורדה, והסרת התוכנה אינה מוחקת את המטמון. כך התקנה נקייה של 189
    // מעל מטמון שהשאירה 151 הורידה את 190 במלואו (5.10.2026).
    const serverOldMap = parseBlockMap(await fetchSmall(oldBlockMapUrl(newUrl, version, installed)));
    const cachedOldMap = parseBlockMap(readFileOrNull(path.join(cacheDir, 'current.blockmap')));
    // המתקין להשוואה: installer.exe שבמטמון (NSIS מעתיק את עצמו לשם בכל התקנה), ואם
    // ההעתקה הזאת לא קרתה — עותק אחר שבמחשב (installerCandidates). בלי אף אחד, כל עדכון
    // יורד במלואו (110MB), וכך קרה במחשב של לקוח ב-7.10.2026.
    const installers = installerCandidates({
      cacheDir,
      pendingDir,
      installerName: fileName.split(version).join(installed),
      targetName: fileName,
      // לא שולחן העבודה: הוא מסונכרן לרוב ל-OneDrive, וקריאה מקובץ שנשאר רק בענן
      // מורידה אותו כולו — בדיוק מה שמנסים לחסוך.
      folders: [userFolder('downloads')].filter((d) => d !== null),
    });
    const picked = pickOldInstaller({ installers, maps: [serverOldMap, cachedOldMap], sizeOf: fileSizeOrZero });
    updateLog(
      `[update] מפות: שרת ${serverOldMap === null ? 'אין' : 'יש'}, מטמון ${cachedOldMap === null ? 'אין' : 'יש'}; מתקינים: ${
        picked.sizes.map((x) => `${x.file}=${x.size}`).join(', ') || '—'
      }`,
    );
    if (picked.oldFile !== null) updateLog(`[update] משווה מול ${picked.oldFile}`);
    const newBlockMap = parseBlockMap(await fetchSmall(`${newUrl}.blockmap`));
    if (newBlockMap === null) updateLog('[update] אין מפת בלוקים לגרסה החדשה');
    const res = await downloadUpdate({
      pendingDir,
      fileName,
      sha512: String(fileInfo?.sha512 ?? info.sha512 ?? ''),
      size: Number(fileInfo?.size) || 0,
      newUrl,
      oldFile: picked.oldFile,
      oldBlockMap: picked.oldBlockMap,
      newBlockMap,
      reason: picked.reason,
      fetchRange: (url, start, end, sink) => downloadRange(net, url, start, end, sink),
      onProgress: (p) => {
        lastUpdateProgress = { transferred: p.transferred, total: p.total, differential: p.differential, fullReason: p.reason };
        pushUpdateState({ state: 'downloading', version, percent: p.percent, ...lastUpdateProgress });
      },
      log: updateLog,
    });
    if (res.ok) {
      await u.downloadUpdate(); // מוצא את הקובץ המוכן — בלי הורדה
      return;
    }
    updateLog(`[update] ההורדה נעצרה: ${res.error}`);
    if (res.retryable) {
      pushUpdateState({ state: 'paused', version, ...lastUpdateProgress });
      scheduleUpdateRetry();
      return;
    }
    updateLog('[update] עוברים להורדה של electron-updater');
    await u.downloadUpdate(); // ההורדה הרגילה של electron-updater
  } catch (err) {
    updateLog(`[update] הורדת העדכון נכשלה: ${/** @type {Error} */ (err).message}`);
    pushUpdateState({ state: 'paused', version, ...lastUpdateProgress });
    scheduleUpdateRetry();
  } finally {
    updateDownloadRunning = false;
  }
}

/** בדיקת עדכון בפועל, עם מרווח מינימלי בין בדיקות. */
function checkForUpdate() {
  if (updater === null) return;
  const now = Date.now();
  if (now - lastUpdateCheck < UPDATE_CHECK_GAP_MS) return;
  lastUpdateCheck = now;
  updater.checkForUpdates().catch(() => {
    /* השגיאה כבר נרשמה במאזין error */
  });
}

/**
 * עדכון עצמי של כלי "חתום EXE".
 *
 * הכלי הוא הקובץ הנייד, ו-electron-updater אינו תומך ביעד portable — אבל אין
 * בכך צורך: הכלי ממילא מוריד את הבינארי העדכני כדי לחתום עליו, וזה *בדיוק*
 * הקובץ שהוא צריך בשביל עצמו. אז אם מה שהורדנו שונה ממה שרץ — מחליפים.
 *
 * ההחלפה נכנסת לתוקף בפתיחה הבאה (התהליך הרץ ממשיך עם התמונה הישנה), בדיוק
 * כמו עדכון גרסת ההתקנה. הלוגיקה הרגישה (שלא להישאר בלי כלי) ב-selfUpdate.cjs.
 */
async function selfUpdateSealer() {
  const selfPath = portableExePath();
  if (!app.isPackaged || selfPath === null || !isSealerBuild()) return;
  if (cleanupOldSelf(selfPath)) console.log('[seal-update] נוקתה שארית מעדכון קודם');
  try {
    const latest = await fetchLatestBase((p) => {
      if (p.phase === 'base' && p.total > 0) {
        pushUpdateState({ state: 'downloading', percent: Math.round((p.received / p.total) * 100) });
      }
    });
    if (latest === null) {
      // אין רשת — ממשיכים לעבוד עם מה שיש, אבל אומרים זאת: בלי הדיווח הזה
      // שורת הגרסה הייתה נשארת על "בודק עדכון…" לנצח.
      pushUpdateState({ state: 'offline', version: app.getVersion() });
      return;
    }
    if (sameFile(latest, selfPath)) {
      pushUpdateState({ state: 'current', version: app.getVersion() }); // הגרסה האחרונה
      return;
    }
    if (replaceSelf(selfPath, latest)) {
      console.log('[seal-update] הכלי עודכן; ייכנס לתוקף בפתיחה הבאה');
      pushUpdateState({ state: 'sealer' });
    } else {
      // תיקייה לא-כתיבה (Program Files / כונן לקריאה בלבד) — לא נכשלים בשקט.
      console.warn('[seal-update] לא ניתן לכתוב לתיקיית הכלי — נדרשת הורדה ידנית');
      pushUpdateState({ state: 'manual' });
    }
  } catch (err) {
    console.warn('[seal-update] עדכון הכלי נכשל:', /** @type {Error} */ (err).message);
    pushUpdateState({ state: 'offline', version: app.getVersion() });
  }
}

// ---------------------------------------------------------------------------
// שמירת עריכה מקומית לתוך קובץ המשחק
// ---------------------------------------------------------------------------

/**
 * שומר משחק ערוך בחזרה לתוך חבילת ה-ZIP שעל הדיסק, כך שהשינויים שורדים סגירה
 * ופתיחה מחדש.
 *
 * החלק הלא-טריוויאלי הוא **מדיה שנוספה בעריכה**: היא נשמרת במטמון המדיה
 * (מוצפנת) ומקבלת כתובת ‎trivia-media://<cacheKey>/… — כתובת שתקפה *לסשן הזה
 * בלבד*. אם היינו כותבים אותה לקובץ המשחק, הפתיחה הבאה הייתה מציגה מדיה חסרה.
 * לכן כל קובץ כזה מפוענח, נכנס לארכיון תחת media-edits/, והכתובת בקובץ המשחק
 * מוחלפת בנתיב יחסי — בדיוק כמו כל נכס אחר בחבילה.
 *
 * @param {string} dataJson קובץ המשחק הערוך (JSON)
 * @returns {Promise<{ ok: boolean, error?: string, addedMedia?: number }>}
 */
async function saveEditedGame(dataJson) {
  const zipPath = currentGameZipPath();
  if (!fs.existsSync(zipPath)) return { ok: false, error: 'לא נמצאה חבילת משחק לשמירה' };
  let parsed;
  try {
    parsed = JSON.parse(String(dataJson));
  } catch (err) {
    return { ok: false, error: `קובץ המשחק אינו JSON תקין: ${/** @type {Error} */ (err).message}` };
  }

  const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
  const entryName = findGameEntryName(Object.keys(zip.files));
  if (entryName === null) return { ok: false, error: 'לא נמצא קובץ משחק בתוך החבילה' };

  // מדיה שנוספה בעריכה → לתוך הארכיון, והכתובת → נתיב יחסי.
  const dir = entryName.includes('/') ? `${entryName.slice(0, entryName.lastIndexOf('/'))}/` : '';
  let added = 0;
  const baked = mapStrings(parsed, (s) => {
    if (!s.startsWith('trivia-media://')) return s;
    try {
      const rest = s.slice('trivia-media://'.length);
      const slash = rest.indexOf('/');
      if (slash <= 0) return s;
      const cacheKey = decodeURIComponent(rest.slice(0, slash));
      const rel = safeRelPath(rest.slice(slash + 1).split('/').map(decodeURIComponent).join('/'));
      if (rel === null) return s;
      const src = path.join(mediaCacheDir(cacheKey), rel);
      if (!fs.existsSync(src)) return s;
      const bytes = isEncryptedMedia(src)
        ? readEncryptedMediaRange(src, cacheKey, 0, encryptedMediaSize(src) - 1)
        : fs.readFileSync(src);
      const target = `media-edits/${rel.split('/').pop()}`;
      zip.file(`${dir}${target}`, bytes);
      added += 1;
      return target;
    } catch (err) {
      console.warn('[edit] הטמעת מדיה נכשלה:', /** @type {Error} */ (err).message);
      return s;
    }
  });

  // קובץ שנערך כאן כבר אינו מה שהמערכת חתמה עליו: בלי החתימה הוא נקרא "בלי
  // חתימה" ולא "שונה" (gameSignature.cjs). העורך ממילא אינו מעביר אותה.
  if (baked !== null && typeof baked === 'object') delete /** @type {Record<string, unknown>} */ (baked).signature;
  zip.file(entryName, JSON.stringify(baked));
  // כתיבה זמנית ואז החלפה — קריסה באמצע לא משאירה חבילה חתוכה.
  const tmp = `${zipPath}.saving`;
  const out = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(tmp, out);
  fs.rmSync(zipPath, { force: true });
  fs.renameSync(tmp, zipPath);
  console.log('[edit] המשחק נשמר:', entryName, `${added} קובצי מדיה הוטמעו`);
  return { ok: true, addedMedia: added };
}

// ---------------------------------------------------------------------------
// טעינת משחק מהשרת לפי קוד (חלופה לטעינת ZIP מהדיסק)
// ---------------------------------------------------------------------------

/**
 * ‏Edge Functions של מערכת יצירת המשחקים. מפתח ה-anon ציבורי מעצם הגדרתו. שרת
 * אחר דרך משתני סביבה — רק בהרצת פיתוח (runMode.cjs).
 */
const REMOTE_OVERRIDE = remoteOverride(DEV_RUN, process.env);
const REMOTE_BASE_URL = REMOTE_OVERRIDE.url || 'https://oousxptmdrrkybadikec.supabase.co/functions/v1';
const REMOTE_ANON_KEY =
  REMOTE_OVERRIDE.key ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9vdXN4cHRtZHJya3liYWRpa2VjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcyMDc3NzcsImV4cCI6MjA5Mjc4Mzc3N30.9Qb5TZeI-yn3ueuTXh6-XDoFA31FV7EvKGYMu_1QY8c';
/** פסק-זמן על *שקט* בקו (לא על הגודל) — משחק עם וידאו יכול לקחת דקות. */
const REMOTE_IDLE_MS = 45 * 1000;
const REMOTE_CEILING_MS = 20 * 60 * 1000;

/**
 * הרשימה של משחק לפי קוד — ה-JSON של המשחק וכתובות המדיה (get-offline-manifest).
 * זורק {status} על תשובה שאינה 200, ו-Error על כשל רשת.
 * @param {string} code
 * @returns {Promise<{ gameJson: Record<string, unknown>, mediaFiles: unknown[] }>}
 */
function fetchGameManifest(code) {
  return new Promise((resolve, reject) => {
    const url = `${REMOTE_BASE_URL}/get-offline-manifest?code=${encodeURIComponent(code)}`;
    const req = net.request({ method: 'GET', url });
    req.setHeader('apikey', REMOTE_ANON_KEY);
    req.setHeader('Authorization', `Bearer ${REMOTE_ANON_KEY}`);
    const timer = setTimeout(() => {
      try {
        req.abort();
      } catch {
        /* נסגר */
      }
      reject(new Error('השרת לא ענה בזמן'));
    }, REMOTE_IDLE_MS);
    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.on('response', (res) => {
      /** @type {Buffer[]} */
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      res.on('end', () => {
        clearTimeout(timer);
        if (res.statusCode !== 200) {
          reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.end();
  });
}

/**
 * הורדת משחק לפי קוד הקליקרים אל הספרייה בדיסק.
 *
 * המסלול הראשי: ישיר — הרשימה מהשרת, הקבצים מהאחסון במקביל, עם המשך אחרי
 * ניתוק, ואריזה במחשב (remoteGame.cjs). אם השרת לא נותן רשימה (שרת ישן,
 * תקלה) — נופלים לחבילה המוכנה מ-download-by-code, כמו פעם. קוד שאינו קיים
 * (404) הוא תשובה סופית בשני המסלולים ולא סיבה לנסות את השני.
 *
 * הבייטים לא עוברים דרך ה-renderer: חבילה עם וידאו שוקלת מאות MB, והמסלול
 * הקיים (game:loadSaved) ממילא יודע לחלץ אותה מהדיסק ולהחזיר רק את data.json.
 *
 * @param {string} code קוד המשחק (clickers_game_code)
 * @param {(p: object) => void} onProgress
 * @returns {Promise<{ ok: boolean, error?: string, bytes?: number }>}
 */
async function downloadGameByCode(code, onProgress) {
  const clean = String(code ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(clean)) return { ok: false, error: 'קוד משחק לא תקין' };
  if (isSealerBuild()) return { ok: false, error: 'לא זמין בכלי החתימה' };
  try {
    return await downloadGameDirect(clean, {
      userData: userData(),
      fetchManifest: fetchGameManifest,
      downloadFile: (url, dest, opts) => downloadToFile(net, url, dest, opts),
      onProgress,
      log: (msg) => console.log(msg),
      // הקוד כבר במחשב (הוקלד שוב כדי לקבל את הגרסה האחרונה): קבצים שלא
      // השתנו מועתקים מהחבילה הקיימת במקום לרדת שוב.
      seedFrom: fs.existsSync(libraryZipPath(clean)) ? libraryZipPath(clean) : null,
    });
  } catch (err) {
    const status = /** @type {{ status?: number }} */ (err).status;
    if (status !== undefined && status < 500 && status !== 429) {
      console.warn('[remote] הרשימה נדחתה:', clean, 'HTTP', status);
      return { ok: false, error: remoteErrorMessage(status) };
    }
    console.warn('[remote] אין רשימה מהשרת — נופלים לחבילה המוכנה:', /** @type {Error} */ (err).message);
    return downloadGameZipByCode(clean, onProgress);
  }
}

/**
 * המסלול הישן: חבילת ZIP מוכנה מ-download-by-code, בחיבור אחד, ישר לספרייה.
 * נשאר כגיבוי למקרה שהרשימה אינה זמינה.
 *
 * @param {string} code קוד המשחק (clickers_game_code)
 * @param {(p: object) => void} onProgress
 * @returns {Promise<{ ok: boolean, error?: string, bytes?: number }>}
 */
function downloadGameZipByCode(code, onProgress) {
  return new Promise((resolve) => {
    const clean = String(code ?? '').trim();
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(clean)) {
      resolve({ ok: false, error: 'קוד משחק לא תקין' });
      return;
    }
    const url = `${REMOTE_BASE_URL}/download-by-code?code=${encodeURIComponent(clean)}`;
    // מורידים ישירות לתוך הספרייה — כך משחק שכבר הורד נשאר זמין גם אחרי
    // שבוחרים משחק אחר, ואין צורך להוריד אותו שוב.
    const partPath = `${libraryZipPath(clean)}.part`;
    let settled = false;
    /** @type {NodeJS.Timeout | null} */
    let idleTimer = null;
    /** @type {import('node:fs').WriteStream | null} */
    let out = null;
    /** @type {import('electron').ClientRequest | null} */
    let req = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (idleTimer !== null) clearTimeout(idleTimer);
      clearTimeout(ceiling);
      try {
        req?.abort();
      } catch {
        /* כבר נסגר */
      }
      if (out !== null) {
        out.destroy();
        out = null;
        try {
          fs.rmSync(partPath, { force: true });
        } catch {
          /* אין חלקי */
        }
      }
      resolve(result);
    };
    const ceiling = setTimeout(
      () => finish({ ok: false, error: 'ההורדה ארכה יותר מדי — נסו שוב' }),
      REMOTE_CEILING_MS,
    );
    const touch = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(
        () => finish({ ok: false, error: 'ההורדה נתקעה — בדקו את החיבור לאינטרנט' }),
        REMOTE_IDLE_MS,
      );
    };

    onProgress({ phase: 'connect' });
    try {
      req = net.request({ method: 'GET', url });
    } catch (err) {
      finish({ ok: false, error: /** @type {Error} */ (err).message });
      return;
    }
    req.setHeader('apikey', REMOTE_ANON_KEY);
    req.setHeader('Authorization', `Bearer ${REMOTE_ANON_KEY}`);
    req.on('error', (err) => finish({ ok: false, error: `החיבור לשרת נכשל: ${err.message}` }));
    req.on('response', (res) => {
      const status = res.statusCode;
      if (status !== 200) {
        res.resume?.();
        // ההודעה אומרת מה קרה ומה לעשות — ראו remoteErrors.cjs. במיוחד 546,
        // שאינו שגיאה בקוד שהוקלד אלא כשל אריזה בשרת בגלל מדיה כבדה.
        console.warn('[remote] הורדה לפי קוד נכשלה:', clean, 'HTTP', status);
        finish({ ok: false, error: remoteErrorMessage(status) });
        return;
      }
      const lenHeader = res.headers['content-length'];
      const total = Number(Array.isArray(lenHeader) ? lenHeader[0] : lenHeader) || 0;
      let received = 0;
      try {
        out = fs.createWriteStream(partPath);
      } catch (err) {
        finish({ ok: false, error: /** @type {Error} */ (err).message });
        return;
      }
      out.on('error', (err) => finish({ ok: false, error: `כתיבה לדיסק נכשלה: ${err.message}` }));
      touch();
      res.on('data', (chunk) => {
        received += chunk.length;
        out?.write(chunk);
        touch();
        onProgress({ phase: 'download', received, total });
      });
      res.on('error', (err) => finish({ ok: false, error: err.message }));
      res.on('end', () => {
        if (settled || out === null) return;
        const stream = out;
        out = null; // מכאן ה-part הופך לקובץ המשחק — אין למחוק אותו ב-finish
        stream.end(() => {
          try {
            if (received === 0) {
              fs.rmSync(partPath, { force: true });
              finish({ ok: false, error: 'התקבלה חבילה ריקה מהשרת' });
              return;
            }
            // השרת אורז בסטרימינג ולכן אין Content-Length — אין גודל צפוי
            // להשוות אליו. בלי הבדיקה הזו, חיבור שנפל ב-90% היה כותב חבילה
            // חתוכה *במקום* המשחק הקודם שעבד, והתקלה הייתה מתגלה רק באירוע.
            const tail = Buffer.alloc(tailLength(received));
            const fd = fs.openSync(partPath, 'r');
            try {
              fs.readSync(fd, tail, 0, tail.length, received - tail.length);
            } finally {
              fs.closeSync(fd);
            }
            if (!hasZipEndRecord(tail, received)) {
              fs.rmSync(partPath, { force: true });
              console.warn('[remote] חבילה חתוכה — אין EOCD:', clean, received, 'בתים');
              finish({
                ok: false,
                error: 'ההורדה נקטעה באמצע — המשחק הקודם נשמר. בדקו את החיבור ונסו שוב',
              });
              return;
            }
            fs.rmSync(libraryZipPath(clean), { force: true });
            fs.renameSync(partPath, libraryZipPath(clean));
            libraryStore(clean, `משחק ${clean}`);
            console.log('[remote] משחק הורד לפי קוד:', clean, `${(received / 1048576).toFixed(1)}MB`);
            finish({ ok: true, bytes: received });
          } catch (err) {
            finish({ ok: false, error: /** @type {Error} */ (err).message });
          }
        });
      });
    });
    req.end();
  });
}

/**
 * ה-EXE הבסיסי העדכני — המהדורה היציבה שנבנית מכל קומיט ב-main, ומוגשת
 * משרת המשחק (ראו desktopHost.cjs). גם ההורדה הזו אינה פונה ל-GitHub.
 */
const { DESKTOP_BASE_URL, UPDATE_BASE_URL } = require('./desktopHost.cjs');
const SEAL_BASE_URL = `${DESKTOP_BASE_URL}/TriviaEngine-Portable.exe`;
/** תקרת זמן להורדת הבסיס, ופסק-זמן על *שקט* בקו (לא על הגודל). */
const BASE_DOWNLOAD_CEILING_MS = 10 * 60 * 1000;
const BASE_DOWNLOAD_IDLE_MS = 45 * 1000;

/** תיקיית מטמון ה-EXE הבסיסי (בתוך userData — לא נוגעת בגיבויים/בתוצאות). */
function sealBaseDir() {
  const dir = path.join(app.getPath('userData'), 'seal-base');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * מוריד את ה-EXE הבסיסי מהמהדורה היציבה, כדי שכל משחק שנחתם ייצא עם **הגרסה
 * האחרונה** של המנוע — גם אם הכלי שבידי המשתמש ישן. הקובץ נשמר במטמון יחד עם
 * ה-ETag שלו, כך שחתימה חוזרת שולחת בקשה מותנית ומקבלת 304 במקום ~90MB.
 *
 * מחזיר נתיב לקובץ בסיס מקומי, או null אם אין רשת ואין מטמון — ואז החותם
 * נופל חזרה על ה-EXE שרץ.
 *
 * @param {(p: object) => void} onProgress
 * @returns {Promise<string | null>}
 */
let baseFetchInFlight = null;
/** ה-onProgress של הקורא האחרון — הוא זה שמסכו מוצג בפועל. */
let baseProgressCb = null;

/**
 * עטיפה עם הגנת "בקשה אחת בכל רגע": העדכון העצמי של הכלי והחתימה עצמה מושכים
 * את אותו קובץ לאותו נתיב. שתי הורדות במקביל היו כותבות זו על זו ומייצרות בסיס
 * פגום. הקורא השני מקבל את אותה הבטחה, וההתקדמות מוצגת לו.
 * @param {(p: object) => void} onProgress
 * @returns {Promise<string | null>}
 */
function fetchLatestBase(onProgress) {
  baseProgressCb = onProgress;
  if (baseFetchInFlight !== null) return baseFetchInFlight;
  baseFetchInFlight = runBaseFetch((p) => baseProgressCb?.(p)).finally(() => {
    baseFetchInFlight = null;
    baseProgressCb = null;
  });
  return baseFetchInFlight;
}

function runBaseFetch(onProgress) {
  return new Promise((resolve) => {
    let dir;
    try {
      dir = sealBaseDir();
    } catch {
      resolve(null);
      return;
    }
    const exePath = path.join(dir, 'base.exe');
    const partPath = path.join(dir, 'base.part');
    const metaPath = path.join(dir, 'base.json');
    const cached = fs.existsSync(exePath) ? exePath : null;
    let etag = '';
    try {
      etag = String(JSON.parse(fs.readFileSync(metaPath, 'utf8')).etag || '');
    } catch {
      /* אין מטא — נוריד מלא */
    }

    let settled = false;
    /** @type {NodeJS.Timeout | null} */
    let idleTimer = null;
    /** @type {import('electron').ClientRequest | null} */
    let req = null;
    /** @type {import('node:fs').WriteStream | null} */
    let out = null;
    const finish = (/** @type {string | null} */ value) => {
      if (settled) return;
      settled = true;
      if (idleTimer !== null) clearTimeout(idleTimer);
      clearTimeout(ceiling);
      try {
        req?.abort();
      } catch {
        /* כבר נסגר */
      }
      if (out !== null) {
        out.destroy();
        try {
          fs.rmSync(partPath, { force: true });
        } catch {
          /* אין חלקי */
        }
      }
      resolve(value);
    };
    const ceiling = setTimeout(() => finish(cached), BASE_DOWNLOAD_CEILING_MS);
    const touch = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => finish(cached), BASE_DOWNLOAD_IDLE_MS);
    };

    onProgress({ phase: 'base', received: 0, total: 0 });
    try {
      req = net.request({ method: 'GET', url: SEAL_BASE_URL });
    } catch {
      finish(cached);
      return;
    }
    if (etag !== '' && cached !== null) req.setHeader('If-None-Match', etag);
    req.on('error', () => finish(cached));
    req.on('response', (res) => {
      const status = res.statusCode;
      if (status === 304 && cached !== null) {
        console.log('[seal] בסיס עדכני כבר במטמון (304)');
        finish(cached);
        return;
      }
      if (status !== 200) {
        console.warn('[seal] הורדת הבסיס החזירה', status);
        res.resume?.();
        finish(cached);
        return;
      }
      const lenHeader = res.headers['content-length'];
      const total = Number(Array.isArray(lenHeader) ? lenHeader[0] : lenHeader) || 0;
      const newEtag = String(
        (Array.isArray(res.headers.etag) ? res.headers.etag[0] : res.headers.etag) || '',
      );
      let received = 0;
      out = fs.createWriteStream(partPath);
      out.on('error', () => finish(cached));
      touch();
      res.on('data', (chunk) => {
        received += chunk.length;
        out?.write(chunk);
        touch();
        onProgress({ phase: 'base', received, total });
      });
      res.on('error', () => finish(cached));
      res.on('end', () => {
        if (settled || out === null) return;
        const stream = out;
        out = null; // מכאן אין למחוק את ה-part — הוא הופך לקובץ הבסיס
        stream.end(() => {
          try {
            fs.rmSync(exePath, { force: true });
            fs.renameSync(partPath, exePath);
            fs.writeFileSync(metaPath, JSON.stringify({ etag: newEtag, size: received }), 'utf8');
            console.log('[seal] הורד בסיס עדכני:', `${(received / 1048576).toFixed(1)}MB`);
            finish(exePath);
          } catch (err) {
            console.warn('[seal] שמירת הבסיס נכשלה:', /** @type {Error} */ (err).message);
            finish(cached);
          }
        });
      });
    });
    req.end();
  });
}

/**
 * טוען משחק מוטבע (אם ה-EXE נחתם ב-seal-game): קורא את הקובץ הנייד המקורי
 * (‏PORTABLE_EXECUTABLE_FILE) ומחלץ ZIP + הגדרות. null אם ה-EXE גנרי.
 */
function loadSealedGame() {
  const file = portableExePath() || process.execPath;
  try {
    const res = readSealedFromFile(file);
    sealedFiles.set(file, res !== null); // sealCapable לא יקרא את הקובץ שוב
    if (res !== null) {
      sealedGame = { bytes: res.gameZip, config: res.config };
      console.log('[seal] נמצא משחק מוטבע ב-EXE:', res.config && res.config.name ? res.config.name : '(ללא שם)');
    }
  } catch (err) {
    console.error('[seal] קריאת המשחק המוטבע נכשלה:', /** @type {Error} */ (err).message);
  }
}

/** שולח הודעה ל-renderer אם החלון קיים וטעון. */
function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

/**
 * מריץ את שרת קליקרי RF317 (פורט 8090) ומעביר כל אירוע ל-renderer:
 *   'rf317:event'  — לחיצת כפתור / בית סטטוס.
 *   'rf317:client' — התחברות/ניתוק של תוכנת הריסיבר (RF317SocketForm) לסוקט.
 */
function startClickerServer() {
  const port = Number(process.env.RF317_PORT) || DEFAULT_PORT;
  clickerServer = createClickerServer({
    port,
    onEvent: (ev) => sendToRenderer('rf317:event', ev),
    onClientChange: (connected, who) => sendToRenderer('rf317:client', { connected, who }),
    // בתים שנדחו = הזרם מתוכנת הקליטה לא היה מיושר. נרשם כדי שהתופעה תהיה
    // נראית (ותיאום עם הבהוב סטטוס הדונגל יצביע על המקור), ולא תיעלם בשקט.
    onDropped: (dropped, total) =>
      console.warn(`[RF317] ${dropped} בתים לא מיושרים נדחו (סה"כ ${total}) — הזרם התיישר מחדש`),
    onListening: (p) => {
      console.log(`[RF317] מאזין לקליקרים על 127.0.0.1:${p}`);
      sendToRenderer('rf317:server', (lastServerState = { listening: true, port: p }));
    },
    // פורט תפוס = תוכנת הקליטה לא תוכל להתחבר לעולם. עד היום זה נרשם ללוג
    // בלבד והמנחה לא ראה דבר.
    onPortBusy: (p) => {
      console.error(`[RF317] הפורט ${p} תפוס בידי תהליך אחר — מנסה שוב`);
      sendToRenderer('rf317:server', (lastServerState = { listening: false, port: p, busy: true }));
    },
    onError: (err) => console.error('[RF317] שגיאת שרת קליקרים:', err.message),
  });
}

/** שם קובץ ההרצה של תוכנת הקליטה — לזיהוי/סגירה/הבאה-לחזית לפי שם התהליך. */
const RECEIVER_EXE = 'RF317SocketForm.exe';
/** האם כבר הפעלנו את תוכנת הקליטה בהרצה הנוכחית (מונע הפעלה כפולה). */
let receiverStarted = false;
/**
 * מצב שרת הקליקרים האחרון — משודר מחדש לחלון שנפתח אחרי האירוע (המעבר ממסך
 * ההגדרות למשחק מרכיב את המאזינים מחדש, ובלי השידור החוזר הם היו מתחילים
 * מאפס ומפספסים "הפורט תפוס" שכבר קרה).
 * @type {{ listening: boolean, port: number, busy?: boolean } | null}
 */
let lastServerState = null;

/** תהליך ה"שומר" שממזער את חלון הקליטה אחרי ההפעלה (ראו hideReceiverWindow). */
/** @type {import('node:child_process').ChildProcess | null} */
let receiverHideProc = null;
/** נודניק חד-פעמי להחזרת המיקוד למשחק אחרי ההפעלה. @type {NodeJS.Timeout | null} */
let receiverFocusTimer = null;
/** מפוגג את "המשחק מעל הכול" בתום חלון ההפעלה. @type {NodeJS.Timeout | null} */
let onTopTimer = null;

/** מחזיר את המיקוד לחלון המשחק — המקלדת (רווח/2) עובדת רק כשהוא בחזית. */
function focusGameWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
}

/** מבטל את "המשחק מעל הכול" ומחזיר את המצב הרגיל. */
function releaseGameOnTop() {
  if (onTopTimer !== null) {
    clearTimeout(onTopTimer);
    onTopTimer = null;
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false);
}

/**
 * מחזיק את חלון המשחק מעל שאר החלונות למשך זמן קצוב. זהו הגיבוי למזעור: אם
 * PowerShell חסום במדיניות ארגונית או שהמזעור אֵחר, חלון הקליטה עדיין נשאר
 * *מתחת* למשחק ולא מכסה אותו באמצע אירוע חי.
 * @param {number} ms
 */
function keepGameOnTop(ms) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (onTopTimer !== null) clearTimeout(onTopTimer);
  mainWindow.setAlwaysOnTop(true);
  onTopTimer = setTimeout(releaseGameOnTop, ms);
}

/** עוצר את השומר ואת הנודניק — כשהמשתמש ביקש במפורש לראות את חלון הקליטה. */
function cancelReceiverHide() {
  if (receiverFocusTimer !== null) {
    clearTimeout(receiverFocusTimer);
    receiverFocusTimer = null;
  }
  releaseGameOnTop();
  if (receiverHideProc !== null) {
    try {
      receiverHideProc.kill();
    } catch {
      /* כבר הסתיים */
    }
    receiverHideProc = null;
  }
}

/**
 * ממזער את חלון תוכנת הקליטה מיד כשהוא נפתח, כדי שלא יקפוץ מעל המשחק באמצע
 * אירוע חי — ומחזיר את המיקוד לחלון המשחק (בלי מיקוד, מקשי הרווח/2 לא עובדים).
 *
 * למה "שומר" ולא מזעור חד-פעמי: החלון נוצר כמה מאות מילישניות אחרי ה-spawn,
 * והתוכנה מציגה אותו שוב אחרי האתחול הפנימי שלה. לכן ממתינים לו (עד 20 שניות)
 * וממשיכים למזער עוד ~4 שניות אחרי שנמצא. לחיצה על "חלון קליטת שלטים" עוצרת
 * את השומר (cancelReceiverHide), כדי שלא ילחם בבקשה מפורשת של המשתמש.
 */
function hideReceiverWindow() {
  if (process.platform !== 'win32') return;
  cancelReceiverHide();
  // גיבוי בלתי-תלוי ב-PowerShell: כל עוד השומר פועל, המשחק נשאר מעל.
  keepGameOnTop(8000);
  const script = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class WinH {',
    '  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);',
    '}',
    '"@',
    '$deadline = (Get-Date).AddSeconds(20)',
    '$first = $null',
    'while ((Get-Date) -lt $deadline) {',
    '  foreach ($p in @(Get-Process RF317SocketForm -ErrorAction SilentlyContinue)) {',
    '    $p.Refresh()',
    '    if ($p.MainWindowHandle -ne 0) {',
    '      [WinH]::ShowWindowAsync($p.MainWindowHandle, 6) | Out-Null', // 6 = SW_MINIMIZE
    '      if ($null -eq $first) { $first = Get-Date }',
    '    }',
    '  }',
    '  if ($null -ne $first -and ((Get-Date) - $first).TotalSeconds -ge 4) { break }',
    '  Start-Sleep -Milliseconds 250',
    '}',
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: 'ignore',
    });
    receiverHideProc = ps;
    ps.on('error', (err) => {
      console.error('[RF317] מזעור חלון הקליטה נכשל:', err.message);
      if (receiverHideProc === ps) receiverHideProc = null;
    });
    ps.on('exit', () => {
      if (receiverHideProc !== ps) return; // בוטל בבקשת "הצג" — לא נוגעים במיקוד
      receiverHideProc = null;
      focusGameWindow();
    });
  } catch (err) {
    console.error('[RF317] מזעור חלון הקליטה נכשל:', /** @type {Error} */ (err).message);
    receiverHideProc = null;
  }
  // נודניק מוקדם: המזעור מעביר את ההפעלה לחלון הבא בתור, אך אם התוכנה עדיין
  // באתחול — מחזירים את המיקוד למשחק גם לפני שהשומר סיים.
  receiverFocusTimer = setTimeout(() => {
    receiverFocusTimer = null;
    focusGameWindow();
  }, 1500);
}

/** נתיב תיקיית תוכנת הקליטה — בחבילה resources/receiver, בפיתוח electron/receiver. */
function receiverDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'receiver')
    : path.join(__dirname, 'receiver');
}

/**
 * הפעלת תוכנת הקליטה RF317SocketForm המצורפת. זו תוכנת Windows (.NET) שמתחברת
 * כלקוח לשרת המקומי (פורט 8090) ומזרימה את לחיצות השלטים. מופעלת **ישירות**
 * (‏spawn של ה-exe עצמו) עם תיקיית עבודה נכונה — כך שתמצא את ה-DLL ותתחבר.
 * (הפעלה דרך cmd/‏start /min נכשלה כשנתיב המשתמש כלל תווים לא-לטיניים.)
 * no-op מחוץ ל-Windows, ואם כבר רצה — לא מפעילים שוב.
 */
function launchReceiver() {
  if (process.platform !== 'win32') return; // התוכנה היא Windows בלבד
  // מחשב שבחר ב«הרכיב החדש במשחק» (מסך «בדיקת ריסיברים»): בלי RF317SocketForm.
  const rfCfg = readRfGameConfig();
  // אחרי שהרכיב החדש לא הצליח (rfGameFallen) — הרכיב הישן עד סוף ההפעלה.
  if (rfCfg.enabled && !rfGameFallen) {
    startRfGame(rfCfg);
    return;
  }
  if (receiverStarted && receiverProc !== null && receiverProc.exitCode === null) return; // כבר רצה
  const base = receiverDir();
  const exe = path.join(base, RECEIVER_EXE);
  // ניקוי עותק יתום מריצה קודמת שקרסה (המשחק נסגר בלי will-quit): בלי זה היו
  // נוצרים שני ריסיברים במקביל — שני לקוחות על הסוקט ואירועים כפולים. ההרג
  // סינכרוני-קצר כדי שלא ירוץ במקביל ל-spawn ויהרוג את העותק החדש.
  try {
    spawnSync('taskkill', ['/IM', RECEIVER_EXE, '/F', '/T'], { windowsHide: true, stdio: 'ignore', timeout: 3000 });
  } catch {
    /* אין עותק קודם — זה המצב הרגיל */
  }
  try {
    receiverProc = spawn(exe, [], { cwd: base, stdio: 'ignore', windowsHide: false });
    receiverProc.on('error', (err) => {
      console.error('[RF317] הפעלת תוכנת הקליטה נכשלה:', err.message);
      receiverStarted = false;
      receiverProc = null;
    });
    receiverProc.on('exit', () => {
      receiverStarted = false;
      receiverProc = null;
    });
    receiverStarted = true;
    console.log('[RF317] תוכנת הקליטה הופעלה:', exe);
    hideReceiverWindow(); // שלא תקפוץ מעל המשחק — ממוזערת מיד, המיקוד חוזר למשחק
  } catch (err) {
    console.error('[RF317] הפעלת תוכנת הקליטה נכשלה:', /** @type {Error} */ (err).message);
    receiverStarted = false;
    receiverProc = null;
  }
}

/**
 * מקפיץ את חלון תוכנת הקליטה לחזית (משחזר ממוזער) — כדי להגדיר טווח שלטים
 * (Min/Max Remote ID) וללחוץ Connect. משתמש ב-user32 דרך PowerShell מקודד
 * (‏EncodedCommand — UTF-16LE base64) כדי להימנע מבעיות מרכאות/ציטוט.
 */
function showReceiver() {
  if (process.platform !== 'win32') return;
  if (rfGame?.isActive() === true) return; // הרכיב החדש רץ בלי חלון
  cancelReceiverHide(); // בקשה מפורשת גוברת על השומר שממזער אחרי ההפעלה
  const script = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class WinR {',
    '  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
    '}',
    '"@',
    "Get-Process RF317SocketForm -ErrorAction SilentlyContinue | ForEach-Object {",
    '  if ($_.MainWindowHandle -ne 0) {',
    '    [WinR]::ShowWindowAsync($_.MainWindowHandle, 9) | Out-Null;', // 9 = SW_RESTORE
    '    [WinR]::SetForegroundWindow($_.MainWindowHandle) | Out-Null;',
    '  }',
    '}',
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: 'ignore',
    });
    // בלי מאזין, שגיאת spawn אסינכרונית (ENOENT) הייתה מפילה את תהליך ה-main.
    ps.on('error', (err) => console.error('[RF317] הצגת חלון הקליטה נכשלה:', err.message));
  } catch (err) {
    console.error('[RF317] הצגת חלון הקליטה נכשלה:', /** @type {Error} */ (err).message);
  }
}

/** סוגר את תוכנת הקליטה אם היא רצה (ביציאה מהמשחק) — לפי שם התהליך. */
function stopReceiver() {
  stopRfGame();
  receiverStarted = false;
  receiverProc = null;
  cancelReceiverHide(); // אין את מי למזער, ואין להחזיר מיקוד אחרי סגירה
  if (process.platform !== 'win32') return;
  try {
    const tk = spawn('taskkill', ['/IM', RECEIVER_EXE, '/F', '/T'], { windowsHide: true, stdio: 'ignore' });
    tk.on('error', () => {
      /* taskkill לא זמין — אין מה לעשות */
    });
  } catch {
    /* התהליך כבר נסגר */
  }
}

// ---------------------------------------------------------------------------
// מסך «בדיקת ריסיברים» — רכיב הקליטה החדש (electron/rfReceiver.cjs). רץ מוסתר
// רק כשהמסך פתוח. בזמן הזה RF317SocketForm נעצרת (שני רכיבים על אותו ריסיבר
// גונבים זה מזה דיווחים), וחוזרת כשהמסך נסגר אם רצה לפניו.
// ---------------------------------------------------------------------------
const rfReceiver = require('./rfReceiver.cjs');
/** @type {ReturnType<typeof rfReceiver.createRfReceiverHost> | null} */
let rfLab = null;
/** RF317SocketForm רצה כשהמסך נפתח — מפעילים אותה שוב בסגירה. */
let rfLabResumeReceiver = false;

/** האם RF317SocketForm רצה במחשב, גם אם לא אנחנו הפעלנו אותה. */
function isReceiverProcessRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const out = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${RECEIVER_EXE}`, '/NH'], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 3000,
    });
    return typeof out.stdout === 'string' && out.stdout.toLowerCase().includes(RECEIVER_EXE.toLowerCase());
  } catch {
    return false;
  }
}

/** @returns {Promise<{ ok: boolean, version: string | null, paused: boolean, error?: string }>} */
async function startRfLab() {
  if (process.platform !== 'win32') return { ok: false, version: null, paused: false, error: 'windows only' };
  if (isSealerBuild()) return { ok: false, version: null, paused: false, error: 'not available' };
  if (rfLab === null) {
    rfLab = rfReceiver.createRfReceiverHost({
      exePath: path.join(receiverDir(), rfReceiver.HELPER_EXE),
      cwd: receiverDir(),
      killOrphans: rfReceiver.killOrphanHelpers,
      onEvent: (ev) => sendToRenderer('rflab:event', ev),
      onState: (state) => sendToRenderer('rflab:state', state),
    });
  }
  let paused = false;
  if (!rfLab.isRunning()) {
    // גם עותק שלא אנחנו הפעלנו (נשאר מריצה קודמת או הופעל ביד) מחזיק את הריסיבר.
    const running = receiverStarted || rfGame?.isActive() === true || isReceiverProcessRunning();
    rfLabResumeReceiver = running;
    if (running) {
      stopReceiver();
      paused = true;
      // taskkill אסינכרוני — נותנים לו רגע לשחרר את הריסיבר לפני הפתיחה.
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  const ok = await rfLab.start();
  return { ok, version: rfLab.version(), paused: paused || rfLabResumeReceiver };
}

function stopRfLab() {
  if (rfLab === null) return;
  const wasRunning = rfLab.isRunning();
  rfLab.stop();
  if (wasRunning && rfLabResumeReceiver) {
    rfLabResumeReceiver = false;
    // אחרי שהרכיב שחרר את הריסיבר.
    setTimeout(() => launchReceiver(), 1500);
  }
}

// ---------------------------------------------------------------------------
// «הרכיב החדש במשחק» (electron/rfGameBridge.cjs): הבחירה נשמרת רק במחשב הזה,
// ב-userData/rf-game.json, ונקבעת במסך «בדיקת ריסיברים». כשהיא דולקת,
// launchReceiver מפעיל את הרכיב החדש במקום RF317SocketForm, והמשחק מקבל ממנו
// את אותם אירועי rf317:event / rf317:client.
// ---------------------------------------------------------------------------
const rfGameBridge = require('./rfGameBridge.cjs');
const rfGameFile = () => path.join(app.getPath('userData'), 'rf-game.json');

/**
 * ברירת המחדל (מ-2026-11-29, בקשת נסים): הרכיב החדש בחיבור אוטומטי, בכל מחשב —
 * גם בלי קובץ, וגם בקובץ פגום. רק מי שכיבה את המתג במסך «בדיקת ריסיברים»
 * (`enabled: false` בקובץ) נשאר עם RF317SocketForm. כלי החתימה אינו מריץ משחקים.
 * @returns {import('./rfGameBridge.cjs').RfGameConfig}
 */
function readRfGameConfig() {
  if (isSealerBuild()) return { enabled: false, slots: [] };
  try {
    return rfGameBridge.normalizeConfig(JSON.parse(fs.readFileSync(rfGameFile(), 'utf8')));
  } catch {
    return { ...rfGameBridge.DEFAULT_CONFIG, slots: [] };
  }
}

/** הרכיב החדש לא הצליח בהפעלה הזו (רשת הביטחון של הגשר): RF317SocketForm עד שהתוכנה נסגרת. */
let rfGameFallen = false;

/** @type {ReturnType<typeof rfGameBridge.createRfGameBridge> | null} */
let rfGame = null;
/** @type {import('./rfGameBridge.cjs').RfGameConfig | null} */
let rfGameConfig = null;

/** @param {import('./rfGameBridge.cjs').RfGameConfig} config */
function startRfGame(config) {
  // מסך הבדיקה מחזיק את הריסיברים: הרכיב יעלה כשהמסך ייסגר.
  if (rfLab?.isRunning() === true) {
    rfLabResumeReceiver = true;
    return;
  }
  if (rfGame?.isActive() === true) return;
  // RF317SocketForm שרצה (מריצה קודמת או ביד) מחזיקה את הריסיבר.
  try {
    spawnSync('taskkill', ['/IM', RECEIVER_EXE, '/F', '/T'], { windowsHide: true, stdio: 'ignore', timeout: 3000 });
  } catch {
    /* לא רצה */
  }
  if (rfGame === null) {
    const host = rfReceiver.createRfReceiverHost({
      exePath: path.join(receiverDir(), rfReceiver.HELPER_EXE),
      cwd: receiverDir(),
      killOrphans: rfReceiver.killOrphanHelpers,
      onEvent: (ev) => rfGame?.handleEvent(ev),
      onState: (state) => {
        if (!state.running && state.error && rfGameConfig !== null) rfGame?.helperExited(rfGameConfig);
      },
    });
    rfGame = rfGameBridge.createRfGameBridge({
      host,
      onKey: (ev) => sendToRenderer('rf317:event', ev),
      onStatus: (ev) => sendToRenderer('rf317:event', ev),
      // who תמיד 'rf-receiver', גם בניתוק: המשחק יודע לפיו שההודעות הן של הרכיב החדש.
      onClient: (connected) => sendToRenderer('rf317:client', { connected, who: 'rf-receiver' }),
      log: (msg) => console.log(msg),
      onFallback: (reason) => {
        console.warn(`[rf-game] חוזר ל-RF317SocketForm: ${reason}`);
        rfGameFallen = true;
        launchReceiver();
      },
    });
  }
  rfGameConfig = config;
  console.log('[rf-game] קליטה דרך הרכיב החדש');
  void rfGame.start(config);
}

function stopRfGame() {
  rfGame?.stop();
}

/** @param {unknown} raw */
function saveRfGameConfig(raw) {
  if (isSealerBuild() || process.platform !== 'win32') return { ok: false, error: 'not available' };
  const cfg = rfGameBridge.normalizeConfig(raw);
  try {
    fs.writeFileSync(rfGameFile(), JSON.stringify(cfg, null, 2));
  } catch (err) {
    return { ok: false, error: /** @type {Error} */ (err).message };
  }
  // בחירה מפורשת ברכיב החדש מבטלת את החזרה לרכיב הישן מקודם בהפעלה הזו.
  if (cfg.enabled) rfGameFallen = false;
  // כבוי בזמן שהרכיב החדש מחובר למשחק: חוזרים ל-RF317SocketForm בסגירת המסך.
  if (!cfg.enabled && rfGame?.isActive() === true) {
    stopRfGame();
    rfLabResumeReceiver = true;
  }
  // רסיברים מרובים השתנה בזמן שהרכיב החדש מחובר למשחק (מהמערכת, בלי מסך הבדיקה):
  // מתחברים מחדש עם ההגדרה. כשמסך הבדיקה פתוח הוא מחזיק את הריסיברים, והרכיב יעלה
  // עם ההגדרה החדשה כשייסגר.
  else if (cfg.enabled && rfGame?.isActive() === true && rfGameConfig !== null && rfGameConfig.multi !== cfg.multi) {
    stopRfGame();
    startRfGame(cfg);
  }
  return { ok: true, config: cfg };
}

/**
 * «התחבר לרסיברים מרובים» שהמערכת שינתה למחשב הזה (offline_devices.multi_receivers,
 * דרך בדיקת המחשב): נכתב ל-rf-game.json כמו מתג במסך «בדיקת ריסיברים», והרכיב החדש,
 * אם הוא מחובר עכשיו למשחק, מתחבר מחדש עם ההגדרה. שינוי במחשב אחר כך נשאר עד
 * שהמערכת משנה שוב (deviceIdentity.cjs).
 * @param {boolean} multi
 */
function applyServerMultiReceivers(multi) {
  if (isSealerBuild() || process.platform !== 'win32') return;
  const current = readRfGameConfig();
  if (current.multi === multi) return;
  const res = saveRfGameConfig({ ...current, multi });
  console.log(`[rf-game] רסיברים מרובים ${multi ? 'דולק' : 'כבוי'} (מהמערכת)${res.ok ? '' : ` · השמירה נכשלה: ${res.error ?? ''}`}`);
}

// ---------------------------------------------------------------------------
// זכירת המשחק האחרון: שומרים את בייטי ה-ZIP האחרון שנטען ב-userData, כדי
// שבפתיחה הבאה של ה-EXE המשחק כבר יהיה טעון (בלי לבחור קובץ שוב). שמירת
// הבייטים עצמם (ולא נתיב) — עמיד גם אם קובץ המקור הוזז/נמחק.
// ---------------------------------------------------------------------------
// ספריית המשחקים שהורדו — הלוגיקה ב-gameLibrary.cjs (מקבל תיקיית נתונים,
// ולכן ניתן לבדיקה מול תיקייה זמנית). כאן רק חיבור ל-userData של Electron.
const lib = require('./gameLibrary.cjs');
const gate = require('./gameGate.cjs');
const localGame = require('./localGame.cjs');
const gameSignature = require('./gameSignature.cjs');
/**
 * המפתחות שחתימות קובצי המשחק נבדקות מולם: המוטבעים, ובהרצת פיתוח גם מפתחות
 * בדיקה (runMode.cjs, tools/signature-e2e.mjs).
 */
const SIGNING_KEYS = Object.freeze({ ...gameSignature.PUBLIC_KEYS, ...testSigningKeys(DEV_RUN, process.env) });
const hasSigningKeys = () => Object.keys(SIGNING_KEYS).length > 0;
const userData = () => app.getPath('userData');

const lastGameZipPath = () => lib.lastGameZipPath(userData());
const lastGameMetaPath = () => lib.lastGameMetaPath(userData());
const libraryZipPath = (code) => lib.libraryZipPath(userData(), code);
const currentGameZipPath = () => lib.currentGameZipPath(userData());
const libraryList = () => lib.libraryList(userData());
const librarySelect = (code) => lib.librarySelect(userData(), code);
const libraryStore = (code, name) => lib.libraryStore(userData(), code, name);
const libraryDelete = (code) => lib.libraryDelete(userData(), code);

/**
 * משחק שנפתח מקובץ ZIP: נכנס לספרייה ונבחר כנוכחי (lib.libraryStoreFile), כך
 * שהוא מופיע ב«המשחקים במחשב» ועריכה בו נשמרת שם. רק אם זה נכשל — המקום הישן
 * (last-game.zip), כמו קודם.
 * @returns {string | null} הקוד בספרייה
 */
function rememberLastGame(name, bytes) {
  try {
    const code = lib.libraryStoreFile(userData(), bytes, name);
    if (code !== null) return code;
  } catch (err) {
    console.error('[game] שמירת הקובץ בספרייה נכשלה:', /** @type {Error} */ (err).message);
  }
  try {
    fs.writeFileSync(lastGameZipPath(), Buffer.from(bytes));
    // בלי code: המשחק הנוכחי הוא הקובץ הזה ולא אחד מהספרייה.
    fs.writeFileSync(lastGameMetaPath(), JSON.stringify({ name: String(name ?? ''), savedAt: Date.now() }));
  } catch (err) {
    console.error('[game] שמירת המשחק האחרון נכשלה:', /** @type {Error} */ (err).message);
  }
  return null;
}

/** שליפת המשחק האחרון שנשמר, או null אם אין. מחזיר בייטים + שם. */
function getLastGame() {
  try {
    const zip = currentGameZipPath();
    if (!fs.existsSync(zip)) return null;
    const bytes = fs.readFileSync(zip);
    let name = '';
    try {
      name = String(JSON.parse(fs.readFileSync(lastGameMetaPath(), 'utf8')).name ?? '');
    } catch {
      /* מטא חסר — שם ריק */
    }
    // עותק מלא (לא view) — Buffer קטן עשוי לשבת ב-pool המשותף של Node, ו-view
    // היה משדר ב-structured-clone את כל ה-ArrayBuffer שמתחתיו (כולל בייטים זרים).
    return { name, bytes: new Uint8Array(bytes) };
  } catch (err) {
    console.error('[game] שליפת המשחק האחרון נכשלה:', /** @type {Error} */ (err).message);
    return null;
  }
}

/**
 * ביטול בחירת המשחק הנוכחי ("טען משחק אחר"). המשחקים שהורדו נשארים בספרייה —
 * יציאה לבחירת משחק אחר אינה אמורה למחוק את מה שכבר הורדת.
 */
function forgetLastGame() {
  lib.forgetCurrent(userData());
}

// ---------------------------------------------------------------------------
// גיבוי אופליין לדיסק: מצב המשחק (שחקנים/קבוצות/הצבעות/ניקוד/מיקום) נשמר
// כקובץ JSON לפי מזהה המשחק, ב-userData/backups. כך שום נתון לא הולך לאיבוד
// גם באופליין — בטעינת אותו משחק מציעים "להמשיך מהגיבוי".
// ---------------------------------------------------------------------------
/** תיקיית הגיבויים (נוצרת אם חסרה). */
function backupsDir() {
  const dir = path.join(app.getPath('userData'), 'backups');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* קיימת כבר */
  }
  return dir;
}
/**
 * מזהה בטוח לשם קובץ. הסינון משאיר רק ASCII בטוח — ולכן מזהים בעברית (או
 * ריקים) היו מתמפים לאותו שם קובץ ומתנגשים: גיבוי של משחק אחד היה מוצע
 * למשחק אחר. לכן מוסיפים hash קצר של המזהה הגולמי — ייחודי לכל מזהה.
 */
function safeGameId(id) {
  const raw = String(id ?? '');
  const base = raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'game';
  const hash = crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 10);
  return `${base}-${hash}`;
}
/** נתיב קובץ הגיבוי של משחק מסוים. */
function backupPath(id) {
  return path.join(backupsDir(), `${safeGameId(id)}.json`);
}

// ---------------------------------------------------------------------------
// מטמון מדיה אופליין (זרימה מהדיסק): במקום להחזיק את *כל* מדיית ה-ZIP בזיכרון
// כ-Blob לכל אורך הסשן, מחלצים אותה פעם אחת לתיקייה בדיסק
// (userData/media-cache/<hash>) ומזרימים ממנה דרך פרוטוקול trivia-media://.
// כך רק המדיה המתנגנת כרגע נטענת — הזיכרון נשאר נמוך גם למשחקים כבדי-וידאו.
// שומרים רק את המשחק הנוכחי (prune) כדי שלא ייצבר, וניקוי ידני זמין בנפרד.
// חשוב: התיקייה הזו נפרדת לחלוטין מ-backups/ ומ-reports/ — ניקוי מדיה לעולם
// אינו נוגע בגיבויים או בקבצי התוצאות.
// ---------------------------------------------------------------------------
/** שורש מטמון המדיה (נוצר אם חסר). */
function mediaCacheRoot() {
  const dir = path.join(app.getPath('userData'), 'media-cache');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* קיימת כבר */
  }
  return dir;
}
/** מזהה מטמון בטוח לשם תיקייה (hex בלבד). */
function safeCacheKey(key) {
  return String(key ?? '').replace(/[^a-f0-9]/gi, '').slice(0, 64) || 'x';
}
/** תיקיית המטמון של משחק לפי מזהה. */
function mediaCacheDir(key) {
  return path.join(mediaCacheRoot(), safeCacheKey(key));
}
/**
 * מזהה מטמון יציב לפי תוכן ה-ZIP. דגימה מהירה (אורך + 1MB מכל קצה) כדי שגם
 * קובץ ענק לא ידרוש hash של גיגה-בייטים — מספיק ייחודי כדי להבחין בין משחקים.
 */
function mediaCacheKey(buf) {
  const h = crypto.createHash('sha256').update(String(buf.length));
  const sample = 1 << 20; // 1MB מכל קצה
  if (buf.length <= sample * 2) h.update(buf);
  else {
    h.update(buf.subarray(0, sample));
    h.update(buf.subarray(buf.length - sample));
  }
  return h.digest('hex').slice(0, 24);
}
/** סוג MIME לפי סיומת — נדרש כי המדיה מוגשת מפוענחת מהזיכרון (לא דרך file://). */
function mimeForPath(p) {
  const ext = (p.split('.').pop() || '').toLowerCase();
  const map = {
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4',
    aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/opus',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
    json: 'application/json', txt: 'text/plain',
  };
  return map[ext] || 'application/octet-stream';
}

/** נתיב יחסי בטוח בתוך המטמון — חוסם path traversal / נתיב מוחלט. null = לדלג. */
function safeRelPath(name) {
  const out = [];
  for (const part of String(name).replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return null; // חשוד — לא מחלצים/מגישים
    out.push(part);
  }
  return out.length > 0 ? out.join('/') : null;
}
/** מחיקת כל המטמונים חוץ מזה שרוצים לשמור — מונע הצטברות בדיסק. */
function pruneMediaCache(keepKey) {
  const keep = safeCacheKey(keepKey);
  try {
    for (const name of fs.readdirSync(mediaCacheRoot())) {
      if (name === keep) continue;
      try {
        fs.rmSync(path.join(mediaCacheRoot(), name), { recursive: true, force: true });
      } catch {
        /* התעלמות */
      }
    }
  } catch {
    /* אין תיקייה */
  }
}
/**
 * קריאת קובץ טקסט מהמטמון (data.json). הקבצים שמורים מוצפנים; קובץ ישן/גלוי
 * (ממטמון שנוצר לפני ההצפנה) עדיין נקרא כרגיל.
 */
function readCachedText(dir, rel, key) {
  const full = path.join(dir, rel);
  if (!isEncryptedMedia(full)) return fs.readFileSync(full, 'utf8');
  const size = encryptedMediaSize(full);
  return readEncryptedMediaRange(full, key, 0, size - 1).toString('utf8');
}

/** איתור data.json בתוך רשימת שמות (בכל עומק, ללא תלות ברישיות). */
function findDataPath(names) {
  return (
    names.find((n) => (n.split('/').pop() ?? '').toLowerCase() === 'data.json') ??
    names.find((n) => n.toLowerCase().endsWith('.json')) ??
    null
  );
}

/**
 * חילוץ ה-ZIP לדיסק (פעם אחת לכל משחק — לפי hash התוכן). אם כבר חולץ (יש
 * manifest) — שימוש חוזר בלי חילוץ מחדש ובלי לפתוח את הארכיון כלל.
 *
 * מחזיר את מזהה המטמון יחד עם `data.json` (טקסט זעיר) ורשימת שמות הקבצים —
 * כך שה-renderer יכול לבנות את המשחק בלי לקבל את בייטי ה-ZIP המלאים.
 */
async function extractGameToCache(bytes) {
  const buf = Buffer.from(bytes);
  const key = mediaCacheKey(buf);
  const dir = mediaCacheDir(key);
  const manifestPath = path.join(dir, '.manifest.json');

  // מטמון קיים: קוראים את המניפסט ואת data.json מהדיסק — בלי לפתוח ZIP.
  if (fs.existsSync(manifestPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const names = Array.isArray(m.names) ? m.names : [];
      const dataPath = typeof m.dataPath === 'string' ? m.dataPath : findDataPath(names);
      if (dataPath !== null && fs.existsSync(path.join(dir, dataPath))) {
        pruneMediaCache(key);
        currentMediaCacheKey = key;
        return { cacheKey: key, dataPath, dataJson: readCachedText(dir, dataPath, key), names };
      }
    } catch {
      /* מניפסט פגום/ישן — מחלצים מחדש */
    }
  }

  pruneMediaCache(key); // שומרים רק את המשחק הנוכחי
  fs.mkdirSync(dir, { recursive: true });
  const zip = await JSZip.loadAsync(buf);
  const names = [];
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const rel = safeRelPath(entry.name);
    if (rel === null) continue;
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // המדיה נשמרת **מוצפנת** בדיסק ומפוענחת רק תוך כדי נגינה (בפרוטוקול
    // trivia-media://). כך אין קובץ וידאו/תמונה פתוח בסייר הקבצים בשום רגע.
    writeEncryptedMedia(dest, await entry.async('nodebuffer'), key);
    names.push(rel);
  }
  const dataPath = findDataPath(names);
  fs.writeFileSync(manifestPath, JSON.stringify({ names, dataPath, savedAt: Date.now() }));
  currentMediaCacheKey = key;
  const dataJson = dataPath !== null ? readCachedText(dir, dataPath, key) : '';
  return { cacheKey: key, dataPath, dataJson, names };
}

/** תאימות: חילוץ שמחזיר את מזהה המטמון בלבד (נתיב ה-ZIP-מה-renderer). */
async function extractMediaCache(bytes) {
  return (await extractGameToCache(bytes)).cacheKey;
}

/** תיקיית קבצי התוצאות (אקסל) — נוצרת אם חסרה. */
function reportsDir() {
  const dir = path.join(app.getPath('userData'), 'reports');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* קיימת כבר */
  }
  return dir;
}
/**
 * בגרסה הניידת (וב-EXE חתום): תיקיית «תוצאות» ליד קובץ ה-EXE, כדי שהתוצאות
 * יישארו על הדיסק-און-קי ולא רק במחשב שהתוכנה רצה עליו. null כשאין גרסה
 * ניידת, או כשאי אפשר לכתוב שם (כונן לקריאה בלבד, תיקייה מוגנת) — ואז
 * התוצאות נשמרות רק בתיקייה הרגילה, כמו תמיד.
 * @returns {string | null}
 */
function portableReportsDir() {
  const exe = portableExePath();
  if (exe === null) return null;
  const dir = path.join(path.dirname(exe), 'תוצאות');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return dir;
  } catch {
    return null;
  }
}

/** שם קובץ בטוח לתוצאות. */
function safeReportName(name) {
  const base = String(name ?? '').replace(/[\\/:*?"<>|]/g, ' ').trim() || 'results';
  return base.toLowerCase().endsWith('.xlsx') ? base : `${base}.xlsx`;
}

/** @type {BrowserWindow | null} חלון "התוכנה נטענת" עד שהחלון הראשי מוכן. */
let splashWindow = null;

/**
 * פותח חלון פתיחה קטן מיד עם עליית Electron. בלעדיו יש כמה שניות ללא שום סימן
 * חיים אחרי הלחיצה — והמשתמש לוחץ שוב. (מנעול המופע היחיד מונע תוכנה כפולה,
 * אבל בזמן הזה עדיין לא רץ תהליך שיכול להקפיץ חלון קיים.)
 */
function createSplash() {
  try {
    splashWindow = new BrowserWindow({
      width: 460,
      height: 300,
      frame: false,
      resizable: false,
      center: true,
      alwaysOnTop: true,
      skipTaskbar: false,
      backgroundColor: '#0b0e1a',
      title: 'מנוע הטריוויה — נטען',
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    void splashWindow.loadFile(path.join(__dirname, 'splash.html'));
    splashWindow.on('closed', () => {
      splashWindow = null;
    });
  } catch (err) {
    console.warn('[splash] פתיחת חלון הטעינה נכשלה:', /** @type {Error} */ (err).message);
    splashWindow = null;
  }
}

/** סוגר את חלון הטעינה (אם עדיין פתוח). */
function closeSplash() {
  if (splashWindow !== null && !splashWindow.isDestroyed()) splashWindow.destroy();
  splashWindow = null;
}

/** מצב החלון כפי שה-UI צריך אותו. null לחלון שכבר נסגר. */
function windowStateOf(win) {
  if (win === null || win.isDestroyed()) return null;
  return { fullscreen: win.isFullScreen(), minimizable: win.isMinimizable() };
}

/**
 * מדווח ל-renderer על כל שינוי במצב מסך-מלא, כולל שינויים שלא הגיעו מה-UI
 * (F11, מנהל החלונות של Windows) — כדי שהכפתור בפינה יראה תמיד את האמת.
 */
function reportWindowState(win) {
  const send = () => {
    if (!win.isDestroyed()) win.webContents.send('win:state', windowStateOf(win));
  };
  win.on('enter-full-screen', send);
  win.on('leave-full-screen', send);
  win.on('restore', send);
}

function createWindow() {
  // כלי החתימה אינו משחק: חלון רגיל עם כותרת, לא קיוסק במסך מלא — כדי שדיאלוג
  // השמירה ושאר החלונות של Windows יתנהגו כרגיל, ושיהיה ברור מה רץ.
  const sealer = isSealerBuild();
  mainWindow = new BrowserWindow({
    width: sealer ? 1180 : 1280,
    height: sealer ? 820 : 720,
    backgroundColor: '#0b0e1a',
    fullscreen: !sealer,
    title: sealer ? 'חתום EXE' : 'חוויה בקליק',
    // מוצג רק כשיש מה להראות — עד אז חלון הטעינה מחזיק את המשתמש.
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // המדיה מתנגנת אוטומטית בלי אינטראקציה מוקדמת
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  // טעינת הבנייה הסטטית מהדיסק — אופליין מלא
  void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  hardenWindow(mainWindow);
  applyZoomControl(mainWindow);
  reportWindowState(mainWindow);

  /** מעבר מחלון הטעינה לחלון האמיתי — פעם אחת, מאיזה מסלול שיגיע קודם. */
  const reveal = () => {
    if (mainWindow === null || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    closeSplash();
    mainWindow.show();
    mainWindow.focus();
  };
  mainWindow.once('ready-to-show', reveal);
  // רשת ביטחון: אם ready-to-show לא מגיע (כשל טעינה), עדיף חלון עם הודעת שגיאה
  // מאשר מסך תקוע על "נטען" לנצח.
  setTimeout(reveal, 20000);

  mainWindow.on('closed', () => {
    mainWindow = null;
    closeSplash();
  });
}

/**
 * הקשחת חלון בגרסה הארוזה: חסימת תפריט-הקשר (שמירת תמונה/וידאו בקליק ימני)
 * וחסימת ניווט/חלונות חיצוניים. בפיתוח לא מפריעים לעבודה.
 */
function hardenWindow(win) {
  if (DEV_RUN) return;
  win.webContents.on('context-menu', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

/**
 * שליטה בזום (ראו zoom.cjs להסבר מלא על הבאג שזה פותר).
 *
 * שני חלקים:
 *  1. איפוס בכל טעינה — Chromium שומר את רמת הזום לכל origin, וכאן יש origin
 *     אחד (file://) לכל התוכנה. בלי האיפוס, זום שנעשה פעם אחת בטעות נשאר
 *     לנצח, כולל אחרי סגירה ופתיחה מחדש.
 *  2. הקיצורים מטופלים כאן ולא דרך תפריט המערכת — התפריט מוסתר
 *     (autoHideMenuBar) והחלון במסך מלא, ואסור שהיכולת לאפס תלויה בו.
 */
function applyZoomControl(win) {
  const wc = win.webContents;
  // צביטה במסך מגע/משטח — מייצרת זום ויזואלי שאין לו שום כפתור איפוס.
  // עוטפים ב-Promise.resolve: הערך המוחזר השתנה בין גרסאות Electron, ואסור
  // שהחלון ייפול על .catch של undefined.
  Promise.resolve(wc.setVisualZoomLevelLimits(1, 1)).catch(() => {});
  wc.on('did-finish-load', () => wc.setZoomFactor(1));
  wc.on('before-input-event', (event, input) => {
    const action = zoomActionFor(input);
    if (action === null) return;
    event.preventDefault();
    wc.setZoomFactor(nextZoomFactor(wc.getZoomFactor(), action));
  });
}

/**
 * פותח את חלון "מסך המנחה" — חלון Electron רגיל (לא קיוסק) שטוען את אותה
 * אפליקציה עם ‎#host, ומציג קונסולת שליטה ויזואלית. אם כבר פתוח — מביא לחזית.
 * הסנכרון מול המסך הגדול עובר דרך ממסר control:post/control:msg שב-main.
 */
function openHostWindow() {
  if (hostWindow !== null && !hostWindow.isDestroyed()) {
    if (hostWindow.isMinimized()) hostWindow.restore();
    hostWindow.focus();
    return;
  }
  hostWindow = new BrowserWindow({
    width: 1240,
    height: 840,
    backgroundColor: '#0b0e1a',
    autoHideMenuBar: true,
    title: 'מסך מנחה',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  void hostWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: 'host' });
  hardenWindow(hostWindow);
  applyZoomControl(hostWindow);
  hostWindow.on('closed', () => {
    hostWindow = null;
  });
}

// ---------------------------------------------------------------------------
// המחשב הזה מול מערכת יצירת המשחקים: מזהה ושם, ומשחקים שהמנהל שולח אליו
// (deviceIdentity.cjs, deviceSync.cjs). כאן רק הרשת, התזמון והחיבור לחלון;
// מה לעשות עם התשובה מחליט ה-renderer (src/app/devicePlan.ts), כי רק הוא
// יודע מה מוצג עכשיו על המסך.
// ---------------------------------------------------------------------------
const deviceIdentity = require('./deviceIdentity.cjs');
const { syncDevice, haveFromLibrary, publicDevice } = require('./deviceSync.cjs');
const freeInstall = require('./freeInstall.cjs');

/** כמה זמן אחרי הפתיחה בודקים לראשונה — אחרי שהמשחק האחרון כבר נטען. */
const DEVICE_FIRST_SYNC_MS = 4000;
/**
 * אחרי שההשבתה הגיעה (או בוטלה) בודקים שוב מיד, כדי שהמערכת תדע שהמחשב קיבל
 * אותה — אחרת המנהל היה רואה "ממתין למחשב" עד הבדיקה הבאה. השרת דוחה בדיקה
 * של אותו מחשב בתוך 3 שניות.
 */
const DEVICE_BLOCK_REPORT_MS = 5000;
const DEVICE_RETRY_MS = {
  offline: 2 * 60 * 1000,
  busy: 60 * 1000,
  unavailable: 30 * 60 * 1000,
  error: 5 * 60 * 1000,
};

/**
 * רק בתוכנה הרגילה: לא ב-EXE סגור (המשחק שלו קבוע) ולא בכלי החתימה. בגרסת
 * פיתוח — רק מול שרת שהוגדר במפורש, כדי שהרצה מקומית לא תירשם כמחשב.
 */
function deviceSyncEnabled() {
  // המהדורה החינמית לעולם אינה פונה למערכת: לא נרשמת כמחשב ולא מקבלת משחקים.
  if (edition.IS_FREE) return false;
  if (sealedGame !== null || isSealerBuild()) return false;
  return !DEV_RUN || REMOTE_OVERRIDE.url !== null || process.env.TRIVIA_DEVICE_SYNC === '1';
}

/**
 * מה המנהל אישר למחשב הזה (deviceIdentity.cjs): בניית משחק חדש, ועריכה.
 * נשמר במחשב כפי שהגיע בתשובה האחרונה, ולכן תקף גם בלי רשת. בהרצת פיתוח
 * בלי שרת — הכול פתוח, כדי שאפשר יהיה לעבוד על העורך.
 * @returns {import('./deviceIdentity.cjs').Permissions}
 */
function devicePermissions() {
  if (sealedGame !== null || isSealerBuild()) return { ...deviceIdentity.NO_PERMISSIONS };
  // במהדורה החינמית בנייה ועריכה תמיד פתוחות, בלי אישור מנהל.
  if (edition.IS_FREE) return { createGame: true, editGame: true };
  if (!deviceSyncEnabled()) return DEV_RUN ? { createGame: true, editGame: true } : { ...deviceIdentity.NO_PERMISSIONS };
  try {
    return { ...deviceIdentity.loadDevice(userData()).permissions };
  } catch {
    return { ...deviceIdentity.NO_PERMISSIONS };
  }
}

/**
 * המתג «לחייב חתימה על קובצי משחק» כפי שהגיע בבדיקה האחרונה מול המערכת
 * (deviceIdentity.cjs). רק בתוכנה הרגילה: EXE סגור וכלי החתימה אינם נבדקים מול
 * המערכת ולעולם אינם מקבלים אותו, ומחשב שלא התחבר אף פעם — כבוי. בגרסה בלי
 * מפתחות מוטבעים כל קובץ נראה "בלי חתימה", ולכן שם המתג לעולם אינו חל — אחרת
 * מחשב שעוד לא התעדכן היה ננעל על כל משחק. קריאה בלבד: לא יוצרת זהות למחשב.
 */
function requireSignedGames() {
  if (!deviceSyncEnabled() || !hasSigningKeys()) return false;
  try {
    return deviceIdentity.readDevice(userData())?.requireSigned === true;
  } catch {
    return false;
  }
}

/**
 * הבדיקה של קובץ משחק שנטען (gameSignature.cjs), ומה הוא רשאי לעשות. רצה בכל
 * טעינה, במחשב עצמו ובלי רשת, על הטקסט של data.json כפי שהוא בחבילה — המנוע
 * מפענח את הקובץ בלי השדה signature. לעולם אינה זורקת: תקלה היא "כרגיל".
 * @param {string} dataJson
 */
function checkLoadedGame(dataJson) {
  /** @type {import('./gameSignature.cjs').GameCheck} */
  let check;
  try {
    check = gameSignature.checkStored(JSON.parse(dataJson), { userData: userData(), keys: SIGNING_KEYS });
  } catch (err) {
    check = { state: 'error', reason: /** @type {Error} */ (err).message, content: null };
  }
  const perms = devicePermissions();
  const policy = gameSignature.signaturePolicy(check, {
    requireSigned: requireSignedGames(),
    approved: perms.createGame || perms.editGame,
    sealed: sealedGame !== null,
  });
  if (check.state === 'invalid' || check.state === 'error' || policy.demoOnly) {
    console.warn('[signature] קובץ המשחק:', check.state, 'reason' in check ? check.reason : '', policy.demoOnly ? '— שחקני דמה בלבד' : '');
  }
  const config =
    sealedGame !== null
      ? gameSignature.boundSealConfig(/** @type {Record<string, unknown>} */ (sealedGame.config), gameSignature.sealTermsOf(check))
      : null;
  // תוקף לקובץ סגור: רק כשהוגדר במפורש בקישור ההורדה (ברירת המחדל: בלי הגבלת
  // זמן, כמו תמיד). אחרי התאריך המשחק נפתח עם שחקני דמה בלבד.
  /** @type {{ expired: boolean, until: number | null }} */
  let expiry = { expired: false, until: null };
  if (sealedGame !== null) {
    try {
      const probe = gameSignature.sealExpiry(check, sealedGame.config, 0);
      if (probe.until !== null || probe.expired) {
        expiry = gameSignature.sealExpiry(check, sealedGame.config, gameSignature.sealClock(userData()));
      }
    } catch (err) {
      console.error('[seal] בדיקת התוקף נכשלה:', /** @type {Error} */ (err).message);
    }
  }
  const until = expiry.until !== null ? new Date(expiry.until).toISOString() : null;
  if (expiry.expired) {
    console.warn('[seal] תוקף המשחק הסגור עבר:', until, '— שחקני דמה בלבד');
    return { signature: { state: check.state, demoOnly: true, why: 'expired', until }, config };
  }
  return { signature: { state: check.state, demoOnly: policy.demoOnly, why: policy.why, until }, config };
}

/**
 * הקבצים שבמחשב, לפני הבדיקה מול המערכת (gameSignature.surveyFiles): כמה בלי
 * חתימה תקינה, ואילו לשלוח לחתימה. null בגרסה בלי מפתחות מוטבעים — אז כל
 * קובץ נראה "בלי חתימה", והמספר היה מטעה את המנהל. תקלה — null, והבדיקה
 * ממשיכה בלעדיה.
 * @param {ReturnType<typeof libraryList>} library
 */
function surveyGameFiles(library) {
  if (!hasSigningKeys()) return null;
  try {
    const files = library.map((g) => ({ path: libraryZipPath(g.code), local: g.local, edited: g.editedAt > 0 }));
    // משחק שנטען מקובץ ZIP בדיסק (ולא מהספרייה) — העותק שלו נשמר בצד.
    if (lib.currentCode(userData()) === null) files.push({ path: lastGameZipPath(), local: false, edited: false });
    return gameSignature.surveyFiles({ userData: userData(), files, readText: lib.readPackageText, keys: SIGNING_KEYS });
  } catch (err) {
    console.warn('[signature] סקירת קובצי המשחק נכשלה:', /** @type {Error} */ (err).message);
    return null;
  }
}

/** הודעה למי שמנסה לעקוף את הכפתור הנעול — המספר הוא מה שמוסרים למנהל. */
function permissionError(what) {
  let id = '';
  try {
    id = deviceIdentity.formatDeviceId(deviceIdentity.loadDevice(userData()).id);
  } catch {
    /* בלי מספר */
  }
  return `${what} במחשב הזה דורשת אישור${id ? ` (מספר המחשב: ${id})` : ''}`;
}

/**
 * המצב שה-renderer רואה. `games` ו-`checkedAt` הם מהבדיקה המוצלחת האחרונה,
 * ונשארים גם כשהבדיקה הבאה נכשלת (אין רשת באולם — המשחקים עדיין במחשב).
 */
let deviceState = {
  state: 'off',
  syncing: false,
  /** @type {import('./deviceIdentity.cjs').Permissions} */
  permissions: { createGame: false, editGame: false },
  /**
   * המנהל השבית את התוכנה במחשב הזה («השבתת התוכנה»): ה-renderer מציג מסך
   * נעילה במקום מסך הפתיחה, אבל לא באמצע משחק. נשמר במחשב (deviceIdentity.cjs)
   * ולכן תקף גם בלי רשת; false בכל מקרה אחר, כולל EXE סגור וכלי החתימה.
   */
  blocked: false,
  /** @type {ReturnType<typeof publicDevice> | null} */
  device: null,
  /** @type {import('./deviceSync.cjs').DeviceGame[]} */
  games: [],
  /** @type {number | null} */
  checkedAt: null,
  /** @type {string | null} */
  error: null,
  /** מתי קוד הגישה אופס מהמערכת בהרצה הזו («איפוס קוד הגישה»), או null. @type {number | null} */
  gateResetAt: null,
  /**
   * המהדורה החינמית: המייל של מי שמפעיל את התוכנה (freeInstall.cjs), או null
   * כשעוד לא הוקלד. undefined במהדורה המלאה. @type {string | null | undefined}
   */
  freeEmail: undefined,
  /** המייל שנשמר, גם כשהתנאים שאושרו איתו ישנים (למילוי מראש). @type {string | null | undefined} */
  freeSavedEmail: undefined,
  /** @type {{ code: string, gameId: string | null, name: string } | null} */
  downloading: null,
  seq: 0,
};

/** @param {Partial<typeof deviceState>} patch */
function pushDeviceState(patch) {
  // seq: ה-preload מתעלם ממצב ישן שמגיע אחרי חדש (השידור החוזר בפתיחת החלון).
  deviceState = { ...deviceState, ...patch, seq: deviceState.seq + 1 };
  sendToRenderer('device:state', deviceState);
}

/**
 * POST ל-offline-device. מחזיר { status, body } לכל תשובה (גם 4xx/5xx), וזורק
 * רק על כשל רשת — זה ההבדל בין "השרת אמר לא" לבין "אין רשת".
 * @param {Record<string, unknown>} body
 * @returns {Promise<{ status: number, body: unknown }>}
 */
function postDevice(body) {
  return postFunction('offline-device', body);
}

/**
 * POST לפונקציה במערכת היצירה, באותם כללים של postDevice.
 * @param {string} name
 * @param {Record<string, unknown>} body
 * @returns {Promise<{ status: number, body: unknown }>}
 */
function postFunction(name, body) {
  return new Promise((resolve, reject) => {
    const req = net.request({ method: 'POST', url: `${REMOTE_BASE_URL}/${name}` });
    req.setHeader('apikey', REMOTE_ANON_KEY);
    req.setHeader('Authorization', `Bearer ${REMOTE_ANON_KEY}`);
    req.setHeader('Content-Type', 'application/json');
    const timer = setTimeout(() => {
      try {
        req.abort();
      } catch {
        /* נסגר */
      }
      reject(new Error('השרת לא ענה בזמן'));
    }, REMOTE_IDLE_MS);
    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.on('response', (res) => {
      /** @type {Buffer[]} */
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      res.on('end', () => {
        clearTimeout(timer);
        let parsed = null;
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          parsed = null;
        }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.end(JSON.stringify(body));
  });
}

// ── תוצאות משחקים למערכת (resultUpload.cjs) ──────────────────────────────────
// כל הפעלה שהגיעה למסך המנצחים נכנסת לתור בדיסק ויוצאת כשיש רשת, כדי שתופיע
// ב«האירועים שלי» בבונה. גם במשחק חתום ובגרסה הניידת; לא בהרצת פיתוח בלי שרת.
const resultUpload = require('./resultUpload.cjs');
const RESULTS_RETRY_MS = 10 * 60 * 1000;
const RESULTS_FIRST_FLUSH_MS = 20 * 1000;
/** @type {NodeJS.Timeout | null} */
let resultsTimer = null;
/** @type {Promise<void> | null} */
let resultsRun = null;

function resultUploadEnabled() {
  if (edition.IS_FREE) return false;
  return !DEV_RUN || REMOTE_OVERRIDE.url !== null || process.env.TRIVIA_RESULT_UPLOAD === '1';
}

/** @param {number} ms */
function scheduleResultsFlush(ms) {
  if (resultsTimer !== null) clearTimeout(resultsTimer);
  resultsTimer = setTimeout(() => void flushResultsNow(), ms);
}

/** סבב שליחה; סבב שכבר רץ — מחכים לו. כל עוד נשאר משהו בתור, מנסים שוב בעוד כמה דקות. */
function flushResultsNow() {
  if (!resultUploadEnabled()) return Promise.resolve();
  if (resultsRun !== null) return resultsRun;
  resultsRun = (async () => {
    try {
      const res = await resultUpload.flushResults({
        userData: userData(),
        post: (body) => postFunction('save-offline-result', body),
      });
      if (res.sent > 0 || res.dropped > 0) {
        console.log('[results] תוצאות למערכת:', `${res.sent} נשלחו, ${res.dropped} נדחו, ${res.kept} ממתינות`);
      }
    } catch (err) {
      console.warn('[results] שליחת תוצאות נכשלה:', /** @type {Error} */ (err).message);
    } finally {
      resultsRun = null;
      if (resultUpload.pendingCount(userData()) > 0) scheduleResultsFlush(RESULTS_RETRY_MS);
    }
  })();
  return resultsRun;
}

/** @type {NodeJS.Timeout | null} */
let deviceTimer = null;
/** @type {Promise<typeof deviceState> | null} */
let deviceSyncRun = null;
/** שם שהוקלד בזמן שבדיקה הייתה בדרך — שולחים בדיקה נוספת מיד אחריה. */
let deviceSyncAgain = false;

/** @param {number} ms */
function scheduleDeviceSync(ms) {
  if (deviceTimer !== null) clearTimeout(deviceTimer);
  deviceTimer = setTimeout(() => void runDeviceSync(), ms);
}

/**
 * המהדורה החינמית מול המערכת (freeInstall.cjs): רק המייל וההשבתה. לא ב-EXE
 * סגור, ובהרצת פיתוח רק מול שרת שהוגדר במפורש.
 */
function freeSyncEnabled() {
  if (!edition.IS_FREE || sealedGame !== null) return false;
  return !DEV_RUN || REMOTE_OVERRIDE.url !== null || process.env.TRIVIA_DEVICE_SYNC === '1';
}

/** בדיקה אחת של המהדורה החינמית. בדיקה שכבר בדרך — מחכים לה. */
function runFreeCheckin() {
  if (deviceSyncRun !== null) return deviceSyncRun;
  deviceSyncRun = (async () => {
    pushDeviceState({ syncing: true });
    let next = DEVICE_RETRY_MS.error;
    try {
      const res = await freeInstall.checkinFree({
        userData: userData(),
        post: (body) => postFunction('free-offline-checkin', body),
        appVersion: app.getVersion(),
        hostname: require('node:os').hostname(),
        platform: process.platform,
      });
      if (res.state === 'ok') {
        if (res.blockChanged) console.log(res.device.blocked ? '[free] התוכנה הושבתה מהמערכת' : '[free] ההשבתה בוטלה');
        pushDeviceState({
          state: 'ok',
          syncing: false,
          device: res.device,
          blocked: res.device.blocked,
          checkedAt: Date.now(),
          error: null,
        });
        next = res.blockChanged ? DEVICE_BLOCK_REPORT_MS : (res.device.blocked ? 60 : res.pollSeconds) * 1000;
      } else if (res.state === 'off') {
        // אין מייל עדיין — הבדיקה תצא כשיוקלד.
        pushDeviceState({ state: 'off', syncing: false, device: res.device, blocked: res.device.blocked });
        next = -1;
      } else {
        if (res.state === 'error') console.warn('[free] הבדיקה מול השרת נכשלה:', res.error);
        pushDeviceState({
          state: res.state,
          syncing: false,
          device: res.device,
          blocked: res.device.blocked,
          error: res.error ?? null,
        });
        next = DEVICE_RETRY_MS[res.state];
      }
    } catch (err) {
      console.warn('[free] הבדיקה מול השרת נכשלה:', /** @type {Error} */ (err).message);
      pushDeviceState({ state: 'error', syncing: false, error: /** @type {Error} */ (err).message });
    } finally {
      deviceSyncRun = null;
      // מייל שהוקלד בזמן שבדיקה הייתה בדרך — יוצא מיד, לא בעוד 10 דקות.
      if (deviceSyncAgain) {
        deviceSyncAgain = false;
        next = 500;
      }
      if (next >= 0) scheduleDeviceSync(next);
    }
    return deviceState;
  })();
  return deviceSyncRun;
}

/** בדיקה אחת מול השרת. בדיקה שכבר בדרך — מחכים לה במקום לשלוח שנייה. */
function runDeviceSync() {
  if (freeSyncEnabled()) return runFreeCheckin();
  if (!deviceSyncEnabled()) return Promise.resolve(deviceState);
  if (deviceSyncRun !== null) return deviceSyncRun;
  deviceSyncRun = (async () => {
    pushDeviceState({ syncing: true });
    let next = DEVICE_RETRY_MS.error;
    try {
      lib.libraryBackfill(userData());
      const library = libraryList();
      const survey = surveyGameFiles(library);
      const res = await syncDevice({
        userData: userData(),
        post: postDevice,
        have: haveFromLibrary(library),
        ...(survey !== null ? { unsignedGames: survey.unsigned, sign: survey.sign } : {}),
        appVersion: app.getVersion(),
        hostname: require('node:os').hostname(),
        platform: process.platform,
        resetGate: () => gate.resetGate(userData()),
      });
      if (res.state === 'ok' && survey !== null && res.signatures.length > 0) {
        const applied = gameSignature.applySignatures({
          userData: userData(),
          requested: survey.sign,
          results: res.signatures,
          keys: SIGNING_KEYS,
        });
        console.log('[signature] חתימות לקבצים ישנים:', `${applied.stored} נשמרו, ${applied.refused} סורבו`);
      }
      if (res.state === 'ok') {
        if (res.blockChanged) console.log(res.device.blocked ? '[device] התוכנה הושבתה מהמערכת' : '[device] ההשבתה בוטלה');
        if (res.multiReceiversChanged !== null) applyServerMultiReceivers(res.multiReceiversChanged);
        if (res.gateResetApplied) console.log('[gate] קוד הגישה אופס מהמערכת');
        pushDeviceState({
          state: 'ok',
          syncing: false,
          device: res.device,
          permissions: { ...res.device.permissions },
          blocked: res.device.blocked,
          games: res.games,
          checkedAt: Date.now(),
          error: null,
          // ה-renderer קורא שוב את מצב הקוד, ומסך הפתיחה שואל אם לקבוע קוד חדש.
          ...(res.gateResetApplied ? { gateResetAt: Date.now() } : {}),
        });
        // שינוי שהמנהל עשה — בדיקה נוספת בקרוב, כדי שיראה שהמחשב קיבל אותו.
        next = res.blockChanged || res.gateResetApplied ? DEVICE_BLOCK_REPORT_MS : res.pollSeconds * 1000;
      } else {
        if (res.state === 'error') console.warn('[device] הבדיקה מול השרת נכשלה:', res.error);
        // ההשבתה כפי שנשמרה במחשב: בדיקה שנכשלה לא נועלת ולא פותחת.
        pushDeviceState({
          state: res.state,
          syncing: false,
          device: res.device,
          blocked: res.device.blocked,
          error: res.error ?? null,
        });
        next = DEVICE_RETRY_MS[res.state];
      }
    } catch (err) {
      console.warn('[device] הבדיקה מול השרת נכשלה:', /** @type {Error} */ (err).message);
      pushDeviceState({ state: 'error', syncing: false, error: /** @type {Error} */ (err).message });
    } finally {
      deviceSyncRun = null;
      if (deviceSyncAgain) {
        deviceSyncAgain = false;
        next = 500;
      }
      scheduleDeviceSync(next);
    }
    return deviceState;
  })();
  return deviceSyncRun;
}

function startDeviceSync() {
  if (edition.IS_FREE && sealedGame === null) {
    try {
      const device = deviceIdentity.loadDevice(userData());
      const saved = freeInstall.readInstall(userData());
      const email = saved.termsAcceptedAt === null ? null : saved.email;
      pushDeviceState({
        state: freeSyncEnabled() && email !== null ? 'starting' : 'off',
        device: publicDevice(device),
        permissions: devicePermissions(),
        // ההשבתה שנשמרה בבדיקה קודמת תקפה מהרגע הראשון, גם בלי רשת.
        blocked: device.blocked,
        freeEmail: email,
        // מייל שנשמר לפני גרסה חדשה של התנאים — למילוי מראש במסך האישור.
        freeSavedEmail: saved.email,
      });
      if (freeSyncEnabled() && email !== null) scheduleDeviceSync(DEVICE_FIRST_SYNC_MS);
    } catch (err) {
      console.warn('[free] יצירת מזהה להתקנה נכשלה:', /** @type {Error} */ (err).message);
      pushDeviceState({ permissions: devicePermissions(), freeEmail: freeInstall.readEmail(userData()) });
    }
    return;
  }
  if (!deviceSyncEnabled()) {
    pushDeviceState({ permissions: devicePermissions() });
    return;
  }
  try {
    const device = deviceIdentity.loadDevice(userData());
    // ההשבתה שנשמרה בבדיקה קודמת תקפה מהרגע הראשון, גם בלי רשת.
    pushDeviceState({
      state: 'starting',
      device: publicDevice(device),
      permissions: { ...device.permissions },
      blocked: device.blocked,
    });
  } catch (err) {
    console.warn('[device] יצירת מזהה למחשב נכשלה:', /** @type {Error} */ (err).message);
    return;
  }
  scheduleDeviceSync(DEVICE_FIRST_SYNC_MS);
}

/**
 * הורדה אחת בכל רגע: משחק שהמפעיל ביקש (קוד שהוקלד) או משחק שנשלח למחשב.
 * בקשה של המפעיל קודמת — הורדה ברקע נעצרת בשבילה (מה שירד נשמר להמשך).
 * @type {{ kind: 'manual' | 'device', controller: AbortController | null, done: Promise<unknown> } | null}
 */
let activeDownload = null;

/**
 * הורדה שהמפעיל ביקש: עוצרת הורדה ברקע אם יש, ומחכה שתשתחרר.
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T | { ok: false, error: string }>}
 */
async function manualDownload(run) {
  if (activeDownload !== null && activeDownload.kind === 'device') {
    activeDownload.controller?.abort();
    await activeDownload.done.catch(() => {});
  }
  if (activeDownload !== null) return { ok: false, error: 'הורדה אחרת כבר פעילה — המתינו לסיומה' };
  const done = run();
  activeDownload = { kind: 'manual', controller: null, done };
  try {
    const res = await done;
    // משחק שנשלח למחשב והורד ידנית — המערכת תראה שהוא כבר כאן.
    if (/** @type {{ ok?: boolean }} */ (res)?.ok === true && deviceSyncEnabled()) scheduleDeviceSync(1500);
    return res;
  } finally {
    activeDownload = null;
  }
}

/**
 * החבילה הקודמת של אותו משחק — ממנה מועתקים קבצים שלא השתנו. עדיפות לאותו
 * קוד (העותק שיוחלף), ואחרת העותק החדש ביותר.
 * @param {string} gameId
 * @param {string} code
 * @returns {string | null}
 */
function seedPackageFor(gameId, code) {
  const copies = libraryList().filter((g) => !g.local && g.gameId === gameId);
  const pick = copies.find((g) => g.code === code) ?? copies[0];
  return pick === undefined ? null : libraryZipPath(pick.code);
}

/**
 * הורדת משחק שנשלח למחשב, לפי הקוד שהבדיקה החזירה — בדיוק כמו קוד שהוקלד,
 * אבל בלי להחליף את המשחק הנוכחי (`select: false`): מה פותחים ומתי מחליט
 * ה-renderer. עותקים ישנים של אותו משחק נמחקים אחרי ההצלחה.
 * @param {unknown} request
 */
async function deviceDownload(request) {
  if (!deviceSyncEnabled()) return { ok: false, error: 'לא זמין בתוכנה הזו' };
  const r = /** @type {Record<string, unknown>} */ (request !== null && typeof request === 'object' ? request : {});
  const code = typeof r.code === 'string' ? r.code.trim() : '';
  if (!lib.isSafeCode(code)) return { ok: false, error: 'קוד משחק לא תקין' };
  if (activeDownload !== null) return { ok: false, busy: true, error: 'הורדה אחרת פעילה' };
  const gameId = typeof r.gameId === 'string' ? r.gameId.toLowerCase() : null;
  const name = typeof r.name === 'string' ? r.name : '';
  const controller = new AbortController();
  pushDeviceState({ downloading: { code, gameId, name } });
  const done = (async () => {
    try {
      return await downloadGameDirect(code, {
        userData: userData(),
        fetchManifest: fetchGameManifest,
        downloadFile: (url, dest, opts) => downloadToFile(net, url, dest, opts),
        onProgress: (p) => sendToRenderer('device:downloadProgress', { code, ...p }),
        log: (msg) => console.log(msg),
        seedFrom: gameId === null ? null : seedPackageFor(gameId, code),
        signal: controller.signal,
        select: false,
        source: 'device',
        pendingOpen: r.pendingOpen === true,
        expectedVersion: typeof r.version === 'string' ? r.version : null,
      });
    } catch (err) {
      const status = /** @type {{ status?: number }} */ (err).status;
      return {
        ok: false,
        error: status !== undefined ? remoteErrorMessage(status) : `החיבור לשרת נכשל: ${/** @type {Error} */ (err).message}`,
        resumable: status === undefined || status >= 500,
      };
    }
  })();
  activeDownload = { kind: 'device', controller, done };
  try {
    const res = await done;
    if (res.ok) {
      const removed = lib.libraryDedupe(userData(), res.gameId ?? gameId ?? '', code);
      if (removed.length > 0) console.log('[device] עותקים ישנים של המשחק נמחקו:', removed.join(', '));
      scheduleDeviceSync(1500); // שהמערכת תראה מיד שהמשחק כבר כאן
    } else {
      console.warn('[device] הורדת משחק שנשלח למחשב נכשלה:', code, res.error);
    }
    return { ...res, code };
  } finally {
    activeDownload = null;
    pushDeviceState({ downloading: null });
  }
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return; // מופע משני — נסגר; לא מרימים כלום
  createSplash(); // "התוכנה נטענת" — לפני כל עבודה כבדה, שיהיה סימן חיים מיד
  loadSealedGame(); // משחק מוטבע (EXE סגור) — אם קיים, ייטען אוטומטית ב-renderer
  createWindow();
  startClickerServer(); // שרת קליקרי RF317 (מקומי, פורט 8090)
  // עדכון אוטומטי — אחרי loadSealedGame, שהבדיקה "האם זה EXE חתום" תהיה נכונה.
  // ההשהיה נותנת למשחק להיטען קודם; בדיקת הרשת אינה דחופה.
  setTimeout(startAutoUpdate, 20000);
  // המחשב מול המערכת: מזהה, אישורים ומשחקים שנשלחו אליו. גם הוא אחרי
  // loadSealedGame — ב-EXE סגור הוא כבוי.
  startDeviceSync();
  // תוצאות שממתינות מהפעלות קודמות (בלי רשת באירוע) — יוצאות עכשיו כשיש רשת.
  if (resultUploadEnabled() && resultUpload.pendingCount(userData()) > 0) scheduleResultsFlush(RESULTS_FIRST_FLUSH_MS);
  // עדכון עצמי של כלי "חתום EXE" — מסלול נפרד, כי הקובץ הנייד אינו נתמך
  // ב-electron-updater. ההשהיה קצרה יותר: הכלי אינו מריץ אירוע חי.
  setTimeout(() => void selfUpdateSealer(), 8000);
  /** דיווח מה-renderer שהמחשב חזר לרשת — הזדמנות טובה לבדוק עדכון. */
  ipcMain.handle('app:online', () => {
    // הורדת עדכון שנעצרה ממשיכה מיד כשהרשת חוזרת — בלי להמתין למרווח בין בדיקות.
    if (lastUpdateState !== null && lastUpdateState.state === 'paused') lastUpdateCheck = 0;
    checkForUpdate();
    // גם המחשב בודק מיד אם המערכת שלחה לו משחק, במקום לחכות לבדיקה הבאה.
    if (deviceSyncEnabled() && deviceState.state !== 'ok' && deviceState.state !== 'off') scheduleDeviceSync(1000);
    if (freeSyncEnabled() && deviceState.freeEmail && deviceState.state !== 'ok') scheduleDeviceSync(1000);
    // ותוצאות שחיכו לרשת יוצאות מיד.
    if (resultUploadEnabled() && resultUpload.pendingCount(userData()) > 0) scheduleResultsFlush(1000);
  });
  /** מצב שרת הקליקרים האחרון — לחלון שנפתח אחרי שהאירוע כבר שודר. */
  ipcMain.handle('rf317:serverState', () => lastServerState);
  /** מצב העדכון האחרון — לחלון שנפתח אחרי שהאירוע כבר שודר. */
  ipcMain.handle('app:updateState', () => lastUpdateState);
  /** מספר הגרסה של התוכנה הרצה — מוצג תמיד, גם בלי עדכון אוטומטי. */
  ipcMain.handle('app:version', () => app.getVersion());
  // המחשב מול מערכת יצירת המשחקים: המצב האחרון (לחלון שנפתח אחרי השידור),
  // בדיקה עכשיו, שם שהמפעיל הקליד, והורדת משחק שנשלח למחשב.
  ipcMain.handle('device:info', () => deviceState);
  ipcMain.handle('device:sync', () => runDeviceSync());
  ipcMain.handle('device:rename', (_e, name) => {
    if (!deviceSyncEnabled()) return null;
    try {
      const device = deviceIdentity.setPendingName(userData(), name);
      pushDeviceState({ device: publicDevice(device) });
      if (deviceSyncRun !== null) deviceSyncAgain = true;
      else void runDeviceSync();
      return publicDevice(device);
    } catch (err) {
      console.warn('[device] שמירת השם נכשלה:', /** @type {Error} */ (err).message);
      return null;
    }
  });
  ipcMain.handle('device:download', (_e, request) => deviceDownload(request));
  // המהדורה החינמית: המייל של מי שמפעיל את התוכנה (חובה בפתיחה הראשונה).
  ipcMain.handle('free:setEmail', (_e, email, termsVersion) => {
    if (!edition.IS_FREE) return { ok: false, error: 'לא זמין בתוכנה הזו' };
    try {
      if (termsVersion !== freeInstall.TERMS_VERSION) return { ok: false, error: 'יש לאשר את תנאי השימוש' };
      const clean = freeInstall.saveEmail(userData(), email, termsVersion);
      if (clean === null) return { ok: false, error: 'כתובת המייל אינה תקינה' };
      pushDeviceState({ freeEmail: clean });
      if (freeSyncEnabled()) {
        // בדיקה שכבר בדרך יצאה עם המייל הקודם (או בלעדיו) — עוד אחת אחריה.
        if (deviceSyncRun !== null) deviceSyncAgain = true;
        else void runFreeCheckin();
      }
      return { ok: true, email: clean };
    } catch (err) {
      return { ok: false, error: /** @type {Error} */ (err).message };
    }
  });
  ipcMain.handle('device:cancel', () => {
    if (activeDownload !== null && activeDownload.kind === 'device') activeDownload.controller?.abort();
  });
  // בקשת הפעלה של תוכנת הקליטה מה-renderer (בחירת "שחק עם שלטים").
  ipcMain.handle('rf317:launch', () => {
    launchReceiver();
  });
  // בקשה להקפיץ את חלון הקליטה לחזית (להגדרת טווח שלטים / לחיצת Connect).
  ipcMain.handle('rf317:show', () => {
    showReceiver();
  });
  // סגירת תוכנת הקליטה — במעבר לדמה/טלפונים אין בה צורך והחלון רק מפריע.
  ipcMain.handle('rf317:stop', () => {
    stopReceiver();
  });
  // מסך «בדיקת ריסיברים» (rfReceiver.cjs): הפעלה, סגירה ופקודה לרכיב.
  ipcMain.handle('rflab:start', () => startRfLab());
  // «הרכיב החדש במשחק» — הבחירה של המחשב הזה.
  ipcMain.handle('rfgame:get', () => readRfGameConfig());
  ipcMain.handle('rfgame:set', (_e, cfg) => saveRfGameConfig(cfg));
  ipcMain.handle('rflab:stop', () => {
    stopRfLab();
  });
  ipcMain.handle('rflab:cmd', (_e, cmd) => {
    if (rfLab === null || cmd === null || typeof cmd !== 'object') return { ok: false, error: 'not running' };
    const name = /** @type {{cmd?: unknown}} */ (cmd).cmd;
    if (typeof name !== 'string' || !rfReceiver.ALLOWED_COMMANDS.has(name)) return { ok: false, error: 'bad command' };
    return rfLab.send(/** @type {Record<string, unknown>} */ (cmd));
  });
  // זכירת המשחק האחרון (בייטי ZIP + שם) + שליפה/מחיקה. תיקיית ה-userData
  // משותפת לכל העותקים של התוכנה (אותו appId), ולכן כלי החתימה לא נוגע ב"משחק
  // האחרון" כלל — לא קורא ממנו (שלא יטען משחק ישן במקום להציג את הכלי) ולא
  // כותב אליו (שלא ידרוס את המשחק של הנגן).
  ipcMain.handle('game:remember', (_e, name, bytes) => {
    if (isSealerBuild()) return null;
    return rememberLastGame(name, bytes);
  });
  ipcMain.handle('game:getLast', () => (isSealerBuild() ? null : getLastGame()));
  // טעינת משחק מהשרת לפי קוד — נשמר במקום "המשחק האחרון", ומשם נטען במסלול
  // הרגיל (game:loadSaved) בלי להעביר את הבייטים ל-renderer.
  // שמירת עריכה מקומית לתוך חבילת המשחק. חסום במשחק סגור (EXE חתום) — שם
  // המשחק הוא חלק מהקובץ עצמו ואינו ניתן לשינוי.
  ipcMain.handle('game:saveEdited', async (_e, dataJson) => {
    if (sealedGame !== null) return { ok: false, error: 'משחק סגור אינו ניתן לעריכה' };
    if (isSealerBuild()) return { ok: false, error: 'לא זמין בכלי החתימה' };
    // אותו כלל כמו הכפתור במסך: עריכה מאושרת, או משחק שנבנה כאן עם אישור בנייה.
    const perms = devicePermissions();
    if (!perms.editGame && !(perms.createGame && lib.currentIsLocal(userData()))) {
      return { ok: false, error: permissionError('עריכה') };
    }
    try {
      const res = await saveEditedGame(dataJson);
      // משחק שנבנה במחשב: הרשימה במסך הפתיחה מציגה את השם ששמור בקובץ.
      if (res.ok) {
        try {
          lib.renameCurrentLocal(userData(), JSON.parse(String(dataJson)).name);
        } catch {
          /* השם ברשימה אינו קריטי */
        }
        // עדכון שהמערכת תשלח לא יחליף בשקט את מה שנערך כאן.
        lib.libraryMarkEdited(userData());
      }
      return res;
    } catch (err) {
      const msg = /** @type {Error} */ (err).message;
      console.error('[edit] שמירת המשחק נכשלה:', msg);
      return { ok: false, error: msg };
    }
  });
  // בניית משחק חדש מאפס (localGame.cjs): נשמר בספרייה ונבחר כמשחק הנוכחי, ומשם
  // נטען במסלול הרגיל (game:loadSaved). חסום במשחק סגור ובכלי החתימה, כמו עריכה.
  ipcMain.handle('game:create', async (_e, name, dataJson) => {
    if (sealedGame !== null) return { ok: false, error: 'לא זמין במשחק סגור' };
    if (isSealerBuild()) return { ok: false, error: 'לא זמין בכלי החתימה' };
    if (!devicePermissions().createGame) return { ok: false, error: permissionError('בניית משחק חדש') };
    try {
      return await localGame.createLocalGame(userData(), String(name ?? ''), String(dataJson ?? ''));
    } catch (err) {
      const msg = /** @type {Error} */ (err).message;
      console.error('[create] יצירת משחק נכשלה:', msg);
      return { ok: false, error: msg };
    }
  });
  ipcMain.handle('game:downloadByCode', async (e, code) => {
    if (isSealerBuild()) return { ok: false, error: 'לא זמין בכלי החתימה' };
    // הורדה ברקע של משחק שנשלח למחשב נעצרת בשביל מה שהמפעיל ביקש.
    return manualDownload(() =>
      downloadGameByCode(code, (p) => {
        if (!e.sender.isDestroyed()) e.sender.send('game:downloadProgress', p);
      }),
    );
  });
  // משחק מוטבע ("סגור") ב-EXE — { config, size } או null. בלי הבייטים: החלון
  // טוען את המשחק דרך game:loadSaved, שמחלץ אותו כאן, ועותק של כל המשחק בצינור
  // (מאות MB במשחק עם וידאו) היה מכפיל את הזיכרון בלי שימוש.
  ipcMain.handle('game:sealed', () =>
    sealedGame === null ? null : { config: sealedGame.config, size: sealedGame.bytes.byteLength },
  );
  // הבייטים עצמם — רק לנפילה האחורה, כשהחילוץ ב-game:loadSaved נכשל.
  ipcMain.handle('game:sealedBytes', () => (sealedGame === null ? null : sealedGame.bytes));
  ipcMain.handle('game:forget', () => {
    // מבטל את הבחירה בלבד. המשחקים שהורדו נשארים בספרייה — "טען משחק אחר"
    // אינו אמור למחוק את מה שכבר הורדת.
    forgetLastGame();
  });
  // ספריית המשחקים שהורדו — רשימה, בחירה מחדש (בלי הורדה) ומחיקה.
  ipcMain.handle('game:library', () => (isSealerBuild() ? [] : libraryList()));
  ipcMain.handle('game:librarySelect', (_e, code) => librarySelect(String(code ?? '')));
  ipcMain.handle('game:libraryDelete', (_e, code) => libraryDelete(String(code ?? '')));
  // קוד גישה להחלפת/עריכת המשחק. האימות נעשה כאן ולא ב-renderer, כדי שהגיבוב
  // לא ייצא מהתהליך הראשי כלל.
  ipcMain.handle('gate:status', () => gate.gateStatus(userData()));
  ipcMain.handle('gate:set', (_e, code) => gate.setGate(userData(), code ?? null));
  ipcMain.handle('gate:verify', (_e, code) => gate.verifyGate(userData(), String(code ?? '')));
  ipcMain.handle('gate:change', (_e, current, next) =>
    gate.changeGate(userData(), String(current ?? ''), next ?? null),
  );
  // גיבוי אופליין לדיסק — שמירה/שליפה/מחיקה לפי מזהה המשחק.
  ipcMain.handle('backup:save', (_e, id, json) => {
    try {
      fs.writeFileSync(backupPath(id), String(json));
      return true;
    } catch (err) {
      console.error('[backup] שמירת גיבוי נכשלה:', /** @type {Error} */ (err).message);
      return false;
    }
  });
  ipcMain.handle('backup:load', (_e, id) => {
    try {
      const p = backupPath(id);
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
    } catch (err) {
      console.error('[backup] שליפת גיבוי נכשלה:', /** @type {Error} */ (err).message);
      return null;
    }
  });
  ipcMain.handle('backup:clear', (_e, id) => {
    try {
      const p = backupPath(id);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      /* התעלמות */
    }
  });
  // שמירת קובץ תוצאות (אקסל) לתיקיית reports; מחזיר את הנתיב המלא.
  // בגרסה הניידת נשמר גם עותק ליד ה-EXE (portableReportsDir); כישלון שם (הדיסק
  // הוצא, לקריאה בלבד) לא מפיל את השמירה הרגילה.
  ipcMain.handle('report:save', (_e, name, bytes) => {
    const file = safeReportName(name);
    const data = Buffer.from(bytes);
    const portable = portableReportsDir();
    if (portable !== null) {
      try {
        fs.writeFileSync(path.join(portable, file), data);
      } catch (err) {
        console.warn('[report] עותק התוצאות ליד ה-EXE נכשל:', /** @type {Error} */ (err).message);
      }
    }
    try {
      const full = path.join(reportsDir(), file);
      fs.writeFileSync(full, data);
      console.log('[report] נשמר קובץ תוצאות:', full);
      return full;
    } catch (err) {
      console.error('[report] שמירת תוצאות נכשלה:', /** @type {Error} */ (err).message);
      return null;
    }
  });
  // תוצאת הפעלה שהגיעה לסוף → לתור, ומשם למערכת כשיש רשת (resultUpload.cjs).
  ipcMain.handle('results:queue', (_e, entry) => {
    if (!resultUploadEnabled()) return false;
    const queued = resultUpload.enqueueResult(userData(), entry);
    if (queued) void flushResultsNow();
    return queued;
  });
  // פתיחת תיקיית התוצאות בסייר הקבצים: בגרסה הניידת זו שליד ה-EXE, כשיש בה קבצים.
  ipcMain.handle('report:open', () => {
    const portable = portableReportsDir();
    let dir = reportsDir();
    try {
      if (portable !== null && fs.readdirSync(portable).some((f) => f.toLowerCase().endsWith('.xlsx'))) dir = portable;
    } catch {
      /* נשארים בתיקייה הרגילה */
    }
    void shell.openPath(dir);
  });

  /**
   * "שמירה בשם" לקובץ שהתוכנה מייצרת (תבנית האקסל של יבוא השאלות). הדיאלוג
   * מודאלי לחלון ששאל: חלון המשחק במסך מלא, ודיאלוג בלי חלון-אב עלול להיפתח
   * מאחוריו. ברירת המחדל היא שולחן העבודה, כמו בחתימת EXE.
   */
  /**
   * «ייצוא המשחק לקובץ» (המהדורה החינמית): שומר את חבילת המשחק הנוכחי כ-ZIP,
   * כדי להעביר אותו למחשב אחר ולפתוח שם ב«טען משחק אחר». העריכות שנשמרו כבר
   * בתוך החבילה (saveEditedGame). השמות והקבוצות מ«שמות וקבוצות» שמורים רק
   * בחלון (localStorage), ולכן החלון שולח אותם (`roster`, JSON) והם נכנסים
   * לחבילה המיוצאת כ-trivia-roster.json (zipAppend.cjs). `roster: true` בתשובה
   * = הם בקובץ.
   */
  ipcMain.handle('game:export', async (e, suggested, roster) => {
    if (sealedGame !== null) return { ok: false, error: 'לא זמין במשחק סגור' };
    try {
      const zipPath = currentGameZipPath();
      if (!fs.existsSync(zipPath)) return { ok: false, error: 'אין משחק פתוח לייצוא' };
      const base = String(suggested || 'משחק').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 80) || 'משחק';
      const opts = {
        title: 'ייצוא המשחק לקובץ',
        defaultPath: path.join(app.getPath('desktop'), `${base}.zip`),
        filters: [{ name: 'קובץ משחק', extensions: ['zip'] }],
      };
      const win = BrowserWindow.fromWebContents(e.sender);
      const picked =
        win !== null ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      const dest = picked.filePath;
      const rosterText =
        typeof roster === 'string' && roster !== '' && roster.length <= ROSTER_EXPORT_MAX ? roster : null;
      let withRoster = false;
      if (rosterText !== null) {
        // כתיבה זמנית ואז החלפה: ייצוא שנקטע לא משאיר קובץ חתוך בשם שבחרו.
        const tmp = `${dest}.part`;
        try {
          withRoster = await copyZipWithFile(zipPath, tmp, ROSTER_ENTRY, rosterText);
          if (withRoster) {
            fs.rmSync(dest, { force: true });
            fs.renameSync(tmp, dest);
          }
        } finally {
          fs.rmSync(tmp, { force: true });
        }
      }
      // חבילה במבנה שהעתקה עם קובץ נוסף לא תומכת בו (zip64): המשחק עצמו בכל זאת.
      if (!withRoster) fs.copyFileSync(zipPath, dest);
      console.log('[export] נשמר:', dest, withRoster ? '(עם השמות)' : '');
      return { ok: true, path: dest, roster: withRoster };
    } catch (err) {
      const msg = /** @type {Error} */ (err).message;
      console.error('[export] ייצוא נכשל:', msg);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('file:saveAs', async (e, suggested, bytes) => {
    try {
      const name = String(suggested || 'קובץ').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
      const ext = path.extname(name).slice(1).toLowerCase();
      const opts = {
        title: 'שמירת קובץ',
        defaultPath: path.join(app.getPath('desktop'), name),
        filters: ext === 'xlsx' ? [{ name: 'Excel', extensions: ['xlsx'] }] : [],
      };
      const win = BrowserWindow.fromWebContents(e.sender);
      const picked =
        win !== null ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(picked.filePath, Buffer.from(bytes));
      console.log('[file] נשמר:', picked.filePath);
      return { ok: true, path: picked.filePath };
    } catch (err) {
      const msg = /** @type {Error} */ (err).message;
      console.error('[file] שמירה נכשלה:', msg);
      return { ok: false, error: msg };
    }
  });

  /**
   * חתימת משחק ל-EXE חדש — "חתום EXE" מתוך התוכנה עצמה, בלי שורת פקודה.
   *
   * בסיס החתימה: קודם כול מנסים את **הגרסה העדכנית** של המנוע מהמהדורה היציבה
   * (הורדה עם מטמון ETag), כדי שכל משחק שנחתם ייצא עם המנוע האחרון — גם אם
   * הכלי שבידי המשתמש ישן. אם אין רשת/ההורדה נכשלה — נופלים חזרה על ה-EXE
   * הנייד שרץ כרגע, שמשמש כבסיס בעצמו (בלי חותמת קודמת, אם יש).
   */
  ipcMain.handle('seal:create', async (e, zipBytes, config, suggested, opts) => {
    try {
      const selfPath = portableExePath();
      if (!app.isPackaged || selfPath === null) {
        return { ok: false, error: 'חתימה זמינה רק מהקובץ הנייד (SealEXE.exe / TriviaEngine-Portable.exe)' };
      }
      const name = String(suggested || 'משחק')
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 60);
      const picked = await dialog.showSaveDialog({
        title: 'שמירת EXE חתום',
        defaultPath: path.join(app.getPath('desktop'), `${name}.exe`),
        filters: [{ name: 'Windows EXE', extensions: ['exe'] }],
      });
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };

      const notify = (/** @type {object} */ p) => {
        if (!e.sender.isDestroyed()) e.sender.send('seal:progress', p);
      };
      let basePath = selfPath;
      let baseSource = 'self';
      if (!opts || opts.useLatest !== false) {
        const latest = await fetchLatestBase(notify);
        if (latest !== null) {
          basePath = latest;
          baseSource = 'latest';
        }
      }
      notify({ phase: 'writing' });
      const size = sealToFile(basePath, Buffer.from(zipBytes), config, picked.filePath);
      notify({ phase: 'done' });
      console.log('[seal] נוצר EXE חתום:', picked.filePath, `${(size / 1048576).toFixed(1)}MB`, `base=${baseSource}`);
      return { ok: true, path: picked.filePath, size, baseSource };
    } catch (err) {
      const msg = /** @type {Error} */ (err).message;
      console.error('[seal] חתימה נכשלה:', msg);
      return { ok: false, error: msg };
    }
  });

  /**
   * מצב החתימה של התוכנה הנוכחית:
   *   capable — אפשר לחתום ממנה (קובץ נייד ארוז שאינו חתום בעצמו).
   *   tool    — היא *כלי החתימה* עצמו (SealEXE.exe), ולא נגן משחקים.
   */
  ipcMain.handle('seal:mode', () => ({ capable: sealCapable(), tool: isSealerBuild() }));

  // פרוטוקול trivia-media:// — מגיש קבצי מדיה מהמטמון בדיסק בזרימה (net.fetch
  // על file:// תומך ב-Range, כך שחיפוש/דילוג בווידאו עובד) — רק המדיה המתנגנת
  // כרגע נטענת, לא הכול לזיכרון. עם הגנת traversal (safeRelPath + בדיקת prefix).
  // כל תשובה (גם שגיאה) יוצאת עם Access-Control-Allow-Origin — נגן הקריינות
  // מושך את הקטעים ב-fetch() מדף ‎file://‎ (ראו mediaScheme.cjs).
  const serveMedia = async (request) => {
    try {
      const url = new URL(request.url);
      const key = safeCacheKey(decodeURIComponent(url.hostname));
      const rel = safeRelPath(decodeURIComponent(url.pathname));
      if (rel === null) return new Response('forbidden', { status: 403 });
      const root = path.resolve(mediaCacheDir(key));
      const file = path.resolve(path.join(root, rel));
      if (file !== root && !file.startsWith(root + path.sep)) {
        return new Response('forbidden', { status: 403 });
      }
      if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
      // קובץ ישן/גלוי (מטמון מלפני ההצפנה) — מוגש כרגיל.
      if (!isEncryptedMedia(file)) return net.fetch(pathToFileURL(file).toString());

      // מדיה מוצפנת: מפענחים **רק את הטווח המבוקש**, בזיכרון, ומגישים. אין
      // בשום שלב קובץ מפוענח על הדיסק. תמיכת Range נשמרת, ולכן דילוג/חיפוש
      // בווידאו עובד והנגן לא מושך את כל הקובץ.
      const total = encryptedMediaSize(file);
      const type = mimeForPath(file);
      const range = request.headers.get('Range');
      const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
        if (Number.isNaN(start) || start > end || start >= total) {
          return new Response('range not satisfiable', {
            status: 416,
            headers: { 'Content-Range': `bytes */${total}` },
          });
        }
        const body = readEncryptedMediaRange(file, key, start, end);
        return new Response(body, {
          status: 206,
          headers: {
            'Content-Type': type,
            'Content-Length': String(body.length),
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
          },
        });
      }
      const body = readEncryptedMediaRange(file, key, 0, total - 1);
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': type,
          'Content-Length': String(body.length),
          'Accept-Ranges': 'bytes',
        },
      });
    } catch (err) {
      console.error('[media] הגשת מדיה נכשלה:', /** @type {Error} */ (err).message);
      return new Response('error', { status: 500 });
    }
  };
  protocol.handle('trivia-media', async (request) => withCors(await serveMedia(request)));
  // חילוץ מדיית ה-ZIP לדיסק (מצב זרימה) — מחזיר { cacheKey } או null.
  ipcMain.handle('media:extract', async (_e, bytes) => {
    try {
      return { cacheKey: await extractMediaCache(bytes) };
    } catch (err) {
      console.error('[media] חילוץ מדיה נכשל:', /** @type {Error} */ (err).message);
      return null;
    }
  });
  // טעינת משחק שמור/מוטבע *בלי* להעביר את ה-ZIP ל-renderer וחזרה: ה-main קורא
  // אותו ישירות מהדיסק (או מהמטען המוטבע), מחלץ, ומחזיר רק את data.json
  // ורשימת השמות — כמה עשרות KB במקום גיגה-בייטים בצינור.
  ipcMain.handle('game:loadSaved', async (_e, source) => {
    try {
      let bytes = null;
      let config = null;
      if (source === 'sealed') {
        if (sealedGame === null) return null;
        bytes = sealedGame.bytes;
        config = sealedGame.config;
      } else {
        if (isSealerBuild()) return null; // כלי החתימה אינו נגן — ראו game:getLast
        const zipPath = currentGameZipPath();
        if (!fs.existsSync(zipPath)) return null;
        bytes = fs.readFileSync(zipPath);
      }
      if (!bytes || bytes.length === 0) return null;
      const res = await extractGameToCache(bytes);
      if (res.dataPath === null || res.dataJson === '') return null;
      let name = '';
      try {
        name = String(JSON.parse(fs.readFileSync(lastGameMetaPath(), 'utf8')).name ?? '');
      } catch {
        /* אין מטא — שם ריק */
      }
      // החתימה נבדקת כאן, על data.json כפי שהוא בחבילה; במשחק סגור התצורה
      // שבסוף ה-EXE מצומצמת לתנאים החתומים.
      const checked = checkLoadedGame(res.dataJson);
      if (config !== null) return { ...res, config: checked.config ?? config, name, signature: checked.signature };
      // הקוד בספרייה — כך ה-renderer יודע איזה עותק על המסך (משחק שנשלח למחשב
      // מתעדכן רק כשהעותק שלו אינו מוצג).
      const code = lib.currentCode(userData());
      const extra = { ...(code !== null ? { code } : {}), signature: checked.signature };
      // משחק שנבנה במחשב — העורך מציג לו גם את הגדרת הרישיון.
      return lib.currentIsLocal(userData()) ? { ...res, ...extra, name, local: true } : { ...res, ...extra, name };
    } catch (err) {
      console.error('[game] טעינת משחק שמור נכשלה:', /** @type {Error} */ (err).message);
      return null;
    }
  });
  // החתימה של משחק שה-renderer טען בעצמו (קובץ ZIP מהדיסק, או המסלול האיטי
  // של משחק סגור): אותה בדיקה כמו ב-game:loadSaved, על הטקסט של data.json.
  ipcMain.handle('game:checkSignature', (_e, dataJson) => {
    if (typeof dataJson !== 'string' || dataJson === '') return null;
    const checked = checkLoadedGame(dataJson);
    return checked.config !== null ? { ...checked.signature, config: checked.config } : checked.signature;
  });
  // ניקוי מדיה זמנית מהדיסק. מזהה ריק/חסר = כל המטמון. לעולם לא נוגע
  // בגיבויים (backups/) או בקבצי התוצאות (reports/) — הם בתיקיות נפרדות.
  ipcMain.handle('media:clear', (_e, cacheKey) => {
    try {
      if (cacheKey) fs.rmSync(mediaCacheDir(cacheKey), { recursive: true, force: true });
      else fs.rmSync(mediaCacheRoot(), { recursive: true, force: true });
      return true;
    } catch (err) {
      console.error('[media] ניקוי מדיה נכשל:', /** @type {Error} */ (err).message);
      return false;
    }
  });
  // יציאה מהמשחק (סגירת ה-EXE) — נקרא אחרי אישור המשתמש ב-renderer.
  ipcMain.handle('app:quit', () => {
    app.quit();
  });

  // מסך המנחה: פתיחת החלון הנפרד + ממסר הודעות שליטה בין החלונות. משדרים רק
  // לחלונות *האחרים* (בלי הד לשולח) — כך התצוגה ומסך המנחה מדברים בלי לולאות.
  ipcMain.handle('host:open', () => {
    openHostWindow();
  });
  ipcMain.on('control:post', (e, msg) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && w.webContents.id !== e.sender.id) {
        w.webContents.send('control:msg', msg);
      }
    }
  });
  // שמירת קובץ מדיה שנוסף בעריכה חיה — לתוך מטמון המדיה של המשחק הנוכחי,
  // תחת _edits, ומוגש כ-trivia-media://. מחזיר את הכתובת או null.
  ipcMain.handle('media:addFile', (_e, name, bytes) => {
    try {
      if (!currentMediaCacheKey) return null;
      const raw = String(name || '');
      const ext = raw.includes('.') ? raw.split('.').pop() : '';
      const safeExt = ext && /^[a-z0-9]{1,5}$/i.test(ext) ? `.${ext.toLowerCase()}` : '';
      const file = `${crypto.randomUUID()}${safeExt}`;
      const dir = path.join(mediaCacheDir(currentMediaCacheKey), '_edits');
      fs.mkdirSync(dir, { recursive: true });
      // גם מדיה שנוספת בעריכה חיה נשמרת מוצפנת, כמו שאר המדיה.
      writeEncryptedMedia(path.join(dir, file), Buffer.from(bytes), currentMediaCacheKey);
      return `trivia-media://${currentMediaCacheKey}/_edits/${file}`;
    } catch (err) {
      console.error('[media] שמירת קובץ עריכה נכשלה:', /** @type {Error} */ (err).message);
      return null;
    }
  });
  // מעבר לתצוגה מורחבת (Windows) — הכלי המובנה DisplaySwitch.exe /extend.
  ipcMain.handle('display:extend', () => {
    if (process.platform !== 'win32') return;
    try {
      const p = spawn('DisplaySwitch.exe', ['/extend'], { windowsHide: true, stdio: 'ignore' });
      p.on('error', (err) => console.error('[display] הרחבת תצוגה נכשלה:', err.message));
    } catch (err) {
      console.error('[display] הרחבת תצוגה נכשלה:', /** @type {Error} */ (err).message);
    }
  });

  // ---- שליטה בחלון עצמו (EXE) ----
  // חלון המשחק נפתח במסך מלא בלי מסגרת, ולכן אין לו כפתורי מזעור/גרירה של
  // Windows. בלי הממשק הזה אי אפשר להזיז אותו למסך השני או למזער אותו —
  // וכפתור "מסך מלא" שב-UI השתמש ב-Fullscreen API של הדפדפן, שאינו מזיז
  // כלל את מצב החלון של Electron.
  ipcMain.handle('win:state', (e) => windowStateOf(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('win:setFullscreen', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win === null || win.isDestroyed()) return null;
    win.setFullScreen(on === true);
    return windowStateOf(win);
  });
  ipcMain.handle('win:minimize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win === null || win.isDestroyed()) return null;
    // ממוזער *ממסך מלא* חוזר בדרך כלל למסך מלא ומסתיר שוב את שורת המשימות —
    // יוצאים ממסך מלא קודם, כך שאחרי המזעור החלון ניתן לגרירה למסך השני.
    if (win.isFullScreen()) win.setFullScreen(false);
    win.minimize();
    return windowStateOf(win);
  });

  // קיצורי מקלדת גלובליים למפעיל
  globalShortcut.register('F11', () => {
    if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });
  // כלי הפיתוח נפתחים רק בפיתוח: בגרסה הארוזה הם היו מאפשרים לכל אחד לראות
  // את כתובות המדיה ואת קוד האפליקציה ולשמור אותם. (ניתן להפעיל במודע דרך
  // משתנה הסביבה TRIVIA_DEVTOOLS=1 לצורך אבחון בשטח.)
  if (DEV_RUN || process.env.TRIVIA_DEVTOOLS === '1') {
    globalShortcut.register('CommandOrControl+Shift+I', () => {
      mainWindow?.webContents.toggleDevTools();
    });
  }
  globalShortcut.register('CommandOrControl+Q', () => app.quit());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  clickerServer?.close();
  clickerServer = null;
  stopReceiver(); // סוגר את תוכנת הקליטה ביציאה מהמשחק
  rfLabResumeReceiver = false;
  stopRfLab(); // ואת רכיב הבדיקה, אם המסך נשאר פתוח
});

app.on('window-all-closed', () => {
  // גם ב-macOS נסגור — זו אפליקציית קיוסק לאירוע בודד
  app.quit();
});
