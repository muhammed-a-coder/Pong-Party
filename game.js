/* ============================================================
   Pong Party — the table
   Court space is 1 x 1: x runs from player 1 (0) to player 2 (1),
   y runs across the table. Everything else is presentation.
   ============================================================ */
(function (global) {
  'use strict';

  var CFG = {
    paddleHalf: 0.058,     // half height of a paddle, in court units
    paddleInset: 0.035,    // distance of the paddle face from the wall
    ballR: 0.0135,
    serveSpeed: 0.62,
    maxSpeed: 1.75,
    speedUp: 1.035,
    winScore: 7,
    serveDelay: 1.15
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rand(a, b) { return a + Math.random() * (b - a); }

  function createGame() {
    var g = {
      ball: { x: 0.5, y: 0.5, vx: 0, vy: 0, speed: CFG.serveSpeed },
      paddles: [
        { y: 0.5, v: 0, target: 0.5 },   // player 1
        { y: 0.5, v: 0, target: 0.5 }    // player 2
      ],
      scores: [0, 0],
      phase: 'serve',                    // serve | play | over
      timer: CFG.serveDelay,
      serveDir: 1,
      winner: null,
      lastHit: 0,
      trail: [],
      sparks: [],
      shake: 0
    };

    g.reset = function () {
      g.ball.x = 0.5; g.ball.y = 0.5;
      g.ball.vx = 0; g.ball.vy = 0;
      g.ball.speed = CFG.serveSpeed;
      g.paddles[0].y = g.paddles[1].y = 0.5;
      g.paddles[0].target = g.paddles[1].target = 0.5;
      g.scores = [0, 0];
      g.phase = 'serve';
      g.timer = CFG.serveDelay;
      g.serveDir = Math.random() < 0.5 ? 1 : -1;
      g.winner = null;
      g.trail.length = 0;
      g.sparks.length = 0;
      g.shake = 0;
    };

    g.setTarget = function (side, y) {
      g.paddles[side].target = clamp(y, 0, 1);
    };

    g.serve = function () {
      var angle = rand(-0.32, 0.32);
      g.ball.x = 0.5;
      g.ball.y = rand(0.32, 0.68);
      g.ball.speed = CFG.serveSpeed;
      g.ball.vx = Math.cos(angle) * g.ball.speed * g.serveDir;
      g.ball.vy = Math.sin(angle) * g.ball.speed;
      g.phase = 'play';
      g.trail.length = 0;
    };

    function spark(x, y, colour, n) {
      for (var i = 0; i < n; i++) {
        var a = rand(0, Math.PI * 2), s = rand(0.12, 0.55);
        g.sparks.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, colour: colour });
      }
    }

    g.step = function (dt) {
      // paddles chase their target with a spring, so motion feels physical
      for (var i = 0; i < 2; i++) {
        var p = g.paddles[i];
        var prev = p.y;
        p.y += (p.target - p.y) * Math.min(1, dt * 22);
        p.v = (p.y - prev) / Math.max(dt, 0.001);
      }

      g.shake = Math.max(0, g.shake - dt * 2.6);
      for (var s = g.sparks.length - 1; s >= 0; s--) {
        var sp = g.sparks[s];
        sp.x += sp.vx * dt; sp.y += sp.vy * dt;
        sp.vy += dt * 0.25;
        sp.life -= dt * 1.9;
        if (sp.life <= 0) g.sparks.splice(s, 1);
      }

      if (g.phase === 'serve') {
        g.timer -= dt;
        if (g.timer <= 0) g.serve();
        return;
      }
      if (g.phase === 'over') return;

      var b = g.ball;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      g.trail.push({ x: b.x, y: b.y });
      if (g.trail.length > 16) g.trail.shift();

      // walls
      if (b.y < CFG.ballR) { b.y = CFG.ballR; b.vy = Math.abs(b.vy); g.shake = Math.max(g.shake, 0.15); }
      if (b.y > 1 - CFG.ballR) { b.y = 1 - CFG.ballR; b.vy = -Math.abs(b.vy); g.shake = Math.max(g.shake, 0.15); }

      // paddles
      for (var k = 0; k < 2; k++) {
        var pad = g.paddles[k];
        var face = k === 0 ? CFG.paddleInset : 1 - CFG.paddleInset;
        var towards = k === 0 ? b.vx < 0 : b.vx > 0;
        var near = k === 0 ? b.x - CFG.ballR <= face : b.x + CFG.ballR >= face;
        if (towards && near && Math.abs(b.y - pad.y) <= CFG.paddleHalf + CFG.ballR) {
          var offset = clamp((b.y - pad.y) / CFG.paddleHalf, -1, 1);
          var angle = offset * 0.92;
          b.speed = Math.min(b.speed * CFG.speedUp, CFG.maxSpeed);
          var dir = k === 0 ? 1 : -1;
          b.vx = Math.cos(angle) * b.speed * dir;
          b.vy = Math.sin(angle) * b.speed + pad.v * 0.42;
          var mag = Math.hypot(b.vx, b.vy) || 1;
          b.vx = (b.vx / mag) * b.speed;
          b.vy = (b.vy / mag) * b.speed;
          b.x = face + (k === 0 ? CFG.ballR + 0.002 : -CFG.ballR - 0.002);
          g.shake = Math.max(g.shake, 0.32);
          spark(face, b.y, k === 0 ? '#38f2c8' : '#ff4fa3', 12);
          g.lastHit = k;
          if (g.onHit) g.onHit(k, offset);
        }
      }

      // points
      if (b.x < -0.06 || b.x > 1.06) {
        var scorer = b.x > 0.5 ? 0 : 1;
        g.scores[scorer] += 1;
        g.serveDir = scorer === 0 ? 1 : -1;
        g.phase = 'serve';
        g.timer = CFG.serveDelay;
        b.vx = b.vy = 0;
        g.shake = 0.5;
        spark(b.x > 0.5 ? 1 : 0, b.y, '#ffc857', 22);
        if (g.onPoint) g.onPoint(scorer);
        if (g.scores[scorer] >= CFG.winScore) {
          g.phase = 'over';
          g.winner = scorer;
          if (g.onOver) g.onOver(scorer);
        }
      }
    };

    g.snapshot = function () {
      return {
        b: [g.ball.x, g.ball.y],
        p: [g.paddles[0].y, g.paddles[1].y],
        s: g.scores.slice(),
        ph: g.phase,
        w: g.winner
      };
    };

    g.apply = function (snap) {
      if (!snap) return;
      g.ball.x = snap.b[0]; g.ball.y = snap.b[1];
      g.paddles[0].y = snap.p[0]; g.paddles[1].y = snap.p[1];
      g.scores[0] = snap.s[0]; g.scores[1] = snap.s[1];
      g.phase = snap.ph; g.winner = snap.w;
    };

    return g;
  }

  /* ---------------- drawing ---------------- */

  function makeRenderer(canvas) {
    var ctx = canvas.getContext('2d', { alpha: true });
    var W = 0, H = 0, dpr = 1;

    function resize() {
      dpr = Math.min(2, global.devicePixelRatio || 1);
      W = canvas.clientWidth || canvas.width;
      H = canvas.clientHeight || canvas.height;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    function draw(game, side, time) {
      var portrait = H > W;
      var padX = W * (portrait ? 0.055 : 0.045);
      var padY = H * (portrait ? 0.045 : 0.06);
      var spanX = W - padX * 2;
      var spanY = H - padY * 2;
      var short = portrait ? spanX : spanY;

      function map(cx, cy) {
        var x = side === 2 ? 1 - cx : cx;
        var y = side === 2 ? 1 - cy : cy;
        if (portrait) return { X: padX + y * spanX, Y: padY + (1 - x) * spanY };
        return { X: padX + x * spanX, Y: padY + y * spanY };
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      var sh = game.shake * 7;
      if (sh > 0.1) ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);

      // court bed
      var a = map(0, 0), b = map(1, 1);
      var left = Math.min(a.X, b.X), top = Math.min(a.Y, b.Y);
      var cw = Math.abs(b.X - a.X), ch = Math.abs(b.Y - a.Y);

      var bed = ctx.createLinearGradient(left, top, left + cw, top + ch);
      bed.addColorStop(0, 'rgba(12,26,32,.92)');
      bed.addColorStop(0.5, 'rgba(8,16,22,.96)');
      bed.addColorStop(1, 'rgba(14,22,30,.92)');
      ctx.fillStyle = bed;
      ctx.fillRect(left, top, cw, ch);

      // faint grid
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, cw, ch);
      ctx.clip();
      ctx.strokeStyle = 'rgba(56,242,200,.055)';
      ctx.lineWidth = 1;
      for (var i = 1; i < 12; i++) {
        var gx = left + (cw / 12) * i;
        var gy = top + (ch / 8) * i;
        ctx.beginPath(); ctx.moveTo(gx, top); ctx.lineTo(gx, top + ch); ctx.stroke();
        if (i < 8) { ctx.beginPath(); ctx.moveTo(left, gy); ctx.lineTo(left + cw, gy); ctx.stroke(); }
      }
      ctx.restore();

      // walls
      ctx.strokeStyle = 'rgba(120,240,220,.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(left, top, cw, ch);

      // net
      var n1 = map(0.5, 0), n2 = map(0.5, 1);
      ctx.save();
      ctx.setLineDash([7, 9]);
      ctx.lineDashOffset = -(time * 0.02) % 16;
      ctx.strokeStyle = 'rgba(233,246,244,.22)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(n1.X, n1.Y); ctx.lineTo(n2.X, n2.Y); ctx.stroke();
      ctx.restore();

      // paddles
      for (var k = 0; k < 2; k++) {
        var pad = game.paddles[k];
        var face = k === 0 ? CFG.paddleInset : 1 - CFG.paddleInset;
        var p1 = map(face, pad.y - CFG.paddleHalf);
        var p2 = map(face, pad.y + CFG.paddleHalf);
        var colour = k === 0 ? '#38f2c8' : '#ff4fa3';
        ctx.save();
        ctx.strokeStyle = colour;
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(7, short * 0.028);
        ctx.shadowColor = colour;
        ctx.shadowBlur = 22;
        ctx.beginPath(); ctx.moveTo(p1.X, p1.Y); ctx.lineTo(p2.X, p2.Y); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = Math.max(2, short * 0.008);
        ctx.beginPath(); ctx.moveTo(p1.X, p1.Y); ctx.lineTo(p2.X, p2.Y); ctx.stroke();
        ctx.restore();
      }

      // trail
      var r = Math.max(3, CFG.ballR * short);
      for (var t = 0; t < game.trail.length; t++) {
        var q = game.trail[t];
        var f = (t + 1) / game.trail.length;
        var pt = map(q.x, q.y);
        ctx.beginPath();
        ctx.fillStyle = 'rgba(190,255,245,' + (0.045 + f * 0.20).toFixed(3) + ')';
        ctx.arc(pt.X, pt.Y, r * (0.35 + f * 0.8), 0, Math.PI * 2);
        ctx.fill();
      }

      // sparks
      for (var s = 0; s < game.sparks.length; s++) {
        var sp = game.sparks[s];
        var spt = map(sp.x, sp.y);
        ctx.globalAlpha = Math.max(0, sp.life) * 0.9;
        ctx.fillStyle = sp.colour;
        ctx.beginPath();
        ctx.arc(spt.X, spt.Y, Math.max(1.5, r * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // ball
      if (game.phase !== 'serve' || game.timer < CFG.serveDelay - 0.25) {
        var bp = map(game.ball.x, game.ball.y);
        ctx.save();
        ctx.shadowColor = 'rgba(220,255,250,.95)';
        ctx.shadowBlur = 26;
        ctx.fillStyle = '#f2fffc';
        ctx.beginPath();
        ctx.arc(bp.X, bp.Y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // serve countdown ring
      if (game.phase === 'serve') {
        var cp = map(0.5, 0.5);
        var prog = 1 - Math.max(0, game.timer) / CFG.serveDelay;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,200,87,.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cp.X, cp.Y, r * 3.2, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    return { resize: resize, draw: draw, ctx: ctx, size: function () { return { W: W, H: H }; } };
  }

  /* ---------------- sound ---------------- */

  var audio = (function () {
    var ac = null;
    function ready() {
      if (ac) return ac;
      var Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return null;
      try { ac = new Ctx(); } catch (e) { return null; }
      return ac;
    }
    function blip(freq, dur, type, gain) {
      var a = ready();
      if (!a) return;
      if (a.state === 'suspended') a.resume();
      var o = a.createOscillator(), g = a.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      g.gain.value = 0;
      o.connect(g); g.connect(a.destination);
      var now = a.currentTime;
      g.gain.linearRampToValueAtTime(gain || 0.07, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.start(now);
      o.stop(now + dur + 0.02);
    }
    return {
      hit: function (side, offset) { blip(side === 0 ? 320 : 240, 0.07, 'square', 0.06 + Math.abs(offset) * 0.04); },
      wall: function () { blip(520, 0.04, 'triangle', 0.03); },
      point: function () { blip(150, 0.22, 'sawtooth', 0.06); },
      win: function () { blip(660, 0.18, 'square', 0.07); setTimeout(function () { blip(880, 0.3, 'square', 0.07); }, 160); },
      unlock: ready
    };
  })();

  global.Pong = {
    createGame: createGame,
    makeRenderer: makeRenderer,
    audio: audio,
    CFG: CFG
  };
})(window);
