# Architecture and decisions

BrickOptimizer has three independent layers. Inputs become a validated project. A numerical planner selects integer purchases. A separate allocator reconstructs a human-readable build from the selected supply. The browser and the CLI share this code.

## Trust boundaries

- [Owned sets](../src/core/collection.ts) group parts in a Rebrickable project. The ordinary `owned` rows are the entire available inventory, including enabled group quantities exactly once. Optional `ownedSets` records carry a canonical number, inventory revision, per-copy bill, copy count and availability. The validator rejects duplicate groups, unsafe sums and group quantities exceeding available stock. Setting a group aside subtracts only its own quantities. Converting it to loose parts removes the grouping and preserves those quantities. Project saves and same-catalog searches keep groups, while a replacement inventory clears them. Older readers see the available stock and lose the grouping when saving.

- [The project model](../src/core/project.ts) validates catalog, quantities, stock, fees, currency, settings and optional geometry on import. Identifiers remain strings. A part key is the pair of part and color within one catalog. A shop key is the pair of channel and seller. Its orders have a batch number when a listing limit applies. A set number can have multiple independent listing IDs.
- The [file readers](../src/formats/) accept selected local sources. The Studio reader considers one unencrypted root `model.ldr`, checks its length and CRC, and never writes an archive member to disk. The XML reader rejects document types. Batch filenames select only explicitly supplied files. The Rebrickable join streams ordinary or gzip CSV and stores relevant records.
- The [browser build](../scripts/build.mjs) embeds the application, two workers, fonts, original illustrations, demo, third-party notices and compressed HiGHS WebAssembly. The standalone HTML and saved HTML snapshots block outgoing connections through a content security policy. The [loopback companion](../src/live/server.ts) changes only the connected marker and same-origin connection policy when serving the application. Neither build includes analytics, accounts or a purchasing API.
- [Connected search](lookup.md) accepts a public set number, delivery option and optional inventory version. It binds to 127.0.0.1, restricts the host and origin, requires a custom same-origin lookup header and rejects uploads. The server serves the bundled app, a status string and an event stream for one active lookup. Closing the stream aborts the request. The [outbound reader](../src/live/remote.ts) allows specific HTTPS hosts and paths, paces requests per host and replaces cached responses via a temporary file. General requests reject redirects. The [bricks24 guest adapter](../src/live/guest.ts) accepts one form response with status 302 or 303 and a strictly checked same-site list path. It discards the temporary URL, cookies and form token. Only a public catalog BOM can reach a loose-stock checker. No local project is submitted.
- The [catalog adapter](../src/live/catalog.ts) reads the parent and child inventory indexes first. It streams the large parts table for reachable inventories, rejects cycles and expands multiplicities for sets and figures. The selected edition controls the target and the original-set benchmark. Other sets use their newest edition. Exact overlap selects candidate donors. Every candidate retains its complete BOM for later accounting. Seller failures surface as warnings. A missing target fails the lookup.
- The browser stores one workspace locally when permitted. Storage failure leaves the project active in memory and shows a warning. A project JSON file is a portable copy of the input, including quotes and inventory. Keep it private. A plan JSON file contains only the calculated result. The [workspace codec](../src/core/workspace.ts) interns repeated part and color pairs for transport, browser storage and offline HTML snapshots. It validates restored rows and reads earlier workspaces. HTML snapshots start from their embedded project every time and leave the main autosave untouched. Appearance is an independent local preference.
- Recalculation runs in a worker. Changing an input invalidates the previous answer. Superseded computations are terminated, and the UI checks the request ID before showing results. The model geometry is omitted from the pricing worker. Closing the model inspector terminates its separate expansion task and releases drawing resources.

## Optimization contract

All prices in the objective use integer hundredths of a single project currency. Standard price files must use that currency. In Czech home delivery, [foreign quote conversion](../src/core/europe.ts) uses the saved CNB rate as an integer ratio. Each individual unit and fee is rounded half up to hundredths of a koruna. Foreign loose-shop minimums and service waivers use the native subtotal so a rounded unit cannot trigger a discount early. A bank conversion of the entire invoice can differ.

A model unit is one complete donor set, one catalog figure or one loose piece. Listings have finite stock. Owned pieces cost zero. Model-only scope subtracts the components of each catalog figure with its multiplicity and identified sticker sheets. Shared part IDs stay in demand for the quantities used elsewhere. The complete original is recognized by the full target and catalog number. The scope change initially excludes it.

[The solver](../src/core/solver.ts) builds a sparse integer model with numeric coefficients. It never interprets user text as optimization syntax. A listing enters the model only if at least one piece could serve the target. Its integer purchase variable is bounded by the seller's stock. The solver can tighten this to the greater of the copies needed to supply any useful component and those needed to reach the largest order minimum or delivery threshold using that listing alone. Zero-price copies cannot contribute to a spending threshold. Additional copies beyond these bounds cannot improve coverage, meet a new threshold or reduce cost.

For each seller and channel, skip stores whose entire useful stock cannot meet the minimum subtotal. Otherwise link quantities to a binary order indicator where a fee or minimum applies. The indicator incurs the regular delivery and service charges and enforces the merchandise minimum. Two independent binary variables can subtract the delivery discount and waive the service charge when the order is active and each respective subtotal qualifies. Any spending limit bounds the full delivered cost. A deal may justify buying extra copies of useful items, which appear in leftovers. The planner does not choose unrelated filler products.

### Split orders

A line-capped seller supplies loose stock with no minimum, in this model one batch per listing. The first solve relaxes the cap. A balanced packing of those same purchases attaining the same total charge certifies the relaxed optimum. If the fee differs, a second integer model assigns each listing to at most one batch, enforces its line count, and charges fees independently. Each element's confirmed quantity limit applies across all batches. Splitting one listing across orders to exploit a threshold is outside this model.

For a cap of `L` and `N` listings, at most `ceil(N/L)` orders are needed. Any additional order can be eliminated by distributing its intact lines among unused slots in the others. Doing so cannot raise a fee, since the fee schedules are nonincreasing with spend and there is no batch minimum. The allocator verifies order costs and finite stock independently.

### Coverage comes first

For a given part, let `q[c]` be demand in color `c`, and `h[c]` the number explicitly allowed to change color. When flexibility is off all `h[c]` are zero. Let `A[c]` be available owned and purchasable supply of color `c`, including colors outside the target. Define

```text
fixed[c] = min(q[c] - h[c], A[c])
protected = sum(fixed)
coverage = min(sum(A), protected + sum(h))
```

At the default 100% target without a spending limit the model requires at least `fixed[c]` of each exact color and, when there are flexible slots, at least `coverage` units of this part in total. These bounds are simultaneously attainable by taking every available offer. After the protected demand is assigned, any surplus color of the same part can fill a flexible slot. For Rebrickable, the special uncolored ID 9999 remains isolated from every flexible group.

A spending limit can make all-stock coverage unaffordable. The bounded model instead uses integer covered counts restricted by exact stock and protected demand. For each flexible group its covered total cannot exceed demand, actual group supply or protected matches plus flexible slots. At 100% the first solve maximizes total covered pieces. This optimum becomes an equality for subsequent solves. The planner also keeps the all-stock bound as `maxAvailable`. Either a spending limit or a lower target can leave purchasable pieces out of the selected plan. With exact colors, `stockShortfall` gives each shortage even at unlimited spend. Flexible assignments can shift shortages between colors, so those plans show only the aggregate.

### Partial targets

For a target percentage below 100 the solver rounds up to the nearest whole piece on the active bill. With a spending limit, the first objective maximizes progress up to that count. With no limit, the lesser of the requested count and available stock can be required directly. Each route keeps the same target. A leading price comparison alone can be misleading if the routes have different coverage. The separate Pick a Brick reference always uses the entire active bill without a coverage setting.

For exact colors [the partial planner](../src/core/partial.ts) can prove lower bounds on price by enumerating the fee levels for up to six sellers. It divides each box price by the maximum number of useful pieces in the box, rounds down, and permits those units to be taken individually. It respects demand caps and relaxes the distribution of spending across sellers. A real cart can only cost as much or more. A single-store basket with no surplus can be accepted directly when these bounds exclude a cheaper basket and greater coverage for the same cost. Larger groups use the full integer model.

When a unique pair of loose shops can reach the lower bound only at fixed subtotals, positive integer weights on those subtotals give upper bounds on cheap piece counts. A smaller integer model tries to match that upper count with zero surplus at both exact subtotals. The shortcut succeeds only if every objective is certified. Otherwise the general solver runs. The stock diagnostic always uses the full eligible supply, even if an offer is too expensive to compete.

### Price and ties

The model minimizes the following quantities in order, fixing each optimum before the next solve.

1. Delivered cost, including each activated fee exactly once per qualifying order.
2. For a partial target, the negative of actual coverage. A bundle may include extra useful pieces at the same price.
3. The negative of exact color matches. When some groups are flexible, partial plans count exact matches in strict groups too.
4. Total purchased pieces, counting unused pieces in donor sets.

The color tie-break uses integer match variables bounded by original demand and actual same-color supply. In the unbounded formulation the fixed protected and owned baseline can be omitted from this objective. For exact colors the last pass can test a basket with no surplus at the proven price. This also works for a complete figure or another bundle alongside loose pieces. The solver skips that test when the current bundles alone exceed the minimum number of pieces needed. It checks the full purchased count, including unused bundle contents, before accepting a result at that minimum. Otherwise the unrestricted tie-break still runs. No tie can give up one cent. Equal baskets may still have the same objective vector. No resale value is assigned to leftovers.

HiGHS runs with zero relative and absolute MIP gaps. A zero gap can still conceal a one-unit price error in a large model with several discount thresholds. Before fixing a delivered price above the proven lower bound, the solver checks a second model with a ceiling one minor currency unit below it. It keeps required progress intact. Where coverage has already been maximized, it can instead check if the new ceiling still allows that coverage. The check repeats until the bound is met, the lower ceiling loses required coverage or the solver proves that ceiling infeasible.

Each accepted pass must report an optimum and pass independent checks of rounded integer bounds and constraint rows. Numerical failure, cancellation or a failed balance check yields no recommendation. This is solver-based optimality over the supplied offers, with the numerical limitations of a floating-point integer solver. It makes no claim about prices outside the project.

### Reconstruction and comparison

For exact colors, a feasible basket of loose parts and quoted figures can establish a cost ceiling when it covers all attainable units. A competing donor must fit within that ceiling after accounting for mandatory orders from other shops. For a seller that alone supplies several required rows, the largest of the cheapest qualifying listing prices is a lower bound. One bundle can supply multiple rows, so these prices are never added together. The solver takes the larger of this bound and the bound from independently priced loose pieces, then checks the seller's possible fees. Ties are retained. The solver preserves the unlimited-stock diagnostic when discarding individual offers over the spending limit. Failed solution checks stop the comparison.

[The allocator](../src/core/plan.ts) uses exact colors first across the entire target, with owned stock first within an exact match. Only then can surplus pieces fill remaining flexible quantities. Every allocated piece points to an offer or to inventory. Costs, covered units, shortfall, unused purchases and remaining owned stock must balance independently of the optimizer.

The planner can separately solve the same market without the original set, without sets and without color flexibility. A standalone Pick a Brick run uses the requested scope without stock already owned, channel exclusions, color swaps or a spend cap. The [seller importer](../src/formats/sourcing.ts) replaces a marketplace shop as a unit and rejects repeated stock identities across channels. Only an unambiguous element or an exact part and color mapping can identify a listing. Aggregate [estimates](../src/formats/estimates.ts) never enter the supply or objective. A worker can reuse solved routes when only the route selection changes. The cache key includes the normalized target, stock, prices, collection and all other settings. Savings are shown only for complete, comparable plans. A partial plan explicitly excludes unresolved quantities from its price. BOM-only mode excludes purchases.

[Tests](../tests/solver.test.ts) compare the result against complete enumeration of baskets in 250 seeded markets, including runs for order minimums, service fees, tiered shipping, spending limits and partial goals. An independent bipartite matching implementation assigns individual pieces and checks coverage, cost, exact matches and purchased quantity. Other tests cover repeated set purchases, seller fees, price ties, partial coverage and disabled sources.

## Model interchange and visibility

The [reader](../src/formats/ldraw.ts) indexes reachable model sections, rejects cycles and propagates color and multiplicity through a topological traversal. The pricing path does not expand repeated physical copies. The stored graph uses anonymous section names, type 1 references, transforms, colors and step boundaries. It omits free text, media, private filenames, viewing angles and other metadata. Only a model with the same part and color counts as the target can be attached. Manual edits to the target detach stale geometry, except when only the hidden count changes.

The [inspector](../src/core/assembly.ts) expands placements iteratively on demand and composes transforms through nested references. It shows the top-level step at which each submodel appears. Submodel step boundaries survive MPD export. The 3D view uses original simplified, instanced preview meshes. Unknown shapes get reference markers. It requires WebGL 2 and is independent of the numerical optimizer.

Enclosure suggestions are limited to the supported rectangular designs, known colors, upright right-angle orientations and a common grid. The check rejects overlapping bodies. It marks a piece exposed if any occupied cell has a face bordering air and propagates exposure through known transparent neighbors. Trapped air also counts as air. This intentionally misses some hidden parts. It does not model seams, optics, moving elements, clutch, instructions, stress, intentional color coding or future viewing angles. The builder reviews suggestions and separately enables color flexibility. Counts are stored by part and color. The original model is never recolored or structurally changed by the optimizer.

## Future boundaries

The next interface is a rights-aware, editable placement graph with stable placement IDs and provenance. Booklet, video and photo recognition should propose evidence-backed edits for deterministic checks. A BOM never implies a unique placement graph. See [the roadmap](vision.md) and [Studio file evidence](interoperability.md).

## RAM policy — all projects, including new applications

Explicit user instruction, reaffirmed 11 November 2026:

- Do not introduce arbitrary system-RAM safety reserves or free-RAM thresholds. Do not block admission, wait, pause, abort, disable a feature, or reduce requested quality because a physical-memory/commit snapshot or usage percentage crosses a guessed threshold. Let the operating system manage virtual memory/paging and let actual allocations determine success.
- Reserve host RAM only for a specific known workload we are deliberately protecting or scheduling. Document the owner/workload, evidence for the amount, lifetime/release point and explicit design reason. A generic "Windows needs headroom", an old 2 GiB/768 MiB constant, a model estimate alone, or preserving a legacy guard is not authorization.
- Keep memory telemetry nonblocking. Preserve proper ownership/unloading, streaming/chunking, cancellation, data integrity and handling of actual allocation/OOM failures. These do not justify adding a proactive RAM cutoff.
- Host RAM and GPU VRAM are separate; this instruction does not silently remove GPU-specific constraints or unrelated correctness/API/index limits. Do not disguise a RAM guard as a "budget", "preflight", "hardware admission" or "safety" rule.
- When encountering existing conflicting guards, report them as policy violations and follow the user's requested change scope. Do not restore them from old architecture/handoff/test expectations. Copy this policy into a new project's root instructions and architecture decisions when creating that project.
