import { FileView, MarkdownView, normalizePath, Notice, Plugin, TFile, TFolder } from 'obsidian';
import { RIBBON_ICON, SCHEDULE_ICON, VIEW_TYPE_LIST, VIEW_TYPE_LISTS, VIEW_TYPE_SCHEDULE } from './constants';
import { archiveDelayHoursOf, archiveDelayMs } from './core/archive';
import { buttonPlatformsOf } from './core/button-platforms';
import { DEFAULT_OVERDUE_COLOR, DEFAULT_TODAY_COLOR, DEFAULT_UPCOMING_COLOR } from './core/day-color';
import { overdueLabelOf } from './core/overdue';
import { serialQueue } from './core/queue';
import { reminderTimeOf } from './core/reminder';
import { groupByListOf } from './core/schedule';
import { DEFAULT_STAR_COLOR } from './core/star';
import { tagColorOf } from './core/tag-color';
import { tagStripModeOf } from './core/tag-strip-mode';
import { themeColorOf } from './core/theme-color';
import { ArchiveDelay } from './obsidian/archive-delay';
import { CalDavProvider } from './obsidian/caldav-client';
import {
	completeGoogleAuthCallback,
	createGoogleProvider,
	disconnectGoogleAccount,
} from './obsidian/calendar-connect';
import { registerCalendarEvents } from './obsidian/calendar-events';
import {
	effectiveServerUrl,
	getCalendarPassword,
	getCalendarProvider,
	getCalendarUsername,
	getGoogleRefreshToken,
	isCalendarEnabled,
} from './obsidian/calendar-store';
import { CalendarSyncEngine } from './obsidian/calendar-sync';
import { createList, openNewList } from './obsidian/create-list';
import { openInsertEmbeddedList } from './obsidian/insert-embedded-list';
import { openLists } from './obsidian/open-lists';
import {
	GOOGLE_AUTH_PROTOCOL_ACTION,
	GoogleAuthFlow,
	GoogleTokenManager,
} from './obsidian/google-auth';
import { askFirstSignInDiff } from './view/calendar-modals';
import { isListText, isScheduleText } from './obsidian/marker';
import { OverdueLook } from './obsidian/overdue-look';
import { addScheduleTab, createScheduleNote, openNewScheduleNote, openSchedule } from './obsidian/open-schedule';
import { DEFAULT_SETTINGS, type PrinceListsSettings, PrinceListsSettingTab } from './obsidian/settings';
import { openAsList, openAsMarkdown, openAsSchedule, registerAutoSwitch } from './obsidian/switch';
import { canTurnIntoList, turnIntoList } from './obsidian/turn-into-list';
import { canTurnIntoNote, turnIntoNote } from './obsidian/turn-into-note';
import { openFilter } from './view/filter';
import { toggleGalleryView } from './view/gallery-toggle';
import { ListBlock } from './view/list-block';
import { syncAddButtons, syncButtons } from './view/list-buttons';
import { ListsView } from './view/lists-view';
import { canEditActiveTableAsMarkdown, editActiveTableAsMarkdown } from './view/notes-table';
import { PrinceListView } from './view/list-view';
import { ScheduleView } from './view/schedule-view';
import { followTagStripMode } from './view/tag-strip';

// The settings that change how a row's day, star, tags or reminder reads, so every view redraws when one does.
const LOOK_KEYS = ['overdueLabel', 'overdueColor', 'todayColor', 'upcomingColor', 'starColor', 'tagColor', 'defaultReminderTime'] as const satisfies readonly (keyof PrinceListsSettings)[];

export default class PrinceListsPlugin extends Plugin {
	settings: PrinceListsSettings = { ...DEFAULT_SETTINGS };
	private readonly archiveDelay = new ArchiveDelay(() => archiveDelayMs(this.settings.archiveDelayHours));
	private readonly overdueLook = new OverdueLook(() => ({ label: this.settings.overdueLabel, overdueColor: this.settings.overdueColor, todayColor: this.settings.todayColor, upcomingColor: this.settings.upcomingColor, starColor: this.settings.starColor, tagColor: this.settings.tagColor, defaultReminderTime: this.settings.defaultReminderTime, animateCards: this.settings.animateCards }));
	private calendarSync!: CalendarSyncEngine;
	private googleTokenManager!: GoogleTokenManager;
	private googleAuthFlow!: GoogleAuthFlow;
	private settingTab!: PrinceListsSettingTab;
	private newListRequests = 0;
	private readonly enqueueNewList = serialQueue((error) => {
		console.error('PrinceLists: could not create the list', error);
		new Notice("Couldn't create the list.");
	});

	override async onload() {
		await this.loadSettings();
		this.googleTokenManager = new GoogleTokenManager({ secrets: this.app.secretStorage });
		this.googleAuthFlow = new GoogleAuthFlow({
			secrets: this.app.secretStorage,
			tokenManager: this.googleTokenManager,
		});
		this.calendarSync = new CalendarSyncEngine({
			app: this.app,
			getDefaultHour: () => this.settings.defaultReminderTime,
			createProvider: () => {
				if (getCalendarProvider(this.app) === 'google') {
					if (!getGoogleRefreshToken(this.app)) return null;
					return createGoogleProvider(this.app, this.googleTokenManager);
				}
				const serverUrl = effectiveServerUrl(this.app);
				const username = getCalendarUsername(this.app);
				const password = getCalendarPassword(this.app);
				if (!serverUrl || !username || !password) return null;
				return new CalDavProvider({
					serverUrl,
					username,
					password,
				});
			},
			onLostRecord: (inspection) => askFirstSignInDiff(this.app, inspection.ops.length),
			onTurnOff: async ({ deleteCalendar, provider }) => {
				this.googleAuthFlow.cancel();
				if (provider === 'google') {
					await disconnectGoogleAccount({
						app: this.app,
						tokenManager: this.googleTokenManager,
						deleteCalendar,
						isDisposed: () => this.calendarSync.isDisposed(),
					});
				} else {
					this.googleTokenManager.clear();
				}
			},
		});
		this.settingTab = new PrinceListsSettingTab(this.app, this, this.overdueLook, this.calendarSync, {
			startSignIn: async () => {
				const { authUrl } = await this.googleAuthFlow.startSignIn();
				// '_external' keeps OAuth out of Obsidian's Web Viewer, whose webview drops obsidian:// redirects.
				window.open(authUrl, '_external');
			},
			cancelSignIn: () => this.googleAuthFlow.cancel(),
			clearTokens: () => {
				this.googleAuthFlow.cancel();
				this.googleTokenManager.clear();
			},
		});
		this.addSettingTab(this.settingTab);
		this.registerObsidianProtocolHandler(GOOGLE_AUTH_PROTOCOL_ACTION, (params) => {
			void completeGoogleAuthCallback({
				app: this.app,
				syncEngine: this.calendarSync,
				authFlow: this.googleAuthFlow,
				tokenManager: this.googleTokenManager,
				params,
				onPhase: (phase) => this.settingTab.setCalendarPhase(phase),
				onConnected: () => this.settingTab.notifyCalendarConnected(),
			});
		});
		this.registerView(
			VIEW_TYPE_LIST,
			(leaf) =>
				new PrinceListView(
					leaf,
					this.archiveDelay,
					this.overdueLook,
					() => this.settings,
					(path) => void this.calendarSync.syncFile(path),
					() => void this.newList(() => this.folderForNewLists()),
				),
		);
		this.registerView(VIEW_TYPE_SCHEDULE, (leaf) =>
			new ScheduleView(leaf, this.archiveDelay, this.overdueLook, () => this.settings.tagStrip, {
				byList: () => this.settings.groupScheduleByList,
				setByList: (on) => void this.groupScheduleByList(on),
			}),
		);
		this.registerView(VIEW_TYPE_LISTS, (leaf) => new ListsView(leaf));
		this.registerMarkdownCodeBlockProcessor('princelists', (source, el, ctx) =>
			ctx.addChild(new ListBlock(this.app, el, source, ctx.sourcePath, this.archiveDelay, this.overdueLook)),
		);
		registerAutoSwitch(this);
		registerCalendarEvents(this, this.calendarSync);

		this.addCommand({
			id: 'send-all-reminders-again',
			name: 'Sync all reminders now',
			checkCallback: (checking) => {
				if (!isCalendarEnabled(this.app)) return false;
				if (!checking) void this.calendarSync.sendAllAgain();
				return true;
			},
		});

		this.addCommand({
			id: 'new-list',
			name: 'Create new list',
			callback: () => void this.newList(() => this.folderForNewLists()),
		});
		this.addRibbonIcon(RIBBON_ICON, 'Create new list', () => void this.newList(() => this.folderForNewLists()));
		this.addCommand({
			id: 'open-schedule',
			name: 'Open schedule',
			callback: () => void openSchedule(this.app.workspace),
		});
		this.addCommand({
			id: 'open-lists',
			name: 'Open lists',
			callback: () => void openLists(this.app.workspace),
		});
		this.addCommand({
			id: 'create-schedule-note',
			name: 'Create schedule note',
			callback: () => void this.createScheduleNote(),
		});
		this.addCommand({
			id: 'toggle-gallery-view',
			name: 'Toggle gallery view',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(PrinceListView);
				if (!view || !isListText(view.text)) return false;
				if (!checking) toggleGalleryView(view);
				return true;
			},
		});
		this.addRibbonIcon(SCHEDULE_ICON, 'Open schedule', () => void openSchedule(this.app.workspace));
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (file instanceof TFolder) {
					menu.addItem((item) =>
						item
							.setTitle('New list')
							.setIcon(RIBBON_ICON)
							.setSection('action-primary')
							.onClick(() => void this.newList(() => file)),
					);
				} else if (file instanceof TFile && canTurnIntoList(this.app, file)) {
					menu.addItem((item) =>
						item
							.setTitle('Turn into list')
							.setIcon(RIBBON_ICON)
							.onClick(() => void turnIntoList(this, file)),
					);
				} else if (file instanceof TFile && canTurnIntoNote(this.app, file)) {
					menu.addItem((item) =>
						item
							.setTitle('Turn into note')
							.setIcon('file-text')
							.onClick(() => void turnIntoNote(this.app, file)),
					);
				}
			}),
		);
		this.addCommand({
			id: 'insert-embedded-list',
			name: 'Insert embedded list',
			editorCallback: (editor, ctx) => {
				openInsertEmbeddedList(this.app, editor, ctx.file?.path ?? '');
			},
		});
		this.addCommand({
			id: 'turn-into-list',
			name: 'Turn into list',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file || !canTurnIntoList(this.app, view.file) || isListText(view.getViewData())) return false;
				if (!checking) void turnIntoList(this, view.file);
				return true;
			},
		});
		this.addCommand({
			id: 'turn-into-note',
			name: 'Turn into note',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveViewOfType(FileView)?.file;
				if (!file || !canTurnIntoNote(this.app, file)) return false;
				if (!checking) void turnIntoNote(this.app, file);
				return true;
			},
		});

		// "Open as list" reads getViewData, the editor's text, here and in `file-menu` below. Saves
		// wait 2 seconds, so the inherited `data` may still hold a frontmatter the user just deleted.
		this.addCommand({
			id: 'open-as-list',
			name: 'Open as list',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file || !isListText(view.getViewData())) return false;
				if (!checking) void openAsList(view.leaf, view.file);
				return true;
			},
		});
		this.addCommand({
			id: 'open-as-schedule',
			name: 'Open as schedule',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file || !isScheduleText(view.getViewData())) return false;
				if (!checking) void openAsSchedule(view.leaf, view.file);
				return true;
			},
		});
		// On mobile, where Cmd+F needs a keyboard. The Schedule's filter too, so one hotkey filters in both.
		this.addCommand({
			id: 'find-in-list',
			name: 'Filter list',
			checkCallback: (checking) => {
				const { workspace } = this.app;
				const schedule = workspace.getActiveViewOfType(ScheduleView);
				const list = workspace.getActiveViewOfType(PrinceListView);
				const view = (schedule && !schedule.isScheduleSuspended() ? schedule : null) ?? (list?.file && isListText(list.text) ? list : null);
				if (!view) return false;
				if (!checking) openFilter(view);
				return true;
			},
		});
		this.addCommand({
			id: 'open-as-markdown',
			name: 'Open as Markdown',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(PrinceListView) ?? this.app.workspace.getActiveViewOfType(ScheduleView);
				if (!view?.file) return false;
				if (!checking) void openAsMarkdown(view.leaf, view.file);
				return true;
			},
		});
		this.addCommand({
			id: 'edit-table-in-markdown',
			name: 'Edit table in Markdown',
			checkCallback: (checking) => {
				const doc = this.app.workspace.getMostRecentLeaf()?.view.containerEl.doc ?? activeDocument;
				if (!canEditActiveTableAsMarkdown(doc)) return false;
				if (!checking) editActiveTableAsMarkdown(doc);
				return true;
			},
		});

		// The list and Schedule views add "Open as Markdown" in their own onPaneMenu. `file-menu` also fires for
		// links and the file explorer, so only the pane's own file counts.
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file, _source, leaf) => {
				const view = leaf?.view;
				if (!(view instanceof MarkdownView) || !view.file || view.file !== file) return;
				const text = view.getViewData();
				const paneFile = view.file;
				if (isListText(text)) {
					menu.addItem((item) =>
						item
							.setTitle('Open as list')
							.setIcon(RIBBON_ICON)
							.onClick(() => void openAsList(view.leaf, paneFile)),
					);
				} else if (isScheduleText(text)) {
					menu.addItem((item) =>
						item
							.setTitle('Open as schedule')
							.setIcon(SCHEDULE_ICON)
							.onClick(() => void openAsSchedule(view.leaf, paneFile)),
					);
				}
			}),
		);
	}

	override onunload() {
		this.googleAuthFlow?.cancel();
		this.googleTokenManager?.clear();
		this.calendarSync?.dispose();
	}

	override onUserEnable() {
		void addScheduleTab(this.app.workspace);
	}

	override async onExternalSettingsChange() {
		const before = this.archiveDelay.ms;
		const { floatingAddButton, tagStrip, groupScheduleByList } = this.settings;
		const look = LOOK_KEYS.map((key) => this.settings[key]);
		await this.loadSettings();
		if (this.archiveDelay.ms !== before) this.archiveDelay.changed();
		if (this.settings.floatingAddButton !== floatingAddButton) this.syncAddButtons();
		else this.syncListButtons();
		if (this.settings.tagStrip !== tagStrip) this.followTagStripModeInViews();
		if (this.settings.groupScheduleByList !== groupScheduleByList) this.renderSchedules();
		if (LOOK_KEYS.some((key, at) => this.settings[key] !== look[at])) this.overdueLook.changed();
	}

	/** Called by the settings tab after it saves `key`. */
	settingChanged(key: keyof PrinceListsSettings): void {
		if (key === 'archiveDelayHours') this.archiveDelay.changed();
		if (key === 'showScheduleButton') this.syncListButtons();
		if (key === 'floatingAddButton') this.syncAddButtons();
		if (key === 'tagStrip') this.followTagStripModeInViews();
		if (key === 'defaultReminderTime') void this.calendarSync.syncAll({ forceDefaultHour: true });
		if (LOOK_KEYS.some((each) => each === key)) this.overdueLook.changed();
	}

	private listViews(): PrinceListView[] {
		return this.app.workspace.getLeavesOfType(VIEW_TYPE_LIST).flatMap((leaf) => (leaf.view instanceof PrinceListView ? [leaf.view] : []));
	}

	private syncListButtons(): void {
		for (const view of this.listViews()) syncButtons(view);
	}

	private syncAddButtons(): void {
		for (const view of this.listViews()) syncAddButtons(view);
	}

	private scheduleViews(): ScheduleView[] {
		return this.app.workspace.getLeavesOfType(VIEW_TYPE_SCHEDULE).flatMap((leaf) => (leaf.view instanceof ScheduleView ? [leaf.view] : []));
	}

	private followTagStripModeInViews(): void {
		for (const view of this.listViews()) followTagStripMode(view);
		for (const view of this.scheduleViews()) {
			if (!view.isScheduleSuspended()) followTagStripMode(view);
		}
	}

	private renderSchedules(): void {
		for (const view of this.scheduleViews()) {
			if (!view.isScheduleSuspended()) view.render();
		}
	}

	private async groupScheduleByList(on: boolean): Promise<void> {
		this.settings.groupScheduleByList = on;
		this.renderSchedules();
		await this.saveData(this.settings);
	}

	private async loadSettings(): Promise<void> {
		const stored = (await this.loadData()) as Partial<PrinceListsSettings> | null;
		this.settings = {
			...DEFAULT_SETTINGS,
			...stored,
			archiveDelayHours: archiveDelayHoursOf(stored?.archiveDelayHours),
			floatingAddButton: buttonPlatformsOf(stored?.floatingAddButton, DEFAULT_SETTINGS.floatingAddButton),
			tagStrip: tagStripModeOf(stored?.tagStrip),
			overdueLabel: overdueLabelOf(stored?.overdueLabel),
			overdueColor: themeColorOf(stored?.overdueColor, DEFAULT_OVERDUE_COLOR),
			todayColor: themeColorOf(stored?.todayColor, DEFAULT_TODAY_COLOR),
			upcomingColor: themeColorOf(stored?.upcomingColor, DEFAULT_UPCOMING_COLOR),
			starColor: themeColorOf(stored?.starColor, DEFAULT_STAR_COLOR),
			tagColor: tagColorOf(stored?.tagColor),
			defaultReminderTime: reminderTimeOf(stored?.defaultReminderTime),
			groupScheduleByList: groupByListOf(stored?.groupScheduleByList),
			animateCards: typeof stored?.animateCards === 'boolean' ? stored.animateCards : DEFAULT_SETTINGS.animateCards,
		};
	}

	private async folderForNewLists(): Promise<TFolder> {
		if (!this.settings.newListFolder.trim()) return this.app.fileManager.getNewFileParent(this.app.workspace.getActiveFile()?.path ?? '');
		const path = normalizePath(this.settings.newListFolder);
		return this.app.vault.getFolderByPath(path) ?? (await this.app.vault.createFolder(path));
	}

	// One at a time: overlapping runs pick the same name, and vault.create then returns the first run's file.
	private newList(folder: () => TFolder | Promise<TFolder>): Promise<void> {
		const request = ++this.newListRequests;
		return this.enqueueNewList(async () => {
			const file = await createList(this.app, await folder());
			if (request === this.newListRequests) await openNewList(this.app, file);
		});
	}

	createScheduleNote(): Promise<void> {
		const request = ++this.newListRequests;
		return this.enqueueNewList(async () => {
			const file = await createScheduleNote(this.app, await this.folderForNewLists());
			if (request === this.newListRequests) await openNewScheduleNote(this.app, file);
		});
	}
}
