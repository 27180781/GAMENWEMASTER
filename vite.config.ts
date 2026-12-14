import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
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

// base יחסי ('./') כדי שהבנייה תיטען גם מ-file:// (Electron אופליין) וגם
// משרת בשורש (CapRover).
export default defineConfig({
  base: './',
  plugins: [react()],
});
