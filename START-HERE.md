# BrickOptimizer · Start here

## Look up a real set

1. Extract the ZIP to a writable folder. With [Node.js 24](https://nodejs.org/) or newer installed, double-click **BrickOptimizer.cmd** on Windows. On macOS or Linux run `node BrickOptimizer.server.cjs --open` in this folder. Leave the local service running while searching. Close its window or press Ctrl+C to stop it.
2. Choose the **40768** shortcut, or enter a number such as **75192** and choose **Find set**. The first search downloads the public catalog. Home delivery includes Czech and German sellers and Pick a Brick, priced in CZK for Czechia. Pickup uses domestic stores. **BOM only** loads the bill of materials without contacting stores.
3. Compare the three routes, then expand a seller's purchases. If a whole set is available, its delivered price becomes your starting **Spending limit**. Set a different amount or remove the limit to see the maximum possible coverage. Exclude sellers or turn on **New pieces only** under **Plan settings**.
4. A partial price pays for the covered pieces only. **Export plan → Missing only** lists what you still need. **Sources** shows timestamps and delivery assumptions. Check the set edition, fee, stock and packed weight before buying. The planner never places an order.

### Start with your own sets

For a Rebrickable target, choose **Inventory → Add sets by number**. Paste the numbers of sets you can dismantle, then choose **Preview sets**. Adjust copies and check the new matches before adding them. The connected app looks up public inventories. A saved offline project can reuse bills already in that file.

Uncheck any set you want to keep assembled. For an incomplete box, choose **To loose parts** and edit the counts. Avoid including the same pieces in an inventory file and a set. To compare with buying everything, turn off **Use my inventory** in **Plan settings**.

### Test a discounted donor

Choose **Donors + loose** and open **Plan settings**. Enter a spending limit and select **90%** to look for an affordable partial rebuild. For a strict 499 Kč ceiling use 498.99 Kč. The goal counts pieces, so check the missing list for structural parts. Remove the limit and choose **100%** to see how much stock is available.

Use **Check a donor deal**, enter an Alza or Allegro set number, then review the matching pieces. Enter the seller's actual price, delivery, condition and stock. Separate sellers incur separate shipping. You can independently choose home delivery, parcel pickup or prearranged Bohumín collection for KockarCZBricks when that source is available. Travel is extra.

### Compare the rebuild with a complete box

Choose **Donors + loose** to exclude the original. **Pick a Brick alone** shows how many components the manufacturer's shop lists and the corresponding delivered cost. If the set includes catalog figures or sticker sheets, try **Model only**. Printed pieces remain required. Compare complete plans with complete plans.

For home delivery, choose **BrickLink** or **Brick Owl**. Download the missing pieces or the full list and review any ID omissions. Use the marketplace link yourself, select EU sellers shipping to Czechia and check condition, quantities, fees, VAT and shop minimums. Choose **Add EU quote** to include confirmed prices, one quote per seller. For a combined estimate without individual prices, choose **EU baskets**. These totals stay separate. No keys are needed. Marketplace seller prices are not collected automatically.

Open a seller's CSV in the plan to see that order's items. Pick a Brick orders have separate files of up to 200 lines. Uploaded files, stock you own, marketplace quotes and edits stay local. Stock checks send the public set list to KockarCZBricks and, for home delivery, bricks24. The latter keeps the list for seven days. Refreshing the same home-delivery inventory keeps local marketplace quotes and their original dates. Save before switching sets. [How set search works](https://github.com/mrgrumpypug/BrickOptimizer/blob/main/docs/lookup.md) explains the sellers, limits and cache.

**Appearance** in the top bar offers System, Dark and Light. System follows the device and defaults to dark when no preference is available.

## Work offline

Open **BrickOptimizer.html** directly in a recent desktop version of Edge or Chrome. You can move the HTML file anywhere. It runs offline without Node.js and includes the example, solver, 3D inspector and component licenses. Import a saved project to work with previously downloaded prices.

## Try the example

The Harbor Lighthouse, its three donors, their identifiers and all prices are examples. They do not represent real listings.

1. Open a donor row to see which pieces the plan uses. Expand **Loose parts** for the individual lines.
2. Turn **Donor sets** off. Buying the remaining pieces loose costs €132.67 including shipping. Turn it back on for €50.32.
3. Choose **View 3D**, then the eye next to the transparent blue 1×1 brick. The four highlighted pieces are inside the tower. Close the inspector and turn on **Flexible hidden colors**. The total drops to €41.56. The two visible blue pieces retain their color.
4. Switch to **BOM only** to see how far your own inventory takes you. **Export plan** offers the parts lists, an allocation report and a printable build sheet.
5. Use **Save project** for a durable copy. The browser may restore your last workspace. You can reopen a saved project through **Import BOM**.

## Start with your own files

1. Choose **Import BOM** and load the build you want. CSV, TSV, part-only Wanted List XML, LDraw LDR or MPD and some readable Studio IO files work. If the file is encrypted, export a Parts List or LDraw file in Studio. Set the currency and keep part and color IDs in one catalog.
2. Under **Inventory**, add loose pieces or a set you already own and can dismantle. Skip this step if you have no inventory.
3. Under **Offers**, add one donor with its contents and price, or use **Import multiple donor sets**. For several donors, select the files together, fill the price column and check seller, stock and shipping. **Import prices** accepts loose prices or a full list of offers.
4. In **Planner**, choose the channels to include. Check any shortfall before comparing costs. Shipping applies once per order, with an optional lower rate based on the subtotal. Include tax in your prices. Verify quantities, minimum orders, condition and delivery before buying.

File imports stay local. The planner can only compare the offers you load or retrieve. A BOM match cannot establish structural safety.

## Reproduce the sample from scratch

Use the files in the **examples** folder. Start in EUR.

| Action | File or files |
| --- | --- |
| Import BOM | `harbor-light.ldr` for the step view or `target.csv` for a parts list with four hidden quantities already marked |
| Inventory → Import inventory | `owned.csv` |
| Offers → Import multiple donor sets | Select `560523.ldr`, `89520.ldr` and `74123.ldr` together. Load `set-prices.csv` as the price sheet. |
| Offers → Import prices | Add `loose.csv` to the donor listings. Leave replacement off. |

Expect 285 required pieces, 27 owned, 232 from donors and 26 loose. If you started from the LDR file, use **View 3D** to mark the group of four internal transparent blue pieces before trying flexible colors.

You can also import `offers.csv` alone in place of both offer steps. It includes the same three donors, the loose offers and a competing price for the complete kit. Opening `demo.json` restores the full example.

Read [the repository guide](https://github.com/mrgrumpypug/BrickOptimizer/blob/main/docs/inputs.md) for all formats and limits. [The license](LICENSE) permits noncommercial use and requires a separate signed revenue-sharing agreement before commercial use. Its automated retrieval restrictions apply to this package.
