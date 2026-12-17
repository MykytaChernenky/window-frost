/*! window-frost · MIT · https://github.com/NikitaChernenky/window-frost */

const TAU = Math.PI * 2;
const CELL = 3;             // size of one square of the "is there ice here?" grid, in CSS pixels
const BRANCH = Math.PI / 3; // ice crystals branch at 60 degrees

/**
 * Grows frost over an element. Wipe it with a mouse or a finger and it creeps back.
 *
 * @param {HTMLElement} target
 * @param {Object}  [options]
 * @param {number}  [options.speed]     1 is a cold night, 3 is a very cold one
 * @param {number}  [options.coverage]  how much of the glass ends up iced, 0 to 1
 * @param {string}  [options.color]     "r, g, b"
 * @param {number}  [options.wipe]      size of the wiped trail in pixels, 0 turns wiping off
 * @param {number}  [options.regrow]    milliseconds before ice returns to a wiped spot, Infinity for never
 * @param {number}  [options.seed]      same seed, same frost
 */
export function frost(target, options = {}) {
  const o = { speed: 1, coverage: 0.8, color: "226, 241, 255", wipe: 44, regrow: 3500, seed: Date.now(), ...options };
  const random = mulberry32(o.seed);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  if (getComputedStyle(target).position === "static") target.style.position = "relative";
  target.append(canvas);
  const ctx = canvas.getContext("2d");

  let W = 0, H = 0, cols = 0, rows = 0;
  let ice, iced = 0;      // which crystal owns each cell, and how many cells are taken
  let tips = [];          // the growing ends
  let thaw = [];          // wiped spots waiting to freeze again
  let nextId = 1, frame = 0, last = 0, debt = 0, pointer = null, running = true;

  const cellAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : ((y / CELL) | 0) * cols + ((x / CELL) | 0));

  function resize() {
    const box = target.getBoundingClientRect();
    if (Math.abs(box.width - W) < 1 && Math.abs(box.height - H) < 1) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = box.width; H = box.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round";
    cols = Math.ceil(W / CELL) + 1; rows = Math.ceil(H / CELL) + 1;
    clear();
    if (still) finish();
  }

  function clear() {
    ice = new Uint32Array(cols * rows);
    iced = 0; tips = []; thaw = [];
    ctx.clearRect(0, 0, W, H);
  }

  function addTip(x, y, angle, length, generation, parent) {
    if (tips.length > 900) return;
    tips.push({
      x, y, angle, length, left: length, generation, parent, id: nextId++,
      bend: (random() - 0.5) * (generation ? 0.012 : 0.028),
      gap: 5 + random() * 5, since: 0, side: random() < 0.5 ? 1 : -1,
    });
  }

  /** Frost starts where the glass is coldest: along the edges, and most of all in the corners. */
  function seedEdge() {
    const t = random() ** 1.7 * 0.5, u = random() < 0.5 ? t : 1 - t;
    const edge = random() * (W + H) < W ? (random() < 0.4 ? 0 : 2) : (random() < 0.5 ? 1 : 3);
    const [x, y, inward] = [[u * W, 1, Math.PI / 2], [W - 1, u * H, Math.PI], [u * W, H - 1, -Math.PI / 2], [1, u * H, 0]][edge];
    addTip(x, y, inward + (random() - 0.5) * 1.5, Math.min(W, H) * (0.16 + random() * 0.5), 0, 0);
  }

  /** Once the edges are white, crystals start from specks on the open glass. */
  function seedOpenGlass() {
    for (let i = 0; i < 12; i++) {
      const x = random() * W, y = random() * H;
      if (ice[cellAt(x, y)] === 0 && !thaw.some((s) => near(s, x, y, o.wipe * 1.2))) return star(x, y, 22 + random() * 70);
    }
  }

  function star(x, y, size) {
    const turn = random() * BRANCH, arms = random() < 0.5 ? 6 : 3;
    const id = nextId;
    for (let k = 0; k < arms; k++) addTip(x, y, turn + (k * TAU) / arms, size * (0.7 + random() * 0.5), 1, id);
  }

  /** Moves one tip a step forward. Returns false when it has nowhere left to go. */
  function grow(tip) {
    const step = 2.1;
    const age = tip.length - tip.left;
    tip.angle += tip.bend + (random() - 0.5) * 0.07;
    const x = tip.x + Math.cos(tip.angle) * step, y = tip.y + Math.sin(tip.angle) * step;
    const cell = cellAt(x, y);
    if (cell < 0) return false;
    const owner = ice[cell];
    if (owner !== 0 && owner !== tip.id && !(owner === tip.parent && age < 9) && age > 6) return false;
    if (owner === 0) { ice[cell] = tip.id; iced++; }

    const taper = 0.35 + 0.65 * (tip.left / tip.length);
    const weight = [1.7, 1.05, 0.7, 0.5][tip.generation];
    ctx.strokeStyle = `rgba(${o.color}, ${[0.8, 0.6, 0.46, 0.36][tip.generation]})`;
    ctx.lineWidth = weight * taper;
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(x, y); ctx.stroke();
    if (random() < 0.16) haze(x, y, 9 + random() * 16, 0.05);
    if (random() < 0.012) { ctx.fillStyle = "rgba(255, 255, 255, 0.95)"; ctx.fillRect(x - 0.6, y - 0.6, 1.3, 1.3); } // a glint

    tip.x = x; tip.y = y; tip.left -= step; tip.since += step;
    if (tip.generation < 3 && tip.since > tip.gap && tip.left > 5) {
      tip.since = 0;
      const reach = Math.min(tip.left * 0.55, [92, 26, 9][tip.generation]) * (0.55 + random() * 0.6);
      for (const side of tip.generation === 0 ? [1, -1] : [tip.side = -tip.side]) {
        addTip(x, y, tip.angle + side * (BRANCH * 0.92 + (random() - 0.5) * 0.16), reach, tip.generation + 1, tip.id);
      }
    }
    return tip.left > 0;
  }

  function haze(x, y, r, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${o.color}, ${alpha})`); g.addColorStop(1, `rgba(${o.color}, 0)`);
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function advance(steps, now) {
    const share = iced / (cols * rows);
    if (tips.length < 160 && share < o.coverage * 0.5) { // branches fill the space between cells, so half the grid looks full
      if (share < 0.07 || random() < 0.35) seedEdge(); else seedOpenGlass();
    }
    while (thaw.length && thaw[0].at <= now && tips.length < 500) {
      const s = thaw.shift();
      if (ice[cellAt(s.x, s.y)] === 0) star(s.x, s.y, o.wipe * (0.5 + random() * 0.5));
    }
    for (let i = 0; i < steps && tips.length; i++) {
      for (let k = tips.length - 1; k >= 0; k--) if (!grow(tips[k])) { tips[k] = tips[tips.length - 1]; tips.pop(); }
    }
  }

  function tick(now) {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    debt = Math.min(debt + ((now - last) / 1000) * 42 * o.speed, 6);
    last = now;
    const steps = Math.floor(debt);
    if (steps > 0) { debt -= steps; advance(steps, now); }
  }

  /** Grows everything at once, for people who ask for less motion. */
  function finish() {
    for (let i = 0; i < 2500; i++) advance(1, Infinity);
    tips = [];
  }

  const near = (s, x, y, r) => (s.x - x) ** 2 + (s.y - y) ** 2 < r * r;

  /** Clears a round patch, the way a warm fingertip does. */
  function wipeAt(x, y, r = o.wipe) {
    if (!(r > 0)) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.72, "rgba(0,0,0,0.95)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = "source-over";
    const R = Math.ceil(r / CELL), cx = (x / CELL) | 0, cy = (y / CELL) | 0;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const a = cx + i, b = cy + j;
      if (a < 0 || b < 0 || a >= cols || b >= rows || i * i + j * j > R * R) continue;
      if (ice[b * cols + a] !== 0) { ice[b * cols + a] = 0; iced--; }
    }
    tips = tips.filter((t) => !near(t, x, y, r));
    if (Number.isFinite(o.regrow) && !thaw.some((s) => near(s, x, y, r * 0.55))) {
      thaw.push({ x: x + (random() - 0.5) * r, y: y + (random() - 0.5) * r, at: performance.now() + o.regrow * (0.8 + random() * 0.6) });
    }
  }

  function onMove(event) {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    if (event.pointerType !== "mouse" && event.type === "pointerdown") pointer = null;
    const from = pointer ?? { x, y };
    const n = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / Math.max(4, o.wipe * 0.3)));
    for (let i = 1; i <= n; i++) wipeAt(from.x + ((x - from.x) * i) / n, from.y + ((y - from.y) * i) / n);
    pointer = { x, y };
  }
  const onLeave = () => { pointer = null; };

  const start = () => { if (!still) { running = true; last = performance.now(); cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); } };
  const stop = () => { running = false; cancelAnimationFrame(frame); };

  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerdown", onMove);
  target.addEventListener("pointerleave", onLeave);
  const sizes = new ResizeObserver(resize);
  sizes.observe(target);
  const sight = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop())); // rest while off screen
  sight.observe(target);
  resize();

  return {
    canvas,
    options: o, // change these at any time
    wipeAt,
    clear() { clear(); if (still) finish(); },
    destroy() {
      stop(); sizes.disconnect(); sight.disconnect();
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerdown", onMove);
      target.removeEventListener("pointerleave", onLeave);
      canvas.remove();
    },
  };
}

function mulberry32(a) {
  a = Math.floor(a) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
