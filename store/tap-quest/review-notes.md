# Review notes — Tap Quest (appId 1138548)

## What it is
Tap Quest is a single-player idle/clicker RPG for the watch. Tap the monster to attack; gold buys heroes and upgrades; hired heroes keep dealing damage automatically, so progress continues between sessions. No account, no ads, no purchases, no network access.

## How to test (about 3 minutes)
1. Install and open. Four short tutorial cards appear; tap anywhere to advance.
2. Tap the monster in the upper half to deal damage. Kill it for gold; the next monster appears.
3. Swipe left (or the ☰ button at the bottom right) to open the main menu. On HEROES, tap a green price button to hire or level a hero. Close with X at the top right.
4. Swipe up (or the small ^ at the bottom) for the info menu: GOALS, AWARDS, BESTIARY, STATS, GUIDE, SETTINGS.
5. SETTINGS → Reset progress (tap it twice within 3 seconds) wipes the save and restarts the tutorial.

## Controls
- Tap the monster area to attack. Tap a skill button (the row under the monster) to activate it once unlocked.
- `<` and `>` beside STAGE change stage. The green bottom button buys the best affordable hero.
- Swipe left = main menu; swipe up = info menu. Inside a menu: left/right changes tab, up/down turns page, X (or swipe right on the first tab) closes.
- Swipe right on the home screen exits the app (system gesture).

## Progression and unlocks
Later tabs (TALENTS, TRAVEL, ASCEND, MODES, CARDS) appear only after their milestone, e.g. the first rebirth or best stage 25. This is intended gameplay gating, not a paid unlock. Everything is reachable by playing; no purchase, code, or external step is required.

## Permissions (exactly the three declared in app.json)
- `data:os.device.info` — reads screen size and shape so the layout fits round and rectangular watches.
- `device:os.local_storage` — stores game progress locally on the watch.
- `data:user.hd.step` — reads today's step count while the app is open; every 2,000 steps grants 1 Stardust (optional bonus).

No heart rate, sleep, calories, PAI, weather, profile, or location access is used.

## Privacy and data
The app runs fully offline: no network requests, no account, no ads, no analytics, no third-party SDK. The save lives in local storage on the watch and is removed with the app. The step count is read on-device only and is never transmitted; it is not stored beyond the current day's counter.

## Background behavior
The app does not run in the background and declares no background service or system-event listener. "Earn gold while away" is a one-time catch-up calculation when the app is opened, based on the saved timestamp. The secondary widget is drawn by the system and only reads the save summary.

## Technical
- Zepp OS API 4.0 (compatible / target / minimum all 4.0)
- appId 1138548, version 1.0.0 (code 1)
- Screen target: square 390×450 (Bip 6 class and Amazfit Active 2 Square); larger square and round screens are not supported yet
- Language: English (en-US)
- No companion app, no settings app, no vibration or sound

## About the listing screenshots
They were captured with a progressed save so the menus look populated. A new install starts at stage 1 with the tutorial, as described above.
