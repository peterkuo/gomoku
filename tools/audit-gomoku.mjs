// Comprehensive Gomoku / Renju Audit Harness (Fixed Seed: 20261224)
// 1. Independent Reference Model (zero shared code with engine.js) across 1,500+ random games
// 2. Property-Based Invariants + 8-fold D4 Board Symmetry
// 3. AI Tactical Suite (12 positions across Levels 4-6)
// 4. P2P Fault-Injection & Spectator Sync Suite
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../engine.js');
const AI = require('../ai.js');
const P2P = require('../pvp.js');

// Deterministic PRNG (Mulberry32)
const SEED = 20261224;
function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = createRng(SEED);

// =========================================================================
// 1. INDEPENDENT REFERENCE MODEL (Zero shared code with engine.js)
// =========================================================================
const REF_N = 15;
const REF_AXES = [[0, 1], [1, 0], [1, 1], [1, -1]];

function refLineString(grid, r, c, dr, dc) {
  // Collect all cells on the line passing through (r, c) in direction (dr, dc)
  let sr = r, sc = c;
  while (sr - dr >= 0 && sr - dr < REF_N && sc - dc >= 0 && sc - dc < REF_N) {
    sr -= dr;
    sc -= dc;
  }
  const cells = [];
  let originPos = -1;
  let cr = sr, cc = sc;
  while (cr >= 0 && cr < REF_N && cc >= 0 && cc < REF_N) {
    if (cr === r && cc === c) originPos = cells.length;
    cells.push(grid[cr][cc]);
    cr += dr;
    cc += dc;
  }
  return { cells, originPos };
}

function refMaxRunContaining(cells, pos, color) {
  let lo = pos, hi = pos;
  while (lo > 0 && cells[lo - 1] === color) lo--;
  while (hi + 1 < cells.length && cells[hi + 1] === color) hi++;
  return { len: hi - lo + 1, lo, hi };
}

function refCheckWin(grid, r, c, color, isRenju) {
  for (const [dr, dc] of REF_AXES) {
    const { cells, originPos } = refLineString(grid, r, c, dr, dc);
    const { len } = refMaxRunContaining(cells, originPos, color);
    if (isRenju && color === 1) {
      if (len === 5) return true;
    } else {
      if (len >= 5) return true;
    }
  }
  return false;
}

function refCheckOverlineAndDoubleFour(grid, r, c) {
  // Independent check for Black at empty (r, c): exact5, overline, double-four
  grid[r][c] = 1;
  let overline = false;
  for (const [dr, dc] of REF_AXES) {
    const { cells, originPos } = refLineString(grid, r, c, dr, dc);
    const { len } = refMaxRunContaining(cells, originPos, 1);
    if (len === 5) {
      grid[r][c] = 0;
      return 'exact5';
    }
    if (len >= 6) overline = true;
  }
  if (overline) {
    grid[r][c] = 0;
    return 'overline';
  }
  let fours = 0;
  for (const [dr, dc] of REF_AXES) {
    const { cells, originPos } = refLineString(grid, r, c, dr, dc);
    const { len, lo, hi } = refMaxRunContaining(cells, originPos, 1);
    const winPositions = [];
    for (let i = Math.max(0, originPos - 4); i <= Math.min(cells.length - 1, originPos + 4); i++) {
      if (cells[i] !== 0) continue;
      cells[i] = 1;
      const run = refMaxRunContaining(cells, i, 1);
      cells[i] = 0;
      if (run.len === 5 && originPos >= run.lo && originPos <= run.hi) {
        winPositions.push(i);
      }
    }
    if (winPositions.length === 1) {
      fours += 1;
    } else if (winPositions.length >= 2) {
      if (len === 4 && winPositions.length === 2 && winPositions[0] === lo - 1 && winPositions[1] === hi + 1) {
        fours += 1;
      } else {
        fours += 2;
      }
    }
  }
  grid[r][c] = 0;
  if (fours >= 2) return 'double-four';
  return 'ok-or-33';
}

console.log('=== 1. Independent Reference Model Fuzzing (1,600 random games) ===');
let totalGames = 1600;
let totalMoves = 0;
let totalForbiddenCaught = 0;
let totalWins = 0;
let totalDraws = 0;

for (let g = 0; g < totalGames; g++) {
  const isRenju = g % 2 === 1;
  const st = E.createState(isRenju ? E.RULES.RENJU : E.RULES.FREE);
  const grid = Array.from({ length: REF_N }, () => new Array(REF_N).fill(0));
  const emptyList = [];
  for (let r = 0; r < REF_N; r++) for (let c = 0; c < REF_N; c++) emptyList.push([r, c]);

  // Bias moves toward center cluster to trigger frequent 5s, overlines, 4-4s, 3-3s!
  const focusCenter = g % 3 !== 0;

  while (st.status === 'playing' && emptyList.length > 0) {
    // Pick a candidate from emptyList (biased toward center 9x9 when focusCenter)
    let pickIdx;
    if (focusCenter && emptyList.length > 40) {
      const centerIndices = [];
      for (let i = 0; i < emptyList.length; i++) {
        const [rr, cc] = emptyList[i];
        if (rr >= 3 && rr <= 11 && cc >= 3 && cc <= 11) centerIndices.push(i);
      }
      if (centerIndices.length > 0) {
        pickIdx = centerIndices[Math.floor(rng() * centerIndices.length)];
      } else {
        pickIdx = Math.floor(rng() * emptyList.length);
      }
    } else {
      pickIdx = Math.floor(rng() * emptyList.length);
    }

    const [r, c] = emptyList[pickIdx];
    const color = st.turn;

    // Cross-check Renju overline & double-four with reference model
    if (isRenju && color === E.BLACK) {
      const refStatus = refCheckOverlineAndDoubleFour(grid, r, c);
      const engReason = E.getForbiddenReason(st, r, c);
      if (refStatus === 'exact5') {
        assert.equal(engReason, null, `Game ${g}: exact5 at (${r},${c}) wrongly flagged as ${engReason}`);
      } else if (refStatus === 'overline') {
        assert.equal(engReason, 'overline', `Game ${g}: overline mismatch at (${r},${c}): got ${engReason}`);
      } else if (refStatus === 'double-four') {
        assert.equal(engReason, 'double-four', `Game ${g}: 4-4 mismatch at (${r},${c}): got ${engReason}`);
      }
    }

    const res = E.applyMove(st, r, c);
    if (!res.ok) {
      // Must be a Renju forbidden move for Black
      assert.equal(isRenju && color === E.BLACK, true, `Unexpected rejection: ${res.reason}`);
      assert.ok(['overline', 'double-four', 'double-three'].includes(res.reason));
      totalForbiddenCaught++;
      // Remove from candidate pool for this turn check or skip
      emptyList.splice(pickIdx, 1);
      continue;
    }

    emptyList.splice(pickIdx, 1);
    grid[r][c] = color;
    totalMoves++;

    // Property: stone count === history.length
    let stones = 0;
    for (let i = 0; i < E.CELLS; i++) if (st.board[i] !== E.EMPTY) stones++;
    assert.equal(stones, st.history.length, 'Stone count mismatch');

    // Cross-check win detection with independent reference model
    const refWin = refCheckWin(grid, r, c, color, isRenju);
    assert.equal(st.status === 'win', refWin, `Win detection mismatch at game ${g} move ${totalMoves} (${r},${c})`);
    if (refWin) {
      assert.equal(st.winner, color);
      assert.ok(st.winLine && st.winLine.length >= 5);
      for (const [wr, wc] of st.winLine) {
        assert.equal(st.board[wr * E.SIZE + wc], color);
      }
      totalWins++;
    } else if (st.history.length === E.CELLS) {
      assert.equal(st.status, 'draw');
      totalDraws++;
    }

    // Property: occupied cell cannot be overwritten
    if (st.status === 'playing') {
      assert.equal(E.applyMove(st, r, c).ok, false);
    }
  }

  // Property: finished game rejects any further move
  if (st.status !== 'playing') {
    for (let r = 0; r < REF_N; r++) {
      if (st.board[r * REF_N] === E.EMPTY) {
        assert.equal(E.applyMove(st, r, 0).ok, false);
        break;
      }
    }
  }

  // Property: full Undo/Redo symmetry on every 20th game
  if (g % 20 === 0) {
    const endKey = E.positionKey(st);
    const endStatus = st.status;
    const n = st.history.length;
    for (let i = 0; i < n; i++) assert.ok(E.undoMove(st));
    assert.equal(st.history.length, 0);
    assert.equal(st.status, 'playing');
    for (let i = 0; i < n; i++) assert.ok(E.redoMove(st));
    assert.equal(E.positionKey(st), endKey);
    assert.equal(st.status, endStatus);
  }
}
console.log(`PASS: ${totalGames} games, ${totalMoves} moves, ${totalWins} wins, ${totalDraws} draws, ${totalForbiddenCaught} Renju forbidden moves verified.`);

// =========================================================================
// 2. 8-FOLD D4 BOARD SYMMETRY INVARIANTS
// =========================================================================
console.log('=== 2. 8-Fold Board Symmetry Invariants (D4 Dihedral Group) ===');
const symmetries = [
  (r, c) => [r, c],
  (r, c) => [c, 14 - r],
  (r, c) => [14 - r, 14 - c],
  (r, c) => [14 - c, r],
  (r, c) => [r, 14 - c],
  (r, c) => [14 - r, c],
  (r, c) => [c, r],
  (r, c) => [14 - c, 14 - r]
];

const symmetryCases = [
  { name: 'renju-overline', moves: [[7, 2], [0, 0], [7, 3], [0, 2], [7, 4], [0, 4], [7, 6], [0, 6], [7, 7], [0, 8]], probe: [7, 5], expected: 'overline' },
  { name: 'renju-4-4-cross', moves: [[7, 4], [0, 0], [7, 5], [0, 1], [7, 6], [0, 2], [4, 7], [0, 3], [5, 7], [1, 0], [6, 7], [1, 1]], probe: [7, 7], expected: 'double-four' },
  { name: 'renju-4-4-line', moves: [[7, 4], [0, 0], [7, 6], [0, 1], [7, 8], [0, 2], [7, 10], [0, 3]], probe: [7, 7], expected: 'double-four' },
  { name: 'renju-3-3', moves: [[7, 5], [0, 0], [7, 6], [0, 1], [5, 7], [0, 2], [6, 7], [0, 3]], probe: [7, 7], expected: 'double-three' },
  { name: 'renju-exact5-override', moves: [[7, 4], [0, 0], [7, 5], [0, 1], [7, 6], [0, 2], [7, 8], [0, 3], [7, 9], [1, 0], [3, 7], [1, 1], [4, 7], [1, 2], [5, 7], [1, 3], [6, 7], [2, 0]], probe: [7, 7], expected: null }
];

let symChecks = 0;
for (const sc of symmetryCases) {
  for (let s = 0; s < symmetries.length; s++) {
    const tf = symmetries[s];
    const st = E.createState(E.RULES.RENJU);
    for (const [r, c] of sc.moves) {
      const [tr, tc] = tf(r, c);
      assert.equal(E.applyMove(st, tr, tc).ok, true);
    }
    const [pr, pc] = tf(sc.probe[0], sc.probe[1]);
    assert.equal(E.getForbiddenReason(st, pr, pc), sc.expected, `${sc.name} sym ${s}`);
    symChecks++;
  }
}
console.log(`PASS: ${symChecks} 8-fold symmetry checks passed (100%).`);

// =========================================================================
// 3. AI TACTICAL SUITE (12 positions across Levels 4-6)
// =========================================================================
console.log('=== 3. AI Tactical Suite (12 Positions, Levels 4-6) ===');
const tacticalSuite = [
  {
    name: 'Win-in-1 Horizontal',
    rule: E.RULES.FREE,
    moves: [[7, 4], [0, 0], [7, 5], [0, 1], [7, 6], [0, 2], [7, 7], [0, 3]],
    accept: (r, c) => r === 7 && (c === 3 || c === 8)
  },
  {
    name: 'Win-in-1 Vertical',
    rule: E.RULES.FREE,
    moves: [[3, 7], [0, 0], [4, 7], [0, 1], [5, 7], [0, 2], [6, 7], [0, 3]],
    accept: (r, c) => c === 7 && (r === 2 || r === 7)
  },
  {
    name: 'Win-in-1 Diagonal',
    rule: E.RULES.FREE,
    moves: [[4, 4], [0, 0], [5, 5], [0, 1], [6, 6], [0, 2], [7, 7], [0, 3]],
    accept: (r, c) => (r === 3 && c === 3) || (r === 8 && c === 8)
  },
  {
    name: 'Win-in-1 Broken-4 Gap',
    rule: E.RULES.FREE,
    moves: [[7, 4], [0, 0], [7, 5], [0, 1], [7, 7], [0, 2], [7, 8], [0, 3]],
    accept: (r, c) => r === 7 && c === 6
  },
  {
    name: 'Must-Block-4 Horizontal',
    rule: E.RULES.FREE,
    moves: [[7, 4], [7, 3], [7, 5], [0, 1], [7, 6], [0, 2], [7, 7]],
    accept: (r, c) => r === 7 && c === 8
  },
  {
    name: 'Must-Block-4 Vertical',
    rule: E.RULES.FREE,
    moves: [[4, 7], [3, 7], [5, 7], [0, 1], [6, 7], [0, 2], [7, 7]],
    accept: (r, c) => r === 8 && c === 7
  },
  {
    name: 'Must-Block-4 Diagonal Broken',
    rule: E.RULES.FREE,
    moves: [[4, 4], [0, 0], [5, 5], [0, 1], [7, 7], [0, 2], [8, 8]],
    accept: (r, c) => r === 6 && c === 6
  },
  {
    name: 'Must-Block-4 Anti-Diagonal',
    rule: E.RULES.FREE,
    moves: [[4, 10], [3, 11], [5, 9], [0, 1], [6, 8], [0, 2], [7, 7]],
    accept: (r, c) => r === 8 && c === 6
  },
  {
    name: 'Create Unstoppable Live-4',
    rule: E.RULES.FREE,
    moves: [[7, 5], [0, 0], [7, 6], [0, 1], [7, 7], [0, 2]],
    accept: (r, c) => r === 7 && (c === 4 || c === 8)
  },
  {
    name: 'Block Opponent Live-3',
    rule: E.RULES.FREE,
    moves: [[7, 5], [0, 0], [7, 6], [0, 1], [7, 7]],
    accept: (r, c) => r === 7 && (c === 4 || c === 8)
  },
  {
    name: 'Win-in-1 Over Priority Block',
    rule: E.RULES.FREE,
    moves: [[7, 4], [9, 4], [7, 5], [9, 5], [7, 6], [9, 6], [7, 7], [9, 7]],
    accept: (r, c) => r === 7 && (c === 3 || c === 8)
  },
  {
    name: 'Renju Exact-5 Win (Not Overline)',
    rule: E.RULES.RENJU,
    moves: [[7, 3], [0, 0], [7, 4], [0, 2], [7, 5], [0, 4], [7, 6], [0, 6], [7, 8], [0, 8]],
    // (7,7) would be 6-in-a-row (overline, FORBIDDEN!), so Black MUST play (7,2) for exact-5!
    accept: (r, c) => r === 7 && c === 2
  }
];

let tacticalPassed = 0;
let tacticalTotal = 0;
for (const tc of tacticalSuite) {
  const st = E.createState(tc.rule);
  for (const [r, c] of tc.moves) assert.equal(E.applyMove(st, r, c).ok, true, tc.name);
  for (const lv of [4, 5, 6]) {
    tacticalTotal++;
    const m = AI.chooseMove(st, lv);
    assert.ok(m, `${tc.name} Lv.${lv} returned null`);
    assert.equal(E.isLegalMove(st, m.r, m.c), true, `${tc.name} Lv.${lv} illegal move`);
    assert.equal(tc.accept(m.r, m.c), true, `${tc.name} Lv.${lv} chose (${m.r},${m.c})`);
    tacticalPassed++;
  }
}
console.log(`PASS: ${tacticalPassed}/${tacticalTotal} AI tactical assertions passed (100%).`);

// =========================================================================
// 4. P2P FAULT-INJECTION & SPECTATOR SYNC SUITE
// =========================================================================
console.log('=== 4. P2P Fault-Injection & Spectator Sync ===');
const p2pState = E.createState(E.RULES.RENJU);
// Setup Black double-three at (7,7)
for (const [r, c] of [[7, 5], [0, 0], [7, 6], [0, 1], [5, 7], [0, 2], [6, 7], [0, 3]]) {
  assert.equal(E.applyMove(p2pState, r, c).ok, true);
}

const faultTests = [
  { name: 'duplicate-ply', pkt: { type: 'move', ply: 7, r: 8, c: 8, color: E.BLACK }, expColor: E.BLACK, expReason: 'duplicate-ply' },
  { name: 'out-of-order-ply', pkt: { type: 'move', ply: 10, r: 8, c: 8, color: E.BLACK }, expColor: E.BLACK, expReason: 'out-of-order-ply' },
  { name: 'wrong-sender-color', pkt: { type: 'move', ply: 8, r: 8, c: 8, color: E.WHITE }, expColor: E.BLACK, expReason: 'wrong-sender-color' },
  { name: 'wrong-turn', pkt: { type: 'move', ply: 8, r: 8, c: 8, color: E.WHITE }, expColor: null, expReason: 'wrong-turn' },
  { name: 'occupied-cell', pkt: { type: 'move', ply: 8, r: 7, c: 5, color: E.BLACK }, expColor: E.BLACK, expReason: 'occupied' },
  { name: 'out-of-bounds', pkt: { type: 'move', ply: 8, r: 15, c: 0, color: E.BLACK }, expColor: E.BLACK, expReason: 'out-of-bounds' },
  { name: 'renju-forbidden-33', pkt: { type: 'move', ply: 8, r: 7, c: 7, color: E.BLACK }, expColor: E.BLACK, expReason: 'double-three' },
  { name: 'invalid-packet', pkt: { type: 'bogus', ply: 8 }, expColor: E.BLACK, expReason: 'invalid-packet' }
];

for (const ft of faultTests) {
  const res = P2P.validateIncomingMove(E, p2pState, ft.pkt, ft.expColor);
  assert.equal(res.ok, false, `Fault ${ft.name} should fail`);
  assert.equal(res.reason, ft.expReason, `Fault ${ft.name} reason mismatch`);
}

// Spectator sync simulation: replay host history onto spectator state and apply valid broadcast move
const specState = E.createState(p2pState.rule);
for (const m of p2pState.history) assert.equal(E.applyMove(specState, m.r, m.c).ok, true);
assert.equal(E.positionKey(specState), E.positionKey(p2pState));
const validPkt = { type: 'move', ply: 8, r: 8, c: 8, color: E.BLACK };
assert.equal(P2P.validateIncomingMove(E, p2pState, validPkt, E.BLACK).ok, true);
assert.equal(P2P.validateIncomingMove(E, specState, validPkt, null).ok, true);
E.applyMove(p2pState, 8, 8);
E.applyMove(specState, 8, 8);
assert.equal(E.positionKey(specState), E.positionKey(p2pState));
console.log(`PASS: ${faultTests.length} P2P fault-injection tests + spectator sync passed (100%).`);

console.log('\nALL AUDIT LAYERS PASSED (100%).');
