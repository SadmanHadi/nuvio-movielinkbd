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

function fetchText(url, referer, cookie) {
  var headers = { 'User-Agent': UA };
  if (referer) headers.Referer = referer;
  if (cookie) headers.Cookie = cookie;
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

function episodeToStreams(ep, cfg, cardTitle) {
  if (!ep || !ep.mp4) return [];
  var parts = [];
  if (cfg && cfg.langs) parts.push(String(cfg.langs).trim());
  var cardTag = extractCardTag(cardTitle);
  if (cardTag && parts.join(' ').toLowerCase().indexOf(cardTag.toLowerCase()) === -1) {
    parts.push(cardTag);
  }
  if (ep.label && ep.label !== 'Movie') parts.push(String(ep.label).trim());
  var meta = parts.join(' \u2022 ');
  var mp4Url = ep.mp4 + (ep.mp4.indexOf('?') === -1 ? '?file=video.mp4' : '&file=video.mp4');

  return [{
    name: 'MovieLinkBD',
    title: meta ? 'Direct MP4 \u2022 ' + meta : 'Direct MP4',
    url: mp4Url,
    quality: '1080p',
    provider: 'movielinkbd'
  }];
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

var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
var Q_RANK = { '2160p': 6, '1440p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, HD: 0 };

function b64Decode(str) {
  var clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  var out = '';
  for (var i = 0; i < clean.length; i += 4) {
    var e1 = B64_CHARS.indexOf(clean.charAt(i));
    var e2 = i + 1 < clean.length ? B64_CHARS.indexOf(clean.charAt(i + 1)) : -1;
    var e3 = i + 2 < clean.length ? B64_CHARS.indexOf(clean.charAt(i + 2)) : -1;
    var e4 = i + 3 < clean.length ? B64_CHARS.indexOf(clean.charAt(i + 3)) : -1;
    if (e1 < 0 || e2 < 0) break;
    var n = (e1 << 18) | (e2 << 12) | ((e3 < 0 ? 0 : e3) << 6) | (e4 < 0 ? 0 : e4);
    out += String.fromCharCode((n >> 16) & 255);
    if (e3 >= 0) out += String.fromCharCode((n >> 8) & 255);
    if (e4 >= 0) out += String.fromCharCode(n & 255);
  }
  return out;
}

function decodeDl(b, s, r) {
  try {
    var x = parseInt(s || '0', 16) >>> 0;
    var rounds = parseInt(r || '0', 10) || 0;
    var i;
    for (i = 0; i < rounds; i++) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    }
    var raw = b64Decode(b);
    var out = '';
    for (i = 0; i < raw.length; i++) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
      out += String.fromCharCode(raw.charCodeAt(i) ^ ((x >>> 16) & 255));
    }
    return out;
  } catch (e) {
    return '';
  }
}

function parseDlMeta(attrs, text) {
  var combined = (text || '') + ' ' + (attrs || '');
  var quality = 'HD';
  if (/\b(2160p|4k|uhd)\b/i.test(combined)) quality = '2160p';
  else if (/\b(1440p|2k|qhd)\b/i.test(combined)) quality = '1440p';
  else if (/\b1080p\b/i.test(combined) || /Best Quality/i.test(combined)) quality = '1080p';
  else if (/\b720p\b/i.test(combined)) quality = '720p';
  else if (/\b480p\b/i.test(combined)) quality = '480p';
  else if (/\b360p\b/i.test(combined)) quality = '360p';

  var sm = String(text || '').match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  var tags = [];
  if (quality === '2160p' && /\b4k\b/i.test(text || '')) tags.push('4K');
  else if (quality === '1440p' && /\b2k\b/i.test(text || '')) tags.push('2K');
  if (/\bHEVC\b/i.test(text || '')) tags.push('HEVC');
  if (/\bHDR\b/i.test(text || '')) tags.push('HDR');
  return {
    quality: quality,
    size: sm ? sm[1].replace(/\s+/g, ' ').trim() : '',
    tag: tags.join(' ')
  };
}

function findPrecedingEpisodeRange(html, pos) {
  var slice = html.slice(Math.max(0, pos - 2500), pos);
  var re = /<[^>]*data-episode-number="(\d+)"[^>]*>/gi;
  var last = null;
  var m;
  while ((m = re.exec(slice)) !== null) last = m;
  if (!last) return null;
  var tag = last[0];
  var epNum = parseInt(last[1], 10);
  var rs = tag.match(/data-range-start="(\d+)"/i);
  var rEnd = tag.match(/data-range-end="(\d+)"/i);
  return {
    start: rs ? parseInt(rs[1], 10) : epNum,
    end: rEnd ? parseInt(rEnd[1], 10) : epNum
  };
}

function extractDownloadLinks(html, type, season, episode) {
  var src = String(html || '');
  var re = /<a\b([^>]*data-dl="[^"]+"[^>]*)>([\s\S]*?)<\/a>/gi;
  var out = [];
  var seen = {};
  var s = Number(season);
  var e = Number(episode);
  var epRe = new RegExp('S0*' + s + 'E0*' + e + '(?!\\d)', 'i');
  var m;
  while ((m = re.exec(src)) !== null) {
    var attrs = m[1];
    var dl = (attrs.match(/data-dl="([^"]+)"/i) || [])[1];
    var ds = (attrs.match(/data-ds="([^"]*)"/i) || [])[1] || '';
    var dr = (attrs.match(/data-dr="([^"]*)"/i) || [])[1] || '0';
    var path = decodeDl(dl, ds, dr);
    if (!path || path.indexOf('/file/') !== 0 || seen[path]) continue;

    if (type !== 'movie') {
      var matchedByAttr = epRe.test(attrs);
      var range = findPrecedingEpisodeRange(src, m.index);
      var matchedByRange = !!range && e >= range.start && e <= range.end;
      if (!matchedByAttr && !matchedByRange) continue;
    }

    seen[path] = true;
    var text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    var meta = parseDlMeta(attrs, text);
    out.push({ path: path, quality: meta.quality, size: meta.size, tag: meta.tag });
  }
  out.sort(function (a, b) {
    return (Q_RANK[b.quality] || 0) - (Q_RANK[a.quality] || 0);
  });
  return out.slice(0, 12);
}

function extractDirectUrl(html) {
  var src = String(html || '');
  var r2 = src.match(/https:\/\/[^"'<\s]+r2\.cloudflarestorage\.com[^"'<\s]+/i);
  if (r2) return { url: r2[0].replace(/&amp;/g, '&'), hostTag: 'R2' };
  var fsl = src.match(/https:\/\/fsl-cdn\.[^"'<\s]+\/d\/[^"'<\s]+/i);
  if (fsl) return { url: fsl[0].replace(/&amp;/g, '&'), hostTag: 'FSL' };
  return null;
}

function extractFileTags(fhtml) {
  var tm = String(fhtml || '').match(/<title[^>]*>([^<]+)<\/title>/i);
  if (!tm) return '';
  var t = decodeEntities(tm[1]);
  var tags = [];
  var dm = t.match(/(Dual|Multi)\s*\[([^\]]+)\]/i);
  if (dm) {
    tags.push(dm[1] + ' [' + dm[2] + ']');
  } else {
    var lm = t.match(/\b(Dual\s*Audio|Multi\s*Audio|Bangla\s*Dubbed|Hindi\s*Dubbed|Hindi|English|Bangla|Korean|Japanese|Tamil|Telugu|Indonesian)\b/i);
    if (lm) tags.push(lm[1].replace(/\s+/g, ' ').trim());
  }
  var sm = t.match(/\b(ESub|MSubs?|Subbed)\b/i);
  if (sm) tags.push(sm[1]);
  return tags.join(' \u2022 ');
}

function resolveFileLink(origin, dlItem, pageUrl, cardTag) {
  var fileUrl = origin + dlItem.path;
  return fetchText(fileUrl, pageUrl)
    .then(function (fhtml) {
      var fileTags = extractFileTags(fhtml);
      var cardTagIfNew = cardTag && fileTags.toLowerCase().indexOf(cardTag.toLowerCase()) === -1 ? cardTag : '';
      var km = fhtml.match(/var\s+K\s*=\s*"([^"]+)"/);
      var cookie = km ? 'mlbd_gk=' + km[1] : '';
      var re = /<a[^>]+href="(\/file\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      var oneClick = null;
      var fslBtn = null;
      var m;
      while ((m = re.exec(fhtml)) !== null) {
        var label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!oneClick && /One Click/i.test(label)) oneClick = m[1];
        else if (!fslBtn && /\bFSL\b/i.test(label)) fslBtn = m[1];
      }
      var btnPath = oneClick || fslBtn;
      if (!btnPath) return null;
      return fetchText(origin + btnPath, fileUrl, cookie).then(function (bhtml) {
        var direct = extractDirectUrl(bhtml);
        if (!direct) return null;
        return {
          name: 'MovieLinkBD',
          title: [dlItem.quality, dlItem.tag, dlItem.size, fileTags, cardTagIfNew, direct.hostTag].filter(Boolean).join(' \u2022 '),
          url: direct.url,
          quality: dlItem.quality,
          size: dlItem.size,
          _hostRank: direct.hostTag === 'R2' ? 1 : 0,
          provider: 'movielinkbd'
        };
      });
    })
    .catch(function () { return null; });
}

function fetchCardStreams(origin, card, type, season, episode) {
  var pageUrl = origin + card.href;
  var cardTag = extractCardTag(card.title);
  return fetchText(pageUrl, origin + '/')
    .then(function (html) {
      var dlLinks = extractDownloadLinks(html, type, season, episode);
      return Promise.all(dlLinks.map(function (dl) {
        return resolveFileLink(origin, dl, pageUrl, cardTag);
      })).then(function (resolved) {
        var directStreams = resolved.filter(Boolean);
        if (directStreams.length) {
          directStreams.sort(function (a, b) {
            var qd = (Q_RANK[b.quality] || 0) - (Q_RANK[a.quality] || 0);
            return qd !== 0 ? qd : (b._hostRank - a._hostRank);
          });
          return directStreams.map(function (s) {
            return { name: s.name, title: s.title, url: s.url, quality: s.quality, size: s.size, provider: s.provider };
          });
        }
        var playerPath = extractPlayerPath(html);
        if (!playerPath) return [];
        return fetchText(origin + playerPath, pageUrl)
          .then(function (pHtml) {
            var cfg = parsePlayerConfig(pHtml);
            if (!cfg || cfg.notready) return [];
            var ep = findEpisode(cfg, type, season, episode);
            return episodeToStreams(ep, cfg, card.title);
          });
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
        var out = [];
        for (var i = 0; i < flat.length; i++) {
          var st = flat[i];
          if (!st || !st.url || seen[st.url]) continue;
          seen[st.url] = true;
          out.push(st);
        }
        out.sort(function (a, b) {
          return (Q_RANK[b.quality] || 0) - (Q_RANK[a.quality] || 0);
        });
        return out;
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
    b64Decode: b64Decode,
    decodeDl: decodeDl,
    extractDownloadLinks: extractDownloadLinks,
    extractDirectUrl: extractDirectUrl,
    extractFileTags: extractFileTags,
    getStreams: getStreams
  };
} else {
  global.getStreams = getStreams;
}
