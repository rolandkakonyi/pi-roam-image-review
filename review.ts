import { arr, bool, obj, str, type Static } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { PictureItem } from "./annotations.ts";
import { Annotation, inlineImagePlugin, type Mark } from "./plugin.ts";
import { useShared } from "./shared.tsx";

// Keep layer membership separate so annotations can be passed straight back to show_images.
const Data = obj({ annotations: arr(Annotation), userIds: arr(str()) });
const Stored = obj({ data: Data, agent: bool(), user: bool() });
const reviews = plugin(inlineImagePlugin.name).pageSlot<Static<typeof Stored> | null>("reviews", {
	initial: null,
	stored: { version: 1, schema: Stored, evict: "last" },
});

export function annotationData(marks: Mark[]) {
	return {
		annotations: marks.map(({ layer, ...annotation }) => annotation),
		userIds: marks.filter((mark) => mark.layer === "user").map((mark) => mark.id),
	};
}

function restore(annotations: Annotation[], userIds: string[] = []): Mark[] {
	const used = new Set<string>();
	const reserved = new Set(annotations.map((mark) => mark.id));
	const user = new Set(userIds);
	let next = 1;
	return annotations.map((annotation) => {
		let id = annotation.id;
		if (!id || used.has(id)) {
			do id = `a${next++}`; while (reserved.has(id));
		}
		used.add(id);
		return { ...annotation, id, layer: user.has(id) ? "user" : "agent" };
	});
}

export function useReview(picture: PictureItem) {
	const slot = slotOf(useHost(), reviews, picture.key);
	const saved = useSyncExternalStore(slot.subscribe, slot.read);
	const shared = useShared(picture);
	const local = useMemo(() => saved ? restore(saved.data.annotations, saved.data.userIds)
		: restore(picture.annotations ?? []), [saved, picture]);
	const marks = shared?.marks ?? local;
	const visibility = useMemo(() => ({ agent: saved?.agent ?? true, user: saved?.user ?? true }), [saved]);
	const visible = useMemo(() => marks.filter((mark) => visibility[mark.layer]), [marks, visibility]);
	const [unsaved, setUnsaved] = useState(new Set<string>());
	function save(next: Mark[], layers = visibility) {
		const kept = slot.set({ data: annotationData(shared ? [] : next), ...layers });
		if (kept && !unsaved.has(picture.key)) return;
		const failed = new Set(unsaved);
		if (kept) failed.delete(picture.key);
		else failed.add(picture.key);
		setUnsaved(failed);
	}
	return { shared, marks, visibility, visible, save, unsaved: unsaved.has(picture.key) };
}
