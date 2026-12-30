import type { FlightPhase, FlightSnapshot, PrimaryAction } from '../core/stateMachine';

export interface HudCallbacks {
  onPrimaryAction: () => void;
  onToggleMute: () => void;
}

const ICONS = {
  launch: `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M24 5C18 11 16 19 16 27H32C32 19 30 11 24 5Z" fill="currentColor"/>
    <circle cx="24" cy="18" r="3.6" fill="#18202c"/>
    <path d="M16 23L9 30V35L16 32V23Z" fill="currentColor" opacity="0.86"/>
    <path d="M32 23L39 30V35L32 32V23Z" fill="currentColor" opacity="0.86"/>
    <path d="M20 31H28L26.5 42L24 38.5L21.5 42L20 31Z" fill="#f2c47c"/>
  </svg>`,

  stage: `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M24 4L18 14V20H30V14L24 4Z" fill="currentColor"/>
    <path d="M17 29H31V41H17V29Z" fill="currentColor" opacity="0.68"/>
    <path d="M11 24.5H37" stroke="#f2cf8d" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="5 4"/>
    <path d="M24 22V14M20 17L24 13L28 17" stroke="#18202c" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  land: `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <circle cx="24" cy="30" r="13" fill="#234f7d" stroke="currentColor" stroke-width="2.5"/>
    <path d="M16 28C19 25 22 26 24 29C26 32 30 31 33 27" stroke="#6ea378" stroke-width="4" stroke-linecap="round"/>
    <path d="M24 5V21M17 15L24 22L31 15" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  parachute: `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M7 22C7 12.6 14.6 6 24 6C33.4 6 41 12.6 41 22H7Z" fill="currentColor"/>
    <path d="M16 22C16 12.6 19.5 6 24 6C28.5 6 32 12.6 32 22H16Z" fill="#c45c2c"/>
    <path d="M10 22L24 36M18 22L24 36M30 22L24 36M38 22L24 36" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M19 36H29L27 43H21L19 36Z" fill="#ebe7e0"/>
  </svg>`,

  reset: `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M36.5 24A12.5 12.5 0 1 1 32 14.2" stroke="currentColor" stroke-width="4.2" stroke-linecap="round"/>
    <path d="M33 7V16H24" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M24 18L20 26H28L24 18Z" fill="#f2c47c"/>
  </svg>`,

  soundOn: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M11 5L6 9H2V15H6L11 19V5Z" fill="currentColor"/>
    <path d="M15.5 8.5C16.8 9.8 16.8 14.2 15.5 15.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M18.8 5.5C21.5 8.5 21.5 15.5 18.8 18.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,

  soundOff: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M11 5L6 9H2V15H6L11 19V5Z" fill="currentColor" opacity="0.65"/>
    <path d="M16 9L22 15M22 9L16 15" stroke="#f87171" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`,

  phasePad: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3C9 7 8 11 8 16H16C16 11 15 7 12 3Z" fill="currentColor"/><path d="M6 20H18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  phaseSpace: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="#38bdf8"/><path d="M8 11C10 9 13 10 15 13" stroke="#4ade80" stroke-width="2.2" stroke-linecap="round"/><circle cx="19" cy="5" r="1.5" fill="#fde047"/></svg>`,
  phaseReentry: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4L7 14H17L12 4Z" fill="#f8fafc"/><path d="M5 15C7 19 17 19 19 15" stroke="#fb923c" stroke-width="3" stroke-linecap="round"/></svg>`,
  phaseChute: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12C4 7.5 7.5 4 12 4C16.5 4 20 7.5 20 12H4Z" fill="#fb923c"/><path d="M7 12L12 19L17 12" stroke="currentColor" stroke-width="1.8"/></svg>`,
};

const ACTION_CONFIG: Record<
  Exclude<PrimaryAction, null>,
  { label: string; icon: string; className: string; ariaLabel: string }
> = {
  LAUNCH: {
    label: 'LAUNCH',
    icon: ICONS.launch,
    className: 'action-btn--launch',
    ariaLabel: 'Launch rocket',
  },
  STAGE: {
    label: 'STAGE',
    icon: ICONS.stage,
    className: 'action-btn--stage',
    ariaLabel: 'Separate rocket stage',
  },
  LAND: {
    label: 'LAND',
    icon: ICONS.land,
    className: 'action-btn--land',
    ariaLabel: 'Return to Earth and land',
  },
  PARACHUTE: {
    label: 'PARACHUTE',
    icon: ICONS.parachute,
    className: 'action-btn--parachute',
    ariaLabel: 'Deploy parachutes',
  },
  RESET: {
    label: 'LAUNCH AGAIN',
    icon: ICONS.reset,
    className: 'action-btn--reset',
    ariaLabel: 'Launch again',
  },
};

export class Hud {
  private root: HTMLElement;
  private altitudeText: HTMLElement;
  private phaseIconEl: HTMLElement;
  private fuelBarFill: HTMLElement;
  private fuelBarWrap: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private countdownEl: HTMLElement;
  private actionBtn: HTMLButtonElement;
  private actionIconEl: HTMLElement;
  private actionLabelEl: HTMLElement;

  private lastAction: PrimaryAction = null;
  private lastDisabled = false;
  private lastCountdown: number | null = null;
  private lastPhaseIconKey = '';

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-status-pill" aria-label="Altitude indicator">
          <span class="hud-phase-icon"></span>
          <div class="hud-alt-stack">
            <span class="hud-alt-value">0 m</span>
            <div class="hud-fuel-track">
              <div class="hud-fuel-fill"></div>
            </div>
          </div>
        </div>
        <button type="button" class="hud-mute-btn" aria-label="Toggle sound" title="Toggle sound">
          ${ICONS.soundOn}
        </button>
      </div>

      <div class="hud-countdown" aria-live="polite"></div>

      <div class="hud-bottom">
        <button type="button" class="action-btn is-hidden" id="primary-action-btn">
          <span class="action-btn__icon"></span>
          <span class="action-btn__label"></span>
        </button>
      </div>
    `;

    this.altitudeText = this.root.querySelector('.hud-alt-value')!;
    this.phaseIconEl = this.root.querySelector('.hud-phase-icon')!;
    this.fuelBarWrap = this.root.querySelector('.hud-fuel-track')!;
    this.fuelBarFill = this.root.querySelector('.hud-fuel-fill')!;
    this.muteBtn = this.root.querySelector('.hud-mute-btn')!;
    this.countdownEl = this.root.querySelector('.hud-countdown')!;
    this.actionBtn = this.root.querySelector('#primary-action-btn')!;
    this.actionIconEl = this.root.querySelector('.action-btn__icon')!;
    this.actionLabelEl = this.root.querySelector('.action-btn__label')!;

    // Strictly isolate HUD touch/pointer events so tapping buttons NEVER jerks OrbitControls!
    const stopPropagation = (e: Event) => {
      e.stopPropagation();
    };
    for (const el of [this.actionBtn, this.muteBtn]) {
      el.addEventListener('pointerdown', stopPropagation);
      el.addEventListener('pointermove', stopPropagation);
      el.addEventListener('touchstart', stopPropagation, { passive: true });
      el.addEventListener('touchmove', stopPropagation, { passive: true });
    }

    this.actionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.actionBtn.disabled) return;
      callbacks.onPrimaryAction();
    });

    this.muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onToggleMute();
    });
  }

  public setMuted(muted: boolean): void {
    this.muteBtn.innerHTML = muted ? ICONS.soundOff : ICONS.soundOn;
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  private formatAltitude(meters: number): string {
    if (meters < 1000) {
      return `${Math.round(meters)} m`;
    }
    if (meters < 10_000) {
      return `${(meters / 1000).toFixed(1)} km`;
    }
    return `${Math.round(meters / 1000)} km`;
  }

  private getPhaseIconKey(phase: FlightPhase): 'pad' | 'space' | 'reentry' | 'chute' {
    switch (phase) {
      case 'ORBIT':
        return 'space';
      case 'REENTRY_DESCENT':
        return 'reentry';
      case 'CHUTE_DESCENT':
      case 'LANDED':
        return 'chute';
      default:
        return 'pad';
    }
  }

  public update(snapshot: FlightSnapshot): void {
    // 1. Compact altitude + phase badge
    this.altitudeText.textContent = this.formatAltitude(snapshot.altitudeMeters);

    const iconKey = this.getPhaseIconKey(snapshot.phase);
    if (iconKey !== this.lastPhaseIconKey) {
      this.lastPhaseIconKey = iconKey;
      this.phaseIconEl.innerHTML =
        iconKey === 'space'
          ? ICONS.phaseSpace
          : iconKey === 'reentry'
            ? ICONS.phaseReentry
            : iconKey === 'chute'
              ? ICONS.phaseChute
              : ICONS.phasePad;
    }

    // Mini visual fuel gauge during powered ascent
    if (snapshot.phase === 'STAGE1_ASCENT' || snapshot.phase === 'STAGE2_ASCENT') {
      this.fuelBarWrap.style.display = 'block';
      const ratio = snapshot.phase === 'STAGE1_ASCENT' ? snapshot.stage1FuelRatio : snapshot.stage2FuelRatio;
      this.fuelBarFill.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
      this.fuelBarFill.classList.toggle('is-low', ratio < 0.18);
    } else {
      this.fuelBarWrap.style.display = 'none';
    }

    // 2. Large translucent 3-2-1 countdown overlay
    if (snapshot.countdownDisplay !== this.lastCountdown) {
      this.lastCountdown = snapshot.countdownDisplay;
      if (snapshot.countdownDisplay === null) {
        this.countdownEl.classList.remove('is-visible', 'is-liftoff');
        this.countdownEl.textContent = '';
      } else {
        this.countdownEl.textContent =
          snapshot.countdownDisplay === 0 ? 'LIFTOFF!' : String(snapshot.countdownDisplay);
        this.countdownEl.classList.remove('is-visible', 'is-liftoff');
        // Force reflow to re-trigger crisp pop animation on each number
        void this.countdownEl.offsetWidth;
        this.countdownEl.classList.add('is-visible');
        if (snapshot.countdownDisplay === 0) {
          this.countdownEl.classList.add('is-liftoff');
        }
      }
    }

    // 3. Single oversized kid-proof primary action button
    if (
      snapshot.primaryAction !== this.lastAction ||
      snapshot.primaryActionDisabled !== this.lastDisabled
    ) {
      this.lastAction = snapshot.primaryAction;
      this.lastDisabled = snapshot.primaryActionDisabled;

      this.actionBtn.className = 'action-btn';
      if (!snapshot.primaryAction) {
        this.actionBtn.classList.add('is-hidden');
        this.actionBtn.disabled = true;
      } else {
        const cfg = ACTION_CONFIG[snapshot.primaryAction];
        this.actionBtn.classList.add(cfg.className);
        if (snapshot.primaryActionDisabled) {
          this.actionBtn.classList.add('is-igniting');
        }
        this.actionBtn.disabled = snapshot.primaryActionDisabled;
        this.actionBtn.setAttribute('aria-label', cfg.ariaLabel);
        this.actionBtn.dataset.action = snapshot.primaryAction;
        this.actionIconEl.innerHTML = cfg.icon;
        this.actionLabelEl.textContent = snapshot.primaryActionDisabled ? 'IGNITION' : cfg.label;
      }
    }
  }
}
