# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [3.2.0] - 2026-12-17

### Added
- Content type `plan` for project breakdowns, specifications and implementation plans: gaps, wrong order,
  ambiguity, risks, testing, over-engineering and outdated assumptions. Used by
  [doubleplan](https://github.com/mmca950/doubleplan). Re-upload the skill after updating the server.

### Fixed
- Long reviews (over about 100 s, common for plans and large diffs) no longer fail behind Cloudflare or
  time out in the client: `/mcp` now answers as a stream (SSE) and `doublecheck_send` sends a progress
  notification every 20 s while reviewers work (`DOUBLECHECK_HEARTBEAT_MS`).

## [3.1.0] - 2026-12-15

### Added
- Opt-in anonymous telemetry (`DOUBLECHECK_TELEMETRY=on`, off by default): one small event per tool call,
  never the content, the answers, the token or the API keys. See README, "Telemetry".
- Optional collection point (`DOUBLECHECK_TELEMETRY_COLLECT=on`): `POST /telemetry`, strict format, rate-limited,
  stored in `data/telemetry.jsonl` without IP addresses.
- Step-by-step guide [`docs/HOWTO.md`](docs/HOWTO.md): API keys, where each secret lives, public address,
  connector, skill, telemetry, operations and troubleshooting.

### Fixed
- README: the claude.ai connector uses the **API key** sign-in method (Authorization: Bearer); claude.ai refuses
  a custom `authorization` header with *No sign-in*.

## [3.0.0] - 2026-12-15

### Changed
- The project is renamed **doubleCheck MCP** (repository `doublecheck-mcp`, skill `/doublecheck`,
  Compose service `doublecheck`); every environment variable now starts with `DOUBLECHECK_`.
- Everything is in English: review prompts, skills, tool descriptions, server messages and output markers
  (`SIZE`, `POSSIBLE_SECRETS`, `REVIEWER`, `MODEL`, `FAILED`, `REFUSED`, `NO ISSUES FOUND`).
- **Breaking:** tools renamed to `doublecheck_precheck`, `doublecheck_send` and `doublecheck_models`; parameters to
  `content`, `sources` (`{name, text}`), `reviewers`, `gemini_model`, `chatgpt_model` and `secrets_confirmed`;
  content types to `general`, `code`, `business`, `teaching` and `tax-legal`; the prompts folder to `prompts/`. Re-upload the skill after updating the server.
- Reviewers answer in English and quote passages in their original language; the skill reports in the
  user's language.

## 2.0.0 - 2026-11-13

### Added
- ChatGPT reviewer through Codex CLI, run in parallel with Gemini.
- A model per reviewer: a server-wide default for each reviewer, and a per-call model.
- Choice of reviewers per call, with a server-wide default.
- A models tool: reviewers, default models, models available to each key.
- Access log without token values or content.

### Fixed
- The Docker image installs `ca-certificates`, without which Codex CLI cannot reach the OpenAI API.

## 1.0.0 - 2026-11-12

### Added
- MCP server (Streamable HTTP, bearer token) with a pre-send check tool and a send tool.
- Gemini reviewer through Gemini CLI, read-only, in a temporary directory.
- Review prompts by content type, server-side secret detection and size limit.
- Docker Compose setup with an optional Cloudflare Tunnel.
- Skills for claude.ai / Cowork and for Claude Code.

[Unreleased]: https://github.com/mmca950/doublecheck-mcp/compare/v3.0.0...HEAD
[3.0.0]: https://github.com/mmca950/doublecheck-mcp/releases/tag/v3.0.0
