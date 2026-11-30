/**
 * לשוניות הקבוצות בצד מסך השאלה — התצוגה של src/app/groupRail.ts (שם הכללים:
 * ממי נספרים האחוזים, ולמה הניקוד קפוא עד החשיפה).
 *
 * בקשת נסים 2026-11-30: הלשוניות מופיעות רק אחרי חשיפת התשובה, נכנסות מהצד אחת
 * אחרי השנייה, ויושבות מעל המסך הקיים בלי לדחוף אותו. הן בשוליים הימניים, שם
 * גריד התשובות (עד 1520px) לא מגיע. לכל קבוצה: המקום, השם, ופס ירוק/אדום — כמה
 * מהקבוצה צדקו וכמה לא (טעו או לא ענו), מתוך החברים שבמשחק. בסקר, ובכל שקופית
 * בלי תשובה נכונה, הפס מחולק בצבעי התשובות.
 *
 * כל לשונית ממוקמת לפי המקום שלה (top לפי --i), והלשוניות נשארות ב-DOM בסדר
 * קבוע (לפי מזהה הקבוצה): כשהדירוג משתנה הן גולשות למקומן החדש.
 */

import type { CSSProperties } from 'react';
import type { GroupRailData, GroupRailMode, GroupRailRow } from '../app/groupRail.ts';
import { FitText } from './FitText.tsx';

/** פס מחולק בצבעי התשובות: כמה מהקבוצה בחרו בכל תשובה. */
function splitBackground(split: readonly number[], colors: readonly string[]): string | null {
  const total = split.reduce((sum, v) => sum + v, 0);
  if (total === 0) return null;
  let acc = 0;
  const stops = split.map((value, i) => {
    const from = acc;
    acc += (value / total) * 100;
    return `${colors[i % colors.length]} ${from}% ${acc}%`;
  });
  return `linear-gradient(to left, ${stops.join(', ')})`;
}

function Bar({ row, mode, colors }: { row: GroupRailRow; mode: GroupRailMode; colors: readonly string[] }) {
  if (row.out) return <span className="gr-bar gr-bar--out">🔒 לא משתתפת</span>;
  if (mode === 'split') {
    const background = splitBackground(row.split ?? [], colors);
    return (
      <span className={`gr-bar gr-bar--split${background === null ? ' gr-bar--empty' : ''}`}>
        {background !== null && <span className="gr-bar-fill" style={{ background }} />}
      </span>
    );
  }
  if (row.pct === null) return <span className="gr-bar gr-bar--empty">אין עונים</span>;
  return (
    <span className="gr-bar" style={{ '--gr-p': row.pct } as CSSProperties}>
      <span className="gr-bar-ok" />
      <span className="gr-bar-num gr-bar-num--ok">{row.pct}%</span>
      {row.pct < 100 && <span className="gr-bar-num gr-bar-num--bad">{100 - row.pct}%</span>}
    </span>
  );
}

export function GroupRail({ data, colors }: { data: GroupRailData; colors: readonly string[] }) {
  // סדר קבוע ב-DOM; המקום נקבע ב---i (ראו בראש הקובץ).
  const stable = [...data.rows].sort((a, b) => (a.groupId < b.groupId ? -1 : a.groupId > b.groupId ? 1 : 0));
  return (
    <aside className={`gr-rail gr-rail--${data.mode}`} aria-label="הקבוצות בשאלה">
      <div className="gr-head">
        {data.mode === 'split' ? (
          <span className="gr-head-title">📊 מה ענו</span>
        ) : (
          <span className="gr-head-title">
            <i className="gr-dot gr-dot--ok" /> צדקו <i className="gr-dot gr-dot--bad" /> טעו
          </span>
        )}
        {data.categoryCount > 1 && <span className="gr-head-cat">{data.categoryName}</span>}
      </div>
      <ol className="gr-rows" style={{ '--gr-n': data.rows.length } as CSSProperties}>
        {stable.map((row) => (
          <li
            key={row.groupId}
            className={`gr-row${row.rank === 1 ? ' gr-row--lead' : ''}${row.out ? ' gr-row--out' : ''}`}
            style={{ '--i': row.rank - 1 } as CSSProperties}
          >
            <span className={`gr-rank${row.rank <= 3 ? ` gr-rank--${row.rank}` : ''}`}>{row.rank}</span>
            <FitText className="gr-name" min={13}>
              {row.name}
            </FitText>
            <Bar row={row} mode={data.mode} colors={colors} />
          </li>
        ))}
      </ol>
      {data.more > 0 && <div className="gr-more">ועוד {data.more}</div>}
    </aside>
  );
}
