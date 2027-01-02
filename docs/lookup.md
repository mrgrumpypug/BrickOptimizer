# Search by set number

[Download the starter ZIP](https://github.com/mrgrumpypug/BrickOptimizer/releases/latest/download/BrickOptimizer-starter.zip) and extract it. Run **BrickOptimizer.cmd** on Windows or **`node BrickOptimizer.server.cjs --open`** in the extracted folder. Set search needs Node.js 24 or newer. From a source checkout, use `npm ci`, `npm run build` and `npm start`.

## Compare a ship, a gift or a retired set

Use **Home delivery** to compare CZK costs delivered to Czechia. A shortcut runs a search with the current delivery option. For a retired set, a covered quantity matters as much as the price.

| Shortcut | What to check |
| --- | --- |
| 40768 · Type-15 Shuttlepod | Start with **Donors + loose**. Compare the full target with **Model only** to measure the cost of the ship without the figure and sticker sheet. |
| 40899 · Astro Bot | Watch for a printed tile or sticker that the official loose shop cannot supply. Try adding both to one seller quote. |
| 75192 · Millennium Falcon | Confirm the 7,541-piece scope. Compare the order count and shipping on a large basket. |
| 75218 · X-Wing Starfighter | Compare the number of extra pieces gained from donors with their additional delivered cost. |
| 75904 · Mystery Mansion | Compare the expanded catalog count with the box count. Check figure components individually. |

**Model only** subtracts known figure assemblies and sticker sheets. Shared parts remain in the bill in the quantities used outside the figures. Printed elements remain mandatory. A catalog match does not imply a box, paper manual, spares, or a new sealed set. The manufacturer count can differ from the expanded bill. The solver uses the expanded bill for every route in the same scope.

## Count sets from your collection

Choose **Add sets by number** in the planner or on **Inventory**. Use commas, spaces or line breaks. Repeated numbers count once. Change **Copies** in the preview for duplicates. A suffix such as `-2` selects the set edition. Append `@2` to request inventory revision 2. Without a revision, the connected app checks the latest catalog inventory. Offline mode uses the newest matching inventory saved in the project. If a number fails, no new pieces are added.

The preview allocates exact design and color matches to your current stock first, then to the proposed sets in input order. It counts every target position once. The saved quantity includes other parts you can reuse for later builds. Public inventory lookups exclude spares and expand figures. No seller quotes, copy counts or personal stock are sent with these lookups. The planner still respects the **Use my inventory** setting.

In the terminal, `node src/cli.ts --set 40899 --owned-sets 31147,30718 --inventory-only --format remaining` lists the remaining pieces. When the input is a local project, `--owned-sets` reads only inventories already saved there. Use `--owned` to replace the saved collection with a parts file before adding sets. A project JSON keeps group details, including any sets you have put aside.

## Compare a partial rebuild with a tight budget

1. Look up **40899** with **Home delivery** and choose **Donors + loose**. Keep the full set selected. At 276 required pieces, **90%** means at least 249 exact matches unless you have explicitly allowed hidden color changes.
2. Under **Plan settings**, enter **498.99** to stay strictly below 499 Kč and choose **90%**. The limit includes delivery. If 249 pieces are out of reach, the app maximizes the number covered and minimizes the price for that count. Choose **Remove limit** to test the price of reaching 90%. Select **100%** to maximize coverage again. A percentage counts units, so a missing hinge can still prevent assembly.
3. If KockarCZBricks stock is available, change just that seller to **Parcel point** or **Bohumín**. The other shops retain their own delivery methods. The 1 Kč Bohumín rate needs an agreed meeting and excludes travel. The app preserves this setting on a compatible refresh.
4. Choose **Check a donor deal**. Try a number from [Alza](https://www.alza.cz/hracky/levne-lego-creator-3v1/18851175.htm) or [Allegro](https://allegro.cz/kategorie/sady-creator-3-in-1-305697). The connected app checks the public inventory, while an offline snapshot can check donor inventories it already contains. The exact overlap excludes spares and caps duplicates at the target quantity. The useful count deducts enabled personal inventory.
5. Enter the complete box price, condition, available copies and flat shipping charge. For Allegro, enter the actual seller. Use the same seller name for listings that ship together. Use zero only if free delivery is confirmed. Adding a deal lets the solver consider it alongside every other enabled source. Entered prices stay local and keep their date on a refresh of the same target, version and delivery mode. Changes to a listing still need to be entered manually.

## Try the Ultimate Collector Series Millennium Falcon

1. Enter **75192** or **75192-1**. Choose **Home delivery** or **Pickup** for Czech offers in CZK. Select **Find set**. The first search downloads the catalog and checks pages of in-stock sets. Canceling keeps the preceding project.
2. Select **View BOM** to see part numbers, color names and quantities. Compare the total with the [manufacturer's 7,541-piece count](https://www.lego.com/cs-cz/product/millennium-falcon-75192). A set suffix and a BOM version are distinct. The latest inventory version is selected initially. When alternatives exist, change the version next to the search field and search again.
3. **Include original** lets the complete kit compete with donor sets and loose pieces. **Donors + loose** excludes the original. **Loose only** excludes all whole sets. Your active inventory counts toward every route. Use **Plan settings** to disable stores or require new condition.
4. When a complete set is quoted, its lowest loaded delivered price sets the initial spending limit. Edit or remove it to answer a different question. Without a limit the solver will pay for even a very expensive donor to cover one more missing piece. Check the number missing alongside each cost. A partial plan shows how many additional pieces lifting the limit could cover. With exact colors you can filter the **Missing** tab to see only the parts that remain unavailable, then use **Unavailable at any budget** to export that stock gap separately.
5. Expand an order for quantities, seller links, loose lot IDs and prices. **Export plan** includes order, allocation, missing-parts and loose-purchase CSV files. Only items in the plan contribute to its displayed price. Use **Save project** for a reproducible snapshot of inputs before a fresh search replaces the quotes. Compatible owned inventory, excluded sellers and the condition filter stay local. Refreshing prices for the same set keeps the route and any edited or removed limit. A limit equal to the previous whole-set price tracks the next whole-set quote.

**BOM only** in the search bar skips the shops. In **Plan settings**, the same option ignores existing offers without deleting them. Saved projects can be opened in the offline HTML. If you have other quotes, add or replace them under **Offers** in the same currency and catalog. See [file formats](inputs.md).

## Add EU marketplace prices

The planner runs without marketplace API keys. It does not collect live marketplace stock automatically. The buttons below appear for priced home-delivery projects, including saved snapshots. Only a seller quote can add priced stock to the optimization.

1. Choose **BrickLink** or **Brick Owl**, then **Get a list**. Select the whole active bill, the missing pieces or, when available, the shortage even without a spending limit.
2. On [BrickLink](https://www.bricklink.com/v2/wanted/upload.page), review the mapped Wanted List XML and any omissions. For a separate inventory comparison use the set page's Part Out option. In the shop search, select EU sellers shipping to Czechia. Compare condition, stock, minimums and final delivery.
3. On [Brick Owl](https://www.brickowl.com/pick_a_brick), set the country to Czech Republic. Guest checks use new pieces and up to 300 element lines per file. Splitting a bill can duplicate postage. For a full list, use [wishlist import](https://www.brickowl.com/wishlist/import) with the Rebrickable CSV. The guest total alone may not establish origin or identify each missing part.
4. To include a shop, use **Add EU quote**. Confirm tax, stock, delivery, handling and country for a complete set, a complete figure, a single piece or a price table. Supply a shipping amount, including zero for confirmed free shipping. Replace the shop’s whole quote when updating it. Avoid counting the same stock under a different shop name or channel. See [quote formats](inputs.md#eu-seller-quotes).
5. To compare a total without individual stock, choose **EU baskets** and use the exact same bill. For [Brickonomics Multibuy](https://brickonomics.net/multibuy), upload the complete Rebrickable list yourself, choose Czech delivery, CZK, EU sellers and the desired condition, then run the comparison. Paste one displayed CZK summary or fill in the fields. Confirm the filters yourself. Matching counts cannot prove identical parts. An estimate stays separate even when every piece is assigned.

**Pick a Brick alone** gives the full price of currently listed quantities for the chosen bill without personal stock, seller filters or a spending limit. Actual orders in the selected route have their own element CSV downloads. Check each order separately. The [official limits](https://www.lego.com/cs-cz/service/help-topics/article/buying-individual-lego-parts?age-gate=grown_up) allow up to 200 different types per order. The app keeps a listing in one batch, never repeats its stock, limits it to the requested amount and applies the lower of 999 pieces and any published quantity limit. An availability indication cannot guarantee fulfillment.

## What the search covers

| Source | Role and limits |
| --- | --- |
| [Rebrickable downloads](https://rebrickable.com/downloads/) | Public set, inventory, theme, part, color, figure and nested-set tables. The importer expands child inventories, excludes spares, and reports differences from the declared count. It retains original part and color IDs. |
| [Legenio](https://www.legenio.cz/doprava/) | In-stock sets with immediate physical stock counts. For “more than N” units the search uses N. Domestic Balíkovna home or pickup with the published free-shipping tier. |
| [Czech RepuBrick](https://eshop.czechrepubrick.cz/info/doprava.html) | Available sets in a matching catalog theme. One copy per listing because bulk quantities are unconfirmed. PPL home or Parcelshop with prepayment and the published reduced rate. |
| [Sparkys](https://www.sparkys.cz/moznosti-doruceni/) | Pickup only. In-stock whole sets with published quantities and free shop pickup. Confirm availability at the desired branch. |
| [KockarCZBricks stock checker](https://www.kockarczbricks.cz/doplnit/en/seznam) | Exact loose lots returned by the seller's Rebrickable conversion, with new or used condition and finite stock. Ambiguous conversions and duplicate physical lot IDs are excluded. The app ignores alternate part suggestions. |
| [Czech Pick a Brick](https://www.lego.com/cs-cz/pick-and-build/pick-a-brick) | Home only, standard set suffix `-1`. Exact unambiguous element ID, listed as available, CZK price, published [delivery and service thresholds](https://www.lego.com/en-cz/page/shipping-handling) per order. No suggested replacements. |
| [Baustein Store](https://bausteinstore.de/versand/) | German in-stock sets with catalog IDs and purchasable quantities. Home only, with published Czech parcel rate. |
| [bricks24](https://bricks24-market.de/en/teileliste) | German loose stock from the shop's guest list. Home only, with the [Czech zone and small-order surcharge](https://bricks24-market.de/en/info/versand). Uses the listed condition for each matched row. No assumed alternative conditions. |
| [Czech National Bank](https://www.cnb.cz/en/financial_markets/foreign_exchange_market/exchange_rate_fixing/daily.txt) | Dated indicative exchange rates. Each foreign unit and fee is converted to hundredths of CZK. A foreign loose shop's minimum and small-order threshold use its own currency. Check the actual card rate and destination tax. |
| [Brickuj](https://brickuj.cz/lego/) | Where available, a price comparison link in **Sources**. Advertised prices lack confirmed delivery or marketplace fees and are excluded from optimization. |

KockarCZBricks uses a configured minimum of 299 Kč and [domestic Balíkovna rates](https://www.kockarczbricks.cz/page/delivery) of 110 Kč home or 78 Kč pickup for one parcel through 13,499 g. Check these terms and the packed weight before relying on a plan. Loose stock and prices refresh independently of these configured rates. Other sellers' delivery tables are checked during search. Pickup may involve multiple stores or collection points. Travel, cash-on-delivery charges, coupons, membership benefits, unusual package sizes and checkout-only fees are outside the calculation.

This is a finite comparison. It cannot cover all retailers, private sales or every marketplace seller. Shop layouts and availability can change. If a source fails, the app shows a warning or omits an unavailable price reference. A missing target inventory stops the lookup. A completed optimization applies only to the listed stock, edition assumptions, enabled channels, prices and fees. A partial plan prioritizes the number of pieces covered before minimizing the price of those pieces. No resale value is assumed for leftovers.

## Privacy and reproducibility

The companion runs on this computer at `http://127.0.0.1:41752`. If that port is in use, run `node BrickOptimizer.server.cjs --port=41753 --open`. Close the service window or press Ctrl+C to stop it. No account, postal address or payment details are required.

The browser requests one set number, delivery option and optional inventory version from the local service. The service downloads public catalog files and seller pages. During a price search it sends the selected public set's part IDs, colors and counts to KockarCZBricks and, for Czech home delivery with exchange data, to the bricks24 guest checker. The latter keeps the public list for seven days. The local cache keeps its stock result and discards the temporary link, form token and guest cookies. Shops can see the network request. The companion never receives or transmits owned stock, private files, quote text or edited bills. Marketplace uploads and external guest searches are manual. The planner never uses a cart or places an order.

Public downloads are cached under `.brick-cache` beside the server. In a source checkout this is `dist/.brick-cache`. Catalogs are reused for up to a day and price responses for up to an hour. **Sources** records timestamps. A saved project or offline HTML snapshot keeps the original data until you explicitly run a new search. A refresh of the same home-delivery set, version and quantities retains dated marketplace quotes and basket estimates. Their CZK amounts do not update automatically. Save the project before changing set, version or destination mode. Keep these files private and respect the source providers' terms. The distribution includes only original sample data and code.

BrickOptimizer is independent. LEGO® is a trademark of the LEGO Group, which retains copyright in its original materials, including instructions and images. The LEGO Group does not sponsor, authorize or endorse this project. All other marks and materials belong to their respective owners.
