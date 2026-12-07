/* Chess rules engine: legal move generation, SAN, game-end detection. */
(function () {
  'use strict';

  const FILES = 'abcdefgh';
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const KNIGHT_STEPS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING_STEPS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  function squareIndex(name) {
    return (Number(name[1]) - 1) * 8 + FILES.indexOf(name[0]);
  }

  function squareName(i) {
    return FILES[i & 7] + ((i >> 3) + 1);
  }

  function parseFEN(fen) {
    const parts = fen.trim().split(/\s+/);
    const board = new Array(64).fill(null);
    const rows = parts[0].split('/');
    for (let r = 0; r < 8; r++) {
      const row = rows[7 - r];
      let c = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
          continue;
        }
        board[r * 8 + c] = { t: ch.toLowerCase(), c: ch === ch.toUpperCase() ? 'w' : 'b' };
        c++;
      }
    }
    const castling = {
      K: parts[2].includes('K'),
      Q: parts[2].includes('Q'),
      k: parts[2].includes('k'),
      q: parts[2].includes('q')
    };
    return {
      board,
      turn: parts[1],
      castling,
      ep: parts[3] === '-' ? -1 : squareIndex(parts[3]),
      half: Number(parts[4] || 0),
      full: Number(parts[5] || 1)
    };
  }

  function cloneState(s) {
    return {
      board: s.board.map((p) => (p ? { t: p.t, c: p.c } : null)),
      turn: s.turn,
      castling: { K: s.castling.K, Q: s.castling.Q, k: s.castling.k, q: s.castling.q },
      ep: s.ep,
      half: s.half,
      full: s.full
    };
  }

  function isAttacked(state, sq, byColor) {
    const board = state.board;
    const r = sq >> 3;
    const c = sq & 7;

    const pawnDir = byColor === 'w' ? 1 : -1;
    const pr = r - pawnDir;
    if (pr >= 0 && pr < 8) {
      for (const dc of [-1, 1]) {
        const pc = c + dc;
        if (pc < 0 || pc > 7) continue;
        const p = board[pr * 8 + pc];
        if (p && p.c === byColor && p.t === 'p') return true;
      }
    }

    for (const [dr, dc] of KNIGHT_STEPS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
      const p = board[nr * 8 + nc];
      if (p && p.c === byColor && p.t === 'n') return true;
    }

    for (const [dr, dc] of KING_STEPS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
      const p = board[nr * 8 + nc];
      if (p && p.c === byColor && p.t === 'k') return true;
    }

    for (const [dr, dc] of ROOK_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr * 8 + nc];
        if (p) {
          if (p.c === byColor && (p.t === 'r' || p.t === 'q')) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    for (const [dr, dc] of BISHOP_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr * 8 + nc];
        if (p) {
          if (p.c === byColor && (p.t === 'b' || p.t === 'q')) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  function addCastles(state, moves, from, color) {
    const board = state.board;
    const castling = state.castling;
    const opp = color === 'w' ? 'b' : 'w';
    const home = color === 'w' ? 4 : 60;
    if (from !== home) return;

    const kingSide = color === 'w' ? castling.K : castling.k;
    const queenSide = color === 'w' ? castling.Q : castling.q;

    if (
      kingSide &&
      !board[home + 1] && !board[home + 2] &&
      board[home + 3] && board[home + 3].t === 'r' && board[home + 3].c === color &&
      !isAttacked(state, home, opp) &&
      !isAttacked(state, home + 1, opp) &&
      !isAttacked(state, home + 2, opp)
    ) {
      moves.push({ from, to: home + 2, piece: board[from], capture: null, promo: null, flags: { castle: 'K' } });
    }

    if (
      queenSide &&
      !board[home - 1] && !board[home - 2] && !board[home - 3] &&
      board[home - 4] && board[home - 4].t === 'r' && board[home - 4].c === color &&
      !isAttacked(state, home, opp) &&
      !isAttacked(state, home - 1, opp) &&
      !isAttacked(state, home - 2, opp)
    ) {
      moves.push({ from, to: home - 2, piece: board[from], capture: null, promo: null, flags: { castle: 'Q' } });
    }
  }

  function pseudoMoves(state, color) {
    const board = state.board;
    const moves = [];
    const add = (from, to, piece, capture, promo, flags) => {
      moves.push({ from, to, piece, capture: capture || null, promo: promo || null, flags: flags || {} });
    };

    for (let from = 0; from < 64; from++) {
      const piece = board[from];
      if (!piece || piece.c !== color) continue;
      const r = from >> 3;
      const c = from & 7;

      if (piece.t === 'p') {
        const dir = color === 'w' ? 1 : -1;
        const startRow = color === 'w' ? 1 : 6;
        const promoRow = color === 'w' ? 7 : 0;
        const oneRow = r + dir;
        if (oneRow < 0 || oneRow > 7) continue;

        const one = oneRow * 8 + c;
        if (!board[one]) {
          if (oneRow === promoRow) {
            for (const p of ['q', 'r', 'b', 'n']) add(from, one, piece, null, p);
          } else {
            add(from, one, piece);
          }
          if (r === startRow) {
            const two = (r + 2 * dir) * 8 + c;
            if (!board[two]) add(from, two, piece, null, null, { double: true });
          }
        }

        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc < 0 || nc > 7) continue;
          const to = oneRow * 8 + nc;
          const target = board[to];
          if (target && target.c !== color) {
            if (oneRow === promoRow) {
              for (const p of ['q', 'r', 'b', 'n']) add(from, to, piece, target, p);
            } else {
              add(from, to, piece, target);
            }
          } else if (!target && to === state.ep) {
            const capturedSq = to - dir * 8;
            add(from, to, piece, board[capturedSq], null, { ep: true });
          }
        }
        continue;
      }

      if (piece.t === 'n' || piece.t === 'k') {
        const steps = piece.t === 'n' ? KNIGHT_STEPS : KING_STEPS;
        for (const [dr, dc] of steps) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const to = nr * 8 + nc;
          const target = board[to];
          if (!target || target.c !== color) add(from, to, piece, target || null);
        }
        if (piece.t === 'k') addCastles(state, moves, from, color);
        continue;
      }

      const dirs = piece.t === 'b' ? BISHOP_DIRS : piece.t === 'r' ? ROOK_DIRS : ROOK_DIRS.concat(BISHOP_DIRS);
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = nr * 8 + nc;
          const target = board[to];
          if (!target) {
            add(from, to, piece);
          } else {
            if (target.c !== color) add(from, to, piece, target);
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    }

    return moves;
  }

  function makeMove(state, move) {
    const s = cloneState(state);
    const board = s.board;
    const piece = board[move.from];
    const color = piece.c;

    board[move.from] = null;
    if (move.flags && move.flags.ep) {
      const dir = color === 'w' ? 1 : -1;
      board[move.to - dir * 8] = null;
    }
    board[move.to] = move.promo ? { t: move.promo, c: color } : { t: piece.t, c: color };

    if (move.flags && move.flags.castle) {
      const home = color === 'w' ? 4 : 60;
      const rookFrom = move.to > home ? home + 3 : home - 4;
      const rookTo = move.to > home ? home + 1 : home - 1;
      board[rookTo] = board[rookFrom];
      board[rookFrom] = null;
    }

    if (piece.t === 'k') {
      if (color === 'w') {
        s.castling.K = false;
        s.castling.Q = false;
      } else {
        s.castling.k = false;
        s.castling.q = false;
      }
    }
    if (move.from === 0 || move.to === 0) s.castling.Q = false;
    if (move.from === 7 || move.to === 7) s.castling.K = false;
    if (move.from === 56 || move.to === 56) s.castling.q = false;
    if (move.from === 63 || move.to === 63) s.castling.k = false;

    s.ep = move.flags && move.flags.double ? (move.from + move.to) / 2 : -1;
    s.half = piece.t === 'p' || move.capture ? 0 : s.half + 1;
    if (color === 'b') s.full += 1;
    s.turn = color === 'w' ? 'b' : 'w';
    return s;
  }

  function findKing(board, color) {
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (p && p.t === 'k' && p.c === color) return i;
    }
    return -1;
  }

  function inCheck(state, color) {
    const king = findKing(state.board, color);
    return king >= 0 && isAttacked(state, king, color === 'w' ? 'b' : 'w');
  }

  function legalMoves(state) {
    const color = state.turn;
    const out = [];
    for (const move of pseudoMoves(state, color)) {
      const next = makeMove(state, move);
      if (!inCheck(next, color)) out.push(move);
    }
    return out;
  }

  function san(state, move, legal) {
    let text;
    if (move.flags && move.flags.castle) {
      text = move.flags.castle === 'K' ? 'O-O' : 'O-O-O';
    } else if (move.piece.t === 'p') {
      text = move.capture ? FILES[move.from & 7] + 'x' + squareName(move.to) : squareName(move.to);
      if (move.promo) text += '=' + move.promo.toUpperCase();
    } else {
      text = move.piece.t.toUpperCase();
      const others = legal.filter(
        (m) => m !== move && m.piece.t === move.piece.t && m.to === move.to && m.from !== move.from
      );
      if (others.length) {
        const sameFile = others.some((m) => (m.from & 7) === (move.from & 7));
        const sameRank = others.some((m) => (m.from >> 3) === (move.from >> 3));
        if (!sameFile) text += FILES[move.from & 7];
        else if (!sameRank) text += String((move.from >> 3) + 1);
        else text += squareName(move.from);
      }
      if (move.capture) text += 'x';
      text += squareName(move.to);
    }

    const after = makeMove(state, move);
    if (inCheck(after, after.turn)) {
      text += legalMoves(after).length ? '+' : '#';
    }
    return text;
  }

  function insufficientMaterial(board) {
    const minors = [];
    for (const p of board) {
      if (!p || p.t === 'k') continue;
      if (p.t === 'p' || p.t === 'r' || p.t === 'q') return false;
      minors.push(p);
    }
    if (minors.length <= 1) return true;
    if (minors.every((p) => p.t === 'b')) {
      const shades = new Set();
      for (let i = 0; i < 64; i++) {
        const p = board[i];
        if (p && p.t === 'b') shades.add(((i >> 3) + (i & 7)) & 1);
      }
      return shades.size === 1;
    }
    return false;
  }

  function epCapturePossible(state) {
    if (state.ep < 0) return false;
    const color = state.turn;
    const dir = color === 'w' ? 1 : -1;
    const fromRow = (state.ep >> 3) - dir;
    if (fromRow < 0 || fromRow > 7) return false;
    for (const dc of [-1, 1]) {
      const c = (state.ep & 7) + dc;
      if (c < 0 || c > 7) continue;
      const from = fromRow * 8 + c;
      const p = state.board[from];
      if (!p || p.c !== color || p.t !== 'p') continue;
      const move = {
        from,
        to: state.ep,
        piece: p,
        capture: state.board[state.ep - dir * 8],
        promo: null,
        flags: { ep: true }
      };
      if (!inCheck(makeMove(state, move), color)) return true;
    }
    return false;
  }

  function positionKey(state) {
    let s = '';
    for (let i = 0; i < 64; i++) {
      const p = state.board[i];
      s += p ? (p.c === 'w' ? p.t.toUpperCase() : p.t) : '.';
    }
    s += state.turn;
    s += (state.castling.K ? 'K' : '') + (state.castling.Q ? 'Q' : '') +
         (state.castling.k ? 'k' : '') + (state.castling.q ? 'q' : '');
    s += state.ep >= 0 && epCapturePossible(state) ? squareName(state.ep) : '-';
    return s;
  }

  function gameStatus(state, legal, repetitions) {
    const checked = inCheck(state, state.turn);
    if (!legal.length) {
      if (checked) {
        return {
          over: true,
          result: state.turn === 'w' ? '0-1' : '1-0',
          reason: 'checkmate',
          winner: state.turn === 'w' ? 'Black' : 'White'
        };
      }
      return { over: true, result: '1/2-1/2', reason: 'stalemate', winner: null };
    }
    if (state.half >= 100) return { over: true, result: '1/2-1/2', reason: 'fifty-move rule', winner: null };
    if (repetitions >= 3) return { over: true, result: '1/2-1/2', reason: 'threefold repetition', winner: null };
    if (insufficientMaterial(state.board)) {
      return { over: true, result: '1/2-1/2', reason: 'insufficient material', winner: null };
    }
    return { over: false, result: null, reason: null, winner: null };
  }

  window.ChessEngine = {
    START_FEN,
    parseFEN,
    cloneState,
    legalMoves,
    makeMove,
    inCheck,
    findKing,
    san,
    positionKey,
    gameStatus,
    squareName,
    squareIndex,
    insufficientMaterial
  };
})();
