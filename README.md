# Sleep

A personal sleep debt and sleep quality tracker. It's a web app for the iPhone Home Screen.
Sleep data is stored only on the phone; the app has no server and sends nothing anywhere.

## Getting it on the phone

1. The app is at https://mafergglez.github.io/sleep-tracker/. Every push to `main` publishes the `app/` folder there. It contains code only, no sleep data.
2. Open that address in Safari, tap Share, then Add to Home Screen.
3. Always open it from the Home Screen icon. Safari and the icon keep separate data.
4. In the app, tap **Set up the shortcut** and follow the steps once.
5. Optional: **Upload past history** reads older nights from the zip made by Health's Export All Health Data.

Each morning: Import, Run Sleep Export, come back, Import.

## What the shortcut must produce

Text copied to the clipboard, in one of two shapes. One text may hold both.

**Lists** (what the app's steps build). Each signal starts with its name, then every start time, then every value. Sleep also has `#End` and `#Source`. Nothing is handled one by one, so it avoids the slow Repeat step.

    #Heart Rate
    #Start
    2026-12-27T00:40:00-06:00
    2026-12-27T00:45:00-06:00
    #Value
    52
    51

Lists are matched by position. If the counts differ, or two signals hold the same readings, the app leaves them out and says why.

**Rows** (the original shortcut, still supported). One line per Health sample:

    start | end | stage or number | source | type
    2026-12-27T00:36:00-06:00|2026-12-27T00:57:00-06:00|Core|Apple Watch|Sleep
    2026-12-27T00:40:00-06:00|2026-12-27T00:40:00-06:00|52|Apple Watch|Heart Rate

Dates are ISO 8601 with the time. In rows, the type is only needed for numbers. If the phone names a stage or type in a way the app doesn't know, the app asks once what it means.

## The numbers

- **Debt**: shortfall against your sleep need over 14 nights. Last night counts in full and each older night counts 12% less than the one after it. Extra sleep and naps pay it back. Missing nights are treated like an average night. The 14 nights and the 5-hour target match what RISE describes; the 12% is this app's own choice, so the two apps won't show identical numbers.
- **Quality**: out of 100. Staying asleep 25, deep 20, REM 20, usual timing 20, long wake-ups 15. This formula is the app's own, not a medical score.
- **Body signals**: heart rate, HRV, breathing rate and wrist temperature while asleep, each compared with your own last 28 nights (at least 7 needed). The first three add a part worth 20 to quality, which is then scaled back to 100. Temperature never affects the score, because room heat, illness, alcohol and the menstrual cycle all move it.
- **What moves together**: rank correlation of each signal with sleep length, deep, REM and time awake over 90 nights (at least 21 needed). Sixteen pairs are tested at once, so only strong links are shown.
- **Tags**: nights with a tag against your other nights from the last 90, with at least 4 on each side.
- **Can't sleep**: taps from 18:00 onwards count for the night ending the next day. Several taps in a night count once. The button also opens a dim screen with the usual clinic advice for lying awake, and shows no times or scores.
- **Morning check-in**: how rested you feel (1 to 5) and how long you took to fall asleep. It never changes the quality score. History counts nights that took over 30 minutes.
- **Sleep need**: starts at 8h. After 28 nights the app suggests the average of your longest quarter of nights.

These live at the top of, and in `quality()` and `suggestNeed()` in, `app/core.js`.

## Files

- `app/core.js` sleep maths, `app/vitals.js` body signals, `app/journal.js` tags, can't-sleep log and morning check-in, `app/history.js` Health export reader, `app/ui.js` screens, `app/mascot.js` the raccoon, `app/demo.js` sample data
- `dev/serve.ps1` runs it on this PC at http://localhost:8123/app/ (add `?demo=1` for sample data)
- `dev/tests.html` runs the tests in the browser, `dev/mascot.html` shows every raccoon pose

When you change files in `app/`, raise every `?v=` number in `app/index.html` so phones never mix old and new files.

To run it on the PC:

```powershell
powershell -ExecutionPolicy Bypass -File dev/serve.ps1
```
