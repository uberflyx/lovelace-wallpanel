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
	}
	setAttribute(name, value) {
		this.attributes[name] = value;
	}
	attachShadow() {
		this.shadowRoot = new Element();
		return this.shadowRoot;
	}
	append(...children) {
		this.children.push(...children);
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
const { WallpanelCard, WallpanelCardEditor, readSettings, validateSettings, applySettings, extractWallpanelConfig } =
	new Function(
		"HTMLElement",
		"document",
		"logger",
		"screen",
		"devicePixelRatio",
		`${part("const defaultConfig", "let dashboardConfig")}
		${part("function normalizeImageUrl", "function getConfigEntityConfig")}
		${part("// Returns the configuration of the first WallPanel card", "function getDashboardWallpanelConfig")}
		${part("const cardStyles", "if (!customElements.get(wallpanelCardType))")}
		return { WallpanelCard, WallpanelCardEditor, readSettings, validateSettings, applySettings, extractWallpanelConfig };`
	)(Element, { createElement: () => new Element() }, { debug() {} }, { width: 480, height: 320 }, 1.5);

const type = "custom:wallpanel-card";
function edit(cardConfig, changes) {
	const previous = readSettings(cardConfig);
	const settings = { ...previous, ...changes };
	assert.deepEqual(validateSettings(settings, previous), {});
	return applySettings(cardConfig, settings, previous);
}
function createEditor(cardConfig, users = []) {
	const editor = new WallpanelCardEditor();
	editor.setConfig(cardConfig);
	editor.hass = { callWS: async () => users };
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

test("the picture hint shows the screen size of the device", () => {
	const { editor } = createEditor({ type });
	assert.match(editor.form.computeHelper({ name: "media" }), /This device is 720 × 480 pixels\.$/);
});

test("the card is only visible while editing", () => {
	const card = new WallpanelCard();
	card.setConfig({ type });
	card.connectedCallback();
	assert.equal(card.hidden, true);
	card.preview = true;
	assert.equal(card.hidden, false);
	assert.deepEqual(card.events.at(-1).detail, { value: true });
	card.preview = false;
	assert.equal(card.hidden, true);
});
