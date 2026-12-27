import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Browser,
	callAnswer,
	DESKTOP,
	openPage,
	owner,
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
		"plugin.json", "plugin.ts", "worker.ts", "web.tsx", "images.ts", "viewer.tsx", "annotations.ts", "viewer.module.css",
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
	return { page, session, folder, browser, ask, origin: page.origin };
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

async function blankImage(browser: Browser) {
	return Buffer.from(await browser.evaluate<string>(`(() => {
		const canvas = document.createElement('canvas');
		canvas.width = 640;
		canvas.height = 400;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = 'white';
		ctx.fillRect(0, 0, 640, 400);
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
	await browser.wait(`!document.querySelector('${viewer}') && document.querySelector('[data-message] [data-chip-kind="mention"]')`);
	assert.match(await browser.text("[data-message]"), /Check this.*before-annotated.png/s);
	await browser.click("[data-message]");
	await browser.enter();
	await browser.wait(`document.querySelectorAll('[data-transcript-quote]').length === 2`);

	const client = await page.server.client(page.as, context);
	const path = await client.root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: sessionOf(session), conversation: ROOT_MAIN });
		assert.ok(feed.entries);
		const entries = await feed.entries({ limit: 10 }, ctx);
		const mentions = entries.items.flatMap((entry) => inputMentions(entry as { kind: string }));
		assert.equal(mentions.length, 1);
		assert.equal(mentions[0].outcome, "expanded");
		return (mentions[0].subject as { path: string }).path;
	}, context);
	assert.deepEqual(await readFile(join(folder, "before.png")), source);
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
	await browser.click(`${grid} button`);
	await browser.settled(viewer);
	const strokes = await browser.evaluate(`(() => {
		const ctx = document.querySelector('${viewer} canvas').getContext('2d');
		const ink = (x, y) => ctx.getImageData(x - 4, y - 4, 9, 9).data.some(value => value > 0);
		return [ink(320, 80), ink(320, 160), ink(128, 240), ink(320, 240)];
	})()`);
	assert.deepEqual(strokes, [true, true, true, false]);
});
