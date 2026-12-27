import { IconButton, ImageGrid, ImageViewer, type ImageViewerHandle } from "@earendil-works/elanor-react";
import {
	ArrowUpwardIcon, CheckIcon, CloseIcon, DeleteIcon, DownloadIcon, DrawIcon, KeepIcon,
	RedoIcon, UndoIcon, VisibilityIcon, VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { flatten, paint, type PictureItem, type Point, shape, type Tool } from "./annotations.ts";
import type { Annotation } from "./plugin.ts";
import styles from "./viewer.module.css";

type ViewerProps = { handle: ImageViewerHandle<PictureItem>; grid: RefObject<HTMLDivElement | null> };
type History = { past: Annotation[][]; marks: Annotation[]; future: Annotation[][] };
type Editor = { tool: Tool; pin?: Point };

export function Viewer({ items, settled }: { items: PictureItem[]; settled: boolean }) {
	const grid = useRef<HTMLDivElement>(null);
	const [handle] = useState(() => ImageViewer.createHandle<PictureItem>());
	const [histories, setHistories] = useState(new Map<PictureItem, History>());
	const [editor, edit] = useState<Editor>();
	const finish = () => edit(undefined);
	return (
		<>
			<ImageGrid.Root ref={grid} data-inline-images="" style={{ marginBlock: "0.75em" }}>
				{items.map((item, index) => {
					const { src, alt, width, height, annotations } = item;
					const marks = histories.get(item)?.marks ?? annotations;
					return (
						<ImageGrid.Item
							key={`${index}:${src}`}
							render={settled ? <ImageViewer.Trigger handle={handle} pictures={items} index={index} /> : <div />}
						>
							<ImageGrid.Image src={src} alt={alt} width={width} height={height} />
							{marks && marks.length > 0 && <Layer picture={item} marks={marks} thumbnail />}
						</ImageGrid.Item>
					);
				})}
			</ImageGrid.Root>
			<ImageViewer.Root handle={handle} onIndexChange={finish} onOpenChange={finish}>
				<ImageViewer.Popup data-inline-viewer="" zoom={{}}>
					<Stage
						handle={handle}
						grid={grid}
						editor={editor}
						edit={edit}
						histories={histories}
						change={(picture, next) => setHistories(new Map(histories).set(picture, next))}
					/>
					<ImageViewer.Count>{(index, count) => `${index + 1} / ${count}`}</ImageViewer.Count>
					<ImageViewer.Close />
					<ImageViewer.Previous />
					<ImageViewer.Next />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</>
	);
}

type StageProps = ViewerProps & {
	editor?: Editor;
	edit: (next?: Editor) => void;
	histories: Map<PictureItem, History>;
	change: (picture: PictureItem, next: History) => void;
};

function Stage({ handle, grid, editor, edit, histories, change }: StageProps) {
	const { picture } = ImageViewer.usePicture<PictureItem>();
	const [hidden, setHidden] = useState<PictureItem>();
	const { marks, past, future } = histories.get(picture) ?? { marks: picture.annotations ?? [], past: [], future: [] };
	const commit = (next: Annotation[]) => change(picture, { marks: next, past: [...past, marks], future: [] });
	const pin = editor?.pin;
	function add(mark: Annotation) {
		if (mark.type === "pin") edit({ tool: "pin", pin: mark });
		else commit([...marks, mark]);
	}
	const toggle = () => {
		setHidden(undefined);
		edit(editor ? undefined : { tool: "pen" });
	};
	return (
		<>
			<ImageViewer.Picture<PictureItem>
				className={editor ? styles.editing : undefined}
				role="group"
				aria-label={picture.alt}
				aria-description={hidden === picture || !marks.length ? undefined : marks.map((mark) =>
					"label" in mark && mark.label ? `${mark.type}: ${mark.label}` : mark.type).join(". ")}
				renderItem={(item) => {
					const active = item === picture ? editor : undefined;
					const layer = histories.get(item)?.marks ?? item.annotations ?? [];
					if (hidden === item || (!active && !layer.length)) return undefined;
					return <Layer picture={item} marks={layer} editor={active} add={add} />;
				}}
			/>
			{!editor && picture.alt !== picture.filename && <span aria-hidden="true" className={styles.caption}>{picture.alt}</span>}
			<ImageViewer.Actions>
				{!editor && marks.length > 0 && (
					<IconButton aria-label={hidden === picture ? "Show annotations" : "Hide annotations"}
						onClick={() => setHidden(hidden === picture ? undefined : picture)}>
						{hidden === picture ? <VisibilityOffIcon /> : <VisibilityIcon />}
					</IconButton>
				)}
				<IconButton aria-label={editor ? "Finish annotating" : "Annotate"} title={editor ? "Done" : "Annotate"} onClick={toggle}>
					{editor ? <CheckIcon /> : <DrawIcon />}
				</IconButton>
				<ImageViewer.Download aria-label="Download original" />
			</ImageViewer.Actions>
			{pin ? (
				<PinComment finish={(label) => {
					if (label !== undefined) commit([...marks, { type: "pin", x: pin.x, y: pin.y, label }]);
					edit({ tool: "pin" });
				}} />
			) : editor && (
				<div className={styles.bar} role="group" aria-label="Annotation tools">
					{tools.map(([tool, title, icon]) => (
						<button key={tool} aria-label={title} title={title} aria-pressed={editor.tool === tool} onClick={() => edit({ tool })}>
							{icon}
						</button>
					))}
					<span className={styles.divider} />
					<button aria-label="Undo" title="Undo" disabled={!past.length} onClick={() => change(picture, {
						marks: past[past.length - 1], past: past.slice(0, -1), future: [marks, ...future],
					})}><UndoIcon /></button>
					<button aria-label="Redo" title="Redo" disabled={!future.length} onClick={() => change(picture, {
						marks: future[0], past: [...past, marks], future: future.slice(1),
					})}><RedoIcon /></button>
					<button aria-label="Clear annotations" title="Clear annotations" disabled={!marks.length} onClick={() => commit([])}>
						<DeleteIcon />
					</button>
					<span className={styles.divider} />
					<Export key={picture.src} handle={handle} grid={grid} picture={picture} marks={marks} />
				</div>
			)}
		</>
	);
}

function PinComment({ finish }: { finish: (label?: string) => void }) {
	return (
		<form className={styles.bar} onSubmit={(event) => {
			event.preventDefault();
			finish(String(new FormData(event.currentTarget).get("note")).trim());
		}}>
			<input
				autoFocus name="note" aria-label="Pin comment" placeholder="Add a comment…" maxLength={120}
				onKeyDown={(event) => {
					if (event.key !== "Escape") return;
					event.stopPropagation();
					finish();
				}}
			/>
			<button type="button" aria-label="Cancel pin" onClick={() => finish()}><CloseIcon /></button>
			<button type="submit" aria-label="Add pin" className={styles.primary}><CheckIcon /></button>
		</form>
	);
}

const tools = [
	["pen", "Pen", <DrawIcon />],
	["arrow", "Arrow", <ArrowUpwardIcon style={{ transform: "rotate(45deg)" }} />],
	["rectangle", "Rectangle", (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<rect x="3" y="5" width="18" height="14" rx="1" stroke="currentColor" strokeWidth="2" fill="none" />
		</svg>
	)],
	["pin", "Pin", <KeepIcon />],
] as const;

type CanvasEvent = PointerEvent<HTMLCanvasElement>;

function position(event: CanvasEvent): Point {
	const box = event.currentTarget.getBoundingClientRect();
	const unit = (value: number) => Math.max(0, Math.min(1, value));
	return { x: unit((event.clientX - box.left) / box.width), y: unit((event.clientY - box.top) / box.height) };
}

function Layer({ picture, marks, editor, add, thumbnail }: {
	picture: PictureItem; marks: Annotation[]; editor?: Editor; add?: (mark: Annotation) => void; thumbnail?: boolean;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const stroke = useRef<Point[]>([]);
	const [preview, setPreview] = useState<Annotation>();
	const scale = Math.min(1, (thumbnail ? 512 : 2048) / Math.max(picture.width, picture.height));
	useLayoutEffect(() => {
		const ctx = canvas.current?.getContext("2d");
		if (!ctx) return;
		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
		const pending: Annotation | undefined = editor?.pin ? { type: "pin", ...editor.pin } : preview;
		paint(ctx, pending ? [...marks, pending] : marks);
	}, [marks, preview, editor]);

	// Capture before the viewer interprets a stroke as a pan, swipe or dismissal.
	function draw(event: CanvasEvent) {
		if (!editor || !add) return;
		event.stopPropagation();
		if (!event.isPrimary || editor.pin) return;
		if (event.type === "pointerdown") {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			stroke.current = [];
		} else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
		stroke.current.push(position(event));
		const mark = shape(editor.tool, stroke.current);
		if (event.type === "pointerup") {
			setPreview(undefined);
			add(mark);
		} else setPreview(mark);
	}
	return (
		<>
			{!thumbnail && <img className={styles.image} src={picture.src} draggable={false} alt="" />}
			<canvas
				ref={canvas} className={styles.overlay} data-editing={editor ? "" : undefined}
				width={Math.max(1, Math.round(picture.width * scale))} height={Math.max(1, Math.round(picture.height * scale))}
				onPointerDownCapture={draw} onPointerMoveCapture={draw} onPointerUpCapture={draw}
				onLostPointerCapture={() => setPreview(undefined)}
			/>
		</>
	);
}

// A viewer is portaled out of its conversation. Drop only on the originating grid's AttachDrop,
// never on another open conversation's composer. Pi accepts the drop only when it can attach.
function attach(grid: HTMLDivElement | null, file: File) {
	const target = grid?.closest("[data-attach-drop]");
	if (!target) return false;
	const dataTransfer = new DataTransfer();
	dataTransfer.items.add(file);
	return !target.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
}

function Export({ handle, grid, picture, marks }: ViewerProps & { picture: PictureItem; marks: Annotation[] }) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const mounted = useRef<HTMLButtonElement>(null);
	async function save(toMessage: boolean) {
		setBusy(true);
		setError("");
		try {
			const file = await flatten(picture, marks);
			if (!mounted.current) return;
			if (toMessage) {
				// Pi Files expands an attached image for the agent only up to 20 MiB.
				if (file.size > 20 * 1024 * 1024) return setError("PNG exceeds the 20 MiB agent image limit. Download it instead.");
				if (!attach(grid.current, file)) return setError("This conversation can't attach files. Download the PNG instead.");
				handle.close();
			} else {
				const link = document.createElement("a");
				link.href = URL.createObjectURL(file);
				link.download = file.name;
				link.click();
				setTimeout(() => URL.revokeObjectURL(link.href), 1000);
			}
		} catch {
			setError("Couldn't export this image. Your annotations are still here.");
		} finally {
			setBusy(false);
		}
	}
	return (
		<>
			{error && <span className={styles.error} role="alert">{error}</span>}
			<button
				ref={mounted} disabled={busy || !marks.length} onClick={() => save(false)}
				aria-label="Download annotated PNG" title="Download annotated PNG"
			>
				<DownloadIcon />
			</button>
			<button aria-label="Attach to message" className={styles.primary} disabled={busy || !marks.length} onClick={() => save(true)}>
				Attach to message
			</button>
		</>
	);
}
