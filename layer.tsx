import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { type Box, bounds, box, type Corner, move, paint, pick, type PictureItem, type Point, resize, shape } from "./annotations.ts";
import type { Annotation, Mark } from "./plugin.ts";
import { useReview } from "./review.ts";
import { Cursors } from "./shared.tsx";
import styles from "./viewer.module.css";

export type Tool = Annotation["type"] | "select" | "area";
export type Ink = Pick<Annotation, "color" | "weight">;
export type Selection = { id: string } | { area: Box };
type Interaction = {
	tool: Tool;
	ink: Ink;
	selection?: Selection;
	select: (selection?: Selection) => void;
	add: (mark: Annotation) => void;
	replace: (mark: Mark, original: Mark) => void;
};

type Gesture =
	| { kind: "draw"; tool: Annotation["type"]; points: Point[] }
	| { kind: "mark"; start: Point; id: string; corner?: Corner }
	| { kind: "area"; start: Point; original?: Box; corner?: Corner };

const opposite: Record<Corner, Corner> = { nw: "se", ne: "sw", sw: "ne", se: "nw" };
const corners = Object.keys(opposite) as Corner[];

function cornerOf(rect: Box, corner: Corner): Point {
	return {
		x: rect.x + (corner.endsWith("e") ? rect.width : 0),
		y: rect.y + (corner.startsWith("s") ? rect.height : 0),
	};
}

function startGesture(ctx: CanvasRenderingContext2D, marks: Mark[], editor: Interaction, start: Point): Gesture {
	const { tool, selection } = editor;
	if (tool !== "select" && tool !== "area") return { kind: "draw", tool, points: [] };
	const { width, height } = ctx.canvas.getBoundingClientRect();
	const selected = selection && "id" in selection ? marks.find((m) => m.id === selection.id) : undefined;
	const area = selection && "area" in selection ? selection.area : undefined;
	const rect = selected ? bounds(ctx, selected) : area;
	if (rect) {
		// On a small pin the handle hit zones can overlap. Reserve the center for moving it.
		const distance = (p: Point) => Math.hypot((start.x - p.x) * width, (start.y - p.y) * height);
		const center = selected?.type === "pin" ? selected : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
		let nearest = Math.min(10, distance(center));
		let corner: Corner | undefined;
		for (const key of corners) {
			const d = distance(cornerOf(rect, key));
			if (d < nearest) {
				nearest = d;
				corner = key;
			}
		}
		if (selected && corner) return { kind: "mark", id: selected.id, start, corner };
		if (area && (corner || (start.x >= area.x && start.x <= area.x + area.width &&
			start.y >= area.y && start.y <= area.y + area.height))) {
			return { kind: "area", start, original: area, corner };
		}
	}
	if (tool === "select") {
		const tolerance = 7 * ctx.canvas.width / width;
		const mark = pick(ctx, marks, start, tolerance);
		if (mark) return { kind: "mark", start, id: mark.id };
	}
	return { kind: "area", start };
}

function region(gesture: Extract<Gesture, { kind: "area" }>, end: Point): Box {
	const { start, original, corner } = gesture;
	if (!original) return box(start, end);
	if (corner) return box(cornerOf(original, opposite[corner]), end);
	return {
		...original,
		x: Math.max(0, Math.min(1 - original.width, original.x + end.x - start.x)),
		y: Math.max(0, Math.min(1 - original.height, original.y + end.y - start.y)),
	};
}

export function Thumbnail({ picture }: { picture: PictureItem }) {
	const { visible } = useReview(picture);
	return visible.length > 0 ? <Layer picture={picture} marks={visible} thumbnail /> : null;
}

type LayerProps = {
	picture: PictureItem;
	marks: Mark[];
	thumbnail?: boolean;
	cursors?: boolean;
	editor?: Interaction;
	pending?: Annotation;
};

export function Layer({ picture, marks, thumbnail, cursors, editor, pending }: LayerProps) {
	const pointer = useRef<Point | null>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const gesture = useRef<Gesture | null>(null);
	const [preview, setPreview] = useState<{ mark?: Annotation; area?: Box }>();
	const [frame, setFrame] = useState<Box>();
	const scale = Math.min(1, (thumbnail ? 512 : 2048) / Math.max(picture.width, picture.height));
	const selection = editor?.selection;
	useLayoutEffect(() => {
		if (!editor) pointer.current = null;
	}, [editor]);
	const area = preview?.area ?? (selection && "area" in selection ? selection.area : undefined);
	useLayoutEffect(() => {
		const ctx = canvas.current?.getContext("2d");
		if (!ctx) return;
		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
		const draft = pending ?? preview?.mark;
		const replacing = draft?.id && marks.some((mark) => mark.id === draft.id);
		const active = !draft ? marks : replacing ? marks.map((mark) => mark.id === draft.id ? draft : mark) : [...marks, draft];
		paint(ctx, active);
		const selected = selection && "id" in selection ? active.find((mark) => mark.id === selection.id) : undefined;
		setFrame(selected ? bounds(ctx, selected) : undefined);
	}, [marks, preview, pending, selection]);

	function cancel() {
		gesture.current = null;
		setPreview(undefined);
	}

	// Capture before the viewer interprets a stroke as a pan, swipe or dismissal.
	function draw(event: PointerEvent<HTMLCanvasElement>) {
		if (!editor) return;
		event.stopPropagation();
		const target = event.currentTarget;
		const ctx = target.getContext("2d");
		if (!event.isPrimary || !ctx) return;
		const rect = target.getBoundingClientRect();
		const unit = (value: number) => Math.max(0, Math.min(1, value));
		const point = { x: unit((event.clientX - rect.left) / rect.width), y: unit((event.clientY - rect.top) / rect.height) };
		if (cursors) pointer.current = point;
		if (event.type === "pointerdown") {
			if (event.button !== 0) return;
			target.focus({ preventScroll: true });
			target.setPointerCapture(event.pointerId);
			gesture.current = startGesture(ctx, marks, editor, point);
		} else if (!target.hasPointerCapture(event.pointerId)) return;
		const drag = gesture.current;
		if (!drag) return;
		const done = event.type === "pointerup";
		if (done) cancel();
		if (drag.kind === "draw") {
			drag.points.push(point);
			const mark = { ...shape(drag.tool, drag.points), ...editor.ink };
			if (done) editor.add(mark);
			else setPreview({ mark });
		} else if (drag.kind === "area") {
			const area = region(drag, point);
			if (!done) setPreview({ area });
			else editor.select(area.width * rect.width >= 2 && area.height * rect.height >= 2 ? { area } : undefined);
		} else {
			const { id, start, corner } = drag;
			// Use the latest size when clamping a drag: a collaborator can resize it in flight.
			const mark = marks.find(item => item.id === id);
			if (!mark) return cancel();
			if (event.type === "pointerdown") editor.select({ id: mark.id });
			const delta = { x: point.x - start.x, y: point.y - start.y };
			if (Math.hypot(delta.x * rect.width, delta.y * rect.height) < 2) return setPreview(undefined);
			const next = corner ? resize(ctx, mark, corner, point, !!picture.board) : move(ctx, mark, delta);
			if (done) editor.replace(next, mark);
			else setPreview({ mark: next });
		}
	}
	const outline = area ?? frame;
	return (
		<>
			{!thumbnail && <img className={styles.image} src={picture.src} draggable={false} alt="" />}
			<canvas
				ref={canvas} className={styles.overlay} data-editing={editor?.tool} tabIndex={editor ? -1 : undefined}
				width={Math.max(1, Math.round(picture.width * scale))} height={Math.max(1, Math.round(picture.height * scale))}
				onPointerDownCapture={draw} onPointerMoveCapture={draw} onPointerUpCapture={draw}
				onPointerLeave={() => { pointer.current = null; }} onLostPointerCapture={cancel}
			/>
			{cursors && <Cursors key={picture.key} picture={picture} pointer={pointer} />}
			{outline && <div className={styles.frame} data-selection={area ? "area" : "mark"} style={{
				left: `${outline.x * 100}%`, top: `${outline.y * 100}%`,
				width: `${outline.width * 100}%`, height: `${outline.height * 100}%`,
			}}>
				{!area && selection && "id" in selection && <small>{selection.id}</small>}
				{corners.map((corner) => <span key={corner} data-corner={corner} />)}
			</div>}
		</>
	);
}
