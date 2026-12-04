// An agent's review screen, drawn from tidegate.json "view": a title and panels that show the run's input
// and output for its use case (an email, a diff, a list of reasons, a file). The decision bar around them
// is Tidegate's, so every approve, correction, revision, rejection, outcome and pin reaches the evals.
//
// VIEW_RENDER is browser code kept as one string: the review page runs it, and the unit tests evaluate
// the same text, so what is tested is what the page draws.

export const PANEL_TYPES = {
  text: ["from"],
  email: ["to", "subject", "body"],
  list: ["from"],
  table: ["from", "columns"],
  diff: ["from"],
  link: ["from"],
  file: ["name"],
  fields: ["from"],
};

export const VIEW_RENDER = String.raw`
const viewEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
function viewPick(run, path) {
  let v = { input: run.input, output: run.output };
  for (const k of String(path).split(".")) { if (v == null || typeof v !== "object") return undefined; v = v[k]; }
  return v;
}
const viewText = (v) => v == null ? "" : typeof v === "string" ? v : JSON.stringify(v, null, 1);
const viewEmpty = '<span class="mute">(empty)</span>';
function viewFill(template, run) {
  return String(template ?? "").replace(/\{([\w.]+)\}/g, (_, p) => viewText(viewPick(run, p)));
}
function viewPanel(p, run) {
  const label = p.label ? '<p class="cap">' + viewEsc(p.label) + "</p>" : "";
  const v = p.from == null ? undefined : Array.isArray(p.from) ? null : viewPick(run, p.from);
  let body;
  if (p.type === "text") body = v == null || v === "" ? viewEmpty : '<div class="prose">' + viewEsc(viewText(v)) + "</div>";
  else if (p.type === "email") {
    const to = p.to ? viewPick(run, p.to) : null, subject = viewPick(run, p.subject), text = viewPick(run, p.body);
    body = '<div class="mail"><div class="mailhead">' + (to != null ? '<span><span class="mute">To:</span> ' + viewEsc(viewText(to)) + "</span>" : "") +
      '<span><span class="mute">Subject:</span> ' + (subject ? viewEsc(viewText(subject)) : viewEmpty) + "</span></div>" +
      '<div class="prose mailbody">' + (text ? viewEsc(viewText(text)) : viewEmpty) + "</div></div>";
  } else if (p.type === "list") {
    body = Array.isArray(v) && v.length ? "<ul>" + v.map((x) => "<li>" + viewEsc(viewText(x)) + "</li>").join("") + "</ul>" : viewEmpty;
  } else if (p.type === "table") {
    const rows = Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
    const cols = p.columns || [...new Set(rows.flatMap((r) => Object.keys(r)))];
    body = rows.length ? '<div class="scroll"><table><tr>' + cols.map((c) => "<th>" + viewEsc(c) + "</th>").join("") + "</tr>" +
      rows.map((r) => "<tr>" + cols.map((c) => "<td>" + viewEsc(viewText(r[c])) + "</td>").join("") + "</tr>").join("") + "</table></div>" : viewEmpty;
  } else if (p.type === "diff") {
    body = v ? '<pre class="diff">' + viewText(v).split("\n").map((l) => {
      const cls = l.startsWith("+++") || l.startsWith("---") ? "mute" : l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : l.startsWith("@@") ? "hunk" : "";
      return '<span class="' + cls + '">' + viewEsc(l) + "</span>";
    }).join("\n") + "</pre>" : viewEmpty;
  } else if (p.type === "link") {
    const url = viewText(v);
    body = /^https?:\/\//.test(url) ? '<a href="' + viewEsc(url) + '" target="_blank" rel="noopener noreferrer">' + viewEsc(url) + "</a>" : viewEmpty;
  } else if (p.type === "file") {
    const has = (run.files || []).includes(p.name) || (run.input_files || []).includes(p.name);
    body = has ? '<button class="link" data-run="' + viewEsc(run.id) + '" data-file="' + viewEsc(p.name) + '">Open ' + viewEsc(p.name) + '</button><div class="preview"></div>' : '<span class="mute">No file ' + viewEsc(p.name) + " on this run.</span>";
  } else if (p.type === "fields") {
    body = "<dl>" + p.from.map((path) => "<dt>" + viewEsc(path.split(".").pop()) + "</dt><dd>" + (viewPick(run, path) == null ? viewEmpty : viewEsc(viewText(viewPick(run, path)))) + "</dd>").join("") + "</dl>";
  } else body = viewEmpty;
  return '<section class="panel panel-' + p.type + '">' + label + body + "</section>";
}
function renderView(view, run) {
  const panels = view && view.panels && view.panels.length ? view.panels : [{ type: "text", label: "Output", from: "output" }];
  return panels.map((p) => viewPanel(p, run)).join("");
}
function viewTitle(view, run) {
  return (view && view.title && viewFill(view.title, run).trim()) || (run.output && run.output.title) || run.agent;
}
`;
