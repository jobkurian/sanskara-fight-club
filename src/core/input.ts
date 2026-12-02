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

  constructor() {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (GAME_KEYS.has(e.code)) e.preventDefault();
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
    });
  }

  bindTouchControls(root: ParentNode = document): void {
    const buttons = root.querySelectorAll<HTMLElement>('[data-touch-action]');
    buttons.forEach((btn) => {
      const action = btn.dataset.touchAction as keyof InputState | undefined;
      if (!action) return;

      const setActive = (active: boolean, e: Event) => {
        e.preventDefault();
        if (active) {
          this.virtualDown.add(action);
          btn.classList.add('active');
        } else {
          this.virtualDown.delete(action);
          btn.classList.remove('active');
        }
      };

      btn.addEventListener('pointerdown', (e) => setActive(true, e));
      btn.addEventListener('pointerup', (e) => setActive(false, e));
      btn.addEventListener('pointercancel', (e) => setActive(false, e));
      btn.addEventListener('pointerleave', (e) => setActive(false, e));
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });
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
      jump: this.isDown('KeyW') || this.isDown('ArrowUp') || this.virtualDown.has('jump'),
      block: this.isDown('KeyS') || this.isDown('ArrowDown') || this.virtualDown.has('block'),
      punch: this.isDown('KeyJ') || this.virtualDown.has('punch'),
      kick: this.isDown('KeyK') || this.virtualDown.has('kick'),
      super: this.isDown('KeyL') || this.virtualDown.has('super'),
      dodge: this.isDown('Space') || this.virtualDown.has('dodge'),
    };
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
