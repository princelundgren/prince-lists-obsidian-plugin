import type { Plugin } from 'obsidian';
import { VIEW_TYPE_LIST, VIEW_TYPE_SCHEDULE } from '../constants';

/**
 * Loads the plugin's deferred tabs that have their view type as the title, once the layout is
 * ready and on each layout change, so they show their own title and icon. Other deferred tabs stay
 * deferred.
 */
export function registerTabTitleRepair(plugin: Plugin): void {
	const { workspace } = plugin.app;
	const loadMistitledTabs = () => {
		for (const type of [VIEW_TYPE_LIST, VIEW_TYPE_SCHEDULE]) {
			for (const leaf of workspace.getLeavesOfType(type)) {
				// Obsidian restores a background tab from its "Plugin no longer active" pane after the plugin reloads.
				if (leaf.getDisplayText() === type) void leaf.loadIfDeferred();
			}
		}
	};
	workspace.onLayoutReady(loadMistitledTabs);
	plugin.registerEvent(workspace.on('layout-change', loadMistitledTabs));
}
