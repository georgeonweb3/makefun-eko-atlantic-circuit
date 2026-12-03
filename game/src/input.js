// Keyboard and mouse input. Keys drive (arrows/WASD), Space is the
// handbrake, Shift or X fires nitro, the mouse steers toward its
// screen x when no steer key is held, and clicks hit the menu
// buttons the render layer lays out.

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    pressed: new Set(),
    mouseX: null,
    clicks: [],
  };

  window.addEventListener('keydown', (ev) => {
    const k = ev.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) ev.preventDefault();
    if (!keys.has(k)) input.pressed.add(k);
    keys.add(k);
  });
  window.addEventListener('keyup', (ev) => keys.delete(ev.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('mousemove', (ev) => {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  });
  canvas.addEventListener('mousedown', (ev) => {
    const rect = canvas.getBoundingClientRect();
    input.clicks.push({
      x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
      y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
    });
  });
  canvas.addEventListener('mouseleave', () => { input.mouseX = null; });

  // The driving controls for one sim step. Mouse steering aims the
  // car at the pointer's side of the screen centre.
  input.poll = () => {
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
