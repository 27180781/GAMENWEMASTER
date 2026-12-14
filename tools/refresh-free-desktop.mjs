/**
 * המהדורה החינמית של תוכנת ההרצה (src/edition.ts): מושך את המהדורה `free-latest`
 * מ-GitHub אל /desktop-free באתר, כל 10 דקות, כמו refresh-desktop-assets.mjs
 * למהדורה המלאה. רק מתקין (בלי נייד ובלי כלי חתימה), ולכן שלושה קבצים: latest.yml,
 * המתקין ומפת הבלוקים שלו, ועותק בשם הקבוע HavayaBeClick-Free-Setup.exe לקישור
 * ההורדה.
 *
 * לא נצרב בתמונת ה-Docker בכוונה: כל עוד המהדורה לא פורסמה (או כשהיא לא זמינה)
 * הבנייה של האתר לא נופלת, והתיקייה פשוט ריקה. כישלון לעולם אינו נוגע בקבצים
 * שכבר מוגשים.
 *
 * שימוש: node tools/refresh-free-desktop.mjs [תיקיית-יעד]
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertBlockmap, fetchWithRetry, openSource, parseFeed } from './fetch-desktop-assets.mjs';
import { installInto, needsRefresh, refreshIntervalMs, servedVersion } from './refresh-desktop-assets.mjs';

export const FREE_TAG = 'free-latest';
export const FREE_ALIAS = 'HavayaBeClick-Free-Setup.exe';
const MIN_EXE_BYTES = 40 * 1024 * 1024;

const dir = process.argv[2] ?? '/usr/share/nginx/html/desktop-free';
const log = (msg) => console.log(`[חינמית] ${new Date().toISOString()} ${msg}`);

/** שם המתקין חייב להיות של המהדורה החינמית — הגנה מפני latest.yml של המהדורה המלאה. */
export function isFreeInstallerName(name) {
  return /^HavayaBeClick-Free-Setup-\d[\d.]*\.exe$/.test(name);
}

async function refreshOnce() {
  const source = openSource(process.env, FREE_TAG);
  const feedBuf = await fetchWithRetry(source, 'latest.yml', 2);
  const { version, installer, sha512 } = parseFeed(feedBuf.toString('utf8'));
  if (!isFreeInstallerName(installer)) throw new Error(`שם מתקין לא צפוי: ${installer}`);
  const indexFile = join(dir, 'index.json');
  const served = existsSync(indexFile) ? servedVersion(readFileSync(indexFile, 'utf8')) : null;
  if (!needsRefresh(served, version)) {
    log(`אין שינוי — מוגש ${served ?? '—'}`);
    return;
  }
  log(`נמצאה ${version} (מוגש ${served ?? '—'}) — מושך`);
  const next = `${dir}.new`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  const exe = await fetchWithRetry(source, installer);
  if (exe.length < MIN_EXE_BYTES) throw new Error(`${installer} קטן מדי (${exe.length} בתים)`);
  if (createHash('sha512').update(exe).digest('base64') !== sha512) {
    throw new Error(`${installer} אינו תואם ל-latest.yml`);
  }
  writeFileSync(join(next, installer), exe);
  copyFileSync(join(next, installer), join(next, FREE_ALIAS));
  const blockmapName = `${installer}.blockmap`;
  const blockmap = await fetchWithRetry(source, blockmapName);
  assertBlockmap(blockmap, blockmapName);
  writeFileSync(join(next, blockmapName), blockmap);
  writeFileSync(join(next, 'latest.yml'), feedBuf);
  writeFileSync(
    join(next, 'index.json'),
    JSON.stringify({ version, installer, alias: FREE_ALIAS, size: exe.length, fetchedAt: new Date().toISOString() }),
  );
  installInto(next, dir);
  log(`✓ מוגש עכשיו ${version}`);
}

async function loop() {
  if (process.env.DESKTOP_REFRESH === '0' || process.env.DESKTOP_ASSETS === '0') {
    log('כבוי (DESKTOP_REFRESH=0).');
    return;
  }
  const every = refreshIntervalMs(process.env);
  log(`פעיל · בודק כל ${every / 60_000} דקות · יעד ${dir}`);
  for (;;) {
    try {
      await refreshOnce();
    } catch (err) {
      log(`✗ נכשל (${err.message}) — ממשיכים עם מה שקיים`);
      rmSync(`${dir}.new`, { recursive: true, force: true });
    }
    await new Promise((r) => setTimeout(r, every));
  }
}

if (process.argv[1]?.endsWith('refresh-free-desktop.mjs')) void loop();
