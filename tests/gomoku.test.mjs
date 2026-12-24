import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../engine.js');
const AI = require('../ai.js');
const Classics = require('../classics.js');
const P2P = require('../pvp.js');

function placeSequence(rule, coords) {
  const st = E.createState(rule);
  for (const [r, c] of coords) {
    const res = E.applyMove(st, r, c);
    assert.equal(res.ok, true, `Expected move (${r},${c}) to succeed, got ${res.reason}`);
  }
  return st;
}

test('5-in-a-row wins in all 4 axes (horizontal, vertical, diag, anti-diag)', () => {
  const axes = [
    { name: 'horizontal', black: [[7, 3], [7, 4], [7, 5], [7, 6], [7, 7]], white: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { name: 'vertical',   black: [[2, 8], [3, 8], [4, 8], [5, 8], [6, 8]], white: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { name: 'diag-dr',    black: [[3, 3], [4, 4], [5, 5], [6, 6], [7, 7]], white: [[0, 14], [0, 13], [0, 12], [0, 11]] },
    { name: 'diag-dl',    black: [[3, 11], [4, 10], [5, 9], [6, 8], [7, 7]], white: [[0, 0], [0, 1], [0, 2], [0, 3]] }
  ];

  for (const ax of axes) {
    const st = E.createState(E.RULES.FREE);
    for (let i = 0; i < 4; i++) {
      assert.equal(E.applyMove(st, ax.black[i][0], ax.black[i][1]).ok, true);
      assert.equal(st.status, 'playing');
      assert.equal(E.applyMove(st, ax.white[i][0], ax.white[i][1]).ok, true);
      assert.equal(st.status, 'playing');
    }
    const win = E.applyMove(st, ax.black[4][0], ax.black[4][1]);
    assert.equal(win.ok, true, ax.name);
    assert.equal(st.status, 'win', ax.name);
    assert.equal(st.winner, E.BLACK, ax.name);
    assert.equal(st.winLine.length, 5, ax.name);
    // Reject further moves after game over
    assert.equal(E.applyMove(st, 14, 14).ok, false);
  }
});

test('Free-style allows 6-in-a-row (overline) win for Black and White', () => {
  const st = E.createState(E.RULES.FREE);
  // Black: (7,2),(7,3),(7,4),(7,6),(7,7) -> then (7,5) makes 6 in a row
  const seq = [
    [7, 2], [0, 0],
    [7, 3], [0, 2],
    [7, 4], [0, 4],
    [7, 6], [0, 6],
    [7, 7], [0, 8]
  ];
  for (const [r, c] of seq) assert.equal(E.applyMove(st, r, c).ok, true);
  const res = E.applyMove(st, 7, 5);
  assert.equal(res.ok, true);
  assert.equal(st.status, 'win');
  assert.equal(st.winner, E.BLACK);
  assert.equal(st.winLine.length, 6);
});

test('Renju forbids Overline (6+) for Black, allows 6+ for White', () => {
  const st = E.createState(E.RULES.RENJU);
  const seq = [
    [7, 2], [0, 0],
    [7, 3], [0, 2],
    [7, 4], [0, 4],
    [7, 6], [0, 6],
    [7, 7], [0, 8]
  ];
  for (const [r, c] of seq) assert.equal(E.applyMove(st, r, c).ok, true);
  assert.equal(E.getForbiddenReason(st, 7, 5), 'overline');
  assert.equal(E.isLegalMove(st, 7, 5), false);
  const res = E.applyMove(st, 7, 5);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'overline');

  // White 6-in-a-row is legal and wins in Renju
  const stW = E.createState(E.RULES.RENJU);
  const seqW = [
    [0, 0], [8, 2],
    [0, 1], [8, 3],
    [0, 2], [8, 4],
    [0, 3], [8, 6],
    [1, 0], [8, 7],
    [1, 1]
  ];
  for (const [r, c] of seqW) assert.equal(E.applyMove(stW, r, c).ok, true);
  const wRes = E.applyMove(stW, 8, 5);
  assert.equal(wRes.ok, true);
  assert.equal(stW.status, 'win');
  assert.equal(stW.winner, E.WHITE);
});

test('Renju forbids Double-Four (4-4) across two axes AND single-line 4-4', () => {
  // Cross-axis 4-4 at (7,7): horizontal (7,4..6) + vertical (4..6,7)
  const st = placeSequence(E.RULES.RENJU, [
    [7, 4], [0, 0],
    [7, 5], [0, 1],
    [7, 6], [0, 2],
    [4, 7], [0, 3],
    [5, 7], [1, 0],
    [6, 7], [1, 1]
  ]);
  assert.equal(E.getForbiddenReason(st, 7, 7), 'double-four');
  assert.equal(E.applyMove(st, 7, 7).ok, false);

  // Single-line 4-4: B _ B [B] B _ B at row 7: (7,4), (7,6), (7,8), (7,10) -> placing (7,7) makes B_BBB_B
  const st2 = placeSequence(E.RULES.RENJU, [
    [7, 4], [0, 0],
    [7, 6], [0, 1],
    [7, 8], [0, 2],
    [7, 10], [0, 3]
  ]);
  assert.equal(E.getForbiddenReason(st2, 7, 7), 'double-four');
  assert.equal(E.applyMove(st2, 7, 7).ok, false);
});

test('Renju forbids Double-Three (3-3) for Black, but NOT when one 3 is blocked (not open)', () => {
  // Open 3-3 at (7,7): horizontal (7,5),(7,6) and vertical (5,7),(6,7)
  const st = placeSequence(E.RULES.RENJU, [
    [7, 5], [0, 0],
    [7, 6], [0, 1],
    [5, 7], [0, 2],
    [6, 7], [0, 3]
  ]);
  assert.equal(E.getForbiddenReason(st, 7, 7), 'double-three');
  assert.equal(E.applyMove(st, 7, 7).ok, false);

  // If White blocks one end of the horizontal three at (7,4), then (7,7) is only 1 open three -> LEGAL
  const st2 = placeSequence(E.RULES.RENJU, [
    [7, 5], [7, 4],
    [7, 6], [0, 1],
    [5, 7], [0, 2],
    [6, 7], [0, 3]
  ]);
  assert.equal(E.getForbiddenReason(st2, 7, 7), null);
  assert.equal(E.applyMove(st2, 7, 7).ok, true);
});

test('Renju Exact-5 overrides 3-3 / 4-4 / overline on another axis', () => {
  // Black has 4 in a row diagonally (3,3)-(4,4)-(5,5)-(6,6) AND overline horizontally (7,2)-(7,3)-(7,4)-(7,5)-(7,6) -> no, (7,2..6) already 5.
  // Better: horizontal has 3 on left (7,4..6) and 2 on right (7,8..9) so (7,7) is 6-in-a-row horizontally,
  // AND vertical has 4 (3,7)-(4,7)-(5,7)-(6,7) so (7,7) is exact-5 vertically!
  const st = placeSequence(E.RULES.RENJU, [
    [7, 4], [0, 0],
    [7, 5], [0, 1],
    [7, 6], [0, 2],
    [7, 8], [0, 3],
    [7, 9], [1, 0],
    [3, 7], [1, 1],
    [4, 7], [1, 2],
    [5, 7], [1, 3],
    [6, 7], [2, 0]
  ]);
  assert.equal(E.getForbiddenReason(st, 7, 7), null);
  const res = E.applyMove(st, 7, 7);
  assert.equal(res.ok, true);
  assert.equal(st.status, 'win');
  assert.equal(st.winner, E.BLACK);
  assert.equal(st.winLine.length, 5);
});

test('Draw detection when all 225 cells are filled without 5-in-a-row', () => {
  // Fill 15x15 with a periodic 2x2-shifted pattern that never produces 5 in a row
  // Pattern: color(r, c) = ((Math.floor(r/2) + c) % 2 === 0) ? B : W
  // Wait: check vertical run: rows 0,1 same; 2,3 opp -> max vertical = 2!
  // Check horizontal: alternates every 1 -> max horizontal = 1!
  // Check diagonal: (r,c) -> (r+1,c+1): floor(r/2)+c changes parity -> max diag = 2!
  const st = E.createState(E.RULES.FREE);
  const blacks = [];
  const whites = [];
  for (let r = 0; r < 15; r++) {
    for (let c = 0; c < 15; c++) {
      const isB = ((Math.floor(r / 2) + c) % 2 === 0);
      if (isB) blacks.push([r, c]);
      else whites.push([r, c]);
    }
  }
  // Balance counts: 113 black, 112 white
  assert.equal(blacks.length + whites.length, 225);
  assert.equal(blacks.length, 113);
  assert.equal(whites.length, 112);

  for (let i = 0; i < 112; i++) {
    assert.equal(E.applyMove(st, blacks[i][0], blacks[i][1]).ok, true);
    assert.equal(st.status, 'playing');
    assert.equal(E.applyMove(st, whites[i][0], whites[i][1]).ok, true);
    assert.equal(st.status, 'playing');
  }
  assert.equal(E.applyMove(st, blacks[112][0], blacks[112][1]).ok, true);
  assert.equal(st.status, 'draw');
  assert.equal(st.winner, E.EMPTY);
  assert.equal(st.history.length, 225);
});

test('Undo and Redo symmetry restores exact board, turn, and win state', () => {
  const st = E.createState(E.RULES.RENJU);
  const keys = [E.positionKey(st)];
  const moves = [[7, 7], [7, 8], [6, 7], [6, 8], [5, 7], [5, 8], [4, 7], [4, 8], [3, 7]];
  for (const [r, c] of moves) {
    assert.equal(E.applyMove(st, r, c).ok, true);
    keys.push(E.positionKey(st));
  }
  assert.equal(st.status, 'win');
  assert.equal(st.winner, E.BLACK);

  // Undo all the way back to empty
  for (let i = moves.length - 1; i >= 0; i--) {
    const u = E.undoMove(st);
    assert.ok(u);
    assert.equal(st.status, 'playing');
    assert.equal(E.positionKey(st), keys[i]);
  }
  assert.equal(E.undoMove(st), null);

  // Redo all the way back to win
  for (let i = 1; i <= moves.length; i++) {
    const r = E.redoMove(st);
    assert.ok(r);
    assert.equal(E.positionKey(st), keys[i]);
  }
  assert.equal(st.status, 'win');
  assert.equal(st.winner, E.BLACK);
  assert.equal(E.redoMove(st), null);
});

test('AI Levels 1-6 return legal moves and Levels 2-6 never miss win-in-1 or must-block-4', () => {
  // Win-in-1 position for Black
  const winState = placeSequence(E.RULES.FREE, [
    [7, 4], [0, 0],
    [7, 5], [0, 1],
    [7, 6], [0, 2],
    [7, 7], [0, 3]
  ]);
  for (let lv = 2; lv <= 6; lv++) {
    const m = AI.chooseMove(winState, lv);
    assert.ok(m, `Lv.${lv} returned null`);
    assert.ok((m.r === 7 && (m.c === 3 || m.c === 8)), `Lv.${lv} missed win-in-1: (${m.r},${m.c})`);
  }

  // Must-block-4 position for White (Black has 4 in a row with one end blocked)
  const blockState = placeSequence(E.RULES.FREE, [
    [7, 4], [7, 3],
    [7, 5], [0, 1],
    [7, 6], [0, 2],
    [7, 7]
  ]);
  for (let lv = 2; lv <= 6; lv++) {
    const m = AI.chooseMove(blockState, lv);
    assert.ok(m, `Lv.${lv} returned null`);
    assert.equal(m.r, 7, `Lv.${lv} missed must-block`);
    assert.equal(m.c, 8, `Lv.${lv} missed must-block`);
  }

  // All levels 1-6 respect Renju forbidden moves when playing Black
  const renjuState = placeSequence(E.RULES.RENJU, [
    [7, 4], [0, 0],
    [7, 5], [0, 1],
    [7, 6], [0, 2],
    [4, 7], [0, 3],
    [5, 7], [1, 0],
    [6, 7], [1, 1]
  ]);
  assert.equal(E.getForbiddenReason(renjuState, 7, 7), 'double-four');
  for (let lv = 1; lv <= 6; lv++) {
    const m = AI.chooseMove(renjuState, lv);
    assert.ok(m);
    assert.equal(E.isLegalMove(renjuState, m.r, m.c), true, `Lv.${lv} played illegal Renju move (${m.r},${m.c})`);
    assert.notEqual(m.r === 7 && m.c === 7, true);
  }

  // evaluateMoves returns up to 3 legal moves with winPct in [1, 99]
  const evals = AI.evaluateMoves(renjuState, 6);
  assert.ok(evals.length >= 1 && evals.length <= 3);
  for (const ev of evals) {
    assert.equal(E.isLegalMove(renjuState, ev.r, ev.c), true);
    assert.ok(ev.winPct >= 1 && ev.winPct <= 99);
  }
});

test('AI VCF solver finds 5-ply continuous four-threat forced win and L4-L6 defend against it', () => {
  // Black stones: (7,5),(7,6),(7,7) [blocked at (7,4)], (5,8),(6,8) [blocked at (4,8)], (8,6),(8,7)
  // Forced 5-ply VCF for Black:
  //   1. B(7,8) rush-4 -> 2. W(7,9) forced
  //   3. B(8,8) rush-4 -> 4. W(9,8) forced
  //   5. B(8,9) live-4 -> unstoppable win!
  const vcfState = placeSequence(E.RULES.FREE, [
    [7, 5], [7, 4],
    [7, 6], [4, 8],
    [7, 7], [5, 9],
    [5, 8], [0, 0],
    [6, 8], [0, 2],
    [8, 6], [0, 4],
    [8, 7], [0, 6]
  ]);

  // Direct VCF solver check
  const vcf = AI.findVCF(vcfState.board, E.BLACK, E.RULES.FREE, 18, 300);
  assert.ok(vcf, 'findVCF should detect the 5-ply forced win');
  assert.equal(vcf.r, 7);
  assert.equal(vcf.c, 8);

  // L6 chooseMove & evaluateMoves must both find (7,8) as a forced win!
  const bestL6 = AI.chooseMove(vcfState, 6);
  assert.ok(bestL6);
  assert.equal(bestL6.r, 7);
  assert.equal(bestL6.c, 8);
  assert.equal(bestL6.forcedWin, true);

  const evals = AI.evaluateMoves(vcfState, 6);
  assert.ok(evals.length >= 1);
  assert.equal(evals[0].r, 7);
  assert.equal(evals[0].c, 8);
  assert.equal(evals[0].forcedWin, true);
  assert.equal(evals[0].winPct, 99);

  // Defensive VCF check: if it is White's turn in the same threat setup, L6 must refute Black's VCF!
  const defState = placeSequence(E.RULES.FREE, [
    [7, 5], [7, 4],
    [7, 6], [4, 8],
    [7, 7], [5, 9],
    [5, 8], [0, 0],
    [6, 8], [0, 2],
    [8, 6], [0, 4],
    [8, 7]
  ]);
  const defMove = AI.chooseMove(defState, 6);
  assert.ok(defMove);
  const afterDef = E.cloneState(defState);
  assert.equal(E.applyMove(afterDef, defMove.r, defMove.c).ok, true);
  const remainingVcf = AI.findVCF(afterDef.board, E.BLACK, E.RULES.FREE, 14, 200);
  assert.equal(remainingVcf, null, `L6 defensive move (${defMove.r},${defMove.c}) failed to refute Black VCF`);
});

test('P2P packet validator rejects malformed, duplicate, out-of-order, and forbidden moves', () => {
  const st = placeSequence(E.RULES.RENJU, [
    [7, 5], [0, 0],
    [7, 6], [0, 1],
    [5, 7], [0, 2],
    [6, 7], [0, 3]
  ]);
  // Valid move
  assert.equal(P2P.validateIncomingMove(E, st, { type: 'move', ply: 8, r: 8, c: 8, color: E.BLACK }, E.BLACK).ok, true);
  // Duplicate ply
  assert.equal(P2P.validateIncomingMove(E, st, { type: 'move', ply: 7, r: 8, c: 8, color: E.BLACK }, E.BLACK).reason, 'duplicate-ply');
  // Out-of-order ply
  assert.equal(P2P.validateIncomingMove(E, st, { type: 'move', ply: 9, r: 8, c: 8, color: E.BLACK }, E.BLACK).reason, 'out-of-order-ply');
  // Renju double-three forbidden
  assert.equal(P2P.validateIncomingMove(E, st, { type: 'move', ply: 8, r: 7, c: 7, color: E.BLACK }, E.BLACK).reason, 'double-three');
});

test('GomokuClassics: all curated studies are 100% legal under declared rules and VCF puzzles solve to win', () => {
  assert.ok(Classics.GAMES.length >= 15 && Classics.GAMES.length <= 18, `Expected 15-18 studies, got ${Classics.GAMES.length}`);
  const cats = new Set(Classics.GAMES.map(g => g.cat));
  assert.ok(cats.has('opening') && cats.has('tactic') && cats.has('endgame'));

  const seenIds = new Set();
  for (const g of Classics.GAMES) {
    assert.ok(!seenIds.has(g.id), `Duplicate study id: ${g.id}`);
    seenIds.add(g.id);
    assert.ok(g.rule === E.RULES.FREE || g.rule === E.RULES.RENJU, `Invalid rule in ${g.id}`);
    assert.ok(g.moves && g.moves.length >= 3, `Too few moves in ${g.id}`);
    assert.ok(Classics.getTitle(g, 'en') && Classics.getTitle(g, 'zh-TW'), `Missing localized title in ${g.id}`);

    const st = g.setup
      ? E.loadCustomPosition(g.setup, g.turn || E.BLACK, g.rule)
      : E.createState(g.rule);
    assert.ok(st, `Failed to initialize ${g.id}`);
    assert.equal(st.status, 'playing', `${g.id} should start in playing state`);

    const startTurn = st.turn;
    if (g.cat === 'endgame') {
      const vcf = AI.findVCF(st.board, st.turn, st.rule, 18, 400);
      assert.ok(vcf, `VCF solver should find forced win for endgame puzzle ${g.id}`);
      const firstPt = E.parseCoord(g.moves[0]);
      assert.ok(firstPt, `Invalid first move coord in ${g.id}`);
      assert.equal(E.coordLabel(vcf.r, vcf.c), E.coordLabel(firstPt.r, firstPt.c),
        `VCF first move mismatch in ${g.id}`);
    }

    for (let i = 0; i < g.moves.length; i++) {
      const pt = E.parseCoord(g.moves[i]);
      assert.ok(pt, `Invalid coord ${g.moves[i]} at ply ${i + 1} in ${g.id}`);
      const res = E.applyMove(st, pt.r, pt.c);
      assert.equal(res.ok, true, `Illegal move ${g.moves[i]} at ply ${i + 1} in ${g.id}: ${res.reason}`);
    }

    if (g.cat === 'endgame') {
      assert.equal(st.status, 'win', `Endgame puzzle ${g.id} must end in win`);
      assert.equal(st.winner, startTurn, `Endgame puzzle ${g.id} winner must match starting side`);
    }
  }
});

test('Custom endgame position loadCustomPosition, encodeBoard/decodeBoard round-trip, and undo/redo', () => {
  const custom = E.loadCustomPosition(
    { black: ['H8', 'I8', 'G8'], white: ['H9', 'I9', 'F8'] },
    E.WHITE,
    E.RULES.RENJU
  );
  assert.ok(custom);
  assert.equal(custom.status, 'playing');
  assert.equal(custom.turn, E.WHITE);
  assert.equal(custom.rule, E.RULES.RENJU);
  assert.ok(custom.baseBoard instanceof Uint8Array);

  // Encode / decode round-trip
  const encoded = E.encodeBoard(custom.board);
  assert.ok(encoded.length < 80, `Expected compact RLE encoding, got length ${encoded.length}`);
  const decoded = E.decodeBoard(encoded);
  assert.ok(decoded);
  assert.deepEqual(Array.from(decoded), Array.from(custom.board));

  // Play moves on top of custom position, then undo all the way back to baseBoard
  const baseKey = E.positionKey(custom);
  assert.equal(E.applyMove(custom, 7, 9).ok, true); // J8 (White)
  assert.equal(E.applyMove(custom, 6, 6).ok, true); // G9 (Black)
  assert.equal(custom.history.length, 2);

  assert.ok(E.undoMove(custom));
  assert.ok(E.undoMove(custom));
  assert.equal(E.undoMove(custom), null); // Cannot undo past custom baseBoard!
  assert.equal(E.positionKey(custom), baseKey);

  // Redo restores moves cleanly
  assert.ok(E.redoMove(custom));
  assert.ok(E.redoMove(custom));
  assert.equal(custom.history.length, 2);

  // Existing 5-in-a-row detected on load
  const alreadyWon = E.loadCustomPosition(
    { black: ['F8', 'G8', 'H8', 'I8', 'J8'], white: ['H9'] },
    E.WHITE,
    E.RULES.FREE
  );
  assert.equal(alreadyWon.status, 'win');
  assert.equal(alreadyWon.winner, E.BLACK);

  // AI chooseMove & evaluateMoves work cleanly on custom-loaded VCF position (empty history, non-empty board)
  const vcfPuzzle = Classics.GAMES.find(g => g.id === 'vcf_5ply_ladder');
  const vcfSt = E.loadCustomPosition(vcfPuzzle.setup, vcfPuzzle.turn, vcfPuzzle.rule);
  assert.equal(vcfSt.history.length, 0);
  const aiMove = AI.chooseMove(vcfSt, 6);
  assert.ok(aiMove && E.isLegalMove(vcfSt, aiMove.r, aiMove.c));
  assert.equal(E.coordLabel(aiMove.r, aiMove.c), 'I8');
  assert.equal(aiMove.forcedWin, true);
});

test('Paste-import parser (parseNotationOrPosition) handles move lists, RLE boards, share URLs, and rejects invalid input', () => {
  // 1. Numbered move list with header (Renju inferred)
  const numbered = E.parseNotationOrPosition('Gomoku (Renju)\n1. H8 2. I9 3. G8 4. F8', E.RULES.FREE);
  assert.equal(numbered.ok, true);
  assert.equal(numbered.kind, 'moves');
  assert.equal(numbered.state.rule, E.RULES.RENJU);
  assert.equal(numbered.state.history.length, 4);
  assert.equal(E.coordLabel(numbered.state.history[0].r, numbered.state.history[0].c), 'H8');
  assert.equal(E.coordLabel(numbered.state.history[3].r, numbered.state.history[3].c), 'F8');

  // 2. Bare space/comma-separated move list
  const bare = E.parseNotationOrPosition('H8, I9, G8', E.RULES.FREE);
  assert.equal(bare.ok, true);
  assert.equal(bare.state.history.length, 3);
  assert.equal(bare.state.turn, E.WHITE);

  // 3. Direct RLE board string
  const custom = E.loadCustomPosition({ black: ['H8', 'I8'], white: ['H9'] }, E.WHITE, E.RULES.FREE);
  const rle = E.encodeBoard(custom.board);
  const fromRle = E.parseNotationOrPosition(rle, E.RULES.RENJU);
  assert.equal(fromRle.ok, true);
  assert.equal(fromRle.kind, 'position');
  assert.equal(fromRle.state.rule, E.RULES.RENJU);
  assert.deepEqual(Array.from(fromRle.state.board), Array.from(custom.board));

  // 4. Full share URL with ?pos=...&turn=w&rule=renju
  const fromPosUrl = E.parseNotationOrPosition(`https://peterkuo.github.io/gomoku/?pos=${rle}&turn=w&rule=renju`, E.RULES.FREE);
  assert.equal(fromPosUrl.ok, true);
  assert.equal(fromPosUrl.kind, 'position');
  assert.equal(fromPosUrl.state.turn, E.WHITE);
  assert.equal(fromPosUrl.state.rule, E.RULES.RENJU);
  assert.deepEqual(Array.from(fromPosUrl.state.board), Array.from(custom.board));

  // 5. Full share URL with ?m=H8,I9,G8&rule=free
  const fromMovesUrl = E.parseNotationOrPosition('?m=H8,I9,G8&rule=free', E.RULES.RENJU);
  assert.equal(fromMovesUrl.ok, true);
  assert.equal(fromMovesUrl.kind, 'moves');
  assert.equal(fromMovesUrl.state.rule, E.RULES.FREE);
  assert.equal(fromMovesUrl.state.history.length, 3);

  // 6. Strict rejection of empty, garbage, duplicate/occupied, invalid URL, and Renju forbidden moves
  assert.equal(E.parseNotationOrPosition('   ').ok, false);
  assert.equal(E.parseNotationOrPosition('hello world not a notation').ok, false);
  assert.equal(E.parseNotationOrPosition('1. H8 2. Z99').ok, false);
  assert.equal(E.parseNotationOrPosition('1. H8 2. H8').ok, false);
  assert.equal(E.parseNotationOrPosition('https://example.com/?foo=bar').ok, false);
  assert.equal(E.parseNotationOrPosition('?pos=INVALID_RLE').ok, false);
  // Renju 3-3 forbidden move at H8 (7,7)
  const forbSeq = 'Gomoku (Renju)\n1. F8 2. A15 3. G8 4. B15 5. H10 6. C15 7. H9 8. D15 9. H8';
  const forbRes = E.parseNotationOrPosition(forbSeq, E.RULES.FREE);
  assert.equal(forbRes.ok, false);
  assert.equal(forbRes.reason, 'double-three');
});

test('2P Computer Assist (assistMode) permission rules for off, both, black, white', () => {
  assert.equal(P2P.normalizeAssistMode('both'), 'both');
  assert.equal(P2P.normalizeAssistMode('black'), 'black');
  assert.equal(P2P.normalizeAssistMode('white'), 'white');
  assert.equal(P2P.normalizeAssistMode('off'), 'off');
  assert.equal(P2P.normalizeAssistMode('invalid'), 'off');

  assert.equal(P2P.canUseAssist('off', E.BLACK), false);
  assert.equal(P2P.canUseAssist('off', E.WHITE), false);
  assert.equal(P2P.canUseAssist('both', E.BLACK), true);
  assert.equal(P2P.canUseAssist('both', E.WHITE), true);
  assert.equal(P2P.canUseAssist('black', E.BLACK), true);
  assert.equal(P2P.canUseAssist('black', E.WHITE), false);
  assert.equal(P2P.canUseAssist('white', E.BLACK), false);
  assert.equal(P2P.canUseAssist('white', E.WHITE), true);
});

test('evaluateMoves adapts expected win% to opponentLevel (L1 > L3 > L6 on opening) without hiding forced losses', () => {
  // 1. Empty opening board
  const emptySt = E.createState(E.RULES.FREE);
  const ev1 = AI.evaluateMoves(emptySt, 6, { opponentLevel: 1 });
  const ev3 = AI.evaluateMoves(emptySt, 6, { opponentLevel: 3 });
  const ev6 = AI.evaluateMoves(emptySt, 6, { opponentLevel: 6 });
  assert.equal(ev1.length, 1);
  assert.equal(ev3.length, 1);
  assert.equal(ev6.length, 1);
  assert.ok(ev1[0].winPct > ev3[0].winPct, `Expected L1 (${ev1[0].winPct}%) > L3 (${ev3[0].winPct}%)`);
  assert.ok(ev3[0].winPct > ev6[0].winPct, `Expected L3 (${ev3[0].winPct}%) > L6 (${ev6[0].winPct}%)`);
  assert.ok(ev1[0].winPct >= 85 && ev1[0].winPct <= 96, `Expected L1 opening winPct ~85-96%, got ${ev1[0].winPct}%`);
  assert.ok(ev6[0].winPct >= 50 && ev6[0].winPct <= 55, `Expected L6 opening winPct ~50-55%, got ${ev6[0].winPct}%`);

  // 2. Early opening after 2 moves (non-empty board)
  const openSt = placeSequence(E.RULES.FREE, [[7, 7], [6, 8]]);
  const o1 = AI.evaluateMoves(openSt, 6, { opponentLevel: 1, timeMs: 300 });
  const o3 = AI.evaluateMoves(openSt, 6, { opponentLevel: 3, timeMs: 300 });
  const o6 = AI.evaluateMoves(openSt, 6, { opponentLevel: 6, timeMs: 300 });
  assert.ok(o1.length >= 1 && o3.length >= 1 && o6.length >= 1);
  assert.ok(o1[0].winPct > o3[0].winPct, `Expected early-opening L1 (${o1[0].winPct}%) > L3 (${o3[0].winPct}%)`);
  assert.ok(o3[0].winPct > o6[0].winPct, `Expected early-opening L3 (${o3[0].winPct}%) > L6 (${o6[0].winPct}%)`);

  // 3. Unstoppable opponent Live-4 (forced loss): even vs L1, win% stays <= 15%
  const lostSt = placeSequence(E.RULES.FREE, [
    [7, 5], [0, 0],
    [7, 6], [0, 1],
    [7, 7], [0, 2],
    [7, 8]
  ]);
  const l1Lost = AI.evaluateMoves(lostSt, 6, { opponentLevel: 1 });
  assert.ok(l1Lost.length >= 1);
  for (const m of l1Lost) {
    assert.ok(m.winPct <= 15, `Forced loss must remain <= 15% even vs L1, got ${m.winPct}%`);
  }
});
