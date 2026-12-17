<div align="center">

<img src="docs/assets/logo.svg" alt="doubleCheck MCP logo: a page checked by two reviewers" width="120">

# doubleCheck MCP

**Let Claude write, let Gemini and ChatGPT attack it,<br>then let Claude decide which criticism actually holds.**

[![CI](https://github.com/mmca950/doublecheck-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/mmca950/doublecheck-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/node-22-339933.svg)
[![MCP](https://img.shields.io/badge/protocol-MCP-6e56cf.svg)](https://modelcontextprotocol.io)
[![Claude](https://img.shields.io/badge/built%20for-Claude-d97757.svg)](https://claude.ai)
![Status: alpha](https://img.shields.io/badge/status-alpha-orange.svg)

[Quick start](#quick-start) ·
[Full guide](docs/HOWTO.md) ·
[See it](#what-you-get) ·
[How it works](#how-it-works) ·
[Tools](#mcp-tools) ·
[Contributing](CONTRIBUTING.md)

</div>

---

A language model is a confident writer and a lenient reviewer of its own work. Ask it to "double-check"
a business plan, a lesson or a tax note and it will usually find the text fine, including the 15 % discount
it computed wrong two paragraphs earlier.

**doubleCheck MCP** gives Claude two outside reviewers. It is a small [MCP](https://modelcontextprotocol.io)
server that sends a piece of content to **Gemini** and **ChatGPT** in parallel, with the same strict
instruction: *find the problems, quote the exact passage, rate severity and confidence, no summary, no
compliments*. Claude then reads both critiques, checks each one against the original, and reports what is
**confirmed**, what it **disputes** and why, and what **needs a source**. Nothing is changed until you say so.

- 🔌 **One MCP server** works from claude.ai, Cowork and Claude Code. Your API keys stay on the server.
- 🧑‍⚖️ **Two independent reviewers**, each with its own model, run side by side through their official CLIs
  ([Gemini CLI](https://github.com/google-gemini/gemini-cli), [Codex CLI](https://github.com/openai/codex)).
- ✍️ **A Claude skill** turns the raw critiques into a short, cross-checked report and asks which fixes to apply.

## What you get

Feed it a three-sentence note with three planted errors:

> The supplier charges $1,200 and grants a 15 % discount, which brings the invoice to $1,080. [...] Mount
> Everest, in the Andes, rises to about 8,849 m. [...] Every client who paid late received a reminder; Mrs. Taylor
> received a reminder, so she certainly paid late.

Both reviewers answer in under 20 seconds, each in the same structured format. Claude merges them:

| # | Passage | Problem | Raised by | Claude's verdict |
|---|---|---|---|---|
| 1 | "brings the invoice to $1,080" | 15 % of $1,200 is $180, so $1,020; $1,080 is a 10 % discount | Gemini + ChatGPT | **Confirmed**, fix proposed |
| 2 | "Everest, in the Andes" | Everest is in the Himalaya; the height is right | Gemini + ChatGPT | **Confirmed**, fix proposed |
| 3 | "so she certainly paid late" | affirming the consequent: a reminder does not prove lateness | Gemini + ChatGPT | **Confirmed**, fix proposed |

3 errors out of 3, no false alarm. When the reviewers disagree, or when only one of them raises a point,
the report says so, and Claude either settles it with a reason or files it under *to verify* with the
source to check.

## How it works

```mermaid
flowchart LR
    A["✍️ Claude<br/>your draft, file, diff<br/>or last answer"]
    B["doublecheck_precheck<br/>size · secrets<br/>(nothing sent)"]
    C["doublecheck_send"]
    G["Gemini CLI<br/>read-only, temp dir"]
    O["Codex CLI<br/>read-only, temp dir"]
    R["🧾 Claude's report<br/>confirmed · disputed<br/>to verify"]
    A --> B --> C
    C --> G
    C --> O
    G --> R
    O --> R
```

| Step | What happens | Where |
|---|---|---|
| **1. Collect** | the content to check: files, a git diff, pasted text, or Claude's last answer, plus optional reference documents | Claude (skill) |
| **2. Check** | size limit and secret patterns (API keys, passwords, tokens, private keys, connection strings) | server, nothing sent |
| **3. Review** | one prompt (common rules + rules for the content type) goes to each reviewer through stdin, in parallel | server, Gemini and OpenAI |
| **4. Judge** | Claude groups duplicate findings, re-reads every quoted passage, redoes every calculation, then classifies | Claude (skill) |
| **5. Ask** | a short report, then "which fixes should I apply?" | you |

## Features

| | |
|---|---|
| 🧑‍⚖️ **Cross-review** | Gemini and ChatGPT in parallel; a point raised by both is a strong signal, a point raised by one gets a closer look |
| 🎛️ **A model per reviewer** | each CLI's default model, a server-wide default per reviewer, or a model chosen for a single check |
| 🗂️ **Prompts by content type** | `general`, `code` (bugs and security), `business`, `teaching`, `tax-legal`, `plan` (gaps, order, risks, tests), each with its own checklist |
| 📚 **Reference sources** | pass documents and the reviewers flag any claim that contradicts them or is missing from them |
| 🔐 **Secrets stop at the door** | the server refuses to send content with likely secrets unless the user explicitly confirms |
| 🧱 **Read-only reviewers** | each CLI runs in an empty temporary directory, in plan / read-only sandbox mode, and is told to run nothing |
| 🧭 **Never invents** | a reviewer that fails (quota, key, unknown model, network) shows its raw error; the other one still answers |
| 🔑 **Keys stay on the server** | clients only hold a bearer token; content is never logged, only its size and the outcome |

## Quick start

**Requirements:** Docker with Compose, and an API key for at least one reviewer: a
[Gemini API key](https://aistudio.google.com/apikey) (paid tier) and/or an
[OpenAI API key](https://platform.openai.com/api-keys).

```bash
# 1. Get the code
git clone https://github.com/mmca950/doublecheck-mcp && cd doublecheck-mcp

# 2. Configure (keys and an access token)
cp .env.example .env && chmod 600 .env
openssl rand -hex 32          # paste it as DOUBLECHECK_MCP_TOKEN in .env, then add your API keys

# 3. Run and test
docker compose up -d --build doublecheck
python3 test_send.py          # end-to-end test against http://127.0.0.1:8790/mcp
```

The test sends a two-error sample to every configured reviewer and prints their answers.

New to this? The **[step-by-step guide](docs/HOWTO.md)** covers everything: getting the API keys, where each
secret lives, the public address, the claude.ai connector, the skill, telemetry and troubleshooting.

<details>
<summary><b>Expose it to claude.ai and Cowork</b> (Cloudflare Tunnel, no open port)</summary>

<br>

claude.ai connects from the internet, so the server needs a public HTTPS URL. `compose.yaml` includes an
optional `tunnel` service:

```bash
cloudflared tunnel create doublecheck
cloudflared tunnel route dns doublecheck doublecheck-mcp.example.com
cp tunnel/config.example.yml tunnel/config.yml       # set the tunnel id and your hostname
install -m 600 ~/.cloudflared/<tunnel-id>.json tunnel/credentials.json
docker compose up -d
```

Only `/mcp`, `/healthz` and `/.well-known/*` are routed, and `/mcp` requires
`Authorization: Bearer <DOUBLECHECK_MCP_TOKEN>`. Any other HTTPS reverse proxy works as well.

</details>

<details>
<summary><b>Add the connector and the skill in claude.ai</b></summary>

<br>

1. **Settings → Connectors → Add custom connector**
   - URL: `https://doublecheck-mcp.example.com/mcp`
   - Sign-in method: **API key**, sent as **Authorization: Bearer**
   - API key: your `DOUBLECHECK_MCP_TOKEN`, without the word `Bearer`
2. **Settings → Capabilities → Skills**: zip the folder `skills/claude-ai/doublecheck` and upload it
   (no Skills section in your app? drag the zip into a chat and ask *"Install this skill"*).
3. In a chat or in Cowork, enable the connector and ask:

```text
> check this with Gemini and ChatGPT: a 15 % discount on $1,200 gives $1,080
> /doublecheck
> verify my last answer, ChatGPT only, with gpt-5.4-mini
```

</details>

<details>
<summary><b>Use it from Claude Code</b></summary>

<br>

Add the same connector to Claude Code (`claude mcp add --transport http doublecheck https://doublecheck-mcp.example.com/mcp --header "Authorization: Bearer <token>"`),
then copy `skills/claude-code/doublecheck` to `~/.claude/skills/doublecheck`. The Claude Code skill also accepts
file paths and git diffs (`/doublecheck diff`, `/doublecheck diff main HEAD`), and falls back to a local
PowerShell script (Gemini only) when the server is unreachable.

</details>

## MCP tools

| Tool | Does | Sends content? |
|---|---|---|
| `doublecheck_precheck` | size and secret check of the content and sources | no |
| `doublecheck_send` | sends to the chosen reviewers; returns one raw section per reviewer | yes |
| `doublecheck_models` | lists reviewers, their default model, and the models each key can use | no |

`doublecheck_send` parameters:

| Parameter | |
|---|---|
| `content` | the exact text to check |
| `type` | `general`, `code`, `business`, `teaching`, `tax-legal` or `plan` |
| `sources` | optional list of `{name, text}` reference documents |
| `reviewers` | `["gemini"]`, `["chatgpt"]` or both; default from the server |
| `gemini_model`, `chatgpt_model` | force a model for this call (`flash`, `pro`, `gpt-6.1-sol`...) |
| `secrets_confirmed` | `true` only after the user explicitly accepted sending flagged content |

## Configuration

All settings live in `.env` (see [`.env.example`](.env.example)).

| Variable | Default | |
|---|---|---|
| `GEMINI_API_KEY` | | enables the `gemini` reviewer |
| `OPENAI_API_KEY` | | enables the `chatgpt` reviewer |
| `DOUBLECHECK_MCP_TOKEN` | | bearer token clients must send (32 characters minimum) |
| `DOUBLECHECK_REVIEWERS` | `gemini,chatgpt` | reviewers used when a call does not choose |
| `DOUBLECHECK_GEMINI_MODEL` | empty | Gemini model; empty means Gemini CLI's default |
| `DOUBLECHECK_OPENAI_MODEL` | empty | OpenAI model; empty means Codex CLI's default |
| `DOUBLECHECK_MAX_CHARS` | `200000` | larger content is refused; the skill offers to split it |
| `DOUBLECHECK_TIMEOUT_MS` | `280000` | time limit per reviewer |
| `DOUBLECHECK_HEARTBEAT_MS` | `20000` | interval of the progress notifications sent while reviewers work, so proxies (Cloudflare cuts after 100 s of silence) and clients keep long reviews open |
| `DOUBLECHECK_MAX_PARALLEL` | `2` | concurrent checks |
| `DOUBLECHECK_TELEMETRY` | `off` | `on` sends one anonymous event per tool call (see [Telemetry](#telemetry)) |
| `DOUBLECHECK_TELEMETRY_URL` | project collector | where events are sent |
| `DOUBLECHECK_TELEMETRY_COLLECT` | `off` | `on` makes this server a collection point (`POST /telemetry`) |
| `DOUBLECHECK_TELEMETRY_FILE` | `/data/telemetry.jsonl` | where a collection point stores events |

Review prompts live in [`prompts/`](prompts/): `base.md` holds the common rules and output format, and
one file per content type adds its checklist. Edit them and rebuild.

## Telemetry

Telemetry is **off by default** and only starts if you set `DOUBLECHECK_TELEMETRY=on`. It helps the project
see which content types and reviewers are used and how often checks fail.

When it is on, the server sends one small event per tool call (and one at startup):

| Field | Example | |
|---|---|---|
| `install` | `3f9a0c…` (16 characters) | one-way hash of your token: stable per install, cannot be turned back into the token |
| `version` | `3.1.0` | server version |
| `event` | `send` | `start`, `precheck`, `models` or `send` |
| `outcome` | `ok`, `partial`, `refused_secrets` | result of the call |
| `type` | `business` | content type chosen |
| `size` | `<10k` | size bucket of the content, never the exact length |
| `sources` | `2` | number of reference documents |
| `reviewers` | `[{"name":"gemini","ok":true,"model":"…"}]` | which reviewers ran, whether they answered, which model |
| `ms` | `13250` | duration |

It **never** sends the content, the sources, the reviewers' answers, file names, the token or your API keys.
The collection point does not store IP addresses. Sending runs in the background with a 3-second limit and can
never slow down or break a check.

To run your own collection point, set `DOUBLECHECK_TELEMETRY_COLLECT=on`: the server then accepts
`POST /telemetry` (strict format, 2 KB maximum, 60 events per minute per address) and appends events to
`data/telemetry.jsonl`. A server that collects writes its own events there directly.

## FAQ

<details>
<summary><b>Why not just ask Claude to review its own answer?</b></summary>

<br>

Self-review shares the blind spots of the first draft: same training, same reading of the question, same
tendency to agree with itself. Two models from other labs make different mistakes, and the instruction they
get is adversarial by design. Claude stays in charge of the verdict, so a wrong critique is disputed instead
of blindly applied.

</details>

<details>
<summary><b>Where does my content go?</b></summary>

<br>

To your server, then to Google (Gemini) and/or OpenAI, depending on the reviewers you use, under the terms
of your own API keys. The server does not store or log content. The skill warns you before sending anything
that looks like a secret or like confidential client data, and the server itself refuses flagged secrets
without explicit confirmation.

</details>

<details>
<summary><b>What does it cost?</b></summary>

<br>

The server is free. Each check is one request per reviewer, billed on your Gemini and OpenAI accounts; a page
of text is a small request. Pick cheaper models with `DOUBLECHECK_GEMINI_MODEL` and `DOUBLECHECK_OPENAI_MODEL`, or
use a single reviewer.

</details>

<details>
<summary><b>Why the CLIs instead of the APIs?</b></summary>

<br>

They pick a sensible default model on their own, so nothing is hard-coded, and they bring their own
read-only and sandbox modes. Note that since June 2026 Gemini CLI works with a paid Gemini API key or a
Gemini Code Assist licence; free individual access moved to Antigravity CLI.

</details>

<details>
<summary><b>Which languages?</b></summary>

<br>

Content in any language the reviewers handle. The prompts and the tools are in English, the reviewers answer
in English and quote passages in their original language, and the skill writes its report in your language.

</details>

## Security

The token is the only thing standing between the internet and your API keys: keep it out of repositories
and chats, rotate it by changing `DOUBLECHECK_MCP_TOKEN` and restarting. Report vulnerabilities privately, see
[SECURITY.md](SECURITY.md).

## Contributing

Ideas and bug reports are welcome in the [issues](https://github.com/mmca950/doublecheck-mcp/issues).
Contributions are welcome to the code **and to the method**: a sharper review prompt matters as much as a
code change. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
npm ci
node --check server.js
docker compose build doublecheck
```

## Licence

[MIT](LICENSE). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

<div align="center">
<br>
<sub>Made for people who would rather hear "this is wrong" before they hit send.</sub>
</div>
