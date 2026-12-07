import {
  AIR_DAMPING,
  BALL_CONTACT_FRICTION,
  BALL_RADIUS,
  BALL_SOLVER_ITERATIONS,
  CORNER_CUT,
  CORNER_THROAT_IN,
  CORNER_THROAT_OUT,
  CUSHION_FRICTION,
  MAX_TIP_OFFSET,
  MID_CUT,
  MID_THROAT_DEPTH,
  MID_THROAT_HALF,
  MIN_SPEED_THRESHOLD,
  POCKETS,
  RESTITUTION_BALL,
  RESTITUTION_CUSHION,
  ROLLING_DECEL,
  SLIDE_TO_ROLL_RATE,
  SPIN_Z_DECEL,
  SUBSTEPS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from './constants';
import { Ball, CueTipOffset, ShotTelemetry } from './types';

interface CushionSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

// Full table cushion & angled pocket-jaw geometry (endpoints act as rounded jaw noses)
const CUSHION_SEGMENTS: CushionSegment[] = [
  // Main 6 straight rails
  { x1: CORNER_CUT, y1: 0, x2: TABLE_WIDTH / 2 - MID_CUT, y2: 0 }, // Top-left rail
  { x1: TABLE_WIDTH / 2 + MID_CUT, y1: 0, x2: TABLE_WIDTH - CORNER_CUT, y2: 0 }, // Top-right rail
  { x1: CORNER_CUT, y1: TABLE_HEIGHT, x2: TABLE_WIDTH / 2 - MID_CUT, y2: TABLE_HEIGHT }, // Bottom-left rail
  { x1: TABLE_WIDTH / 2 + MID_CUT, y1: TABLE_HEIGHT, x2: TABLE_WIDTH - CORNER_CUT, y2: TABLE_HEIGHT }, // Bottom-right rail
  { x1: 0, y1: CORNER_CUT, x2: 0, y2: TABLE_HEIGHT - CORNER_CUT }, // Left rail
  { x1: TABLE_WIDTH, y1: CORNER_CUT, x2: TABLE_WIDTH, y2: TABLE_HEIGHT - CORNER_CUT }, // Right rail

  // Top-left corner pocket angled jaws
  { x1: CORNER_CUT, y1: 0, x2: CORNER_THROAT_IN, y2: CORNER_THROAT_OUT },
  { x1: 0, y1: CORNER_CUT, x2: CORNER_THROAT_OUT, y2: CORNER_THROAT_IN },

  // Top-right corner pocket angled jaws
  { x1: TABLE_WIDTH - CORNER_CUT, y1: 0, x2: TABLE_WIDTH - CORNER_THROAT_IN, y2: CORNER_THROAT_OUT },
  { x1: TABLE_WIDTH, y1: CORNER_CUT, x2: TABLE_WIDTH - CORNER_THROAT_OUT, y2: CORNER_THROAT_IN },

  // Bottom-left corner pocket angled jaws
  { x1: CORNER_CUT, y1: TABLE_HEIGHT, x2: CORNER_THROAT_IN, y2: TABLE_HEIGHT - CORNER_THROAT_OUT },
  { x1: 0, y1: TABLE_HEIGHT - CORNER_CUT, x2: CORNER_THROAT_OUT, y2: TABLE_HEIGHT - CORNER_THROAT_IN },

  // Bottom-right corner pocket angled jaws
  { x1: TABLE_WIDTH - CORNER_CUT, y1: TABLE_HEIGHT, x2: TABLE_WIDTH - CORNER_THROAT_IN, y2: TABLE_HEIGHT - CORNER_THROAT_OUT },
  { x1: TABLE_WIDTH, y1: TABLE_HEIGHT - CORNER_CUT, x2: TABLE_WIDTH - CORNER_THROAT_OUT, y2: TABLE_HEIGHT - CORNER_THROAT_IN },

  // Top-middle pocket angled jaws
  { x1: TABLE_WIDTH / 2 - MID_CUT, y1: 0, x2: TABLE_WIDTH / 2 - MID_THROAT_HALF, y2: MID_THROAT_DEPTH },
  { x1: TABLE_WIDTH / 2 + MID_CUT, y1: 0, x2: TABLE_WIDTH / 2 + MID_THROAT_HALF, y2: MID_THROAT_DEPTH },

  // Bottom-middle pocket angled jaws
  { x1: TABLE_WIDTH / 2 - MID_CUT, y1: TABLE_HEIGHT, x2: TABLE_WIDTH / 2 - MID_THROAT_HALF, y2: TABLE_HEIGHT - MID_THROAT_DEPTH },
  { x1: TABLE_WIDTH / 2 + MID_CUT, y1: TABLE_HEIGHT, x2: TABLE_WIDTH / 2 + MID_THROAT_HALF, y2: TABLE_HEIGHT - MID_THROAT_DEPTH },
];

/**
 * Clamps normalized cue-tip offset within MAX_TIP_OFFSET circular limit.
 */
export function clampCueTipOffset(offset: CueTipOffset): CueTipOffset {
  const mag = Math.hypot(offset.x, offset.y);
  if (mag <= MAX_TIP_OFFSET || mag < 1e-9) {
    return { x: offset.x, y: offset.y };
  }
  const scale = MAX_TIP_OFFSET / mag;
  return { x: offset.x * scale, y: offset.y * scale };
}

/**
 * Applies a cue-tip strike to the cue ball using solid-sphere impulse mechanics.
 * - Zero offset preserves Phase 1 center-ball behavior (roll = 0.45 * v, spinZ = 0).
 * - Vertical offset (y) sets topspin (+) or backspin (-).
 * - Side offset (x) sets vertical-axis side spin (spinZ).
 */
export function applyCueStrike(
  cueBall: Ball,
  angle: number,
  speed: number,
  tipOffset: CueTipOffset = { x: 0, y: 0 }
): void {
  const clamped = clampCueTipOffset(tipOffset);
  cueBall.vx = Math.cos(angle) * speed;
  cueBall.vy = Math.sin(angle) * speed;

  const rollFactor = 0.45 + 2.0 * clamped.y;
  cueBall.rollX = cueBall.vx * rollFactor;
  cueBall.rollY = cueBall.vy * rollFactor;
  cueBall.spinZ = 2.5 * clamped.x * speed;
}

function applyCushionRebound(ball: Ball, nx: number, ny: number): void {
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn >= 0) return;

  // Tangent vector 90 deg CCW from inward normal (-ny, nx)
  const tx = -ny;
  const ty = nx;
  const vt = ball.vx * tx + ball.vy * ty;

  const newVn = -vn * RESTITUTION_CUSHION;
  const jn = (1 + RESTITUTION_CUSHION) * -vn;
  const spinZ = ball.spinZ ?? 0;

  // Coulomb-clamped tangential impulse accounting for solid-sphere rotational inertia (1 + 2.5 = 3.5)
  const vtRel = vt + spinZ;
  const maxJt = CUSHION_FRICTION * jn;
  const jt = Math.max(-maxJt, Math.min(maxJt, vtRel / 3.5));

  const newVt = vt - jt;
  ball.vx = newVn * nx + newVt * tx;
  ball.vy = newVn * ny + newVt * ty;

  // Update vertical-axis spin from tangential cushion friction
  ball.spinZ = spinZ - 2.5 * jt;

  // Reflect/damp normal roll component while preserving tangential roll
  const rollX = ball.rollX ?? ball.vx;
  const rollY = ball.rollY ?? ball.vy;
  const rn = rollX * nx + rollY * ny;
  const rt = rollX * tx + rollY * ty;
  const newRn = -rn * 0.55;
  ball.rollX = newRn * nx + rt * tx;
  ball.rollY = newRn * ny + rt * ty;
}

/**
 * Advances physics by one 60Hz-normalized step (scaled by `stepScale`, default 1 = 1/60s),
 * using SUBSTEPS sub-iterations for collision accuracy.
 * Returns true if any ball is still moving.
 */
export function stepPhysics(
  balls: Ball[],
  telemetry: ShotTelemetry,
  stepScale = 1
): boolean {
  const dt = stepScale / SUBSTEPS;

  // Half-step friction before position integration (midpoint accuracy across timesteps)
  applyClothFriction(balls, stepScale * 0.5);

  for (let step = 0; step < SUBSTEPS; step++) {
    // 1. Move balls & check pockets / cushions / pocket jaws
    for (const b of balls) {
      if (b.potted) continue;

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Pocket capture check
      let pocketed = false;
      for (const p of POCKETS) {
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        const captureR = p.isMiddle ? p.radius - 1 : p.radius - 1.5;
        if (dx * dx + dy * dy <= captureR * captureR) {
          b.potted = true;
          b.vx = 0;
          b.vy = 0;
          b.rollX = 0;
          b.rollY = 0;
          b.spinZ = 0;
          if (b.color === 'cue') {
            telemetry.cuePotted = true;
          } else {
            telemetry.pottedBalls.push({ ...b });
          }
          pocketed = true;
          break;
        }
      }
      if (pocketed) continue;

      // Angled cushion & rounded jaw-nose segment collisions
      for (const seg of CUSHION_SEGMENTS) {
        const sdx = seg.x2 - seg.x1;
        const sdy = seg.y2 - seg.y1;
        const lenSq = sdx * sdx + sdy * sdy;
        if (lenSq < 1e-9) continue;

        const t = Math.max(
          0,
          Math.min(1, ((b.x - seg.x1) * sdx + (b.y - seg.y1) * sdy) / lenSq)
        );
        const closestX = seg.x1 + t * sdx;
        const closestY = seg.y1 + t * sdy;
        const dx = b.x - closestX;
        const dy = b.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < BALL_RADIUS * BALL_RADIUS && distSq > 1e-12) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          b.x = closestX + nx * BALL_RADIUS;
          b.y = closestY + ny * BALL_RADIUS;
          if (b.vx * nx + b.vy * ny < 0) {
            applyCushionRebound(b, nx, ny);
            telemetry.cushionContacts++;
          }
        }
      }

      // Safety capture if ball enters deep pocket throat beyond playing surface
      if (
        b.x < -8 ||
        b.x > TABLE_WIDTH + 8 ||
        b.y < -8 ||
        b.y > TABLE_HEIGHT + 8
      ) {
        b.potted = true;
        b.vx = 0;
        b.vy = 0;
        b.rollX = 0;
        b.rollY = 0;
        b.spinZ = 0;
        if (b.color === 'cue') {
          telemetry.cuePotted = true;
        } else {
          telemetry.pottedBalls.push({ ...b });
        }
      }
    }

    // 2. Iterative ball-to-ball collision solver (normal + tangential friction throw + positional correction)
    const minDist = BALL_RADIUS * 2;
    const minDistSq = minDist * minDist;

    for (let iter = 0; iter < BALL_SOLVER_ITERATIONS; iter++) {
      let anySolved = false;

      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (a.potted) continue;

        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          if (b.potted) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDistSq && distSq > 1e-9) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;

            // Positional correction (resolve overlap on first iteration, refine on subsequent)
            const overlap = minDist - dist;
            if (overlap > 0.005) {
              const corr = overlap * 0.5;
              a.x -= nx * corr;
              a.y -= ny * corr;
              b.x += nx * corr;
              b.y += ny * corr;
            }

            // Relative velocity along normal
            const rvx = a.vx - b.vx;
            const rvy = a.vy - b.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal > 0) {
              anySolved = true;
              const jn = velAlongNormal * (1 + RESTITUTION_BALL) * 0.5;
              a.vx -= jn * nx;
              a.vy -= jn * ny;
              b.vx += jn * nx;
              b.vy += jn * ny;

              // Tangential friction impulse (cut-induced & spin-induced collision throw + gearing spin)
              const tx = -ny;
              const ty = nx;
              const spinA = a.spinZ ?? 0;
              const spinB = b.spinZ ?? 0;
              const vtRel = rvx * tx + rvy * ty + spinA + spinB;
              const maxJt = BALL_CONTACT_FRICTION * jn;
              const jt = Math.max(-maxJt, Math.min(maxJt, vtRel / 7));

              a.vx -= jt * tx;
              a.vy -= jt * ty;
              b.vx += jt * tx;
              b.vy += jt * ty;
              a.spinZ = spinA - 2.5 * jt;
              b.spinZ = spinB - 2.5 * jt;

              // Record first cue ball contact
              if (a.color === 'cue' || b.color === 'cue') {
                const other = a.color === 'cue' ? b : a;
                if (telemetry.firstHitColor === null) {
                  telemetry.firstHitColor = other.color;
                  telemetry.firstHitBallId = other.id;
                }
                if (telemetry.touchingBallIdsAtStart.includes(other.id)) {
                  telemetry.touchingBallMoved = true;
                }
              }
            }
          }
        }
      }

      if (!anySolved) break;
    }
  }

  // Second half-step friction after position integration
  return applyClothFriction(balls, stepScale * 0.5);
}

function applyClothFriction(balls: Ball[], stepScale: number): boolean {
  let anyMoving = false;
  const airFactor = Math.pow(AIR_DAMPING, stepScale);
  const rollingDecelStep = ROLLING_DECEL * stepScale;
  const slideRateStep = SLIDE_TO_ROLL_RATE * stepScale;

  for (const b of balls) {
    if (b.potted) continue;

    if (b.rollX === undefined) b.rollX = b.vx;
    if (b.rollY === undefined) b.rollY = b.vy;
    if (b.spinZ === undefined) b.spinZ = 0;

    // 1. Decay vertical-axis side spin independently of translational motion
    b.spinZ *= airFactor;
    if (Math.abs(b.spinZ) > MIN_SPEED_THRESHOLD) {
      const spinSign = Math.sign(b.spinZ);
      const nextSpin = Math.max(0, Math.abs(b.spinZ) - SPIN_Z_DECEL * stepScale);
      b.spinZ = spinSign * nextSpin;
    } else {
      b.spinZ = 0;
    }

    // 2. Separate sliding phase from pure rolling phase
    const slipX = b.rollX - b.vx;
    const slipY = b.rollY - b.vy;
    const slipMag = Math.hypot(slipX, slipY);

    if (slipMag > 0.02) {
      // Sliding: cloth sliding friction couples v and roll at solid-sphere 2/7 : 5/7 ratio
      const transfer = Math.min(slipMag, slideRateStep);
      const sx = (slipX / slipMag) * transfer;
      const sy = (slipY / slipMag) * transfer;
      b.vx += sx * (2 / 7);
      b.vy += sy * (2 / 7);
      b.rollX -= sx * (5 / 7);
      b.rollY -= sy * (5 / 7);

      b.vx *= airFactor;
      b.vy *= airFactor;
      b.rollX *= airFactor;
      b.rollY *= airFactor;
    } else {
      // Pure rolling: lock roll = v and apply rolling resistance
      b.vx *= airFactor;
      b.vy *= airFactor;
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 0) {
        const nextSpeed = Math.max(0, speed - rollingDecelStep);
        const factor = nextSpeed / speed;
        b.vx *= factor;
        b.vy *= factor;
      }
      b.rollX = b.vx;
      b.rollY = b.vy;
    }

    const speed = Math.hypot(b.vx, b.vy);
    const rollSpeed = Math.hypot(b.rollX, b.rollY);

    if (speed < MIN_SPEED_THRESHOLD && rollSpeed < MIN_SPEED_THRESHOLD) {
      b.vx = 0;
      b.vy = 0;
      b.rollX = 0;
      b.rollY = 0;
    } else {
      anyMoving = true;
    }
  }

  return anyMoving;
}

export interface AimHitResult {
  hitX: number;
  hitY: number;
  targetBall: Ball | null;
  targetDirX?: number;
  targetDirY?: number;
}

/**
 * Raycasts a ghost circle of radius BALL_RADIUS from cueBall along `angle`
 * to find the first ball or cushion impact for the aim guide.
 */
export function computeAimGuide(
  cueBall: Ball,
  angle: number,
  balls: Ball[]
): AimHitResult {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);

  let bestT = Infinity;
  let hitBall: Ball | null = null;

  // Check cushions
  if (dirX > 1e-6) {
    const t = (TABLE_WIDTH - BALL_RADIUS - cueBall.x) / dirX;
    if (t > 0 && t < bestT) bestT = t;
  } else if (dirX < -1e-6) {
    const t = (BALL_RADIUS - cueBall.x) / dirX;
    if (t > 0 && t < bestT) bestT = t;
  }

  if (dirY > 1e-6) {
    const t = (TABLE_HEIGHT - BALL_RADIUS - cueBall.y) / dirY;
    if (t > 0 && t < bestT) bestT = t;
  } else if (dirY < -1e-6) {
    const t = (BALL_RADIUS - cueBall.y) / dirY;
    if (t > 0 && t < bestT) bestT = t;
  }

  // Check balls (swept sphere of radius 2 * BALL_RADIUS)
  const combinedR = BALL_RADIUS * 2;
  const combinedRSq = combinedR * combinedR;

  for (const b of balls) {
    if (b.potted || b.id === cueBall.id) continue;
    const ocX = cueBall.x - b.x;
    const ocY = cueBall.y - b.y;
    const proj = ocX * dirX + ocY * dirY;
    const c = ocX * ocX + ocY * ocY - combinedRSq;
    const disc = proj * proj - c;
    if (disc < 0) continue;

    const t = -proj - Math.sqrt(disc);
    if (t > 0.1 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  if (!Number.isFinite(bestT)) bestT = 300;
  const hitX = cueBall.x + dirX * bestT;
  const hitY = cueBall.y + dirY * bestT;

  if (hitBall) {
    const tdx = hitBall.x - hitX;
    const tdy = hitBall.y - hitY;
    const tLen = Math.hypot(tdx, tdy) || 1;
    return {
      hitX,
      hitY,
      targetBall: hitBall,
      targetDirX: tdx / tLen,
      targetDirY: tdy / tLen,
    };
  }

  return { hitX, hitY, targetBall: null };
}
