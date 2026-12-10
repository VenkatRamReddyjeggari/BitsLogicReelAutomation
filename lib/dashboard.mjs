// Live dashboard: node agent.mjs dashboard  ->  http://127.0.0.1:4777
// Reads the same JSON files the agents write, so it always shows what actually ran.
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, createReadStream } from "node:fs";
import { join, resolve, extname, sep } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { openUrl } from "./os.mjs";
import { ROOT, DATA, cfg, runState, allRuns, hookBank, contentMap, lessons, posted, readJSON, today } from "./store.mjs";
import * as yt from "./youtube.mjs";
import { approveLocal } from "./approval.mjs";

const PROJECT = () => resolve(ROOT, cfg().video.project);
const MIME = { ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4" };
const running = new Map(); // cmd -> child process started from the dashboard

function state(date) {
  const runs = allRuns().map((f) => f.replace(".json", ""));
  const d = date || runs.at(-1) || today();
  const s = runState(d);
  delete s.save; delete s.mark; delete s.note;
  const ep = s.episode;
  const sheet = ep && join(PROJECT(), "out/review", ep + ".jpg");
  return {
    date: d, runs, run: s,
    sheet: sheet && existsSync(sheet) ? sheet : null,
    sheetTime: sheet && existsSync(sheet) ? statSync(sheet).mtimeMs : 0,
    hookBank: hookBank.get(), contentMap: contentMap.get(), lessons: lessons.get(), posted: posted.get(),
    replyDrafts: readJSON(join(DATA, "reply-drafts.json"), []),
    discovered: readJSON(join(DATA, "discovered-channels.json"), []),
    keys: { youtubeKey: yt.hasKey(), youtubeLogin: yt.hasOAuth() },
    config: { mode: cfg().research.mode || "browser", channel: cfg().channel, postTime: cfg().publish.postTime, channels: cfg().research.channels, requireApproval: cfg().publish.requireApproval },
    busy: [...running.keys()],
  };
}

// Only serve media from the tech-shorts out/ folder and our data/ folder.
function allowed(p) {
  const abs = resolve(p);
  return [join(PROJECT(), "out"), DATA].some((base) => abs.startsWith(resolve(base) + sep)) && MIME[extname(abs).toLowerCase()];
}

function media(req, res, p) {
  if (!p || !allowed(p) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  const size = statSync(p).size, type = MIME[extname(p).toLowerCase()];
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  if (m) {
    const start = +m[1] || 0, end = m[2] ? +m[2] : size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    return createReadStream(p, { start, end }).pipe(res);
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
  createReadStream(p).pipe(res);
}

const COMMANDS = { plan: ["plan"], run: ["run"], tick: ["tick"] };

// Per-process secret: the page gets it embedded; other sites can't read it, so they can't approve or start runs.
const TOKEN = randomBytes(24).toString("hex");
const tokenOk = (t) => typeof t === "string" && t.length === TOKEN.length && timingSafeEqual(Buffer.from(t), Buffer.from(TOKEN));

export function serve(port = 4777) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const json = (v, code = 200) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(v)); };
    // Host check blocks DNS rebinding; Origin check + token block cross-site POSTs.
    if (!hosts.has(req.headers.host)) { res.writeHead(403); return res.end(); }
    if (req.method !== "GET") {
      const o = req.headers.origin;
      if ((o && !hosts.has(o.replace(/^https?:\/\//, ""))) || !tokenOk(req.headers["x-token"])) return json({ error: "forbidden" }, 403);
    }
    try {
      if (u.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        return res.end(readFileSync(join(ROOT, "lib/dashboard.html"), "utf8").replace("{{TOKEN}}", TOKEN));
      }
      if (u.pathname === "/api/state") return json(state(u.searchParams.get("date")));
      if (u.pathname === "/media") return media(req, res, u.searchParams.get("p"));
      if (req.method === "POST" && u.pathname === "/api/approve") {
        const ep = u.searchParams.get("ep");
        if (!/^e\d+$/.test(ep || "")) return json({ error: "bad episode" }, 400);
        approveLocal(ep); return json({ ok: true });
      }
      if (req.method === "POST" && u.pathname === "/api/cmd") {
        const c = u.searchParams.get("c");
        if (!COMMANDS[c]) return json({ error: "unknown command" }, 400);
        if (running.has(c)) return json({ error: c + " already running" }, 409);
        const p = spawn(process.execPath, [join(ROOT, "agent.mjs"), ...COMMANDS[c]], { cwd: ROOT, windowsHide: true, stdio: "ignore" });
        running.set(c, p); p.on("close", () => running.delete(c));
        return json({ ok: true });
      }
      res.writeHead(404); res.end();
    } catch (e) { json({ error: e.message }, 500); }
  }).listen(port, "127.0.0.1", () => {
    const url = `http://127.0.0.1:${port}`;
    console.log(`Dashboard: ${url}  (Ctrl+C to stop)`);
    if (!process.env.NO_OPEN) openUrl(url);
  });
}
