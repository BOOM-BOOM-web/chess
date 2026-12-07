/* Online multiplayer over WebRTC data channels via PeerJS.
   The PeerJS cloud server is used only for signalling (exchanging WebRTC
   offers); the actual game traffic flows directly between the two browsers.
   Depends on vendor/peerjs.min.js being loaded first. */
(function () {
  'use strict';

  const PREFIX = 'freechess-online-';
  const CODE_CHARS = 'acdefghjkmnpqrstuvwxyz23456789'; // no confusing look-alikes
  const CODE_LEN = 5;

  /* events: status, connected, disconnected, message, error */
  const listeners = {};
  const S = {
    peer: null,
    conn: null,
    isHost: false,
    code: '',
    state: 'idle' // idle | creating | waiting | joining | connected | closed | error
  };

  function emit(event, payload) {
    for (const fn of listeners[event] || []) {
      try {
        fn(payload);
      } catch (error) {
        console.error('net listener failed', error);
      }
    }
  }

  function on(event, fn) {
    (listeners[event] = listeners[event] || []).push(fn);
  }

  function setStatus(state, detail) {
    S.state = state;
    emit('status', { state, detail: detail || '' });
  }

  function randomCode() {
    let code = '';
    for (let i = 0; i < CODE_LEN; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return code;
  }

  function ensurePeerLib() {
    if (typeof window.Peer === 'undefined') {
      throw new Error('PeerJS failed to load — check your connection and reload.');
    }
  }

  function cleanup() {
    if (S.conn) {
      try {
        S.conn.close();
      } catch (error) {
        /* already closed */
      }
      S.conn = null;
    }
    if (S.peer) {
      try {
        S.peer.destroy();
      } catch (error) {
        /* already destroyed */
      }
      S.peer = null;
    }
  }

  function wireConn(conn) {
    conn.on('open', () => {
      S.conn = conn;
      setStatus('connected');
      emit('connected', { isHost: S.isHost, code: S.code });
    });
    conn.on('data', (data) => emit('message', data));
    conn.on('close', () => {
      S.conn = null;
      setStatus('closed');
      emit('disconnected', { intentional: false });
    });
    conn.on('error', (error) => {
      console.warn('connection error', error && error.type);
      setStatus('error', (error && error.type) || 'connection error');
      emit('error', { kind: 'connection', detail: error && error.type });
    });
  }

  /* Host a room. Resolves with the invite code once the signalling peer is
     ready; resolves a second time (connected event) when a guest joins. */
  function host(myCode) {
    ensurePeerLib();
    cleanup();
    S.isHost = true;
    S.code = myCode || randomCode();
    setStatus('creating');
    return new Promise((resolve, reject) => {
      let peer;
      try {
        peer = new window.Peer(PREFIX + S.code, { debug: 0 });
      } catch (error) {
        reject(error);
        return;
      }
      S.peer = peer;
      const failTimer = setTimeout(() => {
        reject(new Error('Could not reach the matchmaking service.'));
      }, 15000);

      peer.on('open', () => {
        clearTimeout(failTimer);
        setStatus('waiting');
        resolve(S.code);
      });
      peer.on('connection', (conn) => {
        /* Only accept the first guest; politely close later ones. */
        if (S.conn) {
          setTimeout(() => conn.close(), 50);
          return;
        }
        wireConn(conn);
      });
      peer.on('error', (error) => {
        clearTimeout(failTimer);
        const type = error && error.type;
        if (type === 'unavailable-id') {
          reject(new Error('That room code is taken — try creating again.'));
        } else if (type === 'network' || type === 'server-error' || type === 'socket-error') {
          reject(new Error('Could not reach the matchmaking service.'));
        } else {
          reject(new Error('Connection error: ' + (type || 'unknown')));
        }
        setStatus('error', type || 'error');
        emit('error', { kind: 'peer', detail: type });
      });
      peer.on('disconnected', () => {
        /* Try to re-register with the signalling server; data channels that
           are already established keep working regardless. */
        try {
          if (S.peer && !S.peer.destroyed && !S.peer.disconnected()) S.peer.reconnect();
        } catch (error) {
          /* ignore */
        }
      });
    });
  }

  /* Join a room by code. Resolves when the data channel is open. */
  function join(code) {
    ensurePeerLib();
    cleanup();
    S.isHost = false;
    S.code = String(code || '').trim().toLowerCase();
    if (!/^[a-z0-9]{4,12}$/.test(S.code)) {
      return Promise.reject(new Error('Enter the game code your friend shared.'));
    }
    setStatus('joining');
    return new Promise((resolve, reject) => {
      let peer;
      try {
        peer = new window.Peer({ debug: 0 });
      } catch (error) {
        reject(error);
        return;
      }
      S.peer = peer;
      const failTimer = setTimeout(() => {
        reject(new Error('Could not reach the matchmaking service.'));
      }, 15000);

      peer.on('open', () => {
        const conn = peer.connect(PREFIX + S.code, { reliable: true });
        const joinTimer = setTimeout(() => {
          if (!S.conn) {
            reject(new Error('No game found with that code. Double-check it.'));
            setStatus('error', 'no room');
          }
        }, 12000);
        conn.on('close', () => clearTimeout(joinTimer));
        /* wire first so its open handler (which sets S.conn) runs before ours */
        wireConn(conn);
        conn.on('open', () => {
          clearTimeout(joinTimer);
          clearTimeout(failTimer);
          resolve();
        });
      });
      peer.on('error', (error) => {
        clearTimeout(failTimer);
        const type = error && error.type;
        if (type === 'peer-unavailable') {
          reject(new Error('No game found with that code. Double-check it.'));
        } else if (type === 'network' || type === 'server-error' || type === 'socket-error') {
          reject(new Error('Could not reach the matchmaking service.'));
        } else {
          reject(new Error('Connection error: ' + (type || 'unknown')));
        }
        setStatus('error', type || 'error');
        emit('error', { kind: 'peer', detail: type });
      });
    });
  }

  function send(data) {
    if (!S.conn) return false;
    try {
      S.conn.send(data);
      return true;
    } catch (error) {
      console.warn('send failed', error);
      return false;
    }
  }

  function leave() {
    if (S.conn) emit('disconnected', { intentional: true });
    cleanup();
    S.code = '';
    S.isHost = false;
    setStatus('idle');
  }

  window.ChessNet = {
    on,
    host,
    join,
    send,
    leave,
    get isHost() {
      return S.isHost;
    },
    get code() {
      return S.code;
    },
    get state() {
      return S.state;
    },
    get connected() {
      return !!S.conn;
    }
  };
})();
