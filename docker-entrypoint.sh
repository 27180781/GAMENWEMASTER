#!/bin/sh
# נקודת הכניסה של מכולת האתר.
#
# nginx עולה **מיד**, והרענון של קובצי ההתקנה רץ ברקע. הסדר הזה חשוב: משיכה
# של ~215MB לפני העלייה הייתה מעכבת את בדיקת הבריאות של CapRover בדקות
# ארוכות, ומכולה שנראית תקועה נהרגת ומופעלת שוב — לולאה שלא נגמרת.
#
# הרענון לעולם אינו מפיל את השרת: הוא מושך לתיקייה זמנית ומחליף רק בהצלחה,
# ובכישלון נשארים בדיוק הקבצים שנצרבו בתמונה.
set -e

node /app/tools/refresh-desktop-assets.mjs /usr/share/nginx/html/desktop &
# המהדורה החינמית (מהדורת free-latest) ל-/desktop-free — המתקין והעדכונים.
node /app/tools/refresh-free-desktop.mjs /usr/share/nginx/html/desktop-free &

# ממסר מסך הצפייה (‎/live/‎ ב-nginx.conf). רץ בלולאה: אם הוא נופל הוא עולה שוב
# אחרי שנייה, והמסכים הראשיים שולחים לו מצב מלא בשידור הבא. נפילה שלו לא
# נוגעת באתר ובעדכוני ה-EXE.
( while true; do node /app/server/live-relay.mjs || true; sleep 1; done ) &

# שער ההורדה של הגרסה הניידת וכלי החתימה (server/download-gate.mjs). גם הוא
# בלולאה. כשהוא למטה הקבצים האלה לא יורדים (nginx עונה 500), וכל השאר — האתר,
# המתקין והעדכונים — ממשיך כרגיל. כלי חתימה שלא קיבל בסיס חדש חותם על מה שיש לו.
( while true; do node /app/server/download-gate.mjs || true; sleep 1; done ) &

# עמוד ההורדה הסודי של המהדורה החינמית ושער המתקין שלה (server/free-download.mjs).
# כשהוא למטה עמוד ההורדה והמתקין לא זמינים; העדכונים לתוכנה שכבר מותקנת
# מחכים לסבב הבא, וכל השאר ממשיך כרגיל.
( while true; do node /app/server/free-download.mjs || true; sleep 1; done ) &

exec nginx -g 'daemon off;'
