// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { parseList } from '../../src/core/parse';
import { splitLines } from '../../src/core/lines';
import { contentStartLine } from '../../src/obsidian/marker';
import type { PrinceListView } from '../../src/view/list-view';

const { addItem, deselectsPicture, platform } = vi.hoisted(() => ({ addItem: vi.fn(), deselectsPicture: vi.fn(() => false), platform: { isMobile: false, isDesktop: true } }));

vi.mock('obsidian', () => ({
	Platform: platform,
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	Modal: class {},
	getFrontMatterInfo: (text: string) => {
		const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
		return match ? { exists: true, frontmatter: match[1], from: 4, to: 4 + (match[1]?.length ?? 0), contentStart: match[0].length } : { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
	},
	parseYaml: (yaml: string) => ({ princelists: /^princelists: true$/m.test(yaml) }),
}));
vi.mock('../../src/view/add-button', async (importOriginal) => ({ ...(await importOriginal<object>()), addItem }));
vi.mock('../../src/view/notes-picture-controls', async (importOriginal) => ({ ...(await importOriginal<object>()), deselectsPicture }));

const { registerBackgroundAdd } = await import('../../src/view/background-add');

const LIST = '---\nprincelists: true\n---\n- [ ] Milk\n\n## Later\n\n- [ ] Bread\n- [ ] Jam\n';
const END_TOP = 200;

beforeEach(() => {
	addItem.mockClear();
	deselectsPicture.mockReset().mockReturnValue(false);
	platform.isMobile = false;
	document.body.replaceChildren();
});

function setUp(text = LIST, startsActive = true) {
	const containerEl = document.body.createDiv();
	const contentEl = containerEl.createDiv();
	const listScrollEl = contentEl.createDiv();
	const listSizerEl = listScrollEl.createDiv();
	const title = listSizerEl.createEl('textarea');
	const row = listSizerEl.createDiv({ cls: 'princelists-item' });
	const end = listSizerEl.createDiv({ cls: 'princelists-end' });
	end.getBoundingClientRect = () => ({ top: END_TOP }) as DOMRect;
	const leaf = {};
	let onLeafChange: (leaf: unknown) => void = () => {};
	const workspace = {
		getMostRecentLeaf: () => (startsActive ? leaf : {}),
		on: (_name: string, callback: (leaf: unknown) => void) => (onLeafChange = callback),
	};
	const view = {
		app: { workspace },
		leaf,
		registerEvent: () => {},
		containerEl,
		contentEl,
		listScrollEl,
		listSizerEl,
		selectionRowsEl: listScrollEl,
		selectionFocusEl: listScrollEl,
		text,
		card: null as unknown,
		textEditor: null as unknown,
		headingField: null as unknown,
		shownMenu: null as unknown,
		paneMenu: null as unknown,
		addsPending: 0,
		selecting: false,
		parse: () => ({ model: parseList(splitLines(text), contentStartLine(text)) }),
		registerDomEvent: (el: HTMLElement, type: string, listener: EventListener, options?: AddEventListenerOptions) => el.addEventListener(type, listener, options),
	};
	registerBackgroundAdd(view as unknown as PrinceListView);
	return { view, contentEl, title, row, end, listScrollEl, listSizerEl, activate: (to: unknown) => onLeafChange(to) };
}

function send(el: HTMLElement, type: string, y: number, init: MouseEventInit = {}, isPrimary = true): void {
	const evt = new MouseEvent(type, { bubbles: true, button: 0, clientX: 50, clientY: y, ...init });
	Object.defineProperty(evt, 'isPrimary', { value: isPrimary });
	el.dispatchEvent(evt);
}

function click(el: HTMLElement, y = END_TOP + 50, init: MouseEventInit = {}): void {
	send(el, 'pointerdown', y, init);
	send(el, 'click', y, init);
}

test('a click below the last row adds an item at the end of the last section', () => {
	const { view, listScrollEl } = setUp();
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledExactlyOnceWith(view, { after: 8 });
});

test('in a last section without items, the item goes first under its heading', () => {
	const { view, end } = setUp('---\nprincelists: true\n---\n- [ ] Milk\n\n## Later\n');
	click(end);
	expect(addItem).toHaveBeenCalledExactlyOnceWith(view, { firstUnder: 5 });
});

test('a click beside or between the rows adds nothing', () => {
	const { listScrollEl } = setUp();
	click(listScrollEl, END_TOP - 1);
	expect(addItem).not.toHaveBeenCalled();
});

test('a click on a row adds nothing', () => {
	const { row } = setUp();
	click(row);
	expect(addItem).not.toHaveBeenCalled();
});

test.each(['card', 'textEditor', 'headingField', 'shownMenu', 'paneMenu'] as const)('a press while %s is open adds nothing, though the press closes it', (open) => {
	const { view, listScrollEl } = setUp();
	view[open] = {};
	send(listScrollEl, 'pointerdown', END_TOP + 50);
	view[open] = null;
	send(listScrollEl, 'click', END_TOP + 50);
	expect(addItem).not.toHaveBeenCalled();
});

test('a click that ends selecting adds nothing', () => {
	const { view, listScrollEl } = setUp();
	view.selecting = true;
	send(listScrollEl, 'pointerdown', END_TOP + 50);
	view.selecting = false;
	send(listScrollEl, 'click', END_TOP + 50);
	expect(addItem).not.toHaveBeenCalled();
});

test('a click that takes focus from a text field adds nothing', () => {
	const { title, listScrollEl } = setUp();
	title.focus();
	send(listScrollEl, 'pointerdown', END_TOP + 50);
	title.blur();
	send(listScrollEl, 'click', END_TOP + 50);
	expect(addItem).not.toHaveBeenCalled();
});

// Obsidian sends active-leaf-change between the press and the click that make a pane active.
test('a click that makes the pane active adds nothing, and the next one adds', () => {
	const { view, activate, listScrollEl } = setUp();
	activate({});
	send(listScrollEl, 'pointerdown', END_TOP + 50);
	activate(view.leaf);
	send(listScrollEl, 'click', END_TOP + 50);
	expect(addItem).not.toHaveBeenCalled();
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledOnce();
});

test('the first click in a list opened in an inactive pane adds nothing', () => {
	const { listScrollEl } = setUp(LIST, false);
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
});

test('a drag that ends on the empty space adds nothing', () => {
	const { listScrollEl } = setUp();
	send(listScrollEl, 'pointerdown', END_TOP + 50);
	send(listScrollEl, 'click', END_TOP + 90);
	expect(addItem).not.toHaveBeenCalled();
});

test.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 2 }])('a click with %o adds nothing', (init) => {
	const { listScrollEl } = setUp();
	click(listScrollEl, END_TOP + 50, init);
	expect(addItem).not.toHaveBeenCalled();
});

test('a note that is not a list takes no item', () => {
	const { listScrollEl } = setUp('- [ ] Milk\n');
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
});

test('a tap on mobile adds nothing', () => {
	platform.isMobile = true;
	const { listScrollEl } = setUp();
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
});

test('a second finger or pen adds nothing', () => {
	const { listScrollEl } = setUp();
	send(listScrollEl, 'pointerdown', END_TOP + 50, {}, false);
	send(listScrollEl, 'click', END_TOP + 50);
	expect(addItem).not.toHaveBeenCalled();
});

test.each([
	[END_TOP - 1, END_TOP + 1],
	[END_TOP + 1, END_TOP - 1],
])('a click pressed at %i and released at %i, across the end of the rows, adds nothing', (down, up) => {
	const { listScrollEl } = setUp();
	send(listScrollEl, 'pointerdown', down);
	send(listScrollEl, 'click', up);
	expect(addItem).not.toHaveBeenCalled();
});

test('a text field focused outside the view does not stop the click', () => {
	const { listScrollEl } = setUp();
	document.body.createEl('textarea').focus();
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledOnce();
});

test('the second click adds in a pane Obsidian sent no activation for', () => {
	const { listScrollEl } = setUp(LIST, false);
	click(listScrollEl);
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledOnce();
});

test.each([
	['a right-click', { button: 2 }, true],
	['a second finger or pen', {}, false],
])('%s that does not activate the pane leaves the next click to do so', (_name, init, isPrimary) => {
	const { listScrollEl } = setUp(LIST, false);
	send(listScrollEl, 'pointerdown', END_TOP + 50, init, isPrimary);
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
});

test('a press that a listener inside the view holds back still counts', () => {
	const { contentEl, listScrollEl } = setUp();
	contentEl.addEventListener('pointerdown', (evt) => evt.stopPropagation(), { capture: true });
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledOnce();
});

test('one press adds at most one item', () => {
	const { listScrollEl } = setUp();
	click(listScrollEl);
	send(listScrollEl, 'click', END_TOP + 50);
	expect(addItem).toHaveBeenCalledOnce();
});

test('a click while an added item is still being written adds no other', () => {
	const { view, listScrollEl } = setUp();
	view.addsPending = 1;
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
});

test('the click after the one that closed the pane menu adds, even when its hide went unheard', () => {
	const { view, listScrollEl } = setUp();
	view.paneMenu = {};
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledOnce();
});

test('in an empty list, a click on the hint adds the first item', () => {
	const { view, listSizerEl } = setUp('---\nprincelists: true\n---\n');
	click(listSizerEl.createDiv({ cls: 'princelists-empty-hint' }), END_TOP - 100);
	expect(addItem).toHaveBeenCalledExactlyOnceWith(view, 'first');
});

test('a press that deselects a picture adds nothing', () => {
	const { listScrollEl } = setUp();
	deselectsPicture.mockReturnValueOnce(true);
	click(listScrollEl);
	expect(addItem).not.toHaveBeenCalled();
});

test('a focused row does not stop the click', () => {
	const { row, listScrollEl } = setUp();
	row.tabIndex = -1;
	row.focus();
	click(listScrollEl);
	expect(addItem).toHaveBeenCalledOnce();
});
