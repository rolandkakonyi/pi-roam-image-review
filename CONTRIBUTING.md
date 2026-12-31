# Contributing to Inline images

## Before you start

Small fixes and documentation improvements can go straight to a pull request.
For a significant feature, API change or redesign, open a
[GitHub issue](https://github.com/rolandkakonyi/pi-roam-inline-image/issues)
first to discuss the problem and approach. [Report vulnerabilities privately](SECURITY.md),
never in public issues or pull requests.

## Run the checks

From the repository root, follow the [development instructions](README.md#development)
to install dependencies with npm and run the checks. Use `nvm install` to
select the Node version in `.nvmrc`. Point `CHROMIUM_BIN` at your Chrome or
Chromium executable. The tests need neither model credentials nor a plugin
installation in a live Pi Roam instance.

The required [CI job](.github/workflows/check.yml) runs `npm run check`
(TypeScript and Pi Roam's plugin checker) and `npm test` (parsing, geometry
and browser tests). Focused checks do not replace the full suite.

### Focused checks

- Paths and Markdown: `node --test test/images.test.ts`
- Selection, cropping and Canvas coordinate conversion: `node --test test/geometry.test.ts`
- File loading, gestures, persistence, exports and collaboration: use the
  browser harness with a test name from `test/viewer.test.ts`. For example:

```sh
CHROMIUM_BIN=/path/to/chromium node --import @earendil-works/pi-roam/v1/testing/register \
  --test --test-timeout=90000 --test-name-pattern='shares a session Canvas board' test/viewer.test.ts
```

Check that the intended test actually ran. For pointer tests, keep the target
in view and wait for layout to settle before clicking. In a shared review,
wait for the change in the browser that acts next: the two viewers can receive
the same update at different times. Prefer observable state over sleeps or
longer timeouts.

## Make a focused change

Follow the surrounding code and avoid unrelated refactors. Explain why any
new dependency is needed and request only the permissions the feature needs.
Use synthetic images and paths in examples and tests. Never commit credentials,
private conversations or sensitive files.

Add a regression test for bug fixes where practical. Update the
[README](README.md) when user-visible behavior changes.

## AI-assisted contributions

AI assistance is welcome. Follow [AGENTS.md](AGENTS.md) and make sure you
understand, review and validate everything you submit. Leave out speculative
changes and unreviewed output.

## Submit a pull request

Keep each PR to one logical change. Use descriptive, imperative commit messages.
Explain the problem, the result and how you tested it, including any checks you
skipped and why. Include screenshots for visual changes, using sample data.
Call out compatibility risks, new dependencies or permission changes. Address
relevant review feedback and make sure the required CI check passes.

## Package and release checks

For packaging changes, compare `npm pack --dry-run --ignore-scripts` output
with the relative imports starting at `worker.ts` and `web.tsx`, including
nested imports and CSS. Browser tests copy files from the checkout, not the
npm package. The plugin checker validates structure and metadata, not import
resolution. Run it on the extracted package:

```sh
out=$(mktemp -d)
npm pack --ignore-scripts --pack-destination "$out"
tar -xzf "$out"/*.tgz -C "$out"
node_modules/.bin/pi-roam plugin check "$out/package"
```

For a release, match the version in `plugin.json`, `package.json` and both
root version fields in `package-lock.json`. Update the [changelog](CHANGELOG.md)
and run the full checks above.

Git installs follow the default branch. Merging does not publish to npm. The
[manual npm workflow](.github/workflows/publish.yml) requires the default
branch and checks version equality before publishing. Confirm npm trusts the
workflow before dispatching it. Only create a GitHub release or publish to
npm with explicit authorization for that step.

## Licensing

Contributions follow the project's [MIT license](LICENSE). Preserve third-party
licenses and attribution.
