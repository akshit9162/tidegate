import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { parseConfig } from "../worker/src/config.js";

// Every example runs its own "checks" here, so npm test (and CI) fails when an example's tests fail.
const root = new URL("../examples/", import.meta.url).pathname;

for (const name of readdirSync(root).filter((n) => !n.startsWith(".") && !n.startsWith("_"))) {
  const dir = path.join(root, name);
  const { config, problems } = parseConfig(readFileSync(path.join(dir, "tidegate.json"), "utf8"));
  test(`examples/${name}: tidegate.json is valid and its checks pass`, async () => {
    assert.deepEqual(problems, []);
    for (const check of config.checks) {
      // PYTHONDONTWRITEBYTECODE keeps __pycache__ out of the examples folder.
      await promisify(execFile)("sh", ["-c", check], { cwd: dir, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }).catch((e) =>
        assert.fail(`${check} failed in examples/${name}:\n${e.stdout}${e.stderr}`),
      );
    }
  });
}
