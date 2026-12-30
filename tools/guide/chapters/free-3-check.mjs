/**
 * המהדורה החינמית, פרק 3 — יבוא שאלות מאקסל למשחק שכבר במחשב, «בדיקת המשחק»
 * (מה חסר, ולחיצה ששולחת לשקופית), מחיקת שקופית, Ctrl+S ו«לשמור לפני היציאה?».
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openGuide } from '../harness.mjs';
import { FREE_DEMO_GAME, demoZipB64 } from '../demoGame.mjs';
import { writeXlsx } from '../sheet.mjs';
import { ofTotal } from '../chapters.mjs';

export const meta = {
  edition: 'free',
  slug: 'free-3-bdika',
  index: 'פרק 3',
  name: 'שאלות מאקסל ובדיקת המשחק',
  blurb: 'הרבה שאלות בבת אחת, מה חסר במשחק, מחיקה ושמירה.',
};

const CODE = 'local-1';

export async function record() {
  // שם קובץ באנגלית: Playwright אינו מצרף קובץ ששמו אינו ASCII.
  const tmp = mkdtempSync(join(tmpdir(), 'guide-free-questions-'));
  // הכותרות של תבנית היבוא (TEMPLATE_ROWS ב-questionImport.ts); התשובה הנכונה לפי מספרה.
  // שורה אחת עם תשובה אחת (דולגת) ושורה בלי תשובה נכונה (נכנסת עם תשובה 1, ובודקים אותה).
  const sheet = await writeXlsx(join(tmp, 'questions.xlsx'), 'שאלות', [
    ['סוג שאלה', 'טקסט השאלה', 'תשובה 1', 'תשובה 2', 'תשובה 3', 'תשובה 4', 'תשובה 5', 'תשובה 6', 'תשובה נכונה'],
    ['טריוויה', 'כמה רגליים יש לעכביש?', '6', '8', '10', '4', '', '', '2'],
    ['טריוויה', 'איזה צבע מתקבל מערבוב של כחול וצהוב?', 'ירוק', 'סגול', 'כתום', 'חום', '', '', '1'],
    ['טריוויה', 'כמה עונות יש בשנה?', '2', '3', '4', '5', '', '', ''],
    ['טריוויה', 'מה הכי גבוה?', 'הר', '', '', '', '', '', '1'],
    ['סקר', 'איזה פרי אתם הכי אוהבים?', 'תפוח', 'בננה', 'ענבים', 'אבטיח', '', '', ''],
  ]);

  const g = await openGuide({
    ...meta,
    zipB64: await demoZipB64(FREE_DEMO_GAME),
    // משחק שנבנה במחשב הזה הוא המשחק הפתוח.
    lastGame: CODE,
    library: [{ code: CODE, name: FREE_DEMO_GAME.name, local: true, game: FREE_DEMO_GAME }],
    gate: { configured: true, enabled: false },
    device: { id: '48217730', permissions: { createGame: true, editGame: true }, freeEmail: 'events@example.com' },
    version: '1.0.6',
  });
  const { page } = g;
  const editBtn = 'button.settings-pick-another:has-text("עריכת המשחק")';

  await g.card('שאלות מאקסל ובדיקת המשחק', 'הרבה שאלות בבת אחת, ובדיקה שלא חסר כלום', ofTotal(meta), 3800);
  await g.cardOff();

  // --- פתיחת העורך ---
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.point(editBtn, { hold: 1100 });
  await g.say('המשחק פתוח. כדי להוסיף לו שאלות: «עריכת המשחק».', 3600);
  await g.click(editBtn, { after: 1600 });
  await page.waitForSelector('.editor-screen', { timeout: 15000 });
  await g.sayOff();

  // --- יבוא מאקסל ---
  await g.point('.ge-import', { hold: 1100 });
  await g.say('הרבה שאלות בבת אחת? מאקסל.', 2800);
  await g.click('.ge-import', { after: 1200 });
  await g.sayOff();
  await g.point('.xi-template', { hold: 1100 });
  await g.say('מורידים את תבנית האקסל, וממלאים בה בכל שורה: סוג, שאלה, תשובות ומספר התשובה הנכונה.');
  await g.pointOff();
  await g.point('.xi-drop', { hold: 900, pad: 4 });
  await g.say('ואז בוחרים כאן את הקובץ המלא.', 3000);
  await g.pointOff();
  await page.locator('.xi-drop input[type=file]').setInputFiles(sheet);
  await page.waitForSelector('.xi-chips', { timeout: 15000 });
  await g.wait(600);
  await g.point('.xi-chips', { hold: 1000, pad: 6 });
  await g.say('התוכנה בודקת כל שורה: כמה שאלות תקינות, ומה דולג.', 3800);
  await g.pointOff();
  await g.point('.xi-list >> nth=0', { hold: 1000, pad: 6 });
  await g.say('כאן כתוב בדיוק מה קרה בכל שורה.', 3000);
  await g.pointOff();
  await g.point('.xi-issue--error', { hold: 900, pad: 6 });
  await g.say('שאלה עם תשובה אחת בלבד לא נכנסת.', 3200);
  await g.pointOff();
  await g.point('.xi-issue--warning', { hold: 900, pad: 6 });
  await g.say('ובשאלה בלי תשובה נכונה סומנה תשובה 1. את זו נבדוק עוד רגע.', 4000);
  await g.pointOff();
  await g.click('.xi-go', { after: 1600 });
  await g.point('.ge-state', { hold: 1000, pad: 6 });
  await g.say('ארבע השאלות נוספו לסוף המשחק. הן עוד לא שמורות.', 3600);
  await g.pointOff();
  await g.sayOff();

  // --- תיקון השאלה שסומנה בה תשובה 1 ---
  await g.click('.se-item:has-text("כמה עונות") .se-item-main', { after: 1200 });
  await g.point('.se-tick >> nth=0', { hold: 900, pad: 10 });
  await g.say('בשאלה הזו סומנה תשובה 1, «2» — וזה לא נכון.', 3400);
  await g.pointOff();
  await g.point('.se-tick >> nth=2', { hold: 900, pad: 10 });
  await g.say('מסמנים את התשובה הנכונה: 4.', 2800);
  await g.click('.se-tick >> nth=2', { after: 1100 });
  await g.pointOff();
  await g.sayOff();

  // --- «בדיקת המשחק» ---
  await g.click('.ge-type:has-text("שאלת טריוויה")', { after: 1200 });
  await g.say('נניח שהוספנו שקופית, ושכחנו אותה ריקה…', 3200);
  await g.click('.se-item >> nth=0 >> .se-item-main', { after: 1200 });
  await g.sayOff();
  await g.point('.ge-check-btn', { hold: 1100, pad: 6 });
  await g.say('הכפתור למעלה בודק את כל המשחק, ואומר כמה דברים צריך לתקן.', 4000);
  await g.click('.ge-check-btn', { after: 1200 });
  await g.pointOff();
  await page.waitForSelector('.ge-check-panel', { timeout: 15000 });
  await g.point('.ge-check-panel', { hold: 1100, pad: 6 });
  await g.say('כאן כל מה שחסר, לפי שקופית: ⛔ זה מה שלא יעבוד במשחק.', 4000);
  await g.pointOff();
  await g.point('.ge-check-row >> nth=0', { hold: 900, pad: 4 });
  await g.say('לחיצה על שורה פותחת את השקופית.', 3000);
  await g.click('.ge-check-row >> nth=0', { after: 1400 });
  await g.pointOff();
  await g.point('.se-item--sel .se-del', { hold: 900, pad: 8 });
  await g.say('את השקופית הריקה מוחקים ב-🗑.', 3000);
  await g.click('.se-item--sel .se-del', { after: 1000 });
  await g.pointOff();
  await page.waitForSelector('.confirm-box', { timeout: 15000 });
  await g.point('.confirm-box', { hold: 900, pad: 8 });
  await g.say('התוכנה שואלת לפני כל מחיקה.', 2800);
  await g.click('.confirm-box button:has-text("מחיקה")', { after: 1200 });
  await g.pointOff();
  await g.point('.ge-check-btn', { hold: 1100, pad: 6 });
  await g.say('ועכשיו: «המשחק מוכן».', 2800);
  await g.pointOff();
  await g.sayOff();

  // --- שמירה ---
  await g.say('שומרים: Ctrl+S, או «שמור לקובץ המשחק».', 3400);
  await page.keyboard.press('Control+s');
  await page.waitForSelector('.editor-saved', { timeout: 15000 });
  await g.point('.editor-saved', { hold: 900, pad: 4 });
  await g.say('נשמר.', 2200);
  await g.pointOff();
  await g.sayOff();

  // --- שינוי בלי שמירה, ו«לשמור לפני היציאה?» ---
  await g.click('.se-item >> nth=0 >> .se-item-main', { after: 1000 });
  await g.type('.se-textarea', 'איזו עיר היא בירת ישראל?', { delay: 70, after: 600 });
  await g.pointOff();
  await g.point('.editor-close', { hold: 900 });
  await g.say('שיניתם משהו ושכחתם לשמור?', 2600);
  await g.click('.editor-close', { after: 1200 });
  await g.pointOff();
  await page.waitForSelector('.confirm-box', { timeout: 15000 });
  await g.point('.confirm-box', { hold: 1100, pad: 8 });
  await g.say('התוכנה שואלת לפני היציאה: לשמור, לצאת בלי לשמור, או לחזור לעריכה.', 4400);
  await g.pointOff();
  await g.click('.confirm-box button:has-text("שמירה ויציאה")', { after: 1600 });
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.say('נשמר, והמשחק מוכן.', 2800);
  await g.sayOff();

  await g.card('בפרק הבא', 'שלטים, ריסיבר ושמות המשתתפים', '', 3600);

  const out = await g.finish();
  rmSync(tmp, { recursive: true, force: true });
  return out;
}
