import * as THREE from 'three';

/**
 * Shared normalized daylight sun direction used identically across Pass 1 (planetary Earth & sky)
 * and Pass 2 (rocket, launchpad, archipelago, and coastal ocean) to prevent lighting mismatches.
 */
export const SHARED_SUN_DIRECTION = new THREE.Vector3(70, 145, 50).normalize();

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class Studio {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly planetCamera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly enginePointLight: THREE.PointLight;
  public readonly fog: THREE.FogExp2;

  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private canvas: HTMLCanvasElement;

  // Scratch objects to avoid per-frame allocations
  private readonly daySunColor = new THREE.Color(0xfff2e0);
  private readonly spaceSunColor = new THREE.Color(0xfff9f0);
  private readonly dayHemiSky = new THREE.Color(0x88a8c8);
  private readonly spaceHemiSky = new THREE.Color(0x16243d);
  private readonly dayHemiGround = new THREE.Color(0x454a44);
  private readonly spaceHemiGround = new THREE.Color(0x26548a);
  private readonly dayRimColor = new THREE.Color(0x7ca2c9);
  private readonly spaceRimColor = new THREE.Color(0x6eaef0);
  private readonly dayFogColor = new THREE.Color(0x9ab4cb);
  private readonly stratFogColor = new THREE.Color(0x1d375b);
  private readonly tmpLightOffset = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Local 1:1 meter scene has transparent background so Pass 1 (Earth globe + sky + stars)
    // shows seamlessly behind the rocket, Manila Bay pad, and archipelago.
    this.scene = new THREE.Scene();
    this.scene.background = null;

    // Light coastal atmospheric perspective in local space (fades cleanly out well before orbit)
    this.fog = new THREE.FogExp2(0x9ab4cb, 0.000042);
    this.scene.fog = this.fog;

    const aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.4, 30_000);
    // Scaled-space planetary camera (1 unit = 1 km -> renders Earth & 85,000 km sky with zero jitter)
    this.planetCamera = new THREE.PerspectiveCamera(48, aspect, 0.5, 120_000);

    this.setupBalancedDaylightEnvironmentMap();

    this.sunLight = new THREE.DirectionalLight(0xfff2e0, 2.55);
    this.sunLight.position.copy(SHARED_SUN_DIRECTION).multiplyScalar(180);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 360;
    const d = 68;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0x88a8c8, 0x454a44, 0.68);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0x7ca2c9, 0.44);
    this.rimLight.position.set(-72, 28, -55);
    this.scene.add(this.rimLight);

    this.enginePointLight = new THREE.PointLight(0xff8e36, 0, 85, 1.4);
    this.enginePointLight.position.set(0, -2, 0);
    this.scene.add(this.enginePointLight);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(document.documentElement);
    }
    this.handleResize();
  }

  private setupBalancedDaylightEnvironmentMap(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 32, 16);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uSunDir: { value: SHARED_SUN_DIRECTION.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 zenith = vec3(0.18, 0.33, 0.52);
          vec3 horizon = vec3(0.58, 0.67, 0.76);
          vec3 ground = vec3(0.12, 0.21, 0.29);
          vec3 sunDir = normalize(uSunDir);

          vec3 col = d.y >= 0.0
            ? mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.52))
            : mix(horizon * 0.58, ground, pow(clamp(-d.y, 0.0, 1.0), 0.45));

          // Soft non-glaring sky lobe so metallic hulls get clean reflections without blown-out glare
          float sun = max(dot(d, sunDir), 0.0);
          col += vec3(0.98, 0.94, 0.86) * (pow(sun, 8.0) * 0.18 + pow(sun, 42.0) * 0.32);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));

    this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.55;

    envGeo.dispose();
    envMat.dispose();
    pmrem.dispose();
  }

  public getMaxAnisotropy(): number {
    return Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
  }

  public readonly handleResize = (): void => {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const fov = aspect < 0.75 ? 52 : aspect < 1.1 ? 47 : 44;

    this.camera.aspect = aspect;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();

    this.planetCamera.aspect = aspect;
    this.planetCamera.fov = fov;
    this.planetCamera.updateProjectionMatrix();
  };

  public updateAtmosphereLighting(
    altitudeMeters: number,
    engineGlow: number,
    reentryHeat: number,
    rocketWorldQuat?: THREE.Quaternion
  ): void {
    // Smooth, snap-free transitions spanning ground (0 km) through stratosphere to orbit (120 km)
    const stratFactor = smoothstep01(4_000, 55_000, altitudeMeters);
    const orbitFactor = smoothstep01(0, 120_000, altitudeMeters);
    const earthshineFactor = smoothstep01(12_000, 120_000, altitudeMeters);
    const fogColorMix = smoothstep01(0, 14_000, altitudeMeters);
    const fogFade = THREE.MathUtils.clamp(1 - altitudeMeters / 12_000, 0, 1);

    this.fog.density = 0.000042 * fogFade * fogFade;
    this.fog.color.copy(this.dayFogColor).lerp(this.stratFogColor, fogColorMix);

    this.sunLight.color.copy(this.daySunColor).lerp(this.spaceSunColor, stratFactor);
    this.sunLight.intensity = THREE.MathUtils.lerp(2.55, 2.9, orbitFactor);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.55, 0.35, stratFactor);

    this.hemiLight.intensity = THREE.MathUtils.lerp(0.68, 0.32, stratFactor);
    this.hemiLight.color.copy(this.dayHemiSky).lerp(this.spaceHemiSky, stratFactor);
    this.hemiLight.groundColor.copy(this.dayHemiGround).lerp(this.spaceHemiGround, earthshineFactor);

    this.rimLight.intensity = THREE.MathUtils.lerp(0.44, 0.78, earthshineFactor);
    this.rimLight.color.copy(this.dayRimColor).lerp(this.spaceRimColor, earthshineFactor);

    this.tmpLightOffset.set(0, reentryHeat > 0.05 ? -1.6 : -4.0, 0);
    if (rocketWorldQuat) {
      this.tmpLightOffset.applyQuaternion(rocketWorldQuat);
    }

    if (reentryHeat > 0.05) {
      this.enginePointLight.color.setHex(0xff7420);
      this.enginePointLight.intensity = reentryHeat * 34;
      this.enginePointLight.position.copy(this.tmpLightOffset);
    } else if (engineGlow > 0.01) {
      this.enginePointLight.color.setHex(0xffa44a);
      this.enginePointLight.intensity = engineGlow * 48;
      this.enginePointLight.position.copy(this.tmpLightOffset);
    } else {
      this.enginePointLight.intensity = 0;
    }
  }

  /**
   * Dual-pass render:
   * Pass 1: Curved Earth globe, thin atmospheric limb, and starfield (1 unit = 1 km).
   * Pass 2: Local 1:1 meter rocket, Manila Bay spaceport / landing terrain, clouds, and VFX cleanly on top.
   */
  public render(planetScene?: THREE.Scene): void {
    this.renderer.clear(true, true, true);
    if (planetScene) {
      this.renderer.render(planetScene, this.planetCamera);
      this.renderer.clearDepth();
    }
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    this.resizeObserver?.disconnect();
    this.envRenderTarget?.dispose();
    this.renderer.dispose();
    void this.canvas;
  }
}
