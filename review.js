/* Game review: chess.com-style move classification, annotations and eval graph.
   Depends on window.ChessEngine (rules). Called from app.js. */
(function () {
  'use strict';

  const E = window.ChessEngine;

  const WIN_K = 0.00368208; // chess.com's logistic win-rate constant
  const MATE_CP = 10000;

  /* ---------- win probability (white perspective) ---------- */

  function winPercent(cp) {
    cp = Math.max(-3200, Math.min(3200, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-WIN_K * cp)) - 1);
  }

  /* ---------- classification metadata / icons ---------- */

  const CLASS_META = {
    brilliant: { glyph: '!!', color: '#26c2a3', label: 'Brilliant' },
    great: { glyph: '!', color: '#749bbf', label: 'Great' },
    best: { icon: 'check', color: '#81b64c', label: 'Best' },
    excellent: { icon: 'check', color: '#a3c166', label: 'Excellent' },
    good: { icon: 'check', color: '#96af8b', label: 'Good' },
    book: { icon: 'book', color: '#a88865', label: 'Book' },
    forced: { glyph: 'Z', color: '#8f969e', label: 'Forced' },
    inaccuracy: { glyph: '?!', color: '#f2b135', label: 'Inaccuracy' },
    miss: { icon: 'cross', color: '#ff8a63', label: 'Miss' },
    mistake: { glyph: '?', color: '#ffa459', label: 'Mistake' },
    blunder: { glyph: '??', color: '#fa412d', label: 'Blunder' }
  };

  const ICON_PATHS = {
    check:
      '<path d="M3 8.7 6.5 12.2 13 4.9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    cross:
      '<path d="M4.2 4.2 11.8 11.8 M11.8 4.2 4.2 11.8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
    book:
      '<path d="M2.4 3.1 C4.9 2.2 7 2.7 8 3.7 C9 2.7 11.1 2.2 13.6 3.1 L13.6 12.5 C11.1 11.7 9 12.2 8 13.2 C7 12.2 4.9 11.7 2.4 12.5 Z M8 3.7 L8 13.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>'
  };

  function iconHtml(cls) {
    const meta = CLASS_META[cls] || CLASS_META.good;
    if (meta.icon) {
      return (
        '<svg class="micon" viewBox="0 0 16 16" style="color:' +
        meta.color +
        '" aria-hidden="true"><title>' +
        meta.label +
        '</title>' +
        ICON_PATHS[meta.icon] +
        '</svg>'
      );
    }
    return (
      '<span class="micon mtext" style="color:' +
      meta.color +
      '" title="' +
      meta.label +
      '">' +
      meta.glyph +
      '</span>'
    );
  }

  function meta(cls) {
    return CLASS_META[cls] || null;
  }

  /* ---------- mini opening book (UCI move prefixes) ---------- */

  const BOOK_SEQUENCES = [
    'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6',
    'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6',
    'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5',
    'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6',
    'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6',
    'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6',
    'e2e4 e7e5 g1f3 b8c6 g2g3',
    'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4',
    'e2e4 e7e5 g1f3 g8f6 b1c3 b8c6',
    'e2e4 e7e5 f2f4 e5f4 g1f3',
    'e2e4 e7e5 b1c3 g8f6 f2f4',
    'e2e4 e7e5 f1c4 f8c5',
    'e2e4 e7e5 f1b5',
    'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3',
    'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6',
    'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 g8f6',
    'e2e4 c7c5 g1f3 d7d6 c2c3',
    'e2e4 c7c5 b1c3 b8c6 g2g3',
    'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 e4e5',
    'e2e4 e7e6 d2d4 d7d5 e4d5 e6d5 g1f3',
    'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 g1f3',
    'e2e4 c7c6 d2d4 d7d5 e4d5 c6d5 g1f3',
    'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4',
    'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5',
    'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6',
    'e2e4 g7g6 d2d4 f8g7 b1c3 d7d6',
    'e2e4 g8f6 e4e5 f6d5 d2d4 d7d6 g1f3',
    'e2e4 e7e5 g1f3 b8c6 f2f4 e5f4',
    'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4',
    'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3',
    'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3',
    'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3',
    'd2d4 d7d5 g1f3 g8f6 c1f4 c7c6',
    'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3',
    'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 f2f3',
    'd2d4 g8f6 c2c4 g7g6 g1f3 f8g7 b1c3',
    'd2d4 g8f6 c2c4 e7e6 g1f3 d7d5 b1c3 f8e7',
    'd2d4 d7d6 c2c4 g8f6 b1c3 g7g6',
    'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6',
    'c2c4 g8f6 b1c3 e7e6 d2d4 d7d5',
    'c2c4 g8f6 g1f3 g7g6 b1c3 f8g7',
    'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6',
    'g1f3 g8f6 g2g3 g7g6 f1g2 f8g7',
    'g1f3 d7d5 d2d4 g8f6 c2c4 e7e6 b1c3',
    'b1c3 d7d5 g2g3 g8f6 f1g2'
  ].map((line) => line.split(' '));

  function isBookMove(uciMoves, i) {
    if (i > 9) return false;
    for (const seq of BOOK_SEQUENCES) {
      if (seq.length <= i) continue;
      let ok = true;
      for (let j = 0; j <= i; j++) {
        if (seq[j] !== uciMoves[j]) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  /* ---------- helpers ---------- */

  function materialFor(state, color) {
    const value = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    let sum = 0;
    for (const p of state.board) {
      if (p && p.c === color) sum += value[p.t];
    }
    return sum;
  }

  function sanForUci(state, uci) {
    if (!uci) return null;
    const from = E.squareIndex(uci.slice(0, 2));
    const to = E.squareIndex(uci.slice(2, 4));
    const promo = uci.length > 4 ? uci[4] : null;
    const legal = E.legalMoves(state);
    const move = legal.find(
      (m) => m.from === from && m.to === to && (m.promo || null) === promo
    );
    return move ? E.san(state, move, legal) : uci;
  }

  function formatEval(cpWhite, mateWhite) {
    if (typeof mateWhite === 'number' && mateWhite !== 0) {
      return (mateWhite > 0 ? '+' : '-') + 'M' + Math.abs(mateWhite);
    }
    const pawns = cpWhite / 100;
    if (Math.abs(cpWhite) >= 9000) return pawns > 0 ? '+' : '-';
    const decimals = Math.abs(pawns) >= 10 ? 1 : 2;
    return (pawns > 0 ? '+' : pawns < 0 ? '-' : '') + Math.abs(pawns).toFixed(decimals);
  }

  /* ---------- classification ---------- */

  /* input: {
       positions: [state0..stateN], sans: [..], uciMoves: [..],
       evals: [{cpWhite, bestUci, secondCpWhite, mateWhite}, ...] (length N+1)
     }
     output: { moves: [per-move classification], lastBookIndex, bookEnd } */
  function classifyGame(input) {
    const { positions, sans, uciMoves, evals } = input;
    const N = sans.length;
    const results = [];

    let bookStill = true;

    for (let i = 0; i < N; i++) {
      const state = positions[i];
      const before = evals[i];
      const after = evals[i + 1];
      const mover = state.turn;
      const persp = (cp) => (mover === 'w' ? cp : -cp);

      const legal = E.legalMoves(state);
      const legalCount = legal.length;
      const played = uciMoves[i];

      const bestStm = persp(before.cpWhite);
      const afterStm = persp(after.cpWhite);
      const secondStm =
        before.secondCpWhite == null ? null : persp(before.secondCpWhite);

      const wBest = winPercent(bestStm);
      const wAfter = winPercent(afterStm);
      const wSecond = secondStm == null ? wBest : winPercent(secondStm);
      const drop = Math.max(0, wBest - wAfter);
      const secondGap = Math.max(0, wBest - wSecond);

      const isBest = !!before.bestUci && played === before.bestUci;
      const book = bookStill && isBookMove(uciMoves, i);
      bookStill = book;

      /* sacrifice detection: net material given away by the mover after the
         opponent's best reply, while the position stays good for the mover */
      const j = Math.min(i + 2, N);
      const matLoss = materialFor(positions[i], mover) - materialFor(positions[j], mover);
      const sacrifice = matLoss >= 150;

      let cls;
      if (legalCount === 1) {
        cls = 'forced';
      } else if (book) {
        cls = 'book';
      } else if (isBest) {
        if (sacrifice && wAfter >= 40) cls = 'brilliant';
        else if (secondGap >= 8 && wAfter >= 40) cls = 'great';
        else cls = 'best';
      } else if (wBest >= 68 && drop >= 12) {
        /* chess.com shows Miss instead of the normal label when a clear win
           was available but not taken */
        cls = 'miss';
      } else if (drop <= 2.5) {
        cls = 'excellent';
      } else if (drop <= 5) {
        cls = 'good';
      } else if (drop <= 10) {
        cls = 'inaccuracy';
      } else if (drop <= 20) {
        cls = 'mistake';
      } else {
        cls = 'blunder';
      }

      results.push({
        index: i,
        cls,
        san: sans[i],
        uci: played,
        bestUci: before.bestUci,
        bestSan: before.bestUci ? sanForUci(state, before.bestUci) : null,
        cpLoss: Math.max(0, bestStm - afterStm),
        drop: Math.round(drop * 10) / 10,
        secondGap: Math.round(secondGap * 10) / 10,
        evalAfter: after.cpWhite,
        mateAfter: after.mateWhite,
        mover
      });
    }

    /* annotate the "last book move" */
    let lastBookIndex = -1;
    for (let i = 0; i < results.length; i++) {
      if (results[i].cls === 'book') lastBookIndex = i;
    }
    for (let i = 0; i < results.length; i++) {
      results[i].lastBook = results[i].cls === 'book' && i === lastBookIndex;
    }

    return { moves: results, evals, positions, sans, uciMoves };
  }

  /* ---------- annotation text ---------- */

  function annotate(data, cursor) {
    /* annotation for the move that produced position `cursor` (cursor >= 1) */
    const move = data.moves[cursor - 1];
    if (!move) {
      return {
        cls: 'good',
        text: 'Start position. Step through the game to see every move reviewed.'
      };
    }
    const san = move.san;
    const best = move.bestSan;
    switch (move.cls) {
      case 'book':
        return {
          cls: 'book',
          text: move.lastBook
            ? san + ' is the last book move. The opening is over now.'
            : san + ' is a book move.'
        };
      case 'brilliant':
        return {
          cls: 'brilliant',
          text: san + ' is brilliant! You gave up material to gain a winning advantage.'
        };
      case 'great':
        return {
          cls: 'great',
          text: san + ' is a great move! It was the only way to keep the advantage.'
        };
      case 'best':
        return { cls: 'best', text: san + ' is the best move.' };
      case 'excellent':
        return { cls: 'excellent', text: san + ' is an excellent move.' };
      case 'good':
        return { cls: 'good', text: san + ' is a good move.' };
      case 'forced':
        return { cls: 'forced', text: san + ' was the only legal move.' };
      case 'inaccuracy':
        return {
          cls: 'inaccuracy',
          text: san + ' is an inaccuracy. ' + (best ? best + ' was better.' : '')
        };
      case 'miss':
        return {
          cls: 'miss',
          text: san + ' misses a win' + (best ? ' — ' + best + ' was much stronger.' : '.')
        };
      case 'mistake':
        return {
          cls: 'mistake',
          text: san + ' is a mistake. ' + (best ? best + ' was better.' : '')
        };
      case 'blunder':
        return {
          cls: 'blunder',
          text: san + ' is a blunder.' + (best ? ' ' + best + ' was much better.' : '')
        };
      default:
        return { cls: 'good', text: san + '.' };
    }
  }

  /* ---------- eval graph ---------- */

  function renderGraph(canvas, data, cursor, onSeek) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || canvas.offsetWidth;
    const h = canvas.clientHeight || canvas.offsetHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const evals = data.evals;
    const N = evals.length - 1;
    const pad = 5;
    const xAt = (k) => (N > 0 ? pad + (k / N) * (w - pad * 2) : w / 2);
    /* chess.com orientation: white's share fills from the TOP edge down to the
       curve, so the curve sits lower the better white's position is. */
    const yAt = (cp) => pad + (1 - winPercent(cp) / 100) * (h - pad * 2);

    const pts = evals.map((e, k) => [xAt(k), yAt(e.cpWhite)]);

    /* dark region: from the curve down to the bottom */
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.lineTo(pts[pts.length - 1][0], h - pad);
    ctx.lineTo(pts[0][0], h - pad);
    ctx.closePath();
    ctx.fillStyle = '#2f2b28';
    ctx.fill();

    /* white region: from the top edge down to the curve */
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.lineTo(pts[pts.length - 1][0], pad);
    ctx.lineTo(pts[0][0], pad);
    ctx.closePath();
    ctx.fillStyle = '#ece7df';
    ctx.fill();

    /* curve line */
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    /* classification dots on each played move */
    for (let i = 0; i < data.moves.length; i++) {
      const cls = data.moves[i].cls;
      const color = (CLASS_META[cls] || CLASS_META.good).color;
      const k = i + 1;
      ctx.beginPath();
      ctx.arc(pts[k][0], pts[k][1], 3.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    /* current position marker */
    const cx = pts[cursor][0];
    const cy = pts[cursor][1];
    ctx.beginPath();
    ctx.moveTo(cx, pad);
    ctx.lineTo(cx, h - pad);
    ctx.strokeStyle = 'rgba(217,169,79,0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f0c878';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    canvas.__data = data;
  }

  function bindGraphSeek(canvas, seekFn) {
    let dragging = false;
    const pick = (event) => {
      const rect = canvas.getBoundingClientRect();
      const evals = canvas.__data ? canvas.__data.evals : null;
      const N = evals ? evals.length - 1 : 0;
      if (N <= 0) return null;
      const pad = 5;
      const x = event.clientX - rect.left;
      const k = Math.round(((x - pad) / (rect.width - pad * 2)) * N);
      return Math.max(0, Math.min(N, k));
    };
    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (error) {
        /* fine */
      }
      const k = pick(event);
      if (k != null) seekFn(k);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const k = pick(event);
      if (k != null) seekFn(k);
    });
    canvas.addEventListener('pointerup', () => {
      dragging = false;
    });
  }

  window.ChessReview = {
    winPercent,
    classifyGame,
    annotate,
    iconHtml,
    meta,
    formatEval,
    renderGraph,
    bindGraphSeek,
    MATE_CP
  };
})();
