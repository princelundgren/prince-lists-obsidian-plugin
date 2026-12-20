// Heading anchor and link validation rules for the docs check.
import { dirname, join, normalize } from 'node:path/posix';
import { proseLines, scanProseLinks, stripInlineLinks, withoutCodeSpans } from './docs-markdown.mjs';

function stripHtmlTags(text) {
	let out = '';
	for (let i = 0; i < text.length; i++) {
		if (text[i] === '<') {
			const close = text.indexOf('>', i + 1);
			if (close === -1) {
				return out + text.slice(i);
			}
			i = close;
			continue;
		}
		out += text[i];
	}
	return out;
}

// GitHub's rule, as github-slugger implements it: strip the markup, lowercase, drop everything but
// letters, marks, digits, underscores, hyphens and spaces, then turn each space into a hyphen.
export function headingSlug(heading) {
	return stripHtmlTags(stripInlineLinks(heading))
		.replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
		.trim()
		.toLowerCase()
		.replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\- ]/gu, '')
		.replace(/ /g, '-');
}

export function headingAnchors(markdown) {
	const counts = new Map();
	const anchors = new Set();
	for (const [, line] of proseLines(markdown)) {
		const heading = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
		if (!heading) {
			continue;
		}
		const base = headingSlug(heading[1] ?? '');
		let anchor = base;
		while (counts.has(anchor)) {
			counts.set(base, counts.get(base) + 1);
			anchor = `${base}-${counts.get(base)}`;
		}
		counts.set(anchor, 0);
		anchors.add(anchor);
	}
	return anchors;
}

// The link's target path from the repo root, and its fragment, or null when it has none.
function resolveLink(from, rawTarget) {
	const hashAt = rawTarget.indexOf('#');
	const pathPart = (hashAt === -1 ? rawTarget : rawTarget.slice(0, hashAt)).replace(/\?.*/, '');
	const fragment = hashAt === -1 ? null : decodeURIComponent(rawTarget.slice(hashAt + 1));
	const decoded = decodeURIComponent(pathPart);
	if (decoded === '') {
		return { target: from, fragment };
	}
	const joined = decoded.startsWith('/') ? decoded.slice(1) || '.' : join(dirname(from), decoded);
	return { target: normalize(joined).replace(/(.)\/$/, '$1'), fragment };
}

// docs maps each checked Markdown path to its text; files holds every path in the repo.
export function checkLinks(docs, files) {
	const findings = [];
	const anchorCache = new Map();
	const anchorsOf = (path) => {
		if (!anchorCache.has(path)) {
			anchorCache.set(path, headingAnchors(docs.get(path)));
		}
		return anchorCache.get(path);
	};
	const exists = (path) => path === '.' || files.has(path) || [...files].some((p) => p.startsWith(`${path}/`));

	for (const [path, text] of docs) {
		for (const { index, refDest, links } of scanProseLinks(text)) {
			const targets = refDest ? [refDest.target] : links.map((link) => link.target);
			for (const rawTarget of targets) {
				if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(rawTarget)) {
					continue;
				}
				const report = (problem) => findings.push({
					path,
					line: index + 1,
					message: `broken link "${rawTarget}": ${problem}`,
				});
				let link;
				try {
					link = resolveLink(path, rawTarget);
				} catch (error) {
					if (!(error instanceof URIError)) {
						throw error;
					}
					report('bad percent-encoding');
					continue;
				}
				const { target, fragment } = link;
				if (!exists(target)) {
					report(`no file ${target}`);
				} else if (fragment && docs.has(target) && !anchorsOf(target).has(fragment)) {
					report(`no heading #${fragment} in ${target}`);
				}
			}
		}
	}
	return findings;
}

// Owner and repo match in any case, as GitHub serves them; checkRawLinks checks the branch exactly.
const RAW_LINK = /https:\/\/raw\.githubusercontent\.com\/princelundgren\/prince-lists-obsidian-plugin\/((?:refs\/heads\/)?main)\/([^\s"'<>)?#]*[^\s"'<>)?#.,;:!])/gi;

// Reports raw.githubusercontent.com links to this repo's main whose file isn't in files; checkLinks skips URLs.
export function checkRawLinks(docs, files) {
	const findings = [];
	for (const [path, text] of docs) {
		for (const [index, line] of proseLines(text)) {
			for (const [url, branch, encoded] of withoutCodeSpans(line).matchAll(RAW_LINK)) {
				if (branch !== 'main' && branch !== 'refs/heads/main') {
					continue;
				}
				const report = (problem) => findings.push({
					path,
					line: index + 1,
					message: `broken link "${url}": ${problem}`,
				});
				let target;
				try {
					target = decodeURIComponent(encoded);
				} catch (error) {
					if (!(error instanceof URIError)) {
						throw error;
					}
					report('bad percent-encoding');
					continue;
				}
				if (!files.has(target)) {
					report(`no file ${target}`);
				}
			}
		}
	}
	return findings;
}
