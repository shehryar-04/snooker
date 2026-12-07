import { describe, expect, it } from 'vitest';
import {
  MAX_SHOT_SPEED,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from '../constants';
import { stepPhysics } from '../physics';
import { Ball, ShotTelemetry } from '../types';

function makeCueBall(x: number, y: number, vx: number, vy: number, rollFactor = 0.45): Ball {
  return {
    id: 'cue',
    color: 'cue',
    value: 0,
    x,
    y,
    vx,
    vy,
    rollX: vx * rollFactor,
    rollY: vy * rollFactor,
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

describe('Phase 1: Friction and Ball Movement', () => {
  it('transitions smoothly from sliding to pure rolling', () => {
    const ball = makeCueBall(100, TABLE_HEIGHT / 2, 12, 0, 0);
    const telemetry = emptyTelemetry();

    let frames = 0;
    while (frames < 120) {
      stepPhysics([ball], telemetry, 1);
      frames++;
      if (Math.abs((ball.rollX ?? 0) - ball.vx) < 0.01) {
        break;
      }
    }

    // Should reach pure rolling within ~40 frames (< 0.7s)
    expect(frames).toBeLessThan(60);
    expect(Math.abs((ball.rollX ?? 0) - ball.vx)).toBeLessThan(0.02);
  });

  it('tunes full-power shot to realistic stopping time (2.5s - 6s) and distance', () => {
    const ball = makeCueBall(300, TABLE_HEIGHT / 2, MAX_SHOT_SPEED, 0, 0.45);
    const telemetry = emptyTelemetry();

    let frames = 0;
    let totalDistance = 0;
    let prevX = ball.x;

    while (stepPhysics([ball], telemetry, 1) && frames < 1000) {
      totalDistance += Math.abs(ball.x - prevX);
      prevX = ball.x;
      frames++;
    }

    const durationSec = frames / 60;
    const tableLengths = totalDistance / TABLE_WIDTH;

    expect(durationSec).toBeGreaterThan(2.5);
    expect(durationSec).toBeLessThan(6.0);
    expect(tableLengths).toBeGreaterThan(2.0);
    expect(tableLengths).toBeLessThan(4.5);
    expect(ball.vx).toBe(0);
    expect(ball.vy).toBe(0);
  });

  it('preserves smooth monotonic deceleration on low-power shots', () => {
    const ball = makeCueBall(300, TABLE_HEIGHT / 2, 2.2, 0, 0.45);
    const telemetry = emptyTelemetry();

    let prevSpeed = Math.hypot(ball.vx, ball.vy);
    let frames = 0;

    while (stepPhysics([ball], telemetry, 1) && frames < 200) {
      const speed = Math.hypot(ball.vx, ball.vy);
      expect(speed).toBeLessThanOrEqual(prevSpeed + 1e-9);
      prevSpeed = speed;
      frames++;
    }

    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(60);
    expect(ball.vx).toBe(0);
    expect(ball.vy).toBe(0);
    expect(ball.x).toBeGreaterThan(315);
  });

  it('produces timestep-independent movement across 60Hz and 120Hz step scales', () => {
    const ball60 = makeCueBall(250, TABLE_HEIGHT / 2, 10, 2, 0.45);
    const ball120 = makeCueBall(250, TABLE_HEIGHT / 2, 10, 2, 0.45);
    const t60 = emptyTelemetry();
    const t120 = emptyTelemetry();

    // Simulate 1 second (60 steps at 1x vs 120 steps at 0.5x)
    for (let i = 0; i < 60; i++) {
      stepPhysics([ball60], t60, 1);
    }
    for (let i = 0; i < 120; i++) {
      stepPhysics([ball120], t120, 0.5);
    }

    expect(Math.abs(ball120.x - ball60.x)).toBeLessThan(1.0);
    expect(Math.abs(ball120.y - ball60.y)).toBeLessThan(0.5);
    expect(ball120.vx).toBeCloseTo(ball60.vx, 1);
    expect(ball120.vy).toBeCloseTo(ball60.vy, 1);
  });
});
