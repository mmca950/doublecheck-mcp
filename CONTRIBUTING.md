# Contributing

Thanks for helping. Contributions are welcome to the code **and to the method**: the review prompts in
`prompts/` and the skills in `skills/` decide the quality of a check as much as the server does.

## Ways to help

- **Sharper prompts.** A checklist item that catches a real class of errors, with an example of content
  where the current prompt misses it.
- **More reviewers.** Another CLI or API, following the `REVIEWERS` entries in `server.js`
  (key variable, model variable, `run`, `listModels`).
- **Bug reports** with the steps to reproduce, the reviewer and model involved, and the raw error.

## Development

```bash
npm ci
node --check server.js
cp .env.example .env            # add at least one API key and a token
docker compose up -d --build doublecheck
python3 test_send.py            # end-to-end test
```

## Pull requests

- Keep each pull request focused on one change, and describe how you tested it.
- Never commit `.env`, keys, tokens, tunnel credentials or real client content. Use made-up examples.
- If you change a prompt in `prompts/`, mirror it in `skills/claude-code/doublecheck/prompts/`
  (used by the offline fallback script).
- Add a line to `CHANGELOG.md` under *Unreleased*.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
