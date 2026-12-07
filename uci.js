/* Loads Stockfish for the current browser context:
   1. Stockfish 10 WebAssembly build with the binary embedded as base64 text
      (works on any static host, including GitHub Pages);
   2. Stockfish 10 asm.js build (works even without WebAssembly);
   3. null when no worker can be created (the app then uses its built-in engine). */
(function () {
  'use strict';

  const SF_WASM_WORKER = 'stockfish/sf10/stockfish.wasm.net.js';
  const SF_ASM_WORKER = 'stockfish/sf10/stockfish.js';

  function timeout(ms, message) {
    return new Promise((resolve, reject) => {
      setTimeout(() => reject(new Error(message || 'timeout')), ms);
    });
  }

  class UciEngine {
    constructor(worker, name) {
      this.worker = worker;
      this.name = name || 'Stockfish';
      this.listener = null;
      this.queue = [];
      this.waiters = [];
      this.multipv = 1;
      worker.onmessage = (event) => {
        const data = event.data;
        const line = typeof data === 'string' ? data : data && data.line;
        if (typeof line !== 'string' || !line) return;
        this.dispatch(line);
      };
      worker.onerror = (event) => {
        const error = new Error((event && event.message) || 'engine worker error');
        for (const waiter of this.waiters.splice(0)) waiter.reject(error);
      };
    }

    dispatch(line) {
      for (let i = 0; i < this.waiters.length; i++) {
        if (this.waiters[i].test(line)) {
          const waiter = this.waiters.splice(i, 1)[0];
          clearTimeout(waiter.timer);
          waiter.resolve(line);
          return;
        }
      }
      if (this.listener) this.listener(line);
      else this.queue.push(line);
    }

    send(command) {
      this.worker.postMessage(command);
    }

    setListener(fn) {
      this.listener = fn;
      const queued = this.queue.splice(0);
      for (const line of queued) fn(line);
    }

    waitFor(test, timeoutMs) {
      for (let i = 0; i < this.queue.length; i++) {
        if (test(this.queue[i])) return Promise.resolve(this.queue.splice(i, 1)[0]);
      }
      return new Promise((resolve, reject) => {
        const waiter = { test, resolve, reject, timer: null };
        if (timeoutMs) {
          waiter.timer = setTimeout(() => {
            const index = this.waiters.indexOf(waiter);
            if (index >= 0) this.waiters.splice(index, 1);
            reject(new Error('engine timeout'));
          }, timeoutMs);
        }
        this.waiters.push(waiter);
      });
    }

    destroy() {
      try {
        this.send('quit');
      } catch (error) {
        /* already gone */
      }
      setTimeout(() => {
        try {
          this.worker.terminate();
        } catch (error) {
          /* already gone */
        }
      }, 300);
    }

    /* Runs a search and resolves with the best move plus eval scores.
       options: { fen?, moves?, depth?, movetime?, multipv? }
       Result: { best, score: {type, value, move}|null, second: {...}|null }
       Scores are from the side-to-move's perspective (UCI convention).
       Used both for computer moves (multipv 1) and game review (multipv 2). */
    async analyse(options) {
      const multipv = Math.max(1, options.multipv || 1);
      if (multipv !== this.multipv) {
        this.send('setoption name MultiPV value ' + multipv);
        this.multipv = multipv;
      }

      const position = options.fen
        ? 'position fen ' + options.fen
        : 'position startpos' +
          (options.moves && options.moves.length ? ' moves ' + options.moves.join(' ') : '');

      let go = 'go';
      if (options.depth) go += ' depth ' + options.depth;
      if (options.movetime) go += ' movetime ' + options.movetime;

      const found = { 1: null, 2: null };
      this.setListener((line) => {
        if (!line.startsWith('info') || line.indexOf(' pv ') < 0) return;
        const mMulti = line.match(/\bmultipv (\d+)/);
        const mp = mMulti ? Math.min(multipv, Number(mMulti[1])) : 1;
        const mScore = line.match(/\bscore (cp|mate) (-?\d+)/);
        if (!mScore) return;
        const mPv = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbnQRBN]?)/);
        if (!mPv) return;
        found[mp] = { type: mScore[1], value: Number(mScore[2]), move: mPv[1].toLowerCase() };
      });

      this.send(position);
      this.send(go);
      let line;
      try {
        line = await this.waitFor(
          (l) => l.startsWith('bestmove'),
          (options.movetime || 0) + 45000
        );
      } finally {
        this.setListener(() => {});
      }
      const token = line.split(/\s+/)[1];
      return {
        best: token && token !== '(none)' ? token.toLowerCase() : null,
        score: found[1],
        second: found[2] || null
      };
    }
  }

  async function handshake(engine) {
    engine.setListener((line) => {
      if (line.startsWith('id name ')) {
        const raw = line.slice(8).trim();
        engine.name = /^Stockfish(\.js)?\s*10/.test(raw) ? 'Stockfish 10' : raw;
      }
    });
    engine.send('uci');
    await engine.waitFor((line) => line.startsWith('uciok'), 30000);
    engine.send('setoption name Hash value 64');
    engine.send('isready');
    await engine.waitFor((line) => line === 'readyok', 30000);
    engine.setListener(() => {});
    return engine;
  }

  function spawnWorker(url) {
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(url);
      } catch (error) {
        reject(error);
        return;
      }
      resolve(worker);
    });
  }

  function createInlineWorker() {
    const inline = window.STOCKFISH_INLINE;
    /* A data URI (not a blob URL) is required: the Emscripten loader skips
       locateFile() resolution for data URIs, while blob URLs would be
       re-resolved against the page URL and fail. */
    const source =
      'self.__SF_B64__=' + JSON.stringify(inline.wasmB64) + ';\n' +
      'self.__SF_WASM_URL__="data:application/octet-stream;base64," + self.__SF_B64__; self.__SF_B64__=null;\n' +
      inline.loader;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    return new Worker(url);
  }

  async function loadSfWasm() {
    const worker = window.STOCKFISH_INLINE ? createInlineWorker() : await spawnWorker(SF_WASM_WORKER);
    const engine = new UciEngine(worker, 'Stockfish');
    try {
      await handshake(engine);
      return engine;
    } catch (error) {
      engine.destroy();
      throw error;
    }
  }

  async function loadSfAsm() {
    const worker = await spawnWorker(SF_ASM_WORKER);
    const engine = new UciEngine(worker, 'Stockfish (asm.js)');
    try {
      await handshake(engine);
      return engine;
    } catch (error) {
      engine.destroy();
      throw error;
    }
  }

  async function createEngine() {
    const prefer = window.__ENGINE_PREFER__ || 'auto';
    if (prefer !== 'js') {
      if (prefer === 'auto' || prefer === 'sf10' || prefer === 'wasm') {
        try {
          return await loadSfWasm();
        } catch (error) {
          console.warn('Stockfish WASM unavailable, falling back:', error);
        }
      }
      if (prefer === 'auto' || prefer === 'asm') {
        try {
          return await loadSfAsm();
        } catch (error) {
          console.warn('Stockfish asm.js unavailable, falling back:', error);
        }
      }
    }
    return null;
  }

  window.ChessEngineLoader = { createEngine };
})();
