import { ViewPlugin, type EditorView } from '@codemirror/view';
import { setPictureSize } from '../core/drawn-links';
import { pictureLinks } from '../core/picture-links';
import type { CardHost } from './card-host';
import { targetOf } from './dom';
import {
	drawnPictureMeta,
	NOTES_PICTURE_CLASS,
	NOTES_PICTURE_CODE_CLASS,
	NOTES_PICTURE_IMG_CLASS,
	NOTES_PICTURE_RESIZE_CLASS,
	NOTES_PICTURE_RESIZING_CLASS,
	NOTES_PICTURE_SELECTED_CLASS,
	NOTES_PICTURE_SIZED_CLASS,
	NOTES_PICTURE_ZOOM_CLASS,
} from './notes-widgets';
import { openPictureModal } from './picture-modal';

const MIN_PICTURE_WIDTH = 48;
const DRAG_THRESHOLD = 3;

const outsideDeselectors = new WeakMap<EditorView, () => void>();
const activeDrags = new WeakMap<EditorView, () => void>();
const deselectingPresses = new WeakSet<Event>();

/** Whether `press`, a `pointerdown`, took the selected outline off a picture by landing outside its editor. */
export function deselectsPicture(press: PointerEvent): boolean {
	return deselectingPresses.has(press);
}

/** CodeMirror extension that tears down picture document/window listeners when the editor is destroyed. */
export function pictureControlsLifecycle(): ViewPlugin<{ destroy(): void }> {
	return ViewPlugin.define((editor) => ({
		destroy: () => cleanupPictureControls(editor),
	}));
}

/** Cancels any active picture resize drag and removes any outside-deselect listener for `editor`. */
export function cleanupPictureControls(editor: EditorView): void {
	activeDrags.get(editor)?.();
	activeDrags.delete(editor);
	clearSelectedPictures(editor);
}

/** Removes the selected outline from every drawn picture in `editor`, optionally keeping `except`. */
export function clearSelectedPictures(editor: EditorView, except?: HTMLElement): void {
	for (const el of editor.contentDOM.querySelectorAll<HTMLElement>(`.${NOTES_PICTURE_CLASS}.${NOTES_PICTURE_SELECTED_CLASS}`)) {
		if (el !== except) el.removeClass(NOTES_PICTURE_SELECTED_CLASS);
	}
	if (!except) stopOutsideDeselect(editor);
}

/** Handles `mousedown` on a drawn picture so clicks don't jump into raw Markdown and right-clicks keep it drawn. */
export function handlePictureMouseDown(evt: MouseEvent, editor: EditorView): boolean {
	const target = targetOf(evt);
	const picture = target?.closest<HTMLElement>(`.${NOTES_PICTURE_CLASS}`);
	if (!picture) {
		if (evt.button === 0) clearSelectedPictures(editor);
		return false;
	}
	evt.preventDefault();
	return true;
}

/**
 * Handles `click` on a drawn picture and its overlay controls: zoom opens the lightbox, code reveals
 * the Markdown source, a first click selects the picture, and a second click opens the lightbox.
 */
export function handlePictureClick(view: CardHost, evt: MouseEvent, editor: EditorView): boolean {
	if (view.swallowNextClick) {
		view.swallowNextClick = false;
		evt.preventDefault();
		return true;
	}
	const target = targetOf(evt);
	const picture = target?.closest<HTMLElement>(`.${NOTES_PICTURE_CLASS}`);
	if (!picture) return false;
	evt.preventDefault();
	if (target?.closest(`.${NOTES_PICTURE_RESIZE_CLASS}`)) return true;
	const meta = drawnPictureMeta(picture);
	if (!meta) return true;
	if (target?.closest(`.${NOTES_PICTURE_ZOOM_CLASS}`)) {
		openPictureModal(view, meta.src, meta.title);
		return true;
	}
	if (target?.closest(`.${NOTES_PICTURE_CODE_CLASS}`)) {
		editPictureSource(editor, picture);
		return true;
	}
	if (picture.hasClass(NOTES_PICTURE_SELECTED_CLASS)) {
		openPictureModal(view, meta.src, meta.title);
	} else {
		selectPicture(editor, picture);
	}
	return true;
}

/** Handles `pointerdown` on a drawn picture's corner resize handle, writing `|width` on release. */
export function handlePicturePointerDown(view: CardHost, evt: PointerEvent, editor: EditorView): boolean {
	if ((evt.isPrimary !== undefined && !evt.isPrimary) || evt.button !== 0 || editor.state.readOnly) return false;
	const target = targetOf(evt);
	if (!target?.closest(`.${NOTES_PICTURE_RESIZE_CLASS}`)) return false;
	const picture = target.closest<HTMLElement>(`.${NOTES_PICTURE_CLASS}`);
	const img = picture?.querySelector<HTMLImageElement>(`.${NOTES_PICTURE_IMG_CLASS}`);
	if (!picture || !img || !picture.isConnected || !editor.contentDOM.contains(picture)) return false;

	activeDrags.get(editor)?.();

	const startWidth = img.getBoundingClientRect().width;
	if (startWidth <= 0) return false;
	evt.preventDefault();

	const pointerId = evt.pointerId;
	const startX = evt.clientX;
	const maxWidth = Math.max(MIN_PICTURE_WIDTH, editor.contentDOM.clientWidth - 4);
	const origWidth = img.getAttr('width');
	const origHeight = img.getAttr('height');
	const hadSize = picture.hasClass(NOTES_PICTURE_SIZED_CLASS);

	selectPicture(editor, picture);

	let currentWidth = Math.round(startWidth);
	let moved = false;
	const win = picture.win;
	const dir = win.getComputedStyle(picture).direction === 'rtl' ? -1 : 1;

	const restore = (): void => {
		if (origWidth === null) img.removeAttribute('width');
		else img.setAttr('width', origWidth);
		if (origHeight === null) img.removeAttribute('height');
		else img.setAttr('height', origHeight);
		picture.toggleClass(NOTES_PICTURE_SIZED_CLASS, hadSize);
	};

	const stop = (): void => {
		win.removeEventListener('pointermove', onMove);
		win.removeEventListener('pointerup', onUp);
		win.removeEventListener('pointercancel', onCancel);
		win.removeEventListener('blur', onBlur);
		activeDrags.delete(editor);
		picture.removeClass(NOTES_PICTURE_RESIZING_CLASS);
	};

	const cancel = (): void => {
		stop();
		restore();
	};

	const onCancel = (cancelEvt?: PointerEvent): void => {
		if (cancelEvt && cancelEvt.pointerId !== pointerId) return;
		cancel();
	};

	const onBlur = (): void => cancel();

	const onMove = (moveEvt: PointerEvent): void => {
		if (moveEvt.pointerId !== pointerId) return;
		if (!picture.isConnected || !editor.contentDOM.contains(picture)) {
			cancel();
			return;
		}
		if (!moved) {
			if (Math.abs(moveEvt.clientX - startX) < DRAG_THRESHOLD) return;
			moved = true;
			picture.addClass(NOTES_PICTURE_RESIZING_CLASS);
			picture.addClass(NOTES_PICTURE_SIZED_CLASS);
		}
		currentWidth = Math.round(Math.max(MIN_PICTURE_WIDTH, Math.min(maxWidth, startWidth + dir * (moveEvt.clientX - startX))));
		img.setAttr('width', String(currentWidth));
		img.removeAttribute('height');
	};

	const onUp = (upEvt: PointerEvent): void => {
		if (upEvt.pointerId !== pointerId) return;
		stop();
		view.swallowNextClick = true;
		win.setTimeout(() => {
			view.swallowNextClick = false;
		}, 0);
		if (moved && currentWidth !== Math.round(startWidth)) {
			const span = pictureDocSpan(editor, picture);
			if (span) {
				const updated = setPictureSize(span.raw, currentWidth);
				if (updated !== span.raw) {
					const prevDoc = editor.state.doc;
					editor.dispatch({ changes: { from: span.from, to: span.to, insert: updated }, userEvent: 'input' });
					if (editor.state.doc !== prevDoc) return;
				}
			}
		}
		restore();
	};

	activeDrags.set(editor, cancel);
	win.addEventListener('pointermove', onMove);
	win.addEventListener('pointerup', onUp);
	win.addEventListener('pointercancel', onCancel);
	win.addEventListener('blur', onBlur);
	return true;
}

function selectPicture(editor: EditorView, picture: HTMLElement): void {
	clearSelectedPictures(editor, picture);
	picture.addClass(NOTES_PICTURE_SELECTED_CLASS);
	if (outsideDeselectors.has(editor)) return;
	const doc = editor.dom.doc;
	const onOutside = (evt: PointerEvent): void => {
		if (!editor.contentDOM.isConnected) {
			clearSelectedPictures(editor);
			return;
		}
		const target = targetOf(evt);
		if (!target || !editor.contentDOM.contains(target)) {
			deselectingPresses.add(evt);
			clearSelectedPictures(editor);
		}
	};
	doc.addEventListener('pointerdown', onOutside, true);
	outsideDeselectors.set(editor, () => doc.removeEventListener('pointerdown', onOutside, true));
}

function stopOutsideDeselect(editor: EditorView): void {
	const cleanup = outsideDeselectors.get(editor);
	if (!cleanup) return;
	cleanup();
	outsideDeselectors.delete(editor);
}

function editPictureSource(editor: EditorView, picture: HTMLElement): void {
	const span = pictureDocSpan(editor, picture);
	if (!span) return;
	clearSelectedPictures(editor);
	editor.dispatch({ selection: { anchor: span.to }, scrollIntoView: true });
	editor.focus();
}

function pictureDocSpan(editor: EditorView, picture: HTMLElement): { from: number; to: number; raw: string } | null {
	if (!picture.isConnected || !editor.contentDOM.contains(picture)) return null;
	const meta = drawnPictureMeta(picture);
	if (!meta) return null;
	const line = editor.state.doc.lineAt(editor.posAtDOM(picture));
	const link = pictureLinks([line.text]).find((found) => found.from === meta.column);
	if (!link) return null;
	return { from: line.from + link.from, to: line.from + link.to, raw: line.text.slice(link.from, link.to) };
}
