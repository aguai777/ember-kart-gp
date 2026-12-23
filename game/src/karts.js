// karts.js — the eight racers, arcade kart physics (grip, drift,
// mini-turbo, off-road drag) and the AI drivers who chase a racing line.
'use strict';

// Original cast: name, body colour, helmet colour, AI skill 0..1.
EK.RACERS = [
  { name: 'YOU',     body: '#e2452f', helmet: '#ffd166', skill: 1.00, player: true },
  { name: 'MOSS',    body: '#2f9e63', helmet: '#e8f6df', skill: 0.94 },
  { name: 'VESPER',  body: '#7b4fd3', helmet: '#ffd6ff', skill: 0.97 },
  { name: 'BRAMBLE', body: '#e88f2a', helmet: '#fff3d6', skill: 0.90 },
  { name: 'PICO',    body: '#2f7fd0', helmet: '#d6ecff', skill: 0.92 },
  { name: 'JUNIPER', body: '#e85d8f', helmet: '#ffe3ee', skill: 0.95 },
  { name: 'COBALT',  body: '#33526e', helmet: '#bcd6f2', skill: 0.89 },
  { name: 'SAFFRON', body: '#d9b42a', helmet: '#fff8d6', skill: 0.91 }
];

EK.makeKart = function makeKart(racer, slot) {
  return {
    racer, slot,
    x: 0, y: 0, angle: 0, vx: 0, vy: 0,
    speed: 0, steerVis: 0,
    sampleIndex: 0, lateral: 0, progress: 0, lap: 1,
    finished: false, finishTime: 0, place: slot + 1,
    item: null, itemRoll: 0,
    boostTime: 0, spinTime: 0, shieldTime: 0, starTime: 0,
    drifting: false, driftDir: 0, driftCharge: 0,
    offroad: false, onPad: false, wheelSpin: 0,
    aiOffset: 0, aiOffsetTarget: 0, aiThink: Math.random() * 2,
    skid: []
  };
};

// Place the field on the starting grid: two columns, staggered rows,
// just behind the finish line (sample 0), facing along the tangent.
EK.placeOnGrid = function placeOnGrid(track, karts) {
  const samples = track.samples, n = samples.length;
  karts.forEach((kart, i) => {
    const row = Math.floor(i / 2), col = i % 2;
    const back = 3 + row * 4; // samples behind the line
    const s = samples[((n - back) % n + n) % n];
    const lateral = (col === 0 ? -1 : 1) * track.def.width * 0.22;
    kart.x = s.x + s.nx * lateral;
    kart.y = s.y + s.ny * lateral;
    kart.angle = Math.atan2(s.ty, s.tx);
    kart.vx = 0; kart.vy = 0; kart.speed = 0;
    kart.sampleIndex = ((n - back) % n + n) % n;
    kart.lateral = lateral;
    kart.progress = -back * 14; // metres-ish behind the line
    kart.lap = 1; kart.finished = false; kart.place = i + 1;
    kart.item = null; kart.boostTime = 0; kart.spinTime = 0;
    kart.shieldTime = 0; kart.drifting = false; kart.driftCharge = 0;
    kart.skid = [];
  });
};

function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
EK.angleDelta = angleDelta;

// One physics step. control = {throttle -1..1, steer -1..1, drift bool}.
// Surface comes from the track: road, shortcut dirt, or grass.
EK.updateKart = function updateKart(track, kart, control, dt, raceLive) {
  const width = track.def.width;
  const near = EK.nearestSample(track, kart.x, kart.y, kart.sampleIndex);
  // Unwrap progress: sample index jumps wrap around the loop.
  const n = track.samples.length;
  let step = near.index - kart.sampleIndex;
  if (step > n / 2) step -= n;
  if (step < -n / 2) step += n;
  kart.progress += step * (track.length / n);
  kart.sampleIndex = near.index;
  kart.lateral = near.lateral;

  const onRoad = Math.abs(near.lateral) < width / 2;
  const onDirt = !onRoad && EK.onShortcut(track, kart.x, kart.y);
  kart.offroad = !onRoad && !onDirt;
  kart.onDirt = onDirt;

  if (kart.boostTime > 0) kart.boostTime -= dt;
  if (kart.shieldTime > 0) kart.shieldTime -= dt;
  if (kart.starTime > 0) kart.starTime -= dt;

  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let fSpeed = kart.vx * fx + kart.vy * fy;
  let lSpeed = -kart.vx * fy + kart.vy * fx;

  if (kart.spinTime > 0) {
    kart.spinTime -= dt;
    kart.angle += dt * 11 * (kart.spinDir || 1);
    fSpeed *= Math.pow(0.12, dt);
    lSpeed *= Math.pow(0.12, dt);
    kart.drifting = false; kart.driftCharge = 0;
  } else if (raceLive) {
    // Steering: sharper while drifting, scaled by speed so a parked
    // kart cannot pirouette.
    const speedFactor = Math.min(1, Math.abs(fSpeed) / 180);
    const steerRate = (kart.drifting ? 3.1 : 2.25) * speedFactor;
    kart.angle += control.steer * steerRate * dt * (fSpeed < -4 ? -1 : 1);
    kart.steerVis += (control.steer - kart.steerVis) * Math.min(1, dt * 10);

    // Drift state: hold drift + steer at speed to slide and charge.
    const wantDrift = control.drift && Math.abs(control.steer) > 0.25 && fSpeed > 190;
    if (wantDrift && !kart.drifting) {
      kart.drifting = true;
      kart.driftDir = Math.sign(control.steer);
      kart.driftCharge = 0;
    }
    if (kart.drifting) {
      if (!control.drift || fSpeed < 120) {
        // Release: a charged drift pays out as a mini-turbo.
        if (kart.driftCharge > 0.85) kart.boostTime = Math.max(kart.boostTime, 0.95);
        else if (kart.driftCharge > 0.45) kart.boostTime = Math.max(kart.boostTime, 0.5);
        kart.drifting = false; kart.driftCharge = 0;
      } else {
        kart.driftCharge = Math.min(1.2, kart.driftCharge + dt * 0.85);
        kart.angle += kart.driftDir * 0.55 * dt;
      }
    }

    // Engine, brake/reverse, and surface drag.
    let topSpeed = 392 * (kart.racer.player ? 1 : 0.965 + kart.racer.skill * 0.05);
    if (kart.offroad) topSpeed = 168;
    else if (onDirt) topSpeed = 252;
    if (kart.boostTime > 0) topSpeed = 545;
    if (kart.starTime > 0) topSpeed = Math.max(topSpeed, 470);
    const accel = kart.boostTime > 0 ? 430 : 300;
    if (control.throttle > 0) {
      fSpeed += accel * control.throttle * dt * (fSpeed < topSpeed ? 1 : 0);
      if (fSpeed > topSpeed) fSpeed = Math.max(topSpeed, fSpeed - 260 * dt);
    } else if (control.throttle < 0) {
      fSpeed += (fSpeed > 12 ? -520 : -190) * dt;
      if (fSpeed < -128) fSpeed = -128;
    } else {
      fSpeed -= fSpeed * 0.55 * dt;
    }
    if (kart.offroad && fSpeed > topSpeed) fSpeed = Math.max(topSpeed, fSpeed - 380 * dt);
  }

  // Grip: kill lateral velocity fast on tarmac, slowly while drifting,
  // which is what makes the kart slide with intent instead of skating.
  const grip = kart.drifting ? 2.1 : (kart.offroad ? 4.2 : 8.5);
  lSpeed *= Math.exp(-grip * dt);

  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  kart.vx = nfx * fSpeed - nfy * lSpeed;
  kart.vy = nfy * fSpeed + nfx * lSpeed;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.speed = fSpeed;
  kart.wheelSpin += fSpeed * dt * 0.09;

  // Skid marks while drifting or sliding hard.
  if ((kart.drifting || Math.abs(lSpeed) > 90) && Math.abs(fSpeed) > 120) {
    kart.skid.push({ x: kart.x - nfx * 16, y: kart.y - nfy * 16, a: 0.55 });
    if (kart.skid.length > 90) kart.skid.shift();
  }
  for (const mark of kart.skid) mark.a -= dt * 0.05;
  kart.skid = kart.skid.filter((m) => m.a > 0);
};

// Soft kart-to-kart bumps: push apart, trade a little speed. A starred
// kart spins anyone it touches (once — spinTime guards re-hits).
EK.collideKarts = function collideKarts(karts) {
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 44 * 44 || d2 === 0) continue;
      const d = Math.sqrt(d2), push = (44 - d) / 2;
      const ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push;
      b.x += ux * push; b.y += uy * push;
      if (a.starTime > 0 && b.spinTime <= 0 && b.shieldTime <= 0) EK.spinKart(b);
      if (b.starTime > 0 && a.spinTime <= 0 && a.shieldTime <= 0) EK.spinKart(a);
    }
  }
};

EK.spinKart = function spinKart(kart) {
  if (kart.shieldTime > 0) { kart.shieldTime = 0; return false; }
  kart.spinTime = 0.95;
  kart.spinDir = Math.random() < 0.5 ? -1 : 1;
  kart.boostTime = 0;
  return true;
};

// AI driver: aim at a point ahead on the centre line with a wandering
// lateral offset (their racing line), brake for curvature, rubber-band
// gently toward the player's pace so races stay honest but close.
EK.aiControl = function aiControl(track, kart, player, dt, rng) {
  kart.aiThink -= dt;
  if (kart.aiThink <= 0) {
    kart.aiThink = 1.4 + rng() * 2.2;
    kart.aiOffsetTarget = (rng() * 2 - 1) * track.def.width * 0.30;
  }
  kart.aiOffset += (kart.aiOffsetTarget - kart.aiOffset) * Math.min(1, dt * 0.7);

  const samples = track.samples, n = samples.length;
  const lookAhead = 9 + Math.round(Math.abs(kart.speed) / 42);
  const target = samples[(kart.sampleIndex + lookAhead) % n];
  const tx = target.x + target.nx * kart.aiOffset;
  const ty = target.y + target.ny * kart.aiOffset;
  const want = Math.atan2(ty - kart.y, tx - kart.x);
  const delta = angleDelta(want, kart.angle);
  const steer = Math.max(-1, Math.min(1, delta * 2.1));

  // Brake when the road ahead bends hard.
  let worstCurve = 0;
  for (let k = 4; k < 26; k += 4) {
    worstCurve = Math.max(worstCurve, samples[(kart.sampleIndex + k) % n].curve);
  }
  let throttle = 1;
  const cornerSpeed = 400 - worstCurve * 330 * (1.12 - kart.racer.skill * 0.25);
  if (kart.speed > cornerSpeed && Math.abs(delta) > 0.18) throttle = 0.15;
  if (Math.abs(delta) > 1.15) {
    // Facing the wrong way (after a spin): only reverse when nearly
    // stopped, otherwise keep rolling and steer the nose back around —
    // reversing at speed would lock the kart into driving backwards.
    throttle = kart.speed < 40 ? -0.4 : 0.35;
  }

  // Rubber band: far behind the player, find a little pace; far ahead,
  // ease off. Capped so skill still decides the podium.
  if (player && !kart.finished) {
    const gap = player.progress - kart.progress;
    kart.bandCooldown = Math.max(0, (kart.bandCooldown || 0) - dt);
    if (gap > 1100 && kart.bandCooldown <= 0) {
      kart.boostTime = Math.max(kart.boostTime, 0.7);
      kart.bandCooldown = 6;
    } else if (gap < -1600) throttle = Math.min(throttle, 0.74);
  }
  const drift = Math.abs(delta) > 0.52 && kart.speed > 250 && worstCurve > 0.35;
  return { throttle, steer, drift };
};
