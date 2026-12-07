import {
  BALL_RADIUS,
  BAULK_X,
  COLOR_SPOTS,
  D_CENTER_Y,
  D_RADIUS,
  RESPOT_PRIORITY,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from './constants';
import { Ball, BallColor } from './types';

export function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

export function isPositionFree(
  x: number,
  y: number,
  balls: Ball[],
  ignoreBallId?: string,
  margin = 0.25
): boolean {
  if (
    x < BALL_RADIUS ||
    x > TABLE_WIDTH - BALL_RADIUS ||
    y < BALL_RADIUS ||
    y > TABLE_HEIGHT - BALL_RADIUS
  ) {
    return false;
  }

  const minDist = BALL_RADIUS * 2 + margin;
  for (const b of balls) {
    if (b.potted || b.id === ignoreBallId) continue;
    if (distance(x, y, b.x, b.y) < minDist) {
      return false;
    }
  }
  return true;
}

/**
 * Checks if (x, y) is a valid cue ball placement inside the D-zone.
 */
export function isInsideDZone(x: number, y: number, balls: Ball[]): boolean {
  if (x > BAULK_X) return false;
  if (distance(x, y, BAULK_X, D_CENTER_Y) > D_RADIUS) return false;
  return isPositionFree(x, y, balls, 'cue', 0.5);
}

/**
 * Clamps a candidate point into the D-zone and finds a nearby free spot if needed.
 */
export function findValidInHandPosition(
  targetX: number,
  targetY: number,
  balls: Ball[]
): { x: number; y: number } {
  let x = Math.min(targetX, BAULK_X);
  let y = targetY;

  const dx = x - BAULK_X;
  const dy = y - D_CENTER_Y;
  const dist = Math.hypot(dx, dy);
  if (dist > D_RADIUS) {
    const scale = D_RADIUS / dist;
    x = BAULK_X + dx * scale;
    y = D_CENTER_Y + dy * scale;
  }

  x = Math.max(BALL_RADIUS + 1, x);
  y = Math.max(BALL_RADIUS + 1, Math.min(TABLE_HEIGHT - BALL_RADIUS - 1, y));

  if (isInsideDZone(x, y, balls)) {
    return { x, y };
  }

  // Spiral search inside the D-zone for a non-overlapping spot
  for (let r = 4; r <= D_RADIUS; r += 4) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      const cx = BAULK_X - Math.abs(Math.cos(a)) * r;
      const cy = D_CENTER_Y + Math.sin(a) * r;
      if (isInsideDZone(cx, cy, balls)) {
        return { x: cx, y: cy };
      }
    }
  }

  return { x: BAULK_X - 40, y: D_CENTER_Y };
}

/**
 * Official WPBSA colour respotting logic:
 * 1. Return to own spot if free.
 * 2. Otherwise use highest-value available spot (Black -> Pink -> Blue -> Brown -> Green -> Yellow).
 * 3. If all spots occupied, place as close as possible to own spot on the line towards the top cushion.
 */
export function findFreeSpotForColor(
  color: Exclude<BallColor, 'cue' | 'red'>,
  balls: Ball[],
  ignoreBallId?: string
): { x: number; y: number } {
  const ownSpot = COLOR_SPOTS[color];
  if (isPositionFree(ownSpot.x, ownSpot.y, balls, ignoreBallId, 0.15)) {
    return { ...ownSpot };
  }

  for (const candidateColor of RESPOT_PRIORITY) {
    const spot = COLOR_SPOTS[candidateColor];
    if (isPositionFree(spot.x, spot.y, balls, ignoreBallId, 0.15)) {
      return { ...spot };
    }
  }

  // All 6 spots occupied: search from ownSpot towards top cushion (x -> TABLE_WIDTH)
  for (let x = ownSpot.x + 1; x <= TABLE_WIDTH - BALL_RADIUS - 0.5; x += 0.5) {
    if (isPositionFree(x, ownSpot.y, balls, ignoreBallId, 0.15)) {
      return { x, y: ownSpot.y };
    }
  }

  // Fallback: search towards baulk cushion (x -> 0)
  for (let x = ownSpot.x - 1; x >= BALL_RADIUS + 0.5; x -= 0.5) {
    if (isPositionFree(x, ownSpot.y, balls, ignoreBallId, 0.15)) {
      return { x, y: ownSpot.y };
    }
  }

  return { ...ownSpot };
}

/**
 * Checks whether the cue ball can directly hit BOTH extreme edges of `target`
 * without any other non-potted ball obstructing the straight-line corridor.
 */
export function canHitBothExtremeEdges(
  cueBall: Ball,
  target: Ball,
  balls: Ball[]
): boolean {
  const dx = target.x - cueBall.x;
  const dy = target.y - cueBall.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return true;

  const corridorRadius = BALL_RADIUS * 2 - 0.15;

  for (const obs of balls) {
    if (obs.potted || obs.id === cueBall.id || obs.id === target.id) continue;

    // Project obs onto segment cueBall -> target
    const t = ((obs.x - cueBall.x) * dx + (obs.y - cueBall.y) * dy) / lenSq;
    if (t <= 0 || t >= 1) continue;

    const projX = cueBall.x + t * dx;
    const projY = cueBall.y + t * dy;
    const distToLine = Math.hypot(obs.x - projX, obs.y - projY);

    if (distToLine < corridorRadius) {
      return false;
    }
  }

  return true;
}

/**
 * Returns true if the cue ball cannot directly hit both extreme edges of ANY ball on.
 */
export function isPlayerSnookered(
  balls: Ball[],
  legalColors: BallColor[]
): boolean {
  const cueBall = balls.find((b) => b.color === 'cue');
  if (!cueBall || cueBall.potted) return false;

  const legalTargets = balls.filter(
    (b) => !b.potted && legalColors.includes(b.color)
  );
  if (legalTargets.length === 0) return false;

  for (const target of legalTargets) {
    if (canHitBothExtremeEdges(cueBall, target, balls)) {
      return false;
    }
  }

  return true;
}

/**
 * Returns IDs of object balls currently touching (within 0.6 units of) the cue ball.
 */
export function getTouchingBallIds(balls: Ball[]): string[] {
  const cueBall = balls.find((b) => b.color === 'cue');
  if (!cueBall || cueBall.potted) return [];

  const threshold = BALL_RADIUS * 2 + 0.6;
  const touching: string[] = [];
  for (const b of balls) {
    if (b.potted || b.id === 'cue') continue;
    if (distance(cueBall.x, cueBall.y, b.x, b.y) <= threshold) {
      touching.push(b.id);
    }
  }
  return touching;
}
