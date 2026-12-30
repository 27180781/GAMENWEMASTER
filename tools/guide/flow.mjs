/**
 * מעברים חוזרים בין מסכי התוכנה, כדי שכל פרק לא יחזור עליהם.
 * כתובים מול המסכים האמיתיים — אם מסך ישתנה, ההקלטות ייכשלו כאן בקול רם
 * במקום להמשיך ולהקליט משהו לא נכון.
 */

/** מדווח שהשרת המקומי מאזין, שתוכנת הקליטה מחוברת ושהדונגל מזוהה. */
export async function receiverOnline(page) {
  await page.evaluate(() => {
    window.__desk.server({ listening: true, port: 8090 });
    window.__desk.receiver({ connected: true, who: '127.0.0.1' });
    window.__desk.clicker({ type: 'status', code: 1, status: 'connected' });
  });
  await page.waitForTimeout(700);
}

/**
 * מסך "איך משחקים?" ← שלטים ← מסך ההמתנה ← לובי המשחק.
 * הדיווח על הריסיבר נשלח פעמיים: פעם ראשונה כדי לשחרר את ההמתנה, ופעם שנייה
 * אחרי שהלובי עלה — כי המנוי לאירועים נוצר רק כשמסך המשחק נטען.
 */
export async function enterClickerGame(g) {
  const { page } = g;
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.click('button:has(.clicker-choice-title:text-is("שחק עם שלטים"))', { after: 1200 });
  // הטבעת נשארת במקום שבו היה הכרטיס — בלי זה היא ריחפה באמצע הלובי כל הפרק.
  await g.pointOff();
  await receiverOnline(page);
  await page.waitForSelector('.lobby-screen', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await receiverOnline(page);
}

/** אותות הרכיב החדש (rfGameBridge.cjs), שהמהדורה החינמית קולטת דרכו. */
const RF_CODES = { connected: 9, disconnected: 10, connecting: 11, not_connected: 12 };

/**
 * הרכיב החדש (rf-receiver) עלה, ומדווח על הריסיברים: status כמו של הגשר, ו-receivers
 * = כמה ריסיברים פתוחים. בלי חלון קליטה, בלי Connect ובלי פורט.
 */
export async function newReceiver(page, status = 'connected', receivers = status === 'connected' ? 1 : 0) {
  await page.evaluate(
    ([s, c, n]) => {
      window.__desk.receiver({ connected: true, who: 'rf-receiver' });
      window.__desk.clicker({ type: 'status', code: c, status: s, receivers: n });
    },
    [status, RF_CODES[status], receivers],
  );
  await page.waitForTimeout(700);
}

/**
 * כמו enterClickerGame, עם הרכיב החדש: «שחק עם שלטים» ← לובי המשחק. status = מה
 * הרכיב מדווח כשהלובי עולה (למשל 'not_connected' כשהריסיבר עוד לא חובר).
 */
export async function enterClickerGameNew(g, status = 'connected') {
  const { page } = g;
  await page.waitForSelector('.clicker-intro-screen', { timeout: 15000 });
  await g.click('button:has(.clicker-choice-title:text-is("שחק עם שלטים"))', { after: 1200 });
  await g.pointOff();
  await newReceiver(page, status);
  await page.waitForSelector('.lobby-screen', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await newReceiver(page, status);
}
