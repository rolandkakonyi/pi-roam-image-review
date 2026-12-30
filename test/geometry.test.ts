import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue, type SessionId } from "@earendil-works/pi-roam/v1";
import { NewItem } from "@earendil-works/pi-roam/v1/canvas";
import { bounds, box, cropPixels, geometry, hit, move, resize, shape } from "../annotations.ts";
import { fromBoard, placement, toBoard } from "../board.ts";
import type { Mark } from "../plugin.ts";

// Fixed-width text metrics for label placement without a browser canvas.
const ctx = {
	canvas: { width: 720, height: 360 },
	save() {}, restore() {},
	measureText(text: string) { return { width: text.length * 5 }; },
} as CanvasRenderingContext2D;
const style = { id: "a", layer: "agent", color: "blue", weight: 2 } as const;

it("normalizes reverse drags for crops and areas but preserves the direction of arrows", () => {
	const a = { x: 0.75, y: 1 };
	const b = { x: 0.25, y: 0.25 };
	const area = { ...b, width: 0.5, height: 0.75 };
	assert.deepEqual(box(a, b), area);
	assert.deepEqual(shape("ellipse", [a, b]), { type: "ellipse", ...area });
	assert.deepEqual(shape("arrow", [a, b]), { type: "arrow", ...a, toX: b.x, toY: b.y });
	assert.deepEqual(shape("text", [a, b]), { type: "text", ...b, label: "" });
});

it("keeps handles and resized coordinates on the image for an overhanging rectangle", () => {
	const rect: Mark = { ...style, type: "rectangle", x: 0.75, y: 0.25, width: 0.5, height: 0.5 };
	assert.deepEqual(bounds(ctx, rect), { x: 0.75, y: 0.25, width: 0.25, height: 0.5 });
	assert.deepEqual(resize(ctx, rect, "nw", { x: 0, y: 1 }), { ...rect, x: 0, y: 0.75, width: 1, height: 0.25 });
});

it("clamps the translation of a whole stroke without distorting it or editing history", () => {
	const points = [{ x: 0.5, y: 0.25 }, { x: 0.25, y: 0.75 }, { x: 0.75, y: 0.5 }];
	const stroke: Mark = { ...style, type: "highlighter", points };
	assert.deepEqual(move(ctx, stroke, { x: 1, y: -1 }), {
		...stroke, points: [{ x: 0.75, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.25 }],
	});
	assert.deepEqual(bounds(ctx, stroke), { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
});

it("scales a pen stroke about the opposite corner and leaves flat axes intact", () => {
	const stroke: Mark = { ...style, type: "pen", points: [
		{ x: 0.25, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.5 },
	] };
	assert.deepEqual(resize(ctx, stroke, "nw", { x: -1, y: 0.25 }), {
		...stroke, points: [{ x: 0, y: 0.5 }, { x: 0.375, y: 0.5 }, { x: 0.75, y: 0.5 }],
	});
});

it("keeps arrow endpoints distinct when moving and resizing a reversed or horizontal arrow", () => {
	const arrow: Mark = { ...style, type: "arrow", x: 0.75, y: 0.25, toX: 0.25, toY: 0.75 };
	assert.deepEqual(move(ctx, arrow, { x: -1, y: 1 }), { ...arrow, x: 0.5, y: 0.5, toX: 0, toY: 1 });
	assert.deepEqual(resize(ctx, arrow, "sw", { x: -1, y: 0.5 }), { ...arrow, toX: 0, toY: 0.5 });
	const flat = { ...arrow, y: 0.75 };
	assert.deepEqual(resize(ctx, flat, "se", { x: 1, y: 0 }), { ...flat, x: 1, y: 0 });
});

it("hits labels outside the shape without moving its handles to the label", () => {
	const area = { x: 0.5, y: 0.5, width: 0.25, height: 0.25 };
	const rect: Mark = { id: "r", layer: "user", type: "rectangle", ...area, label: "Test" };
	const label = { x: 0.5, y: 160 / 360 };
	assert.equal(hit(ctx, rect, label, 0), true);
	assert.deepEqual(bounds(ctx, rect), area);
	const pin: Mark = { id: "p", layer: "user", type: "pin", x: 0.5, y: 0.5, label: "Test" };
	const b = bounds(ctx, pin);
	assert.ok(b.y <= label.y && b.y + b.height > pin.y);
	assert.deepEqual(resize(ctx, pin, "se", { x: 1, y: 1 }), { ...pin, weight: 3 });
});

it("keeps text visible at the edge and resolves hit tolerance in canvas pixels", () => {
	const text: Mark = { id: "t", layer: "user", type: "text", x: 1, y: 1, label: "Test" };
	const b = bounds(ctx, text);
	assert.equal(b.x + b.width, 1);
	assert.equal(b.y + b.height, 1);
	const moved = move(ctx, text, { x: -0.01, y: -0.01 });
	assert.deepEqual(moved, { ...text, x: b.x - 0.01, y: b.y - 0.01 });
	const near = { x: b.x - 3 / 720, y: b.y + b.height / 2 };
	assert.equal(hit(ctx, text, near, 2), false);
	assert.equal(hit(ctx, text, near, 4), true);
	assert.equal(resize(ctx, text, "nw", { x: 1, y: 1 }).weight, 0.5);
});

it("rounds the two crop edges independently and exports at least one pixel", () => {
	const crop = { x: 0.104, y: 0.999, width: 0.032, height: 0.001 };
	assert.deepEqual(cropPixels({ width: 100, height: 100 }, crop), { x: 10, y: 99, width: 4, height: 1 });
});

it("round-trips stroke coordinates, direction and style through native Canvas boxes", () => {
	const size = { width: 800, height: 300 };
	const marks: Mark[] = [
		{ ...style, type: "arrow", x: 0.75, y: 0.125, toX: 0.25, toY: 0.5 },
		{ ...style, type: "arrow", x: 0.5, y: 0.75, toX: 0.5, toY: 0.25 },
		{ ...style, type: "pen", points: [{ x: 1, y: 0.5 }, { x: 0.25, y: 0.5 }, { x: 0, y: 0.5 }] },
	];
	for (const mark of marks) {
		const item = toBoard(mark, size);
		assert.equal(checkValue(NewItem, item), undefined);
		const row = { ...item, z: 1, author: { kind: "agent", session: "review" as SessionId } } as const;
		assert.deepEqual(fromBoard(row, size), mark);
		assert.equal(fromBoard({ ...row, rotation: Math.PI }, size), undefined);
		assert.equal(fromBoard({ ...row, x: -1 }, size), undefined);
	}
});

it("keeps shared arrows and strokes resizable after a handle crosses its opposite", () => {
	const marks: Mark[] = [
		{ ...style, type: "arrow", x: 0.75, y: 0.25, toX: 0.25, toY: 0.75 },
		{ ...style, type: "pen", points: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.75 }] },
	];
	for (const mark of marks) {
		const shrunk = resize(ctx, mark, "se", { x: 0, y: 0 }, true);
		const expanded = resize(ctx, shrunk, "se", { x: 0.75, y: 0.75 }, true);
		assert.deepEqual(expanded, mark);
	}
});

it("keeps shared marks on the image when a position-only move rounds past the edge", () => {
	const size = { width: 640, height: 400 };
	const marks: Mark[] = [
		{ ...style, type: "rectangle", x: 100 / 640, y: 70 / 400, width: 100 / 640, height: 60 / 400 },
		{ ...style, type: "arrow", x: 100 / 640, y: 70 / 400, toX: 200 / 640, toY: 130 / 400 },
		{ ...style, type: "pen", points: [{ x: 100 / 640, y: 70 / 400 }, { x: 200 / 640, y: 130 / 400 }] },
	];
	for (const mark of marks) {
		const item = toBoard(mark, size);
		const { y } = placement(move(ctx, mark, { x: 0, y: 1 }), size);
		// Canvas retains the original height when only y changes.
		const row = { ...item, y, h: 60, z: 1, author: { kind: "agent", session: "review" as SessionId } } as const;
		const restored = fromBoard(row, size);
		assert.ok(restored);
		const b = geometry(restored);
		assert.equal(b.y + b.height, 1);
		assert.equal(fromBoard({ ...row, y: y + 0.01 }, size), undefined);
	}
});
