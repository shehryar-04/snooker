import { describe, expect, it } from 'vitest';
import {
  COLOR_SPOTS,
  TABLE_HEIGHT,
} from '../constants';
import {
  findFreeSpotForColor,
  isInsideDZone,
  isPlayerSnookered,
} from '../geometry';
import {
  applyMissDecision,
  cloneSnapshot,
  createInitialGameState,
  getRemainingPoints,
  resolveShot,
} from '../rules';
import { GameSettings, ShotTelemetry } from '../types';

const defaultSettings: GameSettings = {
  mode: 'local2p',
  variant: 'full15',
  foulAndMissEnabled: true,
  showAimGuide: true,
};

function emptyTelemetry(overrides: Partial<ShotTelemetry> = {}): ShotTelemetry {
  return {
    firstHitColor: null,
    firstHitBallId: null,
    pottedBalls: [],
    cuePotted: false,
    ballsOffTable: [],
    cushionContacts: 0,
    touchingBallIdsAtStart: [],
    touchingBallMoved: false,
    ...overrides,
  };
}

describe('Snooker Rules Engine', () => {
  it('initializes 22 balls and 147 remaining points for full 15-red snooker', () => {
    const state = createInitialGameState(defaultSettings);
    expect(state.balls).toHaveLength(22);
    expect(state.balls.filter((b) => b.color === 'red')).toHaveLength(15);
    expect(getRemainingPoints(state)).toBe(147);
    expect(state.ballInHand).toBe(true);
    expect(state.phase).toBe('red');
  });

  it('initializes 13 balls and 75 remaining points for Six Reds', () => {
    const state = createInitialGameState({
      ...defaultSettings,
      variant: 'sixReds',
    });
    expect(state.balls).toHaveLength(13);
    expect(state.balls.filter((b) => b.color === 'red')).toHaveLength(6);
    expect(getRemainingPoints(state)).toBe(75);
  });

  it('alternates Red -> Colour -> Red and respots colours while reds remain', () => {
    const state = createInitialGameState(defaultSettings);
    const red1 = state.balls.find((b) => b.id === 'red_1')!;
    red1.potted = true;

    const snap1 = cloneSnapshot(state);
    resolveShot(
      state,
      emptyTelemetry({ firstHitColor: 'red', pottedBalls: [red1] }),
      snap1
    );

    expect(state.players[0].score).toBe(1);
    expect(state.players[0].currentBreak).toBe(1);
    expect(state.phase).toBe('color_after_red');
    expect(state.currentPlayerIndex).toBe(0);

    // Pot black (7 pts)
    const black = state.balls.find((b) => b.id === 'black')!;
    black.potted = true;
    const snap2 = cloneSnapshot(state);
    resolveShot(
      state,
      emptyTelemetry({ firstHitColor: 'black', pottedBalls: [black] }),
      snap2
    );

    expect(state.players[0].score).toBe(8);
    expect(state.players[0].currentBreak).toBe(8);
    expect(state.phase).toBe('red');
    expect(black.potted).toBe(false); // Respotted!
    expect(black.x).toBeCloseTo(COLOR_SPOTS.black.x, 1);
  });

  it('respots colours to highest available spot when own spot is occupied', () => {
    const state = createInitialGameState(defaultSettings);
    const yellow = state.balls.find((b) => b.id === 'yellow')!;
    const red1 = state.balls.find((b) => b.id === 'red_1')!;

    // Place red_1 on yellow's spot
    red1.x = COLOR_SPOTS.yellow.x;
    red1.y = COLOR_SPOTS.yellow.y;
    yellow.potted = true;

    const spot = findFreeSpotForColor('yellow', state.balls, yellow.id);
    // Since black, pink, blue, brown, green spots are occupied by their own balls,
    // wait: if all other spots are occupied by their own balls, it should search towards top cushion!
    expect(spot.x).toBeGreaterThan(COLOR_SPOTS.yellow.x);

    // Now free the black spot and check priority -> should pick black spot!
    const black = state.balls.find((b) => b.id === 'black')!;
    black.potted = true;
    const spot2 = findFreeSpotForColor('yellow', state.balls, yellow.id);
    expect(spot2.x).toBeCloseTo(COLOR_SPOTS.black.x, 1);
    expect(spot2.y).toBeCloseTo(COLOR_SPOTS.black.y, 1);
  });

  it('calculates foul penalties accurately (min 4, max 7)', () => {
    // 1. Hitting black first when red is on -> 7 pts
    const state1 = createInitialGameState(defaultSettings);
    resolveShot(
      state1,
      emptyTelemetry({ firstHitColor: 'black' }),
      cloneSnapshot(state1)
    );
    expect(state1.players[1].score).toBe(7);
    expect(state1.currentPlayerIndex).toBe(1);

    // 2. Hitting red first when yellow is on -> 4 pts
    const state2 = createInitialGameState(defaultSettings);
    state2.phase = 'colors_in_order';
    state2.nextColorIndex = 0; // yellow
    resolveShot(
      state2,
      emptyTelemetry({ firstHitColor: 'red' }),
      cloneSnapshot(state2)
    );
    expect(state2.players[1].score).toBe(4);

    // 3. Potting cue ball when black is on -> 7 pts + ball in hand in D
    const state3 = createInitialGameState(defaultSettings);
    state3.phase = 'colors_in_order';
    state3.nextColorIndex = 5; // black
    resolveShot(
      state3,
      emptyTelemetry({ firstHitColor: 'black', cuePotted: true }),
      cloneSnapshot(state3)
    );
    expect(state3.players[1].score).toBe(7);
    expect(state3.ballInHand).toBe(true);
    const cue = state3.balls.find((b) => b.color === 'cue')!;
    expect(isInsideDZone(cue.x, cue.y, state3.balls)).toBe(true);
  });

  it('detects snookers and awards a free ball after a foul', () => {
    const state = createInitialGameState(defaultSettings);
    // Clear all reds except red_1, put cue ball behind blue so red_1 is snookered
    for (const b of state.balls) {
      if (b.color === 'red' && b.id !== 'red_1') b.potted = true;
      if (b.color !== 'cue' && b.color !== 'red' && b.color !== 'blue') {
        b.potted = true;
      }
    }
    const cue = state.balls.find((b) => b.color === 'cue')!;
    const blue = state.balls.find((b) => b.color === 'blue')!;
    const red1 = state.balls.find((b) => b.id === 'red_1')!;

    cue.x = 200;
    cue.y = TABLE_HEIGHT / 2;
    blue.x = 400;
    blue.y = TABLE_HEIGHT / 2;
    red1.x = 600;
    red1.y = TABLE_HEIGHT / 2;

    expect(isPlayerSnookered(state.balls, ['red'])).toBe(true);

    // Player 1 commits a foul (hits blue first) leaving Player 2 snookered
    resolveShot(
      state,
      emptyTelemetry({ firstHitColor: 'blue' }),
      cloneSnapshot(state)
    );
    expect(state.currentPlayerIndex).toBe(1);
    expect(state.freeBallAvailable).toBe(true);
  });

  it('triggers re-spotted black when scores are tied on final black', () => {
    const state = createInitialGameState(defaultSettings);
    for (const b of state.balls) {
      if (b.color !== 'cue' && b.color !== 'black') b.potted = true;
    }
    state.phase = 'colors_in_order';
    state.nextColorIndex = 5; // black
    state.players[0].score = 40;
    state.players[1].score = 47;

    const black = state.balls.find((b) => b.color === 'black')!;
    black.potted = true;
    resolveShot(
      state,
      emptyTelemetry({ firstHitColor: 'black', pottedBalls: [black] }),
      cloneSnapshot(state)
    );

    // 40 + 7 = 47 vs 47 -> Tied! Re-spotted black!
    expect(state.frameOver).toBeNull();
    expect(state.phase).toBe('respotted_black');
    expect(black.potted).toBe(false);
    expect(state.ballInHand).toBe(true);

    // Next pot of respotted black wins!
    black.potted = true;
    const shooter = state.currentPlayerIndex;
    resolveShot(
      state,
      emptyTelemetry({ firstHitColor: 'black', pottedBalls: [black] }),
      cloneSnapshot(state)
    );
    expect(state.frameOver).not.toBeNull();
    expect(state.frameOver!.winnerIndex).toBe(shooter);
  });

  it('supports Foul and a Miss restore_and_replay while keeping penalty points', () => {
    const state = createInitialGameState(defaultSettings);
    const cue = state.balls.find((b) => b.color === 'cue')!;
    const origX = cue.x;
    const origY = cue.y;
    const snap = cloneSnapshot(state);

    // Simulate cue ball moving elsewhere and missing all balls
    cue.x = 500;
    cue.y = 100;
    resolveShot(state, emptyTelemetry({ firstHitColor: null }), snap);

    expect(state.missDecision?.pending).toBe(true);
    expect(state.players[1].score).toBe(4);

    applyMissDecision(state, 'restore_and_replay');
    const restoredCue = state.balls.find((b) => b.color === 'cue')!;
    expect(state.missDecision).toBeNull();
    expect(state.currentPlayerIndex).toBe(0);
    expect(state.players[1].score).toBe(4);
    expect(restoredCue.x).toBe(origX);
    expect(restoredCue.y).toBe(origY);
  });
});
