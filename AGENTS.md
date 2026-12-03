# Notes for coding agents

Tidegate is a deploy gate for AI agents: a Cloudflare Worker (D1 and R2) plus a runner, and a Node CLI.
Start with [CONTRIBUTING.md](CONTRIBUTING.md) for the layout and [SPEC.md](SPEC.md) for the design.

## Commands

```sh
npm install
npm link                 # tidegate and git-remote-tidegate on your PATH
npm test                 # unit tests (node --test), a few seconds
TIDEGATE_HOME=/tmp/tg tidegate dev --port 8790   # a throwaway instance; TIDEGATE_API=http://localhost:8790 for other commands
```

End to end, for changes to deploys, runs, review, the gate or the judge:

```sh
npm run db && npm run dev:e2e    # Worker pointed at the test's mock model API
tidegate runner                  # second terminal
node test/e2e.mjs                # third terminal
```

## Rules

- The agent contract (`$TIDEGATE_INPUT`, `$TIDEGATE_OUTPUT`, `$TIDEGATE_EXAMPLES`, `$TIDEGATE_FILES`,
  `TIDEGATE_TRIGGER`) stays backwards compatible. A break is called out in the pull request.
- Replays never run `send` and never schedule a follow-up. Keep that in code, with a test.
- The gate promotes only when the new version does no worse on recent inputs; fixing old failures never
  excuses a regression. A change to that rule comes with a test in `test/`.
- Errors a user should see are `CliError` in the CLI and come from `worker/src/config.js` for tidegate.json.
  When you change one used in many places, change every use in the same pull request.
- `worker/schema.sql` is rerun on existing databases, so every statement stays `IF NOT EXISTS`. There are no
  migrations: changing an existing table needs an issue first.
- New behaviour gets a test. User-facing changes get a line in `CHANGELOG.md` under the next version.
- Never commit `.dev.vars`, tokens, or anything from `~/.tidegate`.
