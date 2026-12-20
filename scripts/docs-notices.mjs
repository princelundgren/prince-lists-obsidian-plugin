// Validates npm package notice headers in THIRD_PARTY_NOTICES against package-lock.json.
import { LINE_BREAK } from './docs-markdown.mjs';

const BANNER = /^[ \t]*={3,}[ \t]*$/;
const HEADER = /^(\S+)\s+(\S+)\s+\((https?:\/\/[^)\s]+)\)$/i;
const HAS_NPM_URL = /\bnpmjs\.(?:com|org)\b/i;
const NPM_PACKAGE_URL = /^https?:\/\/(?:www\.)?npmjs\.(?:com|org)\/package\/(@[^/?#\s]+\/[^/?#\s]+|[^@/?#\s][^/?#\s]*)\/?$/i;

function findRuntimeVersions(packages, slug) {
	const topKey = `node_modules/${slug}`;
	const suffix = `/node_modules/${slug}`;
	const versions = new Set();
	for (const [key, entry] of Object.entries(packages)) {
		if (
			(key === topKey || key.endsWith(suffix))
			&& !entry?.dev
			&& !entry?.devOptional
			&& typeof entry?.version === 'string'
		) {
			versions.add(entry.version);
		}
	}
	return [...versions].sort();
}

// Checks each bannered npm notice header against runtime entries in package-lock.json.
export function checkThirdPartyNotices(text, lock, path = 'THIRD_PARTY_NOTICES') {
	const findings = [];
	const packages = lock?.packages && typeof lock.packages === 'object' ? lock.packages : {};
	const lines = text.split(LINE_BREAK);
	for (let i = 1; i < lines.length - 1; i++) {
		if (!BANNER.test(lines[i - 1]) || !BANNER.test(lines[i + 1])) {
			continue;
		}
		const header = lines[i].trim();
		if (!HAS_NPM_URL.test(header)) {
			continue;
		}
		const match = HEADER.exec(header);
		const slug = match ? NPM_PACKAGE_URL.exec(match[3])?.[1] : null;
		if (!match || !slug) {
			findings.push({
				path,
				line: i + 1,
				message: `malformed npm notice header "${header}": expected "<package> <version> (https://www.npmjs.com/package/<package>)"`,
			});
			continue;
		}
		const [, name, version] = match;
		if (name !== slug) {
			findings.push({
				path,
				line: i + 1,
				message: `notice package "${name}" does not match npm URL package "${slug}"`,
			});
			continue;
		}
		const versions = findRuntimeVersions(packages, slug);
		if (versions.length === 0) {
			findings.push({
				path,
				line: i + 1,
				message: `${slug} is not a runtime dependency in package-lock.json`,
			});
		} else if (!versions.includes(version)) {
			findings.push({
				path,
				line: i + 1,
				message: `${slug} is listed as ${version}, but package-lock.json has ${versions.join(', ')}`,
			});
		}
	}
	return findings;
}
