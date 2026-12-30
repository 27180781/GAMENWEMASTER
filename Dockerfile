# בנייה והגשה של מנוע הטריוויה כאתר סטטי (CapRover / כל Docker host)

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# רק vite build, בלי tsc -b: בדיקת הטיפוסים (npm run build המלא, עם הבדיקות) כבר
# רצה ב-GitHub על כל דחיפה ל-main (tests.yml). כאן היא הייתה השלב הכבד ביותר
# (כ-750MB זיכרון וכ-15 שניות מעבד), והבנייה נתקעה בה על השרת, שמריץ עוד כ-30
# אפליקציות על 4GB. vite build לבדו: כ-450MB וכמה שניות, ואותו dist בדיוק.
# התקרה ל-heap של Node עוצרת בשגיאה במקום לחנוק את השרת אם משהו יתנפח.
ENV NODE_OPTIONS=--max-old-space-size=768
RUN npx vite build
ENV NODE_OPTIONS=

# קובצי ההתקנה של תוכנת האופליין נמשכים **לתוך התמונה**, כדי שהלקוח יוריד
# ויתעדכן מהשרת הזה בלבד ולא יפנה ל-GitHub. המשיכה קורית כאן — בצד השרת,
# בזמן הבנייה — ונכשלת ברעש אם קובץ חסר או שה-sha512 אינו תואם ל-latest.yml.
# ARG לביטול (‎--build-arg DESKTOP_ASSETS=0‎) לבנייה מקומית מהירה.
#
# ⚠ הבנייה הזו רצה *במקביל* לפרסום ה-EXE של אותו קומיט (CapRover בונה בדחיפה
# ל-main, ו-build-desktop מחליף את קובצי המהדורה כמה דקות אחר כך). בחלון
# ההחלפה GitHub עונה 504/404 או מגיש פיד ומתקין לא תואמים — לכן המשיכה נעשית
# בסבבים עם המתנה (ראו fetch-desktop-assets.mjs), ורק אחרי כמה דקות של כישלון
# הבנייה נופלת. הגרסה העדכנית ממילא מגיעה גם מהרענון שרץ בעליית המכולה
# (ראו docker-entrypoint.sh).
ARG DESKTOP_ASSETS=1
ENV DESKTOP_ASSETS=$DESKTOP_ASSETS
# כשהריפו פרטי המהדורה נקראת רק עם מפתח (ראו fetch-desktop-assets.mjs).
# CapRover מעביר את משתני הסביבה של האפליקציה גם לבנייה, כ-build args, ולכן
# אותו GITHUB_RELEASES_TOKEN שמוגדר באפליקציה (לרענון שרץ במכולה) מגיע לכאן.
# ARG ולא ENV: הערך זמין רק לשלב הזה, ושלב ה-nginx למטה לא נושא אותו.
ARG GITHUB_RELEASES_TOKEN=""
RUN node tools/fetch-desktop-assets.mjs dist/desktop

FROM nginx:1.27-alpine
# node נדרש לרענון שרץ ברקע במכולה. ~45MB, ובתמורה השרת מפסיק להיות תלוי
# בתזמון הבנייה — ומהדורה חדשה מגיעה ללקוחות בלי פריסה בכלל.
RUN apk add --no-cache nodejs
COPY nginx.conf /etc/nginx/conf.d/default.conf
# כל צופה במסך הצפייה (‎/live/‎) מחזיק חיבור פתוח — ושניים כאן, מהדפדפן ואל
# הממסר. ברירת המחדל של התמונה (1024 חיבורים לכל worker) נגמרת בכמה מאות
# צופים, ואז גם האתר ועדכוני ה-EXE לא עונים. הממסר מגביל את הצופים כך שיישאר
# מקום (maxConnections ב-server/live-relay.mjs). nginx -t עוצר בנייה שבורה.
RUN sed -i 's/worker_connections[[:space:]]*[0-9]*;/worker_connections 16384;/' /etc/nginx/nginx.conf \
 && sed -i 's/^worker_processes[^;]*;/& worker_rlimit_nofile 40000;/' /etc/nginx/nginx.conf \
 && grep -q 'worker_connections 16384;' /etc/nginx/nginx.conf \
 && grep -q 'worker_rlimit_nofile 40000;' /etc/nginx/nginx.conf \
 && nginx -t
COPY --from=build /app/dist /usr/share/nginx/html
COPY tools/fetch-desktop-assets.mjs tools/refresh-desktop-assets.mjs tools/refresh-free-desktop.mjs /app/tools/
# ממסר מסך הצפייה (?view=) — Node בלי תלויות, מאחורי nginx ב-/live/. וידאו
# המנחה (live-video.mjs) קורא את מפתחות Cloudflare ממשתני הסביבה של האפליקציה.
COPY server/live-relay.mjs server/live-video.mjs server/live-stage.mjs /app/server/
# שם שונה מ-/docker-entrypoint.sh של תמונת nginx: ה-ENTRYPOINT שלה ממשיך לרוץ
# כרגיל (ומריץ את סקריפטי ה-init שלה), ואז מפעיל את ה-CMD הזה במקום nginx.
COPY docker-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
# שער ההורדה של הגרסה הניידת וכלי החתימה (קוד גישה) — nginx שואל אותו בכל
# בקשה לקבצים האלה. הקובץ json הוא גיבוב הקוד בלבד.
COPY server/download-gate.mjs server/download-gate.json /app/server/
# עמוד ההורדה הסודי של המהדורה החינמית: גיבובי הקישורים, ותנאי השימוש שהתוכנה מציגה.
# המדריך למפעיל (PDF) נפתח רק מהעמוד, עם אותו קוד קישור.
COPY server/free-download.mjs server/free-download.json server/free-guide.pdf /app/server/
COPY electron/freeTerms.json /app/electron/
EXPOSE 80
CMD ["/entrypoint.sh"]
