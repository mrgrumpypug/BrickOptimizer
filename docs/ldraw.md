# Import an LDraw parts list

Use a UTF-8 `.ldr` or `.mpd` file with the main model first. Put every referenced
submodel in the same file with a `0 FILE` header. Each external numbered
`.dat` reference counts as one item. The importer never opens another file,
looks up a catalog or downloads a parts library.

## Example

This model uses a small assembly twice in color 4 and once in color 1.

```text
0 FILE Stand.ldr
1 4 0 0 0 1 0 0 0 1 0 0 0 1 Leg.ldr
1 4 40 0 0 1 0 0 0 1 0 0 0 1 Leg.ldr
1 1 80 0 0 1 0 0 0 1 0 0 0 1 Leg.ldr
0 FILE Leg.ldr
1 16 0 0 0 1 0 0 0 1 0 0 0 1 3005.dat
1 0 0 -24 0 1 0 0 0 1 0 0 0 1 3024.dat
```

| Part | LDraw color | Quantity |
| ---- | ----------- | -------- |
| 3005 | 4           | 2        |
| 3005 | 1           | 1        |
| 3024 | 0           | 3        |

Color 16 takes the parent reference's color through any number of levels.
An explicit color such as 0 stays fixed. The importer counts each use of a
submodel, including repeated uses at the same position. Unreferenced sections
do not add parts.

## Before comparing prices

Use matching **LDraw part IDs and color codes** across the target, owned
inventory and offers. A color number in another catalog may mean something
different. The importer keeps variants, prints, assembly suffixes and
`bl_` prefixes intact. It normalizes case and drops the library path and
`.dat` extension. File names may include spaces, and submodels can omit the
extension. Named submodels must match their references after case and
separator normalization.

Review the rows for custom identifiers, shortcuts, hoses, stickers and
assemblies. A shortcut counts as one referenced design even if the physical
assembly contains multiple pieces. The importer checks the shape of the ID
and accepts decimal colors. It cannot certify that an ID or color exists,
that a seller carries it, or that a model can be built. It checks transform
numbers for validity but does not infer replacements, hidden parts or
structural strength from geometry.

## Inspect and export original placements

The **View 3D** control appears on targets with a model. Drag to rotate, Shift-drag to pan and scroll or pinch to zoom. With the canvas focused, use the arrows, plus, minus and Home. The slider follows top-level steps. Each submodel appears as one assembly when its parent references it.

The preview draws simplified rectangular bodies and studs. Pink diamonds denote unknown shapes. Colors are approximate and the preview shows transparent colors as solid. In **Interior check**, the eye highlights a group through the surrounding model. Approving a group raises the hidden quantity for that part and color to the reviewed count. The switch for flexible colors is separate. All proposals require a supported model on one grid. The [architecture](architecture.md) describes the conservative check and its limitations.

**Original placements · MPD** exports the anonymous section graph. It retains the original part IDs, transforms, colors, nested references and nonempty step boundaries. It drops unrelated sections, author information, images, comments, names, view rotations and other metadata. Keep your original file. The MPD does not apply shopping substitutions or reproduce Studio instructions.

## When import stops

- For a missing or empty submodel, embed its complete contents and use a
  unique name. Remove circular references and misplaced model lines outside
  `FILE` sections.
- Set an explicit color when a part inherits color 16 all the way to the root.
  Replace edge color 24, direct RGB or custom color definitions with ordinary
  LDraw colors.
- For embedded part definitions, raw geometry, primitives, flexible geometry
  or special inventory rules, export and review a parts list instead. The
  importer rejects known directives that can alter counts or colors. It
  ignores comments, step markers, image data and other metadata. Vendor
  extensions that change what to buy need manual review.

## Implementation notes

[`parseLDraw`](../src/formats/ldraw.ts) indexes the file, follows the reachable
references and accumulates copy counts by inherited color before processing
each child. This avoids recursive calls and copying entire subassemblies.
Counts must remain exact JavaScript integers. [Tests](../tests/ldraw.test.ts)
cover nesting, reuse, inheritance, malformed input, cycles and overflow.

The [LDraw file format](https://library.ldraw.org/documentation/ldraw-file-format/ldraw-file-format-specification)
defines type 1 references and colors. The [MPD extension](https://library.ldraw.org/documentation/ldraw-file-format/multi-part-document-mpd-and-image-embedding-data-language-extension)
defines the main model, subfiles and data sections. The [part numbering standard](https://www.ldraw.org/part-number-spec.html)
describes variants, shortcuts and printed parts.
