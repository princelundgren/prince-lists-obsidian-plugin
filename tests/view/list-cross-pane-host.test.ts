// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { VIEW_TYPE_FILES, VIEW_TYPE_LIST } from '../../src/constants';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import type { PrinceListView } from '../../src/view/list-view';

const { moveItemsToListAt, shownSelectionBar } = vi.hoisted(() => ({
	moveItemsToListAt: vi.fn(),
	shownSelectionBar: vi.fn<() => HTMLElement | null>(() => null),
}));

vi.mock('obsidian', () => ({
	Platform: { isMobile: false, isDesktop: true, isPhone: false },
	getFrontMatterInfo: (text: string) => {
		const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
		if (!m) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
		return { exists: true, frontmatter: m[1] ?? '', from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length };
	},
	parseYaml: (yaml: string) => (yaml.includes('princelists: true') ? { princelists: true } : {}),
}));
vi.mock('../../src/obsidian/move-to-list', () => ({ moveItemsToListAt }));
vi.mock('../../src/view/card', () => ({ closeCard: () => {} }));
vi.mock('../../src/view/move', () => ({ queueDrop: () => {} }));
vi.mock('../../src/view/select', () => ({ clearSelection: () => {}, selectOnHold: () => {} }));
vi.mock('../../src/view/selection-bar', () => ({ shownSelectionBar }));

const { listCrossPaneHost } = await import('../../src/view/drag-host');

const FRONT = '---\nprincelists: true\n---\n';

function makeRect(top: number, bottom: number): DOMRect {
	return { left: 0, right: 300, top, bottom, width: 300, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
}

function makeView(
	text: string,
	path: string,
	options: { sortBy?: string; win?: Window; selectionSize?: number; viewClosed?: boolean; leaves?: { view: unknown }[] } = {},
) {
	const containerEl = document.body.appendChild(document.createElement('div'));
	const listScrollEl = containerEl.appendChild(document.createElement('div'));
	listScrollEl.getBoundingClientRect = () => makeRect(0, 400);
	if (options.win) Object.defineProperty(listScrollEl, 'win', { value: options.win, configurable: true });
	return {
		file: { path, basename: path.replace(/\.md$/, '') },
		text,
		containerEl,
		listScrollEl,
		sortBy: options.sortBy ?? 'none',
		viewClosed: options.viewClosed ?? false,
		selection: { size: options.selectionSize ?? 0 },
		parse: () => ({ model: parseList(splitLines(text), 3) }),
		app: {
			workspace: {
				getLeavesOfType: (type: string) => (type === VIEW_TYPE_LIST ? (options.leaves ?? []) : []),
			},
		},
	} as unknown as PrinceListView;
}

beforeEach(() => {
	moveItemsToListAt.mockReset();
	shownSelectionBar.mockReset();
	shownSelectionBar.mockReturnValue(null);
	document.body.replaceChildren();
});

describe('listCrossPaneHost', () => {
	test('canDragCrossPane accepts item-only drags and rejects headings, texts, and mixed selections', () => {
		const view = makeView(`${FRONT}- [ ] Item A\n- [ ] Item B\n## Section\nNote paragraph\n`, 'Source.md');
		const host = listCrossPaneHost(view, () => {});

		expect(host.canDragCrossPane(3, null)).toBe(true);
		expect(host.canDragCrossPane(3, [{ line: 4 }])).toBe(true);
		expect(host.canDragCrossPane(5, null)).toBe(false);
		expect(host.canDragCrossPane(6, null)).toBe(false);
		expect(host.canDragCrossPane(3, [{ line: 5 }])).toBe(false);
		expect(host.canDragCrossPane(3, [{ line: null }])).toBe(false);
	});

	test('targets excludes self, same-file panes, other windows, and non-list leaves, and wires dropItems', () => {
		const destView = makeView(`${FRONT}- [ ] Dest A\n- [ ] Dest B\n`, 'Dest.md', { sortBy: 'none' });
		const sortedView = makeView(`${FRONT}- [ ] Sorted\n`, 'Sorted.md', { sortBy: 'due' });
		const sameFileView = makeView(`${FRONT}- [ ] Dup\n`, 'Source.md');
		const popoutView = makeView(`${FRONT}- [ ] Popout\n`, 'Popout.md', { win: {} as Window });
		const closedView = makeView(`${FRONT}- [ ] Closed\n`, 'Closed.md', { viewClosed: true });
		const nonListTextView = makeView('# Regular note\nNot a list\n', 'Plain.md');
		const nonListView = { file: { path: 'Other.md' } };

		const leaves: { view: unknown }[] = [];
		const forgetCardItem = vi.fn();
		const sourceView = makeView(`${FRONT}- [ ] Source A\n`, 'Source.md', { selectionSize: 2, leaves });
		leaves.push(
			{ view: sourceView },
			{ view: destView },
			{ view: sortedView },
			{ view: sameFileView },
			{ view: popoutView },
			{ view: closedView },
			{ view: nonListTextView },
			{ view: nonListView },
		);

		const host = listCrossPaneHost(sourceView, forgetCardItem);
		const targets = host.targets();
		expect(targets).toHaveLength(2);
		expect(targets[0]?.rowsEl).toBe(destView.listScrollEl);
		expect(targets[0]?.containerEl).toBe(destView.containerEl);
		expect(targets[0]?.sorted).toBe(false);
		expect(targets[0]?.visibleBottom()).toBe(400);
		expect(targets[1]?.sorted).toBe(true);

		const bar = document.createElement('div');
		bar.getBoundingClientRect = () => makeRect(320, 380);
		shownSelectionBar.mockReturnValue(bar);
		expect(targets[0]?.visibleBottom()).toBe(320);

		targets[0]?.dropItems([3, 4], { after: 3 });
		expect(forgetCardItem).toHaveBeenCalledTimes(1);
		expect(moveItemsToListAt).toHaveBeenCalledWith(sourceView, destView.file, { after: 3 }, [3, 4], {
			clearSelection: true,
			expectedLine: { line: 3, text: '- [ ] Dest A' },
		});
	});

	test('filesTargets offers each loaded Files panel, whose other lists take items at their top', () => {
		const containerEl = document.createElement('div');
		const lists = new Set(['Source.md', 'Dest.md']);
		const view = makeView(`${FRONT}- [ ] Source A\n`, 'Source.md', { selectionSize: 2 });
		const leaves = [{ isDeferred: false, view: { containerEl } }, { isDeferred: true, view: {} }];
		Object.assign(view.app, {
			workspace: { getLeavesOfType: (type: string) => (type === VIEW_TYPE_FILES ? leaves : []) },
			vault: { getFileByPath: (path: string) => (path === 'Folder' ? null : { path }) },
			metadataCache: { getFileCache: (file: { path: string }) => ({ frontmatter: lists.has(file.path) ? { princelists: true } : {} }) },
		});
		const forgetCardItem = vi.fn();

		const targets = listCrossPaneHost(view, forgetCardItem).filesTargets();
		const [panel] = targets;

		expect(targets).toHaveLength(1);
		expect(panel?.containerEl).toBe(containerEl);
		expect(['Source.md', 'Dest.md', 'Note.md', 'Folder'].filter((path) => panel?.takes(path))).toEqual(['Dest.md']);

		panel?.dropItems([3], 'Note.md');
		expect(moveItemsToListAt).not.toHaveBeenCalled();
		panel?.dropItems([3, 4], 'Dest.md');
		expect(forgetCardItem).toHaveBeenCalledTimes(1);
		expect(moveItemsToListAt.mock.calls).toEqual([[view, { path: 'Dest.md' }, 'first', [3, 4], { clearSelection: true }]]);
	});

	test('filesTargets offers nothing when the view has no file', () => {
		const getLeavesOfType = () => [{ isDeferred: false, view: { containerEl: document.createElement('div') } }];
		const view = { file: null, app: { workspace: { getLeavesOfType } } } as unknown as PrinceListView;

		expect(listCrossPaneHost(view, vi.fn()).filesTargets()).toEqual([]);
	});
});
