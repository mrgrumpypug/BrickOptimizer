# BrickOptimizer

Enter a set number and compare the delivered cost of a **complete set, donor sets and loose bricks**. BrickOptimizer uses the pieces you own first when an exact match is available. You get a bill of materials (BOM), a shopping list by seller and a count of the pieces still missing.

**[Download the starter ZIP for set search](https://github.com/mrgrumpypug/BrickOptimizer/releases/latest/download/BrickOptimizer-starter.zip)** · [Offline HTML](https://github.com/mrgrumpypug/BrickOptimizer/releases/latest/download/BrickOptimizer.html) · [Walkthrough](START-HERE.md)

## Look up a set

1. Extract the ZIP. With [Node.js 24](https://nodejs.org/) or later installed, run **`BrickOptimizer.cmd`** on Windows. On other platforms run `node BrickOptimizer.server.cjs --open` in the extracted folder.
2. Enter **75192** for the Ultimate Collector Series Millennium Falcon, or type another set number. Select **Home delivery** or **Pickup** in Czechia (CZK) and choose **Find set**. Use **BOM only** to skip seller requests.
3. Switch between **Include original**, **Donors + loose** and **Loose only**. If the original is in stock, its delivered price sets the initial spending limit. Edit or remove that limit in **Plan settings**. A partial plan excludes every missing piece from its price.
4. Open **Sources** to check the inventory version, stock dates and delivery assumptions. Choose **Save project** to keep an editable snapshot. **Appearance** follows the system by default, falls back to dark and lets you select Dark or Light.

The [lookup guide](docs/lookup.md) describes the Czech shops, shipping rules, coverage and data sent during search. The planner works locally and never orders anything. No account or copy of Studio is required. To work entirely offline with your own files, open `BrickOptimizer.html` in a recent Edge or Chrome browser. The standalone HTML needs no installation.

![BrickOptimizer in dark mode with the set search above the fictional Harbor Lighthouse plan](docs/planner-dark.png)

## A 285-piece rebuild

The included [Harbor Lighthouse](docs/example.md) uses fictional sets and prices. The exact plan combines **560523, 89520 and 74123** with 27 owned pieces and 26 loose purchases.

| Plan | Delivered cost |
| --- | ---: |
| Owned inventory plus loose parts | €132.67 |
| Owned inventory, donor sets and loose parts | €50.32 |
| Same sources with four approved internal color changes | €41.56 |

Expand a purchase to see which pieces it contributes. The allocation report traces each piece to your inventory or a quote. Unused purchases are listed separately.

## Plan your own rebuild

1. **Import BOM** opens a parts list, a saved project, an LDraw model or a compatible Studio file. The [format guide](docs/inputs.md) covers CSV, TSV, Wanted List XML, LDR, MPD and readable IO archives.
2. **Inventory** accepts individual pieces or multiple copies of a set you can dismantle.
3. **Offers** lets you add a donor, match many local BOMs to one price sheet, join Rebrickable bulk inventories to quotes, or import loose prices. Specify stock, condition, seller, shipping and any minimum order.
4. **Plan settings** controls the sources, channels and permission to change hidden colors. Choose **BOM only** for a collection check without prices.
5. **Export plan** produces shopping lists, build and shortfall BOMs, allocations, leftover counts, a printable sheet or a JSON result. **Save project** preserves editable inputs.

The solver maximizes coverage within the selected limit, preserves visible colors and then minimizes delivered cost. It applies the shipping rate once per seller and channel, including a reduced or free rate above a qualifying subtotal. Its result covers only the loaded offers and modeled terms. Check the stock, set edition, condition, fees and packed weight with each seller.

## Inspect a model

Open **View 3D** on an LDraw-based target to rotate the model, step through the main build, locate enclosed groups and export the original placements as MPD. The preview recognizes 27 rectangular shapes. Other designs appear as markers. The interior check requires supported, nonoverlapping parts on a shared grid. Review each suggestion before approving quantities. A plain BOM contains no placement evidence.

Flexible colors apply only to the same part ID. Changing four 1×1 pieces to a 2×2 would require validating their placement, connections and structural role. That capability is on the [roadmap](docs/vision.md), along with booklet digitization, video and photo reconstruction, inventory recognition and original design generation.

## Development

Use Node.js 24 and the committed npm lockfile.

```sh
npm ci
npm run check
npm run test:browser
npm start
node src/cli.ts examples/demo.json --flex --format orders
```

The check runs type checking, tests, bundling and ZIP verification. It produces the app, launcher, local server, starter ZIP and `SHA256SUMS` in `dist`. The ZIP contains the runtime code and examples. Public catalogs and seller responses are downloaded on demand. Browser tests default to installed Edge on Windows and Playwright Chromium elsewhere. For the latter, run `npx playwright install chromium` first. Set `BO_BROWSER=chrome` to test installed Chrome.

- [Set lookup, sellers, privacy and limitations](docs/lookup.md)
- [Input formats, exports and command line](docs/inputs.md)
- [Optimization model and architecture](docs/architecture.md)
- [Studio compatibility investigation](docs/interoperability.md) and [LDraw reader](docs/ldraw.md)
- [Example construction and illustrations](docs/example.md)

Use original, redistributable fixtures in changes and reports. Keep private models, booklets, inventories and seller quotes outside Git.

## Rights

The [BrickOptimizer Source-Available License](LICENSE) permits noncommercial use. Commercial use requires a **signed revenue-sharing agreement before use**, with a rate negotiated per deal. The license withholds permission from Anthropic and prohibits automated collection through its products, including at a user's direction. These are license terms. The repository is publicly readable under [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#d-user-generated-content). Third-party software, fonts and icons retain their own licenses, available in **Guide & licenses**.

BrickOptimizer is independent. LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize or endorse this project. The LEGO Group retains copyright in its original materials, including its instructions and images. BrickLink Studio is copyrighted by LEGO BrickLink, Inc. All other marks and materials belong to their respective owners.
