import assert from "node:assert/strict";
import test from "node:test";
import { checkVersion } from "../worker/src/checks.js";
import { parseConfig } from "../worker/src/config.js";
import { VIEW_RENDER } from "../worker/src/view.js";

const { renderView, viewTitle } = new Function(`${VIEW_RENDER}; return { renderView, viewTitle };`)();
const run = {
  id: "r1", agent: "outreach", files: ["resume.pdf"],
  input: { company: "Acme <Robotics>", role: "ML intern" },
  output: { subject: "Your agents", body: "Hi,\nshort note.", reasons: ["runs 3 agents", "hiring"], patch: "--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new",
    rows: [{ angle: "broke in prod", rate: 0.12 }], url: "https://acme.example/jobs/1", score: 7 },
};
const panel = (p) => renderView({ panels: [p] }, run);

test("the title fills {input.x} and {output.y}, and falls back to the output's title or the agent", () => {
  assert.equal(viewTitle({ title: "{input.company} · {input.role}" }, run), "Acme <Robotics> · ML intern");
  assert.equal(viewTitle(null, { ...run, output: { title: "From output" } }), "From output");
  assert.equal(viewTitle({ title: "{output.missing}" }, run), "outreach");
});

test("each panel type draws its part of the run, escaped", () => {
  assert.match(panel({ type: "text", from: "input.company" }), /Acme &#60;Robotics&#62;/);
  const email = panel({ type: "email", to: "input.company", subject: "output.subject", body: "output.body" });
  assert.match(email, /Subject:<\/span> Your agents/);
  assert.match(email, /Hi,\nshort note\./);
  assert.match(panel({ type: "list", from: "output.reasons" }), /<li>runs 3 agents<\/li><li>hiring<\/li>/);
  assert.match(panel({ type: "table", from: "output.rows" }), /<th>angle<\/th><th>rate<\/th><\/tr><tr><td>broke in prod<\/td><td>0.12<\/td>/);
  const diff = panel({ type: "diff", from: "output.patch" });
  assert.match(diff, /<span class="del">-old<\/span>\n<span class="add">\+new<\/span>/);
  assert.match(diff, /<span class="mute">--- a<\/span>/);
  assert.match(panel({ type: "link", from: "output.url" }), /href="https:\/\/acme.example\/jobs\/1" target="_blank" rel="noopener noreferrer"/);
  assert.match(panel({ type: "link", from: "input.role" }), /\(empty\)/, "only http(s) links are drawn");
  assert.match(panel({ type: "file", name: "resume.pdf" }), /data-file="resume.pdf"/);
  assert.match(panel({ type: "file", name: "cover.pdf" }), /No file cover.pdf on this run/);
  assert.match(panel({ type: "fields", from: ["input.role", "output.score", "output.none"] }), /<dt>role<\/dt><dd>ML intern<\/dd><dt>score<\/dt><dd>7<\/dd><dt>none<\/dt><dd><span class="mute">\(empty\)/);
  assert.match(panel({ type: "text", label: "Why <now>", from: "output.missing" }), /<p class="cap">Why &#60;now&#62;<\/p><span class="mute">\(empty\)/);
});

test("with no view, the whole output is shown", () => {
  assert.match(renderView(null, run), /panel-text/);
  assert.match(renderView(null, run), /&#34;subject&#34;: &#34;Your agents&#34;/);
});

test("view is checked in tidegate.json, and a ui file must be in the upload", async () => {
  const cfg = (view) => parseConfig(JSON.stringify({ agents: [{ name: "a", run: "x", view }] }));
  assert.deepEqual(cfg({ title: "{input.x}", panels: [{ type: "email", subject: "output.s", body: "output.b" }], ui: "ui/a.html" }).problems, []);
  const bad = cfg({ panels: [{ type: "chart" }, { type: "text", from: "reply" }, { type: "text", from: "output.x", subject: "y" }, { type: "fields", from: "output.x" }], ui: "a.js", tilte: "x" }).problems;
  for (const want of [/"type" is one of text, email/, /"reply" is not a path/, /a text panel reads from, not "subject"/, /null is not a path/, /"ui" is an .html file/, /did you mean "title"/]) {
    assert.ok(bad.some((p) => want.test(p)), `${want} in ${bad.join(" | ")}`);
  }
  const { config } = cfg({ ui: "ui/a.html" });
  assert.deepEqual(await checkVersion(new Map([["x", "sha"]]), { ...config, agents: [{ ...config.agents[0], run: "echo" }] }, async () => ""),
    ['tidegate.json: agent "a" has view "ui" ui/a.html, which is not in the upload']);
});
