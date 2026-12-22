// @vitest-environment jsdom
import './obsidian-dom';
import type { Menu } from 'obsidian';
import { expect, test, vi } from 'vitest';

vi.mock('obsidian', () => ({
	Platform: { isMobile: false, isDesktop: true },
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {
		onPaneMenu(): void {}
	},
	MarkdownRenderChild: class {},
	Modal: class {},
	TextFileView: class {
		onPaneMenu(): void {}
	},
	getFrontMatterInfo: () => ({ exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 }),
}));

const { PrinceListView } = await import('../../src/view/list-view');

function fakeMenu(): { menu: Menu; hide: () => void } {
	let onHide = (): void => {};
	const menu = { addItem: () => menu, addSeparator: () => menu, onHide: (callback: () => void) => (onHide = callback) };
	return { menu: menu as unknown as Menu, hide: () => onHide() };
}

test('the view knows its pane menu from its opening until it hides', () => {
	const view = Object.create(PrinceListView.prototype, {
		text: { value: '' },
		paneMenu: { value: null, writable: true },
	}) as InstanceType<typeof PrinceListView>;
	const first = fakeMenu();
	const second = fakeMenu();
	view.onPaneMenu(first.menu, 'more-options');
	expect(view.paneMenu).toBe(first.menu);
	view.onPaneMenu(second.menu, 'tab-header');
	first.hide();
	expect(view.paneMenu).toBe(second.menu);
	second.hide();
	expect(view.paneMenu).toBeNull();
});
