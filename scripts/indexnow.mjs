// Tells the IndexNow engines (https://www.indexnow.org) which pages to recrawl; build.yml's live job runs it after a
// deploy. The key is public by design: the engines check the site serves it at keyLocation.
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = await fetch(`${SITE}/sitemap.xml`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`sitemap: HTTP ${res.status}`);
  const urlList = sitemapUrls(await cappedText(res));
  const ping = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
    signal: AbortSignal.timeout(15000),
  });
  console.log(`IndexNow: HTTP ${ping.status} for ${urlList.length} URL(s)`);
  if (!ping.ok) console.log(`::warning::IndexNow answered ${ping.status}: ${(await cappedText(ping)).slice(0, 300)}`);
}
