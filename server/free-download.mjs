/**
 * עמוד ההורדה של המהדורה החינמית — בקישור שלא מפורסם בשום מקום (בקשת נסים
 * 2026-12-15: «בעמוד ההורדה שלה הנתיב לא יהיה חשוף ואשלח אותו רק למי שירכוש,
 * ושיהיה שם חתימה על שימוש עצמאי בלבד ולא להעברה, ושאנחנו יכולים להשבית
 * במקרה הפרה»). רץ בתוך מכולת האתר מאחורי nginx, כמו server/download-gate.mjs.
 *
 *   GET  /free/<קוד הקישור>          העמוד: תנאי השימוש, תיבת אישור והורדה
 *   POST /free/<קוד הקישור>/accept   אישור התנאים: עוגייה חתומה לשעה, והפניה למתקין
 *   GET  /free/<קוד הקישור>/guide.pdf  המדריך למפעיל של המהדורה החינמית (server/free-guide.pdf)
 *   GET  /check                      בדיקת nginx (auth_request) לכל ‎.exe‎ תחת ‎/desktop-free/‎
 *   GET  /health
 *
 * קוד הקישור עצמו אינו בריפו (שהוא ציבורי): ב-server/free-download.json יש רק
 * sha256 שלו. קוד אקראי של 128 ביט ומעלה, ולכן גיבוב מהיר מספיק. אפשר כמה
 * קישורים יחד (למשל ישן וחדש בזמן החלפה); קישור שהוסר מפסיק לעבוד בפריסה הבאה.
 *
 * המתקין (‎/desktop-free/*.exe‎) יורד רק אחרי האישור בעמוד הזה, או לתוכנה עצמה
 * שמתעדכנת (electron-updater שולח User-Agent ‏`electron-builder`). כמו בשער של
 * הגרסה הניידת, זה לא סוד: מי שמתחזה ל-User-Agent הזה, או מוצא את המהדורה
 * הציבורית ב-GitHub, יקבל את הקובץ. המטרה היא שלא יהיה קישור פתוח להורדה, ושכל
 * מי שמוריד דרך העמוד יאשר קודם את התנאים. האישור המחייב הוא בתוכנה עצמה: בלי
 * מייל ואישור התנאים היא לא נפתחת, והאישור נשמר אצלנו ליד ההתקנה.
 *
 * יצירת קישור חדש (מדפיס את הקוד פעם אחת, ואת הרשומה להוספה לקובץ):
 *   node server/free-download.mjs new <שם>
 *
 * בלי תלויות — רק Node.
 */

import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync, createReadStream } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { issueToken, tokenExpiry } from './download-gate.mjs';

/** הפורט המקומי. nginx.conf פונה אליו (נבדק ב-tests/freeDownload.test.ts). */
export const DEFAULT_PORT = 8789;

/** העוגייה שמעידה שהדפדפן הזה אישר את התנאים. */
export const COOKIE = 'free_dl';

/** כמה זמן אחרי האישור ההורדה פתוחה בדפדפן הזה. */
export const UNLOCK_MS = 60 * 60 * 1000;

/** הקובץ שהכפתור מוריד (העותק בשם הקבוע, tools/refresh-free-desktop.mjs). */
export const INSTALLER_PATH = '/desktop-free/HavayaBeClick-Free-Setup.exe';

/**
 * המדריך למפעיל (בקשת נסים 2026-12-30): נפתח רק עם קוד קישור תקף, כמו העמוד, ולא
 * דרך public/ — שם הוא היה נכנס ל-dist של האתר ולתוך התוכנה עצמה.
 */
export const GUIDE_NAME = 'מדריך למפעיל - המהדורה החינמית - חוויה בקליק.pdf';

/** קוד קישור: אותיות, ספרות, ‎-‎ ו-‎_‎. */
const TOKEN_RE = /^[A-Za-z0-9_-]{22,64}$/;

/** העדכון של התוכנה: electron-updater (‏`electron-builder`), או Electron עצמו. */
const UPDATER_UA = /^electron-builder\b|\bElectron\/\d/;

/** @param {string} token */
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/** קוד חדש: 24 בתים אקראיים (192 ביט). */
export function newToken() {
  return randomBytes(24).toString('base64url');
}

/**
 * הגיבובים התקינים מהקובץ. קובץ פגום או חסר = אין קישורים (כל עמוד עונה 404).
 * @param {unknown} raw
 * @returns {string[]}
 */
export function parseLinks(raw) {
  const links = raw !== null && typeof raw === 'object' ? /** @type {any} */ (raw).links : null;
  if (!Array.isArray(links)) return [];
  return links
    .map((l) => (l !== null && typeof l === 'object' ? String(l.hash ?? '') : ''))
    .filter((h) => /^[0-9a-f]{64}$/.test(h));
}

/** @param {string | URL} file */
export function loadLinks(file) {
  try {
    return parseLinks(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return [];
  }
}

/** @param {string} file */
function loadJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * תנאי השימוש (electron/freeTerms.json — אותו קובץ שהתוכנה מציגה).
 * @param {unknown} raw
 */
export function parseTerms(raw) {
  const t = raw !== null && typeof raw === 'object' ? /** @type {any} */ (raw) : {};
  const items = Array.isArray(t.items) ? t.items.map(String).filter((s) => s.trim() !== '') : [];
  return { version: String(t.version ?? ''), title: String(t.title ?? 'תנאי שימוש'), items };
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Heebo','Rubik','Assistant','Segoe UI',system-ui,sans-serif; background:#0b0e1a; color:#fff;
    min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; text-align:right; direction:rtl; }
  .card { max-width:760px; width:100%; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.12);
    border-radius:20px; padding:36px 32px; }
  h1 { font-size:32px; margin-bottom:8px; }
  .sub { opacity:.75; font-size:18px; margin-bottom:22px; line-height:1.6; }
  .terms { background:rgba(255,255,255,.06); border:1px solid rgba(255,255,255,.16); border-radius:14px;
    padding:18px 20px; margin-bottom:18px; }
  .terms h2 { font-size:20px; margin-bottom:10px; }
  .terms ol { padding-inline-start:22px; line-height:1.65; font-size:16px; }
  .terms li + li { margin-top:4px; }
  .agree { display:flex; gap:10px; align-items:center; font-size:18px; margin:6px 0 20px; cursor:pointer; }
  .agree input { width:22px; height:22px; flex:none; }
  .need { color:#fca5a5; font-weight:700; margin-bottom:12px; }
  .center { text-align:right; }
  .btn { display:inline-block; border:0; cursor:pointer; background:#facc15; color:#111; font-family:inherit;
    font-size:22px; font-weight:800; padding:16px 36px; border-radius:14px; min-width:300px; }
  .version { margin-top:10px; font-size:15px; opacity:.75; }
  .guide { display:inline-block; margin-top:14px; color:#facc15; font-size:18px; font-weight:700; text-decoration:underline; }
  .note { margin-top:22px; font-size:15px; opacity:.65; line-height:1.7; }
  @media (max-width:560px) { .card { padding:26px 14px; } h1 { font-size:26px; } .btn { min-width:0; width:100%; } }
`;

/**
 * @param {{ token: string, terms: ReturnType<typeof parseTerms>, version: string | null, need: boolean, guide?: boolean }} p
 */
export function renderPage({ token, terms, version, need, guide = false }) {
  const items = terms.items.map((i) => `<li>${esc(i)}</li>`).join('');
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex, nofollow" />
<meta name="referrer" content="no-referrer" />
<title>חוויה בקליק — המהדורה החינמית</title>
<style>${STYLE}</style>
</head>
<body>
<form class="card" method="post" action="/free/${esc(token)}/accept">
  <h1>🎯 חוויה בקליק — המהדורה החינמית</h1>
  <p class="sub">תוכנה לשלטים שעובדת בלי אינטרנט ובלי מנוי, לרוכשי ציוד מחוויה בקליק.<br />הקישור לעמוד הזה אישי: אין להעביר אותו לאחרים.</p>
  <section class="terms">
    <h2>${esc(terms.title)}</h2>
    <ol>${items}</ol>
  </section>
  ${need ? '<p class="need" role="alert">כדי להוריד יש לסמן שקראתם ואתם מסכימים לתנאי השימוש.</p>' : ''}
  <label class="agree"><input type="checkbox" name="agree" value="yes" required />
    <span>קראתי את תנאי השימוש ואני מסכים/ה להם</span></label>
  <input type="hidden" name="terms" value="${esc(terms.version)}" />
  <div class="center">
    <button class="btn" type="submit">⬇️ הורדת המהדורה החינמית</button>
    <p class="version">${version ? `מתקין ל-Windows · גרסה ${esc(version)}` : 'מתקין ל-Windows'}</p>
    ${guide ? `<a class="guide" href="/free/${esc(token)}/guide.pdf">📘 הורדת המדריך למפעיל (PDF)</a>` : ''}
  </div>
  <p class="note">בהתקנה התוכנה תבקש את המייל של מי שמפעיל אותה ואישור של אותם תנאים. המהדורה החינמית מתעדכנת
    רק בתיקוני תקלות, ומותקנת ליד המהדורה המלאה.</p>
</form>
</body>
</html>`;
}

const NOT_FOUND_PAGE = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex, nofollow" /><title>הקישור אינו תקף</title><style>${STYLE}</style></head>
<body><div class="card center"><h1>הקישור אינו תקף</h1>
<p class="sub">הקישור להורדת המהדורה החינמית נשלח לרוכשי ציוד מחוויה בקליק.<br />לקבלת קישור, פנו אלינו <a href="https://wa.me/972522470628" style="color:#facc15">בוואטסאפ</a> או דרך <a href="https://clicker.co.il" style="color:#facc15">clicker.co.il</a>.</p>
</div></body></html>`;

function headerOf(req, name) {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

function cookieValues(header, name) {
  const out = [];
  for (const part of String(header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) out.push(part.slice(eq + 1).trim());
  }
  return out;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendHtml(res, status, html, extra = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow',
    'referrer-policy': 'no-referrer',
    'content-length': Buffer.byteLength(html),
    ...extra,
  });
  res.end(html);
}

const log = (msg) => console.log(`[free-download] ${new Date().toISOString()} ${msg}`);

/**
 * @param {{
 *   links: string[],
 *   terms: ReturnType<typeof parseTerms>,
 *   version?: () => string | null,
 *   now?: () => number,
 *   secret?: Buffer,
 *   quiet?: boolean,
 *   guide?: string | null,
 * }} options
 */
export function createFreeDownload({ links, terms, version = () => null, now = () => Date.now(), secret = randomBytes(32), quiet = false, guide = null }) {
  const say = quiet ? () => {} : log;
  const wanted = links.map((h) => Buffer.from(h, 'hex'));

  /** @param {string} token */
  function validToken(token) {
    if (!TOKEN_RE.test(token)) return false;
    const got = Buffer.from(hashToken(token), 'hex');
    let ok = false;
    for (const w of wanted) if (w.length === got.length && timingSafeEqual(w, got)) ok = true;
    return ok;
  }

  function unlocked(req) {
    const t = now();
    return cookieValues(headerOf(req, 'cookie'), COOKIE).some((v) => tokenExpiry(secret, v, t, UNLOCK_MS) !== null);
  }

  /** גודל המדריך, או null כשאין קובץ (אז גם אין קישור בעמוד). */
  function guideSize() {
    if (guide === null) return null;
    try {
      const st = statSync(guide);
      return st.isFile() && st.size > 0 ? st.size : null;
    } catch {
      return null;
    }
  }

  function clientIp(req) {
    const v = String(headerOf(req, 'x-client-ip') ?? '').trim();
    return (v !== '' ? v : String(req.socket?.remoteAddress ?? '')).slice(0, 64);
  }

  async function handle(req, res) {
    const path = new URL(req.url ?? '/', 'http://free').pathname;
    try {
      if (path === '/check') {
        const allowed = unlocked(req) || UPDATER_UA.test(String(headerOf(req, 'user-agent') ?? ''));
        res.writeHead(allowed ? 204 : 403, { 'cache-control': 'no-store' });
        res.end();
        return;
      }
      if (path === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, links: wanted.length, terms: terms.version }));
        return;
      }
      const m = /^\/free\/([^/]+)(\/accept|\/guide\.pdf)?\/?$/.exec(path);
      if (m === null || !validToken(m[1])) {
        sendHtml(res, 404, NOT_FOUND_PAGE);
        return;
      }
      const token = m[1];
      if (m[2] === undefined) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendHtml(res, 405, NOT_FOUND_PAGE, { allow: 'GET' });
          return;
        }
        const need = new URL(req.url ?? '/', 'http://free').searchParams.has('need');
        sendHtml(res, 200, renderPage({ token, terms, version: version(), need, guide: guideSize() !== null }));
        return;
      }
      if (m[2] === '/guide.pdf') {
        const size = guideSize();
        if ((req.method !== 'GET' && req.method !== 'HEAD') || size === null || guide === null) {
          sendHtml(res, 404, NOT_FOUND_PAGE);
          return;
        }
        res.writeHead(200, {
          'content-type': 'application/pdf',
          'content-length': size,
          'content-disposition': `attachment; filename="guide.pdf"; filename*=UTF-8''${encodeURIComponent(GUIDE_NAME)}`,
          'cache-control': 'private, no-store',
          'x-robots-tag': 'noindex, nofollow',
          'referrer-policy': 'no-referrer',
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        createReadStream(guide).on('error', () => res.destroy()).pipe(res);
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(303, { location: `/free/${token}`, 'cache-control': 'no-store' });
        res.end();
        return;
      }
      const form = new URLSearchParams(await readBody(req, 2048));
      if (form.get('agree') !== 'yes' || form.get('terms') !== terms.version) {
        res.writeHead(303, { location: `/free/${token}?need=1`, 'cache-control': 'no-store' });
        res.end();
        return;
      }
      const until = now() + UNLOCK_MS;
      const secure = String(headerOf(req, 'x-forwarded-proto') ?? '').split(',')[0].trim() === 'https';
      const cookie = [
        `${COOKIE}=${issueToken(secret, until)}`,
        'Path=/desktop-free/',
        `Max-Age=${Math.floor(UNLOCK_MS / 1000)}`,
        'HttpOnly',
        'SameSite=Lax',
        ...(secure ? ['Secure'] : []),
      ].join('; ');
      // רישום האישור ביומן המכולה: מתי, מאיזו כתובת, איזה קישור (6 תווים מהגיבוב) ואיזו גרסת תנאים.
      say(`תנאים ${terms.version} אושרו מ-${clientIp(req)} (קישור ${hashToken(token).slice(0, 6)})`);
      res.writeHead(303, { location: INSTALLER_PATH, 'set-cookie': cookie, 'cache-control': 'no-store' });
      res.end();
    } catch (err) {
      say(`שגיאה: ${/** @type {Error} */ (err).message}`);
      if (!res.headersSent) sendHtml(res, /** @type {any} */ (err).status === 413 ? 413 : 500, NOT_FOUND_PAGE);
      else res.destroy();
    }
  }

  return { handle };
}

/** @param {{port?: number, host?: string} & Parameters<typeof createFreeDownload>[0]} options */
export function startFreeDownload({ port = DEFAULT_PORT, host = '127.0.0.1', ...options }) {
  const app = createFreeDownload(options);
  const server = createServer((req, res) => void app.handle(req, res));
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  const ready = new Promise((resolve) => server.listen(port, host, () => resolve(server.address())));
  return {
    server,
    ready,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve(undefined));
      }),
  };
}

const LINKS_FILE = fileURLToPath(new URL('./free-download.json', import.meta.url));
const TERMS_FILE = fileURLToPath(new URL('../electron/freeTerms.json', import.meta.url));
const GUIDE_FILE = fileURLToPath(new URL('./free-guide.pdf', import.meta.url));

const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  if (process.argv[2] === 'new') {
    const token = newToken();
    const label = process.argv[3] ?? 'קישור';
    console.error(`הקישור (מוצג פעם אחת): /free/${token}`);
    process.stdout.write(`${JSON.stringify({ label, hash: hashToken(token), createdAt: new Date().toISOString().slice(0, 10) })}\n`);
  } else {
    const links = loadLinks(process.env.FREE_DOWNLOAD_FILE ?? LINKS_FILE);
    const terms = parseTerms(loadJson(process.env.FREE_TERMS_FILE ?? TERMS_FILE));
    const indexFile = process.env.FREE_DESKTOP_INDEX ?? '/usr/share/nginx/html/desktop-free/index.json';
    if (links.length === 0) log('⚠ אין קישורים תקינים — כל עמוד עונה 404');
    const { ready } = startFreeDownload({
      port: Number(process.env.FREE_DOWNLOAD_PORT ?? DEFAULT_PORT),
      host: process.env.FREE_DOWNLOAD_HOST ?? '127.0.0.1',
      links,
      terms,
      guide: process.env.FREE_GUIDE_FILE ?? GUIDE_FILE,
      version: () => {
        const v = loadJson(indexFile)?.version;
        return typeof v === 'string' ? v : null;
      },
    });
    void ready.then((a) => log(`מאזין ב-${typeof a === 'object' && a ? `${a.address}:${a.port}` : a} · ${links.length} קישורים · תנאים ${terms.version}`));
  }
}
