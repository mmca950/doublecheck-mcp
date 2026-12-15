# Security policy

## Supported versions

doubleCheck MCP is in alpha. Only the latest release (and `main`) receives security fixes.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub:
**Security** tab of the repository, then **Report a vulnerability** (private security advisory).

Include what you found, the steps to reproduce it, and the impact you expect. Never include a real API key,
a real access token or confidential content in a report. You will get an answer within a week; a fix and an
advisory follow once the problem is confirmed.

## Scope

In scope: the MCP server (`server.js`), the Docker image and Compose file, the review prompts, and the skills
(for example a skill that would lead Claude to send secrets or confidential data without asking, or a prompt
that would make a reviewer CLI run commands or read files).

Out of scope: vulnerabilities in Gemini CLI, Codex CLI, cloudflared or the MCP SDK themselves, unless
doubleCheck MCP uses them unsafely; report those upstream.

## Operating it safely

- Keep `.env` and `tunnel/credentials.json` out of version control (`chmod 600`).
- Treat `DOUBLECHECK_MCP_TOKEN` like a password: anyone holding it can spend your API credits.
  Rotate it by changing the value and restarting the container.
- Expose only `/mcp` and `/healthz` publicly (plus `/telemetry` if you run a collection point).
