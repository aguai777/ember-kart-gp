// main.js — game state, input, camera, race direction (countdown, laps,
// places, finish) and the frame loop. Also hosts the deterministic
// ?shot= poses used to take the entry screenshots.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

const game = {
  mode: 'title', // title | countdown | race | results
  time: 0, raceTime: 0, countdown: 0, paused: false, frozen: false,
  selectedTrack: 0,
  track: null, prerender: null,
  karts: [], boxes: [], pads: [], peels: [], sparks: [], events: [],
  particles: [], banner: '', bannerSub: '', bannerColor: '#ffd166', bannerUntil: 0,
  camera: { x: 0, y: 0, zoom: 1 },
  bestLap: 0, lapStart: 0, trackCards: [],
  rng: EK.mulberry32(987654321)
};
window.EmberKartGP = game;

const keys = {};
let mouseDrift = false;

function setBanner(text, sub, seconds, color) {
  game.banner = text;
  game.bannerSub = sub || '';
  game.bannerColor = color || '#ffd166';
  game.bannerUntil = game.time + (seconds || 1.6);
}

function loadTrack(index) {
  game.selectedTrack = index;
  game.track = EK.buildTrack(EK.TRACKS[index]);
  game.prerender = EK.prerenderTrack(game.track);
  game.karts = EK.RACERS.map((racer, i) => EK.makeKart(racer, i));
  EK.placeOnGrid(game.track, game.karts);
  game.boxes = EK.makeItemBoxes(game.track);
  game.pads = EK.makeBoostPads(game.track);
  game.peels = []; game.sparks = []; game.events = []; game.particles = [];
  game.raceTime = 0; game.bestLap = 0; game.lapStart = 0;
  const player = game.karts[0];
  game.camera.x = player.x; game.camera.y = player.y; game.camera.zoom = 1;
}

function startRace() {
  loadTrack(game.selectedTrack);
  game.mode = 'countdown';
  game.countdown = 3.4;
  game.paused = false;
  setBanner('READY…', game.track.def.name, 1.2);
}

function playerControl() {
  const up = keys.ArrowUp || keys.KeyW;
  const down = keys.ArrowDown || keys.KeyS;
  const left = keys.ArrowLeft || keys.KeyA;
  const right = keys.ArrowRight || keys.KeyD;
  return {
    throttle: up ? 1 : down ? -1 : 0,
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift: !!(keys.ShiftLeft || keys.ShiftRight || mouseDrift)
  };
}

function spawnParticles(x, y, color, count, speed, life, size) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.7);
    game.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: life * (0.6 + Math.random() * 0.7), maxLife: life,
      color, size: size * (0.6 + Math.random() * 0.8)
    });
  }
}

function handleEvents() {
  for (const ev of game.events) {
    const kart = ev.kart;
    if (!kart) continue;
    if (ev.type === 'pickup' && kart.racer.player) EK.Sfx.pickup();
    if (ev.type === 'item' && kart.racer.player) EK.Sfx.itemReady();
    if (ev.type === 'boost' || ev.type === 'pad') {
      if (kart.racer.player) EK.Sfx.boost();
      spawnParticles(kart.x, kart.y, '#ffb02e', 10, 90, 0.5, 5);
    }
    if (ev.type === 'hit') {
      if (kart.racer.player) EK.Sfx.hit();
      spawnParticles(kart.x, kart.y, '#ffe29a', 16, 150, 0.7, 5);
    }
    if (ev.type === 'star') spawnParticles(kart.x, kart.y, '#ffd166', 22, 170, 0.8, 6);
    if (ev.type === 'shield') spawnParticles(kart.x, kart.y, '#8fd0ff', 12, 110, 0.6, 5);
  }
  game.events = [];
}

// Lap counting, places and the finish. Progress is unwrapped distance
// along the centre line, so crossing the line is just a threshold.
function directRace() {
  const total = game.track.def.laps * game.track.length;
  const player = game.karts[0];
  for (const kart of game.karts) {
    const lap = Math.floor(kart.progress / game.track.length) + 1;
    if (lap > kart.lap && !kart.finished) {
      kart.lap = lap;
      if (kart.racer.player && game.mode === 'race') {
        const lapTime = game.raceTime - game.lapStart;
        game.lapStart = game.raceTime;
        if (lap > 1 && (!game.bestLap || lapTime < game.bestLap)) game.bestLap = lapTime;
        if (lap === game.track.def.laps) {
          setBanner('FINAL LAP!', 'Bring it home', 1.8, '#ff8a5c');
          EK.Sfx.lap();
        } else if (lap <= game.track.def.laps) {
          setBanner(`LAP ${lap}`, `lap time ${EK.formatTime(lapTime)}`, 1.5);
          EK.Sfx.lap();
        }
      }
    }
    if (!kart.finished && kart.progress >= total) {
      kart.finished = true;
      kart.finishTime = game.raceTime;
      if (kart.racer.player) {
        setBanner('FINISH!', '', 2.4, '#8be28b');
        EK.Sfx.finish();
        spawnParticles(kart.x, kart.y, '#ffd166', 60, 260, 1.4, 6);
        setTimeout(() => { if (game.mode === 'race') finishRace(); }, 2600);
      }
    }
  }
  const sorted = [...game.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((kart, i) => { kart.place = i + 1; });
  void player;
}

function finishRace() {
  // Any kart still running is classified by progress with a projected time.
  for (const kart of game.karts) {
    if (!kart.finished) {
      kart.finished = true;
      const remaining = game.track.def.laps * game.track.length - kart.progress;
      kart.finishTime = game.raceTime + Math.max(0, remaining) / 330;
    }
  }
  directRace();
  game.mode = 'results';
  game.banner = '';
}

let aiItemTimer = 0;
function stepRace(dt) {
  const live = game.mode === 'race';
  const player = game.karts[0];
  for (const kart of game.karts) {
    let control;
    if (kart.racer.player) {
      control = live ? playerControl() : { throttle: 0, steer: 0, drift: false };
      if (kart.finished) control = EK.aiControl(game.track, kart, null, dt, game.rng);
    } else {
      control = EK.aiControl(game.track, kart, player, dt, game.rng);
      if (!live) control = { throttle: 0, steer: 0, drift: false };
    }
    EK.updateKart(game.track, kart, control, dt, live);
    if (kart.drifting && Math.random() < 0.5) {
      spawnParticles(kart.x - Math.cos(kart.angle) * 18,
        kart.y - Math.sin(kart.angle) * 18, '#cfd6ee', 1, 40, 0.6, 7);
    }
    if (kart.offroad && Math.abs(kart.speed) > 90 && Math.random() < 0.6) {
      spawnParticles(kart.x, kart.y, '#7a9a52', 1, 60, 0.5, 6);
    }
  }
  EK.collideKarts(game.karts);
  if (live) {
    EK.updateItems(game.track, game, dt, game.rng);
    aiItemTimer -= dt;
    if (aiItemTimer <= 0) {
      aiItemTimer = 0.4;
      for (const kart of game.karts) {
        if (!kart.racer.player) EK.aiUseItem(kart, game, game.rng);
      }
    }
    directRace();
  }
  handleEvents();
}

function updateCamera(dt) {
  const player = game.karts[0];
  let tx, ty, zoom = 1;
  if (game.mode === 'title') {
    // Slow orbit over the start straight behind the title cards.
    const s = game.track.samples[Math.floor(game.time * 14) % game.track.samples.length];
    tx = s.x; ty = s.y; zoom = 0.62;
  } else if (game.mode === 'countdown') {
    tx = player.x + Math.cos(player.angle) * 130;
    ty = player.y + Math.sin(player.angle) * 130;
    zoom = 0.92;
  } else {
    tx = player.x + player.vx * 0.42;
    ty = player.y + player.vy * 0.42;
    zoom = player.boostTime > 0 ? 0.94 : 1.02;
  }
  const k = game.frozen ? 1 : Math.min(1, dt * 3.2);
  game.camera.x += (tx - game.camera.x) * k;
  game.camera.y += (ty - game.camera.y) * k;
  game.camera.zoom += (zoom - game.camera.zoom) * Math.min(1, dt * 2);
}

function drawWorld() {
  const { camera, track, prerender } = game;
  ctx.fillStyle = track.def.palette.grassDark;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  const b = track.bounds;
  ctx.drawImage(prerender.canvas, b.minX, b.minY,
    (b.maxX - b.minX), (b.maxY - b.minY));

  for (const kart of game.karts) {
    for (const mark of kart.skid) {
      ctx.fillStyle = `rgba(20,20,28,${mark.a})`;
      ctx.beginPath(); ctx.arc(mark.x, mark.y, 5, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (const pad of game.pads) EK.drawBoostPad(ctx, pad, game.time);
  for (const peel of game.peels) EK.drawPeel(ctx, peel);
  for (const box of game.boxes) EK.drawItemBox(ctx, box, game.time);
  for (const p of game.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Karts sorted by y so overlaps read correctly.
  const order = [...game.karts].sort((a, b2) => a.y - b2.y);
  for (const kart of order) EK.drawKart(ctx, kart, game.time);
  for (const spark of game.sparks) EK.drawSpark(ctx, spark, game.time);
  ctx.restore();

  // Speed lines while boosting.
  const player = game.karts[0];
  if (player && player.boostTime > 0 && game.mode === 'race') {
    ctx.strokeStyle = 'rgba(255,255,255,0.20)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + game.time * 2;
      const r0 = 330 + (i % 3) * 60;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.62);
      ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 90), H / 2 + Math.sin(a) * (r0 + 90) * 0.62);
      ctx.stroke();
    }
  }
}

let lastTimestamp = 0;
function frame(timestamp) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000 || 0.016);
  lastTimestamp = timestamp;
  if (!game.paused && !game.frozen) {
    game.time += dt;
    if (game.banner && game.time > game.bannerUntil) game.banner = '';
    if (game.mode === 'countdown') {
      const before = Math.ceil(game.countdown);
      game.countdown -= dt;
      const now = Math.ceil(game.countdown);
      if (now !== before && now >= 1 && now <= 3) {
        setBanner(String(now), '', 0.9, '#ff8a5c');
        EK.Sfx.beep(false);
      }
      if (game.countdown <= 0) {
        game.mode = 'race';
        game.raceTime = 0; game.lapStart = 0;
        setBanner('GO!', '', 1.1, '#8be28b');
        EK.Sfx.beep(true);
      }
      stepRace(dt);
    } else if (game.mode === 'race') {
      game.raceTime += dt;
      stepRace(dt);
    } else if (game.mode === 'results') {
      // Victory lap: everyone keeps cruising under the results panel.
      stepRace(dt);
    }
    for (const p of game.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.92; p.vy *= 0.92; p.life -= dt;
    }
    game.particles = game.particles.filter((p) => p.life > 0);
    updateCamera(dt);
    const player = game.karts[0];
    EK.Sfx.engine(player ? player.speed / 420 : 0,
      game.mode === 'race' || game.mode === 'countdown');
  }

  drawWorld();
  if (game.mode === 'title') EK.drawTitle(ctx, game);
  else if (game.mode === 'results') EK.drawResults(ctx, game);
  else EK.drawHUD(ctx, game);
  if (game.paused) {
    ctx.fillStyle = 'rgba(13,16,38,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.font = '900 64px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = 'bold 22px Trebuchet MS, sans-serif';
    ctx.fillText('P resume · ESC track select', W / 2, H / 2 + 44);
  }
}

// ---- input -------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  EK.Sfx.ensure();
  if (e.code === 'KeyM') EK.Sfx.toggleMute();
  if (game.mode === 'title') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      loadTrack((game.selectedTrack + EK.TRACKS.length - 1) % EK.TRACKS.length);
    }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      loadTrack((game.selectedTrack + 1) % EK.TRACKS.length);
    }
    if (e.code === 'Enter' || e.code === 'Space') startRace();
  } else if (game.mode === 'race' || game.mode === 'countdown') {
    if (e.code === 'Space' && game.mode === 'race') EK.useItem(game.karts[0], game);
    if (e.code === 'KeyP') game.paused = !game.paused;
    if (e.code === 'Escape') { game.mode = 'title'; game.paused = false; loadTrack(game.selectedTrack); }
    if (e.code === 'KeyR') startRace();
  } else if (game.mode === 'results') {
    if (e.code === 'Enter') startRace();
    if (e.code === 'Escape') { game.mode = 'title'; loadTrack(game.selectedTrack); }
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

canvas.addEventListener('pointerdown', (e) => {
  EK.Sfx.ensure();
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (W / rect.width);
  const y = (e.clientY - rect.top) * (H / rect.height);
  if (game.mode === 'title') {
    for (const card of game.trackCards) {
      if (x >= card.x && x <= card.x + card.w && y >= card.y && y <= card.y + card.h) {
        if (game.selectedTrack === card.index) startRace();
        else loadTrack(card.index);
        return;
      }
    }
    startRace();
  } else if (game.mode === 'race') {
    // Click = fire item; hold = drift.
    EK.useItem(game.karts[0], game);
    mouseDrift = true;
  } else if (game.mode === 'results') {
    startRace();
  }
});
window.addEventListener('pointerup', () => { mouseDrift = false; });

// ---- screenshot poses --------------------------------------------------
// ?shot=grid|race|finish|results freezes a representative moment of the
// real game (same code paths, posed karts) for the entry screenshots.
function poseKart(kart, frac, lateral, speed) {
  const { sample, index } = game.track.sampleAt(frac);
  kart.x = sample.x + sample.nx * lateral;
  kart.y = sample.y + sample.ny * lateral;
  kart.angle = Math.atan2(sample.ty, sample.tx);
  kart.vx = Math.cos(kart.angle) * speed;
  kart.vy = Math.sin(kart.angle) * speed;
  kart.speed = speed;
  kart.sampleIndex = index;
  kart.progress = frac * game.track.length;
  kart.lap = 1;
}

function setupShot(name) {
  loadTrack(0);
  game.frozen = true;
  game.time = 12.4;
  const player = game.karts[0];

  if (name === 'grid') {
    game.mode = 'countdown';
    setBanner('3', 'Sunset Bay Circuit · 5 laps', 99, '#ff8a5c');
    game.camera.x = player.x + 150;
    game.camera.y = player.y - 40;
    game.camera.zoom = 0.86;
    directRace();
    return;
  }
  if (name === 'race') {
    game.mode = 'race';
    game.raceTime = 23.6;
    // Mid-pack battle just before the first item row, player boosting
    // past on the inside with a pepper in hand.
    poseKart(game.karts[1], 0.152, -40, 360);
    poseKart(game.karts[2], 0.147, 44, 372);
    poseKart(player, 0.141, -14, 512);
    poseKart(game.karts[3], 0.135, -54, 348);
    poseKart(game.karts[4], 0.130, 56, 340);
    poseKart(game.karts[5], 0.123, -22, 332);
    poseKart(game.karts[6], 0.117, 32, 325);
    poseKart(game.karts[7], 0.110, -46, 318);
    player.boostTime = 1.2;
    player.item = 'pepper';
    game.karts[2].shieldTime = 5;
    game.karts[4].item = 'spark';
    game.peels.push({ x: game.karts[3].x - 90, y: game.karts[3].y + 30, owner: game.karts[3], age: 3, spin: 1.2 });
    game.sparks.push({
      x: player.x + 190, y: player.y - 60, vx: 500, vy: 0,
      owner: game.karts[4], target: game.karts[1], life: 4, sampleIndex: player.sampleIndex
    });
    for (const kart of game.karts) kart.lap = 2;
    player.progress += game.track.length;
    for (const kart of game.karts) if (kart !== player) kart.progress += game.track.length;
    spawnParticles(player.x - 30, player.y, '#ffb02e', 18, 120, 0.8, 6);
    setBanner('', '', 0);
    game.banner = '';
    game.camera.x = player.x + 90;
    game.camera.y = player.y;
    game.camera.zoom = 0.98;
    directRace();
    player.place = 3;
    return;
  }
  if (name === 'finish') {
    game.mode = 'race';
    game.raceTime = 67.2;
    // Final lap: player leads Vesper across the checker line.
    poseKart(player, 0.004, -18, 470);
    poseKart(game.karts[2], 0.992, 34, 455);
    poseKart(game.karts[1], 0.984, -46, 430);
    poseKart(game.karts[5], 0.976, 18, 418);
    poseKart(game.karts[3], 0.966, -30, 405);
    poseKart(game.karts[4], 0.955, 48, 398);
    poseKart(game.karts[7], 0.944, -12, 390);
    poseKart(game.karts[6], 0.932, 26, 382);
    for (const kart of game.karts) {
      kart.lap = 5;
      kart.progress += 4 * game.track.length;
    }
    player.progress = 5 * game.track.length + 40;
    player.boostTime = 0.8;
    player.item = 'bubble';
    game.bestLap = 13.2;
    setBanner('FINISH!', 'You cross first 🏁', 99, '#8be28b');
    spawnParticles(player.x, player.y - 30, '#ffd166', 40, 220, 1.2, 6);
    spawnParticles(player.x, player.y - 30, '#39c2d7', 26, 180, 1.1, 5);
    game.camera.x = player.x + 60;
    game.camera.y = player.y - 20;
    game.camera.zoom = 0.94;
    directRace();
    player.place = 1;
    return;
  }
  if (name === 'results') {
    game.mode = 'race';
    game.raceTime = 70.8;
    const order = [0, 2, 1, 5, 3, 4, 7, 6];
    const times = [67.2, 68.7, 70.3, 73.9, 76.6, 79.2, 82.8, 86.1];
    order.forEach((kartIndex, place) => {
      const kart = game.karts[kartIndex];
      poseKart(kart, 0.02 + place * 0.006, (place % 2 ? 40 : -40), 300);
      kart.lap = 5;
      kart.progress = 5 * game.track.length + (8 - place) * 60;
      kart.finished = true;
      kart.finishTime = times[place];
      kart.place = place + 1;
    });
    game.bestLap = 13.2;
    game.camera.x = player.x;
    game.camera.y = player.y;
    game.camera.zoom = 0.9;
    game.mode = 'results';
    game.banner = '';
    return;
  }
  // Default: title over the bay circuit.
  game.mode = 'title';
}

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot) setupShot(shot);
else {
  loadTrack(0);
  game.mode = 'title';
}
requestAnimationFrame(frame);
