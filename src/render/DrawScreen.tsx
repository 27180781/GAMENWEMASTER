/**
 * מסך שקופית «הגרלה» (function.action "draw", src/app/drawSlide.ts). שני סגנונות:
 *
 *   • "names" — השמות מתחלפים במהירות ונעצרים בהדרגה על הזוכה (כמו ההגרלה במקש R).
 *   • "wheel" — גלגל מזל עם עד 12 שמות מהמאגר, שמסתובב ונעצר על הזוכה מתחת למחוג.
 *
 * הזוכה נקבע ב-GameHost לפני הסיבוב; כאן רק התצוגה. בלי סיבוב רץ מוצג הזוכה
 * האחרון בגדול, ומתחתיו כל הזוכים של השקופית. הצבעים: mainColor הוא מילוי התיבות
 * ו-secondaryColor הטקסט עליהן, כמו בשאר המסכים. הצלילים מסונתזים (winnersSynth)
 * ומתנגנים דרך WinnersSoundContext — במסך הראשי ובמסך הצפייה שהפעיל צליל.
 */

import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { DrawPerson, DrawSpinView, DrawView } from '../app/drawSlide.ts';
import { wheelStopAngle } from '../app/drawSlide.ts';
import type { SoundPlan } from '../app/winnersSynth.ts';
import { spinSchedule } from './RaffleOverlay.tsx';
import { WinnersSoundContext } from './winners/soundContext.ts';
import { MysteryBox } from './MysteryBox.tsx';
import './draw.css';
import './prize.css';

/**
 * תוכנית הצלילים של סיבוב. בלי מנגינה: תקתוקים ותיפוף שמתגבר לאורך כל הסיבוב (עד
 * 2026-12-01 התיפוף היה רק בשתי השניות האחרונות, ובסיבוב ארוך המתח נעלם), ובסופו מצילה,
 * תרועה ומחיאות כפיים. עם מנגינה משלך (GameHost מנגן אותה לאורך הסיבוב) רק החשיפה.
 */
/** שורת הפרס בראש המסך: הפרס, הפרס ועוד נקודות, או נקודות במשחק בלבד. */
export function drawPrizeLine(prize: string, bonusPoints: number): string {
  if (prize !== '') return bonusPoints > 0 ? `${prize} + ${bonusPoints} נקודות` : prize;
  return bonusPoints > 0 ? `${bonusPoints} נקודות במשחק` : '';
}

export function drawSoundPlan(durationMs: number, opts: { music?: boolean } = {}): SoundPlan {
  const d = Math.max(1, durationMs / 1000);
  const reveal = [
    { at: d, name: 'crash' as const },
    { at: d + 0.05, name: 'fanfare' as const },
    { at: d + 0.45, name: 'applause' as const, opts: { gain: 0.4 } },
  ];
  if (opts.music) return { cues: reveal };
  // סיבוב קצר: התיפוף לבדו. מ-3 שניות: פסקול המתח לאורך כל הסיבוב, צליל עולה בארבע
  // השניות האחרונות, תיפוף בשנייה וחצי האחרונות, ובחשיפה חבטה לפני המצילה והתרועה.
  if (d < 3) {
    return {
      cues: [
        { at: 0, name: 'whoosh', opts: { gain: 0.5 } },
        { at: 0, name: 'drumroll', opts: { dur: d } },
        ...reveal,
      ],
    };
  }
  const tail = Math.min(4, d);
  const roll = Math.min(1.6, d);
  return {
    cues: [
      { at: 0, name: 'whoosh', opts: { gain: 0.5 } },
      { at: 0, name: 'ticks', opts: { dur: Math.max(0.6, d - 0.4), count: Math.round(d * 6), gain: 0.03 } },
      { at: 0, name: 'suspense', opts: { dur: d } },
      { at: d - tail, name: 'rise', opts: { dur: tail, gain: 0.06 } },
      { at: d - roll, name: 'drumroll', opts: { dur: roll, gain: 0.5 } },
      { at: d, name: 'impact', opts: { gain: 0.8 } },
      ...reveal,
    ],
  };
}

function PersonLine({ person, done, big }: { person: DrawPerson; done: boolean; big?: boolean }) {
  return (
    <div className={`draw-person${done ? ' draw-person--done' : ''}${big ? ' draw-person--big' : ''}`}>
      <div className="draw-person-name">{person.name}</div>
      {person.idLabel !== '' && person.idLabel !== person.name && (
        <div className="draw-person-id" dir="ltr">
          {person.idLabel}
        </div>
      )}
    </div>
  );
}

/** "names": שמות מתחלפים ונעצרים על הזוכה. */
function NamesSpin({ spin, onDone }: { spin: DrawSpinView; onDone: () => void }) {
  const [current, setCurrent] = useState<DrawPerson>(spin.entries[0] ?? spin.winner);
  const [done, setDone] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const pool = spin.entries.filter((e) => e.name !== spin.winner.name || e.idLabel !== spin.winner.idLabel);
    if (pool.length === 0) {
      setCurrent(spin.winner);
      const t = window.setTimeout(() => {
        setDone(true);
        doneRef.current();
      }, Math.min(800, spin.durationMs));
      return () => window.clearTimeout(t);
    }
    setDone(false);
    const ticks = Math.max(12, Math.round(spin.durationMs / 140));
    const gaps = spinSchedule(ticks, spin.durationMs);
    let i = 0;
    let timer = 0;
    let last = -1;
    const step = () => {
      i += 1;
      if (i >= gaps.length) {
        setCurrent(spin.winner);
        setDone(true);
        doneRef.current();
        return;
      }
      // לא אותו שם פעמיים ברצף, ולא הזוכה לפני הסוף — אחרת המתח נשבר.
      let pick = Math.floor(Math.random() * pool.length);
      if (pool.length > 1 && pick === last) pick = (pick + 1) % pool.length;
      last = pick;
      setCurrent(pool[pick]!);
      timer = window.setTimeout(step, gaps[i]);
    };
    timer = window.setTimeout(step, gaps[0]);
    return () => window.clearTimeout(timer);
    // run מזהה סיבוב; שאר השדות קבועים בתוכו
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spin.run]);

  return (
    <div className={`draw-names${done ? ' draw-names--done' : ''}`}>
      <PersonLine person={current} done={done} big />
    </div>
  );
}

const WHEEL_SIZE = 640;
const R = WHEEL_SIZE / 2;

function shortName(name: string, max: number): string {
  const n = name.trim();
  return n.length > max ? `${n.slice(0, max - 1)}…` : n;
}

/** "wheel": גלגל מזל שנעצר על הזוכה מתחת למחוג שבראש. */
function WheelSpin({ spin, onDone }: { spin: DrawSpinView; onDone: () => void }) {
  const n = Math.max(1, spin.entries.length);
  const seg = 360 / n;
  const [angle, setAngle] = useState(0);
  const [done, setDone] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    setAngle(0);
    setDone(false);
    // פריים אחד במצב ההתחלה, ואז היעד — כך ה-transition רץ.
    const raf = window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => setAngle(wheelStopAngle(spin.winnerIndex, n))),
    );
    const t = window.setTimeout(() => {
      setDone(true);
      doneRef.current();
    }, spin.durationMs);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spin.run]);

  const maxChars = n <= 6 ? 16 : n <= 9 ? 12 : 10;
  const fontSize = n <= 6 ? 34 : n <= 9 ? 28 : 24;
  const slices = spin.entries.map((p, i) => {
    const a0 = ((i * seg - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * seg - 90) * Math.PI) / 180;
    const large = seg > 180 ? 1 : 0;
    const x0 = R + R * Math.cos(a0);
    const y0 = R + R * Math.sin(a0);
    const x1 = R + R * Math.cos(a1);
    const y1 = R + R * Math.sin(a1);
    const d = n === 1 ? `M ${R} 0 A ${R} ${R} 0 1 1 ${R - 0.01} 0 Z` : `M ${R} ${R} L ${x0} ${y0} A ${R} ${R} 0 ${large} 1 ${x1} ${y1} Z`;
    const mid = i * seg + seg / 2;
    // הכיתוב לאורך הרדיוס, מהשפה פנימה. בחצי השמאלי הוא מסובב בחצי סיבוב, כדי שלא
    // ייקרא הפוך. בעברית (rtl) "start" הוא הקצה הימני של הטקסט ו-"end" השמאלי.
    const flip = mid > 180;
    return (
      <g key={i}>
        <path d={d} className={`draw-wheel-slice draw-wheel-slice--${i % 2 === 0 ? 'a' : 'b'}`} />
        <text
          x={R}
          y={R}
          className={`draw-wheel-label draw-wheel-label--${i % 2 === 0 ? 'a' : 'b'}`}
          fontSize={fontSize}
          transform={
            flip ? `rotate(${mid + 90} ${R} ${R}) translate(${-R * 0.88} 0)` : `rotate(${mid - 90} ${R} ${R}) translate(${R * 0.88} 0)`
          }
          direction="rtl"
          textAnchor={flip ? 'end' : 'start'}
          dominantBaseline="central"
        >
          {shortName(p.name, maxChars)}
        </text>
      </g>
    );
  });

  return (
    <div className={`draw-wheel${done ? ' draw-wheel--done' : ''}`}>
      <div className="draw-wheel-pointer" aria-hidden="true" />
      <svg
        className="draw-wheel-disc"
        viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
        style={{
          transform: `rotate(${angle}deg)`,
          transition: angle === 0 ? 'none' : `transform ${spin.durationMs}ms cubic-bezier(0.12, 0.72, 0.16, 1)`,
        }}
      >
        <circle cx={R} cy={R} r={R - 2} className="draw-wheel-rim" />
        {slices}
        <circle cx={R} cy={R} r={44} className="draw-wheel-hub" />
      </svg>
      <div className="draw-wheel-result">{done ? <PersonLine person={spin.winner} done big /> : null}</div>
    </div>
  );
}

export function DrawScreen({
  view,
  mainColor,
  secondaryColor,
}: {
  view: DrawView;
  mainColor: string;
  secondaryColor: string;
}) {
  const sink = useContext(WinnersSoundContext);
  const spin = view.spin;
  const finishedRef = useRef<number | null>(null);

  // הצלילים של הסיבוב: פעם אחת לכל סיבוב. סיבוב שבוטל באמצע (צעד אחורה) משתיק אותם.
  useEffect(() => {
    if (spin === null || !view.playSound || sink === null) return undefined;
    finishedRef.current = null;
    try {
      sink.prepareWinnersSound();
      sink.playWinnersSound(drawSoundPlan(spin.durationMs, { music: view.music === true }));
    } catch {
      /* בלי צליל */
    }
    const run = spin.run;
    return () => {
      if (finishedRef.current !== run) sink.stopWinnersSound();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spin?.run]);

  const style = useMemo(
    () => ({ '--draw-main': mainColor, '--draw-text': secondaryColor }) as CSSProperties,
    [mainColor, secondaryColor],
  );
  const onDone = () => {
    if (spin !== null) finishedRef.current = spin.run;
  };

  const last = view.winners.length > 0 ? view.winners[view.winners.length - 1]! : null;
  const showList = view.total > 1 && view.winners.length > 0;
  const nothingLeft = spin === null && view.poolSize === 0 && view.winners.length < view.total;
  const prizeLine =
    view.duel !== undefined
      ? (() => {
          const line = drawPrizeLine(view.prize, view.duel.bonusPoints);
          return line === '' ? '' : `למנצח בקרב: ${line}`;
        })()
      : drawPrizeLine(view.prize, view.bonusPoints);
  const isQuestion = view.challenge === 'question';
  const isFirst = view.challenge === 'first';
  // קופסת הפתעה: בהגרלה רגילה הפרס נחשף כשהזוכה על המסך; בשאלת פרס רק בשאלה עצמה.
  const prizeHidden = view.mystery === true && (isQuestion || isFirst || spin !== null || last === null);
  const duel = view.duel;
  const prizeImage = view.prizeImage !== undefined && view.prizeImage !== '' ? view.prizeImage : '';
  // ליד הזוכה: הקופסה נפתחת אל תמונת הפרס (בשאלת פרס היא נשארת סגורה עד השאלה), ובלי
  // קופסה תמונת הפרס כמו שהיא.
  const wonAside =
    duel !== undefined ? null : view.mystery === true ? (
      <MysteryBox open={!isQuestion && !isFirst} size={400} image={prizeImage} label={view.prize} />
    ) : prizeImage !== '' ? (
      <img className="draw-prize-img" src={prizeImage} alt={view.prize !== '' ? view.prize : 'הפרס'} draggable={false} />
    ) : null;
  const title =
    duel !== undefined
      ? '⚔️ דו־קרב!'
      : isQuestion || isFirst
        ? '🎁 שאלת פרס'
        : view.challenge === 'task'
          ? '🎭 הגרלת משימה'
          : '🎁 הגרלה';
  const challengeLine = duel !== undefined
    ? duel.rounds === 1
      ? 'שאלה אחת: הראשון שעונה נכון מנצח בקרב'
      : `הטוב מ-${duel.rounds}: בכל שאלה, הראשון שעונה נכון לוקח את הסיבוב`
    : isFirst
    ? 'הראשון שעונה נכון על השאלה הבאה זוכה'
    : isQuestion
      ? view.rule === 'fastest'
        ? 'ראש בראש: מי שיוגרל עונה על השאלה הבאה, והמהיר שצודק זוכה'
        : 'מי שיוגרל עונה על השאלה הבאה, וזוכה רק אם יענה נכון'
      : '';

  return (
    <div className="screen slide-screen draw-screen" style={style}>
      <div className="draw-backdrop" aria-hidden="true" />
      <div className="draw-content">
        <div className="draw-head">
          <div className="draw-title">{title}</div>
          {prizeHidden ? (
            <div className="draw-prize draw-mystery">
              <span className="draw-mystery-box" aria-hidden="true">
                🎁
              </span>
              פרס בהפתעה
            </div>
          ) : (
            prizeLine !== '' && (
              <div className={`draw-prize${view.mystery === true ? ' draw-prize--revealed' : ''}`}>{prizeLine}</div>
            )
          )}
          {challengeLine !== '' && <div className="draw-challenge">{challengeLine}</div>}
          {view.group !== undefined && view.group !== '' && (spin !== null || view.winners.length < view.total) && !(spin === null && view.poolSize === 0) && (
            <div className="draw-group">{spin !== null ? 'מגרילים לקבוצה' : 'ההגרלה הבאה לקבוצה'}: {view.group}</div>
          )}
        </div>

        <div className="draw-stage">
          {spin !== null ? (
            view.style === 'wheel' ? (
              <WheelSpin key={spin.run} spin={spin} onDone={onDone} />
            ) : (
              <NamesSpin key={spin.run} spin={spin} onDone={onDone} />
            )
          ) : last !== null ? (
            <div className={wonAside !== null ? 'draw-won-row' : 'draw-won-solo'}>
            <div className="draw-names draw-names--done">
              <div className="draw-winner-label">
                {duel !== undefined
                  ? `מתמודד ${view.winners.length}`
                  : isQuestion
                  ? view.total > 1
                    ? `עונה ${view.winners.length} על שאלת הפרס`
                    : 'יענה על שאלת הפרס'
                  : view.total > 1
                    ? `זוכה ${view.winners.length}`
                    : 'הזוכה'}
              </div>
              <PersonLine person={last} done big />
              {last.group !== undefined && last.group !== '' && <div className="draw-person-group">קבוצה: {last.group}</div>}
              {!isQuestion && duel === undefined && view.bonusPoints > 0 && <div className="draw-bonus">+{view.bonusPoints} נקודות</div>}
              {duel !== undefined && view.winners.length >= 2 && (
                <div className="draw-duel-pair">
                  {view.winners[0]!.name} <span aria-hidden="true">⚔️</span> {view.winners[1]!.name}
                </div>
              )}
              {view.task !== undefined && view.task !== '' && <div className="draw-task">המשימה: {view.task}</div>}
            </div>
            {wonAside}
            </div>
          ) : (
            <div className={`draw-idle${duel === undefined && (view.mystery === true || prizeImage !== '') ? ' draw-idle--compact' : ''}`}>
              {view.text !== undefined && view.text !== '' && <div className="draw-announce">{view.text}</div>}
              {duel === undefined && view.mystery === true ? (
                <div className="draw-idle-box">
                  <MysteryBox open={false} size={isFirst ? 360 : 280} />
                </div>
              ) : (
                duel === undefined &&
                prizeImage !== '' && (
                  <img className="draw-prize-img draw-prize-img--idle" src={prizeImage} alt={view.prize !== '' ? view.prize : 'הפרס'} draggable={false} />
                )
              )}
              {!isFirst && (
                <>
                  <div className="draw-idle-count">{view.poolSize}</div>
                  <div className="draw-idle-label">
                    {duel !== undefined
                      ? 'משתתפים יכולים להיבחר לקרב'
                      : view.poolSize === 1
                        ? 'משתתף אחד בהגרלה'
                        : 'משתתפים בהגרלה'}
                  </div>
                </>
              )}
            </div>
          )}
          {nothingLeft && view.winners.length > 0 && <div className="draw-note">אין עוד משתתפים בהגרלה</div>}
          {nothingLeft && view.winners.length === 0 && <div className="draw-note">אין משתתפים שעומדים בתנאי ההגרלה</div>}
        </div>

        {showList && (
          <ol className="draw-list">
            {view.winners.map((w, i) => (
              <li key={i} className="draw-list-item">
                <span className="draw-list-place">{i + 1}</span>
                <span className="draw-list-name">{w.name}</span>
                {w.group !== undefined && w.group !== '' && <span className="draw-list-group">{w.group}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
