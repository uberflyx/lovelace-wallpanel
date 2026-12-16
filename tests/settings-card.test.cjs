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
	}
	attachShadow() {
		this.shadowRoot = new Element();
	}
	append(...children) {
		this.children.push(...children);
	}
	appendChild(child) {
		this.children.push(child);
	}
	replaceChildren(...children) {
		this.children = children;
	}
	addEventListener(type, listener) {
		this.listeners[type] = listener;
	}
}
const { WallpanelSettingsCard, readSettings, validateSettings, applySettings } = new Function(
	"HTMLElement",
	"document",
	"window",
	"screen",
	"devicePixelRatio",
	`${part("const defaultConfig", "let dashboardConfig")}
	${part("function normalizeImageUrl", "function getConfigEntityConfig")}
	${part("const settingsCardStyles", 'if (!customElements.get("wallpanel-settings-card"))')}
	return { WallpanelSettingsCard, readSettings, validateSettings, applySettings };`
)(
	Element,
	{ createElement: () => new Element() },
	{ location: { pathname: "/panel/home" } },
	{ width: 480, height: 320 },
	1.5
);

function edit(wallpanelConfig, changes) {
	const previous = readSettings(wallpanelConfig);
	const settings = { ...previous, ...changes };
	assert.deepEqual(validateSettings(settings, previous), {});
	applySettings(wallpanelConfig, settings, previous);
	return wallpanelConfig;
}

function createCard(dashboards, { admin = true, cardConfig = {}, failOn } = {}) {
	const saved = {};
	const card = new WallpanelSettingsCard();
	card.setConfig({ dashboards: Object.keys(dashboards), ...cardConfig });
	card.hass = {
		user: { is_admin: admin },
		async callWS(message) {
			const key = message.url_path ?? "lovelace";
			if (message.type === "lovelace/config") return dashboards[key];
			assert.equal(message.type, "lovelace/config/save");
			if (key === failOn) throw new Error("not allowed");
			saved[key] = message.config;
		}
	};
	return { card, saved };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const change = (card, value) => card.form.listeners["value-changed"]({ stopPropagation() {}, detail: { value } });

test("saving without changes keeps the configuration", () => {
	const config = {
		enabled: true,
		show_images: true,
		image_url: "immich+https://example.com/api",
		pin: "${entity:input_text.pin}",
		cards: [{ type: "clock" }],
		style: { "wallpanel-screensaver-info-box": { color: "red" } }
	};
	assert.deepEqual(edit(structuredClone(config), {}), config);
});

test("a picture, a folder and a web address are stored as background", () => {
	const picture = { media_content_id: "media-source://image_upload/abc", media_content_type: "image/png" };
	const config = edit({ show_images: false }, { background: "media", media: picture });
	assert.equal(config.show_images, true);
	assert.equal(config.image_url, picture.media_content_id);
	assert.equal(config.media_type, "image");
	assert.equal(readSettings(config).background, "media");

	const folder = { media_content_id: "media-source://media_source/local/My%20photos", media_content_type: "" };
	edit(config, { media: folder });
	assert.equal(config.image_url, folder.media_content_id);
	assert.equal(config.media_type, "auto");
	assert.equal(readSettings(config).media.metadata.title, "My photos");

	edit(config, { background: "url", url: "https://example.com/a.jpg" });
	assert.equal(config.image_url, "https://example.com/a.jpg");
	assert.equal(readSettings(config).background, "url");

	edit(config, { background: "none" });
	assert.equal(config.show_images, false);
	assert.equal(readSettings(config).background, "none");
});

test("the PIN is stored as text and can be removed", () => {
	const config = edit({}, { pin: "0482" });
	assert.equal(config.pin, "0482");
	assert.ok(!("pin" in edit(config, { pin: "" })));
});

test("darkening the background keeps other styles", () => {
	const config = edit(
		{ style: { "wallpanel-screensaver-image-overlay": { opacity: 1 }, other: { a: 1 } } },
		{ dim: 35 }
	);
	assert.deepEqual(config.style, {
		"wallpanel-screensaver-image-overlay": { opacity: 1, background: "rgba(0, 0, 0, 0.35)" },
		other: { a: 1 }
	});
	assert.equal(readSettings(config).dim, 35);
});

test("invalid values are refused", () => {
	const previous = readSettings({});
	const errors = (changes) => Object.keys(validateSettings({ ...previous, ...changes }, previous));
	for (const pin of ["12", "abcd", "1234567890123", "12 34"]) assert.deepEqual(errors({ pin }), ["pin"]);
	for (const url of ["", "javascript:alert(1)", "iframe+https://example.com", "data:text/html,x"]) {
		assert.deepEqual(errors({ background: "url", url }), ["url"]);
	}
	assert.deepEqual(errors({ background: "media", media: undefined }), ["media"]);
	assert.deepEqual(errors({ background: "media", media: { media_content_id: "https://example.com" } }), ["media"]);
});

test("the card saves the profile on every dashboard and keeps everything else", async () => {
	const dashboards = {
		panel: { views: [{ path: "home" }], wallpanel: { profiles: { "user.house": { idle_time: 120, cards: [1] } } } },
		lovelace: { views: [], title: "Rooms" }
	};
	const before = structuredClone(dashboards);
	const { card, saved } = createCard(dashboards, { cardConfig: { profile: "user.house" } });
	await settle();
	assert.equal(card.form.data.idle_time, 120);
	change(card, { pin: "2580", idle_time: 60 });
	await card.save();
	assert.equal(card.message.alertType, "success");
	assert.deepEqual(saved.panel.views, before.panel.views);
	assert.deepEqual(saved.panel.wallpanel.profiles["user.house"].cards, [1]);
	assert.equal(saved.lovelace.title, "Rooms");
	for (const dashboard of ["panel", "lovelace"]) {
		assert.equal(saved[dashboard].wallpanel.profiles["user.house"].pin, "2580");
		assert.equal(saved[dashboard].wallpanel.profiles["user.house"].idle_time, 60);
	}
	assert.deepEqual(dashboards, before, "The shared configuration objects are not modified");
});

test("nothing is saved when a field is invalid", async () => {
	const { card, saved } = createCard({ panel: { views: [] } });
	await settle();
	change(card, { pin: "1" });
	await card.save();
	assert.deepEqual(saved, {});
	assert.ok(card.form.error.pin);
	assert.equal(card.message.alertType, "error");
});

test("a failed save is reported", async () => {
	const { card } = createCard({ panel: { views: [] }, rooms: { views: [] } }, { failOn: "rooms" });
	await settle();
	change(card, { idle_time: 30 });
	await card.save();
	assert.equal(card.message.alertType, "error");
	assert.match(card.message.textContent, /'rooms'.*not allowed/);
	assert.equal(card.saveButton.disabled, false);
});

test("the settings are not loaded for other users", async () => {
	const { card } = createCard({ panel: { wallpanel: { pin: "2580" } } }, { admin: false });
	await settle();
	assert.equal(card.settings, null);
	assert.equal(card.form.hidden, true);
	assert.match(card.message.textContent, /Only administrators/);
});

test("the picture hint shows the screen size", () => {
	const hint = (cardConfig) => createCard({ panel: {} }, { cardConfig }).card.form.computeHelper({ name: "media" });
	assert.match(hint({}), /This device is 720 × 480 pixels\.$/);
	assert.match(hint({ screen_size: "800x480" }), /The panel is 800 × 480 pixels\.$/);
});

test("a card without dashboards is refused", () => {
	assert.throws(() => new WallpanelSettingsCard().setConfig({}), /dashboards/);
});
