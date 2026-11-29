// Rooftop Rumble — a two-player fighting game. Canvas 1280x720, 60fps.
// No libraries, no network, no assets: fighters are drawn procedurally,
// sound is synthesized WebAudio. Runs from its own static files.
import { FIGHTERS, MOVES, makeFighter, startMove, hurtbox, cpuIntent, noteHit, tickCombo } from './fighters.js';
import { sfx, ensureAudio, setEnabled } from './audio.js';
import { ParticleSystem, FloatTexts, Shake, Announcer, drawComboBadge } from './effects.js';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const W = 1280, H = 720, GROUND = 620, GRAV = 0.85;

export const ARENAS = {
  dojo:    { name: 'Dojo',    sky: ['#ffd9a0', '#ff9d6b'], sun: '#fff3c4', floor: '#8a5a33', floor2: '#6e4525' },
  rooftop: { name: 'Rooftop', sky: ['#2b3a6b', '#e8734a'], sun: '#ffcf7d', floor: '#3a3f4a', floor2: '#2c303a' },
  neon:    { name: 'Neon St.', sky: ['#160b2e', '#3d1a5e'], sun: '#ff5ea8', floor: '#221a33', floor2: '#181226' },
};

const G = {
  screen: 'title', // title | fight | matchEnd
  mode: 'cpu',     // cpu | versus
  arena: 'rooftop',
  p1def: FIGHTERS.kaze, p2def: FIGHTERS.bruno,
  p1: null, p2: null,
  round: 1, phase: 'intro', phaseT: 0, timer: 60, frame: 0,
  projectiles: [],
  hitstop: 0,
  keys: new Set(), paused: false, pressed: new Set(),
};
window.__game = G;

// All visual feedback lives in effects.js: one particle pool, one
// floating-text list, one trauma-based screen shake, and the
// announcer that owns the centre-stage banner element.
const fx = {
  particles: new ParticleSystem(),
  floats: new FloatTexts(),
  shake: new Shake(),
};
const announcer = new Announcer(document.getElementById('banner'));

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- setup ----------
function newRound() {
  G.p1 = makeFighter(G.p1def, 420, 1);
  G.p2 = makeFighter(G.p2def, 860, -1);
  G.p1.wins = G._w1 || 0; G.p2.wins = G._w2 || 0;
  G.projectiles = [];
  fx.particles.clear(); fx.floats.clear(); fx.shake.reset();
  G.timer = 60; G.phase = 'intro'; G.phaseT = 0;
  announcer.show(`ROUND ${G.round}`, 'First to 2 rounds — FIGHT!');
  sfx.round();
}

export function startMatch(mode, arena, p1id, p2id) {
  G.mode = mode; G.arena = arena;
  G.p1def = FIGHTERS[p1id]; G.p2def = FIGHTERS[p2id];
  G._w1 = 0; G._w2 = 0; G.round = 1;
  G.screen = 'fight';
  document.getElementById('menu').style.display = 'none';
  document.getElementById('endScreen').style.display = 'none';
  newRound();
}

// ---------- input ----------
const P1KEYS = { left: 'KeyA', right: 'KeyD', jump: 'KeyW', block: 'KeyS', punch: 'KeyF', kick: 'KeyG', special: 'KeyH' };
const P2KEYS = { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', block: 'ArrowDown', punch: 'Comma', kick: 'Period', special: 'Slash' };

window.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  ensureAudio();
  if (e.code === 'Space' && G.screen === 'fight') { G.paused = !G.paused; updatePauseBtn(); return; }
  if (e.repeat) return;
  G.keys.add(e.code);
  // Attack keys are edge-triggered: a tap shorter than one frame must
  // still fire, so record the press for the loop to consume.
  if (['KeyF', 'KeyG', 'KeyH', 'Comma', 'Period', 'Slash'].includes(e.code)) G.pressed.add(e.code);
  if (G.screen === 'title' && e.code === 'Enter') startMatch(G.mode, G.arena, G.p1def.id, G.p2def.id);
});
window.addEventListener('keyup', (e) => G.keys.delete(e.code));

function readIntent(f, keys, isP2) {
  const k = isP2 ? P2KEYS : P1KEYS;
  const out = {
    left: G.keys.has(k.left), right: G.keys.has(k.right),
    jump: G.keys.has(k.jump), block: G.keys.has(k.block),
    punch: G.keys.has(k.punch) || G.pressed.has(k.punch),
    kick: G.keys.has(k.kick) || G.pressed.has(k.kick),
    special: G.keys.has(k.special) || G.pressed.has(k.special),
  };
  G.pressed.delete(k.punch); G.pressed.delete(k.kick); G.pressed.delete(k.special);
  return out;
}

// ---------- combat ----------
function applyHit(att, def, move, dmgOverride) {
  const m = MOVES[move];
  const rawDmg = dmgOverride ?? (move === 'punch' ? att.def.punchDmg : move === 'kick' ? att.def.kickDmg : m.damage);
  const blocked = def.blocking && def.onGround && def.state !== 'hit';
  const contactX = def.x - att.facing * 32;
  if (blocked) {
    // Chip damage and a push, but the guard spark burst is the point:
    // a block has to *read* — blue-white sparks off the guard point
    // and a brief freeze, smaller than a clean hit's. A blocked hit
    // neither extends the attacker's combo nor breaks the defender's.
    def.hp = Math.max(0, def.hp - m.chip);
    def.vx = att.facing * 3; def.meter = Math.min(100, def.meter + 4);
    fx.particles.sparks(contactX, -84, '#9fd8ff', move === 'special');
    fx.particles.burst(contactX, -84, 5, '#9fd8ff');
    G.hitstop = Math.max(G.hitstop, 2);
    sfx.block(); fx.floats.add(def.x, -150, m.chip > 1 ? `BLOCK -${m.chip}` : 'BLOCK', '#9fd8ff');
  } else {
    // A clean hit feeds the combo system: the string grows, its
    // window refreshes, the defender's own string breaks, and the
    // damage is scaled by where in the string this hit landed.
    const dmg = noteHit(att, def, rawDmg);
    def.hp = Math.max(0, def.hp - dmg);
    def.state = 'hit'; def.stateT = 0; def.flash = 8;
    def.move = null; def.moveT = 0; // getting hit cancels your own move
    def.stun = move === 'kick' ? 16 : move === 'special' ? 18 : 12;
    def.vx = att.facing * m.kb;
    def.vy = move === 'kick' ? 3 : 0;
    att.meter = Math.min(100, att.meter + m.meter);
    def.meter = Math.min(100, def.meter + m.meter / 2);
    fx.particles.sparks(contactX, -84, '#ffe066', move !== 'punch');
    fx.particles.burst(contactX, -84, move === 'punch' ? 8 : 14, move === 'special' ? att.def.specialColor : '#ffe066');
    G.hitstop = Math.max(G.hitstop, m.hitstop); fx.shake.add(m.shake);
    if (move === 'kick') sfx.kick(); else if (move === 'special') sfx.punch(); else sfx.punch();
    fx.floats.add(def.x, -150, `-${dmg}`, '#ffe066');
    if (att.combo >= 2) {
      // The string is real now — call it out over the attacker's head
      // (the badge over their sprite keeps counting in render()). It
      // rises faster than the damage numbers so a rapid string stacks
      // into a readable staircase instead of one smeared blob.
      fx.floats.add(att.x, -196, `${att.combo} HIT COMBO!`, att.def.accent, { size: 24, life: 40, rise: 2.1 });
    }
  }
  att.hasHit = true;
}

function fireProjectile(f) {
  G.projectiles.push({
    x: f.x + f.facing * 40, y: -78, vx: f.facing * f.def.specialSpeed,
    owner: f, dmg: f.def.specialDamage, color: f.def.specialColor, life: 120,
  });
  sfx.special();
}

function updateFighter(f, foe, intent, isCPU) {
  if (f.ko) return;
  f.stateT++;
  if (f.flash > 0) f.flash--;
  const m = f.move ? MOVES[f.move] : null;

  if (f.state === 'attack' && m) {
    f.moveT++;
    const total = m.startup + m.active + m.recovery;
    if (f.move === 'special' && f.moveT === m.startup) fireProjectile(f);
    if (f.moveT >= m.startup && f.moveT < m.startup + m.active && !f.hasHit && f.move !== 'special') {
      const dist = Math.abs(foe.x - f.x);
      const inFront = (foe.x - f.x) * f.facing > 0;
      if (dist < m.reach + 30 && inFront && Math.abs(foe.y - f.y) < 90) applyHit(f, foe, f.move);
      else if (f.moveT === m.startup) sfx.whiff();
    }
    if (f.moveT >= total) { f.state = 'idle'; f.move = null; f.moveT = 0; }
    f.vx *= 0.8;
  } else if (f.state === 'hit') {
    if (f.stateT > f.stun) { f.state = 'idle'; f.stateT = 0; f.stun = 0; }
  } else {
    // free state: move / jump / block / attack
    f.blocking = !!intent.block && f.onGround;
    f.crouching = !!intent.block && f.onGround;
    const dir = (intent.right ? 1 : 0) - (intent.left ? 1 : 0);
    f.vx = f.blocking ? 0 : dir * f.def.speed;
    if (dir !== 0) f.walkPhase += 0.25;
    if (intent.jump && f.onGround) { f.vy = f.def.jump; f.onGround = false; sfx.jump(); fx.particles.dust(f.x, 0, 5); }
    let attacked = false;
    if (intent.special && f.meter >= 50) attacked = startMove(f, 'special');
    else if (intent.punch) attacked = startMove(f, 'punch');
    else if (intent.kick) attacked = startMove(f, 'kick');
    if (!attacked) f.state = f.blocking ? 'block' : !f.onGround ? 'jump' : dir !== 0 ? 'walk' : 'idle';
  }

  // physics
  f.vy -= GRAV; f.y += f.vy; f.x += f.vx;
  if (f.y <= 0) { f.y = 0; f.vy = 0; if (!f.onGround) fx.particles.dust(f.x, 0, 4); f.onGround = true; }
  f.x = Math.max(70, Math.min(W - 70, f.x));
  f.facing = foe.x >= f.x ? 1 : -1;
  if (f.hp <= 0 && !f.ko) { f.ko = true; f.state = 'ko'; }
}

// push fighters apart so they cannot walk through each other
function separate(a, b) {
  const dx = b.x - a.x, min = 58;
  if (Math.abs(dx) < min && Math.abs(a.y - b.y) < 100) {
    const push = (min - Math.abs(dx)) / 2 * (dx >= 0 ? 1 : -1);
    a.x -= push; b.x += push;
    a.x = Math.max(70, Math.min(W - 70, a.x));
    b.x = Math.max(70, Math.min(W - 70, b.x));
  }
}

function updateProjectiles() {
  for (const p of G.projectiles) {
    p.x += p.vx; p.life--;
    const foe = p.owner === G.p1 ? G.p2 : G.p1;
    const hb = hurtbox(foe);
    if (!foe.ko && p.x > hb.x && p.x < hb.x + hb.w && p.y > hb.y && p.y < hb.y + hb.h) {
      applyHit(p.owner, foe, 'special', p.dmg);
      p.life = 0; fx.particles.burst(p.x, p.y, 14, p.color);
    }
  }
  G.projectiles = G.projectiles.filter((p) => p.life > 0 && p.x > -40 && p.x < W + 40);
}

function endRound(winner) {
  G.phase = 'end'; G.phaseT = 0;
  if (winner) {
    winner.wins++;
    G._w1 = G.p1.wins; G._w2 = G.p2.wins;
    const loser = winner === G.p1 ? G.p2 : G.p1;
    loser.ko = true; loser.state = 'ko';
    announcer.show('K.O.!', `${winner.def.name} takes round ${G.round}`);
    sfx.ko(); fx.shake.add(14);
    fx.particles.koBurst(loser.x, -70, loser.def.color);
  } else {
    announcer.show('TIME UP', 'Draw round — replay!');
    sfx.round();
  }
}

// ---------- HUD ----------
function updateHUD() {
  const hp1 = document.getElementById('hp1'), hp2 = document.getElementById('hp2');
  hp1.style.width = `${Math.max(0, (G.p1.hp / G.p1.maxHp) * 100)}%`;
  hp2.style.width = `${Math.max(0, (G.p2.hp / G.p2.maxHp) * 100)}%`;
  hp1.classList.toggle('low', G.p1.hp < 30);
  hp2.classList.toggle('low', G.p2.hp < 30);
  document.getElementById('meter1').style.width = `${G.p1.meter}%`;
  document.getElementById('meter2').style.width = `${G.p2.meter}%`;
  document.getElementById('meter1').classList.toggle('ready', G.p1.meter >= 50);
  document.getElementById('meter2').classList.toggle('ready', G.p2.meter >= 50);
  document.getElementById('timer').textContent = Math.max(0, Math.ceil(G.timer));
  document.getElementById('name1').textContent = G.p1def.name;
  document.getElementById('name2').textContent = G.p2def.name;
  document.getElementById('wins1').textContent = '●'.repeat(G.p1.wins) + '○'.repeat(Math.max(0, 2 - G.p1.wins));
  document.getElementById('wins2').textContent = '●'.repeat(G.p2.wins) + '○'.repeat(Math.max(0, 2 - G.p2.wins));
}

// ---------- drawing ----------
function drawBackground() {
  const a = ARENAS[G.arena];
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, a.sky[0]); sky.addColorStop(1, a.sky[1]);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, GROUND);
  ctx.fillStyle = a.sun; ctx.beginPath(); ctx.arc(G.arena === 'neon' ? 1080 : 200, 120, 46, 0, Math.PI * 2); ctx.fill();
  // far skyline — remember the building rects so windows land on walls,
  // not floating in the sky
  ctx.fillStyle = 'rgba(20,16,40,0.45)';
  const rng = mulberry32(7);
  const buildings = [];
  let x = 0;
  while (x < W) { const bw = 60 + rng() * 90, bh = 90 + rng() * 160; ctx.fillRect(x, GROUND - bh, bw, bh); buildings.push([x, GROUND - bh, bw, bh]); x += bw + 8; }
  // lit windows, inside the buildings
  const wrng = mulberry32(21);
  ctx.fillStyle = 'rgba(255,220,120,0.75)';
  for (let i = 0; i < 90; i++) {
    const b = buildings[Math.floor(wrng() * buildings.length)];
    ctx.fillRect(b[0] + 8 + wrng() * (b[2] - 16), b[1] + 10 + wrng() * (b[3] - 20), 6, 8);
  }
  // floor
  ctx.fillStyle = a.floor; ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = a.floor2; ctx.fillRect(0, GROUND, W, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, GROUND + 26, W, 3);
  if (G.arena === 'dojo') {
    ctx.fillStyle = '#5d3a1e';
    ctx.fillRect(0, 0, 14, GROUND); ctx.fillRect(W - 14, 0, 14, GROUND);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = 'bold 64px serif'; ctx.textAlign = 'center';
    ctx.fillText('道', 90, 200); ctx.fillText('場', W - 90, 200);
  }
  if (G.arena === 'neon') {
    ctx.font = 'bold 34px monospace'; ctx.textAlign = 'left';
    ctx.fillStyle = '#ff5ea8'; ctx.fillText('RAMEN', 60, 300);
    ctx.fillStyle = '#39d5ff'; ctx.fillText('24H ARCADE', 940, 250);
    ctx.fillStyle = '#ffe066'; ctx.fillText('FIGHT!', 560, 180);
  }
  if (G.arena === 'rooftop') {
    ctx.fillStyle = '#22242e';
    ctx.fillRect(80, GROUND - 60, 120, 60); ctx.fillRect(1080, GROUND - 44, 100, 44);
    ctx.strokeStyle = '#22242e'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(1150, GROUND - 44); ctx.lineTo(1150, GROUND - 190); ctx.moveTo(1120, GROUND - 150); ctx.lineTo(1180, GROUND - 150); ctx.stroke();
    ctx.fillStyle = '#ff5a3d'; ctx.beginPath(); ctx.arc(1150, GROUND - 196, 6, 0, Math.PI * 2); ctx.fill();
  }
}

function drawFighter(f) {
  const px = f.x, py = GROUND - f.y;
  const c = f.def.color, dark = f.def.dark;
  const bulk = f.def.bulk, limb = f.def.limb;
  const torsoW = 40 * bulk, legLen = 58 * limb;
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(1.28, 1.28); // fighters read bigger on the 1280-wide stage
  if (f.ko) { ctx.rotate(f.facing * Math.PI / 2 * 0.92); ctx.translate(0, 6); }
  // shadow
  if (!f.ko) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(0, 2, 34 * bulk, 7, 0, 0, Math.PI * 2); ctx.fill();
  }
  const flash = f.flash > 0;
  const bob = f.state === 'idle' ? Math.sin(G.frame * 0.08 + (f === G.p2 ? 2 : 0)) * 2 : 0;
  const lean = f.state === 'hit' ? -f.facing * 0.18 : f.state === 'walk' ? f.facing * 0.08 : 0;
  ctx.rotate(lean);
  const hipY = -legLen;
  const legSwing = f.state === 'walk' ? Math.sin(f.walkPhase) * 14 : 0;
  const kicking = f.state === 'attack' && f.move === 'kick';
  const punching = f.state === 'attack' && f.move === 'punch';
  const m = f.move ? MOVES[f.move] : null;
  const prog = m && f.state === 'attack' ? Math.min(1, f.moveT / (m.startup + 2)) : 0;
  const ext = punching || kicking ? 26 + prog * 30 : 0;

  ctx.lineCap = 'round'; ctx.lineWidth = 11 * limb;
  // back leg
  ctx.strokeStyle = dark;
  ctx.beginPath(); ctx.moveTo(-4, hipY); ctx.lineTo(-10 - legSwing, 0); ctx.stroke();
  // front leg (extends on kick)
  ctx.strokeStyle = c;
  ctx.beginPath(); ctx.moveTo(4, hipY);
  if (kicking) ctx.lineTo(f.facing * (34 + ext), hipY + 6 + prog * 18);
  else ctx.lineTo(10 + legSwing, 0);
  ctx.stroke();
  // torso — width is the silhouette: Kaze narrow, Bruno a wall
  const torsoTop = hipY - 50;
  ctx.fillStyle = flash ? '#ffffff' : c;
  ctx.beginPath(); ctx.roundRect(-torsoW / 2, torsoTop + bob, torsoW, 54, 10); ctx.fill();
  // belt
  ctx.fillStyle = f.def.accent; ctx.fillRect(-torsoW / 2, hipY - 4 + bob, torsoW, 7);
  const shoulderY = torsoTop + 12 + bob;
  // back arm
  ctx.strokeStyle = dark; ctx.lineWidth = 9 * limb;
  ctx.beginPath(); ctx.moveTo(-8 * bulk, shoulderY); ctx.lineTo(-22 * bulk, hipY + 30 * limb + bob); ctx.stroke();
  // head
  const headR = 15 + bulk * 2;
  const headY = torsoTop - headR + 4 + bob;
  ctx.fillStyle = flash ? '#ffffff' : f.def.skin;
  ctx.beginPath(); ctx.arc(4, headY, headR, 0, Math.PI * 2); ctx.fill();
  // hair: Kaze wears a headband with a trailing tail; Bruno is flat-top
  if (f.def.headband) {
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(2, headY - 6, headR - 1, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = f.def.accent; ctx.fillRect(-headR + 2, headY - 6, headR * 2 + 4, 5);
    ctx.fillRect(-headR + 2, headY - 6, 5, 16); // trailing band
  } else {
    ctx.fillStyle = dark;
    ctx.fillRect(4 - headR, headY - headR - 3, headR * 2, 9); // flat top
    ctx.fillRect(4 - headR, headY - headR + 4, headR * 2, 4);
  }
  // front arm (extends on punch, guard on block) with a glove on the end
  ctx.strokeStyle = flash ? '#ffffff' : f.def.skin; ctx.lineWidth = 9 * limb;
  let handX, handY;
  ctx.beginPath(); ctx.moveTo(8 * bulk, shoulderY);
  if (f.state === 'block') { handX = f.facing * 26; handY = shoulderY + 4; ctx.lineTo(handX, handY); ctx.lineTo(handX + f.facing * 4, handY + 22); handY += 22; }
  else if (punching) { handX = f.facing * (30 + ext); handY = shoulderY + 2; ctx.lineTo(handX, handY); }
  else if (f.state === 'attack' && f.move === 'special') { handX = f.facing * 42; handY = shoulderY + 8; ctx.lineTo(handX, handY); } // both hands thrust out, casting
  else { handX = f.facing * 22; handY = hipY + 30 * limb + bob; ctx.lineTo(handX, handY); }
  ctx.stroke();
  ctx.fillStyle = flash ? '#ffffff' : dark;
  ctx.beginPath(); ctx.arc(handX, handY, f.def.glove, 0, Math.PI * 2); ctx.fill();
  // block shield: a bright guard arc in front of a blocking fighter, so
  // a block reads from across the stage (and in a shrunken screenshot)
  if (f.state === 'block' && !f.ko) {
    const pulse = 0.55 + Math.sin(G.frame * 0.3) * 0.15;
    ctx.strokeStyle = `rgba(159,216,255,${pulse})`; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(f.facing * 34, -78, 52, -1.15, 1.15, f.facing < 0); ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${pulse * 0.7})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(f.facing * 34, -78, 58, -1.0, 1.0, f.facing < 0); ctx.stroke();
  }
  // special glow
  if (f.state === 'attack' && f.move === 'special' && f.moveT >= 8) {
    ctx.fillStyle = f.def.specialColor; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.arc(f.facing * 44, -80, 12 + prog * 8, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawProjectiles() {
  for (const p of G.projectiles) {
    const y = GROUND + p.y;
    ctx.save();
    ctx.shadowColor = p.color; ctx.shadowBlur = 18;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.x, y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function render() {
  ctx.save();
  const off = fx.shake.offset();
  if (off.x || off.y) ctx.translate(off.x, off.y);
  drawBackground();
  if (G.screen === 'fight' && G.p1 && G.p2) {
    drawFighter(G.p1); drawFighter(G.p2);
    drawProjectiles();
    fx.particles.draw(ctx, GROUND);
    fx.floats.draw(ctx, GROUND);
    // Combo badges hover over whoever is running a string.
    drawComboBadge(ctx, G.p1.x, GROUND - G.p1.y - 192, G.p1.combo, G.p1.def.accent, G.frame);
    drawComboBadge(ctx, G.p2.x, GROUND - G.p2.y - 192, G.p2.combo, G.p2.def.accent, G.frame);
  }
  ctx.restore();
}

// ---------- main loop ----------
let last = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  if (!last) last = ts;
  if (ts - last < 1000 / 62) return; // ~60fps cap
  last = ts;
  G.frame++;
  if (G.screen === 'fight' && G.p1 && G.p2 && !G.paused) {
    if (G.hitstop > 0) { G.hitstop--; }
    else {
      G.phaseT++;
      if (G.phase === 'intro' && G.phaseT > 70) {
        G.phase = 'fight'; announcer.flash('FIGHT!', '', 40);
      } else if (G.phase === 'fight') {
        G.timer -= 1 / 60;
        const i1 = readIntent(G.p1, P1KEYS, false);
        const i2 = G.mode === 'cpu' ? cpuIntent(G.p2, G.p1, G.frame) : readIntent(G.p2, P2KEYS, true);
        updateFighter(G.p1, G.p2, i1, false);
        updateFighter(G.p2, G.p1, i2, true);
        separate(G.p1, G.p2);
        updateProjectiles();
        if (G.p1.hp <= 0) endRound(G.p2);
        else if (G.p2.hp <= 0) endRound(G.p1);
        else if (G.timer <= 0) endRound(G.p1.hp === G.p2.hp ? null : G.p1.hp > G.p2.hp ? G.p1 : G.p2);
      } else if (G.phase === 'end' && G.phaseT > 130) {
        if (G.p1.wins >= 2 || G.p2.wins >= 2) {
          const w = G.p1.wins >= 2 ? G.p1 : G.p2;
          G.screen = 'matchEnd';
          document.getElementById('endTitle').textContent = `${w.def.name} WINS!`;
          document.getElementById('endSub').textContent = `${w.def.name} — ${w.def.title} · ${G.p1.wins} : ${G.p2.wins}`;
          document.getElementById('endScreen').style.display = 'flex';
        } else if (G.p1.hp === G.p2.hp && G.timer <= 0) {
          G.round++; newRound();
        } else { G.round++; newRound(); }
      }
      fx.particles.update();
      fx.floats.update();
      fx.shake.update();
      announcer.update();
      tickCombo(G.p1); tickCombo(G.p2);
      updateHUD();
    }
  }
  render();
}

// ---------- menu wiring ----------
function updatePauseBtn() {
  document.getElementById('pauseBtn').textContent = G.paused ? '▶ Resume' : '⏸ Pause';
}
document.getElementById('pauseBtn').addEventListener('click', () => { G.paused = !G.paused; updatePauseBtn(); });
document.getElementById('soundBtn').addEventListener('click', (e) => {
  const on = !sfxOn(); setEnabled(on);
  e.target.textContent = on ? '🔊 Sound' : '🔇 Muted';
  e.target.classList.toggle('on', on);
});
function sfxOn() { return document.getElementById('soundBtn').textContent.includes('Sound'); }

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  G.mode = b.dataset.mode; ensureAudio(); sfx.select();
  document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('[data-arena]').forEach((b) => b.addEventListener('click', () => {
  G.arena = b.dataset.arena; ensureAudio(); sfx.select();
  document.querySelectorAll('[data-arena]').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('[data-fighter]').forEach((b) => b.addEventListener('click', () => {
  const id = b.dataset.fighter;
  G.p1def = FIGHTERS[id];
  G.p2def = FIGHTERS[id === 'kaze' ? 'bruno' : 'kaze'];
  ensureAudio(); sfx.select();
  document.querySelectorAll('[data-fighter]').forEach((x) => x.classList.toggle('on', x === b));
  document.getElementById('pickNote').textContent = `You: ${G.p1def.name} · Opponent: ${G.p2def.name}`;
}));
document.getElementById('startBtn').addEventListener('click', () => {
  ensureAudio();
  startMatch(G.mode, G.arena, G.p1def.id, G.p2def.id);
});
document.getElementById('rematchBtn').addEventListener('click', () => {
  ensureAudio(); G._w1 = 0; G._w2 = 0; G.round = 1; G.screen = 'fight';
  document.getElementById('endScreen').style.display = 'none'; newRound();
});
document.getElementById('changeBtn').addEventListener('click', () => {
  G.screen = 'title';
  document.getElementById('endScreen').style.display = 'none';
  document.getElementById('menu').style.display = 'flex';
});

// ---------- deterministic ?shot= scenes ----------
function setupShot(shot, seed) {
  const rng = mulberry32(seed || 1);
  G.screen = 'fight';
  document.getElementById('menu').style.display = 'none';
  if (shot === 'select') {
    G.screen = 'title';
    document.getElementById('menu').style.display = 'flex';
    window.__shotReady = true;
    return;
  }
  if (shot === 'dojo') {
    G.arena = 'dojo'; G.p1def = FIGHTERS.kaze; G.p2def = FIGHTERS.bruno;
    G._w1 = 0; G._w2 = 0; G.round = 1; newRound();
    G.phase = 'fight'; G.p1.hp = 70; G.p2.hp = 82;
    G.p1.x = 560; G.p2.x = 700;
    startMove(G.p1, 'punch'); G.p1.moveT = 6; // fist fully extended…
    G.p2.state = 'hit'; G.p2.flash = 6; G.p2.stun = 12; // …and landed
    fx.particles.sparks(668, -84, '#ffe066', false);
    fx.particles.burst(668, -84, 8, '#ffe066', rng);
    fx.floats.add(700, -150, '-6', '#ffe066');
    announcer.clear();
  } else if (shot === 'special') {
    G.arena = 'rooftop'; G.p1def = FIGHTERS.kaze; G.p2def = FIGHTERS.bruno;
    G._w1 = 1; G._w2 = 0; G.round = 2; newRound();
    G.phase = 'fight'; G.p1.hp = 88; G.p2.hp = 64; G.p1.meter = 20; G.p2.meter = 55;
    G.p1.x = 480; G.p2.x = 820;
    // The Gale Bolt has just left Kaze's hands and is connecting with
    // Bruno: projectile on his chest, Bruno flashing in hitstun, big
    // spark burst at the contact point.
    startMove(G.p1, 'special'); G.p1.moveT = 14;
    G.p2.state = 'hit'; G.p2.flash = 6; G.p2.stun = 18;
    G.projectiles.push({ x: 798, y: -84, vx: 9, owner: G.p1, dmg: 14, color: '#7fe7ff', life: 120 });
    fx.particles.sparks(798, -84, '#7fe7ff', true);
    fx.particles.burst(798, -84, 10, '#7fe7ff', rng);
    fx.floats.add(820, -150, '-14', '#ffe066');
    announcer.clear();
  } else if (shot === 'ko') {
    G.arena = 'neon'; G.p1def = FIGHTERS.kaze; G.p2def = FIGHTERS.bruno;
    G._w1 = 1; G._w2 = 0; G.round = 2; newRound();
    G.phase = 'end'; G.p1.hp = 74; G.p2.hp = 0; G.p1.wins = 1; G.p2.wins = 0;
    G.p2.ko = true; G.p2.state = 'ko'; G.p2.x = 800; G.p1.x = 620;
    fx.particles.koBurst(790, -60, '#ff5a3d');
    fx.particles.burst(800, -60, 22, '#ff5a3d', rng);
    announcer.show('K.O.!', 'KAZE takes the round');
  }
  updateHUD();
  // Freeze the staged frame: the loop keeps rendering, but no fighter,
  // timer or round logic advances, so the screenshot is exactly the
  // moment this scene describes.
  G.paused = true;
  setTimeout(() => { window.__shotReady = true; }, 350);
}

const params = new URLSearchParams(location.search);
if (params.has('shot')) setupShot(params.get('shot'), Number(params.get('seed') || 1));
else { G.p1 = makeFighter(G.p1def, 420, 1); G.p2 = makeFighter(G.p2def, 860, -1); }

requestAnimationFrame(loop);
