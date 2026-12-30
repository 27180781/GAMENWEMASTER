/**
 * המהדורה החינמית, פרק 1 — הפתיחה הראשונה (המייל של המפעיל ותנאי השימוש,
 * קוד הגישה שאפשר לדלג עליו) והמסך הראשי: בניית משחק, פתיחת קובץ, קוד משחק,
 * ההדרכה והעדכונים.
 */

import { openGuide } from '../harness.mjs';
import { FREE_DEMO_GAME, demoZipB64 } from '../demoGame.mjs';
import { ofTotal } from '../chapters.mjs';

export const meta = {
  edition: 'free',
  slug: 'free-1-pticha',
  index: 'פרק 1',
  name: 'פתיחת התוכנה',
  blurb: 'הפתיחה הראשונה, תנאי השימוש, ומה יש במסך הראשי.',
};

export async function record() {
  const g = await openGuide({
    ...meta,
    zipB64: await demoZipB64(FREE_DEMO_GAME),
    lastGame: false,
    gate: { configured: false, enabled: false },
    // freeEmail: null — התקנה חדשה: עוד לא הוקלד מייל ועוד לא אושרו התנאים.
    device: { id: '48217730', permissions: { createGame: true, editGame: true }, freeEmail: null },
    version: '1.0.6',
  });
  const { page } = g;

  await g.card('פתיחת התוכנה', 'הפעם הראשונה והמסך הראשי', ofTotal(meta), 3800);
  await g.cardOff();

  // --- המייל ותנאי השימוש: פעם אחת, בפתיחה הראשונה ---
  await page.waitForSelector('.free-email', { timeout: 15000 });
  await g.point('.free-email-input', { hold: 1000, pad: 6 });
  await g.say('בפתיחה הראשונה מקלידים את המייל של מי שמפעיל את התוכנה.', 3600);
  await g.type('.free-email-input', 'events@example.com', { delay: 70, after: 700 });
  await g.say('לא צריך אינטרנט כדי להמשיך. כשהמחשב יתחבר, המייל יישלח לחוויה בקליק.');
  await g.pointOff();
  await g.point('.free-terms', { hold: 1400, pad: 6 });
  await g.say('קוראים את תנאי השימוש: התוכנה לשימוש עצמי, ואין להעביר אותה לאחרים.');
  await g.pointOff();
  await g.click('.free-terms-agree input', { after: 900 });
  await g.say('מאשרים, וממשיכים.', 2400);
  await g.click('.free-email button[type=submit]', { after: 1400 });
  await g.sayOff();

  // --- קוד הגישה: לא חובה ---
  await page.waitForSelector('.gate-box', { timeout: 15000 });
  await g.point('.gate-box', { hold: 1200, pad: 8 });
  await g.say('אחר כך התוכנה מציעה קוד גישה. הוא לא חובה.', 3400);
  await g.say('הקוד חוסם בנייה, עריכה ומחיקה של משחקים, כדי שלא ישנו אותם בטעות באולם.');
  await g.say('לשחק אפשר תמיד, גם בלי הקוד. נמשיך בלי קוד.', 3400);
  await g.pointOff();
  await g.click('.gate-plain', { after: 1300 });
  await g.sayOff();

  // --- המסך הראשי ---
  await page.waitForSelector('.offline-open-screen', { timeout: 15000 });
  await g.point('.offline-open-card', { hold: 1200, pad: 10 });
  await g.say('זה המסך הראשי של התוכנה. מכאן מתחילים כל פעם.', 3400);
  await g.pointOff();

  await g.point('.offline-open-new', { hold: 1200 });
  await g.say('«בניית משחק חדש» פותח את העורך: שאלות, תמונות, סרטונים ומוזיקה. עליו בפרק הבא.');
  await g.pointOff();

  await g.point('.offline-open-load', { hold: 1000 });
  await g.say('קיבלתם משחק בקובץ (ZIP), או ייצאתם אותו ממחשב אחר? פותחים אותו כאן.');
  await g.pointOff();

  await g.point('.offline-open-code', { hold: 1000, pad: 4 });
  await g.say('ויש לכם קוד משחק מחוויה בקליק? מקלידים אותו כאן, והמשחק יורד מהאינטרנט.');
  await g.pointOff();

  await g.point('.guide-open', { hold: 1000, pad: 8 });
  await g.say('כאן נמצאים הסרטונים האלה, בכל פעם שצריך.', 3200);
  await g.pointOff();

  await g.point('.gate-link', { hold: 900 });
  await g.say('וכאן מגדירים את קוד הגישה, אם תרצו אותו אחר כך.', 3400);
  await g.pointOff();

  // --- עדכוני התוכנה ---
  await g.point('.version-line', { hold: 1000, pad: 6 });
  await g.say('למטה מופיעה גרסת התוכנה. תיקונים יורדים לבד, ברקע, כשיש אינטרנט.');
  await page.evaluate(() => window.__desk.update({ state: 'ready', version: '1.0.7' }));
  await g.wait(900);
  await g.pointOff();
  await g.point('.update-badge', { hold: 1000, pad: 6 });
  await g.say('תיקון שירד מותקן כשסוגרים את התוכנה, ולעולם לא באמצע משחק.');
  await g.pointOff();
  await g.sayOff();

  await g.card('בפרק הבא', 'בונים משחק חדש: שאלות, תמונות ושמירה', '', 3400);

  return g.finish();
}
