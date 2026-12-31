# Bring your own parts and prices

For a set number, use [connected search](lookup.md). For local files, start with **Import BOM**. A bill of materials, or BOM, lists each required part, its color and how many you need. A catalog tells BrickOptimizer which ID system those numbers belong to.

Choose the project currency before opening a new build. Keep tax-inclusive prices in that currency. Ordinary price files never fetch prices or convert currencies. The specialized EU quote importer for Czech home delivery can use a saved exchange rate. Quoted stock is treated as simultaneously available. Avoid entering the same physical supply twice.

## Parts lists

Use a header row and a comma, tab or semicolon delimiter. UTF-8 is preferred. The ordinary text importer also recognizes UTF-16 byte order marks. A quoted value can contain a delimiter. Import identifiers as text in a spreadsheet to preserve leading zeroes.

```csv
part,color,qty,hidden
3005,blue,6,4
3003,black,1,0
```

This example uses the **Custom** catalog. Two blue 1×1 pieces must stay blue. Four can change color only after you enable **Flexible hidden colors**. All six must stay part 3005. The black 2×2 remains exact.

- `qty` or `quantity` must be a positive whole number. Duplicate part and color rows add together.
- `hidden` is an optional quantity from zero through the required count. Hidden flags are used only on the target.
- An optional `catalog` column declares `custom`, `bricklink`, `ldraw` or `rebrickable`. Keep one catalog throughout the project. Text IDs are trimmed. LDraw part IDs are lowercased and a trailing `.dat` is removed.
- Rebrickable color `0` is black. Color `9999` is a literal uncolored entry. It matches only the same part with the same ID and cannot be marked hidden. Resolve unknown colors before importing.
- In **Inventory**, you can multiply the quantities by the number of copies of an owned set. Leave out pieces you do not want to dismantle. Inventory is pooled, so keep a separate record of which sets you would be taking apart.

| Format | What to provide |
| --- | --- |
| Plain CSV or TSV | `part,color,qty` and an optional `hidden` column. Select the catalog for plain IDs. |
| Studio Parts List | `BLItemNo,BLColorId,Qty`. A table with both pairs defaults to BrickLink. Choose LDraw to use `LdrawId,LDrawColorId` together. The importer never combines columns from different catalogs. |
| Rebrickable CSV | `part_num,color_id,quantity`, optionally `inventory_id,is_spare`. Explicit spare rows are excluded. Use a single inventory for a BOM. For a table with generic `Part,Color,Quantity` headings, choose Rebrickable. |
| BrickLink Wanted List XML | A flat `INVENTORY` with `ITEMTYPE` P, `ITEMID`, a specific positive `COLOR` and either `MINQTY` or `QTY`. Resolve extras and alternates first. |
| LDraw LDR or MPD | Main model first. Embed submodels and use concrete colors. See [LDraw details](ldraw.md). |
| Studio IO | One unencrypted root `model.ldr`. For unsupported or encrypted files, use [Studio’s export menu](https://studiohelp.bricklink.com/hc/en-us/articles/6502197862679-Exporting-to-other-formats). |
| BrickOptimizer JSON | A project saved with **Save project** or the CLI project output. It includes the target, quotes, inventory, settings and optional normalized LDraw placements. |

When opening a Wanted List as a new target, `QTYFILLED` is treated as owned and credited once against the full target. Check those quantities against physical stock. An explicit CLI collection replaces that credit. For donor or inventory imports, the full XML quantities are used. Condition, comments and price ceilings are outside the optimizer. Check [BrickLink’s XML documentation](https://www.bricklink.com/help.asp?helpID=207) before using exported files.

## Loose quotes

In **Offers → Import prices**, paste a table such as the following, using the same Custom IDs as the target above.

```csv
part,color,price,stock,channel,seller,shipping
3005,blue,2.19,6,Market,Bay,3.49
3005,black,0.12,8,Market,Bay,3.49
3003,black,0.30,1,Market,Bay,3.49
```

A loose price buys **one** piece. The `stock` column tells the planner how many units are available. Stock zero excludes the listing. Prices and shipping must be nonnegative amounts with at most two decimals. A zero price must be explicit. The optional `currency` column must match the project. Decimal comma values need quoting in comma-delimited CSV.

Use the same channel, seller spelling and shipping fee on every line for that shop. Missing shipping defaults to zero. Missing channel defaults to Local and missing seller defaults to the channel. Distinct sellers need distinct names or their shipping will be pooled. Optional columns in a loose or combined market table are listed below.

| Column | Meaning |
| --- | --- |
| `minimum` | Minimum merchandise subtotal for this seller, before shipping. |
| `threshold` | First qualifying merchandise subtotal for reduced shipping. |
| `reduced_shipping` | Rate at or above the threshold, default zero. Cannot exceed standard shipping. |
| `condition` | `new`, `used` or empty. The new-only filter excludes both used and unknown conditions. |
| `url` | Optional HTTPS listing link on a supported shop host. Omit for custom sellers. |

Repeat the same minimum and shipping terms on every listing for a seller and channel. For example, `shipping=89`, `threshold=1500` and `reduced_shipping=39` charge 39 at a subtotal of 1500 and 89 below it. A store minimum or a lower shipping rate can make extra units economical. Check **Leftovers** to see unused units. Account for other costs such as payment fees, pick fees or bulk lots separately.

## Multiple donor BOMs

Choose **Offers → Import multiple donor sets**. Select all the candidate BOM files in one go. Fill in the generated price sheet, paste a replacement, or choose **Load price sheet**. Use an exact filename for each selected BOM. Multiple sellers may quote one file.

```csv
file,set_num,id,name,channel,seller,price,stock,shipping,currency
560523.ldr,560523,A1,Coastal Cottage,Local,Harbor,12.90,1,0.00,EUR
560523.ldr,560523,B1,Coastal Cottage,Market,Bay,10.00,2,3.49,EUR
```

Here, the lower sticker price loses for a single set if no other parts ship from Bay. The optimizer can change that decision when a second listing shares the shipping charge. `id` identifies the quote. `set_num` identifies the design. Give each quote a unique ID, including two quotes for the same set. A set number defaults to the filename stem and an omitted ID defaults to the set number. A version column can distinguish inventories.

No paths in this sheet are opened. Every BOM must be selected independently. A missing file, unquoted file, duplicate listing, conflicting fee, unexpected catalog or invalid price rejects the batch. See [the example sheet](../examples/set-prices.csv).

## One combined market CSV

You can also put donor contents and loose quotes into the same price table. Repeat a set's metadata on each of its components. A set's price and stock apply to the **whole set**, and each component's quantity is for **one copy**. One listing ID groups those rows. An optional `set_num` and `version` identify the set separately. Loose quotes may omit the ID if the channel, seller, part and color identify just one listing.

```csv
kind,id,name,channel,seller,price,stock,shipping,part,color,qty
set,S1,Mini kit,Local,Town,1.10,1,0,3005,blue,2
set,S1,Mini kit,Local,Town,1.10,1,0,3003,black,1
loose,L1,Blue piece,Market,Bay,2.19,6,3.49,3005,blue,1
loose,L2,Black piece,Market,Bay,0.12,8,3.49,3005,black,1
```

With the Custom target above and no inventory, the exact plan is one S1 kit and four blue L1 pieces for 13.35 delivered. Allowing the four hidden slots to change color gives S1 plus four black L2 pieces for 5.07. Replace the quotes with your own to compare real options.

## Rebrickable bulk inventories

Start with a Rebrickable target. Under **Offers**, choose **Match donor prices to bulk inventories**. Select your local `inventories.csv` and `inventory_parts.csv` files, optionally gzip compressed, plus a small uncompressed CSV or TSV of offers. Use [the Rebrickable downloads page](https://rebrickable.com/downloads/) for catalog access and terms. This import uses only the files you select.

```csv
set_num,version,id,name,channel,seller,price,stock,shipping,currency
demo-1,2,D1,Demonstrator,Local,Town,9.50,2,0,EUR
```

Replace the fictional number with the full set number including its suffix. Version defaults to 1. The streaming join reads direct, non-spare records from the requested inventory. It excludes figures and nested sets held in separate tables. Check for these and add reviewed contents through the individual BOM workflow when necessary. Connected lookup expands those references automatically. Only ordinary one-record-per-line UTF-8 bulk exports are supported.

## EU seller quotes

Use a connected Czech **Home delivery** result or its saved project. A quote describes one verified EU store shipping to Czechia. The same shop cannot supply a second copy of its stock via another marketplace. Reimporting the shop on the same marketplace replaces its whole quote. Use one valid VAT-inclusive delivery charge for the supported basket and include all mandatory handling. Do not combine incompatible shipping bands.

Choose **BrickLink** or **Brick Owl** → **Add EU quote**. For several lines, choose **Parts table** and use the price template. The format is `part,color,stock,price,condition` for Rebrickable or mapped BrickLink IDs. For exact element matches use `elementId,stock,price,condition`. Stock is the available quantity. Price is per unit in the selected currency. A blank condition uses the shop default. Leave stock and price both blank to skip an item. Exact color is mandatory. Unsafe XML matches and missing guest IDs are counted and downloadable for review.

For the CLI, pass one JSON file per seller with `--quote`. This fictional example assumes the lookup maps element 101. Replace it with an ID from the selected project. Use `confirmed: true` only after you check the actual terms.

```json
{
  "channel": "BrickLink",
  "seller": "Fictional Parts",
  "origin": "DE",
  "destination": "CZ",
  "currency": "EUR",
  "shipping": "6.00",
  "service": "0",
  "minimum": "1.50",
  "condition": "new",
  "confirmed": true,
  "purchase": {
    "kind": "parts",
    "format": "element",
    "text": "elementId,stock,price,condition\n101,6,0.35,new"
  }
}
```

The other parts formats are `rebrickable` and `bricklink`. For one complete set use `{"kind":"whole","number":"12345-1","price":"25.00"}` as the purchase. A figure uses `"kind":"figure"` with the exact assembly number in `lookup.assemblies`. A figure is a bundle supplied by the Donor sets switch. The optional shop URL must be a supported marketplace link. Foreign currency choices use the CNB rates in the lookup.

Aggregate baskets are separate. The CLI accepts `--estimate` JSON with `source` (Brickonomics, Brick Owl or BrickLink), an ISO `at` timestamp, booleans `buildOnly`, `euOnly` and `newOnly`, and integer `required`, `covered`, `stores`, `total` and optional `shipping`. The two price fields use **integer CZK hundredths**. Total includes shipping. Required must equal the quantity of the corresponding scope. These comparisons do not supply stock.

## Results and export

| Export | Includes |
| --- | --- |
| Shopping list | Seller, channel, listing, set number, quantities, units, line amounts and one shipping charge on the first row of each order. Add line totals and shipping. The separate service column is already included in shipping. Batch, element, shop currency and scope identify the order. |
| Loose shopping list | Purchased loose units in Rebrickable CSV with condition, including any extras. |
| Remaining parts | Loose purchases plus every still-missing piece after donors and owned stock. |
| BrickLink Wanted List | Remaining parts as XML, only for compatible BrickLink projects. Review before uploading anywhere. |
| Build BOM | All required pieces in the proposed colors. Unresolved slots stay in their requested colors. |
| Part allocation | Requested and actual color, quantity, owned or listing source and unmet demand. |
| Missing only | Just the shortfall. No price is assumed for these pieces. |
| Unavailable at any budget | In an exact-color plan with both budget and stock shortfalls, only the quantities still missing after lifting the limit. |
| Leftovers | Unused purchased pieces, including any extra loose units, with no resale credit. |
| Detailed plan | JSON report including remaining inventory and the full result. Monetary fields are integer hundredths. |
| Original placements | Normalized MPD from **View 3D**, available when the target has geometry. Original colors, no inferred placement changes or camera metadata. |

Use **Save project** for a round trip, particularly for identifiers beginning with formula characters. CSV exports prefix those values with an apostrophe to protect spreadsheet readers.

## Command line

Use Node 24 after installing the locked dependencies. Output goes to stdout. Import notes, partial-plan warnings and errors go to stderr. Partial plans are valid results with `status: "partial"`. Failed imports and failed optimizations exit nonzero.

```sh
node src/cli.ts --set 40768 --delivery home --format project > ship.brick.json
node src/cli.ts --set 40899 --delivery home --rebuild --format project > robot.brick.json
node src/cli.ts robot.brick.json --coverage 90 --budget 498.99 --format missing
node src/cli.ts robot.brick.json --coverage 90 --budget unlimited --kockar pickup --format orders
node src/cli.ts robot.brick.json --coverage 100 --budget unlimited --format json
node src/cli.ts ship.brick.json --model-only --format orders
node src/cli.ts ship.brick.json --model-only --format pick --batch 1 > order.csv
node src/cli.ts ship.brick.json --rebuild --format bricklink --scope missing > missing.xml
node src/cli.ts ship.brick.json --format brickowl --batch 1 > guest.csv
node src/cli.ts ship.brick.json --format wishlist > wishlist.csv
node src/cli.ts ship.brick.json --quote shop.json --estimate estimate.json --rebuild --format project > updated.brick.json
node src/cli.ts --set 75192 --delivery home --format project > falcon.brick.json
node src/cli.ts falcon.brick.json --rebuild --format orders
node src/cli.ts falcon.brick.json --rebuild --strict --format unavailable
node src/cli.ts falcon.brick.json --rebuild --format loose
node src/cli.ts falcon.brick.json --rebuild --budget unlimited --format missing
node src/cli.ts --set 75192 --delivery pickup --new-only --budget 15000
node src/cli.ts --set 75192 --version 1 --inventory-only --format build
node src/cli.ts falcon.brick.json --format snapshot > falcon.local.html
node src/cli.ts examples/demo.json
node src/cli.ts examples/demo.json --flex --format allocation
node src/cli.ts examples/demo.json --exclude "Marketplace" --no-sets
node src/cli.ts examples/target.csv --owned examples/owned.csv --offers examples/offers.csv --format orders
node src/cli.ts examples/harbor-light.ldr --owned examples/owned.csv --offers examples/loose.csv --set-prices examples/set-prices.csv --donor examples/560523.ldr --donor examples/89520.ldr --donor examples/74123.ldr
node src/cli.ts target.csv --catalog rebrickable --currency EUR --set-prices quotes.csv --inventories inventories.csv.gz --inventory-parts inventory_parts.csv.gz
node src/cli.ts --help
```

The `bricklink`, `brickowl` and `wishlist` exports take `--scope target` (default), `missing` or `unavailable`. Check stderr for omitted quantities. Compare with the full bill. For `brickowl` and `pick`, supply a one-based `--batch` when more than one file is needed. A Pick a Brick order CSV includes only items actually selected in that batch. `--model-only` changes the demand and excludes the original set.

Use `--set` instead of a filename for Czech pricing with Rebrickable IDs. `--rebuild` excludes the entire original kit. `--no-sets` restricts purchases to loose parts. Omit `--budget` on a fresh lookup to use the whole-set price when available. `--budget unlimited` removes the limit. The `snapshot` format requires a prior `npm run build` and writes an offline HTML copy with the project embedded. Keep this file and saved projects private. Use UTF-8 output redirection.

`--coverage` accepts a whole percentage from 1 to 100. The target rounds up on the active bill. At 90% of 276, the planner seeks 249 pieces. It maximizes progress up to that count within the budget, then minimizes delivered cost. If the goal is out of reach, the result reports the best attainable coverage. At 100% the usual full-coverage rule applies. A smaller goal is saved as `settings.coveragePercent`. Shopping plans report the percentage, piece count and success in `goal` for these smaller goals. `--inventory-only` always checks the entire active bill.

`--kockar home`, `--kockar pickup` and `--kockar bohumin` change the shipping method for a recognized KockarCZBricks lookup. Other sellers retain their original terms. A pickup search excludes some home sources, so start with `--delivery home` to combine local collection with home delivery elsewhere. The Bohumín option requires an arrangement with the seller and excludes travel.

`--offers` replaces a saved offer list. `--set-prices` adds matched donors. `--inventory-only` skips purchases. Use `--format project` for input JSON and `--format json` for the computed plan and comparisons.
