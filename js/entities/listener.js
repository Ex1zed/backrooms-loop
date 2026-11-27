// «Слухач» — сущность уровня 0. Слепой: находит игрока только по шуму.
// Машина состояний: патруль (с паузами «прислушивается») → погоня → обыск → патруль.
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
    this.parts = this.mesh.userData;
    this.pos = this.mesh.position;
    this.state = 'patrol';
    this.path = null;
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.lastHeard = new THREE.Vector3();
    this.sinceHeard = 0;
    this.searchTimer = 0;
    this.listenTimer = this.#nextListen();
    this.listenLeft = 0;
    this.stepDist = 0;
    this.anim = 0;
    this.twitch = 0;
    this.onSpotted = () => {};
  }

  #nextListen() { return L.listenPause[0] + this.rng() * (L.listenPause[1] - L.listenPause[0]); }

  spawn([x, y]) {
    this.pos.copy(cellCenter(x, y));
    this.parts.head.scale.set(1, 1, 1);
    this.state = 'patrol';
    this.path = null;
  }

  // Точка, куда смотрит игрок в момент поимки, — голова сущности.
  headPosition() {
    return this.parts.head.getWorldPosition(new THREE.Vector3());
  }

  // Слышит ли сущность игрока прямо сейчас?
  #hears(player, grid) {
    if (player.noise <= 0) return false;
    let radius = player.noise * N.radiusPerLevel;
    if (this.state === 'listen') radius *= 1.5; // замерев, слышит лучше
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
        this.onSpotted(this);
        this.#goTo(grid, this.lastHeard);
      }
    } else {
      this.sinceHeard += dt;
    }

    let speed = L.patrolSpeed;
    switch (this.state) {
      case 'patrol':
        // время от времени замирает и «слушает» — самый жуткий момент, когда он стоит рядом
        this.listenTimer -= dt;
        if (this.listenTimer <= 0) {
          this.state = 'listen';
          this.listenLeft = 2 + this.rng() * 2.5;
          break;
        }
        if (!this.path || this.pathIndex >= this.path.length) {
          this.#goTo(grid, this.#randomCellNear(grid, toCell(this.pos.x), toCell(this.pos.z), 6, 16));
        }
        break;

      case 'listen':
        speed = 0;
        this.listenLeft -= dt;
        if (this.listenLeft <= 0) { this.state = 'patrol'; this.listenTimer = this.#nextListen(); }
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
        if (this.searchTimer <= 0) { this.state = 'patrol'; this.path = null; this.listenTimer = this.#nextListen(); }
        break;
    }

    if (speed > 0) this.#followPath(dt, speed, grid);
    this.#animate(dt, speed, audio);

    // Громкость голоса: в погоне его отлично слышно, когда слушает — почти тишина.
    const loud = { chase: 1, search: 0.55, patrol: 0.3, listen: 0.12 }[this.state];
    audio.setEntity(this, this.pos, loud);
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
      const want = Math.atan2(to.x, to.z);
      let diff = want - this.mesh.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.mesh.rotation.y += diff * Math.min(1, dt * 6);
    }
    this.stepDist += Math.min(step, d);
  }

  // Анимация намеренно «неправильная»: рывки головы, дрожь, руки тянутся вперёд в погоне.
  #animate(dt, speed, audio) {
    const p = this.parts;
    const chase = this.state === 'chase';
    const listen = this.state === 'listen';
    this.anim += dt * Math.max(speed, 0.6) * 2;
    const k = Math.min(1, dt * 6);

    p.body.rotation.x = THREE.MathUtils.lerp(p.body.rotation.x, chase ? 0.45 : listen ? -0.05 : 0.15, k);
    p.body.position.y = speed > 0 ? Math.abs(Math.sin(this.anim)) * 0.06 : 0;

    // руки: в погоне вытянуты вперёд, при ходьбе болтаются
    const armTarget = chase ? -1.35 : 0;
    const swing = speed > 0 ? Math.sin(this.anim) * (chase ? 0.25 : 0.2) : 0;
    p.armL.rotation.x = THREE.MathUtils.lerp(p.armL.rotation.x, armTarget + swing, k);
    p.armR.rotation.x = THREE.MathUtils.lerp(p.armR.rotation.x, armTarget - swing, k);

    // голова: когда слушает — резко наклоняется вбок и поворачивается к звукам
    this.twitch -= dt;
    if (this.twitch <= 0) {
      this.twitch = listen ? 0.25 + this.rng() * 0.5 : 0.8 + this.rng() * 2.5;
      p.headTarget = {
        z: listen ? (this.rng() < 0.5 ? -0.7 : 0.7) : (this.rng() - 0.5) * 0.3,
        y: (this.rng() - 0.5) * (listen ? 1.6 : 0.5),
      };
    }
    const hk = listen ? 1 : Math.min(1, dt * 20); // голова дёргается почти мгновенно
    p.head.rotation.z += (p.headTarget.z - p.head.rotation.z) * hk;
    p.head.rotation.y += (p.headTarget.y - p.head.rotation.y) * hk;
    // мелкая дрожь всего тела
    p.body.rotation.z = (this.rng() - 0.5) * (chase ? 0.06 : 0.02);

    if (this.stepDist > (chase ? 1.4 : 1.1)) {
      this.stepDist = 0;
      audio.entityStep(this.pos, chase ? 1 : 0.4);
    }
  }
}

// Высокая худая фигура: чёрное тело, длинная шея, гладкая голова без лица.
function makeBody() {
  const root = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: 0x080706, roughness: 0.95, metalness: 0 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xa39c88, roughness: 0.9, emissive: 0x0a0907 });
  const hole = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const body = new THREE.Group();
  root.add(body);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 1.05, 6, 10), black);
  torso.position.y = 1.5;
  torso.scale.set(1, 1, 0.6);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.32, 8), black);
  neck.position.y = 2.2;
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.95, 4, 8), black);
  legL.position.set(-0.09, 0.52, 0);
  const legR = legL.clone();
  legR.position.x = 0.09;
  body.add(torso, neck, legL, legR);

  // Голова: вытянутый серо-бледный овал.
  const head = new THREE.Group();
  head.position.set(0, 2.42, 0.02);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skin);
  skull.scale.set(0.85, 1.55, 0.95);
  // Лица нет: гладкая кожа и маленькое тёмное отверстие там, где должен быть рот.
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), hole);
  mouth.scale.set(1, 1.5, 0.4);
  mouth.position.set(0, -0.07, 0.106);
  head.add(skull, mouth);
  body.add(head);

  // Руки ниже колен, с длинными пальцами.
  const makeArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.21, 2.0, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 1.35, 4, 8), black);
    arm.position.y = -0.72;
    pivot.add(arm);
    for (let f = -1; f <= 1; f++) {
      const finger = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.26, 5), black);
      finger.position.set(f * 0.022, -1.55, 0);
      finger.rotation.z = f * 0.12;
      pivot.add(finger);
    }
    body.add(pivot);
    return pivot;
  };
  root.userData = { body, head, armL: makeArm(-1), armR: makeArm(1), headTarget: { z: 0, y: 0 } };
  return root;
}
