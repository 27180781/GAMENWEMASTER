/**
 * בדיקה מקצה לקצה: עם «שורת כפתורי פקודה בתחתית המסך» משחק שלם עובר רק בלחיצות
 * עכבר, בלי מקלדת: מסך ההתחברות, השקופיות, מסך המנצחים ומסך הניקוד, וגם מסך
 * ההתחברות של X ו«איך עונים».   node tools/bottom-buttons-e2e.mjs [תיקייה לצילומים]
 */
import http from 'node:http';
import { mkdirSync } from 'node:fs';
import { Server as SocketServer } from 'socket.io';
import { createReport, launchBrowser, sleep, startViteServer, testGame } from './live-e2e-kit.mjs';

const shots = process.argv[2] ?? null;
if (shots) mkdirSync(shots, { recursive: true });
const ROOM = '5011';
const game = testGame({
  id: 'bottom-buttons-e2e',
  room: ROOM,
  name: 'כפתורים',
  setting: { limit: { type: 'phones', number: 50 }, multiWinners: 3, showWinnersListAfter: null },
});
game.questions = game.questions.filter((q) => q.type === 'trivia').slice(0, 2);
game.users = JSON.stringify(
  Object.fromEntries(
    ['0501', '0502', '0503'].map((p, i) => [
      p,
      { remoteId: p, name: 'שחקן ' + (i + 1), participantId: 'p' + i },
    ]),
  ),
);
game.pendingUsers = [];
const server = http.createServer((req, res) => {
  const c = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  };
  if (req.method === 'OPTIONS') return void res.writeHead(204, c).end();
  if (req.url?.startsWith('/game.json'))
    return void res
      .writeHead(200, { ...c, 'content-type': 'application/json' })
      .end(JSON.stringify(game));
  if (req.url?.startsWith('/backup')) {
    req.resume();
    return void res.writeHead(200, { ...c, 'content-type': 'application/json' }).end('null');
  }
  res.writeHead(404, c).end();
});
const io = new SocketServer(server, { transports: ['websocket'], cors: { origin: '*' } });
io.on('connection', (s) =>
  s.on('join/room', (d) => {
    const r = String(d?.gameId ?? '');
    void s.join(r);
    s.emit('room/joined', { gameId: r });
  }),
);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const report = createReport();
const errors = [];
const { vite, base: appBase } = await startViteServer([]);
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => void d.accept());
  const q = new URLSearchParams({
    voteServer: base,
    liveRelay: 'http://127.0.0.1:9/live',
    backupUrl: `${base}/backup`,
    game: `${base}/game.json`,
  });
  await page.goto(`${appBase}?${q}`);
  const start = page.getByRole('button', { name: /התחל משחק/ });
  await start.waitFor({ timeout: 30000 });
  const toggle = page.locator('.set-row', { hasText: 'שורת כפתורי פקודה בתחתית המסך' });
  if (shots) await page.screenshot({ path: `${shots}/0-settings.png`, fullPage: true });
  await page.getByRole('button', { name: /הגדרות מתקדמות/ }).click();
  await toggle.locator('.set-row-text').click();
  if (shots) await page.screenshot({ path: `${shots}/0-settings-open.png` });
  await page.locator('.settings-modal-overlay').getByRole('button', { name: 'סגירה', exact: true }).click();
  await start.click();
  await page.locator('.lobby-screen').waitFor({ timeout: 30000 });
  const bar = page.locator('.host-cmd-bar');
  const primary = page.locator('.host-cmd-btn--primary');
  const label = async () =>
    (await primary.count()) ? (await primary.innerText()).replace(/\s+/g, ' ').trim() : '';
  const shot = async (name) => shots && (await page.screenshot({ path: `${shots}/${name}.png` }));

  await bar.waitFor({ timeout: 5000 });
  report.check(
    'במסך ההתחברות יש כפתור «התחלת המשחק»',
    (await label()).includes('התחלת המשחק'),
    await label(),
  );
  report.check(
    'והשורה «לחצו על מקש רווח» לא מוצגת מתחת לכפתורים',
    (await page.locator('.lobby-start-hint').count()) === 0,
  );
  await shot('1-lobby');

  // «איך עונים» בלחיצה, וסגירה בלחיצה
  await page.locator('.host-cmd-btn', { hasText: 'איך עונים' }).click();
  await page.locator('.join-guide').waitFor({ timeout: 5000 });
  report.check(
    '«איך עונים» נפתח, והכפתור סוגר אותו',
    (await label()).includes('סגירת'),
    await label(),
  );
  await shot('2-join-guide');
  await primary.click();
  await sleep(300);
  report.check('«איך עונים» נסגר', (await page.locator('.join-guide').count()) === 0);

  await primary.click(); // התחלת המשחק
  await page.locator('.lobby-screen').waitFor({ state: 'detached', timeout: 5000 });
  report.check('המשחק התחיל בלחיצה', true);

  // מסך ההתחברות של X באמצע המשחק: הכפתור חוזר למשחק
  await page.keyboard.press('KeyX'); // רק כדי לפתוח אותו לבדיקה; מהעכבר הוא נפתח בתפריט
  await page.locator('.lobby-overlay').waitFor({ timeout: 5000 });
  report.check('במסך X יש «חזרה למשחק»', (await label()).includes('חזרה למשחק'), await label());
  await shot('3-x-lobby');
  await primary.click();
  await page.locator('.lobby-overlay').waitFor({ state: 'detached', timeout: 5000 });

  // מתקדמים רק בעכבר עד מסך המנצחים
  let guard = 0;
  while ((await page.locator('.winners-show, .ws-mount').count()) === 0 && guard++ < 80) {
    const l = await label();
    if (l.includes('פתיחת ההצבעה')) {
      await primary.click();
      await sleep(400);
      for (const p of ['0501', '0502', '0503'])
        io.to(ROOM).emit('voting', {
          gameId: ROOM,
          phone: p,
          vote: 1 + Math.floor(Math.random() * 2),
        });
      await sleep(400);
      continue;
    }
    await primary.click();
    await sleep(350);
  }
  await page.locator('.winners-show, .ws-mount').first().waitFor({ timeout: 10000 });
  report.check('הגענו למסך המנצחים רק בעכבר', true, `${guard} לחיצות`);
  report.check('במסך המנצחים יש כפתור חשיפה', /חשיפת|דירוג/.test(await label()), await label());
  await shot('4-winners');
  guard = 0;
  while ((await page.locator('.all-scores-screen').count()) === 0 && guard++ < 20) {
    await primary.click();
    await sleep(1500);
  }
  report.check(
    'הגענו למסך הניקוד של כולם',
    (await page.locator('.all-scores-screen').count()) > 0,
    await label(),
  );
  report.check('במסך הניקוד יש «העמוד הבא»', (await label()).includes('העמוד הבא'), await label());
  await shot('5-scoreboard');
  report.check('בלי שגיאות בדף', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  await vite.close();
  io.close();
  server.close();
}
if (report.results.some((r) => !r.ok)) process.exitCode = 1;
