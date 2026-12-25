import { expect, test, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { registerTabTitleRepair } from '../../src/obsidian/tab-titles';

function sleepingTab(type: string, title: string) {
	const leaf = {
		type,
		isDeferred: true,
		getDisplayText: () => title,
		loadIfDeferred: vi.fn(async () => {
			leaf.isDeferred = false;
		}),
	};
	return leaf;
}

function openWorkspace(leaves: ReturnType<typeof sleepingTab>[]) {
	const layoutChanged: (() => void)[] = [];
	const plugin = {
		app: {
			workspace: {
				getLeavesOfType: (type: string) => leaves.filter((leaf) => leaf.type === type),
				on: (_name: 'layout-change', callback: () => void) => layoutChanged.push(callback),
				onLayoutReady: (callback: () => void) => callback(),
			},
		},
		registerEvent: () => {},
	} as unknown as Plugin;
	registerTabTitleRepair(plugin);
	return { changeLayout: () => layoutChanged.forEach((callback) => callback()) };
}

test('loads the sleeping tabs a restart restored with their view type as the title', () => {
	const list = sleepingTab('princelists-view', 'princelists-view');
	const schedule = sleepingTab('princelists-schedule', 'princelists-schedule');

	openWorkspace([list, schedule]);

	expect(list.loadIfDeferred).toHaveBeenCalledTimes(1);
	expect(schedule.loadIfDeferred).toHaveBeenCalledTimes(1);
});

test('loads a mistitled tab that Obsidian puts back after the plugin has loaded', () => {
	const leaves: ReturnType<typeof sleepingTab>[] = [];
	const { changeLayout } = openWorkspace(leaves);
	const list = sleepingTab('princelists-view', 'princelists-view');
	leaves.push(list);

	changeLayout();

	expect(list.loadIfDeferred).toHaveBeenCalledTimes(1);
});

test('leaves a sleeping tab with its own title asleep', () => {
	const list = sleepingTab('princelists-view', 'Groceries');

	const { changeLayout } = openWorkspace([list]);
	changeLayout();

	expect(list.loadIfDeferred).not.toHaveBeenCalled();
});
