// Tells the IndexNow engines (https://www.indexnow.org) which pages to recrawl; build.yml's live job runs it after a
// deploy. The key is public by design: the engines check the site serves it at keyLocation.
import { pathToFileURL } from 'node:url';

export const KEY = '9b2c1b58af7d62c6f4512b4e6d0c9a60';
const SITE = 'https://mcpclients.dev';
const MAX_URLS = 10000; // IndexNow's per-request limit
const MAX_BYTES = 5_000_000;

// Every sitemap URL on this host. A deploy can change any page's HTML (a template, the copy), and lastmod only moves
// with the data, so every page is resubmitted rather than only the recently dated ones
export function sitemapUrls(xml) {
  const urls = [];
  // Split on the closing tag, not a lazy regex: an unclosed <url> would make the regex rescan to the end each time
  for (const chunk of xml.slice(0, MAX_BYTES).split('</url>').slice(0, -1)) {
    const loc = chunk.slice(chunk.lastIndexOf('<url>') + 1).match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (loc?.startsWith(`${SITE}/`)) urls.push(loc);
  }
  return urls.slice(0, MAX_URLS);
}

// The body as text, stopping at MAX_BYTES so a huge response never fills memory
export async function cappedText(res) {
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    parts.push(r.value);
    size += r.value.length;
    if (size >= MAX_BYTES) { await reader.cancel(); break; }
  }
  return Buffer.concat(parts, Math.min(size, MAX_BYTES)).toString('utf8');
}

// The sitemap from the site, or from the same Worker on workers.dev when the site's zone answers 403 to this runner
// (build.yml sets WORKER_URL). Its URLs name mcpclients.dev either way
export async function fetchSitemap(origins = [SITE, process.env.WORKER_URL].filter(Boolean)) {
  let res;
  for (const origin of origins) {
    res = await fetch(`${origin}/sitemap.xml`, { signal: AbortSignal.timeout(15000) });
    if (res.status !== 403) break;
  }
  if (!res.ok) throw new Error(`sitemap answered HTTP ${res.status}`);
  return cappedText(res);
}

async function ping() {
  const xml = await fetchSitemap();
  const urlList = sitemapUrls(xml);
  const out = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
    signal: AbortSignal.timeout(15000),
  });
  console.log(`IndexNow: HTTP ${out.status} for ${urlList.length} URL(s)`);
  if (!out.ok) throw new Error(`IndexNow answered ${out.status}: ${(await cappedText(out)).slice(0, 300)}`);
}

// Escaped like @actions/core does, so a newline in a remote error body cannot start a workflow command of its own
export const warning = msg => `::warning::${String(msg).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`;

// A failed ping is reported as a warning and never fails the job: the deploy itself is already checked
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await ping().catch(e => console.log(warning(e.message)));
