# MovieLinkBD plugin for Nuvio

Direct MP4 + HLS (multi-audio/subtitles) streams from MovieLinkBD for movies and TV series. Includes automatic mirror fallback (`movielinkbd.tv` → `movielinkbd.one` → `movielinkbd.shop`).

## Install

1. Open Nuvio → **Settings** → **Plugins** → **Add Repository**.
2. Paste:
   `https://raw.githubusercontent.com/SadmanHadi/nuvio-movielinkbd/main/manifest.json`
3. Save and toggle **MovieLinkBD** ON.

## Test

```
node --test test/   # offline unit tests
node test/live.js   # live check against movielinkbd.tv
```
