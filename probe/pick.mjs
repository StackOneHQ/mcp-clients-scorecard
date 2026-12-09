// Pick the release of each CLI in probe/clients.json that the probe may install, and print one <package>@<version> per line.
// A package that fails a check is left out and named on stderr, so the probe runs the others and a person looks at it.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const STABLE = /^\d+\.\d+\.\d+$/;

// The latest release, unless it is younger than minAgeHours: then the newest stable release older than that.
// so a hijacked release has a day to be caught and pulled before the probe runs it
export function choose(meta, now, minAgeHours) {
  const cutoff = now - minAgeHours * 3600e3;
  const old = v => Date.parse(meta.time[v]) <= cutoff;
  const latest = meta['dist-tags'].latest;
  if (old(latest)) return { version: latest };
  const [version] = Object.keys(meta.time).filter(v => STABLE.test(v) && old(v)).sort((a, b) => Date.parse(meta.time[b]) - Date.parse(meta.time[a]));
  return version ? { version } : { reason: `no release older than ${minAgeHours} hours` };
}

// Why this release must not be installed, or null. `publisher` is the npm trusted publisher (a CI system publishing
// without a personal token, the usual way a hijacked package is published); `repository` is the repo its provenance names
export function refuse(manifest, provenanceRepo, rule) {
  const user = manifest._npmUser ?? {};
  if (rule.publisher && user.trustedPublisher?.id !== rule.publisher) return `published by ${user.name ?? 'an unknown user'}, not through ${rule.publisher} trusted publishing`;
  if (rule.repository && provenanceRepo !== rule.repository) return `provenance names ${provenanceRepo ?? 'no repository'}, not ${rule.repository}`;
  return null;
}

// The cool-off: PROBE_MIN_AGE_HOURS when set, else min_age_hours. A negative one would put the cut-off in the future
export function minAgeHours(fromEnv, fromConfig) {
  const hours = Number(fromEnv || fromConfig);
  if (!Number.isFinite(hours) || hours < 0) throw new Error(`the minimum release age must be 0 hours or more, not ${fromEnv || fromConfig}`);
  return hours;
}

const view = (...args) => JSON.parse(execFileSync('npm', ['view', ...args, '--json'], { encoding: 'utf8', maxBuffer: 64 << 20 }));

async function provenanceRepo(url) {
  if (!url) return null;
  const res = await fetch(url);
  if (!res.ok) return null;
  for (const a of (await res.json()).attestations ?? []) {
    const statement = JSON.parse(Buffer.from(a.bundle.dsseEnvelope.payload, 'base64').toString());
    const repo = statement.predicate?.buildDefinition?.externalParameters?.workflow?.repository;
    if (repo) return repo;
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { min_age_hours, packages } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const minAge = minAgeHours(process.env.PROBE_MIN_AGE_HOURS, min_age_hours);
  // --before prints the cut-off, for npm install --before
  if (process.argv[3] === '--before') { console.log(new Date(Date.now() - minAge * 3600e3).toISOString()); process.exit(0); }
  for (const [pkg, rule] of Object.entries(packages)) {
    try {
      const picked = choose(view(pkg, 'dist-tags', 'time'), Date.now(), minAge);
      if (!picked.version) { console.error(`${pkg}: skipped, ${picked.reason}`); continue; }
      const manifest = view(`${pkg}@${picked.version}`, '_npmUser', 'dist');
      const why = refuse(manifest, rule.repository ? await provenanceRepo(manifest.dist?.attestations?.url) : null, rule);
      if (why) console.error(`${pkg}@${picked.version}: skipped, ${why}`);
      else console.log(`${pkg}@${picked.version}`);
    } catch (e) {
      console.error(`${pkg}: skipped, ${e.message.split('\n')[0]}`);
    }
  }
}
