**The Getaway Route** is a PSY475 escape-room puzzle on the task-switching paradigm. Players trace a fleeing suspect through a maze while interruptions (audits, CAPTCHAs, a Stroop check, mental arithmetic, a memory test) freeze it at random. Each correct answer adds a digit to the case code.

## Download

| System | File | How to run |
| --- | --- | --- |
| Windows 10/11 (64-bit) | `Getaway-Route-<version>-Windows.exe` | Double-click it. Nothing to install. If SmartScreen says "Windows protected your PC", click **More info**, then **Run anyway** (the app isn't code-signed). |
| macOS 10.15 Catalina or newer (Intel and Apple silicon) | `Getaway-Route-<version>-macOS.dmg` | Open the .dmg and drag **The Getaway Route** to Applications (or run it from the .dmg). The first time, **right-click the app and choose Open**, then **Open** again (the app isn't notarized by Apple). If macOS says the app is damaged, run `xattr -cr "/Applications/The Getaway Route.app"` in Terminal once. |

Press **F11** in the app for full screen.

## What's new since v1.1.0

- **Six kinds of interruption**, dealt in a shuffled mix. Besides the numpad audit there are now:
  - a **human check**: pick the symbol in a given colour, among same-shape decoys and look-alikes;
  - a warped **verification code**;
  - a **colour check** (Stroop) that asks plainly: "What colour is the INK?" or "What does the WORD say?";
  - a **ledger check**: mental arithmetic on a running balance;
  - a **plate glimpse**: remember a flashed six-digit plate.
  Practice shows each kind once.
- **Less obvious mazes.** Each leg builds 30 mazes and keeps the one whose route is hardest to spot. The route is about 40% longer, winds more, and has longer decoy branches. There are still exactly two routes, within 15% of each other in length.
- **Defaults:** maze branching is 0.75 and the route-error limit is 6. The middle-value audit rule gets 4 extra seconds.
- **A far more obvious exit:** an opening in the wall, beacon rings and a big EXIT plate outside the maze. Messages now sit under the screen, so they never cover the maze.
- **Data for the write-up.** Case Closed shows the **task-switch cost**, and **SAVE RESULTS (CSV)** exports every interruption and leg time.
- **New look:** real CC0 textures and period typefaces (SIL OFL), with one consistent type system.

## For facilitators

- Click the **gear** button (bottom right) and enter the access code to change any setting: legs, maze size and search, which interruptions appear and their clocks, strikes, practice, the Old Case Key, and the Case Closed clue. Settings are saved on that computer.
- **NEW CASE** (or Ctrl+Shift+N) starts a fresh mission for the next group.

See the README for how to play, every setting, and how the puzzle links to task switching.

If a player is colour-blind, set the colour check's weight (`stroop` in "How often each interrupt comes up") to 0 in the setup panel.
