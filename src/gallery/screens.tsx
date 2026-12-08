/**
 * רישום המסכים של הגלריה. כל מסך בונה משחק דמה משלו (דרך parseGameFile),
 * מניע את המנוע האמיתי לשלב הנכון, ומרנדר את הקומפוננטות האמיתיות בדיוק כפי
 * ש-GameHost מחבר אותן. מסך חדש במשחק = רשומה חדשה כאן, ו-tools/theme-shots.mjs
 * יצלם אותו אוטומטית בכל הערכות.
 */

import type { ReactNode } from 'react';
import { WINNERS_STYLE_LABELS, type GameEngine, type GameFile, type WinnersStyle } from '../engine/index.ts';
import { SlideView } from '../render/SlideView.tsx';
import { AllScoresScreen, LobbyScreen, WinnersListScreen, WinnersScreen } from '../render/screens.tsx';
import { VotesBreakdown } from '../render/VotesBreakdown.tsx';
import { GroupStandingsOverlay } from '../render/GroupStandingsOverlay.tsx';
import { BetResultsOverlay } from '../render/BetResultsOverlay.tsx';
import { CorrectListOverlay } from '../render/CorrectListOverlay.tsx';
import { DoubleResultOverlay } from '../render/DoubleResultOverlay.tsx';
import { EliminationBadge, EliminationIntro, EliminationOverlay } from '../render/EliminationOverlay.tsx';
import type { EliminationView } from '../app/elimination.ts';
import { doubleView } from '../app/villaDouble.ts';
import { RaffleOverlay } from '../render/RaffleOverlay.tsx';
import { DrawScreen } from '../render/DrawScreen.tsx';
import { PrizeBanner } from '../render/PrizeBanner.tsx';
import prizeVoucher from './assets/prize-voucher.svg';
import type { DrawView } from '../app/drawSlide.ts';
import type { PrizeQuestionView } from '../app/prizeQuestion.ts';
import { SnakesLaddersBoard, SnakesLaddersFinale } from '../render/SnakesLaddersBoard.tsx';
import { GroupConnectScreen } from '../render/GroupConnectScreen.tsx';
import { StartupOverlay } from '../render/StartupOverlay.tsx';
import type { RailPlayer, RevealState } from '../render/QuestionSlide.tsx';
import type { TimerView } from '../render/TimerRing.tsx';
import { JOIN_DIAL_DISPLAY } from '../app/urlParams.ts';
import { playRound, EMPTY_BOARD, BOARD_SIZE, boardStandings } from '../app/snakesLadders.ts';
import { conquestStandings, emptyConquest, normalizeConquest, playConquestRound } from '../app/conquest.ts';
import { ConquestBoard, ConquestFinale } from '../render/ConquestBoard.tsx';
import type { RosterData } from '../app/roster.ts';
import { buildGroupRail, presentPlayers, type GroupRailData } from '../app/groupRail.ts';
import {
  GROUP_LIST,
  IMAGES,
  VOTER_IDS,
  driveSlide,
  engineAt,
  type DrivePhase,
  makeGame,
  makeRoster,
  midTimer,
  nameOfFor,
  railPlayers,
  revealDone,
  revealVoting,
  scoresFor,
  votesBy,
  type GalleryContext,
  type SlideSpec,
} from './mockData.ts';

export interface BuiltScreen {
  game: GameFile;
  node: ReactNode;
  /** באנר ההצטרפות העליון (משחק אונליין, לא בלובי) — מוסיף has-banner לשורש. */
  banner?: boolean;
}

export interface ScreenDef {
  id: string;
  label: string;
  /** כמה זמן (ms) לחכות אחרי הרינדור לפני צילום — לאנימציות מבוססות טיימר/rAF. */
  settleMs?: number;
  build: (ctx: GalleryContext) => BuiltScreen;
}

// ---------------------------------------------------------------------------
// שקופיות לדוגמה
// ---------------------------------------------------------------------------

const Q2: SlideSpec = {
  id: 1,
  type: 'trivia',
  que: 'האם מותר לאכול בסוכה כשיורד גשם?',
  answers: [
    ['כן, אבל רק פירות', false],
    ['לא, מצטער פטור מן הסוכה', true],
  ],
};

const Q4: SlideSpec = {
  id: 1,
  type: 'trivia',
  que: 'כמה ימים חוגגים את חג הסוכות בארץ ישראל?',
  answers: [
    ['שישה ימים', false],
    ['שבעה ימים', true],
    ['שמונה ימים', false],
    ['תשעה ימים', false],
  ],
};

const Q8: SlideSpec = {
  id: 1,
  type: 'trivia',
  que:
    'לפי המסורת, באילו מן המינים הבאים נוהגים ליטול בחג הסוכות כחלק ממצוות ארבעת המינים, ומה הסדר הנכון שבו מחזיקים אותם בשעת הנענועים לכל אחת מששת הרוחות, כפי שמובא בשולחן ערוך ובפוסקים האחרונים?',
  answers: [
    ['אתרוג, לולב, שלושה הדסים ושתי ערבות — הלולב בימין והאתרוג בשמאל', true],
    ['רימון, תמר, גפן ותאנה — כולם יחד ביד ימין בלבד בשעת ההלל', false],
    ['לולב לבדו, ואת שאר המינים מניחים על השולחן ליד הסוכה כל ימי החג', false],
    ['אתרוג ולולב בלבד, וההדסים והערבות נשמרים להושענא רבה בלבד', false],
    ['שבעת המינים כולם, אחד בכל יום מימי החג לפי הסדר שבפסוק', false],
    ['ערבה, הדס, לולב ואתרוג — אך רק בשבת חול המועד ולא ביום טוב', false],
    ['אין חובה ליטול, זהו מנהג עדות מסוימות בלבד ואין לו מקור', false],
    ['לולב ואתרוג ביד שמאל, הדסים וערבות ביד ימין — ההפך מהמקובל', false],
  ],
};

/** שש תשובות ארוכות — המקסימום שהבונה מאפשר — עם שאלה של שלוש שורות. */
const Q6: SlideSpec = {
  id: 1,
  type: 'trivia',
  que: 'איזה מהמנהגים הבאים נהוג בליל הסדר כדי לעורר את סקרנות הילדים ולגרום להם לשאול שאלות על יציאת מצרים, לפי מה שמובא בהגדה?',
  answers: [
    ['מסירים את הקערה מהשולחן לפני שאוכלים, כדי שהילדים ישאלו למה', true],
    ['מחלקים לכל ילד ארבע כוסות של מיץ ענבים לפני הקידוש', false],
    ['קוראים את ההגדה כולה בעמידה, מתחילתה ועד סופה', false],
    ['מדליקים נר נוסף לכבוד אליהו הנביא בפתח הבית', false],
    ['אוכלים את האפיקומן בתחילת הסעודה ולא בסופה', false],
    ['שרים את «חד גדיא» לפני «מה נשתנה» ולא אחריו', false],
  ],
};

const MULTI: SlideSpec = {
  id: 1,
  type: 'multiselect',
  que: 'אילו מהבאים הם משבעת המינים שנשתבחה בהם ארץ ישראל?',
  answers: [
    ['רימון', true],
    ['תפוח', false],
    ['זית', true],
    ['אבטיח', false],
    ['תפוז', false],
    ['בננה', false],
  ],
};

const POLL: SlideSpec = {
  id: 1,
  type: 'poll',
  que: 'מה המאכל האהוב עליכם בסעודת החג?',
  answers: [
    ['דג גפילטע', false],
    ['קוגל ירושלמי', false],
    ['צימעס', false],
    ['עוף ממולא', false],
  ],
};

const IMAGE_SIDE: SlideSpec = {
  id: 1,
  type: 'trivia',
  que: 'איזה מבנה מופיע בתמונה?',
  src: IMAGES.questionImage,
  answers: [
    ['מגדל דוד', false],
    ['כיפת הסלע', true],
    ['בית הכנסת החורבה', false],
    ['הכותל המערבי', false],
  ],
};

const IMAGE_MODE: SlideSpec = {
  id: 1,
  type: 'trivia',
  que: 'שם פנימי — לא יוצג',
  queMode: 'image',
  src: IMAGES.questionImage,
  answers: [
    ['ירושלים', true],
    ['צפת', false],
    ['טבריה', false],
    ['חברון', false],
  ],
};

const IMAGE_ANSWERS: SlideSpec = {
  id: 1,
  type: 'ans_images',
  que: 'איזה מהפירות הוא הרימון?',
  answers: [
    [IMAGES.grapes, false],
    [IMAGES.pomegranate, true],
    [IMAGES.olives, false],
    [IMAGES.dates, false],
  ],
};

const SUBJECT: SlideSpec = {
  id: 1,
  type: 'subject',
  que: 'סבב שני: חגי תשרי\nבסבב הזה כל תשובה נכונה שווה כפול!\nהתכוננו — השאלה הבאה בעוד רגע',
  score: '',
};

/** טקסט ארוך לשקופית טקסט עם תמונה: הטקסט חייב להיכנס כולו בחצי המסך שלו. */
const SUBJECT_LONG =
  'וכעת נעשה עצירה מהמשחק ונאחל ברכת מזל טוב חמה לכל ילדי ימי ההולדת של החודש,\nנקבל אותם לקדמת הבמה במחיאות כפיים!\nיוסף, יהודית, דניאל ויעל\n\nנאחל לכולם שפע ברכות, אושר, בריאות ושמחה!\nאוהבים אתכם!';

/** מסך ההכרזה שלפני שאלת דאבל (הגרלת הווילה, villaDouble.ts). */
const DOUBLE_INTRO: SlideSpec = {
  id: 1,
  type: 'subject',
  que: 'שאלת דאבל',
  score: '',
  extra: { doubleIntro: { n: 3, of: 10, tickets: true } },
};

/** שאלת דאבל: ניקוד כפול (השרת קובע אותו), ונתוני ההשוואה מהארץ. */
const DOUBLE_Q: SlideSpec = {
  id: 2,
  type: 'trivia',
  que: 'באיזו שנה, לפי המקובל, נחנך מחדש בית המקדש בימי החשמונאים?',
  answers: [
    ['332 לפני הספירה', false],
    ['164 לפני הספירה', true],
    ['70 לספירה', false],
    ['586 לפני הספירה', false],
  ],
  score: 20,
  extra: {
    double: {
      n: 3,
      of: 10,
      poolId: 'gallery',
      tickets: true,
      stats: { families: 214, avg: 38, atLeast: [214, 190, 160, 131, 102, 77, 51, 30, 14, 5, 1] },
    },
  },
};

const FUNCTION: SlideSpec = {
  id: 1,
  type: 'function',
  score: '',
  fn: { action: 'players', players: { mode: 'remove', unit: 'percent', amount: 20, selection: 'bottom' } },
};

const BET: SlideSpec = {
  id: 1,
  type: 'bet',
  que: 'על כמה מהנקודות שלכם אתם מהמרים בשאלה הבאה?',
  score: '',
  time: 15,
  settings: { liveVoteCounts: true },
  answers: [
    ['בלי הימור', false],
    ['רבע מהנקודות', false],
    ['חצי מהנקודות', false],
    ['הכול על הכול', false],
  ],
  bet: {
    options: [{ kind: 'none' }, { kind: 'percent', value: 25 }, { kind: 'percent', value: 50 }, { kind: 'all' }],
    payout: 1,
    allowNegative: false,
  },
};

// ---------------------------------------------------------------------------
// עזרי רינדור — כמו GameHost
// ---------------------------------------------------------------------------

interface SlideViewOpts {
  timer?: TimerView | null;
  reveal: RevealState;
  players?: RailPlayer[];
  leaders?: RailPlayer[];
  roster?: RosterData;
  functionDetail?: string;
  groupRail?: GroupRailData | null;
}

/** SlideView + מונה השקופיות, כמו stage === 'playing' ב-GameHost. */
function playing(engine: GameEngine, opts: SlideViewOpts): ReactNode {
  const state = engine.getState();
  const roster = opts.roster ?? makeRoster(false);
  return (
    <>
      <SlideView
        engine={engine}
        state={state}
        timer={opts.timer ?? null}
        reveal={opts.reveal}
        players={opts.players ?? []}
        leaders={opts.leaders ?? []}
        functionStatus="sent"
        functionDetail={opts.functionDetail ?? ''}
        nameOf={nameOfFor(roster)}
        roster={roster}
        groupRail={opts.groupRail ?? null}
      />
      <span className="slide-counter" dir="ltr">
        {state.currentSlideIndex + 1}/{engine.getGame().questions.length}
      </span>
    </>
  );
}

/** מסך שאלה בזמן הצבעה. */
function votingScreen(
  ctx: GalleryContext,
  spec: SlideSpec,
  weights: number[],
  extra: { setting?: Record<string, unknown>; players?: RailPlayer[]; voters?: number } = {},
): BuiltScreen {
  const game = makeGame(ctx, [spec], extra.setting);
  const engine = engineAt(game, spec.id, 'voting', { votes: votesBy(weights, extra.voters ?? 23) });
  const n = game.questions[0]!.question.answers.length;
  return {
    game,
    node: playing(engine, {
      timer: midTimer(),
      reveal: revealVoting(n),
      players: extra.players ?? [],
    }),
  };
}

/** מסך שאלה אחרי חשיפת התשובה (results + revealCorrect). */
function revealScreen(
  ctx: GalleryContext,
  spec: SlideSpec,
  weights: number[],
  setting?: Record<string, unknown>,
  leaders: RailPlayer[] = railPlayers(5, 1),
): BuiltScreen {
  const game = makeGame(ctx, [spec], setting);
  const engine = engineAt(game, spec.id, 'results', { votes: votesBy(weights), scores: scoresFor(20) });
  const n = game.questions[0]!.question.answers.length;
  return { game, node: playing(engine, { reveal: revealDone(n), leaders }) };
}

/** שקופית בתוצאות + שכבה מעליה (overlay של GameHost). */
function withResults(
  ctx: GalleryContext,
  overlay: (engine: GameEngine, game: GameFile) => ReactNode,
  { setting, roster, scores = scoresFor(24) }: { setting?: Record<string, unknown>; roster?: RosterData; scores?: Record<string, number> } = {},
): BuiltScreen {
  const game = makeGame(ctx, [Q4], setting);
  const engine = engineAt(game, 1, 'results', { votes: votesBy([3, 9, 4, 2], 24), scores });
  return {
    game,
    node: (
      <>
        {playing(engine, { reveal: revealDone(4), leaders: railPlayers(5, 1), ...(roster ? { roster } : {}) })}
        {overlay(engine, game)}
      </>
    ),
  };
}

/** מסך «הדחה» אחרי שאלה, בדיוק כמו ב-GameHost (src/app/elimination.ts). */
const ELIM_OUT_NAMES = ['משה כהן', 'יוסף מזרחי', 'דוד ביטון', 'אברהם פרידמן', 'יעקב אוחיון', 'שמואל גולדברג', 'אהרון רוזנברג', 'יצחק וייס', 'בנימין קליין', 'מנחם שטרן', 'אליהו גבאי', 'נחום ברגר', 'חיים אלבז', 'מרדכי-יהושע בן-ציון אברמוביץ׳', 'זאב מרקוביץ'];
function elimView(over: Partial<EliminationView>): EliminationView {
  return { round: 4, eliminated: [], struckCount: 0, rescued: false, alive: 12, total: 30, winner: null, limit: 2, ...over };
}

const noop = () => undefined;

/** שאלת דאבל אחרי החשיפה, ומעליה «תוצאת הדאבל» בדיוק כמו ב-GameHost. */
function doubleResultScreen(ctx: GalleryContext, votes: Record<string, number>): BuiltScreen {
  const game = makeGame(ctx, [DOUBLE_INTRO, DOUBLE_Q]);
  const engine = engineAt(game, 2, 'results', { votes, scores: scoresFor(15) });
  const state = engine.getState();
  const view = doubleView(game, state.currentSlideIndex, state.votesBySlide);
  return {
    game,
    node: (
      <>
        {playing(engine, { reveal: revealDone(4), leaders: railPlayers(5, 1) })}
        {view !== null && <DoubleResultOverlay view={view} onClose={noop} />}
      </>
    ),
  };
}

/** פס הקבוצות בדיוק כמו ש-GameHost בונה אותו (src/app/groupRail.ts). 26 מחוברים. */
function railFor(engine: GameEngine, roster: RosterData, reveal: RevealState, categoryIndex = 0): GroupRailData | null {
  const state = engine.getState();
  return buildGroupRail({
    roster,
    categoryIndex,
    slide: engine.getCurrentSlide(),
    phase: state.phase,
    revealCorrect: reveal.revealCorrect,
    votes: state.phase === 'voting' ? engine.getLiveVoters() : (state.votesBySlide[state.currentSlideId] ?? null),
    scores: state.scores,
    answerTimes: state.answerTimes,
    present: presentPlayers(VOTER_IDS.slice(0, 26), state.scores, state.votesBySlide),
    gameType: engine.getGame().setting.gameType,
  });
}

/** מרשם עם עשר כיתות (ועוד סוג קבוצות שני) — לפס עם יותר קבוצות ממה שנכנס. */
function manyGroupsRoster(): RosterData {
  const base = makeRoster(true);
  const classes = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳', 'ח׳', 'ט׳', 'י׳'].map((l, i) => ({
    id: `c${i + 1}`,
    name: `כיתה ${l}`,
  }));
  const memberships: RosterData['memberships'] = {};
  VOTER_IDS.forEach((id, i) => {
    memberships[id] = { ...base.memberships[id], cat0: classes[i % classes.length]!.id };
  });
  return {
    ...base,
    categories: [{ id: 'cat0', name: 'כיתות', groups: classes }, ...base.categories],
    memberships,
  };
}

/** מסך שאלה במשחק עם קבוצות — עם הפס בצד, בשלב הנתון. */
function railScreen(
  ctx: GalleryContext,
  spec: SlideSpec,
  phase: DrivePhase,
  weights: number[],
  opts: { roster?: RosterData; categoryIndex?: number; voters?: string[] } = {},
): BuiltScreen {
  const game = makeGame(ctx, [spec]);
  const roster = opts.roster ?? makeRoster(true);
  const all = phase === 'showing' ? {} : votesBy(weights, 23);
  const votes =
    opts.voters === undefined ? all : Object.fromEntries(Object.entries(all).filter(([id]) => opts.voters!.includes(id)));
  const engine = engineAt(game, spec.id, phase, { votes, scores: scoresFor(24) });
  const n = game.questions[0]!.question.answers.length;
  const reveal = phase === 'results' ? revealDone(n) : revealVoting(n);
  return {
    game,
    node: playing(engine, {
      timer: phase === 'voting' ? midTimer() : null,
      reveal,
      roster,
      leaders: phase === 'results' ? railPlayers(5, 1) : [],
      groupRail: railFor(engine, roster, reveal, opts.categoryIndex),
    }),
  };
}

// ---------------------------------------------------------------------------
// המסכים
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// מסך המנצחים הסופי — כל סגנון בכמה מספרי מנצחים, אחרי שכולם נחשפו
// ---------------------------------------------------------------------------

const WINNERS_SHOTS: readonly (readonly [WinnersStyle, number])[] = [
  ['stage', 5],
  ['stage', 3],
  ['stage', 1],
  ['cards', 5],
  ['cards', 2],
  ['medals', 5],
  ['medals', 4],
];

function winnersShot(style: WinnersStyle, count: number): ScreenDef {
  return {
    id: `winners-${style}-${count}`,
    label: `מסך המנצחים «${WINNERS_STYLE_LABELS[style]}» — ${count === 1 ? 'מנצח אחד' : `${count} מנצחים`}`,
    // הכניסה (תאורה, כותרת) נמשכת כשתי שניות; המקומות עצמם כבר "נחתו"
    settleMs: 2600,
    build: (ctx) => {
      const game = makeGame(ctx, [Q4], { multiWinners: count, winnersStyle: style });
      const engine = engineAt(game, 1, 'showing', { scores: scoresFor(24) });
      return {
        game,
        node: <WinnersScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} revealed={count} />,
      };
    },
  };
}


// ---------------------------------------------------------------------------
// «פרסים באמצע המשחק» — הגרלה עם קופסת הפתעה, משימה ושאלת פרס, והפרס הסודי
// ---------------------------------------------------------------------------

function drawShot(ctx: GalleryContext, view: Partial<DrawView>): BuiltScreen {
  const game = makeGame(ctx, [Q4]);
  const full: DrawView = {
    style: 'names',
    playSound: false,
    prize: 'שובר של 100 ₪',
    total: 1,
    poolSize: 24,
    bonusPoints: 0,
    winners: [],
    spin: null,
    ...view,
  };
  return { game, node: <DrawScreen view={full} mainColor={game.setting.mainColor} secondaryColor={game.setting.secondaryColor} /> };
}

const PRIZE_BASE: PrizeQuestionView = {
  challenge: 'question',
  fastest: false,
  prize: 'שובר של 100 ₪',
  bonusPoints: 50,
  mystery: false,
  players: ['שרה לוי'],
  winners: null,
};

function prizeShot(ctx: GalleryContext, phase: 'voting' | 'results', view: Partial<PrizeQuestionView>): BuiltScreen {
  const built = phase === 'voting' ? votingScreen(ctx, Q4, [0, 1, 0, 0], { voters: 1 }) : revealScreen(ctx, Q4, [0, 1, 0, 0]);
  const v = { ...PRIZE_BASE, ...view };
  return {
    game: built.game,
    node: (
      <>
        {built.node}
        <PrizeBanner view={v} mainColor={built.game.setting.mainColor} secondaryColor={built.game.setting.secondaryColor} />
      </>
    ),
  };
}

const PRIZE_SHOTS: ScreenDef[] = [
  { id: 'draw-mystery', label: 'הגרלה — קופסת הפתעה לפני ההגרלה', build: (ctx) => drawShot(ctx, { mystery: true }) },
  {
    id: 'draw-mystery-won',
    label: 'הגרלה — קופסת הפתעה אחרי שהזוכה נחשף',
    settleMs: 1800,
    build: (ctx) => drawShot(ctx, { mystery: true, winners: [{ name: 'יוסי כהן', idLabel: '17' }] }),
  },
  {
    id: 'draw-mystery-image',
    label: 'הגרלה — הקופסה נפתחת אל תמונת הפרס',
    settleMs: 1800,
    build: (ctx) => drawShot(ctx, { mystery: true, prizeImage: prizeVoucher, winners: [{ name: 'יוסי כהן', idLabel: '17' }] }),
  },
  {
    id: 'draw-mystery-opening',
    label: 'הגרלה — הקופסה באמצע הפתיחה',
    settleMs: 650,
    build: (ctx) => drawShot(ctx, { mystery: true, prizeImage: prizeVoucher, winners: [{ name: 'יוסי כהן', idLabel: '17' }] }),
  },
  {
    id: 'draw-prize-image',
    label: 'הגרלה — תמונת פרס בלי קופסה',
    build: (ctx) => drawShot(ctx, { prizeImage: prizeVoucher }),
  },
  {
    id: 'draw-task',
    label: 'הגרלת משימה — הזוכה והמשימה',
    build: (ctx) =>
      drawShot(ctx, { challenge: 'task', task: 'לשיר בית אחד מ«מעוז צור»', prize: '', winners: [{ name: 'רחל אברהם', idLabel: '5' }] }),
  },
  {
    id: 'draw-question',
    label: 'שאלת פרס — ראש בראש, שני מוגרלים',
    build: (ctx) =>
      drawShot(ctx, {
        challenge: 'question',
        rule: 'fastest',
        total: 2,
        bonusPoints: 50,
        winners: [
          { name: 'שרה לוי', idLabel: '3' },
          { name: 'משה דוד', idLabel: '12' },
        ],
      }),
  },
  {
    id: 'draw-first',
    label: 'שאלת פרס — הראשון שעונה נכון (הכרזה)',
    build: (ctx) => drawShot(ctx, { challenge: 'first', total: 0, poolSize: 0, mystery: true, text: 'שאלת הפרס הגדולה מגיעה!' }),
  },
  { id: 'prize-voting', label: 'שאלת פרס — בזמן ההצבעה (עונה לבד)', build: (ctx) => prizeShot(ctx, 'voting', {}) },
  {
    id: 'prize-won',
    label: 'שאלת פרס — זכה (קופסת הפתעה נפתחת)',
    settleMs: 1200,
    build: (ctx) => prizeShot(ctx, 'results', { mystery: true, winners: ['שרה לוי'] }),
  },
  {
    id: 'prize-won-image',
    label: 'שאלת פרס — זכה, הקופסה נפתחת אל תמונת הפרס',
    settleMs: 1800,
    build: (ctx) => prizeShot(ctx, 'results', { mystery: true, prizeImage: prizeVoucher, winners: ['שרה לוי'] }),
  },
  {
    id: 'prize-lost',
    label: 'שאלת פרס — הפעם לא',
    settleMs: 800,
    build: (ctx) => prizeShot(ctx, 'results', { fastest: true, players: ['שרה לוי', 'משה דוד'], mystery: true, winners: [] }),
  },
  {
    id: 'winners-secret',
    label: 'מסך המנצחים — הפרס הסודי למקום הראשון',
    settleMs: 4800,
    build: (ctx) => {
      const game = makeGame(ctx, [Q4], { multiWinners: 3, secretPrize: 'סוף שבוע זוגי בצפון' });
      const engine = engineAt(game, 1, 'showing', { scores: scoresFor(24) });
      return { game, node: <WinnersScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} revealed={3} final /> };
    },
  },
];

export const SCREENS: ScreenDef[] = [
  {
    id: 'startup-loading',
    label: 'פתיחת המשחק — טעינת המדיה',
    build: (ctx) => ({
      game: makeGame(ctx, [Q4]),
      node: (
        <StartupOverlay
          logo={IMAGES.logo}
          preload={{ total: 50, loaded: 31, failed: 1, done: false }}
          retrying={false}
          countdown={null}
          countdownFrom={3}
          onStartAnyway={noop}
        />
      ),
    }),
  },
  {
    id: 'startup-countdown',
    label: 'פתיחת המשחק — ספירה לאחור',
    build: (ctx) => ({
      game: makeGame(ctx, [Q4]),
      node: (
        <StartupOverlay
          logo={IMAGES.logo}
          preload={{ total: 50, loaded: 50, failed: 0, done: true }}
          retrying={false}
          countdown={2}
          countdownFrom={3}
        />
      ),
    }),
  },
  {
    id: 'lobby',
    label: 'לובי (25 מחוברים)',
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      return { game, node: <LobbyScreen engine={engineAt(game, 1, 'showing')} players={railPlayers(25)} startHint /> };
    },
  },
  {
    id: 'lobby-join',
    label: 'לובי אונליין — חיוג + קוד + QR',
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      return {
        game,
        node: (
          <LobbyScreen
            engine={engineAt(game, 1, 'showing')}
            players={railPlayers(25)}
            qrUrl="https://example.com/join?room=2047"
            joinInfo={{ dial: JOIN_DIAL_DISPLAY, code: '2047' }}
            startHint
          />
        ),
      };
    },
  },
  { id: 'question-2', label: 'שאלה — 2 תשובות', build: (ctx) => votingScreen(ctx, Q2, [8, 15]) },
  { id: 'question-4', label: 'שאלה — 4 תשובות', build: (ctx) => votingScreen(ctx, Q4, [3, 11, 5, 4]) },
  {
    id: 'question-asked-by',
    label: 'שאלה ששלח אורח («שאלה של…»)',
    build: (ctx) => votingScreen(ctx, { ...Q4, askedBy: 'סבתא רחל' }, [3, 11, 5, 4]),
  },
  {
    id: 'question-8',
    label: 'שאלה — 8 תשובות ארוכות',
    build: (ctx) => votingScreen(ctx, Q8, [6, 3, 2, 3, 2, 3, 2, 2]),
  },
  {
    id: 'question-8-reveal',
    label: 'שאלה — 8 תשובות ארוכות, חשיפה',
    build: (ctx) => revealScreen(ctx, Q8, [6, 3, 2, 3, 2, 3, 2, 2]),
  },
  {
    id: 'question-6-banner',
    label: 'שאלה — 6 תשובות ארוכות, מונה חי ובאנר',
    build: (ctx) => ({
      ...votingScreen(ctx, { ...Q6, settings: { liveVoteCounts: true } }, [9, 4, 2, 3, 2, 3]),
      banner: true,
    }),
  },
  { id: 'question-image', label: 'שאלה עם תמונה', build: (ctx) => votingScreen(ctx, IMAGE_SIDE, [2, 12, 5, 4]) },
  {
    id: 'question-image-mode',
    label: 'שאלה שהיא תמונה (queMode image)',
    build: (ctx) => votingScreen(ctx, IMAGE_MODE, [12, 4, 4, 3]),
  },
  {
    id: 'question-image-mode-6',
    label: 'שאלה שהיא תמונה — 6 תשובות',
    build: (ctx) =>
      votingScreen(
        ctx,
        { ...IMAGE_MODE, answers: [...IMAGE_MODE.answers!, ['באר שבע', false], ['נצרת', false]] },
        [12, 4, 4, 3, 2, 1],
      ),
  },
  { id: 'image-answers', label: 'תשובות תמונה', build: (ctx) => votingScreen(ctx, IMAGE_ANSWERS, [4, 10, 5, 4]) },
  {
    id: 'image-answers-reveal',
    label: 'תשובות תמונה — חשיפה + מובילים',
    build: (ctx) => revealScreen(ctx, IMAGE_ANSWERS, [4, 10, 5, 4]),
  },
  { id: 'poll', label: 'סקר — עוגה אחרי חשיפה', build: (ctx) => revealScreen(ctx, POLL, [5, 9, 3, 7]) },
  {
    id: 'poll-no-type-label',
    label: 'סקר — בלי תווית סוג השאלה בראש המסך',
    build: (ctx) => revealScreen(ctx, POLL, [5, 9, 3, 7], { showQuestionTypeLabel: false }),
  },
  { id: 'rail-showing', label: 'קבוצות — פס בצד, לפני ההצבעה', build: (ctx) => railScreen(ctx, Q4, 'showing', []) },
  { id: 'rail-voting', label: 'קבוצות — כמה מכל קבוצה ענו', build: (ctx) => railScreen(ctx, Q4, 'voting', [3, 11, 5, 4]) },
  { id: 'rail-reveal', label: 'קבוצות — כמה מכל קבוצה צדקו', build: (ctx) => railScreen(ctx, Q4, 'results', [3, 11, 5, 4]) },
  { id: 'rail-poll', label: 'קבוצות — סקר, עוגה לכל קבוצה', build: (ctx) => railScreen(ctx, POLL, 'results', [5, 9, 3, 7]) },
  {
    id: 'rail-poll-live',
    label: 'קבוצות — סקר עם מונה חי',
    build: (ctx) => railScreen(ctx, { ...POLL, settings: { liveVoteCounts: true } }, 'voting', [5, 9, 3, 7]),
  },
  { id: 'rail-image', label: 'קבוצות — שאלה עם תמונה', build: (ctx) => railScreen(ctx, IMAGE_SIDE, 'voting', [2, 12, 5, 4]) },
  {
    id: 'rail-image-answers',
    label: 'קבוצות — תשובות תמונה בחשיפה',
    build: (ctx) => railScreen(ctx, IMAGE_ANSWERS, 'results', [4, 10, 5, 4]),
  },
  { id: 'rail-8', label: 'קבוצות — 8 תשובות ארוכות', build: (ctx) => railScreen(ctx, Q8, 'voting', [6, 3, 2, 3, 2, 3, 2, 2]) },
  {
    id: 'rail-many',
    label: 'קבוצות — עשר כיתות (8 בפס)',
    build: (ctx) => railScreen(ctx, Q4, 'results', [3, 11, 5, 4], { roster: manyGroupsRoster() }),
  },
  {
    id: 'rail-restricted',
    label: 'קבוצות — שאלה לקבוצה אחת',
    build: (ctx) =>
      railScreen(
        ctx,
        { ...Q4, settings: { groupRestriction: { active: true, groupName: GROUP_LIST[1]!.name } } },
        'voting',
        [3, 11, 5, 4],
        { voters: VOTER_IDS.filter((_, i) => i % GROUP_LIST.length === 1) },
      ),
  },
  { id: 'multiselect', label: 'בחירה מרובה — חשיפה', build: (ctx) => revealScreen(ctx, MULTI, [8, 2, 6, 3, 2, 2]) },
  { id: 'question-reveal', label: 'חשיפת תשובה + מובילים', build: (ctx) => revealScreen(ctx, Q4, [3, 11, 5, 4]) },
  {
    id: 'first-clicker-winner',
    label: 'הראשון שעונה מנצח — הזוכה ונקודותיו',
    build: (ctx) => revealScreen(ctx, Q4, [3, 11, 5, 4], undefined, [{ ...railPlayers(1, 1)[0]!, points: 640 }]),
  },
  {
    id: 'question-flyers-plain',
    label: 'שמות מצביעים — טקסט',
    build: (ctx) => votingScreen(ctx, Q4, [3, 11, 5, 4], { players: railPlayers(7, 3) }),
  },
  {
    id: 'question-flyers-bubble',
    label: 'שמות מצביעים — בועה',
    build: (ctx) =>
      votingScreen(ctx, Q4, [3, 11, 5, 4], { players: railPlayers(7, 3), setting: { voterNameStyle: 'bubble' } }),
  },
  {
    id: 'question-countdown-descending',
    label: 'ניקוד יורד',
    build: (ctx) =>
      votingScreen(ctx, { ...Q4, settings: { descendingScore: { active: true, maxScore: 1000 } } }, [3, 11, 5, 4]),
  },
  {
    id: 'subject',
    label: 'שקופית טקסט',
    build: (ctx) => {
      const game = makeGame(ctx, [SUBJECT]);
      return { game, node: playing(engineAt(game, 1, 'showing'), { reveal: revealVoting(0) }) };
    },
  },
  {
    id: 'subject-image',
    label: 'שקופית טקסט עם תמונה',
    build: (ctx) => {
      const game = makeGame(ctx, [{ ...SUBJECT, que: SUBJECT_LONG, src: IMAGES.questionImage }]);
      return { game, node: playing(engineAt(game, 1, 'showing'), { reveal: revealVoting(0) }) };
    },
  },
  {
    id: 'function',
    label: 'שקופית פונקציה',
    build: (ctx) => {
      const game = makeGame(ctx, [FUNCTION]);
      return {
        game,
        node: playing(engineAt(game, 1, 'showing'), {
          reveal: revealVoting(0),
          functionDetail: '✓ 5 משתתפים הוסרו מהמשחק',
        }),
      };
    },
  },
  {
    id: 'bet',
    label: 'שקופית הימור',
    build: (ctx) => {
      const game = makeGame(ctx, [BET, { ...Q4, id: 2 }]);
      const engine = engineAt(game, 1, 'voting', { votes: votesBy([4, 7, 6, 3], 20), scores: scoresFor(24) });
      return { game, node: playing(engine, { timer: midTimer(15, 8.2), reveal: revealVoting(4) }) };
    },
  },
  {
    id: 'bet-results',
    label: 'תוצאות ההימור',
    settleMs: 1800,
    build: (ctx) => {
      const game = makeGame(ctx, [BET, { ...Q4, id: 2 }]);
      const engine = engineAt(game, 1, 'results', { votes: votesBy([4, 7, 6, 3], 20), scores: scoresFor(24) });
      engine.dispatch({ type: 'ADVANCE' }); // לשאלה המנוקדת שמכריעה את ההימור
      driveSlide(engine, 'results', votesBy([3, 11, 5, 4], 24));
      const roster = makeRoster(false);
      const state = engine.getState();
      return {
        game,
        node: (
          <>
            {playing(engine, { reveal: revealDone(4), leaders: railPlayers(5, 1) })}
            <BetResultsOverlay
              outcomes={state.betOutcomes[state.currentSlideId] ?? {}}
              nameOf={nameOfFor(roster)}
              title={BET.que ?? ''}
              onClose={noop}
            />
          </>
        ),
      };
    },
  },
  {
    id: 'correct-list',
    label: 'כל מי שענה נכון (מעטים)',
    settleMs: 1200,
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      const engine = engineAt(game, 1, 'results', { votes: votesBy([2, 6, 1, 1], 10) });
      return {
        game,
        node: (
          <>
            {playing(engine, { reveal: revealDone(4), leaders: railPlayers(5) })}
            <CorrectListOverlay ids={VOTER_IDS.slice(0, 6)} nameOf={nameOfFor(makeRoster(false))} onClose={noop} />
          </>
        ),
      };
    },
  },
  {
    id: 'correct-list-many',
    label: 'כל מי שענה נכון (הרבה)',
    settleMs: 2400,
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      const engine = engineAt(game, 1, 'results', { votes: votesBy([4, 30, 3, 3], 40) });
      return {
        game,
        node: (
          <>
            {playing(engine, { reveal: revealDone(4), leaders: railPlayers(5) })}
            <CorrectListOverlay ids={VOTER_IDS} nameOf={nameOfFor(makeRoster(false))} onClose={noop} />
          </>
        ),
      };
    },
  },
  {
    id: 'double-intro',
    label: 'שאלת דאבל — מסך ההכרזה',
    settleMs: 1200,
    build: (ctx) => {
      const game = makeGame(ctx, [DOUBLE_INTRO, DOUBLE_Q]);
      return { game, node: playing(engineAt(game, 1, 'showing'), { reveal: revealVoting(0) }) };
    },
  },
  {
    id: 'double-question',
    label: 'שאלת דאבל — בזמן ההצבעה',
    build: (ctx) => {
      const game = makeGame(ctx, [DOUBLE_INTRO, DOUBLE_Q]);
      const engine = engineAt(game, 2, 'voting', { votes: votesBy([5, 9, 4, 3], 21) });
      return { game, node: playing(engine, { timer: midTimer(), reveal: revealVoting(4) }) };
    },
  },
  {
    id: 'double-result',
    label: 'תוצאת הדאבל',
    settleMs: 2200,
    build: (ctx) => doubleResultScreen(ctx, votesBy([3, 9, 4, 2], 15)),
  },
  {
    id: 'double-result-small',
    label: 'תוצאת הדאבל — הפעלה קטנה (נספרת גם היא)',
    settleMs: 2200,
    build: (ctx) => doubleResultScreen(ctx, votesBy([1, 2, 1], 3)),
  },
  {
    id: 'elimination-intro',
    label: 'הדחה — מסך הכללים לפני השאלה הראשונה',
    build: (ctx) => withResults(ctx, () => <EliminationIntro limit={2} onClose={noop} />),
  },
  {
    id: 'elimination-out',
    label: 'הדחה — יצאו מהמשחק (3)',
    settleMs: 1200,
    build: (ctx) =>
      withResults(ctx, () => (
        <EliminationOverlay view={elimView({ eliminated: ELIM_OUT_NAMES.slice(0, 3), struckCount: 5 })} onClose={noop} />
      )),
  },
  {
    id: 'elimination-out-many',
    label: 'הדחה — יצאו רבים בבת אחת',
    settleMs: 1800,
    build: (ctx) =>
      withResults(ctx, () => (
        <EliminationOverlay view={elimView({ eliminated: ELIM_OUT_NAMES, alive: 9, total: 40 })} onClose={noop} />
      )),
  },
  {
    id: 'elimination-rescued',
    label: 'הדחה — כולם טעו, אף אחד לא יוצא',
    build: (ctx) => withResults(ctx, () => <EliminationOverlay view={elimView({ rescued: true, alive: 4 })} onClose={noop} />),
  },
  {
    id: 'elimination-winner',
    label: 'הדחה — נשאר אחרון במשחק',
    settleMs: 1200,
    build: (ctx) =>
      withResults(ctx, () => (
        <EliminationOverlay
          view={elimView({ eliminated: ['יוסף מזרחי'], alive: 1, winner: 'מרדכי-יהושע בן-ציון אברמוביץ׳' })}
          onClose={noop}
        />
      )),
  },
  {
    id: 'elimination-badge',
    label: 'הדחה — תג «נשארו» בזמן השאלה',
    build: (ctx) => withResults(ctx, () => <EliminationBadge alive={12} total={30} limit={2} />),
  },
  {
    id: 'votes-breakdown',
    label: 'פירוט הצבעות',
    build: (ctx) =>
      withResults(ctx, (engine) => {
        const state = engine.getState();
        return (
          <VotesBreakdown
            slide={engine.getCurrentSlide()}
            votes={state.votesBySlide[state.currentSlideId] ?? {}}
            nameOf={nameOfFor(makeRoster(false))}
            ansIsNumber={false}
            onClose={noop}
          />
        );
      }),
  },
  {
    id: 'leaderboard',
    label: 'טבלת מובילים (8)',
    build: (ctx) =>
      withResults(ctx, (engine) => (
        <div className="leaders-overlay">
          <WinnersListScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} roster={makeRoster(false)} />
        </div>
      )),
  },
  {
    id: 'leaderboard-10',
    label: 'טבלת מובילים (10)',
    build: (ctx) =>
      withResults(
        ctx,
        (engine) => (
          <div className="leaders-overlay">
            <WinnersListScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} roster={makeRoster(false)} />
          </div>
        ),
        { setting: { winnersListCount: 10 } },
      ),
  },
  {
    id: 'leaderboard-groups',
    label: 'טבלת מובילים + קבוצות',
    build: (ctx) => {
      const roster = makeRoster(true);
      return withResults(
        ctx,
        (engine) => (
          <div className="leaders-overlay">
            <WinnersListScreen engine={engine} nameOf={nameOfFor(roster)} roster={roster} groupBonus={{ g3: 15 }} />
          </div>
        ),
        { roster },
      );
    },
  },
  {
    id: 'leaderboard-groups-10',
    label: 'טבלת מובילים (10) + קבוצות',
    build: (ctx) => {
      const roster = makeRoster(true);
      return withResults(
        ctx,
        (engine) => (
          <div className="leaders-overlay">
            <WinnersListScreen engine={engine} nameOf={nameOfFor(roster)} roster={roster} groupBonus={{ g3: 15 }} />
          </div>
        ),
        { roster, setting: { winnersListCount: 10 } },
      );
    },
  },
  {
    id: 'group-standings',
    label: 'דירוג הקבוצות',
    build: (ctx) => {
      const roster = makeRoster(true);
      return withResults(
        ctx,
        (engine) => {
          const state = engine.getState();
          return (
            <GroupStandingsOverlay
              roster={roster}
              scores={state.scores}
              answerTimes={state.answerTimes}
              nameOf={nameOfFor(roster)}
              categoryIndex={0}
              groupBonus={{ g3: 15 }}
              onClose={noop}
            />
          );
        },
        { roster },
      );
    },
  },
  ...WINNERS_SHOTS.map(([style, count]) => winnersShot(style, count)),
  ...PRIZE_SHOTS,
  {
    id: 'winners-slide',
    label: 'מסך המנצחים — שקופית «מסך» באמצע המשחק (כולם יחד)',
    settleMs: 3600,
    build: (ctx) => {
      const game = makeGame(ctx, [Q4], { multiWinners: 4 });
      const engine = engineAt(game, 1, 'showing', { scores: scoresFor(24) });
      return { game, node: <WinnersScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} /> };
    },
  },
  {
    id: 'winners-empty',
    label: 'מסך המנצחים — אין משתתפים עם ניקוד',
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      const engine = engineAt(game, 1, 'showing');
      return { game, node: <WinnersScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} revealed={0} /> };
    },
  },
  {
    id: 'winners-groups',
    label: 'מסך המנצחים + דירוג הקבוצות (מקש 4)',
    settleMs: 1500,
    build: (ctx) => {
      const roster = makeRoster(true);
      const game = makeGame(ctx, [Q4]);
      const engine = engineAt(game, 1, 'showing', { scores: scoresFor(24) });
      const state = engine.getState();
      return {
        game,
        node: (
          <>
            <WinnersScreen engine={engine} nameOf={nameOfFor(roster)} revealed={0} covered />
            <GroupStandingsOverlay
              roster={roster}
              scores={state.scores}
              answerTimes={state.answerTimes}
              nameOf={nameOfFor(roster)}
              categoryIndex={0}
              onClose={noop}
            />
          </>
        ),
      };
    },
  },
  {
    id: 'all-scores',
    label: 'הניקוד של כל המשתתפים',
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      const engine = engineAt(game, 1, 'showing', { scores: scoresFor(24) });
      return { game, node: <AllScoresScreen engine={engine} nameOf={nameOfFor(makeRoster(false))} /> };
    },
  },
  {
    id: 'raffle',
    label: 'הגרלה — זוכה',
    build: (ctx) => {
      const winner = { id: VOTER_IDS[6]!, name: 'אברהם פרידמן' };
      return withResults(ctx, () => <RaffleOverlay entries={[winner]} winner={winner} onClose={noop} />);
    },
  },
  {
    id: 'snakes-ladders',
    label: 'סולמות וחבלים קבוצתי',
    settleMs: 3400,
    build: (ctx) => {
      const roster = makeRoster(true);
      // שני סבבים קודמים + הסבב הנוכחי, כמו שהלוח נבנה במשחק
      let board = EMPTY_BOARD;
      const rounds = [votesBy([5, 9, 4, 6], 30), votesBy([2, 20, 4, 4], 30), votesBy([9, 9, 6, 6], 30)];
      rounds.forEach((votes, i) => {
        board = playRound({
          roster,
          categoryId: 'cat1',
          votes,
          correctAnswerIds: [2],
          progression: 'percent',
          seed: i + 1,
          board,
        });
      });
      return withResults(
        ctx,
        () => <SnakesLaddersBoard board={board} groups={GROUP_LIST} progression="percent" onClose={noop} />,
        { setting: { gameType: 'snakes_ladders_team' }, roster },
      );
    },
  },
  {
    id: 'snakes-ladders-second',
    label: 'סולמות וחבלים — קבוצה שנייה מגיעה לסוף',
    settleMs: 5200,
    build: (ctx) => {
      const roster = makeRoster(true);
      // קבוצה 1 כבר סיימה; קבוצה 2 על משבצת 29 ועונה הכי טוב — מגיעה שנייה.
      const before = { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE, g2: BOARD_SIZE - 1, g3: 11, g4: 6 }, finishOrder: ['g1'] };
      const board = playRound({
        roster,
        categoryId: 'cat1',
        votes: votesBy([4, 9, 3, 2], 30),
        correctAnswerIds: [2],
        progression: 'percent',
        seed: 7,
        board: before,
      });
      return withResults(
        ctx,
        () => <SnakesLaddersBoard board={board} groups={GROUP_LIST} progression="percent" onClose={noop} />,
        { setting: { gameType: 'snakes_ladders_team' }, roster },
      );
    },
  },
  {
    id: 'snakes-finale',
    label: 'סולמות וחבלים — תוצאות המרוץ (תחילת מסך המנצחים)',
    build: (ctx) => {
      const roster = makeRoster(true);
      const board = { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE, g2: BOARD_SIZE, g3: 17, g4: 9 }, finishOrder: ['g2', 'g1'] };
      const game = makeGame(ctx, [Q4]);
      return {
        game,
        node: <SnakesLaddersFinale standings={boardStandings(roster, 'cat1', board)} groups={GROUP_LIST} onClose={noop} />,
      };
    },
  },
  {
    id: 'conquest-board',
    label: 'כיבוש שטחים — המפה אחרי שאלה',
    settleMs: 2400,
    build: (ctx) => {
      const roster = makeRoster(true);
      const settings = normalizeConquest({ attack: 'above_average' });
      let state = emptyConquest(24);
      const rounds = [votesBy([5, 9, 4, 6], 30), votesBy([2, 20, 4, 4], 30), votesBy([9, 9, 6, 6], 30), votesBy([3, 25, 1, 1], 30)];
      rounds.forEach((votes, i) => {
        state = playConquestRound({ roster, categoryId: 'cat1', votes, correctAnswerIds: [2], settings, seed: i + 1, state });
      });
      return withResults(ctx, () => <ConquestBoard state={state} groups={GROUP_LIST} onClose={noop} />, {
        setting: { gameType: 'conquest_team' },
        roster,
      });
    },
  },
  {
    id: 'conquest-finale',
    label: 'כיבוש שטחים — תוצאות הכיבוש (תחילת מסך המנצחים)',
    build: (ctx) => {
      const roster = makeRoster(true);
      const settings = normalizeConquest({});
      let state = emptyConquest(24);
      for (let i = 0; i < 8; i++)
        state = playConquestRound({
          roster,
          categoryId: 'cat1',
          votes: votesBy(i % 3 === 0 ? [2, 20, 4, 4] : [9, 9, 6, 6], 30),
          correctAnswerIds: [2],
          settings,
          seed: i + 1,
          state,
        });
      const game = makeGame(ctx, [Q4]);
      return {
        game,
        node: (
          <ConquestFinale standings={conquestStandings(roster, 'cat1', state)} groups={GROUP_LIST} size={24} onClose={noop} />
        ),
      };
    },
  },
  {
    id: 'snakes-connect',
    label: 'סולמות וחבלים — הצטרפות לקבוצות בפתיחה',
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      return {
        game,
        node: (
          <>
            <LobbyScreen engine={engineAt(game, 1, 'showing')} players={railPlayers(25)} />
            <GroupConnectScreen
              categoryName="חנוכה במשפחה"
              groups={GROUP_LIST}
              counts={{ g1: 4, g2: 6, g3: 3, g4: 5 }}
              total={18}
              hint="רווח כשכולם בחרו · מי שלא יבחר ישובץ לבד לקבוצה הקטנה"
              onReset={noop}
              onClose={noop}
            />
          </>
        ),
      };
    },
  },
  {
    id: 'group-connect',
    label: 'התחברות לקבוצות',
    build: (ctx) => {
      const game = makeGame(ctx, [Q4]);
      return {
        game,
        node: (
          <>
            <LobbyScreen engine={engineAt(game, 1, 'showing')} players={railPlayers(25)} />
            <GroupConnectScreen
              categoryName="שבטים"
              groups={GROUP_LIST}
              counts={{ g1: 8, g2: 7, g3: 5, g4: 6 }}
              total={26}
              onReset={noop}
              onClose={noop}
            />
          </>
        ),
      };
    },
  },
  {
    id: 'join-banner',
    label: 'באנר הצטרפות עליון',
    build: (ctx) => ({ ...votingScreen(ctx, Q4, [3, 11, 5, 4]), banner: true }),
  },
];

export function findScreen(id: string): ScreenDef | undefined {
  return SCREENS.find((s) => s.id === id);
}
