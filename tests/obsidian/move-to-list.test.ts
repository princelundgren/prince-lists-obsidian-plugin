// @vitest-environment jsdom
import './../view/obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { VIEW_TYPE_LIST } from '../../src/constants';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { serialQueue } from '../../src/core/queue';
import { RowSelection } from '../../src/core/selection';
import type { SelectionHost } from '../../src/view/selection-host';
import { SAVE_FAILED_NOTICE } from '../../src/view/write';

const state = vi.hoisted(() => ({
	modals: [] as {
		placeholder: string;
		items: unknown[];
		pick: (index: number) => void;
		cancel: () => void;
	}[],
	notices: [] as string[],
	undoCallbacks: [] as (() => void)[],
	cardClosed: 0,
}));

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getFrontMatterInfo: (text: string) => {
		const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
		if (!m) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
		return { exists: true, frontmatter: m[1] ?? '', from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length };
	},
	parseYaml: (yaml: string) => (yaml.includes('princelists: true') ? { princelists: true } : {}),
	MarkdownView: class {},
	Notice: class {
		constructor(msg: unknown) {
			state.notices.push(typeof msg === 'string' ? msg : 'fragment');
		}
	},
	FuzzySuggestModal: class {
		placeholder = '';
		setPlaceholder(p: string) {
			this.placeholder = p;
		}
		getItems(): unknown[] {
			return [];
		}
		// Matches real Obsidian SuggestModal order: close() (calling onClose) runs BEFORE onChooseItem!
		selectSuggestion(value: { item: unknown }, _evt: unknown): void {
			this.close();
			this.onChooseItem(value.item);
		}
		onChooseItem(_item: unknown): void {}
		onClose(): void {}
		close(): void {
			this.onClose();
		}
		open(): void {
			state.modals.push({
				placeholder: this.placeholder,
				items: this.getItems(),
				pick: (index: number) => {
					const item = this.getItems()[index];
					this.selectSuggestion({ item }, {});
				},
				cancel: () => this.close(),
			});
		}
	},
}));

vi.mock('../../src/view/delete', () => ({
	showUndoNotice: (message: string, onUndo: () => void) => {
		state.notices.push(message);
		state.undoCallbacks.push(onUndo);
	},
}));

vi.mock('../../src/view/card', () => ({
	closeCard: () => {
		state.cardClosed++;
	},
}));

vi.mock('../../src/view/select', () => ({
	clearSelection: (view: { selection: RowSelection }) => view.selection.clear(),
}));

const { hasOtherLists, moveItemsToListAt, openMoveToList } = await import('../../src/obsidian/move-to-list');

const FRONT = '---\nprincelists: true\n---\n';

function makeEnv(srcText: string, destText: string, options: { refuseSrcWrite?: boolean } = {}) {
	const files = new Map<string, string>([
		['Source.md', srcText],
		['Dest.md', destText],
	]);
	const srcFile = { path: 'Source.md', basename: 'Source', parent: { path: '/' } };
	const destFile = { path: 'Dest.md', basename: 'Dest', parent: { path: '/' } };
	const editing = new ListEditing(() => 3);
	editing.text = srcText;
	const selection = new RowSelection(editing);
	const writtenPaths: string[] = [];
	const app = {
		vault: {
			getMarkdownFiles: () => [srcFile, destFile],
			read: async (f: { path: string }) => files.get(f.path) ?? '',
			process: async (f: { path: string }, fn: (data: string) => string) => {
				if (options.refuseSrcWrite && f.path === srcFile.path) {
					// Simulate outside change on source file so guardedApply refuses.
					return files.get(f.path) ?? '';
				}
				const next = fn(files.get(f.path) ?? '');
				files.set(f.path, next);
				return next;
			},
		},
		metadataCache: {
			getFileCache: () => ({ frontmatter: { princelists: true } }),
		},
		workspace: {
			getLeavesOfType: () => [],
		},
	};
	const view = {
		app,
		file: srcFile,
		editing,
		selection,
		selecting: false,
		get text() {
			return editing.text;
		},
		lines: () => splitLines(editing.text),
		parse: () => ({ model: parseList(splitLines(editing.text), 3) }),
		save: async () => {},
		render: () => {},
		rereadText: (t: string) => {
			editing.text = t;
		},
		enqueue: serialQueue((err) => {
			throw err;
		}),
		viewClosed: false,
		openModals: 0,
		activeModals: new Set(),
		card: null,
		selected: null,
		onFileWritten: (path: string) => writtenPaths.push(path),
		contentEl: document.body.createDiv(),
	} as unknown as SelectionHost;
	return { view, files, srcFile, destFile, writtenPaths };
}

beforeEach(() => {
	state.modals.length = 0;
	state.notices.length = 0;
	state.undoCallbacks.length = 0;
	state.cardClosed = 0;
});

describe('move-to-list', () => {
	test('hasOtherLists detects another PrinceLists note', () => {
		const { view } = makeEnv(`${FRONT}- [ ] A\n`, `${FRONT}- [ ] B\n`);
		expect(hasOtherLists(view.app, 'Source.md')).toBe(true);
		expect(hasOtherLists({ vault: { getMarkdownFiles: () => [] } } as never, 'Source.md')).toBe(false);
	});

	test('keeps openModals and line tracking alive across selectSuggestion -> onClose -> Modal 2 -> move and two-file Undo', async () => {
		const src = `${FRONT}- [ ] Move me\n- [ ] Stay\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files, writtenPaths } = makeEnv(src, dest);
		let finishedCount = 0;

		openMoveToList(view, [3], { onFinish: () => finishedCount++ });
		expect(view.openModals).toBe(1);
		expect(state.modals).toHaveLength(1);
		expect(state.modals[0]?.placeholder).toBe('Move to list…');

		// Pick Dest.md (triggers onClose BEFORE onChooseItem, matching Obsidian).
		state.modals[0]?.pick(0);
		await vi.waitFor(() => expect(state.modals).toHaveLength(2));
		// Must still be alive across the transition!
		expect(view.openModals).toBe(1);
		expect(finishedCount).toBe(0);
		expect(state.modals[1]?.placeholder).toBe('Move to heading…');

		// Pick "## Inbox" (index 1, after "Top of the list").
		state.modals[1]?.pick(1);
		await vi.waitFor(() => expect(finishedCount).toBe(1));

		expect(view.openModals).toBe(0);
		expect(files.get('Dest.md')).toBe(`${FRONT}## Inbox\n- [ ] Existing\n- [ ] Move me\n`);
		expect(files.get('Source.md')).toBe(`${FRONT}- [ ] Stay\n`);
		expect(writtenPaths).toContain('Dest.md');
		// Cross-list move clears single-file Cmd+Z history.
		expect(view.editing.history.undo(view.text)).toBeNull();
		expect(state.notices).toContain('1 item moved to Dest.');

		// Trigger guarded two-file Undo.
		state.undoCallbacks[0]?.();
		await vi.waitFor(() => expect(files.get('Dest.md')).toBe(dest));
		expect(files.get('Source.md')).toBe(src);
		expect(view.editing.history.undo(view.text)).toBeNull();
	});

	test('rolls back destination file when source delete is refused', async () => {
		const src = `${FRONT}- [ ] Move me\n- [ ] Stay\n`;
		const dest = `${FRONT}- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest, { refuseSrcWrite: true });
		let finished = false;

		openMoveToList(view, [3], { onFinish: () => (finished = true) });
		state.modals[0]?.pick(0);
		await vi.waitFor(() => expect(finished).toBe(true));

		// Destination was rolled back to its original contents.
		expect(files.get('Dest.md')).toBe(dest);
		expect(files.get('Source.md')).toBe(src);
	});

	test('aborts move when destination heading shifted while Modal 2 was open', async () => {
		const src = `${FRONT}- [ ] Move me\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest);
		let finished = false;

		openMoveToList(view, [3], { onFinish: () => (finished = true) });
		state.modals[0]?.pick(0);
		await vi.waitFor(() => expect(state.modals).toHaveLength(2));

		// Rename heading in Dest.md while Modal 2 is open.
		const changedDest = `${FRONT}## Renamed\n- [ ] Existing\n`;
		files.set('Dest.md', changedDest);
		state.modals[1]?.pick(1);
		await vi.waitFor(() => expect(finished).toBe(true));

		expect(files.get('Dest.md')).toBe(changedDest);
		expect(files.get('Source.md')).toBe(src);
		expect(state.notices).toContain('This list changed elsewhere. Try again.');
	});

	test('cleans up openModals and keeps card open when destination pane save fails', async () => {
		const src = `${FRONT}- [ ] Move me\n`;
		const dest = `${FRONT}- [ ] Existing\n`;
		const { view, files, destFile } = makeEnv(src, dest);
		(view as unknown as { card: object; selected: number }).card = {};
		(view as unknown as { card: object; selected: number }).selected = 3;
		const destLeaf = {
			view: {
				file: destFile,
				save: async () => {
					throw new Error('disk full');
				},
			},
		};
		(view.app.workspace.getLeavesOfType as unknown) = (type: string) => (type === VIEW_TYPE_LIST ? [destLeaf] : []);
		let finished = false;
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			openMoveToList(view, [3], { onFinish: () => (finished = true) });
			state.modals[0]?.pick(0);
			await vi.waitFor(() => expect(finished).toBe(true));
		} finally {
			errSpy.mockRestore();
		}

		expect(view.openModals).toBe(0);
		expect(state.cardClosed).toBe(0);
		expect(files.get('Dest.md')).toBe(dest);
		expect(files.get('Source.md')).toBe(src);
		expect(state.notices).toContain(SAVE_FAILED_NOTICE);
	});

	test('keeps open card open when destination heading shifts before write', async () => {
		const src = `${FRONT}- [ ] Move me\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest);
		(view as unknown as { card: object; selected: number }).card = {};
		(view as unknown as { card: object; selected: number }).selected = 3;
		let finished = false;

		openMoveToList(view, [3], { onFinish: () => (finished = true) });
		state.modals[0]?.pick(0);
		await vi.waitFor(() => expect(state.modals).toHaveLength(2));

		files.set('Dest.md', `${FRONT}## Renamed\n- [ ] Existing\n`);
		state.modals[1]?.pick(1);
		await vi.waitFor(() => expect(finished).toBe(true));

		expect(state.cardClosed).toBe(0);
	});

	test('refuses two-file Undo without modifying either list if destination changed after the move', async () => {
		const src = `${FRONT}- [ ] Move me\n- [ ] Stay\n`;
		const dest = `${FRONT}- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest);
		let finished = false;

		openMoveToList(view, [3], { onFinish: () => (finished = true) });
		state.modals[0]?.pick(0);
		await vi.waitFor(() => expect(finished).toBe(true));

		const editedDest = `${files.get('Dest.md')}- [ ] Added later\n`;
		files.set('Dest.md', editedDest);
		state.undoCallbacks[0]?.();
		await vi.waitFor(() => expect(state.notices).toContain("A list changed since that move, so it can't be undone."));

		expect(files.get('Dest.md')).toBe(editedDest);
		expect(files.get('Source.md')).toBe(`${FRONT}- [ ] Stay\n`);
	});

	test('flushes open destination panes before reading headings for Modal 2', async () => {
		const src = `${FRONT}- [ ] Move me\n`;
		const destInitial = `${FRONT}- [ ] Existing\n`;
		const { view, files, destFile } = makeEnv(src, destInitial);
		const destLeaf = {
			view: {
				file: destFile,
				save: async () => {
					files.set('Dest.md', `${FRONT}## Unsaved Heading\n- [ ] Existing\n`);
				},
			},
		};
		(view.app.workspace.getLeavesOfType as unknown) = (type: string) => (type === VIEW_TYPE_LIST ? [destLeaf] : []);

		openMoveToList(view, [3]);
		state.modals[0]?.pick(0);
		await vi.waitFor(() => expect(state.modals).toHaveLength(2));
		const labels = (state.modals[1]?.items as { label: string }[]).map((choice) => choice.label);
		expect(labels).toContain('Unsaved Heading');
	});

	test('moveItemsToListAt inserts at an exact slot, clears selection, expands and re-renders collapsed target heading, and supports two-file Undo', async () => {
		const src = `${FRONT}- [ ] First\n- [ ] Second\n- [ ] Stay\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n## Later\n- [ ] Bottom\n`;
		const { view, files, destFile, writtenPaths } = makeEnv(src, dest);
		const expanded: number[] = [];
		let rendered = 0;
		const destLeaf = {
			view: {
				file: destFile,
				viewClosed: false,
				save: async () => {},
				collapsed: {
					lines: () => new Set([3]),
					expand: (line: number) => expanded.push(line),
				},
				render: () => {
					rendered++;
				},
			},
		};
		(view.app.workspace.getLeavesOfType as unknown) = (type: string) => (type === VIEW_TYPE_LIST ? [destLeaf] : []);
		view.selection.toggle(3);
		view.selection.toggle(4);

		await moveItemsToListAt(view, destFile as never, { firstUnder: 3 }, [3, 4], {
			clearSelection: true,
			expectedLine: { line: 3, text: '## Inbox' },
		});

		expect(files.get('Dest.md')).toBe(`${FRONT}## Inbox\n- [ ] First\n- [ ] Second\n- [ ] Existing\n## Later\n- [ ] Bottom\n`);
		expect(files.get('Source.md')).toBe(`${FRONT}- [ ] Stay\n`);
		expect(writtenPaths).toContain('Dest.md');
		expect(expanded).toEqual([3]);
		expect(rendered).toBe(1);
		expect(view.selection.size).toBe(0);
		expect(state.notices).toContain('2 items moved to Dest.');

		state.undoCallbacks[0]?.();
		await vi.waitFor(() => expect(files.get('Dest.md')).toBe(dest));
		expect(files.get('Source.md')).toBe(src);
	});

	test('moveItemsToListAt aborts with CHANGED_ELSEWHERE_NOTICE when expectedLine shifted before write', async () => {
		const src = `${FRONT}- [ ] Move me\n`;
		const dest = `${FRONT}- [ ] Changed elsewhere\n- [ ] B\n`;
		const { view, files, destFile } = makeEnv(src, dest);

		await moveItemsToListAt(view, destFile as never, { after: 3 }, [3], {
			expectedLine: { line: 3, text: '- [ ] Original A' },
		});

		expect(files.get('Dest.md')).toBe(dest);
		expect(files.get('Source.md')).toBe(src);
		expect(state.notices).toContain('This list changed elsewhere. Try again.');
	});

	test('moveItemsToListAt inserts at first and after an item, and rolls back when source delete is refused', async () => {
		const src = `${FRONT}- [ ] Move me\n- [ ] Stay\n`;
		const dest = `${FRONT}- [ ] A\n- [ ] B\n`;
		const { view, files, destFile } = makeEnv(src, dest);

		await moveItemsToListAt(view, destFile as never, { after: 3 }, [3]);
		expect(files.get('Dest.md')).toBe(`${FRONT}- [ ] A\n- [ ] Move me\n- [ ] B\n`);
		expect(files.get('Source.md')).toBe(`${FRONT}- [ ] Stay\n`);

		const env2 = makeEnv(src, dest, { refuseSrcWrite: true });
		await moveItemsToListAt(env2.view, env2.destFile as never, 'first', [3]);
		expect(env2.files.get('Dest.md')).toBe(dest);
		expect(env2.files.get('Source.md')).toBe(src);
	});
});

describe('moveItemsToListAt, to the end of the last section', () => {
	const src = `${FRONT}- [ ] One\n- [ ] Two\n- [ ] Stay\n`;

	test.each([
		['a list without headings', '- [ ] Existing\n', '- [ ] Existing\n- [ ] One\n'],
		['the last section', '- [ ] Top\n## A\n- [ ] A1\n## B\n- [ ] B1\n', '- [ ] Top\n## A\n- [ ] A1\n## B\n- [ ] B1\n- [ ] One\n'],
		['an empty last section', '## A\n- [ ] A1\n## B\n', '## A\n- [ ] A1\n## B\n- [ ] One\n'],
		['an empty list', '', '- [ ] One\n'],
	])('moves an item to the end of %s', async (_name, before, after) => {
		const { view, files, destFile } = makeEnv(src, `${FRONT}${before}`);

		await moveItemsToListAt(view, destFile as never, { endOf: 'last' }, [3]);

		expect(files.get('Dest.md')).toBe(`${FRONT}${after}`);
		expect(files.get('Source.md')).toBe(`${FRONT}- [ ] Two\n- [ ] Stay\n`);
		expect(state.notices).toContain('1 item moved to Dest.');
	});

	test('moves several items as one, in their order', async () => {
		const { view, files, destFile } = makeEnv(src, `${FRONT}## A\n- [ ] A1\n`);

		await moveItemsToListAt(view, destFile as never, { endOf: 'last' }, [4, 3]);

		expect(files.get('Dest.md')).toBe(`${FRONT}## A\n- [ ] A1\n- [ ] One\n- [ ] Two\n`);
		expect(files.get('Source.md')).toBe(`${FRONT}- [ ] Stay\n`);
	});

	test('goes to a last section added while the move was starting', async () => {
		const { view, files, destFile } = makeEnv(src, `${FRONT}- [ ] A1\n`);

		const move = moveItemsToListAt(view, destFile as never, { endOf: 'last' }, [3]);
		files.set('Dest.md', `${FRONT}- [ ] A1\n## New\n- [ ] N1\n`);
		await move;

		expect(files.get('Dest.md')).toBe(`${FRONT}- [ ] A1\n## New\n- [ ] N1\n- [ ] One\n`);
	});

	test('moves nothing into a note that stopped being a list', async () => {
		const { view, files, destFile } = makeEnv(src, '- [ ] Just a note\n');

		await moveItemsToListAt(view, destFile as never, { endOf: 'last' }, [3]);

		expect(files.get('Dest.md')).toBe('- [ ] Just a note\n');
		expect(files.get('Source.md')).toBe(src);
		expect(state.notices).toContain('Dest is no longer a list.');
	});
});
