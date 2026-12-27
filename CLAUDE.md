# Working on the Zmanim luach

A web app with no build framework and no dependencies to install: plain HTML, CSS and JavaScript, served by GitHub Pages from `main`. **Whatever lands on `main` is live** at https://mpahmer.github.io/zmanim-luach/ and reaches people's phones, so show a change and get a yes before it goes there.

## Layout

| Path | What it is |
| --- | --- |
| `index.html` | The page: all the styles, the top bar, the tabs, and an empty section for each view |
| `js/opinions.js` | The choices offered for every zman, and the starting settings |
| `js/engine.js` | All the calculating. No page code, so it also runs under Node |
| `js/defaults.js` | Well-known places with their elevation (generated data) |
| `js/app.js` | Draws every view (Today, Calendar, Any place, Bar mitzvah, Trends, Sky) and the settings sheets |
| `sky/` | Tonight's sky, the planetarium: a page of its own |
| `data/` | Place lists for the search. `places-2.csv` is large and is left out of the offline copy on purpose |
| `vendor/` | The KosherZmanim library, version 0.9.0 |
| `sw.js` | The offline copy |
| `tools/build.py` | The release steps below |
| `NOTICE.txt` | Where the calculations, places and stars come from, and their licences. It has to stay |

## Releasing a change

1. Edit the files.
2. `python3 tools/build.py stamp`
3. `python3 tools/build.py check`
4. Open the app over a local server (`python3 -m http.server`) at phone width, and try the change.

**Why the stamp matters.** Every script is asked for by a name that carries the version (`?v=…`), and each script compares its version with the page's. Without this, a phone could pair a new page with old code for a few minutes after an update, and buttons did nothing. The version is a hash of the app's files, and `stamp` writes it into the seven files that carry it. Never edit it by hand.

A new script or page must also be added to `SHELL` in `sw.js`, or it will be missing offline. If it carries the version, add it to `STAMPED` in `tools/build.py`.

Changing the default of a setting: raise `SETTINGS_VERSION` in `js/app.js` and list the setting under `MOVED_DEFAULTS`, or people with saved settings keep the old default.

**What the offline copy does** (`sw.js`). The page is asked for from the server first, and the saved copy is shown if there is no answer in three seconds. Files whose name carries the current version come straight from the saved copy. So never publish a changed file without a new stamp: phones would keep the old one.

After a release, a phone may need the app closed fully and reopened, sometimes again ten minutes later.

## Tonight's sky (`sky/`)

`app.js` draws the map and runs the time controls, the tour and "Point at sky". `tour.js` holds the stops and picks what is up on a given night. `guide.js` holds the entries shown when something is tapped. `astro.js` works out the Sun, Moon and planets. `catalog.js` and `sky-data.js` are the stars and constellations.

The Zmanim app loads it in a frame the first time the Sky button is pressed (`renderSky` in `js/app.js`). It passes the place, the time zone and the 12- or 24-hour choice in the address after `#place=`, and again by `postMessage` when the place changes. It also sends `hide` and `show` when another page is opened and the sky is returned to, so the sky lets go of the motion sensors and the screen. The sky has no place search of its own: opened by itself, it uses the place the app has saved.

This folder is the only home of the sky: change it here. It began as a separate repository, `mpahmer/tonights-sky`, which was retired on 2026-12-27.

The tour used to have a read-aloud button. It was removed on purpose because the voice sounded bad, so do not add it back.

To test a particular moment, add `?at=2026-12-27T20:00:00Z` to the address of `sky/index.html`.

## The copy inside Claude

The "Zmanim luach" page in Claude is a second copy of the app that other people have been invited to. It does not update from this repository. To bring it up to date:

    python3 tools/build.py claude-copy /tmp/claude-copy

Then publish those files to the existing page, not a new one. It differs from the live app in these ways, all handled by the script:

- no install tags, manifest, icons or offline copy
- KosherZmanim comes from a CDN instead of `vendor/`
- no version stamps or version check

The app also hides "use my location" where the browser does not allow it, as inside Claude. `<claude-share>` in the top bar only does something there.

## Point at sky

An iPhone's compass heading is unusable when the phone points high up. `app.js` therefore moves the picture by the gyroscope and uses the compass only to find north, while the phone is held lower. This was tried on a real iPhone on 2026-12-27 and works much better than the version before it, so leave `findNorth`, `onOrient` and `stepAim` alone unless you can try the change on a phone. It cannot be tried inside Claude, where motion sensors are blocked.

The entries in `sky/guide.js` were written from general knowledge, so treat distances and ages as approximate.
