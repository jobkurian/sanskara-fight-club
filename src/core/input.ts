import type { InputState } from '../game/types';

const GAME_KEYS = new Set([
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
  'KeyJ',
  'KeyK',
  'KeyL',
  'Space',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Escape',
  'Enter',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
]);

/**
 * Keyboard input bound on the window, so the game never needs a click to focus.
 * Holds are read for movement/block; fight.ts edge-detects the action keys.
 */
export class Input {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly virtualDown = new Set<keyof InputState>();
  private readonly pointerActions = new Map<number, { action: keyof InputState; btn: HTMLElement }>();
  public captureKeys = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const onButton = target?.closest('button, a') !== null;
      if (GAME_KEYS.has(e.code) && (this.captureKeys || (!onButton && e.code !== 'Tab'))) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.pressed.clear();
      this.virtualDown.clear();
      this.pointerActions.clear();
    });
  }

  private syncVirtualDown(): void {
    this.virtualDown.clear();
    for (const entry of this.pointerActions.values()) {
      this.virtualDown.add(entry.action);
    }
  }

  bindTouchControls(root: ParentNode = document): void {
    const buttons = root.querySelectorAll<HTMLElement>('[data-touch-action]');
    const releasePointer = (pointerId: number) => {
      const prev = this.pointerActions.get(pointerId);
      if (prev) {
        prev.btn.classList.remove('active');
        this.pointerActions.delete(pointerId);
        this.syncVirtualDown();
      }
    };

    buttons.forEach((btn) => {
      const action = btn.dataset.touchAction as keyof InputState | undefined;
      if (!action) return;

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          if (btn.hasPointerCapture?.(e.pointerId)) btn.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const prev = this.pointerActions.get(e.pointerId);
        if (prev && prev.btn !== btn) prev.btn.classList.remove('active');
        btn.classList.add('active');
        this.pointerActions.set(e.pointerId, { action, btn });
        this.syncVirtualDown();
      });
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.pointerActions.has(e.pointerId)) return;
      const elUnder = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-touch-action]');
      const prev = this.pointerActions.get(e.pointerId)!;
      if (!elUnder) {
        releasePointer(e.pointerId);
        return;
      }
      const nextAction = elUnder.dataset.touchAction as keyof InputState | undefined;
      if (nextAction && (elUnder !== prev.btn || nextAction !== prev.action)) {
        prev.btn.classList.remove('active');
        elUnder.classList.add('active');
        this.pointerActions.set(e.pointerId, { action: nextAction, btn: elUnder });
        this.syncVirtualDown();
      }
    });
    window.addEventListener('pointerup', (e) => releasePointer(e.pointerId));
    window.addEventListener('pointercancel', (e) => releasePointer(e.pointerId));
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  playerInput(): InputState {
    return {
      left: this.isDown('KeyA') || this.isDown('ArrowLeft') || this.virtualDown.has('left'),
      right: this.isDown('KeyD') || this.isDown('ArrowRight') || this.virtualDown.has('right'),
      jump: this.isDown('KeyW') || this.wasPressed('KeyW') || this.isDown('ArrowUp') || this.wasPressed('ArrowUp') || this.virtualDown.has('jump'),
      block: this.isDown('KeyS') || this.isDown('ArrowDown') || this.virtualDown.has('block'),
      punch: this.isDown('KeyJ') || this.wasPressed('KeyJ') || this.virtualDown.has('punch'),
      kick: this.isDown('KeyK') || this.wasPressed('KeyK') || this.virtualDown.has('kick'),
      super: this.isDown('KeyL') || this.wasPressed('KeyL') || this.virtualDown.has('super'),
      dodge: this.isDown('Space') || this.wasPressed('Space') || this.virtualDown.has('dodge'),
    };
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
