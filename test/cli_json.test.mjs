import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";

// A stand-in API: each route answers with a fixed object, so the CLI's --json output can be compared with it.
const ROUTES = {
  "/api/projects/p": { name: "p", url: "https://p.example", production: "v2", secrets: [], agents: [{ name: "triage", run: "python agent.py" }], versions: [] },
  "/api/projects/p/runs?limit=20": { runs: [{ id: "r1", agent: "triage", trigger: "http", status: "ok", queued_at: 1, problems: [] }], patterns: [], now: 2 },
  "/api/projects/p/reviews": { reviews: [] },
  "/p/p/triage?wait=30": { run: "r9", status: "failed", problems: ["exit 1"], output: null },
};

async function api(t) {
  const server = createServer((req, res) => {
    const body = ROUTES[req.url];
    res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(body ?? { error: `no route ${req.url}` }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

const cli = (args, env) =>
  new Promise((resolve) => {
    execFile(process.execPath, ["cli/tidegate.mjs", ...args], { env: { ...process.env, TIDEGATE_TOKEN: "t", ...env } }, (err, stdout, stderr) =>
      resolve({ status: err ? err.code : 0, stdout, stderr }),
    );
  });

for (const cmd of ["status", "runs", "reviews"]) {
  test(`${cmd} --json prints the API's object as one JSON value`, async (t) => {
    const url = await api(t);
    const r = await cli([cmd, "--json", "--name", "p"], { TIDEGATE_API: url });
    assert.equal(r.status, 0, r.stderr);
    const route = { status: "/api/projects/p", runs: "/api/projects/p/runs?limit=20", reviews: "/api/projects/p/reviews" }[cmd];
    assert.deepEqual(JSON.parse(r.stdout), ROUTES[route]);
  });
}

test("with --json an error is a JSON object on stderr, with the same code and exit status", async () => {
  const r = await cli(["status", "--json", "--name", "p"], { TIDEGATE_API: "http://127.0.0.1:9" });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  const { error } = JSON.parse(r.stderr);
  assert.equal(error.code, "TG_UNREACHABLE");
  assert.match(error.message, /cannot reach Tidegate/);
});

test("a usage error with --json is JSON too", async () => {
  const r = await cli(["invoke", "--json"], {});
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stderr).error.code, "TG_USAGE");
});

test("invoke --json prints the whole run result and keeps the failure exit status", async (t) => {
  const url = await api(t);
  const r = await cli(["invoke", "triage", "--json", "--name", "p"], { TIDEGATE_API: url });
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout), ROUTES["/p/p/triage?wait=30"]);
});

// Sends one tools/call to `tidegate mcp` and returns every line it wrote to stdout.
async function mcpCall(t, url, name, args) {
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, ["cli/tidegate.mjs", "mcp"], { env: { ...process.env, TIDEGATE_TOKEN: "t", TIDEGATE_API: url } });
  t.after(() => child.kill());
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })}\n`);
  for (let i = 0; i < 100 && !out.includes("\n"); i++) await new Promise((r) => setTimeout(r, 50));
  return out.trim().split("\n");
}

test("the MCP runs tool answers in the tool result and writes nothing else to stdout", async (t) => {
  const lines = await mcpCall(t, await api(t), "runs", { name: "p" });
  assert.equal(lines.length, 1, lines.join("\n"));
  const reply = JSON.parse(lines[0]);
  assert.equal(reply.id, 1);
  assert.match(reply.result.content[0].text, /^r1 /);
});

test("the MCP status and invoke tools return the API's objects", async (t) => {
  const url = await api(t);
  const status = JSON.parse((await mcpCall(t, url, "status", { name: "p" }))[0]);
  assert.deepEqual(JSON.parse(status.result.content[0].text), ROUTES["/api/projects/p"]);
  const invoke = JSON.parse((await mcpCall(t, url, "invoke", { name: "p", agent: "triage" }))[0]);
  assert.deepEqual(JSON.parse(invoke.result.content[0].text), ROUTES["/p/p/triage?wait=30"]);
});

test("an unknown MCP tool is a tool error, not a crash", async (t) => {
  const reply = JSON.parse((await mcpCall(t, await api(t), "nope", {}))[0]);
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0].text, /unknown tool nope/);
});
