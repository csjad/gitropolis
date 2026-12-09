// Headless Edge screenshots over CDP — no dependencies, Node 22+.
//
//   node tools/shot.mjs --url http://127.0.0.1:8790 --out docs/x.png \
//                       [--width 1440] [--height 900] [--scale 2] \
//                       [--mobile] [--eval "js"] [--wait 1200]
//
// WebGL notes: headless Chromium needs a software GL backend. `--disable-gpu`
// alone gives a blank canvas here, so we ask for SwiftShader explicitly.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const EDGE = process.env.EDGE_PATH ||
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const argv = process.argv.slice(2);
const opt = { width: 1440, height: 900, scale: 2, mobile: false, wait: 1200, eval: "" };
for (let i = 0; i < argv.length; i++) {
  const k = argv[i];
  if (k === "--url") opt.url = argv[++i];
  else if (k === "--out") opt.out = argv[++i];
  else if (k === "--width") opt.width = +argv[++i];
  else if (k === "--height") opt.height = +argv[++i];
  else if (k === "--scale") opt.scale = +argv[++i];
  else if (k === "--wait") opt.wait = +argv[++i];
  else if (k === "--eval") opt.eval = argv[++i];
  else if (k === "--mobile") opt.mobile = true;
}
if (!opt.url || !opt.out) {
  console.error("usage: node tools/shot.mjs --url <url> --out <file.png> [--width --height --scale --mobile --eval]");
  process.exit(1);
}
mkdirSync(dirname(opt.out), { recursive: true });

const port = 9400 + Math.floor(Math.random() * 400);
const profile = join(tmpdir(), "gitropolis-shot-" + Date.now());
const proc = spawn(EDGE, [
  "--headless=new",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--hide-scrollbars", "--no-first-run",
  "--no-default-browser-check", "--remote-debugging-port=" + port,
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
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errors.push(msg.params.args?.map((a) => a.value || a.description).join(" "));
    }
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: opt.width, height: opt.height, deviceScaleFactor: opt.scale, mobile: opt.mobile,
  });
  await send("Page.navigate", { url: opt.url });
  await sleep(opt.wait + 1800);
  if (opt.eval) {
    await send("Runtime.evaluate", { expression: opt.eval, awaitPromise: true });
    await sleep(opt.wait);
  }
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(opt.out, Buffer.from(shot.data, "base64"));
  console.log("saved", opt.out);
  if (errors.length) console.log("page errors:", errors.slice(0, 4));
} catch (e) {
  console.error("ERROR", e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch { /* ignore */ }
  try { proc.kill(); } catch { /* ignore */ }
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}
