/**
 * Animated backgrounds, drawn on one canvas behind the app.
 *
 *  - Night sky (dark mode): twinkling stars in real star colours on three depth layers, a faint
 *    Milky Way, a slowly rotating gas giant with rings, shooting stars and the odd satellite.
 *  - Clouds (light mode): a pale sky with soft clouds drifting at different depths, a warm sun glow
 *    and the occasional flock of birds.
 *
 * Everything that doesn't move (sky gradient, Milky Way, cloud shapes, planet surface) is painted once
 * to an offscreen canvas; each frame only composites those and a few hundred tiny dots.
 */

export type SceneKind = 'night' | 'clouds';

export interface Scene {
  resize(w: number, h: number, dpr: number): void;
  /** t and dt in seconds; scroll = page scroll in CSS px (for a little parallax). */
  frame(ctx: CanvasRenderingContext2D, t: number, dt: number, scroll: number): void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;
const cssVar = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function offscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d')!];
}

// ---------------------------------------------------------------- Night sky

/** Star colours by temperature: blue-white, white, pale yellow, orange. */
const STAR_COLORS = ['#cdd9ff', '#e8eeff', '#ffffff', '#fff4e3', '#ffe2b8', '#ffc98f'];

interface Star { x: number; y: number; r: number; color: string; base: number; tw: number; ph: number; layer: number }
interface Streak { x: number; y: number; vx: number; vy: number; life: number; age: number; len: number }

export class NightSky implements Scene {
  private w = 0; private h = 0; private dpr = 1;
  private sky: HTMLCanvasElement | null = null;
  private stars: Star[] = [];
  private streaks: Streak[] = [];
  private nextStreak = rand(3, 8);
  private sat: { x: number; y: number; vx: number; vy: number } | null = null;
  private nextSat = rand(20, 45);
  private planet: { tex: HTMLCanvasElement; texW: number; d: number } | null = null;
  private spin = 0;

  resize(w: number, h: number, dpr: number) {
    this.w = w; this.h = h; this.dpr = dpr;
    this.paintSky();
    const n = Math.min(520, Math.round((w * h) / 2400));
    this.stars = Array.from({ length: n }, () => {
      const layer = Math.random() < 0.6 ? 0 : Math.random() < 0.7 ? 1 : 2;
      const big = Math.random() < 0.04;
      return {
        x: Math.random() * w, y: Math.random() * h, layer,
        r: big ? rand(1.3, 2) : layer === 0 ? rand(0.35, 0.8) : rand(0.6, 1.25),
        color: pick(STAR_COLORS), base: big ? rand(0.75, 1) : rand(0.35, 0.85),
        tw: rand(0.4, 2.2), ph: rand(0, Math.PI * 2),
      };
    });
    this.paintPlanet();
  }

  private paintSky() {
    const { w, h, dpr } = this;
    const [c, g] = offscreen(w * dpr, h * dpr);
    g.scale(dpr, dpr);
    const bg = cssVar('--bg', '#111317');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // Deep-space gradient, darker at the top.
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(4,8,22,0.85)');
    grad.addColorStop(1, 'rgba(14,20,40,0.35)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    // Faint nebulae tinted by the accent colour.
    const accent = cssVar('--accent', '#7aa2ff');
    for (const [x, y, r, a] of [[0.18, 0.75, 0.45, 0.10], [0.85, 0.3, 0.35, 0.07], [0.55, 0.05, 0.3, 0.05]] as const) {
      const ng = g.createRadialGradient(w * x, h * y, 0, w * x, h * y, Math.max(w, h) * r);
      ng.addColorStop(0, hexA(accent, a)); ng.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = ng; g.fillRect(0, 0, w, h);
    }
    // Milky Way: a soft diagonal band of glow and dust.
    g.save();
    g.translate(w / 2, h / 2); g.rotate(-0.42);
    const L = Math.hypot(w, h);
    const band = g.createLinearGradient(0, -h * 0.22, 0, h * 0.22);
    band.addColorStop(0, 'rgba(180,190,255,0)'); band.addColorStop(0.5, 'rgba(200,205,255,0.07)'); band.addColorStop(1, 'rgba(180,190,255,0)');
    g.fillStyle = band; g.fillRect(-L / 2, -h * 0.22, L, h * 0.44);
    for (let i = 0; i < 1800; i++) {
      const x = rand(-L / 2, L / 2);
      const y = (Math.random() + Math.random() + Math.random() - 1.5) * h * 0.13;
      g.fillStyle = `rgba(225,230,255,${rand(0.05, 0.28).toFixed(2)})`;
      g.fillRect(x, y, rand(0.4, 1.1), rand(0.4, 1.1));
    }
    for (let i = 0; i < 26; i++) {
      const x = rand(-L / 2, L / 2), y = rand(-h * 0.06, h * 0.06), r = rand(30, 90);
      const dg = g.createRadialGradient(x, y, 0, x, y, r);
      dg.addColorStop(0, 'rgba(0,0,0,0.25)'); dg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = dg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
    this.sky = c;
  }

  /** A banded gas-giant surface, painted once and then wrapped around a sphere each frame. */
  private paintPlanet() {
    const d = Math.round(Math.max(110, Math.min(230, Math.min(this.w, this.h) * 0.22)));
    const texW = d * 4; // 360° of longitude
    const [c, g] = offscreen(texW * 2, d); // drawn twice side by side so it wraps seamlessly
    const bands = ['#c9a27a', '#e3c9a3', '#b7835a', '#d8b48a', '#9c6c4b', '#e9d3b2', '#c08d63', '#ddc19a'];
    let y = 0;
    while (y < d) {
      const hgt = rand(d * 0.04, d * 0.12);
      g.fillStyle = pick(bands); g.fillRect(0, y, texW, hgt + 1);
      y += hgt;
    }
    // Turbulent streaks along the bands.
    for (let i = 0; i < 260; i++) {
      const yy = rand(0, d), len = rand(texW * 0.05, texW * 0.25), x = rand(0, texW);
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,240,215' : '90,55,35'},${rand(0.05, 0.16).toFixed(2)})`;
      g.lineWidth = rand(0.6, 2.4);
      g.beginPath(); g.moveTo(x, yy);
      g.bezierCurveTo(x + len / 3, yy + rand(-3, 3), x + (2 * len) / 3, yy + rand(-3, 3), x + len, yy + rand(-2, 2));
      g.stroke();
    }
    // A great storm.
    const sx = texW * 0.3, sy = d * 0.64;
    const storm = g.createRadialGradient(sx, sy, 0, sx, sy, d * 0.1);
    storm.addColorStop(0, 'rgba(170,80,50,0.9)'); storm.addColorStop(0.7, 'rgba(190,110,70,0.5)'); storm.addColorStop(1, 'rgba(190,110,70,0)');
    g.save(); g.translate(sx, sy); g.scale(1.8, 1); g.translate(-sx, -sy);
    g.fillStyle = storm; g.beginPath(); g.arc(sx, sy, d * 0.1, 0, Math.PI * 2); g.fill(); g.restore();
    g.drawImage(c, 0, 0, texW, d, texW, 0, texW, d);
    this.planet = { tex: c, texW, d };
  }

  private drawPlanet(ctx: CanvasRenderingContext2D, dt: number, scroll: number) {
    const p = this.planet;
    if (!p) return;
    const r = p.d / 2;
    const cx = this.w - Math.max(r + 40, this.w * 0.09);
    const cy = Math.max(r + 70, this.h * 0.2) - scroll * 0.04;
    this.spin = (this.spin + dt * (p.texW / 150)) % p.texW; // one turn every ~2.5 minutes
    const tilt = -0.32;

    // Atmosphere glow.
    const halo = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.35);
    halo.addColorStop(0, 'rgba(255,214,170,0.22)'); halo.addColorStop(1, 'rgba(255,214,170,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2); ctx.fill();

    this.drawRings(ctx, cx, cy, r, tilt, 'back');

    // Surface: vertical strips whose source width follows the sphere's curvature, so it really turns.
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(cx, cy); ctx.rotate(tilt * 0.35); ctx.translate(-cx, -cy);
    const N = 36;
    const src = (u: number) => this.spin + ((Math.asin(Math.max(-1, Math.min(1, u))) + Math.PI / 2) / (2 * Math.PI)) * p.texW;
    for (let k = 0; k < N; k++) {
      const u0 = -1 + (2 * k) / N, u1 = -1 + (2 * (k + 1)) / N;
      const s0 = src(u0), s1 = src(u1);
      ctx.drawImage(p.tex, s0, 0, Math.max(0.5, s1 - s0), p.d, cx + u0 * r, cy - r, (u1 - u0) * r + 0.6, p.d);
    }
    ctx.restore();
    // Day/night shading, lit from the upper left.
    const shade = ctx.createRadialGradient(cx - r * 0.45, cy - r * 0.5, r * 0.1, cx - r * 0.1, cy - r * 0.1, r * 1.25);
    shade.addColorStop(0, 'rgba(255,250,240,0.10)'); shade.addColorStop(0.55, 'rgba(0,0,0,0.05)'); shade.addColorStop(1, 'rgba(2,4,12,0.88)');
    ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(cx, cy, r + 0.5, 0, Math.PI * 2); ctx.fill();

    this.drawRings(ctx, cx, cy, r, tilt, 'front');
  }

  private drawRings(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, tilt: number, half: 'back' | 'front') {
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(tilt);
    for (const [k, a, wdt] of [[1.55, 0.35, 5], [1.75, 0.22, 7], [1.95, 0.14, 4]] as const) {
      ctx.beginPath();
      if (half === 'back') ctx.ellipse(0, 0, r * k, r * k * 0.24, 0, Math.PI, Math.PI * 2);
      else ctx.ellipse(0, 0, r * k, r * k * 0.24, 0, 0, Math.PI);
      ctx.strokeStyle = `rgba(235,215,185,${half === 'back' ? a * 0.6 : a})`;
      ctx.lineWidth = wdt; ctx.stroke();
    }
    ctx.restore();
  }

  frame(ctx: CanvasRenderingContext2D, t: number, dt: number, scroll: number) {
    const { w, h } = this;
    if (this.sky) ctx.drawImage(this.sky, 0, 0, w, h);

    // Stars drift slowly left; nearer layers drift and parallax more.
    const drift = [1.5, 4, 8];
    const para = [0.02, 0.06, 0.12];
    for (const s of this.stars) {
      s.x -= drift[s.layer]! * dt;
      if (s.x < -4) { s.x = w + 4; s.y = Math.random() * h; }
      const y = (((s.y - scroll * para[s.layer]!) % h) + h) % h;
      const a = s.base * (0.65 + 0.35 * Math.sin(t * s.tw + s.ph));
      ctx.globalAlpha = a;
      ctx.fillStyle = s.color;
      if (s.r < 0.9) ctx.fillRect(s.x, y, s.r * 1.6, s.r * 1.6);
      else {
        ctx.beginPath(); ctx.arc(s.x, y, s.r, 0, Math.PI * 2); ctx.fill();
        if (s.r > 1.5) { // diffraction glint on the brightest stars
          ctx.globalAlpha = a * 0.35;
          ctx.fillRect(s.x - s.r * 4, y - 0.4, s.r * 8, 0.8);
          ctx.fillRect(s.x - 0.4, y - s.r * 4, 0.8, s.r * 8);
        }
      }
    }
    ctx.globalAlpha = 1;

    this.drawPlanet(ctx, dt, scroll);

    // Shooting stars.
    this.nextStreak -= dt;
    if (this.nextStreak <= 0) {
      const ang = rand(Math.PI * 0.78, Math.PI * 0.86);
      const speed = rand(650, 1000);
      this.streaks.push({ x: rand(w * 0.3, w * 1.05), y: rand(-20, h * 0.35), vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life: rand(0.6, 1.1), age: 0, len: rand(90, 170) });
      this.nextStreak = rand(5, 13);
    }
    this.streaks = this.streaks.filter((s) => s.age < s.life);
    for (const s of this.streaks) {
      s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      const fade = Math.sin(Math.PI * Math.min(1, s.age / s.life));
      const k = s.len / Math.hypot(s.vx, s.vy);
      const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * k, s.y - s.vy * k);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * fade})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * k, s.y - s.vy * k); ctx.stroke();
    }

    // A satellite now and then: a slow, blinking point.
    this.nextSat -= dt;
    if (!this.sat && this.nextSat <= 0) {
      const left = Math.random() < 0.5;
      this.sat = { x: left ? -10 : w + 10, y: rand(h * 0.08, h * 0.5), vx: (left ? 1 : -1) * rand(22, 38), vy: rand(-4, 4) };
    }
    if (this.sat) {
      const s = this.sat;
      s.x += s.vx * dt; s.y += s.vy * dt;
      ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.45 * (Math.sin(t * 6) > 0.6 ? 1 : 0)})`;
      ctx.fillRect(s.x, s.y, 1.8, 1.8);
      if (s.x < -20 || s.x > w + 20) { this.sat = null; this.nextSat = rand(30, 70); }
    }
  }
}

// ---------------------------------------------------------------- Clouds

interface Cloud { sprite: HTMLCanvasElement; x: number; y: number; w: number; h: number; speed: number; depth: number; alpha: number }
interface Bird { x: number; y: number; vx: number; flap: number; size: number }

export class CloudSky implements Scene {
  private w = 0; private h = 0; private dpr = 1;
  private sky: HTMLCanvasElement | null = null;
  private clouds: Cloud[] = [];
  private birds: Bird[] = [];
  private nextFlock = rand(8, 18);

  resize(w: number, h: number, dpr: number) {
    this.w = w; this.h = h; this.dpr = dpr;
    this.paintSky();
    const sprites = Array.from({ length: 5 }, (_, i) => cloudSprite(260 + i * 40, 110 + (i % 3) * 18, dpr));
    const count = Math.max(6, Math.min(13, Math.round(w / 170)));
    this.clouds = Array.from({ length: count }, (_, i) => {
      const depth = i % 3; // 0 far … 2 near
      const sprite = pick(sprites);
      const scale = [0.55, 0.8, 1.1][depth]! * rand(0.85, 1.2);
      const cw = (sprite.width / dpr) * scale, ch = (sprite.height / dpr) * scale;
      return {
        sprite, w: cw, h: ch, depth,
        x: rand(-cw, w), y: rand(-ch * 0.2, h * [0.35, 0.55, 0.8][depth]!),
        speed: [3, 6, 11][depth]! * rand(0.8, 1.25),
        alpha: [0.55, 0.75, 0.9][depth]!,
      };
    }).sort((a, b) => a.depth - b.depth);
  }

  private paintSky() {
    const { w, h, dpr } = this;
    const [c, g] = offscreen(w * dpr, h * dpr);
    g.scale(dpr, dpr);
    g.fillStyle = cssVar('--bg', '#f6f5f1'); g.fillRect(0, 0, w, h);
    const accent = cssVar('--accent', '#1f4fd1');
    const sky = g.createLinearGradient(0, 0, 0, h * 0.9);
    sky.addColorStop(0, 'rgba(150,195,255,0.42)');
    sky.addColorStop(0.55, hexA(accent, 0.05));
    sky.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    // Warm sun glow, upper right.
    const sx = w * 0.85, sy = h * 0.08;
    const sun = g.createRadialGradient(sx, sy, 0, sx, sy, Math.max(w, h) * 0.45);
    sun.addColorStop(0, 'rgba(255,236,190,0.65)'); sun.addColorStop(0.2, 'rgba(255,226,170,0.25)'); sun.addColorStop(1, 'rgba(255,226,170,0)');
    g.fillStyle = sun; g.fillRect(0, 0, w, h);
    this.sky = c;
  }

  frame(ctx: CanvasRenderingContext2D, t: number, dt: number, scroll: number) {
    const { w, h } = this;
    if (this.sky) ctx.drawImage(this.sky, 0, 0, w, h);
    for (const c of this.clouds) {
      c.x += c.speed * dt;
      if (c.x > w + 20) { c.x = -c.w - rand(0, 200); c.y = rand(-c.h * 0.2, h * [0.35, 0.55, 0.8][c.depth]!); }
      const y = c.y - scroll * [0.02, 0.05, 0.1][c.depth]! + Math.sin(t * 0.15 + c.x * 0.01) * 2;
      ctx.globalAlpha = c.alpha;
      ctx.drawImage(c.sprite, c.x, y, c.w, c.h);
    }
    ctx.globalAlpha = 1;

    // A small flock crossing now and then.
    this.nextFlock -= dt;
    if (this.nextFlock <= 0 && !this.birds.length) {
      const y0 = rand(h * 0.08, h * 0.35), n = Math.floor(rand(3, 7));
      this.birds = Array.from({ length: n }, (_, i) => ({ x: -30 - i * rand(14, 26), y: y0 + (i % 2 ? 1 : -1) * i * rand(4, 8), vx: rand(38, 52), flap: rand(0, 6), size: rand(4, 6.5) }));
      this.nextFlock = rand(22, 45);
    }
    if (this.birds.length) {
      ctx.strokeStyle = 'rgba(60,70,90,0.45)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      for (const b of this.birds) {
        b.x += b.vx * dt; b.flap += dt * 7;
        const wing = Math.sin(b.flap) * b.size * 0.55;
        ctx.beginPath();
        ctx.moveTo(b.x - b.size, b.y - wing); ctx.quadraticCurveTo(b.x - b.size * 0.4, b.y - wing * 0.2, b.x, b.y);
        ctx.quadraticCurveTo(b.x + b.size * 0.4, b.y - wing * 0.2, b.x + b.size, b.y - wing);
        ctx.stroke();
      }
      if (this.birds.every((b) => b.x > w + 40)) this.birds = [];
    }
  }
}

/** A puffy cloud: overlapping soft circles, brighter on top and faintly shaded underneath. */
function cloudSprite(w: number, h: number, dpr: number): HTMLCanvasElement {
  const [c, g] = offscreen(w * dpr, h * dpr);
  g.scale(dpr, dpr);
  const puffs = Math.round(rand(9, 14));
  for (let i = 0; i < puffs; i++) {
    const t = i / (puffs - 1);
    const x = w * (0.15 + 0.7 * t) + rand(-10, 10);
    const top = Math.sin(t * Math.PI);
    const y = h * (0.62 - 0.28 * top) + rand(-6, 6);
    const r = h * (0.22 + 0.22 * top) * rand(0.85, 1.15);
    const pg = g.createRadialGradient(x, y - r * 0.25, r * 0.1, x, y, r);
    pg.addColorStop(0, 'rgba(255,255,255,0.95)');
    pg.addColorStop(0.65, 'rgba(250,252,255,0.75)');
    pg.addColorStop(1, 'rgba(235,242,252,0)');
    g.fillStyle = pg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // Soft shadow along the base.
  const base = g.createLinearGradient(0, h * 0.55, 0, h);
  base.addColorStop(0, 'rgba(150,165,190,0)'); base.addColorStop(1, 'rgba(150,165,190,0.18)');
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  return c;
}

function hexA(color: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return `rgba(120,150,255,${a})`;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
