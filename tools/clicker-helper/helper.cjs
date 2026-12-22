// @ts-check
/**
 * הליבה של «עוזר השלטים»: מחזיקה את הריסיברים דרך אותו רכיב קליטה של ה-EXE
 * (electron/rfReceiver.cjs ← rf-receiver.exe, ו-electron/rfGameBridge.cjs:
 * חיבור אוטומטי לכל הריסיברים, 1–650, «שאלה רגילה», חזרה אחרי ניתוק), ומעבירה
 * את הלחיצות לדפים שמחוברים ב-WebSocket המקומי. בלי Electron ובלי חלון.
 *
 * בלי שום רשת חוץ מ-127.0.0.1: העוזר לא שולח ולא מקבל כלום מבחוץ.
 */

const protocol = require('./protocol.cjs');

/** אחרי שהדף האחרון עזב — כמה מחכים לפני שמשחררים את הריסיבר (רענון של הדף). */
const RELEASE_DELAY_MS = 5000;
/** רשת הביטחון של הגשר עצרה (הריסיבר לא נפתח שוב ושוב) — מתי מנסים מחדש. */
const RESTART_AFTER_FALLBACK_MS = 15000;

/**
 * @typedef {{ start: (config: unknown) => Promise<void>, stop: () => void, isActive: () => boolean }} BridgeLike
 * @typedef {{
 *   onKey: (ev: { type: 'key', button: number, remoteId: number }) => void,
 *   onStatus: (ev: { type: 'status', code: number, status: string, receivers?: number }) => void,
 *   onClient: (connected: boolean) => void,
 *   onFallback: (reason: string) => void,
 * }} BridgeEvents
 */

/**
 * @param {{
 *   version: string,
 *   createBridge: (events: BridgeEvents) => BridgeLike,
 *   config: unknown,
 *   log?: (msg: string) => void,
 *   setTimeout?: (fn: () => void, ms: number) => unknown,
 *   clearTimeout?: (h: unknown) => void,
 * }} opts
 */
function createClickerHelper(opts) {
  const log = opts.log ?? (() => {});
  const setT = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearT = opts.clearTimeout ?? ((h) => clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (h)));

  /** @type {Map<import('./wsServer.cjs').WsClient, { wants: boolean }>} */
  const clients = new Map();
  /** @type {string | null} ההודעות האחרונות — דף חדש מקבל אותן מיד. */
  let lastStatus = null;
  /** @type {string | null} */
  let lastClient = null;
  /** @type {unknown} */
  let releaseTimer = null;
  /** @type {unknown} */
  let restartTimer = null;
  let running = false;

  /** @param {Record<string, unknown>} msg */
  function broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const [c, info] of clients) if (info.wants) c.send(text);
    return text;
  }

  const bridge = opts.createBridge({
    onKey: (ev) => broadcast({ t: 'key', button: ev.button, remoteId: ev.remoteId }),
    onStatus: (ev) => {
      lastStatus = broadcast({
        t: 'status',
        code: ev.code,
        status: ev.status,
        ...(typeof ev.receivers === 'number' ? { receivers: ev.receivers } : {}),
      });
    },
    onClient: (connected) => {
      lastClient = broadcast({ t: 'client', connected });
    },
    onFallback: (reason) => {
      // אין כאן RF317SocketForm לחזור אליו: מדווחים ומנסים שוב בעוד רגע.
      log(`[helper] הקליטה נעצרה: ${reason} · מנסה שוב בעוד ${RESTART_AFTER_FALLBACK_MS / 1000} שניות`);
      running = false;
      lastStatus = broadcast({ t: 'status', code: 12, status: 'not_connected', receivers: 0 });
      lastClient = broadcast({ t: 'client', connected: false });
      if (restartTimer === null) {
        restartTimer = setT(() => {
          restartTimer = null;
          sync();
        }, RESTART_AFTER_FALLBACK_MS);
      }
    },
  });

  const wanted = () => [...clients.values()].some((c) => c.wants);

  /** פותח או משחרר את הריסיבר לפי מה שהדפים רוצים. */
  function sync() {
    if (wanted()) {
      if (releaseTimer !== null) {
        clearT(releaseTimer);
        releaseTimer = null;
      }
      if (!running && restartTimer === null) {
        running = true;
        log('[helper] פותח את הריסיברים');
        void bridge.start(opts.config);
      }
      return;
    }
    if (running && releaseTimer === null) {
      releaseTimer = setT(() => {
        releaseTimer = null;
        if (wanted() || !running) return;
        running = false;
        log('[helper] אין משחק פתוח — משחרר את הריסיברים');
        bridge.stop();
        lastStatus = null;
        lastClient = null;
      }, RELEASE_DELAY_MS);
    }
  }

  /** @param {import('./wsServer.cjs').WsClient} client */
  function onConnection(client) {
    clients.set(client, { wants: false });
    log(`[helper] דף התחבר (${client.origin})`);
    client.send(JSON.stringify({ t: 'hello', app: protocol.APP, version: opts.version, proto: protocol.PROTO }));
    return {
      onMessage: (/** @type {string} */ text) => {
        const cmd = protocol.parseCommand(text);
        const info = clients.get(client);
        if (cmd === null || info === undefined) return;
        info.wants = cmd === 'start';
        if (info.wants) {
          if (lastClient !== null) client.send(lastClient);
          if (lastStatus !== null) client.send(lastStatus);
        }
        sync();
      },
      onClose: () => {
        clients.delete(client);
        log('[helper] דף התנתק');
        sync();
      },
    };
  }

  function shutdown() {
    if (releaseTimer !== null) clearT(releaseTimer);
    if (restartTimer !== null) clearT(restartTimer);
    releaseTimer = null;
    restartTimer = null;
    if (running) bridge.stop();
    running = false;
    for (const c of clients.keys()) c.close();
    clients.clear();
  }

  return { onConnection, shutdown, isRunning: () => running, clientCount: () => clients.size };
}

module.exports = { createClickerHelper, RELEASE_DELAY_MS, RESTART_AFTER_FALLBACK_MS };
