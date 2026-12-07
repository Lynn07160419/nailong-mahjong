import { reducedMotion } from './motion.js';

// Snow has its own small 2D surface. A falling flake must not redraw the 3D tree.
export function createSnowfall(stage) {
  const canvas = document.createElement('canvas');
  canvas.className = 'snow-canvas'; canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d', { alpha: true });
  if (!context) return { setEnabled() {}, setAppearance() {}, destroy() {} };
  stage.append(canvas);
  let width = 0, height = 0, ratio = 1, enabled = false, opacity = 0, visible = true;
  let alive = true, frameId = 0, previous = 0, phase = 0, frames = 0, lastStats = 0;
  let appearance = 'dark', flakes = [], seed = 202612;
  const costs = [], intervals = [];
  const random = () => { seed = seed * 16807 % 2147483647; return (seed - 1) / 2147483646; };
  function sprite(light) {
    const image = document.createElement('canvas'); image.width = image.height = 32;
    const ctx = image.getContext('2d'), gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(.45, light ? '#f4fafb' : '#eef8ff');
    gradient.addColorStop(.7, light ? '#7897a599' : '#e5f5ffb3'); gradient.addColorStop(1, '#c7e3f000');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 32, 32); return image;
  }
  const sprites = { dark: sprite(false), light: sprite(true) };
  const percentile = (values, q) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return Number(sorted[Math.floor((sorted.length - 1) * q)].toFixed(2));
  };
  function report(mode) {
    canvas.dataset.renderStats = JSON.stringify({ mode, frames, particles: flakes.length, pixelRatio: ratio,
      intervalP50Ms: percentile(intervals, .5), intervalP95Ms: percentile(intervals, .95),
      cpuP50Ms: percentile(costs, .5), cpuP95Ms: percentile(costs, .95) });
  }
  function stop(mode) { cancelAnimationFrame(frameId); frameId = 0; previous = 0; report(mode); }
  const canDraw = () => alive && visible && !document.hidden && width > 0 && height > 0;
  function request() { if (canDraw() && !frameId) frameId = requestAnimationFrame(frame); }
  function frame(now) {
    frameId = 0;
    if (!canDraw()) { previous = 0; return; }
    const elapsed = previous ? now - previous : 1000 / 60;
    // Follow the display clock; fixed frame skipping judders on 75/90/144Hz screens.
    const started = performance.now(), seconds = Math.min(elapsed / 1000, .05), target = enabled ? 1 : 0;
    if (previous) { intervals.push(elapsed); if (intervals.length > 600) intervals.shift(); }
    previous = now;
    opacity = reducedMotion.matches || Math.abs(target - opacity) < .005 ? target : target + (opacity - target) * Math.exp(-seconds / .045);
    context.clearRect(0, 0, width, height);
    if (opacity > 0) {
      if (!reducedMotion.matches) phase += seconds;
      for (const flake of flakes) {
        if (!reducedMotion.matches) {
          flake.y += flake.speed * seconds / height;
          flake.x += Math.sin(phase * .6 + flake.phase) * flake.drift * seconds / width;
          if (flake.y > 1.03) { flake.y = -.03; flake.x = random(); }
          if (flake.x < -.03) flake.x = 1.03;
          if (flake.x > 1.03) flake.x = -.03;
        }
        const edge = Math.min(1, Math.max(0, flake.y * 20), Math.max(0, (1 - flake.y) * 14));
        context.globalAlpha = opacity * flake.alpha * edge;
        context.drawImage(sprites[appearance], flake.x * width - flake.radius, flake.y * height - flake.radius, flake.radius * 2, flake.radius * 2);
      }
    }
    context.globalAlpha = 1; frames++;
    costs.push(performance.now() - started); if (costs.length > 600) costs.shift();
    const moving = !reducedMotion.matches && (enabled || opacity > 0);
    if (now - lastStats >= 500 || !moving) { report(moving ? 'active' : enabled ? 'static' : 'idle'); lastStats = now; }
    if (moving) request(); else previous = 0;
  }
  function resize() {
    width = stage.clientWidth; height = stage.clientHeight;
    if (!width || !height) { stop('offscreen'); return; }
    ratio = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.max(44, Math.min(100, Math.round(width * height / 5500)));
    while (flakes.length < count) {
      const depth = random();
      flakes.push({ x: random(), y: random(), radius: .9 + depth * 2.1, speed: 15 + depth * 26,
        drift: 3 + depth * 8, alpha: .4 + depth * .5, phase: random() * Math.PI * 2 });
    }
    flakes.length = count; request();
  }
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(stage);
  const visibilityObserver = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    if (visible) request(); else stop('offscreen');
  }); visibilityObserver.observe(stage);
  const visibilityChange = () => { if (document.hidden) stop('hidden'); else request(); };
  const motionChange = () => { opacity = enabled ? 1 : 0; request(); };
  document.addEventListener('visibilitychange', visibilityChange);
  reducedMotion.addEventListener('change', motionChange);
  resize();
  return {
    setEnabled(value) { const next = Boolean(value); if (next !== enabled) { enabled = next; request(); } },
    setAppearance(value) { appearance = value === 'light' ? 'light' : 'dark'; request(); },
    destroy() {
      alive = false; stop('destroyed'); resizeObserver.disconnect(); visibilityObserver.disconnect();
      document.removeEventListener('visibilitychange', visibilityChange); reducedMotion.removeEventListener('change', motionChange); canvas.remove();
    },
  };
}
