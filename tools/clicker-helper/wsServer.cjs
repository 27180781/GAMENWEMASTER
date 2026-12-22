// @ts-check
/**
 * שרת WebSocket מינימלי (RFC 6455) בלי תלויות, ל«עוזר השלטים». רק מה שצריך:
 * לחיצת יד, הודעות טקסט קצרות לשני הכיוונים, ping/pong וסגירה. בלי הרחבות
 * (בלי דחיסה), בלי הודעות בינאריות ובלי פיצול — הודעה כזו סוגרת את החיבור.
 *
 * מאזין רק על 127.0.0.1, ומקבל חיבור רק מכתובת מקומית ומדף שמקורו (Origin)
 * ברשימה (protocol.cjs). כך אתר אחר שנפתח בדפדפן של המפעיל לא יכול לקרוא
 * את הלחיצות, ודף ש«מתחפש» לשם אחר (DNS rebinding) נדחה לפי Host.
 */

const http = require('node:http');
const crypto = require('node:crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** הודעה גדולה מזה אינה מהמשחק. */
const MAX_MESSAGE = 4096;

/**
 * @param {string} key
 * @returns {string}
 */
function acceptKey(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

/**
 * מסגרת טקסט מהשרת (בלי מסכה).
 * @param {string} text
 * @param {number} [opcode]
 * @returns {Buffer}
 */
function encodeFrame(text, opcode = 0x1) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  /** @type {Buffer} */
  let head;
  if (len < 126) {
    head = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

/**
 * קורא מסגרות שלמות מהחוצץ (מסגרות של לקוח חייבות מסכה).
 * @param {Buffer} buf
 * @returns {{ frames: { fin: boolean, opcode: number, payload: Buffer }[], rest: Buffer, error: string | null }}
 */
function decodeFrames(buf) {
  /** @type {{ fin: boolean, opcode: number, payload: Buffer }[]} */
  const frames = [];
  let at = 0;
  while (buf.length - at >= 2) {
    const b0 = /** @type {number} */ (buf[at]);
    const b1 = /** @type {number} */ (buf[at + 1]);
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let p = at + 2;
    if (!masked) return { frames, rest: Buffer.alloc(0), error: 'unmasked' };
    if (len === 126) {
      if (buf.length - p < 2) break;
      len = buf.readUInt16BE(p);
      p += 2;
    } else if (len === 127) {
      if (buf.length - p < 8) break;
      const big = buf.readBigUInt64BE(p);
      if (big > BigInt(MAX_MESSAGE)) return { frames, rest: Buffer.alloc(0), error: 'too big' };
      len = Number(big);
      p += 8;
    }
    if (len > MAX_MESSAGE) return { frames, rest: Buffer.alloc(0), error: 'too big' };
    if (buf.length - p < 4 + len) break;
    const mask = buf.subarray(p, p + 4);
    p += 4;
    const payload = Buffer.alloc(len);
    for (let i = 0; i < len; i++) payload[i] = /** @type {number} */ (buf[p + i]) ^ /** @type {number} */ (mask[i % 4]);
    frames.push({ fin, opcode, payload });
    at = p + len;
  }
  return { frames, rest: buf.subarray(at), error: null };
}

/**
 * @typedef {{ send: (text: string) => void, close: () => void, readonly origin: string }} WsClient
 */

/**
 * @param {{
 *   port: number,
 *   host?: string,
 *   path: string,
 *   allowOrigin: (origin: string) => boolean,
 *   allowHost: (host: string) => boolean,
 *   onConnection: (client: WsClient) => { onMessage: (text: string) => void, onClose: () => void },
 *   onHttp?: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void,
 *   log?: (msg: string) => void,
 * }} opts
 * @returns {Promise<import('node:http').Server>} נדחה כשהפורט תפוס (עותק אחר כבר רץ).
 */
function startWsServer(opts) {
  const log = opts.log ?? (() => {});
  const server = http.createServer((req, res) => {
    if (opts.onHttp) {
      opts.onHttp(req, res);
      return;
    }
    res.writeHead(404).end();
  });

  server.on('upgrade', (req, socket) => {
    const reject = (/** @type {number} */ code, /** @type {string} */ why) => {
      log(`[ws] נדחה (${why})`);
      socket.end(`HTTP/1.1 ${code} ${code === 403 ? 'Forbidden' : 'Bad Request'}\r\nConnection: close\r\n\r\n`);
    };
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const host = typeof req.headers.host === 'string' ? req.headers.host : '';
    const key = req.headers['sec-websocket-key'];
    const url = (req.url ?? '').split('?')[0];
    if (url !== opts.path) return reject(400, 'path');
    if (!opts.allowHost(host)) return reject(403, `host ${host}`);
    if (!opts.allowOrigin(origin)) return reject(403, `origin ${origin}`);
    if (typeof key !== 'string' || String(req.headers.upgrade).toLowerCase() !== 'websocket') return reject(400, 'upgrade');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
    );
    socket.setNoDelay(true);
    let open = true;
    let buffer = Buffer.alloc(0);
    /** @type {WsClient} */
    const client = {
      origin,
      send(text) {
        if (open) socket.write(encodeFrame(text));
      },
      close() {
        if (!open) return;
        open = false;
        socket.end(encodeFrame('', 0x8));
      },
    };
    const handlers = opts.onConnection(client);
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      open = false;
      handlers.onClose();
    };
    // חיבור שהדפדפן איבד בלי סגירה (שינה, ניתוק כבל) — ping כל 20 שניות.
    let alive = true;
    const ping = setInterval(() => {
      if (!alive) {
        socket.destroy();
        return;
      }
      alive = false;
      if (open) socket.write(encodeFrame('', 0x9));
    }, 20000);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { frames, rest, error } = decodeFrames(buffer);
      buffer = Buffer.from(rest);
      for (const f of frames) {
        alive = true;
        if (f.opcode === 0x8) {
          client.close();
          continue;
        }
        if (f.opcode === 0x9) {
          if (open) socket.write(encodeFrame(f.payload.toString('utf8'), 0xa));
          continue;
        }
        if (f.opcode === 0xa) continue;
        if (f.opcode !== 0x1 || !f.fin) {
          client.close();
          continue;
        }
        handlers.onMessage(f.payload.toString('utf8'));
      }
      if (error !== null) socket.destroy();
    });
    socket.on('close', () => {
      clearInterval(ping);
      finish();
    });
    socket.on('error', () => socket.destroy());
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host ?? '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server);
    });
  });
}

module.exports = { startWsServer, encodeFrame, decodeFrames, acceptKey, MAX_MESSAGE };
