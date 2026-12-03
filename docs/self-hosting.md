# Running Tidegate yourself

Tidegate is a Cloudflare Worker (D1 and R2) plus a runner you can run anywhere, including inside your
own infrastructure, so agent code and secrets can stay on your machines.

## From source
```sh
npm install
npm link                     # puts tidegate and git-remote-tidegate on your PATH
tidegate dev                 # Worker, local database and a runner; data in ~/.tidegate/dev
```

## On your own Cloudflare account
```sh
npx wrangler d1 create tidegate          # put the printed database_id in wrangler.toml
npx wrangler r2 bucket create tidegate-files
npm run db:remote                        # create the tables
openssl rand -base64 32 | npx wrangler secret put SECRETS_KEY
openssl rand -hex 24 | tee /dev/tty | npx wrangler secret put RUNNER_TOKEN
npx wrangler deploy
```
Set `DOMAIN` and `SCHEME` in wrangler.toml to your Worker's address. Then run a runner anywhere,
with the same token: `RUNNER_TOKEN=... TIDEGATE_API=https://your-worker tidegate runner --isolate docker`.

## Deploying with git
`git remote add tidegate tidegate::<project>` then `git push tidegate main` deploys the pushed commit
(with `git-remote-tidegate` on your PATH, for example through `npm link`).

## Tests
```sh
npm test                     # unit tests

# end to end, once: local secrets and tables
printf 'SECRETS_KEY=%s\nRUNNER_TOKEN=%s\n' "$(openssl rand -base64 32)" "$(openssl rand -hex 24)" > .dev.vars
npm run db
npm run dev:e2e              # a Worker pointed at the test's mock model API
set -a; . ./.dev.vars; set +a; tidegate runner   # second terminal (E2E_ISOLATE=docker with --isolate docker)
node test/e2e.mjs            # third terminal
```
