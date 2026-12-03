/**
 * «כיבוש שטחים קבוצתי» — המפה שעולה אחרי כל שאלה מנוקדת, ומסך התוצאות.
 *
 * המפה היא רשת של 6 עמודות (24 או 36 משבצות). כל משבצת נצבעת בצבע הקבוצה
 * שמחזיקה בה, ומשבצת הבית מסומנת בדמות הקבוצה. האנימציה בשני שלבים:
 *   0 — המפה כפי שהייתה לפני השאלה · 1 — המשבצות שנכבשו «נצבעות» אחת אחת.
 * בצד: הקבוצות לפי גודל השטח, עם אחוז ההצלחה בשאלה וכמה משבצות כבשו.
 * הכללים עצמם ב-src/app/conquest.ts.
 */

import { useEffect, useMemo, useState } from 'react';
import { CONQUEST_COLS, rowsFor, type ConquestStanding, type ConquestState } from '../app/conquest.ts';
import { GROUP_AVATARS, GROUP_COLORS } from './SnakesLaddersBoard.tsx';
import './conquest.css';

interface Props {
  state: ConquestState;
  groups: { id: string; name: string }[];
  onCue?: (kind: 'climb' | 'fall' | 'fanfare') => void;
  onClose?: () => void;
}

/** כמה זמן בין משבצת שנכבשת לבאה (מ"ש). */
const STEP_MS = 420;

export function ConquestBoard({ state, groups, onCue, onClose }: Props) {
  const indexOf = (groupId: string) => {
    const i = groups.findIndex((g) => g.id === groupId);
    return i === -1 ? 0 : i;
  };
  const colorOf = (groupId: string) => GROUP_COLORS[indexOf(groupId) % GROUP_COLORS.length]!;
  const avatarOf = (groupId: string) => GROUP_AVATARS[indexOf(groupId) % GROUP_AVATARS.length]!;

  // סדר הכיבוש בסבב: אותו סדר שבו נכבשו (לפי הקבוצות, משבצת אחר משבצת).
  const changes = useMemo(() => {
    const out: { tile: number; groupId: string; from: string | null }[] = [];
    const lostBy = new Map<number, string>();
    for (const r of state.lastRound) for (const t of r.lost) lostBy.set(t, r.groupId);
    const max = Math.max(0, ...state.lastRound.map((r) => r.gained.length));
    for (let k = 0; k < max; k++)
      for (const r of state.lastRound) {
        const t = r.gained[k];
        if (t !== undefined) out.push({ tile: t, groupId: r.groupId, from: lostBy.get(t) ?? null });
      }
    return out;
  }, [state]);

  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    if (changes.length === 0) return;
    const timers: number[] = [];
    changes.forEach((_, i) => timers.push(window.setTimeout(() => setShown(i + 1), 700 + i * STEP_MS)));
    timers.push(window.setTimeout(() => onCue?.('climb'), 700));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // onCue יציב מספיק; תלות בו הייתה מאפסת את האנימציה בכל רינדור של המארח.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes]);

  // המצב המוצג: המפה הסופית, כשהשינויים שעוד לא «נצבעו» מוחזרים לבעליהם הקודמים.
  const owner = state.owner.slice();
  for (let i = changes.length - 1; i >= shown; i--) owner[changes[i]!.tile] = changes[i]!.from;
  const fresh = new Set(changes.slice(0, shown).map((c) => c.tile));
  const homes = new Map(Object.entries(state.homes).map(([g, t]) => [t, g]));

  const counts: Record<string, number> = {};
  for (const o of owner) if (o !== null) counts[o] = (counts[o] ?? 0) + 1;
  const rows = [...state.lastRound].sort(
    (a, b) => (counts[b.groupId] ?? 0) - (counts[a.groupId] ?? 0) || b.percent - a.percent,
  );
  const nobody = state.lastRound.every((r) => r.gained.length === 0);

  return (
    <div className="cq-overlay" onClick={onClose}>
      <div className="cq-panel" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <h1 className="cq-title">🗺️ כיבוש שטחים</h1>
        <div className="cq-body">
          <div
            className="cq-map"
            style={{
              gridTemplateColumns: `repeat(${CONQUEST_COLS}, 1fr)`,
              gridTemplateRows: `repeat(${rowsFor(state.size)}, 1fr)`,
            }}
          >
            {owner.map((o, i) => {
              const home = homes.get(i);
              return (
                <div
                  key={i}
                  className={`cq-tile${o === null ? ' is-free' : ''}${fresh.has(i) ? ' is-fresh' : ''}${home !== undefined ? ' is-home' : ''}`}
                  style={o !== null ? { background: colorOf(o) } : undefined}
                >
                  {home !== undefined && <span className="cq-home">{avatarOf(home)}</span>}
                </div>
              );
            })}
          </div>
          <ol className="cq-side">
            {rows.map((r) => (
              <li key={r.groupId} className={`cq-row${r.gained.length > 0 ? ' is-attacker' : ''}`}>
                <span className="cq-avatar" style={{ background: colorOf(r.groupId) }}>
                  {avatarOf(r.groupId)}
                </span>
                <span className="cq-name">{r.name}</span>
                <span className="cq-pct">{r.percent}%</span>
                <span className="cq-count">{counts[r.groupId] ?? 0}</span>
                {r.gained.length > 0 && <span className="cq-gain">+{r.gained.length}</span>}
                {r.lost.length > 0 && <span className="cq-loss">−{r.lost.length}</span>}
              </li>
            ))}
          </ol>
        </div>
        <p className="cq-hint">
          {nobody ? 'אף קבוצה לא ענתה נכון — המפה לא השתנתה' : 'כל משבצת שנכבשה נצבעת בצבע הקבוצה'}
        </p>
      </div>
    </div>
  );
}

interface FinaleProps {
  standings: ConquestStanding[];
  groups: { id: string; name: string }[];
  size: 24 | 36;
  final?: boolean;
  onClose?: () => void;
}

const PLACE_MEDAL = ['🥇', '🥈', '🥉'];

/** «תוצאות הכיבוש»: הקבוצות לפי השטח, עם פס של חלקן במפה. */
export function ConquestFinale({ standings, groups, size, final = true, onClose }: FinaleProps) {
  const indexOf = (groupId: string) => {
    const i = groups.findIndex((g) => g.id === groupId);
    return i === -1 ? 0 : i;
  };
  return (
    <div className="cq-overlay cq-overlay--final" onClick={onClose}>
      <div className="cq-final" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="cq-final-crown">🗺️</div>
        <h1 className="cq-final-title">{final ? 'תוצאות הכיבוש' : 'מצב הכיבוש'}</h1>
        <ol className="cq-final-list">
          {standings.map((g) => {
            const i = indexOf(g.groupId);
            const color = GROUP_COLORS[i % GROUP_COLORS.length]!;
            return (
              <li key={g.groupId} className={`cq-final-row${g.place === 1 ? ' is-first' : ''}`}>
                <span className="cq-final-place">{PLACE_MEDAL[g.place - 1] ?? g.place}</span>
                <span className="cq-avatar" style={{ background: color }}>
                  {GROUP_AVATARS[i % GROUP_AVATARS.length]}
                </span>
                <span className="cq-final-name">{g.name}</span>
                <span className="cq-final-track" aria-hidden="true">
                  <span className="cq-final-fill" style={{ width: `${(g.tiles / size) * 100}%`, background: color }} />
                </span>
                <span className="cq-final-count">{g.tiles === 1 ? 'משבצת אחת' : `${g.tiles} משבצות`}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
