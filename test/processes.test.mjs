import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";

// A unique sleep, so a stray one from elsewhere can't match.
const alive = () => {
  try {
    execFileSync("pgrep", ["-f", "sleep 43.91"]);
    return true;
  } catch {
    return false; // pgrep exits 1 when nothing matches
  }
};

test("a command sh() started does not outlive tidegate", async () => {
  const script = `
    const { sh } = await import(${JSON.stringify(new URL("../cli/tidegate.mjs", import.meta.url).href)});
    sh("sleep 43.91 | cat", { cwd: process.cwd(), env: process.env, timeoutSec: 600, onOutput() {} });
    setTimeout(() => process.exit(0), 300);
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  for (const until = Date.now() + 3000; alive() && Date.now() < until; ) await new Promise((res) => setTimeout(res, 100));
  assert.equal(alive(), false, "the run's processes were left running");
});
