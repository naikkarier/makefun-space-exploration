// Farlight Cartographer: the heads-up display. This file paints every panel the
// surveyor reads: the fuel gauge and mission clock, the target card with its
// distance and fuel cost, the discovery log that fills as probes land, banners,
// buttons, and the title, win and loss screens. Numbers are big on purpose: the
// resource figure and the log must read at a glance, shrunk small.

import { COLORS, VIEW_HEIGHT, VIEW_WIDTH } from './render.js';
import { BUTTONS, layoutButtons } from './input.js';
import { chartPercent, fuelCostTo, mapDistance, systemsRemaining } from './world.js';
import { fuelFigure, fuelIsLow, shipSpeed } from './ship.js';
import { canProbe, canScan, nextActionHint, recentLogEntries } from './scan.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_WIN = 'win';
export const SCREEN_LOSE = 'lose';

function panel(ctx, x, y, w, h, edge) {
  ctx.save();
  ctx.fillStyle = COLORS.panel;
  ctx.strokeStyle = edge || COLORS.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 12, y);
  ctx.lineTo(x + w - 12, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + 12);
  ctx.lineTo(x + w, y + h - 12);
  ctx.quadraticCurveTo(x + w, y + h, x + w - 12, y + h);
  ctx.lineTo(x + 12, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - 12);
  ctx.lineTo(x, y + 12);
  ctx.quadraticCurveTo(x, y, x + 12, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function bigFigure(ctx, x, y, label, value, color) {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(label, x, y);
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.fillText(value, x, y + 42);
  ctx.restore();
}

/** The top bar: ship name, the fuel gauge with its figure, days, chart, score. */
export function drawTopBar(ctx, state) {
  const { ship, map, survey, daysLeft, time } = state;
  panel(ctx, 10, 10, VIEW_WIDTH - 20, 88);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText('FARLIGHT CARTOGRAPHER', 28, 44);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('SSV Farlight: chart the cluster, log every find', 28, 70);

  // Fuel: the resource figure, as a wide bar plus a big number.
  const fuelX = 470;
  const fuelY = 34;
  const fuelW = 250;
  const low = fuelIsLow(ship);
  const flash = low && Math.sin(time * 6) > 0;
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillStyle = flash ? COLORS.danger : COLORS.dim;
  ctx.fillText(low ? 'FUEL - LOW' : 'FUEL', fuelX, fuelY);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(fuelX, fuelY + 8, fuelW, 22);
  const fuelFraction = Math.max(0, Math.min(1, ship.fuel / 100));
  ctx.fillStyle = low ? COLORS.danger : COLORS.amber;
  ctx.fillRect(fuelX, fuelY + 8, fuelW * fuelFraction, 22);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(fuelX, fuelY + 8, fuelW, 22);
  ctx.font = '800 40px system-ui, sans-serif';
  ctx.fillStyle = low ? COLORS.danger : COLORS.ink;
  ctx.fillText(String(fuelFigure(ship)), fuelX + fuelW + 14, fuelY + 30);
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(ship.docked ? 'docked: refuelling' : 'burns as you thrust', fuelX, fuelY + 52);

  bigFigure(ctx, 845, 34, 'DAYS LEFT', String(Math.max(0, daysLeft)), daysLeft <= 6 ? COLORS.danger : COLORS.ink);
  bigFigure(ctx, 1005, 34, 'CHART', chartPercent(map) + '%', COLORS.tealBright);
  bigFigure(ctx, 1140, 34, 'SCORE', String(survey.score), COLORS.amberBright);
  ctx.restore();
}

/** Draw text shrunk to fit a width, so long system names never spill. */
function fitText(ctx, text, x, y, maxWidth, baseSize, weight) {
  let size = baseSize;
  ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
  while (ctx.measureText(text).width > maxWidth && size > 13) {
    size -= 1;
    ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
  }
  ctx.fillText(text, x, y);
  return size;
}

/** The target card: where the ship is headed, what it costs, what waits there. */
export function drawTargetCard(ctx, state, x, y, w) {
  const { ship, target, survey, map } = state;
  panel(ctx, x, y, w, 168, 'rgba(255, 179, 64, 0.8)');
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('TARGET SYSTEM', x + 18, y + 30);
  if (!target) {
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText('No target set', x + 18, y + 66);
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillStyle = COLORS.tealBright;
    ctx.fillText('Click a planet to plot a route', x + 18, y + 96);
    ctx.restore();
    return;
  }
  ctx.fillStyle = COLORS.ink;
  fitText(ctx, target.name, x + 18, y + 66, w - 34, 29, '800');
  const distance = Math.round(mapDistance(ship, target));
  const cost = fuelCostTo(ship, target);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText('DIST ' + distance + '   FUEL ' + cost, x + 18, y + 98);
  if (target.depot) {
    ctx.fillStyle = COLORS.tealBright;
    fitText(ctx, ship.docked && ship.docked.id === target.id ? 'Docked: fuel flowing' : 'Depot: dock slow inside the ring', x + 18, y + 126, w - 34, 18, '600');
  } else if (target.probed) {
    ctx.fillStyle = COLORS.amberBright;
    fitText(ctx, 'Logged: ' + target.find + ' +' + target.points, x + 18, y + 126, w - 34, 18, '600');
  } else if (target.scanned) {
    ctx.fillStyle = COLORS.tealBright;
    fitText(ctx, target.find + ': probe +' + target.points, x + 18, y + 126, w - 34, 18, '600');
  } else {
    ctx.fillStyle = '#aebfe0';
    fitText(ctx, 'Unscanned: scan in range to reveal', x + 18, y + 126, w - 34, 18, '600');
  }
  ctx.fillStyle = COLORS.dim;
  fitText(ctx, nextActionHint(map, ship, survey, target), x + 18, y + 150, w - 34, 16, '600');
  ctx.restore();
}

/** The discovery log: every find the probes have stamped in, newest first. */
export function drawDiscoveryLog(ctx, state, x, y, w, h) {
  const { survey, map } = state;
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText('DISCOVERY LOG', x + 18, y + 34);
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(systemsRemaining(map) + ' systems still uncharted', x + 18, y + 56);

  const entries = recentLogEntries(survey, 4);
  if (entries.length === 0) {
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText('No finds logged yet.', x + 18, y + 96);
    ctx.fillStyle = COLORS.tealBright;
    ctx.fillText('Scan a planet, then land a probe.', x + 18, y + 122);
  }
  let entryY = y + 72;
  for (const entry of entries) {
    const pop = 1 + entry.stamp * 0.12;
    ctx.save();
    ctx.translate(x + 14, entryY);
    ctx.scale(pop, pop);
    ctx.fillStyle = entry.stamp > 0.3 ? 'rgba(255, 179, 64, 0.22)' : 'rgba(45, 212, 191, 0.10)';
    ctx.strokeStyle = entry.points >= 40 ? COLORS.amber : 'rgba(94, 234, 212, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(0, 0, w - 28, 62, 9);
    ctx.fill();
    ctx.stroke();
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(entry.find, 14, 26);
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(entry.system + ' - day ' + entry.day, 14, 48);
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.amberBright;
    ctx.fillText('+' + entry.points, w - 44, 34);
    ctx.restore();
    entryY += 72;
  }
  // Mission footer: one pip per system, filled as the chart completes, and
  // the standing temptation of the outer dark stated plainly.
  const footerY = y + h - 64;
  ctx.textAlign = 'left';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('MISSION: CHART ALL 10 SYSTEMS', x + 18, footerY);
  for (let i = 0; i < map.systems.length; i += 1) {
    const system = map.systems[i];
    ctx.beginPath();
    ctx.arc(x + 26 + i * 26, footerY + 20, 8, 0, Math.PI * 2);
    if (system.probed) {
      ctx.fillStyle = COLORS.amber;
      ctx.fill();
    } else if (system.scanned) {
      ctx.fillStyle = COLORS.teal;
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(159, 180, 216, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillStyle = COLORS.tealBright;
  ctx.fillText('Outer finds pay more: up to +50', x + 18, footerY + 46);
  ctx.restore();
}

/** The right hand column: target card over the discovery log. */
export function drawSidePanel(ctx, state) {
  const x = 972;
  const w = 292;
  drawTargetCard(ctx, state, x, 108, w);
  drawDiscoveryLog(ctx, state, x, 288, w, 428);
}

/** Action buttons that mirror the keys, plus the controls line. */
export function drawButtons(ctx, state) {
  const { map, ship, survey } = state;
  const buttons = layoutButtons(VIEW_WIDTH, VIEW_HEIGHT);
  const scanReady = canScan(ship, survey);
  const probeCheck = canProbe(map, ship, survey);
  const defs = [
    { button: buttons.scan, sub: 'Space', ready: scanReady, active: survey.scanRing !== null },
    { button: buttons.probe, sub: 'F', ready: probeCheck.ok, active: survey.probe !== null },
    { button: buttons.brake, sub: 'Shift', ready: shipSpeed(ship) > 6, active: ship.braking },
  ];
  ctx.save();
  for (const def of defs) {
    const b = def.button;
    ctx.fillStyle = def.active ? 'rgba(255, 179, 64, 0.35)' : def.ready ? 'rgba(45, 212, 191, 0.22)' : 'rgba(10, 18, 40, 0.85)';
    ctx.strokeStyle = def.ready || def.active ? COLORS.tealBright : 'rgba(159, 180, 216, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillStyle = def.ready || def.active ? COLORS.ink : COLORS.dim;
    ctx.fillText(b.label, b.x + b.w / 2, b.y + 26);
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(def.sub, b.x + b.w / 2, b.y + 44);
  }
  ctx.textAlign = 'left';
  ctx.font = '600 16px system-ui, sans-serif';
  const controlsText = 'WASD thrust - Space scan - F probe - Shift brake - click planet to target - R restart - M mute';
  const controlsWidth = ctx.measureText(controlsText).width + 24;
  ctx.fillStyle = 'rgba(5, 9, 24, 0.82)';
  ctx.beginPath();
  ctx.roundRect(500, VIEW_HEIGHT - 58, controlsWidth, 32, 8);
  ctx.fill();
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(controlsText, 512, VIEW_HEIGHT - 38);
  ctx.restore();
}

/** The discovery banner: a find landing, announced big. */
export function drawBanner(ctx, state) {
  const { survey, ship } = state;
  ctx.save();
  ctx.textAlign = 'center';
  if (survey.banner) {
    const banner = survey.banner;
    const rise = Math.min(1, banner.age * 3);
    const y = 118 + (1 - rise) * -12;
    ctx.globalAlpha = banner.age > 2.8 ? Math.max(0, 1 - (banner.age - 2.8) / 0.6) : 1;
    ctx.font = '800 34px system-ui, sans-serif';
    const titleWidth = ctx.measureText(banner.title).width;
    ctx.font = '700 20px system-ui, sans-serif';
    const detailWidth = ctx.measureText(banner.detail).width;
    const w = Math.max(titleWidth, detailWidth) + 56;
    panel(ctx, 500 - w / 2, y, w, 84, banner.rare ? COLORS.amber : 'rgba(94, 234, 212, 0.7)');
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.fillStyle = banner.rare ? COLORS.amberBright : COLORS.tealBright;
    ctx.fillText(banner.title, 500, y + 40);
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(banner.detail, 500, y + 68);
    ctx.globalAlpha = 1;
  } else if (fuelIsLow(ship) && !ship.docked) {
    const pulse = 0.75 + 0.25 * Math.sin(state.time * 5);
    ctx.globalAlpha = pulse;
    ctx.font = '800 24px system-ui, sans-serif';
    const text = 'LOW FUEL: ROUTE TO A DEPOT';
    const w = ctx.measureText(text).width + 44;
    panel(ctx, 500 - w / 2, 118, w, 46, COLORS.danger);
    ctx.fillStyle = COLORS.danger;
    ctx.fillText(text, 500, 149);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Title screen: the mission and the controls, over the live chart. */
export function drawTitleScreen(ctx, state) {
  ctx.save();
  ctx.fillStyle = 'rgba(4, 6, 18, 0.62)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  panel(ctx, 250, 150, 780, 470, COLORS.amber);
  ctx.textAlign = 'center';
  ctx.font = '800 52px system-ui, sans-serif';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText('FARLIGHT CARTOGRAPHER', 640, 224);
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillStyle = COLORS.ink;
  ctx.fillText('Pilot the survey ship SSV Farlight. Chart all 10 systems', 640, 264);
  ctx.fillText('before the mission days run out. Inner systems are safe and poor;', 640, 294);
  ctx.fillText('the outer dark holds ruins, relics and living worlds.', 640, 324);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillStyle = COLORS.tealBright;
  ctx.fillText('Thrust and drift burn fuel. Scan to reveal a find.', 640, 372);
  ctx.fillText('Land a probe to log it. Refuel at depots, mind the nebula.', 640, 402);
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('WASD or arrows: thrust    Space: scan    F: land probe', 640, 448);
  ctx.fillText('Shift: brake    Click a planet: target it    R: restart', 640, 478);
  ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText('Click or press Enter to launch', 640, 540);
  if (state.best > 0) {
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('Best chart score so far: ' + state.best, 640, 576);
  }
  ctx.restore();
}

/** End screens: the chart complete, or the survey lost, with the score. */
export function drawEndScreen(ctx, state) {
  const won = state.screen === SCREEN_WIN;
  ctx.save();
  ctx.fillStyle = 'rgba(4, 6, 18, 0.66)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  panel(ctx, 290, 190, 700, 400, won ? COLORS.amber : COLORS.danger);
  ctx.textAlign = 'center';
  ctx.font = '800 50px system-ui, sans-serif';
  ctx.fillStyle = won ? COLORS.amberBright : COLORS.danger;
  ctx.fillText(won ? 'CHART COMPLETE' : 'SURVEY LOST', 640, 268);
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillStyle = COLORS.ink;
  if (won) {
    ctx.fillText('Every system charted with ' + Math.max(0, state.daysLeft) + ' days to spare.', 640, 310);
    ctx.fillText('The Farlight chart joins the great atlases.', 640, 342);
  } else {
    ctx.fillText(state.loseReason || 'The mission ended early.', 640, 310);
    ctx.fillText('The uncharted systems keep their secrets, this time.', 640, 342);
  }
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = COLORS.tealBright;
  ctx.fillText('Chart ' + chartPercent(state.map) + '%   -   Score ' + state.survey.score, 640, 398);
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(state.survey.log.length + ' finds logged. Best score: ' + state.best, 640, 434);
  ctx.font = '800 25px system-ui, sans-serif';
  ctx.fillStyle = COLORS.amberBright;
  ctx.fillText('Press R or click to fly again', 640, 500);
  ctx.restore();
}

/** Paint the whole HUD for the current screen. */
export function drawHud(ctx, state) {
  drawTopBar(ctx, state);
  if (state.screen === SCREEN_TITLE) {
    drawTitleScreen(ctx, state);
    return;
  }
  drawSidePanel(ctx, state);
  drawButtons(ctx, state);
  drawBanner(ctx, state);
  if (state.screen === SCREEN_WIN || state.screen === SCREEN_LOSE) drawEndScreen(ctx, state);
  if (state.muted) {
    ctx.save();
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('MUTED (M)', VIEW_WIDTH - 22, 118);
    ctx.restore();
  }
}
