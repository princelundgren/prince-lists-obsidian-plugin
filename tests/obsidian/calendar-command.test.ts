// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest';
import type { App, Command, PluginManifest } from 'obsidian';

const commands: Command[] = [];

vi.mock('obsidian', () => {
	class Component {}
	class Events {}
	class Modal {}
	class FuzzySuggestModal {}
	class AbstractInputSuggest {}
	class FileView {}
	class ItemView {}
	class TextFileView extends FileView {}
	class MarkdownView extends FileView {}
	class MarkdownRenderChild extends Component {}
	class PluginSettingTab {}
	class Notice {}
	class TFile {}
	class TFolder {}
	class Plugin extends Component {
		app: App;
		manifest: PluginManifest;
		constructor(app: App, manifest: PluginManifest) {
			super();
			this.app = app;
			this.manifest = manifest;
		}
		loadData = vi.fn(async () => null);
		saveData = vi.fn(async () => {});
		addSettingTab = vi.fn();
		registerObsidianProtocolHandler = vi.fn();
		registerView = vi.fn();
		registerMarkdownCodeBlockProcessor = vi.fn();
		registerEvent = vi.fn();
		registerDomEvent = vi.fn();
		addRibbonIcon = vi.fn();
		addCommand = vi.fn((command: Command) => {
			commands.push(command);
			return command;
		});
	}
	return {
		AbstractInputSuggest,
		Component,
		Events,
		FileView,
		FuzzySuggestModal,
		ItemView,
		MarkdownRenderChild,
		MarkdownView,
		Modal,
		Notice,
		Platform: { isDesktop: true, isMobile: false, isPhone: false, isTablet: false },
		Plugin,
		PluginSettingTab,
		TFile,
		TFolder,
		TextFileView,
		debounce: (fn: (...args: unknown[]) => unknown) => fn,
		normalizePath: (path: string) => path,
	};
});

const { default: PrinceListsPlugin } = await import('../../src/main');
const { setCalendarEnabled } = await import('../../src/obsidian/calendar-store');
const { CalendarSyncEngine } = await import('../../src/obsidian/calendar-sync');

describe('send-all-reminders-again command', () => {
	let app: App;
	let sendAllSpy: MockInstance<() => Promise<void>>;
	let plugin: InstanceType<typeof PrinceListsPlugin>;

	beforeEach(async () => {
		commands.length = 0;
		const storage = new Map<string, unknown>();
		vi.stubGlobal('activeDocument', document);
		sendAllSpy = vi.spyOn(CalendarSyncEngine.prototype, 'sendAllAgain').mockResolvedValue(undefined);
		app = {
			loadLocalStorage: (key: string) => (storage.has(key) ? storage.get(key) : null),
			saveLocalStorage: (key: string, value: unknown) => {
				if (value === null) storage.delete(key);
				else storage.set(key, value);
			},
			secretStorage: {
				getSecret: () => null,
				setSecret: () => {},
			},
			workspace: {
				on: vi.fn(),
				onLayoutReady: vi.fn(),
			},
			metadataCache: {
				on: vi.fn(),
			},
			vault: {
				on: vi.fn(),
			},
		} as unknown as App;
		plugin = new PrinceListsPlugin(app, { id: 'princelists', name: 'PrinceLists', version: '0.0.0' } as PluginManifest);
		await plugin.onload();
	});

	afterEach(() => {
		plugin.onunload();
		sendAllSpy.mockRestore();
		vi.unstubAllGlobals();
	});

	test('registers the Lists tab and its command, whose IDs never change', () => {
		expect(Reflect.get(plugin, 'registerView')).toHaveBeenCalledWith('princelists-lists', expect.any(Function));
		expect(commands.find((each) => each.id === 'open-lists')?.name).toBe('Open lists');
	});

	test('registers Sync all reminders now with checkCallback that hides when calendar sync is off', () => {
		const cmd = commands.find((each) => each.id === 'send-all-reminders-again');
		expect(cmd).toBeDefined();
		expect(cmd?.name).toBe('Sync all reminders now');
		expect(cmd?.callback).toBeUndefined();
		expect(cmd?.checkCallback).toBeTypeOf('function');

		// Off by default (unset in localStorage)
		expect(cmd?.checkCallback?.(true)).toBe(false);
		expect(cmd?.checkCallback?.(false)).toBe(false);
		expect(sendAllSpy).not.toHaveBeenCalled();

		// Explicitly false
		setCalendarEnabled(app, false);
		expect(cmd?.checkCallback?.(true)).toBe(false);
		expect(cmd?.checkCallback?.(false)).toBe(false);
		expect(sendAllSpy).not.toHaveBeenCalled();

		// Enabled: checking returns true without triggering sync
		setCalendarEnabled(app, true);
		expect(cmd?.checkCallback?.(true)).toBe(true);
		expect(sendAllSpy).not.toHaveBeenCalled();

		// Enabled: executing returns true and calls sendAllAgain
		expect(cmd?.checkCallback?.(false)).toBe(true);
		expect(sendAllSpy).toHaveBeenCalledTimes(1);

		// Turned off again: immediately hidden and executing is a no-op
		setCalendarEnabled(app, false);
		expect(cmd?.checkCallback?.(true)).toBe(false);
		expect(cmd?.checkCallback?.(false)).toBe(false);
		expect(sendAllSpy).toHaveBeenCalledTimes(1);
	});
});
