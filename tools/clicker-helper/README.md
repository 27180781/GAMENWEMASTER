# עוזר השלטים (ClickerHelper.exe)

משחק קליקרים מהדפדפן: תוכנה קטנה שמותקנת פעם אחת במחשב המפעיל, עולה לבד עם
Windows, מחזיקה את הריסיברים ומעבירה את הלחיצות למשחק שפתוח בדפדפן.

- **הקליטה** היא אותו רכיב של תוכנת ההפעלה: `electron/rfReceiver.cjs` מריץ את
  `rf-receiver.exe` (נארז בתוך הקובץ ונפרס לתיקיית ההתקנה), ו-`electron/rfGameBridge.cjs`
  מחבר לבד את כל הריסיברים (1–650, «התחבר לרסיברים מרובים»), חוזר אחרי ניתוק ומדווח מצב.
- **החיבור לדפדפן**: `ws://127.0.0.1:27181/clickers` (`protocol.cjs` = `src/app/webClickers.ts`,
  לשמור זהים; `tests/clickerHelper.test.ts` בודק). רק מ-127.0.0.1, רק מדף שמקורו אתר המנוע
  (או localhost בפיתוח), ורק עם Host מקומי. אין שום תקשורת החוצה.
- **הריסיבר פתוח רק כשמשחק ביקש** (`{"cmd":"start"}`), ומשתחרר 5 שניות אחרי שהדף האחרון
  נסגר. כך תוכנת ההפעלה או ה-CRM יכולים להשתמש בו כשאין משחק בדפדפן.
- **אף פעם לא שני מקורות יחד**: כשהעוזר עונה, הדפדפן סוגר את ה-WebHID שלו, אחרת כל לחיצה
  הייתה נספרת פעמיים.

## התקנה

הפעלה של `ClickerHelper.exe` שהורד (מ-`/desktop/ClickerHelper.exe` באתר המנוע):
מעתיק את עצמו ל-`%LOCALAPPDATA%\HavayaClickerHelper\`, רושם הפעלה אוטומטית ב-
`HKCU\…\Run` (בלי הרשאות מנהל), מפעיל את העותק המותקן ומציג הודעה. הפעלה של גרסה חדשה
מחליפה את הקודמת. `ClickerHelper.exe --uninstall` מסיר את ההפעלה האוטומטית.
יומן: `helper.log` בתיקיית ההתקנה. בדיקה ידנית: `http://127.0.0.1:27181/` בדפדפן.

הקובץ אינו חתום, ולכן בהורדה הראשונה Windows SmartScreen עשוי להזהיר («מידע נוסף» ›
«הפעל בכל זאת»). Chrome שואל פעם אחת אם לאפשר לאתר גישה לרשת המקומית: צריך לאשר.

## בנייה

`node tools/clicker-helper/build.mjs <גרסה>` ב-Windows עם Node 22 (Node SEA + postject,
ואז ה-subsystem בכותרת ה-PE עובר ל-GUI כדי שלא ייפתח חלון מסוף). ב-CI:
`.github/workflows/build-clicker-helper.yml`, שמעלה את הקובץ למהדורה `desktop-latest`;
`tools/fetch-desktop-assets.mjs` מושך אותו לאתר כשהוא קיים.

בפיתוח: `node tools/clicker-helper/main.cjs --background` (בלי התקנה).
