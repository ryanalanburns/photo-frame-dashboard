# Photo frame → home dashboard

A cheap Android digital photo frame turned into an always-on, touchscreen home dashboard: weather, calendar, news, earthquakes, air quality and trash day, with a mountain scene that follows the sun and the weather.

Inspired by [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard). This frame wasn't on that project's list of supported devices and needed a different route to get in, so this repo covers that route plus a dashboard rebuilt to run on a very old WebView.

![Dashboard during the day](docs/screenshots/day.png)

*Screenshots use a demo location and made-up calendar events.*

## What's on the screen

| Card | Source | Refresh |
| --- | --- | --- |
| Right now: temperature, conditions, wind, air quality, sunrise/sunset, moon | [National Weather Service](https://www.weather.gov/documentation/services-web-api), [Open-Meteo](https://open-meteo.com/) air quality | weather 15 min, air 30 min |
| This week: 7-day forecast | National Weather Service | with weather |
| Calendar: today and tomorrow | Google Calendar "secret iCal" links (any number of calendars) | every 15 min |
| Top stories | New York Times (RSS feed, or the [Top Stories API](https://developer.nytimes.com/docs/top-stories-product/1/overview) with a key). Duplicates are removed, at most 2 per section | hourly |
| Earthquake of the Day: the biggest since midnight, with a location map | [USGS](https://earthquake.usgs.gov/earthquakes/feed/), map tiles from Esri | every 20 min |
| Weather alerts banner | National Weather Service | every 5 min |
| Trash / recycling day (under the clock) | Republic Services pickup schedule | weekly |

Also: a Seinfeld line of the day under the date.

## Features

### A mountain scene that shows the weather

The banner across the top is an SVG scene drawn by `dashboard/scene.js`. It follows the forecast for the rest of today:

- **Clear:** the sun by day; the moon and stars at night.
- **Cloudy:** clouds drift across.
- **Rain:** rain clouds and falling rain, when the chance of rain is 50% or more.
- **Snow:** snow clouds, falling snow, and snow caps on the peaks, when snow is forecast.
- **Wind:** wind streaks, when gusts reach 30 mph or the wind reaches 20 mph.

These can combine, so wind with snow shows both. At night the scene darkens, the moon shows its real phase, and the land is solid so the stars stay behind the mountains.

![Weather scenes](docs/screenshots/scenes.png)

### Trash or recycling day

Under the clock, a bar shows **TRASH** (blue) on trash day, or splits in half, **TRASH** (blue) and **RECYCLE** (green), when recycling goes out too. It appears the day before pickup and on pickup day; the rest of the week it's hidden. The schedule comes from the hauler's public pickup data and is rechecked every Thursday evening, so holiday shifts are picked up.

![Trash vs recycle](docs/screenshots/trash-recycle.png)

### Dark mode and screen schedule

Dark mode starts at sunset and ends at sunrise, both calculated for your location, and uses dimmed text that's easy to look at in a dark room. The screen turns fully off at 11 PM and back on at 6 AM. Both are set in `config.js`.

![Night](docs/screenshots/night.png)

### Tap any card for details

It's a touchscreen, so tapping a card opens a full-size view; tap anywhere to close it. It also closes on its own after 2 minutes.

| Calendar: all of today | Right now: every reading + next 12 hours |
| --- | --- |
| ![](docs/screenshots/detail-calendar.png) | ![](docs/screenshots/detail-now.png) |
| **Top stories with summaries** | **Earthquake of the Day: big map + next-largest quakes today** |
| ![](docs/screenshots/detail-news.png) | ![](docs/screenshots/detail-quake.png) |

## The hardware

A no-name 13.3" Wi-Fi photo frame (model WF133):

- Rockchip RK3126, Android 6.0.1, 1280×800 touchscreen, 32 GB storage.
- Its WebView is **Chrome 44**, from 2015. So the dashboard is plain ES5 JavaScript and flexbox only: no arrow functions, no CSS grid, no CSS variables.
- Android 6 doesn't trust Let's Encrypt certificates, which many APIs now use.

## How it works

```
dashboard/   the web page (HTML/CSS/ES5 JS) - runs on the frame and on a PC
kiosk/       a tiny Android app (no Gradle) that shows the page full screen
scripts/     tools used to get into the frame (backup, boot image patching, ADB)
serve.py     PC test server for the page
```

### The kiosk app (`kiosk/`)

A minimal Android app, `com.homeframe.dashboard`, built with only `aapt2`, `javac`, `d8` and `apksigner` (see `kiosk/build.ps1`). It:

- **Shows the page full screen** in a WebView and is set as the **home screen**, so Android opens it at startup and the frame never shows anything else.
- **Loads the page from its own folder on the frame** (`/sdcard/Android/data/com.homeframe.dashboard/files/site/`). To update the dashboard, push the files with `adb push` and reload; you don't need to reinstall the app.
- **Downloads data for the page** (`HttpBridge.java`). It only talks to an allow-list of sites, and it bundles the newer root certificates Android 6 lacks. This also gets around CORS for sites like Google Calendar.
- **Turns the screen off and on** on a schedule (`ScreenControl.java`, `ScreenReceiver.java`).
- **Plays sounds** through the normal media volume (`Sound.java`). From the page: `NativeSound.play('chime.wav')`. From ADB: `am start -n com.homeframe.dashboard/.MainActivity --es play chime.wav`.

Reload the page after pushing changes:

```
adb shell am start -n com.homeframe.dashboard/.MainActivity --ez reload true
```

### Getting into the frame

The frame's ADB showed `unauthorized` and never displayed the "allow this computer" prompt, so normal ADB access was impossible. The route that worked:

1. **Enter loader mode.** Reboot into recovery, choose "Reboot to bootloader", and the RK3126 shows up in **Rockusb loader mode** over USB. On Windows, bind it to WinUSB with Zadig.
2. **Back up the whole storage** with `scripts/rockusb_read.py`. This is a small, read-only Rockusb client written for this project. It was read twice and the hashes compared before changing anything.
3. **Patch the boot image** (`scripts/patch_boot2.py`, using `scripts/bootimg.py`). The patch:
   - adds the PC's ADB public key as `/adb_keys`;
   - sets `ro.secure=0` and `ro.debuggable=1`;
   - adds a small init service that launches the dashboard after boot. The vendor ROM blocks third-party apps from starting at boot.
4. **Write the patched boot partition back** and restart. ADB was now authorized, and root came from the `su` the frame already ships with.
5. **Clean up the frame.** Disable the vendor photo app and the vendor OTA updater (so an update can't overwrite the patched boot), and switch on ADB over Wi-Fi (key-authorized; `scripts/adb_auth_probe.py` checks that).

The stock boot image is kept, so all of this can be undone by writing it back from loader mode.

> ⚠️ **Writing to a device's boot partition can brick it.** These scripts check for one specific stock boot image (by SHA-256) and refuse to run on anything else. Back up first, and only try this on hardware you own and are willing to lose.

Quirks worth knowing on this frame:

- **The Wi-Fi chip (AIC8800) has no fixed MAC address.** It makes up a new one every time Wi-Fi starts, so DHCP reservations on the router don't stick. Set a static IP in Android's Wi-Fi settings instead.
- **The vendor system kills shell-launched `app_process` programs** (`uiautomator`, custom dex tools). That's why sound playback lives inside the app.
- **The audio mixer's "Playback Path" sits at `OFF` when idle.** Raw `tinyplay` is silent unless you first run `tinymix 0 SPK`.

## Setup

1. Copy `dashboard/config.example.js` to `dashboard/config.js` and fill it in:
   - your location (name, latitude and longitude);
   - your Google Calendar secret iCal links;
   - your Republic Services address id, or leave it empty;
   - an optional NYT API key.

   `config.js` is git-ignored, because calendar links are secrets.
2. Try it on a PC by running `python serve.py` and opening http://127.0.0.1:8137. Add `?at=2026-12-01T19:30&mode=dark` to preview a given time or mode, or `&scene=rain` (or `snow`, `wind`, `cloudy`) to preview weather.
3. Build the app: `powershell -ExecutionPolicy Bypass -File kiosk\build.ps1`. This expects the Android SDK (build-tools 34, platform 34) in `tools/android-sdk` and JDK 17. It creates a local signing key on first run.
4. Install it and push the page:

   ```
   adb install -r kiosk/build/home-dashboard.apk
   adb push dashboard/<file> /sdcard/Android/data/com.homeframe.dashboard/files/site/<file>
   ```

   Push files one at a time; pushing the whole folder hung on this frame.

## For AI agents: build the same thing

This section is written for a coding agent (Claude Code, Codex, Cursor and similar) helping someone turn their own Android photo frame or tablet into this dashboard. Paste it in with the repo, or point the agent at this file.

### Ground rules

- **Only work on a device the person owns, and ask before every write to it.** That includes installing apps, pushing files, changing settings and flashing partitions. Reading is fine.
- **Back up before anything risky.** Read the full storage, or at least the boot partition, twice and compare hashes. Keep the stock boot image, and tell the person how to restore it.
- **Never commit personal data.** Calendar iCal links are secret keys, and addresses and locations are personal. Keep them in `dashboard/config.js`, which is git-ignored, and use made-up data in screenshots.
- **Never type passwords for the person** (Wi-Fi, Google, GitHub). Ask them to enter those on the device themselves.

### Order of work

1. **Identify the device** with `adb shell getprop`: model, SoC, Android version, and screen size (`wm size`). Then find the WebView version (`dumpsys package com.google.android.webview` or `com.android.webview`). The WebView version decides what JavaScript and CSS you can use.
2. **Get a working ADB connection.**
   - **If ADB is authorized**, skip the rooting steps.
   - **If it shows `unauthorized` with no prompt, as on this frame:**
     1. Get into the chip's USB loader mode. On Rockchip that's Rockusb, via recovery → "Reboot to bootloader", or `adb reboot bootloader` once ADB works.
     2. Back up with a read-only tool (`scripts/rockusb_read.py`).
     3. Patch the boot image to add `/adb_keys` and set `ro.secure=0` and `ro.debuggable=1` (`scripts/patch_boot2.py`).
     4. Write the boot partition back.

     Check every image by SHA-256 before writing it. Other chips (MediaTek, Allwinner) need their own tools; don't run the Rockusb scripts on them.
3. **Build the page first, on a PC.** Run `python serve.py`, then use the `?at=` and `?scene=` test parameters to check every state before touching the device:
   - day and night;
   - each weather scene;
   - trash day and recycle day;
   - each detail view.

   Take screenshots with headless Chrome or Edge (`--headless=new --window-size=1280,800 --screenshot=...`) and look at them.
4. **Match the browser.** For an old WebView (Chrome 44 here):
   - write ES5 only (`var`, `function`, no arrow functions, `let` or template strings);
   - use flexbox with `-webkit-` prefixes, and no CSS grid, CSS variables or flex `gap`;
   - use `-webkit-column-count` for columns.

   If a newer WebView is available, you can relax these.
5. **Build the kiosk app** (`kiosk/`):
   - Use a full-screen WebView with a HOME intent filter, so it becomes the launcher.
   - Load the page from the app's external files folder, so it can be updated with `adb push`.
   - Add a native HTTP bridge for downloads. Old Android lacks newer root certificates (Let's Encrypt ISRG X1/X2, some Google Trust roots), and some data sites block cross-origin requests. Keep the bridge on an allow-list of hosts.
6. **Install and set up the frame.** Install the app, push the page, and reload it with `am start ... --ez reload true`. Disable the vendor launcher or photo app and the OTA updater (`pm disable`, which can be undone). Then restart and confirm the dashboard comes up by itself.
7. **Connect over Wi-Fi.** Set `persist.adb.tcp.port=5555`, then confirm it still needs a key (`scripts/adb_auth_probe.py` should report `AUTH`). If the router can't hold a fixed address because the device's MAC changes, set a static IP in Android's Wi-Fi settings.

### Data sources (no keys needed except optional NYT)

| Data | Endpoint |
| --- | --- |
| Forecast, hourly, grid, current, alerts | `api.weather.gov/points/{lat},{lon}`, then the URLs it returns; `/alerts/active?point=` |
| Air quality | `air-quality-api.open-meteo.com/v1/air-quality` |
| Earthquakes | `earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson` |
| Map tiles | `server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}` |
| News | `rss.nytimes.com/services/xml/rss/nyt/HomePage.xml`, or the Top Stories API with a key |
| Calendar | Google Calendar → Settings → the calendar → "Secret address in iCal format" (parsed by `dashboard/ics.js`, which handles repeating events) |
| Trash / recycling | Republic Services `publicPickup?siteAddressHash=...`; other haulers need their own source |

### Pitfalls this build hit

| Symptom | Fix |
| --- | --- |
| `adb push` of a whole folder hangs | Push files one at a time |
| Git Bash mangles device paths | `MSYS_NO_PATHCONV=1` |
| Vendor ROM blocks third-party start at boot ("process is bad") | Init service in the boot image runs `am start` |
| `uiautomator` and `app_process` tools get killed | Drive Settings with `screencap` and `input tap`/`input text`; put native features in the app |
| No sound from `tinyplay` | Mixer path is `OFF` while idle; play through `MediaPlayer` in the app |
| DHCP reservation doesn't hold | MAC randomizes each Wi-Fi start; use a static IP on the device |
| Network fetches fail right after boot | Expected; the page retries on its normal schedule |
| Weather card duplicates itself | Pair NWS day and night periods into one tile per day |

### Done means

- The dashboard is on screen after a cold restart, with no touch needed.
- Every card fills with live data within a few minutes.
- Dark mode switches at sunset.
- Tapping each card opens its detail view.
- ADB works over Wi-Fi and still asks for a key.
- `git status` shows no `config.js`, backups or keystore.

## Credits

- Idea and original kiosk approach: [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard)
- Data: National Weather Service, Open-Meteo, USGS, The New York Times, Republic Services, Google Calendar
- Map tiles: Esri World Street Map
