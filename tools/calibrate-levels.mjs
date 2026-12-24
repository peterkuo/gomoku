#!/usr/bin/env node
'use strict';

import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const E = require('../engine.js');
const AI = require('../ai.js');

// ============================================================================
// Seeded PRNG (Mulberry32) so L1/L2 stochasticity is 100% reproducible
// ============================================================================
function makeRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withSeed(seed, fn) {
  const orig = Math.random;
  Math.random = makeRng(seed);
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

// ============================================================================
// 40 Diverse 3-4 Stone Openings (20 Free + 20 Renju)
// All moves are near center (rows/cols 4..10) and strictly legal in both rules.
// ============================================================================
const BASE_OPENINGS = [
  // 3-stone classical direct openings (White adjacent orth)
  [[7, 7], [6, 7], [5, 7]],
  [[7, 7], [6, 7], [5, 8]],
  [[7, 7], [6, 7], [6, 8]],
  [[7, 7], [6, 7], [7, 8]],
  [[7, 7], [6, 7], [8, 8]],
  [[7, 7], [6, 7], [8, 7]],
  [[7, 7], [6, 7], [9, 7]],
  [[7, 7], [6, 7], [5, 9]],
  // 3-stone classical indirect openings (White adjacent diag)
  [[7, 7], [6, 8], [5, 9]],
  [[7, 7], [6, 8], [6, 9]],
  [[7, 7], [6, 8], [7, 9]],
  [[7, 7], [6, 8], [8, 9]],
  [[7, 7], [6, 8], [8, 8]],
  [[7, 7], [6, 8], [8, 7]],
  [[7, 7], [6, 8], [9, 7]],
  [[7, 7], [6, 8], [5, 7]],
  // 4-stone asymmetric tactical/positional openings
  [[7, 7], [6, 7], [6, 8], [8, 6]],
  [[7, 7], [6, 8], [7, 8], [7, 6]],
  [[7, 7], [6, 8], [8, 7], [6, 6]],
  [[7, 7], [7, 8], [6, 6], [8, 8]],
  [[7, 7], [6, 7], [7, 8], [8, 8]],
  [[7, 7], [6, 8], [5, 7], [8, 6]],
  [[7, 7], [6, 7], [8, 8], [6, 8]],
  [[7, 7], [6, 8], [8, 9], [7, 8]],
  [[7, 7], [7, 6], [6, 8], [8, 7]],
  [[7, 7], [8, 8], [6, 7], [7, 8]],
  [[7, 7], [6, 7], [5, 8], [7, 6]],
  [[7, 7], [6, 8], [6, 7], [8, 8]],
  [[7, 7], [7, 8], [8, 6], [6, 7]],
  [[7, 7], [6, 6], [7, 9], [8, 7]],
  [[7, 7], [8, 6], [6, 8], [6, 6]],
  [[7, 7], [6, 7], [8, 6], [7, 8]],
  [[7, 7], [6, 8], [7, 6], [5, 7]],
  [[7, 7], [7, 8], [5, 7], [6, 6]],
  [[7, 7], [6, 7], [7, 9], [8, 7]],
  [[7, 7], [6, 8], [8, 6], [6, 7]],
  [[7, 7], [6, 6], [8, 7], [7, 8]],
  [[7, 7], [8, 7], [6, 8], [7, 6]],
  [[7, 7], [6, 7], [5, 6], [8, 8]],
  [[7, 7], [6, 8], [9, 6], [7, 6]]
];

// Interleave FREE and RENJU so any prefix of size K has 50/50 FREE/RENJU
const OPENINGS = BASE_OPENINGS.map((moves, idx) => ({
  id: idx + 1,
  rule: idx % 2 === 0 ? E.RULES.FREE : E.RULES.RENJU,
  moves
}));

function makeState(rule, coords) {
  const st = E.createState(rule);
  for (const [r, c] of coords) {
    const res = E.applyMove(st, r, c);
    if (!res.ok) throw new Error(`Illegal setup move (${r},${c}) in ${rule}: ${res.reason}`);
  }
  return st;
}

function eloDiff(scoreRate) {
  if (scoreRate >= 0.999) return '+800';
  if (scoreRate <= 0.001) return '-800';
  const d = -400 * Math.log10(1 / scoreRate - 1);
  return (d >= 0 ? '+' : '') + Math.round(d);
}

function percentile(arr, p) {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

// ============================================================================
// 1. Adjacent Ladder & Latency Collection
// ============================================================================
function playGame(opening, blackLv, whiteLv, latencies, maxPlies = 180) {
  const st = makeState(opening.rule, opening.moves);
  while (st.status === 'playing' && st.history.length < maxPlies) {
    const lv = st.turn === E.BLACK ? blackLv : whiteLv;
    const t0 = performance.now();
    const move = AI.chooseMove(st, lv);
    const dt = performance.now() - t0;
    latencies[lv].push(dt);
    if (!move) break;
    const res = E.applyMove(st, move.r, move.c);
    if (!res.ok) {
      throw new Error(`L${lv} played illegal move (${move.r},${move.c}) in ${opening.rule}: ${res.reason}`);
    }
  }
  return st.status === 'win' ? st.winner : E.EMPTY;
}

function runLadder(gamesPerPair, seed, pairFilter = null) {
  const numOpenings = Math.floor(gamesPerPair / 2);
  if (numOpenings > OPENINGS.length) {
    throw new Error(`Max gamesPerPair is ${OPENINGS.length * 2}, got ${gamesPerPair}`);
  }
  let pairs = [
    [2, 1],
    [3, 2],
    [4, 3],
    [5, 4],
    [6, 5]
  ];
  if (pairFilter) {
    pairs = pairs.filter(([hi, lo]) => pairFilter.includes(`${hi}-${lo}`));
  }
  const latencies = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  const results = [];

  for (const [hi, lo] of pairs) {
    let wins = 0, draws = 0, losses = 0;
    let hiBlackW = 0, hiWhiteW = 0;

    withSeed(seed + hi * 100 + lo, () => {
      for (let i = 0; i < numOpenings; i++) {
        const op = OPENINGS[i];
        // Game A: hi = Black, lo = White
        const wA = playGame(op, hi, lo, latencies);
        if (wA === E.BLACK) { wins++; hiBlackW++; }
        else if (wA === E.WHITE) losses++;
        else draws++;

        // Game B: hi = White, lo = Black
        const wB = playGame(op, lo, hi, latencies);
        if (wB === E.WHITE) { wins++; hiWhiteW++; }
        else if (wB === E.BLACK) losses++;
        else draws++;
      }
    });

    const total = wins + draws + losses;
    const scoreRate = (wins + 0.5 * draws) / total;
    const pass = scoreRate >= 0.65 && scoreRate <= 0.92;
    const row = {
      pair: `L${hi} vs L${lo}`,
      hi, lo, wins, draws, losses, total,
      scoreRate,
      elo: eloDiff(scoreRate),
      hiBlackW, hiWhiteW,
      pass
    };
    results.push(row);
    const hiP95 = percentile(latencies[hi], 95).toFixed(0);
    const loP95 = percentile(latencies[lo], 95).toFixed(0);
    process.stderr.write(`  [done] ${row.pair}: ${wins}-${draws}-${losses} (${(scoreRate * 100).toFixed(1)}%, Elo ${row.elo}) P95: L${hi}=${hiP95}ms L${lo}=${loP95}ms\n`);
  }

  return { results, latencies };
}

// ============================================================================
// 2. Blunder Floor Suite (Win-in-1, Block-4, VCF Attack & Defense)
// ============================================================================
function buildBlunderSuite() {
  const winIn1 = [
    // 1. Horizontal open-4 for Black (Free)
    {
      name: 'win1-horiz-B-free', rule: E.RULES.FREE,
      moves: [[7,4],[0,0],[7,5],[0,1],[7,6],[0,2],[7,7],[0,3]],
      expected: [[7,3],[7,8]]
    },
    // 2. Vertical rush-4 for White (Free)
    {
      name: 'win1-vert-W-free', rule: E.RULES.FREE,
      moves: [[3,7],[4,7],[0,0],[5,7],[0,1],[6,7],[0,2],[7,7],[0,3]],
      expected: [[8,7]]
    },
    // 3. Diagonal gap-4 (BB_BB) for Black (Renju)
    {
      name: 'win1-diag-gap-B-renju', rule: E.RULES.RENJU,
      moves: [[5,5],[0,0],[6,6],[0,1],[8,8],[0,2],[9,9],[0,3]],
      expected: [[7,7]]
    },
    // 4. Anti-diagonal rush-4 for White (Renju)
    {
      name: 'win1-anti-W-renju', rule: E.RULES.RENJU,
      moves: [[4,10],[5,9],[0,0],[6,8],[0,1],[7,7],[0,2],[8,6],[0,3]],
      expected: [[9,5]]
    },
    // 5. Win-in-1 while opponent ALSO has a 4 (must take win, not block!)
    {
      name: 'win1-over-opp4-B-free', rule: E.RULES.FREE,
      moves: [[7,4],[9,4],[7,5],[9,5],[7,6],[9,6],[7,7],[9,7]],
      expected: [[7,3],[7,8]]
    },
    // 6. Renju exact-5 overrides overline/double-four
    {
      name: 'win1-renju-exact5-override', rule: E.RULES.RENJU,
      moves: [[7,4],[0,0],[7,5],[0,1],[7,6],[0,2],[7,8],[0,3],[7,9],[1,0],[3,7],[1,1],[4,7],[1,2],[5,7],[1,3],[6,7],[2,0]],
      expected: [[7,7]]
    },
    // 7. Gap-4 (B_BBB) for White
    {
      name: 'win1-gap13-W-free', rule: E.RULES.FREE,
      moves: [[0,0],[7,3],[0,1],[7,5],[0,2],[7,6],[0,3],[7,7],[1,0]],
      expected: [[7,4]]
    },
    // 8. Horizontal edge rush-4 for Black
    {
      name: 'win1-edge-B-renju', rule: E.RULES.RENJU,
      moves: [[7,0],[0,0],[7,1],[0,1],[7,2],[0,2],[7,3],[0,3]],
      expected: [[7,4]]
    }
  ];

  const block4 = [
    // 1. Block horizontal rush-4 (White to move)
    {
      name: 'blk4-horiz-W-free', rule: E.RULES.FREE,
      moves: [[7,4],[7,3],[7,5],[0,1],[7,6],[0,2],[7,7]],
      expected: [[7,8]]
    },
    // 2. Block vertical gap-4 (Black to move)
    {
      name: 'blk4-vert-gap-B-free', rule: E.RULES.FREE,
      moves: [[0,0],[4,7],[0,2],[5,7],[0,4],[7,7],[0,6],[8,7]],
      expected: [[6,7]]
    },
    // 3. Block diagonal rush-4 (White to move, Renju)
    {
      name: 'blk4-diag-W-renju', rule: E.RULES.RENJU,
      moves: [[4,4],[3,3],[5,5],[0,1],[6,6],[0,3],[7,7]],
      expected: [[8,8]]
    },
    // 4. Block anti-diag gap-4 (Black to move, Renju)
    {
      name: 'blk4-anti-gap-B-renju', rule: E.RULES.RENJU,
      moves: [[0,0],[4,10],[0,2],[5,9],[0,4],[6,8],[0,6],[8,6]],
      expected: [[7,7]]
    },
    // 5. Block horizontal gap-4 (Black to move, Renju)
    {
      name: 'blk4-horiz-gap22-B-renju', rule: E.RULES.RENJU,
      moves: [[0,0],[7,4],[0,2],[7,5],[0,4],[7,7],[0,6],[7,8]],
      expected: [[7,6]]
    },
    // 6. Block opponent 4 when we have a live-3 (White to move, Free)
    {
      name: 'blk4-vs-own-live3-W', rule: E.RULES.FREE,
      moves: [[7,4],[7,3],[7,5],[10,5],[7,6],[10,6],[2,2],[10,7],[7,7]],
      expected: [[7,8]]
    },
    // 7. Block opponent gap-4 (B_BBB) (White to move, Renju)
    {
      name: 'blk4-gap13-W-renju', rule: E.RULES.RENJU,
      moves: [[7,3],[0,0],[7,5],[0,2],[7,6],[0,4],[7,7]],
      expected: [[7,4]]
    },
    // 8. Block edge 4 (Black to move, Free)
    {
      name: 'blk4-edge-B-free', rule: E.RULES.FREE,
      moves: [[0,0],[7,0],[0,2],[7,1],[0,4],[7,2],[0,6],[7,3]],
      expected: [[7,4]]
    }
  ];

  // VCF tactical positions (attack & defense)
  const vcfAttack = [
    // 5-ply VCF from gomoku.test.mjs
    {
      name: 'vcf-atk-5ply-B-free', rule: E.RULES.FREE,
      moves: [[7,5],[7,4],[7,6],[4,8],[7,7],[5,9],[5,8],[0,0],[6,8],[0,2],[8,6],[0,4],[8,7],[0,6]],
      expected: [[7,8]]
    },
    // 3-ply VCF: rush-4 then live-4
    {
      name: 'vcf-atk-3ply-B-free', rule: E.RULES.FREE,
      moves: [[7,5],[7,4],[7,6],[0,0],[7,7],[0,2],[5,8],[0,4],[6,8],[0,6],[9,8],[0,8]],
      expected: [[7,8]]
    },
    // 3-ply VCF for White (Renju)
    {
      name: 'vcf-atk-3ply-W-renju', rule: E.RULES.RENJU,
      moves: [[7,4],[7,5],[0,0],[7,6],[0,2],[7,7],[0,4],[5,8],[0,6],[6,8],[0,8],[9,8],[1,0]],
      expected: [[7,8]]
    },
    // 5-ply VCF rotated (vertical + horizontal)
    {
      name: 'vcf-atk-5ply-rot-B-renju', rule: E.RULES.RENJU,
      moves: [[5,7],[4,7],[6,7],[8,4],[7,7],[9,5],[8,5],[0,0],[8,6],[0,2],[6,8],[0,4],[7,8],[0,6]],
      expected: [[8,7]]
    }
  ];

  const vcfDefend = [
    // White must refute Black's 5-ply VCF
    {
      name: 'vcf-def-5ply-W-free', rule: E.RULES.FREE,
      moves: [[7,5],[7,4],[7,6],[4,8],[7,7],[5,9],[5,8],[0,0],[6,8],[0,2],[8,6],[0,4],[8,7]],
      attacker: E.BLACK
    },
    // White must refute Black's 3-ply VCF
    {
      name: 'vcf-def-3ply-W-free', rule: E.RULES.FREE,
      moves: [[7,5],[7,4],[7,6],[0,0],[7,7],[0,2],[5,8],[0,4],[6,8],[0,6],[9,8]],
      attacker: E.BLACK
    }
  ];

  return { winIn1, block4, vcfAttack, vcfDefend };
}

function runBlunderSuite(seed) {
  const { winIn1, block4, vcfAttack, vcfDefend } = buildBlunderSuite();
  const report = {};

  for (let lv = 1; lv <= 6; lv++) {
    let winMiss = 0, blkMiss = 0, vcfAtkMiss = 0, vcfDefMiss = 0;

    withSeed(seed + lv * 17, () => {
      for (const tc of winIn1) {
        const st = makeState(tc.rule, tc.moves);
        const m = AI.chooseMove(st, lv);
        const ok = m && tc.expected.some(([er, ec]) => er === m.r && ec === m.c);
        if (!ok) winMiss++;
      }
      for (const tc of block4) {
        const st = makeState(tc.rule, tc.moves);
        const m = AI.chooseMove(st, lv);
        const ok = m && tc.expected.some(([er, ec]) => er === m.r && ec === m.c);
        if (!ok) blkMiss++;
      }
      for (const tc of vcfAttack) {
        const st = makeState(tc.rule, tc.moves);
        const m = AI.chooseMove(st, lv);
        const ok = m && tc.expected.some(([er, ec]) => er === m.r && ec === m.c);
        if (!ok) vcfAtkMiss++;
      }
      for (const tc of vcfDefend) {
        const st = makeState(tc.rule, tc.moves);
        const m = AI.chooseMove(st, lv);
        if (!m) { vcfDefMiss++; continue; }
        const after = E.cloneState(st);
        E.applyMove(after, m.r, m.c);
        const rem = AI.findVCF(after.board, tc.attacker, tc.rule, 14, 250);
        if (rem !== null) vcfDefMiss++;
      }
    });

    report[lv] = {
      winMiss, winTotal: winIn1.length,
      blkMiss, blkTotal: block4.length,
      vcfAtkMiss, vcfAtkTotal: vcfAttack.length,
      vcfDefMiss, vcfDefTotal: vcfDefend.length
    };
  }
  return report;
}

// ============================================================================
// 3. Determinism & L6 chooseMove === evaluateMoves[0]
// ============================================================================
function buildMidgamePositions() {
  return [
    {
      name: 'mid-1-free', rule: E.RULES.FREE,
      moves: [[7,7],[6,7],[6,8],[8,6],[8,8],[5,7],[7,8],[7,6],[9,9],[6,6],[5,9],[9,7]]
    },
    {
      name: 'mid-2-renju', rule: E.RULES.RENJU,
      moves: [[7,7],[6,8],[7,8],[7,6],[8,7],[6,6],[8,6],[8,8],[9,5],[5,7],[6,7],[9,8]]
    },
    {
      name: 'mid-3-free', rule: E.RULES.FREE,
      moves: [[7,7],[7,8],[6,6],[8,8],[5,7],[8,6],[7,6],[6,8],[9,7],[5,5],[8,5],[6,7],[4,7],[9,6]]
    },
    {
      name: 'mid-4-renju', rule: E.RULES.RENJU,
      moves: [[7,7],[6,7],[8,8],[6,8],[8,6],[7,6],[9,7],[8,7],[7,5],[5,8],[6,6],[9,9]]
    },
    {
      name: 'mid-5-free', rule: E.RULES.FREE,
      moves: [[7,7],[8,8],[6,7],[7,8],[5,8],[8,7],[6,6],[5,7],[7,6],[9,6],[6,9],[5,6]]
    }
  ];
}

function runDeterminismCheck() {
  const positions = buildMidgamePositions();
  const RUNS = 5;
  const detReport = {};

  for (let lv = 1; lv <= 6; lv++) {
    let identicalPositions = 0;
    for (const pos of positions) {
      const st = makeState(pos.rule, pos.moves);
      const picks = [];
      for (let r = 0; r < RUNS; r++) {
        const m = AI.chooseMove(st, lv);
        picks.push(`${m.r},${m.c}`);
      }
      if (picks.every(p => p === picks[0])) identicalPositions++;
    }
    detReport[lv] = { identical: identicalPositions, total: positions.length };
  }

  // L6 chooseMove vs evaluateMoves[0]
  let l6Agree = 0;
  for (const pos of positions) {
    const st = makeState(pos.rule, pos.moves);
    const cm = AI.chooseMove(st, 6);
    const ev = AI.evaluateMoves(st, 6);
    if (cm && ev.length > 0 && cm.r === ev[0].r && cm.c === ev[0].c) {
      l6Agree++;
    }
  }

  return { detReport, l6Agree, l6Total: positions.length };
}

// ============================================================================
// CLI Main
// ============================================================================
function parseArgs(argv) {
  let games = 40;
  let seed = 20261224;
  let pairs = null;
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--games' && argv[i + 1]) games = Number(argv[++i]);
    else if (argv[i] === '--seed' && argv[i + 1]) seed = Number(argv[++i]);
    else if (argv[i] === '--pairs' && argv[i + 1]) pairs = argv[++i].split(',');
  }
  return { games, seed, pairs };
}

function main() {
  const { games, seed, pairs } = parseArgs(process.argv);
  const tStart = performance.now();
  console.log(`=== Gomoku L1-L6 Calibration (games/pair=${games}, seed=${seed}) ===\n`);

  // 1. Ladder
  const { results: ladder, latencies } = runLadder(games, seed, pairs);
  console.log('1. ADJACENT LADDER (Target: 65% - 92% score rate)');
  console.log('Pair       | W-D-L      | Score% | Elo  | Hi(B/W) | Status');
  console.log('-----------|------------|--------|------|---------|-------');
  let ladderAllPass = true;
  for (const r of ladder) {
    if (!r.pass) ladderAllPass = false;
    const wdl = `${r.wins}-${r.draws}-${r.losses}`.padEnd(10);
    const pct = `${(r.scoreRate * 100).toFixed(1)}%`.padStart(6);
    const elo = String(r.elo).padStart(4);
    const bw = `${r.hiBlackW}/${r.hiWhiteW}`.padEnd(7);
    console.log(`${r.pair.padEnd(10)} | ${wdl} | ${pct} | ${elo} | ${bw} | ${r.pass ? 'PASS' : 'FAIL'}`);
  }

  // 2. Blunder Floor
  console.log('\n2. BLUNDER FLOOR (Target: L3-L6 Win1 & Blk4 miss = 0%)');
  const blunder = runBlunderSuite(seed);
  console.log('Level | Win-in-1 | Block-4  | VCF-Atk | VCF-Def | Status');
  console.log('------|----------|----------|---------|---------|-------');
  let blunderAllPass = true;
  for (let lv = 1; lv <= 6; lv++) {
    const b = blunder[lv];
    const ok = lv < 3 ? true : (b.winMiss === 0 && b.blkMiss === 0);
    if (!ok) blunderAllPass = false;
    const wStr = `${b.winMiss}/${b.winTotal}`.padEnd(8);
    const bkStr = `${b.blkMiss}/${b.blkTotal}`.padEnd(8);
    const vaStr = `${b.vcfAtkMiss}/${b.vcfAtkTotal}`.padEnd(7);
    const vdStr = `${b.vcfDefMiss}/${b.vcfDefTotal}`.padEnd(7);
    console.log(`L${lv}    | ${wStr} | ${bkStr} | ${vaStr} | ${vdStr} | ${ok ? 'PASS' : 'FAIL'}`);
  }

  // 3. Determinism
  console.log('\n3. DETERMINISM (Target: L4-L6 100% identical x5, L6 == evaluateMoves[0])');
  const { detReport, l6Agree, l6Total } = runDeterminismCheck();
  let detAllPass = l6Agree === l6Total;
  for (let lv = 1; lv <= 6; lv++) {
    const d = detReport[lv];
    const ok = lv < 4 ? true : (d.identical === d.total);
    if (!ok) detAllPass = false;
    console.log(`L${lv}: ${d.identical}/${d.total} identical ${lv >= 4 ? (ok ? '[PASS]' : '[FAIL]') : '(info)'}`);
  }
  console.log(`L6 chooseMove === evaluateMoves[0]: ${l6Agree}/${l6Total} ${l6Agree === l6Total ? '[PASS]' : '[FAIL]'}`);

  // 4. Latency
  console.log('\n4. LATENCY (Target: L1-L5 P95 <= 400ms, L6 P95 <= 1000ms)');
  console.log('Level | Moves | Avg(ms) | P95(ms) | Max(ms) | Status');
  console.log('------|-------|---------|---------|---------|-------');
  let latAllPass = true;
  for (let lv = 1; lv <= 6; lv++) {
    const arr = latencies[lv];
    const avg = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const p95 = percentile(arr, 95);
    const max = arr.length ? Math.max(...arr) : 0;
    const limit = lv === 6 ? 1000 : 400;
    const ok = p95 <= limit;
    if (!ok) latAllPass = false;
    console.log(
      `L${lv}    | ${String(arr.length).padStart(5)} | ${avg.toFixed(1).padStart(7)} | ${p95.toFixed(1).padStart(7)} | ${max.toFixed(1).padStart(7)} | ${ok ? 'PASS' : 'FAIL'}`
    );
  }

  const elapsed = ((performance.now() - tStart) / 1000).toFixed(1);
  const overall = ladderAllPass && blunderAllPass && detAllPass && latAllPass;
  console.log(`\n=== SUMMARY (${elapsed}s): ${overall ? 'ALL PASS' : 'NEEDS TUNING'} ===`);
  if (!overall) process.exitCode = 1;
}

main();
