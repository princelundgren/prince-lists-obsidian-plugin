// @vitest-environment jsdom
import './obsidian-dom';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CardHost } from '../../src/view/card-host';

const { openPictureModal } = vi.hoisted(() => ({
	openPictureModal: vi.fn(),
}));

vi.mock('obsidian', () => ({
	setIcon: (el: HTMLElement, name: string) => el.setAttr('data-icon', name),
	Modal: class {},
	FuzzySuggestModal: class {},
}));

vi.mock('../../src/view/picture-modal', () => ({
	openPictureModal,
}));

const {
	NOTES_PICTURE_CODE_CLASS,
	NOTES_PICTURE_IMG_CLASS,
	NOTES_PICTURE_RESIZE_CLASS,
	NOTES_PICTURE_RESIZING_CLASS,
	NOTES_PICTURE_SELECTED_CLASS,
	NOTES_PICTURE_SIZED_CLASS,
	NOTES_PICTURE_ZOOM_CLASS,
	PictureWidget,
} = await import('../../src/view/notes-widgets');
const { deselectsPicture, handlePictureClick, handlePictureMouseDown, handlePicturePointerDown, pictureControlsLifecycle } = await import(
	'../../src/view/notes-picture-controls'
);

function makeEditor(doc: string) {
	const parent = document.body.createDiv();
	const editor = new EditorView({ state: EditorState.create({ doc, extensions: [pictureControlsLifecycle()] }), parent });
	const widget = new PictureWidget('app://vault/photo.png', { alt: 'photo.png', size: null }, 0, 'photo.png');
	const el = widget.toDOM();
	editor.contentDOM.append(el);
	vi.spyOn(editor, 'posAtDOM').mockReturnValue(0);
	const view = { app: {}, openModals: 0 } as unknown as CardHost;
	return { editor, el, view };
}

describe('notes-picture-controls', () => {
	afterEach(() => {
		openPictureModal.mockReset();
		document.body.empty();
	});

	test('first click selects the picture and second click opens the lightbox modal', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const img = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_IMG_CLASS}`)!;

		const first = new MouseEvent('click', { bubbles: true, cancelable: true });
		Object.defineProperty(first, 'target', { value: img });
		expect(handlePictureClick(view, first, editor)).toBe(true);
		expect(el.hasClass(NOTES_PICTURE_SELECTED_CLASS)).toBe(true);
		expect(openPictureModal).not.toHaveBeenCalled();

		const second = new MouseEvent('click', { bubbles: true, cancelable: true });
		Object.defineProperty(second, 'target', { value: img });
		expect(handlePictureClick(view, second, editor)).toBe(true);
		expect(openPictureModal).toHaveBeenCalledWith(view, 'app://vault/photo.png', 'photo.png');

		editor.destroy();
	});

	test('zoom button opens the lightbox modal immediately', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const zoom = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_ZOOM_CLASS}`)!;

		const click = new MouseEvent('click', { bubbles: true, cancelable: true });
		Object.defineProperty(click, 'target', { value: zoom });
		expect(handlePictureClick(view, click, editor)).toBe(true);
		expect(openPictureModal).toHaveBeenCalledWith(view, 'app://vault/photo.png', 'photo.png');

		editor.destroy();
	});

	test('code button moves the selection to the picture Markdown and focuses the editor', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const code = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_CODE_CLASS}`)!;
		const focusSpy = vi.spyOn(editor, 'focus');

		const click = new MouseEvent('click', { bubbles: true, cancelable: true });
		Object.defineProperty(click, 'target', { value: code });
		expect(handlePictureClick(view, click, editor)).toBe(true);
		expect(editor.state.selection.main.head).toBe('![[photo.png]]'.length);
		expect(focusSpy).toHaveBeenCalledTimes(1);

		editor.destroy();
	});

	test('clicking outside a selected picture clears its selection', () => {
		const { editor, el } = makeEditor('![[photo.png]]');
		el.addClass(NOTES_PICTURE_SELECTED_CLASS);

		const outside = new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true });
		Object.defineProperty(outside, 'target', { value: editor.contentDOM });
		expect(handlePictureMouseDown(outside, editor)).toBe(false);
		expect(el.hasClass(NOTES_PICTURE_SELECTED_CLASS)).toBe(false);

		editor.destroy();
	});

	test('dragging the bottom-right handle writes the resized pixel width into the Markdown link', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const img = el.querySelector<HTMLImageElement>(`.${NOTES_PICTURE_IMG_CLASS}`)!;
		const handle = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_RESIZE_CLASS}`)!;
		Object.defineProperty(editor.contentDOM, 'clientWidth', { value: 600, configurable: true });
		vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
			width: 300,
			height: 200,
			top: 0,
			left: 0,
			right: 300,
			bottom: 200,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		const down = new MouseEvent('pointerdown', { button: 0, clientX: 300, bubbles: true, cancelable: true }) as PointerEvent;
		Object.defineProperty(down, 'target', { value: handle });
		expect(handlePicturePointerDown(view, down, editor)).toBe(true);

		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 220 }));
		expect(img.getAttr('width')).toBe('220');

		window.dispatchEvent(new MouseEvent('pointerup', { clientX: 220 }));
		expect(editor.state.doc.toString()).toBe('![[photo.png|220]]');
		expect(view.swallowNextClick).toBe(true);

		editor.destroy();
	});

	test('clicking or tapping outside the editor clears a selected picture, and destroy cleans up listeners', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const img = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_IMG_CLASS}`)!;
		const click = new MouseEvent('click', { bubbles: true, cancelable: true });
		Object.defineProperty(click, 'target', { value: img });
		handlePictureClick(view, click, editor);
		expect(el.hasClass(NOTES_PICTURE_SELECTED_CLASS)).toBe(true);

		const outside = document.body.createDiv();
		const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true }) as PointerEvent;
		expect(deselectsPicture(press)).toBe(false);
		outside.dispatchEvent(press);
		expect(el.hasClass(NOTES_PICTURE_SELECTED_CLASS)).toBe(false);
		expect(deselectsPicture(press)).toBe(true);

		handlePictureClick(view, click, editor);
		const parent = editor.dom.parentElement!;
		editor.dom.remove();
		const pressAfterRemoval = new MouseEvent('pointerdown', { bubbles: true }) as PointerEvent;
		outside.dispatchEvent(pressAfterRemoval);
		expect(deselectsPicture(pressAfterRemoval)).toBe(false);
		parent.append(editor.dom);

		const removeSpy = vi.spyOn(document, 'removeEventListener');
		handlePictureClick(view, click, editor);
		expect(el.hasClass(NOTES_PICTURE_SELECTED_CLASS)).toBe(true);
		editor.destroy();
		expect(removeSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
		removeSpy.mockRestore();
	});

	test('resize ignores unloaded zero-width images and defers resizing classes until drag threshold', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const img = el.querySelector<HTMLImageElement>(`.${NOTES_PICTURE_IMG_CLASS}`)!;
		const handle = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_RESIZE_CLASS}`)!;
		Object.defineProperty(editor.contentDOM, 'clientWidth', { value: 600, configurable: true });
		const rectSpy = vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
			width: 0,
			height: 0,
			top: 0,
			left: 0,
			right: 0,
			bottom: 0,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		const down = new MouseEvent('pointerdown', { button: 0, clientX: 300, bubbles: true, cancelable: true }) as PointerEvent;
		Object.defineProperty(down, 'target', { value: handle });
		expect(handlePicturePointerDown(view, down, editor)).toBe(false);

		rectSpy.mockReturnValue({
			width: 300,
			height: 200,
			top: 0,
			left: 0,
			right: 300,
			bottom: 200,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});
		expect(handlePicturePointerDown(view, down, editor)).toBe(true);
		expect(el.hasClass(NOTES_PICTURE_RESIZING_CLASS)).toBe(false);
		expect(el.hasClass(NOTES_PICTURE_SIZED_CLASS)).toBe(false);

		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 299 }));
		expect(el.hasClass(NOTES_PICTURE_RESIZING_CLASS)).toBe(false);
		expect(el.hasClass(NOTES_PICTURE_SIZED_CLASS)).toBe(false);

		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 280 }));
		expect(el.hasClass(NOTES_PICTURE_RESIZING_CLASS)).toBe(true);
		expect(el.hasClass(NOTES_PICTURE_SIZED_CLASS)).toBe(true);

		editor.destroy();
		expect(el.hasClass(NOTES_PICTURE_RESIZING_CLASS)).toBe(false);
	});

	test('pointercancel, read-only editor, and detached DOM during resize do not corrupt the document or throw', () => {
		const { editor, el, view } = makeEditor('![[photo.png]]');
		const img = el.querySelector<HTMLImageElement>(`.${NOTES_PICTURE_IMG_CLASS}`)!;
		const handle = el.querySelector<HTMLElement>(`.${NOTES_PICTURE_RESIZE_CLASS}`)!;
		Object.defineProperty(editor.contentDOM, 'clientWidth', { value: 600, configurable: true });
		vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
			width: 300,
			height: 200,
			top: 0,
			left: 0,
			right: 300,
			bottom: 200,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		const down = new MouseEvent('pointerdown', { button: 0, clientX: 300, bubbles: true, cancelable: true }) as PointerEvent;
		Object.defineProperty(down, 'target', { value: handle });
		expect(handlePicturePointerDown(view, down, editor)).toBe(true);
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 200 }));
		expect(img.getAttr('width')).toBe('200');
		window.dispatchEvent(new MouseEvent('pointercancel'));
		expect(img.getAttr('width')).toBeNull();
		expect(editor.state.doc.toString()).toBe('![[photo.png]]');

		// Detach mid-drag and release without throwing.
		expect(handlePicturePointerDown(view, down, editor)).toBe(true);
		el.remove();
		expect(() => window.dispatchEvent(new MouseEvent('pointerup', { clientX: 180 }))).not.toThrow();

		editor.destroy();

		// Read-only editor ignores resize drag.
		const roParent = document.body.createDiv();
		const roEditor = new EditorView({ state: EditorState.create({ doc: '![[photo.png]]', extensions: [EditorState.readOnly.of(true)] }), parent: roParent });
		const roEl = new PictureWidget('app://vault/photo.png', { alt: 'photo.png', size: null }, 0, 'photo.png').toDOM();
		roEditor.contentDOM.append(roEl);
		const roHandle = roEl.querySelector<HTMLElement>(`.${NOTES_PICTURE_RESIZE_CLASS}`)!;
		const roDown = new MouseEvent('pointerdown', { button: 0, clientX: 300, bubbles: true, cancelable: true }) as PointerEvent;
		Object.defineProperty(roDown, 'target', { value: roHandle });
		expect(handlePicturePointerDown(view, roDown, roEditor)).toBe(false);
		roEditor.destroy();
	});
});
