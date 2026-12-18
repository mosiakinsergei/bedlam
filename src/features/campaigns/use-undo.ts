import { useCallback, useEffect, useRef, useState } from "react";

/** Changes closer together than this are one step (a drag, a slider pull). */
const STEP_GAP_MS = 600;
const MAX_STEPS = 100;

/**
 * A history of steps kept in memory: push the value as it was before a
 * change, pop it to go back. Changes in quick succession count as one step.
 */
export function createHistory<T>(now: () => number = Date.now) {
	let past: T[] = [];
	let future: T[] = [];
	let last = Number.NEGATIVE_INFINITY;
	return {
		/** Records that `before` is about to change. */
		record(before: T) {
			const t = now();
			if (t - last > STEP_GAP_MS) {
				past.push(before);
				if (past.length > MAX_STEPS) past = past.slice(-MAX_STEPS);
			}
			last = t;
			future = [];
		},
		/** The value to go back to, given the current one; null when none. */
		undo(current: T): T | null {
			const to = past.pop();
			if (to === undefined) return null;
			future.push(current);
			last = Number.NEGATIVE_INFINITY;
			return to;
		},
		redo(current: T): T | null {
			const to = future.pop();
			if (to === undefined) return null;
			past.push(current);
			last = Number.NEGATIVE_INFINITY;
			return to;
		},
		get canUndo() {
			return past.length > 0;
		},
		get canRedo() {
			return future.length > 0;
		},
	};
}

type Update<T> = T | ((previous: T) => T);

/**
 * Undo and redo over an editor's value (owner, 2026-11-27: the working area
 * had none, so a wrong drag meant placing things again). `set` is the
 * value's own setter; the returned setter records each change. ⌘Z / Ctrl+Z
 * undoes and ⇧⌘Z / Ctrl+Y redoes, except while typing in a field, which
 * keeps its own undo.
 */
export function useUndo<T>(value: T, set: (next: T) => void) {
	const [history] = useState(() => createHistory<T>());
	const [, rerender] = useState(0);
	const latest = useRef(value);
	latest.current = value;
	const setRef = useRef(set);
	setRef.current = set;

	const change = useCallback(
		(update: Update<T>) => {
			const before = latest.current;
			const next =
				typeof update === "function"
					? (update as (previous: T) => T)(before)
					: update;
			if (next === before) return;
			history.record(before);
			// Several changes before the next paint build on each other.
			latest.current = next;
			setRef.current(next);
			rerender((n) => n + 1);
		},
		[history],
	);
	const step = useCallback(
		(back: boolean) => {
			const to = back
				? history.undo(latest.current)
				: history.redo(latest.current);
			if (to === null) return;
			latest.current = to;
			setRef.current(to);
			rerender((n) => n + 1);
		},
		[history],
	);
	const undo = useCallback(() => step(true), [step]);
	const redo = useCallback(() => step(false), [step]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
			const key = e.key.toLowerCase();
			if (key !== "z" && key !== "y") return;
			const target = e.target as HTMLElement | null;
			if (
				target?.closest(
					"input, textarea, select, [contenteditable='true'], [role='textbox']",
				)
			)
				return;
			e.preventDefault();
			if (key === "y" || e.shiftKey) redo();
			else undo();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [undo, redo]);

	return {
		change,
		undo,
		redo,
		canUndo: history.canUndo,
		canRedo: history.canRedo,
	};
}
