# Changelog

## [0.3.0]

- Compare any two images in a gallery side by side or drag a divider to
  reveal changes. Zoom and pan both images together with a mouse, keyboard
  or touch gestures.
- Annotate the revised image while keeping the original visible. Downloads
  and feedback apply only to the revision.

## [0.2.1]

- Inline images is now **Image Review**. For npm installs, remove the
  `npm:@rolandkdev/pi-roam-inline-image` source in Pi Roam, then add
  `npm:pi-roam-image-review`. The plugin ID (`rolandk.pictures`)
  and `show_images` tool are unchanged.

## [0.2.0]

- Link an image to a Pi Roam Canvas board for experimental shared reviews
  with other people and agents.
- Show one ordered inline gallery per `show_images` call, with optional
  captions and a position indicator in the full-screen viewer.
- Draw, style and edit individual marks and comments with keyboard shortcuts.
  Toggle assistant and personal layers independently. Reviews persist in the
  same browser across reloads and conversation changes.
- Copy or download the full image or a rectangular selection as a PNG without
  changing the original. Attach visible marks as a PNG and structured JSON
  to a draft for follow-up reviews with `show_images`.

## [0.1.0]

- Preview local images from Markdown images and backticked file paths below
  finished assistant replies.
- Open a thumbnail in Pi Roam's full-screen viewer to browse, zoom or download
  images without leaving the conversation.
