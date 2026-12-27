# From a parts list to a build

A builder wants a discontinued model. The useful answer might be two inexpensive donor sets from one shop, a plate from a second shop and eleven pieces already in a drawer. Every number in that recommendation should trace back to a bill of materials, a price and a decision the builder can change.

## 1. Rebuild planning

Start with known part IDs, colors, quantities and seller quotes. Return a reproducible purchase plan, a per-piece allocation, unused donor pieces and a shortfall list. Compare delivered costs. Let builders disable channels and run a collection-only check. Never spend money. An unpriced or unavailable piece must stay visible.

Treat the exact design as the default. A builder can identify quantities hidden inside the model and opt into other colors of the same part. That choice should be reversible and every substitution traceable.

## 2. Booklet digitization, then video, then web

1. Index personal or licensed instruction booklets locally. Retain the source page, step, camera, scale and candidate part placements. Allow a person to correct a scan, select an alternative and replay the result.
2. Recover assembly changes from video across keyframes. Distinguish an identical step shown from a new angle from an actual part addition.
3. Accept authorized web sources through adapters with recorded terms, provenance and access dates. Keep ingestion separate from publication and training rights.

Use an editable assembly graph with stable placement IDs, part and color identifiers, transforms, connections, ordered steps and reusable submodels. Derive a BOM from that graph. Compare to a trusted inventory and reopen exported models independently. Target LDraw interchange and eventual verified Studio .io output. A parts list alone cannot recover placement or build order.

## 3. Reconstruction and learning

Begin with multi-view photographs, then test single images with occlusions. Estimate cameras and occupied volume, propose discrete parts, solve for valid placements and rank alternate assemblies. Keep observed surfaces separate from inferred interiors. Show multiple plausible interiors when the views do not determine the answer.

An orchestrator should give learned models bounded jobs such as detecting a callout, estimating a pose or suggesting a part. Deterministic checks should enforce inventory conservation, allowed orientations, collision rules, clutch connections, load paths and feasible step order. Log each rejected proposal and its reason. Revisit uncertain regions using new views or human corrections.

Use reviewed, rights-cleared examples for the next training cycle. Separate training and evaluation by model family. Keep a versioned holdout, compare part/color counts, placement accuracy, order, hidden-part uncertainty, export round trips and physical build results. Promote only reviewed improvements and support rollback. Never treat a model's own guesses as ground truth.

## 4. Inventory, recipes and original designs

Identify and count loose pieces from photos, surface ambiguous detections for correction and reconcile duplicates between scans. Rank builds by available stock, cost to finish and which owned models would be dismantled. Lock favorite sets. Finally generate original builds within constraints, complete with sourcing, build order and an audit of unresolved physical checks.

## Why size changes need a separate check

Four 1×1 bricks can occupy the same space as a 2×2 while attaching to different subassemblies or moving independently. A substitution needs placement-level evidence of adjacency, height, interfaces above and below, clearances, visibility, step order, structural role and motion. Preserve the original placement IDs and require an explicit review of proposed edits. A BOM optimizer must never infer structural interchangeability from counts or price.
