// Serves dist/ (wrangler.jsonc). Runs before every asset, so it also sets the headers a _headers file would:
// Cloudflare does not apply _headers to responses that pass through a Worker.
// AI agents get each page's Markdown copy (index.md): when they ask with `Accept: text/markdown`,
// when their User-Agent names a known AI fetcher, or when they add .md to a page URL (/clients/codex.md).
import { serveMcp } from './mcp.js';

// The canonical host, also for copies served from the workers.dev address
const SITE = 'https://mcpclients.dev';
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
// Data other sites may fetch from the browser: badges in READMEs, the JSON, the feeds (site-wide and per feature), the text copies
const OPEN = /^\/(badges\/.*|data\.json|((features\/[\w-]+\/)?changelog|changelog\/[\w-]+)\.(json|xml)|llms(-full)?\.txt|sitemap\.md|(.*\/)?index\.md)$/;
// AI crawlers and fetchers that read text. Search engine crawlers (Googlebot, Bingbot) are not on the list and get HTML.
const AGENT_UA = /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|GPTBot|ChatGPT-User|OAI-SearchBot|PerplexityBot|Perplexity-User|CCBot|cohere-ai|Meta-ExternalAgent|Amazonbot|DuckAssistBot|MistralAI-User/i;

// The security headers every response carries, the MCP endpoints included
function harden(res, pathname) {
  const h = res.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // An SVG opened on its own runs as a page of this origin: sandboxed, it can never run script
  h.set('Content-Security-Policy', pathname.endsWith('.svg') ? `${CSP}; sandbox` : CSP);
  h.set('Strict-Transport-Security', 'max-age=63072000');
  h.set('X-Frame-Options', 'DENY');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // https on the domain only, so wrangler dev keeps working over http on localhost
    if (url.protocol === 'http:' && /(^|\.)mcpclients\.dev$/.test(url.hostname)) { url.protocol = 'https:'; return Response.redirect(url.toString(), 301); }
    const local = `/${url.pathname.replace(/^\/+/, '')}`; // never //host, which would point at another site
    if (/^\/(mcp(\/server-card)?|\.well-known\/ai-catalog\.json)$/.test(local)) return harden(await serveMcp(request, env, local), local);
    const isPage = url.pathname.endsWith('/');
    const markdown = isPage && (/\btext\/markdown\b/.test(request.headers.get('Accept') || '') || AGENT_UA.test(request.headers.get('User-Agent') || ''));
    // /clients/codex.md is the copy of /clients/codex/; index.md and sitemap.md are real files
    const shortMd = url.pathname.match(/^\/(.+)\.md$/);
    const target = markdown ? `${local}index.md` : shortMd && !/(^|\/)index$|^sitemap$/.test(shortMd[1]) ? `/${shortMd[1]}/index.md` : null;
    // Rebuilt from the origin, so a path like //other.host/ cannot turn into another host
    const asset = await env.ASSETS.fetch(target ? new Request(new URL(target, url.origin), request) : request);
    // Cloudflare adds a page's trailing slash with a 307; made permanent so the slash URL is the one indexed. Only that
    // redirect: the asset layer also strips slashes (/index/ to /index), and redirecting those back would loop
    const to = asset.status === 307 && asset.headers.get('Location');
    if (to && new URL(to, url).href === `${url.origin}${local}/${url.search}`) return Response.redirect(new URL(to, url).href, 301);
    const res = harden(new Response(asset.body, asset), url.pathname);
    const h = res.headers;
    if (asset.ok && (target || url.pathname.endsWith('.md'))) {
      h.set('Content-Type', 'text/markdown; charset=utf-8');
      // A Markdown copy points search engines at its HTML page, so the two are never indexed as duplicates
      const page = target ? target.replace(/index\.md$/, '') : url.pathname.replace(/(^|\/)index\.md$/, '$1');
      if (page.endsWith('/')) h.set('Link', `<${SITE}${page}>; rel="canonical"`);
    }
    if (isPage) {
      h.append('Vary', 'Accept, User-Agent');
      if (asset.ok && !markdown) h.set('Link', `<${local}index.md>; rel="alternate"; type="text/markdown"`);
    }
    // style.css and app.js carry a content hash in ?v=, fonts never change
    const hashed = (/^\/(style\.css|app\.js)$/.test(url.pathname) && url.searchParams.has('v')) || url.pathname.startsWith('/assets/fonts/');
    if (asset.ok && hashed) h.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (asset.ok && (OPEN.test(url.pathname) || target)) {
      h.set('Access-Control-Allow-Origin', '*');
      h.set('Cache-Control', 'public, max-age=3600');
    }
    return res;
  },
};
