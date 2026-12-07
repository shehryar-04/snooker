import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS,
  MAX_TIP_OFFSET,
  TABLE_HEIGHT,
} from '../constants';
import {
  applyCueStrike,
  clampCueTipOffset,
  stepPhysics,
} from '../physics';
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

describe('Phase 2: Cue-Ball Spin', () => {
  it('enforces MAX_TIP_OFFSET physical limit and preserves zero-offset center-ball behavior', () => {
    const clamped = clampCueTipOffset({ x: 1.0, y: 1.0 });
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(MAX_TIP_OFFSET, 5);

    const cue = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    applyCueStrike(cue, 0, 20, { x: 0, y: 0 });
    expect(cue.vx).toBeCloseTo(20, 5);
    expect(cue.rollX).toBeCloseTo(20 * 0.45, 5);
    expect(cue.spinZ).toBe(0);
  });

  it('produces topspin follow shot past the object ball impact point', () => {
    const impactX = 500;
    const cue = makeBall('cue', 'cue', 300, TABLE_HEIGHT / 2);
    const red = makeBall('red_1', 'red', impactX, TABLE_HEIGHT / 2);
    const telemetry = emptyTelemetry();

    applyCueStrike(cue, 0, 18, { x: 0, y: 0.7 });

    let frames = 0;
    while (stepPhysics([cue, red], telemetry, 1) && frames < 600) {
      frames++;
    }

    expect(telemetry.firstHitColor).toBe('red');
    // With strong topspin, cue ball follows well past the original object ball position
    expect(cue.x).toBeGreaterThan(impactX + BALL_RADIUS * 2);
  });

  it('produces backspin screw shot that reverses backward after impact', () => {
    const impactX = 450;
    const cue = makeBall('cue', 'cue', 300, TABLE_HEIGHT / 2);
    const red = makeBall('red_1', 'red', impactX, TABLE_HEIGHT / 2);
    const telemetry = emptyTelemetry();

    applyCueStrike(cue, 0, 18, { x: 0, y: -0.7 });

    let frames = 0;
    while (stepPhysics([cue, red], telemetry, 1) && frames < 600) {
      frames++;
    }

    expect(telemetry.firstHitColor).toBe('red');
    // With strong backspin, cue ball draws back well behind the impact zone
    expect(cue.x).toBeLessThan(impactX - BALL_RADIUS * 4);
  });

  it('applies left and right side spin and decays spinZ over time', () => {
    const cueLeft = makeBall('cue', 'cue', 300, TABLE_HEIGHT / 2);
    applyCueStrike(cueLeft, 0, 15, { x: -0.6, y: 0 });
    expect(cueLeft.spinZ!).toBeLessThan(0);

    const cueRight = makeBall('cue', 'cue', 300, TABLE_HEIGHT / 2);
    applyCueStrike(cueRight, 0, 15, { x: 0.6, y: 0 });
    expect(cueRight.spinZ!).toBeGreaterThan(0);

    const initialSpin = Math.abs(cueRight.spinZ!);
    const telemetry = emptyTelemetry();
    for (let i = 0; i < 60; i++) {
      stepPhysics([cueRight], telemetry, 1);
    }
    expect(Math.abs(cueRight.spinZ!)).toBeLessThan(initialSpin);

    let frames = 0;
    while (stepPhysics([cueRight], telemetry, 1) && frames < 600) {
      frames++;
    }
    expect(Math.abs(cueRight.spinZ!)).toBeLessThan(initialSpin * 0.25);

    // Independent spin decay finishes even after translational motion stops
    for (let i = 0; i < 80; i++) {
      stepPhysics([cueRight], telemetry, 1);
    }
    expect(cueRight.spinZ).toBe(0);
  });

  it('transfers a fraction of side spin during ball-to-ball collisions', () => {
    const cue = makeBall('cue', 'cue', 300, TABLE_HEIGHT / 2);
    const red = makeBall('red_1', 'red', 380, TABLE_HEIGHT / 2);
    const telemetry = emptyTelemetry();

    applyCueStrike(cue, 0, 16, { x: 0.65, y: 0 });
    const preSpin = cue.spinZ!;

    for (let i = 0; i < 20 && telemetry.firstHitColor === null; i++) {
      stepPhysics([cue, red], telemetry, 1);
    }

    expect(telemetry.firstHitColor).toBe('red');
    // Meshing/gearing friction imparts opposite CW spin (-) to object ball
    expect(red.spinZ!).toBeLessThan(0);
    expect(cue.spinZ!).toBeLessThan(preSpin);
  });

  it('rebounds straight off top cushion with 0 spin, right with right English, left with left English', () => {
    const runCushionTest = (tipX: number) => {
      const cue = makeBall('cue', 'cue', 500, 120);
      const telemetry = emptyTelemetry();
      // Aim straight up (-PI/2) at top cushion (y = 0)
      applyCueStrike(cue, -Math.PI / 2, 16, { x: tipX, y: 0 });
      for (let i = 0; i < 25; i++) {
        stepPhysics([cue], telemetry, 1);
      }
      return cue;
    };

    const center = runCushionTest(0);
    const rightSpin = runCushionTest(0.65);
    const leftSpin = runCushionTest(-0.65);

    expect(center.vx).toBeCloseTo(0, 3);
    expect(rightSpin.vx).toBeGreaterThan(1.0);
    expect(leftSpin.vx).toBeLessThan(-1.0);
  });
});
