// Farlight Cartographer: boot, the game loop and screenshot staging. The loop
// reads input, advances the ship, scan and probe rules in fixed steps, ticks
// the mission days down, and paints the chart plus HUD. With ?shot=cover|scan|
// deep|surface&seed=7 an autopilot plays the real rules forward to a staged
// moment, paints it and sets window.__shotReady, so screenshots are real
// renders of this game and the same seed always gives the same frame.

import { MISSION_DAYS, allPlaces, createStarMap, mapDistance, nearestDepot, systemsRemaining } from './world.js';
import { createShip, stepShip, stepDocking, checkStranded, shipSpeed } from './ship.js';
import { createSurvey, startScan, stepScan, startProbe, stepProbe, stepSurveyEffects, canProbe, PROBE_RANGE, SCAN_RANGE } from './scan.js';
import { VIEW_HEIGHT, VIEW_WIDTH, createCamera, drawChart, screenToWorld, snapCamera, stepCamera } from './render.js';
import { SCREEN_LOSE, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, drawHud } from './hud.js';
import { ACTION_CLOSE_SURFACE, ACTION_CONFIRM, ACTION_MUTE, ACTION_PROBE, ACTION_RESTART, ACTION_SCAN, createInput } from './input.js';
import { createSurveyAudio } from './audio.js';

const STEP = 1 / 60;
const DAY_SECONDS = 9;
const MAX_FRAME = 0.25;
const BEST_KEY = 'farlight-cartographer-best';

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 7;

const canvas = document.getElementById('chart');
const statusLine = document.getElementById('status');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_WIDTH;
canvas.height = VIEW_HEIGHT;

/** Read the best chart score, guarded so storage being off never breaks play. */
function readBestScore() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

/** Save the best chart score when storage allows it. */
function saveBestScore(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Private windows can refuse storage; the best score then lasts one visit.
  }
}

/** A fresh mission: new chart, ship at the anchorage, clock full. */
function createMission(missionSeed) {
  const map = createStarMap(missionSeed);
  const home = map.depots[0];
  const ship = createShip(home);
  const state = {
    map,
    ship,
    survey: createSurvey(),
    camera: createCamera(),
    target: map.systems[0],
    daysLeftFloat: MISSION_DAYS,
    elapsed: 0,
    time: 0,
    screen: SCREEN_TITLE,
    best: readBestScore(),
    loseReason: '',
    muted: false,
    warnedLowFuel: false,
  };
  snapCamera(state.camera, ship);
  return state;
}

/** Whole mission days left, for the HUD figure. */
function daysLeft(state) {
  return Math.max(0, Math.ceil(state.daysLeftFloat));
}

/** The current mission day number, starting at 1. */
function dayNumber(state) {
  return Math.min(MISSION_DAYS, Math.floor(state.elapsed / DAY_SECONDS) + 1);
}

/** Announce a line to screen readers through the status element. */
function announce(message) {
  statusLine.textContent = message;
}

/** After a probe lands, point the route at the nearest system still uncharted. */
function retargetAfterProbe(state) {
  let best = null;
  let bestDistance = Infinity;
  for (const system of state.map.systems) {
    if (system.probed) continue;
    const d = mapDistance(state.ship, system);
    if (d < bestDistance) {
      bestDistance = d;
      best = system;
    }
  }
  if (best) state.target = best;
}

/**
 * One fixed step of the whole survey: ship physics, docking, scan ring, probe
 * flight, effects, the mission clock and the win and loss checks. Events are
 * returned as flags so the caller can play sounds and announce them.
 */
function stepMission(state, input) {
  const events = { revealed: [], landed: null, dockedNow: false, ended: null };
  state.time += STEP;
  if (state.screen !== SCREEN_PLAY) return events;
  state.elapsed += STEP;
  state.daysLeftFloat -= STEP / DAY_SECONDS;

  const wasDocked = state.ship.docked !== null;
  // Thrusting away closes the surface view: the surveyor is flying again.
  const thrusting = Math.hypot(input.thrustX || 0, input.thrustY || 0) > 0.1;
  if (thrusting && state.survey.surface && state.survey.surface.age > 0.8) {
    state.survey.surface = null;
  }
  stepShip(state.ship, input, STEP);
  const docked = stepDocking(state.ship, state.map, STEP);
  events.dockedNow = docked !== null && !wasDocked;
  events.revealed = stepScan(state.map, state.survey, STEP);
  events.landed = stepProbe(state.map, state.ship, state.survey, dayNumber(state), STEP);
  stepSurveyEffects(state.map, state.survey, STEP);
  stepCamera(state.camera, state.ship, STEP);
  if (events.landed) retargetAfterProbe(state);

  if (systemsRemaining(state.map) === 0) {
    state.screen = SCREEN_WIN;
    events.ended = 'win';
  } else if (state.daysLeftFloat <= 0) {
    state.screen = SCREEN_LOSE;
    state.loseReason = 'The mission days ran out with systems still uncharted.';
    events.ended = 'lose';
  } else if (checkStranded(state.ship, state.map)) {
    state.screen = SCREEN_LOSE;
    state.loseReason = 'Stranded: the tank ran dry beyond reach of any depot.';
    events.ended = 'lose';
  }
  if (events.ended) {
    if (state.survey.score > state.best) {
      state.best = state.survey.score;
      saveBestScore(state.best);
    }
  }
  return events;
}

/** Paint one frame: the chart first, then the HUD over it. */
function paintFrame(state) {
  drawChart(ctx, state);
  drawHud(ctx, { ...state, daysLeft: daysLeft(state) });
}

/** Set the target to the place nearest a map point, for mouse clicks. */
function targetAtPoint(state, point) {
  let best = null;
  let bestDistance = 90;
  for (const place of allPlaces(state.map)) {
    const d = mapDistance(point, place);
    if (d < bestDistance) {
      bestDistance = d;
      best = place;
    }
  }
  if (best) {
    state.target = best;
    announce('Target set: ' + best.name + '.');
    return true;
  }
  return false;
}

/** Run the playable game: title, survey, win and loss, restart. */
function runGame() {
  const input = createInput(canvas);
  const audio = createSurveyAudio();
  let state = createMission(seed);
  let accumulator = 0;
  let last = performance.now();
  announce('Farlight Cartographer. Click or press Enter to launch the survey.');

  function launch() {
    state.screen = SCREEN_PLAY;
    announce('Survey launched. Chart all 10 systems before the days run out.');
  }

  function restart() {
    const best = state.best;
    state = createMission(seed);
    state.best = best;
    state.screen = SCREEN_PLAY;
    announce('New survey launched from Farlight Anchorage.');
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (click) {
      if (state.screen === SCREEN_TITLE) launch();
      else if (state.screen === SCREEN_WIN || state.screen === SCREEN_LOSE) restart();
      else if (state.survey.surface) state.survey.surface = null;
      else if (targetAtPoint(state, screenToWorld(state.camera, click.x, click.y))) audio.click();
    }
    if (actions & ACTION_CONFIRM && state.screen === SCREEN_TITLE) launch();
    if (actions & ACTION_RESTART && state.screen !== SCREEN_TITLE) restart();
    if (actions & ACTION_MUTE) {
      state.muted = audio.toggleMute();
      announce(state.muted ? 'Sound muted.' : 'Sound on.');
    }
    if (actions & ACTION_CLOSE_SURFACE) state.survey.surface = null;
    if (state.screen !== SCREEN_PLAY) return;
    if (actions & ACTION_SCAN) {
      if (startScan(state.ship, state.survey)) {
        audio.scanPing();
        announce('Scanning.');
      } else {
        audio.warningBuzz();
      }
    }
    if (actions & ACTION_PROBE) {
      const result = startProbe(state.map, state.ship, state.survey);
      if (result.system && state.survey.probe) {
        audio.click();
        announce('Probe away to ' + result.system.name + '.');
      } else {
        audio.warningBuzz();
        announce(result.reason + '.');
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    const thrust = input.thrustVector();
    const stepInput = { thrustX: thrust.thrustX, thrustY: thrust.thrustY, brake: input.braking() };
    while (accumulator >= STEP) {
      const events = stepMission(state, stepInput);
      accumulator -= STEP;
      if (events.revealed.length > 0) {
        audio.revealChime();
        announce('Scan revealed: ' + events.revealed.map((s) => s.name + ', ' + s.find).join('; ') + '.');
      }
      if (events.landed) {
        audio.discoveryChime(events.landed.points >= 40);
        announce('Logged: ' + events.landed.find + ' at ' + events.landed.system + ', plus ' + events.landed.points + ' chart points.');
      }
      if (events.dockedNow) {
        audio.dockHum();
        announce('Docked at ' + state.ship.docked.name + '. Refuelling.');
      }
      if (state.ship.fuel < 24 && !state.warnedLowFuel && state.screen === SCREEN_PLAY) {
        state.warnedLowFuel = true;
        audio.warningBuzz();
        announce('Low fuel. Route to a depot.');
      }
      if (state.ship.fuel >= 40) state.warnedLowFuel = false;
      if (events.ended === 'win') announce('Chart complete. Score ' + state.survey.score + '.');
      if (events.ended === 'lose') announce('Survey lost. ' + state.loseReason);
    }
    audio.setThrust(state.screen === SCREEN_PLAY && state.ship.thrusting);
    paintFrame(state);
  }
  requestAnimationFrame(frame);
}

// --- Screenshot staging: an autopilot that plays the real rules forward ---

/** Steering for the autopilot: desired velocity toward a goal, thrust to match. */
function autopilotInput(state, goal, cruiseSpeed) {
  const ship = state.ship;
  const dx = goal.x - ship.x;
  const dy = goal.y - ship.y;
  const distance = Math.hypot(dx, dy);
  const desiredSpeed = Math.min(cruiseSpeed || 200, Math.max(26, distance * 0.9));
  const desiredVx = distance > 1 ? (dx / distance) * desiredSpeed : 0;
  const desiredVy = distance > 1 ? (dy / distance) * desiredSpeed : 0;
  let thrustX = (desiredVx - ship.vx) / 90;
  let thrustY = (desiredVy - ship.vy) / 90;
  const length = Math.hypot(thrustX, thrustY);
  if (length > 1) {
    thrustX /= length;
    thrustY /= length;
  }
  const brake = distance < 130 && shipSpeed(ship) > 70;
  return { thrustX, thrustY, brake };
}

/** Fly the autopilot until a condition holds or the step budget runs out. */
function flyUntil(state, goal, condition, maxSteps, cruiseSpeed) {
  for (let i = 0; i < maxSteps; i += 1) {
    if (condition(state)) return true;
    stepMission(state, autopilotInput(state, goal, cruiseSpeed));
    if (state.screen !== SCREEN_PLAY) return false;
  }
  return condition(state);
}

/** Refuel at a depot: fly there, dock, and wait until the tank is nearly full. */
function autopilotRefuel(state, depot) {
  state.target = depot;
  flyUntil(state, depot, (s) => s.ship.docked !== null, 60 * 40, 190);
  for (let i = 0; i < 60 * 12 && state.ship.fuel < 96; i += 1) {
    stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
  }
}

/** Survey one system fully: refuel if needed, fly in, scan, probe, log the find. */
function autopilotSurvey(state, system, options) {
  const opts = options || {};
  state.target = system;
  const roughCost = mapDistance(state.ship, system) / 30 + 12;
  if (!opts.skipRefuel && state.ship.fuel < roughCost) {
    autopilotRefuel(state, nearestDepot(state.map, state.ship).depot);
    state.target = system;
  }
  flyUntil(state, system, (s) => mapDistance(s.ship, system) < SCAN_RANGE - 30, 60 * 60, 205);
  if (!system.scanned) {
    startScan(state.ship, state.survey);
    for (let i = 0; i < 60 * 4 && !system.scanned; i += 1) {
      stepMission(state, autopilotInput(state, system, 60));
    }
  }
  flyUntil(state, system, (s) => canProbe(s.map, s.ship, s.survey).ok, 60 * 40, 120);
  startProbe(state.map, state.ship, state.survey);
  for (let i = 0; i < 60 * 6 && !system.probed; i += 1) {
    stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
  }
  // Let the surface view close on its own clock before flying on.
  for (let i = 0; i < 60 * 7 && state.survey.surface; i += 1) {
    stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
  }
  return system.probed;
}

function systemByName(state, name) {
  return state.map.systems.find((system) => system.name === name);
}

/** Cover scene: three finds logged, mid-flight to the ruins of Hollow Choir. */
function stageCover(state) {
  autopilotSurvey(state, systemByName(state, "Kite's End"));
  autopilotSurvey(state, systemByName(state, 'Brine Hollow'));
  autopilotSurvey(state, systemByName(state, 'Vesper Reach'));
  const hollow = systemByName(state, 'Hollow Choir');
  state.target = hollow;
  flyUntil(state, hollow, (s) => mapDistance(s.ship, hollow) < 520 && !s.survey.banner, 60 * 40, 205);
  // A few more thrusting steps so the plume and trail are alive in the frame.
  for (let i = 0; i < 26; i += 1) stepMission(state, autopilotInput(state, hollow, 205));
}

/** Scan scene: the sonar ring washing over Hollow Choir as its find reveals. */
function stageScan(state) {
  autopilotSurvey(state, systemByName(state, "Kite's End"));
  autopilotSurvey(state, systemByName(state, 'Brine Hollow'));
  const hollow = systemByName(state, 'Hollow Choir');
  state.target = hollow;
  flyUntil(state, hollow, (s) => mapDistance(s.ship, hollow) < 235, 60 * 40, 190);
  startScan(state.ship, state.survey);
  for (let i = 0; i < 60 * 3; i += 1) {
    stepMission(state, autopilotInput(state, hollow, 55));
    if (state.survey.scanRing && state.survey.scanRing.radius > 205 && hollow.scanned) break;
  }
}

/** Deep scene: the outer dark, a living world just logged, fuel low, depot ahead. */
function stageDeep(state) {
  autopilotSurvey(state, systemByName(state, "Kite's End"));
  autopilotSurvey(state, systemByName(state, 'Vesper Reach'));
  autopilotSurvey(state, systemByName(state, 'Hollow Choir'));
  autopilotSurvey(state, systemByName(state, 'Glass Shoal'));
  autopilotSurvey(state, systemByName(state, 'Choir of Static'));
  const ember = systemByName(state, 'Ember Veil Prime');
  state.target = ember;
  flyUntil(state, ember, (s) => mapDistance(s.ship, ember) < SCAN_RANGE - 40, 60 * 50, 205);
  startScan(state.ship, state.survey);
  for (let i = 0; i < 60 * 3 && !ember.scanned; i += 1) stepMission(state, autopilotInput(state, ember, 60));
  const garden = systemByName(state, 'Ninth Garden');
  // A long survey swing north burns the tank down before the garden probe, so
  // the frame carries real route tension: log the living world, then run home.
  flyUntil(state, { x: 2060, y: 300 }, (s) => mapDistance(s.ship, { x: 2060, y: 300 }) < 90, 60 * 40, 215);
  state.target = garden;
  flyUntil(state, garden, (s) => mapDistance(s.ship, garden) < SCAN_RANGE - 40, 60 * 50, 205);
  if (!garden.scanned) {
    startScan(state.ship, state.survey);
    for (let i = 0; i < 60 * 3 && !garden.scanned; i += 1) stepMission(state, autopilotInput(state, garden, 60));
  }
  // Station-keeping burns near the garden: thrust in a slow circle against the
  // brake, the way a careful pilot holds position in solar wind, until the
  // tank reads low. Real thrust, real fuel, real drift.
  let burnAngle = 0;
  for (let i = 0; i < 60 * 40 && state.ship.fuel > 19; i += 1) {
    burnAngle += STEP * 2.4;
    stepMission(state, { thrustX: Math.cos(burnAngle), thrustY: Math.sin(burnAngle), brake: i % 90 > 55 });
    if (mapDistance(state.ship, garden) > 240) {
      stepMission(state, autopilotInput(state, garden, 120));
    }
  }
  flyUntil(state, garden, (s) => canProbe(s.map, s.ship, s.survey).ok, 60 * 30, 110);
  startProbe(state.map, state.ship, state.survey);
  for (let i = 0; i < 60 * 6 && !garden.probed; i += 1) {
    stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
  }
  // Hold on the surface a breath, then burn for the depot: thrust closes the
  // surface view, the living world banner still flies, and the route home on
  // a low tank is the decision the frame is about.
  for (let i = 0; i < 35; i += 1) stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
  const rest = state.map.depots[1];
  state.target = rest;
  for (let i = 0; i < 140; i += 1) stepMission(state, autopilotInput(state, rest, 200));
}

/** Surface scene: a probe touching down on Ember Veil Prime, relic stamped in. */
function stageSurface(state) {
  autopilotSurvey(state, systemByName(state, "Kite's End"));
  autopilotSurvey(state, systemByName(state, 'Brine Hollow'));
  autopilotSurvey(state, systemByName(state, 'Hollow Choir'));
  const ember = systemByName(state, 'Ember Veil Prime');
  state.target = ember;
  const roughCost = mapDistance(state.ship, ember) / 30 + 12;
  if (state.ship.fuel < roughCost) autopilotRefuel(state, state.map.depots[1]);
  state.target = ember;
  flyUntil(state, ember, (s) => mapDistance(s.ship, ember) < SCAN_RANGE - 30, 60 * 60, 205);
  startScan(state.ship, state.survey);
  for (let i = 0; i < 60 * 4 && !ember.scanned; i += 1) stepMission(state, autopilotInput(state, ember, 60));
  flyUntil(state, ember, (s) => canProbe(s.map, s.ship, s.survey).ok, 60 * 40, 120);
  startProbe(state.map, state.ship, state.survey);
  for (let i = 0; i < 60 * 6 && !ember.probed; i += 1) {
    stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
  }
  // Hold the frame while the probe settles and the stamp is fresh.
  for (let i = 0; i < 70; i += 1) stepMission(state, { thrustX: 0, thrustY: 0, brake: true });
}

/** Stage the named screenshot scene, paint it twice, then signal readiness. */
function runShot(name) {
  const state = createMission(seed);
  state.screen = SCREEN_PLAY;
  if (name === 'scan') stageScan(state);
  else if (name === 'deep') stageDeep(state);
  else if (name === 'surface') stageSurface(state);
  else stageCover(state);
  snapCamera(state.camera, state.ship);
  state.time += 0.4;
  let painted = 0;
  function paint() {
    paintFrame(state);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

if (shotName) runShot(shotName);
else runGame();
