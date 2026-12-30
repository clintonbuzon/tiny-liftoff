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

    // Logarithmic depth buffer ensures razor-sharp depth precision from 0.4m rocket bolts
    // all the way out to the 42km-radius curved Earth globe & 260km sky dome!
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x4a5e73);

    // Gentle warm coastal horizon haze — light enough that surrounding islands & curved globe stay clearly visible
    this.fog = new THREE.FogExp2(0xcbb398, 0.00012);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      48,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.4,
      500_000
    );

    this.setupGoldenHourEnvironmentMap();

    // Low late-afternoon raking golden sunlight casting long crisp shadows across launchpad & islands
    this.sunLight = new THREE.DirectionalLight(0xffdfb5, 3.35);
    this.sunLight.position.set(110, 42, 48);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 320;
    const d = 64;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0x8ba2ba, 0x52463a, 0.84);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0x7ca2c9, 0.65);
    this.rimLight.position.set(-72, 22, -55);
    this.scene.add(this.rimLight);

    this.enginePointLight = new THREE.PointLight(0xff8e36, 0, 75, 1.4);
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
    this.scene.environmentIntensity = 0.88;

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
    this.camera.fov = aspect < 0.75 ? 52 : aspect < 1.1 ? 47 : 44;
    this.camera.updateProjectionMatrix();
  };

  public updateAtmosphereLighting(altitudeMeters: number, engineGlow: number, reentryHeat: number): void {
    const spaceFactor = THREE.MathUtils.clamp((altitudeMeters - 18_000) / 62_000, 0, 1);
    const fogFade = THREE.MathUtils.clamp(1 - altitudeMeters / 16_000, 0, 1);

    this.fog.density = 0.00011 * fogFade * fogFade;

    this.sunLight.color.setHex(0xffdfb5).lerp(new THREE.Color(0xfffaf2), spaceFactor);
    this.sunLight.intensity = THREE.MathUtils.lerp(3.35, 3.85, spaceFactor);

    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.88, 0.45, spaceFactor);

    this.hemiLight.intensity = THREE.MathUtils.lerp(0.84, 0.34, spaceFactor);
    this.hemiLight.color.setHex(spaceFactor > 0.5 ? 0x16243d : 0x8ba2ba);
    this.hemiLight.groundColor.setHex(spaceFactor > 0.5 ? 0x2a66ad : 0x52463a);

    this.rimLight.intensity = THREE.MathUtils.lerp(0.65, 1.15, spaceFactor);
    this.rimLight.color.setHex(spaceFactor > 0.5 ? 0x6eaef0 : 0x7ca2c9);

    if (reentryHeat > 0.05) {
      this.enginePointLight.color.setHex(0xff7420);
      this.enginePointLight.intensity = reentryHeat * 34;
      this.enginePointLight.position.set(0, -1.6, 0);
    } else if (engineGlow > 0.01) {
      this.enginePointLight.color.setHex(0xffa44a);
      this.enginePointLight.intensity = engineGlow * 48;
      this.enginePointLight.position.set(0, -4.0, 0);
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
