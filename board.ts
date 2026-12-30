import type { Item, ItemId, ItemStyle, NewItem } from "@earendil-works/pi-roam/v1/canvas";
import { geometry, type Box, type Point } from "./annotations.ts";
import type { Mark } from "./plugin.ts";

type Size = Pick<Box, "width" | "height">;
// Position-only changes retain the stored dimensions. Ignore the same pixel rounding on read and write.
export const placementTolerance = 1e-8;
export const weights = { thin: 0.5, medium: 1, thick: 2 };
export const boardColors = ["red", "orange", "yellow", "green", "blue", "violet", "black"] as const;

// A dedicated board's origin is the image's top left. One board unit is one source pixel.
export function fromBoard(item: Item, size: Size): Mark | undefined {
	const { id, author, style, body, rotation } = item;
	if (rotation || style.fill !== "none" || style.color === "gray") return;
	if (item.x < 0 || item.y < 0 || item.x + item.w > size.width + placementTolerance ||
		item.y + item.h > size.height + placementTolerance) return;
	const common: Pick<Mark, "id" | "layer" | "color" | "weight"> = {
		id, layer: author.kind === "person" ? "user" : "agent",
		color: style.color === "ink" ? "black" : style.color, weight: weights[style.stroke],
	};
	const at = (u: number, v: number) => ({
		x: Math.min(1, (item.x + u * item.w) / size.width),
		y: Math.min(1, (item.y + v * item.h) / size.height),
	});
	switch (body.kind) {
		case "rect": case "ellipse": {
			const { x, y } = at(0, 0);
			const width = Math.min(1 - x, item.w / size.width), height = Math.min(1 - y, item.h / size.height);
			return { ...common, type: body.kind === "rect" ? "rectangle" : "ellipse", x, y, width, height };
		}
		case "line": {
			if (body.arrow !== "end") return;
			const end = at(body.x2, body.y2);
			return { ...common, type: "arrow", ...at(body.x1, body.y1), toX: end.x, toY: end.y };
		}
		case "pencil": {
			const points: Point[] = [];
			for (let i = 0; i < body.points.length; i += 2) points.push(at(body.points[i], body.points[i + 1]));
			return { ...common, type: "pen", points };
		}
	}
}

export function placement(mark: Mark, size: Size) {
	const b = geometry(mark);
	const x = b.x * size.width, y = b.y * size.height;
	return { x, y, w: Math.min(size.width - x, b.width * size.width), h: Math.min(size.height - y, b.height * size.height) };
}

export function boardStyle(mark: Mark): ItemStyle {
	const color = mark.color ?? "red";
	if (color === "white") throw new Error("Canvas has no white ink.");
	return {
		color: color === "black" ? "ink" : color, fill: "none",
		stroke: mark.weight === 2 ? "thick" : mark.weight === 0.5 ? "thin" : "medium",
	};
}

export function toBoard(mark: Mark, size: Size): NewItem {
	const common = { id: mark.id as ItemId, rotation: 0, style: boardStyle(mark), ...placement(mark, size) };
	if (mark.type === "rectangle" || mark.type === "ellipse") {
		return { ...common, body: { kind: mark.type === "rectangle" ? "rect" : "ellipse" } };
	}
	if (mark.type === "arrow") {
		return { ...common, body: {
			kind: "line", arrow: "end",
			x1: Number(mark.x > mark.toX), y1: Number(mark.y > mark.toY),
			x2: Number(mark.toX > mark.x), y2: Number(mark.toY > mark.y),
		} };
	}
	if (mark.type === "pen") {
		const { x, y, width, height } = geometry(mark);
		const points = mark.points.flatMap(p => [width ? (p.x - x) / width : 0, height ? (p.y - y) / height : 0]);
		return { ...common, body: { kind: "pencil", points } };
	}
	throw new Error("Unsupported Canvas shape");
}
