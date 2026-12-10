// OS-specific bits: opening a URL and registering the daily run + 30-min tick.
// Supports macOS (launchd), Windows (Task Scheduler) and Linux (prints crontab lines).
import { execFile, execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir, userInfo } from "node:os";

export function openUrl(url) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : ["xdg-open", [url]];
  execFile(cmd, args, () => {}); // best effort; the URL is also printed
}

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function plist(label, root, sub, when) {
  const node = process.execPath, log = join(root, "data", "agent.log");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
 <key>Label</key><string>${label}</string>
 <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(join(root, "agent.mjs"))}</string><string>${sub}</string></array>
 <key>WorkingDirectory</key><string>${xml(root)}</string>
 <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(process.env.PATH)}</string></dict>
 ${when}
 <key>StandardOutPath</key><string>${xml(log)}</string>
 <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;
}

export function schedule(root) {
  const node = process.execPath, here = join(root, "agent.mjs");
  if (process.platform === "darwin") {
    const dir = join(homedir(), "Library", "LaunchAgents"), uid = userInfo().uid;
    mkdirSync(dir, { recursive: true }); mkdirSync(join(root, "data"), { recursive: true });
    const jobs = [
      ["com.bitsnlogic.agent.daily", "run", "<key>StartCalendarInterval</key><dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>0</integer></dict>"],
      ["com.bitsnlogic.agent.tick", "tick", "<key>StartInterval</key><integer>1800</integer>"],
    ];
    for (const [label, sub, when] of jobs) {
      const file = join(dir, label + ".plist");
      writeFileSync(file, plist(label, root, sub, when));
      try { execFileSync("launchctl", ["bootout", `gui/${uid}/${label}`], { stdio: "ignore" }); } catch {}
      execFileSync("launchctl", ["bootstrap", `gui/${uid}`, file], { stdio: "inherit" });
    }
    console.log(`Scheduled (launchd): daily run at 06:00, tick every 30 min. Log: data/agent.log.
Remove with: launchctl bootout gui/${uid}/com.bitsnlogic.agent.daily && launchctl bootout gui/${uid}/com.bitsnlogic.agent.tick
(and delete the two plists in ~/Library/LaunchAgents). The Mac must be awake at 06:00, or the run happens when it wakes.`);
  } else if (process.platform === "win32") {
    const mk = (name, sched, sub) => execFileSync("schtasks", ["/Create", "/F", "/TN", name, "/TR", `cmd /c cd /d "${root}" && "${node}" "${here}" ${sub} >> "${root}\\data\\agent.log" 2>&1`, ...sched], { stdio: "inherit" });
    mk("Bitsnlogic Agent Daily", ["/SC", "DAILY", "/ST", "06:00"], "run");
    mk("Bitsnlogic Agent Tick", ["/SC", "MINUTE", "/MO", "30"], "tick");
    console.log("Scheduled: daily run at 06:00, tick every 30 min. Log: data/agent.log. Remove with: schtasks /Delete /TN \"Bitsnlogic Agent Daily\" /F");
  } else {
    const log = join(root, "data", "agent.log");
    console.log(`Add these lines with: crontab -e
PATH=${process.env.PATH}
0 6 * * * cd "${root}" && "${node}" "${here}" run >> "${log}" 2>&1
*/30 * * * * cd "${root}" && "${node}" "${here}" tick >> "${log}" 2>&1`);
  }
}
