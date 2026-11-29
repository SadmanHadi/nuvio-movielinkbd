const assert = require('node:assert');
const { getStreams } = require('../providers/movielinkbd.js');

const cases = [
  { label: 'Inception', args: ['27205', 'movie'] },
  { label: 'Up', args: ['14160', 'movie'] },
  { label: 'Spider-Man: No Way Home', args: ['634649', 'movie'] },
  { label: 'Breaking Bad S01E02', args: ['1396', 'tv', 1, 2] },
  { label: 'Stranger Things S04E08', args: ['66732', 'tv', 4, 8] },
  { label: 'Squid Game S01E01', args: ['93405', 'tv', 1, 1] },
];

(async () => {
  let inceptionMp4 = null;
  let bbMp4 = null;
  for (const c of cases) {
    const t0 = Date.now();
    const res = await getStreams(...c.args);
    const secs = ((Date.now() - t0) / 1000).toFixed(1) + 's';
    console.log(c.label, '=>', res.length, 'streams in', secs, '|', res[0] ? res[0].title : 'NONE');
    assert.ok(res.length > 0, `Expected streams for ${c.label}`);
    assert.ok(res.every((s) => s.url.includes('file=video.mp4') && !s.headers), `Expected direct MP4 only for ${c.label}`);
    if (c.label === 'Inception') inceptionMp4 = res[0].url;
    if (c.label === 'Breaking Bad S01E02') bbMp4 = res[0].url;
    if (c.label === 'Up') {
      // Up only has ~1 movie on MLBD; ensure no Up in the Air streams leaked in
      assert.ok(res.length <= 2, `Unexpected extra streams for Up: ${res.length}`);
    }
    if (c.label === 'Stranger Things S04E08') {
      assert.ok(res.some((s) => /Episode\s*8|S04E08/i.test(s.title)), 'Expected Episode 8 label for Stranger Things S04E08');
    }
  }

  for (const [name, url] of [['Inception', inceptionMp4], ['Breaking Bad S01E02', bbMp4]]) {
    const probe = await fetch(url, { headers: { Range: 'bytes=0-100' } });
    console.log(name, 'MP4 Range probe:', probe.status, probe.headers.get('content-type'), probe.headers.get('content-range'));
    assert.strictEqual(probe.status, 206, `Expected HTTP 206 for ${name}`);
    assert.ok((probe.headers.get('content-type') || '').includes('video/mp4'), `Expected video/mp4 for ${name}`);
  }
  console.log('LIVE OK');
})().catch((err) => {
  console.error('LIVE FAIL:', err);
  process.exit(1);
});
