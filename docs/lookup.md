# Search by set number

[Download the starter ZIP](https://github.com/mrgrumpypug/BrickOptimizer/releases/latest/download/BrickOptimizer-starter.zip) and extract it. Run **BrickOptimizer.cmd** on Windows or **`node BrickOptimizer.server.cjs --open`** in the extracted folder. Set search needs Node.js 24 or newer. From a source checkout, use `npm ci`, `npm run build` and `npm start`.

## Try the Ultimate Collector Series Millennium Falcon

1. Enter **75192** or **75192-1**. Choose **Home delivery** or **Pickup** for Czech offers in CZK. Select **Find set**. The first search downloads the catalog and checks pages of in-stock sets. Canceling keeps the preceding project.
2. Select **View BOM** to see part numbers, color names and quantities. Compare the total with the [manufacturer's 7,541-piece count](https://www.lego.com/cs-cz/product/millennium-falcon-75192). A set suffix and a BOM version are distinct. The latest inventory version is selected initially. When alternatives exist, change the version next to the search field and search again.
3. **Include original** lets the complete kit compete with donor sets and loose pieces. **Donors + loose** excludes the original. **Loose only** excludes all whole sets. Your active inventory counts toward every route. Use **Plan settings** to disable stores or require new condition.
4. When a complete set is quoted, its lowest loaded delivered price sets the initial spending limit. Edit or remove it to answer a different question. Without a limit the solver will pay for even a very expensive donor to cover one more missing piece. Check the number missing alongside each cost. A partial plan shows how many additional pieces lifting the limit could cover. With exact colors you can filter the **Missing** tab to see only the parts that remain unavailable, then use **Unavailable at any budget** to export that stock gap separately.
5. Expand an order for quantities, seller links, loose lot IDs and prices. **Export plan** includes order, allocation, missing-parts and loose-purchase CSV files. Only items in the plan contribute to its displayed price. Use **Save project** for a reproducible snapshot of inputs before a fresh search replaces the quotes. Compatible owned inventory, excluded sellers and the condition filter stay local. Refreshing prices for the same set keeps the route and any edited or removed limit. A limit equal to the previous whole-set price tracks the next whole-set quote.

**BOM only** in the search bar skips the shops. In **Plan settings**, the same option ignores existing offers without deleting them. Saved projects can be opened in the offline HTML. If you have other quotes, add or replace them under **Offers** in the same currency and catalog. See [file formats](inputs.md).

## What the search covers

| Source | Role and limits |
| --- | --- |
| [Rebrickable downloads](https://rebrickable.com/downloads/) | Public set, inventory, theme, part, color, figure and nested-set tables. The importer expands child inventories, excludes spares, and reports differences from the declared count. It retains original part and color IDs. |
| [Legenio](https://www.legenio.cz/doprava/) | In-stock sets with immediate physical stock counts. For “more than N” units the search uses N. Domestic Balíkovna home or pickup with the published free-shipping tier. |
| [Czech RepuBrick](https://eshop.czechrepubrick.cz/info/doprava.html) | Available sets in a matching catalog theme. One copy per listing because bulk quantities are unconfirmed. PPL home or Parcelshop with prepayment and the published reduced rate. |
| [Sparkys](https://www.sparkys.cz/moznosti-doruceni/) | Pickup only. In-stock whole sets with published quantities and free shop pickup. Confirm availability at the desired branch. |
| [KockarCZBricks stock checker](https://www.kockarczbricks.cz/doplnit/en/seznam) | Exact loose lots returned by the seller's Rebrickable conversion, with new or used condition and finite stock. Ambiguous conversions and duplicate physical lot IDs are excluded. The app ignores alternate part suggestions. |
| [Brickuj](https://brickuj.cz/lego/) | Where available, a price comparison link in **Sources**. Advertised prices lack confirmed delivery or marketplace fees and are excluded from optimization. |

The loose-parts adapter uses a configured minimum of 299 Kč and [domestic Balíkovna rates](https://www.kockarczbricks.cz/page/delivery) of 110 Kč home or 78 Kč pickup for one parcel through 13,499 g. Check these terms and the packed weight before relying on a plan. Loose stock and prices refresh independently of these configured rates. Other sellers' delivery tables are checked during search. Pickup may involve multiple stores or collection points. Travel, cash-on-delivery charges, coupons, membership benefits, unusual package sizes and checkout-only fees are outside the calculation.

This is a finite comparison. It cannot cover all retailers, private sales or every marketplace seller. Shop layouts and availability can change. If a source fails, the app shows a warning or omits an unavailable price reference. A missing target inventory stops the lookup. A completed optimization applies only to the listed stock, edition assumptions, enabled channels, prices and fees. A partial plan prioritizes the number of pieces covered before minimizing the price of those pieces. No resale value is assumed for leftovers.

## Privacy and reproducibility

The companion runs on this computer at `http://127.0.0.1:41752`. If that port is in use, run `node BrickOptimizer.server.cjs --port=41753 --open`. Close the service window or press Ctrl+C to stop it. No account, postal address or payment details are required.

The browser requests one set number, delivery option and optional inventory version from the local service. The service downloads public catalog files and seller pages. During a price search it sends the selected public set's part IDs, colors and counts to the loose-stock checker. Shops can see the network request. Private files, manual changes and owned stock are never sent. The planner never uses a cart or places an order.

Public downloads are cached under `.brick-cache` beside the server. In a source checkout this is `dist/.brick-cache`. Catalogs are reused for up to a day and price responses for up to an hour. **Sources** records timestamps. A saved project or offline HTML snapshot keeps the original data until you explicitly run a new search. Keep these files private and respect the source providers' terms. The distribution includes only original sample data and code.

BrickOptimizer is independent. LEGO® is a trademark of the LEGO Group, which retains copyright in its original materials, including instructions and images. The LEGO Group does not sponsor, authorize or endorse this project. All other marks and materials belong to their respective owners.
