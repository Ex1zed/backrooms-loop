// Генерация уровня на сетке. Чистая логика, без Three.js — её можно тестировать в Node.
// Клетки: 0 — пол, 1 — стена, 2 — настоящий выход, 3 — ложная дверь (обе стоят в стене).

export const FLOOR = 0;
export const WALL = 1;
export const EXIT = 2;
export const DECOY = 3;

// Детерминированный генератор случайных чисел: один сид — один и тот же уровень.
export function makeRng(seed) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.int = (min, max) => min + Math.floor(rng() * (max - min + 1)); // включительно
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return rng;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export class Grid {
  constructor(w, h, fill = WALL) {
    this.w = w;
    this.h = h;
    this.cells = new Uint8Array(w * h).fill(fill);
  }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  get(x, y) { return this.inside(x, y) ? this.cells[y * this.w + x] : WALL; }
  set(x, y, v) { if (this.inside(x, y)) this.cells[y * this.w + x] = v; }
  isFloor(x, y) { return this.get(x, y) === FLOOR; }

  // Расстояния по шагам от точки до всех клеток пола (BFS). -1 — недостижимо.
  distances(sx, sy) {
    const dist = new Int32Array(this.w * this.h).fill(-1);
    const queue = [sx, sy];
    dist[sy * this.w + sx] = 0;
    for (let i = 0; i < queue.length; i += 2) {
      const x = queue[i], y = queue[i + 1];
      const d = dist[y * this.w + x];
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (this.isFloor(nx, ny) && dist[ny * this.w + nx] < 0) {
          dist[ny * this.w + nx] = d + 1;
          queue.push(nx, ny);
        }
      }
    }
    return dist;
  }

  floorCells() {
    const out = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) if (this.isFloor(x, y)) out.push([x, y]);
    return out;
  }
}

// Уровень 0: лабиринт + много выбитых стен (петли) + прямоугольные комнаты.
// Получается то самое «бесконечное» офисное пространство, а не узкий лабиринт.
export function generateLevel0(seed, size, opts = {}) {
  const { batteries: nBatteries = 5, notes: nNotes = 3, wallBreakChance = 0.3, decoyDoors = 0, entities = 1 } = opts;
  const rng = makeRng(seed);
  const g = new Grid(size, size, WALL);

  // 1. Лабиринт методом рекурсивного возврата по нечётным клеткам.
  const stack = [[1, 1]];
  g.set(1, 1, FLOOR);
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = DIRS
      .map(([dx, dy]) => [x + dx * 2, y + dy * 2, x + dx, y + dy])
      .filter(([nx, ny]) => nx > 0 && ny > 0 && nx < size - 1 && ny < size - 1 && g.get(nx, ny) === WALL);
    if (!options.length) { stack.pop(); continue; }
    const [nx, ny, mx, my] = rng.pick(options);
    g.set(mx, my, FLOOR);
    g.set(nx, ny, FLOOR);
    stack.push([nx, ny]);
  }

  // 2. Выбиваем часть внутренних стен — появляются петли, и лабиринт становится «залами».
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (g.get(x, y) !== WALL) continue;
      const horizontal = g.isFloor(x - 1, y) && g.isFloor(x + 1, y);
      const vertical = g.isFloor(x, y - 1) && g.isFloor(x, y + 1);
      if ((horizontal || vertical) && rng() < wallBreakChance) g.set(x, y, FLOOR);
    }
  }

  // 3. Комнаты: большие пустые прямоугольники, иногда с колонной в центре.
  const rooms = rng.int(Math.round(size / 6), Math.round(size / 4)); // число комнат растёт с размером уровня
  for (let i = 0; i < rooms; i++) {
    const w = rng.int(3, 6), h = rng.int(3, 6);
    const rx = rng.int(1, size - 1 - w), ry = rng.int(1, size - 1 - h);
    for (let y = ry; y < ry + h; y++) for (let x = rx; x < rx + w; x++) g.set(x, y, FLOOR);
    if (w >= 5 && h >= 5) g.set(rx + Math.floor(w / 2), ry + Math.floor(h / 2), WALL);
  }

  // 4. Внешняя рамка всегда стена.
  for (let i = 0; i < size; i++) {
    g.set(i, 0, WALL); g.set(i, size - 1, WALL);
    g.set(0, i, WALL); g.set(size - 1, i, WALL);
  }

  // 5. Оставляем только область, связанную со стартом (центр колонн мог что-то отрезать).
  const spawn = [1, 1];
  g.set(1, 1, FLOOR);
  const fromSpawn = g.distances(spawn[0], spawn[1]);
  for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === FLOOR && fromSpawn[i] < 0) g.cells[i] = WALL;

  // 6. Выход — дверь в стене рядом с самой дальней от старта клеткой.
  //    Сначала ищем у внешней стены — дверь в глухой стене выглядит естественнее.
  let far = spawn, farD = 0, maxD = 0;
  for (const [x, y] of g.floorCells()) {
    const d = fromSpawn[y * size + x];
    maxD = Math.max(maxD, d);
    if (d > farD && exitSpotNear(g, x, y, true)) { farD = d; far = [x, y]; }
  }
  if (farD < maxD * 0.7) { // у рамки нет ничего достаточно далёкого — берём любую стену
    for (const [x, y] of g.floorCells()) {
      const d = fromSpawn[y * size + x];
      if (d > farD && exitSpotNear(g, x, y, false)) { farD = d; far = [x, y]; }
    }
  }
  const exitDoor = exitSpotNear(g, far[0], far[1], true) || exitSpotNear(g, far[0], far[1], false);
  g.set(exitDoor.x, exitDoor.y, EXIT);

  // 7. Ключ — подальше и от старта, и от выхода, чтобы пришлось побродить.
  const fromExit = g.distances(far[0], far[1]);
  let key = spawn, keyScore = -1;
  for (const [x, y] of g.floorCells()) {
    const i = y * size + x;
    const score = Math.min(fromSpawn[i], fromExit[i] * 1.2);
    if (score > keyScore) { keyScore = score; key = [x, y]; }
  }

  // 8. Остальные предметы и точка появления сущности.
  const taken = new Set([`${spawn}`, `${key}`, `${far}`]);
  const randomFloor = (minDist) => {
    const cells = g.floorCells().filter(([x, y]) => fromSpawn[y * size + x] >= minDist && !taken.has(`${x},${y}`));
    const c = rng.pick(cells);
    taken.add(`${c}`);
    return c;
  };
  const batteries = Array.from({ length: nBatteries }, () => randomFloor(6));
  const notes = Array.from({ length: nNotes }, () => randomFloor(4));
  const entitySpawns = Array.from({ length: entities }, () => randomFloor(Math.floor(farD * 0.4)));

  // 9. Ложные двери: выглядят как выход, но не открываются. Разносим их подальше друг от друга,
  //    чтобы игроку пришлось обойти уровень, а не проверить все двери в одном зале.
  const doors = [exitDoor];
  const wallSpots = [];
  for (const [x, y] of g.floorCells()) {
    if (fromSpawn[y * size + x] < 12) continue;
    const spot = exitSpotNear(g, x, y, false);
    if (spot) wallSpots.push(spot);
  }
  for (let tries = 0; doors.length < decoyDoors + 1 && tries < 2000; tries++) {
    const s = rng.pick(wallSpots);
    if (doors.every((d) => Math.abs(d.x - s.x) + Math.abs(d.y - s.y) >= Math.floor(size / 4))) {
      g.set(s.x, s.y, DECOY);
      doors.push(s);
    }
  }
  const decoys = doors.slice(1);

  // Где висят лампы: примерно каждая третья клетка, по шахматному рисунку.
  const lamps = [];
  for (const [x, y] of g.floorCells()) if ((x % 3 === 1) && (y % 3 === 1)) lamps.push([x, y]);

  return { grid: g, spawn, exitDoor, decoys, exitApproach: far, key, batteries, notes, entitySpawns, lamps, seed };
}

// Есть ли рядом с клеткой пола стена, в которую можно врезать дверь.
function exitSpotNear(g, x, y, frameOnly) {
  for (const [dx, dy] of DIRS) {
    const wx = x + dx, wy = y + dy;
    if (g.get(wx, wy) !== WALL || !g.inside(wx, wy)) continue;
    if (frameOnly && !isFrame(g, wx, wy)) continue;
    return { x: wx, y: wy, dx: -dx, dy: -dy }; // dx/dy — куда «смотрит» дверь (в сторону пола)
  }
  return null;
}

function isFrame(g, x, y) { return x === 0 || y === 0 || x === g.w - 1 || y === g.h - 1; }
