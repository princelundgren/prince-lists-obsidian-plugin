import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { record, recordGif } from './record.mjs';
import listDesktop from './scenes/list-desktop.mjs';

// Stands in for a session: remembers what's sent, and paints a frame only when a test calls `paint`.
function fakeSession() {
	const sent = [];
	let listener;
	return {
		sent,
		on: (_, onFrame) => {
			listener = onFrame;
		},
		send: async (method) => {
			sent.push(method);
		},
		paint: (data) => listener({ data, sessionId: 1, metadata: { deviceWidth: 720, deviceHeight: 603 } }),
	};
}

test('record stops the screencast and passes on the error when the scene fails', async () => {
	const session = fakeSession();
	const failing = async () => {
		throw new Error('the scene failed');
	};
	await assert.rejects(record(session, failing, 'unused'), /the scene failed/);
	assert.ok(session.sent.includes('Page.stopScreencast'));
});

test('record says so when the page painted nothing', async () => {
	await assert.rejects(record(fakeSession(), async () => {}, 'unused'), /No frames arrived/);
});

test('record has every frame saved when it returns, and saves none that arrive after the stop', async () => {
	const folder = mkdtempSync(join(tmpdir(), 'princelists-record-test-'));
	try {
		const session = fakeSession();
		// Large enough that the write is still going when the scene ends.
		const painted = Buffer.alloc(4_000_000, 7);
		await record(session, async () => session.paint(painted.toString('base64')), folder);
		assert.deepEqual(readFileSync(join(folder, 'frame-00000.png')), painted);
		// Chromium can finish encoding a frame after it has answered the stop.
		session.paint('');
		await wait(20);
		assert.deepEqual(readdirSync(folder), ['frame-00000.png']);
		assert.equal(session.sent.filter((method) => method === 'Page.screencastFrameAck').length, 2);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});

// The stand-in for ffmpeg, which CI's runner lacks, writes its arguments and the frame list, its
// ninth argument, to the output file, its last one. It's a shell script, so the test skips Windows.
test('recordGif also writes the list picture as a VP9 WebM at twice its size, with the frames the GIF drops', { skip: process.platform === 'win32' }, async () => {
	const folder = mkdtempSync(join(tmpdir(), 'princelists-record-test-'));
	const path = process.env.PATH;
	try {
		writeFileSync(join(folder, 'ffmpeg'), '#!/bin/sh\nfor out; do :; done\n{ echo "$@"; cat "$9"; } > "$out"\n');
		chmodSync(join(folder, 'ffmpeg'), 0o755);
		process.env.PATH = `${folder}${delimiter}${path}`;
		const session = fakeSession();
		const scene = { ...listDesktop, clip: { x: 0, y: 0, width: 596, height: 536 } };

		// Two frames back to back: the first lasts under the GIF's 40 ms.
		await recordGif(session, scene, folder, async () => {
			session.paint('');
			session.paint('');
		});

		const args = readFileSync(join(folder, 'list-desktop.webm'), 'utf8');
		assert.match(args, /scale=1192:1072:\S*out_color_matrix=bt709\S*,format=yuv420p .*-c:v libvpx-vp9/);
		assert.match(args, /frame-00000\.png'\noption framerate 1000\n/);
		assert.doesNotMatch(readFileSync(join(folder, 'list-desktop.gif'), 'utf8'), /frame-00000\.png/);
	} finally {
		process.env.PATH = path;
		rmSync(folder, { recursive: true, force: true });
	}
});
