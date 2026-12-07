// @ts-check
/**
 * הבדיקה מול מערכת יצירת המשחקים (פונקציית offline-device): "אני מחשב X, אלה
 * המשחקים שאצלי — מה שויך אליי?". התשובה היא רשימת המשחקים ששויכו למחשב, לכל
 * אחד קוד הקליקרים שלו והגרסה של החבילה שהקוד הזה מוריד. כשהגרסה שונה ממה
 * שבמחשב — יש עדכון.
 *
 * הרשת מוזרקת (post), כדי שהלוגיקה תיבדק בלי Electron — ראו
 * tests/deviceSync.test.ts. מה עושים עם התשובה מחליט ה-renderer
 * (src/app/devicePlan.ts), כי רק הוא יודע מה מוצג עכשיו על המסך.
 *
 * באותה בדיקה עוברים גם קובצי המשחק שאין להם חתימה (gameSignature.cjs): כמה
 * כאלה במחשב (`unsignedGames`, שהמנהל רואה), ואילו מהם לחתום (`sign`). החתימות
 * חוזרות ב-`signatures`, ואת המתג «לחייב חתימה» התשובה שומרת במחשב.
 *
 * «איפוס קוד הגישה»: כשהמנהל ביקש איפוס, התשובה נושאת `device.gateReset` (מזהה
 * הבקשה). מזהה שהמחשב עוד לא ביצע מאפס את קוד הגישה פעם אחת (deps.resetGate),
 * והמזהה נשמר ונשלח בבדיקות הבאות (`gateReset`), כאישור למנהל.
 */
const identity = require('./deviceIdentity.cjs');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_-]{1,32}$/;
const CONTENT = /^[0-9a-f]{64}$/;
const MAX_GAMES = 200;
/** השרת מחזיר לכל היותר MAX_SIGN; השאר נזרק. */
const MAX_SIGNATURES = 20;
const DEFAULT_POLL_SECONDS = 600;

/**
 * @typedef {{
 *   gameId: string,
 *   name: string,
 *   code: string | null,
 *   version: string | null,
 *   expiresAt: string | null,
 *   reason?: 'no_license' | 'unavailable',
 * }} DeviceGame
 * @typedef {{
 *   id: string,
 *   name: string | null,
 *   pendingName: string | null,
 *   registered: boolean,
 *   permissions: import('./deviceIdentity.cjs').Permissions,
 *   blocked: boolean,
 * }} PublicDevice
 * @typedef {{ status: number, body: unknown }} PostResult
 * @typedef {import('./gameSignature.cjs').SignResult} SignResult
 * @typedef {(
 *   | {
 *       state: 'ok',
 *       device: PublicDevice,
 *       games: DeviceGame[],
 *       pollSeconds: number,
 *       blockChanged: boolean,
 *       multiReceiversChanged: boolean | null,
 *       gateResetApplied: boolean,
 *       signatures: SignResult[],
 *     }
 *   | { state: 'offline' | 'busy' | 'unavailable' | 'error', device: PublicDevice, error?: string }
 * )} SyncResult
 * blockChanged: ההשבתה השתנתה בתשובה הזו, ולכן מה שהמחשב דיווח בבקשה כבר אינו
 * נכון — כדאי לבדוק שוב בקרוב, כדי שהמנהל יראה שהמחשב קיבל את השינוי.
 * gateResetApplied: קוד הגישה אופס בתשובה הזו (ואז גם כדאי לבדוק שוב בקרוב).
 */

/** בלי הסוד — זה מה שיוצא מהתהליך הראשי ל-renderer. @param {import('./deviceIdentity.cjs').Device} d */
function publicDevice(d) {
  return {
    id: d.id,
    name: d.name,
    pendingName: d.pendingName,
    registered: d.registered,
    permissions: { ...d.permissions },
    blocked: d.blocked === true,
  };
}

/**
 * מה במחשב: לכל משחק מהמערכת (gameId), הגרסה של העותק החדש ביותר שלו.
 * @param {{ gameId?: string | null, version?: string | null, savedAt?: number, local?: boolean }[]} library
 * @returns {{ gameId: string, version: string | null }[]}
 */
function haveFromLibrary(library) {
  /** @type {Map<string, { version: string | null, savedAt: number }>} */
  const newest = new Map();
  for (const g of library) {
    if (g.local === true || typeof g.gameId !== 'string' || !UUID.test(g.gameId)) continue;
    const id = g.gameId.toLowerCase();
    const savedAt = Number(g.savedAt) || 0;
    const prev = newest.get(id);
    if (prev === undefined || savedAt > prev.savedAt) {
      newest.set(id, { version: typeof g.version === 'string' ? g.version : null, savedAt });
    }
  }
  return [...newest].map(([gameId, v]) => ({ gameId, version: v.version }));
}

/**
 * התשובה מהשרת עוברת סינון לפני שהיא נוגעת בדיסק: קוד שאינו תקין כשם קובץ
 * אינו מגיע להורדה.
 * @param {unknown} raw
 * @returns {DeviceGame[]}
 */
function cleanGames(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {DeviceGame[]} */
  const out = [];
  const seen = new Set();
  for (const item of raw.slice(0, MAX_GAMES)) {
    if (item === null || typeof item !== 'object') continue;
    const g = /** @type {Record<string, unknown>} */ (item);
    if (typeof g.gameId !== 'string' || !UUID.test(g.gameId)) continue;
    const gameId = g.gameId.toLowerCase();
    if (seen.has(gameId)) continue;
    seen.add(gameId);
    const code = typeof g.code === 'string' && CODE.test(g.code) ? g.code : null;
    const version = typeof g.version === 'string' && g.version.length <= 64 ? g.version : null;
    const base = {
      gameId,
      name: typeof g.name === 'string' ? g.name.slice(0, 200) : '',
      expiresAt: typeof g.expiresAt === 'string' ? g.expiresAt : null,
    };
    if (code === null || version === null) {
      out.push({ ...base, code: null, version: null, reason: g.reason === 'unavailable' ? 'unavailable' : 'no_license' });
    } else {
      out.push({ ...base, code, version });
    }
  }
  return out;
}

/**
 * החתימות שחזרו לקבצים שנשלחו לחתימה, אחרי סינון. מה נשמר מהן מחליט
 * gameSignature.applySignatures, שבודק כל אחת מול המפתחות שבתוכנה.
 * @param {unknown} raw
 * @returns {SignResult[]}
 */
function cleanSignatures(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {SignResult[]} */
  const out = [];
  for (const item of raw.slice(0, MAX_SIGNATURES)) {
    if (item === null || typeof item !== 'object') continue;
    const r = /** @type {Record<string, unknown>} */ (item);
    if (typeof r.gameId !== 'string' || !UUID.test(r.gameId)) continue;
    if (typeof r.content !== 'string' || !CONTENT.test(r.content)) continue;
    const base = { gameId: r.gameId.toLowerCase(), content: r.content };
    if (r.signature !== null && typeof r.signature === 'object' && !Array.isArray(r.signature)) {
      out.push({ ...base, signature: /** @type {Record<string, unknown>} */ (r.signature) });
    } else if (typeof r.reason === 'string') {
      out.push({ ...base, reason: r.reason.slice(0, 40) });
    }
  }
  return out;
}

/** @param {unknown} v */
function pollSeconds(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 60 && n <= 86400 ? Math.round(n) : DEFAULT_POLL_SECONDS;
}

/**
 * @param {{
 *   userData: string,
 *   post: (body: Record<string, unknown>) => Promise<PostResult>,
 *   have: { gameId: string, version: string | null }[],
 *   unsignedGames?: number | null,
 *   sign?: import('./gameSignature.cjs').SignRequest[],
 *   appVersion?: string,
 *   hostname?: string,
 *   platform?: string,
 *   rand?: import('./deviceIdentity.cjs').Random,
 *   resetGate?: () => boolean,
 * }} deps
 * unsignedGames / sign: מ-gameSignature.surveyFiles. חסרים — לא נשלחים (גרסה
 * בלי מפתחות מוטבעים, שבה כל קובץ נראה "בלי חתימה").
 * resetGate: מוחק את קוד הגישה (gameGate.resetGate); true = הצליח. חסר — בקשת
 * איפוס אינה מבוצעת ואינה נרשמת כמבוצעת.
 * @returns {Promise<SyncResult>}
 */
async function syncDevice(deps) {
  const { userData, post, have, unsignedGames, sign, appVersion, hostname, platform, rand, resetGate } = deps;
  let conflicts = 0;
  for (;;) {
    const device = identity.loadDevice(userData, rand);
    const sentPending = device.pendingName;
    /** @type {PostResult} */
    let res;
    try {
      res = await post({
        action: 'sync',
        deviceId: device.id,
        secret: device.secret,
        hostname,
        appVersion,
        platform,
        have,
        // מה שהמחשב מחזיק עכשיו — כך המנהל רואה אם ההשבתה (או הביטול שלה) כבר הגיעה.
        blocked: device.blocked,
        // השם נשלח רק כשהוקלד כאן; בלעדיו השרת שומר את השם שלו.
        ...(typeof sentPending === 'string' ? { name: sentPending } : {}),
        ...(typeof unsignedGames === 'number' ? { unsignedGames } : {}),
        ...(Array.isArray(sign) && sign.length > 0 ? { sign } : {}),
        // בקשת איפוס הקוד האחרונה שבוצעה כאן — האישור שהמנהל רואה.
        ...(device.gateReset !== null ? { gateReset: device.gateReset } : {}),
      });
    } catch (err) {
      return { state: 'offline', device: publicDevice(device), error: /** @type {Error} */ (err).message };
    }
    const body = /** @type {Record<string, unknown> | null} */ (res.body !== null && typeof res.body === 'object' ? res.body : null);
    if (res.status === 200 && body?.ok === true) {
      let updated = identity.applyServerAnswer(userData, device.id, sentPending, body.device, body.requireSignedGames);
      const askedReset = identity.cleanGateReset(
        body.device !== null && typeof body.device === 'object'
          ? /** @type {Record<string, unknown>} */ (body.device).gateReset
          : null,
      );
      let gateResetApplied = false;
      if (askedReset !== null && askedReset !== updated.gateReset && typeof resetGate === 'function') {
        let ok = false;
        try {
          ok = resetGate() === true;
        } catch {
          ok = false;
        }
        // נשמר רק אחרי שהאיפוס הצליח; אחרת הבדיקה הבאה תנסה שוב.
        if (ok) {
          updated = identity.setGateReset(userData, device.id, askedReset);
          gateResetApplied = true;
        }
      }
      return {
        state: 'ok',
        device: publicDevice(updated),
        // מחשב מושבת אינו מוריד דבר, גם אם שרת כלשהו שלח לו משחקים.
        games: updated.blocked ? [] : cleanGames(body.games),
        pollSeconds: pollSeconds(body.pollSeconds),
        blockChanged: updated.blocked !== device.blocked,
        // «התחבר לרסיברים מרובים» שהמערכת שינתה מאז הבדיקה הקודמת (null = לא השתנה).
        multiReceiversChanged:
          updated.multiReceivers !== null && updated.multiReceivers !== device.multiReceivers ? updated.multiReceivers : null,
        gateResetApplied,
        signatures: cleanSignatures(body.signatures),
      };
    }
    if (res.status === 409 && conflicts === 0) {
      // המספר תפוס במחשב אחר — מגרילים מספר חדש ומנסים פעם אחת נוספת.
      conflicts += 1;
      identity.regenerateDevice(userData, device, rand);
      continue;
    }
    if (res.status === 429) return { state: 'busy', device: publicDevice(device) };
    // 404 = הפונקציה עוד לא קיימת בשרת (תוכנה חדשה מול שרת ישן) — אין מה להציג.
    if (res.status === 404) return { state: 'unavailable', device: publicDevice(device) };
    const message = typeof body?.error === 'string' ? body.error : '';
    return { state: 'error', device: publicDevice(device), error: `HTTP ${res.status}${message ? `: ${message}` : ''}` };
  }
}

module.exports = { syncDevice, haveFromLibrary, cleanGames, cleanSignatures, publicDevice, DEFAULT_POLL_SECONDS };
