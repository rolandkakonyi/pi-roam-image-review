# Reporting a vulnerability

[Report a vulnerability privately on GitHub](https://github.com/rolandkakonyi/pi-roam-inline-image/security/advisories/new).
You can also open **Security and quality → Report a vulnerability** in this
repository. Do not post vulnerability details in a public issue or pull request.

Include the plugin version or commit, the Pi Roam version, the impact and
minimal steps to reproduce the problem. Use sample images and redact private
paths, conversation text, download URLs, credentials and personal information.

## Image previews and file access

Assistant replies and `show_images` calls can trigger previews without a click.
Treat paths in both as untrusted input. The plugin must use the viewer's Pi Roam
file permissions on the selected machine and fetch only single-use download URLs
issued by Pi Roam. It must not fetch external URLs from a reply or tool call.
Report unexpected network requests or previews that expose files outside those
permissions.

Annotations are overlays, not redactions. Per-person browser storage keeps
review data including file paths and comments after the viewer closes.
**Attach to message** uploads the full image with visible marks, not just the
zoomed area, and a JSON file with the source path, dimensions and visible
marks, even if you never send the draft. To share only a region, use **Select
area** and copy or download the selection instead. A `show_images` call alone
must not upload a file, edit a draft or write to the clipboard.

In a shared review, opening the viewer announces your presence and the image
dimensions to the linked Canvas board. While annotating, cursor positions
are shared and edits go directly to that board, even without sending a
message. Check the board's audience before editing. Canvas access does not
grant access to the underlying file. Hiding a layer does not hide it from
other board readers.
