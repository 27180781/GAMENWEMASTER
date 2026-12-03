/**
 * מצב המסך שעובר מהמסך הראשי למסך הצפייה (?view=) — החוזה בין שני הצדדים.
 *
 * זה **לא** מצב המנוע: זה מה שהקהל רואה, אחרי הסתרה. בכל מקום שבו המסך
 * הראשי מציג משהו שתלוי בשחקן, המזהה הוחלף בכינוי (aliases.ts), ו-`names` /
 * `colors` אומרים איך להציג כל כינוי. כל זמן (`at`) הוא שעון המחשב של המנחה;
 * מסך הצפייה מתרגם אותו לשעון שלו (ראו subscriber.ts).
 */

import type { DrawView } from '../app/drawSlide.ts';
import type { PrizeQuestionView } from '../app/prizeQuestion.ts';
import type { DuelQuestionView } from '../app/duel.ts';
import type {
  ActiveMedia,
  BetOutcome,
  GamePhase,
  GlobalSettings,
  Slide,
  SubjectCommand,
} from '../engine/index.ts';
import type { RailPlayer, RevealState } from '../render/QuestionSlide.tsx';
import type { RaffleEntry } from '../render/RaffleOverlay.tsx';
import type { BoardState, GroupProgress } from '../app/snakesLadders.ts';
import type { ConquestStanding, ConquestState } from '../app/conquest.ts';
import type { EliminationView } from '../app/elimination.ts';
import type { Category, Group } from '../app/roster.ts';
import type { GroupRailData } from '../app/groupRail.ts';
import type { DoubleView } from '../app/villaDouble.ts';
import type { LiveVideo } from './video/api.ts';

/** גרסת המבנה. מסך צפייה שמקבל גרסה אחרת מבקש מהצופה לרענן. */
export const LIVE_SCHEMA = 1;

export type LiveStage = 'opening' | 'playing' | 'winners' | 'scoreboard';

/** עוגן הטיימר: הערכים ברגע `at`. מסך הצפייה ממשיך לספור ממנו בעצמו. */
export interface LiveTimer {
  remaining: number;
  total: number;
  paused: boolean;
  elapsedMs: number;
  at: number;
}

/**
 * 'applause' — רק ממסך ראשי מלפני 2026-10, שבו מחיאות הכפיים החליפו את הצליל.
 * היום הן ב-`LiveSnapshot.applause`, לצד הצליל.
 */
export type LiveSoundKind = 'none' | 'play' | 'applause';

/** הסאונד האחרון שהמסך הראשי ניגן (הסאונדים במנוע בלעדיים — אחד בכל רגע). */
export interface LiveSound {
  seq: number;
  kind: LiveSoundKind;
  channel: string;
  src: string;
  loop: boolean;
  at: number;
}

export type LiveCueKind = 'climb' | 'fall' | 'fanfare';

/** אפקטים קצרים (סולמות וחבלים, הימור) — מתנגנים לצד הסאונד ולא במקומו. */
export interface LiveCue {
  seq: number;
  kind: LiveCueKind;
  at: number;
}

/** מחיאות הכפיים האחרונות במסך הראשי — מתנגנות מעל הצליל ולא במקומו. */
export interface LiveApplause {
  seq: number;
  /** הקובץ שהוגדר (genericMediaSound), או '' למחיאות המסונתזות. */
  src: string;
  at: number;
}

/** מצב המנוע כפי שהמסכים קוראים אותו — באותו מבנה, עם כינויים במקום מזהים. */
export interface LiveState {
  phase: GamePhase;
  currentSlideId: number;
  currentSlideIndex: number;
  activeMedia: ActiveMedia;
  openMediaPlayed: boolean;
  endMediaPlayed: boolean;
  subjectCommand: SubjectCommand;
  liveVotes: { counts: Record<string, number>; total: number } | null;
  scores: Record<string, number>;
  answerTimes: Record<string, { totalMs: number; count: number }>;
  votesBySlide: Record<number, Record<string, number>>;
  slidesCompleted: number[];
  firstClickWinners: Record<number, string>;
  betStakes: Record<number, Record<string, number>>;
  betOutcomes: Record<number, Record<string, BetOutcome>>;
  majorityBySlide: Record<number, number[]>;
}

export interface LiveOverlays {
  /** טבלת המובילים באמצע המשחק (מקש 1). */
  leaders: boolean;
  /** פירוט ההצבעות (מקש 5). */
  votes: boolean;
  /** מסך ההתחברות מעל המשחק (מקש X). */
  lobby: boolean;
  /** תוצאות ההימור. */
  bet: { title: string } | null;
  /**
   * «כל מי שענה נכון» (setting.showAllCorrect): הכינויים של מי שצדק, המהיר
   * ראשון. חסר בצילום ממנוע ישן = לא מוצג.
   */
  correct?: string[] | null;
  /**
   * «תוצאת הדאבל» (שאלת דאבל של הגרלת הווילה, src/app/villaDouble.ts). חסר
   * בצילום ממנוע ישן = לא מוצג.
   */
  double?: DoubleView | null;
  /** דירוג הקבוצות (מקש 4). */
  groups: {
    categoryIndex: number;
    /** «סולמות וחבלים» עם מרוץ: דירוג הלוח במקום דירוג הניקוד (SnakesLaddersFinale). */
    race?: { standings: GroupProgress[]; groups: Group[]; final: boolean };
    /** «כיבוש שטחים»: דירוג לפי השטח (ConquestFinale). */
    conquest?: { standings: ConquestStanding[]; groups: Group[]; size: 24 | 36; final: boolean };
  } | null;
  /** מפת «כיבוש שטחים» אחרי שאלה. חסר בצילום ממנוע ישן = לא מוצג. */
  conquest?: { state: ConquestState; groups: Group[] } | null;
  /** לוח סולמות וחבלים. */
  board: { board: BoardState; groups: Group[]; progression: 'dice' | 'percent' } | null;
  /** מסך ההצטרפות לקבוצות. */
  connect: {
    categoryName: string;
    groups: Group[];
    counts: Record<string, number>;
    total: number;
  } | null;
  /** הגרלה (מקש R). */
  raffle: { entries: RaffleEntry[]; winner: RaffleEntry; run: number } | null;
  /**
   * «הדחה» (src/app/elimination.ts): התג «נשארו», מסך הכללים ומסך ההדחה, עם
   * שמות מוסווים, ו-rank (כינוי → דרגה) לדירוג מסכי הסיום. חסר בצילום ממנוע
   * ישן או במשחק שאינו הדחה.
   */
  elimination?: {
    badge: { alive: number; total: number; limit: number } | null;
    intro: number | null;
    view: EliminationView | null;
    rank: Record<string, number> | null;
  } | null;
}

export interface LiveSnapshot {
  schema: typeof LIVE_SCHEMA;
  stage: LiveStage;
  game: {
    name: string;
    setting: GlobalSettings;
    slideCount: number;
    /** השקופית הנוכחית, ושקופית ההימור שהיא מכריעה — לפי מיקום. שאר השקופיות לא נשלחות. */
    slides: Record<string, Slide>;
  };
  state: LiveState;
  reveal: RevealState;
  timer: LiveTimer | null;
  /** כמה ענו נכון — לפס "צדקו/טעו" בזמן ההצבעה, בלי לשלוח איזו תשובה נכונה. */
  liveCorrectCount: number | null;
  players: RailPlayer[];
  leaders: RailPlayer[];
  lobby: RailPlayer[];
  /** dial: מספר החיוג של המסך הראשי; חסר (מסך ראשי ישן) = JOIN_DIAL_DISPLAY. */
  join: { show: boolean; code: string; qr: string; dial?: string };
  overlays: LiveOverlays;
  winnersRevealed: number;
  /**
   * «מסך מנצחים» בשקופית פונקציה: כמה מקומות נחשפו (מהאחרון לראשון). חסר — כולם
   * יחד: השקופית אינה מסך כזה, או מסך ראשי מגרסה שבה המנצחים עלו שם יחד.
   */
  screenRevealed?: number;
  /** שקופית «הגרלה»: הזוכים, הסיבוב הרץ והמאגר (שמות מוסווים). חסר — אינה כזו, או מסך ראשי ישן. */
  draw?: DrawView;
  /** «שאלת פרס» מעל השאלה הנוכחית (שמות מוסווים). חסר — אינה כזו, או מסך ראשי ישן. */
  prize?: PrizeQuestionView;
  /** «דו־קרב» מעל השאלה הנוכחית (שמות מוסווים). חסר — אינה בקרב, או מסך ראשי ישן. */
  duel?: DuelQuestionView;
  scoresPage: number;
  fn: { status: 'idle' | 'sending' | 'sent' | 'error'; detail: string };
  /** שכבה חוסמת פתוחה במסך הראשי — המדיה שם עצורה. */
  paused: boolean;
  /** מתי התחילה המדיה החוסמת (פתיחה/סיום) — כדי שמי שנכנס באמצע יראה מאותה נקודה. */
  mediaAt: number | null;
  roster: { categories: Category[]; memberships: Record<string, Record<string, string>> };
  groupBonus: Record<string, number>;
  names: Record<string, string>;
  colors: Record<string, string>;
  sound: LiveSound;
  cues: LiveCue[];
  /**
   * מחיאות הכפיים האחרונות (null — עוד לא היו). חסר אצל מסך ראשי בגרסה
   * שקדמה לו, שבה הן הגיעו ב-`sound`, ולכן אופציונלי.
   */
  applause?: LiveApplause | null;
  /**
   * וידאו המנחה (תוספת בתשלום, ראו video/): null — אין שידור. חסר אצל מסך
   * ראשי בגרסה שקדמה לו, ולכן אופציונלי.
   */
  video?: LiveVideo | null;
  /**
   * פס הקבוצות בצד מסך השאלה (src/app/groupRail.ts), כבר מסוכם לקבוצות — בלי
   * מי בכל קבוצה. null — אין פס. חסר אצל מסך ראשי בגרסה שקדמה לו.
   */
  groupRail?: GroupRailData | null;
}
