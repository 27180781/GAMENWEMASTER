/**
 * צבעי המשחק כ-CSS variables (SPEC סעיף 9).
 * הצבעים מגיעים כ-HEX של 6 או 8 ספרות (עם אלפא) — דפדפנים מודרניים תומכים
 * ב-#RRGGBBAA ישירות, אך אנחנו מפרקים גם ל-RGB כדי לאפשר וריאציות שקיפות.
 */

import { normalizeVisualTheme, type GlobalSettings } from '../engine/index.ts';

export interface ThemeColors {
  /** הצבע כפי שהוא (כולל אלפא אם יש) — תקין כערך CSS. */
  main: string;
  secondary: string;
  /** רכיבי RGB בלבד ("r, g, b") לשימוש בתוך rgba() עם אלפא משתנה. */
  mainRgb: string;
  secondaryRgb: string;
}

/** מפרק צבע HEX של 6/8 ספרות לרכיבי RGB. מחזיר null על קלט לא צפוי. */
export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/.exec(hex);
  if (!match || match[1] === undefined) return null;
  const value = parseInt(match[1], 16);
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

export function themeColors(setting: GlobalSettings): ThemeColors {
  const main = hexToRgb(setting.mainColor);
  const secondary = hexToRgb(setting.secondaryColor);
  return {
    main: setting.mainColor,
    secondary: setting.secondaryColor,
    mainRgb: main ? `${main.r}, ${main.g}, ${main.b}` : '34, 43, 69',
    secondaryRgb: secondary ? `${secondary.r}, ${secondary.g}, ${secondary.b}` : '255, 255, 255',
  };
}

/** מזריק את צבעי המשחק כ-CSS variables על אלמנט (בד"כ ה-root של המסך). */
export function themeStyle(setting: GlobalSettings): Record<string, string> {
  const colors = themeColors(setting);
  return {
    '--main-color': colors.main,
    '--secondary-color': colors.secondary,
    '--main-rgb': colors.mainRgb,
    '--secondary-rgb': colors.secondaryRgb,
  };
}

/** בהירות יחסית (WCAG) של צבע ‎"r, g, b"‎, בין 0 ל-1. */
function luminance(rgb: string): number {
  const [r = 0, g = 0, b = 0] = rgb.split(',').map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * טקסט כהה בערכה הקלאסית: צבע הטקסט של התיבות משמש גם לטקסט שעומד ישירות על
 * הרקע (כותרות, ניקוד בטבלת המובילים), וטקסט כהה נבלע ברקע כהה (שחור על שחור,
 * 2026-12-01). אז מקבלים הילה בהירה סביב האותיות — בצבע התיבות כשהוא בהיר,
 * אחרת לבנה. טקסט בהיר נשאר בדיוק כמו קודם.
 */
const DARK_TEXT_MAX = 0.2;
const LIGHT_HALO_MIN = 0.5;

function darkTextHalo(colors: ThemeColors): string | null {
  if (luminance(colors.secondaryRgb) >= DARK_TEXT_MAX) return null;
  return luminance(colors.mainRgb) >= LIGHT_HALO_MIN ? colors.mainRgb : '255, 255, 255';
}

/**
 * המאפיינים של שורש המסך: משתני הצבע + ערכת הנושא (data-visual-theme), שעליה
 * נתלים כללי src/render/themes.css. 'classic' לא מקבל תכונה בכלל — כך שהוא
 * זהה לחלוטין למראה שהיה לפני שהיו ערכות.
 */
export function themeRootProps(setting: GlobalSettings): {
  style: Record<string, string>;
  'data-visual-theme'?: string;
  'data-dark-text'?: string;
} {
  const theme = normalizeVisualTheme(setting.visualTheme);
  if (theme !== 'classic') return { style: themeStyle(setting), 'data-visual-theme': theme };
  const halo = darkTextHalo(themeColors(setting));
  return halo === null
    ? { style: themeStyle(setting) }
    : { style: { ...themeStyle(setting), '--halo-rgb': halo }, 'data-dark-text': '' };
}
