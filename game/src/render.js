// Farlight Cartographer: canvas drawing of the star map. This file paints the
// chart itself: starfield, grid, nebula and drift lane, planets that read as
// places, depots, the ship with its plume and trail, the scan ring, probes and
// the probe landing surface view. Big type and strong silhouettes first: the
// chart must read at a glance, shrunk small.

import { DRIFT_LANE, MAP_HEIGHT, MAP_WIDTH, NEBULA, fuelCostTo, inDriftLane, inNebulaDrag, mapDistance } from './world.js';
import { SCAN_RANGE } from './scan.js';

export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 800;

export const COLORS = {
  space: '#060b1e',
  spaceDeep: '#04061a',
  grid: 'rgba(94, 234, 212, 0.07)',
  amber: '#ffb340',
  amberBright: '#ffd27a',
  teal: '#2dd4bf',
  tealBright: '#5eead4',
  ink: '#fff7e6',
  dim: '#9fb4d8',
  danger: '#ff6b5e',
  panel: 'rgba(8, 14, 34, 0.88)',
  panelEdge: 'rgba(255, 179, 64, 0.55)',
};

const PLANET_ART = {
  rocky: { base: '#b06a3b', shade: '#7a4423', accent: '#e0a266' },
  ice: { base: '#bfe9f7', shade: '#7fb8d9', accent: '#ffffff' },
  ocean: { base: '#1d6fb8', shade: '#0f3f73', accent: '#5eead4' },
  signal: { base: '#5b7fa6', shade: '#33506e', accent: '#2dd4bf' },
  ruins: { base: '#d9a441', shade: '#9a6f24', accent: '#ffe9b0' },
  crystal: { base: '#9b7ff2', shade: '#5f45b8', accent: '#e3d7ff' },
  living: { base: '#2fae72', shade: '#14663f', accent: '#a7f3d0' },
  relic: { base: '#c084fc', shade: '#6d28a8', accent: '#f5d0fe' },
};

/** Camera that keeps the ship in the open chart area, left of the log panel. */
export function createCamera() {
  return { x: 0, y: 0 };
}

/** Move the camera toward the ship with a little lookahead along its drift. */
export function stepCamera(camera, ship, dt) {
  const focusX = ship.x + ship.vx * 0.35;
  const focusY = ship.y + ship.vy * 0.35;
  // The clamp lets the view run a little past the map edge: the log panel
  // covers the right strip anyway, and outer systems keep their labels clear.
  const targetX = Math.max(0, Math.min(MAP_WIDTH - 1010, focusX - 500));
  const targetY = Math.max(0, Math.min(MAP_HEIGHT - 640, focusY - 400));
  const blend = Math.min(1, dt * 4);
  camera.x += (targetX - camera.x) * blend;
  camera.y += (targetY - camera.y) * blend;
}

/** Snap the camera instantly, used when staging screenshot scenes. */
export function snapCamera(camera, ship) {
  camera.x = Math.max(0, Math.min(MAP_WIDTH - 1010, ship.x + ship.vx * 0.35 - 500));
  camera.y = Math.max(0, Math.min(MAP_HEIGHT - 640, ship.y + ship.vy * 0.35 - 400));
}

/** Convert a screen point to map coordinates for mouse targeting. */
export function screenToWorld(camera, x, y) {
  return { x: x + camera.x, y: y + camera.y };
}

function worldToScreen(camera, x, y) {
  return { x: x - camera.x, y: y - camera.y };
}

function drawStarfield(ctx, map, camera, time) {
  const gradient = ctx.createRadialGradient(520, 380, 80, 520, 380, 980);
  gradient.addColorStop(0, '#0a1430');
  gradient.addColorStop(0.55, COLORS.space);
  gradient.addColorStop(1, COLORS.spaceDeep);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);

  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  const gridStep = 200;
  const startX = Math.floor(camera.x / gridStep) * gridStep;
  const startY = Math.floor(camera.y / gridStep) * gridStep;
  ctx.beginPath();
  for (let gx = startX; gx < camera.x + VIEW_WIDTH + gridStep; gx += gridStep) {
    const sx = gx - camera.x;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, VIEW_HEIGHT);
  }
  for (let gy = startY; gy < camera.y + VIEW_HEIGHT + gridStep; gy += gridStep) {
    const sy = gy - camera.y;
    ctx.moveTo(0, sy);
    ctx.lineTo(VIEW_WIDTH, sy);
  }
  ctx.stroke();

  for (const star of map.stars) {
    const p = worldToScreen(camera, star.x, star.y);
    if (p.x < -8 || p.y < -8 || p.x > VIEW_WIDTH + 8 || p.y > VIEW_HEIGHT + 8) continue;
    const twinkle = 0.65 + 0.35 * Math.sin(time * 1.7 + star.twinkle);
    ctx.globalAlpha = twinkle;
    ctx.fillStyle = star.bright ? '#ffffff' : '#c7d7f5';
    ctx.beginPath();
    ctx.arc(p.x, p.y, star.size, 0, Math.PI * 2);
    ctx.fill();
    if (star.bright) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      const r = star.size * 4;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y);
      ctx.lineTo(p.x + r, p.y);
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x, p.y + r);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawNebula(ctx, camera, ship, time) {
  const a = worldToScreen(camera, NEBULA.x1, NEBULA.y1);
  const b = worldToScreen(camera, NEBULA.x2, NEBULA.y2);
  ctx.save();
  ctx.lineCap = 'round';
  // Layered translucent strokes make the band read as gas, not a wall.
  const layers = [
    { width: NEBULA.halfWidth * 2, style: 'rgba(109, 40, 168, 0.10)' },
    { width: NEBULA.halfWidth * 1.45, style: 'rgba(147, 51, 234, 0.13)' },
    { width: NEBULA.halfWidth * 0.9, style: 'rgba(45, 212, 191, 0.10)' },
    { width: NEBULA.halfWidth * 0.45, style: 'rgba(192, 132, 252, 0.14)' },
  ];
  for (const layer of layers) {
    ctx.strokeStyle = layer.style;
    ctx.lineWidth = layer.width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // Slow drifting puffs along the band.
  for (let i = 0; i < 14; i += 1) {
    const t = i / 13;
    const px = a.x + (b.x - a.x) * t + Math.sin(time * 0.2 + i * 1.7) * 26;
    const py = a.y + (b.y - a.y) * t + Math.cos(time * 0.16 + i * 2.3) * 26;
    const puff = ctx.createRadialGradient(px, py, 4, px, py, 90);
    puff.addColorStop(0, 'rgba(196, 141, 253, 0.20)');
    puff.addColorStop(1, 'rgba(196, 141, 253, 0)');
    ctx.fillStyle = puff;
    ctx.beginPath();
    ctx.arc(px, py, 90, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // The drift lane: a faint dashed shortcut through the gas.
  const la = worldToScreen(camera, DRIFT_LANE.x1, DRIFT_LANE.y1);
  const lb = worldToScreen(camera, DRIFT_LANE.x2, DRIFT_LANE.y2);
  const riding = inDriftLane(ship.x, ship.y);
  ctx.save();
  ctx.strokeStyle = riding ? 'rgba(94, 234, 212, 0.95)' : 'rgba(94, 234, 212, 0.4)';
  ctx.lineWidth = riding ? 4 : 3;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.moveTo(la.x, la.y);
  ctx.lineTo(lb.x, lb.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  const label = worldToScreen(camera, 1220, 400);
  const labelX = Math.max(160, Math.min(840, label.x));
  const labelY = Math.max(140, label.y);
  if (label.x > -260 && label.x < VIEW_WIDTH + 60 && label.y > 60 && label.y < VIEW_HEIGHT) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(233, 213, 255, 0.95)';
    ctx.fillText('EMBER VEIL NEBULA', labelX, labelY);
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(94, 234, 212, 0.95)';
    ctx.fillText(inNebulaDrag(ship.x, ship.y) ? 'THRUST DAMPED: FIND THE DRIFT LANE' : 'THRUST DAMPED INSIDE', labelX, labelY + 24);
    ctx.restore();
  }
}

function drawRoute(ctx, camera, ship, target) {
  if (!target) return;
  const from = worldToScreen(camera, ship.x, ship.y);
  const to = worldToScreen(camera, target.x, target.y);
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 179, 64, 0.85)';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 9]);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  // The cost pill rides above the route line near its middle, so it never
  // covers the ship name plate below the ship or the target name plate.
  const routeDx = to.x - from.x;
  const routeDy = to.y - from.y;
  const routeLength = Math.hypot(routeDx, routeDy) || 1;
  let perpX = routeDy / routeLength;
  let perpY = -routeDx / routeLength;
  if (perpY > 0) {
    perpX = -perpX;
    perpY = -perpY;
  }
  const pillX = from.x + routeDx * 0.46 + perpX * 32;
  const pillY = from.y + routeDy * 0.46 + perpY * 32;
  const distance = Math.round(mapDistance(ship, target));
  const cost = fuelCostTo(ship, target);
  // On a short hop the target card already carries the figures; a pill would
  // only crowd the planet and its name plate.
  if (distance < 200) {
    ctx.restore();
    return;
  }
  const text = 'DIST ' + distance + '  -  FUEL ' + cost;
  ctx.font = '700 19px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 22;
  ctx.fillStyle = 'rgba(8, 14, 34, 0.9)';
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  roundRect(ctx, pillX - w / 2, pillY - 16, w, 32, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.amberBright;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pillX, pillY + 1);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPlanetBody(ctx, system, time) {
  const art = PLANET_ART[system.kind] || PLANET_ART.rocky;
  const r = system.radius;
  const known = system.scanned || system.probed;
  ctx.save();
  // Orbit ring first, so the planet sits in its own little system.
  ctx.strokeStyle = 'rgba(159, 180, 216, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(0, 0, r + 16, (r + 16) * 0.36, -0.25, 0, Math.PI * 2);
  ctx.stroke();
  const moonAngle = time * 0.5 + system.hueSeed * 9;
  ctx.fillStyle = '#dbe7ff';
  ctx.beginPath();
  ctx.arc(Math.cos(moonAngle) * (r + 16), Math.sin(moonAngle) * (r + 16) * 0.36 - 2, 4, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r);
  body.addColorStop(0, known ? art.accent : '#8fa3c4');
  body.addColorStop(0.45, known ? art.base : '#54678c');
  body.addColorStop(1, known ? art.shade : '#2c3a57');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();
  if (known) {
    if (system.kind === 'rocky' || system.kind === 'ruins') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (const crater of [[-0.3, 0.1, 0.22], [0.25, -0.3, 0.16], [0.1, 0.4, 0.13]]) {
        ctx.beginPath();
        ctx.arc(crater[0] * r, crater[1] * r, crater[2] * r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (system.kind === 'ruins') {
      ctx.strokeStyle = 'rgba(255, 233, 176, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, r * 0.45);
      ctx.lineTo(-r * 0.5, -r * 0.1);
      ctx.lineTo(-r * 0.1, -r * 0.45);
      ctx.lineTo(r * 0.3, -r * 0.1);
      ctx.lineTo(r * 0.3, r * 0.45);
      ctx.stroke();
    }
    if (system.kind === 'ice') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.78, r * 0.55, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, r * 0.1);
      ctx.lineTo(-r * 0.1, r * 0.35);
      ctx.lineTo(r * 0.3, r * 0.2);
      ctx.stroke();
    }
    if (system.kind === 'ocean' || system.kind === 'living') {
      ctx.fillStyle = system.kind === 'living' ? 'rgba(20, 102, 63, 0.55)' : 'rgba(94, 234, 212, 0.4)';
      for (const blob of [[-0.35, -0.2, 0.3], [0.3, 0.25, 0.36], [0.05, -0.5, 0.2]]) {
        ctx.beginPath();
        ctx.ellipse(blob[0] * r, blob[1] * r, blob[2] * r, blob[2] * r * 0.7, 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-r * 0.1, -r * 0.15, r * 0.45, 0.3, 2.4);
      ctx.stroke();
    }
    if (system.kind === 'crystal' || system.kind === 'relic') {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      for (const facet of [[-0.3, 0.2], [0.15, -0.35], [0.4, 0.3]]) {
        ctx.beginPath();
        ctx.moveTo(facet[0] * r, facet[1] * r - r * 0.22);
        ctx.lineTo(facet[0] * r + r * 0.14, facet[1] * r + r * 0.12);
        ctx.lineTo(facet[0] * r - r * 0.14, facet[1] * r + r * 0.12);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (system.kind === 'signal') {
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.9)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (0.3 + i * 0.22), -0.9, 0.9);
        ctx.stroke();
      }
    }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '700 ' + Math.round(r * 0.9) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2);
  }
  ctx.restore();

  if (system.kind === 'relic' && known) {
    const shardAngle = time * 1.2;
    ctx.save();
    ctx.translate(Math.cos(shardAngle) * (r + 22), Math.sin(shardAngle) * (r + 22) * 0.5);
    ctx.rotate(shardAngle);
    ctx.fillStyle = '#f5d0fe';
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawSystemLabel(ctx, system, isTarget, screenX) {
  const r = system.radius;
  // Keep the name plate inside the open chart: never under the side panel,
  // never off the left edge, even when the planet sits near a border.
  const labelOffsetX = Math.max(118, Math.min(872, screenX)) - screenX;
  ctx.save();
  ctx.translate(labelOffsetX, 0);
  ctx.textAlign = 'center';
  ctx.font = '700 24px system-ui, sans-serif';
  const nameWidth = ctx.measureText(system.name).width;
  ctx.font = '700 16px system-ui, sans-serif';
  let tag;
  let tagColor;
  if (system.probed) {
    tag = 'LOGGED +' + system.points;
    tagColor = COLORS.amberBright;
  } else if (system.scanned) {
    tag = system.find.toUpperCase() + ' +' + system.points;
    tagColor = COLORS.tealBright;
  } else {
    tag = 'UNSCANNED';
    tagColor = '#aebfe0';
  }
  const tagWidth = ctx.measureText(tag).width;
  const boxWidth = Math.max(nameWidth, tagWidth) + 26;
  const boxY = r + 22;
  ctx.fillStyle = 'rgba(5, 9, 24, 0.82)';
  ctx.strokeStyle = isTarget ? COLORS.amber : 'rgba(159, 180, 216, 0.35)';
  ctx.lineWidth = isTarget ? 2.5 : 1.2;
  roundRect(ctx, -boxWidth / 2, boxY, boxWidth, 56, 9);
  ctx.fill();
  ctx.stroke();
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(system.name, 0, boxY + 26);
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillStyle = tagColor;
  ctx.fillText(tag, 0, boxY + 48);
  ctx.restore();
}

function drawSystems(ctx, map, camera, target, time) {
  for (const system of map.systems) {
    const p = worldToScreen(camera, system.x, system.y);
    // Systems under the side panel, top bar or button row wait offstage
    // instead of peeking out half-drawn from behind the furniture.
    if (p.x < -70 || p.y < 118 || p.x > 988 || p.y > 645) continue;
    const isTarget = target && target.id === system.id;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (isTarget) {
      const pulse = 1 + 0.06 * Math.sin(time * 4);
      ctx.strokeStyle = COLORS.amber;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, (system.radius + 26) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 210, 122, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, (system.radius + 38) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '700 17px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS.amberBright;
      ctx.fillText('TARGET', 0, -system.radius - 48);
    }
    if (system.scanFlash > 0) {
      ctx.strokeStyle = 'rgba(94, 234, 212,' + (system.scanFlash * 0.9).toFixed(3) + ')';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, system.radius + 14 + (1 - system.scanFlash) * 46, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawPlanetBody(ctx, system, time);
    if (system.probed) {
      ctx.save();
      ctx.translate(system.radius * 0.75, -system.radius * 0.85);
      ctx.rotate(-0.18);
      ctx.fillStyle = COLORS.amber;
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const label = 'CHARTED';
      const w = ctx.measureText(label).width + 14;
      roundRect(ctx, -w / 2, -11, w, 22, 5);
      ctx.fill();
      ctx.fillStyle = '#231300';
      ctx.fillText(label, 0, 4);
      ctx.restore();
    }
    drawSystemLabel(ctx, system, isTarget, p.x);
    ctx.restore();
  }
}

function drawDepots(ctx, map, camera, ship, target, time) {
  for (const depot of map.depots) {
    const p = worldToScreen(camera, depot.x, depot.y);
    if (p.x < -70 || p.y < 118 || p.x > 988 || p.y > 645) continue;
    const isTarget = target && target.id === depot.id;
    const dockedHere = ship.docked && ship.docked.id === depot.id;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 120, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (isTarget || dockedHere) {
      ctx.strokeStyle = COLORS.teal;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 44 + 3 * Math.sin(time * 4), 0, Math.PI * 2);
      ctx.stroke();
    }
    // Station: hex hub, solar wings, blinking beacon.
    ctx.fillStyle = '#123a4d';
    ctx.strokeStyle = COLORS.tealBright;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const hx = Math.cos(a) * 20;
      const hy = Math.sin(a) * 20;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1d6fb8';
    ctx.fillRect(-52, -7, 30, 14);
    ctx.fillRect(22, -7, 30, 14);
    ctx.fillStyle = COLORS.amberBright;
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fill();
    if (Math.sin(time * 3) > 0) {
      ctx.fillStyle = COLORS.danger;
      ctx.beginPath();
      ctx.arc(0, -26, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.save();
    ctx.translate(Math.max(128, Math.min(862, p.x)) - p.x, 0);
    ctx.font = '700 21px system-ui, sans-serif';
    const nameWidth = ctx.measureText(depot.name).width;
    ctx.font = '700 15px system-ui, sans-serif';
    const tag = dockedHere ? 'DOCKED: REFUELLING' : 'DEPOT: REFUEL HERE';
    const boxWidth = Math.max(nameWidth, ctx.measureText(tag).width) + 24;
    ctx.fillStyle = 'rgba(5, 9, 24, 0.82)';
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.5)';
    ctx.lineWidth = 1.2;
    roundRect(ctx, -boxWidth / 2, 34, boxWidth, 52, 9);
    ctx.fill();
    ctx.stroke();
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(depot.name, 0, 58);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = COLORS.tealBright;
    ctx.fillText(tag, 0, 79);
    ctx.restore();
    ctx.restore();
  }
}

function drawShip(ctx, camera, ship, time) {
  // Fading trail of past positions: drift you can see.
  ctx.save();
  for (let i = 0; i < ship.trail.length; i += 1) {
    const point = ship.trail[i];
    const p = worldToScreen(camera, point.x, point.y);
    const fade = i / ship.trail.length;
    ctx.globalAlpha = fade * 0.4;
    ctx.fillStyle = point.plume > 0.25 ? COLORS.amber : COLORS.teal;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2 + fade * 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const p = worldToScreen(camera, ship.x, ship.y);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(1.18, 1.18);

  // Velocity vector: where the drift is taking the ship.
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > 18) {
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ship.vx * 0.55, ship.vy * 0.55);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  ctx.rotate(ship.angle);
  // Engine plume: layered flame that grows with thrust and flickers.
  if (ship.plume > 0.04) {
    const flicker = 0.85 + 0.3 * Math.sin(time * 31) * Math.sin(time * 17);
    const length = (26 + ship.plume * 42) * flicker;
    const plumeGradient = ctx.createLinearGradient(-14, 0, -14 - length, 0);
    plumeGradient.addColorStop(0, 'rgba(255, 247, 214, 0.95)');
    plumeGradient.addColorStop(0.35, 'rgba(255, 179, 64, 0.9)');
    plumeGradient.addColorStop(1, 'rgba(255, 107, 94, 0)');
    ctx.fillStyle = plumeGradient;
    ctx.beginPath();
    ctx.moveTo(-12, -7);
    ctx.lineTo(-14 - length, 0);
    ctx.lineTo(-12, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(-12, -3.5);
    ctx.lineTo(-14 - length * 0.5, 0);
    ctx.lineTo(-12, 3.5);
    ctx.closePath();
    ctx.fill();
  }
  if (ship.braking) {
    ctx.fillStyle = 'rgba(94, 234, 212, 0.8)';
    ctx.beginPath();
    ctx.moveTo(20, -5);
    ctx.lineTo(32, 0);
    ctx.lineTo(20, 5);
    ctx.closePath();
    ctx.fill();
  }
  // Hull: a survey dart with swept wings and a teal canopy.
  ctx.fillStyle = '#f3f6ff';
  ctx.strokeStyle = '#22304f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(26, 0);
  ctx.lineTo(6, -8);
  ctx.lineTo(-16, -20);
  ctx.lineTo(-10, -6);
  ctx.lineTo(-16, 0);
  ctx.lineTo(-10, 6);
  ctx.lineTo(-16, 20);
  ctx.lineTo(6, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.amber;
  ctx.beginPath();
  ctx.moveTo(6, -8);
  ctx.lineTo(-16, -20);
  ctx.lineTo(-10, -6);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(6, 8);
  ctx.lineTo(-16, 20);
  ctx.lineTo(-10, 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = COLORS.teal;
  ctx.beginPath();
  ctx.ellipse(8, 0, 8, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Name plate under the ship so the actor reads instantly.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '700 18px system-ui, sans-serif';
  const label = 'SSV FARLIGHT';
  const w = ctx.measureText(label).width + 20;
  ctx.fillStyle = 'rgba(5, 9, 24, 0.85)';
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  roundRect(ctx, p.x - w / 2, p.y + 30, w, 28, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText(label, p.x, p.y + 50);
  ctx.restore();
}

function drawScanAndProbe(ctx, camera, survey, time) {
  if (survey.scanRing) {
    const ring = survey.scanRing;
    const p = worldToScreen(camera, ring.x, ring.y);
    const fade = Math.max(0, 1 - ring.age / 1.45);
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212,' + (0.25 + fade * 0.7).toFixed(3) + ')';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, ring.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(94, 234, 212,' + (fade * 0.45).toFixed(3) + ')';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, ring.radius * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, SCAN_RANGE, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (survey.probe) {
    const probe = survey.probe;
    const from = worldToScreen(camera, probe.fromX, probe.fromY);
    const at = worldToScreen(camera, probe.x, probe.y);
    const dest = worldToScreen(camera, probe.system.x, probe.system.y);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 210, 122, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(dest.x, dest.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(at.x, at.y);
    ctx.rotate(time * 3);
    ctx.fillStyle = COLORS.amberBright;
    ctx.strokeStyle = '#7a4a00';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 8);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.amberBright;
    ctx.fillText('PROBE AWAY', at.x, at.y - 22);
    ctx.restore();
  }
}

/** The probe landing surface view: terrain strip, the find, and the log stamp. */
export function drawSurfaceView(ctx, surface, time) {
  const system = surface.system;
  const art = PLANET_ART[system.kind] || PLANET_ART.rocky;
  const x = 36;
  const y = 286;
  const w = 908;
  const h = 424;
  ctx.save();
  ctx.fillStyle = 'rgba(4, 6, 18, 0.55)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  roundRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#0a1430';
  ctx.fill();
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  roundRect(ctx, x, y, w, h, 16);
  ctx.clip();

  const sky = ctx.createLinearGradient(x, y, x, y + h);
  sky.addColorStop(0, '#101d42');
  sky.addColorStop(0.55, '#27356b');
  sky.addColorStop(1, '#3d2c4e');
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);

  // The planet limb hanging in the sky, shaded, and its small moon.
  const limb = ctx.createRadialGradient(x + w - 178, y + 66, 12, x + w - 150, y + 96, 78);
  limb.addColorStop(0, art.accent);
  limb.addColorStop(0.5, art.base);
  limb.addColorStop(1, art.shade);
  ctx.fillStyle = limb;
  ctx.beginPath();
  ctx.arc(x + w - 150, y + 96, 74, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x + w - 186, y + 74, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#dbe7ff';
  ctx.beginPath();
  ctx.arc(x + 84, y + 138, 13, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 40; i += 1) {
    const sx = x + ((i * 137) % w);
    const sy = y + 18 + ((i * 53) % 150);
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time * 2 + i);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx, sy, 2.4, 2.4);
  }
  ctx.globalAlpha = 1;

  // Terrain strip: layered hills in the planet kind colours.
  const groundY = y + h - 118;
  ctx.fillStyle = art.shade;
  ctx.beginPath();
  ctx.moveTo(x, groundY + 30);
  for (let i = 0; i <= 12; i += 1) {
    ctx.lineTo(x + (w / 12) * i, groundY + 30 - Math.abs(Math.sin(i * 1.3 + system.id)) * 46);
  }
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = art.base;
  ctx.beginPath();
  ctx.moveTo(x, groundY + 62);
  for (let i = 0; i <= 12; i += 1) {
    ctx.lineTo(x + (w / 12) * i, groundY + 62 - Math.abs(Math.cos(i * 1.1 + system.id * 2)) * 26);
  }
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();

  // The find itself, planted on the surface where the probe lands.
  const findX = x + w * 0.62;
  const findY = groundY + 40;
  ctx.save();
  ctx.translate(findX, findY);
  if (system.kind === 'ruins' || system.kind === 'relic') {
    ctx.fillStyle = art.accent;
    ctx.fillRect(-46, -64, 14, 64);
    ctx.fillRect(32, -64, 14, 64);
    ctx.fillRect(-52, -78, 104, 14);
    ctx.fillStyle = COLORS.amberBright;
    ctx.beginPath();
    ctx.arc(0, -34, 9, 0, Math.PI * 2);
    ctx.fill();
  } else if (system.kind === 'living') {
    ctx.strokeStyle = '#14663f';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -46);
    ctx.stroke();
    ctx.fillStyle = '#2fae72';
    ctx.beginPath();
    ctx.arc(0, -62, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a7f3d0';
    ctx.beginPath();
    ctx.arc(-12, -74, 12, 0, Math.PI * 2);
    ctx.fill();
  } else if (system.kind === 'crystal' || system.kind === 'rocky') {
    ctx.fillStyle = art.accent;
    for (const shard of [[-24, 34], [0, 52], [24, 28]]) {
      ctx.beginPath();
      ctx.moveTo(shard[0] - 10, 0);
      ctx.lineTo(shard[0], -shard[1]);
      ctx.lineTo(shard[0] + 10, 0);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.fillStyle = art.accent;
    ctx.beginPath();
    ctx.ellipse(0, -8, 52, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // The probe descending on its little thruster, timed to the surface age.
  const descent = Math.min(1, surface.age / 1.6);
  const probeX = findX - 150 + descent * 60;
  const probeY = y + 120 + descent * (findY - y - 150);
  ctx.save();
  ctx.translate(probeX, probeY);
  if (descent < 1) {
    const flame = 16 + 6 * Math.sin(time * 24);
    ctx.fillStyle = 'rgba(255, 179, 64, 0.9)';
    ctx.beginPath();
    ctx.moveTo(-7, 14);
    ctx.lineTo(0, 14 + flame);
    ctx.lineTo(7, 14);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#f3f6ff';
  ctx.strokeStyle = '#22304f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(13, 12);
  ctx.lineTo(-13, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.teal;
  ctx.beginPath();
  ctx.arc(0, -2, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.setLineDash([5, 7]);
  ctx.beginPath();
  ctx.moveTo(probeX, probeY + 16);
  ctx.lineTo(findX - 90, findY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();

  // Title and the stamp that lands the find into the log.
  ctx.textAlign = 'left';
  ctx.font = '700 30px system-ui, sans-serif';
  ctx.fillStyle = COLORS.ink;
  ctx.fillText('PROBE LANDING: ' + system.name.toUpperCase(), x + 24, y + 44);
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillStyle = COLORS.tealBright;
  ctx.fillText('Surface survey running. The probe photographs the find.', x + 24, y + 74);

  const stampScale = 1 + Math.max(0, 0.5 - surface.age) * 0.8;
  ctx.save();
  ctx.translate(x + 230, y + h - 62);
  ctx.rotate(-0.06);
  ctx.scale(stampScale, stampScale);
  ctx.font = '700 26px system-ui, sans-serif';
  const stampText = surface.entry.find.toUpperCase() + '  +' + surface.entry.points;
  const stampWidth = ctx.measureText(stampText).width + 34;
  ctx.fillStyle = 'rgba(255, 179, 64, 0.16)';
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 3;
  roundRect(ctx, -stampWidth / 2, -26, stampWidth, 52, 8);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText(stampText, 0, 9);
  ctx.restore();

  ctx.font = '600 17px system-ui, sans-serif';
  ctx.textAlign = 'right';
  const closeText = 'Esc or click closes the surface view';
  const closeWidth = ctx.measureText(closeText).width + 24;
  ctx.fillStyle = 'rgba(5, 9, 24, 0.78)';
  roundRect(ctx, x + w - 22 - closeWidth, y + h - 44, closeWidth, 30, 8);
  ctx.fill();
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(closeText, x + w - 34, y + h - 24);
  ctx.restore();
}

/** Paint one full frame of the chart: map, systems, ship, effects, surface. */
export function drawChart(ctx, state) {
  const { map, ship, survey, camera, target, time } = state;
  drawStarfield(ctx, map, camera, time);
  drawNebula(ctx, camera, ship, time);
  drawRoute(ctx, camera, ship, target);
  drawDepots(ctx, map, camera, ship, target, time);
  drawSystems(ctx, map, camera, target, time);
  drawScanAndProbe(ctx, camera, survey, time);
  drawShip(ctx, camera, ship, time);
  if (survey.surface) drawSurfaceView(ctx, survey.surface, time);
}
