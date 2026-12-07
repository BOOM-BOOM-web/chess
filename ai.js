/* Built-in fallback engine: small negamax search with quiescence.
   Used when Stockfish cannot be loaded (e.g. offline standalone file). */
(function () {
  'use strict';

  const E = window.ChessEngine;

  const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const MATE = 1000000;

  // Piece-square tables written from rank 8 (index 0) down to rank 1 (index 63).
  const TABLES = {
    p: [
      0, 0, 0, 0, 0, 0, 0, 0,
      50, 50, 50, 50, 50, 50, 50, 50,
      10, 10, 20, 30, 30, 20, 10, 10,
      5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0,
      5, -5, -10, 0, 0, -10, -5, 5,
      5, 10, 10, -20, -20, 10, 10, 5,
      0, 0, 0, 0, 0, 0, 0, 0
    ],
    n: [
      -50, -40, -30, -30, -30, -30, -40, -50,
      -40, -20, 0, 0, 0, 0, -20, -40,
      -30, 0, 10, 15, 15, 10, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30,
      -30, 5, 10, 15, 15, 10, 5, -30,
      -40, -20, 0, 5, 5, 0, -20, -40,
      -50, -40, -30, -30, -30, -30, -40, -50
    ],
    b: [
      -20, -10, -10, -10, -10, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 10, 10, 5, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10,
      -10, 10, 10, 10, 10, 10, 10, -10,
      -10, 5, 0, 0, 0, 0, 5, -10,
      -20, -10, -10, -10, -10, -10, -10, -20
    ],
    r: [
      0, 0, 0, 0, 0, 0, 0, 0,
      5, 10, 10, 10, 10, 10, 10, 5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      0, 0, 0, 5, 5, 0, 0, 0
    ],
    q: [
      -20, -10, -10, -5, -5, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 5, 5, 5, 0, -10,
      -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5,
      -10, 5, 5, 5, 5, 5, 0, -10,
      -10, 0, 5, 0, 0, 0, 0, -10,
      -20, -10, -10, -5, -5, -10, -10, -20
    ],
    k: [
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20,
      -10, -20, -20, -20, -20, -20, -20, -10,
      20, 20, 0, 0, 0, 0, 20, 20,
      20, 30, 10, 0, 0, 10, 30, 20
    ],
    kEnd: [
      -50, -40, -30, -20, -20, -30, -40, -50,
      -30, -20, -10, 0, 0, -10, -20, -30,
      -30, -10, 20, 30, 30, 20, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 20, 30, 30, 20, -10, -30,
      -30, -30, 0, 0, 0, 0, -30, -30,
      -50, -30, -30, -30, -30, -30, -30, -50
    ]
  };

  let nodes = 0;
  let deadline = 0;

  function evaluate(state) {
    let score = 0;
    let material = 0;
    const board = state.board;

    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (!p || p.t === 'k') continue;
      material += PIECE_VALUE[p.t];
    }
    const endgame = material < 2400;

    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (!p) continue;
      const table = p.t === 'k' ? (endgame ? TABLES.kEnd : TABLES.k) : TABLES[p.t];
      const index = p.c === 'w' ? i ^ 56 : i;
      const value = PIECE_VALUE[p.t] + table[index];
      score += p.c === 'w' ? value : -value;
    }

    return state.turn === 'w' ? score : -score;
  }

  function moveScore(move) {
    let s = 0;
    if (move.capture) s += 10 * PIECE_VALUE[move.capture.t] - PIECE_VALUE[move.piece.t];
    if (move.promo) s += PIECE_VALUE[move.promo];
    return s;
  }

  function timeUp() {
    return deadline > 0 && (nodes & 511) === 0 && Date.now() > deadline;
  }

  function quiesce(state, alpha, beta, depth) {
    nodes += 1;
    if (timeUp()) throw new Error('ai-timeout');

    const legal = E.legalMoves(state);
    if (!legal.length) return E.inCheck(state, state.turn) ? -MATE : 0;
    if (state.half >= 100 || E.insufficientMaterial(state.board)) return 0;
    if (depth <= 0) return evaluate(state);

    const standPat = evaluate(state);
    if (standPat >= beta) return standPat;
    if (standPat > alpha) alpha = standPat;

    const captures = legal
      .filter((m) => m.capture || m.promo)
      .sort((a, b) => moveScore(b) - moveScore(a));

    for (const move of captures) {
      const score = -quiesce(E.makeMove(state, move), -beta, -alpha, depth - 1);
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(state, depth, alpha, beta, ply) {
    nodes += 1;
    if (timeUp()) throw new Error('ai-timeout');

    const legal = E.legalMoves(state);
    if (!legal.length) return E.inCheck(state, state.turn) ? -(MATE - ply) : 0;
    if (state.half >= 100 || E.insufficientMaterial(state.board)) return 0;
    if (depth <= 0) return quiesce(state, alpha, beta, 4);

    legal.sort((a, b) => moveScore(b) - moveScore(a));
    let best = -Infinity;
    for (const move of legal) {
      const score = -negamax(E.makeMove(state, move), depth - 1, -beta, -alpha, ply + 1);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function searchRoot(state, depth) {
    const legal = E.legalMoves(state);
    let best = null;
    let bestScore = -Infinity;
    let alpha = -Infinity;
    for (const move of legal) {
      const score = -negamax(E.makeMove(state, move), depth - 1, -Infinity, -alpha, 1);
      move.score = score;
      if (score > bestScore) {
        bestScore = score;
        best = move;
        alpha = score;
      }
    }
    return { best, bestScore };
  }

  function bestMove(state, level) {
    nodes = 0;
    deadline = level === 'hard' ? Date.now() + 1500 : Date.now() + 600;

    const legal = E.legalMoves(state);
    if (!legal.length) return null;
    if (legal.length === 1) return legal[0];

    let depth = level === 'easy' ? 1 : level === 'hard' ? 3 : 2;
    try {
      if (level === 'easy') {
        // Shallow search, then pick randomly among near-best moves.
        const scored = legal
          .map((m) => ({ move: m, score: -negamax(E.makeMove(state, m), 0, -Infinity, Infinity, 1) }))
          .sort((a, b) => b.score - a.score);
        const topScore = scored[0].score;
        const pool = scored.filter((s) => s.score >= topScore - 60);
        return pool[Math.floor(Math.random() * pool.length)].move;
      }
      const { best } = searchRoot(state, depth);
      return best || legal[0];
    } catch (error) {
      if (error && error.message === 'ai-timeout') {
        let bestSoFar = null;
        let bestScore = -Infinity;
        for (const move of legal) {
          if (typeof move.score === 'number' && move.score > bestScore) {
            bestScore = move.score;
            bestSoFar = move;
          }
        }
        return bestSoFar || legal[0];
      }
      throw error;
    }
  }

  function uciOf(move) {
    return E.squareName(move.from) + E.squareName(move.to) + (move.promo || '');
  }

  /* Scores every legal move (side-to-move perspective, mate scaled to +-10000ish)
     so game review can classify moves even when Stockfish is unavailable. */
  function analyse(state, options) {
    options = options || {};
    nodes = 0;
    deadline = options.movetime ? Date.now() + options.movetime : 0;

    const legal = E.legalMoves(state);
    if (!legal.length) {
      deadline = 0;
      return { list: [] };
    }

    const maxDepth = options.depth || 3;
    let completed = null;
    try {
      for (let depth = 1; depth <= maxDepth; depth++) {
        const scored = legal
          .map((m) => ({
            move: m,
            score: -negamax(E.makeMove(state, m), depth - 1, -Infinity, Infinity, 1)
          }))
          .sort((a, b) => b.score - a.score);
        completed = scored.map((entry) => {
          const raw = entry.score;
          let score = raw;
          if (Math.abs(raw) > MATE - 1000) {
            const ply = MATE - Math.abs(raw);
            score = Math.sign(raw) * (10000 - Math.min(ply, 9990));
          }
          return { uci: uciOf(entry.move), score };
        });
      }
    } catch (error) {
      if (!error || error.message !== 'ai-timeout') {
        deadline = 0;
        throw error;
      }
      /* keep the deepest completed pass */
    }

    if (!completed) {
      completed = legal
        .map((m) => ({
          uci: uciOf(m),
          score: -negamax(E.makeMove(state, m), 0, -Infinity, Infinity, 1)
        }))
        .sort((a, b) => b.score - a.score);
    }
    deadline = 0;
    return { list: completed };
  }

  window.ChessAI = { bestMove, analyse, uciOf };
})();
