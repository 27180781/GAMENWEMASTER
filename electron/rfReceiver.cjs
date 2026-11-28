// @ts-check
/**
 * מסך «בדיקת ריסיברים»: רכיב הקליטה החדש rf-receiver.exe (native/rf-receiver,
 * על ספריית היצרן librf21x v399) רץ מוסתר, בלי חלון, ומדבר איתנו בשורות JSON
 * על stdin/stdout. כאן הצד של main: הפעלה, שליחת פקודות עם מספר בקשה (seq),
 * קבלת התשובות, והעברת האירועים (לחיצות, ריסיבר שנותק) ל-renderer.
 *
 * הדרך הרגילה של הלקוחות (RF317SocketForm ← פורט 8090 ← clickerServer.cjs)
 * אינה עוברת כאן ואינה משתנה. בזמן שהמסך פתוח main עוצר את RF317SocketForm,
 * כי שני רכיבים שקוראים מאותו ריסיבר USB גונבים זה מזה דיווחים.
 *
 * ההגנות של PR #159 / #133 בדרך הזו:
 *   • מזהה שלט בלתי-אפשרי (0, שלילי, מעל 9999 / RF317_MAX_ID) מסומן `bad` ואינו
 *     נספר כלחיצה. אין כאן רצף בתים בלי סמן (כל דיווח הוא שורה שלמה), ולכן אין
 *     "יישור" שיכול לזוז, אבל אותה בדיקה נשארת.
 *   • עותק אחד בלבד: לפני הפעלה נהרג עותק יתום מריצה שקרסה.
 *   • כל שגיאת spawn / יציאה נתפסת ואינה מפילה את main.
 */

const { spawn: nodeSpawn, spawnSync } = require('node:child_process');

const HELPER_EXE = 'rf-receiver.exe';
const MIN_KEYPAD_ID = 1;
const MAX_KEYPAD_ID = Number(process.env.RF317_MAX_ID) || 9999;
/** זמן מקסימלי לתשובה. פתיחת ריסיבר כוללת בדיקת 303S/305V ולוקחת כמה שניות. */
const REPLY_TIMEOUT_MS = 15000;

/**
 * מפרש שורת פלט אחת של הרכיב. שורה שאינה אובייקט JSON עם `ev` (למשל הדפסת
 * דיבאג של ספריית היצרן) מחזירה null.
 * @param {string} line
 * @returns {Record<string, unknown> | null}
 */
function parseHelperLine(line) {
  const text = line.trim();
  if (text === '' || text[0] !== '{') return null;
  try {
    const obj = JSON.parse(text);
    if (obj === null || typeof obj !== 'object' || typeof obj.ev !== 'string') return null;
    return obj;
  } catch {
    return null;
  }
}

/**
 * מפצל זרם טקסט לשורות שלמות. מחזיר את השורות ואת השארית (שורה שעוד לא הסתיימה).
 * @param {string} pending
 * @param {string} chunk
 * @returns {{ lines: string[], rest: string }}
 */
function splitLines(pending, chunk) {
  const all = (pending + chunk).split(/\r?\n/);
  const rest = all.pop() ?? '';
  return { lines: all, rest };
}

/**
 * האם מזהה השלט אפשרי (אותו כלל של clickerServer.cjs, PR #159).
 * @param {unknown} id
 */
function isValidKeypadId(id) {
  return (
    typeof id === 'number' && Number.isInteger(id) && id >= MIN_KEYPAD_ID && id <= MAX_KEYPAD_ID
  );
}

/**
 * @typedef {{
 *   exePath: string,
 *   cwd?: string,
 *   onEvent: (ev: Record<string, unknown>) => void,
 *   onState: (state: { running: boolean, version?: string | null, error?: string | null }) => void,
 *   spawn?: typeof nodeSpawn,
 *   killOrphans?: () => void,
 *   timeoutMs?: number,
 * }} HostOptions
 */

/**
 * מנהל תהליך אחד של rf-receiver.exe.
 * @param {HostOptions} opts
 */
function createRfReceiverHost(opts) {
  const spawn = opts.spawn ?? nodeSpawn;
  const timeoutMs = opts.timeoutMs ?? REPLY_TIMEOUT_MS;
  /** @type {import('node:child_process').ChildProcess | null} */
  let proc = null;
  let seq = 0;
  let buffer = '';
  /** @type {string | null} */
  let version = null;
  /** @type {Map<number, { resolve: (r: Record<string, unknown>) => void, timer: ReturnType<typeof setTimeout> }>} */
  const pending = new Map();
  /** @type {Promise<boolean> | null} */
  let readyWait = null;
  /** @type {((ok: boolean) => void) | null} */
  let readyResolve = null;

  function failAll(error) {
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.resolve({ ev: 'reply', ok: false, error });
    }
    pending.clear();
  }

  /** @param {Record<string, unknown>} ev */
  function handle(ev) {
    if (ev.ev === 'ready') {
      version = typeof ev.version === 'string' ? ev.version : null;
      opts.onState({ running: true, version, error: null });
      readyResolve?.(true);
      readyResolve = null;
      return;
    }
    if (ev.ev === 'reply') {
      const id = typeof ev.seq === 'number' ? ev.seq : null;
      const p = id !== null ? pending.get(id) : undefined;
      if (p !== undefined && id !== null) {
        clearTimeout(p.timer);
        pending.delete(id);
        p.resolve(ev);
      }
      return;
    }
    if (ev.ev === 'msg') {
      // לחיצה עם מזהה בלתי-אפשרי מסומנת — המסך מציג אותה בנפרד ולא סופר אותה.
      const keypad = ev.keypad;
      const isPress = ev.mtype === 2 || ev.mtype === 1;
      opts.onEvent({ ...ev, bad: isPress && !isValidKeypadId(keypad) });
      return;
    }
    opts.onEvent(ev);
  }

  /** @returns {Promise<boolean>} */
  function start() {
    if (proc !== null && proc.exitCode === null) return readyWait ?? Promise.resolve(true);
    try {
      opts.killOrphans?.();
    } catch {
      /* אין עותק קודם */
    }
    buffer = '';
    version = null;
    readyWait = new Promise((resolve) => {
      readyResolve = resolve;
    });
    try {
      const child = spawn(opts.exePath, [], {
        cwd: opts.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      proc = child;
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk) => {
        const { lines, rest } = splitLines(buffer, String(chunk));
        buffer = rest;
        for (const line of lines) {
          const ev = parseHelperLine(line);
          if (ev !== null) handle(ev);
        }
      });
      child.stderr?.on('data', () => {
        /* הדפסות של ספריית היצרן — לא בשימוש */
      });
      child.stdin?.on('error', () => {
        /* התהליך נסגר בזמן כתיבה — יטופל ב-exit */
      });
      child.on('error', (err) => {
        if (proc !== child) return;
        proc = null;
        failAll('helper failed to start');
        opts.onState({ running: false, version: null, error: err.message });
        readyResolve?.(false);
        readyResolve = null;
      });
      child.on('exit', (code) => {
        if (proc !== child) return;
        proc = null;
        failAll('helper exited');
        opts.onState({ running: false, version: null, error: code === 0 ? null : `exit ${code}` });
        readyResolve?.(false);
        readyResolve = null;
      });
    } catch (err) {
      proc = null;
      opts.onState({ running: false, version: null, error: /** @type {Error} */ (err).message });
      readyResolve?.(false);
      readyResolve = null;
    }
    return readyWait;
  }

  /**
   * שולח פקודה ומחכה לתשובה שלה. לעולם אינו זורק.
   * @param {Record<string, unknown>} cmd
   * @returns {Promise<Record<string, unknown>>}
   */
  function send(cmd) {
    const child = proc;
    if (child === null || child.stdin === null || child.exitCode !== null) {
      return Promise.resolve({ ev: 'reply', ok: false, error: 'helper not running' });
    }
    const id = ++seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve({ ev: 'reply', seq: id, ok: false, error: 'timeout' });
      }, timeoutMs);
      pending.set(id, { resolve, timer });
      try {
        child.stdin?.write(`${JSON.stringify({ ...cmd, seq: id })}\n`);
      } catch {
        clearTimeout(timer);
        pending.delete(id);
        resolve({ ev: 'reply', seq: id, ok: false, error: 'write failed' });
      }
    });
  }

  /** סוגר את הרכיב: quit, סגירת stdin (הרכיב יוצא כש-stdin נסגר), והריגה אחרי 2 שניות. */
  function stop() {
    const child = proc;
    if (child === null) return;
    proc = null;
    failAll('helper stopped');
    try {
      child.stdin?.write('{"cmd":"quit"}\n');
      child.stdin?.end();
    } catch {
      /* כבר נסגר */
    }
    const t = setTimeout(() => {
      try {
        if (child.exitCode === null) child.kill();
      } catch {
        /* כבר נסגר */
      }
    }, 2000);
    child.once('exit', () => clearTimeout(t));
    opts.onState({ running: false, version: null, error: null });
  }

  return {
    start,
    send,
    stop,
    isRunning: () => proc !== null && proc.exitCode === null,
    version: () => version,
  };
}

/** הורג עותק יתום של הרכיב (Windows בלבד). */
function killOrphanHelpers() {
  if (process.platform !== 'win32') return;
  spawnSync('taskkill', ['/IM', HELPER_EXE, '/F', '/T'], {
    windowsHide: true,
    stdio: 'ignore',
    timeout: 3000,
  });
}

/** הפקודות שה-renderer רשאי לשלוח (כל השאר נדחה ב-main). */
const ALLOWED_COMMANDS = new Set([
  'list',
  'open',
  'close',
  'start',
  'stop',
  'setId',
  'direct',
  'readSn',
  'writeSn',
  'resetSn',
]);

module.exports = {
  HELPER_EXE,
  MAX_KEYPAD_ID,
  ALLOWED_COMMANDS,
  parseHelperLine,
  splitLines,
  isValidKeypadId,
  createRfReceiverHost,
  killOrphanHelpers,
};
