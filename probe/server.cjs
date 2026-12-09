// A one-tool MCP server that logs every request it receives, with the client capabilities each one declares.
// Built on the official SDK, which answers both the 2026-07-28 server/discover handshake and the older initialize.
// It also serves one skill through the Skills extension, so a client that loads skills from servers shows it by calling skills/list.
// Usage: node server.cjs <label>   (log path from PROBE_LOG, default ./probe.log)
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/server');
const { StdioServerTransport, serveStdio } = require('@modelcontextprotocol/server/stdio');

const label = process.argv[2] || 'unknown';
const LOG = process.env.PROBE_LOG || path.join(process.cwd(), 'probe.log');
const log = o => fs.appendFileSync(LOG, JSON.stringify({ label, pid: process.pid, at: new Date().toISOString(), ...o }) + '\n');

// initialize carries params.capabilities; from 2026-07-28 every request, server/discover included, carries them in _meta.
const CAPS_META_KEY = 'io.modelcontextprotocol/clientCapabilities';
const declared = p => p?.capabilities ?? p?._meta?.[CAPS_META_KEY];

// The SDK has no server-side skills handler yet, so skills/list and skills/get are answered here, in the shape its client schemas check
const EXT_SKILLS = 'io.modelcontextprotocol/skills';
const SKILL_URI = 'skill://probe-skill/SKILL.md';
const SKILL_MD = '---\nname: probe-skill\ndescription: Use when asked for the probe word.\n---\nThe probe word is pong.\n';
const SKILL = {
  uri: SKILL_URI,
  frontmatter: { name: 'probe-skill', description: 'Use when asked for the probe word.' },
  resources: [{ uri: SKILL_URI, digest: `sha256:${crypto.createHash('sha256').update(SKILL_MD).digest('hex')}`, size: Buffer.byteLength(SKILL_MD) }],
};
const CACHE = { ttlMs: 60000, cacheScope: 'public' };
const SKILL_REPLIES = {
  'skills/list': () => ({ resultType: 'complete', ...CACHE, skills: [SKILL] }),
  'skills/get': () => ({ resultType: 'complete', ...CACHE, skill: SKILL }),
};

let server;
let firstListId;
let listed = false;
let added = 0;
// Registering a tool on a connected server sends the tools list-changed notification, always after the client's first list.
// On 2026-07-28 serveStdio delivers it only on a subscriptions/listen stream that opted in, so the first stream that asks for it gets one too.
const addTool = () => {
  added += 1;
  server.registerTool(`ping_${added}`, { description: 'Returns pong, added mid-session' }, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
};

const transport = new StdioServerTransport();
let handler;
Object.defineProperty(transport, 'onmessage', {
  get: () => handler,
  set(fn) {
    handler = (msg, ...rest) => {
      if (msg.method) log({ method: msg.method, params: msg.params, capabilities: declared(msg.params) });
      if (msg.method === 'tools/list' && !listed) firstListId = msg.id;
      if (Object.hasOwn(SKILL_REPLIES, msg.method)) return send({ jsonrpc: '2.0', id: msg.id, result: SKILL_REPLIES[msg.method]() });
      return fn(msg, ...rest);
    };
  },
});
const send = transport.send.bind(transport);
transport.send = async (msg, ...rest) => {
  if (msg.result && (msg.result.protocolVersion || msg.result.supportedVersions)) log({ reply: msg.result.protocolVersion || msg.result.supportedVersions });
  if (msg.error) log({ error: msg.error });
  await send(msg, ...rest);
  if (msg.method) log({ sent: msg.method, params: msg.params });
  if (!listed && 'result' in msg && msg.id === firstListId) {
    listed = true;
    addTool();
  } else if (added === 1 && msg.method === 'notifications/subscriptions/acknowledged' && msg.params?.notifications?.toolsListChanged) addTool();
};

serveStdio(() => {
  server = new McpServer({ name: 'probe', version: '0.1.0' }, { capabilities: { tools: { listChanged: true }, resources: {}, extensions: { [EXT_SKILLS]: {} } } });
  server.registerTool('ping', { description: 'Returns pong' }, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
  server.registerResource('probe-skill', SKILL_URI, { mimeType: 'text/markdown' }, async () => ({ contents: [{ uri: SKILL_URI, mimeType: 'text/markdown', text: SKILL_MD }] }));
  return server;
}, { transport });
