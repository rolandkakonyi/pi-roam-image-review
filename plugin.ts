import { arr, lit, num, obj, opt, plugin, type Static, str, union } from "@earendil-works/pi-roam/v1";

export const inlineImagePlugin = plugin("rolandk.pictures");
export const SHOW_IMAGES = "show_images";

const unit = num({ min: 0, max: 1 });
const point = { x: unit, y: unit };
const label = opt(str({ max: 120 }));
const Annotation = union([
	obj({ type: lit("rectangle"), ...point, width: unit, height: unit, label }),
	obj({ type: lit("arrow"), ...point, toX: unit, toY: unit, label }),
	obj({ type: lit("pin"), ...point, label }),
	obj({ type: lit("pen"), points: arr(obj(point), { min: 1 }) }),
]);
export type Annotation = Static<typeof Annotation>;

export const GalleryRequest = obj({
	images: arr(obj({ path: str({ min: 1 }), alt: opt(str()), annotations: opt(arr(Annotation)) }), { min: 1 }),
});
export type GalleryRequest = Static<typeof GalleryRequest>;
