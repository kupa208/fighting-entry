// effects.js — every piece of visual feedback in Rooftop Rumble that is
// not a fighter or a stage: the particle system (hit sparks, dust, the
// KO burst), floating combat text (damage numbers, combo callouts), the
// screen-shake controller and the centre-stage announcer that owns the
// ROUND / FIGHT! / K.O. banners.
//
// main.js used to grow these inline — a loose array of particle objects
// poked by a dozen call sites, floats drawn inside the particle pass, a
// shake number jittered with Math.random in the renderer. They live
// here now as four small classes with one job each, so the game loop
// just says what happened ("a kick landed here", "show FIGHT!") and
// this file decides how it looks and when it goes away.
//
// Coordinates follow the game's convention: x is stage pixels, y is an
// offset from the ground line (0 = floor, negative = up in the air),
// and draw() takes the ground's canvas Y to place things.

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------
// Particles. One pool, five kinds:
//   dot   — a small square of debris with gravity (hit chunks, dust
//           that has settled into falling)
//   spark — a short bright streak drawn along its velocity, the shape
//           that makes a landed hit read even in a shrunken screenshot
//   ring  — an expanding circle at the exact contact point
//   core  — a hot flash disc that shrinks away in a few frames
//   dust  — a soft slow puff: no gravity, drag instead, grows as it
//           fades (footfalls, landings, the KO body's skid)
// ---------------------------------------------------------------------
export class ParticleSystem {
  constructor(max = 480) {
    this.list = [];
    this.max = max;
  }

  clear() { this.list.length = 0; }

  get count() { return this.list.length; }

  push(p) {
    // The cap matters: a long rally must never let the pool grow until
    // the frame rate pays for somebody's combo. Oldest die first.
    if (this.list.length >= this.max) this.list.shift();
    this.list.push(p);
  }

  // A radial burst of debris dots — the generic "something hit
  // something" spray, also used for projectile impacts.
  burst(x, y, n, color, rng) {
    const r = rng || Math.random;
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, sp = 2 + r() * 6;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2,
        life: 18 + r() * 14, max: 32, color, size: 2 + r() * 4, kind: 'dot',
      });
    }
  }

  // The impact spark: a star of streaks, one expanding ring and a hot
  // core flash, all centred on the contact point. `big` is for kicks,
  // specials and blocked heavies — more streaks, longer reach.
  sparks(x, y, color, big) {
    const n = big ? 12 : 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random() * 0.5;
      const sp = (big ? 6 : 4) + Math.random() * 4;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 11 + Math.random() * 6, max: 17, color,
        size: big ? 22 : 15, kind: 'spark',
      });
    }
    this.push({ x, y, vx: 0, vy: 0, life: 9, max: 9, color: '#ffffff', size: big ? 12 : 7, kind: 'ring' });
    this.push({ x, y, vx: 0, vy: 0, life: 7, max: 7, color: '#fff3b0', size: big ? 26 : 17, kind: 'core' });
  }

  // Soft puffs that hug the floor: kicked up by jumps, landings and
  // footsteps. They drift outward, swell and thin out.
  dust(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      this.push({
        x: x + (Math.random() - 0.5) * 22, y: y - Math.random() * 3,
        vx: dir * (0.5 + Math.random() * 1.4), vy: -0.25 - Math.random() * 0.5,
        life: 22 + Math.random() * 12, max: 34, color: color || '#cfc4b8',
        size: 5 + Math.random() * 6, kind: 'dust',
      });
    }
  }

  // The finishing blow gets its own weather: a double spark star, a
  // fat ring, a rain of embers in the loser's colours and a dust ring
  // where the body lands. Fired once per round, so it can be lavish.
  koBurst(x, y, color) {
    this.sparks(x, y, '#ff5a3d', true);
    this.sparks(x, y, color, true);
    this.push({ x, y, vx: 0, vy: 0, life: 16, max: 16, color: '#ffffff', size: 20, kind: 'ring' });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, sp = 1.5 + Math.random() * 5;
      this.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3.5,
        life: 30 + Math.random() * 22, max: 52, color,
        size: 2.5 + Math.random() * 3.5, kind: 'dot',
      });
    }
    this.dust(x, -2, 10, '#b8a88f');
  }

  update() {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const p = l[i];
      p.life--;
      if (p.life <= 0) { l.splice(i, 1); continue; }
      p.x += p.vx;
      p.y += p.vy;
      if (p.kind === 'dot') p.vy += 0.3;               // debris falls
      else if (p.kind === 'spark') { p.vx *= 0.86; p.vy *= 0.86; }
      else if (p.kind === 'dust') { p.vx *= 0.94; p.vy *= 0.94; p.size += 0.25; }
      // ring and core stay pinned to the contact point
    }
  }

  draw(ctx, groundY) {
    for (const p of this.list) {
      const a = Math.max(0, p.life / p.max);
      const y = groundY + p.y;
      if (p.kind === 'spark') {
        ctx.globalAlpha = a;
        ctx.strokeStyle = p.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
        const len = p.size * a;
        const d = Math.hypot(p.vx, p.vy) || 1;
        ctx.beginPath();
        ctx.moveTo(p.x - (p.vx / d) * len, y - (p.vy / d) * len);
        ctx.lineTo(p.x, y);
        ctx.stroke();
      } else if (p.kind === 'ring') {
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = p.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(p.x, y, p.size + (1 - a) * 26, 0, TAU); ctx.stroke();
      } else if (p.kind === 'core') {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, y, p.size * a, 0, TAU); ctx.fill();
      } else if (p.kind === 'dust') {
        ctx.globalAlpha = a * 0.4;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, y, p.size, 0, TAU); ctx.fill();
      } else { // dot
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, y - p.size / 2, p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------
// Floating combat text: damage numbers, BLOCK notices, combo
// callouts. Each float rises, holds its colour, and fades over its
// last frames. `size` and `rise` let the important ones (a combo
// milestone, the final damage tick) shout louder than a jab's -6.
// ---------------------------------------------------------------------
export class FloatTexts {
  constructor() { this.list = []; }

  clear() { this.list.length = 0; }

  add(x, y, text, color, opts) {
    const o = opts || {};
    this.list.push({
      x, y, text, color,
      life: o.life || 40, max: o.life || 40,
      size: o.size || 20, rise: o.rise ?? 1,
    });
    if (this.list.length > 24) this.list.shift();
  }

  update() {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const f = l[i];
      f.y -= f.rise;
      f.life--;
      if (f.life <= 0) l.splice(i, 1);
    }
  }

  draw(ctx, groundY) {
    ctx.textAlign = 'center';
    for (const f of this.list) {
      const fadeIn = Math.min(1, (f.max - f.life) / 3 + 0.2);
      ctx.globalAlpha = Math.max(0, Math.min(f.life / (f.max * 0.5), fadeIn));
      ctx.font = `bold ${f.size}px sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,4,20,0.75)';
      const y = groundY + f.y;
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, y);
    }
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------
// Screen shake, trauma-based: hits add trauma, trauma decays at a
// steady rate, and the offset is trauma squared — so small hits tickle
// and only a kick, a special or a KO really rattles the stage, and
// overlapping hits build instead of restarting the jitter.
// ---------------------------------------------------------------------
export class Shake {
  constructor() { this.trauma = 0; }

  // Amounts are in the game's old shake units (a punch ~3, a KO ~12);
  // the divisor maps the biggest hit to just under full trauma.
  add(amount) { this.trauma = Math.min(1, this.trauma + amount / 15); }

  reset() { this.trauma = 0; }

  update() { this.trauma = Math.max(0, this.trauma - 0.035); }

  offset() {
    const mag = this.trauma * this.trauma * 16;
    if (mag < 0.05) return { x: 0, y: 0 };
    return { x: (Math.random() - 0.5) * 2 * mag, y: (Math.random() - 0.5) * 2 * mag };
  }
}

// ---------------------------------------------------------------------
// The announcer owns the big centre-stage banner element. Two modes:
// show() stays until something replaces it (ROUND 1, K.O.!), flash()
// shows and then clears itself after a counted number of frames
// (FIGHT!) — counted in update() ticks, not setTimeout, so hitstop and
// the screenshot freeze keep the banner exactly where the frame wants
// it. The pop animation restarts by re-adding its CSS class.
// ---------------------------------------------------------------------
export class Announcer {
  constructor(el) {
    this.el = el;
    this.left = 0; // frames until a flashed banner clears; 0 = sticky
  }

  render(text, sub) {
    this.el.innerHTML = text
      ? text + (sub ? `<div class="sub">${sub}</div>` : '')
      : '';
    this.el.classList.remove('pop');
    void this.el.offsetWidth; // restart the pop animation
    this.el.classList.add('pop');
  }

  show(text, sub) { this.left = 0; this.render(text, sub || ''); }

  flash(text, sub, frames) { this.left = frames || 40; this.render(text, sub || ''); }

  clear() { this.left = 0; this.el.innerHTML = ''; }

  update() {
    if (this.left > 0 && --this.left === 0) this.el.innerHTML = '';
  }
}

// ---------------------------------------------------------------------
// The combo badge: a pulsing "N HITS!" that hovers over a fighter who
// is putting a string together. It scales with the count (capped, so a
// long string stays readable) and breathes on the frame counter so it
// feels alive next to the frozen hitstop of the hit that earned it.
// Drawn in canvas space: x is the fighter's stage x, topY is a canvas
// Y just above the fighter's head.
// ---------------------------------------------------------------------
export function drawComboBadge(ctx, x, topY, hits, color, frame) {
  if (hits < 2) return;
  const pulse = 1 + Math.sin(frame * 0.35) * 0.07;
  const size = Math.min(34, 21 + hits * 1.6) * pulse;
  ctx.save();
  ctx.translate(x, topY);
  ctx.rotate(Math.sin(frame * 0.2) * 0.03);
  ctx.font = `900 ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,4,20,0.8)';
  const label = `${hits} HITS!`;
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(label, 0, 0);
  ctx.restore();
}
