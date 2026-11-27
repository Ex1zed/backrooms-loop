// Фонарик: прожектор, привязанный к камере, с батареей и мерцанием на низком заряде.
import * as THREE from 'three';
import { CONFIG } from '../config.js';

const F = CONFIG.flashlight;

export class Flashlight {
  constructor(camera) {
    this.light = new THREE.SpotLight(0xfff1d6, 0, F.distance, F.angle, 0.45, 1.6);
    this.light.position.set(0.18, -0.15, 0);   // чуть справа и снизу от глаз, как в руке
    this.light.target.position.set(0, -0.3, -5);
    camera.add(this.light);
    camera.add(this.light.target);
    this.on = false;
    this.battery = F.maxBattery;
    this.flickerTimer = 0;
  }

  toggle() {
    if (this.battery <= 0) return false;
    this.on = !this.on;
    return true;
  }

  addBattery(amount) {
    this.battery = Math.min(F.maxBattery, this.battery + amount);
  }

  update(dt) {
    if (this.on) {
      this.battery = Math.max(0, this.battery - F.drainPerSecond * dt);
      if (this.battery <= 0) this.on = false;
    }
    let intensity = this.on ? F.intensity : 0;
    // На низком заряде свет «спотыкается»: короткие провалы яркости.
    if (this.on && this.battery < F.flickerBelow) {
      this.flickerTimer -= dt;
      if (this.flickerTimer <= 0) this.flickerTimer = 0.05 + Math.random() * (this.battery / F.flickerBelow) * 1.5;
      if (this.flickerTimer < 0.08) intensity *= Math.random() * 0.3;
      intensity *= 0.55 + 0.45 * (this.battery / F.flickerBelow);
    }
    this.light.intensity = intensity;
  }
}
