import { describe, expect, it } from 'vitest';
import {
  CUSHION_FRICTION,
  MAX_SHOT_SPEED,
  RESTITUTION_CUSHION,
  ROLLING_DECEL,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from '../constants';
import { applyCueStrike, computeAimGuide, stepPhysics } from '../physics';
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

describe('Physics Audit Regression Suite', () => {
  it('glides smoothly on low-power shots with monotonic deceleration', () => {
    const ball = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    const tel = emptyTelemetry();
    const speed = Math.pow(0.15, 1.35) * MAX_SHOT_SPEED; // 3.55 units/tick
    applyCueStrike(ball, 0, speed, { x: 0, y: 0 });

    let frames = 0;
    let prevSpeed = Math.hypot(ball.vx, ball.vy);
    while (stepPhysics([ball], tel, 1) && frames < 200) {
      const s = Math.hypot(ball.vx, ball.vy);
      expect(s).toBeLessThanOrEqual(prevSpeed + 1e-9);
      prevSpeed = s;
      frames++;
    }

    expect(ball.x - 200).toBeGreaterThan(75);
    expect(frames).toBeGreaterThan(35);
    expect(ball.vx).toBe(0);
  });

  it('applies pure rolling deceleration without slip when roll equals velocity', () => {
    const ball = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    ball.vx = 10;
    ball.rollX = 10;
    const tel = emptyTelemetry();

    stepPhysics([ball], tel, 1);
    expect(ball.rollX).toBeCloseTo(ball.vx, 6);
    // Speed loss in 1 tick is ROLLING_DECEL + tiny air damping
    expect(10 - ball.vx).toBeGreaterThanOrEqual(ROLLING_DECEL * 0.99);
    expect(10 - ball.vx).toBeLessThan(ROLLING_DECEL + 0.02);
  });

  it('preserves spinZ independently when translational velocity reaches zero', () => {
    const ball = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    ball.vx = 0;
    ball.vy = 0;
    ball.rollX = 0;
    ball.rollY = 0;
    ball.spinZ = 12;
    const tel = emptyTelemetry();

    // First step stops translation immediately, but spinZ should NOT be erased in 1 tick
    const moving = stepPhysics([ball], tel, 1);
    expect(moving).toBe(false);
    expect(ball.spinZ).toBeGreaterThan(10);

    // Over 250 ticks, spinZ decays smoothly to 0
    for (let i = 0; i < 250; i++) {
      stepPhysics([ball], tel, 1);
    }
    expect(ball.spinZ).toBe(0);
  });

  it('clamps weak cushion impacts with strong side spin via Coulomb friction', () => {
    const ball = makeBall('cue', 'cue', 500, 15);
    const vnIn = -0.8;
    ball.vx = 0;
    ball.vy = vnIn; // weak impact toward top cushion (y = 0)
    ball.rollX = 0;
    ball.rollY = vnIn;
    ball.spinZ = 40; // strong right English
    const tel = emptyTelemetry();

    for (let i = 0; i < 15 && tel.cushionContacts === 0; i++) {
      stepPhysics([ball], tel, 1);
    }

    expect(tel.cushionContacts).toBe(1);
    const maxCoulombDeltaVt = CUSHION_FRICTION * (1 + RESTITUTION_CUSHION) * Math.abs(vnIn);
    // Lateral velocity must not exceed Coulomb friction cone
    expect(Math.abs(ball.vx)).toBeLessThanOrEqual(maxCoulombDeltaVt + 0.02);
    expect(ball.vy).toBeGreaterThan(0);
  });

  it('maintains consistent positions across 60Hz, 120Hz, and 144Hz simulation rates', () => {
    const results: { x: number; y: number }[] = [];
    for (const hz of [60, 120, 144]) {
      const b = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
      const tel = emptyTelemetry();
      applyCueStrike(b, 0.2, 18, { x: 0.3, y: -0.4 });
      const steps = Math.round(hz * 1.5);
      const scale = 60 / hz;
      for (let i = 0; i < steps; i++) {
        stepPhysics([b], tel, scale);
      }
      results.push({ x: b.x, y: b.y });
    }

    expect(Math.abs(results[1].x - results[0].x)).toBeLessThan(1.5);
    expect(Math.abs(results[2].x - results[0].x)).toBeLessThan(1.5);
    expect(Math.abs(results[1].y - results[0].y)).toBeLessThan(0.5);
    expect(Math.abs(results[2].y - results[0].y)).toBeLessThan(0.5);
  });

  it('stops max-power shot within realistic 3.0-4.2 table lengths and 4.5-6.5s', () => {
    const ball = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    const tel = emptyTelemetry();
    applyCueStrike(ball, 0, MAX_SHOT_SPEED, { x: 0, y: 0 });

    let frames = 0;
    let dist = 0;
    let prevX = ball.x;
    while (stepPhysics([ball], tel, 1) && frames < 1000) {
      dist += Math.abs(ball.x - prevX);
      prevX = ball.x;
      frames++;
    }

    const sec = frames / 60;
    const tables = dist / TABLE_WIDTH;
    expect(sec).toBeGreaterThan(4.5);
    expect(sec).toBeLessThan(6.5);
    expect(tables).toBeGreaterThan(3.0);
    expect(tables).toBeLessThan(4.2);
  });

  it('pots a cut shot into a corner pocket when the aim guide points into the pocket', () => {
    const cue = makeBall('cue', 'cue', 900, 350);
    const target = makeBall('red_1', 'red', 1200, 180);
    // Ghost-ball position required to send target directly into top-right pocket (1400, 0)
    const pDx = 1400 - target.x;
    const pDy = 0 - target.y;
    const pLen = Math.hypot(pDx, pDy);
    const ghostX = target.x - (pDx / pLen) * 20.6;
    const ghostY = target.y - (pDy / pLen) * 20.6;
    const aimAngle = Math.atan2(ghostY - cue.y, ghostX - cue.x);

    const guide = computeAimGuide(cue, aimAngle, [cue, target]);
    expect(guide.targetBall?.id).toBe('red_1');

    const tel = emptyTelemetry();
    applyCueStrike(cue, aimAngle, 22, { x: 0, y: 0 });
    for (let i = 0; i < 180 && !target.potted; i++) {
      stepPhysics([cue, target], tel, 1);
    }

    expect(target.potted).toBe(true);
  });
});
