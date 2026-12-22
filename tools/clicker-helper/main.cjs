// @ts-check
/**
 * «עוזר השלטים» — נקודת הכניסה. נארז ל-ClickerHelper.exe אחד (Node SEA, ראו
 * build.mjs ו-README.md), בלי חלון ובלי מסוף:
 *
 *   ClickerHelper.exe               הורדה: מתקין (או מעדכן), מפעיל ומודיע
 *   ClickerHelper.exe --background  מההפעלה האוטומטית: רץ ברקע ומחכה לדפדפן
 *   ClickerHelper.exe --uninstall   מסיר את ההפעלה האוטומטית ועוצר
 *
 * העוזר מאזין ל-ws://127.0.0.1:27181/clickers, פותח את הריסיברים רק כשמשחק
 * בדפדפן ביקש, ומעביר את הלחיצות (protocol.cjs). כל מה שהוא עושה נרשם ביומן
 * helper.log ליד הקובץ המותקן.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const protocol = require('./protocol.cjs');
const install = require('./install.cjs');
const { startWsServer } = require('./wsServer.cjs');
const { createClickerHelper } = require('./helper.cjs');
const rfReceiver = require('../../electron/rfReceiver.cjs');
const rfGameBridge = require('../../electron/rfGameBridge.cjs');

/** מוחלף בבנייה (build.mjs). */
const VERSION = typeof process.env.CLICKER_HELPER_VERSION === 'string' ? process.env.CLICKER_HELPER_VERSION : '__HELPER_VERSION__';

const args = process.argv.slice(2);
// מחוץ ל-Windows (פיתוח ובדיקות) — תיקייה בבית המשתמש.
const dir =
  process.platform === 'win32' ? install.installDir(process.env) : path.join(require('node:os').homedir(), '.havaya-clicker-helper');
const logFile = path.join(dir, 'helper.log');

/** @param {string} msg */
function log(msg) {
  const line = `${new Date().toISOString()} ${msg}\n`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    // יומן קטן: מעל 1MB מתחילים מחדש.
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1048576) fs.writeFileSync(logFile, '');
    fs.appendFileSync(logFile, line);
  } catch {
    /* אין איפה לכתוב — ממשיכים */
  }
}

/** @param {string} cmd @param {string[]} a */
function run(cmd, a) {
  try {
    return spawnSync(cmd, a, { windowsHide: true, stdio: 'ignore', timeout: 15000 }).status === 0;
  } catch {
    return false;
  }
}

/** rf-receiver.exe נפרס מתוך הקובץ (נכס של ה-SEA) לתיקיית ההתקנה. */
function extractReceiver() {
  const target = path.join(dir, rfReceiver.HELPER_EXE);
  /** @type {Buffer | null} */
  let data = null;
  try {
    const sea = require('node:sea');
    if (sea.isSea()) data = Buffer.from(sea.getAsset(rfReceiver.HELPER_EXE));
  } catch {
    /* לא ארוז — הרצה מהריפו */
  }
  if (data === null) {
    const dev = path.join(__dirname, '..', '..', 'electron', 'receiver', rfReceiver.HELPER_EXE);
    // הרצה מהריפו: הרכיב שבתיקיית electron. בלעדיו העוזר עדיין עולה ועונה,
    // והקליטה תדווח שאין ריסיבר.
    if (!fs.existsSync(dev)) log('rf-receiver.exe חסר — הקליטה לא תעבוד');
    return path.dirname(dev);
  }
  fs.mkdirSync(dir, { recursive: true });
  const same = fs.existsSync(target) && fs.statSync(target).size === data.length && fs.readFileSync(target).equals(data);
  if (!same) fs.writeFileSync(target, data);
  return dir;
}

/** @param {string} receiverDir */
function killOwnReceivers(receiverDir) {
  if (process.platform !== 'win32') return;
  const exe = path.join(receiverDir, rfReceiver.HELPER_EXE).replace(/'/g, "''");
  const script = `Get-Process -Name 'rf-receiver' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${exe}' } | Stop-Process -Force`;
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
}

/** עוצר עותקים אחרים שרצים (עדכון), חוץ מזה. */
function stopOtherCopies() {
  run('taskkill', ['/F', '/IM', install.EXE_NAME, '/FI', `PID ne ${process.pid}`]);
}

function doInstall() {
  log(`התקנה ${VERSION} מ-${process.execPath}`);
  fs.mkdirSync(dir, { recursive: true });
  stopOtherCopies();
  const target = path.join(dir, install.EXE_NAME);
  // אחרי taskkill הקובץ עשוי להיות נעול לרגע.
  let copied = false;
  for (let i = 0; i < 10 && !copied; i++) {
    try {
      fs.copyFileSync(process.execPath, target);
      copied = true;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    }
  }
  if (!copied) throw new Error('לא הצלחתי להעתיק את הקובץ לתיקיית ההתקנה');
  run('reg', install.regAddArgs(dir));
  spawn(target, [install.BACKGROUND_FLAG], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  spawn('powershell.exe', install.messageBoxArgs(install.INSTALLED_TITLE, install.INSTALLED_TEXT), {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref();
}

function doUninstall() {
  log('הסרה');
  run('reg', install.regDeleteArgs());
  stopOtherCopies();
}

async function serve() {
  const receiverDir = extractReceiver();
  /** @type {ReturnType<typeof rfGameBridge.createRfGameBridge> | null} */
  let bridge = null;
  const helper = createClickerHelper({
    version: VERSION,
    config: rfGameBridge.DEFAULT_CONFIG,
    log,
    createBridge: (events) => {
      const host = rfReceiver.createRfReceiverHost({
        exePath: path.join(receiverDir, rfReceiver.HELPER_EXE),
        cwd: receiverDir,
        // רק עותק יתום *שלנו* (מהתיקייה של העוזר): rf-receiver.exe של תוכנת
        // ההפעלה, אם היא פתוחה עם משחק, לא נוגעים בו.
        killOrphans: () => killOwnReceivers(receiverDir),
        onEvent: (ev) => bridge?.handleEvent(ev),
        onState: (state) => {
          if (!state.running && state.error) bridge?.helperExited(rfGameBridge.DEFAULT_CONFIG);
        },
      });
      bridge = rfGameBridge.createRfGameBridge({
        host,
        onKey: events.onKey,
        onStatus: events.onStatus,
        onClient: events.onClient,
        onFallback: events.onFallback,
        log,
      });
      const b = bridge;
      return { start: (cfg) => b.start(/** @type {any} */ (cfg)), stop: () => b.stop(), isActive: () => b.isActive() };
    },
  });
  try {
    await startWsServer({
      port: protocol.PORT,
      path: protocol.PATH,
      allowOrigin: protocol.allowOrigin,
      allowHost: protocol.allowHost,
      onConnection: helper.onConnection,
      log,
      onHttp: (req, res) => {
        // בדיקה ידנית: http://127.0.0.1:27181/ בדפדפן.
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`עוזר השלטים פועל · גרסה ${VERSION}\n`);
        void req;
      },
    });
  } catch (err) {
    // הפורט תפוס: עותק אחר כבר רץ.
    log(`לא עולה: ${/** @type {Error} */ (err).message}`);
    process.exit(0);
  }
  log(`עוזר השלטים ${VERSION} מאזין ב-127.0.0.1:${protocol.PORT}`);
  const quit = () => {
    helper.shutdown();
    process.exit(0);
  };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
}

async function main() {
  if (args.includes('--uninstall')) return doUninstall();
  const packaged = (() => {
    try {
      return require('node:sea').isSea();
    } catch {
      return false;
    }
  })();
  // ‎--background‎ (רשומת ההפעלה, ובדיקת העשן) תמיד רק רץ; בלי דגל — קובץ שהורד מתקין את עצמו.
  if (packaged && process.platform === 'win32' && !args.includes(install.BACKGROUND_FLAG) && !install.isInstalledCopy(process.execPath, dir)) {
    return doInstall();
  }
  return serve();
}

main().catch((err) => {
  log(`שגיאה: ${/** @type {Error} */ (err).stack ?? String(err)}`);
  process.exit(1);
});
