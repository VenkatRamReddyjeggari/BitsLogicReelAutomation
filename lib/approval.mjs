// Local approval: data/approvals/<episode>.txt is the gate. No external service.
//   pending:  PENDING ... (written by askApproval)
//   approve:  node agent.mjs approve <eNN>        -> file starts with APPROVED
//   edit:     node agent.mjs edit <eNN> "change"  -> file starts with EDIT <note>
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "./store.mjs";

const dir = join(DATA, "approvals");
const file = (ep) => join(dir, ep + ".txt");

export async function notify(text) {
  console.log("  [notify] " + text);
}

export async function askApproval(ep, { text, video }) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(file(ep), `PENDING\n${text}\nVideo: ${video}\n\nTo approve: node agent.mjs approve ${ep}\nTo request a change: node agent.mjs edit ${ep} "what to change"\n`);
  console.log(`  Waiting for approval. Watch ${video} then run: node agent.mjs approve ${ep}`);
}

// Returns "ok" | "edit:<note>" | null (still waiting).
export async function checkApproval(ep) {
  if (!existsSync(file(ep))) return null;
  const t = readFileSync(file(ep), "utf8");
  if (/^APPROVED/.test(t)) return "ok";
  const m = t.match(/^EDIT (.+)/s);
  return m ? "edit:" + m[1].trim() : null;
}

export function approveLocal(ep) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(file(ep), "APPROVED " + new Date().toISOString());
}

export function requestEdit(ep, note) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(file(ep), "EDIT " + note);
}
