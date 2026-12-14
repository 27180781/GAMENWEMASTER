/**
 * אריזת המהדורה החינמית: electron-builder-free.yml, הגשה מהשרת
 * (tools/refresh-free-desktop.mjs, nginx) ותיקיית הנתונים הנפרדת.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import validateSchema from '@develar/schema-utils';
// @ts-expect-error — כלי בנייה ב-JS, בלי הצהרות טיפוסים
import { isFreeInstallerName } from '../tools/refresh-free-desktop.mjs';

const require = createRequire(import.meta.url);
const { load } = require('js-yaml') as { load: (text: string) => unknown };
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const free = load(read('electron-builder-free.yml')) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const full = load(read('electron-builder.yml')) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const schema = JSON.parse(read('node_modules/app-builder-lib/scheme.json')) as Parameters<typeof validateSchema>[0];

describe('electron-builder-free.yml', () => {
  it('תואם לסכימה של electron-builder', () => {
    expect(() => validateSchema(schema, free, { name: 'electron-builder-free.yml' })).not.toThrow();
  });

  it('מותקן ליד המהדורה המלאה: appId, שם וערוץ עדכון משלו', () => {
    expect(free.appId).not.toBe(full.appId);
    expect(free.productName).not.toBe(full.productName);
    expect(free.publish.url).toBe('https://gamemwemaster.caprover.clicker.co.il/desktop-free');
    expect(free.publish.url).not.toBe(full.publish.url);
  });

  it('מתקין בלבד, בלי קובץ נייד (שהוא גם כלי החתימה)', () => {
    expect(free.win.target.map((t: { target: string }) => t.target)).toEqual(['nsis']);
  });

  it('שם המתקין אינו נתפס בשער ההורדה של nginx', () => {
    const conf = read('nginx.conf');
    const gate = /location ~ \(\^\|\/\)\((.+)\)\$ \{/.exec(conf)?.[1];
    expect(gate).toBeDefined();
    const re = new RegExp(`(^|/)(${gate})$`);
    expect(re.test('/desktop-free/HavayaBeClick-Free-Setup-1.0.3.exe')).toBe(false);
    expect(re.test('/desktop-free/HavayaBeClick-Free-Setup.exe')).toBe(false);
    expect(re.test('/desktop/HavayaBeClick-0.1.3.exe')).toBe(true);
    expect(conf).toContain('location /desktop-free/');
  });

  it('השרת מושך רק מתקין של המהדורה החינמית', () => {
    expect(isFreeInstallerName('HavayaBeClick-Free-Setup-1.0.12.exe')).toBe(true);
    expect(isFreeInstallerName('HavayaBeClick-Setup-0.1.290.exe')).toBe(false);
    expect(isFreeInstallerName('../x.exe')).toBe(false);
  });

  it('תיקיית נתונים נפרדת במהדורה החינמית', () => {
    expect(read('electron/main.cjs')).toContain("'trivia-engine-free'");
  });
});
