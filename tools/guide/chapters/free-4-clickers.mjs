/**
 * המהדורה החינמית, פרק 4 — הריסיבר והשלטים, ומי מחזיק איזה שלט.
 *
 * המהדורה החינמית קולטת דרך הרכיב החדש (rfGameBridge.cjs): אין חלון קליטה, אין
 * Connect ואין פורט, ולכן ההודעות הן של newReceiverMessage ב-clickerLink.ts. משחק
 * שנבנה במחשב מתחיל בלי שמות: מקלידים אותם לתור, וכל שלט שנלחץ מקבל את השם הבא;
 * או מייבאים אקסל עם מספרי שלטים. הכול נשמר במחשב הזה (roster.ts), בלי אתר.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openGuide } from '../harness.mjs';
import { FREE_DEMO_GAME, demoZipB64 } from '../demoGame.mjs';
import { enterClickerGameNew, newReceiver } from '../flow.mjs';
import { writeXlsx } from '../sheet.mjs';
import { ofTotal } from '../chapters.mjs';

export const meta = {
  edition: 'free',
  slug: 'free-4-shlatim',
  index: 'פרק 4',
  name: 'הריסיבר, השלטים והשמות',
  blurb: 'חיבור הריסיבר, שמות לשלטים בלחיצה, שיוך מחדש וייבוא מאקסל.',
};

const CODE = 'local-1';

/** לחיצה על שלט, בקצב שאפשר לעקוב אחריו בסרטון. */
async function press(page, ids, gap = 1000) {
  for (const id of ids) {
    await page.evaluate((n) => window.__desk.press(n), id);
    await page.waitForTimeout(gap);
  }
}

export async function record() {
  // שם קובץ באנגלית: Playwright אינו מצרף קובץ ששמו אינו ASCII.
  const tmp = mkdtempSync(join(tmpdir(), 'guide-free-sheets-'));
  // אקסל מלא: מספר שלט · שם · קבוצה. שם עמודת הקבוצה הופך לשם הקטגוריה.
  const full = await writeXlsx(join(tmp, 'participants.xlsx'), 'משתתפים', [
    ['מספר שלט', 'שם', 'קבוצה'],
    [21, 'אהרון', 'כחולים'],
    [22, 'בתיה', 'ירוקים'],
    [23, 'גדעון', 'כחולים'],
    [24, 'דינה', 'ירוקים'],
  ]);

  const g = await openGuide({
    ...meta,
    zipB64: await demoZipB64(FREE_DEMO_GAME),
    lastGame: CODE,
    library: [{ code: CODE, name: FREE_DEMO_GAME.name, local: true, game: FREE_DEMO_GAME }],
    gate: { configured: true, enabled: false },
    device: { id: '48217730', permissions: { createGame: true, editGame: true }, freeEmail: 'events@example.com' },
    version: '1.0.6',
  });
  const { page } = g;
  const playBtn = 'button:has(.clicker-choice-title:text-is("שחק עם שלטים"))';

  await g.card('הריסיבר, השלטים והשמות', 'מחברים, ומחלקים שלטים לפי שמות', ofTotal(meta), 3800);
  await g.cardOff();

  // --- חיבור הריסיבר ---
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.point(playBtn, { hold: 1200, pad: 6 });
  await g.say('מחברים את הריסיבר לכניסת USB במחשב, ולוחצים «שחק עם שלטים».');
  await g.say('התוכנה מתחברת לריסיבר לבד. אין מה להגדיר.', 3400);
  await g.pointOff();
  await enterClickerGameNew(g, 'not_connected');
  await g.sayOff();
  await page.waitForSelector('.conn-warning', { timeout: 15000 });
  await g.point('.conn-warning', { hold: 1200, pad: 6 });
  await g.say('שכחתם לחבר את הריסיבר? למעלה כתוב מה לעשות.', 3600);
  await g.pointOff();
  await newReceiver(page, 'connecting', 0);
  await g.say('מחברים אותו…', 1800);
  await newReceiver(page, 'connected', 1);
  await page.waitForSelector('.conn-warning', { state: 'detached', timeout: 15000 });
  await g.say('…וההודעה נעלמת. אפשר לשחק.', 3200);
  await newReceiver(page, 'connected', 2);
  await g.pointMaybe('.vote-source:has-text("רסיברים")', { hold: 1000, pad: 6 });
  await g.say('יש יותר מריסיבר אחד? התוכנה מתחברת לכולם יחד, וכתוב כמה.', 4000);
  await g.pointOff();
  await newReceiver(page, 'connected', 1);
  await g.sayOff();

  // --- שמות וקבוצות ---
  await g.point('button[title="שמות וקבוצות"]', { hold: 1200 });
  await g.say('הכפתור 👥 בפינה פותח את רשימת השמות והקבוצות.', 3600);
  await g.click('button[title="שמות וקבוצות"]', { after: 1200 });
  await g.pointOff();
  await g.sayOff();
  await g.point('.roster-empty', { hold: 1000, pad: 6 });
  await g.say('המשחק נבנה במחשב, ולכן עוד אין בו שמות.', 3400);
  await g.pointOff();

  // --- קליטה בלחיצה לפי התור ---
  await g.point('.roster-capture-btn', { hold: 1200 });
  await g.say('הכי קל: «קליטת שלטים בלחיצה».', 3000);
  await g.click('.roster-capture-btn', { after: 1200 });
  await g.pointOff();
  await g.say('כותבים את השמות, שם בכל שורה, ומוסיפים לתור.', 3400);
  await g.type('.roster-names-draft', 'יוסי\nרחל\nדוד\nמרים', { delay: 80, after: 700 });
  await g.click('.roster-names-add', { after: 1300 });
  await g.pointOff();
  await g.point('.roster-pending-list', { hold: 1000, pad: 6 });
  await g.say('עכשיו מחלקים את השלטים לפי סדר התור, וכל אחד לוחץ על השלט שלו.');
  await g.pointOff();
  await press(page, [11, 12, 13], 1300);
  await g.wait(700);
  await g.point('.roster-names', { hold: 1200, pad: 4 });
  await g.say('כל שלט שנלחץ קיבל את השם הבא בתור.', 3200);
  await g.pointOff();
  await g.point('.roster-pending-list', { hold: 1000, pad: 6 });
  await g.say('ומי שעוד לא לחץ — ממתין בתור.', 3000);
  await g.pointOff();
  await press(page, [14], 1500);
  await g.sayOff();

  // --- שיוך מחדש ---
  await g.point('.roster-reassign-btn:not(.roster-reassign-all-btn)', { hold: 1200 });
  await g.say('השלטים התבלבלו? «שיוך מחדש» מחזיר את השמות לתור.');
  await g.click('.roster-reassign-btn:not(.roster-reassign-all-btn)', { after: 1200 });
  await g.pointOff();
  await page.waitForSelector('.confirm-box', { timeout: 15000 });
  await g.say('התוכנה מסבירה מה יקרה, ושואלת.', 3000);
  await g.click('.confirm-box button:has-text("אישור")', { after: 1200 });
  await g.point('.roster-pending-list', { hold: 1000, pad: 6 });
  await g.say('השמות חזרו לתור. לוחצים שוב, לפי הסדר.', 3200);
  await g.pointOff();
  await press(page, [14, 13, 12, 11], 1100);
  await g.wait(600);
  await g.say('והשמות שויכו מחדש.', 2800);
  await g.click('.roster-capture-btn', { after: 1000 });
  await g.say('בסיום מכבים את הקליטה.', 2800);
  await g.sayOff();

  // --- רשימה עם מספרי שלטים: אקסל ---
  await g.point('.roster-import-btn', { hold: 1200 });
  await g.say('יש לכם רשימה עם מספרי שלטים? «ייבוא מאקסל»: מספר שלט, שם וקבוצה.');
  await g.say('השורה הראשונה בקובץ היא שורת כותרת, והיא אינה מיובאת.', 3800);
  await g.pointOff();
  await page.locator('.roster-file-full').setInputFiles(full);
  await page.waitForTimeout(1500);
  await g.point('.roster-names .roster-name-row:last-child', { hold: 900, pad: 4 });
  await g.say('ארבעה משתתפים נוספו, כל אחד עם מספר השלט שלו.', 3600);
  await g.pointOff();
  await g.click('.roster-tabs button:nth-child(2)', { after: 1400 });
  await g.point('.roster-category', { hold: 2000, pad: 6 });
  await g.say('ועמודת הקבוצה הפכה לקבוצות: כחולים וירוקים, עם המשתתפים שבהן.');
  await g.pointOff();
  await g.click('.roster-tabs button:nth-child(1)', { after: 800 });
  await g.say('הרשימה נשמרת במחשב הזה, גם אחרי שסוגרים את התוכנה.', 3600);
  await g.sayOff();

  await g.card(
    'לסיכום',
    'אין ריסיבר ← מחברים ל-USB, והוא מתחבר לבד\nיש שמות בלי מספרים ← קליטת שלטים בלחיצה\nהשלטים התבלבלו ← שיוך מחדש\nרשימה עם מספרים ← ייבוא מאקסל',
    '',
    6800,
  );
  await g.cardOff();
  await g.card('בפרק הבא', 'משחקים!', '', 3000);

  const out = await g.finish();
  rmSync(tmp, { recursive: true, force: true });
  return out;
}
