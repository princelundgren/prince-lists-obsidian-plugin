import type { Workspace } from 'obsidian';
import { VIEW_TYPE_LISTS } from '../constants';

/** Shows the Lists tab where it is open, else opens it in the left sidebar, and makes it active. */
export async function openLists(workspace: Workspace): Promise<void> {
	let leaf = workspace.getLeavesOfType(VIEW_TYPE_LISTS)[0];
	if (!leaf) {
		const created = workspace.getLeftLeaf(false);
		if (!created) return;
		await created.setViewState({ type: VIEW_TYPE_LISTS, active: true });
		leaf = created;
	}
	await workspace.revealLeaf(leaf);
	workspace.setActiveLeaf(leaf, { focus: true });
}
