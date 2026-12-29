import { CheckIcon, DownloadIcon } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useRef, useState } from "react";
import { type Box, flatten, type PictureItem } from "./annotations.ts";
import type { Mark } from "./plugin.ts";
import { annotationData } from "./review.ts";
import styles from "./viewer.module.css";

// A viewer is portaled out of its conversation. Drop only on the originating grid's AttachDrop.
function attach(grid: HTMLDivElement | null, picture: PictureItem, marks: Mark[], png: File) {
	const target = grid?.closest("[data-attach-drop]");
	if (!target) return "This conversation can’t attach files. Download the PNG instead.";
	const { path, width, height } = picture;
	// Keep every stroke sample but trim coordinate precision only in the attachment, not the saved review or PNG.
	const compact = marks.map(mark => "points" in mark ? {
		...mark, points: mark.points.map(({ x, y }) => ({ x: Number(x.toFixed(5)), y: Number(y.toFixed(5)) })),
	} : mark);
	const data = { path, width, height, ...annotationData(compact) };
	const name = png.name.replace(/-annotated\.png$/, ".annotations.json");
	const json = new File([JSON.stringify(data)], name, { type: "application/json" });
	// Pi Roam expands only the first 50 KiB of a text mention, which would leave invalid JSON.
	if (json.size > 50 * 1024) return "Annotations exceed 50 KiB. Hide a layer, remove strokes or download the PNG.";
	const dataTransfer = new DataTransfer();
	dataTransfer.items.add(png);
	dataTransfer.items.add(json);
	if (target.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }))) {
		return "This conversation didn’t accept the files. Download the PNG instead.";
	}
}

function download(file: File) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(file);
	link.download = file.name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

type ExportProps = {
	picture: PictureItem;
	marks: Mark[];
	crop?: Box;
	grid: RefObject<HTMLDivElement | null>;
	close: () => void;
};

export function Export({ picture, marks, crop, grid, close }: ExportProps) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [copied, setCopied] = useState(false);
	const mounted = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1800);
		return () => clearTimeout(timer);
	}, [copied]);

	async function save(action: "copy" | "download" | "attach") {
		setBusy(true);
		setError("");
		try {
			if (action === "copy") {
				// Safari needs write() in the click itself, before decoding or encoding the PNG.
				await navigator.clipboard.write([new ClipboardItem({ "image/png": flatten(picture, marks, crop) })]);
				setCopied(true);
				return;
			}
			const file = await flatten(picture, marks, crop);
			if (!mounted.current) return;
			if (action === "download") return download(file);
			// Pi Files expands an attached image for the agent only up to 20 MiB.
			if (file.size > 20 * 1024 * 1024) return setError("PNG exceeds the 20 MiB agent image limit. Download it instead.");
			const failure = attach(grid.current, picture, marks, file);
			if (failure) return setError(failure);
			close();
		} catch {
			setError(action === "copy" ? "Couldn’t copy. Allow clipboard access or download the PNG." : "Couldn’t export this image.");
		} finally {
			setBusy(false);
		}
	}
	const subject = crop ? "selection" : "annotated PNG";
	return (
		<>
			{error && <span className={styles.error} role="alert">{error}</span>}
			<button disabled={busy} onClick={() => save("copy")} aria-label={`Copy ${subject}`} title={`Copy ${subject}`}>
				{copied ? <CheckIcon /> : <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
					<rect x="8" y="8" width="13" height="13" rx="2" /><path d="M15 5V3H3v12h2" />
				</svg>}
			</button>
			<button ref={mounted} disabled={busy} onClick={() => save("download")} aria-label={`Download ${subject}`} title={`Download ${subject}`}>
				<DownloadIcon />
			</button>
			{!crop && <button
				aria-label="Attach to message" title="Attach PNG and annotation JSON to the draft"
				className={styles.primary} disabled={busy || !marks.length} onClick={() => save("attach")}
			>Attach to message</button>}
		</>
	);
}
