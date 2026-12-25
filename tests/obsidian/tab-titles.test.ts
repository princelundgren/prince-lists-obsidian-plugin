import { expect, test, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { registerTabTitleRepair } from '../../src/obsidian/tab-titles';

function sleepingTab(type: string, title: string) {
	return { type, getDisplayText: () => title, loadIfDeferred: vi.fn(async () => {}) };
}

function openWorkspace(leaves: ReturnType<typeof sleepingTab>[]) {
	const whenReady: (() => void)[] = [];
	const registered: { name: string; callback: () => void }[] = [];
	const plugin = {
		app: {
			workspace: {
				getLeavesOfType: (type: string) => leaves.filter((leaf) => leaf.type === type),
				on: (name: string, callback: () => void) => ({ name, callback }),
				onLayoutReady: (callback: () => void) => whenReady.push(callback),
			},
		},
		registerEvent: (event: (typeof registered)[number]) => registered.push(event),
	} as unknown as Plugin;
	registerTabTitleRepair(plugin);
	return {
		finishLayout: () => whenReady.forEach((callback) => callback()),
		changeLayout: () => registered.filter(({ name }) => name === 'layout-change').forEach(({ callback }) => callback()),
	};
}

test('loads the sleeping tabs a restart restored with their view type as the title', () => {
	const list = sleepingTab('princelists-view', 'princelists-view');
	const schedule = sleepingTab('princelists-schedule', 'princelists-schedule');

	const { finishLayout } = openWorkspace([list, schedule]);
	expect(list.loadIfDeferred).not.toHaveBeenCalled();
	finishLayout();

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

	const { finishLayout, changeLayout } = openWorkspace([list]);
	finishLayout();
	changeLayout();

	expect(list.loadIfDeferred).not.toHaveBeenCalled();
});
