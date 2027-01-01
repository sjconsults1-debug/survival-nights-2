/**
 * A tiny Canvas2D → SVG recorder.
 *
 * It exists so the game's procedural art can be rendered to a PNG in CI / in
 * this sandbox (where no browser is available) for visual review. It supports
 * the subset of the Canvas 2D API the renderer actually uses.
 */

type Mat = [number, number, number, number, number, number];

const IDENT: Mat = [1, 0, 0, 1, 0, 0];

function mul(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

class Gradient {
  stops: [number, string][] = [];
  constructor(
    readonly kind: 'linear' | 'radial',
    readonly coords: number[],
    readonly matrix: Mat,
    readonly id: string,
  ) {}

  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }

  def(): string {
    const stops = this.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
    const t = `gradientTransform="matrix(${this.matrix.join(' ')})" gradientUnits="userSpaceOnUse"`;
    if (this.kind === 'linear') {
      return `<linearGradient id="${this.id}" x1="${this.coords[0]}" y1="${this.coords[1]}" x2="${this.coords[2]}" y2="${this.coords[3]}" ${t}>${stops}</linearGradient>`;
    }
    return `<radialGradient id="${this.id}" cx="${this.coords[0]}" cy="${this.coords[1]}" r="${this.coords[2]}" fx="${this.coords[3]}" fy="${this.coords[4]}" ${t}>${stops}</radialGradient>`;
  }
}

interface State {
  m: Mat;
  fill: string | Gradient;
  stroke: string | Gradient;
  lineWidth: number;
  alpha: number;
  font: string;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  shadowColor: string;
  shadowBlur: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  dash: number[];
  composite: string;
}

let canvasSeq = 1;

export class SvgCanvas {
  private uid = canvasSeq++;
  width: number;
  height: number;
  private state: State = {
    m: IDENT,
    fill: '#000',
    stroke: '#000',
    lineWidth: 1,
    alpha: 1,
    font: '12px sans-serif',
    align: 'start',
    baseline: 'alphabetic',
    shadowColor: 'rgba(0,0,0,0)',
    shadowBlur: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
    dash: [],
    composite: 'source-over',
  };
  private stack: State[] = [];
  private elements: string[] = [];
  private defs: string[] = [];
  private path: string[] = [];
  private current: [number, number] | null = null;
  private start: [number, number] | null = null;
  private gradientSeq = 1;
  private blurSeq = 1;
  private blurIds = new Map<number, string>();

  constructor(width = 300, height = 150) {
    this.width = width;
    this.height = height;
  }

  // ------------------------------------------------------------- state / tags

  get fillStyle(): string | Gradient {
    return this.state.fill;
  }
  set fillStyle(v: string | Gradient) {
    this.state.fill = v;
  }
  get strokeStyle(): string | Gradient {
    return this.state.stroke;
  }
  set strokeStyle(v: string | Gradient) {
    this.state.stroke = v;
  }
  get lineWidth(): number {
    return this.state.lineWidth;
  }
  set lineWidth(v: number) {
    this.state.lineWidth = v;
  }
  get globalAlpha(): number {
    return this.state.alpha;
  }
  set globalAlpha(v: number) {
    this.state.alpha = v;
  }
  get font(): string {
    return this.state.font;
  }
  set font(v: string) {
    this.state.font = v;
  }
  get textAlign(): CanvasTextAlign {
    return this.state.align;
  }
  set textAlign(v: CanvasTextAlign) {
    this.state.align = v;
  }
  get textBaseline(): CanvasTextBaseline {
    return this.state.baseline;
  }
  set textBaseline(v: CanvasTextBaseline) {
    this.state.baseline = v;
  }
  get shadowColor(): string {
    return this.state.shadowColor;
  }
  set shadowColor(v: string) {
    this.state.shadowColor = v;
  }
  get shadowBlur(): number {
    return this.state.shadowBlur;
  }
  set shadowBlur(v: number) {
    this.state.shadowBlur = v;
  }
  get lineCap(): CanvasLineCap {
    return this.state.lineCap;
  }
  set lineCap(v: CanvasLineCap) {
    this.state.lineCap = v;
  }
  get lineJoin(): CanvasLineJoin {
    return this.state.lineJoin;
  }
  set lineJoin(v: CanvasLineJoin) {
    this.state.lineJoin = v;
  }
  get globalCompositeOperation(): string {
    return this.state.composite;
  }
  set globalCompositeOperation(v: string) {
    this.state.composite = v;
  }

  save(): void {
    this.stack.push({ ...this.state, m: [...this.state.m] as Mat, dash: [...this.state.dash] });
  }
  restore(): void {
    const prev = this.stack.pop();
    if (prev) this.state = prev;
  }

  translate(x: number, y: number): void {
    this.state.m = mul(this.state.m, [1, 0, 0, 1, x, y]);
  }
  scale(x: number, y: number): void {
    this.state.m = mul(this.state.m, [x, 0, 0, y, 0, 0]);
  }
  rotate(a: number): void {
    this.state.m = mul(this.state.m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.state.m = [a, b, c, d, e, f];
  }
  setLineDash(dash: number[]): void {
    this.state.dash = dash;
  }
  getLineDash(): number[] {
    return this.state.dash;
  }

  // ------------------------------------------------------------------ style

  private paint(value: string | Gradient, kind: 'fill' | 'stroke', shadow = false): string {
    if (shadow) {
      return `${kind}="${this.state.shadowColor}" ${kind}-opacity="${Math.min(1, this.state.alpha * 0.85)}" filter="url(#${this.blur()})"`;
    }
    const attr = kind === 'fill' ? 'fill' : 'stroke';
    if (value instanceof Gradient) {
      this.defs.push(value.def());
      return `${attr}="url(#${value.id})"`;
    }
    return `${attr}="${value}" ${attr}-opacity="${this.state.alpha}"`;
  }

  private blur(): string {
    const std = Math.max(0.5, this.state.shadowBlur / 2);
    const key = Math.round(std * 10);
    let id = this.blurIds.get(key);
    if (!id) {
      id = `blur${this.uid}_${this.blurSeq++}`;
      this.blurIds.set(key, id);
      this.defs.push(
        `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${std / 2}"/></filter>`,
      );
    }
    return id;
  }

  private transform(): string {
    return `transform="matrix(${this.state.m.map((n) => Math.round(n * 1000) / 1000).join(' ')})"`;
  }

  private styleAttrs(kind: 'fill' | 'stroke'): string {
    void kind;
    const dash = this.state.dash.length > 0 ? `stroke-dasharray="${this.state.dash.join(',')}" ` : '';
    return `${dash}stroke-width="${this.state.lineWidth}" stroke-linecap="${this.state.lineCap}" stroke-linejoin="${this.state.lineJoin}"`;
  }

  // ------------------------------------------------------------------ shapes

  fillRect(x: number, y: number, w: number, h: number): void {
    this.elements.push(
      `<rect x="${x}" y="${y}" width="${Math.max(0, w)}" height="${Math.max(0, h)}" ${this.paint(this.state.fill, 'fill')} ${this.transform()}/>`,
    );
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    this.elements.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" ${this.paint(this.state.stroke, 'stroke')} ${this.styleAttrs('stroke')} ${this.transform()}/>`,
    );
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    this.elements.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#08060b" ${this.transform()}/>`);
  }

  beginPath(): void {
    this.path = [];
    this.current = null;
    this.start = null;
  }

  moveTo(x: number, y: number): void {
    this.path.push(`M ${x} ${y}`);
    this.current = [x, y];
    this.start = [x, y];
  }

  lineTo(x: number, y: number): void {
    if (!this.current) this.moveTo(x, y);
    else this.path.push(`L ${x} ${y}`);
    this.current = [x, y];
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    this.path.push(`Q ${cx} ${cy} ${x} ${y}`);
    this.current = [x, y];
  }

  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void {
    this.path.push(`C ${c1x} ${c1y} ${c2x} ${c2y} ${x} ${y}`);
    this.current = [x, y];
  }

  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void {
    if (!this.current) {
      this.moveTo(x1, y1);
      return;
    }
    const [px, py] = this.current;
    const v1 = Math.hypot(px - x1, py - y1);
    const v2 = Math.hypot(x2 - x1, y2 - y1);
    if (v1 < 1e-6 || v2 < 1e-6) {
      this.lineTo(x1, y1);
      return;
    }
    const t1x = x1 + ((px - x1) / v1) * r;
    const t1y = y1 + ((py - y1) / v1) * r;
    const t2x = x1 + ((x2 - x1) / v2) * r;
    const t2y = y1 + ((y2 - y1) / v2) * r;
    this.lineTo(t1x, t1y);
    this.quadraticCurveTo(x1, y1, t2x, t2y);
  }

  arc(cx: number, cy: number, r: number, start: number, end: number, ccw = false): void {
    const steps = Math.max(4, Math.ceil(Math.abs(end - start) / (Math.PI / 12)));
    const sx = cx + Math.cos(start) * r;
    const sy = cy + Math.sin(start) * r;
    if (!this.current) this.moveTo(sx, sy);
    else this.lineTo(sx, sy);
    for (let i = 1; i <= steps; i++) {
      const a = ccw ? start - ((end - start) * i) / steps : start + ((end - start) * i) / steps;
      this.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    this.current = [cx + Math.cos(end) * r, cy + Math.sin(end) * r];
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, rot = 0, start = 0, end = Math.PI * 2): void {
    const steps = Math.max(8, Math.ceil((Math.abs(end - start) / (Math.PI * 2)) * 40));
    for (let i = 0; i <= steps; i++) {
      const a = start + ((end - start) * i) / steps;
      const x = cx + Math.cos(a) * rx * Math.cos(rot) - Math.sin(a) * ry * Math.sin(rot);
      const y = cy + Math.cos(a) * rx * Math.sin(rot) + Math.sin(a) * ry * Math.cos(rot);
      if (i === 0) {
        if (!this.current) this.moveTo(x, y);
        else this.lineTo(x, y);
      } else this.lineTo(x, y);
    }
  }

  closePath(): void {
    if (this.start) {
      this.path.push('Z');
      this.current = [...this.start] as [number, number];
    }
  }

  fill(): void {
    if (this.path.length === 0) return;
    const d = this.path.join(' ');
    if (this.state.shadowBlur > 0) {
      this.elements.push(
        `<path d="${d}" ${this.paint(this.state.fill, 'fill', true)} ${this.transform()}/>`,
      );
    }
    this.elements.push(`<path d="${d}" ${this.paint(this.state.fill, 'fill')} ${this.transform()}/>`);
  }

  stroke(): void {
    if (this.path.length === 0) return;
    const d = this.path.join(' ');
    if (this.state.shadowBlur > 0) {
      this.elements.push(
        `<path d="${d}" fill="none" ${this.paint(this.state.stroke, 'stroke', true)} stroke-width="${this.state.lineWidth}" ${this.transform()}/>`,
      );
    }
    this.elements.push(
      `<path d="${d}" fill="none" ${this.paint(this.state.stroke, 'stroke')} ${this.styleAttrs('stroke')} ${this.transform()}/>`,
    );
  }

  // -------------------------------------------------------------------- text

  private fontInfo(): { size: number; weight: string } {
    const size = Number(/(\d+(\.\d+)?)px/.exec(this.state.font)?.[1] ?? 12);
    const weight = /bold/i.test(this.state.font) ? 'bold' : 'normal';
    return { size, weight };
  }

  measureText(text: string): { width: number } {
    const { size } = this.fontInfo();
    return { width: text.length * size * 0.55 };
  }

  fillText(text: string, x: number, y: number): void {
    this.text(text, x, y, false);
  }

  strokeText(text: string, x: number, y: number): void {
    this.text(text, x, y, true);
  }

  private text(text: string, x: number, y: number, stroke: boolean): void {
    const { size, weight } = this.fontInfo();
    const anchor = this.state.align === 'center' ? 'middle' : this.state.align === 'right' ? 'end' : 'start';
    const baseline =
      this.state.baseline === 'middle'
        ? 'central'
        : this.state.baseline === 'top'
          ? 'hanging'
          : 'alphabetic';
    const paint = stroke
      ? `${this.paint(this.state.stroke, 'stroke')} stroke-width="${this.state.lineWidth}" fill="none"`
      : this.paint(this.state.fill, 'fill');
    this.elements.push(
      `<text x="${x}" y="${y}" font-family="Trebuchet MS, Segoe UI, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" dominant-baseline="${baseline}" ${paint} ${this.transform()}>${esc(text)}</text>`,
    );
  }

  // --------------------------------------------------------------- gradients

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient {
    return new Gradient('linear', [x0, y0, x1, y1], this.state.m, `g${this.uid}_${this.gradientSeq++}`);
  }

  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): Gradient {
    void r0;
    return new Gradient('radial', [x1, y1, r1, x0, y0], this.state.m, `g${this.uid}_${this.gradientSeq++}`);
  }

  // ----------------------------------------------------------------- drawing

  drawImage(img: unknown, dx: number, dy: number, dw?: number, dh?: number): void {
    const holder = img as { __svg?: SvgCanvas };
    const source = (holder && holder.__svg ? holder.__svg : img) as SvgCanvas;
    if (!source || typeof source.toGroup !== 'function') return;
    this.defs.push(...source.defsOf());
    const w = dw ?? source.width;
    const h = dh ?? source.height;
    const sx = source.width ? w / source.width : 1;
    const sy = source.height ? h / source.height : 1;
    this.elements.push(
      `<g ${this.transform()}><g transform="translate(${dx} ${dy}) scale(${sx} ${sy})">${source.toGroup()}</g></g>`,
    );
  }

  toGroup(): string {
    return this.elements.join('');
  }

  defsOf(): string[] {
    return this.defs;
  }

  toSvg(): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><defs>${this.defs.join('')}</defs>${this.elements.join('')}</svg>`;
  }
}
