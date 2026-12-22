import { ItemView, Keymap, Platform, type TFile } from 'obsidian';
import { LISTS_ICON, VIEW_TYPE_LISTS } from '../constants';
import { isMarkerValue } from '../core/frontmatter';
import { allLists, listLabels } from '../obsidian/all-lists';
import { openFileOrList } from '../obsidian/switch';
import { targetOf } from './dom';
import { LIST_NAME_BUTTON_CLASS, LIST_PATH_ATTR } from './list-path';

/**
 * The sidebar tab that names every list, each a button that opens it in the main area. Draws again only
 * when a name, its order or the active list changes, and never writes.
 */
export class ListsView extends ItemView {
	override navigation = false;
	private shown = new Set<string>();
	private drawn: string | null = null;

	getViewType(): string {
		return VIEW_TYPE_LISTS;
	}

	getDisplayText(): string {
		return 'Lists';
	}

	getIcon(): string {
		return LISTS_ICON;
	}

	protected override async onOpen(): Promise<void> {
		this.contentEl.addClass('princelists-lists');
		this.contentEl.toggleClass('princelists-is-mobile', Platform.isMobile);
		const { workspace, metadataCache, vault } = this.app;
		this.registerEvent(metadataCache.on('changed', (file, _data, cache) => {
			if (this.shown.has(file.path) !== isMarkerValue(cache.frontmatter)) this.draw();
		}));
		// A tab restored at startup can open before the notes are indexed; later rounds follow every edit.
		const indexed = metadataCache.on('resolved', () => {
			metadataCache.offref(indexed);
			this.draw();
		});
		this.registerEvent(indexed);
		this.registerEvent(vault.on('rename', (file, oldPath) => {
			if (this.shown.has(oldPath)) this.draw({ from: oldPath, to: file.path });
		}));
		this.registerEvent(vault.on('delete', (file) => {
			if (this.shown.has(file.path)) this.draw();
		}));
		this.registerEvent(workspace.on('active-leaf-change', () => this.draw()));
		this.registerEvent(workspace.on('file-open', () => this.draw()));
		this.registerDomEvent(this.contentEl, 'click', (evt) => this.openClicked(evt));
		this.draw();
	}

	protected override async onClose(): Promise<void> {
		this.contentEl.empty();
		this.drawn = null;
	}

	private draw(renamed?: { from: string; to: string }): void {
		const lists = allLists(this.app);
		const labelOf = listLabels(lists);
		const active = this.app.workspace.getActiveFile()?.path ?? null;
		const rows = lists.map((file) => ({ path: file.path, label: labelOf(file), active: file.path === active }));
		const next = JSON.stringify(rows);
		if (next === this.drawn) return;
		this.drawn = next;
		this.shown = new Set(rows.map((row) => row.path));
		const focused = this.contentEl.doc.activeElement;
		const focusedPath = this.contentEl.contains(focused) ? (focused?.getAttribute(LIST_PATH_ATTR) ?? null) : null;
		const refocusPath = renamed && focusedPath === renamed.from ? renamed.to : focusedPath;
		this.contentEl.empty();
		if (rows.length === 0) {
			this.contentEl.createDiv({ cls: 'princelists-lists-empty', text: 'No lists yet.' });
			return;
		}
		const namesEl = this.contentEl.createEl('ul', { cls: 'princelists-lists-names' });
		let refocusEl: HTMLElement | null = null;
		for (const row of rows) {
			const button = namesEl.createEl('li').createEl('button', {
				cls: LIST_NAME_BUTTON_CLASS,
				text: row.label,
				attr: { [LIST_PATH_ATTR]: row.path },
			});
			if (row.active) button.setAttr('aria-current', 'true');
			if (row.path === refocusPath) refocusEl = button;
		}
		// Focusing lays the page out, and a half-filled list would lose its scroll position.
		refocusEl?.focus({ preventScroll: true });
	}

	private openClicked(evt: MouseEvent): void {
		const path = targetOf(evt)?.closest(`.${LIST_NAME_BUTTON_CLASS}`)?.getAttribute(LIST_PATH_ATTR);
		const file: TFile | null = path ? this.app.vault.getFileByPath(path) : null;
		if (file) void openFileOrList(this.app, file, '', Keymap.isModEvent(evt));
	}
}
