import { arr, lit, num, obj, oneOf, opt, plugin, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { BoardId } from "@earendil-works/pi-roam/v1/canvas";

export const inlineImagePlugin = plugin("rolandk.pictures");
export const SHOW_IMAGES = "show_images";

const unit = num({ min: 0, max: 1 });
const point = { x: unit, y: unit };
const label = opt(str({ max: 120 }));
const style = {
	id: opt(str({ min: 1, max: 64 })),
	color: opt(oneOf("red", "orange", "yellow", "green", "blue", "violet", "white", "black")),
	weight: opt(num({ min: 0.5, max: 3 })),
};
const area = { ...style, ...point, width: unit, height: unit, label };
const stroke = { ...style, points: arr(obj(point), { min: 1 }) };
export const Annotation = union([
	obj({ type: lit("rectangle"), ...area }),
	obj({ type: lit("ellipse"), ...area }),
	obj({ type: lit("arrow"), ...style, ...point, toX: unit, toY: unit, label }),
	obj({ type: lit("pin"), ...style, ...point, label }),
	obj({ type: lit("text"), ...style, ...point, label: str({ min: 1, max: 120 }) }),
	obj({ type: lit("pen"), ...stroke }),
	obj({ type: lit("highlighter"), ...stroke }),
]);
export type Annotation = Static<typeof Annotation>;
export type Mark = Annotation & { id: string; layer: "agent" | "user" };

export const GalleryRequest = obj({
	images: arr(obj({
		path: str({ min: 1 }), alt: opt(str()), board: opt(str<BoardId>({ min: 1 })), annotations: opt(arr(Annotation)),
	}), { min: 1 }),
});
export type GalleryRequest = Static<typeof GalleryRequest>;
