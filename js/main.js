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
let listener = null;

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
};
window.game = game; // удобно смотреть в консоли браузера

function loadLevel(seed) {
  game.world?.dispose();
  if (listener) scene.remove(listener.mesh);

  const level = generateLevel0(seed, CONFIG.levelSize, CONFIG.items);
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

  listener = new Listener(scene, makeRng(seed + 17));
  listener.spawn(level.entitySpawn);
  listener.onSpotted = () => audio.stinger();
  game.listener = listener;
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
  check({ type: 'door' }, game.world.door.position, CONFIG.player.interactDistance + 0.3);
  return best;
}

const HINTS = { battery: 'E — подобрать батарейку', key: 'E — подобрать ключ', note: 'E — прочитать записку', door: 'E — открыть дверь' };

function interact(target) {
  if (target.type === 'door') {
    if (inventory.has('key')) { audio.pickup(); setState('won'); }
    else { audio.denied(); hud.say('Заперто. Нужен ключ.'); }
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
  // мерцание отдельных ламп
  lamps.forEach((l, i) => {
    if (l.dead || !l.flicker) return;
    const s = Math.sin(t * 13 + l.phase) + Math.sin(t * 31.7 + l.phase * 2);
    l.level = s > 1.2 ? 0.15 : Math.random() < 0.02 ? 0.3 : 1;
    lampMesh.setColorAt(i, lampColor.setRGB(1, 0.95, 0.77).multiplyScalar(0.25 + 0.75 * l.level));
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

  if (game.state === 'playing') {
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

      if (listener.update(dt, player, game.level.grid, audio)) {
        setState('dead');
      }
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
      const ec = [Math.floor(listener.pos.x / CONFIG.cellSize), Math.floor(listener.pos.z / CONFIG.cellSize)];
      s += x === pc[0] && y === pc[1] ? '@' : x === ec[0] && y === ec[1] ? 'M' : g.isFloor(x, y) ? '.' : g.get(x, y) === 2 ? 'E' : '#';
    }
    s += '\n';
  }
  console.log(s);
};
game.player = player;
game.flashlight = flashlight;
game.inventory = inventory;
