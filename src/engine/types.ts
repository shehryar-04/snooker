export type BallColor =
  | 'cue'
  | 'red'
  | 'yellow'
  | 'green'
  | 'brown'
  | 'blue'
  | 'pink'
  | 'black';

export interface Ball {
  id: string;
  color: BallColor;
  value: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rollX?: number;
  rollY?: number;
  /** Vertical-axis side spin (R * omega_z) in table units/frame; + = right English */
  spinZ?: number;
  potted: boolean;
}

export interface CueTipOffset {
  /** Side spin offset in [-MAX_TIP_OFFSET, +MAX_TIP_OFFSET]; - = left, + = right */
  x: number;
  /** Vertical spin offset in [-MAX_TIP_OFFSET, +MAX_TIP_OFFSET]; + = topspin, - = backspin */
  y: number;
}

export type GameMode = 'practice' | 'local2p';
export type RackVariant = 'full15' | 'sixReds';

export type TargetPhase =
  | 'red'
  | 'color_after_red'
  | 'colors_in_order'
  | 'respotted_black';

export interface PlayerState {
  name: string;
  score: number;
  currentBreak: number;
  highestBreak: number;
  foulsCommitted: number;
}

export interface GameSettings {
  mode: GameMode;
  variant: RackVariant;
  foulAndMissEnabled: boolean;
  showAimGuide: boolean;
}

export interface ShotTelemetry {
  firstHitColor: BallColor | null;
  firstHitBallId: string | null;
  pottedBalls: Ball[];
  cuePotted: boolean;
  ballsOffTable: BallColor[];
  cushionContacts: number;
  touchingBallIdsAtStart: string[];
  touchingBallMoved: boolean;
}

export interface GameSnapshot {
  balls: Ball[];
  players: [PlayerState, PlayerState];
  currentPlayerIndex: 0 | 1;
  phase: TargetPhase;
  nextColorIndex: number;
  ballInHand: boolean;
  freeBallAvailable: boolean;
  nominatedFreeBall: BallColor | null;
  isBreakOff: boolean;
  consecutiveMisses: number;
}

export interface MissDecisionState {
  pending: boolean;
  offenderIndex: 0 | 1;
  foulPoints: number;
  reason: string;
  snapshotBeforeShot: GameSnapshot;
}

export interface FrameResult {
  winnerIndex: 0 | 1 | null; // null if tie (triggers respotted black) or practice complete
  reason: string;
  conceded: boolean;
}

export interface GameState {
  settings: GameSettings;
  balls: Ball[];
  players: [PlayerState, PlayerState];
  currentPlayerIndex: 0 | 1;
  phase: TargetPhase;
  /** Index into ORDERED_COLORS (0=yellow .. 5=black) when phase === 'colors_in_order' */
  nextColorIndex: number;
  ballInHand: boolean;
  freeBallAvailable: boolean;
  nominatedFreeBall: BallColor | null;
  isSnookered: boolean;
  touchingBallIds: string[];
  isBreakOff: boolean;
  shotInProgress: boolean;
  consecutiveMisses: number;
  missDecision: MissDecisionState | null;
  frameOver: FrameResult | null;
  lastEventMessage: string;
  lastFoulMessage: string | null;
}
