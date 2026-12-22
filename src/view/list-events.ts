import { Platform } from 'obsidian';
import { registerBackgroundAdd } from './background-add';
import { registerCardPopoverFollow } from './card-float';
import { registerCardTagLine } from './card-tag-line';
import { registerFieldEvents } from './events';
import { registerGalleryErrorHandler } from './gallery-tile';
import type { PrinceListView } from './list-view';
import { registerMenuPress } from './menu-press';
import { registerFileRedraws } from './notes-drawing';
import { registerPopoverPress } from './popover-press';
import { showStarColor, showTagColor } from './row-marks';
import { focusListWhenActive } from './select';
import { onWindowReturn } from './window-return';

/** Registers what makes the view follow settings, focus, the window, the pointer and the vault's files, and sets its device classes. Call it once, from onOpen, after `super.onOpen()`. */
export function registerListEvents(view: PrinceListView): void {
	view.registerEvent(view.archiveDelay.onChange(() => view.render()));
	showStarColor(view.contentEl, view.overdueLook.style.starColor);
	showTagColor(view.containerEl, view.overdueLook.style.tagColor);
	view.registerEvent(view.overdueLook.onChange(() => {
		showStarColor(view.contentEl, view.overdueLook.style.starColor);
		showTagColor(view.containerEl, view.overdueLook.style.tagColor);
		view.render();
	}));
	view.registerEvent(view.app.workspace.on('active-leaf-change', (leaf) => {
		if (leaf === view.leaf) view.returned();
	}));
	onWindowReturn(view, view.containerEl, () => view.returned());
	registerFieldEvents(view);
	registerBackgroundAdd(view);
	registerMenuPress(view);
	registerPopoverPress(view);
	registerCardPopoverFollow(view);
	registerCardTagLine(view);
	focusListWhenActive(view);
	registerFileRedraws(view);
	registerGalleryErrorHandler(view);
	view.contentEl.toggleClass('princelists-is-phone', Platform.isPhone);
	// The collapse arrows always show where there's no hover.
	view.contentEl.toggleClass('princelists-is-mobile', Platform.isMobile);
}
