import * as THREE from 'three';

export class Studio {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly enginePointLight: THREE.PointLight;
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
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x4b93df);

    this.camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.25,
      65_000
    );

    // Primary crisp directional sunlight
    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 3.1);
    this.sunLight.position.set(65, 92, 55);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Sky / ocean-earth bounce hemisphere fill light (adapts with altitude!)
    this.hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x2c5a8a, 1.05);
    this.scene.add(this.hemiLight);

    // Crisp cool rim/earthshine fill light from opposite side for space visibility
    this.rimLight = new THREE.DirectionalLight(0x70b5ff, 0.72);
    this.rimLight.position.set(-55, -25, -45);
    this.scene.add(this.rimLight);

    // Dynamic warm point light near engine exhaust / re-entry heat shield
    this.enginePointLight = new THREE.PointLight(0xff8c33, 0, 55, 1.6);
    this.enginePointLight.position.set(0, -2, 0);
    this.scene.add(this.enginePointLight);

    // Handle WebGL context loss gracefully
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

  public readonly handleResize = (): void => {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Slightly widen vertical FOV on narrow portrait phones so the full 30m rocket frames gloriously
    const aspect = width / height;
    this.camera.fov = aspect < 0.75 ? 52 : aspect < 1.1 ? 47 : 44;
    this.camera.updateProjectionMatrix();
  };

  /**
   * Adapts lighting from sunlit coastal sky to dramatic high-contrast orbital sunlight + Earthshine.
   */
  public updateAtmosphereLighting(altitudeMeters: number, engineGlow: number, reentryHeat: number): void {
    const spaceFactor = THREE.MathUtils.clamp((altitudeMeters - 18_000) / 62_000, 0, 1);

    // Sunlight intensifies slightly in vacuum with cleaner white temperature
    this.sunLight.intensity = THREE.MathUtils.lerp(3.0, 3.65, spaceFactor);
    // Ambient hemisphere drops in space, leaving rich blue Earthshine from below
    this.hemiLight.intensity = THREE.MathUtils.lerp(1.1, 0.34, spaceFactor);
    this.hemiLight.color.setHex(spaceFactor > 0.5 ? 0x1b2b4a : 0x90c8ff);
    this.hemiLight.groundColor.setHex(spaceFactor > 0.5 ? 0x2665b8 : 0x2a567a);

    // Blue Earthshine rim brightens slightly in space so shadow side of capsule stays readable
    this.rimLight.intensity = THREE.MathUtils.lerp(0.65, 1.15, spaceFactor);

    // Dynamic engine / plasma bounce light
    if (reentryHeat > 0.05) {
      this.enginePointLight.color.setHex(0xff7722);
      this.enginePointLight.intensity = reentryHeat * 28;
      this.enginePointLight.position.set(0, -1.6, 0);
    } else if (engineGlow > 0.01) {
      this.enginePointLight.color.setHex(0xffa447);
      this.enginePointLight.intensity = engineGlow * 36;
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
    this.renderer.dispose();
    void this.canvas;
  }
}
