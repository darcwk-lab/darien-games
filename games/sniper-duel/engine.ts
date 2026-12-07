// 狙击对决 · three.js 回合制 1v1 狙击引擎（无倒计时、无限玩）
import * as THREE from "three";
import { Sfx } from "./audio";

export type Part = "head" | "neck" | "chest" | "stomach" | "pelvis" | "arm" | "leg";
export const PART_INFO: Record<Part, { dmg: number; en: string; zh: string }> = {
  head: { dmg: 80, en: "HEADSHOT", zh: "爆头" },
  neck: { dmg: 60, en: "NECK SHOT", zh: "颈部命中" },
  chest: { dmg: 45, en: "RIB SHOT", zh: "肋骨命中" },
  stomach: { dmg: 35, en: "STOMACH SHOT", zh: "腹部命中" },
  pelvis: { dmg: 30, en: "PELVIS SHOT", zh: "骨盆命中" },
  arm: { dmg: 18, en: "ARM SHOT", zh: "手臂命中" },
  leg: { dmg: 20, en: "LEG SHOT", zh: "腿部命中" },
};

export type Phase = "intro" | "enemyTurn" | "playerReady" | "aim" | "playerShot" | "hide" | "win" | "lose";
export type Hud = {
  phase: Phase;
  status: string; statusZh: string;
  playerHp: number; enemyHp: number;
  enemyName: string; stage: number;
  label: { en: string; zh: string; dmg: number; kind: "hit" | "miss" | "hurt" } | null;
  scope: boolean; flash: number; ammo: number;
};
export type Stats = { wins: number; bestStreak: number; streak: number; shots: number; hits: number; headshots: number };

const NAMES = ["Rex", "SlyFox", "Viper", "Ghost", "Hawk", "Wolf", "Blaze", "Raven", "Cobra", "Tank", "Bolt", "Shadow", "Ace", "Duke", "Jinx", "Moose", "Fang", "Storm"];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (t: number) => t * t * (3 - 2 * t);
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
class Cancelled extends Error {}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  return t;
}
const lam = (color: number | string, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

// ---------------- 角色 ----------------
type Look = { shirt: number; pants: number; skin: number; hair: number; vest: boolean; shoes: number };
class Character {
  root = new THREE.Group(); hips = new THREE.Group(); spine = new THREE.Group(); head = new THREE.Group();
  armL = new THREE.Group(); armR = new THREE.Group(); foreL = new THREE.Group(); foreR = new THREE.Group();
  thighL = new THREE.Group(); thighR = new THREE.Group(); shinL = new THREE.Group(); shinR = new THREE.Group();
  rifle = new THREE.Group(); muzzle = new THREE.Object3D();
  body: { mesh: THREE.Mesh; mat: THREE.Material }[] = [];
  xrayParts: THREE.Object3D[] = [];
  ghosts: THREE.Mesh[] = [];
  hitboxes: THREE.Mesh[] = [];
  crouch = 0; aim = 0; fall = 0; flinch = 0;
  targetCrouch = 0; targetAim = 0;
  private xrayOn = false;

  constructor(look: Look, mats: { xrayBody: THREE.Material; bone: THREE.Material; joint: THREE.Material; organ: THREE.Material; organ2: THREE.Material; ghost: THREE.Material; hit: THREE.Material }, vestTex?: THREE.Texture) {
    const skin = lam(look.skin), shirt = lam(look.shirt), pants = lam(look.pants), hair = lam(look.hair), shoes = lam(look.shoes);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ghost = true) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m);
      this.body.push({ mesh: m, mat });
      if (ghost) { const gm = new THREE.Mesh(geo, mats.ghost); gm.position.copy(m.position); gm.renderOrder = 10; gm.visible = false; parent.add(gm); this.ghosts.push(gm); }
      return m;
    };
    const bone = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.visible = false; m.renderOrder = 2; parent.add(m); this.xrayParts.push(m); return m;
    };
    const hitbox = (parent: THREE.Object3D, part: Part, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.hit); m.position.set(x, y, z); m.userData.part = part; parent.add(m); this.hitboxes.push(m);
    };
    const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const boneCyl = (len: number, r = 0.028) => new THREE.CylinderGeometry(r, r * 0.85, len, 6);
    const jointG = new THREE.SphereGeometry(0.04, 8, 6);

    this.root.add(this.hips); this.hips.position.y = 0.98;
    // 骨盆
    add(this.hips, B(0.42, 0.18, 0.26), pants, 0, 0, 0);
    bone(this.hips, new THREE.TorusGeometry(0.12, 0.035, 5, 10), mats.bone, 0, 0, 0).scale.set(1.1, 0.6, 1);
    hitbox(this.hips, "pelvis", 0.44, 0.22, 0.3, 0, 0, 0);
    // 躯干
    this.hips.add(this.spine); this.spine.position.y = 0.06;
    add(this.spine, B(0.46, 0.6, 0.26), shirt, 0, 0.32, 0);
    if (look.vest) {
      const vestMat = lam(0x1d1f24);
      const vm = vestTex ? new THREE.MeshLambertMaterial({ map: vestTex }) : vestMat;
      // 背心（背后有 CRAZY 7）：前面是黑色，后面贴图
      add(this.spine, B(0.48, 0.48, 0.12), vestMat, 0, 0.36, -0.08, false);
      add(this.spine, B(0.48, 0.48, 0.04), vm, 0, 0.36, 0.13, false);
    }
    // 衣领 + 脖子
    add(this.spine, new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), skin, 0, 0.66, 0);
    hitbox(this.spine, "neck", 0.14, 0.1, 0.14, 0, 0.66, 0);
    hitbox(this.spine, "chest", 0.48, 0.32, 0.3, 0, 0.46, 0);
    hitbox(this.spine, "stomach", 0.46, 0.26, 0.3, 0, 0.17, 0);
    // 脊椎 + 肋骨 + 器官
    for (let i = 0; i < 9; i++) {
      bone(this.spine, new THREE.CylinderGeometry(0.03, 0.03, 0.045, 6), mats.bone, 0, 0.04 + i * 0.07, 0.07);
      bone(this.spine, new THREE.CylinderGeometry(0.034, 0.034, 0.015, 6), mats.joint, 0, 0.075 + i * 0.07, 0.07);
    }
    for (let i = 0; i < 6; i++) {
      const r = bone(this.spine, new THREE.TorusGeometry(0.17 - Math.abs(i - 2) * 0.01, 0.012, 4, 14, Math.PI * 1.7), mats.bone, 0, 0.28 + i * 0.055, 0);
      r.rotation.set(Math.PI / 2, 0, Math.PI / 2 + Math.PI * 0.15); r.scale.set(1, 0.62, 1);
    }
    bone(this.spine, B(0.04, 0.22, 0.02), mats.bone, 0, 0.42, -0.1);
    bone(this.spine, new THREE.SphereGeometry(0.075, 8, 6), mats.organ, -0.07, 0.43, -0.01).scale.set(0.8, 1.3, 0.8);
    bone(this.spine, new THREE.SphereGeometry(0.075, 8, 6), mats.organ, 0.07, 0.43, -0.01).scale.set(0.8, 1.3, 0.8);
    bone(this.spine, new THREE.SphereGeometry(0.045, 8, 6), mats.organ, -0.02, 0.38, -0.06);
    for (let i = 0; i < 7; i++) bone(this.spine, new THREE.SphereGeometry(0.04, 6, 5), mats.organ2, rnd(-0.1, 0.1), rnd(0.08, 0.22), rnd(-0.08, 0.02));
    bone(this.spine, B(0.5, 0.03, 0.03), mats.bone, 0, 0.6, -0.04); // 锁骨
    // 头
    this.spine.add(this.head); this.head.position.y = 0.7;
    add(this.head, B(0.24, 0.27, 0.25), skin, 0, 0.14, 0);
    add(this.head, B(0.26, 0.09, 0.27), hair, 0, 0.3, 0.01);
    add(this.head, B(0.26, 0.15, 0.06), hair, 0, 0.21, 0.12);
    const eyeM = lam(0x222222);
    add(this.head, B(0.04, 0.03, 0.01), eyeM, -0.055, 0.16, -0.126, false);
    add(this.head, B(0.04, 0.03, 0.01), eyeM, 0.055, 0.16, -0.126, false);
    add(this.head, B(0.04, 0.05, 0.03), skin, 0, 0.11, -0.13, false);
    hitbox(this.head, "head", 0.28, 0.32, 0.3, 0, 0.15, 0);
    bone(this.head, new THREE.SphereGeometry(0.12, 10, 8), mats.bone, 0, 0.16, 0).scale.set(0.95, 1.05, 1.05);
    bone(this.head, new THREE.SphereGeometry(0.09, 8, 6), mats.organ, 0, 0.19, 0.01);
    bone(this.head, B(0.15, 0.05, 0.1), mats.bone, 0, 0.04, -0.05);
    // 手臂
    const arm = (sh: THREE.Group, fore: THREE.Group, side: number) => {
      this.spine.add(sh); sh.position.set(0.29 * side, 0.58, 0);
      add(sh, B(0.13, 0.32, 0.13), shirt, 0, -0.14, 0);
      hitbox(sh, "arm", 0.15, 0.32, 0.15, 0, -0.14, 0);
      bone(sh, boneCyl(0.28), mats.bone, 0, -0.15, 0); bone(sh, jointG, mats.joint, 0, 0, 0);
      sh.add(fore); fore.position.y = -0.3;
      add(fore, B(0.11, 0.26, 0.11), skin, 0, -0.13, 0);
      add(fore, B(0.1, 0.1, 0.1), skin, 0, -0.29, 0);
      hitbox(fore, "arm", 0.13, 0.36, 0.13, 0, -0.16, 0);
      bone(fore, boneCyl(0.26, 0.022), mats.bone, 0, -0.14, 0); bone(fore, jointG, mats.joint, 0, 0, 0);
    };
    arm(this.armL, this.foreL, -1); arm(this.armR, this.foreR, 1);
    // 腿
    const leg = (th: THREE.Group, sh: THREE.Group, side: number) => {
      this.hips.add(th); th.position.set(0.11 * side, -0.05, 0);
      add(th, B(0.17, 0.45, 0.18), pants, 0, -0.22, 0);
      hitbox(th, "leg", 0.19, 0.45, 0.2, 0, -0.22, 0);
      bone(th, boneCyl(0.42, 0.032), mats.bone, 0, -0.22, 0); bone(th, jointG, mats.joint, 0, 0, 0);
      th.add(sh); sh.position.y = -0.45;
      add(sh, B(0.15, 0.42, 0.16), pants, 0, -0.2, 0);
      add(sh, B(0.16, 0.08, 0.26), shoes, 0, -0.43, -0.05);
      hitbox(sh, "leg", 0.17, 0.46, 0.2, 0, -0.22, 0);
      bone(sh, boneCyl(0.4, 0.026), mats.bone, 0, -0.2, 0); bone(sh, jointG, mats.joint, 0, 0, 0);
    };
    leg(this.thighL, this.shinL, -1); leg(this.thighR, this.shinR, 1);
    // 步枪
    const gunM = lam(0x2a2a2a), woodM = lam(0x7a4a22);
    const g = this.rifle;
    const gp = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const mm = new THREE.Mesh(geo, m); mm.position.set(x, y, z); mm.castShadow = true; g.add(mm); };
    gp(B(0.06, 0.08, 0.5), woodM, 0, 0, 0.15);
    gp(B(0.04, 0.04, 0.7), gunM, 0, 0.02, -0.4);
    gp(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 8).rotateX(Math.PI / 2), gunM, 0, 0.09, -0.05);
    gp(B(0.04, 0.1, 0.05), gunM, 0, -0.07, -0.02);
    g.add(this.muzzle); this.muzzle.position.set(0, 0.02, -0.78);
    this.spine.add(g);
    this.root.traverse(o => { o.frustumCulled = false; });
  }

  setXray(on: boolean, xrayBody: THREE.Material) {
    if (on === this.xrayOn) return; this.xrayOn = on;
    for (const b of this.body) { b.mesh.material = on ? xrayBody : b.mat; b.mesh.renderOrder = on ? 5 : 0; }
    for (const x of this.xrayParts) x.visible = on;
  }
  setRifleVisible(on: boolean) { this.rifle.visible = on; }
  setGhost(on: boolean) { for (const g of this.ghosts) g.visible = on; }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * 7);
    this.crouch += (this.targetCrouch - this.crouch) * k;
    this.aim += (this.targetAim - this.aim) * k;
    this.flinch = Math.max(0, this.flinch - dt * 2.5);
    const c = this.crouch, a = this.aim;
    this.hips.position.y = 0.98 - 0.43 * c;
    this.thighL.rotation.x = this.thighR.rotation.x = 1.4 * c;
    this.shinL.rotation.x = this.shinR.rotation.x = -1.9 * c;
    this.thighL.rotation.z = -0.12 * c; this.thighR.rotation.z = 0.12 * c;
    this.spine.rotation.x = -0.35 * c + this.flinch * 0.5;
    this.head.rotation.x = 0.25 * c;
    // 手臂：蹲 → 抱枪；瞄准 → 举枪
    this.armR.rotation.x = 0.4 * (1 - a) + 1.35 * a; this.foreR.rotation.x = 0.9 * (1 - a) + 0.25 * a;
    this.armL.rotation.x = 0.5 * (1 - a) + 1.45 * a; this.foreL.rotation.x = 0.8 * (1 - a) + 0.15 * a;
    this.armL.rotation.z = -0.1 - 0.0 * a; this.armL.rotation.y = 0.5 * a;
    this.armR.rotation.z = 0.1;
    // 步枪：背上 ↔ 肩上
    const back = new THREE.Vector3(0, 0.38, 0.19), shoulder = new THREE.Vector3(0.14, 0.56, -0.32);
    this.rifle.position.lerpVectors(back, shoulder, a);
    const qBack = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.15, 0, 0.6));
    const qAim = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35 * c * 0 + 0.0, 0, 0));
    this.rifle.quaternion.slerpQuaternions(qBack, qAim, a);
    // 倒地
    if (this.fall > 0) { this.root.rotation.x = -this.fall * 1.45 * (this.root.userData.fallDir ?? 1); this.root.position.y = (this.root.userData.baseY ?? 0) + Math.sin(this.fall * Math.PI) * 0.2; }
  }
}

// ---------------- 可破坏集装箱掩体 ----------------
type Debris = { mesh: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; life: number };
class Cover {
  group = new THREE.Group();
  cells: (THREE.Mesh | null)[] = [];
  cols = 14; rows = 10; w: number; h: number; d = 0.28;
  cw: number; ch: number;
  constructor(public center: THREE.Vector3, w: number, h: number, private mat: THREE.Material, private frameMat: THREE.Material) {
    this.w = w; this.h = h; this.cw = w / this.cols; this.ch = h / this.rows;
    this.group.position.copy(center);
    this.build();
  }
  build() {
    for (const c of this.cells) if (c) { this.group.remove(c); }
    this.cells = [];
    const geo = new THREE.BoxGeometry(this.cw, this.ch, this.d);
    // UV：让波纹贴图在整面墙上连续
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const g = geo.clone();
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (c + uv.getX(i)) / this.cols, (r + uv.getY(i)) / this.rows);
      const m = new THREE.Mesh(g, this.mat);
      m.position.set(-this.w / 2 + this.cw * (c + 0.5), this.ch * (r + 0.5), 0);
      m.castShadow = true; m.receiveShadow = true;
      this.group.add(m); this.cells.push(m);
    }
    if (!this.group.userData.frame) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(this.w + 0.08, 0.1, this.d + 0.06), this.frameMat); f.position.y = this.h + 0.05; this.group.add(f);
      const f2 = new THREE.Mesh(new THREE.BoxGeometry(this.w + 0.08, 0.08, this.d + 0.06), this.frameMat); f2.position.y = 0.04; this.group.add(f2);
      this.group.userData.frame = true;
    }
  }
  /** 线段与掩体平面的交点（世界坐标），不在墙内返回 null */
  cross(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 | null {
    const z = this.center.z; if ((a.z - z) * (b.z - z) > 0) return null;
    const t = (z - a.z) / (b.z - a.z); const p = a.clone().lerp(b, t);
    if (Math.abs(p.x - this.center.x) > this.w / 2 || p.y < this.center.y || p.y > this.center.y + this.h) return null;
    return p;
  }
  /** 打穿：移除附近格子并飞出碎片，返回是否打到了实体 */
  hit(p: THREE.Vector3, dirZ: number, spawn: (pos: THREE.Vector3, mat: THREE.Material, vz: number, n: number) => void): boolean {
    const lx = p.x - this.center.x, ly = p.y - this.center.y; let solid = false;
    const R = 0.36;
    this.cells.forEach((m, i) => {
      if (!m) return;
      const dx = m.position.x - lx, dy = m.position.y - ly; const dist = Math.hypot(dx, dy);
      if (dist < this.cw * 0.6) solid = true;
      if (dist < R * (0.7 + Math.random() * 0.6)) {
        const wp = m.getWorldPosition(new THREE.Vector3());
        this.group.remove(m); this.cells[i] = null; spawn(wp, this.mat, dirZ, 2);
      }
    });
    return solid;
  }
}

// ---------------- 主引擎 ----------------
export class SniperDuelEngine {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  sfx = new Sfx();
  player!: Character; enemy!: Character;
  pCover!: Cover; eCover!: Cover;
  debris: Debris[] = [];
  hemi!: THREE.HemisphereLight; sun!: THREE.DirectionalLight;
  skyTex!: THREE.Texture; darkSky = new THREE.Color(0x05070d);
  laser: THREE.Mesh; trail: THREE.Mesh; bullet: THREE.Mesh; flash: THREE.Mesh;
  mats: { xrayBody: THREE.Material; bone: THREE.Material; joint: THREE.Material; organ: THREE.Material; organ2: THREE.Material; ghost: THREE.Material; hit: THREE.Material };
  hud: Hud;
  stats: Stats;
  private raf = 0; private last = 0; private disposed = false;
  private waiters: { until: number; res: () => void; rej: (e: unknown) => void }[] = [];
  private tweens: { start: number; dur: number; fn: (t: number) => void; res: () => void; rej: (e: unknown) => void }[] = [];
  private now = 0;
  timeScale = 1; dim = 0;
  yaw = 0; pitch = 0; baseYaw = 0; basePitch = 0;
  eye = new THREE.Vector3(1.35, 1.58, -0.6);
  enemyHideX = 0;
  enemyAccuracy = 0;
  private camMode: "wide" | "enemyCam" | "scope" | "bullet" | "behind" | "free" = "behind";
  camPos = new THREE.Vector3(); camLook = new THREE.Vector3(); camFov = 50;
  private ray = new THREE.Raycaster();

  constructor(private canvas: HTMLCanvasElement, private onHud: (h: Hud) => void, private onStats: (s: Stats) => void, stats: Stats, muted: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
    this.stats = stats; this.sfx.muted = muted;
    this.mats = {
      xrayBody: new THREE.MeshBasicMaterial({ color: 0x2c9dff, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      bone: new THREE.MeshBasicMaterial({ color: 0xeef2f5 }),
      joint: new THREE.MeshBasicMaterial({ color: 0xf5a623 }),
      organ: new THREE.MeshBasicMaterial({ color: 0xe0303a }),
      organ2: new THREE.MeshBasicMaterial({ color: 0xff7a3a }),
      ghost: new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false }),
      hit: new THREE.MeshBasicMaterial({ visible: false }),
    };
    this.hud = { phase: "intro", status: "GET READY", statusZh: "准备", playerHp: 100, enemyHp: 100, enemyName: "", stage: 1, label: null, scope: false, flash: 0, ammo: 5 };
    this.buildWorld();
    // 激光、子弹、拖尾、枪口火光
    this.laser = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff1a1a, transparent: true, opacity: 0.85 }));
    this.laser.visible = false; this.scene.add(this.laser);
    this.trail = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.02, 1, 6).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.7, depthWrite: false }));
    this.trail.visible = false; this.scene.add(this.trail);
    const bg = new THREE.Group() as unknown as THREE.Mesh;
    const brass = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xc8a040, emissive: 0x3a2a08 }));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.035, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xb87333, emissive: 0x301808 }));
    tip.position.z = -0.042; bg.add(brass); bg.add(tip); bg.visible = false; bg.scale.setScalar(2.2);
    this.bullet = bg; this.scene.add(bg);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 }));
    this.flash.visible = false; this.scene.add(this.flash);
    this.resize();
    window.addEventListener("resize", this.resize);
    (window as unknown as { __sniperDuel: unknown }).__sniperDuel = this;
    this.last = performance.now();
    this.loop();
    this.newMatch(true);
  }

  // ---------- 世界 ----------
  private buildWorld() {
    const s = this.scene;
    this.skyTex = canvasTex(4, 256, g => { const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, "#3d8de0"); gr.addColorStop(0.6, "#8cc4f2"); gr.addColorStop(1, "#d8ecfb"); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); });
    s.background = this.skyTex;
    s.fog = new THREE.Fog(0xcfe6fa, 55, 170);
    this.hemi = new THREE.HemisphereLight(0xdff0ff, 0x4a6b2a, 1.5); s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3dd, 2.2); this.sun.position.set(-18, 30, 12); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); const sc = this.sun.shadow.camera; sc.left = -26; sc.right = 26; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 120;
    this.sun.target.position.set(0, 0, -18); s.add(this.sun); s.add(this.sun.target);
    this.sun.shadow.bias = -0.0005;

    const grass = canvasTex(256, 256, g => {
      g.fillStyle = "#4f9a2c"; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? "#3f8a22" : v < 0.85 ? "#62b23a" : "#7cc84a"; g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 3 + Math.random() * 3); }
    }, [60, 60]);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ map: grass }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);

    // 玩家木平台（红色边沿）
    const wood = canvasTex(256, 256, g => {
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#6b4a33" : "#5e412d"; g.fillRect(0, i * 32, 256, 32); g.fillStyle = "#3a281b"; g.fillRect(0, i * 32, 256, 2); for (let k = 0; k < 40; k++) { g.fillStyle = "rgba(0,0,0,.08)"; g.fillRect(Math.random() * 256, i * 32 + Math.random() * 30, 30 + Math.random() * 60, 1); } }
    }, [3, 2]);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 6), new THREE.MeshLambertMaterial({ map: wood })); deck.position.set(0, -0.15, 0.4); deck.receiveShadow = true; s.add(deck);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.32, 0.25), lam(0xb84a44)); edge.position.set(0, -0.12, -2.65); s.add(edge);
    const edge2 = edge.clone(); edge2.position.z = 3.45; s.add(edge2);
    const stoneTex = canvasTex(64, 64, g => { g.fillStyle = "#8a8f93"; g.fillRect(0, 0, 64, 64); for (let i = 0; i < 120; i++) { g.fillStyle = Math.random() > 0.5 ? "#6f7478" : "#a3a8ab"; g.fillRect(Math.random() * 64, Math.random() * 64, 3, 3); } }, [40, 1]);

    // 铁轨
    const railY = 0.02;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(400, 0.12, 3.2), new THREE.MeshLambertMaterial({ map: stoneTex })); bed.position.set(0, railY, -30); bed.receiveShadow = true; s.add(bed);
    const sleeper = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.1, 2.6), lam(0x3b2a1f), 200);
    const mtx = new THREE.Matrix4(); for (let i = 0; i < 200; i++) { mtx.setPosition(-100 + i, railY + 0.1, -30); sleeper.setMatrixAt(i, mtx); } s.add(sleeper);
    for (const dz of [-0.72, 0.72]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(400, 0.12, 0.08), lam(0x7d8287)); rail.position.set(0, railY + 0.2, -30 + dz); s.add(rail); }
    // 第二条铁轨（敌人列车下）
    const bed2 = bed.clone(); bed2.position.z = -37; s.add(bed2);
    const sl2 = sleeper.clone(); sl2.position.z = -7; s.add(sl2);

    // 敌方平板车厢
    const carY = 1.05;
    const flat = new THREE.Group(); flat.position.set(0, 0, -37); s.add(flat);
    const deckTex = canvasTex(128, 64, g => { g.fillStyle = "#8a3a30"; g.fillRect(0, 0, 128, 64); for (let i = 0; i < 16; i++) { g.fillStyle = "#6e2c25"; g.fillRect(i * 8, 0, 1, 64); } });
    const fd = new THREE.Mesh(new THREE.BoxGeometry(14, 0.35, 3.2), new THREE.MeshLambertMaterial({ map: deckTex })); fd.position.y = carY - 0.17; fd.castShadow = fd.receiveShadow = true; flat.add(fd);
    const fside = new THREE.Mesh(new THREE.BoxGeometry(14.05, 0.2, 3.25), lam(0xc0544a)); fside.position.y = carY - 0.42; flat.add(fside);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(13, 0.3, 1.6), lam(0x333333)); frame.position.y = 0.6; flat.add(frame);
    const wheelG = new THREE.CylinderGeometry(0.38, 0.38, 0.15, 14).rotateZ(Math.PI / 2), wheelM = lam(0x222222);
    for (const x of [-5.6, -4.6, 4.6, 5.6]) for (const z of [-0.75, 0.75]) { const w = new THREE.Mesh(wheelG, wheelM); w.position.set(x, 0.42, z); flat.add(w); }
    const crateTex = canvasTex(64, 64, g => { g.fillStyle = "#e7b877"; g.fillRect(0, 0, 64, 64); g.strokeStyle = "#c4924f"; g.lineWidth = 4; g.strokeRect(2, 2, 60, 60); g.beginPath(); g.moveTo(2, 2); g.lineTo(62, 62); g.stroke(); });
    const crateM = new THREE.MeshLambertMaterial({ map: crateTex });
    const crate = (x: number, y: number, z: number, sz: number) => { const c = new THREE.Mesh(new THREE.BoxGeometry(sz, sz, sz), crateM); c.position.set(x, carY + y + sz / 2, z); c.castShadow = true; flat.add(c); };
    crate(-3.4, 0, 0.6, 1.0); crate(-3.4, 1.0, 0.6, 0.8); crate(-4.5, 0, 0.3, 0.9); crate(3.6, 0, 0.7, 0.9); crate(4.8, 0, -0.3, 1.0);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14), lam(0xf2c12e)); barrel.position.set(2.6, carY + 0.48, 0.9); barrel.castShadow = true; flat.add(barrel);
    const bandM = lam(0xc99a10); for (const y of [0.2, 0.75]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.05, 14), bandM); b.position.set(2.6, carY + y, 0.9); flat.add(b); }
    // 远处车厢 + 灰色集装箱
    const box2 = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.6), lam(0x8a95a0)); box2.position.set(-14, 2.4, -37); s.add(box2);
    const box3 = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.6), lam(0x9aa3ad)); box3.position.set(15, 2.4, -37); s.add(box3);
    // 玩家侧的红色油桶
    const rb = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 14), lam(0xb3261e)); rb.position.set(-2.6, 0.45, -1.4); rb.castShadow = true; s.add(rb);

    // 集装箱（可破坏）
    const corr = canvasTex(512, 64, g => {
      g.fillStyle = "#2f62d8"; g.fillRect(0, 0, 512, 64);
      for (let i = 0; i < 56; i++) { const x = i * (512 / 56); const gr = g.createLinearGradient(x, 0, x + 512 / 56, 0); gr.addColorStop(0, "#2350b8"); gr.addColorStop(0.5, "#4b80f0"); gr.addColorStop(1, "#2350b8"); g.fillStyle = gr; g.fillRect(x, 0, 512 / 56, 64); }
    });
    const coverMat = new THREE.MeshLambertMaterial({ map: corr });
    const frameMat = lam(0x1f3f8f);
    this.pCover = new Cover(new THREE.Vector3(0, 0, -1.6), 3.4, 2.3, coverMat, frameMat); s.add(this.pCover.group);
    this.eCover = new Cover(new THREE.Vector3(0, carY, -36.2), 3.6, 2.4, coverMat, frameMat); s.add(this.eCover.group);

    // 松树 + 山丘
    const trunkG = new THREE.CylinderGeometry(0.15, 0.2, 1.2, 6), trunkM = lam(0x5a3a22);
    const coneG = new THREE.ConeGeometry(1, 1.6, 7);
    const pineMs = [lam(0x1f6b35, { flatShading: true }), lam(0x2a7d3e, { flatShading: true }), lam(0x185a2c, { flatShading: true })];
    const tree = (x: number, z: number, sc: number) => {
      const t = new THREE.Group(); t.position.set(x, 0, z); t.scale.setScalar(sc);
      const tr = new THREE.Mesh(trunkG, trunkM); tr.position.y = 0.6; t.add(tr);
      const m = pineMs[Math.floor(Math.random() * 3)];
      for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(coneG, m); c.position.y = 1.5 + i * 0.85; c.scale.setScalar(1.25 - i * 0.3); c.castShadow = sc < 2.5; t.add(c); }
      s.add(t);
    };
    for (let i = 0; i < 70; i++) tree(rnd(-45, 45), rnd(-48, -75), rnd(2.2, 4.2));
    for (let i = 0; i < 14; i++) { const x = rnd(-30, 30); if (Math.abs(x) < 9) continue; tree(x, rnd(-42, -22), rnd(1.6, 2.6)); }
    for (let i = 0; i < 20; i++) { const x = rnd(-30, 30); if (Math.abs(x) < 7) continue; tree(x, rnd(-8, 14), rnd(1.6, 2.8)); }
    const hillM = lam(0x5fae3a, { flatShading: true });
    for (let i = 0; i < 9; i++) { const h = new THREE.Mesh(new THREE.SphereGeometry(rnd(14, 26), 10, 8), hillM); h.position.set(-80 + i * 20 + rnd(-5, 5), -8, rnd(-95, -120)); h.scale.y = 0.6; s.add(h); }
    const bushM = lam(0x3f9a32, { flatShading: true });
    for (let i = 0; i < 16; i++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(1, 2.2), 0), bushM); const x = rnd(-25, 25); if (Math.abs(x) < 8) continue; b.position.set(x, 0.6, rnd(-44, -40)); s.add(b); }
    // 电线杆 + 电线
    const poleM = lam(0x4d3a2a);
    for (const x of [-12, 12]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 9, 6), poleM); p.position.set(x, 4.5, -26); s.add(p); }
    const wire = new THREE.Mesh(new THREE.BoxGeometry(60, 0.02, 0.02), lam(0x222222)); wire.position.set(0, 8.4, -26); s.add(wire);

    // 角色
    const vestTex = canvasTex(256, 256, g => {
      g.fillStyle = "#1d1f24"; g.fillRect(0, 0, 256, 256);
      g.fillStyle = "#f2f2f2"; g.font = "bold 46px Arial Black, Arial, sans-serif"; g.textAlign = "center";
      g.fillText("CRAZY", 128, 90); g.font = "bold 120px Arial Black, Arial, sans-serif"; g.fillText("7", 128, 210);
    });
    this.player = new Character({ shirt: 0xf1f1ee, pants: 0x1c1f2a, skin: 0xe6b08c, hair: 0x2a1c14, vest: true, shoes: 0x223344 }, this.mats, vestTex);
    s.add(this.player.root);
    this.enemy = new Character({ shirt: 0x3f8f3a, pants: 0x2f55a8, skin: 0xd8a07a, hair: 0x5a3a1a, vest: false, shoes: 0x3a2a1a }, this.mats);
    this.enemy.root.rotation.y = Math.PI; s.add(this.enemy.root);
    this.player.rifle.traverse(o => (o.castShadow = true));
  }

  // ---------- 循环 ----------
  private resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  };
  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const t = performance.now(); const rdt = Math.min(0.3, (t - this.last) / 1000); const dt = Math.min(0.05, rdt); this.last = t; this.now = t; this.fps = this.fps * 0.95 + (1 / Math.max(rdt, 0.001)) * 0.05;
    // 计时器 & 补间（真实时间）
    for (const w of this.waiters.slice()) if (t >= w.until) { this.waiters.splice(this.waiters.indexOf(w), 1); w.res(); }
    for (const tw of this.tweens.slice()) { const k = clamp((t - tw.start) / tw.dur, 0, 1); tw.fn(k); if (k >= 1) { this.tweens.splice(this.tweens.indexOf(tw), 1); tw.res(); } }
    const sdt = dt * this.timeScale;
    this.player.update(sdt); this.enemy.update(sdt);
    this.updateDebris(sdt);
    // 暗场（X 光前）
    const d = this.dim;
    this.hemi.intensity = 1.5 * (1 - 0.9 * d); this.sun.intensity = 2.2 * (1 - 0.95 * d);
    if (d > 0.01) { (this.scene.background as THREE.Color | null) = new THREE.Color().copy(new THREE.Color(0x8cc4f2)).lerp(this.darkSky, d); (this.scene.fog as THREE.Fog).color.set(0xcfe6fa).lerp(this.darkSky, d); }
    else { this.scene.background = this.skyTex; (this.scene.fog as THREE.Fog).color.set(0xcfe6fa); }
    // 相机
    if (this.camMode === "scope") {
      const sway = Math.sin(t / 900) * 0.0012, sway2 = Math.sin(t / 1300 + 1) * 0.0009;
      const y = this.yaw + sway, p = this.pitch + sway2;
      this.camera.position.copy(this.eye);
      this.camera.lookAt(this.eye.clone().add(new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p))));
      this.camera.fov = this.camFov;
    } else {
      const k = this.camMode === "bullet" || this.camMode === "free" ? 1 : 1 - Math.exp(-rdt * 5);
      this.camera.position.lerp(this.camPos, k);
      this.curLook.lerp(this.camLook, k);
      this.camera.lookAt(this.curLook);
      this.camera.fov += (this.camFov - this.camera.fov) * k;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  };
  private curLook = new THREE.Vector3(0, 1, -10);
  fps = 60;
  private wait(ms: number) { return new Promise<void>((res, rej) => { if (this.disposed) return rej(new Cancelled()); this.waiters.push({ until: this.now + ms, res, rej }); }); }
  private tween(ms: number, fn: (t: number) => void) { return new Promise<void>((res, rej) => { if (this.disposed) return rej(new Cancelled()); this.tweens.push({ start: performance.now(), dur: ms, fn, res, rej }); }); }
  private setCam(mode: SniperDuelEngine["camMode"], pos?: THREE.Vector3, look?: THREE.Vector3, fov?: number, snap = false) {
    this.camMode = mode; if (pos) this.camPos.copy(pos); if (look) this.camLook.copy(look); if (fov) this.camFov = fov;
    if (snap && pos && look) { this.camera.position.copy(pos); this.curLook.copy(look); if (fov) this.camera.fov = fov; }
  }
  private push(p: Partial<Hud>) { this.hud = { ...this.hud, ...p }; this.onHud(this.hud); }

  // ---------- 碎片 ----------
  private shardG = [new THREE.TetrahedronGeometry(0.09), new THREE.TetrahedronGeometry(0.06), new THREE.BoxGeometry(0.14, 0.1, 0.02)];
  private bloodM = new THREE.MeshBasicMaterial({ color: 0x9e1010 });
  spawnDebris = (pos: THREE.Vector3, mat: THREE.Material, vz: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.shardG[Math.floor(Math.random() * 3)], mat);
      m.position.copy(pos).add(new THREE.Vector3(rnd(-0.08, 0.08), rnd(-0.08, 0.08), 0)); m.castShadow = true;
      m.scale.setScalar(mat === this.bloodM ? rnd(0.25, 0.7) : rnd(0.8, 2.2));
      this.scene.add(m);
      this.debris.push({ mesh: m, v: new THREE.Vector3(rnd(-2.5, 2.5), rnd(0.5, 4), vz * rnd(2, 6)), w: new THREE.Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), life: rnd(2.5, 4) });
    }
    if (this.debris.length > 260) { const old = this.debris.splice(0, this.debris.length - 260); old.forEach(o => this.scene.remove(o.mesh)); }
  };
  private blood(pos: THREE.Vector3, vz: number) { for (let i = 0; i < 18; i++) this.spawnDebris(pos, this.bloodM, vz * 0.5, 1); }
  private updateDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.life -= dt;
      d.v.y -= 9.8 * dt; d.mesh.position.addScaledVector(d.v, dt);
      d.mesh.rotation.x += d.w.x * dt; d.mesh.rotation.y += d.w.y * dt; d.mesh.rotation.z += d.w.z * dt;
      const floor = Math.abs(d.mesh.position.z + 36.5) < 1.7 && Math.abs(d.mesh.position.x) < 7 ? 1.05 : 0.02;
      if (d.mesh.position.y < floor) { d.mesh.position.y = floor; d.v.multiplyScalar(0.3); d.v.y = Math.abs(d.v.y) * 0.3; d.w.multiplyScalar(0.5); }
      if (d.life <= 0) { this.scene.remove(d.mesh); this.debris.splice(i, 1); }
    }
  }

  // ---------- 对局流程 ----------
  private flowId = 0;
  newMatch(first = false) {
    const id = ++this.flowId;
    this.run(async () => {
      const stage = first ? this.stats.streak + 1 : this.hud.stage;
      this.enemyAccuracy = clamp(0.42 + (stage - 1) * 0.035, 0.42, 0.72);
      const name = NAMES[Math.floor(Math.random() * NAMES.length)] + Math.floor(rnd(10, 99));
      this.resetActors();
      this.push({ phase: "intro", status: "GET READY", statusZh: "准备开战", playerHp: 100, enemyHp: 100, enemyName: name, stage, label: null, scope: false, ammo: 5 });
      this.setCam("wide", new THREE.Vector3(3.2, 2.6, 4.2), new THREE.Vector3(0, 1.2, -18), 50, true);
      this.setCam("wide", new THREE.Vector3(1.6, 2.1, 3.0), new THREE.Vector3(0.3, 1.3, -20), 46);
      await this.wait(1100);
      if (id !== this.flowId) return;
      await this.enemyTurn(id);
    });
  }
  private resetActors() {
    this.pCover.build(); this.eCover.build(); this.eCover.group.visible = true; this.player.root.visible = true;
    this.debris.forEach(d => this.scene.remove(d.mesh)); this.debris = [];
    const p = this.player, e = this.enemy;
    p.root.position.set(0, 0, -0.55); p.root.rotation.set(0, 0, 0); p.fall = 0; p.crouch = p.targetCrouch = 1; p.aim = p.targetAim = 0; p.setXray(false, this.mats.xrayBody);
    this.enemyHideX = rnd(-1.0, 1.0);
    e.root.position.set(this.enemyHideX, 1.05, -37.0); e.root.rotation.set(0, Math.PI, 0); e.root.userData.baseY = 1.05; e.fall = 0; e.crouch = e.targetCrouch = 1; e.aim = e.targetAim = 0;
    e.setXray(false, this.mats.xrayBody); e.setGhost(false);
    this.dim = 0; this.timeScale = 1;
  }
  private run(fn: () => Promise<void>) { fn().catch(e => { if (!(e instanceof Cancelled)) console.error(e); }); }

  /** 敌人回合：玩家自动蹲下，敌人出掩体用红色激光瞄准开枪 */
  private async enemyTurn(id: number) {
    const p = this.player, e = this.enemy;
    p.targetCrouch = 1; p.targetAim = 0;
    await this.moveRoot(p.root, new THREE.Vector3(0, 0, -0.55), 400);
    this.push({ phase: "enemyTurn", status: "ENEMY IS SHOOTING", statusZh: "敌人正在射击", label: null, scope: false });
    // 敌人从掩体侧面走出
    const side = this.enemyHideX >= 0 ? 1 : -1;
    const outX = side * 2.35;
    e.targetCrouch = 0; e.targetAim = 1;
    this.setCam("enemyCam", new THREE.Vector3(2.7, 2.1, 2.6), new THREE.Vector3(-0.2, 0.9, -1.3), 52);
    await this.moveRoot(e.root, new THREE.Vector3(outX, 1.05, -37.0), 700);
    if (id !== this.flowId) return;
    // 目标点：大多瞄准躯干；精度随关卡提升
    p.root.updateMatrixWorld(true);
    const parts = p.hitboxes; const pick = Math.random();
    const tgt = parts.find(h => h.userData.part === (pick < 0.12 ? "head" : pick < 0.62 ? "chest" : pick < 0.82 ? "stomach" : "pelvis"))!;
    const aimP = tgt.getWorldPosition(new THREE.Vector3());
    const hitRoll = Math.random() < this.enemyAccuracy;
    const err = hitRoll ? 0.06 : rnd(0.45, 0.9);
    const ang = Math.random() * Math.PI * 2;
    const final = aimP.clone().add(new THREE.Vector3(Math.cos(ang) * err, Math.sin(ang) * err * 0.8, 0));
    // 激光扫动后锁定（不是玩家倒计时，只是演出）
    e.root.updateMatrixWorld(true);
    const laserTarget = new THREE.Vector3();
    this.laser.visible = true; this.sfx.beep();
    await this.tween(1900, t => {
      const amp = (1 - ease(t)) * 1.4;
      laserTarget.copy(final).add(new THREE.Vector3(Math.sin(t * 9) * amp, Math.cos(t * 7) * amp * 0.6, 0));
      const m = e.muzzle.getWorldPosition(new THREE.Vector3());
      this.placeBeam(this.laser, m, laserTarget.clone().add(laserTarget.clone().sub(m).normalize().multiplyScalar(3)));
      e.root.rotation.y = Math.atan2(-(laserTarget.x - e.root.position.x), -(laserTarget.z - e.root.position.z));
      e.spine.rotation.x = Math.atan2(laserTarget.y - (e.root.position.y + 1.5), e.root.position.distanceTo(laserTarget)) * 0.6;
    });
    if (id !== this.flowId) return;
    this.laser.visible = false;
    const muzzle = e.muzzle.getWorldPosition(new THREE.Vector3());
    const dir = final.clone().sub(muzzle).normalize();
    // 判定
    this.ray.set(muzzle, dir); this.ray.far = muzzle.distanceTo(final) + 3;
    const hits = this.ray.intersectObjects(p.hitboxes, false);
    const hit = hits[0];
    const end = hit ? hit.point.clone() : muzzle.clone().addScaledVector(dir, muzzle.distanceTo(final) + 6);
    this.muzzleFlash(muzzle); this.sfx.gunshot(true);
    await this.bulletCam(muzzle, end, 1500, 0xff3020, false);
    if (id !== this.flowId) return;
    const cross = this.pCover.cross(muzzle, end);
    if (cross) { this.pCover.hit(cross, 1, this.spawnDebris); this.sfx.metal(); this.sfx.glass(); }
    const focus = cross ?? (hit ? hit.point.clone() : p.hitboxes[1].getWorldPosition(new THREE.Vector3()));
    if (hit) {
      const part = hit.object.userData.part as Part; const dmg = PART_INFO[part].dmg;
      this.blood(hit.point, 1); this.sfx.flesh(); p.flinch = 1;
      const hp = Math.max(0, this.hud.playerHp - dmg);
      this.push({ playerHp: hp, flash: Date.now(), label: { en: PART_INFO[part].en, zh: "你被击中 · " + PART_INFO[part].zh, dmg, kind: "hurt" } });
    } else {
      this.push({ label: { en: "MISSED YOU", zh: "敌人没打中", dmg: 0, kind: "miss" } });
    }
    this.timeScale = 0.25;
    this.setCam("free", focus.clone().add(new THREE.Vector3(2.8, 0.9, 2.4)), focus.clone(), 50, true);
    await this.tween(1300, t => { this.camPos.copy(focus).add(new THREE.Vector3(2.8 + t * 0.6, 0.9 + t * 0.3, 2.4 + t * 0.6)); });
    this.timeScale = 1;
    // 敌人回到掩体后（位置随机）
    this.enemyHideX = rnd(-1.15, 1.15);
    e.targetCrouch = Math.random() < 0.25 ? 0.55 : 1; e.targetAim = 0;
    this.moveRoot(e.root, new THREE.Vector3(this.enemyHideX, 1.05, -37.0), 700).then(() => { e.root.rotation.set(0, Math.PI, 0); e.spine.rotation.x = 0; });
    if (this.hud.playerHp <= 0) return this.lose(id);
    this.push({ label: null });
    await this.playerTurn(id);
  }

  /** 玩家回合：站出来，开镜。没有任何时间限制 */
  private async playerTurn(id: number) {
    const p = this.player;
    this.push({ phase: "playerReady", status: "ENEMY IS HIDING", statusZh: "敌人躲藏中", scope: false, ammo: 5 });
    this.setCam("behind", new THREE.Vector3(3.3, 2.5, 3.8), new THREE.Vector3(1.5, 1.2, -12), 50);
    await this.wait(250);
    p.targetCrouch = 0; p.targetAim = 1;
    await this.moveRoot(p.root, new THREE.Vector3(2.15, 0, -0.55), 700);
    await this.wait(250);
    if (id !== this.flowId) return;
    // 开镜：初始准星偏离目标，需要玩家拖动瞄准
    this.eye.set(2.15 + 0.14, 1.55, -0.95);
    const center = this.eCover.center.clone().add(new THREE.Vector3(0, 1.1, 0));
    const d = center.clone().sub(this.eye).normalize();
    this.baseYaw = Math.atan2(d.x, -d.z); this.basePitch = Math.asin(d.y);
    this.yaw = this.baseYaw + rnd(-0.06, 0.06); this.pitch = this.basePitch + rnd(0.02, 0.05) * (Math.random() < 0.5 ? -1 : 1);
    this.camFov = 13;
    this.camMode = "scope";
    p.root.visible = false;
    this.enemy.setGhost(true);
    this.push({ phase: "aim", scope: true });
  }

  /** 拖动瞄准（px） */
  aimDrag(dx: number, dy: number) {
    if (this.hud.phase !== "aim") return;
    const h = this.canvas.clientHeight || window.innerHeight;
    const k = (this.camFov * Math.PI / 180) / h * 0.75;
    this.yaw = clamp(this.yaw + dx * k, this.baseYaw - 0.3, this.baseYaw + 0.3);
    this.pitch = clamp(this.pitch - dy * k, this.basePitch - 0.2, this.basePitch + 0.2);
  }
  /** 测试 / 辅助：把准星对准敌人某个部位 */
  aimAt(part: Part = "chest") {
    const hb = this.enemy.hitboxes.find(h => h.userData.part === part)!;
    this.enemy.root.updateMatrixWorld(true);
    const pt = hb.getWorldPosition(new THREE.Vector3()); const d = pt.sub(this.eye).normalize();
    this.yaw = Math.atan2(d.x, -d.z); this.pitch = Math.asin(d.y);
  }

  fire() {
    if (this.hud.phase !== "aim") return;
    const id = this.flowId;
    this.run(async () => {
      const p = this.player, e = this.enemy;
      this.push({ phase: "playerShot", ammo: this.hud.ammo - 1 });
      this.stats.shots++;
      const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
      e.root.updateMatrixWorld(true);
      this.ray.set(this.eye, dir); this.ray.far = 80;
      const hit = this.ray.intersectObjects(e.hitboxes, false)[0];
      let end: THREE.Vector3;
      if (hit) end = hit.point.clone();
      else {
        // 没打中人：落点 = 集装箱 / 车厢 / 地面
        const far = this.eye.clone().addScaledVector(dir, 70);
        const c = this.eCover.cross(this.eye, far);
        end = c ? this.eye.clone().addScaledVector(dir, this.eye.distanceTo(c) + 6) : far;
      }
      this.sfx.gunshot(false);
      // 后坐力
      this.pitch += 0.02;
      await this.wait(120);
      this.enemy.setGhost(false);
      this.push({ scope: false });
      p.root.visible = true;
      const muzzle = this.eye.clone().addScaledVector(dir, 0.6);
      await this.bulletCam(muzzle, end, hit ? 2300 : 1500, 0xfff2c0, !!hit);
      if (id !== this.flowId) return;
      const cross = this.eCover.cross(muzzle, end);
      if (cross) { this.sfx.metal(); this.sfx.glass(); if (!hit) this.eCover.hit(cross, 1, this.spawnDebris); }
      if (hit) {
        const part = hit.object.userData.part as Part; const info = PART_INFO[part];
        this.stats.hits++; if (part === "head") this.stats.headshots++;
        this.blood(hit.point, 1); this.sfx.flesh(); e.flinch = 1;
        const hp = Math.max(0, this.hud.enemyHp - info.dmg);
        this.push({ enemyHp: hp, label: { en: info.en, zh: info.zh, dmg: info.dmg, kind: "hit" } });
        // X 光慢镜头停留，相机绕着目标转
        const base = this.camera.position.clone();
        this.setCam("free", base, end, this.camFov, true);
        await this.tween(1700, t => {
          const a = t * 0.9; const r = base.distanceTo(end);
          this.camPos.set(end.x + Math.sin(a) * r * 0.9, end.y + 0.15 + t * 0.2, end.z + Math.cos(a) * r * 0.9);
        });
        e.setXray(false, this.mats.xrayBody); e.setRifleVisible(true); this.eCover.group.visible = true; this.debris.forEach(d => (d.mesh.visible = true));
        if (cross) this.eCover.hit(cross, 1, this.spawnDebris);
        await this.tween(350, t => { this.dim = 1 - t; });
        this.timeScale = 1;
        if (hp <= 0) return this.win(id);
      } else {
        this.push({ label: { en: "MISS", zh: "没打中", dmg: 0, kind: "miss" } });
        this.timeScale = 0.3;
        this.setCam("free", end.clone().add(new THREE.Vector3(2.2, 1.2, 4)), this.eCover.center.clone().add(new THREE.Vector3(0, 1.2, 0)), 45, true);
        await this.wait(1100);
        this.timeScale = 1;
      }
      this.stats.streak = this.stats.streak; this.onStats(this.stats);
      // 自动躲回去（没有倒计时）
      this.push({ phase: "hide", status: "HIDE!", statusZh: "快躲起来！", label: null });
      this.setCam("behind", new THREE.Vector3(3.2, 2.6, 4.0), new THREE.Vector3(1.0, 1.1, -12), 50, true);
      p.targetCrouch = 1; p.targetAim = 0;
      await this.moveRoot(p.root, new THREE.Vector3(0, 0, -0.55), 600);
      await this.wait(300);
      if (id !== this.flowId) return;
      await this.enemyTurn(id);
    });
  }

  private async win(id: number) {
    const e = this.enemy;
    e.root.userData.fallDir = 1; e.targetAim = 0;
    this.setCam("wide", new THREE.Vector3(e.root.position.x + 3, 3.2, -31), new THREE.Vector3(e.root.position.x, 1.6, -37), 45, true);
    await this.tween(900, t => { e.fall = ease(t); });
    this.stats.wins++; this.stats.streak++; this.stats.bestStreak = Math.max(this.stats.bestStreak, this.stats.streak);
    this.onStats(this.stats); this.sfx.win();
    if (id !== this.flowId) return;
    this.push({ phase: "win", status: "VICTORY", statusZh: "胜利！", label: null });
  }
  private async lose(id: number) {
    const p = this.player;
    p.root.userData.fallDir = -1; p.root.userData.baseY = 0;
    this.setCam("wide", new THREE.Vector3(3.5, 2.4, 1.5), new THREE.Vector3(0, 0.6, -0.8), 50, true);
    await this.tween(900, t => { p.fall = ease(t); });
    this.stats.streak = 0; this.onStats(this.stats); this.sfx.lose();
    if (id !== this.flowId) return;
    this.push({ phase: "lose", status: "YOU DIED", statusZh: "你倒下了", label: null });
  }
  nextEnemy() { if (this.hud.phase !== "win") return; this.hud.stage += 1; this.newMatch(); }
  restart() { this.hud.stage = 1; this.newMatch(); }

  // ---------- 演出工具 ----------
  private moveRoot(o: THREE.Object3D, to: THREE.Vector3, ms: number) {
    const from = o.position.clone();
    return this.tween(ms, t => o.position.lerpVectors(from, to, ease(t)));
  }
  private placeBeam(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    m.position.copy(a); m.lookAt(b); m.scale.set(1, 1, a.distanceTo(b));
  }
  private muzzleFlash(p: THREE.Vector3) {
    this.flash.position.copy(p); this.flash.visible = true; this.flash.scale.setScalar(2.5);
    this.wait(70).then(() => { this.flash.visible = false; }).catch(() => {});
  }
  /** 慢镜头子弹追踪；xray=true 时最后阶段暗场 + 目标 X 光 */
  private async bulletCam(from: THREE.Vector3, to: THREE.Vector3, ms: number, trailColor: number, xray: boolean) {
    const dir = to.clone().sub(from).normalize();
    const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    this.bullet.visible = true; this.trail.visible = true;
    (this.trail.material as THREE.MeshBasicMaterial).color.set(trailColor);
    this.bullet.position.copy(from); this.bullet.lookAt(to);
    this.camMode = "bullet"; this.camFov = 55; this.camera.fov = 55;
    this.sfx.whoosh(ms / 1000);
    this.timeScale = 0.2;
    let xrayed = false;
    const total = from.distanceTo(to);
    await this.tween(ms, t => {
      // 先快后慢：接近目标时最慢
      const k = 1 - Math.pow(1 - t, 1.8);
      const pos = from.clone().addScaledVector(dir, total * k);
      this.bullet.position.copy(pos); this.bullet.rotateZ(0.4);
      const tailStart = from.clone().addScaledVector(dir, Math.max(0, total * k - 8));
      this.placeBeam(this.trail, tailStart, pos);
      const back = 0.5 + (xray ? ease(t) * 2.2 : 0);
      this.camPos.copy(pos).addScaledVector(dir, -back).addScaledVector(side, 0.14 + (xray ? ease(t) * 1.1 : 0)).add(new THREE.Vector3(0, 0.06 + (xray ? ease(t) * 0.3 : 0), 0));
      this.camLook.copy(pos).addScaledVector(dir, 2);
      this.camera.position.copy(this.camPos); this.curLook.copy(this.camLook);
      if (xray && t > 0.55) {
        this.dim = clamp((t - 0.55) / 0.2, 0, 1);
        if (!xrayed && t > 0.68) { xrayed = true; this.enemy.setXray(true, this.mats.xrayBody); this.enemy.setRifleVisible(false); this.eCover.group.visible = false; this.debris.forEach(d => (d.mesh.visible = false)); this.sfx.xray(); }
      }
    });
    this.bullet.visible = false; this.trail.visible = false;
  }

  setMuted(m: boolean) { this.sfx.setMuted(m); }
  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); window.removeEventListener("resize", this.resize);
    for (const w of this.waiters) w.rej(new Cancelled()); for (const t of this.tweens) t.rej(new Cancelled());
    this.renderer.dispose();
    const g = window as unknown as { __sniperDuel?: unknown }; if (g.__sniperDuel === this) delete g.__sniperDuel;
  }
}
