// Drives a real Chrome over its debugging protocol, so there is nothing to install.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const PAGE = `<!doctype html><body style="margin:0"><div id="glass" style="width:600px;height:400px"></div>`;
const profile = mkdtempSync(join(tmpdir(), "window-frost-"));
let server, chrome, socket, origin, lastId = 0;
const waiting = new Map();

const send = (method, params = {}) => new Promise((resolve, reject) => {
  waiting.set(++lastId, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)));
  socket.send(JSON.stringify({ id: lastId, method, params }));
});
async function run(code) {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

/** Opens a fresh page and hands it some helpers. Time is stepped by hand, so a slow machine can't change the result. */
async function open({ calm = false } = {}) {
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: calm ? "reduce" : "no-preference" }] });
  const loaded = new Promise((resolve) => waiting.set("Page.loadEventFired", resolve));
  await send("Page.navigate", { url: origin });
  await loaded;
  await run(`
    const real = requestAnimationFrame.bind(window);
    let queue = [], clock = 0;
    performance.now = () => clock;
    window.requestAnimationFrame = (f) => queue.push(f);
    window.cancelAnimationFrame = () => { queue = []; };
    window.seconds = (s) => { for (let i = 0; i < s * 60; i++) { clock += 1000 / 60; const q = queue; queue = []; q.forEach((f) => f(clock)); } };
    window.settle = () => new Promise((r) => real(() => real(() => setTimeout(r, 50))));
    window.ice = (c, x = 0, y = 0, w = c.width, h = c.height) => {
      const p = c.getContext("2d").getImageData(x, y, w, h).data;
      let n = 0; for (let i = 3; i < p.length; i += 4) if (p[i] > 25) n++;
      return n / (p.length / 4);
    };
    window.glass = document.getElementById("glass");
    window.frost = (await import("/window-frost.js")).frost;`);
}

before(async () => {
  server = createServer((req, res) => {
    const script = req.url === "/window-frost.js";
    res.setHeader("content-type", script ? "text/javascript" : "text/html");
    res.end(script ? readFileSync(new URL("../window-frost.js", import.meta.url)) : PAGE);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${server.address().port}/`;
  chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"]);
  const port = await new Promise((resolve, reject) => {
    let log = "";
    chrome.on("error", reject);
    chrome.stderr.on("data", (d) => { const m = /127\.0\.0\.1:(\d+)/.exec(log += d); if (m) resolve(m[1]); });
  });
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => { socket.onopen = r; });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data), key = message.id ?? message.method;
    waiting.get(key)?.(message); waiting.delete(key);
  };
  await send("Page.enable");
});

after(async () => {
  socket?.close(); server?.close();
  if (chrome) { const gone = new Promise((r) => chrome.once("exit", r)); chrome.kill(); await gone; }
  // Chrome's helpers can still be writing as it closes. A leftover temporary folder is no reason to fail.
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
});

test("frost grows from bare glass, edges first", async () => {
  await open();
  const r = await run(`
    const { canvas } = frost(glass, { seed: 3 }); await settle();
    const bare = ice(canvas); seconds(2);
    const middle = [canvas.width * 0.35, canvas.height * 0.35, canvas.width * 0.3, canvas.height * 0.3].map(Math.round);
    const early = [ice(canvas), ice(canvas, ...middle)]; seconds(20);
    return { bare, early, late: ice(canvas) };`);
  assert.equal(r.bare, 0);
  assert.ok(r.early[0] > r.early[1], "the edges should freeze before the middle");
  assert.ok(r.late > 0.3, `only ${r.late} of the glass froze`);
});

test("stops growing once the glass is covered", async () => {
  await open();
  const [a, b] = await run(`const { canvas } = frost(glass, { seed: 3 }); await settle(); seconds(60); const a = ice(canvas); seconds(30); return [a, ice(canvas)];`);
  assert.ok(Math.abs(a - b) < 0.02, `went from ${a} to ${b}`);
});

test("wiping clears a patch, and it freezes over again", async () => {
  await open();
  const r = await run(`
    const f = frost(glass, { seed: 3, regrow: 1000 }); await settle(); seconds(25);
    const patch = () => ice(f.canvas, 280, 180, 40, 40);
    const before = patch(); f.wipeAt(300, 200); const wiped = patch(); seconds(20);
    return { before, wiped, after: patch() };`);
  assert.equal(r.wiped, 0);
  assert.ok(r.after > 0, "the patch stayed clear");
});

test("the pointer wipes the glass", async () => {
  await open();
  const r = await run(`
    const f = frost(glass, { seed: 3 }); await settle(); seconds(25);
    for (const x of [100, 500]) glass.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: 200, pointerType: "mouse", bubbles: true }));
    return ice(f.canvas, 110, 190, 380, 20);`);
  assert.equal(r, 0, "a fast swipe should leave no gaps");
});

test("no waiting and no movement for people who ask for less motion", async () => {
  await open({ calm: true });
  const [a, b] = await run(`const { canvas } = frost(glass, { seed: 3 }); await settle(); const a = ice(canvas); seconds(5); return [a, ice(canvas)];`);
  assert.ok(a > 0.3);
  assert.equal(a, b);
});

test("the same seed gives the same frost", async () => {
  const draw = async (seed) => { await open(); return run(`const { canvas } = frost(glass, { seed: ${seed} }); await settle(); seconds(8); return canvas.toDataURL();`); };
  const first = await draw(5);
  assert.equal(await draw(5), first);
  assert.notEqual(await draw(6), first);
});

test("destroy leaves nothing behind", async () => {
  await open();
  assert.equal(await run(`frost(glass).destroy(); await settle(); return glass.children.length;`), 0);
});
