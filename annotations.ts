import type { ImageViewerItem } from "@earendil-works/elanor-react";
import type { Annotation } from "./plugin.ts";

export type PictureItem = ImageViewerItem & { annotations?: Annotation[] };
export type Point = { x: number; y: number };
export type Tool = Annotation["type"];

export function shape(tool: Tool, points: Point[]): Annotation {
	const start = points[0];
	const end = points[points.length - 1];
	switch (tool) {
		case "pen": return { type: tool, points };
		case "pin": return { type: tool, ...end };
		case "arrow": return { type: tool, ...start, toX: end.x, toY: end.y };
		case "rectangle": return {
			type: tool,
			x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
			width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
		};
	}
}

const ink = "#ff4059";
const outline = "#26101c";

// Screen and export use the same normalized geometry, including arrowheads and text.
export function paint(ctx: CanvasRenderingContext2D, marks: Annotation[]) {
	const { width: w, height: h } = ctx.canvas;
	const u = Math.min(w, h) / 180;
	ctx.lineCap = ctx.lineJoin = "round";
	ctx.textBaseline = "middle";
	ctx.font = `bold ${4.5 * u}px system-ui`;
	let number = 0;
	for (const mark of marks) {
		ctx.beginPath();
		if (mark.type === "pen") {
			const first = mark.points[0];
			ctx.moveTo(first.x * w, first.y * h);
			for (const point of mark.points) ctx.lineTo(point.x * w, point.y * h);
		} else {
			const x = mark.x * w;
			const y = mark.y * h;
			if (mark.type === "rectangle") {
				ctx.rect(x, y, mark.width * w, mark.height * h);
			} else if (mark.type === "arrow") {
				const tx = mark.toX * w;
				const ty = mark.toY * h;
				const angle = Math.atan2(ty - y, tx - x);
				const length = Math.min(7 * u, Math.hypot(tx - x, ty - y) * 0.55);
				ctx.moveTo(x, y);
				ctx.lineTo(tx, ty);
				for (const a of [angle - 0.5, angle + 0.5]) {
					ctx.moveTo(tx, ty);
					ctx.lineTo(tx - length * Math.cos(a), ty - length * Math.sin(a));
				}
			} else {
				ctx.arc(x, y, 4.5 * u, 0, Math.PI * 2);
				ctx.fillStyle = ink;
				ctx.fill();
				ctx.fillStyle = "white";
				ctx.textAlign = "center";
				ctx.fillText(String(++number), x, y, 7 * u);
			}
			if (mark.label) drawLabel(ctx, mark.label, x, y, u);
		}
		ctx.strokeStyle = outline;
		ctx.lineWidth = mark.type === "pin" ? 0.5 * u : 1.65 * u;
		ctx.stroke();
		if (mark.type !== "pin") {
			ctx.strokeStyle = ink;
			ctx.lineWidth = u;
			ctx.stroke();
		}
	}
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, u: number) {
	const { width, height } = ctx.canvas;
	const lines: string[] = [];
	let line = "";
	for (const char of text) {
		if (ctx.measureText(line + char).width > Math.min(92 * u, width - 6 * u)) {
			lines.push(line);
			line = "";
		}
		line += char;
	}
	lines.push(line);
	const w = Math.max(...lines.map((part) => ctx.measureText(part).width)) + 4 * u;
	const h = (lines.length * 6 + 2) * u;
	const left = Math.min(Math.max(0, x - 4 * u), width - w);
	const top = y > h + 6 * u ? y - h - 6 * u : Math.min(height - h, y + 6 * u);
	ctx.fillStyle = outline;
	ctx.fillRect(left, top, w, h);
	ctx.fillStyle = "white";
	ctx.textAlign = "left";
	lines.forEach((part, i) => ctx.fillText(part, left + 2 * u, top + (4 + 6 * i) * u));
}

export async function flatten(picture: PictureItem, marks: Annotation[]): Promise<File> {
	const image = new Image();
	image.src = picture.src;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = picture.width;
	canvas.height = picture.height;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Canvas unavailable");
	ctx.drawImage(image, 0, 0);
	paint(ctx, marks);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw new Error("PNG export failed");
	const name = (picture.filename || "image").replace(/\.[^.]+$/, "");
	return new File([blob], `${name}-annotated.png`, { type: "image/png" });
}
