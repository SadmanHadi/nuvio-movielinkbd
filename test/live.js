const assert = require('node:assert');
const { getStreams } = require('../providers/movielinkbd.js');

const cases = [
  { label: 'Inception', args: ['27205', 'movie'] },
  { label: 'Avatar: Fire and Ash', args: ['83533', 'movie'] },
  { label: 'Up', args: ['14160', 'movie'] },
  { label: 'Spider-Man: No Way Home', args: ['634649', 'movie'] },
  { label: 'Breaking Bad S01E02', args: ['1396', 'tv', 1, 2] },
  { label: 'Stranger Things S04E08', args: ['66732', 'tv', 4, 8] },
  { label: 'Squid Game S01E01', args: ['93405', 'tv', 1, 1] },
];

(async () => {
  let inceptionUrl = null;
  let bbUrl = null;
  for (const c of cases) {
    const t0 = Date.now();
    const res = await getStreams(...c.args);
    const secs = ((Date.now() - t0) / 1000).toFixed(1) + 's';
    console.log(c.label, '=>', res.length, 'streams in', secs, '|', res.map((s) => s.title).join(' ; '));
    assert.ok(res.length > 0, `Expected streams for ${c.label}`);
    if (c.label === 'Inception') {
      assert.ok(res.length >= 2, `Expected multiple qualities for Inception, got ${res.length}`);
      assert.ok(res.some((s) => s.url.includes('r2.cloudflarestorage.com')), 'Expected R2 stream for Inception');
      assert.ok(/(Dual|Hindi)/i.test(res[0].title) && /ESub/i.test(res[0].title), `Expected audio + ESub tags in Inception title: ${res[0].title}`);
      inceptionUrl = res[0].url;
    }
    if (c.label === 'Avatar: Fire and Ash') {
      assert.ok(res.length >= 4, `Expected >= 4 streams for Avatar 3, got ${res.length}`);
      assert.ok(res.some((s) => s.quality === '2160p'), 'Expected 2160p (4K) stream for Avatar 3');
    }
    if (c.label === 'Breaking Bad S01E02') {
      bbUrl = res[0].url;
    }
    if (c.label === 'Up') {
      assert.ok(res.length <= 4, `Unexpected extra streams for Up: ${res.length}`);
    }
  }

  for (const [name, url] of [['Inception', inceptionUrl], ['Breaking Bad S01E02', bbUrl]]) {
    const ac = new AbortController();
    const probe = await fetch(url, { headers: { Range: 'bytes=0-' }, signal: ac.signal });
    const ct = probe.headers.get('content-type') || '';
    const cr = probe.headers.get('content-range');
    ac.abort();
    console.log(name, 'open Range probe:', probe.status, ct, cr);
    assert.strictEqual(probe.status, 206, `Expected HTTP 206 on Range: bytes=0- for ${name}`);
    assert.ok(ct.startsWith('video/'), `Expected video/* content-type for ${name}, got ${ct}`);
  }
  console.log('LIVE OK');
})().catch((err) => {
  console.error('LIVE FAIL:', err);
  process.exit(1);
});
