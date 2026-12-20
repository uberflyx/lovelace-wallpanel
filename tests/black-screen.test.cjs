const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../wallpanel-src.js"), "utf8");
const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const errors = [];
const { parseBlackScreenHours, isWithinHours } = new Function(
	"logger",
	`${part("function parseBlackScreenHours", "// Copy of a configuration that is safe to log.")}
	return { parseBlackScreenHours, isWithinHours };`
)({ error: (message) => errors.push(message) });

const at = (time) => new Date(`2026-12-18T${time}:00`);

test("the black screen hours can span midnight", () => {
	const hours = parseBlackScreenHours("22:00", "06:00");
	assert.deepEqual(hours, { from: 1320, until: 360 });
	assert.ok(isWithinHours(at("22:00"), hours));
	assert.ok(isWithinHours(at("23:59"), hours));
	assert.ok(isWithinHours(at("00:00"), hours));
	assert.ok(isWithinHours(at("05:59"), hours));
	assert.ok(!isWithinHours(at("06:00"), hours));
	assert.ok(!isWithinHours(at("21:59"), hours));
	assert.ok(!isWithinHours(at("12:00"), hours));
});

test("the black screen hours can be within a day", () => {
	const hours = parseBlackScreenHours("13:30:00", "15:00:00");
	assert.ok(isWithinHours(at("13:30"), hours));
	assert.ok(isWithinHours(at("14:59"), hours));
	assert.ok(!isWithinHours(at("15:00"), hours));
	assert.ok(!isWithinHours(at("13:29"), hours));
});

test("unusable black screen hours turn the black screen off", () => {
	errors.length = 0;
	assert.equal(parseBlackScreenHours("22:00", "22:00"), null);
	assert.equal(errors.length, 0);
	for (const [from, until] of [
		["25:00", "06:00"],
		["22:00", "6"],
		["", "06:00"],
		[undefined, "06:00"]
	]) {
		assert.equal(parseBlackScreenHours(from, until), null);
	}
	assert.equal(errors.length, 4);
	assert.ok(!isWithinHours(at("23:00"), null));
});

const methodSource = source.slice(
	source.indexOf("\t\tupdateBlackScreen("),
	source.indexOf("\n\t\tupdateScreensaver(", source.indexOf("\t\tupdateBlackScreen("))
);
const makePanel = new Function(
	"config",
	"isWithinHours",
	"blackScreenHours",
	`const logger = { debug() {} };
	return new (class {
		screensaverRunning() {
			return this.screensaverStartedAt > 0;
		}
		pinPadVisible() {
			return false;
		}
		${methodSource}
	})();`
);

test("at night a touch shows the idle screen until it is left alone again", () => {
	const config = { black_screen_after_time: 0, idle_time: 15, fade_in_time: 3, fade_out_time_interaction: 0.3 };
	const night = { from: 1320, until: 360 };
	const panel = makePanel(config, isWithinHours, night);
	Object.assign(panel, { screensaverOverlay: { style: {} }, screenBlack: false, blackScreenWokenAt: 0 });
	const start = at("23:00").getTime();
	panel.screensaverStartedAt = start;
	panel.idleSince = start;

	assert.equal(panel.updateBlackScreen(start, false), true);
	assert.equal(panel.nightBlack, true);
	assert.equal(panel.screensaverOverlay.style.background, "#000000");
	assert.equal(panel.screensaverOverlay.style.transition, "");

	panel.idleSince = start + 1000;
	panel.wakeFromBlackScreen(start + 1000);
	assert.equal(panel.nightBlack, false);
	assert.equal(panel.screensaverOverlay.style.background, "#00000000");
	assert.equal(panel.screensaverOverlay.style.transition, "background 300ms ease-in-out");

	assert.equal(panel.updateBlackScreen(start + 15000), false);
	assert.equal(panel.updateBlackScreen(start + 16000), true);
	assert.equal(panel.screensaverOverlay.style.transition, "background 3000ms ease-in-out");
	assert.equal(panel.blackScreenWoken, false);
});

test("the screen is not black during the day or while the screensaver is stopped", () => {
	const config = { black_screen_after_time: 0, idle_time: 15, fade_in_time: 3, fade_out_time_interaction: 0.3 };
	const panel = makePanel(config, isWithinHours, { from: 1320, until: 360 });
	Object.assign(panel, { screensaverOverlay: { style: {} }, screenBlack: false, idleSince: 0 });
	panel.screensaverStartedAt = at("12:00").getTime();
	assert.equal(panel.updateBlackScreen(at("12:00").getTime()), false);
	panel.screensaverStartedAt = null;
	assert.equal(panel.updateBlackScreen(at("23:00").getTime()), false);
	assert.equal(panel.nightBlack, false);
});

test("the black screen after a time is not left with a touch", () => {
	const config = { black_screen_after_time: 60, idle_time: 15, fade_in_time: 3, fade_out_time_interaction: 0.3 };
	const panel = makePanel(config, isWithinHours, { from: 1320, until: 360 });
	Object.assign(panel, { screensaverOverlay: { style: {} }, screenBlack: false, idleSince: 0 });
	const start = at("23:00").getTime();
	panel.screensaverStartedAt = start;
	assert.equal(panel.updateBlackScreen(start + 61000), true);
	assert.equal(panel.nightBlack, false);
});
