# Harbor Lighthouse

This is an original inventory and placement fixture. All four models, names, set numbers, shops and prices are illustrative. No third-party model, instruction page or reference photograph is bundled. An offer called **Complete retired kit** contains the target inventory, which lets the solver consider buying the original set as another candidate.

| Supply | Pieces used | Pieces received | Price |
| --- | ---: | ---: | ---: |
| My inventory | 27 | 33 | €0.00 |
| [560523 · Coastal Cottage](../examples/560523.ldr) | 155 | 156 | €12.90 |
| [89520 · Signal Station](../examples/89520.ldr) | 65 | 75 | €7.95 |
| [74123 · Harbor Tug](../examples/74123.ldr) | 12 | 53 | €3.95 |
| 15 loose listings | 26 | 26 | €22.03 |
| Shipping | | | €3.49 |
| **Complete target** | **285** | | **€50.32** |

The target has 56 part and color combinations. The exact plan leaves 52 purchased pieces unused. The comparison with donors disabled costs €132.67 including shipping, a difference of €82.35. No credit is assumed for spare pieces.

## Why the blue bricks matter

The target includes six transparent blue 1×1 bricks. Two belong in visible surfaces. The remaining four sit inside the tower. The example marks only those four as hidden and starts with exact colors enabled.

![Original model with four internal bricks highlighted in the tower](interior.png)

Selecting **Flexible hidden colors** uses two owned red 1×1s, one red 1×1 from the Signal Station and one black 1×1 from the Tug. This reduces the loose quantity from 26 to 22. At €2.19 each, that saves €8.76. The revised delivered cost is €41.56. The model still calls for six separate 1×1 pieces. The sizing question requires a future placement and connection check.

The inspector identifies 20 surrounded pieces in this model, including the group of four. It does not automatically mark every enclosed part. The builder chooses which counts can change.

## Reproduction

[The walkthrough](../START-HERE.md) describes the file route. The CLI equivalent for the exact result is

```sh
node src/cli.ts examples/demo.json --format orders
node src/cli.ts examples/demo.json --flex --format allocation
```

[The fixture generator](../scripts/example.py) uses a stud and plate grid. It rejects overlapping cells, elevated pieces without a supporting contact, disconnected assemblies and an unobstructed cardinal ray from a deliberately hidden interior cell. These are fixture checks. They do not prove physical stability, color availability or a manufacturable design. Steps in the LDR files group placements by elevation.

Run the following from the repository root with Python 3.11 or later to regenerate the inventories and local model descriptions. The optional second command uses a new background Blender 5.3 process to regenerate the four preview illustrations. Neither tool is required for the app or the regular build.

```sh
python scripts/example.py
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P scripts/render.py
```

The Blender display meshes use original rectangular bodies and studs with simplified undersides. Each model is one object. The material and wireframe checks used the base mesh before bevels. The browser builds its own smaller, instanced previews separately.

| Illustration | Pieces | Base triangles | Evaluated triangles | Materials |
| --- | ---: | ---: | ---: | ---: |
| Lighthouse | 285 | 63,436 | 299,452 | 16 |
| Cottage | 156 | 40,436 | 187,316 | 14 |
| Signal Station | 75 | 12,804 | 62,868 | 9 |
| Tug | 53 | 13,532 | 62,796 | 6 |
