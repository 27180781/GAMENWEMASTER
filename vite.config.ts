import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * המהדורה (src/edition.ts): השדה `edition` ב-package.json. רק "free" משנה
 * משהו; חסר או כל ערך אחר = המהדורה המלאה, כמו תמיד.
 */
function packageEdition(): 'free' | 'full' {
  try {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
      edition?: unknown;
    };
    return pkg.edition === 'free' ? 'free' : 'full';
  } catch {
    return 'full';
  }
}

// Vite חושף לקוד כל משתנה VITE_* מהסביבה. משתנה שהוגדר בסביבה גובר; בלעדיו —
// השדה ב-package.json. (לא define: בבדיקות vi.stubEnv צריך לשנות אותו.)
process.env.VITE_EDITION ??= packageEdition();

/**
 * סרטוני ההדרכה (public/guide) נכנסים לתוכנה ולכל עדכון שלה, ולכל מהדורה
 * סרטונים משלה: index.json למלאה, index-free.json לחינמית (tools/guide). אחרי
 * הבנייה נשארים בתיקייה רק האינדקס של המהדורה הזו והסרטונים שהוא מונה — כל
 * MB כאן הוא MB בהורדה של כל מחשב. בלי אינדקס למהדורה, התיקייה נשארת כמו שהיא.
 */
function guideForEdition(): Plugin {
  let outDir = '';
  return {
    name: 'guide-for-edition',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const dir = join(outDir, 'guide');
      const free = process.env.VITE_EDITION === 'free';
      const keepIndex = free ? 'index-free.json' : 'index.json';
      const otherIndex = free ? 'index.json' : 'index-free.json';
      let list: unknown;
      try {
        list = JSON.parse(readFileSync(join(dir, keepIndex), 'utf8'));
      } catch {
        return;
      }
      if (!Array.isArray(list)) return;
      const keep = new Set<string>([keepIndex]);
      for (const chapter of list as unknown[]) {
        const file = (chapter as { file?: unknown } | null)?.file;
        if (typeof file === 'string') keep.add(file);
      }
      for (const name of readdirSync(dir)) {
        if (keep.has(name)) continue;
        if (name === otherIndex || name.endsWith('.webm')) rmSync(join(dir, name), { force: true });
      }
    },
  };
}

// base יחסי ('./') כדי שהבנייה תיטען גם מ-file:// (Electron אופליין) וגם
// משרת בשורש (CapRover).
export default defineConfig({
  base: './',
  plugins: [react(), guideForEdition()],
});
