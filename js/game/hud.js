// Интерфейс поверх игры: полоски, подсказки, инвентарь, записки, экраны.
import { ITEM_INFO } from './inventory.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.battery = $('battery-fill');
    this.batteryText = $('battery-text');
    this.stamina = $('stamina-fill');
    this.hint = $('hint');
    this.message = $('message');
    this.slots = $('slots');
    this.noteView = $('note-view');
    this.noteText = $('note-text');
    this.journal = $('journal');
    this.messageTimer = 0;
    this.screens = ['menu', 'paused', 'dead', 'won'].reduce((o, id) => ((o[id] = $(id)), o), {});
  }

  update(dt, { flashlight, player, inventory }) {
    const b = flashlight.battery;
    this.battery.style.width = `${b}%`;
    this.battery.classList.toggle('low', b < 15);
    this.batteryText.textContent = `${Math.ceil(b)}%${flashlight.on ? '' : ' · выкл'}`;
    this.stamina.style.width = `${player.stamina}%`;
    this.stamina.classList.toggle('exhausted', player.exhausted);

    // Инвентарь перерисовываем целиком — 6 слотов, это дёшево.
    let html = '';
    for (let i = 0; i < inventory.size; i++) {
      const s = inventory.slots[i];
      html += s
        ? `<div class="slot"><span class="n">${i + 1}</span><span class="icon">${ITEM_INFO[s.type].icon}</span>${s.count > 1 ? `<span class="c">×${s.count}</span>` : ''}</div>`
        : `<div class="slot empty"><span class="n">${i + 1}</span></div>`;
    }
    if (this.slots.innerHTML !== html) this.slots.innerHTML = html;

    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.message.classList.remove('show');
    }
  }

  setHint(text) {
    if (this.hint.textContent !== text) this.hint.textContent = text || '';
  }

  say(text, seconds = 2.5) {
    this.message.textContent = text;
    this.message.classList.add('show');
    this.messageTimer = seconds;
  }

  showNote(text) {
    this.noteText.textContent = text;
    this.noteView.classList.add('show');
  }
  hideNote() { this.noteView.classList.remove('show'); }
  get noteOpen() { return this.noteView.classList.contains('show'); }

  setJournal(open, notes) {
    this.journal.classList.toggle('show', open);
    if (open) {
      this.journal.innerHTML = notes.length
        ? notes.map((t) => `<p>${t.replace(/\n/g, '<br>')}</p>`).join('<hr>')
        : '<p class="empty">Записок пока нет.</p>';
    }
  }

  show(screen) {
    for (const [id, el] of Object.entries(this.screens)) el.classList.toggle('show', id === screen);
  }
}
