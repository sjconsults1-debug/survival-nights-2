/**
 * The in-game HUD: currencies, survivor roster, mission tracker, countdown,
 * notifications and the Shield / Fix buttons. It only reads match state.
 */

import { PLAYER } from '../game/GameConfig';
import type { Match } from '../game/Match';
import type { Player } from '../entities/Player';

function must(doc: Document, id: string): HTMLElement {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`HUD element #${id} is missing`);
  return el as HTMLElement;
}

export class Hud {
  private readonly gold: HTMLElement;
  private readonly energy: HTMLElement;
  private readonly shards: HTMLElement;
  private readonly roster: HTMLElement;
  private readonly missionIndex: HTMLElement;
  private readonly missionText: HTMLElement;
  private readonly missionStatus: HTMLElement;
  private readonly dawn: HTMLElement;
  private readonly dawnValue: HTMLElement;
  private readonly countdown: HTMLElement;
  private readonly countdownValue: HTMLElement;
  private readonly nightLabel: HTMLElement;
  private readonly horde: HTMLElement;
  private readonly hordeValue: HTMLElement;
  private readonly notifications: HTMLElement;
  private readonly shieldButton: HTMLButtonElement;
  private readonly fixButton: HTMLButtonElement;
  private readonly shieldNote: HTMLElement;
  private readonly fixNote: HTMLElement;
  private readonly topBar: HTMLElement;
  private readonly missionEl: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly vitals: HTMLElement;
  private readonly vitalsFill: HTMLElement;
  private readonly vitalsValue: HTMLElement;

  private slots: HTMLElement[] = [];
  private renderedNotificationIds = new Set<number>();
  private portraitCache = new Map<number, HTMLCanvasElement>();
  private lastCountdown = -1;
  private lastMissionIndex = -1;
  private completedFlash = 0;

  constructor(
    private readonly doc: Document = document,
    private readonly onShield: () => void = () => undefined,
    private readonly onFix: () => void = () => undefined,
  ) {
    this.gold = must(doc, 'gold-value');
    this.energy = must(doc, 'energy-value');
    this.shards = must(doc, 'shard-value');
    this.roster = must(doc, 'roster');
    this.missionIndex = must(doc, 'mission-index');
    this.missionText = must(doc, 'mission-text');
    this.missionStatus = must(doc, 'mission-status');
    this.dawn = must(doc, 'dawn');
    this.dawnValue = must(doc, 'dawn-value');
    this.countdown = must(doc, 'countdown');
    this.countdownValue = must(doc, 'countdown-value');
    this.nightLabel = must(doc, 'night-label');
    this.horde = must(doc, 'horde');
    this.hordeValue = must(doc, 'horde-value');
    this.notifications = must(doc, 'notifications');
    this.shieldButton = must(doc, 'btn-shield') as HTMLButtonElement;
    this.fixButton = must(doc, 'btn-fix') as HTMLButtonElement;
    this.shieldNote = must(doc, 'shield-note');
    this.fixNote = must(doc, 'fix-note');
    this.topBar = must(doc, 'top-bar');
    this.missionEl = must(doc, 'mission');
    this.actions = must(doc, 'actions');
    this.vitals = must(doc, 'vitals');
    this.vitalsFill = must(doc, 'vitals-fill');
    this.vitalsValue = must(doc, 'vitals-value');

    this.shieldButton.addEventListener('click', () => this.onShield());
    this.fixButton.addEventListener('click', () => this.onFix());
  }

  setVisible(visible: boolean): void {
    for (const el of [
      this.topBar,
      this.roster,
      this.missionEl,
      this.dawn,
      this.horde,
      this.notifications,
      this.actions,
      this.vitals,
    ]) {
      el.classList.toggle('hidden', !visible);
    }
    if (!visible) this.countdown.classList.add('hidden');
  }

  sync(match: Match): void {
    const human = match.human;
    this.gold.textContent = String(Math.floor(human.gold));
    this.energy.textContent = String(Math.floor(human.energy));
    this.shards.textContent = String(Math.floor(human.shards));

    this.syncRoster(match);
    this.syncMission(match);
    this.syncDawn(match);
    this.syncCountdown(match);
    this.syncNotifications(match);
    this.syncVitals(match);
    this.syncActions(match);
  }

  /** Night clock: "Night 3 / 15" plus the seconds until dawn. */
  private syncDawn(match: Match): void {
    const left = match.nightRemaining;
    const minutes = Math.floor(left / 60);
    const seconds = Math.floor(left % 60);
    this.dawnValue.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
    this.dawn.classList.toggle('urgent', left <= 15);
    this.nightLabel.textContent = `Night ${match.night} / 15`;
    this.hordeValue.textContent = String(match.aliveEnemies);
    this.horde.classList.toggle('hot', match.aliveEnemies > 12);
    this.horde.classList.remove('hidden');
  }

  private syncRoster(match: Match): void {
    if (this.slots.length !== match.players.length) {
      this.roster.replaceChildren();
      this.slots = match.players.map((_player, index) => {
        const slot = this.doc.createElement('div');
        slot.className = 'roster-slot';
        slot.dataset.index = String(index);
        const canvas = this.doc.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const tag = this.doc.createElement('span');
        tag.className = 'tag';
        slot.append(canvas, tag);
        this.roster.append(slot);
        this.portraitCache.set(index, canvas);
        return slot;
      });
    }
    match.players.forEach((player, index) => {
      const slot = this.slots[index];
      slot.classList.toggle('dead', !player.alive);
      slot.classList.toggle('you', !player.isBot);
      slot.classList.toggle(
        'targeted',
        player.alive && match.enemies.some((enemy) => enemy.alive && enemy.targetIndex === index),
      );
      const tag = slot.querySelector('.tag');
      if (tag) tag.textContent = player.isBot ? player.name : 'You';
      this.drawPortrait(player, index);
    });
  }

  private drawPortrait(player: Player, index: number): void {
    const canvas = this.portraitCache.get(index);
    if (!canvas) return;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return; // jsdom / no-canvas environments
    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#101319';
    ctx.fillRect(0, 0, size, size);

    // head
    ctx.fillStyle = player.colours.skin;
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.52, size * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#05060a';
    ctx.lineWidth = 2;
    ctx.stroke();

    // hair
    ctx.fillStyle = player.colours.hair;
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.46, size * 0.27, Math.PI, Math.PI * 2);
    ctx.fill();

    // eyes
    ctx.fillStyle = '#14161b';
    ctx.beginPath();
    ctx.arc(size * 0.42, size * 0.52, size * 0.045, 0, Math.PI * 2);
    ctx.arc(size * 0.58, size * 0.52, size * 0.045, 0, Math.PI * 2);
    ctx.fill();

    // shoulders
    ctx.fillStyle = player.colours.cloth;
    ctx.fillRect(size * 0.16, size * 0.78, size * 0.68, size * 0.22);
    ctx.fillStyle = player.colours.trim;
    ctx.fillRect(size * 0.16, size * 0.78, size * 0.68, 3);

    if (!player.alive) {
      ctx.strokeStyle = '#e0464b';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(size * 0.18, size * 0.18);
      ctx.lineTo(size * 0.82, size * 0.82);
      ctx.moveTo(size * 0.82, size * 0.18);
      ctx.lineTo(size * 0.18, size * 0.82);
      ctx.stroke();
    }
  }

  private syncMission(match: Match): void {
    const mission = match.tutorial.current;
    const index = match.tutorial.index;
    if (this.lastMissionIndex !== index) {
      // A mission just flipped: show the green "Complete" state for a moment.
      if (index > this.lastMissionIndex && this.lastMissionIndex >= 0) this.completedFlash = 1.6;
      this.lastMissionIndex = index;
    }
    this.completedFlash = Math.max(0, this.completedFlash - 0.05);
    if (this.completedFlash > 0 && this.lastMissionIndex > 0) {
      this.missionIndex.textContent = String(this.lastMissionIndex);
      this.missionText.textContent = this.completedFlash > 0 ? 'Mission complete' : (mission?.title ?? '');
      this.missionStatus.textContent = 'Complete';
      this.missionStatus.className = 'done';
      return;
    }
    if (!mission) {
      this.missionIndex.textContent = '✓';
      this.missionText.textContent = 'Tutorial complete — survive the night';
      this.missionStatus.textContent = 'Done';
      this.missionStatus.className = 'done';
      return;
    }
    this.missionIndex.textContent = String(mission.id);
    this.missionText.textContent = mission.title;
    this.missionStatus.textContent = 'Undone';
    this.missionStatus.className = 'undone';
  }

  private syncCountdown(match: Match): void {
    const value = match.countdown;
    if (value > 0) {
      this.countdown.classList.remove('hidden');
      if (value !== this.lastCountdown) {
        this.countdownValue.textContent = String(value);
        this.lastCountdown = value;
      }
    } else {
      this.countdown.classList.add('hidden');
      this.lastCountdown = -1;
    }
  }

  private syncNotifications(match: Match): void {
    for (const notification of match.notifications) {
      if (this.renderedNotificationIds.has(notification.id)) continue;
      this.renderedNotificationIds.add(notification.id);
      const node = this.doc.createElement('div');
      node.className = `notification ${notification.kind}`;
      node.textContent = notification.text;
      this.notifications.append(node);
      while (this.notifications.children.length > 4) {
        this.notifications.firstElementChild?.remove();
      }
    }
    // Drop nodes whose notifications have expired.
    const live = new Set(match.notifications.map((n) => n.id));
    for (const id of [...this.renderedNotificationIds]) {
      if (!live.has(id)) this.renderedNotificationIds.delete(id);
    }
    while (this.notifications.children.length > Math.max(1, match.notifications.length)) {
      this.notifications.firstElementChild?.remove();
    }
  }

  /**
   * Player health. The survivor has always had HP and could always die, but the
   * HUD never showed it — the bar is the only feedback that a breach is costing
   * something before it is fatal.
   */
  private syncVitals(match: Match): void {
    const human = match.human;
    const ratio = Math.max(0, Math.min(1, human.health / PLAYER.hp));
    this.vitals.classList.toggle('low', ratio <= 0.35);
    this.vitalsFill.style.width = `${Math.round(ratio * 100)}%`;
    this.vitalsValue.textContent = String(Math.max(0, Math.round(human.health)));
    this.vitals.setAttribute('aria-label', `Health ${Math.round(human.health)} of ${PLAYER.hp}`);
  }

  private syncActions(match: Match): void {
    const human = match.human;
    const shieldActive = human.shieldTimer > 0;
    const shieldCooling = human.shieldCooldown > 0;
    this.shieldButton.disabled = !human.alive || shieldActive || shieldCooling;
    this.shieldButton.classList.toggle('active', shieldActive);
    this.shieldNote.textContent = shieldActive
      ? `${Math.ceil(human.shieldTimer)}s`
      : shieldCooling
        ? `${Math.ceil(human.shieldCooldown)}s`
        : 'Ready';

    const repairing = human.repairRemaining > 0;
    const fixCooling = human.repairCooldown > 0;
    const full = human.door.hp >= human.door.maxHp;
    this.fixButton.disabled = !human.alive || repairing || fixCooling || full || !human.door.alive;
    this.fixButton.classList.toggle('active', repairing);
    this.fixNote.textContent = repairing
      ? 'Fixing'
      : full
        ? 'Full'
        : fixCooling
          ? `${Math.ceil(human.repairCooldown)}s`
          : !human.door.alive
            ? 'Broken'
            : 'Ready';
  }

  clearTransient(): void {
    this.notifications.replaceChildren();
    this.renderedNotificationIds.clear();
  }
}
