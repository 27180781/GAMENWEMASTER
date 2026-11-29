/**
 * רכיב הקליטה החדש בצד main (electron/rfReceiver.cjs): פירוש שורות, ניהול
 * התהליך מול spawn מזויף, וההגנות של PR #159 / #133 בדרך החדשה.
 */
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const rf = require('../electron/rfReceiver.cjs') as {
  parseHelperLine: (line: string) => Record<string, unknown> | null;
  splitLines: (pending: string, chunk: string) => { lines: string[]; rest: string };
  isValidKeypadId: (id: unknown) => boolean;
  MAX_KEYPAD_ID: number;
  ALLOWED_COMMANDS: Set<string>;
  createRfReceiverHost: (opts: Record<string, unknown>) => {
    start: () => Promise<boolean>;
    send: (cmd: Record<string, unknown>) => Promise<Record<string, unknown>>;
    stop: () => void;
    isRunning: () => boolean;
    version: () => string | null;
  };
};
const clicker = require('../electron/clickerServer.cjs') as {
  MIN_REMOTE_ID: number;
  MAX_REMOTE_ID: number;
};

/** תהליך מזויף: stdin נאסף, stdout נכתב מהבדיקה. */
function fakeProc() {
  const proc = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    exitCode: number | null;
    kill: () => void;
    written: string[];
  };
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.exitCode = null;
  proc.written = [];
  proc.stdin.on('data', (d) => proc.written.push(...String(d).split('\n').filter(Boolean)));
  proc.kill = () => {
    proc.exitCode = 1;
    proc.emit('exit', 1);
  };
  return proc;
}

function setup(timeoutMs = 1000) {
  const proc = fakeProc();
  const events: Record<string, unknown>[] = [];
  const states: Record<string, unknown>[] = [];
  const spawn = vi.fn(() => proc);
  const killOrphans = vi.fn();
  const host = rf.createRfReceiverHost({
    exePath: 'rf-receiver.exe',
    spawn,
    killOrphans,
    timeoutMs,
    onEvent: (ev: Record<string, unknown>) => events.push(ev),
    onState: (s: Record<string, unknown>) => states.push(s),
  });
  const out = (obj: unknown) => proc.stdout.write(`${JSON.stringify(obj)}\r\n`);
  return { proc, host, events, states, spawn, killOrphans, out };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('פירוש שורות', () => {
  it('JSON עם ev — אובייקט; כל השאר null', () => {
    expect(rf.parseHelperLine('{"ev":"ready","version":"1"}')).toEqual({
      ev: 'ready',
      version: '1',
    });
    expect(rf.parseHelperLine('debug print')).toBeNull();
    expect(rf.parseHelperLine('{"no":"ev"}')).toBeNull();
    expect(rf.parseHelperLine('{broken')).toBeNull();
    expect(rf.parseHelperLine('')).toBeNull();
  });

  it('שורה שנחתכה בין חבילות נשמרת עד שהיא נגמרת', () => {
    const a = rf.splitLines('', '{"ev":"msg"}\r\n{"ev":"m');
    expect(a.lines).toEqual(['{"ev":"msg"}']);
    expect(a.rest).toBe('{"ev":"m');
    const b = rf.splitLines(a.rest, 'sg"}\n');
    expect(b.lines).toEqual(['{"ev":"msg"}']);
    expect(b.rest).toBe('');
  });
});

describe('ההגנות של PR #159 בדרך החדשה', () => {
  it('אותו טווח מזהים כמו בשרת הקליקרים הישן', () => {
    expect(rf.MAX_KEYPAD_ID).toBe(clicker.MAX_REMOTE_ID);
    expect(rf.isValidKeypadId(clicker.MIN_REMOTE_ID)).toBe(true);
    expect(rf.isValidKeypadId(clicker.MAX_REMOTE_ID)).toBe(true);
  });

  it.each([0, -1, 10000, 32767, 1.5, '12', null])('מזהה %s — בלתי-אפשרי', (id) => {
    expect(rf.isValidKeypadId(id)).toBe(false);
  });

  it('לחיצה עם מזהה בן חמש ספרות מסומנת bad, לחיצה תקינה לא', async () => {
    const { host, events, out } = setup();
    const ready = host.start();
    out({ ev: 'ready', version: 'v' });
    await ready;
    out({ ev: 'msg', rid: 'r1', mtype: 2, keypad: 12345, data: 'A' });
    out({ ev: 'msg', rid: 'r1', mtype: 2, keypad: 12, data: 'B' });
    out({ ev: 'msg', rid: 'r1', mtype: 8, keypad: 0, data: '05' });
    await tick();
    expect(events.map((e) => e.bad)).toEqual([true, false, false]);
  });

  it('עותק אחד: עותק יתום נהרג לפני ההפעלה, והפעלה שנייה אינה מפעילה עוד תהליך', async () => {
    const { host, spawn, killOrphans, out } = setup();
    const ready = host.start();
    out({ ev: 'ready', version: 'v' });
    expect(await ready).toBe(true);
    await host.start();
    expect(killOrphans).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn.mock.calls[0]).toBeDefined();
    const opts = (
      spawn.mock.calls[0] as unknown as [string, string[], { windowsHide: boolean }]
    )[2];
    expect(opts.windowsHide).toBe(true);
  });
});

describe('פקודות ותשובות', () => {
  it('כל פקודה מקבלת seq, והתשובה מגיעה למי ששאל', async () => {
    const { proc, host, out } = setup();
    const ready = host.start();
    out({ ev: 'ready', version: '1.0.0' });
    await ready;
    expect(host.version()).toBe('1.0.0');
    const p1 = host.send({ cmd: 'list' });
    const p2 = host.send({ cmd: 'readSn', rid: 'r1' });
    await tick();
    const sent = proc.written.map((l) => JSON.parse(l) as { seq: number; cmd: string });
    expect(sent.map((s) => s.cmd)).toEqual(['list', 'readSn']);
    out({ ev: 'reply', seq: sent[1]!.seq, cmd: 'readSn', ok: true, sn: '12345678' });
    out({ ev: 'reply', seq: sent[0]!.seq, cmd: 'list', ok: true, devices: [] });
    expect(await p2).toMatchObject({ ok: true, sn: '12345678' });
    expect(await p1).toMatchObject({ ok: true, devices: [] });
  });

  it('בלי תשובה — timeout, לא תקיעה', async () => {
    const { host, out } = setup(30);
    const ready = host.start();
    out({ ev: 'ready', version: 'v' });
    await ready;
    expect(await host.send({ cmd: 'open', rid: 'r1' })).toMatchObject({
      ok: false,
      error: 'timeout',
    });
  });

  it('הרכיב קרס — בקשות פתוחות נכשלות והמצב מדווח', async () => {
    const { proc, host, states, out } = setup();
    const ready = host.start();
    out({ ev: 'ready', version: 'v' });
    await ready;
    const p = host.send({ cmd: 'list' });
    proc.kill();
    expect(await p).toMatchObject({ ok: false });
    expect(host.isRunning()).toBe(false);
    expect(states.at(-1)).toMatchObject({ running: false });
    expect(await host.send({ cmd: 'list' })).toMatchObject({
      ok: false,
      error: 'helper not running',
    });
  });

  it('שגיאת spawn אינה זורקת', async () => {
    const proc = fakeProc();
    const host = rf.createRfReceiverHost({
      exePath: 'x',
      spawn: () => {
        setTimeout(() => proc.emit('error', new Error('ENOENT')), 1);
        return proc;
      },
      onEvent: () => undefined,
      onState: () => undefined,
    });
    expect(await host.start()).toBe(false);
  });

  it('stop שולח quit וסוגר את stdin', async () => {
    const { proc, host, out } = setup();
    const ready = host.start();
    out({ ev: 'ready', version: 'v' });
    await ready;
    host.stop();
    await tick();
    expect(proc.written).toContain('{"cmd":"quit"}');
    expect(host.isRunning()).toBe(false);
  });

  it('רק פקודות מוכרות מותרות מה-renderer', () => {
    expect(rf.ALLOWED_COMMANDS.has('writeSn')).toBe(true);
    expect(rf.ALLOWED_COMMANDS.has('quit')).toBe(false);
  });
});

describe('עומס: זרם שורות מהרכיב', () => {
  it('100,000 לחיצות בחתיכות אקראיות (כולל \\r\\n שנחתך באמצע) — כולן נקראות, בסדר', () => {
    let text = '';
    for (let i = 0; i < 100_000; i++) {
      text += `{"ev":"msg","rid":"g${(i % 2) + 1}","t":${i},"mtype":2,"keypad":${(i % 650) + 1},"data":"A"}\r\n`;
    }
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed);
    const t0 = performance.now();
    let pending = '';
    const got: number[] = [];
    for (let p = 0; p < text.length; ) {
      const n = 1 + (rnd() % 4096);
      const { lines, rest } = rf.splitLines(pending, text.slice(p, p + n));
      pending = rest;
      p += n;
      for (const line of lines) {
        const ev = rf.parseHelperLine(line);
        if (ev !== null) got.push(Number(ev.t));
      }
    }
    expect(pending).toBe('');
    expect(got).toHaveLength(100_000);
    expect(got.every((t, i) => t === i)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
