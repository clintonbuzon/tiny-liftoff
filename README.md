# Tiny Liftoff

A realistic **3D Android rocket launch, re-entry, and parachute landing simulator** designed so a **4-year-old** can play completely on their own.

No reading required. No fail states. No ads. 100% offline.

## Core Experience

1. **Inspect on the Launchpad:** A realistic 3-stage orbital rocket stands center-screen on a sunlit coastal island spaceport. Swipe anywhere with one finger to orbit 360° around the rocket, or pinch to zoom in on the engines and tower.
2. **Tap `LAUNCH`:** Triggers a dramatic `3 · 2 · 1` visual & audio countdown, umbilical arm swing-back, billowing deluge steam, roaring engine ignition, and slow heavy liftoff.
3. **3-Stage Ascent into Space:** Climb smoothly from blue coastal sky -> fluffy cloud layer -> dark stratosphere -> curved Earth & twinkling stars. Separate **Stage 1** and **Stage 2** with a big glowing button (or automatic kid-safe staging) while spent boosters tumble realistically away in 3D.
4. **Tap `LAND`:** Fire the capsule retro-thrusters in orbit to flip heat-shield-first and plunge back into Earth's atmosphere with a bright golden-orange re-entry plasma glow.
5. **Tap `PARACHUTE`:** Pop three realistic orange-and-white main parachutes during descent (with an automatic safety deploy before touchdown so a 4-year-old can never crash) and float gently down to a celebratory splashdown/touchdown—then tap **LAUNCH AGAIN**!

## Tech Stack

- **3D Engine:** Three.js (WebGL2) with physically-based materials, procedural atmospheric sky-to-space transitions, and pooled GPU-friendly exhaust/smoke/re-entry/splash particles.
- **Physics:** Rapier3D (`@dimforge/rapier3d-compat` WASM) driving real thrust-to-weight liftoff, atmospheric drag, and tumbling separated rocket stages—paired with a kid-proof guidance autopilot so the rocket always stays centered and flies safely.
- **Audio:** Procedural Web Audio API synthesizer (countdown tones, deep rocket engine rumble, stage-separation pneumatic pop, wind rush, chute canopy snap, splashdown & celebration chime)—zero external audio licensing issues and instant offline playback.
- **Android Packaging:** Vite + TypeScript + Capacitor Android (`com.clintonbuzon.tinyliftoff`) with immersive fullscreen mode and portrait/landscape touch ergonomics.
- **CI/CD:** GitHub Actions (`android-ci.yml`) builds an installable Android `.apk` artifact automatically on every push to `main`.

## Documentation

- [`GAME_DESIGN.md`](./GAME_DESIGN.md) — Detailed 7-phase flight loop, 3-stage rocket anatomy, camera rules, physics behavior, and visual/audio direction.
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — Technical blueprint, module layout, extensible `rockets/` registry, performance budgets, and CI/APK build pipeline.
- [`AGENTS.md`](./AGENTS.md) — Coding, UX, visual-QA, and safety rules for AI agents building and expanding this repo.

## Roadmap

- **V1:** Single realistic 3-stage orbital rocket (*Aurora III* — Saturn V / Falcon-inspired), full Launch -> Stage 1 -> Stage 2 -> Orbit -> Land -> Parachute -> Splashdown loop, 360° centered orbit camera, procedural audio, Android APK CI.
- **V2+:** Additional rockets plugged into `src/rockets/` (e.g., *Heavy Twin-Booster*, *Space Shuttle*, *Stainless Starship*, *Lunar Lander*) with an icon-only launchpad switcher.
