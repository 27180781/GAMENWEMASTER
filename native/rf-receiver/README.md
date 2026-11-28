# rf-receiver — רכיב הקליטה החדש (בדיקה)

קובץ קונסולה קטן שקורא ריסיברים של קליקרים דרך ספריית היצרן **librf21x v399**
(EnjoyARS, יולי 2024; המקור ב-`vendor/`). מסך «בדיקת ריסיברים» בתוכנה מפעיל אותו
מוסתר (`electron/rfReceiver.cjs`), ומדבר איתו בשורות JSON על stdin/stdout — בלי
חלון, בלי פורט ובלי רשת. הפרוטוקול מתועד בראש `rf-receiver.cpp`.

המשחק עצמו עדיין קולט דרך `RF317SocketForm.exe` (פורט 8090, `clickerServer.cjs`).

## בנייה

```
sudo apt-get install g++-mingw-w64-x86-64
bash native/rf-receiver/build.sh   # → electron/receiver/rf-receiver.exe
```

הקובץ נבנה סטטית (תלוי רק ב-KERNEL32, msvcrt ו-SETUPAPI של Windows), ונארז עם
`electron/receiver` (extraResources). אחרי שינוי במקור — לבנות ולהעלות גם את ה-exe.

## שינויים במקור של היצרן

- נשאר רק HID (`hid://`); הוסרו serial, socket, linux ו-mac.
- `gsp/hidapi/windows/hid.c`: ריסיבר מזוהה גם לפי שם המוצר
  «HID Audience Response System» — שבבי CP2110 החדשים (2021) מגיעים עם PID אחר.
- `gsp/hidapi/windows/hid.c`: הרשימה (`hid_enumerate`) פותחת כל התקן לקריאת פרטים
  בלבד (בלי הרשאת קריאה/כתיבה, עם שיתוף), כמו ב-hidapi העדכני. במקור היא פתחה
  לקריאה וכתיבה, וריסיבר שכבר פתוח (אצלנו או בתוכנה אחרת) נעלם מהרשימה, ולכן
  ריסיבר שנפתח דווח כמנותק שנייה אחר כך. התקן שאי אפשר לפתוח גם כך עדיין מופיע
  ברשימה, עם VID/PID מתוך הנתיב ובלי שמות.
- `gsp/gsp-hid.cpp`: `hid://path:<נתיב>` פותח ריסיבר לפי נתיב ה-USB, כך ששני
  ריסיברים עם אותו SN נשארים שני ריסיברים.
- `rf21x/rf219.cpp`: הצהרות שהוקדמו כדי ש-gcc יסכים לקמפל (בלי שינוי התנהגות).

### קריאת SN (rf219.cpp)
`readDeviceSerialNumber` מנסה פעמיים (המתנה 100 ואז 500 מ"ש), ושומרת את התשובה הגולמית של הניסיון האחרון
ב-`g_rf21x_lastSnReply`. כשהקריאה נכשלת, `readSn` מחזיר אותה בשדה `raw`, ומסך הבדיקה מציג אותה ביומן.

### בתים שלא הפכו להודעה (rf219.cpp, rf21x-base.cpp)

`RF219::_processPackage` זורקת בשקט חבילה תקינה ש-`data[3]` שלה לא מוכר, ו-`dataRecvEvent` מדלגת
על בתים שאינם חבילה. עכשיו שתיהן רושמות אותם בתור של הריסיבר (`RF21x::_noteDropped`, עד 50),
והרכיב שולח כל אחד כ-`{"ev":"rx","why":"unknown|skipped|overflow","raw":".."}`
(`rf21x_takeDropped` ב-`rf21x-api.cpp`). כך אפשר לראות מה הריסיבר עונה על פקודה שהספרייה לא מכירה.

המאגר של `dataRecvEvent` היה `static`, משותף לכל ה-219/317 הפתוחים, ושני thread-ים של שני
ריסיברים כתבו אליו יחד. הוא עכשיו שדה של כל ריסיבר (`_rxBuf`, `_rxLen`).
