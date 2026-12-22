import type { App, TFile } from 'obsidian';
import { isMarkerValue } from '../core/frontmatter';

/** Every PrinceLists note in the vault by the metadata cache, by name and then path. */
export function allLists(app: App): TFile[] {
	const files = app?.vault?.getMarkdownFiles?.() ?? [];
	return files
		.filter((file) => isMarkerValue(app.metadataCache?.getFileCache(file)?.frontmatter))
		.sort((a, b) => a.basename.localeCompare(b.basename) || a.path.localeCompare(b.path));
}

/** A name for each of `lists`, with its folder where another of them has the same name. */
export function listLabels(lists: readonly TFile[]): (file: TFile) => string {
	const counts = new Map<string, number>();
	for (const file of lists) counts.set(file.basename, (counts.get(file.basename) ?? 0) + 1);
	const duplicateNames = new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([name]) => name));
	return (file: TFile) => {
		const folder = file.parent?.path;
		return duplicateNames.has(file.basename) && folder && folder !== '/' ? `${file.basename} (${folder})` : file.basename;
	};
}
