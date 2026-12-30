import * as THREE from 'three';

export class Studio {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly enginePointLight: THREE.PointLight;
  public readonly fog: THREE.FogExp2;

  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x5b7087);

    // Subtle warm coastal golden-hour haze (fades smoothly to 0 as rocket climbs to space)
    this.fog = new THREE.FogExp2(0xc9b399, 0.00055);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.25,
      65_000
    );

    // Procedural Golden-Hour PMREM Environment Map for realistic brushed stainless steel,
    // gunmetal steel, and obsidian capsule reflections!
    this.setupGoldenHourEnvironmentMap();

    // Low late-afternoon raking golden sunlight casting long crisp coastal shadows
    this.sunLight = new THREE.DirectionalLight(0xffdfb5, 3.35);
    this.sunLight.position.set(96, 36, 42);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 280;
    const d = 56;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    // Cool slate-blue sky + warm sandy coastal ground fill
    this.hemiLight = new THREE.HemisphereLight(0x88a0b8, 0x52463a, 0.82);
    this.scene.add(this.hemiLight);

    // Subtle cool marine shadow-side rim light (transitions to Earthshine in orbit)
    this.rimLight = new THREE.DirectionalLight(0x7ca2c9, 0.62);
    this.rimLight.position.set(-72, 22, -55);
    this.scene.add(this.rimLight);

    // Dynamic warm bounce light for engine exhaust & re-entry plasma
    this.enginePointLight = new THREE.PointLight(0xff8e36, 0, 62, 1.5);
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

  private setupGoldenHourEnvironmentMap(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 32, 16);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 zenith = vec3(0.24, 0.34, 0.47);
          vec3 horizon = vec3(0.86, 0.72, 0.56);
          vec3 ground = vec3(0.18, 0.22, 0.25);
          vec3 sunDir = normalize(vec3(0.85, 0.32, 0.38));

          vec3 col = d.y >= 0.0
            ? mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.48))
            : mix(horizon * 0.65, ground, pow(clamp(-d.y, 0.0, 1.0), 0.45));

          float sun = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.84, 0.62) * (pow(sun, 10.0) * 0.75 + pow(sun, 120.0) * 2.5);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));

    this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.85;

    envGeo.dispose();
    envMat.dispose();
    pmrem.dispose();
  }

  public readonly handleResize = (): void => {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    const aspect = width / height;
    this.camera.fov = aspect < 0.75 ? 51 : aspect < 1.1 ? 46 : 43;
    this.camera.updateProjectionMatrix();
  };

  /**
   * Adapts lighting, environment reflection, and horizon haze seamlessly from
   * Golden-Hour Cape Canaveral to stark high-contrast orbital sunlight + Earthshine.
   */
  public updateAtmosphereLighting(altitudeMeters: number, engineGlow: number, reentryHeat: number): void {
    const spaceFactor = THREE.MathUtils.clamp((altitudeMeters - 16_000) / 58_000, 0, 1);
    const fogFade = THREE.MathUtils.clamp(1 - altitudeMeters / 8_500, 0, 1);

    // Coastal haze clears rapidly as rocket climbs above troposphere
    this.fog.density = 0.00052 * fogFade * fogFade;

    // Warm golden sunlight shifts to crisp pure solar white in space
    this.sunLight.color.setHex(0xffdfb5).lerp(new THREE.Color(0xfffaf2), spaceFactor);
    this.sunLight.intensity = THREE.MathUtils.lerp(3.35, 3.8, spaceFactor);

    // Environment reflection intensity softens gently in vacuum so shadows feel dramatic
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.88, 0.42, spaceFactor);

    // Ambient hemisphere transitions from coastal twilight-bounce to orbital Earthshine
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.82, 0.3, spaceFactor);
    this.hemiLight.color.setHex(spaceFactor > 0.5 ? 0x16243d : 0x88a0b8);
    this.hemiLight.groundColor.setHex(spaceFactor > 0.5 ? 0x2a66ad : 0x52463a);

    // Cool marine rim becomes blue orbital Earthshine
    this.rimLight.intensity = THREE.MathUtils.lerp(0.62, 1.15, spaceFactor);
    this.rimLight.color.setHex(spaceFactor > 0.5 ? 0x6eaef0 : 0x7ca2c9);

    // Dynamic engine exhaust / re-entry plasma light
    if (reentryHeat > 0.05) {
      this.enginePointLight.color.setHex(0xff7420);
      this.enginePointLight.intensity = reentryHeat * 30;
      this.enginePointLight.position.set(0, -1.6, 0);
    } else if (engineGlow > 0.01) {
      this.enginePointLight.color.setHex(0xffa44a);
      this.enginePointLight.intensity = engineGlow * 40;
      this.enginePointLight.position.set(0, -3.5, 0);
    } else {
      this.enginePointLight.intensity = 0;
    }
  }

  public render(): void {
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
