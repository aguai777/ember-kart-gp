// render.js — all drawing. The circuit (grass, water, kerbs, tarmac,
// shortcut dirt, grid slots, finish line, scenery) is pre-rendered once
// per track onto an offscreen canvas; each frame blits the camera view
// and draws the moving parts: karts, items, particles and the HUD.
'use strict';

const TAU = Math.PI * 2;

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
EK.roundedRect = roundedRect;

// Stroke the centre line as a ribbon of the given width.
function strokeRibbon(ctx, samples, width, style, dash) {
  ctx.beginPath();
  samples.forEach((s, i) => {
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

// Alternating kerb blocks along both edges.
function drawKerbs(ctx, track) {
  const { samples, def } = track;
  const half = def.width / 2;
  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i], next = samples[(i + 2) % samples.length];
    ctx.fillStyle = (Math.floor(i / 2) % 2 === 0) ? def.palette.kerbA : def.palette.kerbB;
    for (const side of [-1, 1]) {
      const inner = half - 2, outer = half + 15;
      ctx.beginPath();
      ctx.moveTo(s.x + s.nx * side * inner, s.y + s.ny * side * inner);
      ctx.lineTo(next.x + next.nx * side * inner, next.y + next.ny * side * inner);
      ctx.lineTo(next.x + next.nx * side * outer, next.y + next.ny * side * outer);
      ctx.lineTo(s.x + s.nx * side * outer, s.y + s.ny * side * outer);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawTree(ctx, x, y, r, palette, rng) {
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(x + r * 0.35, y + r * 0.4, r, r * 0.8, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = palette.treeDark;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = palette.tree;
  for (let i = 0; i < 4; i++) {
    const a = rng() * TAU, d = r * 0.45;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.42 + rng() * 0.2), 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.38, 0, TAU); ctx.fill();
}

// Scenery per theme, kept clear of the road ribbon.
function drawScenery(ctx, track, rng) {
  const { def, bounds } = track;
  const pal = def.palette;
  const clearOfRoad = (x, y, pad) => {
    const near = EK.nearestSample(track, x, y, -1);
    return Math.abs(near.lateral) > def.width / 2 + pad && !EK.onShortcut(track, x, y);
  };
  if (def.scenery === 'bay') {
    // The bay: a big water body along the west and south edges.
    ctx.fillStyle = pal.water;
    ctx.beginPath();
    ctx.moveTo(bounds.minX, bounds.minY);
    ctx.lineTo(bounds.minX + 430, bounds.minY);
    ctx.bezierCurveTo(bounds.minX + 300, bounds.minY + 900,
      bounds.minX + 620, bounds.maxY - 700, bounds.minX + 260, bounds.maxY);
    ctx.lineTo(bounds.minX, bounds.maxY);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = pal.sand; ctx.lineWidth = 26; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4;
    for (let i = 0; i < 26; i++) {
      const x = bounds.minX + 40 + rng() * 300;
      const y = bounds.minY + rng() * (bounds.maxY - bounds.minY);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 34 + rng() * 40, y); ctx.stroke();
    }
  }
  if (def.scenery === 'docks') {
    // Container stacks and lamp glow pools.
    const colors = ['#b84a39', '#2f7fd0', '#2f9e63', '#d9a42a', '#7b4fd3'];
    for (let i = 0; i < 46; i++) {
      const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
      const y = bounds.minY + rng() * (bounds.maxY - bounds.minY);
      if (!clearOfRoad(x, y, 70)) continue;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(Math.floor(rng() * 4) * Math.PI / 2 + (rng() - 0.5) * 0.2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-52, -14, 112, 40);
      ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
      ctx.fillRect(-56, -20, 112, 40);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3;
      for (let rib = -44; rib <= 44; rib += 16) {
        ctx.beginPath(); ctx.moveTo(rib, -20); ctx.lineTo(rib, 20); ctx.stroke();
      }
      ctx.restore();
    }
  }
  // Trees (palms at the bay, pines in the forest, few at the docks).
  const treeCount = def.scenery === 'forest' ? 240 : def.scenery === 'bay' ? 130 : 36;
  for (let i = 0; i < treeCount; i++) {
    const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
    const y = bounds.minY + rng() * (bounds.maxY - bounds.minY);
    if (!clearOfRoad(x, y, 34)) continue;
    drawTree(ctx, x, y, 22 + rng() * 26, pal, rng);
  }
  // Grandstand by the start line.
  const s0 = track.samples[6];
  const gx = s0.x + s0.nx * (def.width / 2 + 130);
  const gy = s0.y + s0.ny * (def.width / 2 + 130);
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(Math.atan2(s0.ty, s0.tx));
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-150, -38, 310, 86);
  ctx.fillStyle = '#e8e2d4';
  ctx.fillRect(-155, -46, 310, 86);
  const crowd = ['#e2452f', '#2f7fd0', '#f2c531', '#2f9e63', '#e85d8f', '#f7f3e8'];
  for (let row = 0; row < 4; row++) {
    for (let seat = 0; seat < 34; seat++) {
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.beginPath();
      ctx.arc(-140 + seat * 8.4 + rng() * 3, -32 + row * 19 + rng() * 3, 3.4, 0, TAU);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#33415e';
  ctx.fillRect(-155, -58, 310, 14);
  ctx.restore();
}

// Pre-render the whole circuit once. Scale 0.5 keeps the canvas modest
// (about 1600x1400) while staying crisp under the camera zoom.
EK.prerenderTrack = function prerenderTrack(track) {
  const { def, bounds, samples } = track;
  const pal = def.palette;
  const scale = 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((bounds.maxX - bounds.minX) * scale);
  canvas.height = Math.ceil((bounds.maxY - bounds.minY) * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(-bounds.minX, -bounds.minY);

  // Ground: mown stripes.
  ctx.fillStyle = pal.grass;
  ctx.fillRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  ctx.fillStyle = pal.grassDark;
  const stripe = 150;
  for (let x = Math.floor(bounds.minX / stripe) * stripe; x < bounds.maxX; x += stripe * 2) {
    ctx.fillRect(x, bounds.minY, stripe, bounds.maxY - bounds.minY);
  }

  const rng = EK.mulberry32(20261223);
  drawScenery(ctx, track, rng);

  // Dirt shortcut ribbon under the main road.
  if (def.shortcut) {
    ctx.beginPath();
    ctx.moveTo(def.shortcut.from[0], def.shortcut.from[1]);
    ctx.lineTo(def.shortcut.to[0], def.shortcut.to[1]);
    ctx.lineWidth = def.shortcut.width;
    ctx.strokeStyle = pal.sand;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineWidth = def.shortcut.width - 26;
    ctx.strokeStyle = 'rgba(160,120,70,0.45)';
    ctx.setLineDash([26, 34]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawKerbs(ctx, track);
  strokeRibbon(ctx, samples, def.width, pal.road);
  // Worn racing line + edge lines.
  strokeRibbon(ctx, samples, def.width * 0.52, 'rgba(255,255,255,0.05)');
  strokeRibbon(ctx, samples, def.width - 6, 'rgba(0,0,0,0)');
  for (const side of [-1, 1]) {
    ctx.beginPath();
    samples.forEach((s, i) => {
      const x = s.x + s.nx * side * (def.width / 2 - 7);
      const y = s.y + s.ny * side * (def.width / 2 - 7);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.lineWidth = 5;
    ctx.strokeStyle = pal.roadEdge;
    ctx.stroke();
  }
  // Centre dashes.
  strokeRibbon(ctx, samples, 4, 'rgba(255,255,255,0.28)', [30, 42]);

  // Start/finish checker band across the road at sample 0.
  const s0 = samples[0];
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(Math.atan2(s0.ty, s0.tx));
  const cell = 14, rows = 3, cols = Math.floor(def.width / cell);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#14161f' : '#f7f3e8';
      ctx.fillRect(-rows * cell / 2 + r * cell, -def.width / 2 + c * cell, cell, cell);
    }
  }
  ctx.restore();

  // Grid slots behind the line.
  const n = samples.length;
  for (let i = 0; i < 8; i++) {
    const row = Math.floor(i / 2), col = i % 2;
    const s = samples[((n - (3 + row * 4)) % n + n) % n];
    const lateral = (col === 0 ? -1 : 1) * def.width * 0.22;
    ctx.save();
    ctx.translate(s.x + s.nx * lateral, s.y + s.ny * lateral);
    ctx.rotate(Math.atan2(s.ty, s.tx));
    ctx.strokeStyle = 'rgba(247,243,232,0.85)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-26, -17, 52, 34);
    ctx.restore();
  }

  return { canvas, scale };
};

// ---- moving parts ----------------------------------------------------

EK.drawKart = function drawKart(ctx, kart, time) {
  const { racer } = kart;
  ctx.save();
  ctx.translate(kart.x, kart.y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(4, 7, 27, 17, kart.angle, 0, TAU); ctx.fill();
  ctx.rotate(kart.angle);

  // Boost flames behind the exhausts.
  if (kart.boostTime > 0 || kart.starTime > 0) {
    const flicker = 0.75 + Math.sin(time * 46 + kart.slot * 2) * 0.3;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(-20, side * 9, -20 - 46 * flicker, side * 9);
      grad.addColorStop(0, 'rgba(255,240,170,0.95)');
      grad.addColorStop(0.45, 'rgba(255,150,40,0.85)');
      grad.addColorStop(1, 'rgba(230,60,30,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-19, side * 9 - 6);
      ctx.lineTo(-20 - 48 * flicker, side * 9);
      ctx.lineTo(-19, side * 9 + 6);
      ctx.closePath(); ctx.fill();
    }
  }

  // Wheels (front pair turns with steering).
  ctx.fillStyle = '#191b24';
  const wheel = (x, y, steer) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(steer || 0);
    roundedRect(ctx, -8, -5, 16, 10, 4); ctx.fill();
    ctx.fillStyle = '#c8ccd8';
    ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#191b24';
    ctx.restore();
  };
  wheel(15, -17, kart.steerVis * 0.45);
  wheel(15, 17, kart.steerVis * 0.45);
  wheel(-15, -18, 0);
  wheel(-15, 18, 0);

  // Body: nose cone, side pods, rear wing, seat.
  ctx.fillStyle = racer.body;
  roundedRect(ctx, -21, -15, 44, 30, 9); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(14, -11); ctx.lineTo(30, -4); ctx.lineTo(30, 4); ctx.lineTo(14, 11);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  roundedRect(ctx, 8, -4.5, 18, 9, 4); ctx.fill(); // nose stripe
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  roundedRect(ctx, -21, -15, 12, 30, 6); ctx.fill();
  ctx.fillStyle = racer.body;
  roundedRect(ctx, -27, -19, 8, 38, 3); ctx.fill(); // rear wing
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = 'bold 11px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(kart.slot + 1), -23, 0);

  // Driver: suit shoulders + helmet with visor.
  ctx.fillStyle = '#2b3044';
  ctx.beginPath(); ctx.arc(-3, 0, 10.5, 0, TAU); ctx.fill();
  ctx.fillStyle = racer.helmet;
  ctx.beginPath(); ctx.arc(-1, 0, 9, 0, TAU); ctx.fill();
  ctx.fillStyle = racer.body;
  ctx.beginPath(); ctx.arc(-1, 0, 9, -0.7, 0.7); ctx.lineTo(-1, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#20263a';
  roundedRect(ctx, 3.5, -6, 6, 12, 3); ctx.fill(); // visor

  // Drift sparks at the rear wheels, colour = charge level.
  if (kart.drifting) {
    const c = kart.driftCharge > 0.85 ? '#ff9d2e' : kart.driftCharge > 0.45 ? '#39c2d7' : '#e8ecff';
    ctx.fillStyle = c;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const a = Math.PI + (Math.sin(time * 40 + i * 2.4 + side) * 0.5);
        const d = 14 + ((time * 130 + i * 9) % 20);
        ctx.beginPath();
        ctx.arc(-16 + Math.cos(a) * d, side * 17 + Math.sin(a) * d * 0.5, 2.6, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // Shield bubble / star aura (screen-aligned, above the kart).
  if (kart.shieldTime > 0) {
    ctx.strokeStyle = 'rgba(143,208,255,0.9)';
    ctx.fillStyle = 'rgba(143,208,255,0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(kart.x, kart.y, 34 + Math.sin(time * 5) * 2, 0, TAU);
    ctx.fill(); ctx.stroke();
  }
  if (kart.starTime > 0) {
    ctx.strokeStyle = 'rgba(255,176,46,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(kart.x, kart.y, 36, time * 4, time * 4 + 4.4); ctx.stroke();
  }

  // Name plate for rivals (the player gets a bouncing marker instead).
  if (kart.hideName) return;
  ctx.font = 'bold 13px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center';
  if (racer.player) {
    const bob = Math.sin(time * 6) * 3;
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(kart.x - 9, kart.y - 46 + bob);
    ctx.lineTo(kart.x + 9, kart.y - 46 + bob);
    ctx.lineTo(kart.x, kart.y - 32 + bob);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(20,22,31,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(16,19,31,0.55)';
    const w = ctx.measureText(racer.name).width + 12;
    roundedRect(ctx, kart.x - w / 2, kart.y - 52, w, 17, 8); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(racer.name, kart.x, kart.y - 39);
  }
};

EK.drawItemBox = function drawItemBox(ctx, box, time) {
  if (box.taken > 0) return;
  const bob = Math.sin(time * 3 + box.spin) * 3;
  ctx.save();
  ctx.translate(box.x, box.y + bob);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 16 - bob, 17, 6, 0, 0, TAU); ctx.fill();
  ctx.rotate(Math.sin(box.spin) * 0.22);
  const grad = ctx.createLinearGradient(-16, -16, 16, 16);
  grad.addColorStop(0, '#ffe29a');
  grad.addColorStop(0.5, '#ffb02e');
  grad.addColorStop(1, '#ff7a3c');
  ctx.fillStyle = grad;
  roundedRect(ctx, -16, -16, 32, 32, 7); ctx.fill();
  ctx.strokeStyle = '#fff3d6'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#7a3c00';
  ctx.font = 'bold 22px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, 1);
  ctx.restore();
};

EK.drawBoostPad = function drawBoostPad(ctx, pad, time) {
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(pad.angle);
  const pulse = 0.65 + Math.sin(time * 6) * 0.3;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `rgba(57,194,215,${pulse - i * 0.16})`;
    ctx.beginPath();
    const x = -26 + i * 24;
    ctx.moveTo(x, -34); ctx.lineTo(x + 20, 0); ctx.lineTo(x, 34);
    ctx.lineTo(x + 9, 0);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
};

EK.drawPeel = function drawPeel(ctx, peel) {
  ctx.save();
  ctx.translate(peel.x, peel.y);
  ctx.rotate(peel.spin);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(2, 5, 15, 7, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#f2c531';
  ctx.lineWidth = 7; ctx.lineCap = 'round';
  for (const a of [-0.9, -0.3, 0.3, 0.9]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(Math.cos(a) * 10, Math.sin(a) * 10 - 6,
      Math.cos(a) * 17, Math.sin(a) * 17 + 3);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a6d1f';
  ctx.beginPath(); ctx.arc(0, -2, 4, 0, TAU); ctx.fill();
  ctx.restore();
};

EK.drawSpark = function drawSpark(ctx, spark, time) {
  const pulse = 1 + Math.sin(time * 18) * 0.18;
  ctx.save();
  ctx.translate(spark.x, spark.y);
  ctx.fillStyle = 'rgba(57,194,215,0.35)';
  ctx.beginPath(); ctx.arc(0, 0, 20 * pulse, 0, TAU); ctx.fill();
  ctx.fillStyle = '#bdf3ff';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + time * 7;
    const r = i % 2 ? 6 : 15 * pulse;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
};

// ---- HUD --------------------------------------------------------------

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(13,16,28,0.72)';
  roundedRect(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5; ctx.stroke();
}

EK.formatTime = function formatTime(seconds) {
  if (!isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

EK.drawHUD = function drawHUD(ctx, game) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const player = game.karts[0];
  ctx.textBaseline = 'alphabetic';

  // Position + lap, top-left. Big enough to read at thumbnail size.
  panel(ctx, 18, 16, 252, 104);
  ctx.fillStyle = '#ffd166';
  ctx.font = '900 56px Trebuchet MS, sans-serif';
  ctx.textAlign = 'left';
  const suffix = ['st', 'nd', 'rd'][player.place - 1] || 'th';
  ctx.fillText(`${player.place}${suffix}`, 34, 74);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 27px Trebuchet MS, sans-serif';
  ctx.fillText(`LAP ${Math.min(player.lap, game.track.def.laps)}/${game.track.def.laps}`, 132, 58);
  ctx.fillStyle = '#aeb6d8';
  ctx.font = 'bold 19px Trebuchet MS, sans-serif';
  ctx.fillText(EK.formatTime(game.raceTime), 134, 88);

  // Item slot, top-centre.
  const slotX = W / 2 - 58;
  panel(ctx, slotX, 16, 116, 88);
  ctx.textAlign = 'center';
  if (player.itemRoll > 0) {
    const glyphs = ['🌶', '🍌', '✦', '★'];
    ctx.font = '44px Trebuchet MS, sans-serif';
    ctx.fillText(glyphs[Math.floor(game.time * 12) % glyphs.length], W / 2, 74);
  } else if (player.item) {
    const item = EK.ITEMS[player.item];
    ctx.font = '44px Trebuchet MS, sans-serif';
    ctx.fillStyle = item.color;
    ctx.fillText(item.glyph, W / 2, 68);
    ctx.font = 'bold 12px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(item.name, W / 2, 94);
  } else {
    ctx.font = 'bold 15px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#7e87ad';
    ctx.fillText('ITEM', W / 2, 56);
    ctx.fillText('—', W / 2, 80);
  }

  // Standings tower, right side.
  const sorted = [...game.karts].sort((a, b) => a.place - b.place);
  panel(ctx, W - 196, 16, 178, 34 + sorted.length * 27);
  ctx.textAlign = 'left';
  ctx.font = 'bold 15px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#aeb6d8';
  ctx.fillText('STANDINGS', W - 178, 42);
  sorted.forEach((kart, i) => {
    const y = 70 + i * 27;
    ctx.fillStyle = kart.racer.body;
    roundedRect(ctx, W - 178, y - 13, 16, 16, 4); ctx.fill();
    ctx.font = kart.racer.player ? '900 17px Trebuchet MS, sans-serif' : 'bold 16px Trebuchet MS, sans-serif';
    ctx.fillStyle = kart.racer.player ? '#ffd166' : '#eef1ff';
    ctx.fillText(`${kart.place}. ${kart.racer.name}`, W - 154, y);
    if (kart.finished) {
      ctx.fillStyle = '#8be28b';
      ctx.fillText('🏁', W - 48, y);
    }
  });

  // Speedometer, bottom-right.
  const kmh = Math.round(Math.abs(player.speed) * 0.42);
  panel(ctx, W - 196, H - 108, 178, 88);
  ctx.textAlign = 'right';
  ctx.fillStyle = player.boostTime > 0 ? '#ffb02e' : '#fff';
  ctx.font = '900 52px Trebuchet MS, sans-serif';
  ctx.fillText(String(kmh), W - 78, H - 44);
  ctx.font = 'bold 17px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#aeb6d8';
  ctx.fillText('km/h', W - 36, H - 44);
  if (player.boostTime > 0) {
    ctx.fillStyle = '#ffb02e';
    ctx.font = '900 16px Trebuchet MS, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('BOOST!', W - 182, H - 78);
  }

  EK.drawMinimap(ctx, game, 18, H - 196, 178, 178);

  // Centre banners: countdown, lap calls, finish.
  if (game.banner) {
    ctx.textAlign = 'center';
    ctx.font = '900 84px Trebuchet MS, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(13,16,28,0.85)';
    ctx.strokeText(game.banner, W / 2, H * 0.36);
    ctx.fillStyle = game.bannerColor || '#ffd166';
    ctx.fillText(game.banner, W / 2, H * 0.36);
    if (game.bannerSub) {
      ctx.font = 'bold 26px Trebuchet MS, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeText(game.bannerSub, W / 2, H * 0.36 + 46);
      ctx.fillStyle = '#fff';
      ctx.fillText(game.bannerSub, W / 2, H * 0.36 + 46);
    }
  }
};

EK.drawMinimap = function drawMinimap(ctx, game, x, y, w, h) {
  const { track } = game;
  panel(ctx, x, y, w, h);
  const b = track.bounds;
  const sx = (w - 24) / (b.maxX - b.minX), sy = (h - 24) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = x + w / 2 - ((b.minX + b.maxX) / 2) * s;
  const oy = y + h / 2 - ((b.minY + b.maxY) / 2) * s;
  ctx.beginPath();
  track.samples.forEach((p, i) => {
    const px = ox + p.x * s, py = oy + p.y * s;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Finish tick.
  const s0 = track.samples[0];
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(ox + s0.x * s - 4, oy + s0.y * s - 4, 8, 8);
  for (const kart of game.karts) {
    ctx.fillStyle = kart.racer.body;
    ctx.strokeStyle = kart.racer.player ? '#fff' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = kart.racer.player ? 2.5 : 1;
    ctx.beginPath();
    ctx.arc(ox + kart.x * s, oy + kart.y * s, kart.racer.player ? 6 : 4.5, 0, TAU);
    ctx.fill(); ctx.stroke();
  }
};

// ---- title / results screens (drawn over the live circuit) -----------

EK.drawTitle = function drawTitle(ctx, game) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(13,16,38,0.55)');
  grad.addColorStop(0.55, 'rgba(13,16,38,0.18)');
  grad.addColorStop(1, 'rgba(13,16,38,0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.font = '900 96px Trebuchet MS, sans-serif';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(13,16,28,0.9)';
  ctx.strokeText('EMBER KART GP', W / 2, 128);
  const titleGrad = ctx.createLinearGradient(0, 50, 0, 130);
  titleGrad.addColorStop(0, '#ffe29a');
  titleGrad.addColorStop(0.55, '#ffb02e');
  titleGrad.addColorStop(1, '#e2452f');
  ctx.fillStyle = titleGrad;
  ctx.fillText('EMBER KART GP', W / 2, 128);
  ctx.font = 'bold 25px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText('Drift the corners · grab the items · cross the line first', W / 2, 172);

  // Track cards.
  game.trackCards = [];
  EK.TRACKS.forEach((def, i) => {
    const cw = 356, ch = 196;
    const x = W / 2 + (i - 1) * (cw + 26) - cw / 2;
    const y = H - ch - 118;
    game.trackCards.push({ x, y, w: cw, h: ch, index: i });
    const selected = game.selectedTrack === i;
    ctx.fillStyle = selected ? 'rgba(255,176,46,0.92)' : 'rgba(13,16,28,0.78)';
    roundedRect(ctx, x, y, cw, ch, 18); ctx.fill();
    ctx.strokeStyle = selected ? '#fff3d6' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = selected ? 4 : 2; ctx.stroke();

    // Mini circuit outline inside the card.
    const mini = EK.buildTrack(def);
    const b = mini.bounds;
    const s = Math.min((cw - 50) / (b.maxX - b.minX), 104 / (b.maxY - b.minY));
    const ox = x + cw / 2 - ((b.minX + b.maxX) / 2) * s;
    const oy = y + 62 - ((b.minY + b.maxY) / 2) * s;
    ctx.beginPath();
    mini.samples.forEach((p, k) => {
      const px = ox + p.x * s, py = oy + p.y * s;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.lineWidth = 9; ctx.lineJoin = 'round';
    ctx.strokeStyle = selected ? '#7a3c00' : def.palette.kerbA;
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = selected ? '#fff3d6' : '#eef1ff';
    ctx.stroke();

    ctx.fillStyle = selected ? '#3a1e00' : '#fff';
    ctx.font = '900 27px Trebuchet MS, sans-serif';
    ctx.fillText(def.name.toUpperCase(), x + cw / 2, y + 142);
    ctx.font = 'bold 16px Trebuchet MS, sans-serif';
    ctx.fillStyle = selected ? '#6b3a00' : '#aeb6d8';
    ctx.fillText(def.tagline, x + cw / 2, y + 168);
    ctx.fillText(`${def.laps} laps · 8 racers`, x + cw / 2, y + 188);
  });

  ctx.font = '900 30px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#ffd166';
  const blink = Math.sin(game.time * 4) > -0.35;
  if (blink) ctx.fillText('CLICK A TRACK OR PRESS ENTER TO RACE', W / 2, H - 52);
  ctx.font = 'bold 18px Trebuchet MS, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('WASD / arrows drive · SHIFT drift · SPACE item · find the dirt shortcut', W / 2, H - 22);
};

EK.drawResults = function drawResults(ctx, game) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.fillStyle = 'rgba(13,16,38,0.62)';
  ctx.fillRect(0, 0, W, H);
  const player = game.karts[0];
  ctx.textAlign = 'center';
  ctx.font = '900 72px Trebuchet MS, sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(13,16,28,0.9)';
  const headline = player.place === 1 ? '🏆 YOU WIN!' :
    player.place <= 3 ? `PODIUM — ${player.place}${['st', 'nd', 'rd'][player.place - 1]} PLACE` :
    `FINISHED ${player.place}th`;
  ctx.strokeText(headline, W / 2, 118);
  ctx.fillStyle = '#ffd166';
  ctx.fillText(headline, W / 2, 118);
  ctx.font = 'bold 24px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText(`${game.track.def.name} · your time ${EK.formatTime(player.finishTime)}` +
    (game.bestLap ? ` · best lap ${EK.formatTime(game.bestLap)}` : ''), W / 2, 160);

  // Podium blocks for the top three.
  const sorted = [...game.karts].sort((a, b) => a.place - b.place);
  const podium = [sorted[1], sorted[0], sorted[2]];
  const heights = [120, 168, 92];
  podium.forEach((kart, i) => {
    if (!kart) return;
    const bw = 190, x = W / 2 + (i - 1) * (bw + 18) - bw / 2;
    const baseY = 470, y = baseY - heights[i];
    ctx.fillStyle = ['#c0c6d4', '#ffd166', '#d99a5b'][i];
    roundedRect(ctx, x, y, bw, heights[i], 10); ctx.fill();
    ctx.fillStyle = 'rgba(13,16,28,0.85)';
    ctx.font = '900 54px Trebuchet MS, sans-serif';
    ctx.fillText(String(kart.place), x + bw / 2, y + 62);
    // Kart portrait on the block.
    const ghost = { ...kart, x: x + bw / 2, y: y - 34, angle: -Math.PI / 2, boostTime: 0, shieldTime: 0, starTime: 0, drifting: false, hideName: true };
    EK.drawKart(ctx, ghost, game.time);
    ctx.font = '900 24px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(kart.racer.name, x + bw / 2, y - 78);
    ctx.font = 'bold 17px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#aeb6d8';
    ctx.fillText(EK.formatTime(kart.finishTime), x + bw / 2, baseY + 28);
  });

  // Full classification.
  const listY = 540;
  panel(ctx, W / 2 - 300, listY, 600, 8 * 26 + 18);
  sorted.forEach((kart, i) => {
    const y = listY + 34 + i * 26;
    ctx.textAlign = 'left';
    ctx.fillStyle = kart.racer.body;
    roundedRect(ctx, W / 2 - 272, y - 14, 16, 16, 4); ctx.fill();
    ctx.font = kart.racer.player ? '900 18px Trebuchet MS, sans-serif' : 'bold 17px Trebuchet MS, sans-serif';
    ctx.fillStyle = kart.racer.player ? '#ffd166' : '#eef1ff';
    ctx.fillText(`${kart.place}.  ${kart.racer.name}`, W / 2 - 244, y);
    ctx.textAlign = 'right';
    ctx.fillText(kart.finished ? EK.formatTime(kart.finishTime) : 'DNF', W / 2 + 272, y);
  });

  ctx.textAlign = 'center';
  ctx.font = '900 26px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#ffd166';
  if (Math.sin(game.time * 4) > -0.35) {
    ctx.fillText('ENTER — race again · ESC — track select', W / 2, H - 26);
  }
};
