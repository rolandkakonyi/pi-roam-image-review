import {
	checkValue,
	type Context,
	defineFacet,
	idOf,
	lastName,
	resolvedPath,
	type SessionId,
	sessionOf,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { Components, componentOf, type PlainAccess, useAction, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { AnswerFoot, type AnswerFootProps, type ToolCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { PictureItem } from "./annotations.ts";
import { isLocalImage, type Picture, picturesIn } from "./images.ts";
import { GalleryRequest, SHOW_IMAGES } from "./plugin.ts";
import { Viewer } from "./viewer.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(AnswerFoot, Foot, { replaces: true })]);
	toolCard(self, SHOW_IMAGES, {
		hasResult: (call) => call.status === "done",
		result: ImageResult,
	});
});

function ImageResult({ call }: { call: ToolCall }) {
	const request = call.details ?? call.subject;
	const pictures = useMemo(() => {
		if (checkValue(GalleryRequest, request) !== undefined) return [];
		return (request as GalleryRequest).images
			.filter(({ path }) => isLocalImage(path))
			.map(({ path, alt = "", annotations, board }) => ({ path, alt, annotations, board }));
	}, [request]);
	return pictures.length > 0 ? <SessionImages session={call.session} entry={`tool:${call.toolCall}`} pictures={pictures} /> : null;
}

function Foot(props: AnswerFootProps) {
	const { markdown } = props.answer;
	const pictures = useMemo(() => picturesIn(markdown), [markdown]);
	return (
		<>
			{pictures.length > 0 && <Previews pictures={pictures} entry={`answer:${props.answer.key}`} />}
			<props.BuiltIn {...props} />
		</>
	);
}

type GalleryInput = { entry: string; pictures: Picture[] };

function Previews({ entry, pictures }: GalleryInput) {
	const route = useRoute();
	if (route.kind !== "target" && route.kind !== "at") return null;
	return <SessionImages session={sessionOf(route.target.workspace)} entry={entry} pictures={pictures} />;
}

function SessionImages({ session, entry, pictures }: GalleryInput & { session: SessionId }) {
	const location = useConversationLocation(session, undefined);
	const devices = useThings(session, { kind: ThisDevice });
	const device = devices.kind === "ready" ? devices.rows.at(-1) : undefined;
	const chosen = location.kind === "ready" ? location.chosen : undefined;
	const machine = chosen?.machine ?? (chosen === null && device ? idOf(Machine, device) : undefined);
	const hold = useHeld(Files, machine ? { workspace: session, machine } : undefined, ["home"] as const);
	if (hold.kind !== "ready") return null;
	const { home } = hold.held.data;
	const folder = chosen?.folder ?? (home.kind === "found" ? home.home : undefined);
	if (!folder) return null;
	return (
		<Gallery
			key={JSON.stringify([session, machine, folder])}
			session={session}
			entry={JSON.stringify([session, machine, entry])}
			files={hold.held.plain}
			folder={folder}
			pictures={pictures}
		/>
	);
}

type Access = PlainAccess<typeof Files>;

async function load(files: Access, path: string, ctx: Context) {
	const file = await files.info({ path }, ctx);
	if (file.kind !== "file" || file.size > 25 * 1024 * 1024) return;
	const { url } = await files.download({ path, lasts: "once" }, ctx);
	const response = await fetch(url, { signal: ctx.abortSignal });
	if (!response.ok) return;
	const src = URL.createObjectURL(await response.blob());
	const image = new Image();
	image.src = src;
	try {
		await image.decode();
	} catch {
		URL.revokeObjectURL(src);
		return;
	}
	return { src, modified: file.modified, size: file.size, filename: lastName(path), width: image.naturalWidth, height: image.naturalHeight };
}

function Gallery({ files, folder, pictures, entry, session }: GalleryInput & { session: SessionId; files: Access; folder: string }) {
	const [items, setItems] = useState<PictureItem[]>([]);
	const [settled, setSettled] = useState(false);
	const run = useEffectEvent(useAction().overlap);
	useEffect(() => {
		const controller = new AbortController();
		const { signal } = controller;
		// Keep the requested order even when a later download finishes first.
		const loaded: PictureItem[] = [];
		// One download per file, but independent annotations for each occurrence in a gallery.
		const paths = new Map<string, number[]>();
		pictures.forEach(({ path }, index) => {
			const resolved = resolvedPath(folder, path);
			if (!resolved) return;
			const indices = paths.get(resolved);
			if (indices) indices.push(index);
			else paths.set(resolved, [index]);
		});
		const urls: string[] = [];
		setItems([]);
		setSettled(false);
		const pending = [...paths].map(async ([path, indices]) => {
			const result = await run((ctx) => load(files, path, withAbortSignal(signal, ctx)));
			if (result.kind !== "done" || !result.value) return;
			if (signal.aborted) return URL.revokeObjectURL(result.value.src);
			urls.push(result.value.src);
			for (const index of indices) {
				const { alt, annotations, board } = pictures[index];
				const { modified, size, ...image } = result.value;
				const key = JSON.stringify([entry, index, path, modified, size, ...(board ? [board] : [])]);
				loaded[index] = { ...image, key, session, board, path: pictures[index].path, alt: alt || image.filename, annotations };
			}
			setItems(loaded.filter(Boolean));
		});
		// The viewer snapshots its list on open. Show thumbnails as they arrive, but open the complete set.
		void Promise.allSettled(pending).then(() => {
			if (!signal.aborted) setSettled(true);
		});
		return () => {
			controller.abort();
			urls.forEach((url) => URL.revokeObjectURL(url));
		};
	}, [files, folder, pictures, entry, session]);

	return items.length > 0 ? <Viewer items={items} settled={settled} /> : null;
}
