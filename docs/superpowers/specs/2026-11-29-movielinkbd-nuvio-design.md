# MovieLinkBD Nuvio Plugin — Design

## Intent
Direct streams from `https://movielinkbd.tv` inside Nuvio (movies + TV series), working on any network.

## Goals / Non-goals
- Goal: return direct MP4 + HLS streams for any TMDB movie or TV episode available on MovieLinkBD.
- Non-goal: catalogs/browsing, scraping `/file/` ad-gated download pages.
- Anti-goal: wrong titles/spinoffs (`Up` matching `Up in the Air`, `Squid Game` matching `Squid Game: The Challenge`, series remake collisions).

## Constraints
- Hermes-safe JS: promise chains, global `fetch`, no `async/await`, no Node built-ins.
- 15s per-request timeout.
- MovieLinkBD item slugs (`/movie/mKs_...`) rotate per response, so always search fresh.

## Upgrades Included
1. **Auto mirror fallback:** tries `https://movielinkbd.tv` → `https://movielinkbd.one` → `https://movielinkbd.shop` until one returns valid search HTML.
2. **Audio/language labels:** extracts `cfg.langs` and card tags (e.g. `Dual [Hindi–English]`, `Bangla Dubbed [HQ]`) into stream titles.
3. **`original_title` fallback:** if TMDB's English title yields 0 matches and `original_title` / `original_name` is Latin and differs, retries search with it.

## Flow
1. TMDB lookup (`movie` / `tv`) → title, original title, year.
2. `GET /search?q=<title>` across mirrors → parse `.movie-card` (`href`, `alt` title).
3. Filter cards:
   - Movie: `/movie/` cards where normalized card title starts with `title` followed by `(year ±1)` (cap 4 pages).
   - TV: `/series/` / `/drama/` / `/anime/` cards where normalized card title starts with `title` followed by year / `S{ss}` / `Season {s}`, rejecting spinoffs and matching show year on S01/unseasoned remakes (cap 4 pages).
4. Fetch matching pages in parallel → extract `<iframe src="/p/...">` → fetch `/p/...` with `Referer` → parse inline JSON (`episodes[]`).
5. Match episode (`movie` → `episodes[0]`; `tv` → `season == s && number <= e <= (num_end || number)`, fallback `S0*{s}E0*{e}` / `Season {s} Episode {e}`).
6. Emit Direct MP4 first (no headers needed) and HLS second (`Referer`, `Origin`), deduped by URL.
