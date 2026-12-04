# A review screen for each agent

Every agent gets its own page at `/review/<project>/<agent>` (`tidegate dashboard AGENT` prints it,
signed in). It shows the runs waiting for your review and recent runs, drawn for that agent's use case:
an outreach agent shows the email, a PR agent shows the diff, a job agent shows the role and the answer.

The decision bar is the same on every screen: approve, revise with a note, correct the output, reject,
and for finished runs, record an outcome and pin. These decisions feed the evals (edit size, outcomes,
pins, suggested evals; see [evals.md](evals.md)), so a custom screen never replaces them.

## `view` in tidegate.json

```json
{"name": "outreach", "run": "python3 outreach.py", "review": {"when": "always"},
 "view": {
   "title": "{input.company} · {input.person}",
   "panels": [
     {"type": "email", "label": "The email", "to": "input.person", "subject": "output.subject", "body": "output.body"},
     {"type": "list",  "label": "Why they fit", "from": "output.reasons"},
     {"type": "table", "label": "Reply rate by angle", "from": "output.angles"},
     {"type": "link",  "label": "Source", "from": "output.source"}
   ]}}
```

`title` fills `{input.x}` and `{output.y}` from the run. Paths start with `input` or `output` and go
down with dots (`input.payload.comment.body`). An empty value shows as "(empty)".

| Panel | Reads | Shows |
|---|---|---|
| `text` | `from` | Text, line breaks kept |
| `email` | `subject`, `body`, optional `to` | An email with its header |
| `list` | `from` (a list) | Bullet points |
| `table` | `from` (a list of objects), optional `columns` | A table |
| `diff` | `from` (unified diff text) | Added and removed lines in colour |
| `link` | `from` (an http or https URL) | A link that opens in a new tab |
| `file` | `name` (a file the run wrote to `$TIDEGATE_FILES`) | A button that previews the file |
| `fields` | `from` (a list of paths) | Name and value pairs |

Every panel also takes `label`. With no `view`, the screen shows the whole output.

The left column lists the checks on the run: flags, the agent's own evals, `expect` rules with the reason
a rule failed, the judge's answers, and confidence. The right column shows the agent's numbers on the live
version: approvals, edit size, good outcomes, and how well the judge agrees with you and predicts outcomes.

An agent that runs unattended (no `review`) has nothing waiting. Open any recent run from the list to see
it drawn the same way, read-only, and record its outcome or pin it.

## A screen of your own: `view.ui`

When panels are not enough, ship one self-contained HTML file with the agent:

```json
"view": {"title": "{input.company} · {input.role}", "ui": "ui/job.html"}
```

Tidegate draws the file in a sandboxed frame where the panels would be. The frame has its own opaque
origin, so it cannot read the page's token, and without the token the API refuses it. It sees only the
run the page hands it, and talks to the page with messages:

```js
addEventListener("message", (e) => {
  if (e.data?.tidegate === "run") draw(e.data.run);  // the run: input, output, files, flags, checks
});
parent.postMessage({ tidegate: "output", output: edited }, "*");  // put your edit in "Edit the output"
parent.postMessage({ tidegate: "note", note: "too formal" }, "*"); // fill the note
```

The person still presses the page's buttons. The file must be in the upload, or the deploy fails. Inline
its CSS and scripts: the frame loads nothing else from the project.

## Example: pr-steward

pr-steward's `fix` agent runs unattended, so its screen is for reading what it did and recording how it
turned out:

```json
"view": {
  "title": "{input.pr.repo}#{input.pr.number}: {input.kind} by {input.author}",
  "panels": [
    {"type": "text",   "label": "The event", "from": "input.text"},
    {"type": "fields", "label": "Where", "from": ["input.pr.title", "input.path", "input.line"]},
    {"type": "text",   "label": "What the steward did", "from": "output.summary"},
    {"type": "fields", "label": "Result", "from": ["output.verdict", "output.commit", "output.confidence", "output.cost_usd"]},
    {"type": "link",   "label": "Its reply", "from": "output.reply_url"},
    {"type": "link",   "label": "Pull request", "from": "input.pr.url"}
  ]}
```
