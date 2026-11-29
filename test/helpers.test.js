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
  getStreams,
} = require('../providers/movielinkbd.js');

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

test('episodeToStreams emits Direct MP4 with .mp4 hint and drops disguised HLS', () => {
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

  const withQuery = episodeToStreams({ mp4: 'https://fsl-cdn.example/p/abc?tok=1' }, cfg, 'Test', 'https://movielinkbd.tv');
  assert.strictEqual(withQuery[0].url, 'https://fsl-cdn.example/p/abc?tok=1&file=video.mp4');
});

test('getStreams falls back across mirrors when primary fails', async () => {
  const origFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(url);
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
      return { ok: true, text: async () => '<iframe src="/p/p1"></iframe>' };
    }
    if (url === 'https://movielinkbd.one/p/p1') {
      return {
        ok: true,
        text: async () => '<script>var x={"notready":0,"langs":"English","episodes":[{"label":"Movie","season":0,"number":0,"mp4":"https://cdn/inc.mp4"}],"startEp":0};</script>',
      };
    }
    throw new Error('unexpected url: ' + url);
  };
  try {
    const res = await getStreams('27205', 'movie');
    assert.strictEqual(res.length, 1);
    assert.strictEqual(res[0].url, 'https://cdn/inc.mp4?file=video.mp4');
    assert.ok(calls.some((u) => u.startsWith('https://movielinkbd.tv/search')));
    assert.ok(calls.some((u) => u.startsWith('https://movielinkbd.one/search')));
  } finally {
    global.fetch = origFetch;
  }
});

test('getStreams falls back to Latin original_title when English title yields 0 matches', async () => {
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
