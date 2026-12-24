# Gomoku (`v001`) — 6-Layer QA & Audit Report

- **Project**: `C:\projects\webApp\gomoku`
- **Spec Alignment**: `TWO-PLAYER-GAME-SPEC.md` (1:1 UI parity with `xiangqi` + VCF/PVS + Zobrist TT AI)
- **Fixed PRNG Seed**: `20261224`
- **Overall Result**: **100% PASS** across all 6 QA & Audit layers.

## One-Liner Verification Command

Run from `C:\projects\webApp\gomoku`:

```powershell
node tools/offline.mjs; node --test tools/verify.mjs tests/gomoku.test.mjs; node tools/audit-gomoku.mjs; node tools/audit-mutation.mjs
```

## Summary of Exact Results

| Layer | Suite | Scope | Result |
| --- | --- | --- | --- |
| 1 | `tools/offline.mjs` | Single-file portable HTML build (`offline.html`) | **PASS** (synchronized with `index.html`, `LICENSE`, `version.js`, zero `src=`/`href=`) |
| 2 | `tools/verify.mjs` | `webapp-kit` PWA, offline, 18 languages (zero missing keys), directory names, SW, history & archive CSP | **16/16 PASS** (0 skipped) |
| 3 | `tests/gomoku.test.mjs` | 4-axis 5-in-a-row, Free vs Renju (overline, 4-4 cross & single-line, 3-3, exact-5 override, White no forbidden), 225-move draw, Undo/Redo symmetry, AI L1–L6, **5-ply VCF forced-win attack & defense**, P2P packet validation | **11/11 PASS** |
| 4 | `tools/audit-gomoku.mjs` | Independent Reference Model (zero shared code) + Property Invariants + 8-fold D4 Symmetry | **1,600 games / 117,948 moves / 514 Renju forbidden moves verified; 40/40 D4 symmetry checks PASS** |
| 5 | `tools/audit-gomoku.mjs` | AI Tactical Suite (12 must-win-in-1, must-block-4, live-3, Renju exact-5 positions × Levels 4–6) + P2P Fault-Injection & Spectator Sync | **36/36 AI tactical PASS (100%); 8/8 P2P fault tests + spectator sync PASS (100%)** |
| 6 | `tools/audit-mutation.mjs` | Isolated temp-dir targeted mutation testing on `engine.js` (P0/P1 mutations) | **12/12 KILLED (100%)** |

## Targeted Mutations Killed (`12/12`, 100%)

1. `[P0] M01-board-size` — Corrupt board size `15 → 14` → **KILLED** (`gomoku.test.mjs`)
2. `[P0] M02-drop-anti-diag` — Drop anti-diagonal axis `[1, -1]` → **KILLED** (`gomoku.test.mjs`)
3. `[P0] M03-free-win-len-6` — Require 6 instead of 5 in Free-style → **KILLED** (`gomoku.test.mjs`)
4. `[P0] M04-renju-allow-overline-win` — Allow Black overline as win in Renju → **KILLED** (`gomoku.test.mjs`)
5. `[P0] M05-disable-exact5-override` — Disable exact-5 override of forbidden rules → **KILLED** (`gomoku.test.mjs`)
6. `[P0] M06-disable-overline-forbid` — Disable Overline forbidden check → **KILLED** (`gomoku.test.mjs`)
7. `[P0] M07-disable-double-four` — Raise Double-Four threshold `2 → 3` → **KILLED** (`gomoku.test.mjs`)
8. `[P1] M08-disable-single-line-44` — Treat single-line 4-4 as 1 four → **KILLED** (`gomoku.test.mjs`)
9. `[P0] M09-disable-double-three` — Raise Double-Three threshold `2 → 3` → **KILLED** (`gomoku.test.mjs`)
10. `[P0] M10-allow-occupied-overwrite` — Allow overwriting occupied cells → **KILLED** (`audit-gomoku.mjs`)
11. `[P1] M11-break-draw-detection` — Break 225-move full-board draw detection → **KILLED** (`gomoku.test.mjs`)
12. `[P1] M12-break-undo-clear` — Forget to clear cell on `undoMove` → **KILLED** (`gomoku.test.mjs`)
