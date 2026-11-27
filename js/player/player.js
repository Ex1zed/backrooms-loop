// Игрок: обзор мышью, движение с коллизиями, бег/присед, выносливость и шум.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { FLOOR } from '../world/levelGen.js';

const P = CONFIG.player, S = CONFIG.stamina, N = CONFIG.noise;
const CELL = CONFIG.cellSize;

export class Player {
  constructor(camera) {
    this.camera = camera;
    camera.rotation.order = 'YXZ'; // сначала поворот по горизонтали, потом наклон головы
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = P.eyeHeight;
    this.stamina = S.max;
    this.exhausted = false;   // одышка: бег недоступен, пока не отдышишься
    this.restTimer = 0;
    this.noise = 0;           // текущий уровень шума (см. CONFIG.noise)
    this.moving = false;
    this.running = false;
    this.crouching = false;
    this.stepDist = 0;
    this.bob = 0;
    this.onStep = () => {};
    this.onBreath = () => {};
    this.breathTimer = 0;
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.pitch = 0;
    this.stamina = S.max;
    this.exhausted = false;
  }

  update(dt, input, grid) {
    // Обзор
    this.yaw -= input.mouseDX * P.mouseSensitivity;
    this.pitch -= input.mouseDY * P.mouseSensitivity;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch));

    // Направление движения в плоскости пола
    const fwd = (input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (input.isDown('KeyS', 'ArrowDown') ? 1 : 0);
    const side = (input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    const dir = new THREE.Vector3(side, 0, -fwd);
    this.moving = dir.lengthSq() > 0;
    if (this.moving) dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);

    this.crouching = input.isDown('KeyC', 'ControlLeft', 'ControlRight');
    const wantsRun = input.isDown('ShiftLeft', 'ShiftRight') && this.moving && !this.crouching && fwd >= 0;
    this.running = wantsRun && !this.exhausted;

    // Выносливость
    if (this.running) {
      this.stamina = Math.max(0, this.stamina - S.runCost * dt);
      this.restTimer = 0;
      if (this.stamina <= 0) this.exhausted = true;
    } else {
      this.restTimer += dt;
      if (this.restTimer > S.regenDelay) this.stamina = Math.min(S.max, this.stamina + S.regen * dt);
      if (this.exhausted && this.stamina >= S.recoverAt) this.exhausted = false;
    }

    let speed = P.walkSpeed;
    if (this.crouching) speed = P.crouchSpeed;
    else if (this.running) speed = P.runSpeed;
    else if (this.exhausted) speed = P.exhaustedSpeed;

    // Движение по осям отдельно — так игрок «скользит» вдоль стен, а не залипает.
    if (this.moving) {
      this.#moveAxis(grid, dir.x * speed * dt, 0);
      this.#moveAxis(grid, 0, dir.z * speed * dt);
    }

    // Шум: стоишь — тихо; одышка шумит даже на месте.
    let noise = 0;
    if (this.moving) noise = this.crouching ? N.crouch : this.running ? N.run : N.walk;
    if (this.exhausted) noise = Math.max(noise, N.exhausted);
    this.noise = noise;

    // Шаги и покачивание головы
    if (this.moving) {
      this.stepDist += speed * dt;
      this.bob += speed * dt * 2.2;
      const stride = this.running ? 0.95 : this.crouching ? 0.55 : 0.75;
      if (this.stepDist >= stride) {
        this.stepDist = 0;
        this.onStep(this.crouching ? 0.25 : this.running ? 1 : 0.55);
      }
    }
    if (this.exhausted) {
      this.breathTimer -= dt;
      if (this.breathTimer <= 0) { this.breathTimer = 0.9; this.onBreath(1); }
    }

    // Высота глаз плавно меняется при приседе
    const targetEye = this.crouching ? P.crouchHeight : P.eyeHeight;
    this.eye += (targetEye - this.eye) * Math.min(1, dt * 10);
    const bobAmp = this.moving ? (this.running ? 0.06 : 0.03) : 0;

    this.camera.position.set(this.pos.x, this.eye + Math.sin(this.bob) * bobAmp, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  // Сдвиг по одной оси + выталкивание из стен (круг против квадратов клеток).
  #moveAxis(grid, dx, dz) {
    this.pos.x += dx;
    this.pos.z += dz;
    const r = P.radius;
    const cx = Math.floor(this.pos.x / CELL), cz = Math.floor(this.pos.z / CELL);
    for (let y = cz - 1; y <= cz + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (grid.get(x, y) === FLOOR) continue;
        // ближайшая к игроку точка квадрата клетки
        const nx = Math.max(x * CELL, Math.min(this.pos.x, (x + 1) * CELL));
        const nz = Math.max(y * CELL, Math.min(this.pos.z, (y + 1) * CELL));
        const ox = this.pos.x - nx, oz = this.pos.z - nz;
        const d2 = ox * ox + oz * oz;
        if (d2 < r * r) {
          const d = Math.sqrt(d2) || 0.0001;
          this.pos.x += (ox / d) * (r - d);
          this.pos.z += (oz / d) * (r - d);
        }
      }
    }
  }

  // Направление взгляда (для подбора предметов).
  lookDir() {
    return new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation);
  }
}
