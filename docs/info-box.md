# Info Box
A so-called Info Box can be displayed above the images.
You can add badges, cards and whole dashboard views to this box.

If you want to interact with the elements of the Info Box, as in the dashboard, you can set `content_interaction` to `true`.

```yaml
wallpanel:
  content_interaction: true
```

An open more-info dialog is closed when the screensaver starts so it cannot cover
the slideshow. With `content_interaction` enabled, you can open and use more-info
dialogs from the screensaver's cards. Set `close_more_info_dialog_time` to close
these dialogs automatically after a specified number of seconds.

## Badges
For [Badges](https://www.home-assistant.io/dashboards/badges/) you can use the same yaml config,
as used in the Home Assistant Dashboard configuration (raw config).

Example for Badges:
```yaml
wallpanel:
  badges:
    - entity: person.somebody
    - entity: sun.sun
```

## Cards
For [Cards](https://www.home-assistant.io/dashboards/cards/) you can also use the same yaml config.

Example for Cards:
```yaml
wallpanel:
  cards:
    - type: weather-forecast
      entity: weather.home
      show_forecast: true
      forecast_type: daily
```

### Positioning
The cards and badges are positionend by a [Grid_Layout](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Grid_Layout).

**Example**

```yaml
  cards:
    - type: markdown
      content: Card 1
      wp_style:
        width: 810px
        grid-row: 1
        grid-column: 1 / span 2
    - type: markdown
      content: Card 2
      wp_style:
        width: 400px
        grid-row: 2
        grid-column: 2
    - type: markdown
      content: Card 3
      wp_style:
        width: 400px
        grid-row: 3
        grid-column: 1
    - type: markdown
      content: Card 4
      wp_style:
        width: 400px
        grid-row: 3
        grid-column: 2
```
![Grid layout](grid-layout.png)


### Card at the bottom
**bottom_card** shows one more card across the bottom of the screen, for example an energy or media card.
The info box with the clock and the other cards then starts at the top, and `info_shift` is not used.

The card is hidden while none of its entities has something to show: all of them are zero, unknown or unavailable, or a media player that is off or idle.
The info box then returns to its normal position. A card without entities is always shown.

When the card is taller than the space below the info box, it is shrunk to fit, keeping its proportions and its bottom edge in place.
It is never enlarged, and never shrunk below 40% of its size, so it stays readable; with a very full info box on a short screen it can then still overlap.
The card is shrunk with a CSS `transform`, so a `transform` set through the style of `wallpanel-screensaver-bottom-card` is replaced while it does not fit.

```yaml
bottom_card:
  type: custom:power-flow-card-plus
  entities:
    grid:
      entity: sensor.grid_power
    home:
      entity: sensor.load_power
```

With [scene buttons](#scene-buttons) at the bottom of the screen, the card sits above them. With `bottom_card_position: below_buttons` it sits at the very bottom, like a status line, and the buttons above it.

The card can be styled through the element `wallpanel-screensaver-bottom-card`:

```yaml
style:
  wallpanel-screensaver-bottom-card:
    left: 10vw
    right: 10vw
    --ha-card-background: none
```

### Power card
The card `custom:wallpanel-power-card` shows up to four values in one line, large enough to be read from across the room, for example the solar, grid and home power. A bar below each value shows how high it is. The charge of a battery can be added as a dashed line below. It fits well as the [card at the bottom](#card-at-the-bottom) and can also be used on any dashboard.

```yaml
bottom_card:
  type: custom:wallpanel-power-card
  entity_1: sensor.solar_power
  name_1: Solar
  max_1: 8000
  color_1: more_is_greener
  entity_2: sensor.grid_power
  name_2: Grid
  entity_3: sensor.load_power
  name_3: Home
  battery_entity: sensor.battery_charge
```

| Option | Description | Default |
| ------ | ----------- | ------- |
| `entity_1` to `entity_4` | The sensors to show. Watts are shown in kilowatts. | |
| `name_1` to `name_4` | Name below the value. | Name of the sensor |
| `max_1` to `max_4` | The value at which the bar is full, in the unit of the sensor. | 10 kW, or 100 for other units |
| `color_1` to `color_4` | Color of the bar: `more_is_greener`, `less_is_greener` or any CSS color. | `less_is_greener` |
| `battery_entity` | A sensor with the charge of a battery in percent. The line turns from red to green the fuller it is. | |
| `compact` | One quiet line of small grey values with icons instead of the large values, their names and bars. | `false` |
| `icon_1` to `icon_4` | Icon of the value in the quiet line. | Icon of the sensor |
| `warn_1` to `warn_4` | The value from which it is colored in the quiet line, in the unit of the sensor. | |
| `supply_entity_1` to `supply_entity_4` | A sensor with the voltage of the supply that the value belongs to, for example of the grid, or a binary sensor that is on while it is there. When the supply is gone, below 100 V, the icon in the quiet line is red. | |
| `battery_power_entity` | A sensor with the power of the battery, negative while it is discharging, as the last value of the quiet line. Its icon has a bolt while the battery charges, and is otherwise filled up to the charge of `battery_entity`. | |

In the quiet line the charge of the battery only has a color when it is low: amber below 30 % and red below 15 %. While a supply is gone, a charge below 30 % flashes red, with or without the quiet line.

### Weather card
WallPanel includes a compact weather card that fits below a clock.
It works with every weather entity of Home Assistant and shows the condition as an icon, the temperature, the humidity and the UV index.
Values that the weather provider does not have are left out.

```yaml
cards:
  - type: clock
    clock_size: large
    no_background: true
  - type: custom:wallpanel-weather-card
    entity: weather.home
    detailed: true
```

| Option | Description | Default |
| --- | --- | --- |
| `entity` | The weather entity. | |
| `detailed` | Also show the high and low of the day and the time of the next rain, snow or storm. | `false` |
| `skin_type` | Fitzpatrick skin type from `1` (very fair) to `6` (dark brown or black). Adds the estimated time to burn to the UV index. | |
| `time_format` | `12` or `24` hours for the times of an event. By default the setting of the user profile is used. | |
| `temperature_entity` | A sensor to use for the temperature instead of the weather entity. | |
| `humidity_entity` | A sensor to use for the humidity instead of the weather entity. | |
| `uv_entity` | A sensor to use for the UV index instead of the weather entity. | |
| `nowcast_entity` | A sensor with a precipitation nowcast for the next hours. The next event is then shown as precisely as the nowcast is, for example to the quarter hour. | |
| `description_entity` | A sensor with a more precise text for the current weather, such as "Light Rain", to use instead of the name of the condition. | |

The detailed card needs a weather entity with a daily forecast for the high and low, and with an hourly forecast for the next event.
An event is shown up to 24 hours ahead, for example "Rain at 14:00 → 16:00", or "Thunderstorm until 17:00" once it has started. An event of more than six hours is shown with its start only, for example "Rain at 14:00". Showers of less than 0.5 mm per hour are shown as "Light rain". If the forecast has a probability of precipitation, it is added to the time, for example "Rain at 14:00 60%". Precipitation with a probability below 30 % is not shown. An hour with a probability of 30 % or more, or an amount of precipitation, is shown even if its condition is, for example, cloudy, and is then shown as rain.
Rain, snow, storms, fog and strong wind that the weather entity reports right now are shown first, for example "Rain now", also when the forecast did not see them coming.
The UV index is hidden at night and when it is zero.

With a `skin_type` the card shows how long unprotected skin of that type can take to burn at the current UV index, after the UV index, next to a fire icon, for example 15 min at a UV index of 11 for type 2. It is an estimate from the standard sunburn doses of 200, 250, 350, 450, 600 and 1000 J/m² for the types 1 to 6, and it is hidden above two hours.

The `nowcast_entity` needs an attribute `segments` in the format that the action `google_weather.get_minute_forecast` returns: a list with `start_time`, `end_time`, `precipitation_type`, `precipitation_probability` and `intensity`. Precipitation with a probability below 30 % is not announced, unless it is falling now. Once announced, it lasts as long as the nowcast has precipitation. The hourly forecast is only used for the time after the nowcast, also to find the end of precipitation that goes on after the nowcast.

The size of the card follows its font size. A line that does not fit is made smaller:

```yaml
  - type: custom:wallpanel-weather-card
    entity: weather.home
    wp_style:
      font-size: 20px
```

The card can also be used on any dashboard, and the [WallPanel card](configuration.md#wallpanel-card) can add it for you.

### Scene buttons
The card `custom:wallpanel-scene-buttons-card` shows up to two buttons that start a scene or script. On the screensaver they work without leaving it, also while it is locked with a [PIN](screensaver.md#pin-lock); every other touch still leaves the screensaver or asks for the PIN. Each button is a square tile with the icon and, below it, the name. A button briefly turns green and shows a tick when its scene or script was started, or red when it failed.

Each button can be shown always, only when it is dark or only when it is light. It is dark while `sun.sun` is below the horizon. A card without a button to show takes no space.

With `position: bottom` the buttons sit in a row against the bottom of the idle screen instead of in the info box. The info box and the [card at the bottom](#card-at-the-bottom) then stay above the row (the card can also be placed below it), and touches beside the buttons work as everywhere else on the screen. The row can be styled through the element `wallpanel-screensaver-bottom-buttons`. On other dashboards the option has no effect.

```yaml
wallpanel:
  cards:
    - type: custom:wallpanel-scene-buttons-card
      entity_1: scene.evening
      entity_2: script.goodnight
      show_2: dark
```

| Option | Description | Default |
| ------ | ----------- | ------- |
| `entity_1`, `entity_2` | The scene or script of the first and second button. | |
| `show_1`, `show_2` | When the button is shown: `always`, `dark` or `light`. | `always` |
| `name_1`, `name_2` | Name of the button. | Name of the scene or script |
| `icon_1`, `icon_2` | Icon of the button. | Icon of the scene or script |
| `color_1`, `color_2` | Color of the icon, with a tinted circle behind it as on the tiles of Home Assistant: a color name such as `indigo` or any CSS color. | |
| `hide_while_1`, `hide_while_2` | Hides the button while this entity is on or playing, for example the media player that a script starts. | |
| `position` | Where the buttons are on the idle screen: `clock` in the info box, below the clock, or `bottom` in a row against the bottom of the screen. | `clock` |
| `near_entity` | A proximity or motion sensor that makes the buttons brighter when somebody comes near: a binary sensor or an event entity. | |
| `near_time` | How long the buttons stay bright after the last signal, in seconds. | `20` |

The [WallPanel card](configuration.md#wallpanel-card) editor adds the card below the clock, above the weather card, and can move the buttons to the bottom of the screen.

### Music card
The card `custom:wallpanel-music-card` shows the music that a media player plays: the cover, the title and the artist, with buttons for play and pause, the next song, quieter and louder. On the screensaver the buttons work without leaving it, also while it is locked with a [PIN](screensaver.md#pin-lock); every other touch, also on the cover, still leaves the screensaver or asks for the PIN.

The card is only there while music plays and takes no space otherwise. Paused music stays for ten minutes, so that it can go on. Buttons for something that the player does not support are left out. The volume changes in steps of 5 %.

```yaml
wallpanel:
  cards:
    - type: custom:wallpanel-music-card
      entity: media_player.living_room
```

| Option | Description | Default |
| ------ | ----------- | ------- |
| `entity` | The media player. | |
| `color` | Color of the icons on the buttons: a color name such as `purple` or any CSS color. | |

The [WallPanel card](configuration.md#wallpanel-card) editor adds the card below the other cards of the info box.

### QR code card
The card `custom:wallpanel-qr-card` shows a QR code: of a text, or of the address at which guests join the party of [Music Assistant](https://music-assistant.io/plugins/party) and add songs with their phones.

```yaml
wallpanel:
  cards:
    - type: custom:wallpanel-weather-card
      entity: weather.home
      wp_hide_while: input_boolean.party
    - type: custom:wallpanel-qr-card
      party_app: d5369777_music_assistant
      title: Scan to add a song
      show_while: input_boolean.party
```

| Option | Description | Default |
| ------ | ----------- | ------- |
| `text` | The text or address to show, up to 106 characters. | |
| `party_app` | The slug of the Music Assistant app, instead of a text. Its Party plugin must have guest access enabled. The card asks for the address with the Home Assistant user that is signed in and renews it every ten minutes. | |
| `title` | Text below the code. | |
| `wifi_ssid` | Name of a Wi-Fi. Adds a second code, with which phones join it. | |
| `wifi_password_entity` | A text helper (input_text) with the password of the Wi-Fi. The code of the Wi-Fi is not shown while it is empty. Leave the option out for a Wi-Fi without a password. | |
| `wifi_title` | Text below the code of the Wi-Fi. | |
| `show_while` | The card is only shown while this entity is on. | |

Anybody who sees the codes can join the Wi-Fi, and the party until its code expires.

### Hide a card
With the option `wp_hide_while` a card of the info box is hidden while an entity is on or playing, for example to make room for another card.

## Views
You can also display entire Dashboard Views in the info box.
The [Views or Subviews](https://www.home-assistant.io/dashboards/views/) you want to use can be referenced by their `path` or `title`.

For example, you can create a subview in your dashboard with the title `Wallpanel`.
You can then reference the view in the wallpanel configuration:


```yaml
wallpanel:
  views:
    - title: Wallpanel
```

The width of the view can be adjusted using CSS.
The following example uses 80 % of the available width of the viewport:

```yaml
wallpanel:
  views:
    - title: Wallpanel
  style:
    wallpanel-screensaver-info-box-views:
      width: 80vw
```

You can also make the content bigger if required.
For example, enlarge it by 20 %:
```yaml
wallpanel:
  views:
    - title: Wallpanel
  style:
    wallpanel-screensaver-info-box-views:
      transform: scale(1.2)
      transform-origin: top center
```

To utilize the full screen width and height for one single view and remove any extra padding, apply the following:
```yaml
wallpanel:
  views:
    - title: Wallpanel
      wp_style:
        height: 100vh
        width: 100vw
  style:
    wallpanel-screensaver-info-container:
      padding: 0px
    wallpanel-screensaver-info-box-views:
      width: 100vw
      height: 100vh
```


## Info Box animation
The info box, which contains the cards and badges, can be animated and moved around the screen using CSS animations.
The following settings can be used to configure the animation:

**info_animation_duration_x**: How long it will take in seconds to move the info box from one end of the screen to the other in x-direction.
If set to 0, animation in x-direction will be disabled.

**info_animation_duration_y**: Same as above, but in y-direction.


The style of the animation can be configured with **info_animation_timing_function_x** for x-direction and **info_animation_timing_function_y** for the y-direction using a CSS animation-timing-function.

Possible values are, for example, **ease** and **linear**.
For details, please have a look at [MDN - CSS animation-timing-function](https://developer.mozilla.org/docs/Web/CSS/animation-timing-function).

An example of a nice animated movement using the Easing function:

```yaml
info_animation_duration_x: 30
info_animation_duration_y: 13
info_animation_timing_function_x: ease-in-out
info_animation_timing_function_y: ease-in-out
```

Be aware that animations increase CPU/GPU usage and power consumption.

A timing function that requires few resources is the step function (`steps(<number-of-steps> [, <step-position> ])`).
You can play with the number of steps to achieve the desired result.
Here is one example in combination with duration settings:

```yaml
info_animation_duration_x: 10
info_animation_duration_y: 20
info_animation_timing_function_x: steps(3, end)
info_animation_timing_function_y: steps(3, end)
```
Fewer steps and higher duration will result in fewer movements and lower resource consumption.


In addition, it is possible to move the info box to a random position on the screen or around corners of the screen (ie. top left, bottom left, bottom right, top right, and so forth), at a fixed time interval.

**Example**

```yaml
info_move_pattern: random
info_move_interval: 10
info_move_fade_duration: 2.0
```

### Shifting against screen burn-in
**info_shift** moves the info box a little every five minutes, without an animation.
Nothing stays in exactly the same place for long, while the layout looks the same.

- `none`: The info box is not shifted.
- `vertical`: The info box is shifted up and down.
- `all`: The info box is shifted up, down and a little sideways.

```yaml
info_shift: vertical
```
