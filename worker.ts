import { defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { GalleryRequest, inlineImagePlugin, SHOW_IMAGES } from "./plugin.ts";

const showImages = defineTool({
	name: SHOW_IMAGES,
	direct: true,
	description:
		"Show local images inline in the conversation. Group related images in one ordered gallery. " +
		"Use absolute paths or paths relative to the session folder, not URLs. Optional alt text captions each image. " +
		"Only on request for shared review, create a dedicated session Canvas board per image and pass its id in board instead of annotations. " +
		"Use Canvas tools to draw unfilled, unrotated rect, ellipse, pencil or end-arrow lines in source pixels; the board does not include the image. " +
		"Annotations use 0–1 coordinates from top left. Rectangle/ellipse (x,y,width,height), arrow (x,y,toX,toY), " +
		"pin (x,y) take optional labels; text (x,y) requires a label. Pen/highlighter take points. " +
		"For attached annotations.json feedback, reference marks by id. To revise, show the original path with " +
		"the revised annotations, retaining ids. This creates a new gallery, not an edit to the source. " +
		"Call directly, not via Code Mode, if the JSON exceeds 1,024 characters. Don't repeat paths in the reply. " +
		"This requests previews, not file verification.",
	parameters: GalleryRequest,
	// Code Mode keeps the subject, not the result details, and may truncate the arguments.
	subject: (args) => args,
	execute: async (args) => ({
		output: [{ type: "text", text: "Gallery requested." }],
		details: args,
	}),
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: inlineImagePlugin.id("gallery"), tools: [showImages] })]);
});
