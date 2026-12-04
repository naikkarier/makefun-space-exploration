// Farlight Cartographer: the seeded star map. This file owns the cluster layout:
// system names, planet kinds, hidden finds, chart points, depots, the nebula band
// and its hidden drift lane. The same seed always charts the same cluster, so a
// screenshot staged with seed 7 is the game a player gets with seed 7.

export const MAP_WIDTH = 2200;
export const MAP_HEIGHT = 1400;
export const MISSION_DAYS = 30;
export const FUEL_MAX = 100;

// One survey target per row: name, base position, planet kind, the find a scan
// reveals, and the chart points a landed probe earns. Inner systems are safe and
// poor; outer systems are rich and strange. Positions are jittered by the seed.
const SURVEY_SYSTEMS = [
  { name: 'Vesper Reach', x: 430, y: 430, kind: 'rocky', find: 'Mineral veins', points: 10, radius: 30 },
  { name: "Kite's End", x: 520, y: 760, kind: 'signal', find: 'Weak signal', points: 10, radius: 27 },
  { name: 'Low Lantern', x: 760, y: 300, kind: 'ice', find: 'Water ice', points: 10, radius: 29 },
  { name: 'Brine Hollow', x: 820, y: 980, kind: 'ocean', find: 'Brine seas', points: 15, radius: 33 },
  { name: 'Hollow Choir', x: 1080, y: 560, kind: 'ruins', find: 'Ruins detected', points: 25, radius: 34 },
  { name: 'Saint Meridian', x: 1160, y: 900, kind: 'signal', find: 'Old beacon', points: 20, radius: 28 },
  { name: 'Glass Shoal', x: 1420, y: 330, kind: 'crystal', find: 'Glass minerals', points: 25, radius: 31 },
  { name: 'Choir of Static', x: 1560, y: 1020, kind: 'ruins', find: 'Ruins detected', points: 30, radius: 32 },
  { name: 'Ninth Garden', x: 1820, y: 520, kind: 'living', find: 'Living world', points: 40, radius: 38 },
  { name: 'Ember Veil Prime', x: 1980, y: 880, kind: 'relic', find: 'Precursor relic', points: 50, radius: 35 },
];

// Depots refuel the ship. The mid depot is the route decision: push deep on a
// half tank, or spend days swinging back to top up.
const DEPOTS = [
  { name: 'Farlight Anchorage', x: 230, y: 640, home: true },
  { name: "Cartographer's Rest", x: 1280, y: 700, home: false },
];

// The nebula is a diagonal band across the middle of the map. Thrust is damped
// inside it, except along the narrow drift lane, which the chart hints at with a
// faint dashed line once any system past the band has been scanned.
export const NEBULA = { x1: 1000, y1: 120, x2: 1500, y2: 1280, halfWidth: 150 };
export const DRIFT_LANE = { x1: 1050, y1: 1180, x2: 1450, y2: 240, halfWidth: 46 };

/** A small deterministic random source (mulberry32) so seeds repeat exactly. */
export function createSeededRandom(seed) {
  let state = (seed >>> 0) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance from a point to a line segment, for nebula and lane tests. */
export function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** True when the point sits inside the nebula band and outside the drift lane. */
export function inNebulaDrag(x, y) {
  const inBand = distanceToSegment(x, y, NEBULA.x1, NEBULA.y1, NEBULA.x2, NEBULA.y2) < NEBULA.halfWidth;
  if (!inBand) return false;
  const inLane = distanceToSegment(x, y, DRIFT_LANE.x1, DRIFT_LANE.y1, DRIFT_LANE.x2, DRIFT_LANE.y2) < DRIFT_LANE.halfWidth;
  return !inLane;
}

/** True when the point rides the drift lane through the nebula. */
export function inDriftLane(x, y) {
  return distanceToSegment(x, y, DRIFT_LANE.x1, DRIFT_LANE.y1, DRIFT_LANE.x2, DRIFT_LANE.y2) < DRIFT_LANE.halfWidth;
}

/**
 * Build one fresh chart for a seed: survey systems with hidden finds, depots,
 * and a starfield. Each system tracks its own survey state: unscanned, scanned
 * (find revealed), probed (find logged for chart points).
 */
export function createStarMap(seed) {
  const random = createSeededRandom(seed * 7919 + 13);
  const systems = SURVEY_SYSTEMS.map((base, index) => ({
    id: index,
    name: base.name,
    x: base.x + (random() - 0.5) * 70,
    y: base.y + (random() - 0.5) * 70,
    kind: base.kind,
    find: base.find,
    points: base.points,
    radius: base.radius,
    hueSeed: random(),
    scanned: false,
    probed: false,
    scanFlash: 0,
    probeFlight: 0,
  }));
  const depots = DEPOTS.map((base, index) => ({
    id: 100 + index,
    name: base.name,
    x: base.x,
    y: base.y,
    home: base.home,
    depot: true,
    radius: 24,
  }));
  const stars = [];
  for (let i = 0; i < 420; i += 1) {
    stars.push({
      x: random() * MAP_WIDTH,
      y: random() * MAP_HEIGHT,
      size: 0.6 + random() * 2.1,
      twinkle: random() * Math.PI * 2,
      bright: random() > 0.93,
    });
  }
  return { systems, depots, stars, seed };
}

/** Every place the ship can target: survey systems plus depots. */
export function allPlaces(map) {
  return [...map.systems, ...map.depots];
}

/** How many survey systems still wait for a probe. */
export function systemsRemaining(map) {
  return map.systems.filter((system) => !system.probed).length;
}

/** Chart completion as a whole percent, probed systems over all survey systems. */
export function chartPercent(map) {
  const done = map.systems.filter((system) => system.probed).length;
  return Math.round((done / map.systems.length) * 100);
}

/** Straight line distance between two map points. */
export function mapDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Fuel a careful burn to a place would cost, shown on the target card so the
 * route is a decision the player can read before committing.
 */
export function fuelCostTo(from, place) {
  return Math.max(1, Math.round(mapDistance(from, place) / 38));
}

/** The nearest depot to a point, for stranded checks and route advice. */
export function nearestDepot(map, point) {
  let best = null;
  let bestDistance = Infinity;
  for (const depot of map.depots) {
    const d = mapDistance(point, depot);
    if (d < bestDistance) {
      bestDistance = d;
      best = depot;
    }
  }
  return { depot: best, distance: bestDistance };
}
