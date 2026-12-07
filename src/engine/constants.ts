import { BallColor } from './types';

// Official WPBSA 11ft 8.5in x 5ft 10in (3569mm x 1778mm) playing surface
// Scale: 1400 units = 3569mm (0.39227 units/mm)
export const TABLE_WIDTH = 1400;
export const TABLE_HEIGHT = 698;
export const CUSHION_THICKNESS = 48;

// Official WPBSA ball diameter: 52.5mm -> 20.6 units (radius 10.3)
export const BALL_RADIUS = 10.3;
export const BALL_DIAMETER = BALL_RADIUS * 2;

// Baulk line (29 in = 736.6mm -> 289 units) and D-zone (11.5 in = 292.1mm -> 114.6 units)
export const BAULK_X = 289;
export const D_RADIUS = 115;
export const D_CENTER_Y = TABLE_HEIGHT / 2;

// International pocket openings: Corner ~86mm (33.8 units), Middle ~97mm (38.0 units)
export const CORNER_POCKET_RADIUS = 17;
export const MIDDLE_POCKET_RADIUS = 19;

// Angled cushion & pocket jaw geometry shared by physics and renderer
export const CORNER_CUT = 26;
export const CORNER_THROAT_IN = 14;
export const CORNER_THROAT_OUT = -10;
export const MID_CUT = 24;
export const MID_THROAT_HALF = 19;
export const MID_THROAT_DEPTH = -18;

export interface Pocket {
  id: string;
  x: number;
  y: number;
  radius: number;
  isMiddle: boolean;
}

export const POCKETS: Pocket[] = [
  { id: 'tl', x: -1, y: -1, radius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'tr', x: TABLE_WIDTH + 1, y: -1, radius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'bl', x: -1, y: TABLE_HEIGHT + 1, radius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'br', x: TABLE_WIDTH + 1, y: TABLE_HEIGHT + 1, radius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'tm', x: TABLE_WIDTH / 2, y: -6, radius: MIDDLE_POCKET_RADIUS, isMiddle: true },
  { id: 'bm', x: TABLE_WIDTH / 2, y: TABLE_HEIGHT + 6, radius: MIDDLE_POCKET_RADIUS, isMiddle: true },
];

export const BALL_VALUES: Record<BallColor, number> = {
  cue: 0,
  red: 1,
  yellow: 2,
  green: 3,
  brown: 4,
  blue: 5,
  pink: 6,
  black: 7,
};

export type ObjectColor = Exclude<BallColor, 'cue' | 'red'>;

export const ORDERED_COLORS: ObjectColor[] = [
  'yellow',
  'green',
  'brown',
  'blue',
  'pink',
  'black',
];

// Official respotting priority: highest value first
export const RESPOT_PRIORITY: ObjectColor[] = [
  'black',
  'pink',
  'blue',
  'brown',
  'green',
  'yellow',
];

export interface SpotCoord {
  x: number;
  y: number;
}

export const COLOR_SPOTS: Record<Exclude<BallColor, 'cue' | 'red'>, SpotCoord> = {
  yellow: { x: BAULK_X, y: D_CENTER_Y + D_RADIUS },
  green: { x: BAULK_X, y: D_CENTER_Y - D_RADIUS },
  brown: { x: BAULK_X, y: D_CENTER_Y },
  blue: { x: TABLE_WIDTH / 2, y: D_CENTER_Y },
  pink: { x: 1050, y: D_CENTER_Y },
  black: { x: 1273, y: D_CENTER_Y },
};

export const DEFAULT_CUE_SPOT: SpotCoord = {
  x: BAULK_X - 55,
  y: D_CENTER_Y + 35,
};

export const BALL_HEX_COLORS: Record<BallColor, { fill: string; highlight: string; label: string }> = {
  cue: { fill: '#f8fafc', highlight: '#ffffff', label: 'Cue' },
  red: { fill: '#dc2626', highlight: '#fca5a5', label: 'Red' },
  yellow: { fill: '#eab308', highlight: '#fef08a', label: 'Yellow' },
  green: { fill: '#16a34a', highlight: '#86efac', label: 'Green' },
  brown: { fill: '#78350f', highlight: '#d97706', label: 'Brown' },
  blue: { fill: '#2563eb', highlight: '#93c5fd', label: 'Blue' },
  pink: { fill: '#ec4899', highlight: '#fbcfe8', label: 'Pink' },
  black: { fill: '#18181b', highlight: '#71717a', label: 'Black' },
};

// Physics tuning (units: table units/60Hz tick; 1400 units = 3569mm)
export const SUBSTEPS = 10;
export const ROLLING_DECEL = 0.058;
export const SLIDE_TO_ROLL_RATE = 0.72;
export const AIR_DAMPING = 0.999;
export const MIN_SPEED_THRESHOLD = 0.05;
export const RESTITUTION_BALL = 0.95;
export const RESTITUTION_CUSHION = 0.82;
export const MAX_SHOT_SPEED = 46;

// Phase 2: Cue-tip spin limits, decay & Coulomb cushion friction
export const MAX_TIP_OFFSET = 0.72;
export const SPIN_Z_DECEL = 0.06;
export const CUSHION_FRICTION = 0.22;

// Phase 4: Ball-to-ball tangential friction (throw) & iterative solver
export const BALL_CONTACT_FRICTION = 0.06;
export const BALL_SOLVER_ITERATIONS = 4;
