// בניית ClickerHelper.exe (Windows, Node 22): node tools/clicker-helper/build.mjs <גרסה>
//   1. esbuild אוגד את main.cjs וכל מה שהוא מייבא (גם electron/rfReceiver.cjs
//      ו-rfGameBridge.cjs) לקובץ CJS אחד.
//   2. Node SEA: blob עם הקוד ועם rf-receiver.exe כנכס.
//   3. עותק של node.exe, postject מזריק את ה-blob.
//   4. ה-subsystem בכותרת ה-PE עובר ל-GUI — בלי חלון מסוף שחור.
// הפלט: release/ClickerHelper.exe
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { setGuiSubsystem } from './peSubsystem.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const version = process.argv[2] ?? '0.0.0';
const out = join(root, 'build', 'clicker-helper');
const release = join(root, 'release');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
mkdirSync(release, { recursive: true });

const bundle = join(out, 'helper.cjs');
await build({
  entryPoints: [join(here, 'main.cjs')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: bundle,
  define: { __HELPER_VERSION__: JSON.stringify(version) },
  logLevel: 'info',
});
// הגרסה בקוד היא מחרוזת ולא מזהה — מחליפים אותה בטקסט.
// esbuild כותב מחרוזות במירכאות כפולות, ולכן שני הסוגים.
const bundled = readFileSync(bundle, 'utf8');
const stamped = bundled.replace(/(['"])__HELPER_VERSION__\1/g, JSON.stringify(version));
if (stamped === bundled) throw new Error('לא נמצא מקום לגרסה בקוד');
writeFileSync(bundle, stamped);

const config = join(out, 'sea-config.json');
writeFileSync(
  config,
  JSON.stringify({
    main: bundle,
    output: join(out, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    assets: { 'rf-receiver.exe': join(root, 'electron', 'receiver', 'rf-receiver.exe') },
  }),
);
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

const exe = join(release, 'ClickerHelper.exe');
copyFileSync(process.execPath, exe);
// node.exe הרשמי חתום; אחרי ההזרקה החתימה אינה תקפה, ולכן מסירים אותה קודם.
if (process.platform === 'win32') {
  try {
    execFileSync('signtool', ['remove', '/s', exe], { stdio: 'inherit' });
  } catch {
    console.warn('signtool לא זמין — ממשיכים עם החתימה של node.exe (postject מזהיר בלבד)');
  }
}
execFileSync(
  'npx',
  [
    '--yes',
    'postject@1.0.0-alpha.6',
    exe,
    'NODE_SEA_BLOB',
    join(out, 'sea-prep.blob'),
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ],
  { stdio: 'inherit', shell: process.platform === 'win32' },
);
writeFileSync(exe, setGuiSubsystem(readFileSync(exe)));
console.log(`✓ ${exe} · ${version}`);
