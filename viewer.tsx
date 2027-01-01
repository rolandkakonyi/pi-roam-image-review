import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { IconButton, ImageGrid, ImageViewer } from "@earendil-works/elanor-react";
import {
	ArrowUpwardIcon, CheckIcon, CloseIcon, DeleteIcon, DrawIcon, EditIcon, KeepIcon,
	RedoIcon, TitleIcon, UndoIcon, VisibilityIcon, VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useRef, useState } from "react";
import { cropPixels, palette, type PictureItem } from "./annotations.ts";
import { boardColors, weights } from "./board.ts";
import { Comparison } from "./comparison.tsx";
import { Export } from "./export.tsx";
import { type Ink, Layer, type Selection, Thumbnail, type Tool } from "./layer.tsx";
import type { Annotation, Mark } from "./plugin.ts";
import { useReview } from "./review.ts";
import styles from "./viewer.module.css";

type History = { past: Mark[][]; future: Mark[][] };
type Editor = { tool: Tool; selection?: Selection; draft?: Mark };

function useEditor(picture: PictureItem) {
	const review = useReview(picture);
	const { marks, visible, visibility, save, shared } = review;
	const available = shared ? tools.filter(([tool]) => tool !== "highlighter" && tool !== "pin" && tool !== "text") : tools;
	const [histories, setHistories] = useState(new Map<string, History>());
	const { past, future } = histories.get(picture.key) ?? { past: [], future: [] };
	const record = (next: History) => setHistories(new Map(histories).set(picture.key, next));
	const [editor, edit] = useState<Editor>();
	const [localInk, setLocalInk] = useState<Ink>({});
	const [boardInk, setBoardInk] = useState<Ink>({});
	const ink = shared ? boardInk : localInk;
	const selection = editor?.selection;
	const selected = selection && "id" in selection ? visible.find((mark) => mark.id === selection.id) : undefined;
	const crop = selection && "area" in selection ? selection.area : undefined;
	const select = (selection?: Selection) => edit(editor && { tool: editor.tool, selection });
	const choose = (tool: Tool) => edit({ tool });
	const finish = () => edit(undefined);

	function commit(next: Mark[], layers = visibility) {
		record({ past: [...past, marks], future: [] });
		save(next, layers);
	}
	function undo() {
		if (!past.length) return;
		record({ past: past.slice(0, -1), future: [marks, ...future] });
		select();
		save(past[past.length - 1]);
	}
	function redo() {
		if (!future.length) return;
		record({ past: [...past, marks], future: future.slice(1) });
		select();
		save(future[0]);
	}
	function replace(mark: Mark, original: Mark) {
		if (shared) return shared.replace(mark, original);
		commit(marks.map((item) => item.id === mark.id ? mark : item));
	}
	function add(annotation: Annotation) {
		if (shared) {
			shared.add({ ...annotation, id: uuidv7(), layer: "user" });
			if (!visibility.user) toggle("user");
			return;
		}
		const id = `u-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
		const mark: Mark = { ...annotation, layer: "user", id };
		if (mark.type === "pin" || mark.type === "text") edit({ tool: mark.type, draft: mark });
		else commit([...marks, mark], { ...visibility, user: true });
	}
	function label(value?: string) {
		const draft = editor?.draft;
		if (!draft) return;
		if (value !== undefined) {
			const mark = { ...draft, label: value };
			if (selected) replace(mark, selected);
			else commit([...marks, mark], { ...visibility, user: true });
		}
		select(selection);
	}
	function remove() {
		if (shared && selected) shared.erase(selected.id);
		else if (selected) commit(marks.filter((mark) => mark !== selected));
		select();
	}
	function clear() {
		commit(marks.filter((mark) => !visibility[mark.layer]));
		select();
	}
	function style(change: Ink) {
		if (selected) replace({ ...selected, ...change }, selected);
		else if (shared) setBoardInk({ ...ink, ...change });
		else setLocalInk({ ...ink, ...change });
	}
	function toggle(layer?: Mark["layer"]) {
		if (selected && (!layer || selected.layer === layer)) select();
		save(marks, layer ? { ...visibility, [layer]: !visibility[layer] }
			: { agent: !visible.length, user: !visible.length });
	}
	const editLabel = !shared && selected && !("points" in selected) ? () => edit({ tool: "select", selection, draft: selected }) : undefined;
	function keyDown(event: KeyboardEvent) {
		if (!editor || editor.draft || event.altKey || event.nativeEvent.isComposing) return;
		if (event.target instanceof HTMLSelectElement && !event.ctrlKey && !event.metaKey) {
			event.stopPropagation();
			return;
		}
		const key = event.key.toLowerCase();
		const tool = available.find(([, , shortcut]) => shortcut === key);
		if (event.metaKey || event.ctrlKey) {
			if (shared) return;
			if (key === "z") event.shiftKey ? redo() : undo();
			else if (key === "y") redo();
			else return;
		} else if (tool) choose(tool[0]);
		else if ((key === "delete" || key === "backspace") && selection) remove();
		else if (key === "escape" && selection) select();
		else if (key === "enter" && editLabel && !(event.target instanceof HTMLButtonElement)) editLabel();
		else return;
		event.preventDefault();
		event.stopPropagation();
	}
	return {
		...review, available, editor, ink, selected, crop, past, future, keyDown, style, undo, redo, remove, clear,
		choose, finish, editLabel, label, toggle, select, add, replace,
	};
}

type Controls = ReturnType<typeof useEditor>;

export function Viewer({ items, settled }: { items: PictureItem[]; settled: boolean }) {
	const grid = useRef<HTMLDivElement>(null);
	const [handle] = useState(() => ImageViewer.createHandle<PictureItem>());
	const [index, setIndex] = useState(0);
	const [before, setBefore] = useState<number>();
	const picture = items[index];
	const controls = useEditor(picture);
	const { marks, visible, visibility, toggle, finish, crop, shared } = controls;
	const editor = shared && !shared.editable ? undefined : controls.editor;
	const pixels = crop && cropPixels(picture, crop);
	const description = visible.map((mark) => "label" in mark && mark.label ? `${mark.type}: ${mark.label}` : mark.type).join(". ");
	const drawing = editor || visible.length || shared?.connected
		? <Layer key={picture.key} picture={picture} cursors={shared?.connected} marks={visible} pending={editor?.draft}
			editor={editor && !editor.draft ? {
				...editor, ink: controls.ink, select: controls.select, add: controls.add, replace: controls.replace,
			} : undefined}
		/> : undefined;

	const warnings = <>
		{shared?.error && <span className={styles.warning} role="alert">{shared.error}</span>}
		{controls.unsaved && <span className={styles.warning} role="alert">Edits couldn’t be saved on this device.</span>}
	</>;

	function compare(original: number | undefined, revised: number) {
		if (revised !== index || original === undefined || before === undefined) finish();
		setBefore(original);
		setIndex(revised);
	}
	return (
		<>
			<ImageGrid.Root ref={grid} data-inline-images="" style={{ marginBlock: "0.75em" }}>
				{items.map((item, at) => (
					<ImageGrid.Item
						key={item.key}
						render={settled ? <ImageViewer.Trigger handle={handle} pictures={items} index={at} /> : <div />}
					>
						<ImageGrid.Image src={item.src} alt={item.alt} width={item.width} height={item.height} />
						<Thumbnail picture={item} />
					</ImageGrid.Item>
				))}
			</ImageGrid.Root>
			<ImageViewer.Root handle={handle} index={index} onIndexChange={(at, details) => {
				if (before !== undefined && details.reason === "keyboard") return details.cancel();
				compare(undefined, at);
			}} onOpenChange={() => { finish(); setBefore(undefined); }}>
				<ImageViewer.Popup data-inline-viewer="" zoom={{}} onKeyDownCapture={controls.keyDown}>
					{before !== undefined ? (
						<Comparison items={items} before={before} after={index} change={compare}
							editing={!!editor} drafting={!!editor?.draft} description={description}
							reference={<Neighbor picture={items[before]} />} warnings={warnings}>
							{drawing ?? <img className={styles.image} src={picture.src} draggable={false} alt={picture.alt} />}
						</Comparison>
					) : (
						<ImageViewer.Picture<PictureItem>
							className={editor ? styles.editing : undefined}
							role="group" aria-label={picture.alt} aria-description={description}
							renderItem={item => item === picture ? drawing : <Neighbor picture={item} />}
						/>
					)}
					<ImageViewer.Count>{(at, count) => <>{at + 1} / {count}
						<button className={styles.compareToggle} aria-label="Compare images" aria-pressed={before !== undefined} disabled={!!editor?.draft}
							onClick={() => before !== undefined ? compare(undefined, index) : compare(Math.max(0, index - 1), index || 1)}>
							{symbol(<path d="M3 4h18v16H3zM12 4v16"/>)}{before !== undefined ? "Exit compare" : "Compare"}
						</button>
					</>}</ImageViewer.Count>
					{before === undefined && !editor && picture.alt !== picture.filename && <span aria-hidden="true" className={styles.caption}>{picture.alt}</span>}
					<ImageViewer.Actions>
						{marks.length > 0 && !editor?.draft && (
							<IconButton aria-label={visible.length ? "Hide annotations" : "Show annotations"} onClick={() => toggle()}>
								{visible.length ? <VisibilityIcon /> : <VisibilityOffIcon />}
							</IconButton>
						)}
						<IconButton disabled={shared && !shared.editable} aria-label={editor ? "Finish annotating" : "Annotate"} title={editor ? "Done" : "Annotate"}
							onClick={() => editor ? finish() : controls.choose("pen")}>
							{editor ? <CheckIcon /> : <DrawIcon />}
						</IconButton>
						<ImageViewer.Download aria-label={before === undefined ? "Download original" : "Download unmarked after image"} />
					</ImageViewer.Actions>
					{(shared || marks.length > 0) && !editor?.draft && <div className={styles.layers} role="group" aria-label="Annotation layers">
						{shared && <strong title={`Canvas board: ${picture.board}`}>{shared.status}</strong>}
						{(["agent", "user"] as const).map((layer) => (
							<button key={layer} aria-label={`${layer === "agent" ? "Agent" : shared ? "People" : "My"} annotations`}
								aria-pressed={visibility[layer]} onClick={() => toggle(layer)}>
								{visibility[layer] ? <VisibilityIcon /> : <VisibilityOffIcon />}{layer === "agent" ? "Agent" : shared ? "People" : "Mine"}
							</button>
						))}
					</div>}
					{before === undefined && warnings}
					{editor?.draft ? <LabelForm draft={editor.draft} finish={controls.label} /> : editor && (
						<div className={styles.bar} role="group" aria-label="Annotation tools">
							<Toolbar controls={controls} tool={editor.tool} />
							<div className={styles.exports}>
								{pixels && <button className={styles.clearCrop} onClick={() => controls.select()} aria-label="Clear selection">
									<CloseIcon />{pixels.width} × {pixels.height}
								</button>}
								<Export key={crop ? "area" : "full"} picture={picture} marks={visible} crop={crop} grid={grid} close={handle.close} />
							</div>
						</div>
					)}
					<ImageViewer.Close />
					{before === undefined && <><ImageViewer.Previous /><ImageViewer.Next /></>}
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</>
	);
}

function Neighbor({ picture }: { picture: PictureItem }) {
	const { visible } = useReview(picture);
	return visible.length ? <Layer picture={picture} marks={visible} />
		: <img className={styles.image} src={picture.src} draggable={false} alt={picture.alt} />;
}

function symbol(shape: React.ReactNode) {
	return <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round" aria-hidden="true">{shape}</svg>;
}

const tools = [
	["select", "Select", "v", symbol(<path d="M4 3l16 10-8 1-4 7z" />)],
	["area", "Select area", "s", symbol(<rect x="3" y="4" width="18" height="16" rx="1" strokeDasharray="4 3" />)],
	["pen", "Pen", "p", <DrawIcon />],
	["highlighter", "Highlighter", "h", symbol(<path d="M5 14l10-11 6 6-11 10zM7 16l-4 4h6M3 22h18" />)],
	["arrow", "Arrow", "a", <ArrowUpwardIcon style={{ transform: "rotate(45deg)" }} />],
	["rectangle", "Rectangle", "r", symbol(<rect x="3" y="5" width="18" height="14" rx="1" />)],
	["ellipse", "Ellipse", "e", symbol(<ellipse cx="12" cy="12" rx="10" ry="7" />)],
	["text", "Text", "t", <TitleIcon />],
	["pin", "Pin", "i", <KeepIcon />],
] as const;

function Toolbar({ controls, tool }: { controls: Controls; tool: Tool }) {
	const { selected, ink, style, remove, editLabel, visible, choose, undo, redo, past, future, clear } = controls;
	const color = (selected ?? ink).color ?? ((selected?.type ?? tool) === "highlighter" ? "yellow" : "red");
	const weight = (selected ?? ink).weight ?? 1;
	const widths: number[] = controls.shared ? Object.values(weights) : [0.5, 1, 1.5, 2, 3];
	if (!widths.includes(weight)) widths.push(weight);
	return (
		<>
			<div className={styles.tools}>
				{controls.available.map(([name, title, key, icon]) => (
					<button key={name} aria-label={title} aria-keyshortcuts={key} title={`${title} (${key.toUpperCase()})`}
						aria-pressed={tool === name} onClick={() => choose(name)}>
						{icon}
					</button>
				))}
			</div>
			<div className={styles.adjust}>
				<label className={styles.swatch} title={`Color: ${color}`} style={{ color: palette[color] }}>
					<select aria-label="Color" value={color} onChange={(e) => style({ color: e.target.value as keyof typeof palette })}>
						{(controls.shared ? boardColors : Object.keys(palette)).map((key) => <option key={key} value={key}>{key}</option>)}
					</select>
				</label>
				<label className={styles.weight} title="Stroke width / text size">
					<span style={{ height: `${3 * weight}px` }} />
					<select aria-label="Stroke width" value={weight} onChange={(e) => style({ weight: Number(e.target.value) })}>
						{widths.map((n) => <option key={n} value={n}>{Number(n.toFixed(2))}×</option>)}
					</select>
				</label>
				{editLabel && <button aria-label="Edit label" title="Edit label" onClick={editLabel}><EditIcon /></button>}
				{!controls.shared && <>
					<button aria-label="Undo" title="Undo" disabled={!past.length} onClick={undo}><UndoIcon /></button>
					<button aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}><RedoIcon /></button>
				</>}
				{selected ? <button aria-label="Delete annotation" title="Delete annotation" onClick={remove}><DeleteIcon /></button>
					: !controls.shared && <button aria-label="Clear annotations" title="Clear visible annotations" disabled={!visible.length} onClick={clear}>Clear</button>}
			</div>
		</>
	);
}

function LabelForm({ draft, finish }: { draft: Mark; finish: (label?: string) => void }) {
	const pin = draft.type === "pin";
	return (
		<form className={styles.bar} onSubmit={(event) => {
			event.preventDefault();
			const text = String(new FormData(event.currentTarget).get("note")).trim();
			if (text || draft.type !== "text") finish(text);
		}}>
			<input
				autoFocus name="note" aria-label={pin ? "Pin comment" : "Annotation text"} maxLength={120}
				defaultValue={"label" in draft ? draft.label : ""} required={draft.type === "text"}
				placeholder={pin ? "Add a comment…" : "Enter text…"}
				onKeyDown={(event) => {
					if (event.key !== "Escape") return;
					event.stopPropagation();
					finish();
				}}
			/>
			<button type="button" aria-label={pin ? "Cancel pin" : "Cancel label"} onClick={() => finish()}><CloseIcon /></button>
			<button type="submit" aria-label={pin ? "Save pin" : "Save label"} className={styles.primary}><CheckIcon /></button>
		</form>
	);
}
