// npm test: which release the probe may install, from synthetic npm metadata
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choose, minAgeHours, refuse } from './pick.mjs';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const meta = latest => ({
  'dist-tags': { latest },
  time: { created: '2025-01-01T00:00:00Z', modified: '2026-12-09T11:00:00Z', '1.0.0': '2026-12-01T00:00:00Z', '1.1.0-beta.1': '2026-12-07T00:00:00Z', '1.1.0': '2026-12-08T00:00:00Z', '1.2.0': '2026-12-09T06:00:00Z' },
});
const trusted = { _npmUser: { name: 'GitHub Actions', trustedPublisher: { id: 'github' } } };

test('the latest release once it is a day old', () => {
  assert.deepEqual(choose(meta('1.1.0'), NOW, 24), { version: '1.1.0' });
});

test('a latest release under a day old falls back to the newest stable one that is older', () => {
  assert.deepEqual(choose(meta('1.2.0'), NOW, 24), { version: '1.1.0' });
  assert.deepEqual(choose(meta('1.2.0'), NOW, 0), { version: '1.2.0' });
});

test('no release old enough means nothing to install', () => {
  assert.match(choose(meta('1.2.0'), NOW, 24 * 30).reason, /no release older than 720 hours/);
});

test('a release published with a personal token is refused', () => {
  assert.equal(refuse(trusted, null, { publisher: 'github' }), null);
  assert.match(refuse({ _npmUser: { name: 'someone' } }, null, { publisher: 'github' }), /published by someone, not through github trusted publishing/);
  assert.match(refuse({}, null, { publisher: 'github' }), /an unknown user/);
});

test('a release whose provenance names another repository is refused', () => {
  const rule = { publisher: 'github', repository: 'https://github.com/openai/codex' };
  assert.equal(refuse(trusted, 'https://github.com/openai/codex', rule), null);
  assert.match(refuse(trusted, 'https://github.com/evil/codex', rule), /provenance names https:\/\/github.com\/evil\/codex/);
  assert.match(refuse(trusted, null, rule), /provenance names no repository/);
});

test('the cool-off can be 0 but never negative', () => {
  assert.equal(minAgeHours(undefined, 24), 24);
  assert.equal(minAgeHours('0', 24), 0);
  assert.throws(() => minAgeHours('-48', 24), /0 hours or more, not -48/);
  assert.throws(() => minAgeHours('soon', 24), /not soon/);
});
