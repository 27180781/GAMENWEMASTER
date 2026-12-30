/**
 * תפריט מפעיל (ESC — SPEC סעיף 9): קפיצה לשקופית, פתיחת/סגירת הצבעה,
 * סטטוס חיבור, ווליום, סיום משחק.
 *
 * מקור ההצבעות מוצג כאן לקריאה בלבד, ואינו ניתן להחלפה. פעם היה כאן מתג "קהל
 * סינתטי" — לחיצה אחת עליו באמצע אירוע חי הייתה מנתקת את השלטים ומחליפה את
 * ההצבעות בשחקני דמה, בלי אזהרה ובלי דרך לשחזר. מצב דמה נבחר במקום שבו הוא
 * שייך: בקישור (‎?demo=1‎) באונליין, ובמסך בחירת מקור ההצבעות באופליין.
 */

import { questionLabel, type GameEngine, type GameState } from '../engine/index.ts';
import { slideTypeInfo } from '../app/slideEdit.ts';
import { HostVideoPanel } from '../live/video/HostVideoControls.tsx';
import { StageMenuSection } from '../live/video/StageHostViews.tsx';
import type { HostVideoHandle } from '../live/video/useHostVideo.ts';
import type { StageHostHandle } from '../live/video/useStage.ts';

interface OperatorMenuProps {
  engine: GameEngine;
  state: GameState;
  volume: number;
  onVolumeChange: (volume: number) => void;
  /** למשחק יש קריינות אוטומטית — רק אז מוצגת סקציית «קריינות». */
  narrationAvailable?: boolean;
  narrationMuted?: boolean;
  onNarrationMutedChange?: (muted: boolean) => void;
  narrationVolume?: number;
  onNarrationVolumeChange?: (volume: number) => void;
  /**
   * פס הקבוצות בצד מסך השאלה (src/app/groupRail.ts): undefined = אין למשחק
   * קבוצות, ואז אין מתג; אחרת — האם הוא מוצג.
   */
  groupRail?: boolean;
  onGroupRailChange?: (shown: boolean) => void;
  /** וידאו המנחה במסך הצפייה — רק כשהרישיון כולל אותו (ראו src/live/video). */
  hostVideo?: HostVideoHandle;
  /** «במה» — מצלמות המשתתפים, רק כשהרישיון כולל אותה (src/live/video/stage.ts). */
  stage?: StageHostHandle;
  /** פתיחת חלון ניהול הבמה במקום התפריט. */
  onManageStage?: () => void;
  /** תיאור מקור ההצבעות הפעיל — לתצוגה בלבד. */
  voteSource: string;
  hostVoterId?: string;
  /** מצב קליקרים (EXE): הקפצת חלון תוכנת הקליטה לחזית — הגדרת טווח / Connect. */
  onShowReceiver?: () => void;
  /** אופליין (EXE): פתיחת תיקיית קבצי התוצאות (אקסל). */
  onOpenReports?: () => void;
  /** אופליין (EXE): שמירת קובץ התוצאות עכשיו (דורס את הקודם). */
  onSaveReport?: () => void;
  /** חותמת הזמן של השמירה האחרונה — לחיווי "נשמר" בתפריט. */
  reportSavedAt?: number | null;
  /**
   * אונליין: הורדת קובץ התוצאות עכשיו. בסוף משחק שנשמר בשרת הוא כבר לא יורד
   * מעצמו (ההורדה קפצה במקרן, מול הקהל), ולכן זו הדרך לקבל אותו בזמן המשחק.
   */
  onDownloadReport?: () => void;
  onEndGame: () => void;
  onClose: () => void;
}

export function OperatorMenu({
  engine,
  state,
  volume,
  onVolumeChange,
  narrationAvailable = false,
  narrationMuted = false,
  onNarrationMutedChange,
  narrationVolume = 1,
  onNarrationVolumeChange,
  groupRail,
  onGroupRailChange,
  hostVideo,
  stage,
  onManageStage,
  voteSource,
  hostVoterId = '',
  onShowReceiver,
  onOpenReports,
  onSaveReport,
  reportSavedAt = null,
  onDownloadReport,
  onEndGame,
  onClose,
}: OperatorMenuProps) {
  const slides = engine.getGame().questions;

  return (
    <div className="operator-menu" dir="rtl">
      <div className="operator-menu-panel">
        <header className="operator-menu-header">
          <h2>תפריט מפעיל</h2>
          <button onClick={onClose}>סגור (ESC)</button>
        </header>

        <section className="operator-controls">
          <button
            onClick={() => engine.dispatch({ type: 'ADVANCE', at: Date.now() })}
            disabled={state.phase === 'ended'}
          >
            {state.phase === 'voting' ? 'סגור הצבעה' : state.phase === 'showing' ? 'פתח הצבעה / המשך' : 'המשך'}
          </button>
          <button onClick={() => engine.dispatch({ type: 'BACK', at: Date.now() })}>שקופית קודמת</button>
          <button onClick={onEndGame}>סיום משחק ומעבר לזוכים</button>
          {onShowReceiver && (
            <button className="operator-clicker-btn" onClick={onShowReceiver}>
              🎛️ חלון קליטת שלטים (טווח / Connect)
            </button>
          )}
          {onSaveReport && (
            <button className="operator-clicker-btn" onClick={onSaveReport}>
              💾 שמור אקסל עכשיו
              {reportSavedAt !== null && (
                <span className="operator-saved">
                  {' '}
                  · נשמר {new Date(reportSavedAt).toLocaleTimeString('he-IL')}
                </span>
              )}
            </button>
          )}
          {onOpenReports && (
            <button className="operator-clicker-btn" onClick={onOpenReports}>
              📊 פתח תיקיית תוצאות (אקסל)
            </button>
          )}
          {onDownloadReport && (
            <button
              className="operator-clicker-btn"
              title="ההורדה מופיעה בחלון הזה. כדי שהקהל לא יראה אותה, הורידו ממסך המנחה"
              onClick={onDownloadReport}
            >
              📊 הורדת קובץ התוצאות (אקסל)
            </button>
          )}
          <label>
            ווליום:{' '}
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
            />
          </label>
          {/* קריינות אוטומטית — שכבה נפרדת מהסאונד: ההשתקה כאן אינה נוגעת
              בסאונד המשחק, והווליום שלה נפרד. מוצגת רק כשיש קריינות בקובץ. */}
          {narrationAvailable && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={!narrationMuted}
                  onChange={(e) => onNarrationMutedChange?.(!e.target.checked)}
                />{' '}
                קריינות
              </label>
              <label>
                ווליום קריינות:{' '}
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={narrationVolume}
                  disabled={narrationMuted}
                  onChange={(e) => onNarrationVolumeChange?.(Number(e.target.value))}
                />
              </label>
            </>
          )}
          {groupRail !== undefined && (
            <label title="דירוג הקבוצות וכמה מכל קבוצה ענו, בצד מסך השאלה. מקש G מסתיר ומחזיר">
              <input
                type="checkbox"
                checked={groupRail}
                onChange={(e) => onGroupRailChange?.(e.target.checked)}
              />{' '}
              פס הקבוצות בצד השאלה (G)
            </label>
          )}
          {hostVideo && <HostVideoPanel video={hostVideo} />}
          {stage && onManageStage && (
            <StageMenuSection
              stage={stage}
              videoLive={hostVideo?.live != null}
              onManage={onManageStage}
            />
          )}
          <p className="operator-status">
            מקור הצבעות: {voteSource}
            {hostVoterId !== '' && ` · שלט מנחה: ${hostVoterId}`}
          </p>
          <p className="operator-status">
            <strong>פקודות מנחה (מקלדת / שלט):</strong> רווח או 0 — השלב הבא · 2 — שלב
            אחורה · 1 — מסך מובילים/חזרה · 3 — מחיאות כפיים · 4 — ‏10+ שניות לטיימר ·
            5 — ‏10- שניות · 6 — עצירת/המשך טיימר והצבעה
            {groupRail !== undefined && ' · G — הסתרת/הצגת פס הקבוצות'}
          </p>
        </section>

        <section className="operator-slides">
          <h3>קפיצה לשקופית</h3>
          <ul>
            {slides.map((slide, index) => (
              <li key={slide.id}>
                <button
                  className={slide.id === state.currentSlideId ? 'current' : ''}
                  onClick={() => {
                    engine.dispatch({ type: 'GOTO', slideId: slide.id, at: Date.now() });
                    onClose();
                  }}
                >
                  {/* סוג השקופית בעברית, עם האייקון שלו בעורך — לא שם הסוג באנגלית («[trivia]»). */}
                  {index + 1}. <span title={slideTypeInfo(slide.type).label}>{slideTypeInfo(slide.type).icon}</span>{' '}
                  {questionLabel(slide.question, '(מדיה)').slice(0, 40)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
