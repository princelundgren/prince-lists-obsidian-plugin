import { type App, getLanguage, PluginSettingTab, type Plugin, type SettingDefinitionItem } from 'obsidian';
import { type ArchiveDelayHours, DEFAULT_ARCHIVE_DELAY_HOURS } from '../core/archive';
import type { ButtonPlatforms } from '../core/button-platforms';
import { DEFAULT_OVERDUE_COLOR, DEFAULT_TODAY_COLOR, DEFAULT_UPCOMING_COLOR } from '../core/day-color';
import { DEFAULT_OVERDUE_LABEL, type OverdueLabel } from '../core/overdue';
import { DEFAULT_REMINDER_TIME, formatTime, REMINDER_TIMES } from '../core/reminder';
import { DEFAULT_GROUP_BY_LIST } from '../core/schedule';
import { withDefaultOption } from '../core/setting-options';
import { DEFAULT_STAR_COLOR } from '../core/star';
import { DEFAULT_TAG_COLOR, type TagColor } from '../core/tag-color';
import { DEFAULT_TAG_STRIP_MODE, type TagStripMode } from '../core/tag-strip-mode';
import type { ThemeColor } from '../core/theme-color';
import { drawSettingsPreview } from '../view/settings-preview';
import {
	calendarSettingItems,
	clearEditing,
	getCalendarControlValue,
	isCalendarControlKey,
	setCalendarControlValue,
	type CalendarSettingsState,
	type GoogleSettingsAuth,
} from './calendar-settings';
import type { CalendarSyncEngine } from './calendar-sync';
import { openLists } from './open-lists';
import { openSchedule } from './open-schedule';
import type { OverdueLook } from './overdue-look';

export interface PrinceListsSettings {
	/** The folder "Create new list" puts a list in; empty means where Obsidian puts new notes. */
	newListFolder: string;
	/** How long after its tick a done item is archived, in hours, as the dropdown stores it. */
	archiveDelayHours: ArchiveDelayHours;
	/** What an overdue item's day says. */
	overdueLabel: OverdueLabel;
	/** The theme color of an overdue item's day. */
	overdueColor: ThemeColor;
	/** The theme color of the day of an open item due today. */
	todayColor: ThemeColor;
	/** The theme color of the day of an open item due after today. */
	upcomingColor: ThemeColor;
	/** The theme color of an item's star. */
	starColor: ThemeColor;
	/** The color style of tags on rows, in the strip, on open cards and in tag menus. */
	tagColor: TagColor;
	/** The time Add time starts at, and the time shown for a reminder with only a date, as `HH:mm`. */
	defaultReminderTime: string;
	/** Whether a list's header shows the "Open schedule" button. */
	showScheduleButton: boolean;
	/** Where a list shows the round "+" at its bottom right. */
	floatingAddButton: ButtonPlatforms;
	/** Whether a list and the Schedule show their tag strip always, or only while the filter field is open. */
	tagStrip: TagStripMode;
	/** Whether the Schedule splits each day by list, as its title row's button last left it. */
	groupScheduleByList: boolean;
	/** Whether item cards animate when opening and closing. */
	animateCards: boolean;
}

export const DEFAULT_SETTINGS: PrinceListsSettings = {
	newListFolder: '',
	archiveDelayHours: DEFAULT_ARCHIVE_DELAY_HOURS,
	overdueLabel: DEFAULT_OVERDUE_LABEL,
	overdueColor: DEFAULT_OVERDUE_COLOR,
	todayColor: DEFAULT_TODAY_COLOR,
	upcomingColor: DEFAULT_UPCOMING_COLOR,
	starColor: DEFAULT_STAR_COLOR,
	tagColor: DEFAULT_TAG_COLOR,
	defaultReminderTime: DEFAULT_REMINDER_TIME,
	showScheduleButton: false,
	floatingAddButton: 'both',
	tagStrip: DEFAULT_TAG_STRIP_MODE,
	groupScheduleByList: DEFAULT_GROUP_BY_LIST,
	animateCards: true,
};

const ARCHIVE_DELAY_NAMES: Record<ArchiveDelayHours, string> = {
	'0': 'At once',
	'1': '1 hour',
	'12': '12 hours',
	'24': '1 day',
	'48': '2 days',
	'168': '1 week',
};

const OVERDUE_LABEL_NAMES: Record<OverdueLabel, string> = {
	'yesterday-or-date': 'Yesterday or the date',
	overdue: 'Overdue',
	today: 'Today',
};

const THEME_COLOR_NAMES: Record<ThemeColor, string> = {
	none: 'None',
	red: 'Red',
	orange: 'Orange',
	yellow: 'Yellow',
	green: 'Green',
	cyan: 'Cyan',
	blue: 'Blue',
	purple: 'Purple',
	pink: 'Pink',
};

const TAG_COLOR_NAMES: Record<TagColor, string> = {
	none: 'None',
	obsidian: 'Obsidian',
	red: 'Red',
	orange: 'Orange',
	yellow: 'Yellow',
	green: 'Green',
	cyan: 'Cyan',
	blue: 'Blue',
	purple: 'Purple',
	pink: 'Pink',
};

const BUTTON_PLATFORM_NAMES: Record<ButtonPlatforms, string> = {
	both: 'Desktop and mobile',
	desktop: 'Desktop only',
	mobile: 'Mobile only',
	off: 'Off',
};

const TAG_STRIP_NAMES: Record<TagStripMode, string> = {
	always: 'Always',
	filtering: 'While filtering',
};

type SettingsHost = Plugin & {
	settings: PrinceListsSettings;
	settingChanged(key: keyof PrinceListsSettings): void;
	createScheduleNote(): Promise<void>;
};

/** PrinceLists' page in Obsidian's settings. Obsidian saves a control's value to `data.json` itself. */
export class PrinceListsSettingTab extends PluginSettingTab {
	private readonly calendarState: CalendarSettingsState = { editingAccount: false };

	constructor(
		app: App,
		private readonly host: SettingsHost,
		private readonly overdueLook: OverdueLook,
		private readonly calendarSync: CalendarSyncEngine,
		private readonly googleAuth?: GoogleSettingsAuth,
	) {
		super(app, host);
	}

	override hide(): void {
		if (!this.calendarState.busyAction) clearEditing(this.calendarState);
		this.calendarState.redraw = undefined;
		this.calendarState.flushPassword = undefined;
		super.hide();
	}

	/** Updates live Calendar sync progress text/buttons during out-of-band Google OAuth steps. */
	setCalendarPhase(phase: 'connecting' | 'syncing' | 'idle'): void {
		if (phase === 'idle') {
			if (
				this.calendarState.busyAction === 'waiting-google'
				|| this.calendarState.busyAction === 'connecting-google'
				|| this.calendarState.busyAction === 'syncing-google'
			) {
				this.calendarState.busyAction = undefined;
			}
		} else {
			this.calendarState.editingAccount = true;
			this.calendarState.selectedProvider = 'google';
			this.calendarState.busyAction = phase === 'connecting' ? 'connecting-google' : 'syncing-google';
		}
		if (!this.containerEl.isConnected) return;
		if (this.calendarState.redraw) this.calendarState.redraw();
		else this.update();
	}

	/** Refreshes the Calendar sync section after an out-of-band Google OAuth callback completes. */
	notifyCalendarConnected(): void {
		clearEditing(this.calendarState);
		if (!this.containerEl.isConnected) return;
		if (this.calendarState.redraw) this.calendarState.redraw();
		else this.update();
	}

	override getControlValue(key: string): unknown {
		if (isCalendarControlKey(key)) return getCalendarControlValue(this.app, key, this.calendarState);
		return super.getControlValue(key);
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		if (isCalendarControlKey(key)) {
			await setCalendarControlValue(this.app, this.calendarSync, key, value, () => {
				if (this.containerEl.isConnected) this.update();
			}, this.calendarState);
			return;
		}
		await super.setControlValue(key, value);
		this.host.settingChanged(key as keyof PrinceListsSettings);
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: 'group',
				heading: 'Lists',
				items: [
					{
						name: 'Folder for new lists',
						desc: 'Where "Create new list" puts a list. Leave empty to use Obsidian\'s location for new notes.',
						control: { type: 'folder', key: 'newListFolder', defaultValue: DEFAULT_SETTINGS.newListFolder },
					},
					{
						name: 'Hide ticked items after',
						desc: 'How long a ticked item stays in its list. One ticked on a day with no time counts from the end of that day.',
						control: { type: 'dropdown', key: 'archiveDelayHours', defaultValue: DEFAULT_SETTINGS.archiveDelayHours, options: withDefaultOption(ARCHIVE_DELAY_NAMES, DEFAULT_SETTINGS.archiveDelayHours) },
					},
					{
						name: 'Add button',
						desc: "The round + at a list's bottom right.",
						aliases: ['Floating add button'],
						control: { type: 'dropdown', key: 'floatingAddButton', defaultValue: DEFAULT_SETTINGS.floatingAddButton, options: withDefaultOption(BUTTON_PLATFORM_NAMES, DEFAULT_SETTINGS.floatingAddButton) },
					},
					{
						name: 'Tag strip',
						desc: 'The row of tags to filter by, in lists and the Schedule.',
						control: { type: 'dropdown', key: 'tagStrip', defaultValue: DEFAULT_SETTINGS.tagStrip, options: withDefaultOption(TAG_STRIP_NAMES, DEFAULT_SETTINGS.tagStrip) },
					},
					{
						name: 'Lists in sidebar',
						desc: 'Adds a tab to the left sidebar that names every list. On desktop, drop items on a name to move them there.',
						aliases: ['Lists tab'],
						render: (setting) => {
							setting.addButton((button) => button.setButtonText('Add to sidebar').onClick(() => void openLists(this.app.workspace)));
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Schedule',
				items: [
					{
						name: 'Schedule button in lists',
						desc: "A button in each list's header that opens the Schedule.",
						aliases: ['Show Schedule button'],
						control: { type: 'toggle', key: 'showScheduleButton', defaultValue: DEFAULT_SETTINGS.showScheduleButton },
					},
					{
						name: 'Schedule in sidebar',
						desc: 'Puts the Schedule back in the right sidebar if you closed it.',
						aliases: ['Schedule tab'],
						render: (setting) => {
							setting.addButton((button) => button.setButtonText('Add to sidebar').onClick(() => void openSchedule(this.app.workspace)));
						},
					},
					{
						name: 'Schedule note',
						desc: 'Creates a note that opens as the Schedule, so you can bookmark it or keep it with your lists.',
						aliases: ['Create schedule note'],
						render: (setting) => {
							setting.addButton((button) => button.setButtonText('Create note').onClick(() => void this.host.createScheduleNote()));
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Calendar sync',
				items: [
					{
						name: 'Default time',
						desc: 'The time Add time starts at, and the time date-only items get in your calendar.',
						aliases: ['Default reminder time'],
						control: {
							type: 'dropdown',
							key: 'defaultReminderTime',
							defaultValue: DEFAULT_SETTINGS.defaultReminderTime,
							options: withDefaultOption(Object.fromEntries(REMINDER_TIMES.map((time) => [time, formatTime(time, getLanguage())])), DEFAULT_SETTINGS.defaultReminderTime),
						},
					},
					...calendarSettingItems(this.app, this.calendarSync, () => {
						if (this.containerEl.isConnected) this.update();
					}, this.calendarState, this.googleAuth),
				],
			},
			{
				type: 'group',
				heading: 'Appearance',
				items: [
					{
						name: 'Preview',
						desc: 'Colors come from your theme.',
						searchable: false,
						render: (setting) => {
							setting.settingEl.addClass('princelists-settings-preview');
							const previewEl = setting.settingEl.createDiv({ cls: 'princelists-settings-preview-rows' });
							const draw = () => drawSettingsPreview(previewEl, this.overdueLook.style, new Date());
							draw();
							const ref = this.overdueLook.onChange(draw);
							return () => {
								this.overdueLook.offref(ref);
								previewEl.remove();
							};
						},
					},
					{
						name: 'Overdue label',
						desc: 'What the date says once an unticked item is past due.',
						aliases: ['Overdue dates show'],
						control: { type: 'dropdown', key: 'overdueLabel', defaultValue: DEFAULT_SETTINGS.overdueLabel, options: withDefaultOption(OVERDUE_LABEL_NAMES, DEFAULT_SETTINGS.overdueLabel) },
					},
					{
						name: 'Overdue color',
						desc: "The date of an item that's past due.",
						aliases: ['Overdue date color'],
						control: { type: 'dropdown', key: 'overdueColor', defaultValue: DEFAULT_SETTINGS.overdueColor, options: withDefaultOption(THEME_COLOR_NAMES, DEFAULT_SETTINGS.overdueColor) },
					},
					{
						name: 'Today color',
						desc: 'The date of an item due today.',
						aliases: ['Today date color'],
						control: { type: 'dropdown', key: 'todayColor', defaultValue: DEFAULT_SETTINGS.todayColor, options: withDefaultOption(THEME_COLOR_NAMES, DEFAULT_SETTINGS.todayColor) },
					},
					{
						name: 'Upcoming color',
						desc: 'The date of an item due after today.',
						control: { type: 'dropdown', key: 'upcomingColor', defaultValue: DEFAULT_SETTINGS.upcomingColor, options: withDefaultOption(THEME_COLOR_NAMES, DEFAULT_SETTINGS.upcomingColor) },
					},
					{
						name: 'Star color',
						desc: "A starred item's star.",
						control: { type: 'dropdown', key: 'starColor', defaultValue: DEFAULT_SETTINGS.starColor, options: withDefaultOption(THEME_COLOR_NAMES, DEFAULT_SETTINGS.starColor) },
					},
					{
						name: 'Tag color',
						desc: 'Tags on rows, in the tag strip, on open cards and in tag menus.',
						control: { type: 'dropdown', key: 'tagColor', defaultValue: DEFAULT_SETTINGS.tagColor, options: withDefaultOption(TAG_COLOR_NAMES, DEFAULT_SETTINGS.tagColor) },
					},
					{
						name: 'Card animations',
						desc: 'Animate cards when opening and closing. Always off when your system asks for reduced motion.',
						control: { type: 'toggle', key: 'animateCards', defaultValue: DEFAULT_SETTINGS.animateCards },
					},
				],
			},
		];
	}
}
