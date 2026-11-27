// Поиск пути A* по сетке уровня. Диагонали разрешены, но без срезания углов стен.

const NEIGHBORS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

// Минимальная двоичная куча — чтобы A* не тормозил на больших уровнях.
class Heap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(node, priority) {
    const a = this.items;
    a.push([priority, node]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top[1];
  }
}

// Возвращает массив клеток [[x, y], ...] от start до goal (включительно) или null.
export function findPath(grid, sx, sy, gx, gy) {
  if (!grid.isFloor(gx, gy) || !grid.isFloor(sx, sy)) return null;
  const w = grid.w;
  const start = sy * w + sx, goal = gy * w + gx;
  const cost = new Float32Array(grid.w * grid.h).fill(Infinity);
  const from = new Int32Array(grid.w * grid.h).fill(-1);
  const heap = new Heap();
  const h = (x, y) => Math.hypot(x - gx, y - gy);

  cost[start] = 0;
  heap.push(start, h(sx, sy));
  while (heap.size) {
    const cur = heap.pop();
    if (cur === goal) break;
    const cx = cur % w, cy = (cur / w) | 0;
    for (const [dx, dy, step] of NEIGHBORS) {
      const nx = cx + dx, ny = cy + dy;
      if (!grid.isFloor(nx, ny)) continue;
      // диагональ только если обе соседние клетки свободны (иначе «прошёл сквозь угол»)
      if (dx && dy && (!grid.isFloor(cx + dx, cy) || !grid.isFloor(cx, cy + dy))) continue;
      const n = ny * w + nx;
      const c = cost[cur] + step;
      if (c < cost[n]) {
        cost[n] = c;
        from[n] = cur;
        heap.push(n, c + h(nx, ny));
      }
    }
  }
  if (from[goal] < 0 && goal !== start) return null;

  const path = [];
  for (let n = goal; n !== -1; n = from[n]) {
    path.push([n % w, (n / w) | 0]);
    if (n === start) break;
  }
  return path.reverse();
}

// Есть ли прямая видимость между двумя точками в мировых координатах (луч по сетке).
export function lineOfSight(grid, cellSize, ax, az, bx, bz) {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.ceil(dist / (cellSize * 0.25));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = Math.floor((ax + (bx - ax) * t) / cellSize);
    const y = Math.floor((az + (bz - az) * t) / cellSize);
    if (!grid.isFloor(x, y)) return false;
  }
  return true;
}
