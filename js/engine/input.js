// Клавиатура и мышь. Клавиши читаем по e.code — так управление работает
// и при русской раскладке (KeyW остаётся KeyW, даже если на клавише «Ц»).

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();     // зажатые сейчас клавиши
    this.pressed = new Set();  // нажатые в этом кадре (для одиночных действий: F, E, Tab)
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.onLockChange = () => {};

    addEventListener('keydown', (e) => {
      // Tab и Ctrl не должны уводить фокус или включать сочетания браузера
      if (['Tab', 'ControlLeft', 'ControlRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear()); // окно потеряло фокус — отпускаем всё

    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.down.clear();
      this.onLockChange(this.locked);
    });
  }

  lock() { this.canvas.requestPointerLock?.(); }

  isDown(...codes) { return codes.some((c) => this.down.has(c)); }
  wasPressed(...codes) { return codes.some((c) => this.pressed.has(c)); }

  // Вызывается в конце каждого кадра.
  endFrame() {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
