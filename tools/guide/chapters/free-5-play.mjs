/**
 * המהדורה החינמית, פרק 5 — המשחק עצמו: מסך ההתחברות, שאלה מהתחלה ועד חשיפת
 * התשובה, המקשים, תפריט המפעיל, מסך המנצחים, ואיפה התוצאות נשמרות.
 *
 * הסדר בשקופית הוא סדר המפעיל (advanceStep ב-GameHost.tsx), כמו בפרק 5 של המהדורה
 * המלאה: השאלה עולה ← כל רווח חושף תשובה ← רווח פותח את ההצבעה ← רווח סוגר ←
 * רווח חושף את הנכונה ← רווח לשקופית הבאה. הקליטה דרך הרכיב החדש (flow.mjs).
 */

import { openGuide } from '../harness.mjs';
import { FREE_DEMO_GAME, demoZipB64 } from '../demoGame.mjs';
import { enterClickerGameNew } from '../flow.mjs';
import { ofTotal } from '../chapters.mjs';

export const meta = {
  edition: 'free',
  slug: 'free-5-mishak',
  index: 'פרק 5',
  name: 'משחקים!',
  blurb: 'מסך ההתחברות, שאלה מההתחלה ועד התשובה, המקשים, המנצחים והתוצאות.',
};

const CODE = 'local-1';

export async function record() {
  // טיימר ארוך מהרגיל, שלא ייגמר לבד באמצע ההסבר ויסגור את ההצבעה לפני הרווח.
  const game = {
    ...FREE_DEMO_GAME,
    questions: FREE_DEMO_GAME.questions.map((q) => ({ ...q, question: { ...q.question, timeForQue: 45 } })),
  };
  const g = await openGuide({
    ...meta,
    zipB64: await demoZipB64(game),
    lastGame: CODE,
    library: [{ code: CODE, name: game.name, local: true, game }],
    gate: { configured: true, enabled: false },
    device: { id: '48217730', permissions: { createGame: true, editGame: true }, freeEmail: 'events@example.com' },
    version: '1.0.6',
  });
  const { page } = g;
  const key = async (k, ms = 1600) => {
    await page.keyboard.press(k);
    await page.waitForTimeout(ms);
  };
  const press = async (pairs, gap = 700) => {
    for (const [id, btn] of pairs) {
      await page.evaluate(([n, b]) => window.__desk.press(n, b), [id, btn]);
      await page.waitForTimeout(gap);
    }
  };

  await g.card('משחקים!', 'מההתחברות ועד מסך המנצחים', ofTotal(meta), 3600);
  await g.cardOff();

  // --- איפה התוצאות ---
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.pointMaybe('button.settings-pick-another:has-text("תוצאות של משחקים קודמים")', { hold: 1100 });
  await g.say('דבר אחד לפני שמתחילים: התוצאות של כל משחק נשמרות לאקסל במחשב, ומכאן פותחים אותן.');
  await g.pointOff();
  await g.sayOff();

  await enterClickerGameNew(g, 'connected');

  // --- הלובי ---
  await g.say('זהו מסך ההתחברות. כל שלט שנלחץ מצטרף כאן.');
  await press([[11, 1], [12, 1], [13, 1], [14, 1]], 550);
  await g.wait(900);
  await g.say('כשכולם מחוברים — מקש רווח מתחיל את המשחק.', 3600);
  await g.sayOff();
  await key('Space', 2600);

  // --- שאלה, תשובות, הצבעה, חשיפה ---
  await page.waitForSelector('.q-screen', { timeout: 15000 });
  await g.say('השאלה עולה מיד. רווח הוא המקש המרכזי: כל לחיצה מקדמת צעד אחד.', 4400);
  await g.say('כל רווח חושף תשובה אחת…', 1200);
  for (let i = 0; i < game.questions[0].question.answers.length; i++) await key('Space', 1100);
  await g.say('…ורווח נוסף מפעיל את הטיימר ופותח את ההצבעה.', 1600);
  await key('Space', 2000);
  await g.say('עכשיו המשתתפים לוחצים בשלט על מספר התשובה.', 1400);
  await press([[11, 1], [12, 1], [13, 2], [14, 1]]);
  await g.wait(800);
  await g.point('.q-splitbar', { hold: 1000, pad: 6 });
  await g.say('הפס למטה מראה, תוך כדי ההצבעה, כמה צדקו וכמה טעו.', 3400);
  await g.pointOff();
  await g.say('רווח עוצר את הטיימר וסוגר את ההצבעה. גם סוף הטיימר סוגר אותה.', 1600);
  await key('Space', 3000);
  await g.say('רווח נוסף חושף את התשובה הנכונה…', 1400);
  await key('Space', 3400);
  await g.say('…ועוד רווח עובר לשאלה הבאה.', 1400);
  await key('Space', 2200);
  await g.say('אפשר גם לקבוע שהשלבים יתקדמו לבד: בעריכת המשחק, «מהלך המשחק».');
  await g.sayOff();

  // --- המקשים ---
  await g.card(
    'המקשים',
    'רווח — השלב הבא\n2 — צעד אחורה\n1 — טבלת המובילים\n3 — מחיאות כפיים\n4 / 5 — עוד 10 שניות / פחות 10 שניות\n6 — עצירת הטיימר והמשך\nR — הגרלה בין המשתתפים\nX — מסך ההתחברות',
    'המקשים 0 עד 6 עובדים גם משלט המנחה',
    8200,
  );
  await g.cardOff();

  await key('Digit1', 1800);
  await g.say('1 פותח את טבלת המובילים, ולחיצה נוספת סוגרת אותה.', 3800);
  await key('Digit1', 1200);
  await g.sayOff();

  // X מאפס רק את רשימת התצוגה: השחקנים נשארים מחוברים, וכל שלט שנלחץ מופיע בה מחדש.
  await key('KeyX', 1600);
  await g.say('X פותח שוב את מסך ההתחברות, עם רשימה ריקה.', 3200);
  await press([[11, 1], [12, 1], [13, 1], [14, 1], [15, 1]], 500);
  await g.say('כל מי שלוחץ עכשיו מופיע בה. כך בודקים שכל השלטים עובדים, ומצרפים משתתפים חדשים.');
  await g.say('אף אחד לא מתנתק, והניקוד נשמר.', 3000);
  await key('Space', 1400);
  await g.say('ורווח חוזר בדיוק לאן שהיינו.', 3000);
  await g.sayOff();

  // --- תפריט המפעיל ---
  await g.point('.operator-menu-fab', { hold: 1200 });
  await g.say('הכפתור ☰ בפינה פותח את תפריט המפעיל.', 3200);
  await g.click('.operator-menu-fab', { after: 1200 });
  await g.point('.operator-menu-panel', { hold: 1600, pad: 6 });
  await g.say('שם: קפיצה לכל שקופית, שמירת התוצאות לאקסל, עוצמת הקול וסיום המשחק.');
  await g.pointOff();
  await g.point('.operator-controls button:has-text("סיום משחק")', { hold: 1000, pad: 6 });
  await g.say('«סיום משחק ומעבר לזוכים» קופץ ישר למסך המנצחים.', 3600);
  await g.click('.operator-controls button:has-text("סיום משחק")', { after: 2200 });
  await g.pointOff();
  await g.sayOff();

  // --- המנצחים ---
  await g.say('מסך המנצחים: כל רווח חושף מקום אחד, מהאחרון לראשון.', 3800);
  for (let i = 0; i < 3; i++) await key('Space', 2600);
  await g.wait(1600);
  await g.say('והתוצאות כבר שמורות באקסל, במחשב.', 3200);
  await g.sayOff();

  await g.card('סוף המדריך', 'בהצלחה באירוע!', '', 4200);

  return g.finish();
}
