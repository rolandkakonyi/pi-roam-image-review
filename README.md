# Inline images

Preview local images in a Pi Roam conversation. Each `show_images` call
creates its own gallery right in the transcript. Click any thumbnail to
open the full-screen viewer without opening a side pane.

![One inline gallery with three views of an alpine lake](screenshots/inline.png)

## Install

In Pi Roam, open **Plugins** and add `git:github.com/rolandkakonyi/pi-roam-inline-image`
as a source. Or run this while Pi Roam is running:

```sh
pi-roam plugin install git:github.com/rolandkakonyi/pi-roam-inline-image
```

The plugin uses Pi Roam's 1.x API starting at 1.10.0. It replaces the
transcript's `AnswerFoot` component, so it cannot share that slot with
another plugin.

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

## Annotate an image

Open a thumbnail and choose **Annotate** (the pen icon). Drag to draw freehand,
add an arrow or outline a rectangle. Choose **Pin**, tap a point and confirm
an optional comment to add a numbered marker. Undo, redo and clear apply to the
current image only. Finish with the check mark, then use the eye to compare
with the original.

![Annotating a landscape with arrows, a rectangle and a numbered comment](screenshots/annotations.png)

- **Attach to message** uploads a flattened PNG to the current conversation's
  draft. Add your instructions and send when ready. Pi Roam shows a file chip
  and supplies the image to the model on send, subject to its image budget.
  PNGs over Pi Roam's 20 MiB image input limit can only be downloaded here.
- **Download annotated PNG** in the editing toolbar saves a copy at the
  original dimensions. The top download button always saves the original.
- Your edits last while the gallery stays mounted, not across page reloads.
  Save a copy before leaving. The plugin never changes the source file.

### Annotations from the assistant

Each `show_images` entry can include `annotations`. Coordinates and dimensions
are fractions from 0 to 1, measured from the top left. Rectangles, arrows
and pins accept an optional `label` of up to 120 characters.

```json
{
  "images": [{
    "path": "dashboard.png",
    "annotations": [
      { "type": "rectangle", "x": 0.1, "y": 0.2, "width": 0.3, "height": 0.15, "label": "Check alignment" },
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
