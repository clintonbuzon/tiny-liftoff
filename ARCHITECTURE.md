# Technical Architecture — `tiny-liftoff`

## 1. Recommended Stack (3D Realistic + Real Physics + Android APK)

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Language & Bundler** | **TypeScript + Vite** | Strict typing for physics/state machines, fast HMR, tiny self-contained offline bundle in `dist/`. |
| **3D Renderer** | **Three.js (`three` WebGL2)** | Physically-based materials (`MeshStandardMaterial`, `MeshPhysicalMaterial`), custom GLSL shaders (atmosphere, exhaust plumes, re-entry plasma), smooth `OrbitControls`, runs smoothly at 60 fps on Android WebView WebGL2. |
| **3D Physics** | **Rapier3D (`@dimforge/rapier3d-compat`)** | Deterministic Rust->WASM 3D rigidbody physics for authentic thrust-to-weight liftoff, atmospheric drag, detached booster tumbling, and gentle splashdown bobbing—without heavy native C++ NDK build pain. |
| **Audio** | **Web Audio API (Procedural Synth)** | Offline, zero-latency mission-control countdown, dynamic rocket rumble, stage pop, wind, chute snap, and splashdown chimes. |
| **Android Shell** | **Capacitor (`@capacitor/core`, `@capacitor/android`)** | Wraps the offline Vite `dist/` inside a native Kotlin/Java Android app (`com.clintonbuzon.tinyliftoff`) with immersive sticky fullscreen, hardware-accelerated WebGL2, and zero network requirement. |
| **CI/CD** | **GitHub Actions (`.github/workflows/android-ci.yml`)** | Builds web bundle (`npm run build`), syncs Capacitor (`npx cap sync android`), runs `./gradlew assembleDebug`, and uploads the downloadable `.apk` artifact on every push to `main`. |

---

## 2. Planned Repository Structure

```text
tiny-liftoff/
├── README.md
├── AGENTS.md
├── GAME_DESIGN.md
├── ARCHITECTURE.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── capacitor.config.ts
├── index.html
├── .github/
│   └── workflows/
│       └── android-ci.yml          # Automated APK build & artifact upload
├── android/                        # Generated via `npx cap add android`
└── src/
    ├── main.ts                     # Bootstraps renderer, physics, audio, UI, RAF loop
    ├── styles.css                  # Fullscreen mobile-first dark HUD & oversized kid buttons
    ├── core/
    │   ├── stateMachine.ts         # 7-phase flight FSM + auto-assist timers
    │   ├── physics.ts              # Rapier3D world: active spacecraft + detached stage rigidbodies
    │   └── audio.ts                # Procedural Web Audio synthesizer + mute toggle
    ├── rockets/
    │   ├── types.ts                # Extensible RocketSpec & StageSpec interfaces
    │   ├── registry.ts             # Catalog of available rockets (V1: [aurora3])
    │   └── aurora3.ts              # V1 3-stage realistic procedural Three.js rocket + chutes
    ├── scene/
    │   ├── studio.ts               # WebGL2 renderer, ACES tone mapping, lighting, resize
    │   ├── cameraRig.ts            # Centered target tracking + OrbitControls + micro-rumble
    │   ├── environment.ts          # Coastal island pad, animated tower arm, ocean, clouds, curved Earth, starfield
    │   └── effects.ts              # Pooled particles: deluge steam, flame/vacuum plume, re-entry plasma, splash rings
    └── ui/
        └── hud.ts                  # Minimal icon-first kid HUD (LAUNCH / STAGE / LAND / PARACHUTE / RESET)
```

---

## 3. Physics & Floating-Origin Strategy

To avoid WebGL floating-point precision jitter at 100+ km altitude while still giving a genuine sense of climbing from `0 m` to `120 km`:

- **World Visual Scale + Floating Origin (Camera-Relative Space):**
  - Keep the active spacecraft near local Three.js origin `(0, 0, 0)` (or smoothly recenter once above the pad) while tracking true simulated `altitudeMeters` (`0` to `120,000 m`) and vertical velocity `vy` in the Rapier3D simulation.
  - Move the launchpad, island, cloud layers, and curved Earth relative to `altitudeMeters` so the rocket and nearby separated stages ALWAYS render with millimeter-sharp 32-bit float precision!
- **Real Physics + Kid-Proof Autopilot:**
  - Active rocket body receives real vertical thrust `F = thrustN` minus gravity `m * g(alt)` and quadratic atmospheric drag `0.5 * rho(alt) * Cd * A * v^2`, with mass decreasing linearly as stage fuel burns.
  - On Stage 1 / Stage 2 separation, spawn a detached Rapier3D rigidbody inheriting the rocket's velocity plus a small separation impulse & slight random angular torque so the booster tumbles dramatically away beneath the rising upper stage.
  - During `REENTRY_DESCENT`, apply controlled aerodynamic drag deceleration; when `PARACHUTE` deploys, smoothly ramp canopy drag area so terminal descent stabilizes cleanly at ~5–6 m/s down to `altitudeMeters = 0` splashdown.

---

## 4. Extensible `RocketSpec` Contract (`src/rockets/types.ts`)

Every rocket added now or in the future implements:
```ts
export interface StageSpec {
  id: string;
  heightM: number;
  radiusM: number;
  dryMassKg: number;
  fuelMassKg: number;
  thrustN: number;
  burnSeconds: number;
  engineCount: number;
  plumeStyle: 'kerolox' | 'hydrolox' | 'methalox' | 'solid';
}

export interface RocketSpec {
  id: string;
  name: string;
  stages: [StageSpec, StageSpec, StageSpec]; // Stage 1, Stage 2, Stage 3 Capsule
  buildMeshes(): {
    stage1: THREE.Group;
    stage2: THREE.Group;
    stage3: THREE.Group;
    parachutes: THREE.Group; // Hidden until CHUTE_DESCENT
  };
}
```
Adding future rockets simply means adding a new module in `src/rockets/` and registering it in `src/rockets/registry.ts`.

---

## 5. Android Capacitor Configuration & CI Pipeline

- `capacitor.config.ts`:
  - `appId: 'com.clintonbuzon.tinyliftoff'`
  - `appName: 'Tiny Liftoff'`
  - `webDir: 'dist'`
- Android `MainActivity`: enable edge-to-edge immersive fullscreen (`WindowInsetsControllerCompat` hiding status/nav bars with transient swipe reveal) and keep screen awake during flight (`FLAG_KEEP_SCREEN_ON`).
- `.github/workflows/android-ci.yml`:
  1. Checkout repo, setup Node 22 + Java 17/21 + Android SDK.
  2. `npm ci && npm run typecheck && npm run build`.
  3. `npx cap sync android`.
  4. `cd android && ./gradlew assembleDebug`.
  5. Upload `android/app/build/outputs/apk/debug/app-debug.apk` as a workflow artifact named `tiny-liftoff-debug-apk`.

---

## 6. V1 Acceptance Checklist

- [ ] `npm run typecheck` and `npm run build` succeed with zero errors.
- [ ] Realistic 3-stage rocket renders cleanly on coastal pad in 3D WebGL2 at 60 fps.
- [ ] 1-finger swipe orbits 360° around the centered rocket across every flight phase; 2-finger pinch zooms smoothly.
- [ ] Complete flight cycle works end-to-end both with manual taps (`LAUNCH` -> `STAGE` -> `STAGE` -> `LAND` -> `PARACHUTE` -> `LAUNCH AGAIN`) AND with kid-safe auto-assist (auto-stage + auto-parachute floor).
- [ ] Visual browser QA passes on mobile portrait (`390×844`) with zero console errors and zero viewport scroll/overflow.
- [ ] Android Capacitor project + `.github/workflows/android-ci.yml` configured cleanly so GitHub Actions outputs a downloadable `.apk`.
