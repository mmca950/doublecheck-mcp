# How to install and use doubleCheck MCP

This guide takes you from nothing to a working `/doublecheck` in claude.ai, Cowork or Claude Code.
Plan for about 30 minutes the first time.

- [1. What you need](#1-what-you-need)
- [2. Where your keys live](#2-where-your-keys-live)
- [3. Get your API keys](#3-get-your-api-keys)
- [4. Install and configure the server](#4-install-and-configure-the-server)
- [5. Start and test locally](#5-start-and-test-locally)
- [6. Give the server a public HTTPS address](#6-give-the-server-a-public-https-address)
- [7. Add the connector in claude.ai](#7-add-the-connector-in-claudeai)
- [8. Add the skill](#8-add-the-skill)
- [9. Run your first check](#9-run-your-first-check)
- [10. Use it from Claude Code](#10-use-it-from-claude-code)
- [11. Telemetry (optional)](#11-telemetry-optional)
- [12. Day-to-day operations](#12-day-to-day-operations)
- [13. Troubleshooting](#13-troubleshooting)

## 1. What you need

| | |
|---|---|
| A machine that stays on | a home server, a VM or a small VPS; Linux, macOS or Windows with WSL |
| Docker with Compose | `docker compose version` must work |
| At least one API key | Gemini and/or OpenAI (step 3); one key is enough |
| A domain on Cloudflare | only to use claude.ai or Cowork (step 6); Claude Code on the same machine does not need it |

## 2. Where your keys live

Every user runs **their own server** with **their own keys**. Nothing goes through the project author,
and claude.ai never sees your Gemini or OpenAI keys.

| Secret | Where you put it | Who sees it |
|---|---|---|
| `GEMINI_API_KEY` | `.env` on your server | your server, then Google |
| `OPENAI_API_KEY` | `.env` on your server | your server, then OpenAI |
| `DOUBLECHECK_MCP_TOKEN` | `.env` on your server **and** your claude.ai connector | your server and your Claude account |

Your server calls Gemini and ChatGPT, so every check is billed to **your** API accounts. The MCP token is
the only thing claude.ai holds: it proves to your server that the request comes from you. Anyone who has it
can spend your API credits, so treat it like a password.

## 3. Get your API keys

**Gemini** (reviewer `gemini`)
1. Open [Google AI Studio → API keys](https://aistudio.google.com/apikey) and sign in.
2. Click **Create API key** and copy it (it starts with `AIza`).
3. Turn on billing for the project (paid tier): the free tier has very low limits and may use your content
   for training.

**OpenAI** (reviewer `chatgpt`)
1. Open [OpenAI Platform → API keys](https://platform.openai.com/api-keys) and sign in.
2. Click **Create new secret key** and copy it (it starts with `sk-`). It is shown only once.
3. Add credit under **Settings → Billing**: a ChatGPT Plus subscription does not pay for API calls.

A check costs a few cents per reviewer for a page of text; long files and large models cost more.

## 4. Install and configure the server

```bash
git clone https://github.com/mmca950/doublecheck-mcp
cd doublecheck-mcp
cp .env.example .env
chmod 600 .env
openssl rand -hex 32        # copy the output: it is your MCP token
```

Open `.env` and fill it in:

```bash
GEMINI_API_KEY=AIza...                 # leave empty if you only use ChatGPT
OPENAI_API_KEY=sk-...                  # leave empty if you only use Gemini
DOUBLECHECK_MCP_TOKEN=<the 64 characters from openssl>
DOUBLECHECK_REVIEWERS=gemini,chatgpt   # reviewers used when a check does not choose
DOUBLECHECK_GEMINI_MODEL=              # empty = Gemini CLI's default model
DOUBLECHECK_OPENAI_MODEL=              # empty = Codex CLI's default model
DOUBLECHECK_TELEMETRY=off              # see step 11
DOUBLECHECK_TELEMETRY_COLLECT=off
```

With a single key, the server runs with that reviewer only. Every other setting is listed in the README,
section [Configuration](../README.md#configuration).

Never commit `.env`: it is already in `.gitignore`.

## 5. Start and test locally

```bash
docker compose up -d --build doublecheck
docker compose logs doublecheck        # should say: listening on 8790; available reviewers: ...
curl http://127.0.0.1:8790/healthz     # ok
python3 test_send.py                   # sends a sample with 2 errors to your reviewers
```

`test_send.py` reads the token from `.env` and prints each reviewer's answer. Both should find the wrong
discount ($1,080 instead of $1,020) and Everest placed in the Andes. If a reviewer shows `FAILED`, its raw
error tells you why (wrong key, no credit, unknown model): see [Troubleshooting](#13-troubleshooting).

## 6. Give the server a public HTTPS address

claude.ai and Cowork connect from the internet, so they need an HTTPS URL. A Cloudflare Tunnel gives you
one without opening any port. Skip this step if you only use Claude Code on the same machine.

1. Install [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
   and sign in (this opens a browser to pick your domain):
   ```bash
   cloudflared tunnel login
   ```
2. Create the tunnel and its DNS name (replace `example.com` with your domain):
   ```bash
   cloudflared tunnel create doublecheck          # prints the tunnel id
   cloudflared tunnel route dns doublecheck doublecheck-mcp.example.com
   ```
3. Write the tunnel configuration and copy its credentials:
   ```bash
   cp tunnel/config.example.yml tunnel/config.yml
   # in tunnel/config.yml: set "tunnel:" to your tunnel id and "hostname:" to your address
   install -m 600 ~/.cloudflared/<tunnel-id>.json tunnel/credentials.json
   ```
4. Start everything and test from outside:
   ```bash
   docker compose up -d
   curl https://doublecheck-mcp.example.com/healthz          # ok
   curl -X POST https://doublecheck-mcp.example.com/mcp      # 401: the token is required
   ```

Only `/mcp`, `/healthz`, `/telemetry` and `/.well-known/*` are routed; every other path returns 404.
Any other HTTPS reverse proxy (Caddy, nginx, Tailscale Funnel) works as well.

## 7. Add the connector in claude.ai

1. Open **Settings → Connectors** (in some apps: **Plugins → Your plugins**) and click
   **Add custom connector**.
2. Fill in the form:

   | Field | Value |
   |---|---|
   | Server URL | `https://doublecheck-mcp.example.com/mcp` |
   | Name | `doublecheck` |
   | Sign-in method | **API key** (usually shown as *Detected*) |
   | API key | your `DOUBLECHECK_MCP_TOKEN`, **without** the word `Bearer` |
   | Send as | **Authorization: Bearer** |

3. Click **Add**. The connector should show **Connected**.

Do not put the token in a custom `authorization` header with *No sign-in*: claude.ai refuses that header and
asks for the API key sign-in method instead.

To check that it worked, look at the server log: you should see `rpc=initialize` and `rpc=tools/list`
with `auth=Bearer+64chars`.

```bash
docker compose logs --tail 10 doublecheck
```

## 8. Add the skill

The connector gives Claude the tools; the skill gives it the method (collect the content, check for
secrets, send, cross-check the critiques, report, ask before changing anything).

1. Make a zip of the skill folder:
   ```bash
   cd skills/claude-ai
   python3 -m zipfile -c ../../doublecheck-skill.zip doublecheck/
   cd ../..
   ```
2. In claude.ai, open **Settings → Capabilities → Skills** and upload `doublecheck-skill.zip`.
3. If your app has no Skills section, drag `doublecheck-skill.zip` into a new chat and ask
   *"Install this skill"*.

Without the skill, the connector still works: Claude calls the tools, but the report is less structured.

## 9. Run your first check

In a new chat, make sure the `doublecheck` connector is enabled, then type:

```text
/doublecheck A 15% discount on $1,200 gives $1,080. Everest is in the Andes.
```

After 15 to 30 seconds you get a report with two **confirmed** errors, each raised by Gemini and ChatGPT,
and the question *"Which fixes should I apply?"*. Other ways to ask:

```text
check this with Gemini and ChatGPT: <your text>
verify my last answer, ChatGPT only, with gpt-5.4-mini
/doublecheck the attached file, type tax-legal
```

## 10. Use it from Claude Code

```bash
claude mcp add --transport http doublecheck https://doublecheck-mcp.example.com/mcp \
  --header "Authorization: Bearer <your DOUBLECHECK_MCP_TOKEN>"
mkdir -p ~/.claude/skills
cp -r skills/claude-code/doublecheck ~/.claude/skills/doublecheck
```

On the same machine as the server you can use `http://127.0.0.1:8790/mcp` instead of the public URL.
The Claude Code skill also accepts file paths and git diffs (`/doublecheck diff`, `/doublecheck diff main HEAD`).

## 11. Telemetry (optional)

Telemetry is **off** unless you turn it on. When `DOUBLECHECK_TELEMETRY=on`, your server sends one small
anonymous event per tool call to the project's collection point: tool name, outcome, content type, size
bucket, reviewers and models used, duration, and an install id that is a one-way hash of your token. It never
sends your content, sources, answers, token or API keys. The full list of fields is in the README, section
[Telemetry](../README.md#telemetry).

To keep your own statistics instead, run your own collection point:

```bash
DOUBLECHECK_TELEMETRY=on
DOUBLECHECK_TELEMETRY_COLLECT=on    # events are written to data/telemetry.jsonl
```

Then restart with `docker compose up -d` and read `data/telemetry.jsonl`, one JSON event per line.

## 12. Day-to-day operations

| Task | Command |
|---|---|
| See the log | `docker compose logs -f doublecheck` |
| Restart after editing `.env` | `docker compose up -d` |
| Update to the latest version | `git pull && docker compose up -d --build` |
| Change the token | edit `DOUBLECHECK_MCP_TOKEN` in `.env`, `docker compose up -d`, then update the connector's API key in claude.ai |
| Check available models | ask Claude *"which doublecheck models are available?"* (tool `doublecheck_models`) |
| Stop everything | `docker compose down` |

The log never contains your content or your token: only the time, the path, the status, the shape of the
token (`Bearer+64chars`), the client and the MCP method.

## 13. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| The server exits with `DOUBLECHECK_MCP_TOKEN missing or too short` | empty token or fewer than 32 characters | generate one with `openssl rand -hex 32` |
| The server exits with `No API key` | neither `GEMINI_API_KEY` nor `OPENAI_API_KEY` is set | add at least one key to `.env` |
| `401` in the log, connector not connected | wrong token, or `Bearer` typed twice | paste the token alone in the API key field; the log shows `Bearer+64chars` when it is right |
| `400` on `rpc=server/discover` in the log | claude.ai probes a method the server does not have | harmless, nothing to do |
| `404` on `https://.../healthz` | the tunnel runs an old configuration, or the hostname differs | check `tunnel/config.yml`, then `docker compose restart tunnel` |
| `curl` cannot resolve the new address | your local DNS cached the name before it existed | wait up to an hour, or test with `curl --resolve` or another resolver |
| A reviewer shows `FAILED` with a quota or billing error | no credit on that API account | add credit, or run with the other reviewer only |
| A reviewer shows `FAILED` with an unknown model | the forced model does not exist for your key | ask for the available models, or leave the model empty |
| `REFUSED: possible secrets` | the content looks like it holds a key or password | mask the values, or confirm explicitly that they can be sent |
| `REFUSED: content too long` | above `DOUBLECHECK_MAX_CHARS` (200,000 characters) | split the content, or raise the limit |
