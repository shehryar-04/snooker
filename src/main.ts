import './styles.css';
import {
  BALL_HEX_COLORS,
  BALL_RADIUS,
  MAX_SHOT_SPEED,
  MAX_TIP_OFFSET,
  ORDERED_COLORS,
  POCKETS,
} from './engine/constants';
import { canHitBothExtremeEdges, distance, findValidInHandPosition } from './engine/geometry';
import { applyCueStrike, clampCueTipOffset, stepPhysics } from './engine/physics';
import {
  applyMissDecision,
  cloneSnapshot,
  concedeFrame,
  createInitialGameState,
  getLegalTargetColors,
  getRemainingPoints,
  getTargetDescription,
  resolveShot,
} from './engine/rules';
import {
  BallColor,
  CueTipOffset,
  GameMode,
  GameSettings,
  GameSnapshot,
  GameState,
  RackVariant,
  ShotTelemetry,
} from './engine/types';
import {
  CameraMode,
  PottingAnimation,
  SnookerRenderer3D,
} from './ui/renderer';

const canvas = document.getElementById('snooker-canvas') as HTMLCanvasElement;
const renderer3d = new SnookerRenderer3D(canvas);

// HUD elements
const p1Card = document.getElementById('p1-card')!;
const p2Card = document.getElementById('p2-card')!;
const p1NameEl = document.getElementById('p1-name')!;
const p2NameEl = document.getElementById('p2-name')!;
const p1ScoreEl = document.getElementById('p1-score')!;
const p2ScoreEl = document.getElementById('p2-score')!;
const p1BreakEl = document.getElementById('p1-break')!;
const p2BreakEl = document.getElementById('p2-break')!;
const p1HighEl = document.getElementById('p1-high')!;
const p2HighEl = document.getElementById('p2-high')!;
const ballOnDot = document.getElementById('ball-on-dot')!;
const ballOnText = document.getElementById('ball-on-text')!;
const remPtsEl = document.getElementById('rem-pts')!;
const diffPtsEl = document.getElementById('diff-pts')!;
const statusBar = document.getElementById('status-bar')!;
const statusText = document.getElementById('status-text')!;
const statusBadges = document.getElementById('status-badges')!;

// Controls
const powerTrack = document.getElementById('power-track')!;
const powerFill = document.getElementById('power-fill')!;
const powerKnob = document.getElementById('power-knob')!;
const powerPct = document.getElementById('power-pct')!;
const spinPopover = document.getElementById('spin-popover')!;
const btnSpinToggle = document.getElementById('btn-spin-toggle')!;
const spinMiniDot = document.getElementById('spin-mini-dot')!;
const spinPad = document.getElementById('spin-pad')!;
const spinDot = document.getElementById('spin-dot')!;
const btnSpinReset = document.getElementById('btn-spin-reset')!;
const brassWheel = document.getElementById('brass-wheel')!;
const wheelRidges = document.getElementById('wheel-ridges')!;
const btnFreeBall = document.getElementById('btn-free-ball')!;
const btnCam = document.getElementById('btn-cam')!;
const btnConcede = document.getElementById('btn-concede')!;
const btnMenu = document.getElementById('btn-menu')!;

// Modals
const menuModal = document.getElementById('menu-modal')!;
const freeballModal = document.getElementById('freeball-modal')!;
const freeballOptions = document.getElementById('freeball-options')!;
const missModal = document.getElementById('miss-modal')!;
const missDesc = document.getElementById('miss-desc')!;
const gameoverModal = document.getElementById('gameover-modal')!;
const gameoverTitle = document.getElementById('gameover-title')!;
const gameoverReason = document.getElementById('gameover-reason')!;
const gameoverScores = document.getElementById('gameover-scores')!;

let settings: GameSettings = {
  mode: 'local2p',
  variant: 'full15',
  foulAndMissEnabled: true,
  showAimGuide: true,
};

let state: GameState = createInitialGameState(settings);
let cameraMode: CameraMode = '3d';

let baseAimAngle = 0;
let shotPower = 0;
let tipOffset: CueTipOffset = { x: 0, y: 0 };
let spinDragging = false;
let wheelDragging = false;
let lastWheelY = 0;
let wheelOffsetPx = 0;

let activeTelemetry: ShotTelemetry | null = null;
let snapshotBeforeShot: GameSnapshot | null = null;

// Canvas pointer state
let canvasDragMode: 'none' | 'aim' | 'place_cue' = 'none';
let lastAimClientX = 0;
let powerDragging = false;
let powerStartCoord = 0;

function getEffectiveAimAngle(): number {
  return baseAimAngle;
}

function autoAimAtLegalBall(): void {
  const cueBall = state.balls.find((b) => b.color === 'cue');
  if (!cueBall || cueBall.potted) return;

  const legalColors = getLegalTargetColors(state);
  const legalBalls = state.balls.filter(
    (b) => !b.potted && legalColors.includes(b.color)
  );
  if (legalBalls.length === 0) return;

  const unobstructed = legalBalls.filter((b) =>
    canHitBothExtremeEdges(cueBall, b, state.balls)
  );
  const candidates = unobstructed.length > 0 ? unobstructed : legalBalls;

  let best = candidates[0];
  let bestDist = Infinity;
  for (const b of candidates) {
    const d = distance(cueBall.x, cueBall.y, b.x, b.y);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }

  baseAimAngle = Math.atan2(best.y - cueBall.y, best.x - cueBall.x);
}

function resizeCanvas(): void {
  const rect = canvas.parentElement!.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer3d.setSize(rect.width, rect.height, dpr, cameraMode);
}

new ResizeObserver(resizeCanvas).observe(canvas.parentElement!);
resizeCanvas();

function updateHUD(): void {
  const [p1, p2] = state.players;
  p1NameEl.textContent = p1.name;
  p2NameEl.textContent = p2.name;
  p1ScoreEl.textContent = String(p1.score);
  p2ScoreEl.textContent = String(p2.score);
  p1BreakEl.textContent = String(p1.currentBreak);
  p2BreakEl.textContent = String(p2.currentBreak);
  p1HighEl.textContent = String(p1.highestBreak);
  p2HighEl.textContent = String(p2.highestBreak);

  const isPractice = state.settings.mode === 'practice';
  p2Card.style.opacity = isPractice ? '0.45' : '1';
  btnConcede.classList.toggle('hidden', isPractice || Boolean(state.frameOver));

  p1Card.classList.toggle('active', state.currentPlayerIndex === 0 && !state.frameOver);
  p2Card.classList.toggle('active', !isPractice && state.currentPlayerIndex === 1 && !state.frameOver);

  // Target ball on
  const legal = getLegalTargetColors(state);
  const dotColor: BallColor =
    state.freeBallAvailable && state.nominatedFreeBall
      ? state.nominatedFreeBall
      : state.phase === 'color_after_red'
      ? 'blue'
      : legal[0] ?? 'red';
  ballOnDot.style.background = BALL_HEX_COLORS[dotColor].fill;
  ballOnText.textContent = getTargetDescription(state);

  const rem = getRemainingPoints(state);
  remPtsEl.textContent = `Rem: ${rem}`;

  if (isPractice) {
    diffPtsEl.textContent = `Fouls: ${p1.foulsCommitted}`;
  } else {
    const diff = p1.score - p2.score;
    if (diff === 0) {
      diffPtsEl.textContent = 'Scores Tied';
    } else {
      const leader = diff > 0 ? p1.name : p2.name;
      diffPtsEl.textContent = `${leader} +${Math.abs(diff)}`;
    }
  }

  // Status bar
  statusText.textContent = state.lastFoulMessage ?? state.lastEventMessage;
  statusBar.classList.toggle('foul', Boolean(state.lastFoulMessage));

  statusBadges.innerHTML = '';
  if (state.ballInHand) addBadge('In-Hand (D)');
  if (state.isSnookered) addBadge('Snookered');
  if (state.touchingBallIds.length > 0) addBadge('Touching Ball');
  if (state.freeBallAvailable) addBadge('Free Ball');

  btnFreeBall.classList.toggle(
    'hidden',
    !state.freeBallAvailable || state.shotInProgress || Boolean(state.frameOver)
  );

  // Modals
  if (state.missDecision?.pending && !state.shotInProgress) {
    missDesc.textContent = `${state.players[state.missDecision.offenderIndex].name} missed (${state.missDecision.reason}). ${state.missDecision.foulPoints} penalty points awarded. Choose how to proceed:`;
    missModal.classList.remove('hidden');
  } else {
    missModal.classList.add('hidden');
  }

  if (state.frameOver) {
    gameoverTitle.textContent =
      state.frameOver.winnerIndex !== null
        ? `${state.players[state.frameOver.winnerIndex].name} Wins!`
        : 'Frame Complete';
    gameoverReason.textContent = state.frameOver.reason;
    gameoverScores.textContent = `${p1.name}: ${p1.score} (Hi Break ${p1.highestBreak})  |  ${p2.name}: ${p2.score} (Hi Break ${p2.highestBreak})`;
    gameoverModal.classList.remove('hidden');
  } else {
    gameoverModal.classList.add('hidden');
  }
}

function addBadge(label: string): void {
  const span = document.createElement('span');
  span.className = 'badge';
  span.textContent = label;
  statusBadges.appendChild(span);
}

function updatePowerUI(): void {
  const pct = Math.round(shotPower * 100);
  powerPct.textContent = `${pct}%`;
  powerFill.style.height = `${pct}%`;
  const trackH = powerTrack.clientHeight || 160;
  const knobH = powerKnob.clientHeight || 36;
  const maxTravel = Math.max(0, trackH - knobH - 8);
  powerKnob.style.top = `${4 + shotPower * maxTravel}px`;
}

function executeShot(power: number): void {
  if (state.shotInProgress || state.frameOver || state.missDecision?.pending) return;
  const cueBall = state.balls.find((b) => b.color === 'cue');
  if (!cueBall || cueBall.potted) return;

  const angle = getEffectiveAimAngle();
  const curvedPower = Math.pow(Math.max(0.05, power), 1.35);
  const speed = Math.max(1.2, curvedPower * MAX_SHOT_SPEED);
  snapshotBeforeShot = cloneSnapshot(state);

  activeTelemetry = {
    firstHitColor: null,
    firstHitBallId: null,
    pottedBalls: [],
    cuePotted: false,
    ballsOffTable: [],
    cushionContacts: 0,
    touchingBallIdsAtStart: [...state.touchingBallIds],
    touchingBallMoved: false,
  };

  applyCueStrike(cueBall, angle, speed, tipOffset);
  state.shotInProgress = true;
  state.lastFoulMessage = null;

  // Reset spin & power
  tipOffset = { x: 0, y: 0 };
  updateSpinUI();
  spinPopover.classList.add('hidden');
  shotPower = 0;
  updatePowerUI();
  updateHUD();
}

// Canvas Pointer Events (Aiming & Cue Ball Placement in D)
canvas.addEventListener('pointerdown', (e) => {
  if (state.shotInProgress || state.frameOver || state.missDecision?.pending) return;
  const cueBall = state.balls.find((b) => b.color === 'cue');
  if (!cueBall || cueBall.potted) return;

  canvas.setPointerCapture(e.pointerId);
  const rect = canvas.getBoundingClientRect();
  const tablePt = renderer3d.screenToTable(e.clientX - rect.left, e.clientY - rect.top);

  if (state.ballInHand && distance(tablePt.x, tablePt.y, cueBall.x, cueBall.y) < BALL_RADIUS * 3.5) {
    canvasDragMode = 'place_cue';
    const pos = findValidInHandPosition(tablePt.x, tablePt.y, state.balls);
    cueBall.x = pos.x;
    cueBall.y = pos.y;
  } else {
    canvasDragMode = 'aim';
    lastAimClientX = e.clientX;
    if (cameraMode === '2d') {
      baseAimAngle = Math.atan2(tablePt.y - cueBall.y, tablePt.x - cueBall.x);
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (canvasDragMode === 'none') return;
  const cueBall = state.balls.find((b) => b.color === 'cue');
  if (!cueBall) return;

  if (canvasDragMode === 'place_cue') {
    const rect = canvas.getBoundingClientRect();
    const tablePt = renderer3d.screenToTable(e.clientX - rect.left, e.clientY - rect.top);
    const pos = findValidInHandPosition(tablePt.x, tablePt.y, state.balls);
    cueBall.x = pos.x;
    cueBall.y = pos.y;
  } else if (canvasDragMode === 'aim') {
    if (cameraMode === '3d') {
      const dx = e.clientX - lastAimClientX;
      lastAimClientX = e.clientX;
      baseAimAngle += dx * 0.0045;
    } else {
      const rect = canvas.getBoundingClientRect();
      const tablePt = renderer3d.screenToTable(e.clientX - rect.left, e.clientY - rect.top);
      baseAimAngle = Math.atan2(tablePt.y - cueBall.y, tablePt.x - cueBall.x);
    }
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
  canvasDragMode = 'none';
});

// Power Track Pointer Events
powerTrack.addEventListener('pointerdown', (e) => {
  if (state.shotInProgress || state.frameOver || state.missDecision?.pending) return;
  powerTrack.setPointerCapture(e.pointerId);
  powerDragging = true;
  powerStartCoord = e.clientY;
  shotPower = 0;
  updatePowerUI();
});

powerTrack.addEventListener('pointermove', (e) => {
  if (!powerDragging) return;
  const trackH = Math.max(80, powerTrack.clientHeight - 40);
  const deltaY = e.clientY - powerStartCoord;
  shotPower = Math.max(0, Math.min(1, deltaY / trackH));
  updatePowerUI();
});

powerTrack.addEventListener('pointerup', (e) => {
  if (!powerDragging) return;
  if (powerTrack.hasPointerCapture(e.pointerId)) {
    powerTrack.releasePointerCapture(e.pointerId);
  }
  powerDragging = false;
  if (shotPower >= 0.05) {
    executeShot(shotPower);
  } else {
    shotPower = 0;
    updatePowerUI();
  }
});

// Brass Fine-Tuning Wheel
brassWheel.addEventListener('pointerdown', (e) => {
  if (state.shotInProgress || state.frameOver || state.missDecision?.pending) return;
  brassWheel.setPointerCapture(e.pointerId);
  wheelDragging = true;
  lastWheelY = e.clientY;
});

brassWheel.addEventListener('pointermove', (e) => {
  if (!wheelDragging) return;
  const dy = e.clientY - lastWheelY;
  lastWheelY = e.clientY;
  baseAimAngle += dy * 0.0012;
  wheelOffsetPx = (wheelOffsetPx + dy) % 16;
  wheelRidges.style.transform = `translateY(${wheelOffsetPx}px)`;
});

brassWheel.addEventListener('pointerup', (e) => {
  if (!wheelDragging) return;
  if (brassWheel.hasPointerCapture(e.pointerId)) {
    brassWheel.releasePointerCapture(e.pointerId);
  }
  wheelDragging = false;
});

function updateSpinUI(): void {
  // Map [-1, +1] to percentage [0%, 100%] (note: +y topspin moves dot UP on screen)
  const leftPct = 50 + tipOffset.x * 50;
  const topPct = 50 - tipOffset.y * 50;
  spinDot.style.left = `${leftPct}%`;
  spinDot.style.top = `${topPct}%`;
  spinMiniDot.style.left = `${leftPct}%`;
  spinMiniDot.style.top = `${topPct}%`;
}

btnSpinToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  spinPopover.classList.toggle('hidden');
});

document.addEventListener('pointerdown', (e) => {
  if (
    !spinPopover.classList.contains('hidden') &&
    !spinPopover.contains(e.target as Node) &&
    e.target !== btnSpinToggle
  ) {
    spinPopover.classList.add('hidden');
  }
});

function setTipFromPointer(clientX: number, clientY: number): void {
  const rect = spinPad.getBoundingClientRect();
  const nx = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
  const ny = -(clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
  tipOffset = clampCueTipOffset({ x: nx, y: ny });
  // Ensure UI stays strictly within MAX_TIP_OFFSET circle
  if (Math.hypot(tipOffset.x, tipOffset.y) > MAX_TIP_OFFSET + 1e-6) {
    tipOffset = clampCueTipOffset(tipOffset);
  }
  updateSpinUI();
}

spinPad.addEventListener('pointerdown', (e) => {
  if (state.shotInProgress || state.frameOver || state.missDecision?.pending) return;
  spinPad.setPointerCapture(e.pointerId);
  spinDragging = true;
  setTipFromPointer(e.clientX, e.clientY);
});

spinPad.addEventListener('pointermove', (e) => {
  if (!spinDragging) return;
  setTipFromPointer(e.clientX, e.clientY);
});

spinPad.addEventListener('pointerup', (e) => {
  if (!spinDragging) return;
  if (spinPad.hasPointerCapture(e.pointerId)) {
    spinPad.releasePointerCapture(e.pointerId);
  }
  spinDragging = false;
});

btnSpinReset.addEventListener('click', () => {
  tipOffset = { x: 0, y: 0 };
  updateSpinUI();
});

// Free Ball Nomination
btnFreeBall.addEventListener('click', () => {
  if (!state.freeBallAvailable) return;
  freeballOptions.innerHTML = '';
  for (const color of ORDERED_COLORS) {
    const ball = state.balls.find((b) => b.color === color);
    if (!ball || ball.potted) continue;
    const btn = document.createElement('button');
    btn.className = 'color-pick-btn';
    btn.style.background = BALL_HEX_COLORS[color].fill;
    btn.textContent = BALL_HEX_COLORS[color].label;
    btn.addEventListener('click', () => {
      state.nominatedFreeBall = color;
      state.lastEventMessage = `Nominated ${color.toUpperCase()} as Free Ball.`;
      freeballModal.classList.add('hidden');
      autoAimAtLegalBall();
      updateHUD();
    });
    freeballOptions.appendChild(btn);
  }
  freeballModal.classList.remove('hidden');
});

freeballModal.addEventListener('click', (e) => {
  if (e.target === freeballModal) {
    freeballModal.classList.add('hidden');
  }
});

// Foul & a Miss Decisions
document.getElementById('btn-miss-accept')!.addEventListener('click', () => {
  applyMissDecision(state, 'accept');
  autoAimAtLegalBall();
  updateHUD();
});
document.getElementById('btn-miss-again')!.addEventListener('click', () => {
  applyMissDecision(state, 'play_again_current');
  autoAimAtLegalBall();
  updateHUD();
});
document.getElementById('btn-miss-restore')!.addEventListener('click', () => {
  applyMissDecision(state, 'restore_and_replay');
  autoAimAtLegalBall();
  updateHUD();
});

// Camera Toggle (3D Player View / 2D Top View)
btnCam.addEventListener('click', () => {
  cameraMode = cameraMode === '3d' ? '2d' : '3d';
  btnCam.textContent = cameraMode === '3d' ? '3D' : '2D';
  resizeCanvas();
});

// Concede & Menu
btnConcede.addEventListener('click', () => {
  concedeFrame(state);
  updateHUD();
});

btnMenu.addEventListener('click', () => {
  menuModal.classList.remove('hidden');
});

document.getElementById('btn-close-menu')!.addEventListener('click', () => {
  menuModal.classList.add('hidden');
});

function setupSegmented(containerId: string, onSelect: (val: string) => void): void {
  const container = document.getElementById(containerId)!;
  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('button').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      onSelect(btn.dataset.val!);
    });
  });
}

setupSegmented('mode-select', (val) => {
  settings.mode = val as GameMode;
});
setupSegmented('variant-select', (val) => {
  settings.variant = val as RackVariant;
});

document.getElementById('toggle-miss')!.addEventListener('change', (e) => {
  settings.foulAndMissEnabled = (e.target as HTMLInputElement).checked;
  state.settings.foulAndMissEnabled = settings.foulAndMissEnabled;
});

document.getElementById('toggle-guide')!.addEventListener('change', (e) => {
  settings.showAimGuide = (e.target as HTMLInputElement).checked;
  state.settings.showAimGuide = settings.showAimGuide;
});

function startNewFrame(): void {
  state = createInitialGameState({ ...settings });
  tipOffset = { x: 0, y: 0 };
  updateSpinUI();
  spinPopover.classList.add('hidden');
  shotPower = 0;
  activeTelemetry = null;
  snapshotBeforeShot = null;
  autoAimAtLegalBall();
  updatePowerUI();
  updateHUD();
  menuModal.classList.add('hidden');
}

document.getElementById('btn-start-new')!.addEventListener('click', startNewFrame);
document.getElementById('btn-play-again')!.addEventListener('click', startNewFrame);

// Main Game Loop (Fixed 60Hz physics timestep + render interpolation for 60/120/144Hz)
const FIXED_STEP_MS = 1000 / 60;
let lastFrameTime = performance.now();
let accumulatorMs = 0;
const prevPositions = new Map<string, { x: number; y: number }>();
const activePottingAnims: {
  color: BallColor;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  elapsedMs: number;
  durationMs: number;
}[] = [];

function spawnPottingAnim(color: BallColor, x: number, y: number): void {
  let bestPocket = POCKETS[0];
  let bestDist = Infinity;
  for (const p of POCKETS) {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < bestDist) {
      bestDist = d;
      bestPocket = p;
    }
  }
  activePottingAnims.push({
    color,
    startX: x,
    startY: y,
    targetX: bestPocket.x,
    targetY: bestPocket.y,
    elapsedMs: 0,
    durationMs: 280,
  });
}

function loop(now: number): void {
  const elapsed = Math.min(50, Math.max(0, now - lastFrameTime));
  lastFrameTime = now;
  accumulatorMs += elapsed;

  // Advance active potting animations
  for (let i = activePottingAnims.length - 1; i >= 0; i--) {
    activePottingAnims[i].elapsedMs += elapsed;
    if (activePottingAnims[i].elapsedMs >= activePottingAnims[i].durationMs) {
      activePottingAnims.splice(i, 1);
    }
  }

  while (accumulatorMs >= FIXED_STEP_MS) {
    if (state.shotInProgress && activeTelemetry && snapshotBeforeShot) {
      const wasPotted = new Set<string>();
      for (const b of state.balls) {
        if (b.potted) {
          wasPotted.add(b.id);
        } else {
          prevPositions.set(b.id, { x: b.x, y: b.y });
        }
      }
      const stillMoving = stepPhysics(state.balls, activeTelemetry);
      for (const b of state.balls) {
        if (b.potted && !wasPotted.has(b.id)) {
          spawnPottingAnim(b.color, b.x, b.y);
        }
      }
      if (!stillMoving) {
        state.shotInProgress = false;
        prevPositions.clear();
        resolveShot(state, activeTelemetry, snapshotBeforeShot);
        activeTelemetry = null;
        snapshotBeforeShot = null;
        if (!state.frameOver && !state.missDecision?.pending) {
          autoAimAtLegalBall();
        }
        updateHUD();
      }
    }
    accumulatorMs -= FIXED_STEP_MS;
  }

  const interp = state.shotInProgress
    ? { alpha: accumulatorMs / FIXED_STEP_MS, prevPositions }
    : undefined;

  const animSnapshots: PottingAnimation[] = activePottingAnims.map((a) => ({
    color: a.color,
    startX: a.startX,
    startY: a.startY,
    targetX: a.targetX,
    targetY: a.targetY,
    progress: a.elapsedMs / a.durationMs,
  }));

  renderer3d.render(
    state,
    getEffectiveAimAngle(),
    shotPower,
    interp,
    animSnapshots
  );
  requestAnimationFrame(loop);
}

autoAimAtLegalBall();
updatePowerUI();
updateHUD();
requestAnimationFrame(loop);
