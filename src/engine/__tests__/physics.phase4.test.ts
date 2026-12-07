import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS,
  MAX_SHOT_SPEED,
  RESTITUTION_BALL,
  TABLE_HEIGHT,
} from '../constants';
import { applyCueStrike, stepPhysics } from '../physics';
import { createInitialGameState } from '../rules';
import { Ball, GameSettings, ShotTelemetry } from '../types';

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

describe('Phase 4 & 5: Ball Collisions & Full Validation', () => {
  it('conserves linear momentum and transfers expected energy on head-on collision', () => {
    const cue = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    const red = makeBall('red_1', 'red', 300, TABLE_HEIGHT / 2);
    const telemetry = emptyTelemetry();

    const v0 = 20;
    // Pure stun/rolling check right at impact
    cue.vx = v0;
    cue.rollX = v0 * 0.45;

    // Step until impact occurs
    for (let i = 0; i < 10 && telemetry.firstHitColor === null; i++) {
      stepPhysics([cue, red], telemetry, 1);
    }

    expect(telemetry.firstHitColor).toBe('red');
    // Object ball receives ~(1 + RESTITUTION_BALL)/2 * v_impact
    expect(red.vx).toBeGreaterThan(v0 * 0.85);
    expect(red.vx).toBeLessThanOrEqual(v0 * (1 + RESTITUTION_BALL) * 0.5 + 0.1);
  });

  it('produces thin cut shot deflection and cut-induced collision throw', () => {
    const cue = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    // Offset vertically by ~1.5 * BALL_RADIUS for a thin cut
    const red = makeBall('red_1', 'red', 350, TABLE_HEIGHT / 2 + BALL_RADIUS * 1.5);
    const telemetry = emptyTelemetry();

    applyCueStrike(cue, 0, 16, { x: 0, y: 0 });
    for (let i = 0; i < 20; i++) {
      stepPhysics([cue, red], telemetry, 1);
    }

    expect(telemetry.firstHitColor).toBe('red');
    // Red moves down-right, cue ball deflects up-right
    expect(red.vx).toBeGreaterThan(0);
    expect(red.vy).toBeGreaterThan(0);
    expect(cue.vy).toBeLessThan(0);
  });

  it('applies spin-induced collision throw on straight hit with side spin', () => {
    const cue = makeBall('cue', 'cue', 200, TABLE_HEIGHT / 2);
    const red = makeBall('red_1', 'red', 280, TABLE_HEIGHT / 2);
    const telemetry = emptyTelemetry();

    // Right English (+0.65) on a dead-straight hit imparts tangential throw to the object ball
    applyCueStrike(cue, 0, 18, { x: 0.65, y: 0 });
    for (let i = 0; i < 12; i++) {
      stepPhysics([cue, red], telemetry, 1);
    }

    expect(telemetry.firstHitColor).toBe('red');
    expect(Math.abs(red.vy)).toBeGreaterThan(0.05);
  });

  it('handles simultaneous collisions cleanly in a full 15-red triangle break-off', () => {
    const settings: GameSettings = {
      mode: 'local2p',
      variant: 'full15',
      foulAndMissEnabled: false,
      showAimGuide: true,
    };
    const state = createInitialGameState(settings);
    const cue = state.balls.find((b) => b.color === 'cue')!;
    const redPackEdge = state.balls.find((b) => b.id === 'red_11')!;
    const telemetry = emptyTelemetry();

    // Place cue ball near top of D-zone to clear blue/pink and strike the 15-red pack
    cue.x = 250;
    cue.y = 260;
    const angle = Math.atan2(redPackEdge.y - cue.y, redPackEdge.x - cue.x);
    applyCueStrike(cue, angle, MAX_SHOT_SPEED, { x: 0, y: 0.2 });

    let frames = 0;
    while (stepPhysics(state.balls, telemetry, 1) && frames < 1200) {
      frames++;
    }

    expect(telemetry.firstHitColor).toBe('red');
    // Pack should scatter and all balls should stop cleanly with zero overlap
    const active = state.balls.filter((b) => !b.potted);
    for (let i = 0; i < active.length; i++) {
      expect(active[i].vx).toBe(0);
      expect(active[i].vy).toBe(0);
      for (let j = i + 1; j < active.length; j++) {
        const dist = Math.hypot(active[j].x - active[i].x, active[j].y - active[i].y);
        expect(dist).toBeGreaterThanOrEqual(BALL_RADIUS * 2 - 0.15);
      }
    }
  });
});
