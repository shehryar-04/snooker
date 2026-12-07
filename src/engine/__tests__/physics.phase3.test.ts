import { describe, expect, it } from 'vitest';
import {
  MAX_SHOT_SPEED,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from '../constants';
import { applyCueStrike, stepPhysics } from '../physics';
import { Ball, ShotTelemetry } from '../types';

function makeBall(id: string, color: Ball['color'], x: number, y: number): Ball {
  return {
    id,
    color,
    value: color === 'cue' ? 0 : 1,
    x,
    y,
    vx: 0,
    vy: 0,
    rollX: 0,
    rollY: 0,
    spinZ: 0,
    potted: false,
  };
}

function emptyTelemetry(): ShotTelemetry {
  return {
    firstHitColor: null,
    firstHitBallId: null,
    pottedBalls: [],
    cuePotted: false,
    ballsOffTable: [],
    cushionContacts: 0,
    touchingBallIdsAtStart: [],
    touchingBallMoved: false,
  };
}

describe('Phase 3: Cushion and Pocket Geometry', () => {
  it('pots a ball aimed cleanly into corner and middle pockets', () => {
    // Corner pocket (top-left at ~0, 0)
    const cornerBall = makeBall('red_1', 'red', 120, 120);
    const tCorner = emptyTelemetry();
    applyCueStrike(cornerBall, Math.atan2(-120, -120), 16);
    for (let i = 0; i < 60 && !cornerBall.potted; i++) {
      stepPhysics([cornerBall], tCorner, 1);
    }
    expect(cornerBall.potted).toBe(true);
    expect(tCorner.pottedBalls).toHaveLength(1);

    // Middle pocket (top-middle at TABLE_WIDTH/2, 0)
    const midBall = makeBall('red_2', 'red', TABLE_WIDTH / 2, 120);
    const tMid = emptyTelemetry();
    applyCueStrike(midBall, -Math.PI / 2, 16);
    for (let i = 0; i < 60 && !midBall.potted; i++) {
      stepPhysics([midBall], tMid, 1);
    }
    expect(midBall.potted).toBe(true);
    expect(tMid.pottedBalls).toHaveLength(1);
  });

  it('rattles or rejects off-center shots hitting angled pocket jaws', () => {
    // Aim straight up at the top-middle left jaw nose (jaw at TABLE_WIDTH/2 - 24)
    const ball = makeBall('red_1', 'red', TABLE_WIDTH / 2 - 22, 100);
    const telemetry = emptyTelemetry();
    applyCueStrike(ball, -Math.PI / 2, 18);

    let frames = 0;
    while (stepPhysics([ball], telemetry, 1) && frames < 300) {
      frames++;
    }

    // Must register jaw/cushion contact instead of passing cleanly through
    expect(telemetry.cushionContacts).toBeGreaterThanOrEqual(1);
  });

  it('prevents high-speed balls from escaping through pocket openings', () => {
    const ball = makeBall('red_1', 'red', 100, 100);
    const telemetry = emptyTelemetry();
    applyCueStrike(ball, Math.atan2(-100, -100), MAX_SHOT_SPEED);

    let frames = 0;
    while (stepPhysics([ball], telemetry, 1) && frames < 400) {
      frames++;
    }

    if (!ball.potted) {
      expect(ball.x).toBeGreaterThanOrEqual(0);
      expect(ball.x).toBeLessThanOrEqual(TABLE_WIDTH);
      expect(ball.y).toBeGreaterThanOrEqual(0);
      expect(ball.y).toBeLessThanOrEqual(TABLE_HEIGHT);
    } else {
      expect(telemetry.pottedBalls).toHaveLength(1);
    }
  });

  it('rebounds accurately off angled cushion surfaces at 45 degrees', () => {
    const ball = makeBall('cue', 'cue', 300, 120);
    const telemetry = emptyTelemetry();
    // 45 degrees upward-right into top cushion
    applyCueStrike(ball, -Math.PI / 4, 15, { x: 0, y: 0 });

    for (let i = 0; i < 30; i++) {
      stepPhysics([ball], telemetry, 1);
    }

    expect(telemetry.cushionContacts).toBe(1);
    expect(ball.vx).toBeGreaterThan(0);
    expect(ball.vy).toBeGreaterThan(0);
  });
});
