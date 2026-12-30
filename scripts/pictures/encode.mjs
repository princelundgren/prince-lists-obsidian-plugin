// Encodes the scenes' PNGs: stills as lossless WebP, recordings as GIFs and WebMs.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The GIFs' frames are timed in ticks of 1/25 s, and ffmpeg drops frames that land on the same tick.
const GIF_RATE = 25;
const SHORTEST_FRAME_MS = 1000 / GIF_RATE;

function run(tool, args) {
	try {
		execFileSync(tool, args, { stdio: ['ignore', 'ignore', 'pipe'] });
	} catch (error) {
		if (error.code === 'ENOENT') throw new Error(`${tool} isn't installed, and the pictures need it.`);
		throw new Error(`${tool} failed: ${error.stderr?.toString().trim() || error.message}`);
	}
}

/** Writes the PNG `png` to `out` as lossless WebP, keeping no metadata. */
export function toWebp(png, out) {
	run('cwebp', ['-quiet', '-lossless', '-z', '9', png, '-o', out]);
}

/**
 * Returns the frames with any shorter than `shortestMs` joined into the next, which keeps its
 * picture and takes their time. The last frame stays, however short.
 */
export function mergeShortFrames(frames, shortestMs) {
	const merged = [];
	let carriedMs = 0;
	frames.forEach(({ file, ms }, index) => {
		const lastingMs = carriedMs + ms;
		if (lastingMs < shortestMs && index < frames.length - 1) {
			carriedMs = lastingMs;
			return;
		}
		merged.push({ file, ms: lastingMs });
		carriedMs = 0;
	});
	return merged;
}

/**
 * Returns the ffmpeg filter that cuts a frame of the `screen` down to the `clip`, a part of the page
 * in CSS pixels, at `scale` pixels to each of the clip's CSS pixels. Without a clip it keeps the
 * whole `page`, in the screen's top left corner. Android ignores the page's size in what it sends.
 */
export function pageFilter(page, screen, clip = { x: 0, y: 0, ...page }, scale = 1) {
	const [x, y, width, height] = [clip.x, clip.y, clip.width, clip.height].map(Math.round);
	const across = (n) => `iw*${n / screen.width}`;
	const down = (n) => `ih*${n / screen.height}`;
	return `crop=${across(width)}:${down(height)}:${across(x)}:${down(y)},scale=${width * scale}:${height * scale}:flags=lanczos`;
}

/** Encodes the frames, timed by `ms` in ticks of 1/`rate` s, as ffmpeg's `output` arguments say. */
function encodeFrames(frames, output, rate) {
	const folder = mkdtempSync(join(tmpdir(), 'princelists-frames-'));
	try {
		const list = join(folder, 'frames.txt');
		const entry = ({ file }) => [`file '${file.replaceAll("'", "'\\''")}'`, `option framerate ${rate}`];
		const lines = frames.flatMap((frame) => [...entry(frame), `duration ${frame.ms / 1000}`]);
		// The concat demuxer ignores the last frame's duration unless that frame is listed again.
		writeFileSync(list, `${[...lines, ...entry(frames.at(-1))].join('\n')}\n`);
		run('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, ...output]);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * Writes the PNG frames of the `screen` to `out` as a looping GIF of the `clip`, or of the whole
 * `page` without one, at `scale` pixels to each CSS pixel, with one palette, each frame shown for
 * its `ms`. A frame too short for a GIF's tick is dropped, and the next one takes its time.
 */
export function toGif(frames, out, page, screen, clip, scale = 1) {
	encodeFrames(mergeShortFrames(frames, SHORTEST_FRAME_MS), ['-vf', `${pageFilter(page, screen, clip, scale)},split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none`, '-fps_mode', 'vfr', '-loop', '0', out], GIF_RATE);
}

/**
 * Writes the frames to `out` as a VP9 WebM, cut and scaled as `toGif` does, and keeps the short
 * frames a GIF drops. Its colors are converted with the BT.709 matrix, which is tagged; primaries
 * and transfer aren't. The clip's size at `scale` must be even in both directions.
 */
export function toWebm(frames, out, page, screen, clip, scale = 1) {
	encodeFrames(frames, ['-vf', `${pageFilter(page, screen, clip, scale)},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`, '-fps_mode', 'vfr', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '33', out], 1000);
}
