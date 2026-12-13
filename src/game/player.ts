// Player: physics, stats (health/hunger/air), inventory & equipment state.

import { B, blockDef } from "./blocks";
import {
  DROWN_SECONDS,
  FALL_DAMAGE_THRESHOLD,
  GRAVITY,
  JUMP_VELOCITY,
  PLAYER_EYE,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  SNEAK_SPEED,
  SPRINT_SPEED,
  WALK_SPEED,
  FLY_SPEED,
} from "./constants";
import { clamp } from "./math";
import { boxFor, moveBox } from "./physics";
import { deserializeInv, serializeInv, type ItemStack } from "./inventory";
import { ITEMS, toolSpeed, toolTier } from "./items";
import type { GameMode } from "./constants";
import type { World } from "./world";

export interface PlayerInput {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  sneak: boolean;
  sprint: boolean;
  /**
   * Analog stick override for movement, in "screen" space:
   * x = +1 right, y = +1 back (push down), y = -1 forward (push up).
   * Magnitude is clamped to 1 and scales walking speed, so a half-pushed
   * joystick walks slowly. When present, moveX/moveY replace the digital
   * forward/back/left/right flags entirely.
   */
  moveX?: number;
  moveY?: number;
}

/**
 * Collapse keyboard flags and/or an analog stick into a single unit-ish
 * movement axis. Returns camera-relative *screen* axes: ax = right, az = back.
 * `mag` is 0..1 so callers can scale speed by how far the stick is pushed;
 * ax/az are already normalized to that magnitude.
 */
export function movementAxis(input: PlayerInput): { ax: number; az: number; mag: number } {
  let ax = 0;
  let az = 0;
  if (input.moveX !== undefined || input.moveY !== undefined) {
    ax = input.moveX ?? 0;
    az = input.moveY ?? 0;
    const m = Math.hypot(ax, az);
    if (m > 1) {
      ax /= m;
      az /= m;
    }
    const mag = Math.min(1, m);
    if (mag < 1e-3) return { ax: 0, az: 0, mag: 0 };
    return { ax: ax / (mag || 1), az: az / (mag || 1), mag };
  }
  if (input.forward) az -= 1;
  if (input.back) az += 1;
  if (input.left) ax -= 1;
  if (input.right) ax += 1;
  const len = Math.hypot(ax, az);
  if (len === 0) return { ax: 0, az: 0, mag: 0 };
  return { ax: ax / len, az: az / len, mag: 1 };
}

export class Player {
  x = 0;
  y = 70;
  z = 0;
  velX = 0;
  velY = 0;
  velZ = 0;
  yaw = 0;
  pitch = 0;
  onGround = false;
  width = PLAYER_WIDTH;
  height = PLAYER_HEIGHT;

  mode: GameMode = "survival";
  health = 20;
  maxHealth = 20;
  food = 20;
  saturation = 5;
  exhaustion = 0;
  air = DROWN_SECONDS;
  fallDist = 0;
  dead = false;
  /** For HUD flash. */
  hurtTimer = 0;
  /** Poison/nausea from rotten flesh. */
  poisonTimer = 0;
  regenerationTimer = 0;
  starveTimer = 0;

  flying = false;
  sprinting = false;
  sneaking = false;
  inWater = false;
  inLava = false;
  headInWater = false;
  headInLava = false;

  inventory: Array<ItemStack | null> = new Array(36).fill(null);
  armor: Array<ItemStack | null> = new Array(4).fill(null);
  hotbarSel = 0;

  spawnX = 0;
  spawnY = 70;
  spawnZ = 0;

  /** Cumulative exhaustion events for HUD */
  walkDist = 0;
  bobPhase = 0;

  get heldItem(): ItemStack | null {
    return this.inventory[this.hotbarSel] ?? null;
  }

  heldDef() {
    const held = this.heldItem;
    return held ? ITEMS[held.id] : undefined;
  }

  eyeY(): number {
    return this.y + PLAYER_EYE * (this.sneaking ? 0.85 : 1);
  }

  eyePos(): { x: number; y: number; z: number } {
    return { x: this.x, y: this.eyeY(), z: this.z };
  }

  lookDir(): { x: number; y: number; z: number } {
    const cp = Math.cos(this.pitch);
    return { x: -Math.sin(this.yaw) * cp, y: Math.sin(this.pitch), z: -Math.cos(this.yaw) * cp };
  }

  toggleFlight(): void {
    if (this.mode !== "creative" || this.dead) return;
    this.flying = !this.flying;
    this.velY = 0;
    this.fallDist = 0;
  }

  update(dt: number, world: World, input: PlayerInput): void {
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.sneaking = input.sneak && !this.flying;
    // PlayerInput carries the live sprint state so footstep/FOV/exhaustion all
    // agree with it (keyboard Ctrl and the on-screen Sprint button both land here).
    this.sprinting = input.sprint && !this.sneaking;
    const feet = world.getBlock(Math.floor(this.x), Math.floor(this.y + 0.1), Math.floor(this.z));
    const head = world.getBlock(
      Math.floor(this.x),
      Math.floor(this.eyeY() + 0.1),
      Math.floor(this.z),
    );
    this.inWater = feet === B.WATER || head === B.WATER;
    this.inLava = feet === B.LAVA || head === B.LAVA;
    this.headInWater = head === B.WATER;
    this.headInLava = head === B.LAVA;

    if (this.mode === "creative" && this.flying) {
      this.updateFlying(dt, world, input);
      return;
    }

    // --- Horizontal movement ---
    const axis = movementAxis(input);
    // Sneaking and swimming cap the stick, so the stick "analog" value is the
    // fraction of full walk speed rather than an absolute velocity.
    let speed = WALK_SPEED;
    if (this.sneaking) speed = SNEAK_SPEED;
    else if (this.sprinting && axis.az < -0.05 && this.food > 6) speed = SPRINT_SPEED;
    if (this.inWater) speed *= 0.55;
    if (this.inLava) speed *= 0.35;

    let wishX = 0;
    let wishZ = 0;
    if (axis.mag > 0) {
      const { ax, az, mag } = axis;
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // Match the camera convention: forward = (-sin yaw, -cos yaw),
      // right = (cos yaw, -sin yaw). "Forward" must always walk where you look.
      wishX = (ax * cos + az * sin) * speed * mag;
      wishZ = (az * cos - ax * sin) * speed * mag;
    }

    const accel = this.onGround ? 14 : 3.2;
    this.velX += (wishX - this.velX) * Math.min(1, accel * dt);
    this.velZ += (wishZ - this.velZ) * Math.min(1, accel * dt);

    // --- Vertical ---
    if (this.inWater || this.inLava) {
      this.velY -= GRAVITY * 0.28 * dt;
      if (this.inLava) this.velY -= GRAVITY * 0.15 * dt;
      if (input.jump) this.velY = Math.min(this.velY + 22 * dt, 3.2);
      this.velY = clamp(this.velY, -3.4, 4);
      this.fallDist = 0;
    } else {
      this.velY -= GRAVITY * dt;
      if (input.jump && this.onGround) {
        this.velY = JUMP_VELOCITY;
        this.onGround = false;
        if (this.sprinting) this.exhaustion += 0.2;
        else this.exhaustion += 0.05;
      }
      this.velY = Math.max(this.velY, -60);
    }

    // --- Integrate with collision ---
    const wasGround = this.onGround;
    const prevY = this.y;
    const box = boxFor(this.x, this.y, this.z, this.width, this.height);
    const res = moveBox(
      world,
      box,
      this.velX * dt,
      this.velY * dt,
      this.velZ * dt,
      wasGround,
      this.sneaking && this.onGround,
    );
    this.x = (box.minX + box.maxX) / 2;
    this.y = box.minY;
    this.z = (box.minZ + box.maxZ) / 2;
    this.onGround = res.onGround;
    if (res.hitX) this.velX = 0;
    if (res.hitZ) this.velZ = 0;
    if (res.hitY) {
      if (this.velY < 0 && !this.inWater) {
        const fell = this.fallDist;
        if (fell > FALL_DAMAGE_THRESHOLD && this.mode !== "creative") {
          this.damage(Math.floor(fell - FALL_DAMAGE_THRESHOLD), "fall");
        }
        this.fallDist = 0;
      }
      this.velY = 0;
    }
    if (this.velY < 0 && !this.onGround) {
      this.fallDist += prevY - this.y;
    }
    if (this.inWater || this.flying) this.fallDist = 0;

    // --- Hunger/exhaustion ---
    const moved =
      Math.hypot(wishX !== 0 ? 1 : 0, wishZ !== 0 ? 1 : 0) > 0
        ? Math.hypot(this.velX, this.velZ) * dt
        : 0;
    this.walkDist += moved;
    this.exhaustion += moved * (this.sprinting ? 0.045 : 0.005);
    if (this.exhaustion >= 4) {
      this.exhaustion -= 4;
      if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1);
      else this.food = Math.max(0, this.food - 1);
    }

    // --- Regeneration & starvation ---
    if (this.mode !== "creative") {
      if (this.food >= 18 && this.health < this.maxHealth) {
        this.regenerationTimer += dt;
        if (this.regenerationTimer >= 3.5) {
          this.regenerationTimer = 0;
          this.health = Math.min(this.maxHealth, this.health + 1);
          this.exhaustion += 1.2;
        }
      } else {
        this.regenerationTimer = 0;
      }
      if (this.food <= 0) {
        this.starveTimer += dt;
        if (this.starveTimer >= 4) {
          this.starveTimer = 0;
          const floor = this.mode === "hardcore" ? 0 : 1;
          if (this.health > floor) this.damage(1, "starve");
        }
      }
      if (this.poisonTimer > 0) {
        this.poisonTimer -= dt;
        this.exhaustion += dt * 2.5;
      }
    }

    // --- Breathing ---
    if (this.headInWater && this.mode !== "creative") {
      this.air -= dt;
      if (this.air <= 0) {
        this.air = 0;
        this.drownTimer += dt;
        if (this.drownTimer >= 1) {
          this.drownTimer = 0;
          this.damage(2, "drown");
        }
      }
    } else {
      this.air = Math.min(DROWN_SECONDS, this.air + dt * 4);
      this.drownTimer = 0;
    }
    if (this.headInLava && this.mode !== "creative") {
      this.lavaTimer += dt;
      if (this.lavaTimer >= 0.4) {
        this.lavaTimer = 0;
        this.damage(2, "lava");
      }
    }
    if (this.inLava && this.mode !== "creative") {
      this.lavaFeetTimer += dt;
      if (this.lavaFeetTimer >= 0.5) {
        this.lavaFeetTimer = 0;
        this.damage(2, "lava");
      }
    }

    // Void
    if (this.y < -30) {
      this.damage(4, "void");
      this.y = -30;
      this.velY = 0;
    }
  }

  drownTimer = 0;
  lavaTimer = 0;
  lavaFeetTimer = 0;

  private updateFlying(dt: number, world: World, input: PlayerInput): void {
    const speed = FLY_SPEED * (this.sprinting ? 1.9 : 1);
    const axis = movementAxis(input);
    let wishX = 0;
    let wishZ = 0;
    let wishY = 0;
    if (axis.mag > 0) {
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      wishX = (axis.ax * cos + axis.az * sin) * speed * axis.mag;
      wishZ = (axis.az * cos - axis.ax * sin) * speed * axis.mag;
    }
    if (input.jump) wishY = speed;
    if (input.sneak) wishY = -speed;

    this.velX += (wishX - this.velX) * Math.min(1, 10 * dt);
    this.velZ += (wishZ - this.velZ) * Math.min(1, 10 * dt);
    this.velY += (wishY - this.velY) * Math.min(1, 10 * dt);

    const box = boxFor(this.x, this.y, this.z, this.width, this.height);
    const res = moveBox(world, box, this.velX * dt, this.velY * dt, this.velZ * dt, false);
    this.x = (box.minX + box.maxX) / 2;
    this.y = box.minY;
    this.z = (box.minZ + box.maxZ) / 2;
    if (res.onGround && this.velY < 0 && !input.jump) {
      this.flying = false;
    }
    this.fallDist = 0;
    this.health = this.maxHealth;
    this.food = 20;
    this.air = DROWN_SECONDS;
    this.updatePosLog(dt);
  }

  private updatePosLog(dt: number): void {
    void dt;
  }

  /** Attempt to move ignoring collisions (used by knockback in entity land). */
  damage(amount: number, cause: string): number {
    this.lastDamageCause = cause;
    if (this.mode === "creative" || this.dead) return 0;
    // Armor reduction
    let reduction = 0;
    for (const a of this.armor) {
      if (a && ITEMS[a.id]?.armorPoints) {
        reduction += ITEMS[a.id]!.armorPoints!;
        if (cause !== "starve" && cause !== "void") this.damageArmorPiece(a);
      }
    }
    const capped = Math.min(reduction / 20, 0.8);
    const final = Math.max(
      cause === "starve" || cause === "void" ? amount : 1,
      amount * (1 - capped),
    );
    this.health = Math.max(0, this.health - final);
    this.hurtTimer = 0.45;
    if (this.health <= 0) this.dead = true;
    return final;
  }

  damageArmorPiece(stack: ItemStack): void {
    if (stack.dur === undefined) return;
    stack.dur -= 1;
    if (stack.dur <= 0) {
      const idx = this.armor.indexOf(stack);
      if (idx >= 0) this.armor[idx] = null;
    }
  }

  /** Damage held tool by 1. Returns true when it broke. */
  damageHeldTool(): boolean {
    const held = this.heldItem;
    if (!held) return false;
    const def = ITEMS[held.id];
    if (!def || def.durability === undefined) return false;
    if (held.dur === undefined) held.dur = def.durability;
    held.dur -= 1;
    if (held.dur <= 0) {
      this.inventory[this.hotbarSel] = null;
      return true;
    }
    return false;
  }

  heal(amount: number): void {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  lastDamageCause = "";

  eat(hunger: number, sat: number): void {
    this.food = Math.min(20, this.food + hunger);
    this.saturation = Math.min(this.food, this.saturation + sat);
  }

  addExhaustion(v: number): void {
    this.exhaustion += v;
  }

  // ---- Serialization ----

  serialize(): Record<string, unknown> {
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
      health: this.health,
      food: this.food,
      saturation: this.saturation,
      air: this.air,
      mode: this.mode,
      hotbarSel: this.hotbarSel,
      spawnX: this.spawnX,
      spawnY: this.spawnY,
      spawnZ: this.spawnZ,
      inv: serializeInv(this.inventory),
      armor: serializeInv(this.armor),
    };
  }

  deserialize(data: Record<string, unknown>): void {
    this.x = (data["x"] as number) ?? 0;
    this.y = (data["y"] as number) ?? 70;
    this.z = (data["z"] as number) ?? 0;
    this.yaw = (data["yaw"] as number) ?? 0;
    this.pitch = (data["pitch"] as number) ?? 0;
    this.health = (data["health"] as number) ?? 20;
    this.food = (data["food"] as number) ?? 20;
    this.saturation = (data["saturation"] as number) ?? 5;
    this.air = (data["air"] as number) ?? DROWN_SECONDS;
    this.mode = (data["mode"] as GameMode) ?? "survival";
    this.hotbarSel = (data["hotbarSel"] as number) ?? 0;
    this.spawnX = (data["spawnX"] as number) ?? 0;
    this.spawnY = (data["spawnY"] as number) ?? 70;
    this.spawnZ = (data["spawnZ"] as number) ?? 0;
    this.inventory = deserializeInv(data["inv"], 36);
    this.armor = deserializeInv(data["armor"], 4);
    this.dead = false;
  }
}

/** Mining time (seconds) for a block with the given held item. */
export function breakTime(
  blockId: number,
  heldItem: ItemStack | null,
): { time: number; drops: boolean } {
  const def = blockDef(blockId);
  if (!def || def.hardness === 0) return { time: 0, drops: false };
  if (!Number.isFinite(def.hardness)) return { time: Infinity, drops: false };
  const heldDef = heldItem ? ITEMS[heldItem.id] : undefined;
  const speed = toolSpeed(heldDef, def.tool);
  const tier = toolTier(heldDef);
  const required = def.minTier ?? 0;
  const correctTool = def.tool !== null && def.tool !== undefined && heldDef?.tool === def.tool;
  const canHarvest = tier >= required;
  let time: number;
  if (correctTool && canHarvest) {
    time = (def.hardness * 1.5) / speed;
  } else if (canHarvest) {
    time = def.hardness * 1.5;
  } else {
    time = def.hardness * 5;
  }
  return { time: Math.max(0.05, time), drops: canHarvest || !def.tool || required === 0 };
}
