// «Слухач» — сущность уровня 0. Слепой: находит игрока только по шуму.
// Машина состояний: патруль → проверка шума → погоня → обыск → патруль.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { findPath, lineOfSight } from './pathfinding.js';

const L = CONFIG.listener, N = CONFIG.noise, CELL = CONFIG.cellSize;
const toCell = (v) => Math.floor(v / CELL);
const cellCenter = (x, y) => new THREE.Vector3((x + 0.5) * CELL, 0, (y + 0.5) * CELL);

export class Listener {
  constructor(scene, rng) {
    this.rng = rng;
    this.mesh = makeBody();
    scene.add(this.mesh);
    this.pos = this.mesh.position;
    this.state = 'patrol';
    this.path = null;
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.lastHeard = new THREE.Vector3();
    this.sinceHeard = 0;
    this.searchTimer = 0;
    this.stepDist = 0;
    this.anim = 0;
    this.onSpotted = () => {};
  }

  spawn([x, y]) {
    this.pos.copy(cellCenter(x, y));
    this.state = 'patrol';
    this.path = null;
  }

  // Слышит ли сущность игрока прямо сейчас?
  #hears(player, grid) {
    if (player.noise <= 0) return false;
    let radius = player.noise * N.radiusPerLevel;
    if (!lineOfSight(grid, CELL, this.pos.x, this.pos.z, player.pos.x, player.pos.z)) radius *= N.throughWallFactor;
    return this.pos.distanceTo(player.pos) <= radius;
  }

  #goTo(grid, target) {
    const p = findPath(grid, toCell(this.pos.x), toCell(this.pos.z), toCell(target.x), toCell(target.z));
    this.path = p;
    this.pathIndex = 1;
    this.finalTarget = target.clone();
  }

  #randomCellNear(grid, cx, cy, minR, maxR) {
    for (let i = 0; i < 40; i++) {
      const x = cx + this.rng.int(-maxR, maxR), y = cy + this.rng.int(-maxR, maxR);
      if (Math.abs(x - cx) + Math.abs(y - cy) < minR) continue;
      if (grid.isFloor(x, y)) return cellCenter(x, y);
    }
    return cellCenter(cx, cy);
  }

  // Возвращает true, если игрок пойман.
  update(dt, player, grid, audio) {
    const dist = this.pos.distanceTo(player.pos);
    if (dist < L.catchDistance) return true;

    const heard = this.#hears(player, grid);
    if (heard) {
      this.lastHeard.copy(player.pos);
      this.sinceHeard = 0;
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.onSpotted();
        this.#goTo(grid, this.lastHeard);
      }
    } else {
      this.sinceHeard += dt;
    }

    let speed = L.patrolSpeed;
    switch (this.state) {
      case 'patrol':
        if (!this.path || this.pathIndex >= this.path.length) {
          this.#goTo(grid, this.#randomCellNear(grid, toCell(this.pos.x), toCell(this.pos.z), 5, 12));
        }
        break;

      case 'chase':
        speed = L.chaseSpeed;
        this.repathTimer -= dt;
        if (this.repathTimer <= 0) {
          this.repathTimer = L.repathInterval;
          this.#goTo(grid, this.lastHeard);
        }
        if (this.sinceHeard > L.loseInterestAfter) {
          this.state = 'search';
          this.searchTimer = L.searchTime;
          this.path = null;
        }
        break;

      case 'search':
        speed = L.investigateSpeed;
        this.searchTimer -= dt;
        if (!this.path || this.pathIndex >= this.path.length) {
          this.#goTo(grid, this.#randomCellNear(grid, toCell(this.lastHeard.x), toCell(this.lastHeard.z), 0, 3));
        }
        if (this.searchTimer <= 0) { this.state = 'patrol'; this.path = null; }
        break;
    }

    this.#followPath(dt, speed, grid);
    this.#animate(dt, speed, audio);

    // Громкость голоса зависит от состояния: в погоне его отлично слышно.
    const loud = this.state === 'chase' ? 0.9 : this.state === 'search' ? 0.5 : 0.3;
    audio.setEntity(this.pos, loud);
    return false;
  }

  #followPath(dt, speed, grid) {
    if (!this.path) return;
    let target;
    // В последней клетке пути идём прямо в точку цели, иначе — к центрам клеток.
    if (this.pathIndex >= this.path.length - 1 && this.finalTarget &&
        lineOfSight(grid, CELL, this.pos.x, this.pos.z, this.finalTarget.x, this.finalTarget.z)) {
      target = this.finalTarget;
    } else if (this.pathIndex < this.path.length) {
      const [x, y] = this.path[this.pathIndex];
      target = cellCenter(x, y);
    } else return;

    const to = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
    const d = to.length();
    const step = speed * dt;
    if (d <= step || d < 0.05) {
      this.pos.x = target.x; this.pos.z = target.z;
      this.pathIndex++;
      if (target === this.finalTarget) this.pathIndex = this.path.length;
    } else {
      to.multiplyScalar(step / d);
      this.pos.add(to);
      // плавно разворачиваемся по ходу движения
      const want = Math.atan2(to.x, to.z);
      let diff = want - this.mesh.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.mesh.rotation.y += diff * Math.min(1, dt * 6);
    }
    this.stepDist += Math.min(step, d);
  }

  #animate(dt, speed, audio) {
    this.anim += dt * speed * 2;
    const body = this.mesh.userData.body;
    const chase = this.state === 'chase';
    body.rotation.x = THREE.MathUtils.lerp(body.rotation.x, chase ? 0.35 : 0.12, dt * 3); // наклоняется вперёд в погоне
    body.position.y = Math.abs(Math.sin(this.anim)) * 0.05;
    this.mesh.userData.armL.rotation.x = Math.sin(this.anim) * (chase ? 0.6 : 0.2);
    this.mesh.userData.armR.rotation.x = -Math.sin(this.anim) * (chase ? 0.6 : 0.2);
    if (this.stepDist > 1.1) {
      this.stepDist = 0;
      audio.entityStep(this.pos, chase ? 0.9 : 0.4);
    }
  }
}

// Высокая худая фигура из примитивов: длинные руки, маленькая голова, матовая чернота.
function makeBody() {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x0a0907, roughness: 0.55, metalness: 0.1 });
  const body = new THREE.Group();
  root.add(body);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.95, 6, 10), mat);
  torso.position.y = 1.45;
  torso.scale.set(1, 1, 0.7);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), mat);
  head.scale.set(0.9, 1.35, 0.9);
  head.position.set(0, 2.17, 0.05);
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.85, 4, 8), mat);
  legL.position.set(-0.1, 0.5, 0);
  const legR = legL.clone();
  legR.position.x = 0.1;
  body.add(torso, head, legL, legR);

  // Руки висят ниже колен — главный «неправильный» силуэт.
  const makeArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.24, 1.88, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 1.25, 4, 8), mat);
    arm.position.y = -0.68;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.03), mat);
    hand.position.y = -1.42;
    pivot.add(arm, hand);
    body.add(pivot);
    return pivot;
  };
  root.userData = { body, armL: makeArm(-1), armR: makeArm(1) };
  return root;
}
