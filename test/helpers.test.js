const test = require('node:test');
const assert = require('node:assert');
const {
  decodeEntities,
  normalize,
  parseCards,
  matchMovieCard,
  matchSeriesCard,
  extractPlayerPath,
  parsePlayerConfig,
  findEpisode,
  episodeToStreams,
  b64Decode,
  decodeDl,
  extractDownloadLinks,
  extractDirectUrl,
  extractFileTags,
  getStreams,
} = require('../providers/movielinkbd.js');

function encodeDlForTest(str, sHex, rounds) {
  let x = parseInt(sHex, 16) >>> 0;
  for (let i = 0; i < rounds; i++) x = (Math.imul(x, 1103515245) + 12345) >>> 0;
  let raw = '';
  for (let j = 0; j < str.length; j++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    raw += String.fromCharCode(str.charCodeAt(j) ^ ((x >>> 16) & 255));
  }
  return Buffer.from(raw, 'binary').toString('base64');
}

test('decodeEntities & normalize', () => {
  assert.strictEqual(decodeEntities('Up &amp; Away &#039;85 &quot;x&quot;'), 'Up & Away \'85 "x"');
  assert.strictEqual(normalize('Spider-Man: No Way Home'), 'spider man no way home');
  assert.strictEqual(normalize("Ocean's Eleven"), 'oceans eleven');
  assert.strictEqual(normalize('Up &amp; Away'), 'up and away');
  assert.strictEqual(normalize('Tales from &#039;85'), 'tales from 85');
});

test('parseCards extracts valid cards, ignores JS template junk, dedupes href', () => {
  const html = `
    <a data-mlbd-click-ad="movie-card" href="'+esc(it.href)+'"><img alt="Netflix" /></a>
    <a href="/other/link"><img alt="Ignore Me" /></a>
    <div class="movie-card">
      <a data-mlbd-click-ad="movie-card" href="/movie/mKs_abc"><img alt="Inception (2010)" title="Inception (2010)" /></a>
    </div>
    <div class="movie-card">
      <a data-mlbd-click-ad="movie-card" href="/movie/mKs_abc"><img alt="Inception (2010)" /></a>
    </div>
    <a data-mlbd-click-ad="movie-card" href="/series/mKs_def"><img alt="Breaking Bad (2008) S01 Completed" /></a>
    <a data-mlbd-click-ad="movie-card" href="/drama/mKs_ghi"><img alt="Squid Game (2021) S01" /></a>
    <a data-mlbd-click-ad="movie-card" href="/anime/mKs_jkl"><img alt="Attack on Titan (2013) S01" /></a>
  `;
  const cards = parseCards(html);
  assert.deepStrictEqual(cards, [
    { href: '/movie/mKs_abc', title: 'Inception (2010)', kind: 'movie' },
    { href: '/series/mKs_def', title: 'Breaking Bad (2008) S01 Completed', kind: 'series' },
    { href: '/drama/mKs_ghi', title: 'Squid Game (2021) S01', kind: 'drama' },
    { href: '/anime/mKs_jkl', title: 'Attack on Titan (2013) S01', kind: 'anime' },
  ]);
});

test('matchMovieCard matches title + year ±1 and rejects wrong titles/remakes/series', () => {
  assert.strictEqual(matchMovieCard({ href: '/movie/a', title: 'Up (2009)', kind: 'movie' }, 'Up', 2009), true);
  assert.strictEqual(matchMovieCard({ href: '/movie/b', title: 'Up in the Air (2009)', kind: 'movie' }, 'Up', 2009), false);
  assert.strictEqual(matchMovieCard({ href: '/movie/c', title: 'Spider-Man: No Way Home (2021)', kind: 'movie' }, 'Spider-Man: No Way Home', 2021), true);
  assert.strictEqual(matchMovieCard({ href: '/movie/d', title: 'Spider-Man: No Way Home (2021) Bangla Dubbed [HQ]', kind: 'movie' }, 'Spider-Man: No Way Home', 2021), true);
  assert.strictEqual(matchMovieCard({ href: '/movie/e', title: 'The Lion King (2019)', kind: 'movie' }, 'The Lion King', 1994), false);
  assert.strictEqual(matchMovieCard({ href: '/series/f', title: 'Up (2009)', kind: 'series' }, 'Up', 2009), false);
});

test('matchSeriesCard handles seasons, parts, year tags, spinoffs, and remakes', () => {
  assert.strictEqual(matchSeriesCard({ href: '/series/1', title: 'Breaking Bad (2008) S01 Completed', kind: 'series' }, 'Breaking Bad', 1, 2008), true);
  assert.strictEqual(matchSeriesCard({ href: '/series/1', title: 'Breaking Bad (2008) S01 Completed', kind: 'series' }, 'Breaking Bad', 2, 2008), false);
  assert.strictEqual(matchSeriesCard({ href: '/series/2', title: 'Breaking Bad - S05 Completed [ORG Hindi Dubbed]', kind: 'series' }, 'Breaking Bad', 5, 2008), true);
  assert.strictEqual(matchSeriesCard({ href: '/series/3', title: 'Squid Game (2024) S02 [Ep 01-07 Completed]', kind: 'series' }, 'Squid Game', 2, 2021), true);
  assert.strictEqual(matchSeriesCard({ href: '/series/4', title: 'Squid Game: The Challenge (2023) Season 1', kind: 'series' }, 'Squid Game', 1, 2021), false);
  assert.strictEqual(matchSeriesCard({ href: '/series/5', title: '[S02 Ep01-09 Added] Squid Game: The Challenge (2025)', kind: 'series' }, 'Squid Game', 2, 2021), false);
  assert.strictEqual(matchSeriesCard({ href: '/series/6', title: 'Stranger Things (2016) S04 Part 1 [Ep 01-07]', kind: 'series' }, 'Stranger Things', 4, 2016), true);
  assert.strictEqual(matchSeriesCard({ href: '/series/7', title: 'Stranger Things (2016) S04 Part 2 [Ep 08-09]', kind: 'series' }, 'Stranger Things', 4, 2016), true);
  assert.strictEqual(matchSeriesCard({ href: '/series/8', title: 'Stranger Things (2025) S05 Part 1 [Ep 01-04]', kind: 'series' }, 'Stranger Things', 5, 2016), true);
  assert.strictEqual(matchSeriesCard({ href: '/series/9', title: "Stranger Things: Tales from '85 (2026) S02 Completed", kind: 'series' }, 'Stranger Things', 2, 2016), false);
  assert.strictEqual(matchSeriesCard({ href: '/series/10', title: 'Doctor Who (2005) S01', kind: 'series' }, 'Doctor Who', 1, 1963), false);
  assert.strictEqual(matchSeriesCard({ href: '/series/10', title: 'Doctor Who (2005) S01', kind: 'series' }, 'Doctor Who', 1, 2005), true);
  assert.strictEqual(matchSeriesCard({ href: '/drama/11', title: 'Squid Game (2021) S01', kind: 'drama' }, 'Squid Game', 1, 2021), true);
  assert.strictEqual(matchSeriesCard({ href: '/movie/12', title: 'Squid Game (2021) S01', kind: 'movie' }, 'Squid Game', 1, 2021), false);
});

test('extractPlayerPath & parsePlayerConfig', () => {
  assert.strictEqual(extractPlayerPath('<iframe src="/p/abc123"></iframe>'), '/p/abc123');
  assert.strictEqual(extractPlayerPath('<div>no player</div>'), null);
  const pHtml = '<script>var cfg = {"title":"Inception","notready":0,"episodes":[{"label":"Movie","season":0,"number":0,"mp4":"https://cdn/1.mp4"}],"startEp":0};</script>';
  const cfg = parsePlayerConfig(pHtml);
  assert.strictEqual(cfg.title, 'Inception');
  assert.strictEqual(cfg.episodes[0].mp4, 'https://cdn/1.mp4');
});

test('findEpisode matches movie, tv exact, tv range, and label fallback without E1/E10 collision', () => {
  const movieCfg = { episodes: [{ label: 'Movie', season: 0, number: 0, mp4: 'm.mp4' }] };
  assert.strictEqual(findEpisode(movieCfg, 'movie', 1, 1).mp4, 'm.mp4');

  const tvCfg = {
    episodes: [
      { label: 'Season 5 Episode 1', season: 5, number: 1, num_end: 1, mp4: 'e1.mp4' },
      { label: 'S05E02-E03', season: 5, number: 2, num_end: 3, mp4: 'e23.mp4' },
      { label: 'S01E10', season: 0, number: 0, mp4: 'e10.mp4' },
      { label: 'Season 1 Episode 1', season: 0, number: 0, mp4: 'e1fallback.mp4' },
    ],
  };
  assert.strictEqual(findEpisode(tvCfg, 'tv', 5, 1).mp4, 'e1.mp4');
  assert.strictEqual(findEpisode(tvCfg, 'tv', 5, 3).mp4, 'e23.mp4');
  assert.strictEqual(findEpisode(tvCfg, 'tv', 1, 1).mp4, 'e1fallback.mp4');
  assert.strictEqual(findEpisode(tvCfg, 'tv', 1, 10).mp4, 'e10.mp4');
  assert.strictEqual(findEpisode(tvCfg, 'tv', 1, 2), null);
});

test('episodeToStreams emits fallback Direct MP4 when ep.mp4 exists', () => {
  const ep = {
    label: 'Movie',
    mp4: 'https://fsl-cdn.example/p/abc',
    master: 'https://mlbd-hls.example/m/xyz',
  };
  const cfg = { langs: 'Dual [Hindi–English]' };
  const streams = episodeToStreams(ep, cfg, 'Spider-Man: No Way Home (2021) Bangla Dubbed [HQ]', 'https://movielinkbd.tv');
  assert.strictEqual(streams.length, 1);
  assert.strictEqual(streams[0].url, 'https://fsl-cdn.example/p/abc?file=video.mp4');
  assert.strictEqual(streams[0].quality, '1080p');
  assert.strictEqual(streams[0].provider, 'movielinkbd');
  assert.strictEqual(streams[0].headers, undefined);
  assert.ok(streams[0].title.includes('Direct MP4'));
  assert.ok(streams[0].title.includes('Dual [Hindi–English]'));
  assert.ok(streams[0].title.includes('Bangla Dubbed [HQ]'));
});

test('b64Decode & decodeDl round-trip LCG XOR path', () => {
  assert.strictEqual(b64Decode('L2ZpbGUvdGVzdA=='), '/file/test');
  const enc = encodeDlForTest('/file/test_path_123', 'deadbeef', 7);
  assert.strictEqual(decodeDl(enc, 'deadbeef', 7), '/file/test_path_123');
});

test('extractDownloadLinks parses all movie qualities (4K/2K/1080p/720p/HEVC/480p) sorted desc and filters TV episodes cleanly', () => {
  const dl480 = encodeDlForTest('/file/m480', '1a2b', 3);
  const dl720h = encodeDlForTest('/file/m720h', '1a2b', 3);
  const dl720 = encodeDlForTest('/file/m720', '1a2b', 3);
  const dl1080 = encodeDlForTest('/file/m1080', '1a2b', 3);
  const dl2k = encodeDlForTest('/file/m2k', '1a2b', 3);
  const dl4k = encodeDlForTest('/file/m4k', '1a2b', 3);
  const movieHtml = `
    <a href="#" data-dl="${dl480}" data-ds="1a2b" data-dr="3">Download [480p • 628 MB]</a>
    <a href="#" data-dl="${dl720h}" data-ds="1a2b" data-dr="3">Download [720p HEVC • 1.1 GB]</a>
    <a href="#" data-dl="${dl720}" data-ds="1a2b" data-dr="3">Download [720p • 2.6 GB]</a>
    <a href="#" data-dl="${dl1080}" data-ds="1a2b" data-dr="3">Download [1080p • 5.4 GB]</a>
    <a href="#" data-dl="${dl2k}" data-ds="1a2b" data-dr="3">Download [2K • 8.5 GB]</a>
    <a href="#" data-dl="${dl4k}" data-ds="1a2b" data-dr="3">Download [4K-HD • 22.4 GB]</a>
  `;
  const mLinks = extractDownloadLinks(movieHtml, 'movie');
  assert.deepStrictEqual(mLinks, [
    { path: '/file/m4k', quality: '2160p', size: '22.4 GB', tag: '4K' },
    { path: '/file/m2k', quality: '1440p', size: '8.5 GB', tag: '2K' },
    { path: '/file/m1080', quality: '1080p', size: '5.4 GB', tag: '' },
    { path: '/file/m720h', quality: '720p', size: '1.1 GB', tag: 'HEVC' },
    { path: '/file/m720', quality: '720p', size: '2.6 GB', tag: '' },
    { path: '/file/m480', quality: '480p', size: '628 MB', tag: '' },
  ]);

  const dlPack = encodeDlForTest('/file/pack', '1111', 2);
  const dlE1 = encodeDlForTest('/file/e1', '1111', 2);
  const dlE2a = encodeDlForTest('/file/e2a', '1111', 2);
  const dlE2b = encodeDlForTest('/file/e2b', '1111', 2);
  const seriesHtml = `
    <a href="#" data-dl="${dlPack}" data-ds="1111" data-dr="2">Download [1080p • 7.2 GB]</a>
    <div data-episode-number="1" data-range-start="1" data-range-end="1">
      <a href="#" data-dl="${dlE1}" data-ds="1111" data-dr="2" data-name="bb.s01e01.mkv">Download [720p • 300 MB]</a>
    </div>
    <div data-episode-number="2" data-range-start="2" data-range-end="2">
      <a href="#" data-dl="${dlE2a}" data-ds="1111" data-dr="2">Download [480p • 167 MB]</a>
      <a href="#" data-dl="${dlE2b}" data-ds="1111" data-dr="2" data-name="bb.s01e02.mkv">Download [1080p • 900 MB]</a>
    </div>
  `;
  const tvLinks = extractDownloadLinks(seriesHtml, 'tv', 1, 2);
  assert.deepStrictEqual(tvLinks, [
    { path: '/file/e2b', quality: '1080p', size: '900 MB', tag: '' },
    { path: '/file/e2a', quality: '480p', size: '167 MB', tag: '' },
  ]);
});

test('extractDirectUrl extracts R2 with &amp; unescaped, falls back to FSL /d/, ignores ads', () => {
  assert.deepStrictEqual(
    extractDirectUrl('<a href="https://999c.r2.cloudflarestorage.com/mlbd/main?X-Amz-Algorithm=AWS4&amp;X-Amz-Signature=abc">dl</a>'),
    { url: 'https://999c.r2.cloudflarestorage.com/mlbd/main?X-Amz-Algorithm=AWS4&X-Amz-Signature=abc', hostTag: 'R2' }
  );
  assert.deepStrictEqual(
    extractDirectUrl('<a href="https://fsl-cdn.fsldownload-worker.workers.dev/d/xyz.123">fsl</a>'),
    { url: 'https://fsl-cdn.fsldownload-worker.workers.dev/d/xyz.123', hostTag: 'FSL' }
  );
  assert.strictEqual(extractDirectUrl('<a href="https://example.com/ad">ad</a>'), null);
});

test('extractFileTags extracts audio and subtitle tags from /file/ page title', () => {
  assert.strictEqual(
    extractFileTags('<title>MovieLinkBD.com - Inception.2010.1080p.Dual[Hindi-English].AAC.BluRay.h264.ESub.mkv</title>'),
    'Dual [Hindi-English] \u2022 ESub'
  );
  assert.strictEqual(
    extractFileTags('<title>MovieLinkBD.com - Drishyam.The.Conclusion.2026.1080p.Hindi.AAC.WEB-DL.h264.ESub.mkv</title>'),
    'Hindi \u2022 ESub'
  );
  assert.strictEqual(
    extractFileTags('<title>MovieLinkBD.com - Show.S01E01.720p.Multi[Hindi-Korean-English].MSubs.mkv</title>'),
    'Multi [Hindi-Korean-English] \u2022 MSubs'
  );
  assert.strictEqual(extractFileTags('<div>no title</div>'), '');
});

test('getStreams extracts R2 via data-dl with mlbd_gk cookie on mirror fallback, and falls back to /p/ mp4 when no data-dl', async () => {
  const origFetch = global.fetch;
  const calls = [];
  const dl = encodeDlForTest('/file/step1', 'abcd', 2);
  global.fetch = async (url, opts) => {
    calls.push({ url, headers: opts && opts.headers });
    if (url.startsWith('https://api.themoviedb.org/')) {
      return { ok: true, json: async () => ({ title: 'Inception', release_date: '2010-07-16' }) };
    }
    if (url.startsWith('https://movielinkbd.tv/search')) {
      return { ok: false, status: 500, text: async () => '' };
    }
    if (url.startsWith('https://movielinkbd.one/search')) {
      return {
        ok: true,
        text: async () => '<a data-mlbd-click-ad="movie-card" href="/movie/mKs_1"><img alt="Inception (2010)" /></a>'.padEnd(600, ' '),
      };
    }
    if (url === 'https://movielinkbd.one/movie/mKs_1') {
      return {
        ok: true,
        text: async () => `<a href="#" data-dl="${dl}" data-ds="abcd" data-dr="2">Download [1080p • 3.2 GB]</a>`,
      };
    }
    if (url === 'https://movielinkbd.one/file/step1') {
      return {
        ok: true,
        text: async () => '<title>MovieLinkBD.com - Inception.2010.1080p.Dual[Hindi-English].AAC.BluRay.h264.ESub.mkv</title><script>var K="secretkey";</script><a href="/file/step2_oc">One Click Download</a>',
      };
    }
    if (url === 'https://movielinkbd.one/file/step2_oc') {
      assert.strictEqual(opts.headers.Cookie, 'mlbd_gk=secretkey');
      return {
        ok: true,
        text: async () => '<a href="https://acct.r2.cloudflarestorage.com/mlbd/main?X-Amz-Signature=sig1&amp;X-Amz-Expires=172800">Go</a>',
      };
    }
    throw new Error('unexpected url: ' + url);
  };
  try {
    const res = await getStreams('27205', 'movie');
    assert.strictEqual(res.length, 1);
    assert.strictEqual(res[0].url, 'https://acct.r2.cloudflarestorage.com/mlbd/main?X-Amz-Signature=sig1&X-Amz-Expires=172800');
    assert.strictEqual(res[0].quality, '1080p');
    assert.strictEqual(res[0].size, '3.2 GB');
    assert.ok(res[0].title.includes('Dual [Hindi-English]'));
    assert.ok(res[0].title.includes('ESub'));
    assert.ok(calls.some((c) => c.url.startsWith('https://movielinkbd.tv/search')));
    assert.ok(calls.some((c) => c.url.startsWith('https://movielinkbd.one/search')));
  } finally {
    global.fetch = origFetch;
  }
});

test('getStreams falls back to Latin original_title and /p/ ep.mp4 when page has no data-dl', async () => {
  const origFetch = global.fetch;
  const queries = [];
  global.fetch = async (url) => {
    if (url.startsWith('https://api.themoviedb.org/')) {
      return {
        ok: true,
        json: async () => ({
          title: 'English Alias',
          original_title: 'Real Latin Title',
          release_date: '2024-03-01',
        }),
      };
    }
    if (url.startsWith('https://movielinkbd.tv/search')) {
      queries.push(url);
      if (url.includes('English')) {
        return { ok: true, text: async () => '<html><body>No results</body></html>'.padEnd(600, ' ') };
      }
      return {
        ok: true,
        text: async () => '<a data-mlbd-click-ad="movie-card" href="/movie/mKs_orig"><img alt="Real Latin Title (2024)" /></a>'.padEnd(600, ' '),
      };
    }
    if (url === 'https://movielinkbd.tv/movie/mKs_orig') {
      return { ok: true, text: async () => '<iframe src="/p/p2"></iframe>' };
    }
    if (url === 'https://movielinkbd.tv/p/p2') {
      return {
        ok: true,
        text: async () => '<script>var x={"notready":0,"langs":"Hindi","episodes":[{"label":"Movie","season":0,"number":0,"mp4":"https://cdn/orig.mp4"}],"startEp":0};</script>',
      };
    }
    throw new Error('unexpected url: ' + url);
  };
  try {
    const res = await getStreams('999', 'movie');
    assert.strictEqual(res.length, 1);
    assert.strictEqual(res[0].url, 'https://cdn/orig.mp4?file=video.mp4');
    assert.strictEqual(queries.length, 2);
  } finally {
    global.fetch = origFetch;
  }
});
