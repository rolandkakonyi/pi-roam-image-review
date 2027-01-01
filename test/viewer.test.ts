import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, SIGN_IN_STORAGE, until } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Browser,
	callAnswer,
	DESKTOP,
	openPage,
	owner,
	person,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";

const pixel = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
const grid = "[data-transcript-answer] [data-inline-images]";

async function openTranscript(t: TestContext, answer: (folder: string) => string | string[]) {
	const folder = await mkdtemp(join(tmpdir(), "inline-image-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const plugin = join(folder, "plugin");
	for (const file of [
		"plugin.json", "plugin.ts", "worker.ts", "web.tsx", "images.ts", "viewer.tsx", "comparison.tsx", "annotations.ts", "review.ts",
		"shared.tsx", "board.ts", "layer.tsx", "export.tsx", "viewer.module.css",
	]) await cp(file, join(plugin, file));

	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	t.after(() => page.close(context));
	const store = await thingsStore(page.server.host, context);
	const machine = await page.server.host.root(async (ctx) => {
		const device = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(device.thing, (id) => id !== "", ctx);
	}, context);
	const script = answer(folder);
	const provider = await testModelProvider(page.server, {
		workspace: store.pi,
		by: page.as,
		script: typeof script === "string" ? [script] : script,
	}, context);
	const session = await store.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: store.pi,
		name: "Gallery",
		input: { model: { provider, model: "faux-1", thinking: "off" }, location: { kind: "folder", location: { machine, folder } } },
		by: { kind: "person", person: page.as.person },
	}, context);
	await page.open(`/w/${store.pi}/${session}?view=pi.transcript.session`);
	const { browser } = page;
	async function ask() {
		await browser.type("[data-message]", "Show me the pictures");
		await browser.enter();
		await browser.wait('document.querySelector("[data-transcript-quote]")');
	}
	return { page, store, session, folder, browser, ask, origin: page.origin };
}

it("opens local pictures in a dialog without leaving the transcript", async (t) => {
	const { folder, browser, ask } = await openTranscript(t, (dir) =>
		`![First](one%20image.gif) and \`${join(dir, "two.gif")}\`\n\n![Missing](gone.png) ![Broken](bad.png)`);
	await writeFile(join(folder, "one image.gif"), pixel);
	await writeFile(join(folder, "two.gif"), pixel);
	await writeFile(join(folder, "bad.png"), "not a picture");
	await ask();
	const viewer = "[data-inline-viewer]";
	await browser.wait(`document.querySelectorAll("${grid} img").length === 2`);
	assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll("${grid} img"), im => im.alt)`), ["First", "two.gif"]);
	const address = await browser.evaluate("location.href");
	await browser.wait(`document.querySelector('${grid} button')`);
	await browser.click(`${grid} button`);
	await browser.settled(viewer);
	await browser.wait(`document.querySelector('${viewer} img[alt="First"]')`);
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight" });
	await browser.wait(`document.querySelector('${viewer} img[alt="two.gif"]')`);
	await browser.escape();
	await browser.wait(`!document.querySelector("${viewer}")`);
	assert.equal(await browser.evaluate("location.href"), address);
	await browser.reload();
	await browser.wait(`document.querySelectorAll("${grid} img").length === 2`);
});

it("browses each show_images call as a separate inline gallery, including Code Mode calls", async (t) => {
	// Code Mode cuts long arguments, so the gallery needs the recorded subject even after reload.
	const solo = "x".repeat(200) + ".gif";
	const nested = { images: [{ path: solo, alt: "A separate gallery" }] };
	const { folder, browser, ask } = await openTranscript(t, (dir) => [
		callAnswer("show_images", { images: [
			{ path: "one image.gif", alt: "First" },
			{ path: "gone.gif" },
			{ path: "https://example.com/image.gif" },
			{ path: join(dir, "two.gif"), alt: "Second" },
			{ path: "three.gif" },
		] }),
		callAnswer("codemode", { code: `await tools.show_images(${JSON.stringify(nested)})` }),
		"Here are the pictures.",
	]);
	for (const name of ["one image.gif", "two.gif", "three.gif", solo]) await writeFile(join(folder, name), pixel);
	// Fit both galleries so the transcript can't scroll the second thumbnail out from under the pointer.
	await browser.size({ ...DESKTOP, height: 1200 });
	await ask();
	const galleries = "[data-transcript-results] [data-inline-images]";
	const viewer = "[data-inline-viewer]";
	async function checkGalleries() {
		await browser.wait(`document.querySelectorAll('${galleries} button').length === 4`);
		const names = await browser.evaluate(`Array.from(document.querySelectorAll('${galleries}'),
			grid => Array.from(grid.querySelectorAll('img'), im => im.alt))`);
		assert.deepEqual(names, [["First", "Second", "three.gif"], ["A separate gallery"]]);
		assert.equal(await browser.evaluate(`document.querySelectorAll('${grid}').length`), 0);
	}
	await checkGalleries();
	await browser.click(`${galleries} button:nth-child(2)`);
	await browser.settled(viewer);
	async function current(alt: string, count?: string) {
		await browser.wait(`document.querySelector('${viewer}[aria-label="${alt}"]')`);
		if (count) assert.ok((await browser.text(viewer)).includes(count));
	}
	await current("Second", "2 / 3");
	await browser.click(`${viewer} [aria-label="Previous image"]`);
	await current("First", "1 / 3");
	await browser.click(`${viewer} [aria-label="Next image"]`);
	await current("Second", "2 / 3");
	for (const [key, alt, count] of [["ArrowRight", "three.gif", "3 / 3"], ["ArrowLeft", "Second", "2 / 3"]]) {
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, code: key });
		await current(alt, count);
	}
	await browser.escape();
	await browser.wait(`!document.querySelector('${viewer}')`);
	await browser.reload();
	await checkGalleries();
	await browser.click(`${galleries} button:only-child`);
	await browser.settled(viewer);
	await current("A separate gallery");
	assert.equal(await browser.text(viewer), "A separate gallery");
	for (const label of ["Previous image", "Next image"]) {
		assert.equal(await browser.evaluate(`document.querySelectorAll('${viewer} [aria-label="${label}"]').length`), 0);
	}
});

it("downloads files at the 25 MiB limit once and skips larger files", async (t) => {
	const { folder, browser, ask, origin } = await openTranscript(t, () => "![](large.gif) ![](limit.gif)");
	const limit = 25 * 1024 * 1024;
	for (const [name, size] of [["large.gif", limit + 1], ["limit.gif", limit]] as const) {
		const path = join(folder, name);
		await writeFile(path, pixel);
		await truncate(path, size);
	}
	await browser.evaluate(`{
		const original = window.fetch;
		window.downloads = [];
		window.fetch = (input, options) => {
			const url = new URL(input.url ?? input, location.href);
			if (url.pathname.endsWith('.gif')) downloads.push(url.href);
			return original(input, options);
		};
	}`);
	await ask();
	await browser.wait(`document.querySelector('${grid} img[alt="limit.gif"]')`);
	const urls = await browser.evaluate<string[]>("downloads");
	assert.deepEqual(urls.map((url) => new URL(url).pathname.split("/").at(-1)), ["limit.gif"]);
	assert.equal(new URL(urls[0]).origin, origin);
	const replay = await fetch(urls[0], { redirect: "error" });
	assert.ok([401, 403].includes(replay.status), `expected single-use URL rejection, got ${replay.status}`);
});

it("preserves order and releases broken, displayed and late images on cancellation", async (t) => {
	const { folder, browser, ask } = await openTranscript(t, () =>
		"![](first.gif) ![](second.gif) ![](bad.gif) ![](late.gif)");
	for (const name of ["first.gif", "second.gif", "late.gif"]) await writeFile(join(folder, name), pixel);
	await writeFile(join(folder, "bad.gif"), "not a picture");

	// Hold the first download and the last decode separately: a decode can finish after abort.
	await browser.evaluate(`{
		const original = window.fetch;
		const revoke = URL.revokeObjectURL;
		window.first = Promise.withResolvers();
		window.late = { download: Promise.withResolvers(), decode: Promise.withResolvers() };
		window.revoked = [];
		window.fetch = async (input, options) => {
			const response = await original(input, options);
			const name = new URL(response.url).pathname.split('/').at(-1);
			if (name === 'first.gif') await first.promise;
			if (name === 'late.gif') {
				late.signal = options.signal;
				await late.download.promise;
			}
			return response;
		};
		URL.revokeObjectURL = url => {
			revoked.push(url);
			revoke(url);
		};
	}`);
	await ask();
	const names = `Array.from(document.querySelectorAll("${grid} img"), im => im.alt)`;
	await browser.wait(`revoked.length === 1 && ${names}.length === 1`);
	assert.deepEqual(await browser.evaluate(names), ["second.gif"]);
	assert.equal(await browser.evaluate(`document.querySelectorAll('${grid} button').length`), 0);
	await browser.evaluate("first.resolve()");
	await browser.wait(`${names}.length === 2`);
	assert.deepEqual(await browser.evaluate(names), ["first.gif", "second.gif"]);

	const displayed = await browser.evaluate<string[]>(`Array.from(document.querySelectorAll("${grid} img"), im => im.src)`);
	await browser.evaluate(`{
		const decode = HTMLImageElement.prototype.decode;
		HTMLImageElement.prototype.decode = async function () {
			await decode.call(this);
			late.src = this.src;
			await late.decode.promise;
		};
		late.download.resolve();
	}`);
	await browser.wait("late.src");

	// Navigate within the page so the browser itself cannot clean up the URLs for us.
	await browser.evaluate(`history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate'))`);
	await browser.wait(`!document.querySelector("${grid}") && late.signal.aborted`);
	assert.deepEqual(await browser.evaluate("revoked.slice(1).sort()"), displayed.sort());
	await browser.evaluate("late.decode.resolve()");
	await browser.wait("revoked.includes(late.src)");
});

async function blankImage(browser: Browser, width = 640, height = 400) {
	return Buffer.from(await browser.evaluate<string>(`(() => {
		const canvas = document.createElement('canvas');
		canvas.width = ${width};
		canvas.height = ${height};
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = 'white';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		return canvas.toDataURL().split(',')[1];
	})()`), "base64");
}

it("edits one image and sends the flattened PNG through its conversation's draft", async (t) => {
	const { page, session, folder, browser, ask } = await openTranscript(t, () => [
		callAnswer("show_images", { images: [
			{ path: "before.png", annotations: [{ type: "rectangle", x: 0.1, y: 0.2, width: 0.3, height: 0.2, label: "Before" }] },
			{ path: "./before.png", alt: "Unmarked" },
		] }),
		"Compare the two views.",
		"Got it.",
	]);
	const source = await blankImage(browser);
	await writeFile(join(folder, "before.png"), source);
	await ask();
	await browser.type("[data-message]", "Check this");
	const viewer = "[data-inline-viewer]";
	const canvas = `${viewer} canvas[data-editing]`;
	const click = (name: string) => browser.click(`${viewer} [aria-label="${name}"]`);
	await browser.click("[data-inline-images] button:first-child");
	await browser.settled(viewer);
	await click("Hide annotations");
	assert.equal(await browser.evaluate(`document.querySelectorAll('${viewer} canvas').length`), 0);
	await click("Show annotations");
	await click("Annotate");
	await click("Clear annotations");
	await browser.wait(`document.querySelector('[aria-label="Attach to message"]').disabled`);
	await click("Undo");
	await click("Redo");
	await browser.wait(`document.querySelector('[aria-label="Attach to message"]').disabled`);
	await click("Undo");
	await click("Arrow");
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "+", code: "Equal" });
	await browser.wait(`document.querySelector('${canvas}').getBoundingClientRect().width > 900`);
	await browser.settled(viewer);
	const box = await browser.box(canvas);
	await browser.drag(canvas, box.x + box.width * 0.8, box.y + box.height * 0.8);
	await click("Pin");
	await browser.click(canvas);
	await browser.type('[aria-label="Pin comment"]', "Discard this");
	await browser.escape();
	await browser.wait(`document.querySelector('${viewer} [aria-label="Annotation tools"]')`);
	await browser.click(canvas);
	await browser.type('[aria-label="Pin comment"]', "Move this");
	await browser.enter();
	await browser.wait(`document.querySelector('${viewer} [aria-description*="Move this"]')`);
	await click("Finish annotating");
	await click("Next image");
	await browser.wait(`document.querySelector('${viewer}[aria-label="Unmarked"]')`);
	await click("Annotate");
	assert.ok(await browser.evaluate(`document.querySelector('[aria-label="Attach to message"]').disabled`));
	await click("Previous image");
	await click("Annotate");
	await browser.call("Browser.setDownloadBehavior", {
		behavior: "allow", downloadPath: folder, browserContextId: browser.context,
	});
	await click("Download annotated PNG");
	await click("Attach to message");
	await browser.wait(`!document.querySelector('${viewer}') && document.querySelectorAll('[data-message] [data-chip-kind="mention"]').length === 2`);
	assert.match(await browser.text("[data-message]"), /Check this.*before-annotated.png/s);
	await browser.click("[data-message]");
	await browser.enter();
	await browser.wait(`document.querySelectorAll('[data-transcript-quote]').length === 2`);

	const client = await page.server.client(page.as, context);
	const [path, metadata] = await client.root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: sessionOf(session), conversation: ROOT_MAIN });
		assert.ok(feed.entries);
		const entries = await feed.entries({ limit: 10 }, ctx);
		const mentions = entries.items.flatMap((entry) => inputMentions(entry as { kind: string }));
		assert.deepEqual(mentions.map((m) => m.label), ["before-annotated.png", "before.annotations.json"]);
		assert.deepEqual(mentions.map((m) => m.outcome), ["expanded", "expanded"]);
		return mentions.map((m) => (m.subject as { path: string }).path);
	}, context);
	assert.deepEqual(await readFile(join(folder, "before.png")), source);
	const data = JSON.parse(await readFile(metadata, "utf8"));
	assert.equal(data.path, "before.png");
	assert.deepEqual(data.annotations.map((m: { type: string }) => m.type), ["rectangle", "arrow", "pin"]);
	assert.equal(data.annotations[2].label, "Move this");
	assert.deepEqual(data.userIds, [data.annotations[1].id, data.annotations[2].id]);
	const png = await readFile(path, "base64");
	assert.equal(await readFile(join(folder, "before-annotated.png"), "base64"), png);
	const pixels = await browser.evaluate(`(async () => {
		const bytes = Uint8Array.from(atob('${png}'), ch => ch.charCodeAt(0));
		const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
		const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
		ctx.drawImage(image, 0, 0);
		const marked = (x, y) => ctx.getImageData(x, y, 1, 1).data[1] < 160;
		return {
			size: [image.width, image.height], rectangle: marked(64, 100), arrow: marked(416, 260),
			pin: marked(314, 200), label: marked(313, 170), margin: marked(10, 10),
		};
	})()`);
	assert.deepEqual(pixels, { size: [640, 400], rectangle: true, arrow: true, pin: true, label: true, margin: false });
});

it("draws with touch on Markdown images without swiping the viewer away", async (t) => {
	const { folder, browser, ask } = await openTranscript(t, () => "![Phone](phone.png)");
	await writeFile(join(folder, "phone.png"), await blankImage(browser));
	await ask();
	await browser.size(PHONE);
	await browser.click(`${grid} button`);
	const viewer = "[data-inline-viewer]";
	await browser.settled(viewer);
	await browser.click(`${viewer} [aria-label="Annotate"]`);
	const canvas = `${viewer} canvas[data-editing]`;
	const { x, y, width, height } = await browser.box(canvas);
	await browser.swipe(x + width * 0.1, y + height * 0.2, x + width * 0.9, y + height * 0.2);
	await browser.click(`${viewer} [aria-label="Rectangle"]`);
	await browser.swipe(x + width * 0.8, y + height * 0.9, x + width * 0.2, y + height * 0.4);
	await browser.wait(`document.querySelector('${viewer} [aria-description*="rectangle"]')`);
	await browser.escape();
	await browser.wait(`!document.querySelector('${viewer}')`);
	await browser.evaluate(`history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate'))`);
	await browser.wait(`!document.querySelector("${grid}")`);
	await browser.evaluate("history.back()");
	await browser.click(`${grid} button`);
	await browser.settled(viewer);
	const strokes = await browser.evaluate(`(() => {
		const ctx = document.querySelector('${viewer} canvas').getContext('2d');
		const ink = (x, y) => ctx.getImageData(x - 4, y - 4, 9, 9).data.some(value => value > 0);
		return [ink(320, 80), ink(320, 160), ink(128, 240), ink(320, 240)];
	})()`);
	assert.deepEqual(strokes, [true, true, true, false]);
});

function editor(browser: Browser) {
	const viewer = "[data-inline-viewer]";
	const canvas = `${viewer} canvas[data-editing]`;
	const click = (name: string) => browser.click(`${viewer} [aria-label="${name}"]`);
	const key = (key: string, modifiers = 0) => browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, modifiers });
	async function open(selector = "[data-inline-images] button") {
		await browser.click(selector);
		await browser.settled(viewer);
		await click("Annotate");
		await browser.wait(`document.querySelector('${canvas}')`);
		return browser.box(canvas);
	}
	async function choose(name: string, value: string) {
		await browser.evaluate(`{
			const field = document.querySelector('${viewer} select[aria-label="${name}"]');
			field.value = '${value}';
			field.dispatchEvent(new Event('change', { bubbles: true }));
		}`);
	}
	return { viewer, canvas, open, click, key, choose };
}

it("shares a session Canvas board between two image viewers and the agent", async (t) => {
	// The model script is set before the session exists. Resolve its board at tool-call time.
	const board = `const [{ thing: board }] = await tools.pi__things__workspace__things({ kind: "pi__canvas__board" });`;
	const { page, store, session, folder, browser, ask } = await openTranscript(t, () => [
		callAnswer("codemode", { code: `${board}
			await tools.show_images({ images: [{ path: "test.png", board }] });` }),
		"Review this picture.",
		callAnswer("codemode", { code: `${board}
			const { items: [rectangle] } = await tools.pi__canvas__board__read({ board });
			const { items: [item] } = await tools.pi__canvas__board__draw({ board, items: [
				{ kind: "ellipse", x: 32, y: 40, w: 128, h: 80 },
			] });
			await tools.pi__canvas__board__change({ board, items: [{ item, x: 96 }, { item: rectangle.id, x: 32 }] });` }),
		"Moved both shapes.",
	]);
	const thing = await store.make({
		kind: BoardKind.name, workspace: session, name: "Review", input: {},
		by: { kind: "person", person: page.as.person },
	}, context);
	await writeFile(join(folder, "test.png"), await blankImage(browser));
	await ask();
	const first = editor(browser);
	const box = await first.open();

	// openPage starts a new server. Sign the second editor into this one in a fresh browser context.
	const reviewer = await person(page.server, { name: "Reviewer", in: [session] }, context);
	const { token } = await page.server.host.root(async (ctx) => (await ctx.get(SignIns, {})).issue({
		person: reviewer.person, name: reviewer.name, provider: "test", subject: reviewer.person, label: "Reviewer", kind: "browser",
	}, ctx), context);
	const other = await Browser.start();
	t.after(() => other.close());
	await other.size(DESKTOP);
	await other.open(`${page.origin}/_pi-roam/signed-in`);
	await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
	await other.open(`${page.origin}/w/${store.pi}/${session}?view=pi.transcript.session`);
	const second = editor(other);
	const { x, y } = await second.open();
	const description = `document.querySelector('${first.viewer} [role="group"][aria-label="test.png"]').getAttribute('aria-description')`;
	const ink = (x: number, y: number) => `document.querySelector('${first.canvas}').getContext('2d')
		.getImageData(${x - 3}, ${y - 3}, 7, 7).data.some(value => value > 0)`;

	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x + 64, y: box.y + 40 });
	const cursor = `document.querySelector('${second.viewer} [data-board-cursor]')`;
	await other.wait(cursor);
	await first.click("Finish annotating");
	await other.wait(`!${cursor}`);
	await first.click("Annotate");
	await first.click("Rectangle");
	await browser.drag(first.canvas, box.x + 480, box.y + 300);
	await other.wait(`${description} === 'rectangle'`);
	await browser.wait(`${description} === 'rectangle'`);
	const frame = `${second.viewer} [data-selection="mark"]`;
	await first.click("Select");
	await browser.click(first.canvas);
	await second.click("Select");
	await other.drag(second.canvas, x + 128, y + 300, async () => {
		// A move must not undo someone else's resize while the pointer is down.
		await browser.drag(`${frame} [data-corner="se"]`, box.x + 512, box.y + 328);
		await browser.wait(ink(512, 240));
		// The thumbnail follows the board, not the in-progress drag preview.
		await other.wait(`(() => {
			const thumb = document.querySelector('[data-inline-images] canvas');
			return thumb.getContext('2d').getImageData(thumb.width * 0.8 - 2, thumb.height * 0.6, 5, 1).data.some(v => v);
		})()`);
	});
	await browser.wait(`!${ink(320, 240)}`);
	assert.equal(await browser.evaluate(ink(128, 272)), true, "kept the resized shape inside the image");
	assert.equal(await browser.evaluate(ink(320, 320)), true, "retained the new width after moving");
	// The board may deliver the move to the first viewer before the second gets its updated handles.
	await other.wait(`Math.abs(document.querySelector('${frame}').getBoundingClientRect().left - ${x + 128}) < 2`);
	await other.drag(`${frame} [data-corner="ne"]`, x + 384, y + 240);
	await browser.wait(`${ink(384, 320)} && !${ink(320, 320)}`);
	await browser.wait(`document.querySelector('${first.viewer} [data-board-cursor]')?.textContent === 'Reviewer'`);
	await second.click("Delete annotation");
	await browser.wait(`${description} === '' && !${ink(384, 320)}`);

	await first.click("Rectangle");
	await browser.drag(first.canvas, box.x + 480, box.y + 300);
	await other.wait(`${description} === 'rectangle' && ${ink(320, 240)}`);
	await browser.escape();
	await browser.wait(`!document.querySelector('${first.viewer}')`);
	await browser.type("[data-message]", "Draw an ellipse and move both shapes.");
	await browser.enter();
	const revised = `${description} === 'rectangle. ellipse' && ${ink(96, 80)} && !${ink(32, 80)}
		&& ${ink(32, 240)} && !${ink(320, 240)}`;
	await other.wait(revised);
	await second.click("People annotations");
	await other.wait(`${description} === 'ellipse' && !${ink(32, 240)}`);
	await browser.reload();
	await first.open();
	await browser.wait(revised);
	assert.equal(await other.evaluate(description), "ellipse");

	// Losing Draw while editing must leave the image readable without a writable private overlay.
	await store.setRole({
		workspace: session, thing, party: { kind: "person", person: reviewer.person }, role: "viewer",
		source: { kind: "manual" }, by: { kind: "person", person: page.as.person },
	}, context);
	await other.wait(`document.querySelector('${second.viewer} [aria-label="Annotate"]')?.disabled`);
	assert.equal(await other.evaluate(`document.querySelector('${second.canvas}') === null`), true);
	assert.equal(await other.evaluate(description), "ellipse");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(other.errors, []);
	assert.deepEqual(page.server.errors, []);
});

it("edits one mark, preserves layers across reload and never exports hidden annotations", async (t) => {
	const { folder, ask, browser } = await openTranscript(t, () => [
		callAnswer("show_images", { images: [{ path: "edit.png", annotations: [
			{ type: "ellipse", id: "header", x: 0.4, y: 0.4, width: 0.2, height: 0.2, label: "Heading" },
		] }] }),
		"Try changing the heading.",
	]);
	await writeFile(join(folder, "edit.png"), await blankImage(browser));
	await ask();
	const { viewer, canvas, click, key, open, choose } = editor(browser);
	const { x, y } = await open();
	const frame = `${viewer} [data-selection="mark"]`;
	await key("v");
	await browser.drag(canvas, x + 160, y + 100);
	await browser.wait(`document.querySelector('${frame}')`);
	await browser.drag(`${frame} [data-corner="se"]`, x + 288, y + 180);
	assert.equal(await browser.text(`${frame} small`), "header");
	const resized = await browser.box(frame);
	assert.ok(Math.abs(resized.x - x - 96) < 2 && Math.abs(resized.width - 192) < 2);
	assert.ok(Math.abs(resized.y - y - 60) < 2 && Math.abs(resized.height - 120) < 2);
	await choose("Color", "blue");
	await choose("Stroke width", "2");
	await key("Delete");
	await browser.wait(`!document.querySelector('${frame}') && document.querySelector('[aria-label="Attach to message"]').disabled`);
	await key("z", 2);
	await browser.wait(`!document.querySelector('[aria-label="Attach to message"]').disabled`);
	await key("z", 10);
	await browser.wait(`document.querySelector('[aria-label="Attach to message"]').disabled`);
	await key("z", 2);
	await click("Pin");
	await browser.click(canvas);
	await browser.type('[aria-label="Pin comment"]', "First");
	await browser.enter();
	await click("Select");
	await browser.click(canvas);
	await click("Edit label");
	await browser.evaluate(`document.querySelector('[aria-label="Pin comment"]').select()`);
	await browser.call("Input.insertText", { text: "Revised" });
	await browser.enter();
	await click("My annotations");
	await browser.reload();
	await open();
	const description = `document.querySelector('${viewer} [role="group"][aria-label="edit.png"]').getAttribute('aria-description')`;
	assert.equal(await browser.evaluate(description), "ellipse: Heading");
	await click("My annotations");
	assert.equal(await browser.evaluate(description), "ellipse: Heading. pin: Revised");
	await click("Agent annotations");
	assert.equal(await browser.evaluate(description), "pin: Revised");
	await click("Finish annotating");
	await click("Agent annotations");
	await click("My annotations");
	await click("Annotate");
	await browser.call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder, browserContextId: browser.context });
	await click("Download annotated PNG");
	const png = await t.waitFor(() => readFile(join(folder, "edit-annotated.png"), "base64"));
	assert.deepEqual(await sample(browser, png, [[287, 120], [320, 200]]), [[640, 400], [68, 154, 255], [255, 255, 255]]);
});

async function sample(browser: Browser, png: string, points: number[][]) {
	return browser.evaluate(`(async () => {
		const bytes = Uint8Array.from(atob('${png}'), ch => ch.charCodeAt(0));
		const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
		const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
		ctx.drawImage(image, 0, 0);
		return [[image.width, image.height], ...${JSON.stringify(points)}.map(([x,y]) => [...ctx.getImageData(x,y,1,1).data].slice(0,3))];
	})()`);
}

it("copies and downloads the same cropped pixels without selection handles", async (t) => {
	const { folder, ask, browser } = await openTranscript(t, () => "![Review](region.png)");
	await writeFile(join(folder, "region.png"), await blankImage(browser));
	await ask();
	const { canvas, click, key, open } = editor(browser);
	const { x, y } = await open();
	await browser.call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder, browserContextId: browser.context });
	// Capture the real ClipboardItem without writing to the machine's clipboard.
	await browser.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: {
		async write([item]) {
			const file = await item.getType('image/png');
			window.copied = btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())));
		}
	} })`);
	await key("t");
	await browser.click(canvas);
	await browser.type('[aria-label="Annotation text"]', "Hello");
	await browser.enter();
	await click("Highlighter");
	await browser.drag(canvas, x + 480, y + 300);
	await click("Copy annotated PNG");
	await browser.wait("window.copied");
	const full = await browser.evaluate<string>("window.copied");
	const [size, text, highlighter] = await sample(browser, full, [[322, 202], [400, 250]]) as number[][];
	assert.deepEqual(size, [640, 400]);
	assert.ok(text[1] < 100);
	assert.ok(highlighter[0] === 255 && highlighter[1] > 220 && highlighter[2] > 100 && highlighter[2] < 200);
	await click("Select area");
	await browser.drag(canvas, x + 480, y + 300);
	await browser.drag('[data-selection="area"] [data-corner="se"]', x + 512, y + 320);
	await click("Copy selection");
	await browser.wait(`window.copied !== '${full}'`);
	await click("Download selection");
	const png = await t.waitFor(() => readFile(join(folder, "region-selection.png"), "base64"));
	assert.equal(await browser.evaluate("window.copied"), png);
	assert.deepEqual(await sample(browser, png, [[2, 2], [80, 50], [191, 119]]), [[192, 120], text, highlighter, [255, 255, 255]]);
});

// The scripted model limits its responses to 10,000 characters. Draw long strokes in the viewer instead.
async function drawStroke(browser: Browser, canvas: string, count: number) {
	await browser.evaluate(`{
		const canvas = document.querySelector('${canvas}');
		const { left, top, width, height } = canvas.getBoundingClientRect();
		canvas.setPointerCapture = () => {};
		canvas.hasPointerCapture = () => true;
		for (let i = 0; i < ${count}; i++) {
			canvas.dispatchEvent(new PointerEvent(i === 0 ? 'pointerdown' : i === ${count - 1} ? 'pointerup' : 'pointermove', {
				bubbles: true, isPrimary: true, pointerId: 1,
				clientX: left + width * i / ${count}, clientY: top + height * (0.5 + 0.1 * Math.sin(i / 50)),
			}));
		}
	}`);
}

it("attaches 1,200 freehand points without dropping samples or exceeding the text limit", async (t) => {
	const { folder, ask, browser } = await openTranscript(t, () => "![Review](test.png)");
	await writeFile(join(folder, "test.png"), await blankImage(browser));
	await ask();
	const { viewer, canvas, click, open } = editor(browser);
	await open();
	for (const tool of ["Pen", "Highlighter"]) {
		await click(tool);
		await drawStroke(browser, canvas, 600);
	}
	await browser.evaluate(`document.addEventListener('drop', event => {
		window.feedback = event.dataTransfer.files[1].text();
	}, { capture: true, once: true })`);
	await click("Attach to message");
	await browser.wait(`window.feedback || document.querySelector('${viewer} [role="alert"]')`);
	const json = await browser.evaluate<string>("window.feedback");
	assert.ok(json && Buffer.byteLength(json) <= 50 * 1024);
	const { annotations } = JSON.parse(json);
	assert.deepEqual(annotations.map((mark: { type: string }) => mark.type), ["pen", "highlighter"]);
	for (const { points } of annotations) {
		assert.equal(points.length, 600);
		assert.ok(Math.abs(points[100].x - 1 / 6) < 0.00005);
		assert.ok(Math.abs(points[100].y - (0.5 + 0.1 * Math.sin(2))) < 0.00005);
	}
	await browser.wait(`document.querySelectorAll('[data-message] [data-chip-kind="mention"]').length === 2`);
});

it("selects enclosed pins on a later image and prevents truncated feedback", async (t) => {
	const { folder, ask, browser } = await openTranscript(t, () => [
		callAnswer("show_images", { images: [{ path: "test.png" }, { path: "test.png", alt: "Marked", annotations: [
			{ type: "pin", id: "center", x: 0.5, y: 0.5, weight: 1.3 },
			{ type: "rectangle", x: 0.2, y: 0.2, width: 0.6, height: 0.6 },
		] }] }),
		"Compare the two views.",
	]);
	await writeFile(join(folder, "test.png"), await blankImage(browser));
	await ask();
	const { viewer, canvas, click, open } = editor(browser);
	await open("[data-inline-images] button:nth-child(2)");
	await click("Select");
	await browser.click(canvas);
	assert.equal(await browser.text(`${viewer} [data-selection] small`), "center");
	assert.equal(await browser.evaluate(`document.querySelector('${viewer} [aria-label="Stroke width"]').value`), "1.3");
	await click("Pen");
	await drawStroke(browser, canvas, 2501);
	await browser.wait(`document.querySelector('${viewer} [aria-description*="pen"]')`);
	await click("Attach to message");
	await browser.wait(`document.querySelector('${viewer} [role="alert"]')`);
	assert.match(await browser.text(`${viewer} [role="alert"]`), /50 KiB/);
	assert.equal(await browser.evaluate(`document.querySelectorAll('[data-message] [data-chip-kind="mention"]').length`), 0);
	await click("My annotations");
	await click("Attach to message");
	await browser.wait(`document.querySelectorAll('[data-message] [data-chip-kind="mention"]').length === 2`);
});

it("does not fall back to private editing when a linked board is unavailable", async (t) => {
	const { folder, ask, browser } = await openTranscript(t, () => [
		callAnswer("show_images", { images: [{ path: "test.png", board: "unavailable" }, { path: "test.png" }] }),
		"Two views.",
	]);
	await writeFile(join(folder, "test.png"), await blankImage(browser));
	await ask();
	const { viewer, click, canvas } = editor(browser);
	await browser.click("[data-inline-images] button:first-child");
	await browser.settled(viewer);
	await browser.wait(`document.querySelector('${viewer} [aria-label="Annotation layers"]').innerText.includes('Board unavailable')`);
	assert.equal(await browser.evaluate(`document.querySelector('${viewer} [aria-label="Annotate"]').disabled`), true);
	await click("Next image");
	await click("Annotate");
	await browser.wait(`document.querySelector('${canvas}')`);
	await click("Compare images");
	await editor(browser).choose("Before image", "1");
	await browser.wait(`document.querySelector('${viewer} [aria-label="Annotate"]').disabled`);
	assert.equal(await browser.evaluate(`document.querySelector('${canvas}')`), null);
});

it("compares a gallery pair with linked zoom and pan and edits only the revision", async (t) => {
	const { browser, folder, ask } = await openTranscript(t, () => "![Original](one.png) ![Draft](two.png) ![Final](three.png)");
	const image = await blankImage(browser);
	for (const name of ["one", "two", "three"]) await writeFile(join(folder, `${name}.png`), image);
	await ask();
	const { viewer, canvas, click, choose, key } = editor(browser);
	const before = '[data-compare-pane="Before"]';
	const after = '[data-compare-pane="After"]';
	const slider = '[aria-label="Reveal before image"]';
	await browser.click(`${grid} button`);
	await browser.settled(viewer);
	await click("Compare images");
	await browser.wait(`document.querySelector('${before} img[alt="Original"]') && document.querySelector('${after} img[alt="Draft"]')`);
	await choose("After image", "2");
	await browser.wait(`document.querySelector('${after} img[alt="Final"]')`);
	const fitted = await browser.box(`${before} img`);
	await click("Zoom in");
	await browser.wait(`document.querySelector('${before} img').getBoundingClientRect().width > ${fitted.width * 1.4}`);
	const leftZoomed = await browser.box(`${before} img`);
	const zoomed = await browser.box(`${after} img`);
	await browser.drag(before, fitted.x + fitted.width * 0.6, fitted.y + fitted.height * 0.6);
	await browser.wait(`document.querySelector('${after} img').getBoundingClientRect().left > ${zoomed.x + 10}`);
	const left = await browser.box(`${before} img`);
	const right = await browser.box(`${after} img`);
	assert.ok(Math.abs(left.width - right.width) < 0.01);
	assert.ok(Math.abs(left.y - right.y) < 0.01);
	assert.ok(Math.abs((left.x - leftZoomed.x) - (right.x - zoomed.x)) < 1);
	await click("Reset zoom");
	await browser.call("Input.dispatchMouseEvent", {
		type: "mouseWheel", x: fitted.x + fitted.width / 2, y: fitted.y + fitted.height / 2, deltaX: 0, deltaY: -120,
	});
	await browser.wait(`document.querySelector('${after} img').getBoundingClientRect().width > ${fitted.width * 1.2}`);
	await click("Reset zoom");
	await click("Reveal");
	await browser.wait(`document.querySelector('${slider}')`);
	const stage = await browser.box(after);
	const target = stage.x + stage.width * 0.25;
	const middle = stage.y + stage.height / 2;
	await browser.drag(slider, target, middle);
	await browser.wait(`document.querySelector('${slider}').getAttribute('aria-valuenow') === '25'`);
	for (const [offset, pane] of [[-40, before], [40, after]] as const) {
		assert.ok(await browser.evaluate(`document.elementFromPoint(${target + offset}, ${middle}).closest('${pane}') !== null`));
	}
	await key("ArrowRight");
	await browser.wait(`document.querySelector('${slider}').getAttribute('aria-valuenow') === '27'`);
	await click("Side by side");
	await click("Annotate");
	await click("Rectangle");
	const box = await browser.box(canvas);
	await browser.drag(canvas, box.x + box.width * 0.8, box.y + box.height * 0.8);
	await browser.wait(`document.querySelector('${after}[aria-description="rectangle"]')`);
	assert.equal(await browser.evaluate(`document.querySelector('${before} canvas') === null`), true);
	await choose("Before image", "1");
	await browser.wait(`document.querySelector('${before} img[alt="Draft"]')`);
	await browser.call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder, browserContextId: browser.context });
	await click("Download annotated PNG");
	const png = await t.waitFor(() => readFile(join(folder, "three-annotated.png"), "base64"));
	const [size, edge, center] = await sample(browser, png, [[320, 240], [400, 240]]) as number[][];
	assert.deepEqual(size, [640, 400]);
	assert.ok(edge[1] < 160);
	assert.deepEqual(center, [255, 255, 255]);
	await click("Compare images");
	await browser.wait(`document.querySelector('${viewer}[aria-label="Final"] [aria-description="rectangle"]')`);
	await click("Next image");
	await browser.wait(`document.querySelector('${viewer}[aria-label="Original"] [aria-description=""]')`);
	assert.deepEqual(browser.errors, []);
});

it("compares different aspect ratios with pinch zoom and touch reveal", async (t) => {
	const { folder, ask, browser } = await openTranscript(t, () => "![Wide](wide.png) ![Tall](tall.png)");
	await writeFile(join(folder, "wide.png"), await blankImage(browser));
	await writeFile(join(folder, "tall.png"), await blankImage(browser, 400, 2400));
	await ask();
	await browser.size(PHONE);
	const { viewer, click, canvas } = editor(browser);
	await browser.click(`${grid} button`);
	await browser.settled(viewer);
	await click("Compare images");
	const wide = '[data-compare-pane="Before"] img';
	const tall = '[data-compare-pane="After"] img';
	const a = await browser.box(wide);
	const b = await browser.box(tall);
	assert.ok(Math.abs(a.width / a.height - 1.6) < 0.01);
	assert.ok(Math.abs(b.width / b.height - 1 / 6) < 0.01);
	const x = a.x + a.width / 2, y = a.y + a.height / 2;
	const fingers = (gap: number) => [{ x: x - gap, y, id: 1 }, { x: x + gap, y, id: 2 }];
	await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(25) });
	await browser.call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(55) });
	await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	await browser.wait(`document.querySelector('${tall}').getBoundingClientRect().height > ${b.height * 2}`);
	const wideScale = (await browser.box(wide)).width / a.width;
	const tallScale = (await browser.box(tall)).height / b.height;
	assert.ok(Math.abs(wideScale - tallScale) < 0.01);
	await click("Reset zoom");
	await click("Reveal");
	await click("Annotate");
	const slider = '[aria-label="Reveal before image"]';
	const bar = await browser.box(slider);
	await browser.swipe(bar.x + bar.width / 2, y, 50, y);
	await browser.wait(`Number(document.querySelector('${slider}').getAttribute('aria-valuenow')) < 20`);
	const box = await browser.box(canvas);
	await browser.swipe(box.x + 10, box.y + 30, box.x + 40, box.y + 60);
	await browser.wait(`document.querySelector('[data-compare-pane="After"][aria-description="pen"]')`);
	await browser.escape();
	await browser.wait(`!document.querySelector('${viewer}')`);
	await browser.click(`${grid} button:nth-child(2)`);
	await browser.settled(viewer);
	assert.ok(await browser.evaluate(`document.querySelector('${viewer} [aria-description="pen"]') && !document.querySelector('${slider}')`));
	assert.deepEqual(browser.errors, []);
});
