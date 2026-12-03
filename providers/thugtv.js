// ThugTV provider for Nuvio. Hermes-safe: no async/await, no Node APIs.

var MIRRORS = ['https://thugtv.st', 'https://api.thugtv.online'];
var TIMEOUT = 15000;
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var Q_RANK = { '2160p': 6, '1440p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, 'HD': 0 };

function withTimeout(p) {
  var t;
  return Promise.race([
    p,
    new Promise(function (_, rej) {
      t = setTimeout(function () { rej(new Error('timeout')); }, TIMEOUT);
    })
  ]).then(
    function (v) { clearTimeout(t); return v; },
    function (e) { clearTimeout(t); throw e; }
  );
}

function parseQuality(str, fallback) {
  var s = String(str || '').split('?')[0];
  if (/2160p|(?:^|[^a-z0-9])(?:4k|uhd)(?=[_/\-.]|$)|(?:^|[^0-9])2160(?=[_/\-.]|$)/i.test(s)) return '2160p';
  if (/1440p|(?:^|[^a-z0-9])2k(?=[_/\-.]|$)|(?:^|[^0-9])1440(?=[_/\-.]|$)/i.test(s)) return '1440p';
  if (/1080p|(?:^|[^0-9])1080(?=[_/\-.]|$)/i.test(s)) return '1080p';
  if (/720p|(?:^|[^0-9])720(?=[_/\-.]|$)/i.test(s)) return '720p';
  if (/480p|(?:^|[^0-9])480(?=[_/\-.]|$)/i.test(s)) return '480p';
  if (/360p|(?:^|[^0-9])360(?=[_/\-.]|$)/i.test(s)) return '360p';
  return fallback || 'HD';
}

function isPlayableUrl(url, type) {
  var u = String(url || '');
  if (!/^https?:\/\//i.test(u)) return false;
  if (u.indexOf('thuktv-stream-proxy.thugworker.workers.dev') !== -1) return false;
  if (type === 'hls' || type === 'mp4') return true;
  return /\.(m3u8|mp4)(\?|$)/i.test(u);
}

function makeStream(url, quality, parts) {
  return {
    name: 'ThugTV',
    title: parts.filter(Boolean).join(' \u2022 '),
    url: url,
    quality: quality,
    headers: { 'User-Agent': UA },
    provider: 'thugtv'
  };
}

function parseSources(json) {
  var sources = (json && json.sources) || [];
  var seen = {};
  var out = [];

  function pushIfNew(url, quality, parts) {
    if (!isPlayableUrl(url, 'hls') || seen[url]) return;
    seen[url] = true;
    out.push(makeStream(url, quality, parts));
  }

  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    if (!s || s.type === 'embed' || !isPlayableUrl(s.url, s.type)) continue;
    var srcName = s.name || s.label || '';
    var baseQ = parseQuality(s.quality, 'HD');
    var kind = /\.(mp4)(\?|$)/i.test(s.url) ? 'MP4' : 'HLS';
    var added = false;

    var audio = s.audioStreams || [];
    for (var j = 0; j < audio.length; j++) {
      var a = audio[j];
      if (!a || !isPlayableUrl(a.url, s.type)) continue;
      var aq = parseQuality(a.url, baseQ);
      var aLabel = a.label || a.lang || '';
      pushIfNew(a.url, aq, [aq, aLabel, srcName, kind]);
      added = true;
    }

    var variants = s.qualityVariants || [];
    for (var k = 0; k < variants.length; k++) {
      var v = variants[k];
      if (!v || !isPlayableUrl(v.url, s.type)) continue;
      var vq = parseQuality(v.label || v.quality, parseQuality(v.url, baseQ));
      pushIfNew(v.url, vq, [vq, srcName, kind]);
      added = true;
    }

    if (!added) {
      var sq = parseQuality(s.url, baseQ);
      pushIfNew(s.url, sq, [sq, srcName, kind]);
    }
  }

  out.sort(function (a, b) {
    return (Q_RANK[b.quality] || 0) - (Q_RANK[a.quality] || 0);
  });
  return out;
}

function fetchFromMirrors(path) {
  function tryIdx(i) {
    if (i >= MIRRORS.length) return Promise.resolve(null);
    var origin = MIRRORS[i];
    return withTimeout(fetch(origin + path, {
      headers: {
        'User-Agent': UA,
        'Referer': origin + '/',
        'Origin': origin
      }
    }))
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (data && data.sources && data.sources.length) return data;
        return tryIdx(i + 1);
      })
      .catch(function () {
        return tryIdx(i + 1);
      });
  }
  return tryIdx(0);
}

function getStreams(tmdbId, mediaType, season, episode) {
  var id = String(tmdbId || '').trim();
  if (!/^\d+$/.test(id)) return Promise.resolve([]);
  var type = mediaType === 'movie' ? 'movie' : 'tv';
  var path;
  if (type === 'movie') {
    path = '/api/stream/movie/' + id;
  } else {
    var s = Number(season);
    var e = Number(episode);
    if (!s || !e) return Promise.resolve([]);
    path = '/api/stream/tv/' + id + '/' + s + '/' + e;
  }
  return fetchFromMirrors(path)
    .then(parseSources)
    .catch(function () { return []; });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseQuality: parseQuality,
    isPlayableUrl: isPlayableUrl,
    parseSources: parseSources,
    getStreams: getStreams
  };
} else {
  global.getStreams = getStreams;
}
