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

One line per Health sleep sample, copied to the clipboard:

    start | end | stage | source
    2026-12-27T00:36:00-06:00|2026-12-27T00:57:00-06:00|Core|Apple Watch

Dates are ISO 8601 with the time. If the phone names a stage in a way the app doesn't know, the app asks once what it means.

## The numbers

- **Debt**: shortfall against your sleep need over 14 nights. Last night counts in full and each older night counts 12% less than the one after it. Extra sleep and naps pay it back. Missing nights are treated like an average night. The 14 nights and the 5-hour target match what RISE describes; the 12% is this app's own choice, so the two apps won't show identical numbers.
- **Quality**: out of 100. Staying asleep 25, deep 20, REM 20, usual timing 20, long wake-ups 15. This formula is the app's own, not a medical score.
- **Sleep need**: starts at 8h. After 28 nights the app suggests the average of your longest quarter of nights.

These live at the top of, and in `quality()` and `suggestNeed()` in, `app/core.js`.

## Files

- `app/core.js` sleep maths, `app/history.js` Health export reader, `app/ui.js` screens, `app/mascot.js` the raccoon, `app/demo.js` sample data
- `dev/serve.ps1` runs it on this PC at http://localhost:8123/app/ (add `?demo=1` for sample data)
- `dev/tests.html` runs the tests in the browser, `dev/mascot.html` shows every raccoon pose

To run it on the PC:

```powershell
powershell -ExecutionPolicy Bypass -File dev/serve.ps1
```
