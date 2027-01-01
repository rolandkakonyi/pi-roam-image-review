import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { PictureItem, Point } from "./annotations.ts";
import styles from "./viewer.module.css";

// The same point in each image stays centered, even when their fitted sizes differ.
const fit = { scale: 1, x: 0.5, y: 0.5 };
type View = typeof fit;

function centered(scale: number, x: number, y: number): View {
	const edge = 0.5 / scale;
	const clamp = (point: number) => Math.max(edge, Math.min(1 - edge, point));
	return { scale, x: clamp(x), y: clamp(y) };
}

function zoom(view: View, factor: number, limit: number, anchor: Point = view) {
	const scale = Math.max(1, Math.min(limit, view.scale * factor));
	const fraction = 1 - view.scale / scale;
	return centered(scale, view.x + (anchor.x - view.x) * fraction, view.y + (anchor.y - view.y) * fraction);
}

function Divider({ value, setValue }: { value: number; setValue: (next: number) => void }) {
	const move = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.parentElement!.getBoundingClientRect();
		setValue(Math.max(0, Math.min(100, 100 * (event.clientX - box.left) / box.width)));
	};
	return <div className={styles.divider} style={{ left: `${value}%` }} role="slider" tabIndex={0}
		aria-label="Reveal before image" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}
		onPointerDown={event => {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			move(event);
		}}
		onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event); }}
		onKeyDown={event => {
			if (event.key === "Home") setValue(0);
			else if (event.key === "End") setValue(100);
			else if (event.key === "ArrowLeft" || event.key === "ArrowDown") setValue(Math.max(0, value - 2));
			else if (event.key === "ArrowRight" || event.key === "ArrowUp") setValue(Math.min(100, value + 2));
			else return;
			event.preventDefault();
			event.stopPropagation();
		}}>
		<span aria-hidden="true">‹ ›</span>
	</div>;
}

type ComparisonProps = {
	warnings: ReactNode;
	items: PictureItem[];
	before: number;
	after: number;
	change: (before: number, after: number) => void;
	editing: boolean;
	description: string;
	drafting: boolean;
	reference: ReactNode;
	children: ReactNode;
};

export function Comparison({ items, before, after, change, editing, reference, description, drafting, warnings, children }: ComparisonProps) {
	const [reveal, setReveal] = useState(false);
	const [split, setSplit] = useState(50);
	const [view, setView] = useState(fit);
	const stage = useRef<HTMLDivElement>(null);
	const [limit, setLimit] = useState(8);
	const pointers = useRef(new Map<number, Point>());
	const scale = view.scale;
	const original = items[before], revision = items[after];

	useEffect(() => {
		stage.current?.focus({ preventScroll: true });
	}, []);

	// Both panes have the same viewport. Allow 4× native detail even for tall screenshots.
	useEffect(() => {
		const observer = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			if (!width || !height) return;
			const max = Math.max(8, 4 * Math.max(original.width, revision.width) / width,
				4 * Math.max(original.height, revision.height) / height);
			setLimit(max);
			setView(current => current.scale <= max ? current : centered(max, current.x, current.y));
		});
		observer.observe(stage.current!.firstElementChild!);
		return () => observer.disconnect();
	}, [original, revision]);

	useEffect(() => {
		const element = stage.current!;
		function wheel(event: WheelEvent) {
			event.preventDefault();
			const pane = event.target instanceof Element && event.target.closest("[data-compare-pane]");
			if (!pane) return;
			const rect = pane.firstElementChild!.getBoundingClientRect();
			const x = (event.clientX - rect.left) / rect.width;
			const y = (event.clientY - rect.top) / rect.height;
			setView(current => zoom(current, Math.exp(-event.deltaY * 0.002), limit, { x, y }));
		}
		element.addEventListener("wheel", wheel, { passive: false });
		return () => element.removeEventListener("wheel", wheel);
	}, [limit]);

	function pan(event: PointerEvent<HTMLDivElement>) {
		const active = pointers.current;
		const previous = active.get(event.pointerId);
		if (!previous) return;
		const next = { x: event.clientX, y: event.clientY };
		const rect = event.currentTarget.firstElementChild!.getBoundingClientRect();
		const other = [...active.values()].find(point => point !== previous);
		active.set(event.pointerId, next);
		const dx = (next.x - previous.x) / rect.width;
		const dy = (next.y - previous.y) / rect.height;
		if (!other) {
			setView(current => centered(current.scale, current.x - dx, current.y - dy));
			return;
		}
		// Zoom around the pinch midpoint and follow its movement.
		const distance = (point: Point) => Math.hypot(point.x - other.x, point.y - other.y);
		const factor = distance(next) / Math.max(1, distance(previous));
		const anchor = {
			x: ((previous.x + other.x) / 2 - rect.left) / rect.width,
			y: ((previous.y + other.y) / 2 - rect.top) / rect.height,
		};
		setView(current => {
			const scaled = zoom(current, factor, limit, anchor);
			const movement = current.scale / scaled.scale / 2;
			return centered(scaled.scale, scaled.x - dx * movement, scaled.y - dy * movement);
		});
	}

	function keyDown(event: KeyboardEvent) {
		if (event.target instanceof HTMLSelectElement || event.ctrlKey || event.metaKey || event.altKey) return;
		const step = 0.1 / scale;
		switch (event.key) {
			case "+": case "=": setView(zoom(view, 1.5, limit)); break;
			case "-": setView(zoom(view, 1 / 1.5, limit)); break;
			case "0": setView(fit); break;
			case "ArrowLeft": setView(centered(scale, view.x - step, view.y)); break;
			case "ArrowRight": setView(centered(scale, view.x + step, view.y)); break;
			case "ArrowUp": setView(centered(scale, view.x, view.y - step)); break;
			case "ArrowDown": setView(centered(scale, view.x, view.y + step)); break;
			default: return;
		}
		event.preventDefault();
		event.stopPropagation();
	}

	function source(label: string, index: number, select: (next: number) => void) {
		return <label className={styles.source}>{label}
			<select disabled={drafting} aria-label={`${label} image`} value={index} onChange={event => select(Number(event.target.value))}>
				{items.map((item, at) => <option key={item.key} value={at}>{at + 1}. {item.alt}</option>)}
			</select>
		</label>;
	}

	function pane(label: string, item: PictureItem, content: ReactNode) {
		const ratio = item.width / item.height;
		return <div className={styles.pane} data-compare-pane={label}
			style={{ clipPath: !reveal ? undefined : label === "Before" ? `inset(0 ${100 - split}% 0 0)` : `inset(0 0 0 ${split}%)` }}
			role="group" aria-label={`${label}: ${item.alt}`} aria-description={label === "After" ? description : undefined}
			onPointerDown={event => {
				if (event.button !== 0 || pointers.current.size >= 2) return;
				stage.current?.focus({ preventScroll: true });
				event.currentTarget.setPointerCapture(event.pointerId);
				pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
			}}
			onPointerMove={pan} onLostPointerCapture={event => pointers.current.delete(event.pointerId)}>
			<div className={styles.fitted} style={{
				width: `min(100cqw, ${ratio * 100}cqh)`, aspectRatio: ratio,
				transform: `scale(${scale}) translate(${(0.5 - view.x) * 100}%, ${(0.5 - view.y) * 100}%)`,
			}}>{content}</div>
		</div>;
	}

	return <div className={`${styles.compare} ${editing ? styles.editing : ""}`} onKeyDown={keyDown}>
		<div className={styles.options}>
			{source("Before", before, next => change(next, next === after ? before : after))}
			<div className={styles.modes}>
				<button aria-label="Side by side" aria-pressed={!reveal} onClick={() => setReveal(false)}>Side by side</button>
				<button aria-label="Reveal" aria-pressed={reveal} onClick={() => setReveal(true)}>Reveal</button>
				<button aria-label="Zoom out" disabled={scale === 1} onClick={() => setView(zoom(view, 1 / 1.5, limit))}>−</button>
				<button aria-label="Reset zoom" title="Reset zoom" onClick={() => setView(fit)}>{Math.round(scale * 100)}%</button>
				<button aria-label="Zoom in" disabled={scale === limit} onClick={() => setView(zoom(view, 1.5, limit))}>+</button>
			</div>
			{source("After", after, next => change(next === before ? after : before, next))}
		</div>
		{warnings}
		<div ref={stage} className={styles.stage} data-reveal={reveal} data-zoomed={scale > 1}
			tabIndex={0} role="group" aria-label="Image comparison">
			{pane("Before", original, reference)}
			{pane("After", revision, children)}
			{reveal && <Divider value={split} setValue={setSplit} />}
		</div>
	</div>;
}
