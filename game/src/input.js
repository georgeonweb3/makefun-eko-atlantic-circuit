// Keyboard, mouse and touch input. Keys drive (arrows/WASD),
// Space is the handbrake, Shift or X fires nitro. The mouse steers
// toward its screen x when no steer key is held, and clicks hit
// the menu buttons the render layer lays out. Touch: one finger
// down is throttle, dragging it steers, holding it low on the
// screen brakes, and a second finger fires nitro.

export function createInput(canvas) {
  const keys = new Set();
  const pointers = new Map(); // pointerId -> { x, y, type }
  const input = {
    pressed: new Set(),
    mouseX: null,
    clicks: [],
    touchSeen: false,
  };

  window.addEventListener('keydown', (ev) => {
    const k = ev.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) ev.preventDefault();
    if (!keys.has(k)) input.pressed.add(k);
    keys.add(k);
  });
  window.addEventListener('keyup', (ev) => keys.delete(ev.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  const toCanvas = (ev) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
      y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  canvas.addEventListener('pointermove', (ev) => {
    const p = toCanvas(ev);
    if (ev.pointerType === 'mouse') input.mouseX = p.x;
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { ...p, type: ev.pointerType });
  });
  canvas.addEventListener('pointerdown', (ev) => {
    const p = toCanvas(ev);
    pointers.set(ev.pointerId, { ...p, type: ev.pointerType });
    if (ev.pointerType === 'touch') {
      input.touchSeen = true;
      ev.preventDefault();
    }
    if (ev.pointerType === 'mouse') input.mouseX = p.x;
    input.clicks.push(p);
  });
  const releasePointer = (ev) => pointers.delete(ev.pointerId);
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('mouseleave', () => { input.mouseX = null; });

  // The driving controls for one sim step. Touch wins while a
  // finger is down; otherwise keys, then mouse steering toward
  // the pointer's side of the screen centre.
  input.poll = () => {
    const touches = [...pointers.values()].filter((p) => p.type === 'touch');
    if (touches.length) {
      const main = touches[0];
      let steer = Math.max(-1, Math.min(1, (main.x - canvas.width / 2) / 200));
      if (Math.abs(steer) < 0.1) steer = 0;
      const braking = main.y > canvas.height * 0.8;
      return {
        throttle: braking ? 0 : 1,
        brake: braking ? 1 : 0,
        steer,
        handbrake: touches.length >= 3,
        nitro: touches.length >= 2,
      };
    }
    let steer = 0;
    if (keys.has('arrowleft') || keys.has('a')) steer -= 1;
    if (keys.has('arrowright') || keys.has('d')) steer += 1;
    if (steer === 0 && input.mouseX !== null) {
      steer = Math.max(-1, Math.min(1, (input.mouseX - canvas.width / 2) / 220));
      if (Math.abs(steer) < 0.12) steer = 0;
    }
    return {
      throttle: keys.has('arrowup') || keys.has('w') ? 1 : 0,
      brake: keys.has('arrowdown') || keys.has('s') ? 1 : 0,
      steer,
      handbrake: keys.has(' ') || keys.has('control'),
      nitro: keys.has('shift') || keys.has('x') || keys.has('n'),
    };
  };

  input.takePressed = (key) => {
    const hit = input.pressed.has(key);
    if (hit) input.pressed.delete(key);
    return hit;
  };
  input.takeClicks = () => {
    const out = input.clicks.slice();
    input.clicks.length = 0;
    return out;
  };
  input.clearPressed = () => input.pressed.clear();

  return input;
}
