import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ImageViewerItem } from "@earendil-works/elanor-react";
import type { Picture } from "./images.ts";
import type { Annotation, Mark } from "./plugin.ts";

export type PictureItem = ImageViewerItem & Picture & { key: string; session: SessionId };
export type Point = { x: number; y: number };
export type Tool = Annotation["type"];
export type Box = { x: number; y: number; width: number; height: number };
export type Corner = "nw" | "ne" | "sw" | "se";
type Size = Pick<Box, "width" | "height">;

export const palette = {
	red: "#ff4059", orange: "#ff922b", yellow: "#ffdf36", green: "#42d681",
	blue: "#449aff", violet: "#ad78ff", white: "#ffffff", black: "#111111",
};
const outline = "#26101c";

function clamp(value: number, min = 0, max = 1) {
	return Math.max(min, Math.min(max, value));
}

export function box(a: Point, b: Point): Box {
	return {
		x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
		width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y),
	};
}

export function shape(tool: Tool, points: Point[]): Annotation {
	const start = points[0];
	const end = points[points.length - 1];
	switch (tool) {
		case "pen":
		case "highlighter": return { type: tool, points };
		case "pin": return { type: tool, ...end };
		case "text": return { type: tool, ...end, label: "" };
		case "arrow": return { type: tool, ...start, toX: end.x, toY: end.y };
		case "rectangle":
		case "ellipse": return { type: tool, ...box(start, end) };
	}
}

export function geometry(mark: Annotation): Box {
	if ("points" in mark) {
		let left = 1, top = 1, right = 0, bottom = 0;
		for (const { x, y } of mark.points) {
			left = Math.min(left, x);
			top = Math.min(top, y);
			right = Math.max(right, x);
			bottom = Math.max(bottom, y);
		}
		return { x: left, y: top, width: right - left, height: bottom - top };
	}
	if (mark.type === "arrow") return box(mark, { x: mark.toX, y: mark.toY });
	const { x, y } = mark;
	return "width" in mark ? { x, y, width: mark.width, height: mark.height } : { x, y, width: 0, height: 0 };
}

// Clamp the delta once so dragging into an edge never flattens a stroke.
export function move(ctx: CanvasRenderingContext2D, mark: Mark, delta: Point): Mark {
	const b = mark.type === "text" ? bounds(ctx, mark) : geometry(mark);
	const dx = clamp(delta.x, -b.x, 1 - b.width - b.x);
	const dy = clamp(delta.y, -b.y, 1 - b.height - b.y);
	const shift = ({ x, y }: Point) => ({ x: clamp(x + dx), y: clamp(y + dy) });
	if ("points" in mark) return { ...mark, points: mark.points.map(shift) };
	if (mark.type === "arrow") return { ...mark, ...shift(mark), toX: clamp(mark.toX + dx), toY: clamp(mark.toY + dy) };
	return { ...mark, ...shift(b) };
}

export function resize(ctx: CanvasRenderingContext2D, mark: Mark, corner: Corner, point: Point, scaleOnly = false): Mark {
	const b = bounds(ctx, mark);
	const west = corner.endsWith("w");
	const north = corner.startsWith("n");
	const fixed = { x: west ? b.x + b.width : b.x, y: north ? b.y + b.height : b.y };
	const end = { x: clamp(point.x), y: clamp(point.y) };
	if ("width" in mark) return { ...mark, ...box(fixed, end) };
	// Canvas can only scale the box. A collapsed axis loses its direction for subsequent drags.
	if (scaleOnly) {
		const minWidth = Math.min(b.width, 1 / ctx.canvas.width);
		const minHeight = Math.min(b.height, 1 / ctx.canvas.height);
		end.x = !b.width ? fixed.x : west ? Math.min(end.x, fixed.x - minWidth) : Math.max(end.x, fixed.x + minWidth);
		end.y = !b.height ? fixed.y : north ? Math.min(end.y, fixed.y - minHeight) : Math.max(end.y, fixed.y + minHeight);
	}
	if (mark.type === "arrow") {
		// With a flat axis the two handles coincide; use the other axis to pick the endpoint.
		const startX = west === (mark.x < mark.toX);
		const startY = north === (mark.y < mark.toY);
		const dragX = b.width ? startX : startY;
		const dragY = b.height ? startY : startX;
		return {
			...mark, x: dragX ? end.x : mark.x, y: dragY ? end.y : mark.y,
			toX: dragX ? mark.toX : end.x, toY: dragY ? mark.toY : end.y,
		};
	}
	if ("points" in mark) {
		const sx = b.width ? (end.x - fixed.x) / (west ? -b.width : b.width) : 1;
		const sy = b.height ? (end.y - fixed.y) / (north ? -b.height : b.height) : 1;
		return { ...mark, points: mark.points.map(({ x, y }) => ({
			x: clamp(fixed.x + (x - fixed.x) * sx), y: clamp(fixed.y + (y - fixed.y) * sy),
		})) };
	}
	const { width, height } = ctx.canvas;
	const distance = Math.hypot((end.x - fixed.x) * width, (end.y - fixed.y) * height);
	const diagonal = Math.hypot(b.width * width, b.height * height);
	if (!diagonal) return mark;
	const weight = clamp((mark.weight ?? 1) * distance / diagonal, 0.5, 3);
	if (mark.type === "pin") return { ...mark, weight };
	const size = bounds(ctx, { ...mark, weight });
	return { ...mark, weight, x: clamp(fixed.x - (west ? size.width : 0)), y: clamp(fixed.y - (north ? size.height : 0)) };
}

function unit(size: Size, mark: Annotation) {
	return Math.min(size.width, size.height) / 180 * (mark.weight ?? 1);
}

// Paths and labels use image pixels, shared by display, hit testing and export.
function pathFor(mark: Annotation, { width: w, height: h }: Size, u: number) {
	const path = new Path2D();
	if ("points" in mark) {
		const first = mark.points[0];
		path.moveTo(first.x * w, first.y * h);
		for (const point of mark.points) path.lineTo(point.x * w, point.y * h);
		return path;
	}
	const x = mark.x * w;
	const y = mark.y * h;
	if (mark.type === "rectangle") {
		path.rect(x, y, mark.width * w, mark.height * h);
	} else if (mark.type === "ellipse") {
		const rx = mark.width * w / 2;
		const ry = mark.height * h / 2;
		path.ellipse(x + rx, y + ry, rx, ry, 0, 0, Math.PI * 2);
	} else if (mark.type === "arrow") {
		const tx = mark.toX * w;
		const ty = mark.toY * h;
		const angle = Math.atan2(ty - y, tx - x);
		const length = Math.min(7 * u, Math.hypot(tx - x, ty - y) * 0.55);
		path.moveTo(x, y);
		path.lineTo(tx, ty);
		for (const a of [angle - 0.5, angle + 0.5]) {
			path.moveTo(tx, ty);
			path.lineTo(tx - length * Math.cos(a), ty - length * Math.sin(a));
		}
	} else if (mark.type === "pin") {
		path.arc(x, y, 4.5 * u, 0, Math.PI * 2);
	}
	return path;
}

function labelFont(u: number) {
	return `bold ${4.5 * u}px system-ui`;
}

function labelLayout(ctx: CanvasRenderingContext2D, mark: Annotation, size: Size, u: number) {
	if (!("label" in mark) || !mark.label) return;
	const { width, height } = size;
	const x = mark.x * width;
	const y = mark.y * height;
	const lines: string[] = [];
	let line = "";
	ctx.save();
	ctx.font = labelFont(u);
	for (const char of mark.label) {
		if (char === "\n" || (line && ctx.measureText(line + char).width > Math.min(92 * u, width - 6 * u))) {
			lines.push(line);
			line = "";
		}
		if (char !== "\n") line += char;
	}
	lines.push(line);
	const w = Math.max(...lines.map((part) => ctx.measureText(part).width)) + 4 * u;
	ctx.restore();
	const h = (lines.length * 6 + 2) * u;
	const left = mark.type === "text" ? x : x - 4 * u;
	const top = mark.type === "text" ? y : y > h + 6 * u ? y - h - 6 * u : y + 6 * u;
	return { lines, x: clamp(left, 0, width - w), y: clamp(top, 0, height - h), width: w, height: h };
}

export function bounds(ctx: CanvasRenderingContext2D, mark: Annotation): Box {
	if ("width" in mark) {
		const { x, y } = mark;
		return { x, y, width: Math.min(mark.width, 1 - x), height: Math.min(mark.height, 1 - y) };
	}
	if (mark.type !== "pin" && mark.type !== "text") return geometry(mark);
	const { width, height } = ctx.canvas;
	const u = unit(ctx.canvas, mark);
	const label = labelLayout(ctx, mark, ctx.canvas, u);
	const { x, y } = mark.type === "text" && label ? label : { x: mark.x * width, y: mark.y * height };
	const radius = mark.type === "pin" ? 4.5 * u : 0;
	let left = x - radius, right = x + radius, top = y - radius, bottom = y + radius;
	if (label) {
		left = Math.min(left, label.x);
		top = Math.min(top, label.y);
		right = Math.max(right, label.x + label.width);
		bottom = Math.max(bottom, label.y + label.height);
	}
	return box({ x: clamp(left / width), y: clamp(top / height) }, { x: clamp(right / width), y: clamp(bottom / height) });
}

function strokeWidth(mark: Annotation, u: number) {
	return (mark.type === "pin" ? 0.5 : mark.type === "highlighter" ? 7 : 1.65) * u;
}

export function hit(ctx: CanvasRenderingContext2D, mark: Annotation, point: Point, tolerance: number): boolean {
	const x = point.x * ctx.canvas.width;
	const y = point.y * ctx.canvas.height;
	const u = unit(ctx.canvas, mark);
	const label = labelLayout(ctx, mark, ctx.canvas, u);
	if (label && x >= label.x - tolerance && x <= label.x + label.width + tolerance &&
		y >= label.y - tolerance && y <= label.y + label.height + tolerance) return true;
	if (mark.type === "text") return false;
	const path = pathFor(mark, ctx.canvas, u);
	if (mark.type === "pin" && ctx.isPointInPath(path, x, y)) return true;
	ctx.save();
	ctx.lineCap = ctx.lineJoin = "round";
	ctx.lineWidth = strokeWidth(mark, u) + 2 * tolerance;
	const selected = ctx.isPointInStroke(path, x, y);
	ctx.restore();
	return selected;
}

export function pick(ctx: CanvasRenderingContext2D, marks: Mark[], point: Point, tolerance: number) {
	// Let a mark inside a hollow shape win over the shape's empty interior.
	const ink = marks.findLast((mark) => hit(ctx, mark, point, tolerance));
	if (ink) return ink;
	const { width, height } = ctx.canvas;
	return marks.findLast((mark) => "width" in mark && ctx.isPointInPath(
		pathFor(mark, ctx.canvas, unit(ctx.canvas, mark)), point.x * width, point.y * height,
	));
}

export function paint(ctx: CanvasRenderingContext2D, marks: Annotation[]) {
	render(ctx, marks, ctx.canvas);
}

function render(ctx: CanvasRenderingContext2D, marks: Annotation[], size: Size) {
	let number = 0;
	for (const mark of marks) {
		const u = unit(size, mark);
		const ink = palette[mark.color ?? (mark.type === "highlighter" ? "yellow" : "red")];
		const contrast = mark.color === "black" ? palette.white : outline;
		ctx.save();
		ctx.lineCap = ctx.lineJoin = "round";
		ctx.textBaseline = "middle";
		if (mark.type === "pin" || "label" in mark) ctx.font = labelFont(u);
		if (mark.type !== "text") {
			const path = pathFor(mark, size, u);
			if (mark.type === "pin") {
				ctx.fillStyle = ink;
				ctx.fill(path);
				ctx.fillStyle = mark.color === "white" || mark.color === "yellow" ? outline : palette.white;
				ctx.textAlign = "center";
				ctx.fillText(String(++number), mark.x * size.width, mark.y * size.height, 7 * u);
			}
			if (mark.type === "highlighter") ctx.globalAlpha = 0.4;
			ctx.strokeStyle = mark.type === "highlighter" ? ink : contrast;
			ctx.lineWidth = strokeWidth(mark, u);
			ctx.stroke(path);
			if (mark.type !== "pin" && mark.type !== "highlighter") {
				ctx.strokeStyle = ink;
				ctx.lineWidth = u;
				ctx.stroke(path);
			}
		}
		const label = labelLayout(ctx, mark, size, u);
		if (label) {
			ctx.fillStyle = mark.type === "text" ? contrast : outline;
			ctx.fillRect(label.x, label.y, label.width, label.height);
			ctx.fillStyle = mark.type === "text" ? ink : palette.white;
			ctx.textAlign = "left";
			label.lines.forEach((part, i) => ctx.fillText(part, label.x + 2 * u, label.y + (4 + 6 * i) * u));
		}
		ctx.restore();
	}
}

export function cropPixels({ width, height }: Size, crop: Box): Box {
	const x = clamp(Math.round(crop.x * width), 0, width - 1);
	const y = clamp(Math.round(crop.y * height), 0, height - 1);
	return {
		x, y,
		width: clamp(Math.round((crop.x + crop.width) * width), x + 1, width) - x,
		height: clamp(Math.round((crop.y + crop.height) * height), y + 1, height) - y,
	};
}

export async function flatten(picture: PictureItem, marks: Annotation[], crop?: Box): Promise<File> {
	const image = new Image();
	image.src = picture.src;
	await image.decode();
	const canvas = document.createElement("canvas");
	const pixels = crop ? cropPixels(picture, crop) : { x: 0, y: 0, width: picture.width, height: picture.height };
	canvas.width = pixels.width;
	canvas.height = pixels.height;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Canvas unavailable");
	// Clip by the output canvas, but keep all coordinates and stroke widths relative to the original.
	ctx.translate(-pixels.x, -pixels.y);
	ctx.drawImage(image, 0, 0);
	render(ctx, marks, picture);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw new Error("PNG export failed");
	const name = (picture.filename || "image").replace(/\.[^.]+$/, "");
	return new File([blob], `${name}-${crop ? "selection" : "annotated"}.png`, { type: "image/png" });
}
