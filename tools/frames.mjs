// Capture a sequence of frames from a running viewer, for a GIF.
//
//   node tools/frames.mjs --url http://127.0.0.1:8791/ --out _shot/frames \
//        --frames 44 --width 1100 --height 620 [--mode grow|orbit]
//
// Reuses one headless Edge session over CDP, so 44 frames cost one browser
// start instead of 44.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const EDGE = process.env.EDGE_PATH ||
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const argv = process.argv.slice(2);
const opt = { width: 1100, height: 620, frames: 44, mode: "grow", wait: 4200 };
for (let i = 0; i < argv.length; i++) {
  const k = argv[i];
  if (k === "--url") opt.url = argv[++i];
  else if (k === "--out") opt.out = argv[++i];
  else if (k === "--frames") opt.frames = +argv[++i];
  else if (k === "--width") opt.width = +argv[++i];
  else if (k === "--height") opt.height = +argv[++i];
  else if (k === "--mode") opt.mode = argv[++i];
  else if (k === "--wait") opt.wait = +argv[++i];
}
if (!opt.url || !opt.out) {
  console.error("usage: node tools/frames.mjs --url <url> --out <dir> [--frames --width --height --mode]");
  process.exit(1);
}
mkdirSync(opt.out, { recursive: true });

const port = 9500 + Math.floor(Math.random() * 300);
const profile = join(tmpdir(), "gitropolis-frames-" + Date.now());
const proc = spawn(EDGE, [
  "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
  "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-port=" + port,
  "--user-data-dir=" + profile, `--window-size=${opt.width},${opt.height}`, "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error("CDP not ready");
}

let ws, seq = 0;
const pending = new Map();
const errors = [];

function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

try {
  ws = new WebSocket(await wsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params.exceptionDetails?.exception?.description || "exception");
    }
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: opt.width, height: opt.height, deviceScaleFactor: 1, mobile: false,
  });
  await send("Page.navigate", { url: opt.url });
  await sleep(opt.wait);

  for (let i = 0; i < opt.frames; i++) {
    const p = i / (opt.frames - 1);
    let expr;
    if (opt.mode === "orbit") {
      const angle = p * Math.PI * 2;
      expr = `(()=>{const g=window.__gitropolis;const c=g.controls.target;const h=g.state.home;
        const dx=h.x-c.x, dz=h.z-c.z, r=Math.hypot(dx,dz);
        g.camera.position.set(c.x+Math.cos(${angle})*r, h.y, c.z+Math.sin(${angle})*r);
        g.controls.update();})()`;
    } else {
      expr = `(()=>{const g=window.__gitropolis;
        g.setTime(g.state.minT + (g.state.maxT - g.state.minT) * ${p});})()`;
    }
    await send("Runtime.evaluate", { expression: expr });
    await sleep(110);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const name = join(opt.out, `f${String(i).padStart(3, "0")}.png`);
    writeFileSync(name, Buffer.from(shot.data, "base64"));
    process.stdout.write(".");
  }
  console.log("\ndone", opt.frames, "frames");
  if (errors.length) console.log("page errors:", errors.slice(0, 3));
} catch (e) {
  console.error("ERROR", e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch { /* ignore */ }
  try { proc.kill(); } catch { /* ignore */ }
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}
