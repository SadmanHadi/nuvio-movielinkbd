const test = require('node:test');
const assert = require('node:assert');
const thugtv = require('../providers/thugtv.js');

test('parseQuality extracts resolution from URLs and labels', () => {
  assert.strictEqual(thugtv.parseQuality('https://cdn.ex/hls_mps/123/1080/index.m3u8', 'HD'), '1080p');
  assert.strictEqual(thugtv.parseQuality('https://cdn.ex/hls_mps/123/720/index.m3u8', 'HD'), '720p');
  assert.strictEqual(thugtv.parseQuality('https://cdn.ex/myhls/Movie_tamil1080/index.m3u8', '720p'), '1080p');
  assert.strictEqual(thugtv.parseQuality('480p', 'HD'), '480p');
  assert.strictEqual(thugtv.parseQuality('https://cdn.ex/hls/480/index.m3u8?Signature=abc2k4k', 'HD'), '480p');
  assert.strictEqual(thugtv.parseQuality('https://cdn.ex/plain/index.m3u8', '720p'), '720p');
});

test('parseSources filters embeds and dead worker proxy, deduplicates URLs, sorts desc', () => {
  const sample = {
    sources: [
      {
        id: 'server-direct-castle',
        name: 'Citadel',
        type: 'hls',
        quality: '720p',
        url: 'https://img1.hscow.com/hls_mps/1/720/index.m3u8',
        qualityVariants: [
          { label: '720p', url: 'https://img1.hscow.com/hls_mps/1/720/index.m3u8' },
          { label: '480p', url: 'https://img1.fcxmb.com/hls_mps/1/480/index.m3u8' },
        ],
        audioStreams: [
          { lang: 'hi', label: 'Hindi', url: 'https://img1.hscow.com/hls_mps/1/720/index.m3u8' },
          { lang: 'ta', label: 'Tamil', url: 'https://img1.fcxmb.com/myhls_mps/Jawan_tamil1080/index.m3u8' },
        ],
      },
      {
        id: 'server-direct-moviebox',
        name: 'Velvet',
        type: 'hls',
        quality: '1080p',
        url: 'https://thuktv-stream-proxy.thugworker.workers.dev/moviebox/x.m3u8',
      },
      {
        id: 'server-vidly',
        name: 'Strasbourg',
        type: 'embed',
        url: 'https://vidly.pro/movie/1',
      },
    ],
  };

  const out = thugtv.parseSources(sample);
  assert.strictEqual(out.length, 3);
  assert.deepStrictEqual(out.map((s) => s.quality), ['1080p', '720p', '480p']);
  assert.ok(out[0].title.includes('Tamil'));
  assert.ok(out[1].title.includes('Hindi'));
  assert.strictEqual(out[2].title, '480p \u2022 Citadel \u2022 HLS');
});

test('getStreams handles movie, tv, invalid input, and mirror fallback', async () => {
  assert.deepStrictEqual(await thugtv.getStreams('not-num', 'movie'), []);
  assert.deepStrictEqual(await thugtv.getStreams('1396', 'tv'), []);

  const calls = [];
  const origFetch = global.fetch;
  global.fetch = async (url) => {
    calls.push(url);
    if (url.startsWith('https://thugtv.st')) return { ok: false, status: 502 };
    return {
      ok: true,
      json: async () => ({
        sources: [
          {
            name: 'Citadel',
            type: 'hls',
            quality: '720p',
            url: 'https://cdn.ex/720/index.m3u8',
          },
        ],
      }),
    };
  };
  try {
    const tvStreams = await thugtv.getStreams('1396', 'tv', 1, 1);
    assert.strictEqual(tvStreams.length, 1);
    assert.strictEqual(calls[0], 'https://thugtv.st/api/stream/tv/1396/1/1');
    assert.strictEqual(calls[1], 'https://api.thugtv.online/api/stream/tv/1396/1/1');
    assert.strictEqual(tvStreams[0].url, 'https://cdn.ex/720/index.m3u8');
  } finally {
    global.fetch = origFetch;
  }
});
