const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../wallpanel-src.js"), "utf8");
const start = source.indexOf("// How long after a touch the controls are updated");
const end = source.indexOf("\nfunction startup() {", start);
assert.ok(start >= 0 && end > start, "The limit of state updates must be present");
const install = new Function(
	"elHass",
	"config",
	"window",
	"performance",
	"setTimeout",
	"clearTimeout",
	"logger",
	`${source.slice(start, end)}\nlimitStateUpdates();`
);

function createPage(config) {
	let now = 1000;
	let timers = [];
	const updates = [];
	const listeners = {};
	const elHass = {
		hass: { states: { "light.lamp": "off", "sensor.power": 0 } },
		_updateHass(update) {
			updates.push(update);
			this.hass = { ...this.hass, ...update };
		}
	};
	install(
		elHass,
		{ enabled: true, ...config },
		{ addEventListener: (type, listener) => (listeners[type] = listener) },
		{ now: () => now },
		(callback, delay) => {
			timers.push({ callback, at: now + delay });
			return timers.at(-1);
		},
		(timer) => (timers = timers.filter((other) => other !== timer)),
		{ debug() {} }
	);
	let states = elHass.hass.states;
	return {
		elHass,
		updates,
		touch: () => listeners.touchstart(),
		change(changes) {
			states = { ...states, ...changes };
			elHass._updateHass({ states });
		},
		pass(milliseconds) {
			now += milliseconds;
			for (const timer of timers.filter(({ at }) => at <= now)) {
				timers = timers.filter((other) => other !== timer);
				timer.callback();
			}
		}
	};
}

test("every change is shown immediately by default", () => {
	for (const config of [{ state_update_interval: 0 }, { state_update_interval: 1, enabled: false }]) {
		const page = createPage(config);
		for (let i = 1; i <= 5; i++) page.change({ "sensor.power": i });
		assert.equal(page.updates.length, 5);
	}
});

test("changes are combined into one update per interval", () => {
	const page = createPage({ state_update_interval: 1 });
	page.change({ "sensor.power": 1 });
	assert.equal(page.updates.length, 1, "The first change is not delayed");
	for (let i = 2; i <= 9; i++) {
		page.pass(100);
		page.change({ "sensor.power": i, [`sensor.other_${i}`]: i });
	}
	assert.equal(page.updates.length, 1);
	page.pass(200);
	assert.equal(page.updates.length, 2);
	assert.equal(page.elHass.hass.states["sensor.power"], 9);
	assert.equal(page.elHass.hass.states["sensor.other_2"], 2, "No change is lost");
	page.pass(5000);
	assert.equal(page.updates.length, 2, "Without changes there are no updates");
});

test("after a touch the controls are updated immediately, but not the sensors", () => {
	const page = createPage({ state_update_interval: 1 });
	page.change({ "sensor.power": 1 });
	page.change({ "light.lamp": "on" });
	assert.equal(page.updates.length, 1, "Without a touch a light waits as well");
	page.touch();
	assert.equal(page.elHass.hass.states["light.lamp"], "on", "A touch acts on the current state");
	page.change({ "sensor.power": 2 });
	assert.equal(page.updates.length, 2);
	page.change({ "light.lamp": "off" });
	assert.equal(page.updates.length, 3);
	assert.equal(page.elHass.hass.states["sensor.power"], 2);
	page.pass(6000);
	page.change({ "sensor.power": 3 });
	page.change({ "light.lamp": "on" });
	assert.equal(page.updates.length, 4, "Some seconds later they wait again");
});

test("other updates of Home Assistant are not delayed and never undone", () => {
	const page = createPage({ state_update_interval: 1 });
	page.change({ "sensor.power": 1 });
	page.change({ "sensor.power": 2 });
	page.elHass._updateHass({ language: "en" });
	assert.equal(page.elHass.hass.language, "en");
	assert.equal(page.elHass.hass.states["sensor.power"], 1);
	page.elHass._updateHass({ states: { "sensor.power": 3 }, connected: true });
	page.pass(2000);
	assert.equal(page.elHass.hass.states["sensor.power"], 3, "Older waiting states are dropped");
});
