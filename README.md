# Image Review

[![npm version for pi-roam-image-review](https://img.shields.io/npm/v/pi-roam-image-review.svg)](https://www.npmjs.com/package/pi-roam-image-review)

View local images inline, annotate them, and review them with your assistant
or teammates. Each `show_images` call creates a gallery in your Pi Roam
conversation. Open a thumbnail to mark up the image, attach feedback to a
draft or work together on a shared Canvas board (experimental).

![One inline gallery with three views of an alpine lake](screenshots/inline.png)

## Installation

In Pi Roam, open **Plugins** and add `npm:pi-roam-image-review`
as a source. Or run this while Pi Roam is running:

```sh
pi-roam plugin install npm:pi-roam-image-review
```

To follow the repository's default branch instead, use
`git:github.com/rolandkakonyi/pi-roam-image-review` as the source.

The plugin requires Pi Roam 1.x (1.10.0 or later) and the built-in Canvas
plugin. It replaces the transcript's `AnswerFoot` component, so it cannot
share that slot with another plugin.

### Upgrading from Inline images

If you installed `npm:@rolandkdev/pi-roam-inline-image`, remove that source
in **Plugins**, then add `npm:pi-roam-image-review` for future
updates. npm does not switch package names automatically. Both packages
use the same plugin ID (`rolandk.pictures`), so use only one source at a time.
Existing `show_images` calls need no changes.

## Use

Ask the assistant to “show all three screenshots in one gallery.” It can
call `show_images` once with an ordered list of local files:

```json
{
  "images": [
    { "path": "dawn.png", "alt": "Alpine lake at dawn" },
    { "path": "dusk.png", "alt": "Alpine lake at dusk" },
    { "path": "night.png", "alt": "Alpine lake at night" }
  ]
}
```

`alt` is optional and appears as a caption. For requests over 1,024 JSON
characters, call the tool directly: Code Mode can't retain a nested gallery
that large. The tool requests previews; each reader's browser loads the files.

The assistant doesn't need to repeat the paths. Markdown images and backticked
paths in a finished reply still create a separate gallery above Copy and Quote:

```markdown
![Sunset](sunset.png)
`moonlight.png`
```

Click a thumbnail, then use Previous and Next or the left and right arrow
keys to browse that gallery. Zoom with the mouse or trackpad, or download
the original file. When zoomed in, arrow keys pan. Press Escape to return to chat.

![The second of three images with its caption, navigation and download controls](screenshots/viewer.png)

## Compare revisions

Open a gallery with at least two images and choose **Compare**. Pick a
**Before** and an **After** from the numbered lists. Choosing the other
side's image swaps them.

- **Side by side** shows both images. **Reveal** overlays them: drag the
  divider or focus it and use the arrow keys. Home and End show one side.
- Use the wheel, pinch or press **+** and **−** to zoom. Drag to pan both
  images together. Click the percentage to fit them again. Each image keeps
  its proportions, so differently shaped screenshots may not line up exactly.
- **Before** is read-only. Choose **Annotate** to mark **After**, and drag
  on **Before** to pan while drawing tools are active. Layer controls,
  downloads and feedback apply only to **After**, not the combined view.

**Exit compare** returns to the revised image in the gallery.

## Review an image

Open a thumbnail, then choose **Annotate** (the pen icon). Use the color and
width controls to style the next mark or change a selected mark. Width also
controls the size of text and pins.

![A selected comment with resize handles, layer switches and editing controls](screenshots/annotations.png)

- **Select** (V): click a mark to see its ID. Drag the mark to move it or a
  corner to resize it. Use the pencil to edit a label or pin comment. Delete
  or Backspace removes the selected mark. Escape clears the selection.
- **Select area** (S): drag a rectangle anywhere, even over marks. You can
  also drag empty space with Select. Move the rectangle or drag a corner,
  then copy or download just that region as a PNG. The toolbar shows the
  output size in pixels. Clear the selection to return to full-image export.
- **Draw**: pen (P), highlighter (H), arrow (A), rectangle (R), ellipse (E),
  text (T) or numbered pin (I). Press Enter to save a label or Escape to cancel.
- **Agent** and **Mine** switch layers independently, even while editing.
  Adding a mark shows your layer. The eye hides all marks or shows both layers.
  **Clear** removes only visible marks on the current image.
- **Undo** with Ctrl/Cmd+Z and **Redo** with Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y.
  History is per image and lasts while the gallery stays mounted in the transcript.

The check mark exits editing. For personal reviews, Pi Roam saves marks and layer visibility
for your account in this browser, separately for each image occurrence. Reopen
the conversation or reload to keep working. Changing a file's modification time
or size starts a fresh review. Storage can be cleared or evicted when full;
download a copy for long-term use. The original file never changes.

### Shared review with Canvas (experimental)

Ask the assistant to “start a shared review of `screen.png` on a new Canvas
board.” The assistant can link one dedicated board in the session to the
image with Code Mode:

```js
const { board } = await tools.pi__canvas__board__make({ name: "Screen review" });
await tools.show_images({ images: [{ path: "screen.png", board }] });
```

Open the thumbnail and look for **Shared** before annotating. Everyone with
Canvas drawing access can change or delete any supported mark. Edits go to the
board on release. Other viewers see your name and cursor while you point in
editing mode. **People** and **Agent** filters affect only your view. Entries
without `board` and images in Markdown still use personal reviews.

- The board stores marks, not the picture. Everyone needs file access. Use
  a new board for a changed image; Canvas does not check the file version.
- Agents can use Canvas `read`, `draw`, `change` and `erase` on the same board.
  One board unit is one original pixel, measured from the top left. Use
  `board` instead of `annotations`; the board takes precedence.
- Shared editing supports pen, rectangle, ellipse and single end-arrow lines
  in three widths. Use unrotated, unfilled shapes inside the image. Unsupported
  items stay on the board but are hidden here. Pins, text, highlighters,
  undo/redo and Clear are only available in personal reviews.

### Share a review

Copy and download in the editing toolbar use the original resolution and only
include visible annotations. Clipboard access requires browser permission.
The top download button always saves the unmodified original.

**Attach to message** adds two uploads to the conversation's draft without
sending it: a full-size PNG with visible marks and a `.annotations.json` file
with the source path, pixel dimensions, visible `annotations` and the IDs of human
marks (`userIds`). Add instructions such as “Move the pin labeled Header down
and show the revised version.” The assistant can reuse the same IDs in a new
`show_images` gallery. The previous gallery stays intact.

Pi Roam limits each image input to 20 MiB and each text mention to 50 KiB.
To keep the JSON small, the editor rounds pen and highlighter coordinates to
five decimal places in the attachment only. If either file is still too large,
the editor skips both uploads. Hide a layer or remove long strokes to reduce
the JSON, or download the PNG. Other attachments in the draft also count
toward Pi Roam's overall message limits.

### Annotations from the assistant

Each `show_images` entry can include `annotations`. Coordinates and dimensions
are fractions from 0 to 1, measured from the top left. Rectangles, ellipses,
arrows and pins accept an optional `label` of up to 120 characters. Text requires
a label. Highlighters take the same points as pens. Each mark can include a
unique `id` (up to 64 characters), a `weight` multiplier from 0.5 to 3 and a
`color`: red, orange, yellow, green, blue, violet, white or black.

```json
{
  "images": [{
    "path": "dashboard.png",
    "annotations": [
      { "type": "rectangle", "id": "header", "color": "blue", "x": 0.1, "y": 0.2, "width": 0.3, "height": 0.15, "label": "Check alignment" },
      { "type": "arrow", "x": 0.2, "y": 0.8, "toX": 0.5, "toY": 0.6 },
      { "type": "pin", "x": 0.6, "y": 0.5, "label": "Move this" },
      { "type": "pen", "points": [{ "x": 0.1, "y": 0.1 }, { "x": 0.3, "y": 0.1 }] }
    ]
  }]
}
```

## Which images appear?

- PNG, JPEG, GIF, WebP, AVIF, BMP and ICO files up to 25 MiB each.
- Paths can be absolute or relative to the session's main working folder.
  The plugin automatically reads matching files with **your** Pi Roam file
  permissions. It shows the current files, not snapshots of earlier versions.
- Missing, inaccessible or undecodable files are skipped. External URLs are
  not fetched. The plugin doesn't scan other tools' output for paths.

## Development

Use Node.js 26.15.1 or later and a Chromium-based browser. The browser test
starts an isolated Pi Roam server with a scripted model.

```sh
npm ci --ignore-scripts
npm run check
CHROMIUM_BIN=/path/to/chromium npm test
```

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Changelog](CHANGELOG.md)
