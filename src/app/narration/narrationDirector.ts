/**
 * הבמאי של הקריינות — **טהור לגמרי** (בלי React, בלי DOM, בלי שעון): מקבל
 * תמונת מצב של מה שמוצג על המסך + הזיכרון שלו, ומחזיר את רשימת הקטעים לומר
 * עכשיו, האם לבטל את מה שמתנגן, והזיכרון המעודכן. כל הכללים מ-
 * ENGINE-narration.md סעיף 2 והטבלה ב-2.1 יושבים כאן, ורק כאן.
 *
 * שלושת הכללים שמנחים את הכול:
 *   1. **נגררת אחרי המסך** — כל שינוי במצב המוצג מבטל את מה שמתנגן.
 *   2. **לא חוזרת על עצמה** — בתוך ביקור בשקופית כל אירוע נאמר פעם אחת בלבד,
 *      ולכן צעד אחורה וקדימה אינו מקריא שוב. שקופית אחרת = ביקור חדש.
 *   3. **לעולם לא חוסמת** — מפתח בנק חסר או קטע null מדולגים בשקט.
 *
 * ומה ש"פעם אחת למשחק" אינו נשרף על אודיו שהדפדפן עדיין נועל (audioUnlocked).
 *
 * הבמאי אידמפוטנטי: אותו מצב פעמיים = אין מה לומר בפעם השנייה.
 */

import { numberClipKeys, participantsClipKeys, pointsClipKeys } from './hebrewNumber.ts';
import {
  AMB_ALL_CORRECT,
  AMB_CLOSE_RACE,
  AMB_CONGRATS,
  AMB_LOBBY,
  AMB_MOST_CORRECT,
  AMB_NEXT,
  AMB_NONE_CORRECT,
  AMB_RAFFLE,
  AMB_DRAW_CONGRATS,
  AMB_DUEL_CONGRATS,
  AMB_DUEL_INTRO,
  AMB_READY_LOBBY,
  AMB_READY_START,
  CLOSE_RACE_RATIO,
  AMB_START,
  AMB_VOTING,
  HURRY_SECONDS,
  LOBBY_AFTER_WELCOME_MS,
  LOBBY_COUNT_EVERY,
  LOBBY_HOWTO_EVERY,
  LOBBY_INTERVAL_MS,
  LOBBY_NEARLY_AFTER,
  LOBBY_SAMPLE_TOLERANCE_MS,
  pickAmbience,
  type AmbienceRotation,
} from './ambience.ts';
import {
  emptyHostMemory,
  generalRemark,
  groupRemark,
  hostGateOpen,
  introRemark,
  remarkAbout,
  revealRemark,
  type HostMemory,
  type HostRevealFacts,
  type HostSetting,
} from './hostRemarks.ts';

/** השלב החיצוני של ה-host (HostStage ב-GameHost). */
export type NarrationStage = 'opening' | 'playing' | 'winners' | 'scoreboard';

/** פאזת המנוע. */
export type NarrationPhase = 'showing' | 'voting' | 'results' | 'ended';

/**
 * איזו שכבה פתוחה מעל המשחק. חמש מהן מוקראות (מובילים, תוצאות הימור, דירוג
 * קבוצות, הגרלה ולוח הסולמות), וכל השאר (תפריט, הגדרות, שמות, לובי, קליטת
 * שלטים, התחברות לקבוצות, פירוט הצבעות) מחייבות שקט מוחלט — המשחק עומד,
 * והקריין אינו מדבר על מסך אחר.
 */
export type NarrationOverlay =
  | 'none'
  | 'leaders'
  | 'betResults'
  | 'groups'
  | 'raffle'
  | 'board'
  | 'other';

/**
 * שקופית «הגרלה» (function.action = "draw"): מה מוצג עכשיו. ה-host מחשב, הבמאי רק
 * מחליט מה לומר: הטקסט שלפני ההגרלה (קטע השקופית) או «הגרלה!», «והמזל נופל על…»
 * רגע לפני שהסיבוב נעצר, ושם הזוכה (כשיש לו קטע מהמנחה האינטראקטיבי) ו«מזל טוב!».
 */
export interface NarrationDrawView {
  /** כמה זוכים כבר על המסך (כולל זה שהסיבוב שלו נעצר עכשיו). */
  revealed: number;
  /** סיבוב רץ והזוכה עוד לא נחשף. */
  spinning: boolean;
  /** הסיבוב בשניות האחרונות שלו (ה-host מדליק לפני העצירה). */
  late: boolean;
  /** הזוכה נחשף בסיבוב הנוכחי, ולא בביקור קודם בשקופית. */
  justRevealed: boolean;
  /** שם הזוכה האחרון שנחשף (כפי שהוא במרשם), או null. */
  winnerName: string | null;
  /** «שאלת פרס»: מי שהוגרל עוד לא זכה — רק השם, בלי «מזל טוב». */
  noCongrats?: boolean;
  /** שקופית «דו־קרב»: המוגרלים הם שני המתמודדים (פתיחה משלה, ו«הקרב מתחיל» אחרי השני). */
  duel?: boolean;
}

/**
 * שאלה שהיא סיבוב בדו־קרב (src/app/duel.ts): ה-host מחשב מ-DuelQuestionView, הבמאי
 * מחליט מה לומר — «סיבוב שני בדו־קרב» במקום «שאלה מספר N», ואחרי חשיפת התשובה מי לקח
 * את הסיבוב, ובשאלה שהכריעה מי ניצח (או תיקו).
 */
export interface NarrationDuelView {
  /** 1-based. */
  round: number;
  rounds: number;
  /** אחרי החשיפה: מי לקח ('' = אף אחד); null = עוד לא נחשף. */
  roundWinner: string | null;
  /** אחרי החשיפה של השאלה המכריעה: שם המנצח ('' = תיקו); null = עוד לא. */
  champion: string | null;
  /** המפסיד הוסר מהמשחק. */
  loserRemoved: boolean;
}

/** דירוג קבוצה אחת למסך הקבוצות (ה-host מחשב, הבמאי רק מחליט מה לומר). */
export interface NarrationGroupStanding {
  /** שם הקבוצה **בדיוק** כפי שהוא במרשם — המפתח לקטע השם ב-setting.narration.groups. */
  name: string;
  points: number;
}

/** סיכום תוצאות ההימור למסך התוצאות (ה-host מחשב מ-betOutcomeSummary). */
export interface NarrationBetSummary {
  /** מישהו בכלל הימר? */
  anyStake: boolean;
  /** הזכייה הגדולה ביותר בנקודות (0 כשאיש לא זכה). */
  biggestWin: number;
  /** ההפסד הגדול ביותר בנקודות, כערך חיובי (0 כשאיש לא הפסיד). */
  biggestLoss: number;
  /** ניקוד המוביל כרגע — סף ההשוואה ל"הימור גדול" (חצי ממנו). */
  leaderScore: number;
}

export interface NarrationAnswerView {
  /** האם מסומנת נכונה *ברגע זה* (ב"הרוב קובע" המנוע קובע בסגירת ההצבעה). */
  correct: boolean;
  /** קטע הקריינות של התשובה, או null (למשל תשובות-תמונה). */
  clip: string | null;
}

/** תמונת המצב של מה שמוצג — נאספת ב-GameHost מה-state/refs הקיימים. */
export interface DisplayedState {
  stage: NarrationStage;
  phase: NarrationPhase;
  slideId: number;
  slideType: string;
  /**
   * מקורות ההצבעה הפעילים כרגע (useClicker / useSocket ב-GameHost) — ולא
   * `setting.limit.type`: חבילת אופליין תמיד `"clickers"`, והמפעיל יכול להצביע
   * בה גם בטלפונים. `none` = אין מקור אמיתי (קהל מדומה / דמו). קובע את הוראות
   * ההצבעה בפתיחה ואת קריאת הלובי שמדברת על שלטים.
   */
  voteMode: 'clickers' | 'phones' | 'both' | 'none';
  votable: boolean;
  /** מספר סידורי של השקופית בין שקופיות השאלה (1-based); 0 = אינה שאלה. */
  questionOrdinal: number;
  answers: NarrationAnswerView[];
  /** קטע נוסח השאלה (או ההימור). */
  questionClip: string | null;
  /** קטע מוכן להכרזת התשובה הנכונה; בדרך כלל null. */
  correctClip: string | null;
  majorityDecides: boolean;
  activeMedia: 'open' | 'end' | null;
  questionShown: boolean;
  answersShown: number;
  revealCorrect: boolean;
  /** שניות שנותרו / סה"כ / עצור — null כשאין הצבעה פתוחה. */
  timer: { remaining: number; total: number; paused: boolean } | null;
  overlay: NarrationOverlay;
  /** שלושת המובילים (ניקוד בלבד) — למסך המובילים. */
  leaders: number[];
  /** ניקוד הזוכים לפי סדר המקומות (1,2,3…) — למסך המנצחים. */
  winners: number[];
  /** כמה מקומות פודיום כבר נחשפו (החשיפה מהאחרון לראשון). */
  winnersRevealed: number;
  /**
   * שם המקום הראשון כבר על המסך. מסך המנצחים חושף אותו רק אחרי תיפוף משלו, ולכן הלחיצה
   * שחושפת אותו עדיין לא מראה אותו: ה-host מדליק את הדגל WINNERS_CHAMPION_SPEAK_MS אחריה,
   * ומכבה אותו בכל צעד אחורה או יציאה מהמסך.
   */
  championShown: boolean;
  /** שקופית פונקציה: הפעולה שהיא מבצעת (null בכל שקופית אחרת). */
  functionAction: 'api' | 'screen' | 'score' | 'players' | 'draw' | null;
  /** שקופית הגרלה: מצב ההגרלה (null בכל שקופית אחרת). */
  draw?: NarrationDrawView | null;
  /** שאלה שהיא סיבוב בדו־קרב (null / חסר בכל שקופית אחרת). */
  duel?: NarrationDuelView | null;
  /** האם פעולת הפונקציה כבר בוצעה (ה-host כתב functionDetail). */
  functionDone: boolean;
  /** כמה משתתפים נשארו מחוברים אחרי ההסרה; null/0 = לא ידוע. */
  remaining: number | null;
  announceQuestionNumber: boolean;
  /**
   * כמה זמן מוצג מסך ההתחברות (ms). ה-host דוגם אותו בתדר נמוך ורק כל עוד
   * `stage === 'opening'` — הוא *לא* נכנס לחתימת המצב, כדי שדגימה לא תבטל את
   * מה שמתנגן.
   */
  lobbyElapsedMs: number;
  /** כמה משתתפים מחוברים (0 = לא ידוע) — למספר שנאמר בלובי. */
  connectedCount: number;
  /** כמה שקופיות שאלה יש במשחק — ל"חצי הדרך" ול"שאלה אחרונה". */
  questionTotal: number;
  /** כמה ענו נכונה בשאלה שנסגרה, וכמה הצביעו בכלל; null = לא ידוע. */
  correctCount: number | null;
  votedCount: number | null;
  /** מזהי שלושת המובילים, באותו סדר כמו `leaders` — לזיהוי חילופי הובלה. */
  leaderIds: string[];
  /** דירוג הקבוצות (יורד) — רק כשמסך הקבוצות מוצג. */
  groups: NarrationGroupStanding[];
  /** קטעי שמות הקבוצות מהקובץ (`setting.narration.groups`): שם מדויק → כתובת. */
  groupClips: Record<string, string>;
  /** סיכום ההימור — רק כשמסך תוצאות ההימור מוצג. */
  bet: NarrationBetSummary | null;
  /** כיוון התזוזה בלוח הסולמות בסבב האחרון (null = תזוזה רגילה / לא ידוע). */
  boardMove: 'climb' | 'fall' | null;
  /**
   * תצוגה מקדימה של מסך המנצחים (מקש W באמצע המשחק) — אינה סוף המשחק, ולכן
   * הקריין שותק בה לגמרי: אחרת ההכרזות של הסיום (ובראשן `flow_thanks`, שנאמר
   * פעם אחת למשחק) היו נצרכות באמצע ומסך הסיום האמיתי היה שותק.
   */
  winnersPreview: boolean;
  /** הקריינות פעילה (קיימת בקובץ, דלוקה, ולא הושתקה בתפריט המפעיל). */
  enabled: boolean;
  /**
   * האודיו של הקריין כבר נפתח (NarrationPlayer.isUnlocked): הייתה אינטראקציה
   * של המפעיל, או שהדפדפן מתיר ניגון בלעדיה. עד אז הנגן זורק כל משפט, ולכן
   * משפט של "פעם אחת למשחק" (ברוכים הבאים, מתחילים, חצי הדרך, תודה) *אינו
   * נאמר ואינו נרשם* — הוא ממתין לצעד הראשון שבו האודיו פתוח, כל עוד המסך שלו
   * עדיין מוצג. משפטים של השקופית נצרכים כרגיל: הם אינם חוזרים באיחור.
   */
  audioUnlocked: boolean;
  /** מילון הביטויים הקבועים של הקול (bank_key → url). */
  bank: Record<string, string>;
  /**
   * «המנחה האינטראקטיבי» (`setting.narration.host`, ראו hostRemarks.ts); null = אין,
   * והקריין מתנהג בדיוק כמו קודם. השדות שאחריו נקראים רק כשהוא קיים.
   */
  host?: HostSetting | null;
  /** מי המהיר ביותר שצדק ומי ברצף — רק ברגע חשיפת התשובה הנכונה. */
  hostFacts?: HostRevealFacts | null;
  /** שמות שלושת המובילים, באותו סדר כמו `leaderIds`. */
  leaderNames?: string[];
  /** שמות המחוברים כרגע (במסך ההתחברות) — להערות ההיכרות. */
  connectedNames?: string[];
}

export interface NarrationMemory {
  /** מזהה הביקור הנוכחי בשקופית — מתחלף בכל כניסה מחדש. */
  visit: string;
  /** אירועים שכבר נאמרו בביקור הזה. */
  spoken: ReadonlySet<string>;
  /** אירועים שנאמרים פעם אחת לכל המשחק (פתיחה, לוח ניקוד סופי). */
  global: ReadonlySet<string>;
  /** חתימת המצב המוצג הקודם — כל שינוי בה מבטל את מה שמתנגן. */
  signature: string;
  /** "עשר שניות אחרונות" כבר נאמר בחלון ההצבעה הנוכחי. */
  tenLeft: boolean;
  lastPhase: NarrationPhase | null;
  lastPaused: boolean;
  /** מונה הסיבוב של ניסוחי האווירה (ראו ambience.ts). */
  rotation: AmbienceRotation;
  /** כמה קריאות אווירה כבר נאמרו במסך ההתחברות. */
  lobbyLines: number;
  /**
   * שעון הלובי ברגע הקריאה האחרונה (null = עוד לא הייתה) — הקריאה הבאה רק
   * LOBBY_INTERVAL_MS אחריה, בלי להשלים קריאות שהוחמצו.
   */
  lobbyLineAt: number | null;
  /**
   * נקודת ההתחלה של הסיבוב במצב שעוד לא נבחר בו ניסוח (ראו pickAmbience) —
   * קבועה לכל הריצה, וה-host מגריל אותה.
   */
  seed: number;
  /**
   * שעון הלובי (`lobbyElapsedMs`) ברגע שנאמרו הוראות ההצבעה; null = עוד לא
   * נאמרו. הפטפוט ממתין אחריהן LOBBY_AFTER_WELCOME_MS. «ברוכים הבאים» לבדו קצר
   * ואינו מעכב דבר — בנק בלי הוראות נשמע בדיוק כמו קודם.
   */
  welcomeAt: number | null;
  /**
   * כמה קריאות לובי היו לפני שההוראות נאמרו (null = עוד לא נאמרו) — החזרה על
   * ההוראות נספרת מכאן (ראו LOBBY_HOWTO_EVERY).
   */
  howtoLine: number | null;
  /** הניסוח האחרון של פטפוט הלובי (null = מספר המחוברים, ההוראות, או כלום). */
  lastLobby: string | null;
  /** הניסוח של חלון ההצבעה הקודם — החלון הבא נמנע ממנו. */
  lastVoting: string | null;
  /** השלב החיצוני בצעד הקודם — לזיהוי המעבר מסך פתיחה → משחק. */
  lastStage: NarrationStage | null;
  /** המעבר למשחק זוהה ו"מתחילים!" עדיין לא נאמר (למשל בגלל מדיה חוסמת). */
  startPending: boolean;
  /**
   * הביקור שבו "מתחילים!" נדחה בגלל אודיו נעול (null = לא נדחה כך). הדחייה
   * הזאת תקפה רק למסך שבו המשחק התחיל — ראו narrationStep.
   */
  startLockedVisit: string | null;
  /** מזהה המוביל כפי שהוכרז בפעם הקודמת בלוח המובילים. */
  topId: string | null;
  /** קריאות חלון ההצבעה הנוכחי — מתאפסות עם כל פתיחת הצבעה. */
  ambVoting: boolean;
  ambHurry: boolean;
  /** הזיכרון של המנחה האינטראקטיבי (אילו הערות נאמרו, ומתי האחרונה). */
  host: HostMemory;
}

export interface NarrationDecision {
  /** הקטעים לומר עכשיו (כתובות מלאות, אחרי פענוח מול הבנק). */
  clips: string[];
  /** לעצור מיד את מה שמתנגן (המסך השתנה, או שמתחיל משפט חדש). */
  cancel: boolean;
  /** שמות האירועים שנאמרו — ללוג הדיבוג. */
  events: string[];
  memory: NarrationMemory;
}

/** `seed` — ראו NarrationMemory.seed (0 = הסדר שבקטלוג, כמו בבדיקות). */
export function emptyNarrationMemory(seed = 0): NarrationMemory {
  return {
    visit: '',
    spoken: new Set<string>(),
    global: new Set<string>(),
    signature: '',
    tenLeft: false,
    lastPhase: null,
    lastPaused: false,
    rotation: {},
    lobbyLines: 0,
    lobbyLineAt: null,
    seed,
    welcomeAt: null,
    howtoLine: null,
    lastLobby: null,
    lastVoting: null,
    lastStage: null,
    startPending: false,
    startLockedVisit: null,
    topId: null,
    ambVoting: false,
    ambHurry: false,
    host: emptyHostMemory(),
  };
}

/** סוגי השקופיות שנספרות כ"שאלה" להכרזת מספר (ההימור אינו שאלה). */
const QUESTION_TYPES = new Set(['trivia', 'survey', 'ans_images']);

export function isNarratedQuestionType(type: string): boolean {
  return QUESTION_TYPES.has(type);
}

/**
 * חתימת המצב המוצג — רק ערכים בדידים. שניות הטיימר *לא* נכללות בכוונה: הן
 * משתנות כל 200ms, וכל שינוי בחתימה מבטל את מה שמתנגן.
 */
function signatureOf(s: DisplayedState): string {
  return [
    s.stage,
    s.phase,
    s.slideId,
    s.activeMedia ?? '-',
    s.questionShown ? 'q' : '-',
    s.answersShown,
    s.revealCorrect ? 'c' : '-',
    s.overlay,
    s.winnersRevealed,
    s.championShown ? 'w' : '-',
    s.timer === null ? '-' : s.timer.paused ? 'p' : 'r',
    s.functionDone ? 'f' : '-',
    // הגרלה: תחילת סיבוב, השניות האחרונות שלו והחשיפה (לא סוף ההשהיה שאחריה, כדי
    // ש«מזל טוב» לא ייקטע כשהסיבוב נסגר).
    s.draw ? `${s.draw.revealed}${s.draw.spinning ? 's' : ''}${s.draw.late ? 'l' : ''}` : '-',
    s.duel ? `d${s.duel.round}${s.duel.roundWinner !== null ? 'r' : ''}${s.duel.champion !== null ? 'c' : ''}` : '-',
  ].join('|');
}

/** מזהה הביקור: שקופית + שלב חיצוני. כניסה מחדש מ-"ended" מקבלת ביקור חדש. */
function visitOf(s: DisplayedState, memory: NarrationMemory): string {
  const reentered = memory.lastPhase === 'ended' && s.phase !== 'ended';
  const base = `${s.stage}:${s.slideId}`;
  if (!reentered) {
    // אותו ביקור כל עוד הבסיס לא השתנה — כולל צעדים אחורה בתוך השקופית.
    return memory.visit.startsWith(`${base}#`) ? memory.visit : `${base}#0`;
  }
  const seq = Number(memory.visit.split('#')[1] ?? '0') + 1;
  return `${base}#${seq}`;
}

/**
 * חלק של משפט: מפתח בנק (מחרוזת), כתובת קטע ישירה ({ url }), קבוצת ניסוחים
 * חלופיים ({ variants }) שמתוכה נבחר אחד בסיבוב (ראו ambience.ts), או פתיח
 * שגורר אחריו זנב ({ pre, tail }).
 *
 * `{ pre, tail }` הוא הכול-או-כלום של שורות ה-`_pre` (ENGINE-narration.md 1.1):
 * "ההפרש בין הראשון לשני הוא" + מספר. בלי הפתיח המספר לבדו הוא ג'יבריש, ולכן
 * פתיח חסר בבנק מפיל גם את הזנב — בשונה מהכלל הרגיל, שבו כל חלק מדולג לחוד.
 */
export type NarrationPart =
  | string
  | { url: string | null }
  | { variants: readonly string[]; skip?: readonly string[]; avoid?: string | null }
  | { pre: string; tail: NarrationPart[] };

export interface NarrationEvent {
  key: string;
  parts: NarrationPart[];
  /** אירוע חד-פעמי למשחק כולו (ולא לביקור). */
  global?: boolean;
  /**
   * סימון נוסף של "פעם אחת למשחק", בלי לוותר על מפתח קבוע לביקור. נחוץ
   * כשהניסוח מתחלף אבל האירוע הוא אותו אירוע — קריאת האווירה שלפני מספר
   * השאלה נאמרת פעם אחת בביקור (`key`), ובתוכה "חצי הדרך" הוא חד-פעמי
   * למשחק (`once`). בלי ההפרדה הזאת החלפת הניסוח באמצע הביקור הייתה
   * מחזירה מפתח אחר, ו"ממשיכים הלאה" היה נאמר שוב באמצע השקופית.
   */
  once?: string;
  /**
   * מזהה מצב הסיבוב של הניסוחים (ברירת מחדל: `key`). נדרש כשלכל הופעה יש
   * מפתח משלה — למשל פטפוט הלובי, שבו כל קריאה היא `lobby:n` אחר אבל כולן
   * אותו מצב ולכן מסובבות ביניהן.
   */
  situation?: string;
  /** הערה של המנחה האינטראקטיבי: הזיכרון שלו אחרי שהיא נאמרת. */
  host?: HostMemory;
}

interface ResolvedParts {
  urls: string[];
  rotation: AmbienceRotation;
  /** הניסוח האחרון שנבחר מקבוצת ניסוחים (null = אין כזה). */
  picked: string | null;
}

/**
 * ממיר מפתחות/כתובות/ניסוחים לרשימת כתובות; מה שחסר מדולג בשקט. מזהה מצב
 * הסיבוב הוא מפתח האירוע, ולכן לכל אירוע מונה ניסוחים משלו.
 */
function resolve(
  parts: readonly NarrationPart[],
  bank: Record<string, string>,
  situation: string,
  rotation: AmbienceRotation,
  seed: number,
): ResolvedParts {
  const urls: string[] = [];
  let next = rotation;
  let picked: string | null = null;
  for (const part of parts) {
    if (typeof part === 'string') {
      const url = bank[part];
      if (url !== undefined && url !== '') urls.push(url);
    } else if ('variants' in part) {
      const skip = part.skip !== undefined && part.skip.length > 0 ? new Set(part.skip) : undefined;
      const pick = pickAmbience(situation, part.variants, bank, next, {
        start: seed,
        skip,
        avoid: part.avoid,
      });
      next = pick.rotation;
      if (pick.key !== null) {
        urls.push(bank[pick.key]!);
        picked = pick.key;
      }
    } else if ('pre' in part) {
      const head = bank[part.pre];
      if (head !== undefined && head !== '') {
        const inner = resolve(part.tail, bank, situation, next, seed);
        next = inner.rotation;
        if (inner.picked !== null) picked = inner.picked;
        // כול-או-כלום לשני הכיוונים: פתיח חסר מפיל את הזנב, וזנב ריק (קטע
        // מספר שלא נוצר) מפיל את הפתיח — אחרת נשמע "ההפרש הוא" ושקט.
        if (inner.urls.length > 0) urls.push(head, ...inner.urls);
      }
    } else if (part.url !== null && part.url !== '') {
      urls.push(part.url);
    }
  }
  return { urls, rotation: next, picked };
}

/** הוראות ההצבעה לפי מקורות ההצבעה; null כשאין מקור אמיתי (דמו). */
function howtoKey(mode: DisplayedState['voteMode']): string | null {
  if (mode === 'clickers') return 'flow_howto_clickers';
  if (mode === 'phones') return 'flow_howto_phones';
  if (mode === 'both') return 'flow_howto_both';
  return null;
}

/** האם לפחות אחד מהמפתחות הוקלט בבנק. */
function hasAnyKey(bank: Record<string, string>, keys: readonly string[]): boolean {
  return keys.some((k) => (bank[k] ?? '') !== '');
}

/** «סיבוב ראשון בדו־קרב!» … «סיבוב חמישי…», או «שאלת הדו־קרב!» בקרב של שאלה אחת. */
export function duelRoundKey(d: Pick<NarrationDuelView, 'round' | 'rounds'>): string | null {
  if (d.rounds <= 1) return 'duel_round_single';
  return d.round >= 1 && d.round <= 5 ? `duel_round_${d.round}` : null;
}

/**
 * אחרי חשיפת התשובה בסיבוב של דו־קרב: בשאלה שהכריעה — «[שם] ניצח בדו־קרב! מזל טוב!»
 * (בלי קטע לשם: «יש לנו מנצח בדו־קרב!»), או «תיקו!»; בסיבוב רגיל — «[שם] לוקח את
 * הסיבוב!» (בלי שם: «יש נקודה בדו־קרב!»), או שאף אחד לא צדק. null כשאין מה לומר
 * (אינה שאלת קרב, עוד לא הוכרעה, או שאף מפתח לא הוקלט בבנק — ואז נשארת תגובת האווירה).
 */
function duelResultEvent(s: DisplayedState): NarrationEvent | null {
  const d = s.duel;
  if (!d || d.roundWinner === null) return null;
  const nameClip = (name: string): string | undefined => (name !== '' ? s.host?.names[name] : undefined);
  let parts: NarrationPart[];
  if (d.champion !== null) {
    if (d.champion === '') {
      parts = ['duel_tie'];
    } else {
      const clip = nameClip(d.champion);
      parts = [
        ...(clip ? [{ url: clip }, 'duel_champion_named'] : ['duel_champion']),
        { variants: AMB_DUEL_CONGRATS },
        ...(d.loserRemoved ? ['duel_loser_out'] : []),
      ];
    }
  } else if (d.roundWinner === '') {
    parts = ['duel_round_none'];
  } else {
    const clip = nameClip(d.roundWinner);
    parts = clip ? [{ url: clip }, 'duel_round_to'] : ['duel_round_point'];
  }
  // בנק שעוד לא הוקלט עם משפטי הקרב: שם לבדו בלי משפט נשמע מוזר, ולכן שותקים כאן.
  const anyRecorded = parts.some((p) => typeof p === 'string' && (s.bank[p] ?? '') !== '');
  if (!anyRecorded) return null;
  return { key: d.champion !== null ? 'duel:final' : 'duel:round', parts };
}

/** הכרזת התשובה הנכונה (הטבלה ב-2.1, שורת "התשובה הנכונה נחשפה"). */
function correctParts(s: DisplayedState): NarrationEvent['parts'] {
  if (s.slideType === 'bet') return []; // ההימור מוכרז במסך התוצאות שלו
  if (s.slideType === 'survey') return ['misc_poll_results'];
  if (s.correctClip !== null && s.correctClip !== '') {
    return ['score_correct_is', { url: s.correctClip }];
  }
  const winners = s.answers
    .map((answer, index) => ({ ...answer, position: index + 1 }))
    .filter((answer) => answer.correct);
  if (winners.length === 0) return s.majorityDecides ? ['misc_majority'] : [];
  const hasClip = (winner: { clip: string | null }) => winner.clip !== null && winner.clip !== '';
  // תשובה יחידה בלי קטע (המקרה הרגיל בתשובות-תמונה): `score_correct_number`
  // הוא כבר המשפט השלם — "התשובה הנכונה היא תשובה מספר" — ולכן הוא מחליף את
  // הפתיח ואינו מתווסף אליו. אחרת נאמר "התשובה הנכונה היא" פעמיים.
  if (!s.majorityDecides && winners.length === 1 && !hasClip(winners[0]!)) {
    return ['score_correct_number', ...numberClipKeys(winners[0]!.position, 'f')];
  }
  const head = s.majorityDecides
    ? 'misc_majority'
    : winners.length > 1
      ? 'score_correct_multi'
      : 'score_correct_is';
  const parts: NarrationEvent['parts'] = [head];
  for (const winner of winners) {
    if (hasClip(winner)) {
      parts.push({ url: winner.clip! });
    } else {
      // אין קטע לתשובה — ממשיכים את הפתיח ב"תשובה מספר N" (בלי לחזור עליו).
      parts.push('flow_answer_number', ...numberClipKeys(winner.position, 'f'));
    }
  }
  return parts;
}

/**
 * תגובת האווירה לחשיפת התשובה הנכונה (ENGINE-narration.md 1.2). שותקת
 * כשהמספרים אינם ידועים, בסקר, בשקופית הימור, כש"הרוב קובע" דולק וכששקופית
 * ההצבעה אינה מסמנת תשובה נכונה כלל — בכל אלה אין "צדקו" ו"טעו" במובן הרגיל.
 */
function reactionEvent(s: DisplayedState): NarrationEvent | null {
  if (s.slideType === 'bet' || s.slideType === 'survey' || s.majorityDecides) return null;
  if (s.correctCount === null || s.votedCount === null || s.votedCount <= 0) return null;
  // שקופית הצבעה שלא סומנה בה תשובה נכונה כלל (תשובה-בתמונה שאינה מנוקדת):
  // המשפט העובדתי שותק, ולכן גם התגובה — אין "טעו" בלי תשובה נכונה לפספס.
  const hasCorrect = s.answers.some((a) => a.correct) || (s.correctClip ?? '') !== '';
  if (!hasCorrect) return null;
  // לכל תוצאה מונה סיבוב משלה, אחרת שתי רשימות בנות שני ניסוחים מקדמות מונה
  // אחד ומחצית הניסוחים לעולם אינה נשמעת.
  const reaction = (situation: string, parts: NarrationPart[]): NarrationEvent => ({
    key: 'reaction',
    situation,
    parts,
  });
  if (s.correctCount >= s.votedCount) return reaction('reactionAll', [{ variants: AMB_ALL_CORRECT }]);
  if (s.correctCount === 0) return reaction('reactionNone', [{ variants: AMB_NONE_CORRECT }]);
  const ratio = s.correctCount / s.votedCount;
  if (ratio > 2 / 3) return reaction('reactionMost', [{ variants: AMB_MOST_CORRECT }]);
  if (ratio < 1 / 5) return reaction('reactionFew', ['amb_few_correct']);
  return null;
}

/**
 * הערת המנחה האינטראקטיבי אחרי חשיפת התשובה הנכונה (hostRemarks.ts). רק בשאלה
 * מנוקדת רגילה (לא סקר, לא הימור), ורק כשהתדירות מתירה.
 */
function hostRevealEvent(s: DisplayedState, memory: NarrationMemory): NarrationEvent | null {
  const host = s.host;
  if (!host || s.questionOrdinal <= 0) return null;
  if (s.slideType === 'bet' || s.slideType === 'survey') return null;
  const facts = s.hostFacts ?? { fastest: null, streak: null };
  const pick =
    revealRemark(host, s.bank, memory.host, facts, s.questionOrdinal, memory.seed) ??
    (hostGateOpen(host, memory.host, s.questionOrdinal)
      ? generalRemark(host, memory.host, 'general', s.questionOrdinal)
      : null);
  if (pick === null) return null;
  return { key: 'host', situation: 'host', parts: pick.urls.map((url) => ({ url })), host: pick.memory };
}

/**
 * האם "יאללה, מתחילים!" עדיין ממתין: או שהמעבר ממסך הפתיחה למשחק קורה בצעד
 * הזה, או שהוא זוהה קודם והקריאה טרם נאמרה (למשל בגלל מדיה חוסמת).
 */
function startPendingOf(s: DisplayedState, memory: NarrationMemory): boolean {
  const transition = memory.lastStage === 'opening' && s.stage === 'playing';
  return (memory.startPending || transition) && !memory.global.has('ambStart');
}

/** קריאת האווירה שלפני מספר השאלה — חלק מאותו משפט (ENGINE-narration.md 1.2). */
function questionAmbience(s: DisplayedState, memory: NarrationMemory): NarrationEvent | null {
  if (s.slideType === 'bet' || s.questionOrdinal <= 1) return null;
  // **מפתח אחד לכל הביקור** (`questionAmbience`): הניסוח נבחר פעם אחת, בצעד
  // שבו השאלה מוצגת, ושאר צעדי השקופית (חשיפת תשובות) רואים מפתח שכבר נאמר.
  // כשהמפתח היה הניסוח עצמו, "חצי הדרך" (חד-פעמי למשחק) נרשם ב-global,
  // הצעד הבא באותה שקופית כבר לא ראה אותו, והקריין זרק "ממשיכים הלאה"
  // באמצע השקופית — אחרי שהשאלה כבר הוקראה.
  const key = 'questionAmbience';
  if (s.questionTotal > 1 && s.questionOrdinal >= s.questionTotal) {
    return { key, situation: 'ambLast', parts: ['amb_last_question'] };
  }
  // "עברנו את חצי הדרך" — פעם אחת למשחק, בשאלה הראשונה שחוצה את החצי, ורק
  // כשיש בכלל אמצע לחצות (שש שאלות ומעלה).
  if (
    !memory.global.has('ambHalf') &&
    s.questionTotal >= 6 &&
    s.questionOrdinal * 2 > s.questionTotal
  ) {
    return { key, situation: 'ambHalf', parts: ['amb_half'], once: 'ambHalf' };
  }
  return { key, situation: 'ambNext', parts: [{ variants: AMB_NEXT }] };
}

/** דירוג הקבוצות (ENGINE-narration.md 1.2, שורת "מסך הקבוצות"). */
function groupParts(s: DisplayedState): NarrationPart[] | null {
  const top = s.groups[0];
  if (top === undefined) return null;
  const second = s.groups[1];
  // הניקוד הקבוצתי הוא *ממוצע* ולכן שבור. מה שנאמר בקול הוא ההפרש המעוגל,
  // כמו המספרים שעל המסך — ואפס אינו הפרש.
  const gap = second === undefined ? 0 : Math.round(top.points - second.points);
  // סדר העדיפויות (שלוש האפשרויות בטבלה ב-ENGINE-narration.md 1.2 אינן
  // מדורגות): תיקו על המסך → שם הקבוצה המובילה → ההפרש → הביטוי הכללי.
  // "צמודות" הוא תיקו במספרים המוצגים בדיוק כמו `amb_tie_top` בלוח המובילים,
  // ולא סף יחסי — אחרת קטע שם הקבוצה, שנוצר ומשולם לכל משחק בנפרד, כמעט
  // לעולם לא היה מתנגן.
  if (second !== undefined && gap === 0) return ['amb_group_close'];
  const nameClip = s.groupClips[top.name];
  if (nameClip !== undefined && nameClip !== '') {
    return [{ pre: 'amb_group_lead_pre', tail: [{ url: nameClip }] }];
  }
  // אין קטע לשם הקבוצה: אומרים את ההפרש. כשגם אותו אין (קבוצה יחידה) נאמר
  // הביטוי הכללי השלם — `amb_group_lead_pre` לבדו הוא "הקבוצה המובילה כרגע"
  // ומשפט קטוע.
  if (gap > 0) return [{ pre: 'amb_group_gap_pre', tail: pointsClipKeys(gap) }];
  return ['amb_group_close'];
}

/**
 * אירוע טבלת הקבוצות: השורה על הקבוצה המובילה, ואחריה הערת המנחה האינטראקטיבי על
 * הקבוצה הזאת כשיש (hostRemarks.ts › groupRemark). בתיקו בראש הטבלה אין הערה.
 */
function groupsEvent(s: DisplayedState, memory: NarrationMemory): NarrationEvent | null {
  const parts = groupParts(s);
  if (parts === null) return null;
  const top = s.groups[0];
  const second = s.groups[1];
  const tied = top !== undefined && second !== undefined && Math.round(top.points - second.points) === 0;
  const pick = s.host && top !== undefined && !tied ? groupRemark(s.host, memory.host, top.name) : null;
  if (pick === null) return { key: 'groups', parts };
  return { key: 'groups', parts: [...parts, ...pick.urls.map((url) => ({ url }))], host: pick.memory };
}

/** כל האירועים שמתאימים למצב הנוכחי, לפי סדר ההשמעה. */
function candidates(s: DisplayedState, memory: NarrationMemory): NarrationEvent[] {
  const events: NarrationEvent[] = [];

  if (s.stage === 'opening') {
    // מעל שכבה (תפריט המפעיל, הגדרות, מרשם) — שקט, וגם "ברוכים הבאים" ממתין
    // ללובי עצמו. כשהאודיו נפתח בקליק על ⚙ הוא נאמר כשההגדרות נסגרות, ולא
    // מתחיל מתחת להן ונחתך. (מדיה חוסמת אינה תנאי כאן: `activeMedia` בלובי היא
    // מדיית הפתיחה של השקופית הראשונה, שעוד לא על המסך.)
    if (s.overlay !== 'none') return events;
    events.push({ key: 'welcome', parts: ['flow_welcome'], global: true });
    // הוראות ההצבעה — פעם אחת למשחק, מיד אחרי "ברוכים הבאים" ובאותו צעד.
    const howto = howtoKey(s.voteMode);
    if (howto !== null) events.push({ key: 'howto', parts: [howto], global: true });
    // פטפוט הלובי: 45 שניות אחרי הקריאה הקודמת (או מפתיחת הלובי), ובכל פעם
    // שלישית מספר המחוברים במקום ניסוח כללי; כל רביעית מאז ההוראות חוזרת עליהן
    // למי שהגיע מאוחר. נפסק ברגע שהמשחק מתחיל (השלב כבר אינו 'opening'). שעון
    // שהתאפס (ריצה חדשה) מתחיל את הספירה מאפס. גם כאן `activeMedia` אינה תנאי:
    // מדיית הפתיחה של השקופית הראשונה אינה על המסך בלובי, ובלי זה משחק כזה
    // היה שותק בלובי כולו אחרי «ברוכים הבאים».
    const nth = memory.lobbyLines + 1;
    const last =
      memory.lobbyLineAt !== null && memory.lobbyLineAt <= s.lobbyElapsedMs ? memory.lobbyLineAt : 0;
    if (s.lobbyElapsedMs - last >= LOBBY_INTERVAL_MS - LOBBY_SAMPLE_TOLERANCE_MS) {
      const counted = nth % LOBBY_COUNT_EVERY === 0 && s.connectedCount > 0;
      const sinceHowto = memory.howtoLine === null ? 0 : nth - memory.howtoLine;
      const repeatHowto =
        !counted &&
        sinceHowto > 0 &&
        sinceHowto % LOBBY_HOWTO_EVERY === 0 &&
        howto !== null &&
        (s.bank[howto] ?? '') !== '';
      const clickers = s.voteMode === 'clickers' || s.voteMode === 'both';
      const skip = [
        ...(clickers ? [] : ['amb_lobby_4']),
        ...(memory.lobbyLines < LOBBY_NEARLY_AFTER ? ['amb_lobby_nearly'] : []),
      ];
      // הערת היכרות למשתתף שכבר התחבר (המנחה האינטראקטיבי) — במקום פטפוט רגיל,
      // לא במקום מספר המחוברים או ההוראות.
      const intro =
        !counted && !repeatHowto && s.host ? introRemark(s.host, memory.host, s.connectedNames ?? []) : null;
      if (intro !== null) {
        events.push({
          key: `lobby:${memory.lobbyLines}`,
          situation: 'lobbyHost',
          parts: intro.urls.map((url) => ({ url })),
          host: intro.memory,
        });
        return events;
      }
      events.push({
        key: `lobby:${memory.lobbyLines}`,
        situation: 'lobby',
        parts: counted
          ? [{ pre: 'amb_connected_pre', tail: participantsClipKeys(s.connectedCount) }]
          : repeatHowto
            ? [howto]
            : [{ variants: AMB_LOBBY, skip }],
      });
    }
    return events;
  }

  // דירוג הקבוצות מעל מסכי הסיום (מקש 4): אומרים את הקבוצה המובילה, כמו באמצע
  // המשחק, וההכרזות של המסך שמתחתיו ממתינות עד שהוא נסגר — אחרת "והמנצחים
  // הם…" היה נאמר מעל טבלת הקבוצות.
  if ((s.stage === 'winners' || s.stage === 'scoreboard') && s.overlay === 'groups') {
    const event = groupsEvent(s, memory);
    if (event !== null) events.push(event);
    return events;
  }

  if (s.stage === 'winners') {
    events.push({ key: 'winnersIntro', parts: ['amb_winners_intro'] });
    events.push({ key: 'winners', parts: ['lb_winners'] });
    // הפודיום נחשף מהמקום האחרון לראשון: בחשיפה מספר r מופיע המקום
    // total − r + 1 (ראו WinnersScreen). מקומות 4–5 שותקים.
    const total = s.winners.length;
    for (let shown = 1; shown <= s.winnersRevealed && shown <= total; shown += 1) {
      const rank = total - shown + 1;
      if (rank > 3) continue;
      const points = s.winners[rank - 1];
      if (points === undefined) continue;
      if (rank !== 1) {
        events.push({ key: `winner:${rank}`, parts: [`lb_place_${rank}`, ...pointsClipKeys(points)] });
        continue;
      }
      // המקום הראשון: המסך מתופף משלו ומעלה את השם רק בסוף התיפוף. הקריין שותק עד
      // שהשם על המסך, ולכן גם `amb_drumroll` («רולאדת תופים») כבר לא נאמר: מעל
      // התופים של המסך הוא היה כפול, והמקום והניקוד הקדימו את השם.
      if (!s.championShown) continue;
      events.push({
        key: 'winner:1',
        parts: ['lb_winner', 'lb_place_1', ...pointsClipKeys(points), { variants: AMB_CONGRATS }],
      });
    }
    return events;
  }

  if (s.stage === 'scoreboard') {
    events.push({ key: 'scoreboard', parts: ['lb_title', 'flow_thanks'], global: true });
    return events;
  }

  // ---- stage === 'playing' ----

  // מדיה חוסמת על המסך, או שכבה שאינה מוקראת — שקט מוחלט.
  if (s.activeMedia !== null || s.overlay === 'other') return events;

  // "יאללה, מתחילים!" — פעם אחת למשחק, ביציאה ממסך הפתיחה. הדגל נשמר בזיכרון
  // כדי שגם מדיה חוסמת בשקופית הראשונה רק תדחה אותו ולא תבטל אותו.
  if (startPendingOf(s, memory)) {
    // אחרי «מוכנים?» בלובי — לא שוב «מוכנים?» (ראו AMB_READY_LOBBY).
    const avoid =
      memory.lastLobby !== null && AMB_READY_LOBBY.has(memory.lastLobby) ? AMB_READY_START : null;
    events.push({ key: 'ambStart', parts: [{ variants: AMB_START, avoid }], global: true });
  }

  if (s.overlay === 'betResults') {
    const parts: NarrationPart[] = ['bet_results'];
    const bet = s.bet;
    if (bet !== null) {
      // "ההימור הגדול של הסבב" + הסכום — אותו מספר שמסך התוצאות מציג תחת
      // "ההימור הגדול" (הזכייה הגדולה ביותר). השם שעל המסך אינו נאמר: שמות
      // משתתפים אינם בבנק. בלי זוכה אין מה להכריז.
      if (Math.round(bet.biggestWin) > 0) {
        parts.push({ pre: 'bet_biggest', tail: pointsClipKeys(bet.biggestWin) });
      }
      const threshold = bet.leaderScore / 2;
      if (!bet.anyStake) parts.push('amb_bet_none');
      else if (bet.leaderScore > 0 && bet.biggestWin >= threshold) parts.push('amb_bet_big_win');
      else if (bet.leaderScore > 0 && bet.biggestLoss >= threshold) parts.push('amb_bet_big_loss');
    }
    events.push({ key: 'betResults', parts });
    return events;
  }

  if (s.overlay === 'leaders') {
    const parts: NarrationPart[] = ['lb_title'];
    s.leaders.slice(0, 3).forEach((points, index) => {
      parts.push(`lb_place_${index + 1}`, ...pointsClipKeys(points));
    });
    const topId = s.leaderIds[0];
    // "ניקוד יורד" נותן ניקוד שבור — אומרים את ההפרש המעוגל, ואפס אינו הפרש.
    const gap = Math.round((s.leaders[0] ?? 0) - (s.leaders[1] ?? 0));
    let hostMemory: HostMemory | undefined;
    const leadChanged = topId !== undefined && memory.topId !== null && memory.topId !== topId;
    // הובלה חדשה עם המנחה האינטראקטיבי: «[שם], במקום הראשון!» במקום «יש מוביל חדש».
    const leadPick =
      leadChanged && s.host && (s.leaderNames?.[0] ?? '') !== ''
        ? remarkAbout(s.host, s.bank, memory.host, s.leaderNames![0]!, 'lead', s.questionOrdinal, memory.seed)
        : null;
    if (leadPick !== null) {
      parts.push(...leadPick.urls.map((url) => ({ url })));
      hostMemory = leadPick.memory;
    } else if (leadChanged) {
      parts.push('amb_lead_change');
    } else if (s.leaders.length >= 2 && gap === 0) {
      parts.push('amb_tie_top');
    } else if (s.leaders.length >= 2 && gap > 0 && gap * CLOSE_RACE_RATIO <= (s.leaders[0] ?? 0)) {
      parts.push({ variants: AMB_CLOSE_RACE });
    } else if (s.leaders.length >= 2 && gap > 0) {
      parts.push({ pre: 'amb_lead_gap_pre', tail: pointsClipKeys(gap) });
    }
    events.push({ key: 'leaders', parts, ...(hostMemory ? { host: hostMemory } : {}) });
    return events;
  }

  if (s.overlay === 'groups') {
    const event = groupsEvent(s, memory);
    if (event !== null) events.push(event);
    return events;
  }

  if (s.overlay === 'raffle') {
    events.push({ key: 'raffle', parts: [{ variants: AMB_RAFFLE }] });
    return events;
  }

  if (s.overlay === 'board') {
    const key =
      s.boardMove === 'climb'
        ? 'amb_board_climb'
        : s.boardMove === 'fall'
          ? 'amb_board_fall'
          : 'amb_board_move';
    events.push({ key: 'board', parts: [key] });
    return events;
  }

  // שקופית פונקציה
  if (s.functionAction !== null) {
    if (s.functionAction === 'score') {
      events.push({ key: 'fn:reset', parts: ['score_reset'] });
    } else if (s.functionAction === 'draw' && s.draw) {
      const d = s.draw;
      // לפני הזוכה הראשון: הטקסט שנכתב להגרלה (קטע השקופית), ובלעדיו «הגרלה!».
      if (d.revealed === 0 && !d.spinning) {
        // דו־קרב: «דו־קרב! שני משתתפים יתמודדו ראש בראש» (בנק ישן בלעדיו: «הגרלה!»).
        const intro = d.duel === true && hasAnyKey(s.bank, AMB_DUEL_INTRO) ? AMB_DUEL_INTRO : AMB_RAFFLE;
        events.push({
          key: 'fn:draw:intro',
          parts: [s.questionClip ? { url: s.questionClip } : { variants: intro }],
        });
      }
      if (d.spinning && d.late) events.push({ key: `fn:draw:late:${d.revealed + 1}`, parts: ['amb_draw_lands'] });
      if (d.justRevealed && d.revealed > 0) {
        const name = d.winnerName !== null ? s.host?.names[d.winnerName] : undefined;
        const parts: NarrationPart[] = [
          ...(name ? [{ url: name }] : []),
          ...(d.noCongrats ? [] : [{ variants: AMB_DRAW_CONGRATS }]),
          // דו־קרב: אחרי המתמודד השני — «הקרב מתחיל!».
          ...(d.duel === true && d.revealed === 2 ? ['duel_ready'] : []),
        ];
        if (parts.length > 0) events.push({ key: `fn:draw:won:${d.revealed}`, parts });
      }
    } else if (s.functionAction === 'players') {
      events.push({ key: 'fn:survival', parts: ['amb_surv_tension', 'surv_round'] });
      if (s.functionDone && s.remaining !== null && s.remaining > 0) {
        events.push({
          key: 'fn:remaining',
          parts: ['surv_remaining', ...participantsClipKeys(s.remaining), 'amb_surv_relief'],
        });
      }
    }
    return events;
  }

  // שקופית טקסט: הקריין מקריא את הטקסט שלה (כשנוצר לו קטע).
  if (s.slideType === 'subject') {
    if (s.questionClip) events.push({ key: 'text', parts: [{ url: s.questionClip }] });
    return events;
  }

  if (!s.votable) return events;

  // השאלה מוצגת
  if (s.questionShown) {
    const ambience = questionAmbience(s, memory);
    if (ambience !== null) events.push(ambience);
    const parts: NarrationPart[] = [];
    const duelRound = s.duel ? duelRoundKey(s.duel) : null;
    if (s.slideType === 'bet') {
      parts.push('bet_round');
    } else if (duelRound !== null && s.bank[duelRound]) {
      // סיבוב בדו־קרב: «סיבוב שני בדו־קרב!» במקום «שאלה מספר N».
      parts.push(duelRound);
    } else if (s.announceQuestionNumber && s.questionOrdinal > 0) {
      parts.push('flow_question_number', ...numberClipKeys(s.questionOrdinal, 'f'));
    }
    // שאלת סקר: אומרים שאין תשובה נכונה לפני הנוסח, כדי שאיש לא יחפש אותה.
    if (s.slideType === 'survey') parts.push('misc_poll_intro');
    parts.push({ url: s.questionClip });
    events.push({ key: 'question', parts });
  }

  // חשיפת תשובה — נאמרת האחרונה שנחשפה (חשיפה מלאה בבת אחת אינה מקריאה הכול)
  if (s.answersShown > 0) {
    const k = Math.min(s.answersShown, s.answers.length);
    const answer = s.answers[k - 1];
    if (answer !== undefined) {
      events.push({
        key: `answer:${k}`,
        parts: ['flow_answer_number', ...numberClipKeys(k, 'f'), { url: answer.clip }],
      });
    }
  }

  if (s.phase === 'voting') {
    events.push({ key: 'voteOpen', parts: ['flow_vote_open'] });
    if (s.slideType === 'bet') events.push({ key: 'ambBetBrave', parts: ['amb_bet_brave'] });
  }

  if (s.phase === 'results' && memory.lastPhase === 'voting') {
    events.push({
      key: 'voteClosed',
      parts: [s.slideType === 'bet' ? 'bet_closed' : 'timer_times_up'],
    });
  }

  if (s.phase === 'results' && s.revealCorrect) {
    const parts = correctParts(s);
    if (parts.length > 0) events.push({ key: 'correct', parts });
    // סיבוב בדו־קרב: מי לקח אותו או מי ניצח — במקום תגובת האווירה ובמקום הערת המנחה.
    const duel = duelResultEvent(s);
    // המנחה האינטראקטיבי: רצף או המהיר ביותר, ובלעדיהם הערה כללית — במקום תגובת
    // האווירה הרגילה, כדי שאחרי התשובה הנכונה יישמע משפט אחד ולא שניים.
    const host = duel === null ? hostRevealEvent(s, memory) : null;
    if (duel !== null) {
      events.push(duel);
    } else if (host !== null) {
      events.push(host);
    } else {
      const reaction = reactionEvent(s);
      if (reaction !== null) events.push(reaction);
    }
  }

  return events;
}

/**
 * הצעד הבא של הקריין. מחזיר רשימת קטעים (ריקה = אין מה לומר), דגל ביטול,
 * והזיכרון המעודכן — שיש להעביר לקריאה הבאה.
 */
export function narrationStep(s: DisplayedState, memory: NarrationMemory): NarrationDecision {
  const signature = signatureOf(s);
  const changed = signature !== memory.signature;
  const paused = s.timer?.paused === true;

  // תצוגה מקדימה של המנצחים (W) — הצצה, לא סוף המשחק. שותקים לגמרי **ובלי
  // לגעת בזיכרון**: כך הסיום האמיתי עדיין יאמר את `flow_thanks` (חד-פעמי
  // למשחק), והחזרה למשחק אינה נחשבת ביקור חדש ואינה מקריאה את השקופית שוב.
  if (s.winnersPreview) {
    return { clips: [], cancel: changed, events: [], memory: { ...memory, signature } };
  }

  // ביקור חדש = זיכרון נקי (אבל ה"פעם אחת למשחק" נשמר).
  const visit = visitOf(s, memory);
  const freshVisit = visit !== memory.visit;
  const spoken = freshVisit ? new Set<string>() : new Set(memory.spoken);
  const global = new Set(memory.global);

  // חלון הצבעה חדש מאפס את קריאות החלון ("עשר שניות", "תחשבו טוב", "מהר!").
  const reopened = s.phase === 'voting' && memory.lastPhase !== 'voting';
  const newWindow = freshVisit || reopened;
  const tenLeft = newWindow ? false : memory.tenLeft;

  const next: NarrationMemory = {
    visit,
    spoken,
    global,
    signature,
    tenLeft,
    lastPhase: s.phase,
    lastPaused: paused,
    rotation: memory.rotation,
    lobbyLines: memory.lobbyLines,
    lobbyLineAt: memory.lobbyLineAt,
    seed: memory.seed,
    welcomeAt: memory.welcomeAt,
    howtoLine: memory.howtoLine,
    lastLobby: memory.lastLobby,
    lastVoting: memory.lastVoting,
    lastStage: s.stage,
    // המעבר ממסך הפתיחה למשחק — נזכר עד ש"מתחילים!" באמת נאמר (פעם אחת למשחק).
    startPending: startPendingOf(s, memory),
    startLockedVisit: memory.startLockedVisit,
    topId: memory.topId,
    ambVoting: newWindow ? false : memory.ambVoting,
    ambHurry: newWindow ? false : memory.ambHurry,
    host: memory.host ?? emptyHostMemory(),
  };

  // קריינות כבויה/מושתקת — שקט מוחלט, בלי לזכור דבר.
  if (!s.enabled) {
    return { clips: [], cancel: changed, events: [], memory: next };
  }

  // "מתחילים!" שנדחה בגלל אודיו נעול שייך למסך שבו המשחק התחיל. כשהמסך הזה
  // כבר מאחורינו — שקופית אחרת, או שכבה מוקראת (מובילים, הימור...) שנפתחה
  // מעליו — הוא יורד בשקט ונרשם כנאמר, ולא קופץ באמצע שאלה 5 ברגע שמישהו נגע
  // במסך. שכבה שאינה מוקראת (תפריט המפעיל) רק משהה אותו: מתחתיה עדיין אותו מסך.
  // דחייה בגלל מדיה חוסמת אינה עוברת כאן — היא נשארת עד שהקריאה נאמרת.
  if (
    next.startPending &&
    memory.startLockedVisit !== null &&
    (visit !== memory.startLockedVisit || (s.overlay !== 'none' && s.overlay !== 'other'))
  ) {
    global.add('ambStart');
    next.startPending = false;
    next.startLockedVisit = null;
  }

  const clips: string[] = [];
  const events: string[] = [];

  // עצירה/המשך של הטיימר — אירוע מעבר, לא "פעם אחת בביקור".
  // «עוצרים לרגע» היא עצירה של המנחה. חלון שקופץ (מובילים, הגרלה, לוח) מקפיא
  // את הטיימר בדרך אגב, ואם נכריז על כך — ההכרזה גם תדרוס את קריאת האווירה של
  // אותו חלון, שלא תחזור. הזיכרון מתעדכן בכל מקרה, כך שאין «ממשיכים» יתום.
  if (s.stage === 'playing' && s.phase === 'voting' && s.overlay === 'none' && paused !== memory.lastPaused) {
    const key = paused ? 'timer_paused' : 'timer_resumed';
    const url = s.bank[key];
    if (url !== undefined && url !== '') clips.push(url);
    events.push(paused ? 'paused' : 'resumed');
  } else {
    for (const event of candidates(s, memory)) {
      const seen = event.global === true ? global : spoken;
      if (seen.has(event.key)) continue;
      // הפטפוט ממתין שההוראות יסתיימו (ראו LOBBY_AFTER_WELCOME_MS), גם כשהן
      // נאמרו בצעד הזה עצמו (`next.welcomeAt`): אחרת משפט נוסף היה נדבק אליהן
      // בלי הפסקה. הקריאה אינה נצרכת — היא נאמרת בדגימה מאוחרת יותר.
      if (event.key.startsWith('lobby:') && next.welcomeAt !== null) {
        const since = s.lobbyElapsedMs - next.welcomeAt;
        if (since >= 0 && since < LOBBY_AFTER_WELCOME_MS - LOBBY_SAMPLE_TOLERANCE_MS) continue;
      }
      // אודיו נעול: אירוע חד-פעמי למשחק נדחה בלי להירשם (ראו audioUnlocked).
      if (event.global === true && !s.audioUnlocked) {
        if (event.key === 'ambStart') next.startLockedVisit = visit;
        continue;
      }
      seen.add(event.key);
      if (event.once !== undefined) {
        // "חצי הדרך" על אודיו נעול: המקום של קריאת האווירה בשקופית הזאת עובר
        // בשקט, והסימון החד-פעמי נשאר פתוח לשאלה הבאה.
        if (!s.audioUnlocked) continue;
        global.add(event.once);
      }
      // תשובות קודמות שדולגו (חשיפה מלאה בבת אחת) נחשבות כאילו נאמרו, כדי
      // שצעד אחורה וקדימה לא יקריא אותן עכשיו.
      if (event.key.startsWith('answer:')) {
        const k = Number(event.key.slice('answer:'.length));
        for (let i = 1; i < k; i += 1) spoken.add(`answer:${i}`);
      }
      // פטפוט הלובי מתקדם בכל פעם שהגיע תורו — גם כשאין לו קטע בבנק, אחרת
      // אותה קריאה הייתה נתקעת ולא הייתה מגיעה אף פעם לקריאה הבאה.
      if (event.key.startsWith('lobby:')) {
        next.lobbyLines = memory.lobbyLines + 1;
        next.lobbyLineAt = s.lobbyElapsedMs;
      }
      if (event.key === 'ambStart') {
        next.startPending = false;
        next.startLockedVisit = null;
      }
      if (event.key === 'leaders') next.topId = s.leaderIds[0] ?? next.topId;
      const resolved = resolve(
        event.parts,
        s.bank,
        event.situation ?? event.key,
        next.rotation,
        next.seed,
      );
      next.rotation = resolved.rotation;
      if (event.key.startsWith('lobby:')) next.lastLobby = resolved.picked;
      if (resolved.urls.length === 0) continue; // אין ולו קטע אחד — מדלגים בשקט
      if (event.host !== undefined) next.host = event.host;
      if (event.key === 'howto') {
        next.welcomeAt = s.lobbyElapsedMs;
        next.howtoLine = next.lobbyLines;
      }
      clips.push(...resolved.urls);
      events.push(event.key);
    }

    /** קריאות שתלויות בשעון ההצבעה — רק כשההצבעה באמת פתוחה ורצה על המסך. */
    const timerRunning =
      s.stage === 'playing' &&
      s.phase === 'voting' &&
      s.overlay === 'none' &&
      s.activeMedia === null &&
      s.timer !== null &&
      !s.timer.paused;

    // "עשר שניות אחרונות" — רק כשהזמן הכולל ≥ 20, פעם אחת לכל חלון הצבעה.
    let saidTenLeft = false;
    if (
      clips.length === 0 &&
      timerRunning &&
      !tenLeft &&
      s.timer!.total >= 20 &&
      s.timer!.remaining <= 10
    ) {
      next.tenLeft = true;
      saidTenLeft = true;
      const url = s.bank['timer_ten_left'];
      if (url !== undefined && url !== '') {
        clips.push(url);
        events.push('tenLeft');
      }
    }

    // "מהר!" — בשניות האחרונות. כששתי הקריאות נופלות על אותו צעד, "עשר שניות
    // אחרונות" מנצח ו-amb_hurry נופל (ENGINE-narration.md 1.2).
    if (timerRunning && !next.ambHurry && s.timer!.remaining <= HURRY_SECONDS) {
      if (saidTenLeft) {
        next.ambHurry = true;
      } else if (clips.length === 0) {
        next.ambHurry = true;
        next.ambVoting = true; // החלון נגמר — "תחשבו טוב" כבר לא רלוונטי
        const url = s.bank['amb_hurry'];
        if (url !== undefined && url !== '') {
          clips.push(url);
          events.push('ambHurry');
        }
      }
    }

    // "תחשבו טוב" — פעם אחת בחלון, אחרי שחלף חצי מזמן ההצבעה.
    if (
      clips.length === 0 &&
      timerRunning &&
      !next.ambVoting &&
      s.timer!.total > 0 &&
      s.timer!.remaining <= s.timer!.total / 2 &&
      s.timer!.remaining > HURRY_SECONDS
    ) {
      next.ambVoting = true;
      // מונה לטריוויה ומונה לסקר (בלי «מי שבטוח, שילחץ»), והניסוח של החלון
      // הקודם נמנע — כך סקר אחרי טריוויה אינו חוזר על הניסוח שלה. ראו AMB_VOTING.
      const poll = s.slideType === 'survey';
      const pick = pickAmbience(poll ? 'ambVotingPoll' : 'ambVoting', AMB_VOTING, s.bank, next.rotation, {
        start: next.seed,
        skip: poll ? new Set(['amb_voting_3']) : undefined,
        avoid: next.lastVoting,
      });
      next.rotation = pick.rotation;
      if (pick.key !== null) {
        next.lastVoting = pick.key;
        clips.push(s.bank[pick.key]!);
        events.push('ambVoting');
      }
    }
  }

  return { clips, cancel: changed || clips.length > 0, events, memory: next };
}
