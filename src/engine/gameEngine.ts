/**
 * GameEngine — מכונת המצבים של המשחק (SPEC סעיפים 1, 5, 7).
 *
 * מחלקה טהורה: בלי React, בלי DOM, בלי טיימרים. זמן מוזרק מבחוץ דרך השדה
 * `at` שעל האירועים (ל-scoringReduction) ודרך VOTING_TIMEOUT (סגירת חלון
 * ההצבעה). ה-host אחראי להריץ את הטיימרים ולבצע side effects של שקופיות
 * פקודה (subjectCommand) — המנוע רק חושף אותם ב-state.
 *
 * מחזור חיים של שקופית — כל שלב מתקדם ב-ADVANCE מפורש של המפעיל/המנחה
 * (המפרט 5.1 בהתאמה לזרימת שלבים ידנית):
 *   ENTER → ADVANCE מנגן openMedia (אם יש) → ADVANCE פותח הצבעה (בשקופית
 *   הצבעה; ה-host קובע מתי אחרי חשיפת התשובות) → VOTING_TIMEOUT/ADVANCE
 *   סוגר → תוצאות → ADVANCE מנגן endMedia (אם יש) → ADVANCE לשקופית הבאה.
 *
 * כלל ADVANCE: כשמדיה חוסמת מתנגנת — ADVANCE מדלג עליה בלבד. שום דבר לא
 * מתנגן/נפתח אוטומטית בכניסה לשקופית — הצגת מדיה ופתיחת הצבעה הן שלבים.
 */

import { betConfigOf, betSlideFor, resolveBets, stakesFor } from './bet.ts';
import { classifySubjectSlide, extractDynamicImageUrl } from './classify.ts';
import { applyMajority, majorityAnswerIds, usesMajority } from './majority.ts';
import { isVotableSlide, type GameFile, type Slide } from './schema.ts';
import { adjustPlayerScore } from './scoreAdjust.ts';
import { descendingScoreAt, descendingScoreOf, scoredLikeTrivia } from './scoring.ts';
import type {
  EngineOptions,
  GameEvent,
  GamePhase,
  GameSnapshot,
  GameState,
  SubjectCommand,
  VoteSnapshot,
} from './types.ts';

interface VotingBookkeeping {
  /** הזמן (ms, מוזרק) שבו נפתח חלון ההצבעה — null אם לא סופק. */
  openedAt: number | null;
  /** voterId → הזמן שבו הצבעתו נראתה לראשונה (ל-scoringReduction). */
  firstSeenAt: Record<string, number>;
  /**
   * voterId → הזמן האפקטיבי (ms מפתיחת ההצבעה, בלי עצירות) שבו הצבעתו נראתה
   * לראשונה — לניקוד היורד. מגיע מה-host ב-`elapsedMs`; בלעדיו נגזר מ-`at`.
   */
  firstSeenElapsed: Record<string, number>;
  /** allowChangeVote=false: ההצבעה הראשונה של כל מצביע ננעלת. */
  lockedVotes: Record<string, number>;
  /** מפת המצביעים האחרונה שהתקבלה (voterId → answerId). */
  latestVoters: Record<string, number> | null;
  /** ה-firstVoter האחרון שדווח (ל-firstClicker). */
  latestFirstVoter: string | null;
  /** seq אחרון שעובד — snapshots ישנים/כפולים נזרקים. */
  lastSeq: number;
}

function freshBookkeeping(): VotingBookkeeping {
  return {
    openedAt: null,
    firstSeenAt: {},
    firstSeenElapsed: {},
    lockedVotes: {},
    latestVoters: null,
    latestFirstVoter: null,
    lastSeq: Number.NEGATIVE_INFINITY,
  };
}

/**
 * מוני הצבעות (answerId → כמות) ממפת מצביעים (voterId → answerId).
 * המקור היחיד לחישוב הזה — משמש גם את המנוע, את צוברי ההצבעות (סוקט/דמו)
 * ואת סינון הרישיון ב-host, כדי שלא יהיו ארבע גרסאות שסוטות זו מזו.
 */
export function countsOfVotes(votes: Record<string, number>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const answerId of Object.values(votes)) {
    counts[String(answerId)] = (counts[String(answerId)] ?? 0) + 1;
  }
  return counts;
}

/** מה שנמחק למשתתף בהסרה (removeVoters), לפי שקופית. */
interface ParkedVoter {
  score: number | undefined;
  answerTime: GameState['answerTimes'][string] | undefined;
  votes: Record<number, number>;
  awarded: Record<number, number>;
  time: Record<number, number>;
  betDelta: Record<number, number>;
  betStakes: Record<number, number>;
  betOutcomes: Record<number, GameState['betOutcomes'][number][string]>;
}

export class GameEngine {
  private game: GameFile;
  private readonly surveyParticipationScoring: boolean;
  private roomId: string | null;

  private state: GameState;
  private readonly listeners = new Set<() => void>();

  private voting: VotingBookkeeping = freshBookkeeping();
  /** ניקוד שהוענק פר שקופית — מאפשר חישוב מחדש כשחוזרים לשקופית. */
  private awardedBySlide: Record<number, Record<string, number>> = {};
  /** זמן תגובה (ms) פר שקופית — voterId → latency; מאפשר חישוב מחדש הפיך. */
  private timeBySlide: Record<number, Record<string, number>> = {};
  /** שינויי הניקוד מהימורים שהוכרעו בשקופית — voterId → delta; מקוזז בחזרה עליה. */
  private betDeltaBySlide: Record<number, Record<string, number>> = {};
  /**
   * משתתפים שהוסרו (removeVoters), עם מה שנמחק להם — כדי ש-restoreVoters
   * יחזיר אותם בדיוק כמו שהיו. רק הניקוד נשמר בגיבוי (getRemovedScores).
   */
  private parked: Record<string, ParkedVoter> = {};
  /** ראו setRankBoost. */
  private rankBoost: Readonly<Record<string, number>> | null = null;
  private saveSeq = 0;
  /** כמה כניסות לשקופית היו עד עכשיו (GameState.slideEntry). */
  private slideEntries = 0;

  constructor(game: GameFile, options: EngineOptions = {}) {
    this.game = game;
    this.surveyParticipationScoring = options.surveyParticipationScoring ?? false;
    this.roomId = options.roomId ?? null;
    this.state = this.enterSlideState(0, {
      scores: {},
      answerTimes: {},
      votesBySlide: {},
      slidesCompleted: [],
      firstClickWinners: {},
      betStakes: {},
      betOutcomes: {},
      majorityBySlide: {},
    });
  }

  // -------------------------------------------------------------------------
  // API ציבורי
  // -------------------------------------------------------------------------

  getState(): GameState {
    return this.state;
  }

  getGame(): GameFile {
    return this.game;
  }

  getCurrentSlide(): Slide {
    const slide = this.game.questions[this.state.currentSlideIndex];
    if (!slide) {
      throw new Error(`שקופית באינדקס ${this.state.currentSlideIndex} אינה קיימת`);
    }
    return slide;
  }

  /**
   * האם מותר לשנות הצבעה בשקופית נתונה (ההצבעה האחרונה קובעת). ההגדרה הגלובלית
   * (game.setting.allowChangeVote) חלה על *כל* המשחק ומפעילה מעל הכל; אחרת נופלים
   * להגדרה הפר-שקופית (slide.setting.allowChangeVote). כך שני המנגנונים חיים יחד.
   */
  private allowChangeVoteFor(slide: Slide): boolean {
    return this.game.setting.allowChangeVote || slide.setting.allowChangeVote;
  }

  /**
   * מי הצביע על מה בחלון ההצבעה הפתוח (voterId → answerId), כפי שהמנוע יקבע
   * אם ההצבעה תיסגר עכשיו: עם שינוי הצבעה — האחרונה של כל מצביע, ובלעדיו —
   * הראשונה (הנעולה). null מחוץ לחלון הצבעה. `liveVotes` נותן רק מונים, וזה
   * למסכים שצריכים לדעת *מי* (פס הקבוצות). לקריאה בלבד: אסור לשנות את האובייקט.
   */
  getLiveVoters(): Readonly<Record<string, number>> | null {
    if (this.state.phase !== 'voting') return null;
    return this.allowChangeVoteFor(this.getCurrentSlide())
      ? (this.voting.latestVoters ?? {})
      : this.voting.lockedVotes;
  }

  /** זמן התגובה הממוצע (ms) של מצביע — נמוך = מהיר. אין תשובות → Infinity. */
  averageResponseMs(voterId: string): number {
    const t = this.state.answerTimes[voterId];
    return t && t.count > 0 ? t.totalMs / t.count : Number.POSITIVE_INFINITY;
  }

  /**
   * הניקוד שהשקופית נתנה בסגירת ההצבעה האחרונה שלה (voterId → נקודות), בלי
   * ההימור שהוכרע בה. ריק לפני הסגירה. לתצוגה בלבד (פס הזוכה ב-firstClicker).
   */
  getSlideAwards(slideId: number): Readonly<Record<string, number>> {
    return this.awardedBySlide[slideId] ?? {};
  }

  /**
   * מובילי טבלת הניקוד, ממוינים יורד. שובר-שוויון: כשהניקוד זהה בדיוק, המהיר
   * יותר (זמן תגובה ממוצע נמוך) מדורג גבוה יותר; ואז לפי המזהה ליציבות.
   */
  getWinners(limit: number = this.game.setting.multiWinners): { voterId: string; score: number }[] {
    const boost = this.rankBoost;
    const entries = Object.entries(this.state.scores).map(([voterId, score]) => ({ voterId, score }));
    if (boost !== null) {
      // «הדחה»: גם מי שנשאר בלי נקודות מדורג (לפי השלב שבו הודח).
      for (const voterId of Object.keys(boost)) {
        if (!Object.prototype.hasOwnProperty.call(this.state.scores, voterId)) entries.push({ voterId, score: 0 });
      }
    }
    return entries
      .sort(
        (a, b) =>
          (boost === null ? 0 : (boost[b.voterId] ?? 0) - (boost[a.voterId] ?? 0)) ||
          b.score - a.score ||
          this.averageResponseMs(a.voterId) - this.averageResponseMs(b.voterId) ||
          a.voterId.localeCompare(b.voterId),
      )
      .slice(0, Math.max(0, limit));
  }

  /**
   * דרגה שקודמת לניקוד בדירוג (getWinners): מספר גבוה = מקום טוב יותר. ב«הדחה»
   * (src/app/elimination.ts, eliminationRank) מי שנשאר קודם לכל מי שהודח, ומי
   * שהודח מאוחר קודם למי שהודח מוקדם; בתוך אותה דרגה הניקוד קובע כרגיל. null =
   * הדירוג הרגיל, לפי הניקוד בלבד. אינה חלק מהגיבוי: ה-host גוזר אותה מההצבעות.
   */
  setRankBoost(boost: Readonly<Record<string, number>> | null): void {
    this.rankBoost = boost;
  }

  /** מנגנון subscribe לחיבור עתידי ל-React דרך useSyncExternalStore. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispatch(event: GameEvent): void {
    switch (event.type) {
      case 'ADVANCE':
        this.handleAdvance(event.at);
        break;
      case 'BACK':
        this.handleBack(event.at);
        break;
      case 'GOTO':
        this.handleGoto(event.slideId, event.at);
        break;
      case 'VOTE_SNAPSHOT':
        this.handleVoteSnapshot(event.snapshot, event.at, event.elapsedMs);
        break;
      case 'VOTING_TIMEOUT':
        if (this.state.phase === 'voting') this.closeVoting();
        break;
      case 'MEDIA_ENDED':
        this.handleMediaEnded(event.at);
        break;
      case 'OPEN_VOTING':
        if (
          this.state.phase === 'showing' &&
          this.state.activeMedia !== 'end' &&
          isVotableSlide(this.getCurrentSlide())
        ) {
          // פתיחה מפורשת — מדלגת גם על מדיית הפתיחה אם היא עדיין מוצגת
          this.setState({ activeMedia: null, openMediaPlayed: true });
          this.openVoting(event.at);
        }
        break;
    }
  }

  // -------------------------------------------------------------------------
  // גיבוי ושחזור (SPEC 7.1)
  // -------------------------------------------------------------------------

  /** `savedAt` מוזרק מבחוץ לצורך דטרמיניזם; ברירת מחדל — השעון של סביבת הריצה. */
  serialize(savedAt: string = new Date().toISOString()): GameSnapshot {
    this.saveSeq += 1;
    return {
      version: 1,
      gameId: this.game.id,
      roomId: this.roomId,
      seq: this.saveSeq,
      savedAt,
      currentSlideId: this.state.currentSlideId,
      phase: this.state.phase,
      scores: structuredClone(this.state.scores),
      votesBySlide: structuredClone(this.state.votesBySlide),
      slidesCompleted: [...this.state.slidesCompleted],
      firstClickWinners: structuredClone(this.state.firstClickWinners),
      betStakes: structuredClone(this.state.betStakes),
      betOutcomes: structuredClone(this.state.betOutcomes),
      majorityBySlide: structuredClone(this.state.majorityBySlide),
    };
  }

  restore(snapshot: GameSnapshot): void {
    if (snapshot.version !== 1) {
      throw new Error(`גרסת snapshot לא נתמכת: ${String(snapshot.version)}`);
    }
    if (snapshot.gameId !== this.game.id) {
      throw new Error(
        `ה-snapshot שייך למשחק אחר (${snapshot.gameId}) ואינו מתאים למשחק הנוכחי (${this.game.id})`,
      );
    }
    const index = this.slideIndexById(snapshot.currentSlideId);
    if (index === -1 && snapshot.phase !== 'ended') {
      throw new Error(`שקופית id=${snapshot.currentSlideId} מה-snapshot אינה קיימת בקובץ המשחק`);
    }

    this.roomId = snapshot.roomId;
    this.saveSeq = snapshot.seq;
    this.voting = freshBookkeeping();
    // הניקוד פר-שקופית אינו חלק מה-snapshot — אחרי שחזור, חזרה אחורה לשקופית
    // שכבר נוקדה תוסיף ניקוד חדש בלי להפחית את הישן (מגבלה מתועדת).
    this.awardedBySlide = {};
    this.timeBySlide = {};
    this.betDeltaBySlide = {};
    // הניקוד של מי שהוסר מגיע מהגיבוי בנפרד (setRemovedScores)
    this.parked = {};

    const slide = index !== -1 ? this.game.questions[index] : undefined;
    const showOpenMedia = snapshot.phase === 'showing' && slide?.openMedia.src !== '';
    this.setState({
      phase: snapshot.phase,
      currentSlideId: snapshot.currentSlideId,
      currentSlideIndex: index === -1 ? this.game.questions.length - 1 : index,
      // בשחזור לשלב תצוגה עם מדיית פתיחה — מציגים אותה מיד (כמו כניסה רגילה)
      activeMedia: showOpenMedia ? 'open' : null,
      openMediaPlayed: snapshot.phase !== 'showing',
      endMediaPlayed: false,
      subjectCommand: slide ? this.subjectCommandFor(slide) : null,
      liveVotes: null,
      scores: structuredClone(snapshot.scores),
      // זמני התגובה אינם חלק מה-snapshot — מתאפסים בשחזור (כמו הניקוד פר-שקופית)
      answerTimes: {},
      votesBySlide: structuredClone(snapshot.votesBySlide),
      slidesCompleted: [...snapshot.slidesCompleted],
      firstClickWinners: structuredClone(snapshot.firstClickWinners),
      // הימורים ותוצאותיהם — snapshot מלפני שקופית ההימור בא בלעדיהם
      betStakes: structuredClone(snapshot.betStakes ?? {}),
      betOutcomes: structuredClone(snapshot.betOutcomes ?? {}),
      majorityBySlide: structuredClone(snapshot.majorityBySlide ?? {}),
    });
    this.reapplyMajority();
  }

  /**
   * "הרוב קובע": מחיל מחדש על הקובץ את ההכרעות שנשמרו ב-state — אחרי שחזור
   * מגיבוי ואחרי רענון תוכן, כששקופיות הקובץ הן אובייקטים חדשים בלי הדגלים.
   */
  private reapplyMajority(): void {
    for (const slide of this.game.questions) {
      if (!usesMajority(slide)) continue;
      applyMajority(slide, this.state.majorityBySlide[slide.id] ?? []);
    }
  }

  /**
   * אתחול מחדש למצב ההתחלה — שקופית ראשונה, בלי ניקוד/הצבעות/זמנים. משמש
   * ל"התחלת המשחק מחדש" מתוך מסך ההגדרות באמצע משחק.
   */
  reset(): void {
    this.parked = {};
    this.awardedBySlide = {};
    this.timeBySlide = {};
    this.betDeltaBySlide = {};
    for (const slide of this.game.questions) if (usesMajority(slide)) applyMajority(slide, []);
    this.setState(
      this.enterSlideState(0, {
        scores: {},
        answerTimes: {},
        votesBySlide: {},
        slidesCompleted: [],
        firstClickWinners: {},
        betStakes: {},
        betOutcomes: {},
        majorityBySlide: {},
      }),
    );
  }

  /**
   * איפוס ניקוד כל המשתתפים (שקופית function · score · reset_all) — מאפס את
   * הניקוד ואת זמני התגובה בלבד; המיקום, ההצבעות והשקופיות שהושלמו נשמרים.
   */
  resetScores(): void {
    this.awardedBySlide = {};
    this.timeBySlide = {};
    // הימורים פתוחים מתבטלים יחד עם הניקוד — אין ממה להמר.
    this.betDeltaBySlide = {};
    // גם מי שהוסר יחזור (אם יחזור) עם 0, כמו כל השאר. ההצבעות שלו נשמרות, כמו של כולם.
    for (const p of Object.values(this.parked)) {
      p.score = undefined;
      p.answerTime = undefined;
      p.awarded = {};
      p.time = {};
      p.betDelta = {};
      p.betStakes = {};
      p.betOutcomes = {};
    }
    this.setState({ scores: {}, answerTimes: {}, betStakes: {}, betOutcomes: {} });
  }

  /**
   * תיקון ניקוד ידני למשתתף בודד (המנחה, באמצע משחק).
   *
   * נכנס ישירות ל-scores ולא נשמר בנפרד — וזה בטוח בזכות המנגנון הקיים:
   * כשחוזרים על שקופית ומנקדים אותה מחדש, closeVoting מקזז **בדיוק** את מה
   * ש-awardedBySlide רשם עבורה ואז מוסיף את הניקוד החדש. התיקון הידני אינו
   * רשום שם, ולכן הוא שורד גם חזרה אחורה וגם ניקוד מחדש. גם הגיבוי שומר ניקוד
   * סופי, כך שהתיקון שורד קריסה בלי טיפול מיוחד.
   */
  adjustScore(voterId: string, delta: number): void {
    const next = adjustPlayerScore(this.state.scores, voterId, delta);
    this.setState({ scores: next });
  }

  /**
   * הסרת משתתפים מהמשחק (שקופית function · players) — מוחקים את הניקוד,
   * הזמנים וההצבעות שלהם, כך שלא יופיעו יותר בדירוג. סינון הצבעות עתידיות
   * שלהם באחריות ה-host (רשימת המוסרים). מחזיר כמה הוסרו בפועל.
   */
  removeVoters(ids: readonly string[]): number {
    const remove = new Set(ids);
    if (remove.size === 0) return 0;
    for (const id of remove) this.park(id);
    const scores = { ...this.state.scores };
    const answerTimes = { ...this.state.answerTimes };
    for (const id of remove) {
      delete scores[id];
      delete answerTimes[id];
    }
    const votesBySlide: GameState['votesBySlide'] = {};
    for (const [slideId, votes] of Object.entries(this.state.votesBySlide)) {
      const next: Record<string, number> = {};
      for (const [voterId, answerId] of Object.entries(votes)) {
        if (!remove.has(voterId)) next[voterId] = answerId;
      }
      votesBySlide[Number(slideId)] = next;
    }
    for (const bySlide of Object.values(this.awardedBySlide)) for (const id of remove) delete bySlide[id];
    for (const bySlide of Object.values(this.timeBySlide)) for (const id of remove) delete bySlide[id];
    for (const bySlide of Object.values(this.betDeltaBySlide)) for (const id of remove) delete bySlide[id];
    const betStakes: GameState['betStakes'] = {};
    for (const [slideId, stakes] of Object.entries(this.state.betStakes)) {
      const next: Record<string, number> = {};
      for (const [voterId, stake] of Object.entries(stakes)) if (!remove.has(voterId)) next[voterId] = stake;
      betStakes[Number(slideId)] = next;
    }
    const betOutcomes: GameState['betOutcomes'] = {};
    for (const [slideId, outcomes] of Object.entries(this.state.betOutcomes)) {
      const next: GameState['betOutcomes'][number] = {};
      for (const [voterId, o] of Object.entries(outcomes)) if (!remove.has(voterId)) next[voterId] = o;
      betOutcomes[Number(slideId)] = next;
    }
    this.setState({ scores, answerTimes, votesBySlide, betStakes, betOutcomes });
    return remove.size;
  }

  /** שומר בצד את מה ש-removeVoters עומד למחוק למשתתף (פעם אחת לכל הסרה). */
  private park(id: string): void {
    if (this.parked[id] !== undefined) return;
    const pick = <T>(bySlide: Readonly<Record<number, Readonly<Record<string, T>>>>): Record<number, T> => {
      const out: Record<number, T> = {};
      for (const [slideId, byVoter] of Object.entries(bySlide)) {
        if (Object.prototype.hasOwnProperty.call(byVoter, id)) out[Number(slideId)] = byVoter[id] as T;
      }
      return out;
    };
    this.parked[id] = {
      score: this.state.scores[id],
      answerTime: this.state.answerTimes[id],
      votes: pick(this.state.votesBySlide),
      awarded: pick(this.awardedBySlide),
      time: pick(this.timeBySlide),
      betDelta: pick(this.betDeltaBySlide),
      betStakes: pick(this.state.betStakes),
      betOutcomes: structuredClone(pick(this.state.betOutcomes)),
    };
  }

  /**
   * החזרת משתתפים שהוסרו (שקופית function · restore_players) — עם הניקוד,
   * הזמנים וההצבעות שהיו להם ברגע ההסרה. ניקוד שנצבר להם בינתיים (לא אמור
   * לקרות — ה-host מסנן את ההצבעות שלהם) מתווסף ולא נדרס. מחזיר כמה מהם
   * היו שמורים כאן; את רשימת המוסרים עצמה מנהל ה-host.
   */
  restoreVoters(ids: readonly string[]): number {
    const back = [...new Set(ids)].filter((id) => this.parked[id] !== undefined);
    if (back.length === 0) return 0;
    const scores = { ...this.state.scores };
    const answerTimes = { ...this.state.answerTimes };
    const votesBySlide: GameState['votesBySlide'] = { ...this.state.votesBySlide };
    const betStakes: GameState['betStakes'] = { ...this.state.betStakes };
    const betOutcomes: GameState['betOutcomes'] = { ...this.state.betOutcomes };
    const putBack = <T>(
      target: Record<number, Record<string, T>>,
      id: string,
      saved: Readonly<Record<number, T>>,
    ): void => {
      for (const [key, value] of Object.entries(saved)) {
        const slideId = Number(key);
        const current = target[slideId] ?? {};
        if (Object.prototype.hasOwnProperty.call(current, id)) continue; // לא דורסים מה שכבר יש
        target[slideId] = { ...current, [id]: value };
      }
    };
    for (const id of back) {
      const p = this.parked[id]!;
      delete this.parked[id];
      if (p.score !== undefined) scores[id] = (scores[id] ?? 0) + p.score;
      if (p.answerTime !== undefined) {
        const now = answerTimes[id];
        answerTimes[id] = now === undefined
          ? p.answerTime
          : { totalMs: now.totalMs + p.answerTime.totalMs, count: now.count + p.answerTime.count };
      }
      putBack(votesBySlide, id, p.votes);
      putBack(this.awardedBySlide, id, p.awarded);
      putBack(this.timeBySlide, id, p.time);
      putBack(this.betDeltaBySlide, id, p.betDelta);
      putBack(betStakes, id, p.betStakes);
      putBack(betOutcomes, id, p.betOutcomes);
    }
    this.setState({ scores, answerTimes, votesBySlide, betStakes, betOutcomes });
    return back.length;
  }

  /** הניקוד של מי שהוסר ועוד לא הוחזר — לגיבוי (meta.removedScores). */
  getRemovedScores(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, p] of Object.entries(this.parked)) if (p.score !== undefined) out[id] = p.score;
    return out;
  }

  /**
   * שחזור מגיבוי: מי שהוסר והניקוד שהיה לו. אחרי קריסה רק הניקוד חוזר איתו
   * (ההצבעות והזמנים שלו לא נשמרים בגיבוי). מזהה שכבר מופיע בניקוד — מדלגים.
   */
  setRemovedScores(ids: readonly string[], scores: Readonly<Record<string, number>>): void {
    this.parked = {};
    for (const id of ids) {
      if (Object.prototype.hasOwnProperty.call(this.state.scores, id)) continue;
      const score = scores[id];
      this.parked[id] = {
        score: typeof score === 'number' && Number.isFinite(score) ? score : undefined,
        answerTime: undefined,
        votes: {},
        awarded: {},
        time: {},
        betDelta: {},
        betStakes: {},
        betOutcomes: {},
      };
    }
  }

  /**
   * החלפת המספר של משתתף באמצע משחק (שלט שהסוללה שלו נגמרה, טלפון אחר): כל
   * מה שנצבר תחת המספר הישן — הניקוד, זמני התגובה, ההצבעות בכל שקופית, זכייה
   * ב-firstClicker, הימורים, וגם ההצבעה בחלון הפתוח — עובר למספר החדש, וכך
   * המובילים, המנצחים, הגיבוי ודוח האקסל מחשבים אותו כאילו שיחק תמיד במספר
   * החדש. אפשר להחליף שוב ושוב.
   *
   * כשגם למספר החדש כבר יש משהו (השלט החדש נלחץ לפני ההחלפה) הם מתאחדים: בשקופית
   * שבה הצביעו שניהם נשארת ההצבעה של המספר החדש, והניקוד והזמן שהמספר הישן קיבל
   * עליה יורדים; בשאר השקופיות הכול מצטרף. מספר שהוסר (removeVoters) עובר עם מה
   * ששמור לו. מחזיר false כשאין מה להעביר (אותו מספר, מספר ריק).
   */
  renameVoter(rawOld: string, rawNew: string): boolean {
    const oldId = rawOld.trim();
    const newId = rawNew.trim();
    if (oldId === '' || newId === '' || oldId === newId) return false;
    const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

    // שקופיות שבהן לשניהם יש הצבעה (או ניקוד) — שם נשאר רק החדש.
    const conflicts = new Set<number>();
    const noteConflicts = (bySlide: Readonly<Record<number, Readonly<Record<string, unknown>>>>) => {
      for (const [key, byVoter] of Object.entries(bySlide)) {
        if (has(byVoter, oldId) && has(byVoter, newId)) conflicts.add(Number(key));
      }
    };
    noteConflicts(this.state.votesBySlide);
    noteConflicts(this.awardedBySlide);
    noteConflicts(this.betDeltaBySlide);

    // מה שהמספר הישן קיבל בשקופיות האלה יורד מהסכום שעובר.
    let scoreLess = 0;
    let msLess = 0;
    let countLess = 0;
    for (const slideId of conflicts) {
      scoreLess += this.awardedBySlide[slideId]?.[oldId] ?? 0;
      scoreLess += this.betDeltaBySlide[slideId]?.[oldId] ?? 0;
      const t = this.timeBySlide[slideId]?.[oldId];
      if (t !== undefined) {
        msLess += t;
        countLess += 1;
      }
    }

    const moveIn = <T>(byVoter: Readonly<Record<string, T>>): Record<string, T> => {
      if (!has(byVoter, oldId)) return byVoter as Record<string, T>;
      const next: Record<string, T> = { ...byVoter };
      if (!has(next, newId)) next[newId] = next[oldId] as T;
      delete next[oldId];
      return next;
    };
    const moveBySlide = <T>(bySlide: Readonly<Record<number, Readonly<Record<string, T>>>>): Record<number, Record<string, T>> => {
      const out: Record<number, Record<string, T>> = {};
      for (const [key, byVoter] of Object.entries(bySlide)) out[Number(key)] = moveIn(byVoter);
      return out;
    };

    let changed = false;
    const scores = { ...this.state.scores };
    if (has(scores, oldId)) {
      scores[newId] = (scores[newId] ?? 0) + (scores[oldId] ?? 0) - scoreLess;
      delete scores[oldId];
      changed = true;
    }
    const answerTimes = { ...this.state.answerTimes };
    const oldTime = answerTimes[oldId];
    if (oldTime !== undefined) {
      const now = answerTimes[newId];
      const totalMs = (now?.totalMs ?? 0) + oldTime.totalMs - msLess;
      const count = (now?.count ?? 0) + oldTime.count - countLess;
      if (count > 0) answerTimes[newId] = { totalMs: Math.max(0, totalMs), count };
      else delete answerTimes[newId];
      delete answerTimes[oldId];
      changed = true;
    }
    const firstClickWinners: GameState['firstClickWinners'] = {};
    for (const [key, winner] of Object.entries(this.state.firstClickWinners)) {
      if (winner === oldId) changed = true;
      firstClickWinners[Number(key)] = winner === oldId ? newId : winner;
    }
    const touched = (bySlide: Readonly<Record<number, Readonly<Record<string, unknown>>>>) =>
      Object.values(bySlide).some((byVoter) => has(byVoter, oldId));
    if (
      touched(this.state.votesBySlide) ||
      touched(this.state.betStakes) ||
      touched(this.state.betOutcomes) ||
      touched(this.awardedBySlide) ||
      touched(this.timeBySlide) ||
      touched(this.betDeltaBySlide)
    ) {
      changed = true;
    }
    const votesBySlide = moveBySlide(this.state.votesBySlide);
    const betStakes = moveBySlide(this.state.betStakes);
    const betOutcomes = moveBySlide(this.state.betOutcomes);
    this.awardedBySlide = moveBySlide(this.awardedBySlide);
    this.timeBySlide = moveBySlide(this.timeBySlide);
    this.betDeltaBySlide = moveBySlide(this.betDeltaBySlide);

    // החלון הפתוח: ההצבעה שכבר נקלטה מהשלט הישן נספרת למספר החדש.
    const v = this.voting;
    if (has(v.firstSeenAt, oldId) || has(v.lockedVotes, oldId) || (v.latestVoters !== null && has(v.latestVoters, oldId)) || v.latestFirstVoter === oldId) {
      changed = true;
    }
    this.voting = {
      ...v,
      firstSeenAt: moveIn(v.firstSeenAt),
      firstSeenElapsed: moveIn(v.firstSeenElapsed),
      lockedVotes: moveIn(v.lockedVotes),
      latestVoters: v.latestVoters === null ? null : moveIn(v.latestVoters),
      latestFirstVoter: v.latestFirstVoter === oldId ? newId : v.latestFirstVoter,
    };

    const parked = this.parked[oldId];
    if (parked !== undefined) {
      delete this.parked[oldId];
      if (this.parked[newId] === undefined) this.parked[newId] = parked;
      changed = true;
    }

    if (!changed) return false;
    this.setState({ scores, answerTimes, votesBySlide, firstClickWinners, betStakes, betOutcomes });
    return true;
  }

  // -------------------------------------------------------------------------
  // רענון תוכן "חם" (push של רענון למשחק אונליין)
  // -------------------------------------------------------------------------

  /**
   * החלפת תוכן המשחק תוך כדי ריצה, בלי לאבד את מהלך המשחק — מיועד ל"פוש
   * רענון": העורך עדכן את קובץ ה-JSON (תיקון טקסט, תמונה, תשובה, הוספת/מחיקת
   * שקופית) ורוצים שהשינוי ישתקף במשחק הפעיל מיד, אך *רק* כשנשלח אות רענון,
   * לא בסקרים אוטומטיים.
   *
   * נשמר: הניקוד המצטבר (`scores`), ההצבעות הסופיות של שקופיות שנסגרו
   * (`votesBySlide`), זוכי firstClicker, רשימת השקופיות שהושלמו, וכן המיקום
   * הנוכחי — לפי **id** השקופית ולא לפי אינדקס, כך שהוספה/הסרה של שקופיות
   * קודמות אינה מזיזה את המיקום. אם השקופית הנוכחית נעלמה מהקובץ המעודכן,
   * נכנסים מחדש לשקופית הקרובה ביותר שנותרה.
   *
   * מגבלה: אם השקופית הנוכחית עצמה שונתה בזמן הצבעה פעילה, ה-phase נשמר אך
   * מוני ההצבעה החיים עשויים להתייחס ל-answerId שכבר לא קיים — הרענון נועד
   * להישלח בין שקופיות ולא באמצע חלון הצבעה.
   */
  updateGame(newGame: GameFile): void {
    if (newGame.questions.length === 0) {
      throw new Error('קובץ המשחק המעודכן חייב לכלול לפחות שקופית אחת');
    }
    this.game = newGame;
    this.reapplyMajority();

    if (this.state.phase === 'ended') {
      // המשחק הסתיים — הזוכים מחושבים מ-scores; רק מיישרים את המיקום לסוף
      const lastIndex = newGame.questions.length - 1;
      this.setState({
        currentSlideIndex: lastIndex,
        currentSlideId: newGame.questions[lastIndex]!.id,
      });
      return;
    }

    const index = this.slideIndexById(this.state.currentSlideId);
    if (index === -1) {
      // השקופית הנוכחית נמחקה מהקובץ החדש — כניסה מחדש לקרובה ביותר, נקי
      const fallbackIndex = Math.min(
        this.state.currentSlideIndex,
        newGame.questions.length - 1,
      );
      this.voting = freshBookkeeping();
      this.setState(this.enterSlideState(fallbackIndex, {}));
      return;
    }

    // השקופית הנוכחית עדיין קיימת — שומרים מיקום/phase, מרעננים תוכן נגזר
    const slide = newGame.questions[index]!;
    const activeMedia =
      this.state.activeMedia === 'open' && slide.openMedia.src !== ''
        ? 'open'
        : this.state.activeMedia === 'end' && slide.endMedia.src !== ''
          ? 'end'
          : null;
    this.setState({
      currentSlideIndex: index,
      subjectCommand: this.subjectCommandFor(slide),
      activeMedia,
    });
  }

  // -------------------------------------------------------------------------
  // טיפול באירועים
  // -------------------------------------------------------------------------

  private handleAdvance(at?: number): void {
    const { phase, activeMedia } = this.state;
    if (phase === 'ended') return;

    // מדיה חוסמת מתנגנת — ADVANCE מדלג עליה בלבד
    if (activeMedia !== null) {
      this.handleMediaEnded(at);
      return;
    }

    const slide = this.getCurrentSlide();

    if (phase === 'showing') {
      // מדיית הפתיחה כבר הוצגה בכניסה; ADVANCE כאן פותח הצבעה / מתקדם
      if (isVotableSlide(slide)) {
        this.openVoting(at);
      } else {
        this.advanceToNextSlide(at);
      }
      return;
    }

    if (phase === 'voting') {
      this.closeVoting();
      return;
    }

    // results: שלב מדיית הסיום — מוצג רק בלחיצה מפורשת
    if (slide.endMedia.src !== '' && !this.state.endMediaPlayed) {
      this.setState({ activeMedia: 'end' });
      return;
    }
    this.advanceToNextSlide(at);
  }

  private handleBack(at?: number): void {
    if (this.state.phase === 'ended') {
      // חזרה מסוף המשחק — כניסה מחדש לשקופית האחרונה
      this.reenterSlide(this.state.currentSlideIndex, at);
      return;
    }
    // בשקופית הראשונה אין "קודמת" — BACK מריץ אותה מחדש
    const targetIndex = Math.max(0, this.state.currentSlideIndex - 1);
    this.reenterSlide(targetIndex, at);
  }

  private handleGoto(slideId: number, at?: number): void {
    const index = this.slideIndexById(slideId);
    if (index === -1) return; // id לא קיים — מתעלמים
    this.reenterSlide(index, at);
  }

  private handleVoteSnapshot(snapshot: VoteSnapshot, at?: number, elapsedMs?: number): void {
    if (this.state.phase !== 'voting') return;
    if (snapshot.slideId !== this.state.currentSlideId) return;
    if (snapshot.seq <= this.voting.lastSeq) return; // ישן/כפול
    this.voting.lastSeq = snapshot.seq;

    if (snapshot.voters) {
      this.voting.latestVoters = { ...snapshot.voters };
      for (const [voterId, answerId] of Object.entries(snapshot.voters)) {
        if (!(voterId in this.voting.firstSeenAt) && at !== undefined) {
          this.voting.firstSeenAt[voterId] = at;
        }
        if (!(voterId in this.voting.firstSeenElapsed)) {
          const elapsed =
            elapsedMs ??
            (at !== undefined && this.voting.openedAt !== null ? at - this.voting.openedAt : undefined);
          if (elapsed !== undefined) this.voting.firstSeenElapsed[voterId] = Math.max(0, elapsed);
        }
        if (!(voterId in this.voting.lockedVotes)) {
          this.voting.lockedVotes[voterId] = answerId;
        }
      }
    }
    if (snapshot.firstVoter !== undefined) {
      this.voting.latestFirstVoter = snapshot.firstVoter;
    }

    // כש-allowChangeVote כבוי, ההצבעה שתנוקד היא הראשונה (הנעולה) — לכן גם
    // המונים החיים מוצגים לפי ההצבעות הנעולות, כדי שהמסך לא יראה שינויי הצבעה
    // שלא ייספרו. עם allowChangeVote (או בלי voters) — המונים מה-snapshot כרגיל.
    const locked =
      !this.allowChangeVoteFor(this.getCurrentSlide()) && snapshot.voters !== undefined;
    this.setState({
      liveVotes: locked
        ? {
            counts: countsOfVotes(this.voting.lockedVotes),
            total: Object.keys(this.voting.lockedVotes).length,
          }
        : { counts: { ...snapshot.counts }, total: snapshot.total },
    });
  }

  private handleMediaEnded(_at?: number): void {
    const { activeMedia } = this.state;
    if (activeMedia === 'open') {
      // המדיה הסתיימה/דולגה — חוזרים לשלב התצוגה; ההמשך בלחיצה הבאה
      this.setState({ activeMedia: null, openMediaPlayed: true });
      return;
    }
    if (activeMedia === 'end') {
      this.setState({ activeMedia: null, endMediaPlayed: true });
    }
  }

  // -------------------------------------------------------------------------
  // מעברי מצב
  // -------------------------------------------------------------------------

  private openVoting(at?: number): void {
    this.voting = freshBookkeeping();
    this.voting.openedAt = at ?? null;
    this.setState({ phase: 'voting', liveVotes: null });
  }

  /** סגירת חלון ההצבעה: קיבוע הצבעות, ניקוד, ומעבר לתוצאות (SPEC 5.2). */
  private closeVoting(): void {
    const slide = this.getCurrentSlide();
    const slideId = slide.id;

    const finalVotes = this.allowChangeVoteFor(slide)
      ? { ...(this.voting.latestVoters ?? {}) }
      : { ...this.voting.lockedVotes };

    // שקופית הימור: לא מנקדים — רושמים כמה כל משתתף שם על הכף, לפי הניקוד
    // שלו ברגע הסגירה. ההכרעה בשאלה המנוקדת הבאה (bet.ts). חזרה על השקופית
    // מחשבת את ההימורים מחדש מהניקוד הנוכחי.
    if (slide.type === 'bet') {
      const config = betConfigOf(slide);
      const stakes = config === null ? {} : stakesFor(config, finalVotes, this.state.scores);
      this.setState({
        phase: 'results',
        votesBySlide: { ...this.state.votesBySlide, [slideId]: finalVotes },
        betStakes: { ...this.state.betStakes, [slideId]: stakes },
        liveVotes: {
          counts: countsOfVotes(finalVotes),
          total: Object.keys(finalVotes).length,
        },
        activeMedia: null,
      });
      return;
    }

    // "הרוב קובע": התשובה (או התשובות, בתיקו) שקיבלה הכי הרבה קולות נעשית
    // הנכונה — נכתב אל השקופית עצמה, ומכאן הניקוד והחשיפה רגילים לגמרי.
    const majorityBySlide = { ...this.state.majorityBySlide };
    if (usesMajority(slide)) {
      const winners = majorityAnswerIds(finalVotes, new Set(slide.question.answers.map((a) => a.id)));
      applyMajority(slide, winners);
      majorityBySlide[slideId] = winners;
    }

    const firstClickWinners = { ...this.state.firstClickWinners };
    if (slide.setting.firstClicker && this.voting.latestFirstVoter !== null) {
      firstClickWinners[slideId] = this.voting.latestFirstVoter;
    } else {
      delete firstClickWinners[slideId];
    }

    const awards = this.computeAwards(slide, finalVotes, firstClickWinners[slideId]);

    // חזרה על שקופית: מפחיתים את הניקוד הקודם שלה (וגם את ההימור שהוכרע בה)
    // לפני הוספת החדש
    const scores = { ...this.state.scores };
    const takeBack = (delta: Record<string, number> | undefined) => {
      if (!delta) return;
      for (const [voterId, points] of Object.entries(delta)) {
        const next = (scores[voterId] ?? 0) - points;
        if (next === 0) delete scores[voterId];
        else scores[voterId] = next;
      }
    };
    takeBack(this.awardedBySlide[slideId]);
    takeBack(this.betDeltaBySlide[slideId]);
    for (const [voterId, points] of Object.entries(awards)) {
      scores[voterId] = (scores[voterId] ?? 0) + points;
    }
    this.awardedBySlide[slideId] = awards;

    // הכרעת ההימור: שאלה מנוקדת "כמו טריוויה" פותרת את שקופית ההימור הסמוכה
    // לפניה (bet.ts). נכון → הרווח על הניקוד שכבר נצבר; טעה/לא ענה → ההפסד.
    const betOutcomes = { ...this.state.betOutcomes };
    delete betOutcomes[slideId];
    const betDeltas: Record<string, number> = {};
    const armed = scoredLikeTrivia(slide) ? betSlideFor(this.game, this.state.currentSlideIndex) : null;
    const betConfig = armed === null ? null : betConfigOf(armed);
    const stakes = armed === null ? undefined : this.state.betStakes[armed.id];
    if (armed !== null && betConfig !== null && stakes !== undefined && Object.keys(stakes).length > 0) {
      const outcomes = resolveBets({
        stakes,
        betVotes: this.state.votesBySlide[armed.id] ?? {},
        config: betConfig,
        finalVotes,
        correctIds: new Set(slide.question.answers.filter((a) => a.correct).map((a) => a.id)),
        scores,
      });
      for (const [voterId, outcome] of Object.entries(outcomes)) {
        if (outcome.delta === 0) continue;
        const next = (scores[voterId] ?? 0) + outcome.delta;
        if (next === 0) delete scores[voterId];
        else scores[voterId] = next;
        betDeltas[voterId] = outcome.delta;
      }
      betOutcomes[slideId] = outcomes;
    }
    this.betDeltaBySlide[slideId] = betDeltas;

    // זמני תגובה (ms) של מי שהצביע בשקופית זו — לשובר-שוויון לפי מהירות.
    // latency = מתי נראתה הצבעתו לראשונה פחות זמן פתיחת ההצבעה (≥0).
    const latencies: Record<string, number> = {};
    const openedAt = this.voting.openedAt;
    if (openedAt !== null) {
      for (const voterId of Object.keys(finalVotes)) {
        const seen = this.voting.firstSeenAt[voterId];
        if (seen !== undefined) latencies[voterId] = Math.max(0, seen - openedAt);
      }
    }
    const answerTimes = structuredClone(this.state.answerTimes);
    const previousTimes = this.timeBySlide[slideId];
    if (previousTimes) {
      for (const [voterId, ms] of Object.entries(previousTimes)) {
        const cur = answerTimes[voterId];
        if (!cur) continue;
        const count = cur.count - 1;
        if (count <= 0) delete answerTimes[voterId];
        else answerTimes[voterId] = { totalMs: cur.totalMs - ms, count };
      }
    }
    for (const [voterId, ms] of Object.entries(latencies)) {
      const cur = answerTimes[voterId] ?? { totalMs: 0, count: 0 };
      answerTimes[voterId] = { totalMs: cur.totalMs + ms, count: cur.count + 1 };
    }
    this.timeBySlide[slideId] = latencies;

    this.setState({
      phase: 'results',
      scores,
      answerTimes,
      votesBySlide: { ...this.state.votesBySlide, [slideId]: finalVotes },
      firstClickWinners,
      betOutcomes,
      majorityBySlide,
      // הפילוח שמוצג בחשיפה (עוגת סקר / אחוזי תשובות) נגזר מ-liveVotes — מיישרים
      // אותו להצבעות הסופיות שנשמרו ונוקדו, כך שהמסך, הדוח וה-API תמיד זהים.
      liveVotes: {
        counts: countsOfVotes(finalVotes),
        total: Object.keys(finalVotes).length,
      },
      // endMedia אינו מתנגן אוטומטית — הוא שלב נפרד שמופעל ב-ADVANCE
      activeMedia: null,
    });
  }

  /** חישוב הניקוד לשקופית שנסגרה: voterId → נקודות (רק ערכים חיוביים). */
  private computeAwards(
    slide: Slide,
    finalVotes: Record<string, number>,
    firstClickWinner: string | undefined,
  ): Record<string, number> {
    const awards: Record<string, number> = {};
    const baseScore = slide.question.scoreForQue;

    // "כמו טריוויה" = תשובה נכונה מזכה, שגויה לא: trivia תמיד, ו-ans_images
    // כשסומנה בה תשובה נכונה (ראו scoredLikeTrivia). כל השאר — ניקוד השתתפות
    // מאחורי קונפיג בלבד.
    const isTrivia = scoredLikeTrivia(slide);
    const participationScoring =
      !isTrivia && this.surveyParticipationScoring && baseScore > 0;
    if (!isTrivia && !participationScoring) return awards;

    const correctIds = new Set(
      slide.question.answers.filter((a) => a.correct).map((a) => a.id),
    );

    for (const [voterId, answerId] of Object.entries(finalVotes)) {
      // trivia: רק תשובה נכונה מזכה; survey/ans_images: ניקוד השתתפות
      if (isTrivia && !correctIds.has(answerId)) continue;
      // firstClicker: רק המצביע הראשון מקבל ניקוד
      if (slide.setting.firstClicker && voterId !== firstClickWinner) continue;
      // correctlyAnsweredBefore: רק מי שצדק בכל שאלות ה-trivia הקודמות
      if (slide.setting.correctlyAnsweredBefore && !this.answeredAllPreviousTriviaCorrectly(voterId, slide)) {
        continue;
      }
      const points = this.effectiveScore(slide, voterId, baseScore);
      if (points > 0) awards[voterId] = points;
    }
    return awards;
  }

  /**
   * הניקוד למצביע שזכאי לו:
   *   • descendingScore דולק — הערך שהיה על המסך ברגע ההצבעה (מחליף את
   *     scoreForQue ואת scoringReduction). בלי מידע זמן — הניקוד המקסימלי.
   *   • scoringReduction: אחרי `seconds` שניות מפתיחת ההצבעה הניקוד יורד ל-`score`.
   */
  private effectiveScore(slide: Slide, voterId: string, baseScore: number): number {
    const descending = descendingScoreOf(slide);
    if (descending !== null) {
      const elapsed = this.voting.firstSeenElapsed[voterId];
      if (elapsed === undefined) return descending.maxScore;
      return descendingScoreAt(descending.maxScore, elapsed, descending.durationMs);
    }
    const reduction = slide.setting.scoringReduction;
    if (!reduction.active) return baseScore;
    const openedAt = this.voting.openedAt;
    const firstSeenAt = this.voting.firstSeenAt[voterId];
    // בלי מידע זמן (לא הוזרק `at`) — אין הפחתה, ניתן ניקוד מלא
    if (openedAt === null || firstSeenAt === undefined) return baseScore;
    return firstSeenAt - openedAt >= reduction.seconds * 1000 ? reduction.score : baseScore;
  }

  /** בדיקת סינון correctlyAnsweredBefore מול כל שקופיות ה-trivia שקדמו לשקופית הנתונה. */
  private answeredAllPreviousTriviaCorrectly(voterId: string, currentSlide: Slide): boolean {
    for (const slide of this.game.questions) {
      if (slide.id === currentSlide.id) break;
      if (slide.type !== 'trivia') continue;
      const votes = this.state.votesBySlide[slide.id];
      const answerId = votes?.[voterId];
      if (answerId === undefined) return false;
      const answer = slide.question.answers.find((a) => a.id === answerId);
      if (!answer?.correct) return false;
    }
    return true;
  }

  private advanceToNextSlide(at?: number): void {
    const currentId = this.state.currentSlideId;
    const slidesCompleted = this.state.slidesCompleted.includes(currentId)
      ? this.state.slidesCompleted
      : [...this.state.slidesCompleted, currentId];

    const nextIndex = this.state.currentSlideIndex + 1;
    if (nextIndex >= this.game.questions.length) {
      this.setState({
        phase: 'ended',
        slidesCompleted,
        activeMedia: null,
        subjectCommand: null,
        liveVotes: null,
      });
      return;
    }
    this.setState(this.enterSlideState(nextIndex, { slidesCompleted }, at));
  }

  /** כניסה חוזרת לשקופית (BACK/GOTO) — היא יוצאת מרשימת המושלמות ומתחילה מחדש. */
  private reenterSlide(index: number, at?: number): void {
    const slide = this.game.questions[index];
    if (!slide) return;
    const slidesCompleted = this.state.slidesCompleted.filter((id) => id !== slide.id);
    this.setState(this.enterSlideState(index, { slidesCompleted }, at));
  }

  /**
   * בניית מצב הכניסה לשקופית: phase 'showing', ומדיית פתיחה (אם קיימת)
   * מוצגת מיד — בלי מסך ביניים ריק. שאר השלבים (הצגת שאלה, פתיחת הצבעה)
   * מופעלים ב-ADVANCE מפורש של המפעיל/המנחה.
   */
  private enterSlideState(
    index: number,
    carried: Partial<
      Pick<
        GameState,
        | 'scores'
        | 'answerTimes'
        | 'votesBySlide'
        | 'slidesCompleted'
        | 'firstClickWinners'
        | 'betStakes'
        | 'betOutcomes'
        | 'majorityBySlide'
      >
    >,
    _at?: number,
  ): GameState {
    const slide = this.game.questions[index];
    if (!slide) {
      throw new Error(`שקופית באינדקס ${index} אינה קיימת`);
    }

    this.voting = freshBookkeeping();
    this.slideEntries += 1;

    const hasOpenMedia = slide.openMedia.src !== '';
    const next: GameState = {
      phase: 'showing',
      currentSlideId: slide.id,
      currentSlideIndex: index,
      slideEntry: this.slideEntries,
      // מדיית הפתיחה מוצגת מיד עם הכניסה — אין מסך צבע ריק לפניה
      activeMedia: hasOpenMedia ? 'open' : null,
      openMediaPlayed: false,
      endMediaPlayed: false,
      subjectCommand: this.subjectCommandFor(slide),
      liveVotes: null,
      scores: carried.scores ?? this.state.scores,
      answerTimes: carried.answerTimes ?? this.state.answerTimes,
      votesBySlide: carried.votesBySlide ?? this.state.votesBySlide,
      slidesCompleted: carried.slidesCompleted ?? this.state.slidesCompleted,
      firstClickWinners: carried.firstClickWinners ?? this.state.firstClickWinners,
      betStakes: carried.betStakes ?? this.state.betStakes,
      betOutcomes: carried.betOutcomes ?? this.state.betOutcomes,
      majorityBySlide: carried.majorityBySlide ?? this.state.majorityBySlide,
    };
    return next;
  }

  private slideIndexById(slideId: number): number {
    return this.game.questions.findIndex((slide) => slide.id === slideId);
  }

  /** זיהוי שקופיות פקודה (SPEC סעיף 4) — ה-side effect עצמו באחריות ה-host. */
  private subjectCommandFor(slide: Slide): SubjectCommand {
    if (slide.type !== 'subject') return null;
    const kind = classifySubjectSlide(slide.question.que);
    if (kind === 'dynamic-image') {
      const url = extractDynamicImageUrl(slide.question.que, this.game.id);
      return url === null ? null : { kind: 'dynamic-image', url };
    }
    if (kind === 'send-data') return { kind: 'send-data' };
    return null;
  }

  // -------------------------------------------------------------------------
  // ניהול state + מנויים
  // -------------------------------------------------------------------------

  private setState(update: Partial<GameState> | GameState): void {
    this.state = { ...this.state, ...update };
    for (const listener of this.listeners) listener();
  }
}

export type { GamePhase, GameSnapshot, GameState };
