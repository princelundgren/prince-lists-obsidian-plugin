import { describe, expect, test, vi } from 'vitest';
import type { Workspace } from 'obsidian';
import { openLists } from '../../src/obsidian/open-lists';

function makeWorkspace(open: object[]) {
	const created = { setViewState: vi.fn() };
	const workspace = {
		getLeavesOfType: () => open,
		getLeftLeaf: vi.fn(() => created),
		revealLeaf: vi.fn(),
		setActiveLeaf: vi.fn(),
	};
	return { workspace, created, run: () => openLists(workspace as unknown as Workspace) };
}

describe('openLists', () => {
	test('opens a tab in the left sidebar and shows it', async () => {
		const { workspace, created, run } = makeWorkspace([]);

		await run();

		expect(workspace.getLeftLeaf).toHaveBeenCalledWith(false);
		expect(created.setViewState).toHaveBeenCalledWith({ type: 'princelists-lists', active: true });
		expect(workspace.revealLeaf).toHaveBeenCalledWith(created);
		expect(workspace.setActiveLeaf).toHaveBeenCalledWith(created, { focus: true });
	});

	test('shows the tab that is already open', async () => {
		const leaf = {};
		const { workspace, run } = makeWorkspace([leaf]);

		await run();

		expect(workspace.getLeftLeaf).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaf);
	});
});
