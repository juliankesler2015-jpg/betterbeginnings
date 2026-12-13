// Entities: mobs with AI + models, item drops, arrows. All voxel-styled
// models are built from colored boxes; animations are procedural.
//
// Facing convention (matches the player & three.js rotation.y):
//   forward = (-sin(yaw), 0, -cos(yaw)), so yaw = atan2(-dx, -dz) faces (dx, dz).

import * as THREE from "three";
import { B, blockDef } from "./blocks";
import { DESPAWN_DIST, GRAVITY } from "./constants";
import { angleDelta, clamp, dist } from "./math";
import { boxFor, moveBox, raycastVoxel, type AABB, type PhysicsWorld } from "./physics";
import { mulberry32 } from "./rng";
import { I, ITEMS } from "./items";
import { itemSpriteTexture } from "./textures";
import { makeStack, type ItemStack } from "./inventory";

// Entity interface shared with game logic
export interface EntityCtx {
  world: PhysicsWorld & {
    getSky(x: number, y: number, z: number): number;
    getBlk(x: number, y: number, z: number): number;
    setBlock(x: number, y: number, z: number, id: number, record?: boolean): boolean;
    surfaceY(x: number, z: number): number;
    isLoadedAt(x: number, z: number): boolean;
  };
  player: {
    x: number;
    y: number;
    z: number;
    velX: number;
    velY: number;
    velZ: number;
    dead: boolean;
    mode: string;
    damage(amount: number, cause: string): number;
  };
  dayFactor: number;
  /** Services provided by Game */
  spawnItem(
    stack: ItemStack,
    x: number,
    y: number,
    z: number,
    vel?: { x: number; y: number; z: number },
  ): void;
  spawnArrow(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    speed: number,
    fromPlayer: boolean,
    damage: number,
  ): void;
  explode(x: number, y: number, z: number, power: number): void;
  playSound(name: string, x: number, y: number, z: number, vol?: number): void;
  particles: {
    burst(kind: string, x: number, y: number, z: number, count: number): void;
  };
  toast(msg: string): void;
}

export type MobKind =
  "pig" | "sheep" | "cow" | "chicken" | "zombie" | "skeleton" | "spider" | "creeper" | "wolf";

interface DropDef {
  id: number;
  min: number;
  max: number;
  chance: number;
}

interface MobKindDef {
  label: string;
  width: number;
  height: number;
  health: number;
  speed: number;
  behavior: "passive" | "neutral" | "hostile";
  damage: number;
  attackRange: number;
  sightRange: number;
  drops: DropDef[];
  idleSound: string;
  hurtSound: string;
  deathSound: string;
  burnInDay?: boolean;
  explodes?: boolean;
  climbs?: boolean;
  ranged?: boolean;
  eyeHeight: number;
}

export const MOB_KINDS: Record<MobKind, MobKindDef> = {
  pig: {
    label: "Pig",
    width: 0.9,
    height: 0.85,
    health: 10,
    speed: 1.7,
    behavior: "passive",
    damage: 0,
    attackRange: 0,
    sightRange: 0,
    drops: [{ id: I.PORKCHOP, min: 1, max: 2, chance: 1 }],
    idleSound: "pig",
    hurtSound: "pig_hurt",
    deathSound: "pig",
    eyeHeight: 0.65,
  },
  sheep: {
    label: "Sheep",
    width: 0.9,
    height: 1.15,
    health: 8,
    speed: 1.5,
    behavior: "passive",
    damage: 0,
    attackRange: 0,
    sightRange: 0,
    drops: [
      { id: B.WOOL, min: 1, max: 2, chance: 1 },
      { id: I.MUTTON, min: 1, max: 1, chance: 0.6 },
    ],
    idleSound: "sheep",
    hurtSound: "sheep_hurt",
    deathSound: "sheep",
    eyeHeight: 0.85,
  },
  cow: {
    label: "Cow",
    width: 0.9,
    height: 1.3,
    health: 10,
    speed: 1.35,
    behavior: "passive",
    damage: 0,
    attackRange: 0,
    sightRange: 0,
    drops: [
      { id: I.BEEF, min: 1, max: 2, chance: 1 },
      { id: I.LEATHER, min: 0, max: 2, chance: 0.8 },
    ],
    idleSound: "cow",
    hurtSound: "cow_hurt",
    deathSound: "cow",
    eyeHeight: 1.0,
  },
  chicken: {
    label: "Chicken",
    width: 0.5,
    height: 0.72,
    health: 4,
    speed: 1.6,
    behavior: "passive",
    damage: 0,
    attackRange: 0,
    sightRange: 0,
    drops: [
      { id: I.CHICKEN_RAW, min: 1, max: 1, chance: 1 },
      { id: I.FEATHER, min: 0, max: 2, chance: 0.9 },
    ],
    idleSound: "chicken",
    hurtSound: "chicken_hurt",
    deathSound: "chicken",
    eyeHeight: 0.55,
  },
  zombie: {
    label: "Zombie",
    width: 0.6,
    height: 1.9,
    health: 20,
    speed: 2.7,
    behavior: "hostile",
    damage: 3,
    attackRange: 1.7,
    sightRange: 24,
    drops: [{ id: I.ROTTEN_FLESH, min: 0, max: 2, chance: 0.8 }],
    idleSound: "zombie",
    hurtSound: "zombie_hurt",
    deathSound: "zombie_death",
    burnInDay: true,
    eyeHeight: 1.65,
  },
  skeleton: {
    label: "Skeleton",
    width: 0.6,
    height: 1.9,
    health: 20,
    speed: 2.5,
    behavior: "hostile",
    damage: 3,
    attackRange: 12,
    sightRange: 22,
    drops: [
      { id: I.BONE, min: 0, max: 2, chance: 0.9 },
      { id: I.ARROW, min: 0, max: 2, chance: 0.6 },
    ],
    idleSound: "skeleton",
    hurtSound: "skeleton_hurt",
    deathSound: "skeleton_death",
    burnInDay: true,
    ranged: true,
    eyeHeight: 1.65,
  },
  spider: {
    label: "Spider",
    width: 1.25,
    height: 0.85,
    health: 16,
    speed: 3.6,
    behavior: "neutral",
    damage: 2.5,
    attackRange: 1.8,
    sightRange: 20,
    drops: [{ id: I.STRING, min: 0, max: 2, chance: 0.9 }],
    idleSound: "spider",
    hurtSound: "spider_hurt",
    deathSound: "spider_death",
    climbs: true,
    eyeHeight: 0.6,
  },
  creeper: {
    label: "Creeper",
    width: 0.6,
    height: 1.65,
    health: 20,
    speed: 2.9,
    behavior: "hostile",
    damage: 0,
    attackRange: 0,
    sightRange: 20,
    drops: [{ id: I.GUNPOWDER, min: 0, max: 2, chance: 0.85 }],
    idleSound: "creeper_hiss",
    hurtSound: "creeper_hurt",
    deathSound: "creeper_death",
    explodes: true,
    eyeHeight: 1.4,
  },
  wolf: {
    label: "Wolf",
    width: 0.75,
    height: 0.9,
    health: 20,
    speed: 3.4,
    behavior: "neutral",
    damage: 3,
    attackRange: 1.5,
    sightRange: 20,
    drops: [],
    idleSound: "wolf",
    hurtSound: "wolf_hurt",
    deathSound: "wolf_death",
    eyeHeight: 0.7,
  },
};

let nextEntityId = 1;

export abstract class Entity {
  id = nextEntityId++;
  x: number;
  y: number;
  z: number;
  velX = 0;
  velY = 0;
  velZ = 0;
  yaw: number;
  width: number;
  height: number;
  onGround = false;
  inWater = false;
  age = 0;
  dead = false;
  removeMe = false;
  /** Visual root */
  mesh: THREE.Group | null = null;
  /** Light multiplier 0..1 applied to materials each frame */
  lightLevel = 1;

  constructor(x: number, y: number, z: number, width: number, height: number, yaw = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.width = width;
    this.height = height;
    this.yaw = yaw;
  }

  aabb(): AABB {
    return boxFor(this.x, this.y, this.z, this.width, this.height);
  }

  update(dt: number, ctx: EntityCtx): void {
    void dt;
    void ctx;
  }

  syncMesh(): void {
    if (this.mesh) {
      this.mesh.position.set(this.x, this.y, this.z);
      this.mesh.rotation.y = this.yaw;
    }
  }
}

// ---------------------------------------------------------------- Mob ----

export class Mob extends Entity {
  kind: MobKind;
  def: MobKindDef;
  health: number;
  maxHealth: number;
  state: "idle" | "wander" | "flee" | "chase" | "fuse" = "idle";
  stateTimer = 0;
  wanderYaw = 0;
  walkPhase = 0;
  attackCooldown = 0;
  provoked = false;
  fleeTimer = 0;
  fuseTimer = 0;
  soundTimer = 2 + Math.random() * 6;
  burnTimer = 0;
  hurtFlash = 0;
  grazingTimer = 0;
  burning = false;
  anim: {
    legs: THREE.Object3D[];
    arms: THREE.Object3D[];
    head: THREE.Object3D | null;
    wings: THREE.Object3D[];
    tail: THREE.Object3D | null;
  } = { legs: [], arms: [], head: null, wings: [], tail: null };
  materials: THREE.MeshBasicMaterial[] = [];

  constructor(kind: MobKind, x: number, y: number, z: number, yaw = Math.random() * Math.PI * 2) {
    const def = MOB_KINDS[kind];
    super(x, y, z, def.width, def.height, yaw);
    this.kind = kind;
    this.def = def;
    this.health = def.health;
    this.maxHealth = def.health;
    this.wanderYaw = yaw;
  }

  hurt(amount: number, ctx: EntityCtx, fromPlayer = true): void {
    if (this.dead) return;
    this.health -= amount;
    this.hurtFlash = 0.3;
    const dx = this.x - ctx.player.x;
    const dz = this.z - ctx.player.z;
    const d = Math.hypot(dx, dz) || 1;
    this.velX += (dx / d) * 6.5;
    this.velZ += (dz / d) * 6.5;
    this.velY = Math.max(this.velY, 4.5);
    ctx.playSound(this.def.hurtSound, this.x, this.y, this.z, 1);
    if (fromPlayer) {
      if (this.def.behavior !== "passive") this.provoked = true;
      else {
        this.state = "flee";
        this.fleeTimer = 4 + Math.random() * 3;
      }
    }
    if (this.health <= 0) this.die(ctx);
  }

  die(ctx: EntityCtx): void {
    if (this.dead) return;
    this.dead = true;
    this.state = "idle";
    ctx.playSound(this.def.deathSound, this.x, this.y, this.z, 1);
    const rng = mulberry32(Math.floor(this.id * 7919 + Math.random() * 1000));
    const cooked = this.burning;
    for (const d of this.def.drops) {
      if (rng() < d.chance) {
        let id = d.id;
        if (cooked) {
          if (id === I.PORKCHOP) id = I.PORKCHOP_COOKED;
          else if (id === I.BEEF) id = I.BEEF_COOKED;
          else if (id === I.CHICKEN_RAW) id = I.CHICKEN_COOKED;
          else if (id === I.MUTTON) id = I.MUTTON_COOKED;
        }
        const count = d.min + Math.floor(rng() * (d.max - d.min + 1));
        if (count > 0) ctx.spawnItem(makeStack(id, count), this.x, this.y + 0.4, this.z);
      }
    }
    ctx.particles.burst("smoke", this.x, this.y + this.height / 2, this.z, 10);
  }

  override update(dt: number, ctx: EntityCtx): void {
    this.age += dt;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    const feetId = ctx.world.getBlock(
      Math.floor(this.x),
      Math.floor(this.y + 0.1),
      Math.floor(this.z),
    );
    this.inWater = feetId === B.WATER || feetId === B.LAVA;
    if (feetId === B.LAVA && !this.dead) {
      this.burnTimer += dt;
      if (this.burnTimer > 0.5) {
        this.burnTimer = 0;
        this.hurt(2, ctx, false);
      }
    }

    const pdx = ctx.player.x - this.x;
    const pdy = ctx.player.y - this.y;
    const pdz = ctx.player.z - this.z;
    const pdist = dist(this.x, this.y, this.z, ctx.player.x, ctx.player.y, ctx.player.z);

    // Despawn
    if (pdist > DESPAWN_DIST || this.y < -20 || !ctx.world.isLoadedAt(this.x, this.z)) {
      this.removeMe = true;
      return;
    }
    if (ctx.player.dead || ctx.player.mode === "creative") {
      this.provoked = false;
    }

    // Burn in daylight
    this.burning = false;
    if (this.def.burnInDay && ctx.dayFactor > 0.72 && !this.inWater && !this.dead) {
      const headSky = ctx.world.getSky(
        Math.floor(this.x),
        Math.floor(this.y + this.height),
        Math.floor(this.z),
      );
      if (headSky >= 14) {
        this.burning = true;
        this.burnTimer += dt;
        if (this.burnTimer > 0.7) {
          this.burnTimer = 0;
          this.hurt(1, ctx, false);
        }
        if (Math.random() < dt * 12) {
          ctx.particles.burst("flame", this.x, this.y + this.height * 0.6, this.z, 1);
        }
      }
    }

    // --- AI ---
    if (!this.dead) this.updateAI(dt, ctx, pdist, pdx, pdy, pdz);

    // --- Physics ---
    if (this.inWater) {
      this.velY -= GRAVITY * 0.2 * dt;
      this.velY = clamp(this.velY, -2, 2.4);
      if (Math.random() < dt * 2) this.velY += 1.5;
    } else {
      this.velY -= GRAVITY * dt;
      this.velY = Math.max(this.velY, -50);
    }
    const fric = this.onGround ? 8 : 1.2;
    this.velX -= this.velX * Math.min(1, fric * dt);
    this.velZ -= this.velZ * Math.min(1, fric * dt);
    this.velX = clamp(this.velX, -12, 12);
    this.velZ = clamp(this.velZ, -12, 12);

    const box = boxFor(this.x, this.y, this.z, this.width, this.height);
    const res = moveBox(
      ctx.world,
      box,
      this.velX * dt,
      this.velY * dt,
      this.velZ * dt,
      this.onGround,
    );
    this.x = (box.minX + box.maxX) / 2;
    this.y = box.minY;
    this.z = (box.minZ + box.maxZ) / 2;
    this.onGround = res.onGround;
    if (res.hitY) this.velY = 0;

    // Auto-jump / climb
    if (
      (res.hitX || res.hitZ) &&
      this.onGround &&
      (this.state === "chase" || this.state === "wander" || this.state === "flee")
    ) {
      const fx = this.x - Math.sin(this.yaw) * 0.8;
      const fz = this.z - Math.cos(this.yaw) * 0.8;
      const ahead = ctx.world.getBlock(Math.floor(fx), Math.floor(this.y), Math.floor(fz));
      const above = ctx.world.getBlock(Math.floor(fx), Math.floor(this.y + 1), Math.floor(fz));
      if (blockDef(ahead)?.solid && !blockDef(above)?.solid) {
        this.velY = 8.2;
      } else if (this.def.climbs && this.state === "chase") {
        this.velY = 2.8;
      } else {
        this.wanderYaw += Math.PI / 2 + Math.random();
        this.stateTimer = 0.5;
      }
    }

    // --- Animation ---
    const horizSpeed = Math.hypot(this.velX, this.velZ);
    this.walkPhase += dt * horizSpeed * 3.2;
    if (this.mesh) {
      const swing = Math.sin(this.walkPhase) * Math.min(1, horizSpeed / 2) * 0.75;
      for (let i = 0; i < this.anim.legs.length; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const pair = this.anim.legs.length > 2 && i >= 2 ? -1 : 1;
        this.anim.legs[i]!.rotation.x = swing * side * pair;
      }
      for (let i = 0; i < this.anim.arms.length; i++) {
        const base = this.kind === "zombie" ? -1.4 : 0;
        this.anim.arms[i]!.rotation.x =
          base + swing * (i % 2 === 0 ? -1 : 1) * (this.kind === "zombie" ? 0.12 : 0.6);
      }
      if (this.kind === "chicken") {
        const flap = this.velY < -1 && !this.onGround ? Math.sin(this.age * 30) * 0.9 : 0;
        for (const wing of this.anim.wings) wing.rotation.z = flap;
      }
      if (this.anim.tail) {
        this.anim.tail.rotation.y = Math.sin(this.age * 3) * 0.35;
      }
      if (this.anim.head) {
        if (pdist < 6 && !ctx.player.dead) {
          const angle = Math.atan2(-pdx, -pdz) - this.yaw;
          this.anim.head.rotation.y = clamp(angleDelta(angle, 0), -1.1, 1.1);
        } else {
          this.anim.head.rotation.y *= 0.9;
        }
      }

      for (const m of this.materials) {
        const base = m.userData["base"] as THREE.Color;
        if (this.hurtFlash > 0) {
          m.color.setRGB(1, base.g * 0.3, base.b * 0.3);
        } else if (this.def.explodes && this.state === "fuse" && Math.sin(this.age * 24) > 0) {
          m.color.setRGB(1, 1, 1);
        } else {
          const l = 0.18 + this.lightLevel * 0.92;
          m.color.setRGB(Math.min(1, base.r * l), Math.min(1, base.g * l), Math.min(1, base.b * l));
        }
      }
      // Creeper swell while fusing
      if (this.def.explodes) {
        const scale = this.state === "fuse" ? 1 + this.fuseTimer * 0.18 : 1;
        this.mesh.scale.set(scale, scale, scale);
      }

      if (this.dead) {
        this.mesh.rotation.z = Math.min(Math.PI / 2, this.mesh.rotation.z + dt * 5);
      }
      this.syncMesh();
    }
  }

  private updateAI(
    dt: number,
    ctx: EntityCtx,
    pdist: number,
    pdx: number,
    pdy: number,
    pdz: number,
  ): void {
    this.stateTimer -= dt;
    const def = this.def;
    const canSeePlayer =
      !ctx.player.dead && ctx.player.mode !== "creative" && pdist < def.sightRange;

    // Creeper fuse handling
    if (def.explodes) {
      if (this.state === "fuse") {
        this.fuseTimer += dt;
        if (pdist > 7) {
          this.state = "chase";
          this.fuseTimer = 0;
        } else if (this.fuseTimer > 1.5) {
          ctx.explode(this.x, this.y + 0.8, this.z, 3.2);
          this.removeMe = true;
          return;
        }
        return;
      }
      if (canSeePlayer && pdist < 3.2) {
        this.state = "fuse";
        this.fuseTimer = 0;
        ctx.playSound("creeper_fuse", this.x, this.y, this.z, 1);
        return;
      }
      if (canSeePlayer) {
        // approach the player until within fuse range
        this.state = "chase";
        this.moveToward(dt, Math.atan2(-pdx, -pdz), def.speed * 1.2);
        this.yaw = Math.atan2(-pdx, -pdz);
        return;
      }
    }

    // Skeleton ranged behavior
    if (def.ranged && canSeePlayer) {
      const los = raycastVoxel(
        ctx.world,
        this.x,
        this.y + def.eyeHeight,
        this.z,
        pdx,
        pdy + 1.2,
        pdz,
        def.sightRange,
        (id) => !!blockDef(id)?.opaque,
      );
      const blocked = los !== null && los.dist < pdist - 1.5;
      if (!blocked) {
        if (pdist > 9) this.moveToward(dt, Math.atan2(-pdx, -pdz), def.speed * 1.2);
        else if (pdist < 5.5) this.moveToward(dt, Math.atan2(pdx, pdz), def.speed * 0.9);
        else this.strafe(dt, ctx);
        this.yaw = Math.atan2(-pdx, -pdz);
        if (this.attackCooldown <= 0 && pdist < def.attackRange) {
          this.attackCooldown = 2.1;
          const acc = 0.08;
          ctx.spawnArrow(
            this.x,
            this.y + def.eyeHeight,
            this.z,
            pdx / pdist + (Math.random() - 0.5) * acc,
            (pdy + 1.2) / pdist + pdist * 0.02 + (Math.random() - 0.5) * acc,
            pdz / pdist + (Math.random() - 0.5) * acc,
            22,
            false,
            3.5,
          );
          ctx.playSound("bow_shoot", this.x, this.y, this.z, 0.8);
        }
        return;
      }
    }

    // Hostile / provoked melee
    const wantsPlayer =
      (def.behavior === "hostile" || (def.behavior === "neutral" && this.provoked)) && canSeePlayer;
    if (wantsPlayer && !def.explodes && !def.ranged) {
      this.state = "chase";
      this.moveToward(dt, Math.atan2(-pdx, -pdz), def.speed * 1.35);
      this.yaw = Math.atan2(-pdx, -pdz);
      if (pdist < def.attackRange + 0.3 && this.attackCooldown <= 0 && Math.abs(pdy) < 2.2) {
        this.attackCooldown = 1.0;
        const dmg = def.damage * (Math.random() < 0.5 ? 1 : 0.75);
        ctx.player.damage(dmg, "mob");
        const d = Math.hypot(pdx, pdz) || 1;
        ctx.player.velX += (pdx / d) * 7;
        ctx.player.velZ += (pdz / d) * 7;
        ctx.player.velY = Math.max(ctx.player.velY, 3.5);
        ctx.playSound("player_hurt", ctx.player.x, ctx.player.y, ctx.player.z, 1);
        ctx.particles.burst("hit", ctx.player.x, ctx.player.y + 1.2, ctx.player.z, 3);
      }
      return;
    }
    if (def.behavior === "hostile" && !wantsPlayer && this.state === "chase") {
      this.state = "wander";
      this.stateTimer = 0;
    }

    // Flee
    if (this.state === "flee") {
      this.fleeTimer -= dt;
      if (this.fleeTimer <= 0) {
        this.state = "idle";
        this.stateTimer = 0;
      } else {
        this.moveToward(dt, Math.atan2(pdx, pdz), def.speed * 1.9);
        this.yaw = Math.atan2(pdx, pdz);
        return;
      }
    }

    // Wander/idle
    if (this.state === "idle" || this.stateTimer <= 0) {
      this.state = Math.random() < 0.55 ? "wander" : "idle";
      this.stateTimer = 1.5 + Math.random() * 4;
      this.wanderYaw = Math.random() * Math.PI * 2;
      if ((this.kind === "sheep" || this.kind === "cow") && Math.random() < 0.4) {
        this.grazingTimer = 1.5 + Math.random() * 2;
      }
    }
    if (this.grazingTimer > 0) {
      this.grazingTimer -= dt;
      if (this.anim.head) this.anim.head.rotation.x = 0.7;
      const bx = Math.floor(this.x);
      const by = Math.floor(this.y - 0.1);
      const bz = Math.floor(this.z);
      const below = ctx.world.getBlock(bx, by, bz);
      if (below === B.GRASS && Math.random() < dt * 0.5) {
        ctx.world.setBlock(bx, by, bz, B.DIRT);
        this.grazingTimer = 0;
      }
      return;
    } else if (this.anim.head && this.anim.head.rotation.x !== 0) {
      this.anim.head.rotation.x = 0;
    }

    if (this.state === "wander") {
      const aheadX = this.x - Math.sin(this.wanderYaw) * 0.9;
      const aheadZ = this.z - Math.cos(this.wanderYaw) * 0.9;
      const groundAhead = ctx.world.surfaceY(Math.floor(aheadX), Math.floor(aheadZ));
      if (this.y - groundAhead > 4 && this.onGround) {
        this.wanderYaw += Math.PI + (Math.random() - 0.5);
        this.stateTimer = Math.max(this.stateTimer, 0.8);
      }
      this.moveToward(dt, this.wanderYaw, def.speed * 0.55);
      this.yaw = this.wanderYaw;
    }

    // Ambient sounds
    this.soundTimer -= dt;
    if (this.soundTimer <= 0) {
      this.soundTimer = 4 + Math.random() * 10;
      if (pdist < 18) ctx.playSound(def.idleSound, this.x, this.y, this.z, 0.7);
    }
  }

  private moveToward(dt: number, angle: number, speed: number): void {
    const accel = this.onGround ? 12 : 2.5;
    const wishX = -Math.sin(angle) * speed;
    const wishZ = -Math.cos(angle) * speed;
    this.velX += (wishX - this.velX) * Math.min(1, accel * dt);
    this.velZ += (wishZ - this.velZ) * Math.min(1, accel * dt);
  }

  private strafe(dt: number, ctx: EntityCtx): void {
    if (this.stateTimer <= 0) {
      this.wanderYaw = Math.random() < 0.5 ? 1.2 : -1.2;
      this.stateTimer = 1 + Math.random() * 1.5;
    }
    const toPlayer = Math.atan2(-(ctx.player.x - this.x), -(ctx.player.z - this.z));
    this.moveToward(dt, toPlayer + this.wanderYaw, this.def.speed);
    this.yaw = toPlayer;
  }
}

// ------------------------------------------------------------ ItemDrop ----

export class ItemDrop extends Entity {
  stack: ItemStack;
  pickupDelay = 0.5;

  constructor(
    stack: ItemStack,
    x: number,
    y: number,
    z: number,
    vel?: { x: number; y: number; z: number },
  ) {
    super(x, y, z, 0.25, 0.25);
    this.stack = stack;
    if (vel) {
      this.velX = vel.x;
      this.velY = vel.y;
      this.velZ = vel.z;
    } else {
      this.velX = (Math.random() - 0.5) * 2.4;
      this.velY = 3.2 + Math.random() * 1.6;
      this.velZ = (Math.random() - 0.5) * 2.4;
    }
  }

  materials: THREE.MeshBasicMaterial[] = [];

  override update(dt: number, ctx: EntityCtx): void {
    this.age += dt;
    this.pickupDelay -= dt;
    if (this.age > 300) {
      this.removeMe = true;
      return;
    }
    const feetId = ctx.world.getBlock(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
    this.inWater = feetId === B.WATER;
    if (this.inWater) {
      this.velY += 14 * dt;
      this.velY = clamp(this.velY, -1, 1.6);
      this.velX *= 0.94;
      this.velZ *= 0.94;
    } else {
      this.velY -= GRAVITY * 0.85 * dt;
    }
    const box = boxFor(this.x, this.y, this.z, this.width, this.height);
    const res = moveBox(
      ctx.world,
      box,
      this.velX * dt,
      this.velY * dt,
      this.velZ * dt,
      this.onGround,
    );
    this.x = (box.minX + box.maxX) / 2;
    this.y = box.minY;
    this.z = (box.minZ + box.maxZ) / 2;
    if (res.hitY) {
      if (this.velY < 0) this.onGround = true;
      this.velY = 0;
      this.velX *= 0.82;
      this.velZ *= 0.82;
    } else if (this.velY !== 0) {
      this.onGround = false;
    }
    if (res.hitX) this.velX = 0;
    if (res.hitZ) this.velZ = 0;

    if (this.mesh) {
      this.mesh.position.set(this.x, this.y + 0.18 + Math.sin(this.age * 2.4) * 0.06, this.z);
      this.mesh.rotation.y = this.age * 1.4;
      const l = 0.25 + this.lightLevel;
      for (const m of this.materials) {
        const base = m.userData["base"] as THREE.Color;
        m.color.setRGB(Math.min(1, base.r * l), Math.min(1, base.g * l), Math.min(1, base.b * l));
      }
    }
  }
}

// -------------------------------------------------------------- Arrow ----

export class Arrow extends Entity {
  fromPlayer: boolean;
  damage: number;
  stuck = false;
  stuckTimer = 0;

  constructor(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    speed: number,
    fromPlayer: boolean,
    damage: number,
  ) {
    super(x, y, z, 0.15, 0.15);
    const len = Math.hypot(dx, dy, dz) || 1;
    this.velX = (dx / len) * speed;
    this.velY = (dy / len) * speed;
    this.velZ = (dz / len) * speed;
    this.fromPlayer = fromPlayer;
    this.damage = damage;
    this.yaw = Math.atan2(this.velX, this.velZ);
  }

  override update(dt: number, ctx: EntityCtx): void {
    this.age += dt;
    if (this.age > 45) {
      this.removeMe = true;
      return;
    }
    if (this.stuck) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 8 || (this.fromPlayer && this.stuckTimer > 0.6)) {
        if (this.fromPlayer && Math.random() < 0.75) {
          ctx.spawnItem(makeStack(I.ARROW, 1), this.x, this.y + 0.2, this.z);
        }
        this.removeMe = true;
      }
      return;
    }
    this.velY -= 14 * dt;
    const nx = this.x + this.velX * dt;
    const ny = this.y + this.velY * dt;
    const nz = this.z + this.velZ * dt;

    const blockId = ctx.world.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz));
    if (blockDef(blockId)?.solid) {
      this.stuck = true;
      this.stuckTimer = 0;
      ctx.playSound("arrow_hit", this.x, this.y, this.z, 0.5);
      return;
    }
    if (!this.fromPlayer) {
      const pd = dist(nx, ny, nz, ctx.player.x, ctx.player.y + 0.9, ctx.player.z);
      if (pd < 0.9 && ctx.player.mode !== "creative" && !ctx.player.dead) {
        ctx.player.damage(this.damage, "arrow");
        ctx.playSound("player_hurt", ctx.player.x, ctx.player.y, ctx.player.z, 1);
        this.removeMe = true;
        return;
      }
    }
    this.x = nx;
    this.y = ny;
    this.z = nz;
    if (this.mesh) {
      this.mesh.position.set(this.x, this.y, this.z);
      this.mesh.rotation.y = Math.atan2(this.velX, this.velZ);
      this.mesh.rotation.x = -Math.atan2(this.velY, Math.hypot(this.velX, this.velZ));
    }
  }
}

// -------------------------------------------------- Entity manager ----

export class EntityManager {
  entities: Entity[] = [];
  root: THREE.Group = new THREE.Group();

  add(e: Entity, mesh?: THREE.Group): void {
    e.mesh = mesh ?? null;
    if (mesh) this.root.add(mesh);
    this.entities.push(e);
  }

  update(dt: number, ctx: EntityCtx): void {
    for (const e of this.entities) e.update(dt, ctx);
    // remove dead
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i]!;
      if (e.removeMe) {
        if (e.mesh) this.root.remove(e.mesh);
        this.entities.splice(i, 1);
      }
    }
  }

  get mobs(): Mob[] {
    return this.entities.filter((e): e is Mob => e instanceof Mob);
  }

  countByBehavior(): { hostile: number; passive: number } {
    let hostile = 0;
    let passive = 0;
    for (const e of this.entities) {
      if (e instanceof Mob && !e.dead) {
        if (e.def.behavior === "passive") passive++;
        else hostile++;
      }
    }
    return { hostile, passive };
  }

  /** Nearest entity hit by a ray (for melee attacks). */
  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): { entity: Entity; dist: number } | null {
    const len = Math.hypot(dx, dy, dz);
    if (len === 0) return null;
    const ndx = dx / len;
    const ndy = dy / len;
    const ndz = dz / len;
    let best: { entity: Entity; dist: number } | null = null;
    for (const e of this.entities) {
      if (e.dead || e instanceof ItemDrop || e instanceof Arrow) continue;
      // sphere-ish test against expanded AABB
      const r = Math.max(e.width, e.height) * 0.5 + 0.3;
      const cx = e.x;
      const cy = e.y + e.height * 0.5;
      const cz = e.z;
      const px = cx - ox;
      const py = cy - oy;
      const pz = cz - oz;
      const proj = px * ndx + py * ndy + pz * ndz;
      if (proj < 0 || proj > maxDist + r) continue;
      const perp2 = px * px + py * py + pz * pz - proj * proj;
      if (perp2 > r * r) continue;
      if (!best || proj < best.dist) best = { entity: e, dist: proj };
    }
    return best;
  }

  /** Entities overlapping a box (for block placement checks, explosions). */
  overlapping(box: AABB): Entity[] {
    return this.entities.filter((e) => {
      const b = e.aabb();
      return (
        box.minX < b.maxX &&
        box.maxX > b.minX &&
        box.minY < b.maxY &&
        box.maxY > b.minY &&
        box.minZ < b.maxZ &&
        box.maxZ > b.minZ
      );
    });
  }

  clear(): void {
    for (const e of this.entities) {
      if (e.mesh) this.root.remove(e.mesh);
    }
    this.entities = [];
  }
}

// ------------------------------------------------------- Mob models ----

const MAT_CACHE = new Map<string, THREE.MeshBasicMaterial>();
function mat(color: string): THREE.MeshBasicMaterial {
  const cached = MAT_CACHE.get(color);
  if (cached) return cached;
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
  m.userData["base"] = new THREE.Color(color);
  MAT_CACHE.set(color, m);
  return m;
}

function box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, mat(color));
  mesh.position.set(x, y, z);
  return mesh;
}

/** Build a mob mesh. Animatable parts are returned for the Mob instance. */
export function buildMobMesh(kind: MobKind): {
  group: THREE.Group;
  anim: Mob["anim"];
  materials: THREE.MeshBasicMaterial[];
} {
  const group = new THREE.Group();
  const anim: Mob["anim"] = { legs: [], arms: [], head: null, wings: [], tail: null };
  const materials: THREE.MeshBasicMaterial[] = [];
  const collect = (m: THREE.Object3D) => {
    m.traverse((c) => {
      if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) {
        // Clone per-instance so lighting/hurt tints don't leak between mobs
        const clone = c.material.clone();
        clone.userData["base"] = clone.color.clone();
        c.material = clone;
        materials.push(clone);
      }
    });
    group.add(m);
  };

  const addLegs = (
    n: number,
    y: number,
    spread: number,
    w: number,
    h: number,
    color: string,
    zSpread = 0,
  ) => {
    for (let i = 0; i < n; i++) {
      const px = n === 2 ? (i === 0 ? -spread : spread) : i < 2 ? -spread : spread;
      const pz = n <= 2 ? 0 : i % 2 === 0 ? -zSpread : zSpread;
      const leg = new THREE.Group();
      leg.position.set(px, y, pz);
      const l = box(w, h, w, color, 0, -h / 2, 0);
      leg.add(l);
      anim.legs.push(leg);
      collect(leg);
    }
  };

  switch (kind) {
    case "pig": {
      const body = box(0.62, 0.5, 0.95, "#eda3a3", 0, 0.55, 0);
      const head = new THREE.Group();
      head.position.set(0, 0.62, -0.62);
      head.add(box(0.45, 0.45, 0.35, "#f0a8a8"));
      head.add(box(0.16, 0.12, 0.08, "#d97e7e", 0, -0.04, -0.2));
      head.add(box(0.07, 0.07, 0.02, "#1c1c1c", -0.15, 0.1, -0.18));
      head.add(box(0.07, 0.07, 0.02, "#1c1c1c", 0.15, 0.1, -0.18));
      anim.head = head;
      collect(body);
      collect(head);
      addLegs(4, 0.32, 0.22, 0.16, 0.32, "#e29494", 0.3);
      break;
    }
    case "sheep": {
      const body = box(0.7, 0.65, 1.0, "#e8e8e8", 0, 0.85, 0);
      const head = new THREE.Group();
      head.position.set(0, 1.0, -0.62);
      head.add(box(0.34, 0.34, 0.34, "#c9a883"));
      head.add(box(0.4, 0.24, 0.3, "#f2f2f2", 0, 0.1, 0.08));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", -0.11, 0.03, -0.18));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", 0.11, 0.03, -0.18));
      anim.head = head;
      collect(body);
      collect(head);
      addLegs(4, 0.52, 0.22, 0.16, 0.52, "#c9a883", 0.32);
      break;
    }
    case "cow": {
      const body = box(0.72, 0.7, 1.1, "#5e4630", 0, 0.9, 0);
      body.add(box(0.74, 0.3, 0.5, "#e8e4dc", 0, -0.18, 0.15));
      const head = new THREE.Group();
      head.position.set(0, 1.1, -0.7);
      head.add(box(0.4, 0.4, 0.4, "#54402c"));
      head.add(box(0.42, 0.16, 0.24, "#e8e4dc", 0, -0.14, -0.1));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", -0.12, 0.06, -0.21));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", 0.12, 0.06, -0.21));
      anim.head = head;
      collect(body);
      collect(head);
      addLegs(4, 0.55, 0.24, 0.18, 0.55, "#54402c", 0.36);
      break;
    }
    case "chicken": {
      const body = box(0.4, 0.4, 0.5, "#f2f2f2", 0, 0.4, 0);
      const head = new THREE.Group();
      head.position.set(0, 0.72, -0.2);
      head.add(box(0.24, 0.28, 0.24, "#f7f7f7"));
      head.add(box(0.1, 0.08, 0.1, "#e8a616", 0, -0.03, -0.16));
      head.add(box(0.08, 0.1, 0.06, "#c62828", 0, -0.14, -0.12));
      head.add(box(0.05, 0.05, 0.02, "#1c1c1c", -0.08, 0.06, -0.13));
      head.add(box(0.05, 0.05, 0.02, "#1c1c1c", 0.08, 0.06, -0.13));
      anim.head = head;
      const wingL = box(0.06, 0.28, 0.36, "#e6e6e6", -0.23, 0.42, 0);
      const wingR = box(0.06, 0.28, 0.36, "#e6e6e6", 0.23, 0.42, 0);
      // pivot wings at top
      const pivotL = new THREE.Group();
      pivotL.position.set(-0.2, 0.56, 0);
      const wl = box(0.06, 0.28, 0.36, "#e6e6e6", -0.03, -0.14, 0);
      pivotL.add(wl);
      const pivotR = new THREE.Group();
      pivotR.position.set(0.2, 0.56, 0);
      const wr = box(0.06, 0.28, 0.36, "#e6e6e6", 0.03, -0.14, 0);
      pivotR.add(wr);
      anim.wings = [pivotL, pivotR];
      collect(body);
      collect(head);
      collect(pivotL);
      collect(pivotR);
      addLegs(2, 0.22, 0.1, 0.08, 0.22, "#e8a616");
      break;
    }
    case "zombie": {
      const body = box(0.5, 0.72, 0.28, "#3a7a5a", 0, 1.18, 0);
      const head = new THREE.Group();
      head.position.set(0, 1.72, 0);
      head.add(box(0.42, 0.42, 0.42, "#4e8a4e"));
      head.add(box(0.08, 0.09, 0.02, "#131313", -0.1, 0.05, -0.22));
      head.add(box(0.08, 0.09, 0.02, "#131313", 0.1, 0.05, -0.22));
      head.add(box(0.14, 0.04, 0.02, "#2a4a2a", 0, -0.08, -0.22));
      anim.head = head;
      const armL = new THREE.Group();
      armL.position.set(-0.33, 1.5, 0);
      armL.add(box(0.18, 0.62, 0.18, "#3a7a5a", 0, -0.26, 0));
      const armR = new THREE.Group();
      armR.position.set(0.33, 1.5, 0);
      armR.add(box(0.18, 0.62, 0.18, "#3a7a5a", 0, -0.26, 0));
      anim.arms = [armL, armR];
      collect(body);
      collect(head);
      collect(armL);
      collect(armR);
      addLegs(2, 0.82, 0.14, 0.2, 0.82, "#2c5a44");
      break;
    }
    case "skeleton": {
      const body = box(0.4, 0.72, 0.2, "#d9d9d9", 0, 1.18, 0);
      body.add(box(0.42, 0.06, 0.22, "#c9c9c9", 0, 0.1, 0));
      body.add(box(0.42, 0.06, 0.22, "#c9c9c9", 0, -0.06, 0));
      const head = new THREE.Group();
      head.position.set(0, 1.72, 0);
      head.add(box(0.4, 0.4, 0.4, "#e3e3e3"));
      head.add(box(0.08, 0.1, 0.02, "#262626", -0.09, 0.05, -0.21));
      head.add(box(0.08, 0.1, 0.02, "#262626", 0.09, 0.05, -0.21));
      anim.head = head;
      const armL = new THREE.Group();
      armL.position.set(-0.28, 1.5, 0);
      armL.add(box(0.12, 0.6, 0.12, "#d9d9d9", 0, -0.28, 0));
      const armR = new THREE.Group();
      armR.position.set(0.28, 1.5, 0);
      armR.add(box(0.12, 0.6, 0.12, "#d9d9d9", 0, -0.28, 0));
      anim.arms = [armL, armR];
      // bow in hand
      const bow = box(0.05, 0.5, 0.05, "#6b5232", 0, -0.5, -0.18);
      armR.add(bow);
      collect(body);
      collect(head);
      collect(armL);
      collect(armR);
      addLegs(2, 0.82, 0.12, 0.13, 0.82, "#cfcfcf");
      break;
    }
    case "spider": {
      const body = box(0.75, 0.5, 0.75, "#26201d", 0, 0.55, 0.15);
      const head = new THREE.Group();
      head.position.set(0, 0.5, -0.45);
      head.add(box(0.45, 0.4, 0.4, "#2e2622"));
      head.add(box(0.09, 0.09, 0.02, "#c62828", -0.13, 0.06, -0.21));
      head.add(box(0.09, 0.09, 0.02, "#c62828", 0.13, 0.06, -0.21));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", -0.05, -0.02, -0.21));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", 0.05, -0.02, -0.21));
      anim.head = head;
      collect(body);
      collect(head);
      // 8 legs
      for (let i = 0; i < 4; i++) {
        for (const side of [-1, 1]) {
          const leg = new THREE.Group();
          leg.position.set(side * 0.35, 0.6, 0.35 - i * 0.25);
          leg.rotation.y = side * (0.5 + i * 0.18);
          leg.add(box(0.08, 0.08, 0.6, "#1c1714", side * 0.28, 0, 0));
          anim.legs.push(leg);
          collect(leg);
        }
      }
      break;
    }
    case "creeper": {
      const body = box(0.5, 1.0, 0.32, "#52a044", 0, 0.95, 0);
      const head = new THREE.Group();
      head.position.set(0, 1.62, 0);
      head.add(box(0.46, 0.46, 0.46, "#5cae4c"));
      head.add(box(0.1, 0.12, 0.02, "#131313", -0.12, 0.08, -0.24));
      head.add(box(0.1, 0.12, 0.02, "#131313", 0.12, 0.08, -0.24));
      head.add(box(0.1, 0.16, 0.02, "#131313", 0, -0.1, -0.24));
      head.add(box(0.06, 0.1, 0.02, "#131313", -0.08, -0.16, -0.24));
      head.add(box(0.06, 0.1, 0.02, "#131313", 0.08, -0.16, -0.24));
      anim.head = head;
      collect(body);
      collect(head);
      addLegs(4, 0.45, 0.15, 0.18, 0.45, "#4a943e", 0.15);
      break;
    }
    case "wolf": {
      const body = box(0.5, 0.45, 0.9, "#b8b8b8", 0, 0.6, 0.05);
      const head = new THREE.Group();
      head.position.set(0, 0.72, -0.55);
      head.add(box(0.35, 0.32, 0.4, "#c4c4c4"));
      head.add(box(0.14, 0.1, 0.14, "#8a8a8a", 0, -0.08, -0.24));
      head.add(box(0.06, 0.1, 0.06, "#8a8a8a", -0.12, 0.2, 0));
      head.add(box(0.06, 0.1, 0.06, "#8a8a8a", 0.12, 0.2, 0));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", -0.1, 0.05, -0.21));
      head.add(box(0.06, 0.06, 0.02, "#1c1c1c", 0.1, 0.05, -0.21));
      anim.head = head;
      const tail = new THREE.Group();
      tail.position.set(0, 0.72, 0.5);
      tail.add(box(0.1, 0.1, 0.4, "#a8a8a8", 0, 0.1, 0.15));
      anim.tail = tail;
      collect(body);
      collect(head);
      collect(tail);
      addLegs(4, 0.38, 0.18, 0.13, 0.38, "#a8a8a8", 0.28);
      break;
    }
  }
  for (const m of materials) {
    if (!m.userData["base"]) m.userData["base"] = m.color.clone();
  }
  return { group, anim, materials };
}

/** Build a small floating drop mesh (icon sprite). */
export function buildDropMesh(stack: ItemStack): {
  group: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
} {
  const group = new THREE.Group();
  const tex = itemSpriteTexture(stack.id);
  const m = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
  });
  m.userData["base"] = new THREE.Color(1, 1, 1);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), m);
  group.add(plane);
  return { group, materials: [m] };
}

/** Build an arrow mesh. */
export function buildArrowMesh(): { group: THREE.Group } {
  const group = new THREE.Group();
  const shaft = box(0.03, 0.03, 0.5, "#8a6d44");
  const tip = box(0.05, 0.05, 0.08, "#d9d9d9", 0, 0, -0.28);
  const fletch = box(0.08, 0.02, 0.1, "#f2f2f2", 0, 0, 0.24);
  group.add(shaft, tip, fletch);
  return { group };
}

export { ITEMS };
