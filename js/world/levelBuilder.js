// Превращает сетку уровня в 3D-сцену: стены, пол, потолок, лампы, дверь, предметы.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { FLOOR } from './levelGen.js';
import { wallpaperTexture, carpetTexture, ceilingTexture, exitDoorTexture, noteTexture } from './textures.js';

const C = CONFIG.cellSize;
export const cellCenter = (x, y) => new THREE.Vector3((x + 0.5) * C, 0, (y + 0.5) * C);

export function buildLevel(scene, level, rng) {
  const { grid } = level;
  const root = new THREE.Group();
  scene.add(root);
  const H = CONFIG.wallHeight;
  const sizeM = grid.w * C;

  // Стены — одна InstancedMesh на все клетки-стены: быстро даже на слабой видеокарте.
  const wallCells = [];
  for (let y = 0; y < grid.h; y++)
    for (let x = 0; x < grid.w; x++) if (grid.get(x, y) !== FLOOR) wallCells.push([x, y]); // стены и клетки с дверями
  const wallMat = new THREE.MeshStandardMaterial({ map: wallpaperTexture(), roughness: 0.95 });
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(C, H, C), wallMat, wallCells.length);
  const m = new THREE.Matrix4();
  wallCells.forEach(([x, y], i) => {
    m.makeTranslation((x + 0.5) * C, H / 2, (y + 0.5) * C);
    walls.setMatrixAt(i, m);
  });
  root.add(walls);

  // Пол и потолок — по одной большой плоскости.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(sizeM, sizeM),
    new THREE.MeshStandardMaterial({ map: carpetTexture(sizeM / 4), roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(sizeM / 2, 0, sizeM / 2);
  root.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(sizeM, sizeM),
    new THREE.MeshStandardMaterial({ map: ceilingTexture(sizeM / 1.25), roughness: 1 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(sizeM / 2, H, sizeM / 2);
  root.add(ceiling);

  // Лампы — светящиеся панели. Настоящих источников света мало (пул вокруг игрока),
  // иначе браузер не потянет: каждый PointLight дорого стоит.
  const lampGeo = new THREE.BoxGeometry(1.2, 0.04, 0.6);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, level.lamps.length);
  const baseLampColor = new THREE.Color(0xfff3c4);
  const lamps = level.lamps.map(([x, y], i) => {
    const pos = new THREE.Vector3((x + 0.5) * C, H - 0.02, (y + 0.5) * C);
    m.makeTranslation(pos.x, pos.y, pos.z);
    lampMesh.setMatrixAt(i, m);
    lampMesh.setColorAt(i, baseLampColor);
    return {
      pos,
      flicker: rng() < CONFIG.level0.flickerChance, // мерцающая лампа
      dead: rng() < 0.06,                            // перегоревшая
      level: 1,                                      // текущая яркость 0..1
      phase: rng() * 100,
    };
  });
  lamps.forEach((l, i) => { if (l.dead) { l.level = 0; lampMesh.setColorAt(i, new THREE.Color(0x3a3524)); } });
  root.add(lampMesh);

  // Двери: настоящий выход и ложные. Выглядят одинаково — проверять придётся каждую.
  const doorTex = exitDoorTexture();
  const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.7, metalness: 0.3 });
  const doorGeo = new THREE.PlaneGeometry(1.1, 2.1);
  const doors = [level.exitDoor, ...level.decoys].map((d, i) => {
    const mesh = new THREE.Mesh(doorGeo, doorMat);
    mesh.position.set((d.x + 0.5 + d.dx * 0.505) * C, 1.05, (d.y + 0.5 + d.dy * 0.505) * C);
    mesh.rotation.y = Math.atan2(d.dx, d.dy);
    root.add(mesh);
    return { mesh, real: i === 0, tries: 0 };
  });

  // Предметы
  const items = [];
  const addItem = (type, [x, y], mesh, extra = {}) => {
    const p = cellCenter(x, y);
    // небольшой сдвиг от центра клетки — чтобы предметы не стояли «по линейке»
    p.x += (rng() - 0.5) * 0.8;
    p.z += (rng() - 0.5) * 0.8;
    mesh.position.set(p.x, mesh.position.y, p.z);
    mesh.rotation.y = rng() * Math.PI * 2;
    root.add(mesh);
    items.push({ type, mesh, taken: false, ...extra });
  };

  addItem('key', level.key, makeKey());
  level.batteries.forEach((c) => addItem('battery', c, makeBattery()));
  const noteTex = noteTexture();
  level.notes.forEach((c, i) => addItem('note', c, makeNote(noteTex), { noteIndex: i }));

  return {
    root,
    lamps,
    lampMesh,
    doors,
    items,
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        o.geometry?.dispose();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((mm) => { mm.map?.dispose(); mm.dispose(); });
      });
    },
  };
}

function makeKey() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xd6b04a, metalness: 0.9, roughness: 0.3, emissive: 0x3a2a05 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 8, 20), mat);
  ring.rotation.x = Math.PI / 2;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.025), mat);
  shaft.position.x = 0.13;
  const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.05), mat);
  tooth.position.set(0.19, 0, 0.03);
  g.add(ring, shaft, tooth);
  g.position.y = 0.03;
  return g;
}

function makeBattery() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.14, 12),
    new THREE.MeshStandardMaterial({ color: 0x2a5a8a, roughness: 0.5, emissive: 0x081828 }),
  );
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.015, 8),
    new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8, roughness: 0.3 }),
  );
  cap.position.y = 0.077;
  g.add(body, cap);
  g.rotation.z = Math.PI / 2; // лежит на боку
  g.position.y = 0.035;
  return wrapUpright(g);
}

// Заворачиваем, чтобы случайный поворот по Y не сбивал «лежачую» позу.
function wrapUpright(inner) {
  const outer = new THREE.Group();
  outer.add(inner);
  return outer;
}

function makeNote(tex) {
  const note = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.28),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 1, emissive: 0x1a1810 }),
  );
  note.rotation.x = -Math.PI / 2;
  note.position.y = 0.006;
  return wrapUpright(note);
}
