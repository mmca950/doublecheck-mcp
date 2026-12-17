---
name: doublecheck
description: Has other AIs (Gemini and ChatGPT, through the "doublecheck" connector with the tools doublecheck_precheck, doublecheck_send and doublecheck_models) act as critical reviewers of an output, cross-checks their critiques and classifies each one (confirmed, disputed, to verify) without changing anything until the user agrees. Use when the user types /doublecheck, or asks to "verify", "fact-check", "have it reviewed", "check with Gemini", "check with ChatGPT" or "cross-check" a text, a file, code or the last output.
argument-hint: "[files | diff | diff <c1> <c2>] [--sources files] [--type …] [--reviewers gemini,chatgpt]"
---

# /doublecheck: cross-review by Gemini and ChatGPT

You have one or two external reviewers check a piece of content through the **doublecheck** connector, then you judge every critique yourself. Answer in the user's language.

Arguments received: $ARGUMENTS (file paths, `diff`, `diff A B`, `--sources …`, `--type …`, `--reviewers …`, model names).

The connector exposes three tools:
- `doublecheck_precheck`: local check (size and secrets). **Sends nothing.**
- `doublecheck_send`: sends to the reviewers (in parallel) and returns one raw section per reviewer.
- `doublecheck_models`: available reviewers, default models and the models each key can use.

In Claude Code these tools carry a prefix (`mcp__…__doublecheck_send`): look them up with ToolSearch ("doublecheck_send") if they are deferred.

**Fallback, if the connector is unavailable** (tools missing, server unreachable): say so, then offer the local script, which uses **Gemini** only (key in `~/.gemini/.env`) and follows the same steps:
- check: `pwsh -NoProfile -File "${CLAUDE_SKILL_DIR}/scripts/doublecheck.ps1" -ContentFile "<temp file>" -Type <type> [-SourceFiles "<s1>","<s2>"] -Check`
- send: the same command without `-Check` (option `-Model <name>` to force a model).
The content then goes through a UTF-8 temporary file in `$env:TEMP` (never in the repository), deleted after sending. Output: `MODEL:` then the answer, or `FAILED_GEMINI` with the raw error (show it as is).

**Never do the review yourself and present it as an external reviewer's.**

## Step 1: choose the content, the reviewers and the models

**Content**, in this order:
1. **File paths** given as arguments: read them in full. If there are several, concatenate them, each preceded by a line `===== FILE: <name> =====`. For a PDF, .docx or .xlsx, extract the text.
2. **Git diff**: `diff` alone → `git diff HEAD` (uncommitted changes; if empty, say so and stop); `diff A B` → `git diff A B`.
3. **Text pasted** by the user with the request.
4. **Nothing else**: your last substantial output in the conversation, taken **as is**, without rewriting or improving it.

**Reference sources** (if the user provides any): pass each document in `sources` as `{name, text}`.

**Type** (`type` parameter): the one the user names, otherwise infer it:
- source code or diff → `code`
- business plan, proposal, budget, business email → `business`
- course, lesson, exercise, quiz, educational video script → `teaching`
- taxes, contracts, laws, regulations → `tax-legal`
- project breakdown, specification, implementation plan, roadmap → `plan`
- anything else → `general`

**Reviewers** (`reviewers` parameter): omit it to use the server's default reviewers (normally Gemini **and** ChatGPT). If the user says "check with Gemini" or "ChatGPT only", pass `["gemini"]` or `["chatgpt"]`.

**Models**: omit them to use the default models. If the user names one ("with Gemini flash", "ChatGPT gpt-6.1-sol"), pass `gemini_model` and/or `chatgpt_model`. If the user asks which models exist, or if a name seems uncertain, call `doublecheck_models` first.

## Step 2: pre-send checks (required)

Call `doublecheck_precheck` with `content` (and `sources`).

- **Secrets**: if `POSSIBLE_SECRETS` lists a pattern, or if you spot a secret yourself (key, password, token, contents of a .env file), **stop**. Tell the user what and where (line, type), without copying the value, and wait for explicit confirmation. Offer to replace the value with `[REDACTED]`. If the user confirms sending it as is, pass `secrets_confirmed: true`. The server refuses to send without this parameter.
- **Confidential data**: if the content holds personal or confidential data about clients or third parties (names with financial, health or payroll data, ID numbers, named contracts), warn the user the same way and wait for confirmation. Remind them that the content will go to Google and/or OpenAI depending on the reviewers. The server does not detect this case: it is your judgment.
- **Size**: if `SIZE` says `TOO LONG`, do not truncate. Offer to split the content into coherent parts (by file, section or chapter) and wait for the user's agreement. Check each part separately, then merge the reports.

## Step 3: send

Call `doublecheck_send`. The call can take a few minutes. The answer holds one `# REVIEWER: <name>` section per reviewer, with `MODEL:` then the critique, or `FAILED` then the raw error.

- **If a reviewer fails** (quota, key, unknown model, network): show its error **as is**, and continue with the reviewers that answered.
- **If all fail, or if the answer starts with `REFUSED`**: show the error as is and stop.
- Never invent a critique in place of a reviewer.

## Step 4: cross-check and assess each critique

1. **Group** issues that concern the same passage and the same defect, even if they are worded differently. Note who raised each one: Gemini, ChatGPT, or both.
2. **Accept nothing blindly.** For each issue, re-read the quoted passage in the original content, check that the quote really exists, and redo the calculations. An issue raised by both reviewers is a strong signal, not proof. An issue raised by only one deserves a closer look, not automatic rejection.
3. **Classify** each issue:
   - **Confirmed**: the critique is right. Give the proposed fix, concretely (replacement text or code).
   - **Disputed**: the critique is wrong (inexact quote, correct fact, off topic, misunderstanding). Explain why in one or two sentences.
   - **To verify**: nobody can settle it without a source. Name the precise source to consult (official site, document, person).
4. If the reviewers **contradict each other** on a point, say so and settle it (or classify it as "To verify").
5. If a reviewer answers "NO ISSUES FOUND", say so. You may add an obvious error you see yourself, clearly marked as coming from you.

## Step 5: report

```
## Cross-review — <content checked> (type: <type>)
Reviewers: Gemini (<model>), ChatGPT (<model>)   ← or the error of a reviewer that failed

### Confirmed (n)
1. [severity] [Gemini + ChatGPT] "passage" — issue. → Fix: …

### Disputed (n)
1. [severity per the reviewer] [ChatGPT] "passage" — critique. → Why I dispute it: …

### To verify (n)
1. [severity] [Gemini] "passage" — doubt. → Source to consult: …
```

End by asking which fixes to apply (by number, "all confirmed", or none).

**Do not modify any file or document without the user's explicit agreement.**
