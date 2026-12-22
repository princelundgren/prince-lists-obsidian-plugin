import { Platform } from 'obsidian';
import { endOfSection } from '../core/list-actions';
import { isInPlace, type PointerMark } from '../core/touch-drag';
import { isListText } from '../obsidian/marker';
import { addItem } from './add-button';
import { isTextField, targetOf } from './dom';
import type { PrinceListView } from './list-view';
import { deselectsPicture } from './notes-picture-controls';
import { ownElement } from './own-rows';
import { EMPTY_HINT_CLASS, END_CLASS } from './render-list';
import { isEmptySpace } from './select';

/**
 * On desktop, a click on the empty space below the last row adds an item at the end of the last
 * section, as the background menu's New item does there (spec, "Selecting and adding"). A click that
 * closes or ends something, or makes the pane active, adds nothing.
 */
export function registerBackgroundAdd(view: PrinceListView): void {
	if (Platform.isMobile) return;
	const { workspace } = view.app;
	let press: PointerMark | null = null;
	// Obsidian makes the pane active before the view hears the press, but sends this event only after it.
	let wasActive = workspace.getMostRecentLeaf() === view.leaf;
	view.registerEvent(workspace.on('active-leaf-change', (leaf) => (wasActive = leaf === view.leaf)));
	// Read at the press: by the click, the press has closed what was open and moved focus.
	view.registerDomEvent(view.containerEl, 'pointerdown', (evt) => {
		const adds = wasActive && isPlainPress(evt) && !deselectsPicture(evt) && isIdle(view) && isBelowRows(view, evt);
		press = adds ? { x: evt.clientX, y: evt.clientY } : null;
		if (evt.isPrimary && evt.button === 0) wasActive = true;
		// The press closes the pane's menu, even one whose hide went unheard.
		view.paneMenu = null;
	}, { capture: true });
	view.registerDomEvent(view.contentEl, 'click', (evt) => {
		const from = press;
		press = null;
		if (!from || !isInPlace(from, { x: evt.clientX, y: evt.clientY }) || !isBelowRows(view, evt)) return;
		const { sections } = view.parse().model;
		const last = sections[sections.length - 1];
		if (last) addItem(view, endOfSection(last));
	});
}

function isPlainPress(evt: PointerEvent): boolean {
	return evt.isPrimary && evt.button === 0 && !evt.ctrlKey && !evt.metaKey && !evt.shiftKey && !evt.altKey;
}

function isIdle(view: PrinceListView): boolean {
	const focused = view.containerEl.doc.activeElement;
	return (
		isListText(view.text) &&
		!view.card &&
		!view.textEditor &&
		!view.headingField &&
		!view.selecting &&
		!view.shownMenu &&
		!view.paneMenu &&
		view.addsPending === 0 &&
		!(isTextField(focused) && view.containerEl.contains(focused))
	);
}

function isBelowRows(view: PrinceListView, evt: MouseEvent): boolean {
	const target = targetOf(evt);
	// An empty list's hint fills the space above the end.
	if (target?.hasClass(EMPTY_HINT_CLASS)) return ownElement(view.listSizerEl, `.${EMPTY_HINT_CLASS}`) === target;
	const end = ownElement(view.listSizerEl, `.${END_CLASS}`);
	return target !== null && end !== null && isEmptySpace(view, target) && evt.clientY >= end.getBoundingClientRect().top;
}
