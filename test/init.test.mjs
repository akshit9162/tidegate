import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { init } from "../cli/init.mjs";
import { parseConfig } from "../worker/src/config.js";

const fresh = () => mkdtempSync(path.join(tmpdir(), "tg-init-"));

for (const lang of ["python", "node"]) {
  test(`init ${lang} writes a project whose config parses, whose checks pass and whose agent answers`, async () => {
    const dir = fresh();
    const written = await init(dir, lang);
    assert.ok(written.includes("tidegate.json"));
    const { config, problems } = parseConfig(readFileSync(path.join(dir, "tidegate.json"), "utf8"));
    assert.deepEqual(problems, []);
    for (const check of config.checks) execFileSync("sh", ["-c", check], { cwd: dir, stdio: "pipe" });
    writeFileSync(path.join(dir, "in.json"), JSON.stringify({ text: "where is my order?" }));
    const [cmd, ...args] = config.agents[0].run.split(" ");
    const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", env: { ...process.env, TIDEGATE_INPUT: "in.json", TIDEGATE_OUTPUT: "out.json" } });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(readFileSync(path.join(dir, "out.json"), "utf8"));
    assert.match(out.reply, /where is my order/);
    assert.equal(typeof out.evals.short, "boolean");
  });
}

test("init refuses to write over an existing tidegate.json", async () => {
  const dir = fresh();
  writeFileSync(path.join(dir, "tidegate.json"), "{}");
  await assert.rejects(init(dir, "python"), /already has a tidegate.json/);
  assert.equal(readFileSync(path.join(dir, "tidegate.json"), "utf8"), "{}");
  assert.equal(existsSync(path.join(dir, "agent.py")), false);
});

test("init names the languages it knows", async () => {
  await assert.rejects(init(fresh(), "ruby"), /python or node/);
});
