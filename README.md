# Gomoku

A calm, offline-ready 15×15 Gomoku (Five in a Row) web app for iPhone, iPad, Android phones and tablets, and desktop browsers — aligned with the `xiangqi` two-player game UI standard and powered by a pure-JS VCF/PVS + Zobrist Transposition Table engine.

## Features

- **15×15 Wooden Board**: Crisp SVG grid with edge coordinates (`A–O`, `15–1`), hoshi star points, 3D-shaded stones, last-move marker, and winning-5 highlight.
- **Two Rule Modes**:
  - **Free-style (default)**: 5 or more in a row wins for either side.
  - **Renju Forbidden Moves**: Black cannot play Overline (6+), Double-Four (4-4), or Double-Three (3-3) unless the move completes an exact 5. Optional faint red `✕` markers help Black spot illegal intersections. White has no forbidden moves.
- **Superhuman Pure-JS AI (Levels 1–6) + Consistent Move Evaluation**:
  - Dedicated **VCF Solver** (Victory by Continuous Fours, up to 20 plies) for both attacking forced wins and defending against opponent forced mates (L4–L6).
  - Fixed-size typed-array **Zobrist Transposition Table** (65,536 entries, zero GC) + **Principal Variation Search (PVS)** with threat-aware scoring (Live-4, Double-4, 4-3 fork, Double-3, Live-3) respecting Renju rules.
  - **Evaluate (`◎`)** always runs the strongest L6 VCF/PVS engine (with Fast / Deep / Maximum budget selector) and displays top 3 clickable circular win-rate / forced-win badges on the board.
- **Interactive Move Log & History Review**: Scrollable coordinate move chips (`1. H8`, `2. I9`, …). Click any past move to inspect, toggle Evaluate to reflect, play a move to branch, or click `▶ Let AI move` on AI's turn.
- **Unified Controls & Share Suite**: Desktop 2-column / mobile single-column layout (`0px` horizontal overflow), joined action bar (`↶ Undo │ ↷ Forward │ ⇅ Swap`, `◎ Evaluate │ Strength`, `↺ New game`, `☰ Modes`), independent Share dialog (Board PNG + URL, QR popup, Position Link, Game Notation, Online Room/Spectate link + QR), anchored `#appToast` (`popover="manual"`), and **18 Languages**.
- **Play Modes**: Solo vs AI, Same-Device Local 2P, and Online P2P rooms (4-digit room code, QR invite, `?room=` auto-join, and up to 8 read-only live spectators).

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/gomoku/`. The request uses a fixed title and a random cache buster. It excludes URL parameters, fragments, user input and actions. Local previews, offline launches and downloaded files skip counting.

## Updates and offline use

Browser tabs check for a new release each time you open or reload the page. An installed app keeps a separate copy. Use **? → Check for updates and install** in the installed app to upgrade it. If you have a game in progress, reopen the app after finishing. Both modes can use their last complete copy offline.

With the page focused, use Ctrl+S, ⌘S or **? → Download offline HTML**. Open the saved file in a browser with JavaScript enabled. Download it again for updates.

For iPhone and iPad, use Safari’s Share menu and Add to Home Screen. For Android phones and tablets, open Chrome’s menu and choose Install or Add to Home screen. Launch once online to cache the app.

## Development & QA

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/offline.mjs
node --test tools/verify.mjs tests/gomoku.test.mjs
node tools/audit-gomoku.mjs
node tools/audit-mutation.mjs
node tools/preview.mjs
```

Open [the preview](http://127.0.0.1:4173/). Pass `--lan <ip>` to bind on a LAN interface for phone testing.

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Audit Report](AUDIT_REPORT.md) · [Handoff](docs/HANDOFF.md)
