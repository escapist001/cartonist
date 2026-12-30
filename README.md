# Cartonist

**[Design a box](https://escapist001.github.io/cartonist/)** · [One-sheet sample (PDF)](https://github.com/escapist001/cartonist/releases/download/v1.1.0/Yuzu-mini.pdf) · [Examples](https://github.com/escapist001/cartonist/releases/latest) · [Tests](https://github.com/escapist001/cartonist/actions/workflows/pages.yml) · [По-русски](docs/ru.md)

<a href="https://escapist001.github.io/cartonist/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/preview/cover.jpg">
    <img src="docs/preview/cover.webp" width="100%" alt="Scaling down the Yuzu illustration raises its print resolution from 127 to 300 ppi as the carton folds">
  </picture>
</a>

Cartonist lets you put a different image on each of 13 panels, fold the box in 3D and print a full-size paper prototype at home. I used the same millimetre coordinates for the hinges in Three.js and the fold lines in the PDF, so an edit to the lid changes both views.

## Print a series

[Open Editions](https://escapist001.github.io/cartonist/?view=editions) to try three tea blends on the same carton. Pick a box to change its label, palette, copy count or print order. Download the lineup as a PNG or print the numbered PDF at **100%**.

[![Yuzu, Yuzu Mint and Yuzu Noir in the exported collection image](docs/editions.jpg)](https://escapist001.github.io/cartonist/?view=editions)

Start from the [sample CSV](docs/editions.csv) or import your own UTF-8 file up to 64 KB. Only the `title` column is required. Use `#RRGGBB` for colors and 1–25 for `copies`. One batch holds up to 12 designs and 72 sheets. Large boxes may fit fewer designs.

All variants share the dimensions and artwork. Check the preview for images covering a label. **Save & apply design** opens the selected box and saves the series in one undo step. Share the project file for the whole series or a link for the selected design.

## Print a test box

The **Yuzu** box measures 76 × 43 × 125 mm. Its 252 × 247 mm dieline fits on two A4 sheets, one A3 sheet or two US Letter sheets. In **Export**, open **Tiled A4 PDF** and choose your paper. The preview shows how the drawing spans the sheets. Switching paper leaves the box dimensions unchanged.

For a miniature, **Fit to one A4** shows the smaller dimensions before you apply them. Undo restores the original size.

1. Choose a template and enter the width, depth and height in millimetres. Press Enter or leave each field to apply it.
2. Drag the box to turn it. Click a face to look straight at it, then use the bottom slider to see where each flap goes.
3. Edit the label and colors. **Upload motif** replaces the shared illustration. To place a different image on each face, open **Images by panel**. Your panel images and measurements carry over when you switch templates.
4. Open **Dieline** to check the [cut and fold lines](docs/dieline.jpg). Download the PDF, print at **100% / Actual size** and measure the 50 mm scale with a ruler.
5. Match the crosses on adjacent sheets and tape them together. Cut along solid lines and crease along dashes. Glue the narrow side tab inside the box, fold the small side flaps in and tuck the lids into place.

## Place artwork on a panel

Select a face in 3D and press **Edit**, or click a panel on the dieline. You can edit all 13 panels, including the glue tab and the two lid tucks.

![Positioning a citrus illustration on one panel](docs/panels.jpg)

- Drop, paste or choose an image. Use **Fit** to keep the whole picture or **Fill** to cover the panel. Drag it into place, then use the arrow keys to fine-tune its position. Hold Shift for larger steps.
- Rotate in quarter turns or zoom from 10% to 400%. Watch the print resolution as you zoom in. For a transparent logo, keep the template design underneath.
- Copy a crop and paste it onto another panel. You can adjust the copy independently. **Apply** groups all changes into one undo step. **Cancel** restores the artwork you started with.

## Check image quality before printing

After you apply an image, choose **Check print quality** in Artwork or in the print export dialog. Cartonist opens the panel with the lowest resolution first. Select any uploaded image on the dieline or in the list to see how many pixels you need for that crop at **300 ppi**.

The estimate uses the actual panel dimensions, rotation and zoom. For example, filling a 2 × 1 inch face takes 600 × 300 pixels at 300 ppi. Zooming in to 200% doubles both requirements. Choose **Edit** to adjust the crop or replace the file, then **Apply** to check it again. You can still print below the target.

## Save or share a design

| What you need | What to use |
| --- | --- |
| An editable box with uploaded artwork | Download the project file. It includes the images and their placement. Version 1 projects still open. |
| A design with built-in artwork | Share a link. The URL includes the dimensions, styling and label text. Uploaded images stay out of the URL. |
| A drawing for a vector editor | Export SVG. You can hide the artwork and keep the cut and crease paths. |
| A transparent image | Export PNG from the current camera angle. |

Cartonist stores drafts with images in IndexedDB. Download a project file before clearing site data or switching browsers. Once the service worker has cached the app, you can reopen a draft and export PDFs offline. The service worker caches only application files.

## How the folds line up with the printout

I use each crease twice. In the [3D model](docs/assembly.jpg) it acts as a hinge. On the page it becomes a dashed line. Both come from the same coordinates in millimetres.

| Source | What it does |
| --- | --- |
| [Parametric net](src/net.ts) | Builds 13 panels, a closed outline of 32 segments and 12 hinges. Tests independently fold the corners into 3D and check that assembled edges meet. |
| [Folding mechanism](src/stage.ts) | Rotates Three.js groups around the creases, picks faces with a ray and frames the projected outline. Bevels and a procedural fibre texture give the paper its edges and grain. |
| [Artwork](src/artwork.ts) | Draws each panel with Canvas 2D and renders the same layout at higher resolution for print. The app bundles the fonts and stock artwork. |
| [Print layout](src/output.ts) | Clips artwork to each polygon and keeps cut and crease paths separate. The preview and PDF use the same layout, choosing the orientation that needs fewer sheets and leaving 10 mm of overlap for alignment. |
| [Single-page fitting](src/fit.ts) | Searches for the largest uniform scale that respects the page margins and size limits, rounding dimensions to millimetres. |
| [Project files](src/project.ts) | Validates versioned JSON on import and encodes designs without uploads in the URL fragment. |

## Run and test

Use Node.js 24 and npm. No environment variables or API keys are required.

```sh
npm ci
npm run dev
```

To check the production build, run these commands in a separate terminal.

```sh
npm test
npm run build
npm run test:e2e
```

Playwright uses Google Chrome locally. The GitHub workflow runs the browser tests in Chromium before publishing to Pages.

## Practical limits

- **Box size.** The straight tuck template supports widths of 28–155 mm, depths of 18–110 mm and heights of 50–245 mm. Test on thin paper first. The drawing makes no allowance for board thickness, bleed, spot inks or commercial cutting tolerances.
- **Print.** PDF and SVG contain raster artwork and vector cut and crease lines. Printer settings affect the final size. Cartonist does not proof colors.
- **Files.** Each PNG, JPEG or WebP can be up to 8 MiB. Cartonist resizes images locally to a maximum of 1,600 pixels on the longest edge. Project imports are limited to 42 MB.
- **Browser.** The 3D view requires WebGL 2. You can still edit and export the flat net without it. See the [mobile layout](docs/mobile.jpg).

I generated the yuzu illustration with OpenAI ImageGen and drew the Orbit, Riso and Grove graphics in code. [Third-party notices](public/THIRD_PARTY_NOTICES.txt).
