/* ============================================================
   Pong Party — party, roles, and the two device kinds
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  /* two shapes of party: one shared table with a paddle each (the shape two
     people in one room actually have), or a table per player */
  var ROLE_SETS = {
    3: [
      { id: 'tab', player: 0, job: 'screen', label: 'Table', jobLabel: 'Shared screen' },
      { id: 'p1p', player: 1, job: 'paddle', label: 'Player 1', jobLabel: 'Paddle' },
      { id: 'p2p', player: 2, job: 'paddle', label: 'Player 2', jobLabel: 'Paddle' }
    ],
    4: [
      { id: 'p1s', player: 1, job: 'screen', label: 'Player 1', jobLabel: 'Table' },
      { id: 'p1p', player: 1, job: 'paddle', label: 'Player 1', jobLabel: 'Paddle' },
      { id: 'p2s', player: 2, job: 'screen', label: 'Player 2', jobLabel: 'Table' },
      { id: 'p2p', player: 2, job: 'paddle', label: 'Player 2', jobLabel: 'Paddle' }
    ]
  };
  function rolesFor(mode) { return ROLE_SETS[mode === 4 ? 4 : 3]; }
  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var state = {
    code: '',
    mode: 3,            // 3 = one shared table + two paddles, 4 = a table each
    isHost: false,
    peer: null,
    myRole: null,
    born: 0,            // when this party was created, so a stale lobby is recognisable
    hostId: '',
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
    var set = rolesFor(state.mode);
    for (var i = 0; i < set.length; i++) if (set[i].id === id) return set[i];
    return null;
  }

  // the shared table has no side: one screen serves both players and the court never flips
  function sideOf(id) { return !id || id === 'tab' ? 0 : (id.charAt(1) === '2' ? 2 : 1); }
  function jobOf(id) { return id === 'tab' ? 'screen' : (id && id.charAt(2) === 's' ? 'screen' : 'paddle'); }

  /* ---------------- transport ----------------
     A public MQTT broker over WebSocket is the relay: two topics per
     party, devices publish to /to, the host broadcasts on /from.

     The sockets open while the page is loading, long before anyone taps
     Create, and stay open for the whole session. A party is therefore
     online within one round trip of its code existing, and the library
     that runs the socket is fetched after the first paint so a slow CDN
     can never hold up the buttons.
     ------------------------------------------------- */

  var RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  var MQTT_CDNS = [
    'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js',
    'https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js'
  ];

  var NET = {
    myId: Math.random().toString(36).slice(2, 8),
    devices: {},
    beat: null,
    clients: [],
    opened: {},
    seen: {},
    lib: null,
    ready: false,       // subscribed to this party's topic
    armed: false,       // a party code exists and wants that subscription
    helloSent: false,
    openMs: {},
    joinedAt: 0,
    sawLobby: false
  };

  /* real numbers for the report: every mark is ms since navigation start */
  var M = {
    relayOpenMs: null,
    libLoadedMs: null,
    createTapMs: null,
    codeOnScreenMs: null,
    joinTapMs: null,
    joinToHostMs: null,
    partyOnlineMs: null,
    playTapMs: null,
    playToFrameMs: null,
    playToFrameClientMs: null,
    frameMark: null
  };

  function nowMs() { return Math.round(performance.now()); }

  function topic(suffix) { return 'pparty/' + state.code + '/' + suffix; }

  /* ---- the banner ---- */

  function relayState(kind, text, showRetry) {
    var bar = $('#relayBar');
    if (!bar) return;
    bar.hidden = false;
    bar.className = 'relay' + (kind === 'ok' ? ' ok' : kind === 'bad' ? ' bad' : '');
    $('#relayText').textContent = text;
    $('#relayRetry').hidden = !showRetry;
    var d = $('#netDot');
    if (d) d.className = 'dot ' + (kind === 'ok' ? 'on' : kind === 'bad' ? 'off' : 'warn');
    var t = $('#netText');
    if (t) t.textContent = kind === 'ok' ? (state.isHost ? 'party open' : 'connected') : kind === 'bad' ? 'offline' : 'connecting';
  }

  /* ---- load the mqtt client, with a second cdn as backup ---- */

  function ensureMqtt() {
    if (window.mqtt) return Promise.resolve(window.mqtt);
    return new Promise(function (resolve, reject) {
      var i = 0;
      function next() {
        if (i >= MQTT_CDNS.length) { reject(new Error('mqtt unavailable')); return; }
        var el = document.createElement('script');
        el.src = MQTT_CDNS[i++];
        el.onload = function () {
          if (M.libLoadedMs === null) M.libLoadedMs = nowMs();
          window.mqtt ? resolve(window.mqtt) : next();
        };
        el.onerror = next;
        document.head.appendChild(el);
      }
      next();
    });
  }

  /* ---- open every relay at page load and keep them open ---- */

  function bootRelay() {
    if (NET.lib) return;
    ensureMqtt().then(function (lib) {
      NET.lib = lib;
      if (M.libLoadedMs === null) M.libLoadedMs = nowMs();
      RELAYS.forEach(function (url) {
        if (NET.opened[url]) return;
        NET.opened[url] = true;
        openRelay(lib, url);
      });
      setTimeout(function () {
        if (!NET.clients.length && NET.armed) {
          relayState('bad', 'No relay answered. Retrying automatically…', true);
        }
      }, 9000);
    }).catch(function () {
      NET.lib = null;
      if (NET.armed) relayState('bad', 'The game library could not load. Retrying…', true);
      setTimeout(bootRelay, 5000);
    });
  }

  function openRelay(lib, url) {
    var client;
    try {
      client = lib.connect(url, {
        clientId: 'pp_' + NET.myId + '_' + Math.floor(Math.random() * 100000),
        clean: true,
        reconnectPeriod: 2500,
        connectTimeout: 5000,
        keepalive: 30
      });
    } catch (e) { return; }

    client._sub = null;

    client.on('connect', function () {
      if (NET.clients.indexOf(client) === -1) NET.clients.push(client);
      NET.openMs[url] = nowMs();
      if (M.relayOpenMs === null) M.relayOpenMs = nowMs();
      ensureSubscribed(client);
      updatePlayButton();
    });

    client.on('message', function (t, payload) {
      if (t !== client._sub) return;
      var msg = null;
      try { msg = JSON.parse(payload.toString()); } catch (e) { return; }
      // the same message arrives on both relays: take it once
      if (msg.mid) {
        if (NET.seen[msg.mid]) return;
        NET.seen[msg.mid] = Date.now();
      }
      if (state.isHost) onHostMessage(msg);
      else onClientMessage(msg);
    });

    client.on('close', function () {
      var i = NET.clients.indexOf(client);
      if (i > -1) NET.clients.splice(i, 1);
      client._sub = null;                 // reconnect resubscribes
      if (!NET.clients.length && NET.armed) {
        NET.ready = false;
        relayState('bad', 'Lost the relay. Reconnecting…', true);
        updatePlayButton();
      }
    });

    client.on('error', function () {});
  }

  /* subscribe a warm client to whichever topic this device needs */
  function ensureSubscribed(client) {
    if (!NET.armed || !state.code) return;
    var want = topic(state.isHost ? 'to' : 'from');
    if (client._sub === want) return;
    var prev = client._sub;
    client._sub = want;
    if (prev) { try { client.unsubscribe(prev); } catch (e) {} }
    client.subscribe(want, { qos: 0 }, function (err) {
      if (err) { client._sub = null; return; }
      if (!NET.ready) partyOnline();
    });
  }

  /* the party topic is live: start talking */
  function partyOnline() {
    if (NET.ready) return;
    NET.ready = true;
    if (M.createTapMs !== null && M.partyOnlineMs === null) M.partyOnlineMs = nowMs() - M.createTapMs;
    clearInterval(NET.beat);
    if (state.isHost) {
      relayState('ok', 'Party open. Waiting for devices.', false);
      broadcastLobby();
      NET.beat = setInterval(function () { if (state.phase !== 'play') broadcastLobby(); }, 3000);
    } else {
      relayState('ok', 'Connected. Waiting for the party…', false);
      publishHello();
      NET.beat = setInterval(publishHello, 3000);
      NET.joinedAt = Date.now();
      setTimeout(function () {
        if (!NET.sawLobby) relayState('bad', 'No party answers to that code. Check it and try again.', true);
      }, 8000);
    }
    updatePlayButton();
  }

  function publishHello() {
    if (state.isHost || !NET.armed) return;
    if (!NET.clients.length) return;
    NET.helloSent = true;
    publish({ t: 'hello', from: NET.myId, at: Date.now() }, 'to');
  }

  /* a party code now exists: subscribe on every warm socket, in parallel */
  function armParty() {
    NET.armed = true;
    NET.ready = false;
    NET.sawLobby = false;
    NET.helloSent = false;
    clearInterval(NET.beat);
    if (NET.clients.length) {
      relayState('warn', state.isHost ? 'Setting up the party…' : 'Joining the party…', false);
    } else {
      relayState('warn', 'Opening the relay…', true);
    }
    NET.clients.forEach(ensureSubscribed);
    if (!state.isHost) publishHello();   // no waiting for the subscribe to land
    updatePlayButton();
  }

  var seq = 0;
  function publish(msg, suffix, retain) {
    if (!NET.clients.length) return false;
    msg.mid = NET.myId + '-' + (++seq);
    var body = JSON.stringify(msg);
    NET.clients.forEach(function (c) {
      if (!c.connected) return;
      try { c.publish(topic(suffix || 'to'), body, { qos: 0, retain: !!retain }); } catch (e) {}
    });
    return true;
  }

  /* drop the retained lobby so a stale one cannot greet a future party */
  function clearRetained() {
    if (!state.code) return;
    NET.clients.forEach(function (c) {
      if (!c.connected) return;
      try { c.publish(topic('from'), '', { qos: 0, retain: true }); } catch (e) {}
    });
  }

  function send(msg) {
    if (state.isHost) return;
    msg.from = NET.myId;
    publish(msg, 'to');
  }

  function toClients(msg, retain) {
    if (!state.isHost) return;
    publish(msg, 'from', retain);
  }

  function setNet(kind, text) { relayState(kind, text, false); }

  /* ---------------- host ---------------- */

  function createParty() {
    var tap = performance.now();
    M.createTapMs = Math.round(tap);
    state.isHost = true;
    state.code = newCode();
    state.born = Date.now();
    state.hostId = NET.myId;
    state.slots = {};
    state.myRole = null;
    NET.devices = {};
    $('#codeOut').textContent = state.code;
    $('#joinForm').hidden = true;

    // the lobby is up before any network call
    show('#lobby');
    renderRoles();
    updatePlayButton();
    armParty();
    M.codeOnScreenMs = Math.round(performance.now() - tap);
  }

  function onHostMessage(msg) {
    if (!msg || !msg.from) return;
    var dev = NET.devices[msg.from];

    if (msg.t === 'hello') {
      if (!dev) NET.devices[msg.from] = { role: null, seen: Date.now() };
      else dev.seen = Date.now();
      if (msg.at) M.joinToHostMs = Date.now() - msg.at;
      broadcastLobby();
      return;
    }
    if (!dev) return;
    dev.seen = Date.now();

    if (msg.t === 'role') {
      if (dev.role) delete state.slots[dev.role];
      if (msg.role && !state.slots[msg.role]) {
        dev.role = msg.role;
        state.slots[msg.role] = msg.from;
      }
      broadcastLobby();
    } else if (msg.t === 'paddle') {
      if (!dev.role || jobOf(dev.role) !== 'paddle' || !state.game) return;
      state.game.setTarget(sideOf(dev.role) === 2 ? 1 : 0, msg.y);
    } else if (msg.t === 'orient') {
      if (dev.role && jobOf(dev.role) === 'screen') {
        state.orients['p' + sideOf(dev.role)] = msg.o;
        broadcastSync(true);
      }
    } else if (msg.t === 'rematch') {
      startMatch();
    }
  }

  function sweepDevices() {
    if (!state.isHost) return;
    var now = Date.now(), changed = false;
    Object.keys(NET.devices).forEach(function (id) {
      if (now - NET.devices[id].seen > 10000) {
        var r = NET.devices[id].role;
        if (r && state.slots[r] === id) delete state.slots[r];
        delete NET.devices[id];
        changed = true;
      }
    });
    if (changed) broadcastLobby();
  }

  function countLine() {
    var n = Object.keys(NET.devices).length + 1;
    return n + (n === 1 ? ' device' : ' devices') + ' in';
  }

  /* ---------------- client ---------------- */

  function joinParty(code) {
    M.joinTapMs = nowMs();
    state.isHost = false;
    state.code = code;
    state.hostId = null;
    $('#codeOut').textContent = code;
    $('#joinForm').hidden = true;

    show('#lobby');
    renderRoles();
    updatePlayButton();
    armParty();
  }

  function onClientMessage(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'lobby') {
      // a retained lobby can outlive its party: ignore an old one or another host's
      if (msg.born && Date.now() - msg.born > 300000) return;
      if (msg.host && state.hostId && msg.host !== state.hostId) return;
      if (msg.host) state.hostId = msg.host;
      if (msg.mode) state.mode = msg.mode === 4 ? 4 : 3;
      NET.sawLobby = true;
      state.slots = msg.slots || {};
      state.orients = msg.orients || state.orients;
      renderRoles();
      updatePlayButton();
      relayState('ok', 'Connected to the party.', false);
      if (msg.phase === 'play' && state.phase !== 'play') enterPlay();
      if (msg.phase === 'over' && state.phase !== 'over') state.phase = 'over';
    } else if (msg.t === 'sync') {
      onSync(msg);
    }
  }

  function broadcastLobby() {
    if (!state.isHost) return;
    toClients({
      t: 'lobby',
      slots: state.slots,
      orients: state.orients,
      mode: state.mode,
      host: NET.myId,
      born: state.born,
      phase: state.phase === 'play' || state.phase === 'over' ? state.phase : 'lobby'
    }, true);
    renderRoles();
    updatePlayButton();
    if (NET.clients.length) {
      relayState('ok', countLine() + (state.phase === 'play' ? '' : ' · waiting for the rest'), false);
    }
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
    if (msg.phase === 'play' && msg.at && M.playLandedAt === undefined) {
      M.playLandedAt = Date.now() - msg.at;
    }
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
    box.className = 'roles mode-' + (state.mode === 4 ? 4 : 3);
    var lead = $('#lobbyLead');
    if (lead) {
      lead.textContent = state.mode === 3
        ? 'One table for both players. Pick this device\'s job.'
        : 'A table each. Pick this device\'s job.';
    }
    rolesFor(state.mode).forEach(function (r) {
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
    var owner = state.isHost ? 'host' : NET.myId;
    if (state.slots[id] && state.slots[id] !== owner) {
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
    rolesFor(state.mode).forEach(function (r) { if (state.slots[r.id]) n++; });
    return n;
  }

  function updatePlayButton() {
    var btn = $('#playBtn');
    if (!btn) return;
    if (state.isHost) {
      btn.hidden = false;
      var n = filledCount();
      var need = rolesFor(state.mode).length;
      var online = NET.ready && NET.clients.length > 0;
      btn.disabled = n < need || !online;
      $('#lobbyHint').textContent = !online
        ? 'The party needs the relay before it can start.'
        : n < need
          ? (need - n) + ' slot' + (need - n === 1 ? '' : 's') + ' still empty. Every device picks a job.'
          : 'All ' + need + ' slots filled. Start the match when everyone is holding their phone.';
    } else {
      btn.hidden = true;
      $('#lobbyHint').textContent = state.myRole
        ? 'Waiting for the party manager to start.'
        : 'Pick a job for this device.';
    }
  }

  /* ---------------- match ---------------- */

  function startMatch() {
    if (!state.isHost || filledCount() < rolesFor(state.mode).length) return;
    if (!NET.clients.length) { toast('Still connecting to the relay'); return; }
    M.playTapMs = nowMs();
    M.frameMark = null;
    state.game.reset();
    state.phase = 'play';
    broadcastLobby();
    var snap = state.game.snapshot();
    // the table draws from this snapshot and interpolates from there;
    // it never waits for a second one before the first frame
    toClients({ t: 'sync', snap: snap, orients: state.orients, phase: 'play', at: Date.now() });
    enterPlay();
  }

  function enterPlay() {
    state.phase = 'play';
    $('#over').hidden = true;
    if (!state.myRole) {
      // the party manager took no slot: their device watches the match
      if (state.isHost) { show('#table'); startTable(0); }
      return;
    }
    var job = jobOf(state.myRole);
    var side = sideOf(state.myRole);
    if (job === 'screen') {
      show('#table');
      startTable(side);
      var orient = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
      if (state.isHost) state.orients['p' + side] = orient;
      else send({ t: 'orient', o: orient });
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
    document.body.dataset.shared = side === 0 ? '1' : '0';
    $('#n1').textContent = 'P1';
    $('#n2').textContent = 'P2';
    document.body.dataset.table = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';

    if (!state.resizeBound) {
      state.resizeBound = true;
      window.addEventListener('resize', onResize);
    }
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
    var o = state.orients.p0 || state.orients['p' + side];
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
    if (!state.myRole) return;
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
          if (res === 'granted') { btn.hidden = true; }
          else toast('Motion access was denied. Drag the rail instead.');
        }).catch(function () { toast('Motion is not available here. Drag the rail.'); });
      };
    }
    // listen anyway: on Android and desktop the events arrive without a prompt,
    // and on iOS nothing arrives until permission is granted
    listen();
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

  function guard(fn) {
    return function (e) {
      try { fn(e); }
      catch (err) {
        console.error(err);
        toast('Something broke: ' + (err && err.message ? err.message : 'unknown error'));
      }
    };
  }

  function bind() {
    document.querySelectorAll('.setup-opt').forEach(function (b) {
      b.addEventListener('click', guard(function () {
        state.mode = b.dataset.mode === '4' ? 4 : 3;
        document.querySelectorAll('.setup-opt').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('is-on', on);
          x.setAttribute('aria-checked', on ? 'true' : 'false');
        });
      }));
    });

    $('#createBtn').addEventListener('click', guard(function () {
      try { Pong.audio.unlock(); } catch (e) {}
      createParty();
    }));

    $('#relayRetry').addEventListener('click', guard(function () {
      NET.clients.forEach(function (c) { try { c.end(true); } catch (e) {} });
      NET.clients = [];
      NET.opened = {};
      NET.lib = null;
      NET.ready = false;
      relayState('warn', 'Retrying…', false);
      bootRelay();
    }));

    $('#joinToggle').addEventListener('click', guard(function () {
      var f = $('#joinForm');
      f.hidden = !f.hidden;
      if (!f.hidden) $('#codeInput').focus();
    }));

    $('#joinForm').addEventListener('submit', guard(function (e) {
      e.preventDefault();
      var code = ($('#codeInput').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 4) { toast('A party code is four characters'); return; }
      try { Pong.audio.unlock(); } catch (err) {}
      joinParty(code);
    }));

    $('#codeInput').addEventListener('input', function (e) {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });

    $('#playBtn').addEventListener('click', guard(startMatch));
    $('#centreBtn').addEventListener('click', guard(centrePad));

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
      if (state.isHost) clearRetained();
      NET.clients.forEach(function (c) { try { c.end(true); } catch (e) {} });
      location.reload();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.isHost && state.game && state.phase === 'play') {
        state.game.phase = 'serve';
        state.game.timer = 1.2;
      }
    });

    window.addEventListener('beforeunload', function () {
      if (!state.isHost) return;
      toClients({ t: 'closed' });
      clearRetained();
    });
  }

  /* first frame on screen after Play */
  function markFirstFrame() {
    if (M.frameMark !== null || state.phase !== 'play') return;
    M.frameMark = nowMs();
    if (state.isHost && M.playTapMs !== null) M.playToFrameMs = M.frameMark - M.playTapMs;
    else if (M.playLandedAt !== undefined) M.playToFrameClientMs = M.playLandedAt;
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
        markFirstFrame();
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
      net: NET,
      metrics: M,
      snapshot: function () { return state.game ? state.game.snapshot() : null; }
    };

    bind();
    // warm the relay now: by the time anyone taps Create the socket is up
    bootRelay();
    setInterval(function () {
      var t = Date.now();
      Object.keys(NET.seen).forEach(function (k) { if (t - NET.seen[k] > 5000) delete NET.seen[k]; });
    }, 5000);
    state.game = Pong.createGame();
    state.game.onHit = function (side, offset) { Pong.audio.hit(side, offset); };
    state.game.onPoint = function () { Pong.audio.point(); };
    state.game.onOver = function (winner) { state.phase = 'over'; showOver(winner); };
    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
