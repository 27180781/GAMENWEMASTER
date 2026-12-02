/**
 * שקופית שאלה — עיצוב מסך הטריוויה החי (hifi, לפי triviascreen_1.html).
 *
 * מבנה: כותרת עליונה (לוגו + שם המשחק במרכז · מונה שאלה מימין · מונה עונים
 * משמאל) · אזור ראשי (ספירה-לאחור + כרטיס שאלה + גריד תשובות עם "מטבעות") ·
 * כותרת תחתית (פס טיימר דו-גוני בזמן ההצבעה → פס מובילים בחשיפה) · אווטרים
 * שמתעופפים בכל תשובה שנכנסת.
 *
 * הזרימה בשליטת המנחה: השאלה נחשפת, אחר כך התשובות אחת-אחת, ההצבעה נפתחת
 * עם הטיימר, ובחשיפה נפרדת נחשפת התשובה הנכונה + האחוזים בתוך המטבעות.
 *
 * צבעי המסך (רקע/כרטיסים/כותרת) מגיעים מ-mainColor/secondaryColor שבקובץ
 * המשחק. צבעי המטבעות (A ירוק, B אדום, C לבן, D זהב, E כחול, F כתום) קבועים
 * ומייצגים את כפתורי השלט — אינם מושפעים מהערכה.
 */

import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import {
  descendingScoreAt,
  descendingScoreOf,
  imageRevealBlurFor,
  imageRevealOf,
  isImageQuestion,
  marksCorrectAnswer,
  scoredLikeTrivia,
  showsSideImage,
  type GamePhase,
  type GameState,
  type Slide,
} from '../engine/index.ts';
import { slideGroupRestriction } from '../app/groupRestriction.ts';
import { doubleTitle } from '../app/villaDouble.ts';
import type { GroupRailData } from '../app/groupRail.ts';
import { FitText } from './FitText.tsx';
import { GroupRail } from './GroupRail.tsx';
import { askedByLabel, slideAskedBy } from '../app/askedBy.ts';
import { LiveMirrorContext } from './mediaPause.ts';
import { displayText } from './multiline.ts';
import { NeonRing } from './NeonRing.tsx';
import { DENSE_ROWS, fitQuestionScreen } from './questionFit.ts';
import type { TimerView } from './TimerRing.tsx';

export interface RevealState {
  /** השאלה נחשפה (שלב 2 במחזור). */
  questionShown: boolean;
  /** כמה תשובות נחשפו (לפי סדר המערך). */
  answersShown: number;
  /** התשובה הנכונה נחשפה (אחרי סגירת ההצבעה). */
  revealCorrect: boolean;
}

/** שחקן במסילה/מובילים/אווטר — כבר עבר רזולוציה לשם דרך המרשם. */
export interface RailPlayer {
  id: string;
  name: string;
  initial: string;
  color: string;
  /** הנקודות שהשקופית נתנה לו — רק בפס של «הראשון שעונה מנצח» (revealBoard.ts). */
  points?: number;
}

/** תגי התשובות כשאינן מספרים — אותיות לטיניות A, B, C, D… (לפי ansIsNumber ב-JSON). */
export const ANSWER_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** צבעי המטבעות הקבועים — מייצגים את כפתורי השלט (רקע + צבע טקסט). */
export const COIN_COLORS = [
  { bg: '#38B24A', fg: '#0b2b16' }, // A ירוק
  { bg: '#E23B3B', fg: '#ffffff' }, // B אדום
  { bg: '#F5F5F5', fg: '#111827' }, // C לבן
  { bg: '#F5C518', fg: '#3a2c05' }, // D זהב
  { bg: '#3B82F6', fg: '#ffffff' }, // E כחול
  { bg: '#F97316', fg: '#3a1a02' }, // F כתום
];

/** צבעי העוגות בפס הקבוצות — צבעי המטבעות, לפי סדר התשובות. */
const RAIL_COLORS = COIN_COLORS.map((c) => c.bg);

const STAR_PATH = 'M12 2l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.8 5.9 21l1.2-6.6L2.3 9.8l6.6-.9z';

interface QuestionSlideProps {
  slide: Slide;
  state: GameState;
  ansIsNumber: boolean;
  timer: TimerView | null;
  reveal: RevealState;
  /** עונים אחרונים (החדש ראשון) — מזינים את האווטרים המתעופפים. */
  players: RailPlayer[];
  /** סגנון השם המתעופף (setting.voterNameStyle); חסר = טקסט על הרקע. */
  voterNameStyle?: VoterNameStyle;
  /**
   * תווית סוג השאלה בכותרת, «סקר · אין תשובה נכונה» ו«הרוב קובע»
   * (setting.showQuestionTypeLabel); false = מוסתרות. ההימור והקבוצה לא תלויים בה.
   */
  showTypeLabel?: boolean;
  /** חמשת הראשונים שענו נכונה על השקופית (המהיר ראשון) — לפס המובילים בחשיפה. */
  leaders: RailPlayer[];
  /** שם המשחק לכל אורכו (setting.titleThroughoutGame). */
  title: string;
  /** לוגו המשחק (setting.logo) — עיגול בכותרת; ריק ⇐ מוסתר. */
  logo: string;
  /** סוג המשחק — הגבלת שאלה לקבוצה רלוונטית רק ל-'classic'. */
  gameType?: string;
  /** הימור פעיל שהשאלה הזאת מכריעה (ראו bet.ts) — לפס בכותרת; null = אין. */
  betPill?: { bettors: number; total: number } | null;
  /**
   * כמה ענו נכון — מגיע מבחוץ במסך הצפייה, שבו סימון התשובה הנכונה מוסתר עד
   * החשיפה (src/live/snapshot.ts) ולכן אי אפשר לחשב אותו כאן. null = מחשבים.
   */
  liveCorrectCount?: number | null;
  /** פס הקבוצות בצד המסך (src/app/groupRail.ts); null = משחק בלי קבוצות, או שהמנחה הסתיר. */
  groupRail?: GroupRailData | null;
}

/** סגנון השם המתעופף (setting.voterNameStyle). */
export type VoterNameStyle = 'plain' | 'bubble';

/**
 * אווטרים שמתעופפים כלפי מעלה בכל תשובה חדשה שנכנסת. ב-'bubble' השם יושב
 * בבועת דיבור לבנה עם זנב לכיוון האווטר במקום טקסט לבן על הרקע.
 */
export function Flyers({ players, style = 'plain' }: { players: RailPlayer[]; style?: VoterNameStyle }) {
  interface Flyer {
    key: number;
    name: string;
    initial: string;
    color: string;
    left: number;
    variant: number;
  }
  const [flyers, setFlyers] = useState<Flyer[]>([]);
  const seenRef = useRef<Set<string>>(new Set());
  const keyRef = useRef(0);
  // מסך הצפייה: מי שכבר הצביע כשהמסך עלה לא "עף" — אחרת צופה שנכנס באמצע
  // רואה את כל המצביעים עפים בבת אחת.
  const mirror = useContext(LiveMirrorContext);
  const primedRef = useRef(false);

  useEffect(() => {
    if (!primedRef.current) {
      primedRef.current = true;
      if (mirror) {
        players.forEach((p) => seenRef.current.add(p.id));
        return;
      }
    }
    if (players.length === 0) {
      seenRef.current = new Set(); // מעבר שקופית — איפוס
      return;
    }
    const fresh = players.filter((p) => !seenRef.current.has(p.id));
    if (fresh.length === 0) return;
    fresh.forEach((p) => seenRef.current.add(p.id));
    const additions = fresh.map((p) => ({
      key: (keyRef.current += 1),
      name: p.name,
      initial: p.initial,
      color: p.color,
      // מרוכזים בפס השמאלי; השמות נפתחים לתוך שטח פנוי (overflow גלוי) בלי חיתוך
      left: 14 + Math.floor(Math.random() * 260),
      variant: Math.floor(Math.random() * 3),
    }));
    setFlyers((prev) => [...prev, ...additions]);
  }, [players, mirror]);

  const remove = (key: number) => setFlyers((prev) => prev.filter((f) => f.key !== key));

  return (
    <div className="q-flyers">
      {flyers.map((f) => (
        <div
          key={f.key}
          className={`q-flyer q-flyer--${f.variant}${style === 'bubble' ? ' q-flyer--bubble' : ''}`}
          style={{ left: `${f.left}px` }}
          onAnimationEnd={() => remove(f.key)}
        >
          <span className="q-flyer-av" style={{ background: f.color }}>
            {f.initial}
          </span>
          <span className="q-flyer-nm">{f.name}</span>
        </div>
      ))}
    </div>
  );
}

/** פס המובילים בחשיפה — עמודות עם כוכבים ושם השחקן. */
function Leaderboard({ leaders }: { leaders: RailPlayer[] }) {
  return (
    <div className="q-board">
      {leaders.map((leader, index) => (
        <div key={leader.id} className="q-board-item" style={{ animationDelay: `${index * 0.08}s` }}>
          <div className="q-board-stars">
            {[26, 34, 26].map((size, si) => (
              <svg key={si} width={size} height={size} viewBox="0 0 24 24" fill="#F5C518" stroke="#a9760a" strokeWidth="1">
                <path d={STAR_PATH} />
              </svg>
            ))}
          </div>
          <FitText className="q-board-name">{leader.name}</FitText>
          {leader.points !== undefined && <div className="q-board-points">+{leader.points}</div>}
        </div>
      ))}
    </div>
  );
}

/**
 * ניקוד יורד — המספר צולל ברציפות מהמקסימום לאפס לאורך הטיימר, לא במנות.
 *
 * הערך נגזר מאותו שעון שלפיו המנוע מנקד (TimerView.elapsedMs, שנדגם ב-GameHost
 * כל 200ms) ומוּשלם בין הדגימות ב-requestAnimationFrame, כך שהספירה חלקה
 * וקופאת בעצירת המנחה. הנוסחה עצמה — descendingScoreAt — היא של המנוע, ולכן
 * המספר שעל המסך ברגע הלחיצה הוא בדיוק מה שהמצביע מקבל.
 */
function ScoreCountdown({
  maxScore,
  durationMs,
  timer,
}: {
  maxScore: number;
  durationMs: number;
  timer: TimerView;
}) {
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const liveScore = () => {
    const t = timerRef.current;
    const sinceSample = t.paused ? 0 : Math.max(0, Date.now() - t.sampledAt);
    return descendingScoreAt(maxScore, t.elapsedMs + sinceSample, durationMs);
  };
  const [score, setScore] = useState(liveScore);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setScore(liveScore());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // liveScore קורא רק מ-ref-ים ומהפרמטרים שברשימה — לולאה אחת לכל שקופית.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxScore, durationMs]);

  const low = score <= maxScore * 0.25;
  return (
    <div className={`q-score-drop${low ? ' q-score-drop--low' : ''}`} title="הניקוד למי שעונה נכון עכשיו">
      <span className="q-score-drop-num" dir="ltr">
        {score.toLocaleString('en-US')}
      </span>
      <span className="q-score-drop-label">נקודות</span>
    </div>
  );
}

/**
 * תמונת שאלה שמתבהרת עם הטיימר (setting.imageReveal) — «מה יש בתמונה?».
 *
 * מטושטשת לגמרי לפני ההצבעה, מתבהרת ברציפות בזמן ההצבעה לפי אותו שעון של
 * הניקוד היורד (TimerView.elapsedMs + השלמה ב-rAF בין הדגימות, קפוא בעצירת
 * המנחה), וחדה משנסגרה ההצבעה. הנוסחה — imageRevealBlurFor — של המנוע.
 */
function RevealImage({
  src,
  alt,
  className,
  reveal,
  phase,
  timer,
}: {
  src: string;
  alt: string;
  className: string;
  reveal: { blur: number; durationMs: number };
  phase: GamePhase;
  timer: TimerView | null;
}) {
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const liveBlur = () => {
    const t = timerRef.current;
    const elapsed = t === null ? null : t.elapsedMs + (t.paused ? 0 : Math.max(0, Date.now() - t.sampledAt));
    // רבע פיקסל — מספיק חלק לעין, ולא רינדור על כל שבריר שינוי
    return Math.round(imageRevealBlurFor(phaseRef.current, reveal.blur, elapsed, reveal.durationMs) * 4) / 4;
  };
  const [blur, setBlur] = useState(liveBlur);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setBlur(liveBlur());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // liveBlur קורא רק מ-ref-ים ומהפרמטרים שברשימה — לולאה אחת לכל שקופית.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal.blur, reveal.durationMs]);

  return (
    <img
      className={`${className} q-reveal-img`}
      src={src}
      alt={alt}
      style={blur > 0 ? { filter: `blur(${blur}px)` } : undefined}
    />
  );
}

/**
 * מריץ את fitQuestionScreen (questionFit.ts): כשהתוכן משתנה, כשהמסך משנה גודל
 * (פס הקבוצות מצר את התשובות, באנר ההצטרפות מנמיך), כשגופן נטען וכשתמונת השאלה
 * נטענת. rows = 0 — תשובות תמונה, שאין להן תשובות טקסט להתאים.
 */
function useQuestionFit(
  refs: {
    content: RefObject<HTMLDivElement | null>;
    header: RefObject<HTMLDivElement | null>;
    main: RefObject<HTMLDivElement | null>;
    footer: RefObject<HTMLDivElement | null>;
    question: RefObject<HTMLDivElement | null>;
    answers: RefObject<HTMLUListElement | null>;
  },
  rows: number,
  contentKey: string,
) {
  useLayoutEffect(() => {
    const content = refs.content.current;
    const header = refs.header.current;
    const main = refs.main.current;
    const footer = refs.footer.current;
    const question = refs.question.current;
    if (content === null || header === null || main === null || footer === null || question === null) return undefined;
    const run = () =>
      fitQuestionScreen({
        content,
        header,
        main,
        footer,
        question,
        answers: rows === 0 ? null : refs.answers.current,
        rows,
      });
    run();

    // גובה המסך (באנר) ורוחב האזור הראשי (פס הקבוצות). ההתאמה עצמה לא משנה אף
    // אחד מהם, ולכן אין כאן לולאה.
    let size = `${content.clientHeight}×${main.clientWidth}`;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const next = `${content.clientHeight}×${main.clientWidth}`;
            if (next === size) return;
            size = next;
            run();
          });
    observer?.observe(content);
    observer?.observe(main);
    // גופן שנטען אחרי המדידה משנה את רוחב הטקסט.
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    fonts?.addEventListener('loadingdone', run);
    // תמונה שהיא השאלה ועוד לא נטענה נספרה בגובה המלא שמותר לה.
    const image = question.querySelector('img.q-question-main-image');
    image?.addEventListener('load', run);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener('loadingdone', run);
      image?.removeEventListener('load', run);
    };
    // refs יציבים; contentKey מסכם את כל מה שמשנה את הטקסט או את רוחבו.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, contentKey]);
}

/** סימון קטן של עוגת סקר (תלת-מימדי) — ליד השאלה בשקופית סקר. */
function SurveyIcon() {
  return <span className="q-survey-icon" title="שאלת סקר" aria-label="סקר" />;
}

/**
 * פילוח סקר בחשיפה — עוגה צבועה לפי צבעי התשובות + מקראה עם אחוז העונים.
 * משמש גם את שקופית ההימור (BetSlide): שם אלה הכרטיסים ואחוז המהמרים על כל אחד.
 * בלי מספרי עונים על המסך, רק אחוזים (בקשת נסים 2026-12-01).
 */
export function SurveyPie({
  answers,
  counts,
  total,
}: {
  answers: Slide['question']['answers'];
  counts: Record<string, number>;
  total: number;
}) {
  let acc = 0;
  const segments = answers.map((answer, index) => {
    const value = counts[String(answer.id)] ?? 0;
    const pct = total > 0 ? (value / total) * 100 : 0;
    const from = acc;
    acc += pct;
    return {
      id: answer.id,
      text: displayText(answer.ans),
      color: COIN_COLORS[index % COIN_COLORS.length]!.bg,
      value,
      pct: Math.round(pct),
      from,
      to: acc,
    };
  });
  const gradient =
    total > 0
      ? `conic-gradient(${segments.map((s) => `${s.color} ${s.from}% ${s.to}%`).join(', ')})`
      : 'conic-gradient(rgba(255, 255, 255, 0.18) 0% 100%)';
  return (
    <div className="q-survey">
      <div className="q-survey-pie-wrap">
        <div className="q-survey-pie" style={{ background: gradient }} />
      </div>
      <ul className="q-survey-legend">
        {segments.map((s) => (
          <li key={s.id} className="q-survey-legend-item">
            <span className="q-survey-swatch" style={{ background: s.color }} />
            <span className="q-survey-ans">{s.text}</span>
            {/* רק אחוז, בלי מספר העונים (בקשת נסים 2026-12-01). */}
            <span className="q-survey-val">{s.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function QuestionSlide({
  slide,
  state,
  ansIsNumber,
  timer,
  reveal: revealState,
  players,
  voterNameStyle = 'plain',
  showTypeLabel = true,
  leaders,
  title,
  logo,
  gameType = 'classic',
  betPill = null,
  liveCorrectCount = null,
  groupRail = null,
}: QuestionSlideProps) {
  const isVoting = state.phase === 'voting';
  // מונה הצבעות חי (setting.liveVoteCounts) — איזה אחוז בחר בכל תשובה, בזמן ההצבעה.
  // רק אחוז, בלי מספר הבוחרים (בקשת נסים 2026-12-01).
  const liveCounts = isVoting && slide.setting.liveVoteCounts;
  const majority = slide.setting.majorityDecides;
  const isImages = slide.type === 'ans_images';
  const isSurvey = slide.type === 'survey';
  const answers = slide.question.answers;
  const counts = state.liveVotes?.counts ?? {};
  const total = state.liveVotes?.total ?? 0;

  // פריסת תשובות-כתמונה: עד 4 בשורה, מתחלקות לשורות מאוזנות (5=3+2, 6=3+3,
  // 7=4+3, 8=4+4, 9=3+3+3 ...). מספר השורות/העמודות נשלח ל-CSS כמשתנים כדי
  // שגובה הכרטיסים יתחלק לפי מספר השורות ולא יגלוש אל הכותרת/הטיימר/הפוטר.
  const imgRows = Math.max(1, Math.ceil(answers.length / 4));
  const imgCols = Math.max(1, Math.ceil(answers.length / imgRows));
  const imagesGridVars = { '--img-cols': imgCols, '--img-rows': imgRows } as CSSProperties;
  // תשובות טקסט: שתי עמודות, ולכן מספר השורות הוא ceil(n/2). תקציב הגובה של
  // אזור התשובות מתחלק בין השורות בפועל — כך ששאלה עם 2–4 תשובות נותנת לכל
  // כרטיס הרבה יותר מקום, ותשובה ארוכה נכנסת בגודל קריא במקום להצטמצם לתקציב
  // של המקרה הצפוף ביותר (8 תשובות).
  const ansRows = Math.max(1, Math.ceil(answers.length / 2));
  const answersGridVars = { '--ans-rows': ansRows } as CSSProperties;

  // חשיפת הפילוח/התשובה הנכונה היא צעד מפורש (revealState.revealCorrect) בכל סוגי
  // השקופיות ההצבעה — trivia, סקר ותמונות כאחד. תום הטיימר רק *סוגר* את ההצבעה
  // ואינו חושף מעצמו; החשיפה קורית בלחיצה (או אוטומטית כש-showCorrectAnswerAfterTimer
  // דלוק). כך "מעבר אוטומטי כבוי" באמת עוצר אחרי הטיימר עד ללחיצה.
  const revealed = revealState.revealCorrect;
  /**
   * האם יש לשקופית "תשובה נכונה" להצביע עליה (ראו marksCorrectAnswer): ב-trivia
   * תמיד, ובתשובות-כתמונה כשהמחבר סימן נכונה. כשכל התמונות מסומנות (או אף אחת)
   * אין על מה להצביע, ואז לא מעמעמים כלום ואין פס צדקו/טעו ומובילים.
   */
  const marksCorrect = marksCorrectAnswer(slide);
  // פס המובילים (חמשת המהירים שצדקו) — אחרי חשיפת התשובה הנכונה, בכל שקופית
  // שמסמנת אותה. עד 2026-10 רק ב-trivia, ובתשובה כתמונה הוא לא הופיע (משוב לקוח).
  const showBoard = revealState.revealCorrect && marksCorrect && leaders.length > 0;

  // שאלת תמונה: התמונה היא נוסח השאלה, ולכן היא מוצגת בבועת השאלה — ולא גם
  // ככרטיס בצד. ראו questionMode.ts.
  const imageQuestion = isImageQuestion(slide.question);
  const hasImage = showsSideImage(slide.question);
  /** שם הקבוצה שהשקופית מוגבלת אליה (null = פתוחה לכולם). */
  const restrictedGroup = slideGroupRestriction(slide, gameType);
  const askedBy = slideAskedBy(slide);
  const low = timer !== null && !timer.paused && timer.remaining <= 5;
  // שבר הטיימר — נותר/סה"כ, מדויק לפי השניות (מתעדכן כל 200ms מ-GameHost).
  const timerFrac = timer && timer.total > 0 ? Math.max(0, timer.remaining / timer.total) : 1;
  // ניקוד יורד — רק בשקופית שמנוקדת "כמו טריוויה" (ראו scoring.ts), ורק כשדולק.
  const descending = scoredLikeTrivia(slide) ? descendingScoreOf(slide) : null;
  // חשיפה הדרגתית של תמונת השאלה — כשדולקת ויש תמונה (ראו imageReveal.ts).
  const reveal = imageRevealOf(slide);

  // אחוז שענו נכון (מתוך מי שענה) — לפס הירוק/אדום החי בתחתית, בזמן ההצבעה.
  const correctCount =
    liveCorrectCount ??
    answers.filter((a) => a.correct).reduce((sum, a) => sum + (counts[String(a.id)] ?? 0), 0);
  const correctPct = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  // השאלה והתשובות בגובה שיש להן, וגודל פונט אחיד לתשובות (questionFit.ts).
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const answersRef = useRef<HTMLUListElement>(null);
  const showAnswerCards = !(isSurvey && revealed);
  useQuestionFit(
    { content: contentRef, header: headerRef, main: mainRef, footer: footerRef, question: questionRef, answers: answersRef },
    isImages ? 0 : ansRows,
    JSON.stringify([
      slide.question.que,
      imageQuestion ? slide.question.src : '',
      isImages ? [] : answers.map((a) => a.ans),
      liveCounts,
      showAnswerCards,
      hasImage,
      groupRail !== null,
      askedBy,
    ]),
  );

  return (
    <div className={`q-screen${groupRail !== null ? ' q-screen--groups' : ''}${hasImage ? ' q-screen--side-image' : ''}`}>
      <div className="q-content" ref={contentRef}>
        {/* כותרת */}
        <div className="q-header" ref={headerRef}>
          <div className="q-hud-left">
            <div className="q-answered-pill">
              <span className="q-answered-dot" />
              <span className="q-answered-num">{total}</span>
              <span className="q-answered-label">ענו</span>
            </div>
          </div>

          <div className="q-header-center">
            {logo !== '' && (
              <div className="q-logo">
                <img src={logo} alt="" />
              </div>
            )}
            {title !== '' && (
              <div className="q-title-pill">
                {title}
                <NeonRing />
              </div>
            )}
            {/* סקר — עד 2026-10 רק אייקון עוגה קטן ליד השאלה הבדיל אותו משאלה רגילה,
                ומשתתפים לא הבינו שאין כאן תשובה נכונה (משוב לקוח, 2026-10-11). משחק
                שלא רוצה את התווית מכבה אותה (showTypeLabel), והאייקון נשאר. */}
            {showTypeLabel && isSurvey && <div className="q-mode-pill q-mode-pill--survey">📊 סקר · אין תשובה נכונה</div>}
            {showTypeLabel && majority && <div className="q-mode-pill q-mode-pill--majority">🗳 הרוב קובע את התשובה</div>}
            {/* שאלת דאבל של הגרלת הווילה (villaDouble.ts): השרת מוסיף אותה, והיא שווה
                ניקוד כפול. מוצגת תמיד, גם כשהתווית של סוג השאלה כבויה. */}
            {slide.double !== undefined && (
              <div className="q-mode-pill q-mode-pill--double">
                🎫 {doubleTitle(slide.double.n, slide.double.of)} · ניקוד כפול
              </div>
            )}
            {betPill !== null && (
              <div className="q-mode-pill q-mode-pill--bet">
                🎲 הימור פעיל · {betPill.bettors} מהמרים · {betPill.total.toLocaleString('en-US')} נק׳ על הכף
              </div>
            )}
            {/* «שאלה של…» — שאלה ששלח אורח (שאלות מהאורחים בבונה), askedBy.ts */}
            {askedBy !== null && (
              <div className="q-mode-pill q-mode-pill--asked">{askedByLabel(askedBy)}</div>
            )}
            {/* שקופית המוגבלת לקבוצה — חיווי ברור למשתתפים מי אמור לענות */}
            {restrictedGroup !== null && (
              <div className="q-group-pill">🔒 שאלה לקבוצת {restrictedGroup} בלבד</div>
            )}
          </div>
        </div>

        {/* תמונת השאלה — כרטיס ממוסגר בצד המסך (מעוגן ל-q-content, לא לבועת
            השאלה שיש לה transform). מוצגת יחד עם השאלה. */}
        {hasImage && (
          <div className={`q-question-image${revealState.questionShown ? '' : ' reveal-hidden'}`}>
            {reveal !== null ? (
              <RevealImage src={slide.question.src} alt="" className="" reveal={reveal} phase={state.phase} timer={timer} />
            ) : (
              <img src={slide.question.src} alt="" />
            )}
          </div>
        )}

        {/* אזור ראשי */}
        <div className="q-main" ref={mainRef}>
          {/* ספירה לאחור — רק בזמן ההצבעה: עיגול השניות + פס הטיימר שאוזל
              במדויק לפי הזמן שנותר (צבע ראשי/משני). */}
          {isVoting && (
            <div className="q-countdown">
              <div className={`q-count-num${low ? ' q-count-num--low' : ''}`}>
                {timer?.paused ? '⏸' : Math.max(0, Math.ceil(timer?.remaining ?? 0))}
              </div>
              <div className={`q-count-track${low ? ' q-count-track--low' : ''}`}>
                <div className="q-count-fill" style={{ width: `${timerFrac * 100}%` }} />
              </div>
              {descending !== null && timer !== null && (
                <ScoreCountdown maxScore={descending.maxScore} durationMs={descending.durationMs} timer={timer} />
              )}
            </div>
          )}

          <div className={`q-question${revealState.questionShown ? '' : ' reveal-hidden'}`} ref={questionRef}>
            <NeonRing />
            <div className="q-question-row">
              {isSurvey && <SurveyIcon />}
              {imageQuestion ? (
                reveal !== null ? (
                  <RevealImage
                    src={slide.question.src}
                    alt="שאלה"
                    className="q-question-main-image"
                    reveal={reveal}
                    phase={state.phase}
                    timer={timer}
                  />
                ) : (
                  <img className="q-question-main-image" src={slide.question.src} alt="שאלה" />
                )
              ) : (
                /* הגודל והתקרה — useQuestionFit. data-fit-text: לבדיקת הגלישה בצילומים
                   (tools/theme-shots.mjs), כמו ב-FitText. */
                <span className="q-question-text" data-fit-text="">
                  {displayText(slide.question.que)}
                </span>
              )}
            </div>
          </div>

          {!showAnswerCards ? (
            <SurveyPie answers={answers} counts={counts} total={total} />
          ) : (
          <ul
            ref={answersRef}
            className={`q-answers${isImages ? ' q-answers--images' : ansRows >= DENSE_ROWS ? ' q-answers--dense' : ''}`}
            style={isImages ? imagesGridVars : answersGridVars}
          >
            {answers.map((answer, index) => {
              const shown = index < revealState.answersShown;
              const count = counts[String(answer.id)] ?? 0;
              const percent = total > 0 ? Math.round((count / total) * 100) : 0;
              const correct = revealed && marksCorrect && answer.correct;
              const dim = revealed && marksCorrect && !answer.correct;
              const coin = COIN_COLORS[index] ?? COIN_COLORS[0]!;
              const label = ansIsNumber ? answer.id : ANSWER_LETTERS[index] ?? answer.id;
              return (
                <li
                  key={answer.id}
                  className={`q-card${shown ? '' : ' reveal-hidden'}${correct ? ' q-card--correct' : ''}${dim ? ' q-card--dim' : ''}`}
                >
                  <span
                    className={`q-coin${revealed ? ' q-coin--reveal' : ''}`}
                    style={{ background: coin.bg, color: coin.fg }}
                  >
                    {revealed ? `${percent}%` : label}
                  </span>
                  {isImages ? (
                    <>
                      {/* רקע מטושטש מאותה תמונה — ממלא את "השוליים החסרים" של
                          תמונה לרוחב שמוצגת במלואה (contain), בלי פסים ריקים. */}
                      <img className="q-card-image-bg" src={answer.ans} alt="" aria-hidden="true" />
                      <img className="q-card-image" src={answer.ans} alt={`תשובה ${answer.id}`} />
                    </>
                  ) : (
                    <span className="q-card-text" data-fit-text="">
                      {displayText(answer.ans)}
                    </span>
                  )}
                  {liveCounts && (
                    <span className="q-live" dir="ltr">
                      <b>{percent}%</b>
                    </span>
                  )}
                  <NeonRing />
                </li>
              );
            })}
          </ul>
          )}
        </div>

        {/* כותרת תחתית — פס צדקו/טעו (ירוק/אדום קבוע) חי בזמן ההצבעה, מובילים בחשיפה */}
        <div className={`q-footer${showBoard ? ' q-footer--board' : ''}`} ref={footerRef}>
          {showBoard ? (
            <Leaderboard leaders={leaders} />
          ) : isVoting && majority ? (
            // "הרוב קובע" — אין עדיין נכונה, ולכן אין "צדקו/טעו" בזמן ההצבעה
            <div className="q-splitbar q-splitbar--majority">
              <div className="q-splitbar-text q-splitbar-text--center">
                🗳 הרוב קובע — התשובה הנכונה תיקבע בסיום ההצבעה לפי מה שרוב העונים בחרו
              </div>
            </div>
          ) : isVoting && marksCorrect ? (
            <div className="q-splitbar">
              {total > 0 ? (
                <>
                  <div className="q-splitbar-correct" style={{ width: `${correctPct}%` }} />
                  <div className="q-splitbar-text">
                    <span>{correctPct}% צדקו</span>
                    <span>{100 - correctPct}% טעו</span>
                  </div>
                </>
              ) : (
                <div className="q-splitbar-text q-splitbar-text--center">ממתינים לתשובות…</div>
              )}
            </div>
          ) : null}
        </div>

        {/* לשוניות הקבוצות — רק אחרי החשיפה, מעל המסך ובלי לדחוף אותו (groupRail.ts) */}
        {groupRail !== null && groupRail.visible !== false && <GroupRail data={groupRail} colors={RAIL_COLORS} />}
      </div>

      {/* אווטרים מתעופפים */}
      <Flyers players={players} style={voterNameStyle} />
    </div>
  );
}
