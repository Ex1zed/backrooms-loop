// Точка входа: сцена, игровой цикл, состояния игры и взаимодействие частей.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { generateLevel0, makeRng } from './world/levelGen.js';
import { buildLevel, cellCenter } from './world/levelBuilder.js';
import { Input } from './engine/input.js';
import { Audio } from './engine/audio.js';
import { Player } from './player/player.js';
import { Flashlight } from './player/flashlight.js';
import { Listener } from './entities/listener.js';
import { Inventory } from './game/inventory.js';
import { Hud } from './game/hud.js';
import { NOTES } from './game/notes.js';

const DEBUG = new URLSearchParams(location.search).has('debug'); // ?debug — играть без захвата мыши (для тестов)
const L0 = CONFIG.level0;

// ---------- Рендер ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); // Retina в полном разрешении слишком дорогая
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(L0.fogColor);
scene.fog = new THREE.Fog(L0.fogColor, L0.fogNear, L0.fogFar);

const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 80);
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xfff0b8, 0x4a3d18, L0.ambient));

// Пул настоящих источников света: ставим их в ближайшие к игроку лампы.
const lightPool = Array.from({ length: L0.lightPool }, () => {
  const l = new THREE.PointLight(0xffe6a0, 0, 10, 1.6);
  scene.add(l);
  return l;
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- Системы ----------
const input = new Input(canvas);
const audio = new Audio();
const hud = new Hud();
const player = new Player(camera);
const flashlight = new Flashlight(camera);
const inventory = new Inventory();
let listeners = [];
const dangerEl = document.getElementById('danger');
const blackoutEl = document.getElementById('blackout');
const hudEl = document.getElementById('hud');

player.onStep = (loud) => audio.footstep(loud);
player.onBreath = (s) => audio.breath(s);

// ---------- Состояние игры ----------
const game = {
  state: 'menu', // menu | playing | paused | dead | won
  seed: 1 + Math.floor(Math.random() * 1e6),
  level: null,
  world: null,
  notesRead: [],
  lightTimer: 0,
  heartTimer: 0,
  dying: null, // сцена поимки: { t, entity }
};
window.game = game; // удобно смотреть в консоли браузера

function loadLevel(seed) {
  game.world?.dispose();
  listeners.forEach((l) => scene.remove(l.mesh));
  audio.clearVoices();

  const level = generateLevel0(seed, CONFIG.levelSize, {
    ...CONFIG.items,
    wallBreakChance: CONFIG.wallBreakChance,
    decoyDoors: CONFIG.decoyDoors,
    entities: CONFIG.listener.count,
  });
  const rng = makeRng(seed ^ 0x9e3779b9);
  game.level = level;
  game.world = buildLevel(scene, level, rng);

  // Старт: смотрим в сторону ближайшего открытого прохода.
  const [sx, sy] = level.spawn;
  const open = [[1, 0], [0, 1], [-1, 0], [0, -1]].find(([dx, dy]) => level.grid.isFloor(sx + dx, sy + dy)) || [1, 0];
  const p = cellCenter(sx, sy);
  player.spawn(p.x, p.z, Math.atan2(-open[0], -open[1]));

  flashlight.battery = CONFIG.flashlight.maxBattery * 0.6; // стартуем не с полным зарядом — батарейки ценны
  flashlight.on = false;
  inventory.clear();
  game.notesRead = [];

  listeners = level.entitySpawns.map((cell, i) => {
    const l = new Listener(scene, makeRng(seed + 17 + i * 101));
    l.spawn(cell);
    l.onSpotted = () => { audio.stinger(); game.shake = 0.6; };
    return l;
  });
  game.listeners = listeners;
  game.listener = listeners[0];
  game.dying = null;
  hudEl.style.opacity = 1;
  blackoutEl.style.opacity = 0;
  dangerEl.style.opacity = 0;
  camera.fov = 75;
  camera.updateProjectionMatrix();
}

function setState(state) {
  game.state = state;
  hud.show(state === 'playing' ? null : state);
  audio.setMasterMuffled(state !== 'playing');
  if (state !== 'playing' && document.pointerLockElement) document.exitPointerLock();
  if (state !== 'playing') { hud.setJournal(false); }
}

function startPlaying() {
  audio.init();
  setState('playing');
  if (!DEBUG) input.lock();
}

// Кнопки экранов
document.getElementById('start').onclick = () => { loadLevel(game.seed); startPlaying(); hud.say('Где я?', 3); };
document.getElementById('resume').onclick = () => startPlaying();
document.getElementById('retry').onclick = () => { loadLevel(game.seed); startPlaying(); hud.say('Опять этот гул.', 3); };
document.getElementById('again').onclick = () => { game.seed = 1 + Math.floor(Math.random() * 1e6); loadLevel(game.seed); startPlaying(); };

// Потеря захвата мыши (Esc) = пауза. Клик по игре во время паузы — продолжить.
input.onLockChange = (locked) => { if (!locked && game.state === 'playing' && !DEBUG) setState('paused'); };
canvas.addEventListener('click', () => { if (game.state === 'paused') startPlaying(); });

// ---------- Взаимодействие ----------
// Что сейчас под рукой: ближайший предмет в направлении взгляда или дверь.
function findInteractable() {
  const look = player.lookDir();
  const look2 = new THREE.Vector2(look.x, look.z).normalize();
  let best = null, bestScore = 0.7;
  const check = (obj, pos, maxDist) => {
    const dx = pos.x - player.pos.x, dz = pos.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > maxDist) return;
    const dot = d < 0.35 ? 1 : (dx * look2.x + dz * look2.y) / d;
    if (dot > bestScore) { bestScore = dot; best = obj; }
  };
  for (const item of game.world.items) if (!item.taken) check(item, item.mesh.position, CONFIG.player.interactDistance);
  for (const door of game.world.doors) check({ type: 'door', door }, door.mesh.position, CONFIG.player.interactDistance + 0.3);
  return best;
}

const HINTS = { battery: 'E — подобрать батарейку', key: 'E — подобрать ключ', note: 'E — прочитать записку', door: 'E — открыть дверь' };

function interact(target) {
  if (target.type === 'door') {
    const door = target.door;
    if (door.real) {
      if (inventory.has('key')) { audio.pickup(); setState('won'); }
      else { audio.denied(); hud.say('Заперто. Нужен ключ.'); }
      return;
    }
    // Ложная дверь. Первый раз — просто заперто, дальше — с той стороны начинают отвечать.
    audio.denied();
    door.tries++;
    const lines = inventory.has('key')
      ? ['Ключ не подходит.', 'Ключ не входит в скважину.']
      : ['Заперто.', 'Ручка не поворачивается.'];
    if (door.tries >= 2 || Math.random() < 0.35) {
      audio.knock(2 + Math.floor(Math.random() * 3));
      hud.say(rngLine(['С той стороны постучали в ответ.', 'Кто-то держит ручку с той стороны.', 'За дверью тот же гул.']), 3);
    } else hud.say(rngLine(lines));
    return;
  }
  target.taken = true;
  target.mesh.visible = false;
  if (target.type === 'note') {
    const text = NOTES.level0[target.noteIndex % NOTES.level0.length];
    game.notesRead.push(text);
    hud.showNote(text);
    audio.click();
    return;
  }
  if (!inventory.add(target.type)) { target.taken = false; target.mesh.visible = true; hud.say('Руки заняты.'); return; }
  audio.pickup();
  hud.say(target.type === 'key' ? 'Ключ. Теперь найди дверь.' : 'Батарейка. Нажми цифру слота, чтобы вставить.');
}

const rngLine = (arr) => arr[Math.floor(Math.random() * arr.length)];

function useSlot(i) {
  const type = inventory.typeAt(i);
  if (type === 'battery') {
    if (flashlight.battery >= CONFIG.flashlight.maxBattery - 1) { hud.say('Фонарик и так заряжен.'); return; }
    inventory.remove('battery');
    flashlight.addBattery(CONFIG.flashlight.batteryPickup);
    audio.click();
    hud.say('Свежая батарейка.');
  } else if (type === 'key') hud.say('Ключ от двери с табличкой EXIT.');
}

// ---------- Лампы ----------
const lampColor = new THREE.Color();
function updateLamps(dt, t) {
  const { lamps, lampMesh } = game.world;
  // Мерцание: обычные «мигалки» + все лампы рядом со Слухачом. Чем он ближе — тем темнее.
  const R = CONFIG.listener.lampKillRadius;
  lamps.forEach((l, i) => {
    if (l.dead) return;
    let near = Infinity;
    for (const e of listeners) near = Math.min(near, Math.hypot(l.pos.x - e.pos.x, l.pos.z - e.pos.z));
    if (near < R) {
      const c = near / R; // 0 — он прямо под лампой, 1 — на краю радиуса
      l.level = Math.random() < 0.15 + 0.6 * (1 - c) ? 0.02 : 0.3 + 0.7 * c * Math.random();
      l.disturbed = true;
    } else if (l.flicker) {
      const s = Math.sin(t * 13 + l.phase) + Math.sin(t * 31.7 + l.phase * 2);
      l.level = s > 1.2 ? 0.15 : Math.random() < 0.02 ? 0.3 : 1;
    } else if (l.disturbed) {
      l.level = 1;
      l.disturbed = false;
    } else return;
    lampMesh.setColorAt(i, lampColor.setRGB(1, 0.95, 0.77).multiplyScalar(0.2 + 0.8 * l.level));
  });
  if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;

  // раз в 0.2 с пересаживаем пул источников в ближайшие живые лампы
  game.lightTimer -= dt;
  if (game.lightTimer <= 0) {
    game.lightTimer = 0.2;
    game.nearLamps = lamps
      .filter((l) => !l.dead)
      .map((l) => ({ l, d: l.pos.distanceToSquared(player.pos) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, lightPool.length)
      .map((x) => x.l);
  }
  let nearest = Infinity;
  lightPool.forEach((light, i) => {
    const l = game.nearLamps?.[i];
    if (!l) { light.intensity = 0; return; }
    light.position.copy(l.pos).y -= 0.15;
    light.intensity = 7 * l.level;
    nearest = Math.min(nearest, Math.hypot(l.pos.x - player.pos.x, l.pos.z - player.pos.z));
  });
  audio.setHum(Math.max(0, 1 - nearest / 6));
}

// ---------- Страх: сердцебиение, красная виньетка, тряска ----------
function updateDread(dt) {
  let nearest = Infinity, chasing = false;
  for (const l of listeners) {
    const d = l.pos.distanceTo(player.pos);
    nearest = Math.min(nearest, d);
    if (l.state === 'chase') chasing = true;
  }
  const R = CONFIG.listener.heartbeatRadius;
  const fear = Math.max(0, 1 - nearest / R) * (chasing ? 1 : 0.7); // 0..1

  // сердце бьётся чаще, когда он ближе
  if (fear > 0) {
    game.heartTimer -= dt;
    if (game.heartTimer <= 0) {
      game.heartTimer = 1.15 - 0.75 * fear;
      audio.heartbeat(0.35 + 0.65 * fear);
    }
  }
  dangerEl.style.opacity = (chasing ? 0.35 : 0) + fear * 0.45;

  // в погоне картинка «сужается» и дрожит
  game.shake = Math.max(0, (game.shake || 0) - dt);
  const targetFov = 75 - (chasing ? 6 * fear : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
  const shake = game.shake * 0.04 + (chasing ? 0.006 * fear : 0);
  if (shake > 0) {
    camera.rotation.x += (Math.random() - 0.5) * shake;
    camera.rotation.y += (Math.random() - 0.5) * shake;
  }
}

// ---------- Сцена поимки: секунда лицом к лицу, затем темнота ----------
function startDying(entity) {
  game.state = 'dying';
  hud.setHint('');
  hud.hideNote();
  // он остаётся с той стороны, откуда пришёл (там точно нет стены), и встаёт вплотную
  const dir = new THREE.Vector3(entity.pos.x - player.pos.x, 0, entity.pos.z - player.pos.z);
  if (dir.lengthSq() < 1e-4) dir.copy(player.lookDir()).setY(0);
  dir.normalize();
  entity.pos.set(player.pos.x + dir.x * 0.8, 0, player.pos.z + dir.z * 0.8);
  entity.mesh.rotation.y = Math.atan2(-dir.x, -dir.z);
  // он «склоняется» к игроку: опускаем фигуру так, чтобы лицо оказалось на уровне глаз
  entity.mesh.position.y = player.eye - 2.42;
  entity.parts.body.rotation.x = 0;
  entity.parts.head.rotation.set(0, 0, 0.35);
  entity.parts.armL.rotation.x = entity.parts.armR.rotation.x = -1.1;
  game.dying = { t: 0, entity };
  flashlight.on = false; // фонарик гаснет — лицо видно только в мигающем свете ламп
  hud.message.classList.remove('show');
  audio.deathBurst();
  audio.setMasterMuffled(true);
  dangerEl.style.opacity = 1;
  hudEl.style.opacity = 0; // в момент поимки — никакого интерфейса
}

function updateDying(dt) {
  const d = game.dying;
  d.t += dt;
  const head = d.entity.headPosition();
  camera.position.y += (player.eye - 0.1 - camera.position.y) * Math.min(1, dt * 4);
  // камера рывком поворачивается к лицу
  const m = new THREE.Matrix4().lookAt(camera.position, head, camera.up);
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  camera.quaternion.slerp(q, Math.min(1, dt * 14));
  camera.rotation.z += (Math.random() - 0.5) * 0.08;
  camera.fov += (50 - camera.fov) * Math.min(1, dt * 5);
  camera.updateProjectionMatrix();
  d.entity.parts.head.rotation.z = 0.35 + (Math.random() - 0.5) * 0.25;
  d.entity.parts.head.scale.y = 1 + Math.random() * 0.25; // голова «дышит» рывками
  // свет вокруг бьётся в конвульсиях
  lightPool.forEach((l) => { l.intensity = Math.random() < 0.5 ? 0 : 3 + Math.random() * 4; });
  flashlight.light.intensity = Math.random() < 0.2 ? 6 : 0;
  blackoutEl.style.opacity = Math.max(0, (d.t - 0.7) / 0.5);
  if (d.t > 1.3) setState('dead');
}

// ---------- Зерно плёнки ----------
const grain = document.getElementById('grain');
grain.width = grain.height = 160;
const gctx = grain.getContext('2d');
const gimg = gctx.createImageData(160, 160);
function updateGrain() {
  const d = gimg.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.random() * 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  gctx.putImageData(gimg, 0, 0);
}

// ---------- Игровой цикл ----------
let last = performance.now(), frame = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000); // не больше 50 мс за кадр, чтобы не «телепортироваться» после лага
  last = now;
  const t = now / 1000;
  if (frame++ % 2 === 0) updateGrain();

  if (game.state === 'dying') updateDying(dt);
  else if (game.state === 'playing') {
    if (hud.noteOpen) {
      if (input.wasPressed('KeyE', 'Escape')) hud.hideNote();
    } else {
      player.update(dt, input, game.level.grid);
      if (input.wasPressed('KeyF') && flashlight.toggle()) audio.click();
      else if (input.wasPressed('KeyF')) hud.say('Батарея села.');
      for (let i = 0; i < 6; i++) if (input.wasPressed(`Digit${i + 1}`)) useSlot(i);

      const target = findInteractable();
      hud.setHint(target ? HINTS[target.type] : '');
      if (target && input.wasPressed('KeyE')) interact(target);

      for (const l of listeners) {
        if (l.update(dt, player, game.level.grid, audio)) { startDying(l); break; }
      }
      updateDread(dt);
    }
    hud.setJournal(input.isDown('Tab'), game.notesRead);
    flashlight.update(dt);
    updateLamps(dt, t);
    // предметы слегка поблёскивают, чтобы их можно было заметить
    for (const item of game.world.items) if (!item.taken && item.type === 'key') item.mesh.rotation.y += dt * 0.8;
    audio.updateListener(camera);
    hud.update(dt, { flashlight, player, inventory });
  }

  if (game.world) renderer.render(scene, camera);
  input.endFrame();
}
requestAnimationFrame(tick);

// Для отладки: показать уровень сверху (в консоли: game.debugMap())
game.debugMap = () => {
  const g = game.level.grid;
  let s = '';
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const pc = [Math.floor(player.pos.x / CONFIG.cellSize), Math.floor(player.pos.z / CONFIG.cellSize)];
      const isEntity = listeners.some((l) => Math.floor(l.pos.x / CONFIG.cellSize) === x && Math.floor(l.pos.z / CONFIG.cellSize) === y);
      s += x === pc[0] && y === pc[1] ? '@' : isEntity ? 'M' : g.isFloor(x, y) ? '.' : g.get(x, y) === 2 ? 'E' : g.get(x, y) === 3 ? 'D' : '#';
    }
    s += '\n';
  }
  console.log(s);
};
game.player = player;
game.flashlight = flashlight;
game.inventory = inventory;
