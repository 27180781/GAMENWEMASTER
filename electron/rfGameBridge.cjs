// @ts-check
/**
 * «הרכיב החדש במשחק»: במחשב שבחר בזה במסך «בדיקת ריסיברים», המשחק קולט את
 * השלטים דרך rf-receiver.exe (electron/rfReceiver.cjs) במקום RF317SocketForm
 * ופורט 8090. הגשר פותח את הריסיברים שנשמרו (סוג, טווח, כניסת USB ו-SN),
 * מתחיל קליטה במצב «שאלה רגילה» (Single, כל הכפתורים), ומוסר למשחק בדיוק את
 * האותות של הרכיב הישן:
 *   • לחיצה  → { type: 'key', button, remoteId }  (A=1 … H=8; F «אצבע» = G = 7,
 *               כמו 7 של RF317SocketForm, שהמשחק הופך ל-0).
 *   • ריסיבר → { type: 'status', code, status }  (9 connected · 10 disconnected ·
 *               11 connecting · 12 not_connected).
 *   • הרכיב  → onClient(true/false), כמו התחברות RF317SocketForm לסוקט.
 *
 * בלי ריסיברים שמורים (slots ריק) — חיבור אוטומטי: כל ריסיבר שמחובר למחשב נפתח
 * כ-219/317 בטווח 1–650 (AUTO_SLOT), גם אם חובר באמצע המשחק, עד 8.
 *
 * «התחבר לרסיברים מרובים» (`multi`, בקשת נסים 2026-12-07; ברירת מחדל דולק): דולק =
 * כל הריסיברים שמחוברים נפתחים יחד, גם מסוגים שונים (317 ו-237 נקראים אותו דבר, עם
 * SN שונים, ולכן כל שלט מגיע מריסיבר אחד בלבד). כבוי = ריסיבר אחד בלבד: כל עוד אחד
 * פתוח, השאר לא נפתחים, וכשהוא נותק נפתח הבא. נקבע במסך «בדיקת ריסיברים» או מהמערכת
 * (offline_devices.multi_receivers, דרך בדיקת המחשב). כמה ריסיברים פתוחים מגיע
 * למשחק בשדה `receivers` של אות הסטטוס.
 *
 * רשת ביטחון: אם הרכיב לא עולה (FALLBACK_START_FAILS פעמים ברצף), או שיש ריסיבר
 * מחובר וכל פתיחה שלו נכשלת (FALLBACK_OPEN_FAILS ברצף, ושום ריסיבר לא פתוח),
 * או שהרכיב קרס FALLBACK_CRASHES פעמים בתוך FALLBACK_CRASH_WINDOW_MS, הגשר נעצר
 * וקורא ל-onFallback, ו-main חוזר ל-RF317SocketForm עד סוף ההפעלה.
 *
 * חזרה אחרי ניתוק, באותם כללים של מסך הבדיקה: אותה כניסת USB, אחר כך אותו SN,
 * ואחר כך «ניחוש» כשבדיוק ריסיבר שמור אחד חסר ובדיוק ריסיבר חדש אחד הופיע (לא
 * כשה-SN של שניהם ידוע ושונה). ההגנה של PR #159: מזהה שלט בלתי-אפשרי, או מחוץ
 * לטווח שהריסיבר נפתח איתו, לא מגיע למשחק.
 */

const { isValidKeypadId } = require('./rfReceiver.cjs');

const POLL_MS = 2000;
/** אחרי שהרכיב נפל באמצע משחק: ניסיון הפעלה חוזר. */
const RESTART_MS = 3000;
/** מצב «שאלה רגילה»: 10 אפשרויות = כל הכפתורים, כולל F. */
const QUIZ_SINGLE = { quiz: 2, p1: 10, p2: -1, newQuiz: 1 };

/** חריץ של חיבור אוטומטי. */
const AUTO_SLOT = Object.freeze({ type: 3, min: 1, max: 650, path: null, sn: null });
const MAX_SLOTS = 8;
const FALLBACK_START_FAILS = 2;
const FALLBACK_OPEN_FAILS = 3;
/** הרכיב קרס FALLBACK_CRASHES פעמים בתוך FALLBACK_CRASH_WINDOW_MS. */
const FALLBACK_CRASHES = 3;
const FALLBACK_CRASH_WINDOW_MS = 5 * 60 * 1000;

const STATUS_CODES = { connected: 9, disconnected: 10, connecting: 11, not_connected: 12 };

/**
 * @typedef {{ type: number, min: number, max: number, path: string | null, sn: string | null, skip305?: boolean }} SavedSlot
 * @typedef {{ enabled: boolean, multi: boolean, slots: SavedSlot[] }} RfGameConfig
 */

/**
 * האות מה-SDK → מספר הכפתור בפרוטוקול של הרכיב הישן. מחוץ ל-1..8 → null.
 * @param {unknown} data
 * @returns {number | null}
 */
function letterToButton(data) {
  if (typeof data !== 'string' || data.length !== 1) return null;
  const n = data.charCodeAt(0) - 64;
  return n >= 1 && n <= 8 ? n : null;
}

/**
 * קורא הגדרה שמורה בזהירות: כל דבר לא תקין → כבוי / נזרק.
 * @param {unknown} raw
 * @returns {RfGameConfig}
 */
function normalizeConfig(raw) {
  const obj = raw !== null && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
  /** @type {SavedSlot[]} */
  const slots = [];
  if (Array.isArray(obj.slots)) {
    for (const s of obj.slots.slice(0, 8)) {
      if (s === null || typeof s !== 'object') continue;
      const r = /** @type {Record<string, unknown>} */ (s);
      const type = Number(r.type);
      const min = Number(r.min);
      const max = Number(r.max);
      if (!Number.isInteger(type) || type < 1 || type > 10) continue;
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 9999) continue;
      slots.push({
        type,
        min,
        max,
        path: typeof r.path === 'string' && r.path !== '' ? r.path : null,
        sn: typeof r.sn === 'string' && r.sn !== '' ? r.sn : null,
        ...(type === 3 && r.skip305 === true ? { skip305: true } : {}),
      });
    }
  }
  // דולק בלי חריצים = חיבור אוטומטי. ברירת המחדל דולק: רק false מפורש מכבה (גם ב-multi).
  return { enabled: obj.enabled !== false, multi: obj.multi !== false, slots };
}

/** בלי בחירה שמורה: הרכיב החדש, חיבור אוטומטי לכל הריסיברים. */
const DEFAULT_CONFIG = Object.freeze({ enabled: true, multi: true, slots: Object.freeze([]) });

/**
 * לכל חריץ סגור — איזה ריסיבר פנוי לפתוח בו.
 * @param {{ id: string, path: string | null, sn: string | null }[]} closed
 * @param {{ path: string, sn: string | null }[]} free
 * @returns {{ id: string, path: string, via: 'port' | 'sn' | 'guess' | 'first' }[]}
 */
function planOpen(closed, free) {
  /** @type {{ id: string, path: string, via: 'port' | 'sn' | 'guess' | 'first' }[]} */
  const out = [];
  const slotsLeft = new Set(closed.map((s) => s.id));
  const paths = new Set(free.map((f) => f.path));
  for (const s of closed) {
    if (s.path !== null && paths.has(s.path)) {
      out.push({ id: s.id, path: s.path, via: 'port' });
      slotsLeft.delete(s.id);
      paths.delete(s.path);
    }
  }
  for (const s of closed) {
    if (!slotsLeft.has(s.id) || s.sn === null) continue;
    const f = free.find((x) => paths.has(x.path) && x.sn === s.sn);
    if (f === undefined) continue;
    out.push({ id: s.id, path: f.path, via: 'sn' });
    slotsLeft.delete(s.id);
    paths.delete(f.path);
  }
  const left = closed.filter((s) => slotsLeft.has(s.id));
  if (left.length === 1 && paths.size === 1) {
    const s = left[0];
    const [path] = [...paths];
    const f = free.find((x) => x.path === path);
    const differs = s.sn !== null && f !== undefined && f.sn !== null && f.sn !== s.sn;
    // חריץ שמעולם לא נפתח בכניסה ידועה (נשמר בלי נתיב) — הריסיבר היחיד הוא שלו.
    if (!differs) out.push({ id: s.id, path, via: s.path === null ? 'first' : 'guess' });
  }
  return out;
}

/**
 * @param {{
 *   host: { start: () => Promise<boolean>, stop: () => void, isRunning: () => boolean,
 *           send: (cmd: Record<string, unknown>) => Promise<Record<string, unknown>> },
 *   onKey: (ev: { type: 'key', button: number, remoteId: number }) => void,
 *   onStatus: (ev: { type: 'status', code: number, status: string }) => void,
 *   onClient: (connected: boolean) => void,
 *   log?: (msg: string) => void,
 *   onFallback?: (reason: string) => void,
 *   now?: () => number,
 *   setInterval?: typeof setInterval,
 *   clearInterval?: typeof clearInterval,
 *   setTimeout?: typeof setTimeout,
 * }} opts
 */
function createRfGameBridge(opts) {
  const log = opts.log ?? (() => {});
  const setI = opts.setInterval ?? setInterval;
  const clearI = opts.clearInterval ?? clearInterval;
  const setT = opts.setTimeout ?? setTimeout;
  /** @type {{ id: string, cfg: SavedSlot, path: string | null, sn: string | null, open: boolean, snTried?: boolean }[]} */
  let slots = [];
  /** חיבור אוטומטי: החריצים נוצרים לפי הריסיברים שמחוברים. */
  let auto = false;
  /** «התחבר לרסיברים מרובים»: כבוי = ריסיבר אחד פתוח לכל היותר. */
  let multi = true;
  /** עוד ריסיבר מותר להיפתח. */
  const mayOpenAnother = () => multi || !slots.some((s) => s.open);
  /** רשת ביטחון: כישלונות ברצף. */
  let startFails = 0;
  let openFails = 0;
  /** @type {number[]} */
  let crashes = [];
  const now = opts.now ?? Date.now;

  /** @param {string} reason */
  function fallBack(reason) {
    if (!active) return;
    log(`[rf-game] חוזר לרכיב הישן: ${reason}`);
    stop();
    opts.onFallback?.(reason);
  }
  let active = false;
  let scanning = false;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  /** @type {string | null} */
  let lastStatus = null;
  let lastCount = -1;
  /** SN שנקרא לכל נתיב USB פנוי (null = נקרא ולא הצליח). */
  /** @type {Map<string, string | null>} */
  const snByPath = new Map();

  /** @param {string} status */
  function setStatus(status) {
    const receivers = slots.filter((s) => s.open).length;
    if (status === lastStatus && receivers === lastCount) return;
    lastStatus = status;
    lastCount = receivers;
    opts.onStatus({
      type: 'status',
      code: STATUS_CODES[/** @type {keyof typeof STATUS_CODES} */ (status)],
      status,
      receivers,
    });
  }

  function updateStatus(receiversSeen) {
    if (slots.some((s) => s.open)) setStatus('connected');
    else if (receiversSeen > 0) setStatus('connecting');
    else setStatus('disconnected');
  }

  async function scan() {
    if (!active || scanning) return;
    scanning = true;
    try {
      const r = await opts.host.send({ cmd: 'list' });
      if (!active) return;
      const devices = r.ok === true && Array.isArray(r.devices) ? r.devices : [];
      const receivers = devices.filter((d) => d && d.receiver === true);
      const present = new Set(receivers.map((d) => String(d.path)));
      for (const p of [...snByPath.keys()]) if (!present.has(p)) snByPath.delete(p);
      const free = receivers.filter((d) => d.rid === undefined).map((d) => String(d.path));
      if (auto) {
        // כל ריסיבר פנוי: לחריץ שהיה בכניסה הזו, אחר כך לחריץ סגור אחר, ואחר כך לחריץ חדש.
        for (const p of free) {
          if (!active) return;
          if (!mayOpenAnother()) break;
          let slot = slots.find((s) => !s.open && s.path === p) ?? slots.find((s) => !s.open);
          if (slot === undefined && slots.length < MAX_SLOTS) {
            slot = { id: `g${slots.length + 1}`, cfg: { ...AUTO_SLOT }, path: null, sn: null, open: false };
            slots.push(slot);
          }
          if (slot !== undefined) await openSlot(slot, p, slot.path === p ? 'port' : 'auto');
        }
        updateStatus(receivers.length);
        return;
      }
      const closed = slots.filter((s) => !s.open);
      if (closed.length > 0 && free.length > 0) {
        // SN נדרש רק כשיש חריץ שזוכר SN ואין לו את הכניסה שלו.
        const needSn = closed.some((s) => s.sn !== null && (s.path === null || !free.includes(s.path)));
        if (needSn) {
          for (const p of free) {
            if (snByPath.has(p)) continue;
            const s = await opts.host.send({ cmd: 'readSn', path: p, type: 3 });
            snByPath.set(p, s.ok === true && typeof s.sn === 'string' ? s.sn : null);
          }
        }
        const plan = planOpen(
          closed.map((s) => ({ id: s.id, path: s.path, sn: s.sn })),
          free.map((p) => ({ path: p, sn: snByPath.get(p) ?? null })),
        );
        for (const m of plan) {
          if (!mayOpenAnother()) break;
          const slot = slots.find((s) => s.id === m.id);
          if (slot && active) await openSlot(slot, m.path, m.via);
        }
      }
      updateStatus(receivers.length);
    } finally {
      scanning = false;
    }
  }

  /**
   * @param {{ id: string, cfg: SavedSlot, path: string | null, sn: string | null, open: boolean, snTried?: boolean }} slot
   * @param {string} path
   * @param {string} via
   */
  async function openSlot(slot, path, via) {
    const { type, min, max } = slot.cfg;
    const skip305 = slot.cfg.skip305 === true ? 1 : 0;
    const r = await opts.host.send({ cmd: 'open', rid: slot.id, path, type, min, max, skip305 });
    if (r.ok !== true) {
      log(`[rf-game] ${slot.id}: הפתיחה נכשלה (${String(r.error ?? '')})`);
      if (!slots.some((s) => s.open)) {
        openFails += 1;
        if (openFails >= FALLBACK_OPEN_FAILS) fallBack(`הריסיבר לא נפתח ${openFails} פעמים`);
      }
      return;
    }
    openFails = 0;
    slot.path = path;
    slot.open = true;
    snByPath.delete(path);
    // פעם אחת לכל חריץ: ריסיבר שלא עונה על SN (317) לא מעכב כל חזרה אחרי ניתוק.
    // בחיבור אוטומטי אין התאמה לפי SN, ולכן לא קוראים אותו.
    if (!auto && slot.sn === null && !slot.snTried) {
      slot.snTried = true;
      const s = await opts.host.send({ cmd: 'readSn', rid: slot.id });
      if (s.ok === true && typeof s.sn === 'string') slot.sn = s.sn;
    }
    const started = await opts.host.send({ cmd: 'start', rid: slot.id, ...QUIZ_SINGLE });
    log(`[rf-game] ${slot.id} נפתח (${via}), טווח ${min}–${max}${started.ok === true ? '' : ' · הקליטה לא התחילה'}`);
  }

  /** @param {Record<string, unknown>} ev */
  function handleEvent(ev) {
    if (!active) return;
    if (ev.ev === 'gone') {
      const slot = slots.find((s) => s.id === ev.rid);
      if (slot) {
        slot.open = false;
        log(`[rf-game] ${slot.id}: הריסיבר נותק`);
      }
      updateStatus(slots.some((s) => s.open) ? 1 : 0);
      void scan();
      return;
    }
    if (ev.ev !== 'msg' || ev.mtype !== 2) return;
    const slot = slots.find((s) => s.id === ev.rid);
    const keypad = ev.keypad;
    if (!slot || !isValidKeypadId(keypad)) return;
    const id = /** @type {number} */ (keypad);
    if (id < slot.cfg.min || id > slot.cfg.max) return;
    const button = letterToButton(ev.data);
    if (button === null) return;
    opts.onKey({ type: 'key', button, remoteId: id });
  }

  /** @param {RfGameConfig} config */
  async function start(config) {
    if (active) return;
    active = true;
    openFails = 0;
    lastStatus = null;
    lastCount = -1;
    snByPath.clear();
    auto = config.slots.length === 0;
    multi = config.multi !== false;
    slots = config.slots.map((cfg, i) => ({ id: `g${i + 1}`, cfg, path: cfg.path, sn: cfg.sn, open: false }));
    setStatus('connecting');
    const ok = await opts.host.start();
    if (!active) return;
    if (!ok) {
      startFails += 1;
      if (startFails >= FALLBACK_START_FAILS) {
        fallBack('הרכיב לא עלה');
        return;
      }
      log('[rf-game] הרכיב לא עלה — מנסה שוב');
      opts.onClient(false);
      setStatus('disconnected');
      setT(() => void restart(config), RESTART_MS);
      return;
    }
    startFails = 0;
    opts.onClient(true);
    await scan();
    if (active && timer === null) timer = setI(() => void scan(), POLL_MS);
  }

  /** @param {RfGameConfig} config */
  async function restart(config) {
    if (!active) return;
    active = false;
    if (timer !== null) clearI(timer);
    timer = null;
    await start(config);
  }

  /** הרכיב נפל באמצע (נקרא מ-onState של המארח). */
  /** @param {RfGameConfig} config */
  function helperExited(config) {
    if (!active) return;
    const t = now();
    crashes = crashes.filter((c) => t - c < FALLBACK_CRASH_WINDOW_MS);
    crashes.push(t);
    if (crashes.length >= FALLBACK_CRASHES) {
      fallBack(`הרכיב קרס ${crashes.length} פעמים`);
      return;
    }
    for (const s of slots) s.open = false;
    opts.onClient(false);
    setStatus('disconnected');
    setT(() => void restart(config), RESTART_MS);
  }

  function stop() {
    if (!active) return;
    active = false;
    if (timer !== null) clearI(timer);
    timer = null;
    slots = [];
    opts.host.stop();
    opts.onClient(false);
  }

  return { start, stop, handleEvent, helperExited, isActive: () => active };
}

module.exports = {
  FALLBACK_START_FAILS,
  FALLBACK_OPEN_FAILS,
  FALLBACK_CRASHES,
  DEFAULT_CONFIG,
  letterToButton, normalizeConfig, planOpen, createRfGameBridge, STATUS_CODES, POLL_MS, AUTO_SLOT };
