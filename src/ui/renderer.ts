import * as THREE from 'three';
import {
  BALL_HEX_COLORS,
  BALL_RADIUS,
  BAULK_X,
  COLOR_SPOTS,
  CUSHION_THICKNESS,
  D_CENTER_Y,
  D_RADIUS,
  getTableRailPolygons,
  MAX_SHOT_SPEED,
  POCKETS,
  RESTITUTION_BALL,
  ROLLING_DECEL,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from '../engine/constants';
import { computeAimGuide } from '../engine/physics';
import { getLegalTargetColors } from '../engine/rules';
import { Ball, BallColor, GameState } from '../engine/types';

export type CameraMode = '3d' | '2d';

export interface RenderInterpolation {
  alpha: number;
  prevPositions: Map<string, { x: number; y: number }>;
}

export interface PottingAnimation {
  color: BallColor;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number; // 0..1
}

function toWorldX(tx: number): number {
  return tx - TABLE_WIDTH / 2;
}

function toWorldZ(ty: number): number {
  return ty - TABLE_HEIGHT / 2;
}

function estimateTravelDistance(v: number): number {
  if (v <= 0.1) return 0;
  return ((v * v) / (2 * (ROLLING_DECEL + v * 0.0012))) * 0.78;
}

function getRailPolygons(): [number, number][][] {
  return getTableRailPolygons().map((r) => [...r.face, ...r.back]);
}

export class SnookerRenderer3D {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private ballPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_RADIUS);

  private ballMeshes = new Map<string, THREE.Group>();
  private lastBallPos = new Map<string, { x: number; y: number }>();
  private pottingPool: THREE.Mesh[] = [];

  private dZoneFill!: THREE.Mesh;
  private cueGroup!: THREE.Group;
  private aimLine!: THREE.Line;
  private targetLine!: THREE.Line;
  private ghostRing!: THREE.Mesh;

  private cssWidth = 800;
  private cssHeight = 500;
  private cameraMode: CameraMode = '3d';
  private camPos = new THREE.Vector3(-600, 200, 0);
  private camLook = new THREE.Vector3(0, 0, 0);
  private camInitialized = false;
  private shotSideDir = new THREE.Vector3(-1, 0, 0);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090d16);
    this.scene.fog = new THREE.Fog(0x090d16, 1900, 3800);

    this.camera = new THREE.PerspectiveCamera(46, 16 / 10, 10, 5000);

    this.setupLighting();
    this.buildTable();
    this.buildCueStick();
    this.buildAimGuide();
  }

  private setupLighting(): void {
    const ambient = new THREE.AmbientLight(0xffffff, 0.48);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xfef9c3, 0x0b2919, 0.52);
    this.scene.add(hemi);

    // Overhead snooker canopy lights
    const lightPositions: [number, number, number][] = [
      [-320, 760, -80],
      [320, 760, 80],
    ];
    for (const [lx, ly, lz] of lightPositions) {
      const dir = new THREE.DirectionalLight(0xfffbeb, 1.15);
      dir.position.set(lx, ly, lz);
      dir.castShadow = true;
      dir.shadow.mapSize.width = 1024;
      dir.shadow.mapSize.height = 1024;
      dir.shadow.camera.near = 200;
      dir.shadow.camera.far = 1600;
      dir.shadow.camera.left = -850;
      dir.shadow.camera.right = 850;
      dir.shadow.camera.top = 500;
      dir.shadow.camera.bottom = -500;
      dir.shadow.bias = -0.0005;
      this.scene.add(dir);
    }
  }

  private buildTable(): void {
    // 1. Baize cloth surface (top face at y = 0)
    const clothGeo = new THREE.BoxGeometry(TABLE_WIDTH + 40, 14, TABLE_HEIGHT + 40);
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x116d3d,
      roughness: 0.88,
      metalness: 0.02,
    });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.set(0, -7, 0);
    cloth.receiveShadow = true;
    this.scene.add(cloth);

    // 2. Baulk line, D-zone, and spot markers
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
    });

    const baulkPts = [
      new THREE.Vector3(toWorldX(BAULK_X), 0.25, toWorldZ(0)),
      new THREE.Vector3(toWorldX(BAULK_X), 0.25, toWorldZ(TABLE_HEIGHT)),
    ];
    this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(baulkPts), lineMat));

    const dPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / 32;
      dPts.push(
        new THREE.Vector3(
          toWorldX(BAULK_X + Math.cos(a) * D_RADIUS),
          0.25,
          toWorldZ(D_CENTER_Y + Math.sin(a) * D_RADIUS)
        )
      );
    }
    this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(dPts), lineMat));

    // D-zone in-hand highlight
    const dGeo = new THREE.CircleGeometry(D_RADIUS, 32, Math.PI / 2, Math.PI);
    dGeo.rotateX(-Math.PI / 2);
    const dMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.1,
    });
    this.dZoneFill = new THREE.Mesh(dGeo, dMat);
    this.dZoneFill.position.set(toWorldX(BAULK_X), 0.2, toWorldZ(D_CENTER_Y));
    this.scene.add(this.dZoneFill);

    // Spot markers
    const spotGeo = new THREE.CircleGeometry(2.6, 16);
    spotGeo.rotateX(-Math.PI / 2);
    const spotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.4,
    });
    for (const s of Object.values(COLOR_SPOTS)) {
      const spot = new THREE.Mesh(spotGeo, spotMat);
      spot.position.set(toWorldX(s.x), 0.25, toWorldZ(s.y));
      this.scene.add(spot);
    }

    // 3. Pockets (brass plates + dark pocket wells)
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb8863b,
      roughness: 0.28,
      metalness: 0.78,
    });
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x050507 });

    for (const p of POCKETS) {
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius + 5, p.radius + 5, 2, 24),
        brassMat
      );
      rim.position.set(toWorldX(p.x), -0.4, toWorldZ(p.y));
      this.scene.add(rim);

      const hole = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius, p.radius * 0.85, 16, 24),
        holeMat
      );
      hole.position.set(toWorldX(p.x), -7.2, toWorldZ(p.y));
      this.scene.add(hole);
    }

    // 4. 6 Extruded Cushion Rails & Angled Pocket Jaws
    const cushionMat = new THREE.MeshStandardMaterial({
      color: 0x0e693b,
      roughness: 0.72,
      metalness: 0.05,
    });

    for (const poly of getRailPolygons()) {
      const shape = new THREE.Shape();
      shape.moveTo(toWorldX(poly[0][0]), -toWorldZ(poly[0][1]));
      for (let i = 1; i < poly.length; i++) {
        shape.lineTo(toWorldX(poly[i][0]), -toWorldZ(poly[i][1]));
      }
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: BALL_RADIUS * 1.35,
        bevelEnabled: true,
        bevelThickness: 1.8,
        bevelSize: 1.4,
        bevelSegments: 2,
      });
      geo.rotateX(-Math.PI / 2);

      const mesh = new THREE.Mesh(geo, cushionMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // 5. Mahogany Wooden Outer Frame
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x4a2210,
      roughness: 0.42,
      metalness: 0.08,
    });
    const frameH = 42;
    const frameY = -10;
    const outerW = TABLE_WIDTH + CUSHION_THICKNESS * 2;
    const outerH = TABLE_HEIGHT + CUSHION_THICKNESS * 2;
    const railW = CUSHION_THICKNESS - 16;

    const addBeam = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), woodMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    };

    // Top & Bottom mahogany rails
    addBeam(outerW, frameH, railW, 0, frameY, -(TABLE_HEIGHT / 2 + 16 + railW / 2));
    addBeam(outerW, frameH, railW, 0, frameY, TABLE_HEIGHT / 2 + 16 + railW / 2);
    // Left & Right mahogany rails
    addBeam(railW, frameH, outerH - railW * 2, -(TABLE_WIDTH / 2 + 16 + railW / 2), frameY, 0);
    addBeam(railW, frameH, outerH - railW * 2, TABLE_WIDTH / 2 + 16 + railW / 2, frameY, 0);
  }

  private buildCueStick(): void {
    this.cueGroup = new THREE.Group();

    // International 57-inch (~1453mm -> 570 units at 0.39227 units/mm) snooker cue
    // Exact 9mm tip radius: 9 * (1400 / 3569) = 3.53 units
    // rotateZ(-PI/2) maps +Y (radiusTop, smaller) -> +X (tip) and -Y (radiusBottom, larger) -> -X (butt)
    const tipR = 9 * (TABLE_WIDTH / 3569); // ~3.53 units

    const tipGeo = new THREE.CylinderGeometry(tipR * 0.96, tipR, 3, 16);
    tipGeo.rotateZ(-Math.PI / 2);
    const tip = new THREE.Mesh(tipGeo, new THREE.MeshStandardMaterial({ color: 0x60a5fa }));
    tip.position.x = -1.5;
    this.cueGroup.add(tip);

    const ferruleGeo = new THREE.CylinderGeometry(tipR, tipR + 0.05, 5, 16);
    ferruleGeo.rotateZ(-Math.PI / 2);
    const ferrule = new THREE.Mesh(
      ferruleGeo,
      new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.65, roughness: 0.3 })
    );
    ferrule.position.x = -5.5;
    this.cueGroup.add(ferrule);

    const shaftLen = 336;
    const midR = 4.9;
    const shaftGeo = new THREE.CylinderGeometry(tipR + 0.05, midR, shaftLen, 16);
    shaftGeo.rotateZ(-Math.PI / 2);
    const shaft = new THREE.Mesh(
      shaftGeo,
      new THREE.MeshStandardMaterial({ color: 0xe6c29f, roughness: 0.35 })
    );
    shaft.position.x = -(8 + shaftLen / 2);
    shaft.castShadow = true;
    this.cueGroup.add(shaft);

    const buttLen = 226;
    const buttR = 6.6;
    const buttGeo = new THREE.CylinderGeometry(midR, buttR, buttLen, 16);
    buttGeo.rotateZ(-Math.PI / 2);
    const butt = new THREE.Mesh(
      buttGeo,
      new THREE.MeshStandardMaterial({ color: 0x3f1d0b, roughness: 0.28 })
    );
    butt.position.x = -(8 + shaftLen + buttLen / 2);
    butt.castShadow = true;
    this.cueGroup.add(butt);

    this.scene.add(this.cueGroup);
  }

  private buildAimGuide(): void {
    const aimMat = new THREE.LineDashedMaterial({
      color: 0xffffff,
      dashSize: 8,
      gapSize: 7,
      transparent: true,
      opacity: 0.55,
    });
    this.aimLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      aimMat
    );
    this.aimLine.frustumCulled = false;
    this.aimLine.renderOrder = 10;
    this.scene.add(this.aimLine);

    const targetMat = new THREE.LineDashedMaterial({
      color: 0xfacc15,
      dashSize: 6,
      gapSize: 5,
      transparent: true,
      opacity: 0.6,
    });
    this.targetLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      targetMat
    );
    this.targetLine.frustumCulled = false;
    this.targetLine.renderOrder = 11;
    this.scene.add(this.targetLine);

    const ringGeo = new THREE.RingGeometry(BALL_RADIUS - 0.85, BALL_RADIUS, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ghostRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
      })
    );
    this.ghostRing.frustumCulled = false;
    this.ghostRing.renderOrder = 10;
    this.scene.add(this.ghostRing);
  }

  private getOrCreateBallMesh(ball: Ball): THREE.Group {
    let group = this.ballMeshes.get(ball.id);
    if (group) return group;

    group = new THREE.Group();
    const palette = BALL_HEX_COLORS[ball.color];
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.fill),
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.95,
      clearcoatRoughness: 0.1,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 28, 20), mat);
    sphere.castShadow = true;
    sphere.receiveShadow = true;
    group.add(sphere);

    // Subtle pro-cup spin dots on cue ball so topspin/backspin/side spin are visible
    if (ball.color === 'cue') {
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
      const dotGeo = new THREE.SphereGeometry(1.5, 10, 10);
      const offsets: [number, number, number][] = [
        [0, BALL_RADIUS - 0.6, 0],
        [0, -(BALL_RADIUS - 0.6), 0],
        [BALL_RADIUS - 0.6, 0, 0],
        [-(BALL_RADIUS - 0.6), 0, 0],
      ];
      for (const [dx, dy, dz] of offsets) {
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.set(dx, dy, dz);
        group.add(dot);
      }
    }

    this.scene.add(group);
    this.ballMeshes.set(ball.id, group);
    this.lastBallPos.set(ball.id, { x: ball.x, y: ball.y });
    return group;
  }

  public setSize(cssWidth: number, cssHeight: number, dpr: number, cameraMode: CameraMode): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.cameraMode = cameraMode;
    this.renderer.setPixelRatio(Math.min(dpr, 2));
    this.renderer.setSize(this.cssWidth, this.cssHeight, false);
    this.camera.aspect = this.cssWidth / this.cssHeight;
    this.camera.updateProjectionMatrix();
  }

  public screenToTable(sx: number, sy: number): { x: number; y: number } {
    const ndc = new THREE.Vector2(
      (sx / this.cssWidth) * 2 - 1,
      -(sy / this.cssHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.ballPlane, hit)) {
      return {
        x: hit.x + TABLE_WIDTH / 2,
        y: hit.z + TABLE_HEIGHT / 2,
      };
    }
    return { x: TABLE_WIDTH / 2, y: TABLE_HEIGHT / 2 };
  }

  public render(
    state: GameState,
    aimAngle: number,
    shotPower: number,
    interp?: RenderInterpolation,
    pottingAnims: PottingAnimation[] = []
  ): void {
    this.dZoneFill.visible = state.ballInHand && !state.shotInProgress;

    const cueBall = state.balls.find((b) => b.color === 'cue');

    // 1. Update Camera
    if (this.cameraMode === '2d') {
      const portrait = this.cssHeight > this.cssWidth * 1.05;
      this.camera.fov = 34;
      this.camera.updateProjectionMatrix();

      const span = portrait ? TABLE_WIDTH + 160 : TABLE_HEIGHT + 160;
      const dist = (span / 2) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const aspectFit = portrait
        ? (TABLE_HEIGHT + 160) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect)
        : (TABLE_WIDTH + 160) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect);
      const camY = Math.max(dist, aspectFit);

      this.camera.position.set(0, camY, 0);
      this.camera.up.set(portrait ? 1 : 0, 0, portrait ? 0 : -1);
      this.camera.lookAt(0, 0, 0);
      this.camInitialized = false;
    } else {
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.camera.up.set(0, 1, 0);

      if (cueBall && !cueBall.potted && !state.shotInProgress) {
        const dirX = Math.cos(aimAngle);
        const dirZ = Math.sin(aimAngle);
        this.shotSideDir.set(-dirX, 0, -dirZ);
        const targetPos = new THREE.Vector3(
          toWorldX(cueBall.x) - dirX * 360,
          195,
          toWorldZ(cueBall.y) - dirZ * 360
        );
        const targetLook = new THREE.Vector3(
          toWorldX(cueBall.x) + dirX * 340,
          0,
          toWorldZ(cueBall.y) + dirZ * 340
        );

        if (!this.camInitialized) {
          this.camPos.copy(targetPos);
          this.camLook.copy(targetLook);
          this.camInitialized = true;
        } else {
          this.camPos.lerp(targetPos, 0.22);
          this.camLook.lerp(targetLook, 0.22);
        }
      } else if (state.shotInProgress) {
        // Smoothly zoom out to an elevated broadcast action view following moving balls
        let sumX = 0;
        let sumZ = 0;
        let count = 0;
        for (const b of state.balls) {
          if (b.potted) continue;
          const speed = Math.hypot(b.vx, b.vy);
          if (speed > 0.15 || b.color === 'cue') {
            sumX += toWorldX(b.x);
            sumZ += toWorldZ(b.y);
            count++;
          }
        }
        const focusX = count > 0 ? (sumX / count) * 0.65 : 0;
        const focusZ = count > 0 ? (sumZ / count) * 0.65 : 0;

        const actionPos = new THREE.Vector3(
          focusX * 0.5 + this.shotSideDir.x * 520,
          720,
          focusZ * 0.5 + this.shotSideDir.z * 520 + 260
        );
        const actionLook = new THREE.Vector3(focusX, 0, focusZ);

        this.camPos.lerp(actionPos, 0.06);
        this.camLook.lerp(actionLook, 0.08);
      }

      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }

    // 2. Update Ball Positions & Rolling/Spinning Rotations
    const getRenderBall = (b: Ball): Ball => {
      if (!interp || !state.shotInProgress) return b;
      const prev = interp.prevPositions.get(b.id);
      if (!prev) return b;
      return {
        ...b,
        x: prev.x + (b.x - prev.x) * interp.alpha,
        y: prev.y + (b.y - prev.y) * interp.alpha,
      };
    };

    for (const b of state.balls) {
      const mesh = this.getOrCreateBallMesh(b);
      if (b.potted) {
        mesh.visible = false;
        this.lastBallPos.set(b.id, { x: b.x, y: b.y });
        continue;
      }

      mesh.visible = true;
      const rb = getRenderBall(b);
      mesh.position.set(toWorldX(rb.x), BALL_RADIUS, toWorldZ(rb.y));

      // Rotate ball visually from displacement & spinZ
      const prev = this.lastBallPos.get(b.id) ?? { x: rb.x, y: rb.y };
      const dx = rb.x - prev.x;
      const dz = rb.y - prev.y;
      const moveDist = Math.hypot(dx, dz);
      if (moveDist > 1e-4) {
        const axis = new THREE.Vector3(dz, 0, -dx).normalize();
        const q = new THREE.Quaternion().setFromAxisAngle(axis, moveDist / BALL_RADIUS);
        mesh.quaternion.premultiply(q);
      }
      if (state.shotInProgress && b.spinZ && Math.abs(b.spinZ) > 0.05) {
        const qz = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          (b.spinZ / BALL_RADIUS) * 0.12
        );
        mesh.quaternion.premultiply(qz);
      }
      this.lastBallPos.set(b.id, { x: rb.x, y: rb.y });
    }

    // 3. Potting Drop Animations
    while (this.pottingPool.length < pottingAnims.length) {
      const pm = new THREE.Mesh(
        new THREE.SphereGeometry(BALL_RADIUS, 20, 16),
        new THREE.MeshPhysicalMaterial({ clearcoat: 0.9, roughness: 0.18 })
      );
      this.scene.add(pm);
      this.pottingPool.push(pm);
    }
    for (let i = 0; i < this.pottingPool.length; i++) {
      const pm = this.pottingPool[i];
      if (i >= pottingAnims.length) {
        pm.visible = false;
        continue;
      }
      const anim = pottingAnims[i];
      const ease = 1 - Math.pow(1 - Math.min(1, Math.max(0, anim.progress)), 2);
      const x = anim.startX + (anim.targetX - anim.startX) * ease;
      const z = anim.startY + (anim.targetY - anim.startY) * ease;
      const y = BALL_RADIUS * (1 - 2.6 * ease);
      const scale = Math.max(0.2, 1 - 0.55 * ease);

      pm.visible = true;
      pm.position.set(toWorldX(x), y, toWorldZ(z));
      pm.scale.setScalar(scale);
      const mat = pm.material as THREE.MeshPhysicalMaterial;
      mat.color.set(BALL_HEX_COLORS[anim.color].fill);
    }

    // 4. Cue Stick & Aim Guide
    const showCue =
      !state.shotInProgress &&
      !state.frameOver &&
      !state.missDecision?.pending &&
      cueBall &&
      !cueBall.potted;

    if (showCue && cueBall) {
      this.cueGroup.visible = true;
      const pullBack = 18 + shotPower * 75;
      const tipY = BALL_RADIUS + 1.5;

      // Compute minimum cue elevation pitch so the cue never passes through cushions or balls behind the cue ball
      let minPitch = 0.085; // ~4.9 deg natural stance clears cushions & mahogany rails
      const backX = -Math.cos(aimAngle);
      const backY = -Math.sin(aimAngle);

      // Check clearance over cushion/frame height (top ~16) near the cue ball
      for (const d of [30, 80, 160, 280]) {
        const px = cueBall.x + backX * d;
        const py = cueBall.y + backY * d;
        if (px < 0 || px > TABLE_WIDTH || py < 0 || py > TABLE_HEIGHT) {
          const reqPitch = Math.atan2(18 - tipY + 4, d);
          if (reqPitch > minPitch) minPitch = reqPitch;
        }
      }

      // Check clearance over any object ball directly behind the cue ball
      for (const b of state.balls) {
        if (b.potted || b.id === cueBall.id) continue;
        const dx = b.x - cueBall.x;
        const dy = b.y - cueBall.y;
        const along = dx * backX + dy * backY;
        if (along > pullBack && along < 570) {
          const perp = Math.abs(dx * -backY + dy * backX);
          if (perp < BALL_RADIUS + 5.5) {
            const topHeight = BALL_RADIUS * 2 + 5 - tipY;
            const reqPitch = Math.atan2(topHeight, along);
            if (reqPitch > minPitch) minPitch = reqPitch;
          }
        }
      }

      minPitch = Math.min(0.45, minPitch);

      // Negative Z rotation pitches the -X cue butt UPWARD (+Y) above the table
      this.cueGroup.position.set(toWorldX(cueBall.x), tipY, toWorldZ(cueBall.y));
      this.cueGroup.rotation.set(0, -aimAngle, -minPitch);
      this.cueGroup.translateX(-pullBack);

      if (state.settings.showAimGuide) {
        const legalColors = getLegalTargetColors(state);
        const hit = computeAimGuide(cueBall, aimAngle, state.balls);
        const isLegalHit = hit.targetBall === null || legalColors.includes(hit.targetBall.color);

        const distToHit = Math.hypot(hit.hitX - cueBall.x, hit.hitY - cueBall.y);
        const hasPowerPull = shotPower >= 0.05;
        const launchSpeed = hasPowerPull
          ? Math.max(1.2, Math.pow(shotPower, 1.35) * MAX_SHOT_SPEED)
          : 0;
        const cueReach = hasPowerPull ? estimateTravelDistance(launchSpeed) : Infinity;
        const reachesHit = cueReach >= distToHit;

        const aimEndX = reachesHit
          ? hit.hitX
          : cueBall.x + Math.cos(aimAngle) * cueReach;
        const aimEndY = reachesHit
          ? hit.hitY
          : cueBall.y + Math.sin(aimAngle) * cueReach;

        const aimColor = !reachesHit
          ? 0xf59e0b
          : isLegalHit
            ? 0xffffff
            : 0xf87171;
        (this.aimLine.material as THREE.LineDashedMaterial).color.setHex(aimColor);
        (this.ghostRing.material as THREE.MeshBasicMaterial).color.setHex(aimColor);

        this.aimLine.geometry.setFromPoints([
          new THREE.Vector3(toWorldX(cueBall.x), BALL_RADIUS, toWorldZ(cueBall.y)),
          new THREE.Vector3(toWorldX(aimEndX), BALL_RADIUS, toWorldZ(aimEndY)),
        ]);
        this.aimLine.geometry.computeBoundingSphere();
        this.aimLine.computeLineDistances();
        this.aimLine.visible = true;

        this.ghostRing.position.set(toWorldX(hit.hitX), 0.35, toWorldZ(hit.hitY));
        this.ghostRing.visible = reachesHit;

        if (
          reachesHit &&
          hit.targetBall &&
          hit.targetDirX !== undefined &&
          hit.targetDirY !== undefined
        ) {
          const targetAngle = Math.atan2(hit.targetDirY, hit.targetDirX);
          const targetHit = computeAimGuide(hit.targetBall, targetAngle, state.balls);
          const obstacleDist = Math.hypot(
            targetHit.hitX - hit.targetBall.x,
            targetHit.hitY - hit.targetBall.y
          );

          let previewDist = Math.min(120, obstacleDist);
          if (hasPowerPull) {
            const cutCos = Math.max(
              0,
              Math.cos(aimAngle) * hit.targetDirX + Math.sin(aimAngle) * hit.targetDirY
            );
            const remainingFrac = Math.sqrt(Math.max(0, 1 - distToHit / Math.max(1, cueReach)));
            const vImpact = launchSpeed * remainingFrac;
            const vTarget = vImpact * ((1 + RESTITUTION_BALL) * 0.5) * cutCos;
            const targetReach = estimateTravelDistance(vTarget);
            previewDist = Math.min(targetReach, obstacleDist);
          }

          const endX = hit.targetBall.x + hit.targetDirX * previewDist;
          const endY = hit.targetBall.y + hit.targetDirY * previewDist;

          const targetColor = !isLegalHit
            ? 0xf87171
            : hasPowerPull
              ? 0x22c55e
              : 0xfacc15;
          (this.targetLine.material as THREE.LineDashedMaterial).color.setHex(targetColor);
          this.targetLine.geometry.setFromPoints([
            new THREE.Vector3(toWorldX(hit.targetBall.x), BALL_RADIUS, toWorldZ(hit.targetBall.y)),
            new THREE.Vector3(toWorldX(endX), BALL_RADIUS, toWorldZ(endY)),
          ]);
          this.targetLine.geometry.computeBoundingSphere();
          this.targetLine.computeLineDistances();
          this.targetLine.visible = previewDist > 2;
        } else {
          this.targetLine.visible = false;
        }
      } else {
        this.aimLine.visible = false;
        this.ghostRing.visible = false;
        this.targetLine.visible = false;
      }
    } else {
      this.cueGroup.visible = false;
      this.aimLine.visible = false;
      this.ghostRing.visible = false;
      this.targetLine.visible = false;
    }

    this.renderer.render(this.scene, this.camera);
  }
}
