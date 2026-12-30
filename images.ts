import type { BoardId } from "@earendil-works/pi-roam/v1/canvas";
import { marked } from "marked";
import type { Annotation } from "./plugin.ts";

export type Picture = { path: string; alt: string; board?: BoardId; annotations?: Annotation[] };

const raster = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i;
const nonlocal = /^(?:[a-z][\w+.-]*:|[/\\]{2})|[\x00-\x1f]/i;

export function isLocalImage(path: string): boolean {
	return raster.test(path) && !nonlocal.test(path);
}

export function picturesIn(markdown: string): Picture[] {
	if (!markdown.includes("![") && !markdown.includes("`")) return [];
	const pictures = new Map<string, Picture>();
	marked.walkTokens(marked.lexer(markdown), (token) => {
		if (token.type !== "image" && token.type !== "codespan") return;
		let path = token.text;
		if (token.type === "image") {
			try {
				path = decodeURIComponent(token.href);
			} catch {
				return;
			}
		}
		if (!isLocalImage(path)) return;
		if (token.type === "codespan" && /\s/.test(path) && !path.startsWith("/")) return;
		if (!pictures.has(path) || token.type === "image") {
			pictures.set(path, { path, alt: token.type === "image" ? token.text : "" });
		}
	});
	return [...pictures.values()];
}
