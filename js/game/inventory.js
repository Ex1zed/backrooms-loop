// Инвентарь на 6 слотов. Одинаковые предметы складываются в один слот.

export const ITEM_INFO = {
  battery: { name: 'Батарейка', icon: '▮', usable: true },
  key: { name: 'Ключ', icon: '⚷', usable: false },
};

export class Inventory {
  constructor(size = 6) {
    this.size = size;
    this.slots = []; // [{ type, count }]
  }

  add(type) {
    const slot = this.slots.find((s) => s.type === type);
    if (slot) { slot.count++; return true; }
    if (this.slots.length >= this.size) return false;
    this.slots.push({ type, count: 1 });
    return true;
  }

  has(type) { return this.slots.some((s) => s.type === type); }

  remove(type) {
    const i = this.slots.findIndex((s) => s.type === type);
    if (i < 0) return false;
    if (--this.slots[i].count <= 0) this.slots.splice(i, 1);
    return true;
  }

  typeAt(index) { return this.slots[index]?.type; }

  clear() { this.slots = []; }
}
