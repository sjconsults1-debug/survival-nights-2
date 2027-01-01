/**
 * All DOM UI. Kept deliberately dumb: the game calls setters, the HUD never
 * reaches back into gameplay state.
 */

export interface HudElements {
  loading: HTMLElement;
  loadingStatus: HTMLElement;
  loadingBar: HTMLElement;
  title: HTMLElement;
  pause: HTMLElement;
  hud: HTMLElement;
  health: HTMLElement;
  healthFill: HTMLElement;
  rooms: HTMLElement;
  roomsTotal: HTMLElement;
  fps: HTMLElement;
  prompt: HTMLElement;
  promptText: HTMLElement;
  toasts: HTMLElement;
  hint: HTMLElement;
  muteLabel: HTMLElement;
}

function must(doc: Document, id: string): HTMLElement {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`HUD element #${id} is missing from the page`);
  return el as HTMLElement;
}

export class Hud {
  readonly el: HudElements;
  private toastTimers = new Set<number>();
  private promptVisible = false;

  constructor(private readonly doc: Document = document) {
    this.el = {
      loading: must(doc, 'loading'),
      loadingStatus: must(doc, 'loading-status'),
      loadingBar: must(doc, 'loading-bar'),
      title: must(doc, 'title-screen'),
      pause: must(doc, 'pause-screen'),
      hud: must(doc, 'hud'),
      health: must(doc, 'health-value'),
      healthFill: must(doc, 'health-fill'),
      rooms: must(doc, 'rooms-claimed'),
      roomsTotal: must(doc, 'rooms-total'),
      fps: must(doc, 'fps'),
      prompt: must(doc, 'prompt'),
      promptText: must(doc, 'prompt-text'),
      toasts: must(doc, 'toasts'),
      hint: must(doc, 'controls-hint'),
      muteLabel: must(doc, 'mute-label'),
    };
  }

  setLoadingStatus(text: string, progress?: number): void {
    this.el.loadingStatus.textContent = text;
    if (progress !== undefined) this.el.loadingBar.style.width = `${Math.round(progress * 100)}%`;
  }

  showLoadingError(message: string): void {
    this.el.loading.classList.remove('hidden');
    this.el.loadingStatus.textContent = message;
    this.el.loadingStatus.classList.add('error');
    this.el.loadingBar.style.width = '100%';
    this.el.loadingBar.classList.add('error');
  }

  hideLoading(): void {
    this.el.loading.classList.add('hidden');
  }

  showTitle(): void {
    this.el.title.classList.remove('hidden');
  }

  hideTitle(): void {
    this.el.title.classList.add('hidden');
  }

  showHud(): void {
    this.el.hud.classList.remove('hidden');
  }

  hideHud(): void {
    this.el.hud.classList.add('hidden');
  }

  showPause(paused: boolean): void {
    this.el.pause.classList.toggle('hidden', !paused);
  }

  setHealth(current: number, max: number): void {
    const clamped = Math.max(0, Math.min(max, current));
    this.el.health.textContent = String(Math.round(clamped));
    const ratio = max > 0 ? clamped / max : 0;
    this.el.healthFill.style.width = `${ratio * 100}%`;
    this.el.healthFill.classList.toggle('low', ratio <= 0.34);
  }

  setRooms(claimed: number, total: number): void {
    this.el.rooms.textContent = String(claimed);
    this.el.roomsTotal.textContent = String(total);
  }

  setFps(fps: number): void {
    this.el.fps.textContent = String(Math.round(fps));
  }

  setPrompt(text: string | null): void {
    const visible = Boolean(text);
    if (visible === this.promptVisible && visible) {
      this.el.promptText.textContent = text as string;
      return;
    }
    this.promptVisible = visible;
    this.el.prompt.classList.toggle('hidden', !visible);
    if (visible) this.el.promptText.textContent = text as string;
  }

  toast(message: string, kind: 'info' | 'claim' | 'warn' = 'info', ms = 2600): void {
    const node = this.doc.createElement('div');
    node.className = `toast ${kind}`;
    node.textContent = message;
    this.el.toasts.appendChild(node);
    requestAnimationFrame(() => node.classList.add('in'));
    const timer = window.setTimeout(() => {
      node.classList.remove('in');
      const removeTimer = window.setTimeout(() => {
        node.remove();
        this.toastTimers.delete(removeTimer);
      }, 320);
      this.toastTimers.add(removeTimer);
      this.toastTimers.delete(timer);
    }, ms);
    this.toastTimers.add(timer);
  }

  setHintVisible(visible: boolean): void {
    this.el.hint.classList.toggle('faded', !visible);
  }

  setMuted(muted: boolean): void {
    this.el.muteLabel.textContent = muted ? 'Sound off' : 'Sound on';
  }

  /** Wire a button, ignoring pages/elements that do not exist. */
  on(id: string, event: 'click', handler: () => void): void {
    const el = this.doc.getElementById(id);
    if (!el) return;
    el.addEventListener(event, (e) => {
      e.preventDefault();
      handler();
    });
  }

  clearToasts(): void {
    this.el.toasts.replaceChildren();
    for (const timer of this.toastTimers) window.clearTimeout(timer);
    this.toastTimers.clear();
  }

  dispose(): void {
    this.clearToasts();
  }
}
