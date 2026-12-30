# Agent Instructions — `tiny-liftoff`

Strict design, UX, and engineering guidelines for AI coding agents working on this repository.

## 1. Player #1 Is a 4-Year-Old

Every decision must pass the **4-year-old test**:
- **Zero reading required:** Never rely on text instructions, telemetry walls, or multi-step menus. Every primary action (`LAUNCH`, `STAGE`, `LAND`, `PARACHUTE`, `RESET`) uses a huge, unmistakable **icon + color + subtle pulse** (minimum **72×72 px** hit target, thumb-friendly bottom-center placement).
- **Zero fail states:** A child must never explode, crash, or get stuck.
  - Built-in flight guidance keeps ascent smooth and vertical-to-orbital.
  - If the child does not tap `STAGE` when a booster burns out, auto-stage smoothly after ~2.5 seconds.
  - If the child does not tap `PARACHUTE` during landing, auto-deploy chutes safely at low altitude (~450 m simulated) so every flight ends in a gentle, joyful landing.
- **One primary button at a time:** Only display the action button(s) relevant to the current flight phase so the screen stays clean and uncluttered—let the 3D rocket fill 85%+ of the viewport.
- **Camera always centered on the active rocket/capsule:** One-finger swipe anywhere on the 3D viewport smoothly orbits 360° around the active spacecraft; two-finger pinch zooms in/out cleanly without scrolling the page (`touch-action: none`).
- **Offline, ad-free, distraction-free:** No network calls, no CDN runtime dependencies in the Android bundle (everything bundled locally by Vite into `dist/` -> Capacitor `android/`), no external links, no accidental settings drawers.

## 2. Visual Direction — Realistic 3D Aerospace

- **Realistic PBR aesthetic:** Matte/metallic spacecraft hull materials (`MeshStandardMaterial` / `MeshPhysicalMaterial`), crisp staging rings, black interstages, soot-tinted engine bells, realistic launchpad gantry with retracting umbilical arms, ocean & coastal island terrain, billowing white deluge smoke, bright supersonic exhaust cores that expand in vacuum, glowing orange re-entry heat shield plasma, and striped orange-and-white triple parachutes.
- **Smooth continuous atmosphere:** Seamlessly blend sky dome, directional sunlight, ambient fill, clouds, curved Earth sphere below, and starfield from ground altitude (`0 km`) through space (`120+ km`) and back down to splashdown.
- **Dark-native UI chrome:** Keep minimal HUD overlays (subtle altitude/phase indicator, mute toggle, action pill) dark-translucent with high contrast so they never wash out outer space or clash with daylight sky.

## 3. Extensible Multi-Rocket Architecture

- **V1 implements 1 realistic 3-stage rocket** (`src/rockets/aurora3.ts`).
- **Never hardcode rocket geometry or stage parameters inside the flight controller.** Every rocket must conform to the shared `RocketSpec` interface in `src/rockets/types.ts` and register in `src/rockets/registry.ts` so adding Rockets #2, #3, #4 later requires zero rewrites of physics, camera, UI, or flight-state logic.

## 4. Mobile & WebGL Performance Standards

- Target **smooth 60 fps** on mid-range Android devices:
  - Clamp renderer pixel ratio: `Math.min(window.devicePixelRatio || 1, 2)`.
  - Pre-allocate and pool particle systems (smoke, exhaust flame, re-entry sparks, splashdown spray) — avoid per-frame `new THREE.Geometry()` / `new THREE.Material()` allocations.
  - Keep active triangle count lean (~15k–40k triangles total across pad, rocket, clouds, and planet).
  - Properly handle WebGL context loss and clean resize across portrait and landscape orientations.
- **Zero horizontal/vertical page scroll** (`html, body { overflow: hidden; height: 100%; touch-action: none; }`).

## 5. Build, Verification & CI Standards

- Read [`GAME_DESIGN.md`](./GAME_DESIGN.md) and [`ARCHITECTURE.md`](./ARCHITECTURE.md) before writing code.
- Always run TypeScript type-check (`npm run typecheck`) and production web build (`npm run build`) before committing.
- **Visual QA in browser:** Before finishing V1 or major visual edits, start the Vite dev/preview server and visually test the live 3D game on a **mobile portrait viewport (~390×844)** verifying:
  - Zero console/runtime errors
  - Launchpad 3D rocket renders centered with clean lighting & swipe orbit
  - Full automated/interactive flight progression: `LAUNCH` -> `STAGE 1` -> `STAGE 2` -> `ORBIT` -> `LAND` -> `PARACHUTE` -> `TOUCHDOWN` -> `RESET`
- Keep `.github/workflows/android-ci.yml` green so every push to `main` outputs a downloadable debug Android `.apk` artifact.

## 6. Context Health Indicator

At the end of every substantive reply while working in this repo, include a concise 1-line estimated context health note (e.g., `Context: ~35% est. · Low — Stay in thread`) and recommend starting a fresh thread once context reaches ~70%+.
