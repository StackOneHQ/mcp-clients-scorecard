// The scorecard as a read-only MCP server at /mcp, answering from the same data.json the site publishes.
// createMcpHandler serves 2026-07-28 clients (server/discover, no initialize) and 2025-era clients (initialize,
// stateless) from one stateless endpoint, so no session or storage outlives a request.
import { McpServer, SUPPORTED_PROTOCOL_VERSIONS, createMcpHandler } from '@modelcontextprotocol/server';
import * as z from 'zod';

const SITE = 'https://mcpclients.dev';
const NAME = 'dev.mcpclients/scorecard';
const TITLE = 'MCP Clients Scorecard';
const ABOUT = 'Which MCP clients support which MCP features, with a linked, dated source for every answer.';
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TIERS = ['S', 'A', 'B', 'C', 'D'];
const WORD = { y: 'yes', p: 'partial', n: 'no', na: 'not applicable' };
const MAX_BODY = 64 * 1024; // the largest request is a compare of a few client names
// The 2026-07-28 revision is served by the modern leg, which the SDK's list of initialize-era versions leaves out
const VERSIONS = ['2026-07-28', ...SUPPORTED_PROTOCOL_VERSIONS];
const HOUR = { ttlMs: 3_600_000, cacheScope: 'public' };

// Read once per isolate: data.json only changes with a deploy, which starts new isolates
let loading = null;
function load(env) {
  loading ??= env.ASSETS.fetch(new Request(`${SITE}/data.json`)).then(r => {
    if (!r.ok) throw new Error(`data.json answered HTTP ${r.status}`);
    return r.json();
  }).catch(e => { loading = null; throw e; });
  return loading;
}

// The protocol cell holds a version: the current spec counts as yes, one version behind as partial, an older one as
// no, and 'not published' as unknown, which the site leaves ungraded too
function mark(d, key, cell) {
  if (key !== 'protocol') return cell.value;
  const i = d.spec_versions.indexOf(cell.value);
  return ['y', 'p'][i] ?? (i > 1 ? 'n' : 'unknown');
}
const shown = (key, cell) => key === 'protocol' ? cell.value : WORD[cell.value];
// A cell's verdict is its summary, else the first line of its evidence
const verdict = cell => cell.summary ?? cell.evidence.split('\n')[0];

// An exact name or slug, else the one client whose name or slug contains the query; several matches are an error
function findClient(d, q) {
  const k = q.trim().toLowerCase();
  const exact = d.clients.find(c => c.slug === k || c.name.toLowerCase() === k);
  if (exact) return { client: exact };
  const hits = k ? d.clients.filter(c => c.name.toLowerCase().includes(k) || c.slug.includes(k.replace(/\s+/g, '-'))) : [];
  if (hits.length === 1) return { client: hits[0] };
  const list = (hits.length ? hits : d.clients).map(c => c.slug).join(', ');
  return { error: { isError: true, ...text(`${hits.length ? `"${q}" matches several clients` : `No client matches "${q}"`}. Use one of: ${list}`) } };
}
const text = s => ({ content: [{ type: 'text', text: s }] });

function server(d) {
  const features = d.features.map(f => f.id);
  const label = Object.fromEntries(d.features.map(f => [f.id, f.label]));
  const s = new McpServer({ name: NAME, title: TITLE, version: d.as_of, websiteUrl: SITE }, {
    capabilities: { tools: { listChanged: false } },
    cacheHints: { 'server/discover': HOUR, 'tools/list': HOUR },
    instructions: `${ABOUT} ${d.clients.length} clients and ${features.length} features, checked weekly; data as of ${d.as_of}. Cite the page and source links in your answer.`,
  });

  s.registerTool('list_features', {
    title: 'List the features the scorecard checks',
    description: 'Every MCP feature the scorecard checks for each client, with its id (for the other tools), definition and how many clients support it.',
    annotations: READ_ONLY,
  }, async () => text(d.features.map(f => {
    const n = v => d.clients.filter(c => mark(d, f.id, c.cells[f.id]) === v).length;
    const counts = [['yes', 'y'], ['partial', 'p'], ['no', 'n'], ['not applicable', 'na'], ['not published', 'unknown']]
      .map(([word, v]) => [word, n(v)]).filter(([, k], i) => i < 3 || k).map(([word, k]) => `${word}: ${k}`).join(', ');
    // The site gives every feature a page except the spec version
    const page = f.id === 'protocol' ? '' : ` Page: ${SITE}/features/${f.id}/`;
    return `## ${f.label} (\`${f.id}\`)\n\n${f.definition}\n\n${counts} (of ${d.clients.length} clients). Defined by: ${f.ref}, ${f.url}.${page}`;
  }).join('\n\n')));

  s.registerTool('find_clients', {
    title: 'Find clients that support a feature',
    description: 'MCP clients that support a feature, best tier first, each with the evidence verdict and its page. For `protocol`, yes means the client negotiates the current spec and partial one version behind.',
    inputSchema: z.object({
      feature: z.enum(features).describe('Feature id, from list_features'),
      support: z.enum(['yes', 'partial', 'yes_or_partial', 'no', 'not_applicable']).default('yes').describe('not_applicable is MCP Apps on terminal CLIs'),
      group: z.enum(['cli', 'app']).optional().describe('cli for terminal agents, app for desktop, IDE and web apps'),
    }),
    annotations: READ_ONLY,
  }, async ({ feature, support, group }) => {
    const want = { yes: ['y'], partial: ['p'], yes_or_partial: ['y', 'p'], no: ['n'], not_applicable: ['na'] }[support];
    const hits = d.clients.filter(c => (!group || c.group === group) && want.includes(mark(d, feature, c.cells[feature])))
      .sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
    if (!hits.length) return text(`No ${group ? `${group} ` : ''}client matches ${support} for ${label[feature]}.`);
    return text([`${hits.length} clients, ${support.replace(/_/g, ' ')} for ${label[feature]} (data as of ${d.as_of}):`, '',
      ...hits.map(c => `- **${c.name}** (${c.tier} tier, ${c.group}): ${shown(feature, c.cells[feature])}. ${verdict(c.cells[feature])} ${c.url}`)].join('\n'));
  });

  s.registerTool('get_client', {
    title: 'Get one client\'s scorecard',
    description: 'One MCP client\'s tier and every feature cell with its full evidence, source link and the date it was checked.',
    inputSchema: z.object({ client: z.string().max(100).describe('Client name or slug, for example "Claude Code" or "vs-code"') }),
    annotations: READ_ONLY,
  }, async ({ client }) => {
    const { client: c, error } = findClient(d, client);
    if (error) return error;
    return text([`# ${c.name}: ${c.tier} tier`, '', `Version checked: ${c.version_checked ?? 'unknown'}. MCP bugs fixed: ${c.mcp_bugs_fixed_text}. Page: ${c.url}`,
      ...d.features.flatMap(f => { const cell = c.cells[f.id]; return ['', `## ${f.label}: ${shown(f.id, cell)}`, '', cell.evidence, '', `Source: ${cell.source} (checked ${cell.checked})`]; })].join('\n'));
  });

  s.registerTool('compare_clients', {
    title: 'Compare clients side by side',
    description: 'A table of two to six MCP clients, feature by feature, with their tiers.',
    inputSchema: z.object({ clients: z.array(z.string().max(100)).min(2).max(6).describe('Client names or slugs') }),
    annotations: READ_ONLY,
  }, async ({ clients }) => {
    const found = clients.map(q => findClient(d, q));
    const bad = found.find(f => f.error);
    if (bad) return bad.error;
    const cs = found.map(f => f.client);
    return text([`| Feature | ${cs.map(c => c.name).join(' | ')} |`, `|---|${cs.map(() => '---|').join('')}`, `| Tier | ${cs.map(c => c.tier).join(' | ')} |`,
      ...d.features.map(f => `| ${f.label} | ${cs.map(c => shown(f.id, c.cells[f.id])).join(' | ')} |`), '',
      `Evidence for every cell: ${cs.map(c => c.url).join(' ')} (data as of ${d.as_of})`].join('\n'));
  });
  return s;
}

let handler = null;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Access-Control-Max-Age': '86400' };

function json(body, type, request, tag) {
  const etag = `W/"${tag}"`;
  const headers = { ...CORS, 'Content-Type': type, 'Cache-Control': 'public, max-age=3600', ETag: etag };
  // If-None-Match uses the weak comparison: a list of tags, with or without W/, or *
  const match = (request.headers.get('If-None-Match') ?? '').split(',').map(t => t.trim().replace(/^W\//, ''));
  if (match.includes('*') || match.includes(`"${tag}"`)) return new Response(null, { status: 304, headers });
  return new Response(JSON.stringify(body, null, 2), { headers });
}

// The server card, at the location the server card extension reserves: <MCP endpoint>/server-card
export function card(d) {
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: NAME, title: TITLE, version: d.as_of, description: 'Which MCP clients support which MCP features, with sources',
    websiteUrl: SITE, repository: { url: d.source, source: 'github' },
    icons: [{ src: `${SITE}/favicon.svg`, mimeType: 'image/svg+xml' }],
    remotes: [{ type: 'streamable-http', url: `${SITE}/mcp`, supportedProtocolVersions: VERSIONS }],
  };
}

export async function serveMcp(request, env, path) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (path === '/.well-known/ai-catalog.json') {
    return json({ specVersion: '1.0', entries: [{ identifier: 'urn:air:mcpclients.dev:mcp:scorecard', type: 'application/mcp-server-card+json', url: `${SITE}/mcp/server-card` }] }, 'application/ai-catalog+json', request, 'catalog-1');
  }
  const d = await load(env);
  if (path === '/mcp/server-card') return json(card(d), 'application/mcp-server-card+json', request, d.as_of);
  handler ??= createMcpHandler(async () => server(await load(env)), { maxRequestBodySize: MAX_BODY });
  const res = await handler.fetch(request);
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
}
