// Farlight Cartographer: the survey ship SSV Farlight. This file owns thrust,
// drift, braking, fuel burn, refuelling and the fading engine trail. The ship
// keeps its velocity until thrust or the brake changes it, so every route is a
// small physics problem: burn, drift, brake, and mind the tank.

import { FUEL_MAX, MAP_HEIGHT, MAP_WIDTH, inDriftLane, inNebulaDrag, mapDistance } from './world.js';

export const THRUST_POWER = 150;
export const BRAKE_POWER = 190;
export const MAX_SPEED = 230;
export const FUEL_BURN_PER_SECOND = 2.4;
export const BRAKE_BURN_PER_SECOND = 1.1;
export const REFUEL_PER_SECOND = 16;
export const DOCK_RANGE = 120;
export const DOCK_SPEED = 55;

/** A fresh ship, parked at the home anchorage with a full tank. */
export function createShip(home) {
  return {
    x: home.x + 70,
    y: home.y,
    vx: 0,
    vy: 0,
    angle: 0,
    fuel: FUEL_MAX,
    thrusting: false,
    braking: false,
    thrustX: 0,
    thrustY: 0,
    plume: 0,
    trail: [],
    docked: null,
    stranded: false,
  };
}

/** Current speed in map units per second. */
export function shipSpeed(ship) {
  return Math.hypot(ship.vx, ship.vy);
}

/**
 * Advance the ship one step. input carries thrustX and thrustY in the range
 * -1..1 and a brake flag. Inside the nebula band thrust is damped to a third
 * unless the ship rides the drift lane, where a gentle tailwind helps instead.
 * Returns true while the ship is docked and refuelling.
 */
export function stepShip(ship, input, dt) {
  const drag = inNebulaDrag(ship.x, ship.y);
  const lane = inDriftLane(ship.x, ship.y);
  const wantX = input.thrustX || 0;
  const wantY = input.thrustY || 0;
  const wantLength = Math.hypot(wantX, wantY);
  ship.thrusting = wantLength > 0.05 && ship.fuel > 0;
  ship.braking = Boolean(input.brake) && ship.fuel > 0 && shipSpeed(ship) > 4;
  ship.thrustX = 0;
  ship.thrustY = 0;

  if (ship.thrusting) {
    const power = THRUST_POWER * (drag ? 0.34 : lane ? 1.25 : 1);
    ship.thrustX = (wantX / wantLength) * Math.min(1, wantLength);
    ship.thrustY = (wantY / wantLength) * Math.min(1, wantLength);
    ship.vx += ship.thrustX * power * dt;
    ship.vy += ship.thrustY * power * dt;
    ship.fuel = Math.max(0, ship.fuel - FUEL_BURN_PER_SECOND * dt);
    ship.plume = Math.min(1, ship.plume + dt * 6);
  } else {
    ship.plume = Math.max(0, ship.plume - dt * 5);
  }

  if (ship.braking) {
    const speed = shipSpeed(ship);
    const cut = Math.min(speed, BRAKE_POWER * dt);
    ship.vx -= (ship.vx / speed) * cut;
    ship.vy -= (ship.vy / speed) * cut;
    ship.fuel = Math.max(0, ship.fuel - BRAKE_BURN_PER_SECOND * dt);
  }

  // A whisper of drag keeps drift readable without killing inertia; the
  // nebula drags harder, which is the cost of crossing it the blunt way.
  const dragFactor = drag ? 0.55 : 0.08;
  const keep = Math.max(0, 1 - dragFactor * dt);
  ship.vx *= keep;
  ship.vy *= keep;

  const speed = shipSpeed(ship);
  if (speed > MAX_SPEED) {
    ship.vx = (ship.vx / speed) * MAX_SPEED;
    ship.vy = (ship.vy / speed) * MAX_SPEED;
  }

  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  ship.x = Math.max(30, Math.min(MAP_WIDTH - 30, ship.x));
  ship.y = Math.max(30, Math.min(MAP_HEIGHT - 30, ship.y));

  if (speed > 12) ship.angle = Math.atan2(ship.vy, ship.vx);
  else if (ship.thrusting) ship.angle = Math.atan2(ship.thrustY, ship.thrustX);

  // The trail remembers recent positions so thrust and drift read at a glance.
  ship.trail.push({ x: ship.x, y: ship.y, plume: ship.plume });
  if (ship.trail.length > 90) ship.trail.shift();

  return ship.docked !== null;
}

/**
 * Docking check: close to a depot and slow enough, the ship refuels and the
 * mission clock keeps ticking, so a top-up costs days as well as distance.
 */
export function stepDocking(ship, map, dt) {
  ship.docked = null;
  for (const depot of map.depots) {
    if (mapDistance(ship, depot) < DOCK_RANGE && shipSpeed(ship) < DOCK_SPEED) {
      ship.docked = depot;
      ship.fuel = Math.min(FUEL_MAX, ship.fuel + REFUEL_PER_SECOND * dt);
      return depot;
    }
  }
  return null;
}

/**
 * Stranded means the tank is dry and no depot is reachable on the drift the
 * ship still carries. The check is generous: any real velocity toward a depot
 * inside a short glide counts as reachable.
 */
export function checkStranded(ship, map) {
  if (ship.fuel > 0.5) return false;
  if (shipSpeed(ship) > 26) return false;
  for (const depot of map.depots) {
    if (mapDistance(ship, depot) < DOCK_RANGE + 40) return false;
  }
  return true;
}

/** Fuel as a whole number for the HUD, never below zero. */
export function fuelFigure(ship) {
  return Math.max(0, Math.round(ship.fuel));
}

/** True when the tank is low enough that the route home becomes the decision. */
export function fuelIsLow(ship) {
  return ship.fuel < 24;
}
