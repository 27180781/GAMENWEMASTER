/**
 * ההולך היחיד על כל שדות המדיה של קובץ משחק — המקור המשותף לשלושת הצרכנים:
 *   • mediaLoader.orderedMediaUrls — טעינה מוקדמת לפי סדר עדיפות.
 *   • mediaCheck.collectMediaRefs — בדיקת קישורים שבורים בטעינה.
 *   • zipLoader — מיפוי נתיבים יחסיים ל-Blob URLs (קריאה+כתיבה).
 * שדה מדיה חדש שמתווסף למשחק מתווסף כאן פעם אחת ומכוסה בשלושתם.
 *
 * הסדר קבוע והוא גם סדר העדיפות לטעינה: מדיית הלובי (פתיחה/לוגו/רקע שאלות) →
 * שקופיות לפי סדרן → רקע טבלת המובילים → סאונדים.
 */

import type { GameFile } from '../engine/index.ts';

export interface MediaField {
  get: () => string;
  set: (value: string) => void;
  /** תיאור היכן המדיה משמשת — לדיווחי בדיקה/נכסים חסרים. */
  label: string;
  /**
   * `'narration'` = קטע קריינות. לפי ENGINE-narration.md הקטעים **אינם** חלק
   * ממדיית המשחק: הם לא נספרים ב-`assets`, לא נטענים מראש בטעינה החוסמת ולא
   * נבדקים בבדיקת הקישורים השבורים — קטע שלא נטען מדולג בשקט (`NarrationPlayer`
   * טוען אותם בעצמו ברקע). הצרכן היחיד שכן רואה אותם הוא `zipLoader`, שממפה
   * להם נתיבים יחסיים בחבילה האופליינית.
   */
  kind?: 'narration';
}

export const SOUND_LABELS: Record<string, string> = {
  playersConnectingMediaSound: 'סאונד התחברות',
  showQuestionMediaSound: 'סאונד הצגת שאלה',
  winnersMediaSound: 'סאונד זוכים',
  winnersListMediaSound: 'סאונד טבלת זוכים',
  genericMediaSound: 'סאונד כללי',
  timerMediaSound: 'סאונד טיימר',
  inShowAnsMediaSound: 'סאונד חשיפת תשובה',
};

export function mediaFields(game: GameFile): MediaField[] {
  const fields: MediaField[] = [];
  const push = (obj: { src: string }, label: string) =>
    fields.push({ get: () => obj.src, set: (v) => (obj.src = v), label });

  const s = game.setting;
  // מדיית הלובי — נטענת ראשונה (המסך הראשון שהקהל רואה)
  push(s.gameMedia, 'מדיית פתיחה');
  push(s.logo, 'לוגו');
  push(s.triviaMedia, 'רקע שאלות');

  game.questions.forEach((slide, i) => {
    const n = `שקופית ${i + 1}`;
    push(slide.openMedia, `${n} · מדיית פתיחה`);
    fields.push({
      get: () => slide.question.src,
      set: (v) => (slide.question.src = v),
      label: `${n} · תמונת שאלה`,
    });
    push(slide.backgroundMedia, `${n} · רקע`);
    push(slide.setting.slidBackgroundMedia, `${n} · רקע שקופית`);
    push(slide.endMedia, `${n} · מדיית סיום`);
    // המנגינה של שקופית «הגרלה» (function.draw.music) — נטענת מראש וממופה בחבילה כמו כל צליל.
    const drawMusic = slide.type === 'function' ? slide.function?.draw?.music : undefined;
    if (drawMusic) {
      fields.push({
        get: () => drawMusic.src ?? '',
        set: (v) => (drawMusic.src = v),
        label: `${n} · מנגינת ההגרלה`,
      });
    }
    // המנגינה של «מסך מנצחים» / «טבלת מובילים» בשקופית פונקציה (function.screen.music).
    const screenMusic = slide.type === 'function' ? slide.function?.screen?.music : undefined;
    if (screenMusic) {
      fields.push({
        get: () => screenMusic.src ?? '',
        set: (v) => (screenMusic.src = v),
        label: `${n} · מנגינת המסך`,
      });
    }
    // תמונת הפרס של שקופית «הגרלה» (function.draw.prizeImage) — נטענת מראש וממופה בחבילה.
    const prizeImage = slide.type === 'function' ? slide.function?.draw?.prizeImage : undefined;
    if (prizeImage) {
      fields.push({
        get: () => prizeImage.src ?? '',
        set: (v) => (prizeImage.src = v),
        label: `${n} · תמונת הפרס`,
      });
    }
    // ans_images: כל תשובה היא נתיב תמונה
    if (slide.type === 'ans_images') {
      slide.question.answers.forEach((answer, j) => {
        fields.push({
          get: () => answer.ans,
          set: (v) => (answer.ans = v),
          label: `${n} · תמונת תשובה ${j + 1}`,
        });
      });
    }
  });

  // setting.winnersMedia (רקע מסך המנצחים הישן) אינו כאן בכוונה: מסך המנצחים כולו
  // בקוד ומתעלם ממנו, ולכן הוא לא נטען מראש, לא נבדק ולא מדווח כחסר בחבילה. השדה
  // נשאר בקובץ כמו שהוא, בשביל מנועים ישנים (src/engine/winnersStyles.ts).
  push(s.winnersListMedia, 'רקע טבלת זוכים');

  for (const [key, channel] of Object.entries(s.sound)) {
    fields.push({
      get: () => channel.src ?? '',
      set: (v) => (channel.src = v),
      label: SOUND_LABELS[key] ?? `סאונד (${key})`,
    });
  }

  // קטעי הקריינות (בנק, שמות קבוצות, שקופיות) — אחרונים ומסומנים ב-kind:
  // 'narration'. הם כאן **רק** כדי שמיפוי הנתיבים של החבילה האופליינית יכסה
  // אותם; הטעינה המוקדמת החוסמת ובדיקת הקישורים מדלגות עליהם (ראו MediaField.kind).
  const narration = s.narration;
  if (narration) {
    const bank = narration.bank;
    for (const key of Object.keys(bank)) {
      fields.push({
        get: () => bank[key] ?? '',
        set: (v) => (bank[key] = v),
        label: `קריינות · בנק · ${key}`,
        kind: 'narration',
      });
    }
    // קטעי שמות הקבוצות — אותה צורה כמו הבנק (שם → כתובת). בלי המיפוי הזה
    // הנתיב נשאר יחסי בחבילה האופליינית, הטעינה נכשלת, והקהל שומע "הקבוצה
    // המובילה כרגע…" ושקט.
    const groups = narration.groups;
    for (const name of Object.keys(groups)) {
      fields.push({
        get: () => groups[name] ?? '',
        set: (v) => (groups[name] = v),
        label: `קריינות · קבוצה · ${name}`,
        kind: 'narration',
      });
    }
  }
  game.questions.forEach((slide, i) => {
    const nar = slide.narration;
    if (!nar) return;
    const n = `שקופית ${i + 1} · קריינות`;
    fields.push({
      get: () => nar.question ?? '',
      set: (v) => (nar.question = v),
      label: `${n} · שאלה`,
      kind: 'narration',
    });
    nar.answers.forEach((_, j) => {
      fields.push({
        get: () => nar.answers[j] ?? '',
        set: (v) => (nar.answers[j] = v),
        label: `${n} · תשובה ${j + 1}`,
        kind: 'narration',
      });
    });
    fields.push({
      get: () => nar.correct ?? '',
      set: (v) => (nar.correct = v),
      label: `${n} · תשובה נכונה`,
      kind: 'narration',
    });
  });
  return fields;
}
