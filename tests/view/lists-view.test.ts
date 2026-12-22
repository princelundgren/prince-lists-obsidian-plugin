// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';

const { openFileOrList, platform } = vi.hoisted(() => ({ openFileOrList: vi.fn(), platform: { isMobile: false } }));

vi.mock('obsidian', () => ({
	Platform: platform,
	Keymap: { isModEvent: (evt: MouseEvent) => (evt.metaKey || evt.ctrlKey ? 'tab' : false) },
	ItemView: class {
		contentEl = document.body.appendChild(document.createElement('div'));
		app: unknown;
		constructor(leaf: { app: unknown }) {
			this.app = leaf.app;
		}
		registerEvent() {}
		registerDomEvent(el: EventTarget, type: string, listener: EventListener) {
			el.addEventListener(type, listener);
		}
	},
}));
vi.mock('../../src/obsidian/switch', () => ({ openFileOrList }));

const { ListsView } = await import('../../src/view/lists-view');

interface Note {
	path: string;
	basename: string;
	parent: { path: string };
	list: boolean;
}

const note = (path: string, list = true): Note => {
	const slash = path.lastIndexOf('/');
	return { path, basename: path.slice(slash + 1, -3), parent: { path: slash < 0 ? '/' : path.slice(0, slash) }, list };
};

async function openView(notes: Note[]) {
	const handlers = new Map<string, (...args: unknown[]) => void>();
	const on = (name: string, handler: (...args: unknown[]) => void) => {
		handlers.set(name, handler);
		return name;
	};
	const state = { notes, active: null as string | null };
	const cacheOf = (file: Note) => ({ frontmatter: file.list ? { princelists: true } : {} });
	const app = {
		vault: {
			getMarkdownFiles: () => state.notes,
			getFileByPath: (path: string) => state.notes.find((n) => n.path === path) ?? null,
			on,
		},
		metadataCache: { getFileCache: cacheOf, on, offref: (ref: string) => handlers.delete(ref) },
		workspace: { getActiveFile: () => (state.active === null ? null : { path: state.active }), on },
	};
	const view = new ListsView({ app } as unknown as WorkspaceLeaf);
	await (view as unknown as { onOpen(): Promise<void> }).onOpen();
	const el = view.contentEl;
	return {
		app,
		state,
		el,
		buttons: () => Array.from(el.querySelectorAll('button')),
		names: () => Array.from(el.querySelectorAll('button'), (b) => b.textContent),
		current: () => Array.from(el.querySelectorAll('[aria-current]'), (b) => b.textContent),
		fire: (name: string, ...args: unknown[]) => handlers.get(name)?.(...args),
		changed: (file: Note) => handlers.get('changed')?.(file, '', cacheOf(file)),
	};
}

beforeEach(() => {
	openFileOrList.mockReset();
	platform.isMobile = false;
	document.body.replaceChildren();
});

describe('ListsView', () => {
	test('names the lists only, by name then path, with folders for duplicates', async () => {
		const tab = await openView([note('b/Work.md'), note('Zed.md'), note('a/Work.md'), note('Note.md', false), note('Food.md')]);

		expect(tab.names()).toEqual(['Food', 'Work (a)', 'Work (b)', 'Zed']);
	});

	test('says there are no lists', async () => {
		const tab = await openView([note('Note.md', false)]);

		expect(tab.el.textContent).toBe('No lists yet.');
	});

	test('marks the active list and moves the mark when another opens', async () => {
		const tab = await openView([note('A.md'), note('B.md')]);
		tab.state.active = 'A.md';
		tab.fire('file-open');
		expect(tab.current()).toEqual(['A']);

		tab.state.active = 'B.md';
		tab.fire('active-leaf-change');

		expect(tab.current()).toEqual(['B']);
	});

	test('follows a note becoming and no longer being a list', async () => {
		const a = note('A.md');
		const b = note('B.md', false);
		const tab = await openView([a, b]);

		b.list = true;
		tab.changed(b);
		expect(tab.names()).toEqual(['A', 'B']);

		a.list = false;
		tab.changed(a);
		expect(tab.names()).toEqual(['B']);
	});

	test('names the lists once the vault is indexed, for a tab restored at startup', async () => {
		const a = note('A.md', false);
		const tab = await openView([a]);

		a.list = true;
		tab.fire('resolved');

		expect(tab.names()).toEqual(['A']);
	});

	test('does not look through the vault again when a list is edited', async () => {
		const a = note('A.md');
		const tab = await openView([a]);
		tab.fire('resolved');
		const scan = vi.spyOn(tab.app.vault, 'getMarkdownFiles');

		tab.changed(a);
		tab.fire('resolved');

		expect(scan).not.toHaveBeenCalled();
	});

	test('follows a rename and a delete', async () => {
		const tab = await openView([note('A.md'), note('B.md')]);

		tab.state.notes = [note('C.md'), note('B.md')];
		tab.fire('rename', { path: 'C.md' }, 'A.md');
		expect(tab.names()).toEqual(['B', 'C']);

		tab.state.notes = [note('C.md')];
		tab.fire('delete', { path: 'B.md' });
		expect(tab.names()).toEqual(['C']);
	});

	test('ignores renames and deletes of notes that are not lists', async () => {
		const tab = await openView([note('A.md')]);
		const scan = vi.spyOn(tab.app.vault, 'getMarkdownFiles');

		tab.fire('rename', { path: 'New.md' }, 'Old.md');
		tab.fire('delete', { path: 'New.md' });

		expect(scan).not.toHaveBeenCalled();
	});

	test.each([
		['another list', 'A.md', 'B'],
		['the focused list', 'B.md', 'C'],
	])('keeps keyboard focus when %s is renamed', async (_name, renamed, focused) => {
		const tab = await openView([note('A.md'), note('B.md')]);
		tab.buttons()[1]?.focus();

		tab.state.notes = [note('A.md'), note('B.md')].map((n) => (n.path === renamed ? note('C.md') : n));
		tab.fire('rename', { path: 'C.md' }, renamed);

		expect(document.activeElement?.textContent).toBe(focused);
	});

	test('focuses a name only after every name is back, so the tab keeps its scroll position', async () => {
		const tab = await openView([note('A.md'), note('B.md')]);
		tab.buttons()[0]?.focus();
		const namesAtFocus: number[] = [];
		const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => void namesAtFocus.push(tab.buttons().length));

		tab.state.notes = [note('A.md'), note('C.md')];
		tab.fire('rename', { path: 'C.md' }, 'B.md');
		focus.mockRestore();

		expect(namesAtFocus).toEqual([2]);
	});

	test('takes no focus when it draws while focus is elsewhere', async () => {
		const tab = await openView([note('A.md')]);

		tab.state.notes = [note('C.md')];
		tab.fire('rename', { path: 'C.md' }, 'A.md');

		expect(document.activeElement).toBe(document.body);
	});

	test('marks itself on mobile, where the rows are taller', async () => {
		platform.isMobile = true;
		const tab = await openView([note('A.md')]);

		expect(tab.el.classList.contains('princelists-is-mobile')).toBe(true);
	});

	test('keeps the drawn buttons when what it shows is unchanged', async () => {
		const tab = await openView([note('A.md')]);
		const [before] = tab.buttons();

		tab.fire('active-leaf-change');

		expect(tab.buttons()[0]).toBe(before);
	});

	test.each([
		['click', {}, false],
		['Cmd+click', { metaKey: true }, 'tab'],
	])('a %s opens the list', async (_name, keys, newLeaf) => {
		const a = note('A.md');
		const tab = await openView([a]);

		tab.buttons()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));

		expect(openFileOrList).toHaveBeenCalledWith(tab.app, a, '', newLeaf);
	});
});
