// Particle system: block debris, smoke, flames, hits. One shared Points pool.

import * as THREE from "three";
import { faceTile, tileTexture } from "./textures";

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  gravity: number;
}

const MAX_PARTICLES = 900;

export class ParticleSystem {
  scene: THREE.Scene;
  points: THREE.Points;
  particles: Particle[] = [];
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  enabled = true;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES), 1);
    geo.setAttribute("position", this.posAttr);
    geo.setAttribute("color", this.colAttr);
    geo.setAttribute("psize", this.sizeAttr);
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float psize;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * 180.0 / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 1.0);
        }
      `,
      vertexColors: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(
    x: number,
    y: number,
    z: number,
    opts: {
      vx?: number;
      vy?: number;
      vz?: number;
      maxLife?: number;
      size?: number;
      color: number;
      gravity?: number;
    },
  ): void {
    if (!this.enabled) return;
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      x,
      y,
      z,
      vx: opts.vx ?? 0,
      vy: opts.vy ?? 0,
      vz: opts.vz ?? 0,
      life: 0,
      maxLife: opts.maxLife ?? 1,
      size: opts.size ?? 0.08,
      color: new THREE.Color(opts.color),
      gravity: opts.gravity ?? 14,
    });
  }

  burst(kind: string, x: number, y: number, z: number, count: number): void {
    switch (kind) {
      case "block": {
        // colored by block: handled by spawnBlockBurst
        for (let i = 0; i < count; i++) {
          this.spawn(x + Math.random(), y + Math.random(), z + Math.random(), {
            vx: (Math.random() - 0.5) * 4,
            vy: Math.random() * 5 + 1,
            vz: (Math.random() - 0.5) * 4,
            maxLife: 0.7 + Math.random() * 0.5,
            size: 0.06 + Math.random() * 0.05,
            color: 0x8a8a8a,
          });
        }
        break;
      }
      case "smoke":
        for (let i = 0; i < count; i++) {
          this.spawn(
            x + (Math.random() - 0.5) * 0.5,
            y + (Math.random() - 0.5) * 0.5,
            z + (Math.random() - 0.5) * 0.5,
            {
              vx: (Math.random() - 0.5) * 1.4,
              vy: Math.random() * 1.6 + 0.4,
              vz: (Math.random() - 0.5) * 1.4,
              maxLife: 0.9 + Math.random() * 0.7,
              size: 0.1 + Math.random() * 0.12,
              gravity: -1.5,
              color: 0x555555,
            },
          );
        }
        break;
      case "flame":
        for (let i = 0; i < count; i++) {
          this.spawn(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3, {
            vx: (Math.random() - 0.5) * 0.6,
            vy: Math.random() * 1.4 + 0.6,
            vz: (Math.random() - 0.5) * 0.6,
            maxLife: 0.35 + Math.random() * 0.3,
            size: 0.07,
            gravity: -2,
            color: Math.random() < 0.5 ? 0xff9e2c : 0xffd75e,
          });
        }
        break;
      case "hit":
        for (let i = 0; i < count; i++) {
          this.spawn(
            x + (Math.random() - 0.5) * 0.4,
            y + (Math.random() - 0.5) * 0.4,
            z + (Math.random() - 0.5) * 0.4,
            {
              vx: (Math.random() - 0.5) * 3,
              vy: Math.random() * 3,
              vz: (Math.random() - 0.5) * 3,
              maxLife: 0.4,
              size: 0.06,
              color: 0xd43a2f,
            },
          );
        }
        break;
      case "explosion":
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const b = Math.random() * Math.PI - Math.PI / 2;
          const s = Math.random() * 9 + 3;
          this.spawn(x, y, z, {
            vx: Math.cos(a) * Math.cos(b) * s,
            vy: Math.sin(b) * s + 2,
            vz: Math.sin(a) * Math.cos(b) * s,
            maxLife: 1 + Math.random() * 0.8,
            size: 0.18 + Math.random() * 0.22,
            gravity: 2,
            color: Math.random() < 0.5 ? 0x777777 : 0xffa040,
          });
        }
        break;
      case "explosion_fire":
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          this.spawn(
            x + (Math.random() - 0.5),
            y + (Math.random() - 0.5),
            z + (Math.random() - 0.5),
            {
              vx: (Math.random() - 0.5) * 3,
              vy: Math.random() * 3,
              vz: (Math.random() - 0.5) * 3,
              maxLife: 0.5,
              size: 0.15,
              gravity: -1,
              color: Math.random() < 0.5 ? 0xffd75e : 0xff5722,
            },
          );
        }
        break;
      case "bubble":
        for (let i = 0; i < count; i++) {
          this.spawn(
            x + (Math.random() - 0.5) * 0.4,
            y + (Math.random() - 0.5) * 0.4,
            z + (Math.random() - 0.5) * 0.4,
            {
              vx: 0,
              vy: Math.random() * 1.2 + 0.4,
              vz: 0,
              maxLife: 0.8,
              size: 0.05,
              gravity: -3,
              color: 0xaad4ff,
            },
          );
        }
        break;
      case "rain_splash":
        for (let i = 0; i < count; i++) {
          this.spawn(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3, {
            vx: (Math.random() - 0.5) * 0.8,
            vy: Math.random() * 1.5,
            vz: (Math.random() - 0.5) * 0.8,
            maxLife: 0.3,
            size: 0.04,
            gravity: 8,
            color: 0x9ecdf5,
          });
        }
        break;
      case "crit":
        for (let i = 0; i < count; i++) {
          this.spawn(
            x + (Math.random() - 0.5) * 0.4,
            y + (Math.random() - 0.5) * 0.4,
            z + (Math.random() - 0.5) * 0.4,
            {
              vx: (Math.random() - 0.5) * 2,
              vy: Math.random() * 2 + 1,
              vz: (Math.random() - 0.5) * 2,
              maxLife: 0.5,
              size: 0.05,
              gravity: 6,
              color: 0xfff3b0,
            },
          );
        }
        break;
    }
  }

  /** Block-colored debris burst. */
  spawnBlockBurst(x: number, y: number, z: number, blockId: number, count = 12): void {
    const tile = faceTile(blockId, 2);
    const tex = tileTexture(tile);
    const canvas = tex.image as HTMLCanvasElement;
    let r = 0.6;
    let g = 0.6;
    let b = 0.6;
    try {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const data = ctx.getImageData(6, 6, 1, 1).data;
        r = data[0]! / 255;
        g = data[1]! / 255;
        b = data[2]! / 255;
      }
    } catch {
      // keep defaults
    }
    for (let i = 0; i < count; i++) {
      this.spawn(x + Math.random(), y + Math.random(), z + Math.random(), {
        vx: (Math.random() - 0.5) * 4.5,
        vy: Math.random() * 5 + 1.5,
        vz: (Math.random() - 0.5) * 4.5,
        maxLife: 0.6 + Math.random() * 0.5,
        size: 0.06 + Math.random() * 0.05,
        color: new THREE.Color(r, g, b).multiplyScalar(0.8 + Math.random() * 0.4).getHex(),
      });
    }
  }

  update(dt: number): void {
    const list = this.particles;
    let writeIdx = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - 1.5 * dt;
      p.vz *= 1 - 1.5 * dt;
      list[writeIdx] = p;
      writeIdx++;
    }
    list.length = writeIdx;
    // write buffers
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      col[i * 3] = p.color.r;
      col[i * 3 + 1] = p.color.g;
      col[i * 3 + 2] = p.color.b;
      const fade = Math.max(0.1, 1 - p.life / p.maxLife);
      size[i] = p.size * fade;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.points.geometry.setDrawRange(0, list.length);
  }

  clear(): void {
    this.particles.length = 0;
  }
}
