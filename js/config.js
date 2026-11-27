// Все числа баланса в одном месте. Меняй здесь — код трогать не нужно.

export const CONFIG = {
  // Мир
  cellSize: 2,          // размер клетки сетки, м
  wallHeight: 2.8,      // высота стен, м
  levelSize: 61,        // клеток по стороне (нечётное число) — 61 × 2 м ≈ 120 м
  wallBreakChance: 0.24, // доля выбитых стен лабиринта: больше — открытее, меньше — запутаннее
  decoyDoors: 6,        // сколько одинаковых дверей EXIT; открывается только одна

  // Игрок
  player: {
    radius: 0.3,        // радиус тела для коллизий, м
    eyeHeight: 1.65,    // высота глаз стоя, м
    crouchHeight: 1.05, // высота глаз в приседе, м
    walkSpeed: 3,       // м/с
    runSpeed: 5.5,      // м/с
    crouchSpeed: 1.5,   // м/с
    exhaustedSpeed: 2,  // м/с, скорость при одышке
    mouseSensitivity: 0.0022,
    interactDistance: 1.8, // м, на каком расстоянии работает E
  },

  // Выносливость
  stamina: {
    max: 100,
    runCost: 15,        // в секунду
    regen: 10,          // в секунду
    regenDelay: 1.5,    // секунд отдыха до начала восстановления
    recoverAt: 30,      // после одышки бег снова доступен с этого значения
  },

  // Фонарик
  flashlight: {
    maxBattery: 100,
    drainPerSecond: 100 / 300, // 100% хватает на 5 минут
    batteryPickup: 40,         // сколько даёт батарейка
    flickerBelow: 15,          // ниже этого заряда фонарик мигает
    intensity: 18,
    distance: 22,
    angle: Math.PI / 6.5,
  },

  // Шум: радиус слышимости = уровень шума × noiseRadius
  noise: {
    radiusPerLevel: 6,
    crouch: 0.3,
    walk: 1,
    exhausted: 2,
    run: 3,
    throughWallFactor: 0.6, // за стеной слышно хуже
  },

  // Сущность «Слухач»
  listener: {
    count: 2,              // сколько Слухачей на уровне
    patrolSpeed: 1.4,
    investigateSpeed: 2.6,
    chaseSpeed: 5.0,       // почти как бег игрока (5,5) — оторваться можно, но только пока есть дыхание
    catchDistance: 0.9,
    loseInterestAfter: 4,  // секунд без шума — погоня прекращается
    searchTime: 10,        // секунд обыска последней точки
    repathInterval: 0.5,
    listenPause: [6, 14],  // раз в столько секунд замирает и прислушивается
    lampKillRadius: 9,     // лампы ближе этого к нему мигают и гаснут
    heartbeatRadius: 16,   // с этого расстояния игрок слышит своё сердце
  },

  // Предметы на уровне 0
  items: {
    batteries: 8,
    notes: 3,
  },

  // Атмосфера уровня 0
  level0: {
    fogColor: 0x3b3418,
    fogNear: 2,
    fogFar: 26,
    ambient: 0.55,
    lampEvery: 3,        // лампа примерно в каждой 3-й клетке
    lightPool: 8,        // сколько настоящих источников света вокруг игрока
    flickerChance: 0.08, // доля мерцающих ламп
  },
};
