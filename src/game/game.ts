// Game: the orchestrator. Owns the three.js scene, render loop, input,
// mining/placing, crafting containers, mob spawning, weather/time, HUD state
// and persistence.

import * as THREE from "three";
import { B, blockDef, isSolid } from "./blocks";
import {
  AUTOSAVE_INTERVAL,
  DAY_LENGTH,
  HOSTILE_CAP,
  HOSTILE_CAP_HARD,
  MAX_STACK,
  PASSIVE_CAP,
  MOB_SPAWN_INTERVAL,
  REACH_CREATIVE,
  REACH_SURVIVAL,
  WORLD_HEIGHT,
  chunkKey,
  posKey,
  type GameMode,
  type ScreenName,
} from "./constants";
import { clamp, dist, randInt } from "./math";
import {
  EntityManager,
  ItemDrop,
  Mob,
  Arrow,
  buildArrowMesh,
  buildDropMesh,
  buildMobMesh,
  type EntityCtx,
  type MobKind,
} from "./entities";
import { ParticleSystem } from "./particles";
import { Player, breakTime, type PlayerInput } from "./player";
import { raycastVoxel, type RayHit, boxFor } from "./physics";
import {
  addToInventory,
  deserializeInv,
  serializeInv,
  makeStack,
  type ItemStack,
} from "./inventory";
import { I, ITEMS, itemDef } from "./items";
import { matchRecipe, FUEL, SMELTING } from "./recipes";
import { World, type BlockEdit } from "./world";
import { atlasTexture, buildCrackTextures, tileUV, itemSpriteTexture, faceTile } from "./textures";
import { bucketToGeometry } from "./mesher";
import { Sky } from "./sky";
import { AudioEngine } from "./audio";
import { UiStore, type HudState } from "./store";
import { loadSettings, saveSettings, type Settings } from "./settings";
import {
  createWorldMeta,
  deleteWorld,
  loadWorld,
  saveWorld,
  updateMeta,
  type SaveDataV1,
  type WorldMeta,
  type FurnaceData,
} from "./save";

interface ChunkMeshes {
  opaque: THREE.Mesh | null;
  cutout: THREE.Mesh | null;
  water: THREE.Mesh | null;
}

interface PrimedTnt {
  x: number;
  y: number;
  z: number;
  fuse: number;
  velX: number;
  velY: number;
  velZ: number;
  mesh: THREE.Group;
}

export interface GameOptions {
  meta: WorldMeta;
  canvas: HTMLCanvasElement;
  onExit: () => void;
}

const ALL_ITEM_IDS: number[] = Object.keys(ITEMS)
  .map(Number)
  .filter((id) => {
    const d = ITEMS[id];
    return !!d && id !== B.WATER && id !== B.LAVA;
  })
  .sort((a, b) => a - b);

export class Game {
  // three
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  private chunkRoot = new THREE.Group();
  private meshes = new Map<string, ChunkMeshes>();

  // systems
  world: World;
  player: Player;
  entities = new EntityManager();
  particles: ParticleSystem;
  sky: Sky;
  audio = new AudioEngine();
  store: UiStore;
  settings: Settings;
  meta: WorldMeta;
  private onExit: () => void;

  // state
  timeOfDay = 0.28; // 0..1 (0 = dawn)
  dayCount = 1;
  weather: "clear" | "rain" | "storm" = "clear";
  weatherTimer = 60 + Math.random() * 120;
  lightningTimer = 0;
  flash = 0;
  screen: ScreenName = "none";
  screenVersion = 0;
  cursorStack: ItemStack | null = null;
  openPos: { x: number; y: number; z: number } | null = null;
  chests = new Map<string, Array<ItemStack | null>>();
  furnaces = new Map<string, FurnaceLive>();
  crafting: Array<ItemStack | null> = new Array(10).fill(null); // 0-8 grid, 9 = output
  craftingSize: 2 | 3 = 2;
  private primedTnt: PrimedTnt[] = [];
  private running = false;
  private disposed = false;
  private lastFrame = 0;
  private accumulator = 0;
  private fps = 60;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private hudTimer = 0;
  private autosaveTimer = 0;
  private playedMs = 0;
  private toastTimer = 0;
  private sleepTimer = 0;
  deathCause = "";

  // input
  private keys = new Set<string>();
  private jumpHeld = false;
  /** Virtual analog stick, already in screen space (x right, y back), -1..1. */
  private moveX = 0;
  private moveY = 0;
  /** Touch-only: digital buttons that behave like held keys. */
  private touchSneak = false;
  private touchSprint = false;
  /**
   * Touch look is applied inside the frame loop instead of in a DOM handler so
   * a fast swipe that ends between frames still turns the camera the full
   * distance. Accumulated deltas are consumed by the next update().
   */
  private lookDX = 0;
  private lookDY = 0;
  private mouseLeft = false;
  private mouseRight = false;
  private rightRepeat = 0;
  /** Whether holding "use" auto-repeats (mouse) or fires once (touch). */
  private useRepeat = false;
  private pointerLocked = false;
  private dragLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private lastSpaceTap = 0;

  // interaction
  private target: RayHit | null = null;
  private mining = false;
  private mineProgress = 0;
  private mineTargetKey = "";
  private attackCooldown = 0;
  private eatTimer = 0;
  private bowCharge = -1;
  private stepDist = 0;
  private wasInWater = false;

  // view
  private heldGroup = new THREE.Group();
  private heldMesh: THREE.Group | null = null;
  private heldItemId = -1;
  private swingT = 1;
  private outline: THREE.LineSegments;
  private crackMeshes: THREE.Mesh[] = [];
  private bobPhase = 0;
  private shakeAmp = 0;

  // materials
  private sharedUniforms: {
    uMap: THREE.IUniform<THREE.Texture | null>;
    uDay: THREE.IUniform<number>;
    uFogColor: THREE.IUniform<THREE.Color>;
    uFogNear: THREE.IUniform<number>;
    uFogFar: THREE.IUniform<number>;
    uWaterTime: THREE.IUniform<number>;
    uAlpha: THREE.IUniform<number>;
    uAlphaTest: THREE.IUniform<number>;
  };
  private matOpaque: THREE.ShaderMaterial;
  private matCutout: THREE.ShaderMaterial;
  private matWater: THREE.ShaderMaterial;

  private spawnTimer = MOB_SPAWN_INTERVAL;
  /** Touch-first device: on-screen stick/buttons replace mouse look. */
  readonly touchDevice: boolean;

  constructor(opts: GameOptions) {
    this.meta = opts.meta;
    this.onExit = opts.onExit;
    this.settings = loadSettings();
    // Touch-first device: coarse pointer with no hoverable fine pointer. A
    // touchscreen laptop still gets the mouse look it expects.
    const mm = typeof window === "undefined" ? null : window.matchMedia?.bind(window);
    this.touchDevice =
      !!mm && !mm("(hover: hover) and (pointer: fine)").matches && mm("(pointer: coarse)").matches;

    const canvas = opts.canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setClearColor(0x87b5e0);
    this.renderer.autoClear = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 1, 0.08, 1000);
    this.scene.add(this.camera);
    this.scene.add(this.chunkRoot);
    this.scene.add(this.entities.root);

    // World
    this.world = new World(this.meta.seed);
    const save = loadWorld(this.meta.id);
    if (save) {
      this.world.loadDiffs(save.diffs ?? {});
      this.timeOfDay = save.time ?? 0.28;
      this.dayCount = Math.max(1, Math.floor((save.playedMs ?? 0) / (DAY_LENGTH * 1000)) + 1);
      this.weather = (save.weather as "clear" | "rain" | "storm") ?? "clear";
      this.weatherTimer = save.weatherTimer ?? 120;
      this.playedMs = save.playedMs ?? 0;
    }
    for (const [key, arr] of Object.entries(save?.chests ?? {})) {
      this.chests.set(key, deserializeInv(arr, 27));
    }
    for (const [key, f] of Object.entries(save?.furnaces ?? {})) {
      this.furnaces.set(key, {
        input: f.input ? makeStack(f.input[0]!, f.input[1]!, f.input[2]) : null,
        fuel: f.fuel ? makeStack(f.fuel[0]!, f.fuel[1]!, f.fuel[2]) : null,
        output: f.output ? makeStack(f.output[0]!, f.output[1]!, f.output[2]) : null,
        burn: f.burn ?? 0,
        burnMax: f.burnMax ?? 0,
        cook: f.cook ?? 0,
      });
    }

    this.player = new Player();
    this.player.mode = this.meta.mode;
    if (save?.player) {
      this.player.deserialize(save.player);
    } else {
      // find a spawn on solid ground
      const spawn = this.findSpawn();
      this.player.x = spawn.x + 0.5;
      this.player.z = spawn.z + 0.5;
      this.player.y = spawn.y + 1;
      this.player.spawnX = this.player.x;
      this.player.spawnY = this.player.y;
      this.player.spawnZ = this.player.z;
      if (this.meta.mode === "creative") {
        addToInventory(this.player.inventory, B.STONE_BRICKS, 64);
        addToInventory(this.player.inventory, B.PLANKS, 64);
        addToInventory(this.player.inventory, B.GLASS, 64);
        addToInventory(this.player.inventory, B.TORCH, 64);
      } else {
        addToInventory(this.player.inventory, B.PLANKS, 8);
      }
    }

    // systems
    this.particles = new ParticleSystem(this.scene);
    this.particles.enabled = this.settings.particles;
    this.sky = new Sky(this.scene);

    // chunk materials
    const atlas = atlasTexture();
    this.sharedUniforms = {
      uMap: { value: atlas },
      uDay: { value: 1 },
      uFogColor: { value: new THREE.Color(0x87b5e0) },
      uFogNear: { value: 40 },
      uFogFar: { value: 90 },
      uWaterTime: { value: 0 },
      uAlpha: { value: 1 },
      uAlphaTest: { value: 0 },
    };
    const vertexShader = `
      attribute vec3 lightData;
      attribute vec3 tint;
      varying vec2 vUv;
      varying vec3 vLight;
      varying vec3 vTint;
      varying float vFog;
      void main() {
        vUv = uv;
        vLight = lightData;
        vTint = tint;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFog = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `;
    const fragBase = `
      uniform sampler2D uMap;
      uniform float uDay;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uAlpha;
      uniform float uAlphaTest;
      uniform float uWaterTime;
      varying vec2 vUv;
      varying vec3 vLight;
      varying vec3 vTint;
      varying float vFog;
      void main() {
        vec2 uvv = vUv;
        #ifdef WATER
          uvv.x += sin(uWaterTime * 0.8 + uvv.y * 22.0) * 0.0035;
          uvv.y += cos(uWaterTime * 1.1 + uvv.x * 22.0) * 0.0035;
        #endif
        vec4 tex = texture2D(uMap, uvv);
        if (tex.a < uAlphaTest) discard;
        float sky = vLight.x * uDay;
        float blk = vLight.y;
        float l = max(sky, blk);
        l = pow(l, 1.4);
        l = 0.04 + 0.96 * l;
        float warm = clamp(blk - sky, 0.0, 1.0);
        vec3 lightCol = mix(vec3(1.0), vec3(1.0, 0.82, 0.6), warm * 0.6);
        vec3 col = tex.rgb * vTint * l * lightCol * vLight.z;
        float fogT = smoothstep(uFogNear, uFogFar, vFog);
        col = mix(col, uFogColor, fogT);
        gl_FragColor = vec4(col, uAlpha);
      }
    `;
    this.matOpaque = new THREE.ShaderMaterial({
      uniforms: this.sharedUniforms,
      vertexShader,
      fragmentShader: fragBase,
      // Render every face from both sides so no block side is ever culled.
      side: THREE.DoubleSide,
    });
    this.matCutout = new THREE.ShaderMaterial({
      uniforms: { ...this.sharedUniforms, uAlphaTest: { value: 0.5 } },
      vertexShader,
      fragmentShader: fragBase,
      side: THREE.DoubleSide,
    });
    this.matWater = new THREE.ShaderMaterial({
      uniforms: { ...this.sharedUniforms, uAlpha: { value: 0.78 } },
      vertexShader,
      fragmentShader: fragBase,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      defines: { WATER: "" },
    });

    // outline + cracks
    const outlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002));
    this.outline = new THREE.LineSegments(
      outlineGeo,
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5 }),
    );
    this.outline.visible = false;
    this.scene.add(this.outline);
    const cracks = buildCrackTextures();
    for (const tex of cracks) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(1.004, 1.004, 1.004),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
      );
      m.visible = false;
      this.crackMeshes.push(m);
      this.scene.add(m);
    }

    // held item
    this.camera.add(this.heldGroup);

    // world callbacks
    this.world.onChunkMeshed = (chunk) => this.onChunkMeshed(chunk);
    this.world.onChunkUnloaded = (chunk) => this.onChunkUnloaded(chunk);

    // store
    this.store = new UiStore({
      screen: "none",
      health: this.player.health,
      maxHealth: 20,
      food: this.player.food,
      air: this.player.air,
      armorPoints: 0,
      mode: this.player.mode,
      flying: this.player.flying,
      sneaking: this.player.sneaking,
      sprinting: this.player.sprinting,
      hotbar: this.player.inventory.slice(0, 9),
      hotbarSel: this.player.hotbarSel,
      invVersion: 0,
      fps: 60,
      timeLabel: "06:00",
      posLabel: "0 0 0",
      dayLabel: 1,
      weather: "clear",
      paused: false,
      dead: false,
      underwater: false,
      toast: "",
      toastTime: 0,
      loading: true,
      loadingProgress: 0,
      pointerLockActive: false,
      heldName: "",
      hurtFlash: 0,
      deathCause: "",
      worldName: this.meta.name,
      eating: 0,
      bowCharge: 0,
      hardcore: this.meta.mode === "hardcore",
    });

    this.bindEvents();
    this.resize();
  }

  // ---------------------------------------------------------------- init

  private findSpawn(): { x: number; y: number; z: number } {
    for (let r = 0; r < 64; r++) {
      for (let a = 0; a < 8; a++) {
        const x = Math.floor(Math.cos((a / 8) * Math.PI * 2) * r * 8);
        const z = Math.floor(Math.sin((a / 8) * Math.PI * 2) * r * 8);
        const col = this.world.gen.column(x, z);
        if (col.height > 33 && col.biome !== 0) {
          return { x, y: col.height + 1, z };
        }
      }
    }
    return { x: 0, y: 70, z: 0 };
  }

  async preload(): Promise<void> {
    // Generate the chunks around spawn before showing the game
    const px = Math.floor(this.player.x) >> 4;
    const pz = Math.floor(this.player.z) >> 4;
    const total = 5 * 5;
    let done = 0;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        this.world.generateChunk(px + dx, pz + dz);
        done++;
        this.store.set({ loadingProgress: done / total });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    // settle player on ground
    const sy = this.world.surfaceY(Math.floor(this.player.x), Math.floor(this.player.z));
    if (this.player.y < sy + 1) this.player.y = sy + 1.2;
    // safety: never start stuck inside solid blocks — lift to open air
    const bx = Math.floor(this.player.x);
    const bz = Math.floor(this.player.z);
    const solidAt = (y: number): boolean => {
      const id = this.world.getBlock(bx, y, bz);
      const d = blockDef(id);
      return id !== B.AIR && !!d && !d.fluid && !d.nonCollidable;
    };
    let py = Math.floor(this.player.y);
    if (solidAt(py) || solidAt(py + 1)) {
      while (py < WORLD_HEIGHT - 2 && (solidAt(py) || solidAt(py + 1))) py++;
      this.player.y = py;
    }
    this.store.set({ loading: false });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.update(dt);
      this.render();
    };
    requestAnimationFrame(loop);
  }

  dispose(): void {
    this.disposed = true;
    this.running = false;
    this.save();
    this.audio.dispose();
    for (const [, m] of this.meshes) {
      m.opaque?.geometry.dispose();
      m.cutout?.geometry.dispose();
      m.water?.geometry.dispose();
    }
    this.meshes.clear();
    this.renderer.dispose();
    this.unbindEvents();
  }

  // ---------------------------------------------------------------- events

  private onKeyDown = (e: KeyboardEvent): void => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA")) return;
    const key = e.code;
    if (key === "Space" && this.screen === "none") e.preventDefault();
    if (e.repeat) return;
    // Screen keys
    if (key === "Escape") {
      e.preventDefault();
      if (this.screen === "none") {
        this.openPause();
      } else if (this.screen !== "death") {
        this.closeScreen();
      }
      return;
    }
    if (
      (key === "KeyE" || key === "Tab") &&
      (this.screen === "none" || this.screen === "inventory" || this.screen === "crafting")
    ) {
      e.preventDefault();
      if (this.screen === "none") this.openInventory();
      else this.closeScreen();
      return;
    }
    if (key === "F3") {
      e.preventDefault();
      this.settings.showDebug = !this.settings.showDebug;
      saveSettings(this.settings);
      return;
    }
    if (this.screen !== "none") return;
    this.keys.add(key);
    if (key.startsWith("Digit")) {
      const n = parseInt(key.slice(5), 10);
      if (n >= 1 && n <= 9) {
        this.player.hotbarSel = n - 1;
        this.updateHudHotbar();
      }
    }
    if (key === "KeyQ") {
      this.dropHeld();
    }
    if (key === "KeyF" && this.player.mode === "creative") {
      this.toggleFlight();
    }
    if (key === "Space") {
      const now = performance.now();
      if (this.player.mode === "creative" && now - this.lastSpaceTap < 280) {
        this.toggleFlight();
      }
      this.lastSpaceTap = now;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  // ------------------------------------------------------- touch/button API
  // These are the entry points the on-screen controls call. They mirror what
  // the keyboard and mouse do, so touch players get the same abilities.

  /** Hold-to-jump. Also rises while flying (creative). */
  setJumpHeld(held: boolean): void {
    this.jumpHeld = !!held && !this.player.dead;
  }

  /** Hold-to-sneak: slow walking and no falling off edges. */
  setSneakHeld(held: boolean): void {
    this.touchSneak = !!held;
  }

  /** Hold-to-sprint (the game still requires forward movement + food). */
  setSprintHeld(held: boolean): void {
    this.touchSprint = !!held;
  }

  /** Analog stick: x right, y back, both -1..1. */
  setMoveVector(x: number, y: number): void {
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    this.moveX = Math.abs(x) < 0.001 ? 0 : x;
    this.moveY = Math.abs(y) < 0.001 ? 0 : y;
  }

  getMoveVector(): { x: number; y: number } {
    return { x: this.moveX, y: this.moveY };
  }

  /**
   * Feed camera-look movement (CSS pixels). Used by touch drag-look so the
   * rotation is applied deterministically inside the frame loop.
   */
  addLookDelta(dx: number, dy: number, scale = 2): void {
    const sens = 0.0022 * this.settings.sensitivity * scale;
    this.lookDX += dx * sens;
    this.lookDY += dy * sens;
  }

  /** Hold-to-mine / attack. */
  setMineHeld(held: boolean): void {
    if (held) {
      if (this.screen !== "none" || this.player.dead) return;
      this.mouseLeft = true;
      this.swingT = 0;
      this.tryAttack();
    } else {
      this.mouseLeft = false;
      this.mining = false;
      this.mineProgress = 0;
    }
  }

  /**
   * Hold-to-place / use item (eat, bow, hoe, interact).
   *
   * `repeat` is off for touch: a thumb resting on the button must place one
   * block, not a tower of them. Eating and bow charging still continue while
   * held because they are driven by state, not by the repeat timer.
   */
  setUseHeld(held: boolean, repeat = false): void {
    if (held) {
      if (this.screen !== "none" || this.player.dead) return;
      this.useRepeat = repeat;
      this.mouseRight = true;
      this.rightRepeat = this.useRepeat ? 0.26 : Infinity;
      this.tryPlaceOrUse();
      this.useItemStart();
    } else {
      this.mouseRight = false;
      this.useRepeat = false;
      this.useItemEnd();
    }
  }

  cycleHotbar(dir: number): void {
    this.player.hotbarSel = (this.player.hotbarSel + dir + 9) % 9;
    this.updateHudHotbar();
  }

  selectHotbar(index: number): void {
    if (index < 0 || index > 8) return;
    this.player.hotbarSel = index;
    this.updateHudHotbar();
  }

  toggleFlight(): void {
    if (this.screen !== "none") return;
    if (this.player.mode !== "creative" || this.player.dead) {
      this.toast("Flight is only available in Creative mode");
      return;
    }
    this.player.toggleFlight();
    this.store.set({ flying: this.player.flying });
    this.audio.play("click");
  }

  private onBlur = (): void => {
    this.jumpHeld = false;
    this.keys.clear();
    this.mouseLeft = false;
    this.mouseRight = false;
    this.moveX = 0;
    this.moveY = 0;
    this.touchSneak = false;
    this.touchSprint = false;
    this.lookDX = 0;
    this.lookDY = 0;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.screen !== "none") return;
    // Browsers synthesize mouse events after taps; the touch controls handle
    // those, and reacting here would also trap the player in pointer lock.
    if (this.isSyntheticTouch(e)) return;
    if (!this.pointerLocked && !this.dragLook) {
      this.requestLock();
      return;
    }
    if (e.button === 0) {
      this.mouseLeft = true;
      this.tryAttack();
    } else if (e.button === 2) {
      this.mouseRight = true;
      this.useRepeat = true;
      this.rightRepeat = 0;
      this.useItemStart();
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (this.isSyntheticTouch(e)) return;
    if (e.button === 0) {
      this.mouseLeft = false;
      this.mining = false;
      this.mineProgress = 0;
    } else if (e.button === 2) {
      this.mouseRight = false;
      this.useItemEnd();
    }
  };

  private isSyntheticTouch(e: MouseEvent): boolean {
    // Touch-first devices are handled entirely by the on-screen controls, and
    // browsers that expose `sourceCapabilities` (not yet in the DOM typings)
    // flag the mouse events they synthesize from taps.
    if (this.touchDevice) return true;
    const caps = (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } })
      .sourceCapabilities;
    return !!caps?.firesTouchEvents;
  }

  private onMouseMove = (e: MouseEvent): void => {
    if (this.screen !== "none") return;
    if (this.isSyntheticTouch(e)) return;
    const sens = 0.0022 * this.settings.sensitivity;
    if (this.pointerLocked) {
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      this.player.yaw -= dx * sens;
      this.player.pitch -= dy * sens * (this.settings.invertY ? -1 : 1);
    } else if (this.dragLook && e.buttons !== undefined) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.player.yaw -= dx * sens * 2;
      this.player.pitch -= dy * sens * 2 * (this.settings.invertY ? -1 : 1);
    }
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.player.pitch = clamp(this.player.pitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.screen !== "none") return;
    e.preventDefault();
    this.cycleHotbar(e.deltaY > 0 ? 1 : -1);
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.store.set({ pointerLockActive: this.pointerLocked });
    if (!this.pointerLocked && this.screen === "none" && !this.dragLook) {
      this.openPause();
    }
  };

  private onPointerLockError = (): void => {
    // Embedded previews may block pointer lock — fall back to drag-look.
    this.dragLook = true;
    this.store.set({ pointerLockActive: false });
  };

  private onResize = (): void => {
    this.resize();
  };

  private beforeUnload = (): void => {
    this.save();
  };

  private bindEvents(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("contextmenu", this.onContextMenu);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("pointerlockerror", this.onPointerLockError);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("beforeunload", this.beforeUnload);
  }

  private unbindEvents(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("contextmenu", this.onContextMenu);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    document.removeEventListener("pointerlockerror", this.onPointerLockError);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("beforeunload", this.beforeUnload);
  }

  requestLock(): void {
    // Touch devices never use pointer lock: the screen is dragged to look.
    if (this.touchDevice) return;
    try {
      const p = this.renderer.domElement.requestPointerLock() as unknown as
        Promise<void> | undefined;
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          this.dragLook = true;
        });
      }
    } catch {
      this.dragLook = true;
    }
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- screens

  openPause(): void {
    if (this.screen !== "none" || this.player.dead) return;
    this.screen = "pause";
    this.save();
    this.pushScreen();
  }

  openInventory(): void {
    if (this.screen !== "none") return;
    this.craftingSize = 2;
    this.screen = this.player.mode === "creative" ? "inventory" : "inventory";
    this.audio.play("click");
    this.pushScreen();
  }

  openCraftingTable(x: number, y: number, z: number): void {
    this.screen = "crafting";
    this.craftingSize = 3;
    this.openPos = { x, y, z };
    this.audio.play("click");
    this.pushScreen();
  }

  openFurnace(x: number, y: number, z: number): void {
    this.screen = "furnace";
    this.openPos = { x, y, z };
    const key = posKey(x, y, z);
    if (!this.furnaces.has(key)) {
      this.furnaces.set(key, {
        input: null,
        fuel: null,
        output: null,
        burn: 0,
        burnMax: 0,
        cook: 0,
      });
    }
    this.audio.play("chest_open");
    this.pushScreen();
  }

  openChest(x: number, y: number, z: number): void {
    this.screen = "chest";
    this.openPos = { x, y, z };
    const key = posKey(x, y, z);
    if (!this.chests.has(key)) {
      this.chests.set(key, new Array(27).fill(null));
    }
    this.audio.play("chest_open");
    this.pushScreen();
  }

  closeScreen(): void {
    // Return crafting grid contents
    for (let i = 0; i < 9; i++) {
      const s = this.crafting[i];
      if (s) {
        const left = addToInventory(this.player.inventory, s.id, s.count, s.dur);
        if (left > 0) this.dropStackAtPlayer(makeStack(s.id, left, s.dur));
        this.crafting[i] = null;
      }
    }
    this.crafting[9] = null;
    if (this.cursorStack) {
      const left = addToInventory(
        this.player.inventory,
        this.cursorStack.id,
        this.cursorStack.count,
        this.cursorStack.dur,
      );
      if (left > 0)
        this.dropStackAtPlayer(makeStack(this.cursorStack.id, left, this.cursorStack.dur));
      this.cursorStack = null;
    }
    this.screen = "none";
    this.openPos = null;
    this.eatTimer = 0;
    this.bowCharge = -1;
    this.pushScreen();
    this.requestLock();
  }

  pushScreen(): void {
    // A screen opening means the world is no longer receiving input. Clear the
    // held touch state too, otherwise the player keeps walking while reading
    // the inventory (and the joystick knob stays stuck in the wrong place).
    this.clearHeldInput();
    this.screenVersion++;
    this.store.set({ screen: this.screen, invVersion: this.screenVersion });
  }

  private clearHeldInput(): void {
    this.jumpHeld = false;
    this.moveX = 0;
    this.moveY = 0;
    this.touchSneak = false;
    this.touchSprint = false;
    this.mouseLeft = false;
    this.mouseRight = false;
    this.mining = false;
    this.mineProgress = 0;
    this.eatTimer = 0;
    this.lookDX = 0;
    this.lookDY = 0;
  }

  toast(msg: string): void {
    this.toastTimer = 3;
    this.store.set({ toast: msg, toastTime: this.playedMs / 1000 });
  }

  // ---------------------------------------------------------------- chunk meshes

  private onChunkMeshed(chunk: import("./chunk").Chunk): void {
    const key = chunkKey(chunk.cx, chunk.cz);
    let entry = this.meshes.get(key);
    if (!entry) {
      entry = { opaque: null, cutout: null, water: null };
      this.meshes.set(key, entry);
    }
    const replace = (
      slot: "opaque" | "cutout" | "water",
      bucket: import("./mesher").MeshBucket | null,
      mat: THREE.ShaderMaterial,
      order: number,
    ) => {
      const old = entry![slot];
      if (old) {
        this.chunkRoot.remove(old);
        old.geometry.dispose();
        entry![slot] = null;
      }
      if (!bucket) return;
      const geo = bucketToGeometry(bucket);
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = order;
      this.chunkRoot.add(mesh);
      entry![slot] = mesh;
    };
    replace("opaque", chunk.opaqueMesh, this.matOpaque, 0);
    replace("cutout", chunk.cutoutMesh, this.matCutout, 0);
    replace("water", chunk.waterMesh, this.matWater, 2);
  }

  private onChunkUnloaded(chunk: import("./chunk").Chunk): void {
    const key = chunkKey(chunk.cx, chunk.cz);
    const entry = this.meshes.get(key);
    if (entry) {
      for (const slot of ["opaque", "cutout", "water"] as const) {
        const m = entry[slot];
        if (m) {
          this.chunkRoot.remove(m);
          m.geometry.dispose();
          entry[slot] = null;
        }
      }
      this.meshes.delete(key);
    }
  }

  // ---------------------------------------------------------------- update

  private update(dt: number): void {
    const t0 = performance.now();
    this.playedMs += dt * 1000;

    // Streaming & world work
    this.world.updateStreaming(this.player.x, this.player.z, this.settings.renderDistance);
    const { generated } = this.world.processQueues(
      this.player.x,
      this.player.z,
      7,
      this.settings.renderDistance,
    );

    // Time & weather
    const playing = this.screen === "none";
    if (this.sleepTimer > 0) {
      this.sleepTimer -= dt;
      if (this.sleepTimer <= 0) {
        this.timeOfDay = 0.02;
        this.dayCount++;
        this.weather = "clear";
        this.weatherTimer = 120 + Math.random() * 240;
        this.toast("You slept through the night");
        this.spawnAtBed();
      }
    } else {
      this.timeOfDay = (this.timeOfDay + dt / DAY_LENGTH) % 1;
      if (this.timeOfDay < dt / DAY_LENGTH) this.dayCount++;
    }

    // Weather machine
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      if (this.weather === "clear") {
        this.weather = Math.random() < 0.3 ? "storm" : "rain";
        this.weatherTimer = 60 + Math.random() * 120;
      } else {
        this.weather = "clear";
        this.weatherTimer = 180 + Math.random() * 420;
      }
    }
    if (this.weather === "storm") {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 4 + Math.random() * 10;
        this.flash = 1;
        this.audio.play(
          "thunder",
          this.player.x + (Math.random() - 0.5) * 120,
          this.player.y + 40,
          this.player.z + (Math.random() - 0.5) * 120,
          0.9,
        );
      }
    }
    this.flash = Math.max(0, this.flash - dt * 3);

    // Touch look accumulates between frames; apply it once per frame so fast
    // swipes are never dropped.
    if (this.lookDX !== 0 || this.lookDY !== 0) {
      this.player.yaw -= this.lookDX;
      this.player.pitch -= this.lookDY * (this.settings.invertY ? -1 : 1);
      this.player.pitch = clamp(this.player.pitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
      this.lookDX = 0;
      this.lookDY = 0;
    }

    // Input → player
    const stick = this.touchDevice || this.moveX !== 0 || this.moveY !== 0;
    const input: PlayerInput = {
      forward: playing && this.keys.has("KeyW"),
      back: playing && this.keys.has("KeyS"),
      left: playing && this.keys.has("KeyA"),
      right: playing && this.keys.has("KeyD"),
      jump: playing && (this.keys.has("Space") || this.jumpHeld),
      sneak:
        playing && (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touchSneak),
      sprint:
        playing &&
        (this.keys.has("ControlLeft") || this.keys.has("ControlRight") || this.touchSprint),
      ...(stick ? { moveX: this.moveX, moveY: this.moveY } : {}),
    };
    const prevWater = this.player.inWater;
    if (playing && !this.player.dead) {
      this.player.update(dt, this.world, input);
    } else {
      this.player.update(dt, this.world, {
        forward: false,
        back: false,
        left: false,
        right: false,
        jump: false,
        sneak: false,
        sprint: false,
      });
    }
    if (!prevWater && this.player.inWater) {
      this.audio.play("splash", this.player.x, this.player.y, this.player.z, 1);
    }
    this.wasInWater = this.player.inWater;

    // Footsteps
    const speed = Math.hypot(this.player.velX, this.player.velZ);
    if (this.player.onGround && speed > 1.5) {
      this.stepDist += speed * dt;
      if (this.stepDist > (this.player.sprinting ? 1.9 : 2.3)) {
        this.stepDist = 0;
        const below = this.world.getBlock(
          Math.floor(this.player.x),
          Math.floor(this.player.y - 0.3),
          Math.floor(this.player.z),
        );
        const sfx = this.stepSound(below);
        if (sfx) this.audio.play(sfx, this.player.x, this.player.y, this.player.z, 0.6);
        this.player.addExhaustion(this.player.sprinting ? 0.02 : 0.004);
      }
    }

    // Death
    if (this.player.dead && this.screen !== "death") {
      this.deathCause = this.player.lastDamageCause;
      this.dropAllInventory();
      this.screen = "death";
      this.audio.play("player_die", this.player.x, this.player.y, this.player.z, 1);
      if (this.meta.mode === "hardcore") {
        this.meta.over = true;
        updateMeta(this.meta);
      }
      this.pushScreen();
    }

    // Targeting
    if (playing && !this.player.dead) {
      this.updateTarget();
    } else {
      this.target = null;
      this.outline.visible = false;
    }

    // Mining
    if (this.mouseLeft && playing && !this.player.dead) {
      this.updateMining(dt);
    } else {
      this.mining = false;
      this.mineProgress = 0;
      this.hideCracks();
    }

    // Right-click repeat (placing)
    if (this.mouseRight && this.useRepeat && playing && !this.player.dead) {
      this.rightRepeat -= dt;
      if (this.rightRepeat <= 0) {
        this.rightRepeat = 0.24;
        this.tryPlaceOrUse();
      }
    }

    // Eating / bow
    this.updateEatingBow(dt);

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Entities
    const dayFactor = this.computeDayFactor();
    const ctx = this.makeCtx(dayFactor);
    this.entities.update(dt, ctx);
    for (const e of this.entities.entities) {
      const bx = Math.floor(e.x);
      const by = Math.floor(e.y + e.height * 0.5);
      const bz = Math.floor(e.z);
      e.lightLevel = this.world.lightAt(bx, by, bz, dayFactor);
    }

    // Item pickup
    for (const e of this.entities.entities) {
      if (e instanceof ItemDrop && !e.removeMe && e.pickupDelay <= 0 && !this.player.dead) {
        const d = dist(e.x, e.y, e.z, this.player.x, this.player.y + 0.8, this.player.z);
        if (d < 1.5) {
          const left = addToInventory(
            this.player.inventory,
            e.stack.id,
            e.stack.count,
            e.stack.dur,
          );
          if (left === 0) {
            e.removeMe = true;
            this.audio.play("pickup", this.player.x, this.player.y, this.player.z, 0.8);
            this.updateHudHotbar();
          } else {
            e.stack.count = left;
          }
        }
      }
    }

    // Primed TNT
    for (let i = this.primedTnt.length - 1; i >= 0; i--) {
      const t = this.primedTnt[i]!;
      t.fuse -= dt;
      t.velY -= 22 * dt;
      const box = boxFor(t.x, t.y, t.z, 0.9, 0.9);
      const moved = { ...box };
      // simple physics
      const nextY = t.y + t.velY * dt;
      moved.minY = nextY;
      moved.maxY = nextY + 0.9;
      if (
        this.world.getBlock(Math.floor(t.x), Math.floor(nextY), Math.floor(t.z)) !== B.AIR &&
        t.velY < 0
      ) {
        t.velY = 0;
      } else {
        t.y = nextY;
      }
      t.x += t.velX * dt;
      t.z += t.velZ * dt;
      t.velX *= 0.98;
      t.velZ *= 0.98;
      t.mesh.position.set(t.x, t.y, t.z);
      const s = 1 + Math.sin(t.fuse * 20) * 0.06;
      t.mesh.scale.set(s, s, s);
      if (t.fuse <= 0) {
        this.scene.remove(t.mesh);
        this.primedTnt.splice(i, 1);
        this.explode(t.x, t.y + 0.45, t.z, 4);
      }
      void moved;
    }

    // Mob spawning
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = MOB_SPAWN_INTERVAL;
      this.trySpawnMobs(dayFactor);
    }

    // Furnaces
    this.tickFurnaces(dt);

    // Random ticks (growth)
    if (playing) {
      this.world.randomTicks(4, this.player.x, this.player.z, 64);
    }

    // Particles
    this.particles.update(dt);

    // Sky
    const camPos = this.camera.position;
    const isSnowBiome =
      this.world.gen.column(Math.floor(camPos.x), Math.floor(camPos.z)).biome === 6;
    const skyRes = this.sky.update(
      this.camera,
      this.timeOfDay,
      dt,
      this.weather,
      isSnowBiome,
      this.settings.clouds,
      this.flash,
    );
    this.audio.setRainLevel(this.weather === "clear" ? 0 : this.weather === "rain" ? 0.5 : 0.85);
    this.audio.setNight(dayFactor < 0.3);

    // Camera
    this.updateCamera(dt);

    // Fog & day uniforms
    const fogFar = this.settings.renderDistance * 16;
    const underwater = this.camera.position.y < 0 || this.isCameraInBlock(B.WATER);
    const inLava = this.isCameraInBlock(B.LAVA);
    this.sharedUniforms.uDay.value = dayFactor;
    this.sharedUniforms.uWaterTime.value = performance.now() * 0.001;
    if (inLava) {
      (this.sharedUniforms.uFogColor.value as THREE.Color).setRGB(0.9, 0.3, 0.1);
      this.sharedUniforms.uFogNear.value = 0.5;
      this.sharedUniforms.uFogFar.value = 3;
    } else if (underwater) {
      (this.sharedUniforms.uFogColor.value as THREE.Color).setRGB(0.12, 0.28, 0.55);
      this.sharedUniforms.uFogNear.value = 2;
      this.sharedUniforms.uFogFar.value = 18;
    } else {
      const c = this.sky.uniforms.uHorizon.value;
      (this.sharedUniforms.uFogColor.value as THREE.Color).copy(c);
      this.sharedUniforms.uFogNear.value = Math.max(24, fogFar * 0.55);
      this.sharedUniforms.uFogFar.value = fogFar * 0.98;
    }
    this.renderer.setClearColor(this.sky.uniforms.uHorizon.value);

    // Held item
    this.updateHeldItem(dt, dayFactor);

    // Audio listener
    this.audio.setListener(this.player.x, this.player.eyeY(), this.player.z, this.player.yaw);

    // Save
    this.autosaveTimer += dt;
    if (this.autosaveTimer > AUTOSAVE_INTERVAL) {
      this.autosaveTimer = 0;
      this.save();
    }

    // HUD
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    this.toastTimer = Math.max(0, this.toastTimer - dt);
    this.hudTimer += dt;
    if (this.hudTimer > 0.12) {
      this.hudTimer = 0;
      this.updateHud(skyRes.skyLightFactor, underwater || inLava);
    }

    if (generated > 0) {
      // chunks might have appeared under the player
      if (!this.world.isLoadedAt(this.player.x, this.player.z)) return;
    }
    void t0;
  }

  private computeDayFactor(): number {
    const sunHeight = Math.sin(this.timeOfDay * Math.PI * 2);
    return (
      Math.max(0, Math.min(1, sunHeight * 1.6 + 0.5)) *
      (this.weather === "clear" ? 1 : this.weather === "rain" ? 0.72 : 0.6)
    );
  }

  private stepSound(below: number): string | null {
    switch (below) {
      case B.GRASS:
      case B.TALL_GRASS:
      case B.LEAVES_OAK:
      case B.LEAVES_PINE:
        return "step_grass";
      case B.DIRT:
      case B.FARMLAND:
        return "step_sand";
      case B.SAND:
        return "step_sand";
      case B.SNOW_GRASS:
      case B.SNOW_BLOCK:
        return "step_snow";
      case B.PLANKS:
      case B.LOG_OAK:
      case B.LOG_PINE:
      case B.CRAFTING_TABLE:
      case B.CHEST:
        return "step_wood";
      case B.STONE:
      case B.COBBLESTONE:
      case B.STONE_BRICKS:
      case B.BEDROCK:
      case B.COAL_ORE:
      case B.IRON_ORE:
      case B.GOLD_ORE:
      case B.DIAMOND_ORE:
      case B.FURNACE:
      case B.FURNACE_LIT:
        return "step_stone";
      case B.WOOL:
        return "step_grass";
      default:
        return null;
    }
  }

  private isCameraInBlock(id: number): boolean {
    const b = this.world.getBlock(
      Math.floor(this.camera.position.x),
      Math.floor(this.camera.position.y),
      Math.floor(this.camera.position.z),
    );
    return b === id;
  }

  private updateCamera(dt: number): void {
    const eye = this.player.eyePos();
    // view bob
    const speed = Math.hypot(this.player.velX, this.player.velZ);
    if (this.player.onGround && speed > 0.8 && this.settings.viewBob) {
      this.bobPhase += dt * speed * 1.9;
    }
    const bobY = this.settings.viewBob
      ? Math.abs(Math.sin(this.bobPhase)) * 0.07 * Math.min(1, speed / 4)
      : 0;
    const bobX = this.settings.viewBob
      ? Math.sin(this.bobPhase) * 0.05 * Math.min(1, speed / 4)
      : 0;

    // shake
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 2.4);
    const shake = this.shakeAmp * 0.12;

    const right = { x: Math.cos(this.player.yaw), z: -Math.sin(this.player.yaw) };
    this.camera.position.set(
      eye.x + right.x * bobX + (Math.random() - 0.5) * shake,
      eye.y + bobY + (Math.random() - 0.5) * shake,
      eye.z + right.z * bobX + (Math.random() - 0.5) * shake,
    );
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.player.yaw;
    this.camera.rotation.x = this.player.pitch;
    const roll = this.settings.viewBob ? Math.sin(this.bobPhase) * 0.004 : 0;
    this.camera.rotation.z =
      roll + (this.player.hurtTimer > 0 ? Math.sin(this.player.hurtTimer * 30) * 0.02 : 0);

    // FOV: sprint
    const targetFov =
      this.settings.fov +
      (this.player.sprinting && speed > 4.5 ? 7 : 0) +
      (this.player.flying && speed > 8 ? 8 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
    }
  }

  // ---------------------------------------------------------------- target & mining

  private reach(): number {
    return this.player.mode === "creative" ? REACH_CREATIVE : REACH_SURVIVAL;
  }

  private updateTarget(): void {
    const dir = this.player.lookDir();
    const eye = this.player.eyePos();
    this.target = raycastVoxel(
      this.world,
      eye.x,
      eye.y,
      eye.z,
      dir.x,
      dir.y,
      dir.z,
      this.reach(),
      (id) => {
        const d = blockDef(id);
        return !!d && (d.solid || d.shape === "cross" || d.shape === "torch");
      },
    );
    if (this.target) {
      this.outline.visible = true;
      this.outline.position.set(this.target.x + 0.5, this.target.y + 0.5, this.target.z + 0.5);
    } else {
      this.outline.visible = false;
    }
  }

  private updateMining(dt: number): void {
    if (!this.target) return;
    const key = posKey(this.target.x, this.target.y, this.target.z);
    if (key !== this.mineTargetKey) {
      this.mineTargetKey = key;
      this.mineProgress = 0;
    }
    const bt = breakTime(this.target.block, this.player.heldItem);
    if (!Number.isFinite(bt.time)) return;
    this.mining = true;
    if (this.player.mode === "creative") {
      this.breakBlock(this.target.x, this.target.y, this.target.z, false);
      this.mouseLeft = false;
      return;
    }
    this.mineProgress += dt / Math.max(0.05, bt.time);
    if (Math.random() < dt * 8) {
      this.audio.play("dig", this.target.x + 0.5, this.target.y + 0.5, this.target.z + 0.5, 0.7);
      this.particles.spawnBlockBurst(
        this.target.x,
        this.target.y,
        this.target.z,
        this.target.block,
        2,
      );
    }
    // crack overlay
    const stage = Math.min(
      this.crackMeshes.length - 1,
      Math.floor(this.mineProgress * this.crackMeshes.length),
    );
    this.hideCracks();
    const cm = this.crackMeshes[stage];
    if (cm) {
      cm.visible = true;
      cm.position.set(this.target.x + 0.5, this.target.y + 0.5, this.target.z + 0.5);
    }
    if (this.mineProgress >= 1) {
      this.breakBlock(this.target.x, this.target.y, this.target.z, true);
      this.player.addExhaustion(0.02);
      this.mineProgress = 0;
      this.mouseLeft = false;
    }
  }

  private hideCracks(): void {
    for (const cm of this.crackMeshes) cm.visible = false;
  }

  private breakBlock(x: number, y: number, z: number, drops: boolean): void {
    const id = this.world.getBlock(x, y, z);
    if (id === B.AIR) return;
    const def = blockDef(id);
    if (!def || !Number.isFinite(def.hardness)) return;
    const bt = breakTime(id, this.player.heldItem);
    this.world.setBlock(x, y, z, B.AIR);
    this.audio.play("break", x + 0.5, y + 0.5, z + 0.5, 1);
    this.particles.spawnBlockBurst(x, y, z, id, 14);
    if (drops && bt.drops) {
      this.spawnBlockDrops(x, y, z, id);
    }
    // tool durability
    if (this.player.mode !== "creative" && def.hardness > 0.1) {
      const broke = this.player.damageHeldTool();
      if (broke) this.audio.play("tool_break", x + 0.5, y + 0.5, z + 0.5, 1);
    }
    // container cleanup
    const key = posKey(x, y, z);
    if (this.chests.has(key)) {
      const chest = this.chests.get(key)!;
      for (const s of chest) {
        if (s) this.dropStackAt(s, x + 0.5, y + 0.5, z + 0.5);
      }
      this.chests.delete(key);
    }
    if (this.furnaces.has(key)) {
      const f = this.furnaces.get(key)!;
      for (const s of [f.input, f.fuel, f.output]) {
        if (s) this.dropStackAt(s, x + 0.5, y + 0.5, z + 0.5);
      }
      this.furnaces.delete(key);
    }
    this.updateHudHotbar();
  }

  private spawnBlockDrops(x: number, y: number, z: number, id: number): void {
    const def = blockDef(id);
    if (!def) return;
    // special drops
    if (id === B.TALL_GRASS) {
      if (Math.random() < 0.4) this.spawnItemAt(makeStack(I.SEEDS, 1), x + 0.5, y + 0.3, z + 0.5);
      return;
    }
    if (id === B.WHEAT_3) {
      this.spawnItemAt(
        makeStack(I.WHEAT, 1 + (Math.random() < 0.3 ? 1 : 0)),
        x + 0.5,
        y + 0.3,
        z + 0.5,
      );
      this.spawnItemAt(
        makeStack(I.SEEDS, 1 + Math.floor(Math.random() * 2)),
        x + 0.5,
        y + 0.3,
        z + 0.5,
      );
      return;
    }
    if (id === B.WHEAT_0 || id === B.WHEAT_1 || id === B.WHEAT_2) {
      this.spawnItemAt(makeStack(I.SEEDS, 1), x + 0.5, y + 0.3, z + 0.5);
      return;
    }
    if (id === B.LEAVES_OAK || id === B.LEAVES_PINE) {
      const sapling = id === B.LEAVES_OAK ? B.SAPLING_OAK : B.SAPLING_PINE;
      if (Math.random() < 0.12) this.spawnItemAt(makeStack(sapling, 1), x + 0.5, y + 0.3, z + 0.5);
      if (Math.random() < 0.06) this.spawnItemAt(makeStack(I.APPLE, 1), x + 0.5, y + 0.3, z + 0.5);
      return;
    }
    if (id === B.COAL_ORE) {
      this.spawnItemAt(makeStack(I.COAL, 1), x + 0.5, y + 0.3, z + 0.5);
      return;
    }
    if (id === B.DIAMOND_ORE) {
      this.spawnItemAt(makeStack(I.DIAMOND, 1), x + 0.5, y + 0.3, z + 0.5);
      return;
    }
    if (id === B.GRAVEL) {
      this.spawnItemAt(
        makeStack(Math.random() < 0.25 ? I.FLINT : B.GRAVEL, 1),
        x + 0.5,
        y + 0.3,
        z + 0.5,
      );
      return;
    }
    if (id === B.GLOWSTONE) {
      this.spawnItemAt(makeStack(B.GLOWSTONE, 1), x + 0.5, y + 0.3, z + 0.5);
      return;
    }
    const dropId = def.drop === undefined ? id : def.drop;
    if (dropId === null || dropId === 0) return;
    const count = def.dropCount;
    let n = 1;
    if (Array.isArray(count)) {
      n = randInt(Math.random, count[0]!, count[1]!);
    } else if (typeof count === "number") {
      n = count;
    }
    this.spawnItemAt(makeStack(dropId, n), x + 0.5, y + 0.3, z + 0.5);
  }

  // ---------------------------------------------------------------- actions

  private tryAttack(): void {
    if (this.player.dead || this.attackCooldown > 0) return;
    const dir = this.player.lookDir();
    const eye = this.player.eyePos();
    const hitEnt = this.entities.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 3.6);
    if (hitEnt) {
      this.attackCooldown = 0.38;
      this.swingT = 0;
      const held = this.player.heldDef();
      const dmg = held?.damage ?? 1;
      const e = hitEnt.entity;
      if (e instanceof Mob) {
        e.hurt(dmg, this.makeCtx(this.computeDayFactor()));
        this.particles.burst("crit", e.x, e.y + e.height * 0.7, e.z, 4);
        this.audio.play("sword_swing", eye.x, eye.y, eye.z, 0.6);
        if (held && held.durability !== undefined && this.player.mode !== "creative") {
          if (this.player.damageHeldTool()) this.audio.play("tool_break", eye.x, eye.y, eye.z, 1);
        }
        this.player.addExhaustion(0.1);
      }
      return;
    }
    // start swing anim even on miss
    this.swingT = 0;
  }

  /** Right-click on world: interact with block, or place held block. */
  private tryPlaceOrUse(): void {
    if (this.player.dead || this.screen !== "none") return;
    const dir = this.player.lookDir();
    const eye = this.player.eyePos();
    const hit = raycastVoxel(
      this.world,
      eye.x,
      eye.y,
      eye.z,
      dir.x,
      dir.y,
      dir.z,
      this.reach(),
      (id) => {
        const d = blockDef(id);
        return (
          !!d &&
          (d.solid || d.shape === "cross" || d.shape === "torch" || id === B.WATER || id === B.LAVA)
        );
      },
    );
    const held = this.player.heldItem;
    const heldDef = held ? ITEMS[held.id] : undefined;

    // Interactive blocks first
    if (hit) {
      const tDef = blockDef(hit.block);
      if (tDef?.interact && !(this.keys.has("ShiftLeft") || this.keys.has("ShiftRight"))) {
        switch (tDef.interact) {
          case "crafting":
            this.openCraftingTable(hit.x, hit.y, hit.z);
            return;
          case "furnace":
            this.openFurnace(hit.x, hit.y, hit.z);
            return;
          case "chest":
            this.openChest(hit.x, hit.y, hit.z);
            return;
          case "bed": {
            const df = this.computeDayFactor();
            if (df < 0.32) {
              this.sleepTimer = 2.2;
              this.player.spawnX = hit.x + 0.5;
              this.player.spawnY = hit.y + 1;
              this.player.spawnZ = hit.z + 0.5;
              this.screen = "sleep";
              this.pushScreen();
            } else {
              this.toast("You can only sleep at night");
            }
            return;
          }
          case "tnt": {
            // ignite TNT
            this.world.setBlock(hit.x, hit.y, hit.z, B.AIR);
            this.igniteTnt(hit.x + 0.5, hit.y, hit.z + 0.5, 3.5);
            this.audio.play("fizz", hit.x, hit.y, hit.z, 1);
            return;
          }
        }
      }
    }

    if (!held) return;
    // Eat handled in useItemStart/updateEatingBow
    if (heldDef?.food) return;
    if (heldDef?.bow) return;

    // Place block
    const blockId = heldDef?.block;
    if (blockId === undefined || !hit) return;
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    if (py < 0 || py >= WORLD_HEIGHT) return;
    const existing = this.world.getBlock(px, py, pz);
    const exDef = blockDef(existing);
    if (exDef && !exDef.replaceable) return;
    // support checks
    const below = this.world.getBlock(px, py - 1, pz);
    const belowDef = blockDef(below);
    if (blockId === B.TORCH && !(belowDef?.solid && !belowDef?.fluid)) return;
    if (
      (blockId === B.TALL_GRASS ||
        blockId === B.FLOWER_RED ||
        blockId === B.FLOWER_YELLOW ||
        blockId === B.SAPLING_OAK ||
        blockId === B.SAPLING_PINE) &&
      below !== B.GRASS &&
      below !== B.DIRT &&
      below !== B.SNOW_GRASS
    )
      return;
    if (blockId === B.CACTUS && below !== B.SAND && below !== B.CACTUS) return;
    if (blockId === B.WHEAT_0 && below !== B.FARMLAND) return;
    if (blockId === B.BED && !(belowDef?.solid && !belowDef?.fluid)) return;
    // collision with player / entities for solid blocks
    const bDef = blockDef(blockId);
    if (bDef?.solid) {
      const box = boxFor(px + 0.5, py, pz + 0.5, 1, 1);
      const pBox = boxFor(
        this.player.x,
        this.player.y,
        this.player.z,
        this.player.width,
        this.player.height,
      );
      if (
        box.minX < pBox.maxX &&
        box.maxX > pBox.minX &&
        box.minY < pBox.maxY &&
        box.maxY > pBox.minY &&
        box.minZ < pBox.maxZ &&
        box.maxZ > pBox.minZ
      ) {
        return;
      }
      for (const e of this.entities.overlapping(box)) {
        if (e instanceof Mob) return;
      }
    }
    // special: placing farmland via hoe handled elsewhere
    this.world.setBlock(px, py, pz, blockId);
    this.audio.play("place", px + 0.5, py + 0.5, pz + 0.5, 1);
    if (this.player.mode !== "creative") {
      held.count -= 1;
      if (held.count <= 0) this.player.inventory[this.player.hotbarSel] = null;
      this.updateHudHotbar();
    }
  }

  /** Right-click start: eating / bow charge / hoe tilling. */
  private useItemStart(): void {
    if (this.player.dead) return;
    const held = this.player.heldItem;
    const def = held ? ITEMS[held.id] : undefined;
    if (def?.food && this.player.food < 20) {
      this.eatTimer = 0.01;
      return;
    }
    if (def?.bow) {
      const hasArrow =
        this.player.mode === "creative" || this.player.inventory.some((s) => s && s.id === I.ARROW);
      if (hasArrow) {
        this.bowCharge = 0;
        return;
      }
    }
    // Hoe tilling
    if (def?.tool === "hoe") {
      const dir = this.player.lookDir();
      const eye = this.player.eyePos();
      const hit = raycastVoxel(this.world, eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, this.reach());
      if (
        hit &&
        (hit.block === B.GRASS || hit.block === B.DIRT) &&
        this.world.getBlock(hit.x, hit.y + 1, hit.z) === B.AIR
      ) {
        this.world.setBlock(hit.x, hit.y, hit.z, B.FARMLAND);
        this.audio.play("dig", hit.x, hit.y, hit.z, 1);
        this.swingT = 0;
        if (this.player.mode !== "creative" && this.player.damageHeldTool()) {
          this.audio.play("tool_break", eye.x, eye.y, eye.z, 1);
        }
      }
    }
  }

  private useItemEnd(): void {
    // Bow release
    if (this.bowCharge >= 0) {
      const charge = clamp(this.bowCharge / 1.1, 0, 1);
      if (charge > 0.15) {
        const dir = this.player.lookDir();
        const eye = this.player.eyePos();
        const speed = 12 + charge * 22;
        this.entities.add(
          new Arrow(
            eye.x + dir.x * 0.4,
            eye.y + dir.y * 0.4 - 0.1,
            eye.z + dir.z * 0.4,
            dir.x,
            dir.y + 0.04,
            dir.z,
            speed,
            true,
            2 + Math.round(charge * 5),
          ),
          buildArrowMesh().group,
        );
        this.audio.play("bow_shoot", eye.x, eye.y, eye.z, 1);
        if (this.player.mode !== "creative") {
          const idx = this.player.inventory.findIndex((s) => s && s.id === I.ARROW);
          if (idx >= 0) {
            const s = this.player.inventory[idx]!;
            s.count -= 1;
            if (s.count <= 0) this.player.inventory[idx] = null;
          }
          const bow = this.player.heldItem;
          const bowDef = bow ? ITEMS[bow.id] : undefined;
          if (bow && bowDef?.durability !== undefined) {
            bow.dur = (bow.dur ?? bowDef.durability) - 1;
            if (bow.dur <= 0) {
              this.player.inventory[this.player.hotbarSel] = null;
              this.audio.play("tool_break", eye.x, eye.y, eye.z, 1);
            }
          }
        }
        this.player.addExhaustion(0.1);
      }
      this.bowCharge = -1;
    }
    this.eatTimer = 0;
  }

  private updateEatingBow(dt: number): void {
    if (this.bowCharge >= 0) {
      this.bowCharge += dt;
    }
    if (this.eatTimer > 0) {
      const held = this.player.heldItem;
      const def = held ? ITEMS[held.id] : undefined;
      if (!held || !def?.food || !this.mouseRight) {
        this.eatTimer = 0;
        return;
      }
      const prev = this.eatTimer;
      this.eatTimer += dt;
      if (Math.floor(prev * 5) !== Math.floor(this.eatTimer * 5)) {
        this.audio.play("eat", this.player.x, this.player.y, this.player.z, 0.8);
      }
      if (this.eatTimer >= 1.5) {
        this.player.eat(def.food.hunger, def.food.sat);
        if (held.id === I.ROTTEN_FLESH) {
          // rotten flesh
          if (Math.random() < 0.6) this.player.poisonTimer = 8;
        }
        held.count -= 1;
        if (held.count <= 0) this.player.inventory[this.player.hotbarSel] = null;
        this.audio.play("burp", this.player.x, this.player.y, this.player.z, 0.7);
        this.eatTimer = 0;
        this.updateHudHotbar();
      }
    }
  }

  private dropHeld(): void {
    const held = this.player.heldItem;
    if (!held) return;
    const one = makeStack(held.id, 1, held.dur);
    held.count -= 1;
    if (held.count <= 0) this.player.inventory[this.player.hotbarSel] = null;
    const dir = this.player.lookDir();
    const eye = this.player.eyePos();
    const drop = new ItemDrop(
      one,
      eye.x + dir.x * 0.6,
      eye.y + dir.y * 0.6 - 0.2,
      eye.z + dir.z * 0.6,
      {
        x: dir.x * 6,
        y: dir.y * 6 + 1.5,
        z: dir.z * 6,
      },
    );
    drop.pickupDelay = 1.6;
    this.entities.add(drop, buildDropMesh(one).group);
    this.updateHudHotbar();
  }

  private dropStackAtPlayer(stack: ItemStack): void {
    this.dropStackAt(stack, this.player.x, this.player.y + 1, this.player.z);
  }

  private dropStackAt(stack: ItemStack, x: number, y: number, z: number): void {
    const drop = new ItemDrop({ ...stack }, x, y, z);
    drop.pickupDelay = 1.2;
    this.entities.add(drop, buildDropMesh(stack).group);
  }

  private spawnItemAt(stack: ItemStack, x: number, y: number, z: number): void {
    const drop = new ItemDrop(stack, x, y, z);
    drop.pickupDelay = 0.35;
    this.entities.add(drop, buildDropMesh(stack).group);
  }

  private dropAllInventory(): void {
    for (let i = 0; i < this.player.inventory.length; i++) {
      const s = this.player.inventory[i];
      if (s) {
        this.dropStackAt(
          s,
          this.player.x + (Math.random() - 0.5),
          this.player.y + 1,
          this.player.z + (Math.random() - 0.5),
        );
        this.player.inventory[i] = null;
      }
    }
    for (let i = 0; i < this.player.armor.length; i++) {
      const s = this.player.armor[i];
      if (s) {
        this.dropStackAt(
          s,
          this.player.x + (Math.random() - 0.5),
          this.player.y + 1,
          this.player.z + (Math.random() - 0.5),
        );
        this.player.armor[i] = null;
      }
    }
  }

  respawn(): void {
    if (this.meta.mode === "hardcore") {
      // World is over — return to menu
      this.exitToTitle();
      return;
    }
    this.player.health = this.player.maxHealth;
    this.player.food = 20;
    this.player.saturation = 5;
    this.player.air = 12;
    this.player.dead = false;
    this.player.x = this.player.spawnX;
    this.player.y = this.player.spawnY;
    this.player.z = this.player.spawnZ;
    this.player.velX = 0;
    this.player.velY = 0;
    this.player.velZ = 0;
    this.player.fallDist = 0;
    this.closeDeathScreen();
    // make sure spawn area is loaded
    const cx = Math.floor(this.player.x) >> 4;
    const cz = Math.floor(this.player.z) >> 4;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        this.world.generateChunk(cx + dx, cz + dz);
      }
    }
    const sy = this.world.surfaceY(Math.floor(this.player.x), Math.floor(this.player.z));
    if (this.player.y < sy) this.player.y = sy + 1.2;
  }

  private closeDeathScreen(): void {
    this.screen = "none";
    this.pushScreen();
  }

  private spawnAtBed(): void {
    this.screen = "none";
    this.pushScreen();
  }

  exitToTitle(): void {
    this.save();
    this.onExit();
  }

  // ---------------------------------------------------------------- TNT / explosion

  private igniteTnt(x: number, y: number, z: number, fuse: number): void {
    const mesh = new THREE.Group();
    const tex = itemSpriteTexture(B.TNT);
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.9, 0.9),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    mesh.add(m);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.primedTnt.push({
      x,
      y,
      z,
      fuse,
      velX: (Math.random() - 0.5) * 0.6,
      velY: 2.4,
      velZ: (Math.random() - 0.5) * 0.6,
      mesh,
    });
  }

  explode(x: number, y: number, z: number, power: number): void {
    this.audio.play("explode", x, y, z, 1);
    this.particles.burst("explosion", x, y, z, 40);
    this.particles.burst("explosion_fire", x, y, z, 25);
    this.shakeAmp = Math.max(
      this.shakeAmp,
      clamp(1.6 - dist(x, y, z, this.player.x, this.player.y, this.player.z) / 24, 0, 1),
    );

    const edits: BlockEdit[] = [];
    const r = Math.ceil(power);
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dz = -r; dz <= r; dz++) {
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > power + (Math.random() - 0.5)) continue;
          const bx = Math.floor(x) + dx;
          const by = Math.floor(y) + dy;
          const bz = Math.floor(z) + dz;
          const id = this.world.getBlock(bx, by, bz);
          if (id === B.AIR) continue;
          if (!Number.isFinite(blockDef(id)?.hardness ?? 1)) continue;
          if (id === B.TNT) {
            this.world.setBlock(bx, by, bz, B.AIR);
            this.igniteTnt(bx + 0.5, by, bz + 0.5, 0.3 + Math.random() * 0.7);
            continue;
          }
          edits.push({ x: bx, y: by, z: bz, id: B.AIR });
          if (Math.random() < 0.25) {
            this.spawnBlockDrops(bx, by, bz, id);
          }
        }
      }
    }
    this.world.setBlocksBatch(edits);

    // Damage entities & player
    const blast = (ex: number, ey: number, ez: number, base: number) => {
      const d = dist(x, y, z, ex, ey, ez);
      return Math.max(0, (1 - d / (power * 2)) * base);
    };
    for (const e of this.entities.entities) {
      if (e instanceof Mob && !e.dead) {
        const dmg = blast(e.x, e.y + e.height / 2, e.z, power * 6);
        if (dmg > 0.5) e.hurt(dmg, this.makeCtx(this.computeDayFactor()), false);
      }
    }
    const pdmg = blast(this.player.x, this.player.y + 0.9, this.player.z, power * 6);
    if (pdmg > 0.5 && this.player.mode !== "creative") {
      this.player.damage(pdmg, "explosion");
      const dx = this.player.x - x;
      const dy = this.player.y - y;
      const dz = this.player.z - z;
      const d = Math.hypot(dx, dy, dz) || 1;
      this.player.velX += (dx / d) * 12;
      this.player.velY += (dy / d + 0.4) * 12;
      this.player.velZ += (dz / d) * 12;
      this.audio.play("player_hurt", this.player.x, this.player.y, this.player.z, 1);
    }
  }

  // ---------------------------------------------------------------- spawning

  private trySpawnMobs(dayFactor: number): void {
    if (this.player.dead) return;
    const counts = this.entities.countByBehavior();
    const hostileCap = this.meta.mode === "hardcore" ? HOSTILE_CAP_HARD : HOSTILE_CAP;
    const night = dayFactor < 0.3;

    // Hostiles: night on surface, or anytime in dark caves
    if (counts.hostile < hostileCap) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const r = 26 + Math.random() * 30;
        const x = Math.floor(this.player.x + Math.cos(angle) * r);
        const z = Math.floor(this.player.z + Math.sin(angle) * r);
        if (!this.world.isLoadedAt(x, z)) continue;
        let y: number;
        let light: number;
        if (Math.random() < 0.6) {
          const surf = this.world.surfaceY(x, z);
          y = surf + 1;
          light = this.world.getSky(x, y, z);
        } else {
          y = 4 + Math.floor(Math.random() * 40);
          const below = this.world.getBlock(x, y - 1, z);
          if (
            !isSolid(below) ||
            this.world.getBlock(x, y, z) !== B.AIR ||
            this.world.getBlock(x, y + 1, z) !== B.AIR
          )
            continue;
          light = this.world.getSky(x, y, z);
        }
        const blk = this.world.getBlk(x, y, z);
        const effectiveLight = Math.max(light * dayFactor, blk);
        if (effectiveLight > 7) continue;
        const kind = this.pickHostile();
        this.spawnMob(kind, x + 0.5, y, z + 0.5);
        break;
      }
    }

    // Passives: daytime, on grass
    if (counts.passive < PASSIVE_CAP && dayFactor > 0.5) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const r = 20 + Math.random() * 36;
        const x = Math.floor(this.player.x + Math.cos(angle) * r);
        const z = Math.floor(this.player.z + Math.sin(angle) * r);
        if (!this.world.isLoadedAt(x, z)) continue;
        const surf = this.world.surfaceY(x, z);
        if (this.world.getBlock(x, surf, z) !== B.GRASS) continue;
        if (this.world.getBlk(x, surf + 1, z) > 4) continue;
        const kind = this.pickPassive();
        this.spawnMob(kind, x + 0.5, surf + 1, z + 0.5);
        break;
      }
    }
    void night;
  }

  private pickHostile(): MobKind {
    const r = Math.random();
    if (r < 0.34) return "zombie";
    if (r < 0.58) return "skeleton";
    if (r < 0.8) return "spider";
    return "creeper";
  }

  private pickPassive(): MobKind {
    const r = Math.random();
    if (r < 0.3) return "pig";
    if (r < 0.55) return "sheep";
    if (r < 0.78) return "cow";
    if (r < 0.9) return "chicken";
    return "wolf";
  }

  spawnMob(kind: MobKind, x: number, y: number, z: number): Mob {
    const mob = new Mob(kind, x, y, z);
    const built = buildMobMesh(kind);
    mob.anim = built.anim;
    mob.materials = built.materials;
    this.entities.add(mob, built.group);
    return mob;
  }

  // ---------------------------------------------------------------- entity ctx

  private ctxCache: EntityCtx | null = null;
  private makeCtx(dayFactor: number): EntityCtx {
    if (this.ctxCache) {
      this.ctxCache.dayFactor = dayFactor;
      return this.ctxCache;
    }
    this.ctxCache = {
      world: this.world,
      player: this.player,
      dayFactor,
      spawnItem: (stack, x, y, z, vel) => {
        const drop = new ItemDrop(stack, x, y, z, vel);
        drop.pickupDelay = 0.5;
        this.entities.add(drop, buildDropMesh(stack).group);
      },
      spawnArrow: (x, y, z, dx, dy, dz, speed, fromPlayer, damage) => {
        this.entities.add(
          new Arrow(x, y, z, dx, dy, dz, speed, fromPlayer, damage),
          buildArrowMesh().group,
        );
      },
      explode: (x, y, z, power) => this.explode(x, y, z, power),
      playSound: (name, x, y, z, vol) => this.audio.play(name, x, y, z, vol),
      particles: this.particles,
      toast: (msg) => this.toast(msg),
    };
    return this.ctxCache;
  }

  // ---------------------------------------------------------------- furnaces

  private tickFurnaces(dt: number): void {
    for (const [key, f] of this.furnaces) {
      const smeltOut = f.input ? SMELTING[f.input.id] : undefined;
      const canSmelt =
        smeltOut !== undefined &&
        (f.output === null || (f.output.id === smeltOut && f.output.count < MAX_STACK));
      if (f.burn > 0) f.burn -= dt;
      if (f.burn <= 0 && canSmelt && f.fuel) {
        const fuelTime = FUEL[f.fuel.id];
        if (fuelTime) {
          f.burnMax = fuelTime;
          f.burn = fuelTime;
          f.fuel.count -= 1;
          if (f.fuel.count <= 0) f.fuel = null;
        }
      }
      if (f.burn > 0 && canSmelt) {
        f.cook += dt;
        if (f.cook >= 10) {
          f.cook = 0;
          if (f.input) {
            f.input.count -= 1;
            if (f.input.count <= 0) f.input = null;
          }
          if (f.output && f.output.id === smeltOut) {
            f.output.count += 1;
          } else {
            f.output = makeStack(smeltOut!, 1);
          }
          this.screenVersion++;
        }
      } else if (!canSmelt) {
        f.cook = Math.max(0, f.cook - dt * 2);
      }
      // Block lit state
      const [x, y, z] = key.split(",").map(Number);
      const cur = this.world.getBlock(x!, y!, z!);
      if (f.burn > 0 && cur === B.FURNACE) {
        this.world.setBlock(x!, y!, z!, B.FURNACE_LIT);
      } else if (f.burn <= 0 && cur === B.FURNACE_LIT) {
        this.world.setBlock(x!, y!, z!, B.FURNACE);
      }
    }
  }

  // ---------------------------------------------------------------- crafting

  refreshCraftOutput(): void {
    const size = this.craftingSize;
    const cells: Array<number | null> = [];
    for (let i = 0; i < size * size; i++) {
      const s = this.crafting[i];
      cells.push(s ? s.id : null);
    }
    const recipe = matchRecipe({ cells, size });
    this.crafting[9] = recipe ? makeStack(recipe.out, recipe.count) : null;
    this.screenVersion++;
  }

  consumeCraftIngredients(): void {
    for (let i = 0; i < this.craftingSize * this.craftingSize; i++) {
      const s = this.crafting[i];
      if (s) {
        s.count -= 1;
        if (s.count <= 0) this.crafting[i] = null;
      }
    }
    this.refreshCraftOutput();
  }

  // ---------------------------------------------------------------- held item

  private updateHeldItem(dt: number, dayFactor: number): void {
    const held = this.player.heldItem;
    const id = held?.id ?? -1;
    if (id !== this.heldItemId) {
      this.heldItemId = id;
      if (this.heldMesh) {
        this.heldGroup.remove(this.heldMesh);
        this.heldMesh = null;
      }
      if (held) {
        const def = itemDef(held.id);
        const group = new THREE.Group();
        if (def?.block !== undefined) {
          const bd = blockDef(def.block);
          const isCube = bd && (bd.shape === "cube" || bd.shape === "water");
          if (isCube) {
            const geo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
            const uvAttr = geo.getAttribute("uv") as THREE.BufferAttribute;
            // faces order in BoxGeometry: +x, -x, +y, -y, +z, -z
            for (let f = 0; f < 6; f++) {
              const tile = faceTile(def.block, f);
              const [u0, v0, u1, v1] = tileUV(tile);
              const base = f * 4;
              uvAttr.setXY(base, u0, v1);
              uvAttr.setXY(base + 1, u1, v1);
              uvAttr.setXY(base + 2, u0, v0);
              uvAttr.setXY(base + 3, u1, v0);
            }
            const mat = new THREE.MeshBasicMaterial({
              map: this.sharedUniforms.uMap.value as THREE.Texture,
            });
            const cube = new THREE.Mesh(geo, mat);
            group.add(cube);
          } else {
            const tex = itemSpriteTexture(held.id);
            const mat = new THREE.MeshBasicMaterial({
              map: tex,
              transparent: true,
              alphaTest: 0.1,
              side: THREE.DoubleSide,
            });
            const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), mat);
            plane.rotation.y = -0.6;
            group.add(plane);
          }
        } else {
          const tex = itemSpriteTexture(held.id);
          const mat = new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            alphaTest: 0.1,
            side: THREE.DoubleSide,
          });
          const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), mat);
          group.add(plane);
          group.rotation.z = -0.4;
          group.rotation.y = 0.4;
        }
        group.position.set(0.42, -0.38, -0.62);
        group.rotation.y = 0.35;
        this.heldMesh = group;
        this.heldGroup.add(group);
      } else {
        // bare hand: simple arm box
        const armMat = new THREE.MeshBasicMaterial({ color: 0xd8a878 });
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.5), armMat);
        arm.position.set(0.4, -0.4, -0.6);
        arm.rotation.x = 0.5;
        const group = new THREE.Group();
        group.add(arm);
        this.heldMesh = group;
        this.heldGroup.add(group);
      }
    }
    // swing / bob / eat anims
    if (this.heldMesh) {
      this.swingT = Math.min(1, this.swingT + dt * 4.5);
      const sw = Math.sin(this.swingT * Math.PI) * (1 - this.swingT * 0.2);
      const base = this.heldItemId >= 0 ? { x: 0.42, y: -0.38, z: -0.62 } : { x: 0, y: 0, z: 0 };
      let ex = 0;
      let ey = 0;
      let ez = 0;
      if (this.eatTimer > 0) {
        const p = Math.sin(this.eatTimer * 22);
        ex = -0.25 + p * 0.02;
        ey = -0.12 + p * 0.015;
        ez = 0.18;
      } else if (this.bowCharge >= 0) {
        const c = clamp(this.bowCharge / 1.1, 0, 1);
        ex = -c * 0.22;
        ez = c * 0.14;
      } else {
        ez = -sw * 0.25;
        ey = -sw * 0.18;
        ex = sw * 0.08;
      }
      const bobbing = this.settings.viewBob ? Math.sin(this.bobPhase) * 0.02 : 0;
      this.heldMesh.position.set(
        base.x + ex + bobbing,
        base.y + ey + Math.abs(Math.cos(this.bobPhase)) * -0.015,
        base.z + ez,
      );
      if (this.eatTimer > 0) this.heldMesh.rotation.z = 0.4;
      else if (this.bowCharge >= 0) this.heldMesh.rotation.z = 0;
      else this.heldMesh.rotation.z = this.heldItemId >= 0 ? 0 : 0;
      // light tint
      const l =
        0.25 +
        this.world.lightAt(
          Math.floor(this.player.x),
          Math.floor(this.player.eyeY()),
          Math.floor(this.player.z),
          dayFactor,
        ) *
          0.85;
      this.heldMesh.traverse((c) => {
        if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) {
          if (!c.material.userData["baseColor"])
            c.material.userData["baseColor"] = c.material.color.clone();
          const bc = c.material.userData["baseColor"] as THREE.Color;
          c.material.color.setRGB(bc.r * l, bc.g * l, bc.b * l);
        }
      });
    }
  }

  // ---------------------------------------------------------------- HUD

  private updateHudHotbar(): void {
    this.screenVersion++;
    this.store.set({
      hotbar: this.player.inventory.slice(0, 9),
      hotbarSel: this.player.hotbarSel,
      invVersion: this.screenVersion,
    });
  }

  private updateHud(dayFactor: number, underwater: boolean): void {
    let armor = 0;
    for (const a of this.player.armor) {
      if (a && ITEMS[a.id]?.armorPoints) armor += ITEMS[a.id]!.armorPoints!;
    }
    const hours = (this.timeOfDay * 24 + 6) % 24;
    const hh = Math.floor(hours);
    const mm = Math.floor((hours - hh) * 60);
    const held = this.player.heldItem;
    this.store.set({
      health: this.player.health,
      food: this.player.food,
      air: this.player.air,
      armorPoints: armor,
      mode: this.player.mode,
      flying: this.player.flying,
      sneaking: this.player.sneaking,
      sprinting: this.player.sprinting,
      hotbar: this.player.inventory.slice(0, 9),
      hotbarSel: this.player.hotbarSel,
      fps: this.fps,
      timeLabel: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
      dayLabel: this.dayCount,
      posLabel: `${Math.floor(this.player.x)} ${Math.floor(this.player.y)} ${Math.floor(this.player.z)}`,
      weather: this.weather,
      dead: this.player.dead,
      underwater,
      toast: this.toastTimer > 0 ? this.store.getState().toast : "",
      heldName: held ? (ITEMS[held.id]?.name ?? "") : "",
      hurtFlash: this.player.hurtTimer / 0.45,
      eating: this.eatTimer / 1.5,
      bowCharge: this.bowCharge >= 0 ? clamp(this.bowCharge / 1.1, 0, 1) : 0,
    });
    void dayFactor;
  }

  // ---------------------------------------------------------------- render

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- save

  save(): boolean {
    const meta = this.meta;
    meta.playedMs = Math.floor(this.playedMs);
    updateMeta(meta);
    const chests: Record<string, Array<[number, number] | [number, number, number] | null>> = {};
    for (const [key, inv] of this.chests) {
      chests[key] = serializeInv(inv);
    }
    const furnaces: Record<string, import("./save").FurnaceData> = {};
    for (const [key, f] of this.furnaces) {
      furnaces[key] = {
        input: f.input ? toSlotTuple(f.input) : null,
        fuel: f.fuel ? toSlotTuple(f.fuel) : null,
        output: f.output ? toSlotTuple(f.output) : null,
        burn: f.burn,
        burnMax: f.burnMax,
        cook: f.cook,
      };
    }
    const data: SaveDataV1 = {
      version: 1,
      time: this.timeOfDay,
      weather: this.weather,
      weatherTimer: this.weatherTimer,
      player: this.player.serialize(),
      diffs: this.world.serializeDiffs(),
      chests,
      furnaces,
      playedMs: Math.floor(this.playedMs),
      ...(meta.over ? { over: true } : {}),
    };
    const ok = saveWorld(meta.id, data);
    if (!ok) this.toast("Could not save (storage full)");
    return ok;
  }

  applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.particles.enabled = s.particles;
    this.audio.setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
  }

  startAudio(): void {
    this.audio.ensure();
    this.audio.setVolumes(
      this.settings.masterVolume,
      this.settings.musicVolume,
      this.settings.sfxVolume,
    );
  }

  /** Serialize crafting grid state for UI (reactive refresh uses invVersion). */
  getCraftingView(): Array<ItemStack | null> {
    return this.crafting;
  }

  allItems(): number[] {
    return ALL_ITEM_IDS;
  }

  chunkCount(): number {
    return this.meshes.size;
  }

  giveCreativeStack(id: number): void {
    const def = ITEMS[id];
    const count = def && def.stack === 1 ? 1 : 64;
    this.cursorStack = makeStack(id, count, def?.durability);
    this.store.set({ invVersion: ++this.screenVersion });
  }

  deleteWorldSelf(): void {
    deleteWorld(this.meta.id);
  }
}

// Furnace live data (mutable ItemStack references, distinct from the
// serialized FurnaceData shape in save.ts)
export interface FurnaceLive {
  input: ItemStack | null;
  fuel: ItemStack | null;
  output: ItemStack | null;
  burn: number;
  burnMax: number;
  cook: number;
}

function toSlotTuple(s: ItemStack): [number, number, number?] {
  if (s.dur !== undefined) return [s.id, s.count, s.dur];
  return [s.id, s.count];
}
