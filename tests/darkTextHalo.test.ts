import { describe, expect, it } from 'vitest';
import { themeRootProps } from '../src/render/theme.ts';
import type { GlobalSettings } from '../src/engine/index.ts';

const setting = (mainColor: string, secondaryColor: string, visualTheme = 'classic') =>
  ({ mainColor, secondaryColor, visualTheme }) as unknown as GlobalSettings;

describe('הילה לטקסט כהה בקלאסית', () => {
  it('טקסט שחור ותיבות קרם: הילה בצבע התיבות', () => {
    const p = themeRootProps(setting('#F5EEDC', '#000000'));
    expect(p['data-dark-text']).toBe('');
    expect(p.style['--halo-rgb']).toBe('245, 238, 220');
  });
  it('טקסט שחור ותיבות כהות: הילה לבנה', () => {
    expect(themeRootProps(setting('#222b45', '#000000')).style['--halo-rgb']).toBe('255, 255, 255');
  });
  it('טקסט בהיר נשאר בלי שינוי', () => {
    const p = themeRootProps(setting('#6d28d9', '#ffffff'));
    expect(p['data-dark-text']).toBeUndefined();
    expect(p.style['--halo-rgb']).toBeUndefined();
  });
  it('ערכת נושא אחרת לא מקבלת את התכונה (יש לה הילה משלה)', () => {
    const p = themeRootProps(setting('#F5EEDC', '#000000', 'glass'));
    expect(p['data-visual-theme']).toBe('glass');
    expect(p['data-dark-text']).toBeUndefined();
  });
});
