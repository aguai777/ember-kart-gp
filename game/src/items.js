// items.js — item boxes on the racing line and the four pickups that
// create comebacks: Turbo Pepper (boost), Slip Peel (dropped trap),
// Seeker Spark (homing shot at the kart ahead) and Bubble Shield.
// Trailing racers roll stronger items; the leader mostly gets peels.
'use strict';

EK.ITEMS = {
  pepper: { name: 'TURBO PEPPER', color: '#e2452f', glyph: '🌶' },
  peel:   { name: 'SLIP PEEL',    color: '#f2c531', glyph: '🍌' },
  spark:  { name: 'SEEKER SPARK', color: '#39c2d7', glyph: '✦' },
  bubble: { name: 'BUBBLE SHIELD', color: '#8fd0ff', glyph: '◯' },
  star:   { name: 'EMBER STAR',   color: '#ffb02e', glyph: '★' }
};

// Item boxes: rows across the track at the fractions the track defines.
EK.makeItemBoxes = function makeItemBoxes(track) {
  const boxes = [];
  for (const frac of track.def.itemRows) {
    const { sample, index } = track.sampleAt(frac);
    for (const lane of [-0.30, -0.10, 0.10, 0.30]) {
      boxes.push({
        x: sample.x + sample.nx * lane * track.def.width,
        y: sample.y + sample.ny * lane * track.def.width,
        sampleIndex: index, taken: 0, spin: Math.random() * Math.PI * 2
      });
    }
  }
  return boxes;
};

EK.makeBoostPads = function makeBoostPads(track) {
  return track.def.boostPads.map((frac) => {
    const { sample, index } = track.sampleAt(frac);
    return { x: sample.x, y: sample.y, angle: Math.atan2(sample.ty, sample.tx), sampleIndex: index };
  });
};

// Weighted roll by race position: 1st defends, 8th gets the fireworks.
EK.rollItem = function rollItem(place, rng) {
  const table = [
    ['peel', 'peel', 'bubble', 'pepper'],
    ['peel', 'bubble', 'pepper', 'spark'],
    ['pepper', 'spark', 'bubble', 'peel'],
    ['pepper', 'spark', 'spark', 'bubble'],
    ['spark', 'pepper', 'star', 'spark'],
    ['star', 'spark', 'pepper', 'pepper'],
    ['star', 'star', 'spark', 'pepper'],
    ['star', 'pepper', 'spark', 'star']
  ];
  const row = table[Math.max(0, Math.min(7, place - 1))];
  return row[Math.floor(rng() * row.length)];
};

// Fire the held item. world = {karts, peels, sparks, events}
EK.useItem = function useItem(kart, world) {
  const item = kart.item;
  if (!item || kart.spinTime > 0) return false;
  kart.item = null;
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  if (item === 'pepper') {
    kart.boostTime = Math.max(kart.boostTime, 1.6);
    world.events.push({ type: 'boost', kart });
  } else if (item === 'bubble') {
    kart.shieldTime = 9;
    world.events.push({ type: 'shield', kart });
  } else if (item === 'star') {
    kart.starTime = 6.5;
    kart.boostTime = Math.max(kart.boostTime, 1.2);
    world.events.push({ type: 'star', kart });
  } else if (item === 'peel') {
    world.peels.push({
      x: kart.x - fx * 34, y: kart.y - fy * 34,
      owner: kart, age: 0, spin: Math.random() * 6
    });
    world.events.push({ type: 'peel', kart });
  } else if (item === 'spark') {
    // Lock onto the nearest kart ahead in progress, if any.
    let target = null, bestGap = Infinity;
    for (const other of world.karts) {
      if (other === kart || other.finished) continue;
      const gap = other.progress - kart.progress;
      if (gap > 0 && gap < bestGap) { bestGap = gap; target = other; }
    }
    world.sparks.push({
      x: kart.x + fx * 30, y: kart.y + fy * 30,
      vx: fx * 520, vy: fy * 520,
      owner: kart, target, life: 6, sampleIndex: kart.sampleIndex
    });
    world.events.push({ type: 'spark', kart });
  }
  return true;
};

// Pickups, traps and projectiles, one step.
EK.updateItems = function updateItems(track, world, dt, rng) {
  for (const box of world.boxes) {
    box.spin += dt * 2.4;
    if (box.taken > 0) box.taken -= dt;
  }
  for (const kart of world.karts) {
    if (kart.itemRoll > 0) {
      kart.itemRoll -= dt;
      if (kart.itemRoll <= 0 && !kart.item) {
        kart.item = EK.rollItem(kart.place, rng);
        world.events.push({ type: 'item', kart });
      }
    }
    if (!kart.item && kart.itemRoll <= 0 && !kart.finished) {
      for (const box of world.boxes) {
        if (box.taken > 0) continue;
        const dx = kart.x - box.x, dy = kart.y - box.y;
        if (dx * dx + dy * dy < 34 * 34) {
          box.taken = 6;
          kart.itemRoll = 0.9;
          world.events.push({ type: 'pickup', kart });
          break;
        }
      }
    }
    // Boost pads: a chevron strip across the centre of the road.
    kart.onPad = false;
    for (const pad of world.pads) {
      const dx = kart.x - pad.x, dy = kart.y - pad.y;
      if (dx * dx + dy * dy < 62 * 62) {
        if (kart.boostTime < 0.55) world.events.push({ type: 'pad', kart });
        kart.boostTime = Math.max(kart.boostTime, 0.85);
        kart.onPad = true;
      }
    }
  }

  // Peels: spin the first kart that touches one (the owner gets a
  // short grace so dropping one at speed is not suicide).
  world.peels = world.peels.filter((peel) => {
    peel.age += dt;
    for (const kart of world.karts) {
      if (kart === peel.owner && peel.age < 1.2) continue;
      if (kart.spinTime > 0 || kart.starTime > 0) continue;
      const dx = kart.x - peel.x, dy = kart.y - peel.y;
      if (dx * dx + dy * dy < 30 * 30) {
        if (EK.spinKart(kart)) world.events.push({ type: 'hit', kart });
        return false;
      }
    }
    return peel.age < 45;
  });

  // Sparks: home along the track toward their target, spin on contact.
  world.sparks = world.sparks.filter((spark) => {
    spark.life -= dt;
    if (spark.life <= 0) return false;
    const target = spark.target;
    let aimX, aimY;
    if (target && !target.finished) { aimX = target.x; aimY = target.y; }
    else {
      const near = EK.nearestSample(track, spark.x, spark.y, spark.sampleIndex);
      spark.sampleIndex = near.index;
      const ahead = track.samples[(near.index + 12) % track.samples.length];
      aimX = ahead.x; aimY = ahead.y;
    }
    const want = Math.atan2(aimY - spark.y, aimX - spark.x);
    const now = Math.atan2(spark.vy, spark.vx);
    const turn = Math.max(-2.6 * dt, Math.min(2.6 * dt, EK.angleDelta(want, now)));
    const speed = 560;
    spark.vx = Math.cos(now + turn) * speed;
    spark.vy = Math.sin(now + turn) * speed;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    for (const kart of world.karts) {
      if (kart === spark.owner || kart.spinTime > 0 || kart.starTime > 0) continue;
      const dx = kart.x - spark.x, dy = kart.y - spark.y;
      if (dx * dx + dy * dy < 32 * 32) {
        if (EK.spinKart(kart)) world.events.push({ type: 'hit', kart });
        return false;
      }
    }
    return true;
  });
};

// AI item timing: boost on straights, peel when chased, spark when a
// target is in range, shield/star at once. Called a few times a second.
EK.aiUseItem = function aiUseItem(kart, world, rng) {
  if (!kart.item || kart.spinTime > 0 || kart.finished) return;
  const item = kart.item;
  let use = false;
  if (item === 'bubble' || item === 'star') use = true;
  else if (item === 'pepper') use = !kart.offroad && rng() < 0.6;
  else if (item === 'peel') {
    use = world.karts.some((o) => o !== kart &&
      kart.progress - o.progress > 0 && kart.progress - o.progress < 260);
  } else if (item === 'spark') {
    use = world.karts.some((o) => o !== kart &&
      o.progress - kart.progress > 60 && o.progress - kart.progress < 1500);
  }
  if (use) EK.useItem(kart, world);
};
