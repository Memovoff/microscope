// A living pond-water drop. Agent based, drawn twice: transmitted light and
// fluorescence. Coordinates are millimetres, y grows downwards like a canvas.

export const DROP_RADIUS = 1.5;
export const SPECIMEN_SIZE = 1024;
export const TAU = Math.PI * 2;

const COUNTS = {
  paramecium: 14,
  euglena: 72,
  rotifer: 12,
  diatom: 68,
  amoeba: 7,
  bacterium: 940,
  fiber: 26,
  detritus: 64,
  bubble: 5,
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerpAngle = (from, to, k) => {
  let d = ((to - from + Math.PI * 3) % TAU) - Math.PI;
  return from + d * k;
};

const range = (rnd, min, max) => min + rnd() * (max - min);

export class Specimen {
  constructor(seed = 7) {
    this.seed = seed | 0;
    this.glow = null;
    this.reset(this.seed);
  }

  reset(seed = this.seed) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    this.time = 0;
    this.items = [];
    this.motes = [];
    this.spawn();
  }

  pick(rnd, min, max) {
    return min + rnd() * (max - min);
  }

  spawn() {
    const rnd = this.rng;
    const R = DROP_RADIUS * 0.94;

    // Organic flocs: most microbes cluster around decaying matter.
    const flocs = [];
    for (let i = 0; i < 11; i++) {
      const a = rnd() * TAU;
      const r = Math.sqrt(rnd()) * R * 0.88;
      flocs.push({
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        r: this.pick(rnd, 0.05, 0.19),
      });
    }
    this.flocs = flocs;
    const nearFloc = () => {
      const f = flocs[Math.floor(rnd() * flocs.length)];
      const a = rnd() * TAU;
      const rr = Math.sqrt(rnd()) * f.r;
      return { x: f.x + Math.cos(a) * rr, y: f.y + Math.sin(a) * rr };
    };
    const central = flocs
      .filter((f) => Math.hypot(f.x, f.y) < R * 0.5)
      .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
    this.hotspot = central[0] ?? flocs[0];

    // Pre-computed soft blotches for the water background.
    for (let i = 0; i < 90; i++) {
      const a = rnd() * TAU;
      const r = Math.sqrt(rnd()) * DROP_RADIUS;
      this.motes.push({
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        r: this.pick(rnd, 0.02, 0.3),
        a: this.pick(rnd, 0.03, 0.09),
      });
    }

    const add = (type, extra = {}) => {
      const a = rnd() * TAU;
      const r = Math.sqrt(rnd()) * R;
      const item = {
        type,
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        a: rnd() * TAU,
        phase: rnd() * TAU,
        spin: this.pick(rnd, -0.5, 0.5),
        size: 1,
        food: 0,
        feedTimer: 0,
        spots: [],
        dead: false,
        attached: false,
        ...extra,
      };
      this.items.push(item);
      return item;
    };

    for (let i = 0; i < COUNTS.paramecium; i++) {
      const item = add('paramecium', {
        ...(i === 0
          ? { x: this.hotspot.x + 0.06, y: this.hotspot.y - 0.03 }
          : rnd() < 0.18
            ? nearFloc()
            : null),
        size: this.pick(rnd, 0.16, 0.225),
        speed: this.pick(rnd, 0.055, 0.1),
      });
      for (let s = 0; s < 6; s++) {
        item.spots.push({
          x: this.pick(rnd, -0.28, 0.26),
          y: this.pick(rnd, -0.22, 0.22),
          r: this.pick(rnd, 0.025, 0.05),
          tint: s % 3 === 0 ? 1 : 0,
        });
      }
      for (let s = 0; s < 12; s++) {
        item.spots.push({
          granule: true,
          x: this.pick(rnd, -0.4, 0.4),
          y: this.pick(rnd, -0.3, 0.3),
          r: this.pick(rnd, 0.006, 0.012),
        });
      }
    }

    for (let i = 0; i < COUNTS.euglena; i++) {
      const item = add('euglena', {
        ...(i < 3
          ? { x: this.hotspot.x - 0.12 + i * 0.09, y: this.hotspot.y + 0.12 - i * 0.06 }
          : rnd() < 0.25
            ? nearFloc()
            : null),
        size: this.pick(rnd, 0.05, 0.078),
        speed: this.pick(rnd, 0.025, 0.055),
        light: this.pick(rnd, 0.2, 1),
      });
      for (let s = 0; s < 7; s++) {
        item.spots.push({
          x: this.pick(rnd, -0.3, 0.3),
          y: this.pick(rnd, -0.06, 0.06),
          r: this.pick(rnd, 0.02, 0.042),
          a: this.pick(rnd, -1, 1),
        });
      }
    }

    for (let i = 0; i < COUNTS.rotifer; i++) {
      add('rotifer', {
        ...(rnd() < 0.2 ? nearFloc() : null),
        size: this.pick(rnd, 0.12, 0.18),
        speed: this.pick(rnd, 0.02, 0.04),
        attached: rnd() < 0.7,
        spotSeed: rnd() * TAU,
      });
    }

    for (let i = 0; i < COUNTS.diatom; i++) {
      const item = add('diatom', {
        ...(rnd() < 0.45 ? nearFloc() : null),
        size: this.pick(rnd, 0.024, 0.065),
        shape: Math.floor(rnd() * 4),
        speed: this.pick(rnd, 0.002, 0.008),
      });
      for (let s = 0; s < 4; s++) {
        item.spots.push({
          x: this.pick(rnd, -0.25, 0.25),
          y: this.pick(rnd, -0.12, 0.12),
          r: this.pick(rnd, 0.05, 0.1),
        });
      }
    }

    for (let i = 0; i < COUNTS.amoeba; i++) {
      const item = add('amoeba', {
        size: this.pick(rnd, 0.13, 0.2),
        speed: this.pick(rnd, 0.006, 0.014),
        shape: rnd() * TAU,
      });
      for (let s = 0; s < 8; s++) {
        item.spots.push({
          x: this.pick(rnd, -0.26, 0.26),
          y: this.pick(rnd, -0.26, 0.26),
          r: this.pick(rnd, 0.02, 0.055),
        });
      }
    }

    for (let i = 0; i < COUNTS.bacterium; i++) {
      add('bacterium', {
        ...(rnd() < 0.74 ? nearFloc() : null),
        size: this.pick(rnd, 0.0016, 0.0034),
        speed: this.pick(rnd, 0.004, 0.012),
        rod: rnd() < 0.72,
        angle: rnd() * TAU,
      });
    }

    for (let i = 0; i < COUNTS.fiber; i++) {
      add('fiber', {
        size: this.pick(rnd, 0.25, 1.1),
        bend: this.pick(rnd, -0.2, 0.2),
        drift: this.pick(rnd, 0.0006, 0.002),
      });
    }

    for (let i = 0; i < COUNTS.detritus; i++) {
      const item = add('detritus', {
        ...(rnd() < 0.62 ? nearFloc() : null),
        size: this.pick(rnd, 0.01, 0.05),
        drift: this.pick(rnd, 0.0004, 0.0016),
      });
      for (let s = 0; s < 7; s++) {
        item.spots.push({
          a: rnd() * TAU,
          d: this.pick(rnd, 0.2, 0.95),
          r: this.pick(rnd, 0.03, 0.16),
        });
      }
    }

    for (let i = 0; i < COUNTS.bubble; i++) {
      add('bubble', { size: this.pick(rnd, 0.05, 0.17) });
    }
  }

  step(dt) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const t = this.time;
    const rnd = this.rng;
    const R = DROP_RADIUS;

    // A very slow convection current keeps the drop alive.
    const flowX = (y) => Math.sin(y * 3.1 + t * 0.12) * 0.0012;
    const flowY = (x) => Math.cos(x * 2.7 - t * 0.09) * 0.001;

    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.dead) continue;
      it.phase += dt * (it.type === 'paramecium' ? 9 : it.type === 'rotifer' ? 7 : 2.2);
      it.feedTimer = Math.max(0, (it.feedTimer ?? 0) - dt);

      const dx = it.x;
      const dy = it.y;
      const dist = Math.hypot(dx, dy);

      switch (it.type) {
        case 'paramecium': {
          it.a += (rnd() - 0.5) * 3.0 * dt;
          if (dist > R - 0.12) {
            const toCenter = Math.atan2(-dy, -dx);
            it.a = lerpAngle(it.a, toCenter, Math.min(1, dt * 4));
            if (dist > R - 0.035) it.a += (rnd() - 0.5) * 2.2;
          }
          const v = it.speed * (0.7 + 0.3 * Math.sin(it.phase * 0.5));
          it.x += Math.cos(it.a) * v * dt + flowX(it.y) * dt;
          it.y += Math.sin(it.a) * v * dt + flowY(it.x) * dt;

          // filter feeding, a few cells at a time
          if (it.feedTimer <= 0) {
            it.feedTimer = 0.45 + rnd() * 0.5;
            for (let j = 0; j < this.items.length; j++) {
              const other = this.items[j];
              if (other.type !== 'bacterium' || other.dead) continue;
              const d = Math.hypot(other.x - it.x, other.y - it.y);
              if (d < it.size * 0.28 + 0.01) {
                other.dead = true;
                it.food = Math.min(6, it.food + 1);
              }
            }
          }
          break;
        }
        case 'euglena': {
          const toLight = Math.atan2(-dy, -dx);
          const pull = 0.35 * it.light;
          it.a += (rnd() - 0.5) * 2.6 * dt;
          it.a = lerpAngle(it.a, toLight, Math.min(1, dt * pull));
          if (dist > R - 0.1) it.a = lerpAngle(it.a, Math.atan2(-dy, -dx), dt * 3);
          const v = it.speed;
          it.x += Math.cos(it.a) * v * dt + flowX(it.y) * dt;
          it.y += Math.sin(it.a) * v * dt + flowY(it.x) * dt;
          break;
        }
        case 'rotifer': {
          if (it.attached) {
            if (rnd() < dt * 0.02) {
              it.attached = false;
              it.a = rnd() * TAU;
            }
          } else {
            it.a += (rnd() - 0.5) * 2.2 * dt;
            it.x += Math.cos(it.a) * it.speed * dt + flowX(it.y) * dt;
            it.y += Math.sin(it.a) * it.speed * dt + flowY(it.x) * dt;
            if (dist > R - 0.12) it.a = lerpAngle(it.a, Math.atan2(-dy, -dx), dt * 3);
            if (rnd() < dt * 0.12) it.attached = true;
          }
          break;
        }
        case 'diatom': {
          it.a += it.spin * dt * 0.25;
          it.x += Math.cos(it.a) * it.speed * dt + flowX(it.y) * dt;
          it.y += Math.sin(it.a) * it.speed * dt + flowY(it.x) * dt;
          it.x += (rnd() - 0.5) * 0.0012 * dt;
          it.y += (rnd() - 0.5) * 0.0012 * dt;
          if (dist > R - 0.05) it.a = lerpAngle(it.a, Math.atan2(-dy, -dx), dt * 3);
          break;
        }
        case 'amoeba': {
          it.shape += dt * 0.35;
          it.a += (rnd() - 0.5) * 0.9 * dt;
          const v = it.speed * (0.6 + 0.4 * Math.sin(it.shape * 0.8));
          it.x += Math.cos(it.a) * v * dt + flowX(it.y) * dt;
          it.y += Math.sin(it.a) * v * dt + flowY(it.x) * dt;
          if (dist > R - 0.16) it.a = lerpAngle(it.a, Math.atan2(-dy, -dx), dt * 3);
          if (it.feedTimer <= 0) {
            it.feedTimer = 0.7 + rnd() * 0.8;
            for (let j = 0; j < this.items.length; j++) {
              const other = this.items[j];
              if (other.type !== 'bacterium' || other.dead) continue;
              if (Math.hypot(other.x - it.x, other.y - it.y) < it.size * 0.42) {
                other.dead = true;
                it.food = Math.min(5, it.food + 1);
              }
            }
          }
          break;
        }
        case 'bacterium': {
          it.x += Math.cos(it.angle) * it.speed * dt + flowX(it.y) * dt;
          it.y += Math.sin(it.angle) * it.speed * dt + flowY(it.x) * dt;
          it.angle += (rnd() - 0.5) * 5.5 * dt;
          if (dist > R - 0.03) it.angle = Math.atan2(-dy, -dx) + (rnd() - 0.5) * 0.8;
          break;
        }
        case 'fiber': {
          it.x += flowX(it.y) * dt * 0.5;
          it.y += flowY(it.x) * dt * 0.5;
          break;
        }
        default: {
          it.x += flowX(it.y) * dt * 0.4;
          it.y += flowY(it.x) * dt * 0.4;
        }
      }

      // Keep everything inside the drop; the rim is a soft wall.
      const r = Math.hypot(it.x, it.y);
      const limit = R - (it.type === 'bacterium' ? 0.02 : 0.03);
      if (r > limit) {
        const k = limit / r;
        it.x *= k;
        it.y *= k;
        if (it.type === 'paramecium' || it.type === 'euglena' || it.type === 'rotifer') {
          it.a = Math.atan2(-it.y, -it.x) + (rnd() - 0.5) * 0.6;
        }
      }
    }

    // Remove eaten bacteria, add a slow trickle of new ones near detritus.
    if (this.items.some((it) => it.dead)) {
      this.items = this.items.filter((it) => !it.dead);
    }
    const bac = this.items.reduce((n, it) => n + (it.type === 'bacterium' ? 1 : 0), 0);
    if (bac < 900 && rnd() < dt * 4.0) {
      const host = this.items.find((it) => it.type === 'detritus');
      const base = host ?? { x: 0, y: 0 };
      const n = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const a = rnd() * TAU;
        const rr = rnd() * 0.09;
        this.items.push({
          type: 'bacterium',
          x: base.x + Math.cos(a) * rr,
          y: base.y + Math.sin(a) * rr,
          a: rnd() * TAU,
          angle: rnd() * TAU,
          phase: rnd() * TAU,
          spin: 0,
          size: range(rnd, 0.0016, 0.0034),
          speed: range(rnd, 0.004, 0.012),
          rod: rnd() < 0.72,
          food: 0,
          feedTimer: 0,
          spots: [],
          dead: false,
          attached: false,
        });
      }
    }
  }

  count(type) {
    return this.items.reduce((n, it) => n + (it.type === type ? 1 : 0), 0);
  }

  ensureSprites() {
    if (this.glow || typeof document === 'undefined') return;
    const make = (r, g, b) => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, `rgba(${r},${g},${b},1)`);
      grd.addColorStop(0.22, `rgba(${r},${g},${b},0.55)`);
      grd.addColorStop(0.55, `rgba(${r},${g},${b},0.16)`);
      grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, 64, 64);
      return c;
    };
    this.glow = {
      tritc: make(255, 72, 52),
      gfp: make(74, 255, 138),
      dapi: make(74, 128, 255),
    };
  }

  draw(transCtx, fluorCtx, view) {
    this.ensureSprites();
    const size = transCtx.canvas.width;
    const scale = size / view.fov;
    const half = view.fov / 2;
    const sx = (x) => (x - view.cx) * scale + size / 2;
    const sy = (y) => (y - view.cy) * scale + size / 2;
    const t = this.time;

    transCtx.setTransform(1, 0, 0, 1, 0, 0);
    transCtx.globalAlpha = 1;
    transCtx.globalCompositeOperation = 'source-over';

    // Water background. The optics shader adds the final illumination falloff.
    const bg = transCtx.createRadialGradient(
      size * 0.5,
      size * 0.42,
      size * 0.05,
      size * 0.5,
      size * 0.5,
      size * 0.72,
    );
    bg.addColorStop(0, '#e9edde');
    bg.addColorStop(0.55, '#e2e8d7');
    bg.addColorStop(1, '#d5dfcf');
    transCtx.fillStyle = bg;
    transCtx.fillRect(0, 0, size, size);

    for (const m of this.motes) {
      const mx = sx(m.x);
      const my = sy(m.y);
      const mr = m.r * scale;
      if (mx < -mr || my < -mr || mx > size + mr || my > size + mr) continue;
      const g = transCtx.createRadialGradient(mx, my, 0, mx, my, mr);
      g.addColorStop(0, `rgba(132,154,128,${m.a})`);
      g.addColorStop(1, 'rgba(150,170,145,0)');
      transCtx.fillStyle = g;
      transCtx.beginPath();
      transCtx.arc(mx, my, mr, 0, TAU);
      transCtx.fill();
    }

    // Fluorophore field
    fluorCtx.setTransform(1, 0, 0, 1, 0, 0);
    fluorCtx.globalCompositeOperation = 'source-over';
    fluorCtx.fillStyle = '#000';
    fluorCtx.fillRect(0, 0, size, size);
    const haze = fluorCtx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.55);
    haze.addColorStop(0, 'rgba(20,40,60,0.12)');
    haze.addColorStop(1, 'rgba(0,0,0,0)');
    fluorCtx.fillStyle = haze;
    fluorCtx.fillRect(0, 0, size, size);
    fluorCtx.globalCompositeOperation = 'lighter';

    const order = ['bubble', 'fiber', 'detritus', 'diatom', 'euglena', 'paramecium', 'amoeba', 'rotifer', 'bacterium'];
    const sorted = this.items.slice().sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));

    for (const it of sorted) {
      const margin = it.size * scale + 16;
      const px = sx(it.x);
      const py = sy(it.y);
      if (px < -margin || py < -margin || px > size + margin || py > size + margin) continue;
      drawTrans[it.type](transCtx, it, px, py, scale, t);
      drawFluor[it.type](fluorCtx, it, px, py, scale, t, this.glow);
    }

    fluorCtx.globalCompositeOperation = 'source-over';
  }
}

/* ------------------------------------------------------------------ */
/* transmitted light                                                    */
/* ------------------------------------------------------------------ */

const bodyFill = (ctx, w, top, bottom) => {
  const g = ctx.createLinearGradient(0, -w, 0, w);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
};

function parameciumPath(ctx, L, W) {
  ctx.beginPath();
  ctx.moveTo(L * 0.5, 0);
  ctx.bezierCurveTo(L * 0.41, -W * 0.56, L * 0.02, -W * 0.53, -L * 0.3, -W * 0.4);
  ctx.bezierCurveTo(-L * 0.47, -W * 0.31, -L * 0.5, W * 0.2, -L * 0.34, W * 0.36);
  ctx.bezierCurveTo(-L * 0.08, W * 0.55, L * 0.36, W * 0.5, L * 0.5, 0);
  ctx.closePath();
}

const drawTrans = {
  paramecium(ctx, it, x, y, scale, t) {
    const L = it.size * scale;
    if (L < 3) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const W = L * 0.34;

    if (L < 12) {
      ctx.fillStyle = 'rgba(120,150,130,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 0, L * 0.5, W * 0.5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      return;
    }

    parameciumPath(ctx, L, W);
    ctx.fillStyle = bodyFill(ctx, W * 0.5, 'rgba(214,228,208,0.46)', 'rgba(136,176,150,0.4)');
    ctx.fill();
    ctx.lineWidth = Math.max(0.55, L * 0.005);
    ctx.strokeStyle = 'rgba(34,58,48,0.62)';
    ctx.stroke();
    ctx.save();
    ctx.scale(0.9, 0.84);
    parameciumPath(ctx, L, W);
    ctx.strokeStyle = 'rgba(238,246,232,0.22)';
    ctx.lineWidth = Math.max(0.4, L * 0.004);
    ctx.stroke();
    ctx.restore();

    if (L > 48) {
      ctx.save();
      ctx.lineWidth = Math.max(0.55, L * 0.0035);
      ctx.strokeStyle = 'rgba(46,76,64,0.24)';
      ctx.beginPath();
      const n = 46;
      for (let i = 0; i < n; i++) {
        const th = (i / n) * TAU + 0.04;
        const bx = Math.cos(th) * L * 0.435;
        const by = Math.sin(th) * W * 0.43;
        const beat = Math.sin(t * 11 + i * 0.62 + it.phase);
        const len = L * (0.02 + 0.017 * (beat * 0.5 + 0.5));
        const nx = Math.cos(th) * 0.85;
        const ny = Math.sin(th) * 1.6;
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + nx * len, by + ny * len);
      }
      ctx.stroke();
      ctx.restore();

      // oral groove
      ctx.beginPath();
      ctx.moveTo(L * 0.22, W * 0.06);
      ctx.quadraticCurveTo(L * 0.02, W * 0.3, -L * 0.24, W * 0.2);
      ctx.strokeStyle = 'rgba(52,78,64,0.3)';
      ctx.lineWidth = Math.max(0.6, L * 0.012);
      ctx.stroke();
    }

    // macronucleus
    const nr = L * 0.12;
    ctx.beginPath();
    ctx.ellipse(L * 0.02, -W * 0.02, nr, nr * 0.55, -0.15, 0, TAU);
    ctx.fillStyle = 'rgba(52,74,80,0.46)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(38,58,64,0.35)';
    ctx.lineWidth = Math.max(0.5, L * 0.004);
    ctx.stroke();

    // contractile vacuoles
    for (const [vx, vy] of [
      [L * 0.29, -W * 0.22],
      [-L * 0.26, W * 0.14],
    ]) {
      const r = Math.max(1, L * 0.048);
      const g = ctx.createRadialGradient(vx, vy, 0, vx, vy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.7, 'rgba(230,245,240,0.18)');
      g.addColorStop(1, 'rgba(120,150,140,0.15)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(vx, vy, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,90,80,0.28)';
      ctx.lineWidth = Math.max(0.4, L * 0.003);
      ctx.stroke();
    }

    // food vacuoles
    const shown = Math.min(it.food + 2, it.spots.length);
    for (let i = 0; i < shown; i++) {
      const s = it.spots[i];
      if (s.granule) continue;
      const r = Math.max(0.8, s.r * L);
      ctx.beginPath();
      ctx.arc(s.x * L, s.y * W * 1.2, r, 0, TAU);
      ctx.fillStyle = s.tint && i < it.food ? 'rgba(80,128,82,0.34)' : 'rgba(238,248,236,0.26)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,92,78,0.26)';
      ctx.lineWidth = Math.max(0.35, L * 0.0025);
      ctx.stroke();
    }

    // granules
    ctx.fillStyle = 'rgba(60,90,74,0.22)';
    for (const s of it.spots) {
      if (!s.granule) continue;
      ctx.beginPath();
      ctx.arc(s.x * L, s.y * W, Math.max(0.5, s.r * L), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  },

  euglena(ctx, it, x, y, scale, t) {
    const L = it.size * scale;
    if (L < 3) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const W = L * 0.19;

    if (L < 10) {
      ctx.fillStyle = 'rgba(110,160,110,0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 0, L * 0.5, W * 0.5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(L * 0.52, 0);
    ctx.bezierCurveTo(L * 0.34, -W * 0.52, L * 0.1, -W * 0.5, -L * 0.12, -W * 0.42);
    ctx.bezierCurveTo(-L * 0.38, -W * 0.32, -L * 0.52, -W * 0.08, -L * 0.52, 0);
    ctx.bezierCurveTo(-L * 0.52, W * 0.08, -L * 0.38, W * 0.32, -L * 0.12, W * 0.42);
    ctx.bezierCurveTo(L * 0.1, W * 0.5, L * 0.34, W * 0.52, L * 0.52, 0);
    ctx.closePath();
    ctx.fillStyle = bodyFill(ctx, W * 0.5, 'rgba(196,224,166,0.52)', 'rgba(96,152,96,0.44)');
    ctx.fill();
    ctx.strokeStyle = 'rgba(46,88,54,0.62)';
    ctx.lineWidth = Math.max(0.5, L * 0.007);
    ctx.stroke();

    if (L > 42) {
      // pellicle striations
      ctx.save();
      ctx.beginPath();
      ctx.rect(-L * 0.52, -W * 0.5, L * 1.04, W);
      ctx.clip();
      ctx.strokeStyle = 'rgba(58,104,62,0.13)';
      ctx.lineWidth = Math.max(0.35, L * 0.003);
      for (let k = -10; k <= 10; k++) {
        const xx = k * L * 0.045;
        ctx.moveTo(xx - W * 0.6, -W);
        ctx.lineTo(xx + W * 0.6, W);
      }
      ctx.stroke();
      ctx.restore();

      // chloroplasts
      for (const s of it.spots) {
        ctx.save();
        ctx.translate(s.x * L, s.y * W);
        ctx.rotate(s.a);
        ctx.fillStyle = 'rgba(58,132,60,0.5)';
        ctx.beginPath();
        ctx.ellipse(0, 0, s.r * L * 1.55, s.r * L * 0.62, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(38,96,44,0.28)';
        ctx.lineWidth = Math.max(0.3, L * 0.003);
        ctx.stroke();
        ctx.restore();
      }

      // paramylon bodies
      ctx.fillStyle = 'rgba(238,246,218,0.42)';
      for (let k = 0; k < 9; k++) {
        const px = (Math.sin(k * 2.1 + it.phase) * 0.32) * L;
        const py = (Math.cos(k * 1.7 + it.phase) * 0.22) * W;
        ctx.beginPath();
        ctx.ellipse(px, py, L * 0.016, L * 0.01, k, 0, TAU);
        ctx.fill();
      }

      // eyespot
      ctx.fillStyle = 'rgba(204,74,28,0.8)';
      ctx.beginPath();
      ctx.arc(L * 0.35, -W * 0.28, Math.max(1, L * 0.034), 0, TAU);
      ctx.fill();

      // nucleus
      ctx.fillStyle = 'rgba(82,104,104,0.4)';
      ctx.beginPath();
      ctx.ellipse(-L * 0.02, 0, L * 0.06, L * 0.035, 0, 0, TAU);
      ctx.fill();

      // flagellum
      ctx.beginPath();
      const baseX = L * 0.5;
      for (let s = 0; s <= 18; s++) {
        const u = s / 18;
        const fx = baseX + u * L * 0.75;
        const fy = Math.sin(u * 7.5 - t * 7 + it.phase) * L * 0.055 * (0.2 + u);
        if (s === 0) ctx.moveTo(fx, fy);
        else ctx.lineTo(fx, fy);
      }
      ctx.strokeStyle = 'rgba(64,110,72,0.42)';
      ctx.lineWidth = Math.max(0.4, L * 0.005);
      ctx.stroke();
    }
    ctx.restore();
  },

  rotifer(ctx, it, x, y, scale, t) {
    const L = it.size * scale;
    if (L < 4) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const W = L * 0.44;

    ctx.beginPath();
    ctx.moveTo(L * 0.44, 0);
    ctx.bezierCurveTo(L * 0.4, -W * 0.5, L * 0.05, -W * 0.52, -L * 0.12, -W * 0.34);
    ctx.bezierCurveTo(-L * 0.36, -W * 0.2, -L * 0.42, W * 0.12, -L * 0.34, W * 0.24);
    ctx.bezierCurveTo(-L * 0.1, W * 0.44, L * 0.28, W * 0.44, L * 0.44, 0);
    ctx.closePath();
    ctx.fillStyle = bodyFill(ctx, W * 0.5, 'rgba(210,224,210,0.42)', 'rgba(150,182,158,0.38)');
    ctx.fill();
    ctx.strokeStyle = 'rgba(48,70,58,0.62)';
    ctx.lineWidth = Math.max(0.5, L * 0.005);
    ctx.stroke();

    if (L < 22) {
      ctx.restore();
      return;
    }

    // Corona: two ciliated lobes rather than mechanical wheels.
    const headX = L * 0.3;
    for (const side of [-1, 1]) {
      const cy = side * W * 0.3;
      ctx.beginPath();
      ctx.ellipse(headX, cy, L * 0.1, W * 0.2, side * 0.25, 0, TAU);
      ctx.fillStyle = 'rgba(224,234,218,0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(62,92,74,0.4)';
      ctx.lineWidth = Math.max(0.4, L * 0.0028);
      ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * TAU + it.phase * 0.35 * side;
        const rx = headX + Math.cos(a) * L * 0.1;
        const ry = cy + Math.sin(a) * W * 0.2;
        const out = L * (0.016 + 0.012 * Math.sin(t * 13 + k * 0.9));
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + Math.cos(a) * out, ry + Math.sin(a) * out);
      }
      ctx.strokeStyle = 'rgba(66,100,82,0.28)';
      ctx.lineWidth = Math.max(0.3, L * 0.0022);
      ctx.stroke();
    }

    // Gut and stomach.
    ctx.beginPath();
    ctx.moveTo(L * 0.16, W * 0.02);
    ctx.quadraticCurveTo(-L * 0.05, W * 0.16, -L * 0.28, W * 0.06);
    ctx.strokeStyle = 'rgba(132,110,72,0.3)';
    ctx.lineWidth = Math.max(0.7, L * 0.016);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-L * 0.12, W * 0.06, L * 0.075, W * 0.09, 0.2, 0, TAU);
    ctx.fillStyle = 'rgba(150,126,80,0.2)';
    ctx.fill();

    // Foot with toes.
    ctx.beginPath();
    ctx.moveTo(-L * 0.34, 0);
    ctx.lineTo(-L * 0.52, 0);
    ctx.moveTo(-L * 0.5, 0);
    ctx.lineTo(-L * 0.56, -W * 0.05);
    ctx.moveTo(-L * 0.5, 0);
    ctx.lineTo(-L * 0.56, W * 0.05);
    ctx.strokeStyle = 'rgba(62,86,72,0.32)';
    ctx.lineWidth = Math.max(0.5, L * 0.007);
    ctx.stroke();

    ctx.restore();
  },

  diatom(ctx, it, x, y, scale, t) {
    const L = it.size * scale;
    if (L < 2.5) {
      ctx.fillStyle = 'rgba(160,140,90,0.4)';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.6, L * 0.5), 0, TAU);
      ctx.fill();
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const r = L * 0.5;
    ctx.lineWidth = Math.max(0.5, L * 0.011);
    ctx.strokeStyle = 'rgba(116,96,54,0.7)';
    ctx.fillStyle = 'rgba(212,192,142,0.36)';

    if (it.shape === 0) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      if (L > 18) {
        ctx.beginPath();
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * TAU;
          ctx.moveTo(Math.cos(a) * r * 0.28, Math.sin(a) * r * 0.28);
          ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
        }
        ctx.strokeStyle = 'rgba(128,104,58,0.16)';
        ctx.lineWidth = Math.max(0.3, L * 0.004);
        ctx.stroke();
        ctx.fillStyle = 'rgba(196,170,102,0.28)';
        for (let k = 0; k < 11; k++) {
          const a = (k / 11) * TAU + it.phase * 0.05;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.16, r * 0.1, a, 0, TAU);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.2, 0, TAU);
        ctx.fillStyle = 'rgba(232,214,166,0.2)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(110,90,48,0.28)';
        ctx.stroke();
      }
    } else if (it.shape === 1) {
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.quadraticCurveTo(0, -r * 0.62, -r, 0);
      ctx.quadraticCurveTo(0, r * 0.62, r, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (L > 18) {
        ctx.beginPath();
        ctx.moveTo(-r * 0.9, 0);
        ctx.lineTo(r * 0.9, 0);
        ctx.strokeStyle = 'rgba(112,90,48,0.35)';
        ctx.lineWidth = Math.max(0.35, L * 0.005);
        ctx.stroke();
        ctx.beginPath();
        for (let k = -3; k <= 3; k++) {
          const xx = (k / 4) * r * 0.7;
          ctx.moveTo(xx, -r * 0.35);
          ctx.lineTo(xx, r * 0.35);
        }
        ctx.stroke();
      }
    } else if (it.shape === 2) {
      // rounded triangular diatom
      const pts = [0, 1, 2].map((k) => {
        const a = -Math.PI / 2 + (k / 3) * TAU;
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      });
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      ctx.beginPath();
      ctx.moveTo(mid(pts[0], pts[1]).x, mid(pts[0], pts[1]).y);
      for (let k = 0; k < 3; k++) {
        const v = pts[(k + 1) % 3];
        const m = mid(pts[(k + 1) % 3], pts[(k + 2) % 3]);
        ctx.quadraticCurveTo(v.x, v.y, m.x, m.y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (L > 16) {
        ctx.beginPath();
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * TAU;
          ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
          ctx.lineTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
        }
        ctx.strokeStyle = 'rgba(132,110,60,0.18)';
        ctx.lineWidth = Math.max(0.3, L * 0.004);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.14, 0, TAU);
        ctx.strokeStyle = 'rgba(110,90,48,0.32)';
        ctx.stroke();
      }
    } else {
      // navicula: elongate, pointed ends, visible raphe
      const w = r * 1.75;
      const h = r * 0.66;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0);
      ctx.quadraticCurveTo(-w * 0.18, -h, w / 2, 0);
      ctx.quadraticCurveTo(-w * 0.18, h, -w / 2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (L > 14) {
        ctx.beginPath();
        ctx.moveTo(-w * 0.46, 0);
        ctx.lineTo(w * 0.46, 0);
        ctx.strokeStyle = 'rgba(120,98,52,0.32)';
        ctx.lineWidth = Math.max(0.3, L * 0.004);
        ctx.stroke();
        ctx.beginPath();
        for (let k = -5; k <= 5; k++) {
          const xx = (k / 12) * w;
          const half = h * (1 - Math.pow(Math.abs(k) / 6.4, 2)) * 0.78;
          ctx.moveTo(xx, -half);
          ctx.lineTo(xx, half);
        }
        ctx.strokeStyle = 'rgba(132,110,60,0.2)';
        ctx.lineWidth = Math.max(0.25, L * 0.003);
        ctx.stroke();
      }
    }
    ctx.restore();
  },

  amoeba(ctx, it, x, y, scale, t) {
    const L = it.size * scale;
    if (L < 9) {
      ctx.fillStyle = 'rgba(170,190,170,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.8, L * 0.5), 0, TAU);
      ctx.fill();
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    const R = L * 0.5;
    const pts = 54;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * TAU;
      const rr =
        R *
        (1 +
          0.16 * Math.sin(3 * a + it.shape) +
          0.1 * Math.sin(5 * a - it.shape * 0.7) +
          0.06 * Math.sin(7 * a + it.shape * 1.3));
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(202,216,194,0.5)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(46,68,52,0.7)';
    ctx.lineWidth = Math.max(0.6, L * 0.006);
    ctx.stroke();

    if (L > 30) {
      const nr = L * 0.13;
      ctx.fillStyle = 'rgba(70,92,94,0.36)';
      ctx.beginPath();
      ctx.ellipse(-L * 0.04, L * 0.02, nr, nr * 0.7, 0.4, 0, TAU);
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        const s = it.spots[i];
        const r = Math.max(1, s.r * L);
        ctx.beginPath();
        ctx.arc(s.x * L, s.y * L, r, 0, TAU);
        ctx.fillStyle = 'rgba(242,248,236,0.25)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(72,96,80,0.24)';
        ctx.lineWidth = Math.max(0.35, L * 0.003);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(70,100,82,0.2)';
      for (let i = 5; i < it.spots.length; i++) {
        const s = it.spots[i];
        ctx.beginPath();
        ctx.arc(s.x * L, s.y * L, Math.max(0.5, s.r * L * 0.35), 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  },

  bacterium(ctx, it, x, y, scale, t) {
    const L = it.size * scale;
    if (L < 1.1) {
      ctx.fillStyle = 'rgba(86,118,86,0.32)';
      ctx.fillRect(x, y, 1, 1);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.angle + (it.rod ? 0 : Math.PI / 2));
    const half = L * 0.5;
    const rad = L * (it.rod ? 0.26 : 0.42);
    ctx.fillStyle = 'rgba(130,178,124,0.5)';
    ctx.strokeStyle = 'rgba(46,82,50,0.5)';
    ctx.lineWidth = Math.max(0.35, L * 0.06);
    ctx.beginPath();
    ctx.ellipse(0, 0, half, rad, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    if (L > 9) {
      ctx.beginPath();
      ctx.moveTo(0, -rad * 0.8);
      ctx.lineTo(0, rad * 0.8);
      ctx.strokeStyle = 'rgba(64,96,66,0.25)';
      ctx.lineWidth = Math.max(0.3, L * 0.03);
      ctx.stroke();
    }
    ctx.restore();
  },

  fiber(ctx, it, x, y, scale) {
    const L = it.size * scale;
    if (L < 4) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    ctx.beginPath();
    ctx.moveTo(-L * 0.5, 0);
    ctx.quadraticCurveTo(0, it.bend * L, L * 0.5, 0);
    ctx.strokeStyle = 'rgba(74,92,72,0.32)';
    ctx.lineWidth = Math.max(0.7, L * 0.004);
    ctx.stroke();
    ctx.restore();
  },

  detritus(ctx, it, x, y, scale) {
    const L = it.size * scale;
    if (L < 1.5) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const r = L * 0.5;

    // A soft organic floc: overlapping translucent lobes, no hard outline.
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39996 + it.phase;
      const d = r * (0.18 + 0.52 * Math.abs(Math.sin(i * 1.7 + it.phase)));
      const rr = r * (0.26 + 0.26 * Math.abs(Math.cos(i * 1.3 + it.phase * 0.7)));
      const gx = Math.cos(a) * d;
      const gy = Math.sin(a) * d * 0.85;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, rr);
      g.addColorStop(0, 'rgba(126, 110, 74, 0.3)');
      g.addColorStop(0.65, 'rgba(104, 92, 62, 0.18)');
      g.addColorStop(1, 'rgba(92, 82, 54, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(gx, gy, rr, 0, TAU);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(88, 78, 50, 0.16)';
    for (const s of it.spots) {
      ctx.beginPath();
      ctx.arc(Math.cos(s.a) * r * s.d * 0.62, Math.sin(s.a) * r * s.d * 0.46, s.r * r * 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  },

  bubble(ctx, it, x, y, scale) {
    const L = it.size * scale;
    if (L < 3) return;
    const r = L * 0.5;
    const g = ctx.createRadialGradient(x, y, r * 0.05, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.02)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.9, 'rgba(64,74,66,0.3)');
    g.addColorStop(1, 'rgba(250,255,250,0.12)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.32, r * 0.32, Math.PI * 0.8, Math.PI * 1.6);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(0.5, r * 0.03);
    ctx.stroke();
  },
};

/* ------------------------------------------------------------------ */
/* fluorescence                                                         */
/* ------------------------------------------------------------------ */

function glowAt(ctx, sprites, channel, x, y, r, alpha) {
  const sprite = sprites[channel];
  if (!sprite) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

const drawFluor = {
  paramecium(ctx, it, x, y, scale, t, sprites) {
    const L = it.size * scale;
    if (L < 6) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const W = L * 0.34;
    glowAt(ctx, sprites, 'dapi', L * 0.02, -W * 0.02, L * 0.24, 0.62);
    glowAt(ctx, sprites, 'dapi', L * 0.22, -W * 0.12, L * 0.07, 0.35);
    glowAt(ctx, sprites, 'dapi', -L * 0.16, W * 0.08, L * 0.06, 0.3);
    for (const s of it.spots) {
      if (s.granule) glowAt(ctx, sprites, 'dapi', s.x * L, s.y * W, Math.max(2, L * 0.02), 0.22);
    }
    if (it.food > 0) {
      for (let i = 0; i < Math.min(it.food, it.spots.length); i++) {
        const s = it.spots[i];
        if (s.granule) continue;
        glowAt(ctx, sprites, 'gfp', s.x * L, s.y * W * 1.2, L * s.r * 1.4, 0.35);
      }
    }
    ctx.restore();
  },

  euglena(ctx, it, x, y, scale, t, sprites) {
    const L = it.size * scale;
    if (L < 5) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const W = L * 0.19;
    glowAt(ctx, sprites, 'gfp', 0, 0, L * 0.44, 0.22);
    for (const s of it.spots) {
      glowAt(ctx, sprites, 'tritc', s.x * L, s.y * W, L * s.r * 2.3, 0.4);
    }
    glowAt(ctx, sprites, 'tritc', L * 0.35, -W * 0.28, L * 0.09, 0.55);
    glowAt(ctx, sprites, 'gfp', L * 0.48, 0, L * 0.07, 0.24);
    ctx.restore();
  },

  rotifer(ctx, it, x, y, scale, t, sprites) {
    const L = it.size * scale;
    if (L < 8) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    const W = L * 0.46;
    glowAt(ctx, sprites, 'dapi', 0, 0, L * 0.18, 0.35);
    glowAt(ctx, sprites, 'gfp', -L * 0.1, W * 0.05, L * 0.16, 0.3);
    ctx.restore();
  },

  diatom(ctx, it, x, y, scale, t, sprites) {
    const L = it.size * scale;
    if (L < 4) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.a);
    glowAt(ctx, sprites, 'gfp', 0, 0, L * 0.3, 0.18);
    for (const s of it.spots) {
      glowAt(ctx, sprites, 'tritc', s.x * L, s.y * L, L * s.r * 2.5, 0.44);
    }
    ctx.restore();
  },

  amoeba(ctx, it, x, y, scale, t, sprites) {
    const L = it.size * scale;
    if (L < 10) return;
    ctx.save();
    ctx.translate(x, y);
    glowAt(ctx, sprites, 'dapi', -L * 0.04, L * 0.02, L * 0.22, 0.45);
    for (let i = 0; i < Math.min(it.food, 5); i++) {
      const s = it.spots[i];
      glowAt(ctx, sprites, 'gfp', s.x * L, s.y * L, L * s.r * 1.6, 0.3);
    }
    ctx.restore();
  },

  bacterium(ctx, it, x, y, scale, t, sprites) {
    const L = it.size * scale;
    if (L < 1.2) return;
    glowAt(ctx, sprites, 'gfp', x, y, Math.max(3.2, L * 2.4), 0.55);
    glowAt(ctx, sprites, 'dapi', x, y, Math.max(1.6, L * 1.1), 0.3);
  },

  fiber() {},
  detritus() {},
  bubble() {},
};
