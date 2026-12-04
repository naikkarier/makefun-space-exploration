// Farlight Cartographer: keyboard and mouse. WASD and arrows thrust, Space
// scans, F lands a probe, Shift brakes, R restarts, M mutes. Clicking a system
// targets it; the on-screen SCAN, PROBE and BRAKE buttons mirror the keys so
// the game plays with mouse alone too.

export const ACTION_SCAN = 1;
export const ACTION_PROBE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;
export const ACTION_CONFIRM = 16;
export const ACTION_CLOSE_SURFACE = 32;

// Button rectangles in screen space, shared with the HUD so what is drawn is
// exactly what can be clicked. Filled in by layoutButtons each frame size.
export const BUTTONS = {
  scan: { x: 0, y: 0, w: 150, h: 52, label: 'SCAN' },
  probe: { x: 0, y: 0, w: 170, h: 52, label: 'LAND PROBE' },
  brake: { x: 0, y: 0, w: 130, h: 52, label: 'BRAKE' },
};

/** Place the three action buttons along the bottom edge for a given view size. */
export function layoutButtons(viewWidth, viewHeight) {
  const y = viewHeight - 70;
  BUTTONS.scan.x = 18;
  BUTTONS.scan.y = y;
  BUTTONS.probe.x = 180;
  BUTTONS.probe.y = y;
  BUTTONS.brake.x = 362;
  BUTTONS.brake.y = y;
  return BUTTONS;
}

/** True when a screen point sits inside a button rectangle. */
export function pointInButton(button, x, y) {
  return x >= button.x && x <= button.x + button.w && y >= button.y && y <= button.y + button.h;
}

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let clickPoint = null;
  let brakeHeldByButton = false;

  function onKeyDown(event) {
    const key = event.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
    if (event.repeat) return;
    keys.add(key);
    if (key === ' ') actions |= ACTION_SCAN;
    if (key === 'f') actions |= ACTION_PROBE;
    if (key === 'r') actions |= ACTION_RESTART;
    if (key === 'm') actions |= ACTION_MUTE;
    if (key === 'enter') actions |= ACTION_CONFIRM;
    if (key === 'escape') actions |= ACTION_CLOSE_SURFACE;
  }

  function onKeyUp(event) {
    keys.delete(event.key.toLowerCase());
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function onPointerDown(event) {
    const point = canvasPoint(event);
    if (pointInButton(BUTTONS.scan, point.x, point.y)) {
      actions |= ACTION_SCAN;
      return;
    }
    if (pointInButton(BUTTONS.probe, point.x, point.y)) {
      actions |= ACTION_PROBE;
      return;
    }
    if (pointInButton(BUTTONS.brake, point.x, point.y)) {
      brakeHeldByButton = true;
      return;
    }
    clickPoint = point;
    actions |= ACTION_CONFIRM;
  }

  function onPointerUp() {
    brakeHeldByButton = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);

  return {
    /** Thrust vector from held keys, each axis in -1..1. */
    thrustVector() {
      let x = 0;
      let y = 0;
      if (keys.has('a') || keys.has('arrowleft')) x -= 1;
      if (keys.has('d') || keys.has('arrowright')) x += 1;
      if (keys.has('w') || keys.has('arrowup')) y -= 1;
      if (keys.has('s') || keys.has('arrowdown')) y += 1;
      return { thrustX: x, thrustY: y };
    },
    /** True while Shift or the BRAKE button is held. */
    braking() {
      return keys.has('shift') || brakeHeldByButton;
    },
    /** One-shot actions since the last call; reading clears them. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The last map click in screen space, or null; reading clears it. */
    takeClick() {
      const taken = clickPoint;
      clickPoint = null;
      return taken;
    },
  };
}
