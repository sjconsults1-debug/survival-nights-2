/**
 * Full-screen states: the title / lobby, the "how to play" card and the
 * victory / defeat result screen.
 */

import { DIFFICULTIES, DIFFICULTY_ORDER, SURVIVORS, type Difficulty } from '../game/GameConfig';
import type { Match } from '../game/Match';
import { loadSettings, saveSettings } from '../systems/SaveSystem';

export interface ScreenHooks {
  onReady: () => void;
  onReplay: () => void;
  onLobby: () => void;
  onHow: () => void;
  onDifficultyChange: (difficulty: Difficulty) => void;
}

export class Screens {
  private readonly title = must('screen-title');
  private readonly how = must('screen-how');
  private readonly result = must('screen-result');
  private readonly slots = must('lobby-slots');
  private readonly ready = must('btn-ready') as HTMLButtonElement;
  private readonly resultTitle = must('result-title');
  private readonly resultSub = must('result-sub');
  private readonly resultStats = must('result-stats');
  private readonly difficultyEl = must('difficulty');
  private readonly pauseEl = document.getElementById('screen-pause');
  private countdownTimer: number | null = null;
  private difficultyValue: Difficulty = 'medium';

  constructor(private readonly hooks: ScreenHooks) {
    this.ready.addEventListener('click', () => this.startCountdown());
    must('btn-how').addEventListener('click', () => this.showHow());
    document
      .querySelectorAll<HTMLElement>('[data-close-screen="screen-how"]')
      .forEach((button) => button.addEventListener('click', () => this.hideHow()));
    must('btn-replay').addEventListener('click', () => {
      this.hideResult();
      this.hooks.onReplay();
    });
    must('btn-lobby').addEventListener('click', () => {
      this.hideResult();
      this.showTitle();
      this.hooks.onLobby();
    });
    this.buildSlots();
    this.difficultyValue = loadSettings().difficulty;
    this.renderDifficulty();
  }

  get difficulty(): Difficulty {
    return this.difficultyValue;
  }

  /** Lobby difficulty picker (Easy / Medium / Hard / Expert). */
  private renderDifficulty(): void {
    this.difficultyEl.replaceChildren();
    for (const id of DIFFICULTY_ORDER) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = DIFFICULTIES[id].label;
      button.title = DIFFICULTIES[id].blurb;
      button.dataset.difficulty = id;
      button.setAttribute('aria-pressed', String(id === this.difficultyValue));
      button.className = id === this.difficultyValue ? 'active' : '';
      button.addEventListener('click', () => this.setDifficulty(id));
      this.difficultyEl.append(button);
    }
  }

  setDifficulty(id: Difficulty): void {
    this.difficultyValue = id;
    saveSettings({ ...loadSettings(), difficulty: id });
    for (const button of Array.from(this.difficultyEl.querySelectorAll<HTMLButtonElement>('button'))) {
      const active = button.dataset.difficulty === id;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this.hooks.onDifficultyChange(id);
  }

  showPause(): void {
    this.pauseEl?.classList.remove('hidden');
  }

  hidePause(): void {
    this.pauseEl?.classList.add('hidden');
  }

  get isPausedVisible(): boolean {
    return this.pauseEl !== null && !this.pauseEl.classList.contains('hidden');
  }

  private buildSlots(): void {
    this.slots.replaceChildren();
    SURVIVORS.forEach((survivor, index) => {
      const slot = document.createElement('div');
      slot.className = `lobby-slot ${index === 0 ? 'you' : ''}`;
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      slot.append(canvas);
      const name = document.createElement('span');
      name.textContent = survivor.name;
      slot.append(name);
      this.slots.append(slot);
      drawFace(canvas, survivor, index === 0);
    });

  }

  showTitle(): void {
    this.title.classList.remove('hidden');
    this.result.classList.add('hidden');
    this.hidePause();
    this.resetReady();
  }

  hideTitle(): void {
    this.title.classList.add('hidden');
  }

  showHow(): void {
    this.how.classList.remove('hidden');
    this.hooks.onHow();
  }

  hideHow(): void {
    this.how.classList.add('hidden');
  }

  private startCountdown(): void {
    if (this.countdownTimer !== null) return;
    this.ready.disabled = true;
    let value = 3;
    this.ready.textContent = String(value);
    this.ready.classList.add('counting');
    this.countdownTimer = window.setInterval(() => {
      value -= 1;
      if (value <= 0) {
        this.clearCountdown();
        this.hideTitle();
        this.hooks.onReady();
        return;
      }
      this.ready.textContent = String(value);
    }, 800);
  }

  private resetReady(): void {
    this.clearCountdown();
    this.ready.disabled = false;
    this.ready.textContent = 'Ready';
    this.ready.classList.remove('counting');
  }

  private clearCountdown(): void {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.ready.classList.remove('counting');
  }

  showResult(match: Match): void {
    const human = match.human;
    const victory = match.state === 'victory';
    this.resultTitle.textContent = victory ? 'You Survived' : 'You Fell';
    this.resultTitle.className = victory ? 'victory' : 'defeat';
    this.resultSub.textContent = victory
      ? `You survived all 15 nights. The Behemoth is dead and dawn finally breaks.`
      : (match.defeatCause ?? 'The dead took you in your sleep.');

    const minutes = Math.floor(match.time / 60);
    const seconds = Math.floor(match.time % 60);
    const stats = match.stats;
    const rows: [string, string][] = [
      ['Survived', `${minutes}m ${String(seconds).padStart(2, '0')}s`],
      ['Gold earned', String(Math.floor(human.totalGoldEarned))],
      ['Buildings built', String(human.buildingsBuilt)],
      ['Night reached', `${stats.nightReached} / 15`],
      ['Enemies killed', String(stats.kills)],
      ['Bosses felled', String(stats.bosses)],
      ['Rooms surviving', String(stats.roomsSurviving)],
      ['Score', String(stats.score)],
      ['Shards banked', String(Math.floor(human.shards))],
    ];
    const portrait = document.getElementById('result-portrait') as HTMLCanvasElement | null;
    if (portrait) {
      const survivor = SURVIVORS[human.index] ?? SURVIVORS[0];
      drawFace(portrait, victory ? survivor : { ...survivor, skin: '#8d2027', hair: '#3a0f14' }, false);
      if (!victory) {
        const ctx = portrait.getContext('2d') as CanvasRenderingContext2D | null;
        if (ctx) {
          ctx.fillStyle = 'rgba(224, 70, 75, 0.25)';
          ctx.fillRect(0, 0, portrait.width, portrait.height);
        }
      }
    }

    this.resultStats.innerHTML = rows
      .map(([key, value]) => `<div class="stat-line"><span>${key}</span><b>${value}</b></div>`)
      .join('');
    this.result.classList.remove('hidden');
  }

  hideResult(): void {
    this.result.classList.add('hidden');
  }

  get isResultVisible(): boolean {
    return !this.result.classList.contains('hidden');
  }

  get isHowVisible(): boolean {
    return !this.how.classList.contains('hidden');
  }

  get isTitleVisible(): boolean {
    return !this.title.classList.contains('hidden');
  }
}

function must(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Screen element #${id} is missing`);
  return el;
}

function drawFace(
  canvas: HTMLCanvasElement,
  survivor: { skin: string; hair: string; cloth: string; trim: string },
  you: boolean,
): void {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (!ctx) return;
  const size = canvas.width;
  ctx.fillStyle = '#0d1016';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = survivor.cloth;
  ctx.beginPath();
  ctx.moveTo(size * 0.14, size);
  ctx.quadraticCurveTo(size * 0.5, size * 0.55, size * 0.86, size);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = survivor.trim;
  ctx.fillRect(size * 0.3, size * 0.8, size * 0.4, 4);
  ctx.fillStyle = survivor.skin;
  ctx.beginPath();
  ctx.arc(size / 2, size * 0.46, size * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#05060a';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = survivor.hair;
  ctx.beginPath();
  ctx.arc(size / 2, size * 0.4, size * 0.25, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#12141a';
  ctx.beginPath();
  ctx.arc(size * 0.43, size * 0.47, 2.6, 0, Math.PI * 2);
  ctx.arc(size * 0.57, size * 0.47, 2.6, 0, Math.PI * 2);
  ctx.fill();
  if (you) {
    ctx.strokeStyle = '#6fe08b';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  }
}
