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
		"Optional annotations use 0–1 image coordinates from top left: rectangle (x,y,width,height), arrow " +
		"(x,y to toX,toY), pin (x,y), each with an optional label; or pen (points of x,y). " +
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
