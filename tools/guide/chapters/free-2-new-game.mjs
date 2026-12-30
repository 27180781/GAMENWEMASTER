/**
 * המהדורה החינמית, פרק 2 — בניית משחק חדש: שם, העורך, שאלה עם תשובה נכונה,
 * בדיקת השקופית, סקר, שמירה, ייצוא לקובץ והמקום של המשחק ברשימת המחשב.
 */

import { openGuide } from '../harness.mjs';
import { FREE_DEMO_GAME, demoZipB64 } from '../demoGame.mjs';
import { ofTotal } from '../chapters.mjs';

export const meta = {
  edition: 'free',
  slug: 'free-2-mishak-chadash',
  index: 'פרק 2',
  name: 'בניית משחק חדש',
  blurb: 'שם למשחק, שאלות ותשובות, סקר, שמירה וייצוא לקובץ.',
};

export async function record() {
  const g = await openGuide({
    ...meta,
    // ה-ZIP לא נפתח (lastGame: false), אבל הגשר המדומה צריך קובץ.
    zipB64: await demoZipB64(FREE_DEMO_GAME),
    lastGame: false,
    gate: { configured: true, enabled: false },
    device: { id: '48217730', permissions: { createGame: true, editGame: true }, freeEmail: 'events@example.com' },
    version: '1.0.6',
  });
  const { page } = g;

  await g.card('בניית משחק חדש', 'שאלות, תשובות, שמירה וייצוא', ofTotal(meta), 3800);
  await g.cardOff();

  // --- יצירה ---
  await page.waitForSelector('.offline-open-screen', { timeout: 15000 });
  await g.point('.offline-open-new', { hold: 1100 });
  await g.say('מתחילים במסך הראשי: «בניית משחק חדש».', 3200);
  await g.click('.offline-open-new', { after: 1100 });
  await g.sayOff();
  await page.waitForSelector('.new-game-box', { timeout: 15000 });
  await g.type('.new-game-name input', 'חידון ערב משפחתי', { delay: 90, after: 700 });
  await g.say('נותנים למשחק שם.', 2600);
  await g.pointOff();
  await g.point('.new-game-box .gate-note', { hold: 900, pad: 6 });
  await g.say('המשחק נשמר במחשב הזה. משחק במהדורה החינמית תמיד לשלטים, בלי הגבלת משתתפים.');
  await g.pointOff();
  await g.click('.new-game-box .gate-primary', { after: 1600 });
  await page.waitForSelector('.editor-screen', { timeout: 15000 });
  await g.sayOff();

  // --- העורך ---
  await g.point('.ge-sidebar', { hold: 1000, pad: 4 });
  await g.say('זה העורך. כאן הגדרות המשחק: צבעים, רקעים, מוזיקה וניקוד.');
  await g.pointOff();
  await g.point('.ge-slides', { hold: 900, pad: 4 });
  await g.say('כאן רשימת השקופיות של המשחק.', 3000);
  await g.pointOff();
  await g.point('.ge-canvas', { hold: 900, pad: 4 });
  await g.say('וכאן עורכים את השקופית שנבחרה.', 3000);
  await g.pointOff();

  // --- השקופית הראשונה ---
  await g.point('.se-check', { hold: 1200, pad: 6 });
  await g.say('המשחק נפתח עם שאלה ריקה, והתוכנה אומרת מה עוד חסר בה.');
  await g.pointOff();
  await g.type('.se-textarea', 'כמה חודשים יש בשנה מעוברת?', { delay: 70, after: 500 });
  await g.say('כותבים את השאלה…', 2400);
  await g.type('.se-answer-text >> nth=0', '11', { delay: 110, after: 300 });
  await g.say('…ואת התשובות.', 2000);
  await g.type('.se-answer-text >> nth=1', '12', { delay: 110, after: 300 });
  await g.type('.se-answer-text >> nth=2', '13', { delay: 110, after: 300 });
  await g.type('.se-answer-text >> nth=3', '14', { delay: 110, after: 500 });
  await g.pointOff();
  // יציאה מהשדה האחרון: התשובה נשמרת בטיוטה כשעוזבים אותו.
  await page.locator('.se-head-title').first().click();
  await g.wait(400);
  await g.point('.se-check--ok', { hold: 1000, pad: 6 });
  await g.say('כשהשאלה והתשובות מלאות, כתוב למעלה: «השקופית מוכנה למשחק».', 3800);
  await g.pointOff();
  await g.point('.se-tick >> nth=0', { hold: 900, pad: 10 });
  await g.say('העיגול הירוק מסמן את התשובה הנכונה. בהתחלה הוא על התשובה הראשונה.', 4000);
  await g.pointOff();
  await g.point('.se-tick >> nth=2', { hold: 900, pad: 10 });
  await g.say('כאן התשובה הנכונה היא 13: לוחצים על העיגול שלידה.', 3400);
  await g.click('.se-tick >> nth=2', { after: 1200 });
  await g.pointOff();

  await g.point('.se-num-row', { hold: 1100, pad: 6 });
  await g.say('כאן קובעים כמה שניות יש להצבעה, וכמה נקודות מקבל מי שעונה נכון.');
  await g.pointOff();
  await g.point('.se-media-grid', { hold: 1100, pad: 6 });
  await g.say('וכאן מוסיפים תמונה ליד השאלה, או רקע משלה לשקופית. גם סרטון לפני השאלה.');
  await g.pointOff();
  await g.sayOff();

  // --- סקר ---
  await g.point('.ge-typebar', { hold: 1100, pad: 4 });
  await g.say('שקופית חדשה מוסיפים מכאן, לפי הסוג: שאלה, סקר, תשובות תמונה, מדיה או כותרת.');
  await g.click('.ge-type:has-text("סקר")', { after: 1200 });
  await g.pointOff();
  await g.point('.se-item--sel', { hold: 1100, pad: 4 });
  await g.say('בשקופית שעוד חסר בה משהו מופיע ברשימה סימן אדום.', 3600);
  await g.pointOff();
  await g.type('.se-textarea', 'לאן ניסע בטיול המשפחתי הבא?', { delay: 65, after: 400 });
  await g.say('בסקר אין תשובה נכונה: המסך מראה כמה בחרו בכל תשובה.');
  await g.type('.se-answer-text >> nth=0', 'הצפון', { delay: 90, after: 300 });
  await g.type('.se-answer-text >> nth=1', 'ירושלים', { delay: 90, after: 300 });
  await g.pointOff();
  await g.point('.se-add-answer', { hold: 900 });
  await g.say('וכשצריך עוד תשובה — «הוסף תשובה».', 3000);
  await g.click('.se-add-answer', { after: 600 });
  await g.type('.se-answer-text >> nth=2', 'ים המלח', { delay: 90, after: 500 });
  await g.pointOff();
  await page.locator('.se-head-title').first().click();
  await g.wait(500);
  await g.point('.se-check--ok', { hold: 1000, pad: 6 });
  await g.say('גם הסקר מוכן.', 2600);
  await g.pointOff();
  await g.point('.ge-check-btn', { hold: 1100, pad: 6 });
  await g.say('ולמעלה בודקים את כל המשחק בבת אחת. על זה בפרק הבא.');
  await g.pointOff();
  await g.sayOff();

  // --- שמירה ---
  await g.point('.editor-save', { hold: 1100 });
  await g.say('שומרים: «שמור לקובץ המשחק», או Ctrl+S במקלדת.', 3600);
  await g.click('.editor-save', { after: 1500 });
  await g.point('.editor-saved', { hold: 900, pad: 4 });
  await g.say('נשמר.', 2200);
  await g.pointOff();
  await g.point('.editor-close', { hold: 900 });
  await g.say('וסוגרים את העורך. אם שכחתם לשמור, התוכנה תשאל לפני היציאה.');
  await g.click('.editor-close', { after: 1600 });
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.say('המשחק מוכן. איך משחקים בו — בפרקים 4 ו-5.', 3800);
  await g.sayOff();

  // --- ייצוא לקובץ ---
  const exportBtn = 'button.settings-pick-another:has-text("ייצוא המשחק לקובץ")';
  await g.point(exportBtn, { hold: 1100 });
  await g.say('רוצים להעביר את המשחק למחשב אחר, או לשמור עותק? «ייצוא המשחק לקובץ».');
  await g.click(exportBtn, { after: 1200 });
  await page.waitForSelector('.confirm-box', { timeout: 15000 });
  await g.point('.confirm-box', { hold: 1200, pad: 8 });
  await g.say('המשחק נשמר בקובץ ZIP אחד, עם כל התמונות והסרטונים שבו.');
  await g.say('במחשב השני פותחים אותו ב«פתיחת קובץ משחק (ZIP)».', 3600);
  await g.pointOff();
  await g.click('.confirm-box button:has-text("סגירה")', { after: 1000 });
  await g.sayOff();

  // --- ברשימת המחשב ---
  await g.click('button:has-text("טען משחק אחר")', { after: 1400 });
  await page.waitForSelector('.lib', { timeout: 15000 });
  await g.point('.lib-item:first-child', { hold: 1200, pad: 4 });
  await g.say('המשחק נמצא ברשימת המשחקים שבמחשב, עם הסימן ✨ נבנה במחשב.');
  await g.say('אין לו עותק באינטרנט: הקובץ שייצאתם הוא הגיבוי שלו.', 3800);
  await g.pointOff();
  await g.sayOff();

  await g.card('בפרק הבא', 'בדיקת המשחק ויבוא שאלות מאקסל', '', 3400);

  return g.finish();
}
