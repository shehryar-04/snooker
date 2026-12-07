import {
  BALL_RADIUS,
  BALL_VALUES,
  COLOR_SPOTS,
  DEFAULT_CUE_SPOT,
  ORDERED_COLORS,
  TABLE_HEIGHT,
} from './constants';
import {
  findFreeSpotForColor,
  findValidInHandPosition,
  getTouchingBallIds,
  isPlayerSnookered,
} from './geometry';
import {
  Ball,
  BallColor,
  GameSettings,
  GameSnapshot,
  GameState,
  PlayerState,
  ShotTelemetry,
} from './types';

function createPlayer(name: string): PlayerState {
  return {
    name,
    score: 0,
    currentBreak: 0,
    highestBreak: 0,
    foulsCommitted: 0,
  };
}

export function createRackBalls(variant: 'full15' | 'sixReds'): Ball[] {
  const balls: Ball[] = [];

  // Cue ball
  balls.push({
    id: 'cue',
    color: 'cue',
    value: 0,
    x: DEFAULT_CUE_SPOT.x,
    y: DEFAULT_CUE_SPOT.y,
    vx: 0,
    vy: 0,
    potted: false,
  });

  // 6 Coloured balls
  for (const color of ORDERED_COLORS) {
    const spot = COLOR_SPOTS[color];
    balls.push({
      id: color,
      color,
      value: BALL_VALUES[color],
      x: spot.x,
      y: spot.y,
      vx: 0,
      vy: 0,
      potted: false,
    });
  }

  // Red triangle behind pink
  const rows = variant === 'full15' ? 5 : 3;
  const apexX = COLOR_SPOTS.pink.x + BALL_RADIUS * 2 + 2.5;
  const apexY = TABLE_HEIGHT / 2;
  const dx = BALL_RADIUS * Math.sqrt(3) + 0.4;
  const dy = BALL_RADIUS * 2 + 0.4;

  let redCount = 0;
  for (let row = 0; row < rows; row++) {
    const rowX = apexX + row * dx;
    const startY = apexY - (row * dy) / 2;
    for (let col = 0; col <= row; col++) {
      redCount++;
      balls.push({
        id: `red_${redCount}`,
        color: 'red',
        value: 1,
        x: rowX,
        y: startY + col * dy,
        vx: 0,
        vy: 0,
        potted: false,
      });
    }
  }

  return balls;
}

export function createInitialGameState(
  settings: GameSettings,
  player1Name = 'Player 1',
  player2Name = 'Player 2'
): GameState {
  const balls = createRackBalls(settings.variant);
  return {
    settings,
    balls,
    players: [
      createPlayer(player1Name),
      createPlayer(settings.mode === 'practice' ? 'Practice' : player2Name),
    ],
    currentPlayerIndex: 0,
    phase: 'red',
    nextColorIndex: 0,
    ballInHand: true,
    freeBallAvailable: false,
    nominatedFreeBall: null,
    isSnookered: false,
    touchingBallIds: [],
    isBreakOff: true,
    shotInProgress: false,
    consecutiveMisses: 0,
    missDecision: null,
    frameOver: null,
    lastEventMessage: 'Break off from inside the D-zone. Hit a Red first.',
    lastFoulMessage: null,
  };
}

export function cloneSnapshot(state: GameState): GameSnapshot {
  return {
    balls: state.balls.map((b) => ({ ...b })),
    players: [{ ...state.players[0] }, { ...state.players[1] }],
    currentPlayerIndex: state.currentPlayerIndex,
    phase: state.phase,
    nextColorIndex: state.nextColorIndex,
    ballInHand: state.ballInHand,
    freeBallAvailable: state.freeBallAvailable,
    nominatedFreeBall: state.nominatedFreeBall,
    isBreakOff: state.isBreakOff,
    consecutiveMisses: state.consecutiveMisses,
  };
}

export function getLegalTargetColors(state: GameState): BallColor[] {
  let base: BallColor[];
  switch (state.phase) {
    case 'red':
      base = ['red'];
      break;
    case 'color_after_red':
      base = [...ORDERED_COLORS];
      break;
    case 'colors_in_order':
      base = [ORDERED_COLORS[state.nextColorIndex] ?? 'black'];
      break;
    case 'respotted_black':
      base = ['black'];
      break;
  }

  if (state.freeBallAvailable && state.nominatedFreeBall) {
    return Array.from(new Set([...base, state.nominatedFreeBall]));
  }
  return base;
}

export function getRemainingPoints(state: GameState): number {
  const activeReds = state.balls.filter((b) => !b.potted && b.color === 'red').length;

  if (state.phase === 'red') {
    return activeReds * 8 + 27;
  }
  if (state.phase === 'color_after_red') {
    return activeReds * 8 + 7 + 27;
  }
  if (state.phase === 'respotted_black') {
    return 7;
  }

  let sum = 0;
  for (let i = state.nextColorIndex; i < ORDERED_COLORS.length; i++) {
    sum += BALL_VALUES[ORDERED_COLORS[i]];
  }
  return sum;
}

export function getTargetDescription(state: GameState): string {
  if (state.freeBallAvailable && state.nominatedFreeBall) {
    return `Free Ball (${state.nominatedFreeBall.toUpperCase()})`;
  }
  switch (state.phase) {
    case 'red':
      return 'Red (1)';
    case 'color_after_red':
      return 'Any Colour (2–7)';
    case 'colors_in_order': {
      const c = ORDERED_COLORS[state.nextColorIndex] ?? 'black';
      return `${c.charAt(0).toUpperCase() + c.slice(1)} (${BALL_VALUES[c]})`;
    }
    case 'respotted_black':
      return 'Re-spotted Black (7)';
  }
}

function respotColorBall(balls: Ball[], color: Exclude<BallColor, 'cue' | 'red'>): void {
  const ball = balls.find((b) => b.color === color);
  if (!ball) return;
  const spot = findFreeSpotForColor(color, balls, ball.id);
  ball.x = spot.x;
  ball.y = spot.y;
  ball.vx = 0;
  ball.vy = 0;
  ball.potted = false;
}

function respotCueBallInD(balls: Ball[]): void {
  const cue = balls.find((b) => b.color === 'cue');
  if (!cue) return;
  const pos = findValidInHandPosition(DEFAULT_CUE_SPOT.x, DEFAULT_CUE_SPOT.y, balls);
  cue.x = pos.x;
  cue.y = pos.y;
  cue.vx = 0;
  cue.vy = 0;
  cue.potted = false;
}

function getBaseBallOnPenalty(state: GameState): number {
  if (state.phase === 'red') return 1;
  if (state.phase === 'color_after_red') return 4;
  if (state.phase === 'respotted_black') return 7;
  const c = ORDERED_COLORS[state.nextColorIndex] ?? 'black';
  return BALL_VALUES[c];
}

function activeRedsCount(balls: Ball[]): number {
  return balls.filter((b) => !b.potted && b.color === 'red').length;
}

function advanceColorsInOrderPhase(state: GameState): void {
  while (state.nextColorIndex < ORDERED_COLORS.length) {
    const color = ORDERED_COLORS[state.nextColorIndex];
    const ball = state.balls.find((b) => b.color === color);
    if (ball && !ball.potted) {
      return;
    }
    state.nextColorIndex++;
  }
}

function checkFrameEndAfterBlackOrTie(state: GameState, reason: string): boolean {
  const [p1, p2] = state.players;
  if (state.settings.mode === 'practice') {
    state.frameOver = {
      winnerIndex: 0,
      reason: `Practice frame complete! Score: ${p1.score}`,
      conceded: false,
    };
    return true;
  }

  if (p1.score === p2.score) {
    // Re-spotted black!
    state.phase = 'respotted_black';
    respotColorBall(state.balls, 'black');
    respotCueBallInD(state.balls);
    state.ballInHand = true;
    state.freeBallAvailable = false;
    state.nominatedFreeBall = null;
    state.currentPlayerIndex = Math.random() < 0.5 ? 0 : 1;
    state.lastEventMessage = `Scores tied (${p1.score}–${p2.score})! Re-spotted Black — ${state.players[state.currentPlayerIndex].name} plays from the D.`;
    return false;
  }

  const winnerIndex: 0 | 1 = p1.score > p2.score ? 0 : 1;
  state.frameOver = {
    winnerIndex,
    reason,
    conceded: false,
  };
  return true;
}

export function resolveShot(
  state: GameState,
  telemetry: ShotTelemetry,
  snapshotBeforeShot: GameSnapshot
): void {
  for (const b of state.balls) {
    b.spinZ = 0;
  }
  const legalColors = getLegalTargetColors(state);
  const currentPlayer = state.players[state.currentPlayerIndex];
  const opponentIndex: 0 | 1 = state.currentPlayerIndex === 0 ? 1 : 0;
  const opponent = state.players[opponentIndex];

  const touchingLegalAtStart = telemetry.touchingBallIdsAtStart.some((id) => {
    const b = state.balls.find((ball) => ball.id === id);
    return b && legalColors.includes(b.color);
  });

  // Determine fouls
  const foulReasons: string[] = [];
  let maxFoulBallVal = getBaseBallOnPenalty(state);

  if (telemetry.touchingBallMoved) {
    foulReasons.push('Moved a touching ball');
  }

  if (telemetry.cuePotted) {
    foulReasons.push('Cue ball pocketed (scratch)');
  }

  if (telemetry.firstHitColor === null) {
    if (!touchingLegalAtStart) {
      foulReasons.push('Missed all object balls');
    }
  } else if (!legalColors.includes(telemetry.firstHitColor)) {
    foulReasons.push(`Hit ${telemetry.firstHitColor} first`);
    maxFoulBallVal = Math.max(maxFoulBallVal, BALL_VALUES[telemetry.firstHitColor]);
  }

  // Check potted balls legality
  const pottedColors = telemetry.pottedBalls.map((b) => b.color);
  for (const pb of telemetry.pottedBalls) {
    if (!legalColors.includes(pb.color)) {
      foulReasons.push(`Potted ${pb.color} (not on)`);
      maxFoulBallVal = Math.max(maxFoulBallVal, BALL_VALUES[pb.color]);
    }
  }

  // On color_after_red, potting 2+ different colours in one stroke is a foul
  if (state.phase === 'color_after_red') {
    const pottedColourBalls = telemetry.pottedBalls.filter((b) => b.color !== 'red');
    if (pottedColourBalls.length > 1) {
      foulReasons.push('Potted multiple colours in one stroke');
      for (const cb of pottedColourBalls) {
        maxFoulBallVal = Math.max(maxFoulBallVal, BALL_VALUES[cb.color]);
      }
    }
  }

  const isFoul = foulReasons.length > 0;
  const foulPoints = Math.min(7, Math.max(4, maxFoulBallVal));

  // Clear break-off and free ball nomination state for next turn
  const wasFreeBallShot = state.freeBallAvailable && state.nominatedFreeBall !== null;
  const nominatedColor = state.nominatedFreeBall;
  state.isBreakOff = false;
  state.ballInHand = false;
  state.freeBallAvailable = false;
  state.nominatedFreeBall = null;

  if (isFoul) {
    // End break
    currentPlayer.currentBreak = 0;
    currentPlayer.foulsCommitted += 1;

    // Respot any colours potted during a foul (reds stay potted)
    for (const pb of telemetry.pottedBalls) {
      if (pb.color !== 'red' && pb.color !== 'cue') {
        respotColorBall(state.balls, pb.color);
      }
    }

    if (telemetry.cuePotted) {
      respotCueBallInD(state.balls);
      state.ballInHand = true;
    }

    if (state.settings.mode === 'local2p') {
      opponent.score += foulPoints;
    }

    const reasonText = foulReasons[0];
    state.lastFoulMessage = `FOUL (${foulPoints} pts): ${reasonText}`;
    state.lastEventMessage =
      state.settings.mode === 'local2p'
        ? `${currentPlayer.name} fouled (${reasonText}). ${opponent.name} +${foulPoints} pts.`
        : `Foul: ${reasonText} (${foulPoints} pts).`;

    // If only black remains (or respotted black), a foul ends the frame unless tied
    if (
      state.phase === 'respotted_black' ||
      (state.phase === 'colors_in_order' && state.nextColorIndex === 5)
    ) {
      if (checkFrameEndAfterBlackOrTie(state, `${opponent.name} wins on final black foul!`)) {
        return;
      }
      state.touchingBallIds = getTouchingBallIds(state.balls);
      return;
    }

    // Update phase if reds ran out during foul
    if (state.phase === 'color_after_red') {
      state.phase = activeRedsCount(state.balls) > 0 ? 'red' : 'colors_in_order';
      if (state.phase === 'colors_in_order') {
        state.nextColorIndex = 0;
        advanceColorsInOrderPhase(state);
      }
    } else if (state.phase === 'red' && activeRedsCount(state.balls) === 0) {
      state.phase = 'colors_in_order';
      state.nextColorIndex = 0;
      advanceColorsInOrderPhase(state);
    }

    // Foul and a miss check (when missed all object balls in 2P mode)
    const isMiss = telemetry.firstHitColor === null && !touchingLegalAtStart;
    if (
      state.settings.foulAndMissEnabled &&
      state.settings.mode === 'local2p' &&
      isMiss &&
      !telemetry.cuePotted
    ) {
      state.consecutiveMisses += 1;
      if (state.consecutiveMisses >= 3 && !isPlayerSnookered(snapshotBeforeShot.balls, legalColors)) {
        state.frameOver = {
          winnerIndex: opponentIndex,
          reason: `${currentPlayer.name} missed a visible ball on 3 times consecutively.`,
          conceded: false,
        };
        return;
      }

      state.missDecision = {
        pending: true,
        offenderIndex: state.currentPlayerIndex,
        foulPoints,
        reason: reasonText,
        snapshotBeforeShot,
      };
      state.currentPlayerIndex = opponentIndex;
      return;
    }

    state.consecutiveMisses = 0;

    // Switch turn in 2P mode
    if (state.settings.mode === 'local2p') {
      state.currentPlayerIndex = opponentIndex;
    }

    // Check free ball if incoming player is snookered
    const nextLegal = getLegalTargetColors(state);
    const snookered = isPlayerSnookered(state.balls, nextLegal);
    state.isSnookered = snookered;
    if (snookered && state.settings.mode === 'local2p' && !state.ballInHand) {
      state.freeBallAvailable = true;
      state.lastEventMessage += ' Free ball awarded!';
    }

    state.touchingBallIds = getTouchingBallIds(state.balls);
    return;
  }

  // Legal shot!
  state.lastFoulMessage = null;
  state.consecutiveMisses = 0;

  if (telemetry.pottedBalls.length === 0) {
    // No ball potted -> end break & switch turn
    currentPlayer.currentBreak = 0;

    if (state.phase === 'color_after_red') {
      state.phase = activeRedsCount(state.balls) > 0 ? 'red' : 'colors_in_order';
      if (state.phase === 'colors_in_order') {
        state.nextColorIndex = 0;
        advanceColorsInOrderPhase(state);
      }
    }

    if (state.settings.mode === 'local2p') {
      state.currentPlayerIndex = opponentIndex;
    }

    const nextLegal = getLegalTargetColors(state);
    state.isSnookered = isPlayerSnookered(state.balls, nextLegal);
    state.touchingBallIds = getTouchingBallIds(state.balls);

    const hitText = telemetry.firstHitColor
      ? `Hit ${telemetry.firstHitColor}`
      : 'Played away from touching ball';
    state.lastEventMessage =
      state.settings.mode === 'local2p'
        ? `${hitText}. ${state.players[state.currentPlayerIndex].name}'s turn.`
        : `${hitText}. No pot.`;
    return;
  }

  // Legal pot(s)!
  let pointsScored = 0;

  if (wasFreeBallShot && nominatedColor) {
    // Nominated free ball scores the value of the actual ball on, and is respotted
    const freeBallOnValue =
      state.phase === 'red'
        ? 1
        : state.phase === 'colors_in_order'
        ? BALL_VALUES[ORDERED_COLORS[state.nextColorIndex] ?? 'black']
        : 1;

    for (const pb of telemetry.pottedBalls) {
      if (pb.color === nominatedColor) {
        pointsScored += freeBallOnValue;
        respotColorBall(state.balls, nominatedColor as Exclude<BallColor, 'cue' | 'red'>);
      } else {
        pointsScored += BALL_VALUES[pb.color];
      }
    }

    // After potting a free ball when red was on, player goes to a colour!
    if (state.phase === 'red') {
      state.phase = 'color_after_red';
    } else if (state.phase === 'colors_in_order') {
      advanceColorsInOrderPhase(state);
    }
  } else if (state.phase === 'red') {
    pointsScored = pottedColors.length; // each red = 1
    state.phase = 'color_after_red';
  } else if (state.phase === 'color_after_red') {
    const pottedColor = telemetry.pottedBalls[0].color;
    pointsScored = BALL_VALUES[pottedColor];
    if (activeRedsCount(state.balls) > 0) {
      respotColorBall(state.balls, pottedColor as Exclude<BallColor, 'cue' | 'red'>);
      state.phase = 'red';
    } else {
      // Last colour after the final red is STILL respotted!
      respotColorBall(state.balls, pottedColor as Exclude<BallColor, 'cue' | 'red'>);
      state.phase = 'colors_in_order';
      state.nextColorIndex = 0;
      advanceColorsInOrderPhase(state);
    }
  } else if (state.phase === 'colors_in_order') {
    const pottedColor = telemetry.pottedBalls[0].color;
    pointsScored = BALL_VALUES[pottedColor];
    currentPlayer.score += pointsScored;
    currentPlayer.currentBreak += pointsScored;
    if (currentPlayer.currentBreak > currentPlayer.highestBreak) {
      currentPlayer.highestBreak = currentPlayer.currentBreak;
    }

    if (pottedColor === 'black') {
      checkFrameEndAfterBlackOrTie(
        state,
        `${currentPlayer.name} clears the colours and wins the frame!`
      );
      state.touchingBallIds = getTouchingBallIds(state.balls);
      return;
    }

    state.nextColorIndex++;
    advanceColorsInOrderPhase(state);
    state.isSnookered = isPlayerSnookered(state.balls, getLegalTargetColors(state));
    state.touchingBallIds = getTouchingBallIds(state.balls);
    state.lastEventMessage = `${currentPlayer.name} potted ${pottedColor} (+${pointsScored}). Break: ${currentPlayer.currentBreak}.`;
    return;
  } else if (state.phase === 'respotted_black') {
    pointsScored = 7;
    currentPlayer.score += 7;
    currentPlayer.currentBreak += 7;
    if (currentPlayer.currentBreak > currentPlayer.highestBreak) {
      currentPlayer.highestBreak = currentPlayer.currentBreak;
    }
    state.frameOver = {
      winnerIndex: state.currentPlayerIndex,
      reason: `${currentPlayer.name} pots the re-spotted Black to win!`,
      conceded: false,
    };
    return;
  }

  currentPlayer.score += pointsScored;
  currentPlayer.currentBreak += pointsScored;
  if (currentPlayer.currentBreak > currentPlayer.highestBreak) {
    currentPlayer.highestBreak = currentPlayer.currentBreak;
  }

  const nextLegal = getLegalTargetColors(state);
  state.isSnookered = isPlayerSnookered(state.balls, nextLegal);
  state.touchingBallIds = getTouchingBallIds(state.balls);
  state.lastEventMessage = `${currentPlayer.name} scored +${pointsScored}! Break: ${currentPlayer.currentBreak}.`;
}

export function applyMissDecision(
  state: GameState,
  choice: 'accept' | 'play_again_current' | 'restore_and_replay'
): void {
  if (!state.missDecision || !state.missDecision.pending) return;

  const { offenderIndex, snapshotBeforeShot } = state.missDecision;
  state.missDecision = null;

  if (choice === 'accept') {
    // Opponent plays from current position
    const nextLegal = getLegalTargetColors(state);
    state.isSnookered = isPlayerSnookered(state.balls, nextLegal);
    if (state.isSnookered) {
      state.freeBallAvailable = true;
    }
    state.lastEventMessage = `${state.players[state.currentPlayerIndex].name} accepted the position.`;
    return;
  }

  if (choice === 'play_again_current') {
    state.currentPlayerIndex = offenderIndex;
    state.freeBallAvailable = false;
    state.nominatedFreeBall = null;
    state.lastEventMessage = `${state.players[offenderIndex].name} must play again from the current position.`;
    return;
  }

  // restore_and_replay: keep the foul points already awarded, restore ball positions & phase
  const currentScores: [number, number] = [
    state.players[0].score,
    state.players[1].score,
  ];
  const currentHighest: [number, number] = [
    state.players[0].highestBreak,
    state.players[1].highestBreak,
  ];
  const currentFouls: [number, number] = [
    state.players[0].foulsCommitted,
    state.players[1].foulsCommitted,
  ];

  state.balls = snapshotBeforeShot.balls.map((b) => ({ ...b }));
  state.phase = snapshotBeforeShot.phase;
  state.nextColorIndex = snapshotBeforeShot.nextColorIndex;
  state.ballInHand = snapshotBeforeShot.ballInHand;
  state.freeBallAvailable = snapshotBeforeShot.freeBallAvailable;
  state.nominatedFreeBall = snapshotBeforeShot.nominatedFreeBall;
  state.isBreakOff = snapshotBeforeShot.isBreakOff;
  state.currentPlayerIndex = offenderIndex;

  state.players[0].score = currentScores[0];
  state.players[1].score = currentScores[1];
  state.players[0].highestBreak = currentHighest[0];
  state.players[1].highestBreak = currentHighest[1];
  state.players[0].foulsCommitted = currentFouls[0];
  state.players[1].foulsCommitted = currentFouls[1];
  state.players[offenderIndex].currentBreak = 0;

  state.touchingBallIds = getTouchingBallIds(state.balls);
  state.isSnookered = isPlayerSnookered(state.balls, getLegalTargetColors(state));
  state.lastEventMessage = `Balls restored! ${state.players[offenderIndex].name} must replay the shot.`;
}

export function concedeFrame(state: GameState): void {
  if (state.frameOver || state.settings.mode === 'practice') return;
  const winnerIndex: 0 | 1 = state.currentPlayerIndex === 0 ? 1 : 0;
  state.frameOver = {
    winnerIndex,
    reason: `${state.players[state.currentPlayerIndex].name} conceded the frame.`,
    conceded: true,
  };
}
