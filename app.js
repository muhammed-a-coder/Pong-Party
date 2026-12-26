/* ============================================================
   Pong Party — party, roles, and the two device kinds
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var ROLES = [
    { id: 'p1s', player: 1, job: 'screen', label: 'Player 1', jobLabel: 'Table' },
    { id: 'p1p', player: 1, job: 'paddle', label: 'Player 1', jobLabel: 'Paddle' },
    { id: 'p2s', player: 2, job: 'screen', label: 'Player 2', jobLabel: 'Table' },
    { id: 'p2p', player: 2, job: 'paddle', label: 'Player 2', jobLabel: 'Paddle' }
  ];
  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var BROKER = { host: '0.peerjs.com', port: 443, secure: true, path: '/' };
  var ICE = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:global.stun.twilio.com:3478' },
      {
        urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443'],
        username: 'openrelayproject',
        credential: 'openrelayproject'
      }
    ]
  };

  var state = {
    code: '',
    isHost: false,
    peer: null,
    conns: [],          // host: [{conn, role}]
    myRole: null,
    myConn: null,       // client: connection to host
    slots: {},          // roleId -> 'host' | connId
    orients: { p1: null, p2: null },
    phase: 'home',
    game: null,
    renderer: null,
    target: null,
    loop: null,
    hostAcc: 0,
    lastSync: 0
  };

  /* ---------------- small helpers ---------------- */

  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.hidden = true; }, 240);
    }, 2400);
  }

  function show(id) {
    ['#home', '#lobby', '#table', '#pad'].forEach(function (sel) {
      $(sel).classList.toggle('is-on', sel === id);
    });
    document.body.dataset.view = id.slice(1);
  }

  function newCode() {
    var c = '';
    for (var i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return c;
  }

  function roleById(id) {
    for (var i = 0; i < ROLES.length; i++) if (ROLES[i].id === id) return ROLES[i];
    return null;
  }

  function sideOf(id) { return id && id.charAt(1) === '2' ? 2 : 1; }
  function jobOf(id) { return id && id.charAt(2) === 's' ? 'screen' : 'paddle'; }

  /* ---------------- networking ---------------- */

  function peerOptions() {
    return { debug: 1, config: ICE, host: BROKER.host, port: BROKER.port, secure: BROKER.secure, path: BROKER.path };
  }

  function createParty(attempt) {
    attempt = attempt || 0;
    var code = newCode();
    var peer = new Peer('pparty-' + code, peerOptions());

    peer.on('open', function () {
      state.peer = peer;
      state.isHost = true;
      state.code = code;
      state.slots = {};
      state.conns = [];
      $('#codeOut').textContent = code;
      setNet('on', 'party open');
      show('#lobby');
      renderRoles();
      peer.on('connection', onIncoming);
    });

    peer.on('error', function (err) {
      if (err && err.type === 'unavailable-id' && attempt < 4) {
        try { peer.destroy(); } catch (e) {}
        createParty(attempt + 1);
        return;
      }
      setNet('off', 'party failed');
      toast('Could not open a party. Check the connection and try again.');
      show('#home');
    });
  }

  function onIncoming(conn) {
    conn.on('open', function () {
      state.conns.push({ conn: conn, role: null, id: conn.peer });
      setNet('on', state.conns.length + 1 + ' device' + (state.conns.length ? 's' : '') + ' in');
      broadcastLobby();
    });
    conn.on('data', function (msg) { onMessage(msg, conn); });
    conn.on('close', function () {
      var i = state.conns.findIndex(function (c) { return c.conn === conn; });
      if (i > -1) {
        var r = state.conns[i].role;
        if (r) delete state.slots[r];
        state.conns.splice(i, 1);
      }
      setNet(state.conns.length ? 'on' : 'warn', state.conns.length ? state.conns.length + 1 + ' devices in' : 'waiting for devices');
      broadcastLobby();
      if (state.phase === 'play') toast('A device dropped out');
    });
    conn.on('error', function () {});
  }

  function joinParty(code) {
    var peer = new Peer(peerOptions());
    state.isHost = false;
    state.code = code;
    $('#codeOut').textContent = code;
    setNet('warn', 'connecting');

    peer.on('open', function () {
      state.peer = peer;
      var conn = peer.connect('pparty-' + code, { reliable: true });
      state.myConn = conn;

      var failTimer = setTimeout(function () {
        if (!conn.open) {
          setNet('off', 'no party');
          toast('No party answers to that code.');
          show('#home');
        }
      }, 12000);

      conn.on('open', function () {
        clearTimeout(failTimer);
        setNet('on', 'connected');
        show('#lobby');
        renderRoles();
        send({ t: 'hello' });
      });
      conn.on('data', onMessage);
      conn.on('close', function () {
        setNet('off', 'disconnected');
        toast('The party closed.');
        setTimeout(function () { location.reload(); }, 1200);
      });
      conn.on('error', function () {
        clearTimeout(failTimer);
        setNet('off', 'connection failed');
        toast('Could not reach that party.');
      });
    });

    peer.on('error', function (err) {
      setNet('off', 'connection failed');
      if (err && err.type === 'peer-unavailable') toast('No party answers to that code.');
      else toast('Could not connect. Try again.');
      show('#home');
    });
  }

  function send(msg) {
    if (state.isHost) return;
    if (state.myConn && state.myConn.open) {
      try { state.myConn.send(msg); } catch (e) {}
    }
  }

  function toClients(msg, except) {
    state.conns.forEach(function (c) {
      if (c.conn === except) return;
      if (c.conn.open) { try { c.conn.send(msg); } catch (e) {} }
    });
  }

  function setNet(kind, text) {
    var d = $('#netDot');
    d.className = 'dot ' + kind;
    $('#netText').textContent = text;
  }

  /* ---------------- protocol ---------------- */

  function onMessage(msg, conn) {
    if (!msg || !msg.t) return;

    if (state.isHost) {
      if (msg.t === 'hello') {
        broadcastLobby();
      } else if (msg.t === 'role') {
        var entry = state.conns.find(function (c) { return c.conn === conn; });
        if (!entry) return;
        if (entry.role) delete state.slots[entry.role];
        if (msg.role && !state.slots[msg.role]) {
          entry.role = msg.role;
          state.slots[msg.role] = conn.peer;
        }
        broadcastLobby();
      } else if (msg.t === 'paddle') {
        var e2 = state.conns.find(function (c) { return c.conn === conn; });
        if (!e2 || !e2.role || jobOf(e2.role) !== 'paddle') return;
        if (state.game) state.game.setTarget(sideOf(e2.role) === 2 ? 1 : 0, msg.y);
      } else if (msg.t === 'orient') {
        var e3 = state.conns.find(function (c) { return c.conn === conn; });
        if (e3 && e3.role && jobOf(e3.role) === 'screen') {
          state.orients['p' + sideOf(e3.role)] = msg.o;
          broadcastSync(true);
        }
      } else if (msg.t === 'rematch') {
        startMatch();
      }
      return;
    }

    // client side
    if (msg.t === 'lobby') {
      state.slots = msg.slots || {};
      state.orients = msg.orients || state.orients;
      renderRoles();
      updatePlayButton();
      if (msg.phase === 'play' && state.phase !== 'play') enterPlay();
      if (msg.phase === 'over' && state.phase !== 'over') { state.phase = 'over'; }
    } else if (msg.t === 'sync') {
      onSync(msg);
    } else if (msg.t === 'closed') {
      toast('The party closed.');
    }
  }

  function broadcastLobby() {
    if (!state.isHost) return;
    var payload = {
      t: 'lobby',
      slots: state.slots,
      orients: state.orients,
      phase: state.phase === 'play' || state.phase === 'over' ? state.phase : 'lobby'
    };
    toClients(payload);
    renderRoles();
    updatePlayButton();
  }

  function broadcastSync(force) {
    if (!state.isHost || !state.game) return;
    var now = performance.now();
    if (!force && now - state.lastSync < 33) return;
    state.lastSync = now;
    var snap = state.game.snapshot();
    toClients({ t: 'sync', snap: snap, orients: state.orients, phase: state.game.phase });
    paintHud(snap);
  }

  function onSync(msg) {
    state.orients = msg.orients || state.orients;
    state.target = msg.snap;
    if (msg.phase === 'over' && state.phase !== 'over') {
      state.phase = 'over';
      showOver(msg.snap.w);
    }
    if (msg.phase === 'play' && state.phase !== 'play' && state.phase !== 'over') enterPlay();
  }

  /* ---------------- lobby ---------------- */

  function renderRoles() {
    var box = $('#roles');
    if (!box) return;
    box.innerHTML = '';
    ROLES.forEach(function (r) {
      var mine = state.myRole === r.id;
      var occupied = !!state.slots[r.id] && !mine;
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'role' + (mine ? ' mine' : '') + (occupied ? ' taken' : '');
      el.dataset.player = String(r.player);
      el.dataset.job = r.job;
      el.innerHTML =
        '<span class="role-icon" aria-hidden="true"></span>' +
        '<span class="role-who">' + r.label + '</span>' +
        '<span class="role-job">' + r.jobLabel + '</span>' +
        '<span class="role-state">' + (mine ? 'this device' : occupied ? 'taken' : 'free') + '</span>';
      if (!occupied) {
        el.addEventListener('click', function () { pickRole(r.id); });
      }
      box.appendChild(el);
    });
  }

  function pickRole(id) {
    var previous = state.myRole;
    if (previous === id) return;
    if (state.slots[id] && state.slots[id] !== (state.isHost ? 'host' : state.peer.id)) {
      toast('Another device has that slot');
      return;
    }
    state.myRole = id;
    if (state.isHost) {
      if (previous) delete state.slots[previous];
      state.slots[id] = 'host';
      broadcastLobby();
    } else {
      send({ t: 'role', role: id });
    }
    renderRoles();
    updatePlayButton();
  }

  function filledCount() {
    var n = 0;
    ROLES.forEach(function (r) { if (state.slots[r.id]) n++; });
    return n;
  }

  function updatePlayButton() {
    var btn = $('#playBtn');
    if (!btn) return;
    if (state.isHost) {
      btn.hidden = false;
      var n = filledCount();
      btn.disabled = n < 4;
      $('#lobbyHint').textContent = n < 4
        ? (4 - n) + ' slot' + (4 - n === 1 ? '' : 's') + ' still empty. Every device picks a job.'
        : 'All four slots filled. Start the match when everyone is holding their phone.';
    } else {
      btn.hidden = true;
      $('#lobbyHint').textContent = state.myRole
        ? 'Waiting for the party manager to start.'
        : 'Pick a job for this device.';
    }
  }

  /* ---------------- match ---------------- */

  function startMatch() {
    if (!state.isHost || filledCount() < 4) return;
    state.game.reset();
    state.phase = 'play';
    broadcastLobby();
    var snap = state.game.snapshot();
    toClients({ t: 'sync', snap: snap, orients: state.orients, phase: 'play' });
    enterPlay();
  }

  function enterPlay() {
    state.phase = 'play';
    $('#over').hidden = true;
    var job = jobOf(state.myRole);
    var side = sideOf(state.myRole);
    if (job === 'screen') {
      show('#table');
      startTable(side);
      send({ t: 'orient', o: window.innerHeight > window.innerWidth ? 'portrait' : 'landscape' });
    } else {
      show('#pad');
      startPad(side);
    }
  }

  function startTable(side) {
    var canvas = $('#court');
    state.game = state.game || Pong.createGame();
    state.renderer = Pong.makeRenderer(canvas);
    state.renderer.resize();
    state.mySide = side;
    $('#n1').textContent = 'P1';
    $('#n2').textContent = 'P2';
    document.body.dataset.table = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';

    window.addEventListener('resize', onResize);
  }

  function onResize() {
    if (state.renderer) state.renderer.resize();
    var o = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
    document.body.dataset.table = o;
    if (state.isHost) { state.orients['p' + state.mySide] = o; broadcastSync(true); }
    else if (jobOf(state.myRole) === 'screen') send({ t: 'orient', o: o });
  }

  function paintHud(snap) {
    if (!snap || !snap.s) return;
    var a = $('#s1'), b = $('#s2'), c = $('#ps1'), d = $('#ps2');
    if (a) a.textContent = snap.s[0];
    if (b) b.textContent = snap.s[1];
    if (c) c.textContent = snap.s[0];
    if (d) d.textContent = snap.s[1];
    var note = $('#hudNote');
    if (note) note.textContent = snap.ph === 'serve' ? 'serve' : snap.ph === 'over' ? 'match over' : '';
  }

  function showOver(winner) {
    var side = winner === 0 ? 1 : 2;
    var box = $('#over');
    $('#overWho').textContent = 'Player ' + side + ' wins';
    $('#overWho').className = side === 2 ? 'p2' : '';
    $('#overScore').textContent = state.game.scores[0] + ' : ' + state.game.scores[1];
    box.hidden = false;
    Pong.audio.win();
  }

  /* ---------------- the paddle device ---------------- */

  var pad = { pos: 0.5, target: 0.5, zero: null, axis: 'gamma', range: 30, flip: 1, lastSent: 0, listening: false, hasData: false };

  function tableOrientFor(side) {
    var o = state.orients['p' + side];
    if (o === 'portrait' || o === 'landscape') return o;
    return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
  }

  function updatePadTable() {
    var o = tableOrientFor(state.mySide);
    document.body.dataset.table = o;
    // portrait table: the paddle slides left and right, so the wrist roll (gamma) drives it
    // landscape table: the paddle slides up and down, so the pitch (beta) drives it
    pad.axis = o === 'portrait' ? 'gamma' : 'beta';
    var ax = $('#axisOut');
    if (ax) ax.textContent = o === 'portrait' ? 'roll' : 'pitch';
  }

  function startPad(side) {
    state.mySide = side;
    document.body.dataset.side = String(side);
    $('#padRole').textContent = 'Player ' + side;
    $('#padRole').className = 'pad-role' + (side === 2 ? ' p2' : '');
    pad.pos = pad.target = 0.5;
    pad.zero = null;
    updatePadTable();
    bindTrack();
    enableMotion();
    renderPad();
  }

  function renderPad() {
    var track = $('#padTrack'), blade = $('#padBlade');
    if (!track || !blade) return;
    var r = track.getBoundingClientRect();
    if (!r.width) return;
    var horizontal = document.body.dataset.table !== 'landscape';
    if (horizontal) {
      var len = Math.max(1, r.width - blade.offsetWidth);
      var off = (pad.pos - 0.5) * len;
      blade.style.transform = 'translate(calc(-50% + ' + off.toFixed(1) + 'px), -50%)';
    } else {
      var len2 = Math.max(1, r.height - blade.offsetHeight);
      var off2 = (pad.pos - 0.5) * len2;
      blade.style.transform = 'translate(-50%, calc(-50% + ' + off2.toFixed(1) + 'px))';
    }
  }

  function padTick(ts) {
    pad.pos += (pad.target - pad.pos) * 0.3;
    renderPad();
    if (ts - pad.lastSent > 33) {
      pad.lastSent = ts;
      var y = pad.pos;
      if (state.isHost) {
        if (state.game) state.game.setTarget(state.mySide === 2 ? 1 : 0, y);
      } else {
        send({ t: 'paddle', y: y });
      }
    }
  }

  function bindTrack() {
    var track = $('#padTrack');
    if (!track || track.dataset.bound) return;
    track.dataset.bound = '1';
    function setFromEvent(e) {
      var r = track.getBoundingClientRect();
      var horizontal = document.body.dataset.table !== 'landscape';
      var v = horizontal ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
      pad.target = Math.max(0, Math.min(1, v));
      pad.zero = null;   // dragging becomes the new centre for tilt
    }
    track.addEventListener('pointerdown', function (e) {
      track.setPointerCapture(e.pointerId);
      track.dataset.drag = '1';
      setFromEvent(e);
    });
    track.addEventListener('pointermove', function (e) {
      if (track.dataset.drag === '1') { e.preventDefault(); setFromEvent(e); }
    });
    track.addEventListener('pointerup', function () { track.dataset.drag = '0'; });
    track.addEventListener('pointercancel', function () { track.dataset.drag = '0'; });
  }

  function onOrient(e) {
    var v = pad.axis === 'gamma' ? e.gamma : e.beta;
    if (v === null || v === undefined || isNaN(v)) return;
    pad.hasData = true;
    if (pad.zero === null) pad.zero = v;
    var d = (v - pad.zero) * pad.flip;
    pad.target = Math.max(0, Math.min(1, 0.5 + d / pad.range));
    var out = $('#angleOut');
    if (out) out.textContent = Math.round(v) + '°';
    var hint = $('#padHint');
    if (hint && hint.dataset.tilt !== '1') {
      hint.dataset.tilt = '1';
      hint.textContent = 'Tilt the phone to swing. Centre it again whenever you change grip.';
    }
  }

  function enableMotion() {
    var hint = $('#padHint');
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      if (hint) hint.textContent = 'No motion sensor on this device. Drag the rail to swing.';
      return;
    }
    var perm = window.DeviceOrientationEvent.requestPermission;
    if (typeof perm === 'function') {
      var btn = $('#permBtn');
      btn.hidden = false;
      btn.onclick = function () {
        perm.call(window.DeviceOrientationEvent).then(function (res) {
          if (res === 'granted') { listen(); btn.hidden = true; }
          else toast('Motion access was denied. Drag the rail instead.');
        }).catch(function () { toast('Motion is not available here. Drag the rail.'); });
      };
    } else {
      listen();
    }
  }

  function listen() {
    if (pad.listening) return;
    window.addEventListener('deviceorientation', onOrient, true);
    pad.listening = true;
  }

  function centrePad() {
    pad.zero = null;
    pad.target = 0.5;
    pad.pos = 0.5;
    renderPad();
    toast('Paddle centred');
    Pong.audio.unlock();
  }

  /* ---------------- wiring ---------------- */

  function bind() {
    $('#createBtn').addEventListener('click', function () {
      Pong.audio.unlock();
      createParty(0);
    });

    $('#joinToggle').addEventListener('click', function () {
      var f = $('#joinForm');
      f.hidden = !f.hidden;
      if (!f.hidden) $('#codeInput').focus();
    });

    $('#joinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = ($('#codeInput').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 4) { toast('A party code is four characters'); return; }
      Pong.audio.unlock();
      joinParty(code);
    });

    $('#codeInput').addEventListener('input', function (e) {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });

    $('#playBtn').addEventListener('click', startMatch);
    $('#centreBtn').addEventListener('click', centrePad);

    var flip = document.createElement('button');
    flip.type = 'button';
    flip.className = 'big-btn small ghost';
    flip.textContent = 'Flip';
    flip.addEventListener('click', function () {
      pad.flip *= -1;
      toast('Tilt direction flipped');
    });
    $('.pad-actions').appendChild(flip);

    $('#rematchBtn').addEventListener('click', function () {
      if (state.isHost) startMatch();
      else send({ t: 'rematch' });
    });

    $('#leaveBtn').addEventListener('click', function () {
      if (state.peer) { try { state.peer.destroy(); } catch (e) {} }
      location.reload();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.isHost && state.game && state.phase === 'play') {
        state.game.phase = 'serve';
        state.game.timer = 1.2;
      }
    });

    window.addEventListener('beforeunload', function () {
      if (state.isHost) toClients({ t: 'closed' });
    });
  }

  /* ---------------- one loop for everything ---------------- */

  var lastT = 0;
  function tick(ts) {
    var dt = Math.min(0.05, (ts - lastT) / 1000 || 0.016);
    lastT = ts;

    if (state.phase === 'play' || state.phase === 'over') {
      if (state.isHost && state.game) {
        state.game.step(dt);
        broadcastSync();
      } else if (state.target && state.game) {
        var g = state.game, t = state.target;
        g.ball.x += (t.b[0] - g.ball.x) * 0.42;
        g.ball.y += (t.b[1] - g.ball.y) * 0.42;
        g.paddles[0].y += (t.p[0] - g.paddles[0].y) * 0.5;
        g.paddles[1].y += (t.p[1] - g.paddles[1].y) * 0.5;
        g.scores[0] = t.s[0]; g.scores[1] = t.s[1];
        g.phase = t.ph;
        if (g.phase === 'play') {
          g.trail.push({ x: g.ball.x, y: g.ball.y });
          if (g.trail.length > 16) g.trail.shift();
        }
        paintHud({ s: g.scores, ph: g.phase });
      }

      if (document.body.dataset.view === 'table' && state.renderer) {
        state.renderer.draw(state.game, state.mySide, ts);
      }
      if (document.body.dataset.view === 'pad') padTick(ts);
    }

    requestAnimationFrame(tick);
  }

  /* ---------------- boot ---------------- */

  function init() {
    // a small window onto the running match, handy when a party misbehaves
    window.PongParty = {
      state: state,
      pad: pad,
      snapshot: function () { return state.game ? state.game.snapshot() : null; }
    };

    bind();
    state.game = Pong.createGame();
    state.game.onHit = function (side, offset) { Pong.audio.hit(side, offset); };
    state.game.onPoint = function () { Pong.audio.point(); };
    state.game.onOver = function (winner) { state.phase = 'over'; showOver(winner); };
    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
