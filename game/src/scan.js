// Farlight Cartographer: scanning, probes and the discovery log. A scan answers
// with an expanding sonar ring and flips unknown systems to named finds. A probe
// flies down, stamps the find into the log and earns chart points. Every entry
// the log gains is a reason to change the next route.

import { mapDistance } from './world.js';

export const SCAN_RANGE = 300;
export const SCAN_SECONDS = 1.1;
export const SCAN_FUEL_COST = 2;
export const PROBE_RANGE = 150;
export const PROBE_FLIGHT_SECONDS = 1.4;
export const PROBE_MAX_SPEED = 120;

/** The survey state that owns scanning, probes, score and the log. */
export function createSurvey() {
  return {
    scanRing: null,
    probe: null,
    log: [],
    score: 0,
    banner: null,
    surface: null,
    lastScanNames: [],
  };
}

/** The nearest unscanned or scanned system the ship could act on, or null. */
export function nearestActionableSystem(map, ship) {
  let best = null;
  let bestDistance = Infinity;
  for (const system of map.systems) {
    if (system.probed) continue;
    const d = mapDistance(ship, system);
    if (d < bestDistance) {
      bestDistance = d;
      best = system;
    }
  }
  return { system: best, distance: bestDistance };
}

/** Can the ship scan right now: fuel aboard and no ring already expanding. */
export function canScan(ship, survey) {
  return ship.fuel >= SCAN_FUEL_COST && survey.scanRing === null;
}

/** Can the ship land a probe: a scanned system in range and speed under control. */
export function canProbe(map, ship, survey) {
  if (survey.probe !== null) return { ok: false, system: null, reason: 'Probe away' };
  const { system, distance } = nearestActionableSystem(map, ship);
  if (!system) return { ok: false, system: null, reason: 'Chart complete' };
  if (!system.scanned) return { ok: false, system, reason: 'Scan first' };
  if (distance > PROBE_RANGE) return { ok: false, system, reason: 'Close to ' + system.name };
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > PROBE_MAX_SPEED) return { ok: false, system, reason: 'Brake to land a probe' };
  return { ok: true, system, reason: 'Land probe on ' + system.name };
}

/**
 * Fire a scan: burns a little fuel and starts the sonar ring. Systems the ring
 * reaches flip from unknown to their named find as the ring passes them.
 */
export function startScan(ship, survey) {
  if (!canScan(ship, survey)) return false;
  ship.fuel = Math.max(0, ship.fuel - SCAN_FUEL_COST);
  survey.scanRing = { x: ship.x, y: ship.y, radius: 8, age: 0, revealed: [] };
  survey.lastScanNames = [];
  return true;
}

/** Advance the scan ring and reveal every system it washes over. */
export function stepScan(map, survey, dt) {
  const ring = survey.scanRing;
  if (!ring) return [];
  ring.age += dt;
  ring.radius = 8 + (SCAN_RANGE - 8) * Math.min(1, ring.age / SCAN_SECONDS);
  const newly = [];
  for (const system of map.systems) {
    if (system.scanned || system.probed) continue;
    if (mapDistance(ring, system) <= ring.radius + system.radius) {
      system.scanned = true;
      system.scanFlash = 1;
      ring.revealed.push(system);
      newly.push(system);
    }
  }
  if (ring.age >= SCAN_SECONDS + 0.35) {
    survey.lastScanNames = ring.revealed.map((system) => system.name);
    survey.scanRing = null;
  }
  return newly;
}

/** Launch a probe at a scanned system in range. The probe flies, then lands. */
export function startProbe(map, ship, survey) {
  const check = canProbe(map, ship, survey);
  if (!check.ok) return check;
  survey.probe = {
    system: check.system,
    fromX: ship.x,
    fromY: ship.y,
    x: ship.x,
    y: ship.y,
    age: 0,
  };
  check.system.probeFlight = 1;
  return check;
}

/**
 * Advance the probe. On landing the find is stamped into the log, chart points
 * land, a banner announces the discovery, and the surface view opens so the
 * player sees the place the probe touched down.
 */
export function stepProbe(map, ship, survey, dayNumber, dt) {
  const probe = survey.probe;
  if (!probe) return null;
  probe.age += dt;
  const t = Math.min(1, probe.age / PROBE_FLIGHT_SECONDS);
  const ease = t * t * (3 - 2 * t);
  probe.x = probe.fromX + (probe.system.x - probe.fromX) * ease;
  probe.y = probe.fromY + (probe.system.y - probe.fromY) * ease;
  if (t < 1) return null;

  const system = probe.system;
  system.probed = true;
  system.probeFlight = 0;
  survey.score += system.points;
  const entry = {
    system: system.name,
    find: system.find,
    points: system.points,
    day: dayNumber,
    stamp: 1,
    kind: system.kind,
  };
  survey.log.push(entry);
  survey.banner = {
    title: system.find.toUpperCase() + ' LOGGED',
    detail: system.name + '  +' + system.points + ' chart points',
    age: 0,
    rare: system.points >= 40,
  };
  survey.surface = { system, entry, age: 0 };
  survey.probe = null;
  return entry;
}

/** Fade banners, scan flashes and log stamps; close the surface view after a while. */
export function stepSurveyEffects(map, survey, dt) {
  if (survey.banner) {
    survey.banner.age += dt;
    if (survey.banner.age > 3.4) survey.banner = null;
  }
  if (survey.surface) {
    survey.surface.age += dt;
    if (survey.surface.age > 5.5) survey.surface = null;
  }
  for (const system of map.systems) {
    if (system.scanFlash > 0) system.scanFlash = Math.max(0, system.scanFlash - dt * 0.7);
  }
  for (const entry of survey.log) {
    if (entry.stamp > 0) entry.stamp = Math.max(0, entry.stamp - dt * 0.8);
  }
}

/** The most recent log entries, newest first, for the HUD panel. */
export function recentLogEntries(survey, count) {
  return survey.log.slice(-count).reverse();
}

/** A one line hint for the next useful action, shown under the target card. */
export function nextActionHint(map, ship, survey, target) {
  if (survey.probe) return 'Probe away: watch it land';
  const probeCheck = canProbe(map, ship, survey);
  if (probeCheck.ok) return 'Press F: land the probe';
  if (ship.fuel < 24 && !(target && target.depot)) return 'Low fuel: dock at a depot';
  if (target && target.depot) return ship.docked ? 'Refuelling: plan the next leg' : 'Slow inside the ring to dock';
  if (target && !target.probed) {
    const distance = mapDistance(ship, target);
    if (!target.scanned && distance <= SCAN_RANGE) return 'Press Space: scan ' + target.name;
    if (!target.scanned) return 'Fly in range, then press Space';
    if (distance > PROBE_RANGE) return 'Close in, brake, then press F';
    return 'Brake to land the probe';
  }
  const { system, distance } = nearestActionableSystem(map, ship);
  if (system && !system.scanned && distance <= SCAN_RANGE) return 'Press Space: scan ' + system.name;
  if (system) return 'Fly in range, then scan';
  return 'Chart complete';
}
