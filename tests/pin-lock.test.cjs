const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const chromium = process.env.CHROMIUM_BIN || "chromium";
const available = spawnSync(chromium, ["--version"], { encoding: "utf8" });
const source = fs.readFileSync(path.join(__dirname, "../wallpanel-src.js"), "utf8");
const skip =
	available.error?.code === "ENOENT" ? "Install Chromium or set CHROMIUM_BIN to run browser interaction tests" : false;

// Loads the complete WallPanel source into a minimal stand-in for the Home Assistant
// frontend. Each phase is a separate page load in the same browser profile.
function page(wallpanelConfig, script) {
	return `<!doctype html>
<body>
<button id="dashboard" style="position:fixed;inset:0;width:100%;height:100%">Dashboard</button>
<home-assistant></home-assistant>
<pre id="result"></pre>
<script>
customElements.define("hui-view-container", class extends HTMLElement {});
customElements.define("hui-view", class extends HTMLElement {});
const ha = document.querySelector("home-assistant");
const serviceCalls = [];
ha.hass = {
  states: { "input_boolean.screensaver": { state: "off", last_changed: new Date(0).toISOString() } },
  user: { id: "1", username: "panel", name: "Panel" },
  connection: { subscribeEvents() {} },
  callService: async (domain, service, data) => { serviceCalls.push(domain + "." + service); }
};
ha.provideHass = () => {};
ha._updateHass = (update) => { ha.hass = { ...ha.hass, ...update }; };
const main = document.createElement("home-assistant-main");
ha.attachShadow({ mode: "open" }).appendChild(main);
const panelLovelace = document.createElement("ha-panel-lovelace");
main.attachShadow({ mode: "open" }).appendChild(panelLovelace);
const dashboard = { wallpanel: Object.assign({
  enabled: true, show_images: false, idle_time: 0, wait_for_browser_mod_time: 0, alert_errors: false,
  control_reactivation_time: 0, fade_out_time_interaction: 0, screensaver_buttons: [], black_screen_at_night: false,
  screensaver_entity: "input_boolean.screensaver"
}, ${JSON.stringify(wallpanelConfig)}) };
panelLovelace.lovelace = { config: dashboard, rawConfig: dashboard };
const consoleText = [];
for (const level of ["debug", "info", "warn", "error"]) {
  console[level] = (...args) => consoleText.push(args.map((arg) => {
    try { return typeof arg === "string" ? arg : JSON.stringify(arg); } catch { return String(arg); }
  }).join(" "));
}
let dashboardClicks = 0;
document.getElementById("dashboard").onclick = () => dashboardClicks++;
let checks = 0;
function check(condition, message) {
  checks++;
  if (!condition) throw new Error(message);
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function targetAt(x, y) {
  let target = document.elementFromPoint(x, y);
  while (target?.shadowRoot) {
    const inner = target.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === target) break;
    target = inner;
  }
  return target;
}
function touch(type, target, x, y) {
  const point = new Touch({ identifier: 1, target, clientX: x, clientY: y });
  return target.dispatchEvent(new TouchEvent(type, {
    bubbles: true, composed: true, cancelable: true,
    touches: type === "touchstart" ? [point] : [], changedTouches: [point]
  }));
}
// A tap as a browser sends it: the click only follows if touchend was not cancelled.
function tapAt(x, y) {
  const target = targetAt(x, y);
  touch("touchstart", target, x, y);
  if (touch("touchend", target, x, y)) {
    target.dispatchEvent(new MouseEvent("click", {
      bubbles: true, composed: true, cancelable: true, detail: 1, clientX: x, clientY: y
    }));
  }
  return target;
}
const tapScreen = () => tapAt(innerWidth / 2, innerHeight / 3);
function tapKey(key) {
  const rect = wallpanel.pinKeys.querySelector('[data-key="' + key + '"]').getBoundingClientRect();
  const target = tapAt(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return target?.dataset?.key === key;
}
const enter = (pin) => [...pin].forEach((digit) => check(tapKey(digit), "Key " + digit + " receives the tap"));
const press = (key) => !document.body.dispatchEvent(new KeyboardEvent("keydown", {
  key, bubbles: true, composed: true, cancelable: true
}));
const locked = () => wallpanel.screensaverRunning() && !wallpanel.hasAttribute("inert") &&
  wallpanel.style.visibility === "visible" && targetAt(innerWidth / 2, innerHeight / 2)?.id !== "dashboard";
</script>
<script>
${source.replace(/<\/script/g, "<\\/script")}
</script>
<script>
(async () => {
  await wait(300);
  check(wallpanel, "WallPanel started");
  ${script}
  document.getElementById("result").textContent = "PASS " + checks + " browser checks";
})().catch((error) => {
  document.getElementById("result").textContent = "FAIL " + error.stack;
});
</script>`;
}

function runPhases(...phases) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wallpanel-pin-"));
	try {
		const file = path.join(directory, "test.html");
		phases.forEach(([config, script, query = ""], index) => {
			fs.writeFileSync(file, page(config, script));
			const result = spawnSync(
				chromium,
				[
					"--headless",
					"--no-sandbox",
					"--disable-gpu",
					"--disable-background-networking",
					"--no-first-run",
					"--no-default-browser-check",
					"--disable-extensions",
					"--window-size=720,720",
					`--user-data-dir=${path.join(directory, "profile")}`,
					"--virtual-time-budget=60000",
					"--dump-dom",
					pathToFileURL(file).href + query
				],
				{ encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024 }
			);
			assert.equal(result.status, 0, result.stderr || result.error?.message);
			const output = result.stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1];
			assert.match(output || "", /^PASS \d+ browser checks$/, `Phase ${index + 1}: ${output || result.stderr}`);
		});
	} finally {
		try {
			fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
		} catch {
			// Windows may keep profile files open after the browser exits.
		}
	}
}

test("without a PIN a tap still ends the screensaver", { skip }, () => {
	runPhases([
		{},
		`
  await wallpanel.startScreensaver();
  check(locked(), "Screensaver covers the dashboard");
  tapScreen();
  check(!wallpanel.screensaverRunning() && wallpanel.hasAttribute("inert"), "Tap returns to the dashboard");
  check(dashboardClicks === 0, "The dismissing tap does not reach the dashboard");
  await wallpanel.startScreensaver();
  wallpanel.stopScreensaver();
  check(!wallpanel.screensaverRunning(), "The stop API works");
`
	]);
});

test("only the correct PIN ends a locked screensaver", { skip }, () => {
	runPhases([
		{ pin: "0482", pin_title: "Kitchen PIN", pin_pad_timeout: 5 },
		`
  await wallpanel.startScreensaver();
  check(locked() && !wallpanel.pinPadVisible(), "The PIN pad stays hidden until a tap");
  tapScreen();
  check(locked() && wallpanel.pinPadVisible(), "A tap shows the PIN pad");
  check(wallpanel.pinTitle.textContent === "Kitchen PIN", "The title is configurable");
  enter("1111");
  check(locked() && wallpanel.pinPadVisible(), "A wrong PIN does not unlock");
  enter("04");
  tapKey("Backspace");
  check(wallpanel.pinEntry === "0", "Delete removes one digit");
  enter("48");
  tapKey("Escape");
  check(locked() && !wallpanel.pinPadVisible(), "Cancel returns to the screensaver");
  tapScreen();
  check(wallpanel.pinEntry === "", "A cancelled entry is discarded");
  tapAt(8, 8);
  check(locked() && !wallpanel.pinPadVisible(), "A tap beside the keys closes the PIN pad");
  tapScreen();
  enter("0");
  await wait(5500);
  check(locked() && !wallpanel.pinPadVisible(), "The PIN pad times out");
  tapScreen();
  enter("0482");
  check(!wallpanel.screensaverRunning() && wallpanel.hasAttribute("inert"), "The correct PIN unlocks");
  check(dashboardClicks === 0, "No tap reaches the dashboard while locked");
  await wait(50);
  tapAt(innerWidth / 2, innerHeight / 2);
  check(dashboardClicks === 1, "The dashboard works after unlocking");
`
	]);
});

test("at night the first tap shows the idle screen and the next one the PIN pad", { skip }, () => {
	const time = (offset) => {
		const date = new Date(Date.now() + offset);
		return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
	};
	runPhases([
		{
			pin: "0482",
			idle_time: 2,
			fade_in_time: 0,
			black_screen_at_night: true,
			black_screen_from: time(-3600000),
			black_screen_until: time(3600000)
		},
		`
  const black = () => getComputedStyle(wallpanel.screensaverOverlay).backgroundColor === "rgb(0, 0, 0)";
  await wallpanel.startScreensaver();
  check(locked() && black(), "At night the idle screen starts black");
  tapScreen();
  check(locked() && !black() && !wallpanel.pinPadVisible(), "The first tap shows the idle screen");
  await wait(600);
  tapScreen();
  check(locked() && wallpanel.pinPadVisible(), "The next tap shows the PIN pad");
  tapKey("Escape");
  await wait(2500);
  wallpanel.updateScreensaver();
  check(locked() && black(), "Without input the screen turns black again");
  tapScreen();
  await wait(600);
  tapScreen();
  enter("0482");
  check(!wallpanel.screensaverRunning(), "The PIN unlocks");
  check(dashboardClicks === 0, "No tap reaches the dashboard");
`
	]);
});

test("a scene button works on a locked idle screen without unlocking it", { skip }, () => {
	runPhases([
		{ pin: "0482" },
		`
  await wallpanel.startScreensaver();
  let started = 0;
  const button = document.createElement("button");
  button.dataset.wallpanelAction = "scene.evening";
  button.style.cssText = "position: fixed; left: 40px; top: 40px; width: 120px; height: 50px; pointer-events: auto; z-index: 5";
  button.addEventListener("click", () => started++);
  wallpanel.infoBoxContent.appendChild(button);
  tapAt(100, 65);
  check(started === 1, "The tap reaches the scene button");
  check(locked() && !wallpanel.pinPadVisible(), "The idle screen stays locked and the PIN pad hidden");
  tapScreen();
  check(started === 1 && wallpanel.pinPadVisible(), "A tap elsewhere still asks for the PIN");
  check(dashboardClicks === 0, "No tap reaches the dashboard");
`
	]);
});

test("scene buttons at the bottom of the screen work on a locked idle screen", { skip }, () => {
	const time = (offset) => {
		const date = new Date(Date.now() + offset);
		return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
	};
	const cards = [{ type: "custom:wallpanel-scene-buttons-card", entity_1: "scene.evening", position: "bottom" }];
	// The cards of the idle screen are made by Home Assistant, here the scene buttons are made directly
	const setUp = `
  wallpanel._createCardElement = (cardConfig) => {
    const element = document.createElement(cardConfig.type.replace("custom:", ""));
    element.setConfig(cardConfig);
    return element;
  };
  ha.hass.states["scene.evening"] = { state: "x", attributes: { friendly_name: "Evening" } };
  await wallpanel.startScreensaver();
  const card = wallpanel.bottomButtonsBar.querySelector("wallpanel-scene-buttons-card");
  check(card && !wallpanel.infoBoxContent.querySelector("wallpanel-scene-buttons-card"), "The buttons are not in the info box");
  const rect = card.shadowRoot.querySelector("button").getBoundingClientRect();
  const tapButton = () => tapAt(rect.left + rect.width / 2, rect.top + rect.height / 2);
  const started = () => serviceCalls.filter((call) => call === "scene.turn_on").length;
`;
	runPhases(
		[
			{ pin: "0482", cards },
			`${setUp}
  check(rect.bottom < innerHeight - 8 && rect.bottom > innerHeight - 24, "The buttons sit against the bottom of the screen");
  check(Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2, "The buttons are centred");
  check(wallpanel.bottomCardContainer.style.bottom === wallpanel.bottomButtonsBar.offsetHeight + "px", "A card at the bottom sits above the buttons");
  check(wallpanel.infoBox.getBoundingClientRect().bottom < rect.top, "The info box stays clear of the buttons");
  config.bottom_card_position = "below_buttons";
  config.bottom_card = { type: "custom:wallpanel-power-card", compact: true };
  wallpanel.updateBottomCard();
  const buttonsRect = wallpanel.bottomButtonsBar.getBoundingClientRect();
  const cardRect = wallpanel.bottomCardContainer.getBoundingClientRect();
  check(cardRect.height > 0 && Math.abs(cardRect.bottom - innerHeight) < 1, "The card sits against the bottom of the screen");
  check(Math.abs(buttonsRect.bottom - cardRect.top) <= 1, "The buttons sit right above it");
  config.bottom_card = null;
  wallpanel.updateBottomCard();
  check(wallpanel.bottomButtonsBar.getBoundingClientRect().bottom === innerHeight, "Without the card the buttons go back down");
  tapButton();
  await wait(50);
  check(started() === 1, "The tap reaches the scene button");
  check(locked() && !wallpanel.pinPadVisible(), "The idle screen stays locked and the PIN pad hidden");
  tapAt(10, rect.top + rect.height / 2);
  check(started() === 1 && wallpanel.pinPadVisible(), "A tap beside the buttons still asks for the PIN");
  check(dashboardClicks === 0, "No tap reaches the dashboard");
`
		],
		[
			{
				pin: "0482",
				cards,
				idle_time: 2,
				fade_in_time: 0,
				black_screen_at_night: true,
				black_screen_from: time(-3600000),
				black_screen_until: time(3600000)
			},
			`${setUp}
  tapButton();
  await wait(50);
  check(started() === 0 && locked() && !wallpanel.pinPadVisible(), "At night the first tap only shows the idle screen");
  await wait(600);
  tapButton();
  await wait(50);
  check(started() === 1 && locked() && !wallpanel.pinPadVisible(), "The next tap starts the scene");
`
		]
	);
});

test("entering the PIN is logged, without the PIN", { skip }, () => {
	runPhases([
		{ pin: "0482", pin_unlock_button: "input_button.panel_unlocked" },
		`
  const presses = () => serviceCalls.filter((call) => call === "input_button.press").length;
  await wallpanel.startScreensaver();
  tapScreen();
  enter("1111");
  check(presses() === 0, "A wrong PIN is not an unlock");
  enter("0482");
  check(!wallpanel.screensaverRunning() && presses() === 1, "The unlock is logged once");
`
	]);
});

test("a card can be hidden while an entity is on", { skip }, () => {
	runPhases([
		{ cards: [{ type: "tile", wp_hide_while: "input_boolean.party" }] },
		`
  let given;
  wallpanel._createCardElement = (cardConfig) => {
    given = cardConfig;
    const element = document.createElement("div");
    element.textContent = "Weather";
    return element;
  };
  ha.hass.states["input_boolean.party"] = { state: "on" };
  await wallpanel.startScreensaver();
  const container = wallpanel.infoBoxContent.querySelector(".wp-card");
  check(!("wp_hide_while" in given), "The card does not get the option");
  check(container.offsetHeight === 0, "The card is hidden");
  ha.hass.states["input_boolean.party"] = { state: "off" };
  wallpanel.updateHiddenCards();
  check(container.offsetHeight > 0, "The card comes back");
  ha.hass.states["input_boolean.party"] = { state: "on" };
  wallpanel.updateHiddenCards();
  await wait(100);
  ha.hass.states["input_boolean.party"] = { state: "off" };
  wallpanel.updateHiddenCards();
  await wait(700);
  check(container.offsetHeight > 0 && getComputedStyle(container).opacity === "1", "It stays when it was about to leave");
`
	]);
});

test("the music controls work on a locked idle screen, the cover does not", { skip }, () => {
	const cards = [{ type: "custom:wallpanel-music-card", entity: "media_player.hifi" }];
	runPhases([
		{ pin: "0482", cards },
		`
  wallpanel._createCardElement = (cardConfig) => {
    const element = document.createElement(cardConfig.type.replace("custom:", ""));
    element.setConfig(cardConfig);
    // Home Assistant wraps the cards
    const wrapper = document.createElement("div");
    Object.defineProperty(wrapper, "hass", { set: (hass) => (element.hass = hass) });
    wrapper.append(element);
    return wrapper;
  };
  ha.hass.states["media_player.hifi"] = {
    state: "playing",
    attributes: { media_title: "Song", media_artist: "Artist", volume_level: 0.4, supported_features: 36 }
  };
  await wallpanel.startScreensaver();
  const card = wallpanel.infoBoxContent.querySelector("wallpanel-music-card");
  const center = (element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return [left + width / 2, top + height / 2];
  };
  const calls = () => serviceCalls.splice(0).filter((call) => call.startsWith("media_player.")).join();
  const { play, next, quieter, louder } = card.elements;
  tapAt(...center(next));
  await wait(50);
  check(calls() === "media_player.media_next_track", "The tap reaches the button for the next song");
  tapAt(...center(louder));
  await wait(400);
  check(calls() === "media_player.volume_set", "The tap makes it louder");
  tapAt(...center(play));
  await wait(50);
  check(calls() === "media_player.media_pause", "The tap pauses the music");
  const between = (next.getBoundingClientRect().right + quieter.getBoundingClientRect().left) / 2;
  tapAt(between, center(next)[1]);
  check(locked() && !wallpanel.pinPadVisible(), "A tap between the buttons does nothing");
  tapAt(...center(card.shadowRoot.querySelector(".art")));
  check(locked() && wallpanel.pinPadVisible(), "A tap on the cover asks for the PIN");
  check(calls() === "" && dashboardClicks === 0, "No other tap does anything");
  const container = card.closest(".wp-card");
  check(container.offsetHeight > 0, "The card takes space while there is music");
  card.hass = { ...ha.hass, states: {} };
  check(container.offsetHeight > 0 && !card.hidden, "It fades out first");
  await wait(400);
  check(container.offsetHeight === 0, "Without music it takes none");
`
	]);
});

test("a stopped screensaver leaves the page and comes back on the next start", { skip }, () => {
	runPhases([
		{ fade_in_time: 0.5, fade_out_time_interaction: 0.3 },
		`
  const display = () => getComputedStyle(wallpanel).display;
  check(display() === "none", "The screensaver is out of the page before it first starts");
  await wallpanel.startScreensaver();
  check(display() !== "none" && wallpanel.screensaverContainer.clientWidth > 0, "A started screensaver has a size");
  await wait(150);
  const opacity = Number(getComputedStyle(wallpanel).opacity);
  check(opacity > 0 && opacity < 1, "It still fades in after waking up");
  await wait(600);
  tapScreen();
  await wait(100);
  check(display() !== "none", "It stays in the page while fading out");
  await wait(500);
  check(display() === "none", "It leaves the page after the fade-out");
  await wallpanel.startScreensaver();
  wallpanel.stopScreensaver();
  await wallpanel.startScreensaver();
  await wait(500);
  check(display() !== "none" && wallpanel.screensaverRunning(), "A quick restart cancels going to sleep");
`
	]);
});

test("the cards only exist while the screensaver is shown", { skip }, () => {
	runPhases([
		{ fade_in_time: 0, fade_out_time_interaction: 0.1, cards: [{ type: "slow" }] },
		`
  let visibleWhileLoading = false;
  wallpanel.createCardElement = () => {
    const card = document.createElement("wallpanel-weather-card");
    Object.defineProperty(card, "isLoading", { get: () => {
      if (wallpanel.style.visibility === "visible") visibleWhileLoading = true;
      return performance.now() < loadedAt;
    } });
    return card;
  };
  let loadedAt = performance.now() + 300;
  const cards = () => wallpanel.shadowRoot.querySelectorAll(".wp-card").length;
  check(cards() === 0, "There are no cards before the first start");
  await wallpanel.startScreensaver();
  check(performance.now() >= loadedAt && !visibleWhileLoading, "It is shown once its cards are complete");
  check(cards() === 1 && wallpanel.style.visibility === "visible", "It is shown with its card");
  wallpanel.stopScreensaver(0.1);
  check(cards() === 1, "The card stays while fading out");
  await wait(300);
  check(cards() === 0 && wallpanel.__cards.length === 0, "The card is removed after the fade-out");
  loadedAt = Infinity;
  const startedAt = performance.now();
  await wallpanel.startScreensaver();
  const waited = performance.now() - startedAt;
  check(waited > 900 && waited < 2000 && locked(), "A card that never completes does not hold it back for long");
  wallpanel.stopScreensaver();
  await wait(100);
  const start = wallpanel.startScreensaver();
  await wait(100);
  wallpanel.stopScreensaver();
  await start;
  check(wallpanel.style.visibility === "hidden", "A stop while waiting is respected");
`
	]);
});

test("the PIN pad and the screensaver fade in and out", { skip }, () => {
	runPhases([
		{ pin: "0482", fade_in_time: 0, fade_out_time_interaction: 1 },
		`
  const opacity = (element) => Number(getComputedStyle(element).opacity);
  await wallpanel.startScreensaver();
  tapScreen();
  await wait(100);
  check(opacity(wallpanel.pinPad) > 0 && opacity(wallpanel.pinPad) < 1, "The PIN pad fades in");
  await wait(400);
  check(opacity(wallpanel.pinPad) === 1, "The PIN pad is fully visible");
  enter("0482");
  await wait(400);
  check(opacity(wallpanel) > 0 && opacity(wallpanel) < 1, "The screensaver fades out");
  check(getComputedStyle(wallpanel).visibility === "visible", "The background stays visible while fading out");
  await wait(900);
  check(getComputedStyle(wallpanel).visibility === "hidden", "The screensaver is hidden after the fade-out");
`
	]);
});

test("a keyboard can enter the PIN but not reach the dashboard", { skip }, () => {
	runPhases([
		{ pin: "0482", stop_screensaver_on_key_down: false },
		`
  let shortcuts = 0;
  window.addEventListener("keydown", () => shortcuts++);
  await wallpanel.startScreensaver();
  check(press("e") && shortcuts === 0, "Home Assistant shortcuts are blocked while locked");
  tapScreen();
  check(press("c") && shortcuts === 0, "Home Assistant shortcuts are blocked on the PIN pad");
  ["0", "4", "8", "2"].forEach(press);
  check(!wallpanel.screensaverRunning(), "Digits typed on a keyboard unlock");
`
	]);
});

test("nothing but the PIN ends the lock", { skip }, () => {
	runPhases([
		{ pin: "0482" },
		`
  await wallpanel.startScreensaver();
  wallpanel.stopScreensaver();
  check(locked(), "The stop API does not unlock");
  wallpanel.executeCommand("stop");
  check(locked(), "The stop command does not unlock");
  wallpanel.motionDetected();
  check(locked(), "Motion does not unlock");
  serviceCalls.length = 0;
  ha.hass.states["input_boolean.screensaver"] = { state: "off", last_changed: new Date(Date.now() + 1000).toISOString() };
  wallpanel.hass = ha.hass;
  await wait(100);
  check(locked(), "Turning the screensaver entity off does not unlock");
  check(serviceCalls.includes("input_boolean.turn_on"), "The screensaver entity is corrected");
  wallpanel.performScreensaverButtonAction({ action: "stop-screensaver" }, Date.now());
  check(locked() && wallpanel.pinPadVisible(), "An exit button asks for the PIN");
  wallpanel.hidePinPad();

  // Navigate back to another dashboard that has no WallPanel configuration.
  panelLovelace.lovelace = { config: {}, rawConfig: {} };
  activePanel = "somewhere-else";
  currentLocation = null;
  locationChanged();
  await wait(1500);
  check(!config.enabled, "The other dashboard has no WallPanel configuration");
  check(locked(), "Navigating to another dashboard does not unlock");
  await wallpanel.startScreensaver();
  check(locked(), "Starting again does not break the lock");
  tapScreen();
  enter("0482");
  check(!wallpanel.screensaverRunning(), "The PIN still unlocks after navigating");
`
	]);
});

test("repeated wrong PINs delay the next attempt", { skip }, () => {
	runPhases([
		{ pin: "0482" },
		`
  await wallpanel.startScreensaver();
  tapScreen();
  for (let i = 0; i < 5; i++) enter("9999");
  check(wallpanel.getPinWait() > 25000, "Five wrong PINs start a delay");
  check([...wallpanel.pinKeys.children].every((key) => key.disabled === (key.dataset.key !== "Escape")),
    "The digits are disabled during the delay");
  ["0", "4", "8", "2"].forEach(press);
  check(locked(), "The correct PIN is refused during the delay");
  wallpanel.savePinState({ retryAt: Date.now() + 999999999 });
  check(wallpanel.getPinWait() === 0, "A changed clock cannot lock the panel for days");
  wallpanel.hidePinPad();
  tapScreen();
  enter("0482");
  check(!wallpanel.screensaverRunning() && wallpanel.getPinState().failures === 0, "The PIN works after the delay");
`
	]);
});

test("the lock and the delay survive a page reload", { skip }, () => {
	const pin = { pin: "0482" };
	runPhases(
		[
			pin,
			`check(!wallpanel.screensaverRunning(), "Starts unlocked"); await wallpanel.startScreensaver(); tapScreen();
  for (let i = 0; i < 5; i++) enter("9999");`
		],
		[
			pin,
			`check(locked(), "Locked again after a reload"); check(wallpanel.getPinWait() > 0, "Delay is kept");
  wallpanel.savePinState({ retryAt: 0 });`
		],
		[
			pin,
			`check(locked(), "URL parameters do not remove the PIN"); tapScreen(); enter("0482");
  check(!wallpanel.screensaverRunning(), "Unlocked");`,
			"?wp_pin=1234"
		],
		[
			pin,
			`check(!wallpanel.screensaverRunning(), "Stays unlocked after a reload"); await wallpanel.startScreensaver();`
		],
		[
			{},
			`check(!wallpanel.screensaverRunning(), "Removing the PIN from the config and reloading unlocks");
  check(wallpanel.getPinState().locked === false, "The stored lock is cleared");`
		]
	);
});

test("the PIN does not appear in the config object, logs or debug box", { skip }, () => {
	runPhases([
		{ pin: "048213", debug: true, log_level_console: "debug", profiles: { "user.panel": { pin: "975310" } } },
		`
  await wallpanel.startScreensaver();
  wallpanel.updateScreensaver();
  check(configuredPin === "975310", "A user profile can set the PIN");
  for (const pin of ["048213", "975310"]) {
    check(!wallpanel.debugBox.innerHTML.includes(pin), "The debug box hides the PIN");
    check(!consoleText.some((text) => text.includes(pin)), "The console hides the PIN");
    check(!JSON.stringify(logger.messages).includes(pin), "The downloadable log hides the PIN");
  }
  check(wallpanel.debugBox.innerHTML.includes("***"), "The debug box shows that a PIN is set");
`
	]);
});

test("the PIN can come from an input_text helper", { skip }, () => {
	runPhases([
		{ pin: "${entity:input_text.pin}", debug: true, log_level_console: "debug" },
		`
  check(configuredPin === "", "There is no lock while the helper is missing");
  ha.hass.states["input_text.pin"] = { state: "0482" };
  wallpanel.hass = ha.hass;
  check(configuredPin === "0482", "The PIN follows the helper");
  await wallpanel.startScreensaver();
  ha.hass.states["input_text.pin"] = { state: "unavailable" };
  wallpanel.hass = ha.hass;
  check(locked(), "An unavailable helper does not end the lock");
  tapScreen();
  enter("0482");
  check(!wallpanel.screensaverRunning(), "The last known PIN unlocks");
  check(!consoleText.some((text) => text.includes("0482")), "The console hides the PIN");
`
	]);
});

test("URL parameters cannot set URLs, HTML, code or placeholders", { skip }, () => {
	const query = new URLSearchParams({
		wp_idle_time: "77",
		wp_profile: "${entity:input_text.pin}",
		wp_pin_title: "${entity:input_text.pin}",
		wp_image_url: "https://example.com/?${entity:input_text.pin}",
		wp_image_info_template: "<img src=x onerror=alert(1)>",
		wp_disable_screensaver_on_browser_mod_popup_func: "return true",
		wp_custom_css: "* { display: none }",
		wp_cards: '[{"type":"iframe","url":"https://example.com"}]',
		wp_profiles: '{"user.panel":{"pin":""}}',
		wp_config_entity: "sensor.other",
		wp_pin: "1234"
	});
	runPhases([
		{ pin: "0482" },
		`
  check(config.idle_time === 77, "Numbers are accepted");
  check(configuredPin === "0482", "The PIN is unchanged");
  for (const key of ["profile", "pin_title", "image_url", "image_info_template", "custom_css", "cards", "config_entity",
    "disable_screensaver_on_browser_mod_popup_func"]) {
    check(JSON.stringify(config[key]) === JSON.stringify(defaultConfig[key]), key + " keeps its default");
  }
  check(wallpanel.disable_screensaver_on_browser_mod_popup_function === null, "No code is created");
`,
		"?" + query
	]);
});

test("the idle screen returns and locks after another page was left open", { skip }, () => {
	runPhases([
		{ pin: "0482", idle_time: 2, return_from_other_pages: true },
		`
  const home = window.location.pathname;
  const visit = async (panel, lovelace) => {
    panelLovelace.lovelace = lovelace;
    activePanel = panel;
    dashboardConfig = {};
    configOutdated = true;
    if (lovelace) reconfigure();
    wallpanel.idleSince = Date.now();
    await wait(1200);
  };
  const paths = [];
  const pushState = history.pushState;
  history.pushState = (state, title, path) => paths.push(path);
  check(idleReturn.path === home, "The dashboard is remembered");
  await visit("history", undefined);
  check(config.enabled, "The configuration of the last dashboard is still set on pages that are not dashboards");
  check(paths.length === 0, "Nothing happens before the timeout");
  await wait(2000);
  check(paths[0] === home, "The timeout returns to the dashboard");
  check(!wallpanel.screensaverRunning(), "The screensaver does not start on the other page");
  check(Date.now() - wallpanel.idleSince > 2000, "The idle time is kept for the dashboard");
  paths.length = 0;
  await visit("other", { config: { wallpanel: { enabled: true, idle_time: 0 } } });
  await wait(2500);
  check(paths.length === 0, "A dashboard with its own WallPanel configuration is left alone");
  history.pushState = pushState;
  currentLocation = null;
  panelLovelace.lovelace = { config: dashboard, rawConfig: dashboard };
  locationChanged();
  await wait(1500);
  check(locked() && wallpanel.pinLock, "The dashboard locks after returning");
`
	]);
});

test("a WallPanel card configures the dashboard for the chosen users", { skip }, () => {
	runPhases([
		{},
		`
  const use = (card) => {
    const config = { views: [{ cards: [{ type: "custom:wallpanel-card", ...card }] }] };
    panelLovelace.lovelace = { config, rawConfig: config };
    dashboardConfig = {};
    reconfigure();
  };
  use({ idle_time: 33, pin: "0482" });
  check(isActive() && config.idle_time === 33 && configuredPin === "0482", "The card is used");
  use({ pin: "0482", users: ["2"] });
  check(!isActive() && configuredPin === "", "Other users are not affected");
  use({ pin: "0482", users: ["2", "1"] });
  check(isActive() && configuredPin === "0482", "The chosen user is affected");
`
	]);
});

// Opens a view without changing the URL of the test page.
const openPage = (previousPath, cardConfig) => {
	const card = { type: "custom:wallpanel-card", show_images: false, alert_errors: false, ...cardConfig };
	const config = cardConfig ? { views: [{ cards: [card] }] } : {};
	return `
  panelLovelace.lovelace = ${JSON.stringify({ config, rawConfig: config })};
  currentLocation = new URL("${previousPath}", window.location.href).href;
  activePanel = "previous";
  locationChanged();
  await wait(600);
`;
};

test("a page can ask for the PIN when it is opened and be left without it", { skip }, () => {
	runPhases([
		{ enabled: false },
		`
  const paths = [];
  const pushState = history.pushState;
  history.pushState = (state, title, path) => paths.push(path);
  ${openPage("/from/here", { pin: "0482", idle_time: 0, start_when_opened: true, fade_in_time: 3 })}
  check(locked() && wallpanel.pinPadVisible(), "Opening the page asks for the PIN");
  check(getComputedStyle(wallpanel).opacity === "1", "The page is covered without a fade");
  wallpanel.stopScreensaver();
  check(locked(), "Only the PIN or leaving the page ends the lock");
  tapKey("Escape");
  check(paths[0] === "/from/here", "Cancel goes back to the previous page");
  history.pushState = pushState;
  ${openPage("/x/test", null)}
  check(!wallpanel.screensaverRunning() && !wallpanel.pinLock, "Another page is not locked");
  check(wallpanel.getPinState().locked === false, "The lock does not come back after a reload");
  ${openPage("/from/here", { pin: "0482", idle_time: 0, start_when_opened: true })}
  enter("0482");
  check(!wallpanel.screensaverRunning(), "The PIN opens the page");
  await wait(1500);
  check(!wallpanel.screensaverRunning(), "It does not start again while the page is open");
`
	]);
});

test("a lock started by the timeout cannot be left", { skip }, () => {
	runPhases([
		{ enabled: false },
		`
  ${openPage("/from/here", { pin: "0482", idle_time: 1, start_when_opened: true })}
  enter("0482");
  await wait(2500);
  check(locked() && !wallpanel.pinLock.leavable, "The timeout locks the dashboard");
  ${openPage("/x/test", null)}
  check(locked(), "Opening another page keeps the lock");
`
	]);
});

test("a button starts the screensaver and mouse movement does not stop it immediately", { skip }, () => {
	runPhases([
		{ idle_time: 0 },
		`
  const move = () => document.body.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, composed: true, clientX: 50, clientY: 300 }));
  wallpanel.startFromButton();
  await wait(100);
  move();
  check(locked(), "The screensaver is shown");
  await wait(2200);
  move();
  check(!wallpanel.screensaverRunning(), "Later movement stops it as usual");
`
	]);
});

test("an unusable PIN is reported and does not lock", { skip }, () => {
	runPhases([
		{ pin: "12" },
		`
  check(configuredPin === "", "A short PIN is refused");
  check(consoleText.some((text) => text.includes("4 to 12 digits")), "The problem is logged");
  await wallpanel.startScreensaver();
  tapScreen();
  check(!wallpanel.screensaverRunning(), "The screensaver works without a lock");
`
	]);
});
