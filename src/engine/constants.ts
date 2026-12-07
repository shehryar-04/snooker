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

// Angled cushion & curved pocket jaw geometry shared by physics and renderer
export const CORNER_CUT = 26;
export const CORNER_THROAT_IN = 14;
export const CORNER_THROAT_OUT = -10;
export const MID_CUT = 24;
export const MID_THROAT_HALF = 19;
export const MID_THROAT_DEPTH = -18;

function sampleQuadCurve(
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  bx: number,
  by: number,
  steps = 6
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * ax + 2 * u * t * cx + t * t * bx,
      u * u * ay + 2 * u * t * cy + t * t * by,
    ]);
  }
  return pts;
}

export interface RailPolygon {
  /** Ordered points along the active playing-surface & curved pocket-jaw boundary */
  face: [number, number][];
  /** Back-edge points closing the rail polygon for 3D extrusion */
  back: [number, number][];
}

/**
 * Generates the 6 cushion rail polygons with smooth curved international pocket jaws.
 * Both physics collision segments and 3D extruded cushion meshes use this exact geometry.
 */
export function getTableRailPolygons(): RailPolygon[] {
  const railDepth = 18;
  const midX = TABLE_WIDTH / 2;
  const cCurve = 12; // Curve length along rail at corner pockets
  const mCurve = 11; // Curve length along rail at middle pockets

  // Helper to build a curved corner jaw from throat -> rail
  const cornerJawToRail = (
    tx: number,
    ty: number,
    cx: number,
    cy: number,
    rx: number,
    ry: number
  ): [number, number][] => {
    const dx = tx - cx;
    const dy = ty - cy;
    const len = Math.hypot(dx, dy) || 1;
    const bx = cx + (dx / len) * Math.min(len * 0.7, cCurve);
    const by = cy + (dy / len) * Math.min(len * 0.7, cCurve);
    return [[tx, ty], ...sampleQuadCurve(bx, by, cx, cy, rx, ry, 6)];
  };

  // Helper to build a curved corner jaw from rail -> throat
  const railToCornerJaw = (
    rx: number,
    ry: number,
    cx: number,
    cy: number,
    tx: number,
    ty: number
  ): [number, number][] => {
    const dx = tx - cx;
    const dy = ty - cy;
    const len = Math.hypot(dx, dy) || 1;
    const bx = cx + (dx / len) * Math.min(len * 0.7, cCurve);
    const by = cy + (dy / len) * Math.min(len * 0.7, cCurve);
    return [...sampleQuadCurve(rx, ry, cx, cy, bx, by, 6), [tx, ty]];
  };

  // Helper for middle pocket jaw curve
  const railToMidJaw = (
    rx: number,
    ry: number,
    cx: number,
    cy: number,
    tx: number,
    ty: number
  ): [number, number][] => {
    const dx = tx - cx;
    const dy = ty - cy;
    const len = Math.hypot(dx, dy) || 1;
    const bx = cx + (dx / len) * Math.min(len * 0.65, mCurve);
    const by = cy + (dy / len) * Math.min(len * 0.65, mCurve);
    return [...sampleQuadCurve(rx, ry, cx, cy, bx, by, 6), [tx, ty]];
  };

  const midJawToRail = (
    tx: number,
    ty: number,
    cx: number,
    cy: number,
    rx: number,
    ry: number
  ): [number, number][] => {
    const dx = tx - cx;
    const dy = ty - cy;
    const len = Math.hypot(dx, dy) || 1;
    const bx = cx + (dx / len) * Math.min(len * 0.65, mCurve);
    const by = cy + (dy / len) * Math.min(len * 0.65, mCurve);
    return [[tx, ty], ...sampleQuadCurve(bx, by, cx, cy, rx, ry, 6)];
  };

  return [
    // 1. Top-left cushion
    {
      face: [
        ...cornerJawToRail(CORNER_THROAT_IN, CORNER_THROAT_OUT, CORNER_CUT, 0, CORNER_CUT + cCurve, 0),
        ...railToMidJaw(midX - MID_CUT - mCurve, 0, midX - MID_CUT, 0, midX - MID_THROAT_HALF, MID_THROAT_DEPTH),
      ],
      back: [
        [midX - MID_THROAT_HALF, -railDepth],
        [CORNER_THROAT_IN, CORNER_THROAT_OUT - 8],
      ],
    },
    // 2. Top-right cushion
    {
      face: [
        ...midJawToRail(midX + MID_THROAT_HALF, MID_THROAT_DEPTH, midX + MID_CUT, 0, midX + MID_CUT + mCurve, 0),
        ...railToCornerJaw(TABLE_WIDTH - CORNER_CUT - cCurve, 0, TABLE_WIDTH - CORNER_CUT, 0, TABLE_WIDTH - CORNER_THROAT_IN, CORNER_THROAT_OUT),
      ],
      back: [
        [TABLE_WIDTH - CORNER_THROAT_IN, CORNER_THROAT_OUT - 8],
        [midX + MID_THROAT_HALF, -railDepth],
      ],
    },
    // 3. Bottom-left cushion
    {
      face: [
        ...cornerJawToRail(CORNER_THROAT_IN, TABLE_HEIGHT - CORNER_THROAT_OUT, CORNER_CUT, TABLE_HEIGHT, CORNER_CUT + cCurve, TABLE_HEIGHT),
        ...railToMidJaw(midX - MID_CUT - mCurve, TABLE_HEIGHT, midX - MID_CUT, TABLE_HEIGHT, midX - MID_THROAT_HALF, TABLE_HEIGHT - MID_THROAT_DEPTH),
      ],
      back: [
        [midX - MID_THROAT_HALF, TABLE_HEIGHT + railDepth],
        [CORNER_THROAT_IN, TABLE_HEIGHT - CORNER_THROAT_OUT + 8],
      ],
    },
    // 4. Bottom-right cushion
    {
      face: [
        ...midJawToRail(midX + MID_THROAT_HALF, TABLE_HEIGHT - MID_THROAT_DEPTH, midX + MID_CUT, TABLE_HEIGHT, midX + MID_CUT + mCurve, TABLE_HEIGHT),
        ...railToCornerJaw(TABLE_WIDTH - CORNER_CUT - cCurve, TABLE_HEIGHT, TABLE_WIDTH - CORNER_CUT, TABLE_HEIGHT, TABLE_WIDTH - CORNER_THROAT_IN, TABLE_HEIGHT - CORNER_THROAT_OUT),
      ],
      back: [
        [TABLE_WIDTH - CORNER_THROAT_IN, TABLE_HEIGHT - CORNER_THROAT_OUT + 8],
        [midX + MID_THROAT_HALF, TABLE_HEIGHT + railDepth],
      ],
    },
    // 5. Left cushion
    {
      face: [
        ...cornerJawToRail(CORNER_THROAT_OUT, CORNER_THROAT_IN, 0, CORNER_CUT, 0, CORNER_CUT + cCurve),
        ...railToCornerJaw(0, TABLE_HEIGHT - CORNER_CUT - cCurve, 0, TABLE_HEIGHT - CORNER_CUT, CORNER_THROAT_OUT, TABLE_HEIGHT - CORNER_THROAT_IN),
      ],
      back: [
        [CORNER_THROAT_OUT - 8, TABLE_HEIGHT - CORNER_THROAT_IN],
        [CORNER_THROAT_OUT - 8, CORNER_THROAT_IN],
      ],
    },
    // 6. Right cushion
    {
      face: [
        ...cornerJawToRail(TABLE_WIDTH - CORNER_THROAT_OUT, CORNER_THROAT_IN, TABLE_WIDTH, CORNER_CUT, TABLE_WIDTH, CORNER_CUT + cCurve),
        ...railToCornerJaw(TABLE_WIDTH, TABLE_HEIGHT - CORNER_CUT - cCurve, TABLE_WIDTH, TABLE_HEIGHT - CORNER_CUT, TABLE_WIDTH - CORNER_THROAT_OUT, TABLE_HEIGHT - CORNER_THROAT_IN),
      ],
      back: [
        [TABLE_WIDTH - CORNER_THROAT_OUT + 8, TABLE_HEIGHT - CORNER_THROAT_IN],
        [TABLE_WIDTH - CORNER_THROAT_OUT + 8, CORNER_THROAT_IN],
      ],
    },
  ];
}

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
export const SPIN_Z_DECEL = 0.24;
export const CUSHION_FRICTION = 0.22;

// Phase 4: Ball-to-ball tangential friction (throw) & iterative solver
export const BALL_CONTACT_FRICTION = 0.025;
export const BALL_SOLVER_ITERATIONS = 4;
