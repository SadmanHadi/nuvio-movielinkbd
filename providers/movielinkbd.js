// MovieLinkBD provider for Nuvio. Hermes-safe: no async/await, no Node APIs.

var TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
var MIRRORS = ['https://movielinkbd.tv', 'https://movielinkbd.one', 'https://movielinkbd.shop'];
var TIMEOUT = 15000;
var MAX_PAGES = 4;
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); });
}

function normalize(s) {
  return decodeEntities(s)
    .toLowerCase()
    .replace(/['\u2018\u2019]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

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

function fetchText(url, referer) {
  var headers = { 'User-Agent': UA };
  if (referer) headers.Referer = referer;
  return withTimeout(fetch(url, { headers: headers })).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.text();
  });
}

function fetchJson(url) {
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA } })).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  });
}

function parseCards(html) {
  var re = /<a\b[^>]*data-mlbd-click-ad="movie-card"[^>]*>[\s\S]*?<\/a>/gi;
  var seen = {};
  var out = [];
  var m;
  while ((m = re.exec(html)) !== null) {
    var block = m[0];
    var hm = block.match(/href="(\/(movie|series|drama|anime)\/[^"]+)"/i);
    if (!hm) continue;
    var href = hm[1];
    if (seen[href]) continue;
    var am = block.match(/\balt="([^"]+)"/i) || block.match(/\btitle="([^"]+)"/i);
    if (!am) continue;
    seen[href] = true;
    out.push({
      href: href,
      title: decodeEntities(am[1]).trim(),
      kind: hm[2].toLowerCase()
    });
  }
  return out;
}

function nearYear(a, b) {
  return Math.abs(Number(a) - Number(b)) <= 1;
}

function matchMovieCard(card, title, year) {
  if (!card || card.kind !== 'movie') return false;
  var t = normalize(title);
  var c = normalize(card.title);
  if (!t || (c !== t && c.indexOf(t + ' ') !== 0)) return false;
  var tail = c.slice(t.length);
  var ym = tail.match(/^ (\d{4})(?: |$)/);
  if (!year) return !tail || !!ym;
  return !!ym && nearYear(year, ym[1]);
}

function matchSeriesCard(card, title, season, year) {
  if (!card || (card.kind !== 'series' && card.kind !== 'drama' && card.kind !== 'anime')) return false;
  var t = normalize(title);
  var c = normalize(card.title);
  if (!t || (c !== t && c.indexOf(t + ' ') !== 0)) return false;
  var tail = c.slice(t.length);
  if (tail && !/^ (?:(?:19|20)\d\d|s\d+|season \d+)(?: |$)/.test(tail)) return false;

  var s = Number(season);
  var sm = tail.match(/(?:^| )(?:s0*(\d+)|season 0*(\d+))(?: |$)/);
  if (sm) {
    var cardSeason = Number(sm[1] || sm[2]);
    if (cardSeason !== s) return false;
  }

  var ym = tail.match(/(?:^| )((?:19|20)\d\d)(?: |$)/);
  if (year && ym) {
    var cy = Number(ym[1]);
    var y = Number(year);
    if (s <= 1 || !sm) {
      if (!nearYear(y, cy)) return false;
    } else if (cy < y - 1) {
      return false;
    }
  }
  return true;
}

function extractPlayerPath(html) {
  var m = String(html || '').match(/<iframe[^>]+src="(\/p\/[^"]+)"/i);
  return m ? m[1] : null;
}

function parsePlayerConfig(html) {
  var re = /<script[^>]*>[\s\S]*?(\{[\s\S]*?"episodes"[\s\S]*?"startEp"[\s\S]*?\})\s*;?\s*<\/script>/gi;
  var m;
  while ((m = re.exec(String(html || ''))) !== null) {
    try {
      return JSON.parse(m[1]);
    } catch (e) {}
  }
  return null;
}

function findEpisode(cfg, mediaType, season, episode) {
  var eps = (cfg && cfg.episodes) || [];
  if (!eps.length) return null;
  if (mediaType === 'movie') return eps[0];
  var s = Number(season);
  var e = Number(episode);
  for (var i = 0; i < eps.length; i++) {
    var ep = eps[i];
    if (Number(ep.season) === s) {
      var start = Number(ep.number);
      var end = Number(ep.num_end || ep.number);
      if (e >= start && e <= end) return ep;
    }
  }
  var labelRe = new RegExp('(?:S0*' + s + 'E0*' + e + '|Season\\s*0*' + s + '\\s*Episode\\s*0*' + e + ')(?!\\d)', 'i');
  for (var j = 0; j < eps.length; j++) {
    if (labelRe.test(String(eps[j].label || ''))) return eps[j];
  }
  return null;
}

function extractCardTag(cardTitle) {
  var tags = [];
  var m = String(cardTitle || '').match(/\b(Bangla\s+Dubbed|Hindi\s+Dubbed|Dual\s+Audio|ORG\s+Hindi(?:\s+Dubbed)?)(?:\s*\[[^\]]+\])?/i);
  if (m) tags.push(m[0].trim());
  return tags.join(' ');
}

function episodeToStreams(ep, cfg, cardTitle, origin) {
  if (!ep) return [];
  var parts = [];
  if (cfg && cfg.langs) parts.push(String(cfg.langs).trim());
  var cardTag = extractCardTag(cardTitle);
  if (cardTag && parts.join(' ').toLowerCase().indexOf(cardTag.toLowerCase()) === -1) {
    parts.push(cardTag);
  }
  if (ep.label && ep.label !== 'Movie') parts.push(String(ep.label).trim());
  var meta = parts.join(' \u2022 ');
  var streams = [];

  if (ep.mp4) {
    streams.push({
      name: 'MovieLinkBD',
      title: meta ? 'Direct MP4 \u2022 ' + meta : 'Direct MP4',
      url: ep.mp4,
      quality: 'HD',
      provider: 'movielinkbd'
    });
  }
  if (ep.master) {
    streams.push({
      name: 'MovieLinkBD HLS',
      title: meta ? 'HLS (Multi-Audio/Subs) \u2022 ' + meta : 'HLS (Multi-Audio/Subs)',
      url: ep.master,
      quality: '1080p',
      headers: {
        Referer: origin + '/',
        Origin: origin
      },
      provider: 'movielinkbd'
    });
  }
  return streams;
}

function isValidSearchHtml(html) {
  return !!html && html.length > 500 && !/cf-turnstile|Just a moment\.\.\./i.test(html);
}

function searchWithMirrors(query) {
  function tryIdx(i) {
    if (i >= MIRRORS.length) return Promise.resolve({ origin: MIRRORS[0], cards: [] });
    var origin = MIRRORS[i];
    return fetchText(origin + '/search?q=' + encodeURIComponent(query), origin + '/')
      .then(function (html) {
        if (!isValidSearchHtml(html)) throw new Error('invalid html');
        return { origin: origin, cards: parseCards(html) };
      })
      .catch(function () { return tryIdx(i + 1); });
  }
  return tryIdx(0);
}

function isLatin(s) {
  return !!s && /^[A-Za-z0-9\s:'".,!?\-&()\/]+$/.test(s);
}

function filterCards(cards, type, title, season, year) {
  return cards.filter(function (c) {
    return type === 'movie'
      ? matchMovieCard(c, title, year)
      : matchSeriesCard(c, title, season, year);
  });
}

function fetchCardStreams(origin, card, type, season, episode) {
  var pageUrl = origin + card.href;
  return fetchText(pageUrl, origin + '/')
    .then(function (html) {
      var playerPath = extractPlayerPath(html);
      if (!playerPath) return [];
      return fetchText(origin + playerPath, pageUrl)
        .then(function (pHtml) {
          var cfg = parsePlayerConfig(pHtml);
          if (!cfg || cfg.notready) return [];
          var ep = findEpisode(cfg, type, season, episode);
          return episodeToStreams(ep, cfg, card.title, origin);
        });
    })
    .catch(function () { return []; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var type = mediaType === 'movie' ? 'movie' : 'tv';
  return fetchJson('https://api.themoviedb.org/3/' + type + '/' + tmdbId + '?api_key=' + TMDB_KEY)
    .then(function (m) {
      var title = m && (m.title || m.name);
      var orig = m && (m.original_title || m.original_name);
      var year = parseInt(((m && (m.release_date || m.first_air_date)) || '').slice(0, 4), 10);
      if (!title) return [];

      return searchWithMirrors(title).then(function (res) {
        var matched = filterCards(res.cards, type, title, season, year);
        if (!matched.length && orig && orig !== title && isLatin(orig)) {
          return searchWithMirrors(orig).then(function (res2) {
            var m2 = filterCards(res2.cards, type, orig, season, year);
            if (!m2.length) m2 = filterCards(res2.cards, type, title, season, year);
            return { origin: res2.origin, cards: m2 };
          });
        }
        return { origin: res.origin, cards: matched };
      });
    })
    .then(function (found) {
      var cards = (found && found.cards ? found.cards : []).slice(0, MAX_PAGES);
      if (!cards.length) return [];
      return Promise.all(cards.map(function (c) {
        return fetchCardStreams(found.origin, c, type, season, episode);
      })).then(function (lists) {
        var flat = [].concat.apply([], lists);
        var seen = {};
        var mp4s = [];
        var hls = [];
        for (var i = 0; i < flat.length; i++) {
          var st = flat[i];
          if (!st || !st.url || seen[st.url]) continue;
          seen[st.url] = true;
          if (st.headers) hls.push(st);
          else mp4s.push(st);
        }
        return mp4s.concat(hls);
      });
    })
    .catch(function () { return []; });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    decodeEntities: decodeEntities,
    normalize: normalize,
    parseCards: parseCards,
    matchMovieCard: matchMovieCard,
    matchSeriesCard: matchSeriesCard,
    extractPlayerPath: extractPlayerPath,
    parsePlayerConfig: parsePlayerConfig,
    findEpisode: findEpisode,
    episodeToStreams: episodeToStreams,
    getStreams: getStreams
  };
} else {
  global.getStreams = getStreams;
}
