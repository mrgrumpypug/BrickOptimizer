# Studio interchange evidence

BrickOptimizer has an independently written inventory engine. It does not depend on Studio being installed. [Studio's license, sections 3–4](https://studiohelp.bricklink.com/hc/en-us/articles/6606313426711-Studio-Software-License-Agreement) restricts copying, separating components and reverse engineering, subject to applicable law. No application code, bundled models, product artwork or parts library belongs in this repository.

## What was observed

A read-only REA archive inventory examined three local sample files from Studio 2.26.8_1 on Windows. The operation inspected ZIP directory metadata. It did not launch or disassemble the application. Each reference below is an REA inventory view with complete entry coverage for that specific archive.

| Sample | Observation | REA evidence ID |
| --- | --- | --- |
| Banana.io | Eight members, including an unencrypted root model.ldr and separate model2.ldr and modelv2.ldr | ev_944279516c9f8b454feae68d1ffdf3302971dfd8481ea10134e158167a2eceab |
| Commuter Rail Station.io | Five members. The root model.ldr is encrypted. | ev_a65d22a7e781a4f9827907a7d4cd0a98cb2ce691a167411444ead157484c3fe4 |
| Cougar.io | Five members. The root model.ldr is encrypted. | ev_fefe9bea8155ff3bb6fec41c23ba610dc043b25955252714630b69056f827310 |

A separate in-memory read of the unencrypted model.ldr found an initial UTF-8 byte order mark, FILE and NOFILE sections, submodel references and STEP markers. Two independent traversals agreed on 186 pieces in 53 part/color rows. These counts check the reader against that model file only. They are not a comparison with a physical kit or a Studio-rendered inventory.

## Engineering decision and limits

Treat a single readable root model.ldr as a candidate for LDraw inventory import. Never concatenate model variants. Leave other members untouched. Preserve catalog identity, including any unusual part names. For encrypted or unsupported models use [Studio's own export menu](https://studiohelp.bricklink.com/hc/en-us/articles/6502197862679-Exporting-to-other-formats) to produce a parts list, Wanted List XML or LDraw file. No password handling or recovery is needed.

The packaged reader was also tested offline in Edge. It reported the same 186 units across 53 rows from the readable sample and recommended native export for both encrypted samples. The included original examples were reopened in BrickOptimizer after normalized MPD export. Their part counts, placement transforms, colors and step indices matched. This is a self-round-trip check. External application fidelity remains unverified.

This evidence does not establish a universal .io specification, the correspondence of all IDs across catalogs, instruction fidelity, geometry or write compatibility. A future exporter needs user-owned reference models, documented semantic comparisons, clean reopen checks and a visible loss report for unsupported features. Local REA bundles contain machine paths and stay outside Git.
