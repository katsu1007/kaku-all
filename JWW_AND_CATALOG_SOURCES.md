# JWW reader and material catalog sources

## JWW parser

The vendored browser WASM binary was built from ezjww source revision `e048f97264146e3b7eed63fe3f702e45e77852a7`, whose pinned README says that checkout prepares version 0.5.0. Do not describe this binary as the later published 0.7.13 package. The pinned source is MIT-licensed; its license is copied beside the files in `public/vendor/ezjww/`. The README describes a browser-target WASM build and a `readDxfDocument` conversion API. Its documentation example uses an options object, while the generated WASM binding actually vendored here accepts positional arguments: `readDxfDocument(bytes, true, 32)`. At that pinned revision, the README says DXF output preserves millimeter units. This supports the conversion-unit label, but does not prove that any drawing's geometry matches real-world dimensions. [Pinned README](https://github.com/monozukuri-ai/ezjww/blob/e048f97264146e3b7eed63fe3f702e45e77852a7/packages/ezjww/README.md)

The local test batch contained eight distinct JWW files. `ezjww.readDocument` accepted all eight, and `readDxfDocument(bytes, true, 32)` expanded their blocks without conversion errors. Expanded outputs contain roughly 44,000–87,000 LINE entities per drawing. These counts confirm parser/converter operation, not shape correctness or successful furniture recognition. Text with one unique `1:n` value from 10 through 500 is treated as a scale hypothesis only for candidate size filtering; absent or conflicting values do not change the size filter. This never sets `unitsKnown` and is never used for area or estimates. The effective physical thresholds are converted back to drawing coordinates for line-length and endpoint matching. The adapter uses a 5 mm physical line gate, 1 mm endpoint tolerance, 80 mm minimum span, up to 40,000 input lines and 1,000,000 endpoint checks, plus 12-segment circles and bounded SOLID perimeter edges. These limits are safeguards, not verified product dimensions. Shapes near common sheet-border proportions are flagged as possible borders; shapes whose bbox contains more than 50 eligible line midpoints are suppressed as likely drawing regions. Similar dimensions are only a review aid. Three of eight latest runs hit the 500-candidate cap and are marked incomplete. The scale-aware run retained 1,225 candidates across eight drawings; a private visual review showed scattered local boxes but also unrelated drawing marks/annotation-like geometry. No candidate has been confirmed as a correct fixture. Preview rendering is sampled at its 18,000-entity limit. Text typeface, vertical orientation and formatting are not reproduced, and embedded images/other unsupported elements remain diagnosed.

## Sangetsu product pages

Product names and pattern descriptions in the catalog were checked against these official pages:

- [SP2501](https://www.sangetsu.co.jp/product/detail/SP2501/)
- [SP2502](https://www.sangetsu.co.jp/product/detail/SP2502/)
- [SP2503](https://www.sangetsu.co.jp/product/detail/SP2503/)
- [SP2505](https://www.sangetsu.co.jp/product/detail/SP2505/)
- [SP2506](https://www.sangetsu.co.jp/product/detail/SP2506/)
- [HM-17043](https://www.sangetsu.co.jp/product/detail/HM17043/)
- [HM-17044](https://www.sangetsu.co.jp/product/detail/HM17044/)
- [HM-17045](https://www.sangetsu.co.jp/product/detail/HM17045/)

The room mockup uses locally drawn approximate patterns, not the manufacturer's photography or a measured texture map. Use each linked product page and a physical sample for final color, texture and scale confirmation.
## Furniture and fixture shape candidates

The user's Muse repository detector was reviewed as a design reference: [`js/furndetect.js`](https://github.com/katsu1007/muse_kaku/blob/cf29d64853d668568f82454b127e4559e3af2164/js/furndetect.js), repository revision `cf29d64853d668568f82454b127e4559e3af2164`, source SHA-256 `f0659180939e162b16e0ad7be985b0ec8aa2c4e29c84a989f9b356768fdf1376`. Its implementation uses endpoint tolerance around 45 mm, minimum span around 280 mm, maximum short span 2,000 mm, maximum long span 7,200 mm, and caps components at 400 segments; these are physical-size assumptions, not values that can be applied directly to paper-space JWW coordinates. The app's `public/readers/dxf/symbol-clusters.js` is an independent, bounded implementation of line-cluster candidate extraction; it does not copy that file. It returns unlabeled review candidates only. It currently processes DXF modelspace LINE entities, uses the declared `$INSUNITS` provisionally, and excludes block contents, JWW symbols and semantic dictionary classification.

The 13 local DXF/JWW files reduce to 10 byte-distinct drawings: eight JWW and two DXF. Running the extractor on the two distinct DXFs produced 39 and 60 unclassified line-shape candidates respectively, without a processing-limit cutoff. On the eight JWW drawings, the unscaled pass produced broad boxes around rooms/layouts; a dense-region filter then reduced the candidate count to zero. The latest scale-hypothesis pass identified one unique `1:50` or `1:100` annotation in seven drawings, and no unique scale in one. It retained 1,225 unclassified candidates: four drawings had 1:50, three had 1:100, and one had no applied scale. Three drawings reached the 500-candidate cap and are incomplete; the other five completed the bounded scan. A visual overlay still contains unrelated drawing marks, so the increased candidate count is not evidence of better fixture accuracy. No furniture or fixture detections are confirmed, and recall, precision, and missed-item rates remain unevaluated without adjudicated labels. Counts are candidate-generation/filter outputs, never actual fixture counts.

## Sangetsu product pages
