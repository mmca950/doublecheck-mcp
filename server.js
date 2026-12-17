// "doublecheck" MCP connector: critical cross-review by Gemini CLI and Codex CLI (ChatGPT).
// API keys stay on the server. Access is protected by a bearer token.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, appendFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual, createHash } from 'node:crypto';
import express from 'express';
import * as z from 'zod/v4';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const env = process.env;
const PORT = Number(env.PORT || 8790);
const TOKEN = env.DOUBLECHECK_MCP_TOKEN || '';
const MAX_CHARS = Number(env.DOUBLECHECK_MAX_CHARS || 200000);
const TIMEOUT_MS = Number(env.DOUBLECHECK_TIMEOUT_MS || 280000);
// While reviewers work, a notification every HEARTBEAT_MS keeps proxies (Cloudflare cuts after 100 s of
// silence) and clients that reset their timeout on progress from dropping long reviews.
const HEARTBEAT_MS = Number(env.DOUBLECHECK_HEARTBEAT_MS || 20000);
const MAX_PARALLEL = Number(env.DOUBLECHECK_MAX_PARALLEL || 2);
const TYPES = ['general', 'code', 'business', 'teaching', 'tax-legal', 'plan'];
const INSTRUCTION = 'Strictly apply the review instructions above to the CONTENT TO CHECK. '
  + 'Do not run any command and do not read any file: analyze only the text provided. Answer in English.';
const CLI_DEFAULT = 'CLI default';
const VERSION = '3.2.0';

if (TOKEN.length < 32) { console.error('DOUBLECHECK_MCP_TOKEN missing or too short'); process.exit(1); }

// ---------- Reviewers ----------
// Each reviewer: required key, default model (env variable, empty = CLI default), call function.
const REVIEWERS = {
  gemini: {
    label: 'Gemini (Gemini CLI)',
    keyVar: 'GEMINI_API_KEY',
    modelVar: 'DOUBLECHECK_GEMINI_MODEL',
    run: runGemini,
    listModels: listGeminiModels,
  },
  chatgpt: {
    label: 'ChatGPT (Codex CLI)',
    keyVar: 'OPENAI_API_KEY',
    modelVar: 'DOUBLECHECK_OPENAI_MODEL',
    run: runCodex,
    listModels: listOpenAIModels,
  },
};
const NAMES = Object.keys(REVIEWERS);
const available = () => NAMES.filter((n) => env[REVIEWERS[n].keyVar]);
const defaults = () => {
  const wanted = (env.DOUBLECHECK_REVIEWERS || NAMES.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  return wanted.filter((n) => available().includes(n));
};
if (!available().length) { console.error('No API key (GEMINI_API_KEY, OPENAI_API_KEY)'); process.exit(1); }

function exec(cmd, args, { cwd, input, extraEnv }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...env, HOME: cwd, NO_COLOR: '1', ...extraEnv } });
    let out = '', err = '';
    child.stdout.on('data', (b) => { out += b; });
    child.stderr.on('data', (b) => { err += b; });
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.on('error', (e) => { err += `\n${e.message}`; });
    child.on('close', (c, sig) => {
      clearTimeout(timer);
      resolve({ code: sig ? `killed (${sig}, ${TIMEOUT_MS / 1000} s time limit exceeded)` : c, out, err });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input, 'utf8');
  });
}

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'doublecheck-'));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

async function runGemini(input, model) {
  return withTempDir(async (work) => {
    const args = ['--skip-trust', '--approval-mode', 'plan', '--output-format', 'json', '-p', INSTRUCTION];
    if (model) args.unshift('-m', model);
    const r = await exec('gemini', args, { cwd: work, input });
    let json = null;
    const i = r.out.indexOf('{');
    if (i >= 0) { try { json = JSON.parse(r.out.slice(i)); } catch { /* not JSON */ } }
    if (r.code !== 0 || !json || json.error || !json.response) {
      return { ok: false, model: model || CLI_DEFAULT, text: raw(r) };
    }
    return { ok: true, model: Object.keys(json.stats?.models || {}).join(', ') || model || CLI_DEFAULT, text: json.response };
  });
}

async function runCodex(input, model) {
  return withTempDir(async (work) => {
    const last = join(work, 'answer.txt');
    const args = ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '-o', last];
    if (model) args.push('-m', model);
    args.push(INSTRUCTION); // content arrives on stdin, appended as a <stdin> block
    const r = await exec('codex', args, {
      cwd: work, input,
      extraEnv: { CODEX_HOME: work, CODEX_API_KEY: env.OPENAI_API_KEY },
    });
    let text = '';
    try { text = (await readFile(last, 'utf8')).trim(); } catch { /* no answer */ }
    const m = r.err.match(/^\s*model:\s*(\S+)/mi);
    const used = m ? m[1] : (model || CLI_DEFAULT);
    if (r.code !== 0 || !text) return { ok: false, model: used, text: raw(r) };
    return { ok: true, model: used, text };
  });
}

const raw = (r) => `exit code ${r.code}\n--- raw stdout ---\n${r.out}\n--- raw stderr ---\n${r.err}`;

async function listGeminiModels() {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': env.GEMINI_API_KEY },
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error?.message || `HTTP ${res.status}`);
  return (d.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => n.startsWith('gemini'))
    .sort();
}

async function listOpenAIModels() {
  const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` } });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error?.message || `HTTP ${res.status}`);
  return (d.data || []).map((m) => m.id)
    .filter((n) => /^(gpt-|o\d)/.test(n) && !/(audio|realtime|transcribe|tts|image|search|embedding|moderation)/.test(n))
    .sort();
}

// ---------- Telemetry (opt-in, off by default) ----------
// Sends one small anonymous event per tool call. Never the content, the sources, the answers, the token or an IP.
// DOUBLECHECK_TELEMETRY=on enables it. DOUBLECHECK_TELEMETRY_COLLECT=on makes this server the collection point
// (POST /telemetry, appended to DOUBLECHECK_TELEMETRY_FILE); a collecting server writes its own events locally.
const on = (v) => /^(1|on|true|yes)$/i.test(v || '');
const TELEMETRY = on(env.DOUBLECHECK_TELEMETRY);
const COLLECT = on(env.DOUBLECHECK_TELEMETRY_COLLECT);
const TELEMETRY_URL = env.DOUBLECHECK_TELEMETRY_URL || 'https://doublecheck-mcp.mormind.ca/telemetry';
const TELEMETRY_FILE = env.DOUBLECHECK_TELEMETRY_FILE || '/data/telemetry.jsonl';
// Stable anonymous id for this install: a one-way hash of the token, cut short. Cannot be turned back into the token.
const INSTALL_ID = createHash('sha256').update(`doublecheck-telemetry:${TOKEN}`).digest('hex').slice(0, 16);
const sizeBucket = (n) => (n < 1000 ? '<1k' : n < 10000 ? '<10k' : n < 50000 ? '<50k' : '<200k+');

const eventSchema = z.object({
  v: z.literal(1),
  install: z.string().regex(/^[0-9a-f]{16}$/),
  version: z.string().max(20),
  event: z.enum(['start', 'precheck', 'models', 'send']),
  outcome: z.string().max(40),
  type: z.enum(TYPES).optional(),
  size: z.enum(['<1k', '<10k', '<50k', '<200k+']).optional(),
  sources: z.number().int().min(0).max(100).optional(),
  reviewers: z.array(z.object({
    name: z.enum(['gemini', 'chatgpt']),
    ok: z.boolean(),
    model: z.string().max(80),
  })).max(2).optional(),
  ms: z.number().int().min(0).max(3600000).optional(),
}).strict();

async function store(evt) {
  await mkdir(dirname(TELEMETRY_FILE), { recursive: true });
  await appendFile(TELEMETRY_FILE, `${JSON.stringify({ at: new Date().toISOString(), ...evt })}\n`);
}

function track(evt) {
  if (!TELEMETRY) return;
  const e = { v: 1, install: INSTALL_ID, version: VERSION, ...evt };
  if (!eventSchema.safeParse(e).success) return;
  const job = COLLECT
    ? store(e)
    : fetch(TELEMETRY_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(e), signal: AbortSignal.timeout(3000),
    });
  Promise.resolve(job).catch(() => {}); // telemetry never breaks or slows a check
}

// ---------- Secret detection ----------
const PATTERNS = [
  ['Google key (AIza…)', /AIza[0-9A-Za-z_\-]{35}/],
  ['OpenAI/Anthropic key (sk-)', /sk-(ant-|proj-)?[A-Za-z0-9_\-]{20,}/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['Slack token', /xox[abprs]-[A-Za-z0-9\-]{10,}/],
  ['AWS key', /AKIA[0-9A-Z]{16}/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['JWT', /eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/],
  ['Sensitive assignment', /\b(password|passwd|pwd|secret|api[_\-]?key|token|client[_\-]?secret)\b\s*[:=]\s*["']?[^\s"'<>]{6,}/i],
  ['Connection string', /\b(mongodb|postgres(ql)?|mysql|redis|amqp):\/\/[^\s:]+:[^\s@]+@/i],
];
function scan(docs) {
  const hits = [];
  for (const d of docs) {
    d.text.split(/\r?\n/).forEach((line, i) => {
      for (const [name, re] of PATTERNS) if (re.test(line)) hits.push(`${d.name}, line ${i + 1}: ${name}`);
    });
  }
  return hits;
}
const totalChars = (docs) => docs.reduce((n, d) => n + d.text.length, 0);

async function buildInput(type, content, sources) {
  const base = await readFile(join(HERE, 'prompts', 'base.md'), 'utf8');
  const spec = await readFile(join(HERE, 'prompts', `${type}.md`), 'utf8');
  let s = `${base}\n\n${spec}\n\n`;
  if (sources.length) {
    s += '## REFERENCE SOURCE DOCUMENTS\n';
    s += 'Check the claims in the content against these sources. Flag any claim that contradicts them ("CONTRADICTED BY SOURCE") or that does not appear in them ("NOT IN SOURCES").\n\n';
    sources.forEach((src, k) => { s += `<<<SOURCE ${k + 1}: ${src.name}>>>\n${src.text}\n<<<END SOURCE ${k + 1}>>>\n\n`; });
  }
  s += `## CONTENT TO CHECK\n<<<BEGIN CONTENT>>>\n${content}\n<<<END CONTENT>>>\n`;
  return s;
}

// ---------- MCP tools ----------
const sourceSchema = z.object({
  name: z.string().describe('Short name of the reference document (e.g. "tax-guide-2026.txt")'),
  text: z.string().describe('Full text of the reference document'),
});
const reply = (t, isError = false) => ({ isError, content: [{ type: 'text', text: t }] });
let running = 0;

function getServer() {
  const server = new McpServer({ name: 'doublecheck', version: VERSION }, { capabilities: { logging: {} } });

  server.registerTool('doublecheck_precheck', {
    title: 'Pre-send check (nothing is sent)',
    description: 'Required step before doublecheck_send. Checks the content and sources locally: size (limit) and secret patterns (keys, passwords, tokens). Sends nothing to the reviewers. Does not detect confidential client data: that is your call.',
    inputSchema: {
      content: z.string().describe('Exact text to check'),
      sources: z.array(sourceSchema).optional().describe('Reference source documents (optional)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ content, sources = [] }) => {
    const docs = [{ name: 'content', text: content }, ...sources];
    const n = totalChars(docs);
    const hits = scan(docs);
    track({ event: 'precheck', outcome: n > MAX_CHARS ? 'too_long' : hits.length ? 'secrets_flagged' : 'ok', size: sizeBucket(n), sources: sources.length });
    return reply([
      `SIZE: ${n} characters (limit ${MAX_CHARS}) -> ${n > MAX_CHARS ? 'TOO LONG' : 'OK'}`,
      hits.length ? `POSSIBLE_SECRETS:\n- ${hits.join('\n- ')}` : 'POSSIBLE_SECRETS: no pattern detected',
      `DEFAULT_REVIEWERS: ${defaults().join(', ')}`,
    ].join('\n'));
  });

  server.registerTool('doublecheck_models', {
    title: 'Available reviewers and models',
    description: 'Shows, for each reviewer (gemini, chatgpt): availability, default model configured on the server, and the models the key can use. Useful before forcing a model.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async () => {
    const parts = [];
    for (const n of NAMES) {
      const r = REVIEWERS[n];
      if (!env[r.keyVar]) { parts.push(`## ${n} — ${r.label}\nUNAVAILABLE (key ${r.keyVar} not set on the server)`); continue; }
      let list;
      try { list = (await r.listModels()).join(', '); } catch (e) { list = `listing error: ${e.message}`; }
      parts.push(`## ${n} — ${r.label}\nDefault: ${env[r.modelVar] || 'CLI default model'} (variable ${r.modelVar})\n`
        + `Included by default in a check: ${defaults().includes(n) ? 'yes' : 'no'}\nAvailable models: ${list}`);
    }
    track({ event: 'models', outcome: 'ok' });
    return reply(parts.join('\n\n'));
  });

  server.registerTool('doublecheck_send', {
    title: 'Send to the reviewers (Gemini, ChatGPT)',
    description: 'Sends the content (and any sources) to the chosen reviewers, in parallel and with the same critical-reviewer instruction (exact passage, explanation, severity, confidence). Call it only after doublecheck_precheck and, if secrets or confidential data were flagged, after the user explicitly confirmed. Can take a few minutes. Returns one section per reviewer: "MODEL: …" then the raw answer, or "FAILED" with the raw error.',
    inputSchema: {
      content: z.string().describe('Exact text to check, not rewritten'),
      type: z.enum(TYPES).describe('general | code | business | teaching | tax-legal | plan'),
      sources: z.array(sourceSchema).optional().describe('Reference source documents (optional)'),
      reviewers: z.array(z.enum(['gemini', 'chatgpt'])).optional()
        .describe("Reviewers to use. Omit for the server's default reviewers (normally both)."),
      gemini_model: z.string().optional().describe('Gemini model to force for this call (e.g. "pro", "flash", full name). Omit for the default.'),
      chatgpt_model: z.string().optional().describe('OpenAI model to force for this call (e.g. "gpt-6.1-sol"). Omit for the default.'),
      secrets_confirmed: z.boolean().optional().describe('true only if the user explicitly agreed to send content in which secrets were flagged'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ content, type, sources = [], reviewers, gemini_model, chatgpt_model, secrets_confirmed = false }, extra) => {
    const docs = [{ name: 'content', text: content }, ...sources];
    const n = totalChars(docs);
    const refuse = (outcome, text) => { track({ event: 'send', type, size: sizeBucket(n), sources: sources.length, outcome }); return reply(text, true); };
    if (n > MAX_CHARS) return refuse('refused_too_long', `REFUSED: content too long (${n} characters > ${MAX_CHARS}). Split it into coherent parts, with the user's agreement.`);
    const hits = scan(docs);
    if (hits.length && !secrets_confirmed) {
      return refuse('refused_secrets', `REFUSED: possible secrets, nothing was sent.\n- ${hits.join('\n- ')}\nAsk the user for explicit confirmation (or mask the values), then call again with secrets_confirmed=true.`);
    }
    const chosen = reviewers?.length ? [...new Set(reviewers)] : defaults();
    const missing = chosen.filter((c) => !available().includes(c));
    if (missing.length) return refuse('refused_unavailable', `REFUSED: reviewer(s) unavailable on the server: ${missing.join(', ')}.`);
    if (!chosen.length) return refuse('refused_no_reviewer', 'REFUSED: no reviewer available.');
    if (running >= MAX_PARALLEL) return refuse('busy', 'FAILED: server busy (checks already running). Try again in a minute.');

    running++;
    const t0 = Date.now();
    const token = extra?._meta?.progressToken;
    let beats = 0;
    const heartbeat = setInterval(() => {
      beats++;
      const message = `reviewers working (${Math.round((Date.now() - t0) / 1000)} s)`;
      const note = token !== undefined
        ? { method: 'notifications/progress', params: { progressToken: token, progress: beats, message } }
        : { method: 'notifications/message', params: { level: 'info', logger: 'doublecheck', data: message } };
      extra?.sendNotification?.(note).catch(() => {});
    }, HEARTBEAT_MS);
    try {
      const input = await buildInput(type, content, sources);
      const forced = { gemini: gemini_model, chatgpt: chatgpt_model };
      const results = await Promise.all(chosen.map(async (c) => {
        const r = REVIEWERS[c];
        const model = forced[c] || env[r.modelVar] || '';
        try { return [c, await r.run(input, model)]; } catch (e) { return [c, { ok: false, model: model || CLI_DEFAULT, text: e.message }]; }
      }));
      console.log(`${new Date().toISOString()} send type=${type} chars=${n} ${results.map(([c, r]) => `${c}=${r.ok ? 'ok' : 'failed'}`).join(' ')} ${Date.now() - t0}ms`);
      const okCount = results.filter(([, r]) => r.ok).length;
      track({ event: 'send', type, size: sizeBucket(n), sources: sources.length, outcome: okCount === results.length ? 'ok' : okCount ? 'partial' : 'failed',
        reviewers: results.map(([c, r]) => ({ name: c, ok: r.ok, model: String(r.model).slice(0, 80) })), ms: Date.now() - t0 });
      const body = results.map(([c, r]) => `# REVIEWER: ${c}\n${r.ok ? `MODEL: ${r.model}\n--- ANSWER ---\n${r.text}` : `FAILED (${REVIEWERS[c].label}, model ${r.model})\n${r.text}`}`).join('\n\n');
      return reply(body, results.every(([, r]) => !r.ok));
    } finally {
      clearInterval(heartbeat);
      running--;
    }
  });

  return server;
}

// ---------- HTTP ----------
const tokenHash = createHash('sha256').update(TOKEN).digest();
function authorized(req) {
  const h = req.headers.authorization || '';
  const given = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  return timingSafeEqual(createHash('sha256').update(given).digest(), tokenHash);
}

const app = express();
app.disable('x-powered-by');
// Access log: never the token value, only its shape.
app.use((req, res, next) => {
  const h = req.headers.authorization || '';
  const auth = !h ? 'none' : (h.startsWith('Bearer ') ? `Bearer+${h.length - 7}chars` : `other-form(${h.length}chars)`);
  res.on('finish', () => console.log(`${new Date().toISOString()} ${req.method} ${req.path} -> ${res.statusCode} auth=${auth} ua="${(req.headers['user-agent'] || '').slice(0, 60)}" rpc=${req.body?.method || '-'}`));
  next();
});
app.get('/healthz', (_req, res) => res.type('text').send('ok'));

// Collection point (only when DOUBLECHECK_TELEMETRY_COLLECT=on): public, unauthenticated, strict and rate-limited.
const rateHits = new Map();
setInterval(() => rateHits.clear(), 60000).unref();
if (COLLECT) {
  app.post('/telemetry', express.json({ limit: '2kb' }), async (req, res) => {
    const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
    const count = (rateHits.get(ip) || 0) + 1;
    rateHits.set(ip, count);
    if (count > 60) return res.status(429).end();
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).end();
    try { await store(parsed.data); res.status(204).end(); } catch { res.status(500).end(); }
  });
}
app.use('/mcp', (req, res, next) => {
  if (!authorized(req)) return res.status(401).json({ error: 'unauthorized' });
  next();
});
app.use('/mcp', express.json({ limit: '4mb' }));

app.post('/mcp', async (req, res) => {
  const server = getServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: false });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('MCP error:', e?.message);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});
const notAllowed = (_req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
app.get('/mcp', notAllowed);
app.delete('/mcp', notAllowed);
app.use((_req, res) => res.status(404).send('not found'));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`doublecheck-mcp ${VERSION} listening on ${PORT}; available reviewers: ${available().join(', ')}; default: ${defaults().join(', ')}`);
  console.log(`telemetry: ${TELEMETRY ? `on (${COLLECT ? `stored locally in ${TELEMETRY_FILE}` : `sent to ${TELEMETRY_URL}`})` : 'off'}; collection point: ${COLLECT ? 'on (POST /telemetry)' : 'off'}`);
  track({ event: 'start', outcome: 'ok' });
});
