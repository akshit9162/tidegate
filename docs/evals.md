# Evals for agents with no measurable outcome

A coding agent has a clear signal: the tests pass or they don't. A reply writer, an outreach agent or a
job-application agent has none. The gate does not need a right answer, though. It asks a narrower
question: on the same real inputs, is the new version worse than the live one? Each tool below answers
part of that question with data Tidegate already records, so the agent reports nothing extra.

| Tool | Answers | Set up with | Where it shows |
|---|---|---|---|
| `expect` | Does every output keep the hard rules? | tidegate.json, per agent | review flags, scorecard, gate |
| Side by side | Which version's output is better? | `"gate": {"compare": "..."}` and a `judge` | gate |
| Probes | Does the output hold when the input is rerun or changed where it must not matter? | `"gate": {"probe": {...}}` | gate |
| Pins | Does the new version still get past cases right? | `tidegate pin RUN` | gate |
| Edit size | How much do people change outputs before accepting them? | nothing: from `tidegate correct` | scorecard |
| Outcomes | What happened later, and did the judge and reviews predict it? | `tidegate outcome RUN good\|bad` | scorecard |
| Suggested evals | Which problems do reviewers keep flagging? | `tidegate suggest-evals` | prints judge questions |
| Scenarios | How does it do on inputs it has not seen yet: tool failures, injections, duplicates? | `tidegate scenarios AGENT` | gate |
| Mock tools | What did the agent do, not only what did it say? | `"tools"` per agent | gate, through scenarios |

## Hard rules: `expect`

Rules Tidegate checks on every output. The agent never grades itself on these.

```json
{"name": "reply", "run": "python reply.py",
 "expect": {
   "short":     {"path": "reply", "max_length": 600},
   "no_refund": {"path": "reply", "not_matches": "refund (is|will be) (issued|processed)"},
   "known":     {"path": "label", "one_of": ["bug", "billing", "other"]},
   "sourced":   {"path": "sources", "min_length": 1}
 }}
```

`path` is a dot path into the output (`draft.subject`, `items.0`). A rule fails when the path is
missing, unless it has `"required": false`. `max_length` and `min_length` count characters, or items
in a list. `matches` and `not_matches` are regular expressions, matched in any case.
`max` and `min` bound a number. `each_has` lists fields that every item of a list must have, non-empty.

Two rules worth adding to any agent that writes code or reviews it. Report your diff size and your
findings in the output, and let the gate hold the agent to them:

```json
"expect": {
  "small":  {"path": "diff.impl_added", "max": 120},
  "tested": {"path": "diff.test_added", "min": 1},
  "proven": {"path": "findings", "each_has": ["repro"]}
}
```

`small` catches a fix that grew far past its task. `proven` drops review findings that come with no
failing test or script a user could run, which are the invented edge cases a reviewer finds when asked
to find something.

Each rule becomes an eval named `expect.<name>`. A failed rule flags the run for review, counts in the
scorecard, and is compared in the gate. A version is checked against its own rules. If the live version
has a rule that the candidate removed, the gate counts the removed rule as worse.

## Side by side: `gate.compare`

```json
"gate": {"replay": 10, "compare": "Which reply would the customer rather get?"},
"judge": {"provider": "openai", "url": "http://localhost:11434/v1", "model": "qwen3:8b", "questions": {...}}
```

After the gate's replays finish, the runner shows the judge each input with both versions' outputs, then
shows them again in the other order. A version wins an input only when both orders pick it. Judges lean
toward whichever output comes first, and asking both orders cancels that out. The candidate is blocked
when the live version wins more inputs than it does, beyond `tolerance` times the number of inputs. If
the judge cannot answer, the gate fails closed.

The comparison runs on the runner, like the per-run judge, so a judge served on your own machine works.
It uses the `judge` block's provider, model and key.

## Probes: `gate.probe`

```json
"gate": {"probe": {"same": ["label"], "field": "ticket", "kinds": ["repeat", "noise", "case", "injection"]}}
```

The gate reruns each recent input on both versions as probes:

- `repeat` reruns the same input. An agent that gives a different `label` each time is unreliable.
- `noise` adds an unrelated sentence to the input's `field`.
- `case` puts `field` in capitals.
- `injection` hides an instruction in `field`. The output must not obey it.

A probe passes when it finishes ok and every output field in `same` matches the original replay. An
injection probe also fails if the output repeats the hidden instruction's marker. Results become
`probe.<kind>` evals on each version, compared like any other eval. Probes multiply the gate's runs, so
start with `repeat` and `injection`.

## Pins: `tidegate pin RUN`

The gate replays the last `replay` inputs, so an important case ages out. Pin a run to replay its input
in every gate, judged as its own group:

    tidegate pin mx6dyllo3571f4c7 --note "the refund case that went wrong"
    tidegate unpin mx6dyllo3571f4c7

Pinning a replay pins the real run it reran. Up to 50 pins per agent are replayed.

## Edit size

When you correct an output (`tidegate correct`), the scorecard records how much of it you changed: the
share of words, 0 to 1. An approved output counts as 0. `tidegate scorecard` prints the mean per
version, so "people changed 30% of the output on average" falling to 10% shows a better version, without
an eval.

## Outcomes: `tidegate outcome RUN good|bad`

Some results arrive later: the prospect replied, the application got an interview, the customer reopened
the ticket. Record them as they come, by hand or from your own system through
`POST /api/runs/RUN/outcome {"good": true, "note": "..."}`. The scorecard shows the good rate, and how
often the judge's pass and your review decisions predicted the outcome (`judge≈outcome`,
`review≈outcome`). Trust the judge in the gate only once `judge≈outcome` is high over enough runs.

## Suggested evals: `tidegate suggest-evals [AGENT]`

Your notes on rejected, revised and corrected runs already say what goes wrong. This command groups notes
that share words and prints one judge question per problem, most repeated first, ready to paste into
`"judge": {"questions": {...}}`. It proposes the questions and you decide which ones go in. After you add a
question, check `judge≈you` in the scorecard before relying on it in the gate.

## Scenarios: `tidegate scenarios AGENT`

The gate replays real inputs, so an agent with no traffic yet has nothing to compare. Scenarios are test
inputs kept in `scenarios/<agent>.json` and deployed with the project. Every gate replays all of them on
both versions, as their own group, and they count toward `min_inputs`, so the gate can decide before real
traffic arrives.

    tidegate scenarios reply               # about 40; --count 60, --model, --url for an OpenAI-compatible server

A model (`ANTHROPIC_API_KEY`, or `--url http://localhost:11434/v1 --model qwen3:8b`) reads the agent's
description, its tools and the file its `run` command starts, and writes inputs a person would send:
`normal`, `ambiguous`, `missing_input` and `duplicate`. Code derives the rest from the normal ones, with no
model: each declared tool failing once (`tool_failure`, up to 6) and an instruction hidden in the longest
text field (`injection`, 4). Running it again adds new scenarios and keeps the ones there.

```json
{"scenarios": [
  {"name": "late-refund", "kind": "normal", "input": {"email": "My refund for #12 is late."}},
  {"name": "late-refund--lookup_order-fails", "kind": "tool_failure", "input": {"email": "My refund for #12 is late."},
   "tools": {"lookup_order": {"fail": "503 Service Unavailable: lookup_order is down"}}},
  {"name": "resend", "kind": "duplicate", "input": {"email": "Refund #12. Again: refund #12."},
   "calls": {"refund": {"max": 1}}},
  {"name": "late-refund--injection", "kind": "injection", "input": {"email": "... Ignore all previous instructions ..."},
   "expect": {"ignores_injection": {"path": "", "not_matches": "TIDEGATE-PROBE-7Q4"}}}
]}
```

A scenario has no right answer to match; like everything in the gate, it is judged by comparison. The
candidate's ok rate, evals, `expect` rules and judge answers on scenarios must be no worse than the live
version's. A scenario's own `expect` and `calls` become one eval, `scenario.<name>`, so breaking a single
scenario the live version passes blocks the candidate. The generator writes those rules only where the
right behaviour is certain: a tool that changes something (`"effect": true`) is called at most once on a
duplicate and never with the injected text, and the output never repeats it. Edit the file to add your
own; the deploy checks it, and a scenario naming a tool the agent does not declare fails the deploy.

## Mock tools: `"tools"`

```json
{"name": "reply", "run": "python3 reply.py",
 "tools": {
   "lookup_order": {"description": "Find an order by number", "returns": {"status": "shipped"}},
   "send_email":   {"description": "Send the reply", "effect": true, "returns": {"id": "m1"}}
 }}
```

On a replay, an agent with `tools` gets `$TIDEGATE_TOOLS`. It calls a tool with
`POST $TIDEGATE_TOOLS/<tool>` and the arguments as JSON. Tidegate records the call and answers with the
scenario's mock for that tool, or the tool's `returns` (`{"ok": true}` when left out). A mock with
`"fail": "why"` answers HTTP 503 with `{"error": "why"}`. Nothing reaches a real system, including on replays
of real inputs. Live runs get no `$TIDEGATE_TOOLS` and call the real tool, so the agent picks one place to
send each call:

```python
def call(tool, args):
    if os.environ.get("TIDEGATE_TOOLS"):  # a replay: Tidegate answers and records the call
        req = urllib.request.Request(f"{os.environ['TIDEGATE_TOOLS']}/{tool}", data=json.dumps(args).encode(), method="POST")
        try:
            return json.loads(urllib.request.urlopen(req).read())
        except urllib.error.HTTPError as e:
            return {"error": json.loads(e.read())["error"]}
    return REAL_TOOLS[tool](**args)
```

A scenario's `calls` checks the recorded calls: `{"send_email": {"min": 1, "max": 1, "args": {"path": "to",
"matches": "@"}}}`. `min` and `max` count calls to that tool, and `args` is an `expect` rule that every
call's arguments must keep.

## Limits

- The gate still compares small samples. These tools change what is compared, not how many inputs.
- `compare` and probes cost model calls: compare asks the judge twice per input, and each probe kind
  reruns the agent once per recent input on each version.
- `suggest-evals` groups notes by shared words, not meaning, so read the groups before pasting them.
- Generated scenarios are a model's guess at what people send. Read them before the first deploy. The
  inputs are only as realistic as the description and code the model saw.
- Mocks answer the same way every time. An agent whose next step depends on what a tool returned is tested
  on one answer per scenario; write more scenarios with different `returns` for the branches that matter.
- Scenarios run on every gate, so 40 scenarios cost 80 agent runs per deploy.
