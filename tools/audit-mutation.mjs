// Isolated Temp-Dir Mutation Testing on engine.js (12 P0/P1 targeted mutations)
// Every mutation MUST be KILLED by tests/gomoku.test.mjs + tools/audit-gomoku.mjs.
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const projectRoot = process.cwd();
const originalEngine = readFileSync(join(projectRoot, 'engine.js'), 'utf8');

const mutations = [
  {
    id: 'M01-board-size',
    severity: 'P0',
    desc: 'Corrupt board size from 15 to 14',
    find: 'const SIZE = 15;',
    replace: 'const SIZE = 14;'
  },
  {
    id: 'M02-drop-anti-diag',
    severity: 'P0',
    desc: 'Drop anti-diagonal axis from DIRS',
    find: '[1, -1]  // diagonal down-left',
    replace: '[0, 1]   // mutated duplicate axis'
  },
  {
    id: 'M03-free-win-len-6',
    severity: 'P0',
    desc: 'Require 6 instead of 5 for Free-style win',
    find: 'if (exactOnly ? len === 5 : len >= 5)',
    replace: 'if (exactOnly ? len === 5 : len >= 6)'
  },
  {
    id: 'M04-renju-allow-overline-win',
    severity: 'P0',
    desc: 'Allow Black overline to count as win in Renju',
    find: 'const exactOnly = rule === RULES.RENJU && color === BLACK;',
    replace: 'const exactOnly = false;'
  },
  {
    id: 'M05-disable-exact5-override',
    severity: 'P0',
    desc: 'Disable exact-5 override of Renju forbidden rules',
    find: 'if (len === 5) {\n        board[idx] = EMPTY;\n        return null;\n      }',
    replace: 'if (false && len === 5) {\n        board[idx] = EMPTY;\n        return null;\n      }'
  },
  {
    id: 'M06-disable-overline-forbid',
    severity: 'P0',
    desc: 'Disable Overline forbidden check',
    find: 'if (hasOverline) {\n      board[idx] = EMPTY;\n      return \'overline\';\n    }',
    replace: 'if (false && hasOverline) {\n      board[idx] = EMPTY;\n      return \'overline\';\n    }'
  },
  {
    id: 'M07-disable-double-four',
    severity: 'P0',
    desc: 'Change Double-Four threshold from >= 2 to >= 3',
    find: 'if (fours >= 2) {\n        board[idx] = EMPTY;\n        return \'double-four\';\n      }',
    replace: 'if (fours >= 3) {\n        board[idx] = EMPTY;\n        return \'double-four\';\n      }'
  },
  {
    id: 'M08-disable-single-line-44',
    severity: 'P1',
    desc: 'Treat single-line double-four as 1 four instead of 2',
    find: 'if (len === 4 && wins.length === 2 && wins[0] === -neg - 1 && wins[1] === pos + 1) {\n      return 1;\n    }\n    return 2;',
    replace: 'if (len === 4 && wins.length === 2 && wins[0] === -neg - 1 && wins[1] === pos + 1) {\n      return 1;\n    }\n    return 1;'
  },
  {
    id: 'M09-disable-double-three',
    severity: 'P0',
    desc: 'Change Double-Three threshold from >= 2 to >= 3',
    find: 'if (openThrees >= 2) {\n          board[idx] = EMPTY;\n          return \'double-three\';\n        }',
    replace: 'if (openThrees >= 3) {\n          board[idx] = EMPTY;\n          return \'double-three\';\n        }'
  },
  {
    id: 'M10-allow-occupied-overwrite',
    severity: 'P0',
    desc: 'Allow overwriting occupied cells in applyMove',
    find: 'if (state.board[idx] !== EMPTY) {\n      return { ok: false, reason: \'occupied\' };\n    }',
    replace: 'if (false && state.board[idx] !== EMPTY) {\n      return { ok: false, reason: \'occupied\' };\n    }'
  },
  {
    id: 'M11-break-draw-detection',
    severity: 'P1',
    desc: 'Break full-board draw detection (225 -> 226)',
    find: 'let full = !state.baseBoard && state.history.length >= CELLS;',
    replace: 'let full = !state.baseBoard && state.history.length >= CELLS + 1;'
  },
  {
    id: 'M12-break-undo-clear',
    severity: 'P1',
    desc: 'Forget to clear board cell in undoMove',
    find: 'state.board[last.r * SIZE + last.c] = EMPTY;',
    replace: '// mutated: board cell not cleared'
  }
];

const workDir = mkdtempSync(join(tmpdir(), 'gomoku-mut-'));
let killed = 0;
let survived = [];

try {
  // Copy only the files needed for isolated test execution
  for (const f of ['engine.js', 'ai.js', 'pvp.js']) {
    cpSync(join(projectRoot, f), join(workDir, f));
  }
  cpSync(join(projectRoot, 'tests'), join(workDir, 'tests'), { recursive: true });
  cpSync(join(projectRoot, 'tools', 'audit-gomoku.mjs'), join(workDir, 'audit-gomoku.mjs'));

  for (const m of mutations) {
    if (!originalEngine.includes(m.find)) {
      throw Error(`Mutation target not found for ${m.id}`);
    }
    const mutated = originalEngine.replace(m.find, m.replace);
    writeFileSync(join(workDir, 'engine.js'), mutated, 'utf8');

    // Run unit tests first (fast)
    const r1 = spawnSync(process.execPath, ['--test', 'tests/gomoku.test.mjs'], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 30000
    });
    if (r1.status !== 0) {
      killed++;
      console.log(`KILLED [${m.severity}] ${m.id}: ${m.desc} (by gomoku.test.mjs)`);
      continue;
    }

    // If unit tests didn't catch it, run audit-gomoku.mjs
    const r2 = spawnSync(process.execPath, ['audit-gomoku.mjs'], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 45000
    });
    if (r2.status !== 0) {
      killed++;
      console.log(`KILLED [${m.severity}] ${m.id}: ${m.desc} (by audit-gomoku.mjs)`);
    } else {
      survived.push(m);
      console.error(`SURVIVED [${m.severity}] ${m.id}: ${m.desc}`);
    }
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}

console.log(`\nMutation Score: ${killed}/${mutations.length} KILLED (${Math.round((killed / mutations.length) * 100)}%)`);
if (survived.length > 0) {
  process.exit(1);
}
