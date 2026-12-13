// Sky: gradient dome, sun & moon, stars, clouds, rain & snow particles,
// lightning flashes. All rendered with small custom shaders.

import * as THREE from "three";

export interface SkyUniforms {
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uFlash: { value: number };
  uRain: { value: number };
}

export class Sky {
  scene: THREE.Scene;
  dome: THREE.Mesh;
  sun: THREE.Mesh;
  moon: THREE.Mesh;
  stars: THREE.Points;
  clouds: THREE.Group;
  rainPoints: THREE.Points;
  snowPoints: THREE.Points;
  uniforms: SkyUniforms;
  private sunPivot = new THREE.Group();
  private cloudBoxes: THREE.Mesh[] = [];
  private rainGeo: THREE.BufferGeometry;
  private snowGeo: THREE.BufferGeometry;
  private rainVel: Float32Array;
  private snowVel: Float32Array;
  readonly RAIN_COUNT = 700;
  readonly SNOW_COUNT = 400;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.uniforms = {
      uZenith: { value: new THREE.Color(0x4a8fe0) },
      uHorizon: { value: new THREE.Color(0xbcd8f0) },
      uFlash: { value: 0 },
      uRain: { value: 0 },
    };

    // Sky dome (large sphere, BackSide)
    const domeMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: this.uniforms.uZenith,
        uHorizon: this.uniforms.uHorizon,
        uFlash: this.uniforms.uFlash,
      },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform float uFlash;
        varying vec3 vDir;
        void main() {
          float t = clamp(vDir.y * 1.6 + 0.12, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(t, 0.7));
          col += vec3(0.6) * uFlash;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 16), domeMat);
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    // Sun
    const sunCanvas = document.createElement("canvas");
    sunCanvas.width = 32;
    sunCanvas.height = 32;
    const sctx = sunCanvas.getContext("2d")!;
    const grad = sctx.createRadialGradient(16, 16, 2, 16, 16, 15);
    grad.addColorStop(0, "rgba(255,252,230,1)");
    grad.addColorStop(0.55, "rgba(255,236,160,1)");
    grad.addColorStop(1, "rgba(255,220,120,0)");
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 32, 32);
    const sunTex = new THREE.CanvasTexture(sunCanvas);
    this.sun = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshBasicMaterial({
        map: sunTex,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sun.position.set(0, 0, -700);
    this.sunPivot.add(this.sun);

    // Moon
    const moonCanvas = document.createElement("canvas");
    moonCanvas.width = 32;
    moonCanvas.height = 32;
    const mctx = moonCanvas.getContext("2d")!;
    mctx.fillStyle = "#e8eef4";
    mctx.beginPath();
    mctx.arc(16, 16, 12, 0, Math.PI * 2);
    mctx.fill();
    mctx.fillStyle = "#c2ccd8";
    mctx.beginPath();
    mctx.arc(12, 12, 3.4, 0, Math.PI * 2);
    mctx.fill();
    mctx.beginPath();
    mctx.arc(20, 18, 2.6, 0, Math.PI * 2);
    mctx.fill();
    mctx.beginPath();
    mctx.arc(17, 22, 1.8, 0, Math.PI * 2);
    mctx.fill();
    const moonTex = new THREE.CanvasTexture(moonCanvas);
    moonTex.magFilter = THREE.NearestFilter;
    this.moon = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshBasicMaterial({
        map: moonTex,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    this.moon.position.set(0, 0, 700);
    this.moon.rotation.y = Math.PI;
    this.sunPivot.add(this.moon);
    scene.add(this.sunPivot);

    // Stars
    const starCount = 900;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(Math.random() * 2 - 1);
      const r = 850;
      starPos[i * 3] = r * Math.sin(b) * Math.cos(a);
      starPos[i * 3 + 1] = r * Math.cos(b);
      starPos[i * 3 + 2] = r * Math.sin(b) * Math.sin(a);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xdfe8ff,
        size: 2.4,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // Clouds
    this.clouds = new THREE.Group();
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 42; i++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const w = 14 + Math.random() * 30;
      const d = 10 + Math.random() * 22;
      m.scale.set(w, 3 + Math.random() * 2.5, d);
      m.position.set(
        (Math.random() - 0.5) * 480,
        108 + Math.random() * 14,
        (Math.random() - 0.5) * 480,
      );
      this.cloudBoxes.push(m);
      this.clouds.add(m);
    }
    scene.add(this.clouds);

    // Rain
    this.rainGeo = new THREE.BufferGeometry();
    this.rainVel = new Float32Array(this.RAIN_COUNT);
    const rainPos = new Float32Array(this.RAIN_COUNT * 3);
    for (let i = 0; i < this.RAIN_COUNT; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 56;
      rainPos[i * 3 + 1] = Math.random() * 30;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 56;
      this.rainVel[i] = 22 + Math.random() * 8;
    }
    this.rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
    this.rainPoints = new THREE.Points(
      this.rainGeo,
      new THREE.PointsMaterial({
        color: 0x9db8d8,
        size: 0.14,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      }),
    );
    this.rainPoints.visible = false;
    this.rainPoints.frustumCulled = false;
    scene.add(this.rainPoints);

    // Snow
    this.snowGeo = new THREE.BufferGeometry();
    this.snowVel = new Float32Array(this.SNOW_COUNT);
    const snowPos = new Float32Array(this.SNOW_COUNT * 3);
    for (let i = 0; i < this.SNOW_COUNT; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 44;
      snowPos[i * 3 + 1] = Math.random() * 28;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
      this.snowVel[i] = 2.2 + Math.random() * 2;
    }
    this.snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
    this.snowPoints = new THREE.Points(
      this.snowGeo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.16,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.snowPoints.visible = false;
    this.snowPoints.frustumCulled = false;
    scene.add(this.snowPoints);
  }

  /**
   * Update sky visuals.
   * @param time01 0..1 through the day (0 = dawn, 0.25 = noon, 0.5 = dusk, 0.75 = midnight)
   */
  update(
    camera: THREE.Camera,
    time01: number,
    dt: number,
    weather: "clear" | "rain" | "storm",
    isSnowBiome: boolean,
    cloudEnabled: boolean,
    flash: number,
  ): { skyLightFactor: number } {
    // Sun angle: dawn at t=0 (east horizon), noon 0.25 (overhead), dusk 0.5, midnight 0.75
    const angle = time01 * Math.PI * 2 - Math.PI * 0.5;
    this.sunPivot.position.copy(camera.position);
    this.sunPivot.rotation.x = angle;
    this.sun.lookAt(camera.position);
    this.moon.lookAt(camera.position);

    // Daylight factor
    const sunHeight = Math.sin(time01 * Math.PI * 2 - Math.PI * 0.5 + Math.PI * 0.5); // 1 at noon, 0 at dawn/dusk, -1 midnight
    const dayF = Math.max(0, Math.min(1, sunHeight * 1.6 + 0.5));

    const duskMix = Math.max(0, 1 - Math.abs(sunHeight) * 3);
    const rainDim = weather === "clear" ? 1 : weather === "rain" ? 0.72 : 0.6;

    const zenithDay = new THREE.Color(0x4a90e2);
    const horizonDay = new THREE.Color(0xaee0f7);
    const zenithNight = new THREE.Color(0x050a1a);
    const horizonNight = new THREE.Color(0x0c1830);
    const zenithDusk = new THREE.Color(0x35406e);
    const horizonDusk = new THREE.Color(0xe88a4a);

    const zenith = zenithNight
      .clone()
      .lerp(zenithDay, dayF)
      .lerp(zenithDusk, duskMix * 0.55);
    const horizon = horizonNight
      .clone()
      .lerp(horizonDay, dayF)
      .lerp(horizonDusk, duskMix * 0.7);
    zenith.multiplyScalar(rainDim);
    horizon.multiplyScalar(rainDim);
    this.uniforms.uZenith.value.copy(zenith);
    this.uniforms.uHorizon.value.copy(horizon);
    this.uniforms.uFlash.value = flash;

    // Stars
    const starMat = this.stars.material as THREE.PointsMaterial;
    starMat.opacity = Math.max(0, 1 - dayF * 2.2) * (weather === "clear" ? 0.9 : 0.15);
    this.stars.position.copy(camera.position);
    this.stars.rotation.y = time01 * Math.PI * 2 * 0.5;

    // Sun opacity
    const sunMat = this.sun.material as THREE.MeshBasicMaterial;
    sunMat.opacity = Math.max(0, dayF) * 0.95 + 0.05;
    (this.moon.material as THREE.MeshBasicMaterial).opacity = Math.max(0.1, 1 - dayF);

    // Clouds drift
    this.clouds.visible = cloudEnabled;
    if (cloudEnabled) {
      const t = performance.now() * 0.0004;
      const cx = Math.round(camera.position.x / 240) * 240;
      const cz = Math.round(camera.position.z / 240) * 240;
      this.clouds.position.set(cx, 0, cz);
      for (let i = 0; i < this.cloudBoxes.length; i++) {
        const m = this.cloudBoxes[i]!;
        m.position.x += dt * 1.1;
        if (m.position.x > 240) m.position.x -= 480;
      }
      void t;
      const child0 = this.clouds.children[0] as THREE.Mesh | undefined;
      const cloudMat0 = child0?.material;
      if (cloudMat0 instanceof THREE.MeshBasicMaterial)
        cloudMat0.opacity = 0.5 + (weather === "clear" ? 0.05 : 0.25);
    }

    // Rain / snow follow camera
    const useRain = weather !== "clear" && !isSnowBiome;
    const useSnow = weather !== "clear" && isSnowBiome;
    this.rainPoints.visible = useRain;
    this.snowPoints.visible = useSnow;
    if (useRain) {
      this.rainPoints.position.set(camera.position.x, camera.position.y - 4, camera.position.z);
      const pos = this.rainGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < this.RAIN_COUNT; i++) {
        const y = (arr[i * 3 + 1] ?? 0) - this.rainVel[i]! * dt;
        arr[i * 3 + 1] = y;
        if (y < -6) {
          arr[i * 3] = (Math.random() - 0.5) * 56;
          arr[i * 3 + 1] = 26 + Math.random() * 6;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 56;
        }
      }
      pos.needsUpdate = true;
    }
    if (useSnow) {
      this.snowPoints.position.set(camera.position.x, camera.position.y - 4, camera.position.z);
      const pos = this.snowGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < this.SNOW_COUNT; i++) {
        const y = (arr[i * 3 + 1] ?? 0) - this.snowVel[i]! * dt;
        arr[i * 3 + 1] = y;
        arr[i * 3] = (arr[i * 3] ?? 0) + Math.sin(performance.now() * 0.001 + i) * dt * 0.6;
        if (y < -6) {
          arr[i * 3] = (Math.random() - 0.5) * 44;
          arr[i * 3 + 1] = 24 + Math.random() * 6;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 44;
        }
      }
      pos.needsUpdate = true;
    }

    this.dome.position.copy(camera.position);
    return { skyLightFactor: dayF * rainDim };
  }
}
