# Game Design Specification — `tiny-liftoff` (V1)

## 1. Concept Summary

**Tiny Liftoff** is a tactile, realistic 3D rocket launch toy & simulation for a **4-year-old on Android**.
The rocket is always the star at the center of the screen. The child swipes freely to look around it in 3D while triggering the most exciting moments of a real orbital mission: **Launch -> Stage 1 Sep -> Stage 2 Sep -> Space Orbit -> Re-Entry Landing -> Parachute Splashdown -> Launch Again**.

---

## 2. V1 Rocket Design — *Aurora III* (3-Stage Heavy Orbital Vehicle)

Built procedurally in Three.js with realistic aerospace proportions, PBR metallic/matte finishes, panel seams, and crisp staging rings:

| Stage | Visual Anatomy | Role in Flight |
| :--- | :--- | :--- |
| **Stage 1 — Heavy Booster** | Tall white cylindrical tank, black-and-white roll-pattern band at top, 4 subtle aerodynamic base fins / landing-leg fairings, dark metallic thrust skirt with **5 clustered bell nozzles**. | Heavy rumbling liftoff from pad through thick atmosphere and cloud layer (~0–35 km). Detaches & tumbles downward in 3D. |
| **Stage 2 — Orbital Core** | White upper propellant tank, dark carbon interstage ring, **1 large vacuum-optimized engine bell** (glows warm orange at rim when firing). | Ignites cleanly in upper blue sky/stratosphere, carries spacecraft past Kármán line (~35–110 km) into starry space. Detaches cleanly in orbit. |
| **Stage 3 — Crew Capsule** | Conical white/silver Apollo/Dragon-style crew module, dark tinted viewport windows, subtle RCS thruster pods, metallic docking nose cap (which pops off when chutes deploy), and a dark **ablative heat shield** underneath. | Floats peacefully in orbit above curved Earth, fires retro-burn to flip heat-shield-down for fiery re-entry, deploys **3 orange-and-white striped main parachutes**, and splashes down gently on the ocean / coastal pad! |

*(Future rockets—e.g. Twin-Booster Heavy, Space Shuttle, Stainless Starship—will implement the same `RocketSpec` contract in `src/rockets/`.)*

---

## 3. Environment & Atmospheric Progression

A seamless vertical journey with continuous visual feedback as altitude rises and falls:

1. **Coastal Island Launchpad (`0 m`):** Concrete flame-trench pad, red-and-white steel lattice launch tower with a swinging umbilical arm, water-deluge nozzles, green coastal landmass surrounded by shimmering blue ocean, and sunlit fluffy 3D clouds overhead.
2. **Troposphere & Cloud Punch (`0.5 km – 12 km`):** Rocket shoots up past layered volumetric-style 3D cloud puffs (giving strong speed sensation!), sunlight glints across the white hull, sky deepens from bright azure to cobalt.
3. **Stratosphere (`12 km – 65 km`):** Sky transitions smoothly from deep cobalt to near-black indigo; stars begin twinkling above; exhaust plume widens dramatically in thin air; Earth's horizon curves below with a thin glowing blue atmospheric rim.
4. **Low Earth Orbit (`65 km – 120 km`):** Crisp starfield, large sunlit curved Earth sphere slowly rotating below with subtle cloud layer, gentle zero-G camera drift around the gleaming Stage 3 capsule.
5. **Atmospheric Re-Entry (`110 km -> 15 km`):** After tapping **LAND**, retro-RCS puff fires, capsule rotates heat-shield-down, and a dramatic **golden-orange incandescent plasma shock cone** wraps around the heat shield with trailing glowing sparks as the capsule streaks back into the blue sky!
6. **Parachute Descent & Splashdown (`15 km -> 0 m`):** Sky brightens back to sunny coastal blue, clouds rush upward past the capsule, **3 big striped parachutes** inflate with taut suspension cords (gently swaying in the breeze!), and the capsule splashes down softly into the ocean with white water-spray rings and floating bobbing physics!

---

## 4. Full 7-Phase Flight State Machine & Controls

Only **one big primary button** is active at a time (bottom-center, `>= 76px` tall pill/circle with unmistakable bold icon + 1-word label), plus a tiny unobtrusive top-right **Sound On/Off** button and subtle top-left **Altitude / Phase** icon pill.

| Phase | Trigger to Enter | Rocket & Camera Behavior | Visible Primary Button(s) | Kid-Safe Auto-Assist |
| :--- | :--- | :--- | :--- | :--- |
| **`PAD_IDLE`** | App start or Reset | Standing on launchpad, venting subtle white cryo-vapor wisps. Full 360° swipe orbit + pinch zoom. Tap rocket for playful gentle vibration/beep. | Big glowing red/orange **`LAUNCH`** button (rocket icon). | — |
| **`COUNTDOWN`** | Tap `LAUNCH` | `3 · 2 · 1` large translucent countdown overlay + beeps; umbilical arm swings back at `T-2`; engines ignite at `T-1` with intense white deluge steam clouds & subtle camera rumble. | Disabled / pulsing ignition indicator (prevents double-tap confusion). | Auto-advances to `STAGE1_ASCENT` at `T-0`. |
| **`STAGE1_ASCENT`** | Countdown hits `0` | Heavy slow liftoff (realistic TWR ~1.35 -> accelerates as Stage 1 burns ~10–12s). Thick white pad smoke transitions to golden-white fiery exhaust tail. User can freely swipe 360° around centered rocket! | When Stage 1 fuel reaches `< 12%`, pulsing amber **`STAGE`** button (split-rocket icon) appears. | If not tapped within 2.5s after burnout, Stage 1 auto-separates cleanly. |
| **`STAGE2_ASCENT`** | Tap `STAGE` (or auto-sep) | Pneumatic pop sound + crisp flash; Stage 1 detaches as a live Rapier3D rigidbody tumbling downward with smoke trail! Brief 0.6s coast -> Stage 2 vacuum engine ignites with wide violet-orange vacuum plume (~9–10s burn into space). | When Stage 2 fuel reaches `< 12%`, pulsing amber **`STAGE`** button appears for final capsule separation. | Auto-separates into orbit 2.5s after burnout if not tapped. |
| **`ORBIT`** | Tap `STAGE` (or auto-sep) | Stage 2 drifts backward gracefully in zero-G. Stage 3 capsule floats peacefully above curved sunlit Earth & stars. Gentle celebratory chime & twinkle. Swipe 360° to admire capsule & Earth! | Big glowing sky-blue **`LAND`** button (Earth + down-arrow icon). | Stays in orbit as long as the child wants to spin and look around. |
| **`REENTRY_DESCENT`** | Tap `LAND` | Short RCS retro-burn fires; capsule smoothly pitches heat-shield downward; plunges back into atmosphere with glowing golden-orange plasma cone & trailing sparks; decelerates smoothly as air thickens. | Once below re-entry heat peak (`~18 km` down to `~0.5 km`), big pulsing emerald/orange **`PARACHUTE`** button (parachute icon) appears! | **Safety Floor:** If not tapped by `~500 m`, parachutes auto-deploy smoothly so the capsule never crashes! |
| **`CHUTE_DESCENT` -> `LANDED`** | Tap `PARACHUTE` (or auto-deploy) | Nose cap pops off; drogue + 3 large orange-and-white parachutes blossom upward with smooth scale-in + realistic gentle pendulum sway; velocity slows softly to ~5 m/s; gentle ocean splashdown (or coastal pad touchdown) with water-ring particles, gentle floating bob, and happy fanfare! | Big glowing **`LAUNCH AGAIN`** button (refresh + rocket icon) to reset smoothly to launchpad. | Smooth instant reset on tap. |

---

## 5. Touch & Camera Contract

- **Center Lock:** Camera `target` smoothly tracks the active spacecraft's world center of mass on every frame (zero lag/jitter).
- **1-Finger Swipe:** Orbits azimuth (360° unconstrained) and polar angle (clamped above ground plane while on pad, full dramatic angles in flight/space!).
- **2-Finger Pinch:** Smoothly adjusts orbit radius (`minDistance` close enough to inspect engine bells/windows, `maxDistance` wide enough to see full rocket + exhaust plume + Earth horizon).
- **Subtle Launch Rumble:** Additive micro-shake during pad ignition and peak re-entry (never fighting user touch drag).
- **Button Isolation:** Pointer events on HUD buttons stop propagation so tapping `LAUNCH` / `STAGE` / `LAND` / `PARACHUTE` never jerks the camera.

---

## 6. Procedural Audio Design (Web Audio API)

Zero external MP3s required—synthesized cleanly on user's first tap (unlocking mobile `AudioContext`):
- **Countdown:** Crisp mission-control tones for `3`, `2`, `1`, and deeper liftoff horn at `0`.
- **Engine Roar:** Filtered brown/pink noise + low sub-bass oscillator modulated by thrust and altitude (thick bass rumble on pad -> muffled high-altitude whoosh in thin air -> silent subtle hum in vacuum).
- **Stage Separation:** Crisp pneumatic *clunk-psssht* burst.
- **Re-entry:** Warm wind roar + subtle plasma crackle.
- **Parachute Deploy:** Satisfying fabric *whoomp-snap* + calm ocean breeze.
- **Splashdown & Celebration:** Soft water splash + warm joyful 3-note chime.
