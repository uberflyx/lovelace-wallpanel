const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../wallpanel-src.js"), "utf8");
const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

class Element {
	constructor() {
		this.children = [];
		this.listeners = {};
		this.attributes = {};
		this.style = {};
		this.events = [];
		this.isConnected = true;
		this.dataset = {};
		const classes = new Set();
		this.classList = {
			add: (...names) => names.forEach((name) => classes.add(name)),
			remove: (...names) => names.forEach((name) => classes.delete(name)),
			contains: (name) => classes.has(name)
		};
	}
	setAttribute(name, value) {
		this.attributes[name] = value;
	}
	getAttribute(name) {
		return this.attributes[name] ?? null;
	}
	removeAttribute(name) {
		delete this.attributes[name];
	}
	attachShadow() {
		this.shadowRoot = new Element();
		return this.shadowRoot;
	}
	append(...children) {
		this.children.push(...children);
	}
	set textContent(text) {
		this.children = text ? [text] : [];
	}
	appendChild(child) {
		this.children.push(child);
	}
	addEventListener(type, listener) {
		this.listeners[type] = listener;
	}
	dispatchEvent(event) {
		this.events.push(event);
	}
}
let starts = 0;
const wallpanel = { startFromButton: () => starts++ };
const {
	WallpanelCard,
	WallpanelCardEditor,
	WallpanelWeatherCard,
	WallpanelSceneButtonsCard,
	WallpanelPowerCard,
	WallpanelMusicCard,
	WallpanelQrCard,
	getMusicView,
	getQrCode,
	getWifiText,
	getPowerView,
	getSceneButtons,
	readSettings,
	validateSettings,
	applySettings,
	extractWallpanelConfig,
	findWeatherEvent,
	getInfoShiftKeyframes,
	isBottomCardActive,
	getBottomCardScale,
	isBottomSceneButtonsCard,
	isNearSignal
} = new Function(
	"HTMLElement",
	"document",
	"logger",
	"screen",
	"devicePixelRatio",
	"wallpanel",
	`${part("const defaultConfig", "let dashboardConfig")}
		${part("function normalizeImageUrl", "function getConfigEntityConfig")}
		${part("// Returns the configuration of the first WallPanel card", "function getDashboardWallpanelConfig")}
		${part("const cardStyles", "if (!customElements.get(wallpanelCardType))")}
		return {
			WallpanelCard,
			WallpanelCardEditor,
			WallpanelWeatherCard,
			WallpanelSceneButtonsCard,
			WallpanelPowerCard,
			WallpanelMusicCard,
			WallpanelQrCard,
			getMusicView,
			getQrCode,
			getWifiText,
			getPowerView,
			getSceneButtons,
			readSettings,
			validateSettings,
			applySettings,
			extractWallpanelConfig,
			findWeatherEvent,
			getInfoShiftKeyframes,
			isBottomCardActive,
			getBottomCardScale,
			isBottomSceneButtonsCard,
			isNearSignal
		};`
)(
	Element,
	{ createElement: () => new Element() },
	{ debug() {}, error() {} },
	{ width: 480, height: 320 },
	1.5,
	wallpanel
);

const type = "custom:wallpanel-card";
function edit(cardConfig, changes) {
	const previous = readSettings(cardConfig);
	const settings = { ...previous, ...changes };
	assert.deepEqual(validateSettings(settings, previous), {});
	return applySettings(cardConfig, settings, previous);
}
function createEditor(cardConfig, users = [], userId = "1") {
	const editor = new WallpanelCardEditor();
	editor.setConfig(cardConfig);
	editor.hass = { user: { id: userId }, callWS: async () => users };
	const change = (changes) =>
		editor.form.listeners["value-changed"]({
			stopPropagation() {},
			detail: { value: { ...editor.form.data, ...changes } }
		});
	return { editor, change };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the configuration is read from a card anywhere on the dashboard", () => {
	const card = { type, idle_time: 60, unknown: 1 };
	for (const view of [
		{ cards: [{ type: "tile" }, card] },
		{ sections: [{ cards: [] }, { cards: [card] }] },
		{ sections: [{ cards: [{ type: "vertical-stack", cards: [card] }] }] }
	]) {
		assert.deepEqual(extractWallpanelConfig({ views: [{}, view] }), { enabled: true, idle_time: 60 });
	}
});

test("card options override the wallpanel options of the dashboard", () => {
	const wallpanel = { enabled: false, idle_time: 10, hide_sidebar: true };
	assert.deepEqual(extractWallpanelConfig({ wallpanel }), wallpanel);
	assert.deepEqual(extractWallpanelConfig({ wallpanel, views: [{ cards: [{ type, idle_time: 60 }] }] }), {
		enabled: true,
		idle_time: 60,
		hide_sidebar: true
	});
	assert.equal(extractWallpanelConfig({ views: [{ cards: [{ type, enabled: false }] }] }).enabled, false);
	for (const dashboard of [undefined, {}, { strategy: {} }]) assert.deepEqual(extractWallpanelConfig(dashboard), {});
});

test("the editor keeps options that were not changed", () => {
	const cardConfig = {
		type,
		image_url: "immich+https://example.com/api",
		pin: "${entity:input_text.pin}",
		cards: [{ type: "clock" }],
		style: { "wallpanel-screensaver-info-box": { color: "red" } }
	};
	assert.deepEqual(edit(cardConfig, {}), cardConfig);
	assert.deepEqual(edit(cardConfig, { idle_time: 60 }), { ...cardConfig, idle_time: 60 });
});

test("a picture, a folder and a web address are stored as background", () => {
	const picture = { media_content_id: "media-source://image_upload/abc", media_content_type: "image/png" };
	let config = edit({ type, show_images: false }, { background: "media", media: picture });
	assert.deepEqual(config, { type, show_images: true, image_url: picture.media_content_id, media_type: "image" });
	assert.equal(readSettings(config).background, "media");

	const folder = { media_content_id: "media-source://media_source/local/My%20photos", media_content_type: "" };
	config = edit(config, { media: folder });
	assert.equal(config.image_url, folder.media_content_id);
	assert.equal(config.media_type, "auto");
	assert.equal(readSettings(config).media.metadata.title, "My photos");

	config = edit(config, { background: "url", url: "https://example.com/a.jpg" });
	assert.equal(config.image_url, "https://example.com/a.jpg");
	assert.equal(readSettings(config).background, "url");

	config = edit(config, { background: "none" });
	assert.equal(config.show_images, false);
	assert.equal(readSettings(config).background, "none");
});

test("the PIN is stored as text and can be removed", () => {
	const config = edit({ type }, { pin: "0482" });
	assert.deepEqual(config, { type, pin: "0482" });
	assert.deepEqual(edit(config, { pin: "" }), { type });
});

test("darkening the background keeps other styles", () => {
	const style = { "wallpanel-screensaver-image-overlay": { opacity: 1 }, other: { a: 1 } };
	const config = edit({ type, style }, { dim: 35 });
	assert.deepEqual(config.style, {
		"wallpanel-screensaver-image-overlay": { opacity: 1, background: "rgba(0, 0, 0, 0.35)" },
		other: { a: 1 }
	});
	assert.equal(readSettings(config).dim, 35);
	assert.deepEqual(style["wallpanel-screensaver-image-overlay"], { opacity: 1 }, "The old config is not modified");
});

test("invalid values are refused", () => {
	const previous = readSettings({ type });
	const errors = (changes) => Object.keys(validateSettings({ ...previous, ...changes }, previous));
	for (const pin of ["12", "abcd", "1234567890123", "12 34"]) assert.deepEqual(errors({ pin }), ["pin"]);
	for (const url of ["", "javascript:alert(1)", "iframe+https://example.com", "data:text/html,x"]) {
		assert.deepEqual(errors({ background: "url", url }), ["url"]);
	}
	assert.deepEqual(errors({ background: "media", media: undefined }), ["media"]);
	assert.deepEqual(errors({ background: "media", media: { media_content_id: "https://example.com" } }), ["media"]);
});

test("the editor sends valid changes and holds back invalid ones", () => {
	const { editor, change } = createEditor({ type, idle_time: 60 });
	change({ pin: "25" });
	assert.equal(editor.events.length, 0);
	assert.ok(editor.form.error.pin);
	assert.equal(editor.form.data.pin, "25", "The input is kept");
	change({ pin: "2580" });
	assert.deepEqual(editor.events[0].detail.config, { type, idle_time: 60, pin: "2580" });
	assert.deepEqual(editor.form.error, {});
	editor.setConfig({ type, idle_time: 90 });
	assert.equal(editor.form.data.idle_time, 90, "Changes from the code editor are shown");
});

test("users can be chosen once they are known", async () => {
	const { editor, change } = createEditor({ type }, [
		{ id: "1", name: "House" },
		{ id: "2", name: "Supervisor", system_generated: true }
	]);
	const field = () => editor.form.schema.find(({ name }) => name === "users");
	assert.equal(field(), undefined);
	await settle();
	assert.deepEqual(field().selector.select.options, [{ value: "1", label: "House" }]);
	change({ users: ["1"] });
	assert.deepEqual(editor.events[0].detail.config, { type, users: ["1"] });
});

test("the editor says when the button is hidden for the current user", () => {
	const helper = (cardConfig, userId) =>
		createEditor({ type, ...cardConfig }, [], userId).editor.form.computeHelper({ name: "only_visible_while_editing" });
	const button = { only_visible_while_editing: false };
	assert.match(helper({ ...button, users: ["2"] }), /You will not see the button with this login/);
	for (const text of [helper(button), helper({ users: ["2"] }), helper({ ...button, users: ["2"] }, "2")]) {
		assert.doesNotMatch(text, /You will not see/);
	}
});

test("the picture hint shows the screen size of the device", () => {
	const { editor } = createEditor({ type });
	assert.match(editor.form.computeHelper({ name: "media" }), /This device is 720 × 480 pixels\.$/);
});

test("a card limited to its page is only used on that page", () => {
	const views = [
		{ path: "home", cards: [{ type: "tile" }] },
		{ path: "photos", cards: [{ type, idle_time: 10, only_this_page: true }] },
		{ cards: [{ type, idle_time: 60 }] }
	];
	const idleTime = (view, list = views) => extractWallpanelConfig({ views: list }, view).idle_time;
	assert.equal(idleTime("photos"), 10);
	assert.equal(idleTime("home"), 60, "Other pages use the card for the whole dashboard");
	assert.equal(idleTime("2"), 60);
	assert.equal(idleTime("home", views.slice(0, 2)), undefined);
	assert.equal(idleTime("1", views.slice(0, 2)), 10, "Views can be opened by index");
	assert.equal(idleTime(null), 60);
});

function createCard(cardConfig, userId = "1") {
	const card = new WallpanelCard();
	card.setConfig({ type, ...cardConfig });
	card.hass = { user: { id: userId } };
	return card;
}

test("the card is only visible while editing by default", () => {
	const card = createCard({});
	assert.equal(card.hidden, true);
	card.preview = true;
	assert.equal(card.hidden, false);
	assert.deepEqual(card.events.at(-1).detail, { value: true });
	card.preview = false;
	assert.equal(card.hidden, true);
});

test("the card can be a button that starts the screensaver", () => {
	const card = createCard({ only_visible_while_editing: false, name: "Photos", icon: "mdi:image" });
	assert.equal(card.hidden, false);
	const [, button] = card.shadowRoot.children;
	assert.equal(button.children[0].attributes.icon, "mdi:image");
	assert.deepEqual(button.children[1].children, ["Photos"]);
	starts = 0;
	button.listeners.click();
	assert.equal(starts, 1);
	button.listeners.keydown({ key: "Enter" });
	button.listeners.keydown({ key: "a" });
	assert.equal(starts, 2);
	card.preview = true;
	button.listeners.click();
	assert.equal(starts, 2, "The button does nothing while editing");
});

test("the button is hidden when it would do nothing", () => {
	const visible = { only_visible_while_editing: false };
	assert.equal(createCard({ ...visible, users: ["2"] }).hidden, true);
	assert.equal(createCard({ ...visible, users: ["2"] }, "2").hidden, false);
	assert.equal(createCard({ ...visible, enabled: false }).hidden, true);
});

test("the editor only shows fields that have an effect", () => {
	const { editor, change } = createEditor({ type, idle_time: 60, show_images: false });
	const fields = () => editor.form.schema.map(({ name }) => name);
	assert.ok(fields().includes("return_from_other_pages"));
	assert.ok(!fields().includes("name") && !fields().includes("dim"));
	change({ only_this_page: true });
	assert.ok(!fields().includes("return_from_other_pages"));
	change({ only_visible_while_editing: false });
	assert.ok(fields().includes("name") && fields().includes("icon"));
	assert.deepEqual(editor.events.at(-1).detail.config, {
		type,
		idle_time: 60,
		show_images: false,
		only_this_page: true,
		only_visible_while_editing: false
	});
});

test("the editor adds, changes and removes the weather card", () => {
	const weatherType = "custom:wallpanel-weather-card";
	const clock = { type: "clock" };
	let config = edit({ type, cards: [clock] }, { weather: "weather.home" });
	assert.deepEqual(config.cards, [clock, { type: weatherType, entity: "weather.home" }]);
	assert.equal(readSettings(config).weather, "weather.home");
	config.cards[1].uv_entity = "sensor.uv";
	config = edit(config, { weather_detailed: true });
	assert.deepEqual(config.cards[1], {
		type: weatherType,
		entity: "weather.home",
		uv_entity: "sensor.uv",
		detailed: true
	});
	assert.equal(readSettings(config).weather_detailed, true);
	config = edit(config, { weather: "weather.other", weather_detailed: false });
	assert.deepEqual(config.cards[1], { type: weatherType, entity: "weather.other", uv_entity: "sensor.uv" });
	assert.deepEqual(edit(config, { weather: undefined }).cards, [clock]);
	assert.deepEqual(edit({ type }, { weather: "weather.home" }).cards, [{ type: weatherType, entity: "weather.home" }]);
});

test("the editor sets the skin type of the weather card", () => {
	const weatherType = "custom:wallpanel-weather-card";
	let config = edit({ type }, { weather: "weather.home", weather_skin_type: "2" });
	assert.deepEqual(config.cards, [{ type: weatherType, entity: "weather.home", skin_type: "2" }]);
	assert.equal(readSettings(config).weather_skin_type, "2");
	assert.equal(
		readSettings({ type, cards: [{ type: weatherType, entity: "weather.home", skin_type: 3 }] }).weather_skin_type,
		"3"
	);
	config = edit(config, { weather_detailed: true });
	assert.deepEqual(config.cards[0], { type: weatherType, entity: "weather.home", detailed: true, skin_type: "2" });
	config = edit(config, { weather_skin_type: "0" });
	assert.deepEqual(config.cards[0], { type: weatherType, entity: "weather.home", detailed: true });
	assert.equal(readSettings(config).weather_skin_type, "0");
});

test("the shift of the idle screen can be chosen", () => {
	assert.equal(readSettings({ type }).info_shift, "none");
	assert.equal(readSettings({ type, info_shift: false }).info_shift, "none");
	assert.deepEqual(edit({ type }, { info_shift: "vertical" }), { type, info_shift: "vertical" });
	const [vertical, all] = getInfoShiftKeyframes().split("\n");
	assert.match(vertical, /^@keyframes infoShift-vertical \{ 0% \{ transform: translate\(0vw, 0vh\); \} 12\.5% /);
	assert.ok(!/translate\(-?[1-9]/.test(vertical), "The vertical shift never moves sideways");
	assert.match(all, /^@keyframes infoShift-all .*translate\(3vw, -9vh\)/);
});

const hour = 60 * 60 * 1000;
const now = Date.parse("2026-12-17T08:20:00Z");
const hours = (...entries) =>
	entries.map(([condition, precipitation], index) => ({
		datetime: new Date(now - 20 * 60 * 1000 + index * hour).toISOString(),
		condition,
		precipitation
	}));

test("the next rain or storm is found in the hourly forecast", () => {
	const start = now - 20 * 60 * 1000;
	assert.equal(findWeatherEvent(hours(["sunny", 0], ["cloudy", 0]), now), null);
	assert.deepEqual(findWeatherEvent(hours(["sunny", 0], ["rainy", 0.1], ["rainy", 0.2], ["cloudy", 0]), now), {
		condition: "rainy",
		light: true,
		start: start + hour,
		started: false,
		end: start + 3 * hour
	});
	const rain = findWeatherEvent(hours(["sunny", 0], ["rainy", 0.1], ["rainy", 2], ["cloudy", 0]), now);
	assert.equal(rain.light, false, "Rain is only light if every hour is");
	assert.equal(rain.start, start + hour);
	const storm = findWeatherEvent(hours(["sunny"], ["rainy", 1], ["lightning-rainy", 3], ["pouring", 9]), now);
	assert.equal(storm.condition, "lightning-rainy", "The event is named after its most severe hour");
	assert.equal(storm.end, undefined);
	assert.equal(findWeatherEvent(hours(["rainy", 1], ["sunny", 0]), now).started, true);
	assert.equal(findWeatherEvent(hours(["sunny"], ["rainy", 0.01]), now, "in").light, true);
	assert.equal(findWeatherEvent(hours(["sunny"], ["rainy", 0.05]), now, "in").light, false);
	assert.equal(findWeatherEvent(hours(["sunny"], ["pouring", 0.1]), now).light, false);
	const likely = [{ datetime: new Date(now + hour).toISOString(), condition: "rainy", precipitation_probability: 70 }];
	assert.equal(findWeatherEvent(likely, now).light, false);
	const chances = hours(["sunny"], ["lightning-rainy", 0.1], ["rainy", 0.3], ["sunny"]).map((entry, index) => ({
		...entry,
		precipitation_probability: [5, 40, 45, 10][index]
	}));
	assert.equal(findWeatherEvent(chances, now).probability, 45, "The probability is the highest of the event");
	assert.equal(findWeatherEvent([{ ...likely[0], precipitation_probability: 20 }], now), null);
	const possible = { ...likely[0], precipitation_probability: 35 };
	assert.equal(findWeatherEvent([possible], now).condition, "rainy", "A chance of 30 % or more is shown");
	const snow = { ...possible, condition: "snowy", precipitation_probability: 30 };
	assert.equal(findWeatherEvent([snow], now).condition, "snowy");
	const unlikelyStorm = { ...possible, condition: "lightning-rainy", precipitation_probability: 15 };
	assert.equal(findWeatherEvent([unlikelyStorm], now), null, "An unlikely storm is not shown");
	const cloudy = hours(["sunny"], ["cloudy", 0], ["cloudy", 0], ["cloudy", 0]).map((entry, index) => ({
		...entry,
		precipitation_probability: [5, 40, 50, 20][index]
	}));
	assert.deepEqual(
		findWeatherEvent(cloudy, now),
		{ condition: "rainy", light: true, start: start + hour, started: false, end: start + 3 * hour, probability: 50 },
		"Cloudy hours with a chance of rain are shown as rain"
	);
	assert.equal(findWeatherEvent(hours(["sunny"], ["cloudy", 0.6]), now).condition, "rainy");
	assert.equal(findWeatherEvent(hours(["sunny"], ["cloudy", 0]), now), null);
	const late = [{ datetime: new Date(now + 30 * hour).toISOString(), condition: "pouring" }];
	assert.equal(findWeatherEvent(late, now), null, "Events after more than a day are not shown");
});

function createWeatherCard(cardConfig, states, forecasts = {}) {
	const subscriptions = [];
	const hass = {
		states: {
			"weather.home": {
				state: "sunny",
				attributes: { temperature: 23.9, humidity: 47, uv_index: 7.2, supported_features: 3 }
			},
			"sun.sun": { state: "above_horizon" },
			...states
		},
		locale: { language: "en-GB", time_zone: "server" },
		config: { time_zone: "UTC" },
		formatEntityState: (state) => state.state[0].toUpperCase() + state.state.slice(1),
		connection: {
			subscribeMessage(callback, message) {
				const subscription = { ...message, callback, active: true };
				subscriptions.push(subscription);
				if (forecasts[message.forecast_type]) callback({ forecast: forecasts[message.forecast_type] });
				return Promise.resolve(() => (subscription.active = false));
			}
		}
	};
	const card = new WallpanelWeatherCard();
	card.setConfig({ entity: "weather.home", ...cardConfig });
	card.hass = hass;
	const text = (element) =>
		typeof element === "string"
			? element
			: element.attributes.icon
				? `[${element.attributes.icon.replace("mdi:", "")}]`
				: element.children.map(text).join(" ");
	const rows = () => card.shadowRoot.children[1].children.map(text);
	return { card, hass, rows, subscriptions };
}

test("the weather card shows the current weather without a forecast", () => {
	const { card, hass, rows, subscriptions } = createWeatherCard({});
	assert.deepEqual(rows(), ["[weather-sunny] 24°", "[water-percent] 47% [sun-wireless-outline] UV 7"]);
	assert.equal(card.shadowRoot.children[1].children[1].children[1].style.color, "#ff9800");
	assert.equal(subscriptions.length, 0);
	card.hass = { ...hass, states: { ...hass.states, "sun.sun": { state: "below_horizon" } } };
	assert.deepEqual(rows(), ["[weather-sunny] 24°", "[water-percent] 47%"]);
});

test("values that a weather provider does not have are left out", () => {
	const { rows } = createWeatherCard({}, { "weather.home": { state: "cloudy", attributes: { temperature: 18 } } });
	assert.deepEqual(rows(), ["[weather-cloudy] 18°", ""]);
	assert.deepEqual(createWeatherCard({}, { "weather.home": { state: "unavailable", attributes: {} } }).rows(), [
		"The weather is not available"
	]);
});

test("other sensors can replace the values of the weather entity", () => {
	const { rows } = createWeatherCard(
		{ temperature_entity: "sensor.outside", uv_entity: "sensor.uv", humidity_entity: "sensor.missing" },
		{ "sensor.outside": { state: "30.6" }, "sensor.uv": { state: "11" } }
	);
	assert.deepEqual(rows(), ["[weather-sunny] 31°", "[sun-wireless-outline] UV 11"]);
});

test("the time to burn follows the UV index and the skin type", () => {
	const withUv = (uv) => ({ "weather.home": { state: "sunny", attributes: { temperature: 20, uv_index: uv } } });
	const uvRow = (skinType, uv, states = {}) =>
		createWeatherCard({ skin_type: skinType }, { ...withUv(uv), ...states }).rows()[1];
	assert.equal(uvRow("2", 11), "[sun-wireless-outline] UV 11 [fire] 15 min");
	assert.equal(uvRow(1, 11), "[sun-wireless-outline] UV 11 [fire] 12 min");
	assert.equal(uvRow("6", 11), "[sun-wireless-outline] UV 11 [fire] 60 min");
	assert.equal(uvRow("2", 4.4), "[sun-wireless-outline] UV 4 [fire] 40 min");
	assert.equal(uvRow("2", 1), "[sun-wireless-outline] UV 1", "Times of more than two hours are not shown");
	assert.equal(uvRow("2", 0), "", "A UV index of zero is not shown");
	assert.equal(uvRow("0", 11), "[sun-wireless-outline] UV 11");
	assert.equal(uvRow("2", 11, { "sun.sun": { state: "below_horizon" } }), "", "Nor the UV index at night");
});

test("the detailed weather card adds the high, the low and the next event", async () => {
	const realNow = Date.now;
	Date.now = () => now;
	try {
		const forecasts = {
			daily: [{ datetime: "2026-12-17T10:00:00Z", temperature: 30.8, templow: 19.6 }],
			hourly: hours(["sunny", 0], ["cloudy", 0], ["rainy", 0.6], ["cloudy", 0])
		};
		const { card, rows, subscriptions } = createWeatherCard({ detailed: true }, {}, forecasts);
		assert.deepEqual(
			subscriptions.map(({ forecast_type: forecastType }) => forecastType),
			["daily", "hourly"]
		);
		assert.deepEqual(rows(), [
			"[weather-sunny] 24°",
			"[arrow-up] 31° [arrow-down] 20° [water-percent] 47% [sun-wireless-outline] UV 7",
			"[weather-rainy] Rain at 10:00 → 11:00"
		]);
		subscriptions[1].callback({ forecast: hours(["rainy", 1], ["rainy", 1], ["sunny", 0]) });
		assert.equal(rows()[2], "[weather-rainy] Rain until 10:00");
		subscriptions[1].callback({ forecast: hours(["sunny", 0], ["rainy", 0.1], ["snowy", 0.2], ["sunny", 0]) });
		assert.equal(rows()[2], "[weather-snowy] Light snow at 09:00 → 11:00");
		const long = hours(["sunny"], ...Array(7).fill(["rainy", 1]), ["sunny"]);
		subscriptions[1].callback({ forecast: long });
		assert.equal(rows()[2], "[weather-rainy] Rain at 09:00", "The end of a long event is not shown");
		subscriptions[1].callback({ forecast: long.slice(0, 7) });
		assert.equal(rows()[2], "[weather-rainy] Rain at 09:00", "Nor an end that the forecast does not have");
		subscriptions[1].callback({ forecast: hours(["sunny", 0]) });
		assert.equal(rows().length, 2, "The event is hidden when nothing is coming");
		const tomorrow = [{ datetime: "2026-12-18T04:00:00Z", condition: "lightning-rainy" }];
		subscriptions[1].callback({ forecast: tomorrow });
		assert.equal(rows()[2], "[weather-lightning-rainy] Thunderstorm tomorrow at 04:00");
		tomorrow[0].precipitation_probability = 44.6;
		tomorrow.push({ datetime: "2026-12-18T06:00:00Z", condition: "cloudy" });
		subscriptions[1].callback({ forecast: tomorrow });
		assert.equal(rows()[2], "[weather-lightning-rainy] Thunderstorm tomorrow at 04:00 → 06:00 45%");
		card.isConnected = false;
		card.disconnectedCallback();
		await settle();
		assert.ok(subscriptions.every(({ active }) => !active));
	} finally {
		Date.now = realNow;
	}
});

test("bad weather right now is shown even if no forecast saw it coming", () => {
	const realNow = Date.now;
	Date.now = () => now;
	try {
		const later = hours(["cloudy", 0], ["cloudy", 0], ["rainy", 1], ["cloudy", 0]);
		const show = (state, cardConfig = {}, states = {}, hourly = later) => {
			const attributes = { temperature: 15, supported_features: 3 };
			const all = { "weather.home": { state, attributes }, ...states };
			return createWeatherCard({ detailed: true, ...cardConfig }, all, { hourly })
				.rows()
				.at(-1);
		};
		assert.match(show("cloudy"), /^\[weather-rainy\] Rain at /, "Good weather leaves room for the forecast");
		assert.equal(show("rainy"), "[weather-rainy] Rain now");
		assert.equal(show("fog"), "[weather-fog] Fog now");
		assert.equal(show("windy-variant"), "[weather-windy-variant] Windy now");
		const description = { description_entity: "sensor.text" };
		assert.equal(
			show("rainy", description, { "sensor.text": { state: "Light Rain" } }),
			"[weather-rainy] Light rain now"
		);
		assert.equal(show("rainy", description, { "sensor.text": { state: "unknown" } }), "[weather-rainy] Rain now");
		const raining = hours(["rainy", 1], ["rainy", 1], ["sunny", 0]);
		assert.equal(show("rainy", {}, {}, raining), "[weather-rainy] Rain until 10:00", "The forecast knows the end");
		assert.equal(show("lightning", {}, {}, raining), "[weather-lightning] Thunderstorm until 10:00");
	} finally {
		Date.now = realNow;
	}
});

test("a nowcast gives the time of the next rain more precisely", () => {
	const realNow = Date.now;
	Date.now = () => now;
	try {
		const minute = 60 * 1000;
		const segment = (from, to, type, probability, intensity = "moderate") => ({
			start_time: new Date(now + from * minute).toISOString(),
			end_time: new Date(now + to * minute).toISOString(),
			precipitation_type: type,
			precipitation_probability: probability,
			intensity
		});
		const nowcast = (segments) => ({ "sensor.nowcast": { state: "ok", attributes: { segments } } });
		const forecasts = { hourly: hours(["sunny", 0], ["rainy", 2], ["sunny", 0], ["sunny", 0], ["pouring", 9]) };
		const event = (segments) =>
			createWeatherCard({ detailed: true, nowcast_entity: "sensor.nowcast" }, nowcast(segments), forecasts).rows()[2];
		const dry = segment(0, 14, "none", 0);
		assert.equal(
			event([dry, segment(14, 30, "rain", 80), segment(30, 46, "rain", 60, "heavy"), segment(46, 180, "none", 5)]),
			"[weather-pouring] Heavy rain at 08:34 \u2192 09:06 80%"
		);
		assert.equal(
			event([dry, segment(14, 30, "rain", 80, "light"), segment(30, 180, "none", 0)]),
			"[weather-rainy] Light rain at 08:34 \u2192 08:50 80%"
		);
		assert.equal(
			event([segment(-10, 20, "rain", 90), segment(20, 180, "none", 0)]),
			"[weather-rainy] Rain until 08:40"
		);
		assert.equal(
			event([dry, segment(14, 30, "rain", 10), segment(30, 180, "none", 0)]),
			"[weather-pouring] Heavy rain at 12:00",
			"Unlikely rain is ignored, and the hourly forecast is used after the nowcast"
		);
		assert.equal(
			event([segment(-10, 20, "rain", 15), segment(20, 50, "rain", 10), segment(50, 180, "none", 0)]),
			"[weather-rainy] Rain until 09:10",
			"Rain that is falling now is shown whatever its probability"
		);
		assert.equal(
			event([dry, segment(14, 30, "rain", 40), segment(30, 60, "rain", 12), segment(60, 180, "none", 0)]),
			"[weather-rainy] Rain at 08:34 \u2192 09:20 40%",
			"The end of announced rain is not hidden by a low probability"
		);
		assert.equal(
			event([dry, segment(14, 100, "rain", 70)]),
			"[weather-rainy] Rain at 08:34 \u2192 10:00 70%",
			"Rain that goes on after the nowcast ends when the hourly forecast is dry"
		);
		assert.equal(
			event([segment(-10, 40, "rain", 70)]),
			"[weather-rainy] Rain until 10:00",
			"The hourly forecast tells when rain that goes on after the nowcast ends"
		);
		assert.equal(
			createWeatherCard({ detailed: true, nowcast_entity: "sensor.nowcast" }, nowcast([segment(-10, 40, "rain", 70)]), {
				hourly: hours(["rainy", 2], ["rainy", 2])
			}).rows()[2],
			"[weather-rainy] Rain now",
			"Rain without a known end is shown without a time"
		);
		assert.equal(
			event([segment(-200, -100, "rain", 90)]),
			"[weather-rainy] Rain at 09:00 \u2192 10:00",
			"An outdated nowcast is not used"
		);
	} finally {
		Date.now = realNow;
	}
});

test("the time format can differ from the user profile", () => {
	const realNow = Date.now;
	Date.now = () => now;
	try {
		const forecasts = { hourly: hours(["sunny", 0], ...Array(5).fill(["sunny", 0]), ["rainy", 2], ["sunny", 0]) };
		const event = (cardConfig) => createWeatherCard({ detailed: true, ...cardConfig }, {}, forecasts).rows()[2];
		assert.equal(event({ time_format: "24" }), "[weather-rainy] Rain at 14:00 \u2192 15:00");
		assert.match(event({ time_format: "12" }), /Rain at 0?2:00\s?pm/i);
	} finally {
		Date.now = realNow;
	}
});

test("only the forecasts that the weather entity supports are requested", () => {
	const state = { state: "sunny", attributes: { temperature: 20, supported_features: 1 } };
	const { subscriptions } = createWeatherCard({ detailed: true }, { "weather.home": state });
	assert.deepEqual(
		subscriptions.map(({ forecast_type: forecastType }) => forecastType),
		["daily"]
	);
});

test("one card can be shown at the bottom, which replaces the shift", () => {
	const flow = { type: "custom:power-flow-card-plus", entities: { grid: { entity: "sensor.grid" } } };
	const config = edit({ type, info_shift: "vertical" }, { bottom_card: flow });
	assert.deepEqual(config.bottom_card, flow);
	assert.equal(readSettings(config).bottom_card_type, flow.type);
	assert.deepEqual(edit(config, { bottom_card: undefined }), { type, info_shift: "vertical" });

	const { editor, change } = createEditor({ type, idle_time: 60 });
	const fields = () => editor.form.schema.map(({ name }) => name);
	assert.ok(fields().includes("info_shift") && !fields().includes("bottom_card"));
	change({ bottom_card_type: "tile" });
	assert.deepEqual(editor.events.at(-1).detail.config, { type, idle_time: 60, bottom_card: { type: "tile" } });
	assert.ok(!fields().includes("info_shift") && fields().includes("bottom_card"));
	change({ bottom_card: flow });
	assert.deepEqual(editor.events.at(-1).detail.config.bottom_card, flow);
	const types = editor.form.schema.find(({ name }) => name === "bottom_card_type").selector.select.options;
	assert.equal(types[0].value, "none");
	assert.ok(
		types.some(({ value }) => value === flow.type),
		"The current type can always be chosen"
	);
	change({ bottom_card_type: "none" });
	assert.deepEqual(editor.events.at(-1).detail.config, { type, idle_time: 60 });
});

test("the card at the bottom is hidden when it has nothing to show", () => {
	const flow = { type: "custom:flow", entities: { grid: { entity: "sensor.grid" }, solar: ["sensor.solar"] } };
	const isActive = (card, states) =>
		isBottomCardActive(card, {
			states: Object.fromEntries(Object.entries(states).map(([entityId, state]) => [entityId, { state }]))
		});
	assert.equal(isActive(flow, { "sensor.grid": "unknown", "sensor.solar": "unavailable" }), false);
	assert.equal(isActive(flow, { "sensor.grid": "0", "sensor.solar": "0.0" }), false);
	assert.equal(isActive(flow, { "sensor.grid": "0", "sensor.solar": "12" }), true);
	assert.equal(isActive(flow, { "sensor.grid": "-350", "sensor.solar": "unknown" }), true);
	const media = { type: "media-control", entity: "media_player.hifi" };
	assert.equal(isActive(media, { "media_player.hifi": "idle" }), false);
	assert.equal(isActive(media, { "media_player.hifi": "playing" }), true);
	const door = { type: "tile", entity: "binary_sensor.door" };
	assert.equal(isActive(door, { "binary_sensor.door": "off" }), true, "Off is a value of other entities");
	assert.equal(isActive({ type: "energy-distribution" }, {}), true);
	assert.equal(isActive(null, {}), false);
});

test("the card at the bottom is shrunk to fit below the info box, but never enlarged", () => {
	assert.equal(getBottomCardScale(300, 260), 1, "A card that fits keeps its size");
	assert.equal(getBottomCardScale(260, 260), 1);
	assert.equal(getBottomCardScale(195, 260), 0.75);
	assert.equal(getBottomCardScale(100, 300), 0.4, "It is never shrunk below 40 percent of its size");
	assert.equal(getBottomCardScale(-40, 260), 0.4, "An info box that reaches the bottom also gives the smallest size");
	assert.equal(getBottomCardScale(200, 0), 1, "A card that has not been laid out is left as it is");
	assert.equal(getBottomCardScale(200, undefined), 1);
	assert.ok(getBottomCardScale(200, 300) * 300 <= 200, "The scaled card is never taller than the space");
});

test("the black screen at night can be turned off and its hours changed", () => {
	const { editor, change } = createEditor({ type });
	const fields = () => editor.form.schema.map(({ name }) => name);
	assert.ok(fields().includes("black_screen_from") && fields().includes("black_screen_until"));
	assert.equal(editor.form.data.black_screen_from, "22:00");
	change({ black_screen_from: "21:30:00" });
	assert.deepEqual(editor.events.at(-1).detail.config, { type, black_screen_from: "21:30:00" });
	change({ black_screen_at_night: false });
	assert.ok(!fields().includes("black_screen_from") && !fields().includes("black_screen_until"));
	assert.deepEqual(editor.events.at(-1).detail.config, {
		type,
		black_screen_from: "21:30:00",
		black_screen_at_night: false
	});
});

test("the editor shows, sets and removes the rain nowcast of the weather card", () => {
	const weatherType = "custom:wallpanel-weather-card";
	const card = { type: weatherType, entity: "weather.home", detailed: true, nowcast_entity: "sensor.rain_nowcast" };
	assert.equal(readSettings({ type, cards: [card] }).weather_nowcast, "sensor.rain_nowcast");
	let config = edit({ type, cards: [card] }, { weather_nowcast: "sensor.other" });
	assert.deepEqual(config.cards, [{ ...card, nowcast_entity: "sensor.other" }]);
	config = edit(config, { weather_nowcast: undefined });
	assert.deepEqual(config.cards, [{ type: weatherType, entity: "weather.home", detailed: true }]);
	const { editor, change } = createEditor({ type, cards: [card] });
	const fields = () => editor.form.schema.map(({ name }) => name);
	assert.ok(fields().includes("weather_nowcast"));
	change({ weather_detailed: false });
	assert.ok(!fields().includes("weather_nowcast"), "The nowcast is only used by the detailed weather");
});

test("scene buttons show the chosen scenes and scripts at the chosen time of day", () => {
	const hass = (sun) => ({
		states: {
			"sun.sun": { state: sun, attributes: {} },
			"scene.evening": { state: "x", attributes: { friendly_name: "Evening", icon: "mdi:sofa" } },
			"script.goodnight": { state: "off", attributes: { friendly_name: "Goodnight" } }
		}
	});
	const cardConfig = { entity_1: "scene.evening", entity_2: "script.goodnight", show_2: "dark" };
	assert.deepEqual(getSceneButtons(hass("above_horizon"), cardConfig), [
		{ entityId: "scene.evening", name: "Evening", icon: "mdi:sofa" }
	]);
	assert.deepEqual(
		getSceneButtons(hass("below_horizon"), cardConfig).map(({ entityId }) => entityId),
		["scene.evening", "script.goodnight"]
	);
	assert.equal(getSceneButtons(hass("below_horizon"), cardConfig)[1].icon, "mdi:script-text-play");
	assert.deepEqual(getSceneButtons(hass("below_horizon"), { entity_1: "scene.evening", show_1: "light" }), []);
	assert.deepEqual(getSceneButtons(hass("above_horizon"), { entity_1: "scene.missing" }), []);
	const named = getSceneButtons(hass("above_horizon"), {
		entity_1: "scene.evening",
		name_1: "Relax",
		icon_1: "mdi:tea"
	});
	assert.deepEqual(named, [{ entityId: "scene.evening", name: "Relax", icon: "mdi:tea" }]);
	const getColor = (color) =>
		getSceneButtons(hass("above_horizon"), { entity_1: "scene.evening", color_1: color })[0].color;
	assert.equal(getColor("indigo"), "var(--indigo-color, indigo)");
	assert.equal(getColor("#3f51b5"), "#3f51b5");
});

test("a scene button is hidden while what it starts is already playing", () => {
	const isShown = (state) =>
		getSceneButtons(
			{
				states: {
					"script.music": { state: "off", attributes: {} },
					"media_player.hifi": { state, attributes: {} }
				}
			},
			{ entity_1: "script.music", hide_while_1: "media_player.hifi" }
		).length === 1;
	for (const state of ["playing", "buffering", "on"]) assert.equal(isShown(state), false);
	for (const state of ["paused", "idle", "off", "unavailable"]) assert.equal(isShown(state), true);
});

test("scene buttons notice a sensor that is on and a new event, and nothing else", () => {
	assert.equal(isNearSignal("off", "on"), true);
	assert.equal(isNearSignal("on", "off"), false);
	assert.equal(isNearSignal("unknown", "2026-01-01T10:00:00"), true);
	assert.equal(isNearSignal("2026-01-01T10:00:00", "2026-01-01T10:05:00"), true);
	assert.equal(isNearSignal("2026-01-01T10:00:00", "2026-01-01T10:00:00"), false);
	assert.equal(isNearSignal(undefined, "2026-01-01T10:00:00"), false);
	assert.equal(isNearSignal("2026-01-01T10:00:00", "unavailable"), false);
	assert.equal(isNearSignal("off", undefined), false);
});

test("the editor puts the scene buttons below the clock, above the weather", () => {
	const weatherType = "custom:wallpanel-weather-card";
	const sceneType = "custom:wallpanel-scene-buttons-card";
	const clock = { type: "custom:clock-card" };
	const weather = { type: weatherType, entity: "weather.home" };
	let config = edit({ type, cards: [clock, weather] }, { scene_1: "scene.evening" });
	assert.deepEqual(config.cards, [clock, { type: sceneType, entity_1: "scene.evening" }, weather]);
	assert.equal(readSettings(config).scene_1_show, "always");
	config = edit(config, { scene_2: "scene.goodnight", scene_2_show: "dark" });
	assert.deepEqual(config.cards[1], {
		type: sceneType,
		entity_1: "scene.evening",
		entity_2: "scene.goodnight",
		show_2: "dark"
	});
	assert.equal(readSettings(config).scene_2_show, "dark");
	config = edit(config, { scene_1: "" });
	assert.deepEqual(config.cards[1], { type: sceneType, entity_2: "scene.goodnight", show_2: "dark" });
	config = edit(config, { scene_2: undefined });
	assert.deepEqual(config.cards, [clock, weather], "The card is removed without scenes");
	assert.deepEqual(edit({ type }, { scene_1: "scene.evening" }).cards, [
		{ type: sceneType, entity_1: "scene.evening" }
	]);
	const { editor, change } = createEditor({ type });
	const fields = () => editor.form.schema.map(({ name }) => name);
	assert.ok(fields().includes("scene_1") && !fields().includes("scene_1_show"));
	change({ scene_1: "scene.evening" });
	assert.ok(fields().includes("scene_1_show"));
});

test("the scene buttons can sit against the bottom of the screen", () => {
	const sceneType = "custom:wallpanel-scene-buttons-card";
	const clock = { type: "custom:clock-card" };
	let config = edit({ type, cards: [clock] }, { scene_1: "scene.evening" });
	assert.equal(readSettings(config).scene_position, "clock", "Below the clock is the default");
	assert.deepEqual(config.cards[1], { type: sceneType, entity_1: "scene.evening" });
	config = edit(config, { scene_position: "bottom" });
	assert.deepEqual(config.cards[1], { type: sceneType, entity_1: "scene.evening", position: "bottom" });
	assert.equal(readSettings(config).scene_position, "bottom");
	config = edit(config, { scene_2: "scene.goodnight" });
	assert.equal(config.cards[1].position, "bottom", "Changing a button keeps the position");
	config = edit(config, { scene_position: "clock" });
	assert.equal("position" in config.cards[1], false, "The default is not stored");
	assert.equal(isBottomSceneButtonsCard({ type: sceneType, position: "bottom" }), true);
	assert.equal(isBottomSceneButtonsCard({ type: sceneType }), false, "The idle screen keeps it in the info box");
	assert.equal(isBottomSceneButtonsCard({ type: "tile", position: "bottom" }), false);
	const { editor, change } = createEditor({ type });
	const fields = () => editor.form.schema.map(({ name }) => name);
	assert.ok(!fields().includes("scene_position"), "The position is hidden without scenes");
	change({ scene_2: "scene.goodnight" });
	assert.ok(fields().includes("scene_position"));
	const form = WallpanelSceneButtonsCard.getConfigForm();
	const position = form.schema.find(({ name }) => name === "position");
	assert.deepEqual(
		position.selector.select.options.map(({ value }) => value),
		["clock", "bottom"]
	);
	assert.equal(form.computeLabel(position), "Position on the idle screen");
	assert.equal(form.computeLabel({ name: "entity_2" }), "Button 2");
});

test("a scene button starts its scene and shows that it did", async () => {
	const calls = [];
	const card = new WallpanelSceneButtonsCard();
	const container = new Element();
	container.classList = { contains: (name) => name === "wp-card" };
	card.closest = () => container;
	card.setConfig({ entity_1: "scene.evening", entity_2: "script.goodnight", show_2: "dark" });
	card.hass = {
		states: { "sun.sun": { state: "above_horizon" }, "scene.evening": { attributes: { friendly_name: "Evening" } } },
		callService: async (...args) => calls.push(args)
	};
	assert.equal(card.hidden, false);
	assert.equal(container.style.display, "");
	const [, buttons] = card.shadowRoot.children;
	const [button] = buttons.children;
	assert.equal(buttons.children.length, 1, "The second button is only shown when it is dark");
	assert.equal(button.dataset.wallpanelAction, "scene.evening");
	const [icon, label] = button.children;
	assert.equal(icon.attributes.icon, "mdi:palette", "Each square shows an icon");
	assert.equal(label.className, "name");
	assert.equal(label.children[0], "Evening", "The name is shown under the icon");
	assert.equal(button.title, "Evening");
	assert.equal(button.attributes["aria-label"], "Evening", "The full name is read out");
	button.listeners.click();
	await settle();
	assert.deepEqual(calls, [["scene", "turn_on", { entity_id: "scene.evening" }]]);
	assert.equal(button.children[0].attributes.icon, "mdi:check");
	card.hass = { states: { "sun.sun": { state: "above_horizon" } }, callService: async () => {} };
	assert.equal(card.hidden, true);
	assert.equal(container.style.display, "none", "Without buttons the card takes no space on the idle screen");
});

test("the weather and scene cards only react to their own entities", () => {
	const realNow = Date.now;
	let time = now;
	Date.now = () => time;
	try {
		const { card, hass, rows } = createWeatherCard(
			{ temperature_entity: "sensor.outside" },
			{ "sensor.outside": { state: "20" } }
		);
		const scenes = new WallpanelSceneButtonsCard();
		scenes.setConfig({ entity_1: "scene.night" });
		let renders = 0;
		for (const element of [card, scenes]) {
			const render = element.render;
			element.render = function () {
				renders++;
				render.call(this);
			};
		}
		const update = (states) => {
			hass.states = { ...hass.states, ...states };
			renders = 0;
			card.hass = { ...hass };
			scenes.hass = { ...hass };
			return renders;
		};
		assert.equal(update({ "scene.night": { attributes: {} } }), 1);
		assert.equal(update({ "sensor.battery": { state: "1" } }), 0, "Other entities are ignored");
		assert.equal(update({ "sensor.outside": { state: "25.2" } }), 1);
		assert.equal(rows()[0], "[weather-sunny] 25°");
		assert.equal(update({ "sun.sun": { state: "below_horizon" } }), 2);
		time += 60000;
		assert.equal(update({}), 2, "Texts that depend on the time are updated every minute");
		assert.equal(update({}), 0);
	} finally {
		Date.now = realNow;
	}
});

const powerConfig = {
	entity_1: "sensor.solar",
	name_1: "Solar",
	max_1: 8000,
	color_1: "more_is_greener",
	entity_2: "sensor.grid",
	name_2: "Grid",
	entity_3: "sensor.home",
	battery_entity: "sensor.charge"
};
function createPowerHass(solar, grid, home, charge) {
	const power = (state, name) => ({ state, attributes: { unit_of_measurement: "W", friendly_name: name } });
	return {
		states: {
			"sensor.solar": power(solar, "PV"),
			"sensor.grid": power(grid, "Mains"),
			"sensor.home": power(home, "House"),
			"sensor.charge": { state: charge, attributes: { unit_of_measurement: "%" } }
		}
	};
}
const getHue = (color) => Number(/^hsl\((\d+),/.exec(color)[1]);

test("the power card shows kilowatts, names and the share of the maximum", () => {
	const { values, battery } = getPowerView(createPowerHass("5180", "0", "2090", "66.4"), powerConfig);
	assert.deepEqual(
		values.map(({ name, text, unit, isZero, percent }) => [name, text, unit, isZero, percent]),
		[
			["Solar", "5.2", "kW", false, 65],
			["Grid", "0", "kW", true, 0],
			["House", "2.1", "kW", false, 21]
		]
	);
	assert.equal(battery.percent, 66);
	assert.equal(battery.segments, 16);
	const extremes = getPowerView(createPowerHass("20", "unavailable", "-15000", "100"), powerConfig).values;
	assert.deepEqual(
		extremes.map(({ text, isZero, percent }) => [text, isZero, percent]),
		[
			["0", true, 0],
			["–", true, 0],
			["-15", false, 100]
		]
	);
	assert.equal(getPowerView(createPowerHass("1", "1", "1", "unknown"), powerConfig).battery, null);
});

test("more solar power and charge are greener, more power from the grid is redder", () => {
	const views = [0, 1000, 3000, 6000, 9000].map((power) =>
		getPowerView(createPowerHass(`${power}`, `${power}`, "0", `${power / 90}`), powerConfig)
	);
	for (let i = 1; i < views.length; i++) {
		const hues = ([previous, view]) => [getHue(previous), getHue(view)];
		const [solarBefore, solar] = hues([views[i - 1].values[0].color, views[i].values[0].color]);
		const [gridBefore, grid] = hues([views[i - 1].values[1].color, views[i].values[1].color]);
		const [chargeBefore, charge] = hues([views[i - 1].battery.color, views[i].battery.color]);
		assert.ok(solar >= solarBefore && grid < gridBefore && charge >= chargeBefore);
	}
	assert.equal(getHue(views[0].values[0].color), 35, "Little solar power is orange, not red");
	assert.equal(getHue(views[4].values[0].color), 125);
	assert.equal(getHue(views[0].battery.color), 0);
	const fixed = getPowerView(createPowerHass("1", "1", "1", "1"), { ...powerConfig, color_2: "#2196f3" });
	assert.equal(fixed.values[1].color, "#2196f3");
});

test("the quiet power line only has a color for what needs attention", () => {
	const quietConfig = {
		...powerConfig,
		compact: true,
		icon_1: "mdi:solar-power-variant",
		warn_2: 5000,
		battery_power_entity: "sensor.battery_power"
	};
	const createHass = (grid, charge, batteryPower) => {
		const hass = createPowerHass("1544", grid, "2177", charge);
		hass.states["sensor.battery_power"] = { state: batteryPower, attributes: { unit_of_measurement: "W" } };
		return hass;
	};
	const view = (...states) => getPowerView(createHass(...states), quietConfig);
	const { values, battery } = view("0", "36", "-940");
	assert.deepEqual(
		values.map(({ text, unit }) => `${text} ${unit}`),
		["1.5 kW", "0 kW", "2.2 kW", "0.9 kW"]
	);
	assert.equal(values[0].icon, "mdi:solar-power-variant");
	assert.ok(values[1].isZero && !values.some(({ isWarning }) => isWarning));
	assert.equal(battery.color, "");
	const getIcon = ([power, charge]) => view("0", charge, power).values[3].icon;
	assert.deepEqual(
		[
			["-940", "36"],
			["1200", "36"],
			["10", "72"],
			["-940", "2"],
			["-940", "98"],
			["-940", "unknown"]
		].map(getIcon),
		["battery-40", "battery-charging", "battery-70", "battery-10", "battery", "battery"].map((icon) => `mdi:${icon}`)
	);
	assert.equal(view("5200", "36", "0").values[1].isWarning, true);
	assert.notEqual(view("0", "29", "0").battery.color, "");
	assert.equal(getHue(view("0", "14", "0").battery.color), 0);

	const card = new WallpanelPowerCard();
	card.setConfig(quietConfig);
	card.hass = createHass("0", "36", "-940");
	const [entries, line] = card.shadowRoot.children[1].children;
	assert.equal(entries.children.length, 4);
	assert.equal(line.children.length, 2, "The icon of the battery is only shown once");
	assert.equal(line.children[0].children.filter(({ style }) => style.background).length, 9);
});

test("QR codes are the same as those of a reference library", () => {
	const { createHash } = require("node:crypto");
	const rows = getQrCode("http://192.168.20.6:8095/?join=ABC123");
	assert.equal(rows.length, 29);
	const hash = createHash("md5")
		.update(rows.map((row) => row.join("")).join("\n"))
		.digest("hex");
	assert.equal(hash, "e4558b162677dda25d632a016077c079");
	assert.equal(getQrCode("x".repeat(106)).length, 41);
	assert.equal(getQrCode("x".repeat(107)), null, "The text is too long");
});

test("the code of a Wi-Fi waits for its password and escapes special characters", () => {
	const get = (state, cardConfig = { wifi_ssid: "Home", wifi_password_entity: "input_text.wifi" }) =>
		getWifiText({ states: { "input_text.wifi": { state } } }, cardConfig);
	assert.equal(get("secret"), "WIFI:T:WPA;S:Home;P:secret;;");
	assert.equal(get('a;b:c\\"'), 'WIFI:T:WPA;S:Home;P:a\\;b\\:c\\\\\\";;');
	for (const state of ["", "unknown", "unavailable"]) assert.equal(get(state), null);
	assert.equal(get("", { wifi_ssid: "Guests" }), "WIFI:T:nopass;S:Guests;;");
	assert.equal(get("secret", {}), null);

	const card = new WallpanelQrCard();
	card.setConfig({ text: "https://ha.local", wifi_ssid: "Home", wifi_password_entity: "input_text.wifi" });
	const show = (state) => {
		card.hass = { states: { "input_text.wifi": { state } } };
		return card.shadowRoot.children[1].children.length;
	};
	assert.equal(show(""), 1);
	assert.equal(show("secret"), 2, "The code appears once the password is entered");
});

test("the code of a party is fetched when the party starts, also for a detached card", async () => {
	const calls = [];
	const createHass = (state) => ({
		states: { "input_boolean.party": { state } },
		callWS: async ({ type: command, slug }) => {
			calls.push(`${command} ${slug}`);
			return command === "supervisor/ingress/session"
				? { session: "abc" }
				: { ingress_url: "/api/hassio_ingress/xyz/" };
		}
	});
	const { fetch, location } = globalThis;
	globalThis.location = { protocol: "http:" };
	globalThis.fetch = async (url) => {
		calls.push(url);
		return { ok: true, json: async () => "http://ma.local/?join=ABC123" };
	};
	try {
		const card = new WallpanelQrCard();
		card.isConnected = false;
		card.setConfig({ party_app: "music", show_while: "input_boolean.party" });
		card.hass = createHass("off");
		assert.ok(card.hidden && !calls.length);
		card.hass = createHass("on");
		await settle();
		assert.deepEqual(calls, [
			"supervisor/ingress/session music",
			"supervisor/ingress/info music",
			"/api/hassio_ingress/xyz/api"
		]);
		assert.ok(!card.hidden && card.shadowRoot);
		card.hass = createHass("off");
		assert.ok(card.hidden);
	} finally {
		Object.assign(globalThis, { fetch, location });
	}
});

test("a lost grid is red and makes a low battery flash", () => {
	const lossConfig = { ...powerConfig, compact: true, supply_entity_2: "sensor.grid_voltage" };
	const createHass = (voltage, charge) => {
		const hass = createPowerHass("0", "0", "900", charge);
		hass.states["sensor.grid_voltage"] = { state: voltage, attributes: { unit_of_measurement: "V" } };
		return hass;
	};
	const getState = (voltage, charge, config = lossConfig) => {
		const { values, battery } = getPowerView(createHass(voltage, charge), config);
		return [Boolean(values[1].isLost), Boolean(battery.isAlarm)];
	};
	assert.deepEqual(getState("246.1", "20"), [false, false]);
	assert.deepEqual(getState("0", "60"), [true, false]);
	assert.deepEqual(getState("0", "30"), [true, false]);
	assert.deepEqual(getState("0", "29"), [true, true]);
	assert.deepEqual(getState("off", "29"), [true, true]);
	for (const state of ["on", "unknown", "unavailable", ""]) assert.deepEqual(getState(state, "29"), [false, false]);
	assert.equal(getState("0", "29", { ...lossConfig, compact: false })[1], true);

	const card = new WallpanelPowerCard();
	card.setConfig(lossConfig);
	card.hass = createHass("246", "29");
	const getClasses = () => {
		const [entries, line] = card.shadowRoot.children[1].children;
		return [entries.children[1].className, line.className];
	};
	assert.deepEqual(getClasses(), ["entry zero", "battery"]);
	card.hass = createHass("0", "29");
	assert.deepEqual(getClasses(), ["entry zero lost", "battery alarm"], "The card follows the voltage");
});

const createMusicHass = (state, attributes = {}, callService = async () => {}) => ({
	hassUrl: (url) => `http://ha.local${url}`,
	callService,
	states: {
		"media_player.hifi": {
			state,
			last_changed: new Date().toISOString(),
			attributes: {
				media_title: "Song",
				media_artist: "Artist",
				entity_picture: "http://player.local/cover.jpg",
				entity_picture_local: "/api/cover",
				volume_level: 0.47,
				supported_features: 4 + 32,
				...attributes
			}
		}
	}
});

test("the music is shown while it plays and for a while after a pause", () => {
	const now = Date.now();
	const minute = 60000;
	const view = (state, attributes, playedAt) =>
		getMusicView(createMusicHass(state, attributes), "media_player.hifi", now, playedAt);
	assert.deepEqual(view("playing"), {
		title: "Song",
		artist: "Artist",
		picture: "http://ha.local/api/cover",
		isPlaying: true,
		hasNext: true,
		volume: 47
	});
	assert.equal(view("paused").isPlaying, false);
	assert.equal(view("paused", {}, now - 11 * minute), null, "Music that was paused long ago is over");
	assert.equal(view("idle"), null, "A player that was idle all along has no music");
	assert.equal(view("idle", {}, now - minute).isPlaying, false, "A player can be idle soon after a pause");
	assert.equal(view("idle", {}, now - 11 * minute), null);
	assert.equal(view("idle", { media_title: undefined }, now - minute), null);
	for (const state of ["off", "standby", "unavailable", "unknown"]) assert.equal(view(state, {}, now), null);
	assert.equal(getMusicView({ states: {} }, "media_player.hifi", now, now), null);
	const simple = view("playing", { supported_features: 1, media_title: undefined, friendly_name: "HiFi" });
	assert.deepEqual([simple.title, simple.hasNext, simple.volume], ["HiFi", false, null]);
});

test("the music controls answer at once and send quick volume touches as one change", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const calls = [];
	const callService = async (domain, service, data) => calls.push([service, data]);
	const entity_id = "media_player.hifi";
	const card = new WallpanelMusicCard();
	card.setConfig({ entity: entity_id, color: "purple" });
	card.hass = createMusicHass("off", {}, callService);
	assert.ok(card.hidden && !card.shadowRoot, "Without music there is no card");
	card.hass = createMusicHass("playing", {}, callService);
	const { play, next, quieter, louder, title, controls } = card.elements;
	const press = (button) => button.listeners.click();
	assert.equal(card.hidden, false);
	assert.equal(title.children[0], "Song");
	assert.equal(controls.style.color, "var(--purple-color, purple)");
	press(play);
	assert.equal(play.children[0].attributes.icon, "mdi:play");
	press(next);
	assert.deepEqual(calls.splice(0), [
		["media_pause", { entity_id }],
		["media_next_track", { entity_id }]
	]);
	press(louder);
	press(louder);
	press(quieter);
	press(louder);
	assert.equal(calls.length, 0);
	t.mock.timers.tick(300);
	assert.deepEqual(calls.splice(0), [["volume_set", { entity_id, volume_level: 0.57 }]]);
	t.mock.timers.tick(4000);
	assert.equal(play.children[0].attributes.icon, "mdi:pause", "Without an answer the card shows the player's state");
	card.hass = createMusicHass("playing", { volume_level: 0.98 }, callService);
	press(louder);
	t.mock.timers.tick(300);
	assert.equal(calls[0][1].volume_level, 1);
	t.mock.timers.tick(4000);
	card.hass = createMusicHass("playing", { volume_level: undefined }, callService);
	assert.deepEqual([quieter.style.display, louder.style.display], ["none", "none"]);
});

test("a music control that fails turns red and takes its change back", async () => {
	const card = new WallpanelMusicCard();
	card.setConfig({ entity: "media_player.hifi" });
	card.hass = createMusicHass("playing", {}, async () => {
		throw new Error("No connection");
	});
	const { play } = card.elements;
	play.listeners.click();
	assert.equal(play.children[0].attributes.icon, "mdi:play");
	await settle();
	assert.equal(play.children[0].attributes.icon, "mdi:pause");
	assert.ok(play.classList.contains("failed"));
});

test("the editor adds, changes and removes the music card", () => {
	const weather = { type: "custom:wallpanel-weather-card", entity: "weather.home" };
	const music = (entity) => ({ type: "custom:wallpanel-music-card", entity });
	let config = edit({ type, cards: [weather] }, { music: "media_player.hifi" });
	assert.deepEqual(config.cards, [weather, music("media_player.hifi")]);
	assert.equal(readSettings(config).music, "media_player.hifi");
	config = edit(config, { music: "media_player.patio" });
	assert.deepEqual(config.cards, [weather, music("media_player.patio")]);
	assert.deepEqual(edit(config, { music: undefined }).cards, [weather]);
});

test("the power card draws the battery as a dashed line", () => {
	const card = new WallpanelPowerCard();
	card.setConfig(powerConfig);
	card.hass = createPowerHass("5180", "0", "2090", "50");
	const [, values, battery] = card.shadowRoot.children;
	assert.equal(values.children.length, 3);
	const segments = battery.children[1].children;
	assert.equal(segments.length, 24);
	assert.equal(segments.filter(({ style }) => style.background).length, 12);
	card.hass = createPowerHass("5180", "0", "2090", "unavailable");
	assert.equal(card.shadowRoot.children.length, 2, "Without a known charge there is no line");
	assert.ok(
		isBottomCardActive({ type: "custom:wallpanel-power-card", ...powerConfig }, createPowerHass("0", "0", "0", "50"))
	);
});
