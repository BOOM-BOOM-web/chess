# Flat-layout fix

Your repository has all files at the top level (no `vendor/` or `stockfish/`
subfolders). These two patched files make the site work exactly like that:

- `index.html` — loads `peerjs.min.js` from the top level instead of `vendor/`
- `uci.js` — loads the Stockfish workers from the top level instead of `stockfish/sf10/`

## What to do

1. Upload **both files** to the repository root via Add file → Upload files
   (they will overwrite the existing `index.html` and `uci.js`). Commit.
2. Settings → Pages → Source: **Deploy from a branch** → branch `main`,
   folder **`/ (root)`** → Save.
3. Optional but recommended: add an empty file named `.nojekyll` at the root.

Everything else you uploaded stays as-is. Verified end-to-end on an identical
flattened copy served under a `/chess/` subpath: Stockfish 10 loads and
analyzes, PeerJS loads for online play, board moves work, no console errors.

Live URL once Pages is on: https://boom-boom-web.github.io/chess/
