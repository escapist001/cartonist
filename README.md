# Cartonist

**Fold the same carton you print.** A browser-based packaging studio for prototyping a box before ordering samples. Change three dimensions, add your artwork, test every fold in 3D and take a full-size dieline to the printer.

[Open the studio](https://escapist001.github.io/cartonist/) · [Printable examples](https://github.com/escapist001/cartonist/releases/latest) · [Инструкция на русском](docs/ru.md) · [Checks](https://github.com/escapist001/cartonist/actions/workflows/pages.yml)

[![Cartonist displaying an illustrated citrus tea box and the controls for print dimensions and artwork](public/preview.jpg)](https://escapist001.github.io/cartonist/)

## From a screen to a sample

1. Start with **Yuzu**. Its 76 × 43 × 125 mm body unfolds into a 252 × 247 mm sheet. Drag to turn it, click a face for a straight-on view or pull the bottom slider to see the hinges in action.
2. Enter the width, depth and height in millimetres. Press Enter or leave a field to apply it. **Fit to one A4** shows the smaller dimensions before you apply them. Undo restores the original size.
3. Pick a template and set the colors and label. **Upload motif** changes the shared illustration. **Images by panel** opens the individual artwork editor. Switching templates keeps your panel images and measurements.
4. Choose **Dieline** to check the layout. Export a full-size PDF, tiled A4 pages, SVG, a transparent PNG of the current view or an editable project file.
5. For a paper mock-up, print at **100% / Actual size** and check the 50 mm scale. Align matching marks, tape the sheets together, cut solid lines and crease dashed lines. Glue the thin side tab inside, fold the small side flaps and tuck in the lids.

![The unfolded template with a continuous cut path and dashed crease lines](docs/dieline.jpg)

## A different image on every panel

Select a face in 3D and press **Edit**, or click directly on the dieline. All 13 panels are editable, including the glue tab and the two lid tucks.

![Positioning a citrus illustration on a single carton panel](docs/panels.jpg)

- Drop, paste or choose an image. Fill the surface or fit the complete image. Drag to position, use the arrows for precision and Shift for larger steps.
- Rotate in quarter turns, zoom from 10% to 400% or keep the design underneath a transparent logo. The resolution indicator estimates effective print density at the current size and zoom.
- Copy a crop, switch panels and paste it. **Apply** commits the entire session as one undoable edit. **Cancel** restores the starting artwork.
- The project file stores every image and placement. Your browser saves image drafts in IndexedDB. Uploaded artwork never goes into a share URL. Version 1 projects still open.
- After the first online visit finishes caching the editor, reopen it offline to adjust a saved draft or create a PDF. Only the application files are cached by the service worker.

## How the geometry stays in sync

| Component | Implementation |
| --- | --- |
| [Parametric net](src/net.ts) | Thirteen panels defined in millimetres, a closed perimeter of 32 segments and twelve hinges. Tests independently transform the corners back into 3D and check the assembled edges. |
| [Folding mechanism](src/stage.ts) | Three.js groups rotate about the same lines used by the PDF. Bevelled cardstock, a procedural fibre texture, ray picking and camera framing based on the projected outline. |
| [Artwork](src/artwork.ts) | One Canvas 2D composition per panel. The studio reuses the layout at higher pixel density for the print files. Fonts and artwork ship with the application. |
| [Print layout](src/output.ts) | Cut and fold stay separate vector paths. Each printed panel is clipped to its polygon. The A4 planner chooses portrait or landscape to minimize the sheet count, with a 10 mm overlap for registration. |
| [Single-page fitting](src/fit.ts) | Bounded search for the largest uniform scale that meets the actual paper margins and dimension limits, rounded to millimetres. |
| [Portable design](src/project.ts) | Validated JSON with a version field. Designs without uploads can travel in a URL fragment. Uploaded graphics travel only in a project file. |

![A halfway fold of the Orbit carton showing its panels and flaps](docs/assembly.jpg)

## Run and test

Node.js 24 and npm. No environment variables or API keys.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run build
npm run test:e2e
```

Local browser tests use Google Chrome. The GitHub workflow installs Chromium, tests the production build and publishes it to Pages only after the checks pass.

## Practical limits

- Straight tuck paper prototype, one structural family. Width 28–155 mm, depth 18–110 mm, height 50–245 mm. No allowance for board thickness, bleed, spot inks or commercial cutting tolerances. Test on thin paper before use.
- Artwork is rasterized, with vector cutting and creasing lines in PDF and SVG. Printer settings affect physical size. The studio does not perform color proofing.
- WebGL 2 powers 3D. A browser without it can still edit and export the flat net. [Mobile layout](docs/mobile.jpg).
- Local drafts belong to this browser. Download the project before clearing site data. Links include the label text. Individual PNG, JPEG and WebP files up to 8 MiB are resized locally to at most 1,600 pixels on their longest edge. Project imports are limited to 42 MB.

The yuzu illustration was generated for this project with OpenAI ImageGen. Orbit, Riso and Grove graphics are drawn in code. [Third-party notices](public/THIRD_PARTY_NOTICES.txt).
