import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { BoardKind, BoardViewer, STROKE_POINTS_MAX, type ItemChange, type ItemId, type TabId } from "@earendil-works/pi-roam/v1/canvas";
import { useAction, useHeld, useThing } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useMemo, useState } from "react";
import type { PictureItem, Point } from "./annotations.ts";
import { boardStyle, fromBoard, placement, placementTolerance, toBoard } from "./board.ts";
import type { Mark } from "./plugin.ts";
import styles from "./viewer.module.css";

// Follow the native board. No private history, local copy of the rows or whole-board saves.
export function useShared(picture: PictureItem) {
	const { session, board } = picture;
	const hold = useThing(BoardKind, session, board, ["items"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const rows = held?.data.items.rows;
	const draw = held?.can.draw;
	const action = useAction(draw);
	const [tooLong, setTooLong] = useState<string>();
	const marks = useMemo(() => (rows ?? []).flatMap(item => fromBoard(item, picture) ?? []), [rows, picture]);
	if (!board) return;
	function add(mark: Mark) {
		if (!draw) return;
		if ("points" in mark && mark.points.length > STROKE_POINTS_MAX) return setTooLong(picture.key);
		setTooLong(undefined);
		const item = toBoard(mark, picture);
		void action.overlap(ctx => draw.add({ items: [item] }, ctx));
	}
	function replace(mark: Mark, original: Mark) {
		if (!draw) return;
		// Leave unrelated fields to Canvas, including edits that have not reached this viewer yet.
		const before = placement(original, picture);
		const after = placement(mark, picture);
		const patch: ItemChange = { item: mark.id as ItemId };
		for (const key of ["x", "y", "w", "h"] as const) {
			if (Math.abs(after[key] - before[key]) > placementTolerance) patch[key] = after[key];
		}
		if (mark.color !== original.color) patch.color = boardStyle(mark).color;
		if (mark.weight !== original.weight) patch.stroke = boardStyle(mark).stroke;
		void action.overlap(ctx => draw.change({ changes: [patch] }, ctx));
	}
	function erase(id: string) {
		if (draw) void action.overlap(ctx => draw.erase({ items: [id as ItemId] }, ctx));
	}
	const status = !held ? (hold.kind === "loading" ? "Connecting…" : "Board unavailable")
		: draw ? "Shared" : "Read only";
	const omitted = (rows?.length ?? 0) - marks.length;
	const warning = tooLong === picture.key ? "Stroke too long for Canvas. Try a shorter stroke."
		: omitted ? `Hidden Canvas items: ${omitted} unsupported or outside the image` : undefined;
	return { marks, add, replace, erase, status, editable: !!draw, connected: !!held, error: action.error || warning };
}

// Use Canvas's native presence snapshots. Mount only for the open picture, never a thumbnail.
export function Cursors({ picture, pointer }: { picture: PictureItem; pointer: RefObject<Point | null> }) {
	const { session, board, width, height } = picture;
	const [tab] = useState(() => uuidv7() as TabId);
	const hold = useThing(BoardKind, session, board, ["here"]);
	const here = hold.kind === "ready" ? hold.held.data.here : [];
	const viewer = useHeld(BoardViewer, board ? { workspace: session, board, tab } : undefined, []);
	const plain = viewer.kind === "ready" ? viewer.held.plain : undefined;
	const { overlap } = useAction(plain);
	useEffect(() => {
		if (!plain) return;
		const viewport = { x: 0, y: 0, w: width, h: height };
		let last: Point | null = null;
		function publish() {
			const p = pointer.current;
			if (last === p || !plain) return;
			last = p;
			// Canvas retains the last cursor on look(null). Leave when no longer pointing.
			if (p) {
				const cursor = { x: p.x * width, y: p.y * height };
				void overlap(ctx => plain.look({ viewport, cursor }, ctx));
			} else void overlap(ctx => plain.leave(ctx));
		}
		publish();
		const timer = setInterval(publish, 250);
		return () => {
			clearInterval(timer);
			if (last) void overlap(ctx => plain.leave(ctx));
		};
	}, [plain, overlap, width, height, pointer]);
	return here.map(person => {
		const p = person.cursor;
		if (!p || person.tab === tab || p.x < 0 || p.y < 0 || p.x > width || p.y > height) return null;
		return <span key={person.tab} className={styles.cursor} data-board-cursor=""
			style={{ left: `${p.x / width * 100}%`, top: `${p.y / height * 100}%` }}>{person.name || "Agent"}</span>;
	});
}
