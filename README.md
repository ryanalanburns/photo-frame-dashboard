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
| Latest earthquake, with a location map | [USGS](https://earthquake.usgs.gov/earthquakes/feed/), map tiles from Esri | every 20 min |
| Weather alerts banner | National Weather Service | every 5 min |
| Trash / recycling day (under the clock) | Republic Services pickup schedule | weekly |

Plus:

- **Live scene.** The mountains, sky, clouds, rain or snow, sun and moon follow the real time and weather. Stars come out at night.
- **Dark mode from sunset to sunrise**, with dimmed text. The screen turns off at 11 PM and back on at 6 AM.
- **A Seinfeld line of the day.**
- **Tap any card for details**, and tap again to close it. It closes on its own after 2 minutes.

![Night](docs/screenshots/night.png)

| Calendar: all of today | Right now: every reading + next 12 hours |
| --- | --- |
| ![](docs/screenshots/detail-calendar.png) | ![](docs/screenshots/detail-now.png) |
| **Top stories with summaries** | **Earthquake: big map + largest quakes today** |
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

## Credits

- Idea and original kiosk approach: [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard)
- Data: National Weather Service, Open-Meteo, USGS, The New York Times, Republic Services, Google Calendar
- Map tiles: Esri World Street Map
