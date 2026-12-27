# BrickOptimizer · First build

Extract the ZIP and open **BrickOptimizer.html** in a recent desktop version of Edge or Chrome. You can move the HTML file anywhere. It runs offline and includes the example, solver, 3D inspector and component licenses.

The Harbor Lighthouse, its three donors, their identifiers and all prices are examples. They do not represent real listings.

## Try the example

1. Open a donor row to see which pieces the plan uses. Expand **Loose parts** for the individual lines.
2. Turn **Donor sets** off. Buying the remaining pieces loose costs €132.67 including shipping. Turn it back on for €50.32.
3. Choose **View 3D**, then the eye next to the transparent blue 1×1 brick. The four highlighted pieces are inside the tower. Close the inspector and turn on **Flexible hidden colors**. The total drops to €41.56. The two visible blue pieces retain their color.
4. Switch to **BOM only** to see how far your own inventory takes you. **Export plan** offers the parts lists, an allocation report and a printable build sheet.
5. Use **Save project** for a durable copy. The browser may restore your last workspace. You can reopen a saved project through **Import BOM**.

## Start with your own files

1. Choose **Import BOM** and load the build you want. CSV, TSV, part-only Wanted List XML, LDraw LDR or MPD and some readable Studio IO files work. If the file is encrypted, export a Parts List or LDraw file in Studio. Set the currency and keep part and color IDs in one catalog.
2. Under **Inventory**, add loose pieces or a set you already own and can dismantle. Skip this step if you have no inventory.
3. Under **Offers**, add one donor with its contents and price, or use **Import multiple donor sets**. For several donors, select the files together, fill the price column and check seller, stock and shipping. **Import prices** accepts loose prices or a full list of offers.
4. In **Planner**, choose the channels to include. Check any shortfall before comparing costs. Each seller charges one flat shipping fee per channel. Include tax in your prices. Verify quantities, minimum orders, condition and delivery before buying.

No file is uploaded, no prices are fetched and no purchase is authorized. The app can only compare the offers you give it. A BOM match cannot establish structural safety.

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
