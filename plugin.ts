import { arr, obj, opt, plugin, type Static, str } from "@earendil-works/pi-roam/v1";

export const inlineImagePlugin = plugin("rolandk.pictures");
export const SHOW_IMAGES = "show_images";
export const GalleryRequest = obj({
	images: arr(obj({ path: str({ min: 1 }), alt: opt(str()) }), { min: 1 }),
});
export type GalleryRequest = Static<typeof GalleryRequest>;
