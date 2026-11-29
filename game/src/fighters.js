// Fighters, moves, the combo system and the CPU opponent for Rooftop
// Rumble. Everything is data + small functions so the kit's scorer and
// the ?shot= scenes can drive a fight without touching the DOM.

// Move table: frames at 60fps. startup / active / recovery, reach in
// px, damage, knockback, meter gained on hit, chip damage when
// blocked, and the hitstop (freeze frames) + screen shake a landed hit
// buys. Punch is the fast, short option; kick is slower and longer but
// hits harder and freezes the action longer; the special is a
// projectile that costs 50 meter and chips through a block.
export const MOVES = {
  punch: { startup: 5, active: 3, recovery: 8, reach: 78, damage: 6, kb: 4, meter: 8, chip: 1, hitstop: 3, shake: 3, height: 0 },
  kick:  { startup: 9, active: 4, recovery: 14, reach: 102, damage: 11, kb: 9, meter: 12, chip: 2, hitstop: 6, shake: 7, height: 0 },
  special: { startup: 12, active: 2, recovery: 20, reach: 0, damage: 0, kb: 7, meter: 0, chip: 4, hitstop: 8, shake: 10, height: 0, projectile: true },
};

export const FIGHTERS = {
  kaze: {
    id: 'kaze', name: 'KAZE', title: 'The Swift Wind',
    color: '#3fb6ff', dark: '#1668b0', skin: '#f2c79b', accent: '#ffe066',
    speed: 4.6, jump: -15.5, hp: 100, specialName: 'Gale Bolt',
    specialColor: '#7fe7ff', specialSpeed: 9, specialDamage: 14,
    punchDmg: 6, kickDmg: 11, desc: 'Fast jabs, long reach, slippery dashes.',
    // Build: lean and upright — narrow torso, long limbs, small
    // gloves, and a headband with a trailing tail.
    bulk: 0.82, limb: 1.08, glove: 8, headband: true,
  },
  bruno: {
    id: 'bruno', name: 'BRUNO', title: 'The Mountain',
    color: '#ff7a3d', dark: '#b03a12', skin: '#e8b184', accent: '#ffd23d',
    speed: 3.4, jump: -13.5, hp: 110, specialName: 'Ember Wave',
    specialColor: '#ffb03d', specialSpeed: 7, specialDamage: 18,
    punchDmg: 8, kickDmg: 14, desc: 'Slow, heavy hits. One clean kick hurts.',
    // Build: a wall — wide torso, short thick limbs, oversized gloves,
    // flat-top hair instead of a headband, so the two silhouettes
    // never read as the same fighter recoloured.
    bulk: 1.34, limb: 0.9, glove: 12, headband: false,
  },
};

export function makeFighter(def, x, facing) {
  return {
    def, x, y: 0, vx: 0, vy: 0, facing, // facing: 1 right, -1 left
    hp: def.hp, maxHp: def.hp, meter: 0,
    state: 'idle', stateT: 0, move: null, moveT: 0, hasHit: false,
    blocking: false, crouching: false, onGround: true,
    wins: 0, walkPhase: 0, ko: false, flash: 0, stun: 0,
    // Combo state (see the combo section below): hits landed in the
    // current unanswered string, frames left to extend it, and the
    // best string this fighter has put together all match.
    combo: 0, comboT: 0, bestCombo: 0,
  };
}

export function startMove(f, name) {
  const m = MOVES[name];
  if (!m) return false;
  if (name === 'special' && f.meter < 50) return false;
  if (f.state === 'attack' || f.state === 'hit' || f.ko) return false;
  f.state = 'attack'; f.move = name; f.moveT = 0; f.hasHit = false;
  if (name === 'special') f.meter -= 50;
  return true;
}

export function hurtbox(f) {
  // Rough body box, used for projectile hits.
  return { x: f.x - 26, y: -118, w: 52, h: 118 };
}

// ---------------------------------------------------------------------
// Combos. A combo is a string of clean hits landed while the opponent
// never gets a turn back: each hit refreshes a short window, and the
// string ends when the window lapses or the attacker gets hit. Two
// rules keep strings honest instead of infinite:
//   * damage scaling — every hit after the first is worth a little
//     less, floored at 55%, so a long string stings but a fresh
//     neutral hit still matters more;
//   * the window (150 frames, 2.5 s) is longer than any single
//     hitstun, so a string is a read you keep winning, not a lock —
//     whiff once, or get blocked and pushed out, and it drains away.
// Blocked hits neither extend nor break a string: the attacker's
// pressure was answered, but so was the defender's guard.
// ---------------------------------------------------------------------
export const COMBO_WINDOW = 150;
export const COMBO_SCALE_STEP = 0.07;
export const COMBO_SCALE_FLOOR = 0.55;

// The damage multiplier for the n-th hit of a string (1-based).
export function comboScale(hits) {
  if (hits <= 1) return 1;
  return Math.max(COMBO_SCALE_FLOOR, 1 - COMBO_SCALE_STEP * (hits - 1));
}

// Register a clean hit: attacker's string grows and its window
// refreshes, defender's string (if any) is broken — getting hit is
// the one sure way to stop being comboed *and* to lose your own.
// Returns the scaled damage the hit should actually deal.
export function noteHit(att, def, baseDmg) {
  att.combo += 1;
  att.comboT = COMBO_WINDOW;
  if (att.combo > att.bestCombo) att.bestCombo = att.combo;
  breakCombo(def);
  return Math.max(1, Math.round(baseDmg * comboScale(att.combo)));
}

// Drop a fighter's string without touching the clock on anyone else.
export function breakCombo(f) {
  f.combo = 0;
  f.comboT = 0;
}

// One frame of the string clock; call once per fighter per frame.
// When the window runs out the string is over — the count the badge
// showed simply stops being true.
export function tickCombo(f) {
  if (f.comboT > 0) {
    f.comboT -= 1;
    if (f.comboT === 0) f.combo = 0;
  }
}

let aiClock = 0;
// Tiny CPU brain: runs every few frames, returns an intent object.
// `now` is the frame counter; `me`/`foe` are fighter states.
export function cpuIntent(me, foe, now) {
  const dist = Math.abs(foe.x - me.x);
  const intent = { left: false, right: false, jump: false, block: false, punch: false, kick: false, special: false };
  if (me.state === 'attack' || me.state === 'hit' || me.ko) return intent;
  const toward = foe.x > me.x ? 'right' : 'left';
  // Combo pressure: a foe in hitstun is a string waiting to be
  // extended. Skip the usual think-in-bursts pause and swing again
  // while the window is open — this is what makes the CPU feel like
  // it *notices* it is winning an exchange.
  if (foe.state === 'hit' && dist < 120 && me.combo > 0) {
    if (Math.random() < 0.75) intent.punch = true;
    else intent.kick = true;
    return intent;
  }
  // React to an incoming attack: sometimes block, sometimes jump away.
  if (foe.state === 'attack' && dist < 140 && Math.random() < 0.45) { intent.block = true; return intent; }
  if (now - aiClock < 12) return intent; // think in bursts
  aiClock = now;
  const roll = Math.random();
  if (dist > 240) {
    intent[toward] = true;
    if (roll < 0.12) intent.jump = true;
    if (roll > 0.9 && me.meter >= 50) intent.special = true;
  } else if (dist > 110) {
    intent[toward] = true;
    if (roll < 0.25) intent.special = me.meter >= 50;
    else if (roll < 0.45) intent.jump = true;
  } else {
    if (roll < 0.4) intent.punch = true;
    else if (roll < 0.65) intent.kick = true;
    else if (roll < 0.75) intent.block = true;
    else if (roll < 0.85) intent[toward] = true;
    else if (me.meter >= 50) intent.special = true;
  }
  return intent;
}
