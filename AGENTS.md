# Inline images for Pi Roam

## Setup and checks

Run from the repository root with npm. Use `nvm install` to install and select
CI's Node version from `.nvmrc`, or check `node -v` against `engines.node`
in `package.json`.

```sh
npm ci --ignore-scripts
npm run check
CHROMIUM_BIN=/path/to/chromium npm test
```

`npm run check` runs TypeScript and Pi Roam's plugin checker. For the full
suite, replace `/path/to/chromium` with the Chrome or Chromium executable.
Browser tests start isolated servers with a scripted model. No live plugin
installation or model credentials are needed. Report skipped checks and why.

For fast feedback without a browser, run
`node --test test/images.test.ts test/geometry.test.ts`. Exercise file loading
and viewer changes in `test/viewer.test.ts`. See [focused checks](CONTRIBUTING.md#focused-checks).

When adding or renaming runtime files, update both the `openTranscript`
copy list in `test/viewer.test.ts` and `files` in `package.json`. The test
server and npm package use separate lists. Follow the
[package and release checks](CONTRIBUTING.md#package-and-release-checks).

## Galleries and file access

- `plugin.json` declares the plugin ID and required Pi Roam plugins. Keep the
  ID in `plugin.ts` in sync. See `README.md` for user-visible behavior.
- `plugin.ts` defines the `show_images` request and annotation schemas.
  Keep `worker.ts` tool guidance and `web.tsx` rendering in sync. Preserve
  one gallery per call: direct calls provide `details`, but Code Mode can
  truncate arguments and relies on the recorded `subject`.
- `images.ts` extracts local raster paths from Markdown images and inline
  code in the answer. Decode image destinations before rejecting nonlocal
  sources. Preserve first-seen order and prefer Markdown alt text over a
  duplicate code span. Cover parsing changes in `test/images.test.ts`.
- `web.tsx` replaces `AnswerFoot`. Render the built-in footer even when no
  preview loads. Keep the viewer in the transcript without changing routes.
- Resolve relative paths against the session folder on the selected machine.
  Use Pi Roam's `Files` access and fetch only its one-use download URLs, never
  URLs from the answer. Skip non-files and files over 25 MiB before download.
  A missing or undecodable image must not hide valid neighbors.
- Keep gallery order independent of download completion. Abort pending loads
  on cleanup and revoke object URLs on decode failure, late completion after
  cancellation, and gallery teardown.

## Editing and persistence

- `viewer.tsx` owns tools, shortcuts and selection. `layer.tsx` handles
  pointer gestures. Keep hit testing, painting and crop geometry together
  in `annotations.ts` so the overlay and exported pixels agree.
- `web.tsx` reuses downloads for repeated paths. Keep the session, machine,
  transcript entry, occurrence index, resolved path, file modification time,
  size and optional board ID in the review key. A path alone would mix edits
  across repeated images or file revisions.
- `review.ts` stores personal marks and layer visibility in a per-person
  Pi Roam page slot. Preserve mark IDs and `userIds` across reloads. Personal
  undo/redo belongs to the mounted gallery, separately for each image.
- `export.tsx` attaches only on request, to the originating draft. Use the
  same visible marks for PNG and JSON. If either exceeds its limit, attach
  neither. Never send the draft or modify the original. See
  [SECURITY.md](SECURITY.md) for file access, clipboard and upload boundaries.

## Shared reviews

- Only link a dedicated `board` on request. Canvas alone stores shared marks;
  keep layer filters personal. Do not copy board rows into the page slot or
  local undo history.
- `shared.tsx` tracks presence and the current Draw permission. Never fall
  back to personal edits on an unavailable or read-only board. Board access
  does not grant image access.
- `board.ts` converts normalized image coordinates (0–1) to original pixels
  from the top left. Leave unsupported items on the board. Preserve the
  rounding tolerance so edge-aligned marks stay visible.
- During a drag, look up the latest mark by ID and clamp against its current
  bounds. On release, patch only changed fields. A move must not undo a
  concurrent resize. Cover these interactions in `test/viewer.test.ts`.
