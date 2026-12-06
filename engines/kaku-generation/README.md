# KAKU generation engine source

This folder preserves the furniture/fixture detection and estimating source from the user's `kaku_generation` repository, separated from the current drawing-review app in this repository.

## Source and scope

- Source repository: https://github.com/katsu1007/kaku_generation
- Source commit: `aa98c63665f6b3a491ba6e7a6003864e188546ba` (2026-12-06)
- Included: the main browser app entry, CSS/JavaScript modules, legacy drawing view, PDF.js/Three.js assets with their vendor license files, and the upstream unit tests.
- Excluded: DXF/JWW/PDF/image drawing fixtures, end-to-end screenshots, iOS archives, water-estimate sub-app, and project handoff notes. No customer drawing files are included.
- The upstream repository has no top-level `LICENSE` file. This copy does not assert an open-source license; source rights remain with its owner. Vendor license files are preserved.
- One whitespace-only blank line was removed from `old/index.html` so the repository passes whitespace checks; no logic was changed. `UPSTREAM_SHA256SUMS` records hashes of the committed snapshot.

## What the code does—and does not do

The source app has an integrated path for detecting furniture-shaped line clusters, extracting shape features, matching its symbol dictionary, applying type/context corrections, and showing the results for human review. Important modules include `js/furndetect.js`, `js/fixshape.js`, `js/symdict.js`, `js/typefix.js`, `js/furnmerge.js`, `js/tableseat.js`, `js/sparsecand.js`, `js/symscale.js`, `js/fixrescue.js`, `js/fixpromote.js`, `js/fixpropagate.js`, and the call sites in `js/project.js`.

`js/calc.js` and `js/master-data.js` provide a separate, general estimate calculation and item-price catalogue. The source code does **not** automatically turn each furniture/fixture detection into a priced estimate row. Detection results require review; estimate rows are managed separately. This is the real detection/review engine plus the general estimator, but not a fully automatic furniture-to-priced-quote pipeline.

The current root app under `public/` does not import this engine yet. The source is now present in the repository, but connecting it to that app and verifying a full drawing-to-priced-estimate path remain separate work.

## Verify

From the repository root, `npm test` runs both the current app and engine tests. To run only the engine tests:

```sh
cd engines/kaku-generation && npm test
```

The complete upstream unit suite passed before copying (650 tests). The committed snapshot's tests also pass. `UPSTREAM_SHA256SUMS` records hashes of the files transferred into this folder, excluding this README and local packaging files.
