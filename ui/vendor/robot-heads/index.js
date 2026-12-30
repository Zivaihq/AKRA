import { jsx as xn } from "react/jsx-runtime";
import { forwardRef as vn, useRef as ot, useImperativeHandle as Cn, useId as Rn, useEffect as An } from "react";
const X = {
  /* radius of the rolled edge round the front and the back */
  bevel: 0.075,
  /* the shell's rim round the screen, then the rubber gasket */
  margin: 0.045,
  gasket: 0.022,
  /* how far the glass sits behind the face */
  recess: 0.03,
  earY: 0.03,
  /* the antenna: the stem's length and the ball's radius */
  stem: 0.2,
  ball: 0.052
}, B = {
  plate: X.bevel,
  hole: X.bevel + X.margin,
  glass: X.bevel + X.margin + X.gasket
};
function Wt(n, t, s) {
  const e = Math.cos(n), a = Math.sin(n), i = Math.cos(t), o = Math.sin(t), r = Math.cos(s), l = Math.sin(s), h = [e, a * o, a * i, 0, i, -o, -a, e * o, e * i];
  return [
    r * h[0] - l * h[3],
    r * h[1] - l * h[4],
    r * h[2] - l * h[5],
    l * h[0] + r * h[3],
    l * h[1] + r * h[4],
    l * h[2] + r * h[5],
    h[6],
    h[7],
    h[8]
  ];
}
function at(n, t, s, e) {
  return [n[0] * t + n[1] * s + n[2] * e, n[3] * t + n[4] * s + n[5] * e, n[6] * t + n[7] * s + n[8] * e];
}
const dn = (n, t, s) => {
  const e = Math.hypot(n, t, s) || 1;
  return [n / e, t / e, s / e];
}, yt = Math.PI * 2;
function kt(n, t, s, e, a, i) {
  const o = t.map(([p, k]) => ({ x: p, y: k, t: Math.atan2(k, p) })).sort((p, k) => p.t - k.t), r = o.length, l = [];
  for (let p = 0; p < r; p++) {
    const k = o[p], E = o[(p + 1) % r];
    l.push(Math.atan2(-(E.x - k.x), E.y - k.y));
  }
  const h = o.map((p, k) => {
    if (r === 1) return { x: p.x, y: p.y, a0: -Math.PI, a1: Math.PI };
    let E = l[(k - 1 + r) % r], H = l[k];
    for (; H < E; ) H += yt;
    return { x: p.x, y: p.y, a0: E, a1: H };
  }), c = (p, k) => {
    if (r === 1) return Math.hypot(p - o[0].x, k - o[0].y);
    let E = 1 / 0, H = !0;
    for (let P = 0; P < r; P++) {
      const I = o[P], A = o[(P + 1) % r], w = A.x - I.x, O = A.y - I.y, Q = p - I.x, F = k - I.y, K = Math.max(0, Math.min(1, (Q * w + F * O) / (w * w + O * O)));
      E = Math.min(E, Math.hypot(Q - w * K, F - O * K)), w * F - O * Q < 0 && (H = !1);
    }
    return H ? -E : E;
  }, g = (p, k, E) => c(p, k) - (s - E), f = (p, k) => {
    const E = Math.max(5e-4, s - k);
    h.forEach((H, P) => {
      P === 0 && p.moveTo(H.x + E * Math.cos(H.a0), H.y + E * Math.sin(H.a0)), p.arc(H.x, H.y, E, H.a0, H.a1);
    }), p.closePath();
  };
  let u = 0, M = 0;
  for (const p of o)
    u = Math.max(u, Math.abs(p.x) + s), M = Math.max(M, Math.abs(p.y) + s);
  let m = 0, b = u + 0.1;
  for (let p = 0; p < 40; p++) {
    const k = (m + b) / 2;
    g(k, X.earY, 0) < 0 ? m = k : b = k;
  }
  const y = (p, k) => p.map((E, H) => {
    const P = E * Math.PI / 180, I = h.find((A) => [P, P + yt, P - yt].some((w) => w >= A.a0 - 1e-6 && w <= A.a1 + 1e-6)) ?? h[0];
    return [I.x + Math.cos(P) * (s - k), I.y + Math.sin(P) * (s - k), 0.5 + H * 0.9];
  }), v = 2 * (u - B.glass), d = 2 * (M - B.glass), S = Math.min(Pn * v / 14, 0.65 * d / 10);
  return {
    name: n,
    r: s,
    depth: e,
    corners: h,
    hx: u,
    hy: M,
    pitch: S,
    earX: m - 8e-3,
    /* on the face: halfway between the lip round the hole and the rolled edge */
    screws: y(a, (B.hole - 0.018 + B.plate) / 2),
    /* on the back: inside the panel line */
    backScrews: y(i, B.plate + 0.07),
    sd: g,
    path: f
  };
}
const In = (n) => [0, 60, 120, 180, 240, 300].map((t) => [n * Math.cos(t * Math.PI / 180), n * Math.sin(t * Math.PI / 180)]), Pn = 0.6, $t = [45, 135], Ot = [-135, -45, 45, 135], Ut = {
  rectangle: () => kt("rectangle", [[-0.29, -0.17], [0.29, -0.17], [0.29, 0.17], [-0.29, 0.17]], 0.21, 0.6, $t, Ot),
  square: () => kt("square", [[-0.22, -0.22], [0.22, -0.22], [0.22, 0.22], [-0.22, 0.22]], 0.2, 0.6, $t, Ot),
  circle: () => kt("circle", [[0, 0]], 0.46, 0.56, $t, Ot),
  hexagon: () => kt("hexagon", In(0.35), 0.16, 0.58, [60, 120], [-120, -60, 60, 120])
}, Jt = /* @__PURE__ */ new Map();
function En(n) {
  let t = Jt.get(n);
  return t || (t = (Ut[n] ?? Ut.rectangle)(), Jt.set(n, t)), t;
}
function fn(n, t, s) {
  const e = new Float32Array(t.length / 4 * 3);
  for (let a = 0; a < t.length / 4; a++) {
    let i = 0, o = 0, r = 0;
    for (let l = 0; l < 4; l++) {
      const h = t[a * 4 + l] * 3;
      i += s[h], o += s[h + 1], r += s[h + 2];
    }
    e.set(dn(i, o, r), a * 3);
  }
  return { pos: new Float32Array(n), quads: new Uint16Array(t), normals: e };
}
function un(n, t, s = !0) {
  const e = [], a = s ? t : t - 1;
  for (let i = 0; i < n - 1; i++)
    for (let o = 0; o < a; o++) {
      const r = (o + 1) % t;
      e.push(i * t + o, i * t + r, (i + 1) * t + r, (i + 1) * t + o);
    }
  return e;
}
function Ln(n, t = 10) {
  const s = n.r, e = X.bevel, a = n.depth / 2, i = [];
  for (const h of n.corners) {
    const c = h.a1 - h.a0, g = Math.max(2, Math.ceil(c / (Math.PI / 2) * 14)), f = c >= yt - 1e-6 ? g - 1 : g;
    for (let u = 0; u <= f; u++) {
      const M = h.a0 + u / g * c;
      i.push([h.x, h.y, Math.cos(M), Math.sin(M)]);
    }
  }
  const o = [];
  for (let h = t; h >= 0; h--) {
    const c = h / t * (Math.PI / 2);
    o.push([-a + e - e * Math.sin(c), e * (1 - Math.cos(c)), -c]);
  }
  for (let h = 0; h <= t; h++) {
    const c = h / t * (Math.PI / 2);
    o.push([a - e + e * Math.sin(c), e * (1 - Math.cos(c)), c]);
  }
  const r = [], l = [];
  for (const [h, c, g] of o)
    for (const [f, u, M, m] of i)
      r.push(f + (s - c) * M, u + (s - c) * m, h), l.push(M * Math.cos(g), m * Math.cos(g), Math.sin(g));
  return fn(r, un(o.length, i.length), l);
}
function Tt(n, t, s, e = 36) {
  const a = Math.abs(s[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], i = dn(s[1] * a[2] - s[2] * a[1], s[2] * a[0] - s[0] * a[2], s[0] * a[1] - s[1] * a[0]), o = [], r = [];
  for (let l = 0; l < n.length; l++) {
    const [h, c] = n[l], g = n[Math.max(0, l - 1)], f = n[Math.min(n.length - 1, l + 1)], u = f[0] - g[0], M = f[1] - g[1], m = Math.hypot(u, M) || 1, b = M / m, y = -u / m;
    for (let v = 0; v < e; v++) {
      const d = v / e * yt, S = Math.cos(d) * a[0] + Math.sin(d) * i[0], p = Math.cos(d) * a[1] + Math.sin(d) * i[1], k = Math.cos(d) * a[2] + Math.sin(d) * i[2];
      o.push(t[0] + s[0] * c + h * S, t[1] + s[1] * c + h * p, t[2] + s[2] * c + h * k), r.push(S * b + s[0] * y, p * b + s[1] * y, k * b + s[2] * y);
    }
  }
  return fn(o, un(n.length, e), r);
}
const Qt = [
  [0.06, -0.012],
  [0.068, 0],
  [0.074, 6e-3],
  [0.08, 0.018],
  [0.084, 0.032],
  [0.084, 0.048],
  [0.079, 0.06],
  [0.068, 0.07],
  [0.052, 0.077],
  [0.032, 0.081],
  [0.014, 0.083],
  [0, 0.0835]
], Hn = [
  [0.05, -0.012],
  [0.052, 6e-3],
  [0.05, 0.016],
  [0.042, 0.024],
  [0.026, 0.029],
  [0.014, 0.031],
  [0, 0.032]
], zt = /* @__PURE__ */ new Map();
function $n(n) {
  let t = zt.get(n.name);
  return t || (t = {
    body: Ln(n),
    earL: Tt(Qt, [-n.earX, X.earY, 0], [-1, 0, 0]),
    earR: Tt(Qt, [n.earX, X.earY, 0], [1, 0, 0]),
    collar: Tt(Hn, [0, -n.hy, 0], [0, -1, 0], 16)
  }, zt.set(n.name, t)), t;
}
class it {
  constructor(t = 0) {
    this.x = 0, this.v = 0, this.x = t;
  }
  step(t, s, e, a) {
    const i = e * Math.PI * 2;
    this.v += (i * i * (t - this.x) - 2 * a * i * this.v) * s, this.x += this.v * s;
  }
}
function On(n) {
  let t = Math.floor(n * 4294967295) >>> 0 || 1;
  return () => {
    t = t + 1831565813 >>> 0;
    let s = t;
    return s = Math.imul(s ^ s >>> 15, s | 1), s ^= s + Math.imul(s ^ s >>> 7, s | 61), ((s ^ s >>> 14) >>> 0) / 4294967296;
  };
}
const W = (n, t, s) => Math.min(s, Math.max(t, n)), Tn = (n) => n < 0.5 ? 4 * n * n * n : 1 - Math.pow(-2 * n + 2, 3) / 2, Xt = 0.11;
class Xn {
  constructor(t, s) {
    this.switched = 10, this.age = 0, this.time = 0, this.since = 0, this.pose = { yaw: 0, pitch: 0, roll: 0, x: 0, lift: 0, sx: 1, sy: 1, antennaX: 0, antennaZ: 0 }, this.pointer = null, this.yaw = new it(), this.pitch = new it(), this.roll = new it(), this.sway = new it(), this.squash = new it(), this.antX = new it(), this.antZ = new it(), this.lastV = { roll: 0, pitch: 0, sway: 0 }, this.jump = null, this.lookAt = { yaw: 0, pitch: 0, x: 0, y: 0 }, this.nextLook = 0.6, this.nextBlink = 1.5, this.blinkAge = -1, this.nextHop = 8, this.nextSide = 4, this.reactUntil = -1, this.nextNod = 2.5, this.random = On(t), this.state = this.shown = this.previous = s, this.face = { lookX: 0, lookY: 0, blink: 0, time: 0, side: 1, seed: t }, this.nextBlink = 1 + this.random() * 3, this.nextHop = 6 + this.random() * 6;
  }
  setState(t) {
    t !== this.state && (this.state = t, this.since = 0, this.nextLook = 0, this.nextHop = this.time + (t === "happy" ? 0.2 : 3 + this.random() * 4), t === "happy" && this.hop(0.22, 1));
  }
  /** A click: a hop with a full turn and a happy face. */
  poke() {
    this.hop(0.24, this.random() < 0.5 ? 1 : -1), this.reactUntil = this.time + 1.6;
  }
  hop(t, s) {
    this.jump || (this.jump = { age: 0, height: t, spin: s, lean: (this.random() - 0.5) * 0.3, air: 0.42 + t * 0.45, landed: !1 });
  }
  update(t) {
    if (!(t > 0)) return;
    const s = Math.max(1, Math.ceil(t / (1 / 120)));
    for (let e = 0; e < s; e++) this.step(t / s);
  }
  step(t) {
    this.time += t, this.since += t, this.age += t, this.switched += t;
    const s = this.time, e = this.random, a = s < this.reactUntil ? "happy" : this.state;
    a !== this.shown && (this.previous = this.shown, this.shown = a, this.switched = 0);
    let i = 0, o = 0, r = 0, l = 0, h = Math.sin(s * 1.9) * 8e-3, c = 0, g = 0, f = 1.3, u = 0.62, M = 0;
    const m = this.pointer, b = m && (this.state === "idle" || this.state === "listening" || this.state === "happy" || this.state === "speaking");
    switch (s > this.nextLook && (this.lookAt = {
      yaw: (e() - 0.5) * 0.75,
      pitch: (e() - 0.5) * 0.24,
      x: 0,
      y: 0
    }, this.lookAt.x = W(Math.round(this.lookAt.yaw * 5), -2, 2), this.lookAt.y = e() < 0.3 ? -1 : e() < 0.2 ? 1 : 0, this.nextLook = s + 1.4 + e() * 2.6), this.state) {
      case "idle":
        i = this.lookAt.yaw, o = this.lookAt.pitch, r = -this.lookAt.yaw * 0.16, c = this.lookAt.x, g = this.lookAt.y, s > this.nextHop && (this.hop(0.15 + e() * 0.07, e() < 0.35 ? e() < 0.5 ? 1 : -1 : 0), this.nextHop = s + 7 + e() * 7);
        break;
      case "thinking": {
        s > this.nextSide && (this.face.side = -this.face.side, this.nextSide = s + 3 + e() * 2);
        const w = this.face.side;
        i = 0.24 * w + Math.sin(s * 0.9) * 0.05, o = 0.17 + Math.sin(s * 1.3) * 0.03, r = -0.13 * w, f = 0.9;
        break;
      }
      case "searching": {
        const w = s * 1.6;
        i = Math.sin(w) * 0.55, o = -0.04 + Math.sin(w * 2) * 0.04, r = Math.sin(w) * -0.06, c = W(Math.sin(w + 0.4) * 3, -3, 3), f = 2.2, u = 0.8;
        break;
      }
      case "listening": {
        i = -0.14, o = 0.02, r = 0.17, s > this.nextNod && (this.pitch.v -= 0.9, this.nextNod = s + 2 + e() * 2.5);
        break;
      }
      case "speaking":
        i = Math.sin(s * 0.7) * 0.12, o = 0.03 + Math.sin(s * 6.3) * 0.025 * (0.5 + 0.5 * Math.sin(s * 2.1)), r = Math.sin(s * 0.9) * 0.05, h += Math.abs(Math.sin(s * 6.3)) * 0.01, f = 1.8;
        break;
      case "working":
        i = Math.sin(s * 0.8) * 0.08, o = -0.16, r = Math.sin(s * 0.5) * 0.04, h += Math.abs(Math.sin(s * 7)) * 0.012, s > this.nextHop && (this.hop(0.2, e() < 0.5 ? 1 : -1), this.nextHop = s + 5 + e() * 3);
        break;
      case "happy":
        i = Math.sin(s * 2.2) * 0.18, r = Math.sin(s * 4.4) * 0.12, o = 0.08, s > this.nextHop && (this.hop(0.17, e() < 0.34 ? e() < 0.5 ? 1 : -1 : 0), this.nextHop = s + 1.05 + e() * 0.4);
        break;
      case "error": {
        const w = s % 2.4 / 0.7;
        M = w < 1 ? Math.sin(w * Math.PI * 7) * 0.22 * (1 - w) : 0, o = -0.06, r = -0.05, f = 1.6;
        break;
      }
      case "sleeping":
        o = -0.34, r = 0.13, i = 0.06, h = Math.sin(s * 1.15) * 0.016, f = 0.55, u = 0.9, s > this.nextNod && (this.pitch.v -= 0.5, this.nextNod = s + 5 + e() * 4);
        break;
    }
    b && m && (i = W(m.x / 260, -1, 1) * 0.55, o = -W(m.y / 260, -1, 1) * 0.32, r = -i * 0.12 + (this.state === "listening" ? 0.12 : 0), c = W(m.x / 120, -2.4, 2.4), g = W(m.y / 160, -1.4, 1.4)), this.yaw.step(i, t, f, u), this.pitch.step(o, t, f, u), this.roll.step(r, t, f, u), this.sway.step(l, t, 1.2, 0.7);
    let y = 0, v = 0, d = 0, S = 0;
    const p = this.jump;
    if (p)
      if (p.age += t, p.age < Xt)
        S = 0.14;
      else {
        const w = (p.age - Xt) / p.air;
        w < 1 ? (w < 0.06 && this.squash.x > 0.05 && (this.squash.v = -2.6, this.antZ.v -= 3), y = 4 * p.height * w * (1 - w), v = p.spin * Math.PI * 2 * Tn(W(w * 1.08, 0, 1)), d = p.lean * Math.sin(w * Math.PI), S = w < 0.5 ? -0.05 : 0) : p.landed ? p.age - Xt - p.air > 0.35 && (this.jump = null) : (p.landed = !0, this.squash.v += 3.2, this.antX.v += (e() < 0.5 ? -1 : 1) * (2.5 + e() * 2), this.antZ.v += 3.5);
      }
    this.squash.step(S, t, 3.2, 0.32), s > this.nextBlink && (this.blinkAge = 0, this.nextBlink = s + 2.2 + e() * 3.5, e() < 0.2 && (this.nextBlink = s + 0.35));
    let k = 0;
    this.blinkAge >= 0 && (this.blinkAge += t, k = Math.sin(W(this.blinkAge / 0.17, 0, 1) * Math.PI), this.blinkAge > 0.17 && (this.blinkAge = -1));
    const E = (this.roll.v - this.lastV.roll) / t, H = (this.pitch.v - this.lastV.pitch) / t, P = (this.sway.v - this.lastV.sway) / t;
    this.lastV = { roll: this.roll.v, pitch: this.pitch.v, sway: this.sway.v };
    const I = 2.3;
    this.antX.v -= (E * 0.05 + P * 0.3) * t * 6, this.antZ.v -= H * 0.05 * t * 6, this.antX.step(0, t, I, 0.09), this.antZ.step(0, t, I, 0.09), this.antX.x = W(this.antX.x, -0.7, 0.7), this.antZ.x = W(this.antZ.x, -0.7, 0.7);
    const A = this.squash.x;
    this.pose = {
      yaw: this.yaw.x + v + M,
      pitch: this.pitch.x,
      roll: this.roll.x + d,
      x: this.sway.x,
      lift: y + h,
      sx: 1 + A * 0.55,
      sy: 1 - A,
      antennaX: this.antX.x,
      antennaZ: this.antZ.x
    }, this.face.lookX = c, this.face.lookY = g, this.face.blink = this.state === "sleeping" ? 0 : k, this.face.time = this.since;
  }
}
function jn(n) {
  const t = { yaw: 0, pitch: 0, roll: 0, x: 0, lift: 0, sx: 1, sy: 1, antennaX: 0, antennaZ: 0 };
  switch (n) {
    case "thinking":
      return { ...t, yaw: 0.24, pitch: 0.17, roll: -0.13 };
    case "searching":
      return { ...t, yaw: 0.3, roll: -0.04 };
    case "listening":
      return { ...t, yaw: -0.14, pitch: 0.02, roll: 0.17 };
    case "working":
      return { ...t, pitch: -0.16 };
    case "happy":
      return { ...t, pitch: 0.08, roll: 0.06 };
    case "error":
      return { ...t, pitch: -0.06, roll: -0.05 };
    case "sleeping":
      return { ...t, pitch: -0.34, roll: 0.13, yaw: 0.06 };
    default:
      return { ...t, yaw: -0.18, pitch: 0.04, roll: 0.03 };
  }
}
const tt = 22, nt = 14;
function St(n, t) {
  const s = tt + 2 * Math.max(0, Math.ceil((n - tt) / 2)), e = nt + 2 * Math.max(0, Math.ceil((t - nt) / 2));
  return { v: new Float32Array(s * e), cols: s, rows: e, ox: (s - tt) / 2, oy: (e - nt) / 2 };
}
const D = (n, t, s, e) => {
  const a = t + n.ox, i = s + n.oy;
  if (a < 0 || i < 0 || a >= n.cols || i >= n.rows) return;
  const o = i * n.cols + a;
  e > n.v[o] && (n.v[o] = e);
}, pt = (n, t, s, e, a, i) => {
  for (let o = s; o < s + a; o++) for (let r = t; r < t + e; r++) D(n, r, o, i);
}, dt = (n, t, s, e, a) => {
  e.forEach((i, o) => {
    for (let r = 0; r < i.length; r++)
      i[r] === "#" ? D(n, t + r, s + o, a) : i[r] === "+" && D(n, t + r, s + o, a * 0.5);
  });
}, vt = 6, Ct = 13, Zt = 5;
function ft(n, t, s = 4, e = 1, a = 0, i = 0) {
  const o = Math.round(t.lookX), r = Math.round(t.lookY) + a, l = Math.max(1, Math.round(s - (s - 1) * t.blink)), h = Zt + Math.floor((4 - s) / 2) + r + Math.floor((s - l) / 2);
  for (const c of [vt, Ct])
    i > 0 && l > 1 ? (pt(n, c + o, h, 3, 1, e * (1 - i)), pt(n, c + o, h + 1, 3, l - 1, e)) : pt(n, c + o, h, 3, l, e);
}
const _t = (n) => 0.5 + 0.25 * Math.sin(n * 1.7) + 0.15 * Math.sin(n * 3.1 + 1.3) + 0.1 * Math.sin(n * 5.3 + 4.1), tn = ["..#..", ".#.#.", "#...#"], nn = ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"], qn = ["####", "..#.", ".#..", "####"], Gn = ["###", ".#.", "###"], jt = {
  idle(n, t) {
    ft(n, t);
  },
  thinking(n, t) {
    ft(n, { ...t, lookX: t.lookX + t.side * 1.4, lookY: t.lookY - 1.2 }, 3, 1, 0, 0.45);
    for (let s = 0; s < 3; s++) {
      const e = (t.time * 1.6 - s * 0.22) % 1, a = e < 0.35 ? Math.sin(e / 0.35 * Math.PI) : 0;
      pt(n, 6 + s * 4, 11 - (a > 0.5 ? 1 : 0), 2, 2, 0.28 + 0.72 * a);
    }
  },
  searching(n, t) {
    ft(n, t);
    const s = -n.ox, e = tt - 1 + n.ox, a = s + (Math.sin(t.time * 1.6 + 0.4) * 0.5 + 0.5) * (e - s), i = Math.cos(t.time * 1.6 + 0.4) > 0 ? -1 : 1;
    for (let o = 0; o < 5; o++) {
      const r = Math.round(a + i * o), l = 0.32 * (1 - o / 5);
      for (let h = -n.oy; h < nt + n.oy; h++) D(n, r, h, l);
    }
  },
  listening(n, t) {
    ft(n, t, 4, 1, -1);
    for (let s = 0; s < 12; s++) {
      const e = 1 - Math.abs(s - 5.5) / 7, a = _t(t.time * 7 + s * 1.9 + t.seed * 10) * e, i = Math.max(1, Math.round(a * 4));
      for (let o = 0; o < i; o++) D(n, 5 + s, 12 - o, 0.75 - o * 0.12);
    }
  },
  speaking(n, t) {
    ft(n, t, 4, 1, -1);
    const s = Math.max(0, Math.sin(t.time * 2.1) * 0.5 + Math.sin(t.time * 3.7 + 1) * 0.5);
    for (let e = 0; e < 8; e++) {
      const a = 1 - Math.abs(e - 3.5) / 5, i = _t(t.time * 11 + e * 0.9) * a * (0.35 + s), o = i > 0.55 ? 3 : i > 0.28 ? 2 : 1, r = o === 3 ? 10 : 11, l = o === 3 ? 3 : o === 2 ? 2 : 1;
      pt(n, 7 + e, r, 1, l, 1);
    }
  },
  working(n, t) {
    ft(n, { ...t, lookY: t.lookY + 1 }, 2, 1, 0);
    const s = t.time / 2.6 % 1, e = Math.round(s * 12);
    for (let a = 0; a < 12; a++) D(n, 5 + a, 11, a < e ? 0.95 : 0.16);
    D(n, 4, 11, 0.4), D(n, 17, 11, 0.4);
  },
  happy(n, t) {
    const s = Math.round(Math.max(0, Math.sin(t.time * 5.6)) * -1);
    dt(n, vt - 1, Zt + s, tn, 1), dt(n, Ct - 1, Zt + s, tn, 1), dt(n, 7, 10 + s, ["#......#", ".######."], 0.9);
  },
  error(n, t) {
    const s = Math.sin(t.time * 7) > -0.6 ? 1 : 0.55;
    dt(n, vt - 1, 4, nn, s), dt(n, Ct - 1, 4, nn, s);
    for (let e = 0; e < 8; e++) D(n, 7 + e, e % 2 ? 11 : 12, 0.8);
  },
  sleeping(n, t) {
    for (const s of [vt, Ct])
      D(n, s - 1, 7, 0.32), pt(n, s, 8, 3, 1, 0.42), D(n, s + 3, 7, 0.32);
    for (const [s, e] of [[0, !0], [1.1, !1]]) {
      const a = (t.time + s) / 2.2 % 1, i = Math.sin(a * Math.PI) * 0.6, o = Math.round(5 - a * 5), r = 16 + Math.round(a * 2);
      dt(n, r, o, e ? qn : Gn, i);
    }
  }
}, sn = (n) => () => n, qt = {
  idle: { screen: null, ball: [255, 250, 240], pulse: (n) => 0.75 + 0.1 * Math.sin(n * 1.4) },
  thinking: { screen: null, ball: [255, 184, 64], pulse: (n) => 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(n * 4.2)) },
  searching: { screen: null, ball: [90, 220, 255], pulse: (n) => n * 2.4 % 1 < 0.18 ? 1 : 0.25 },
  listening: { screen: null, ball: [96, 255, 150], pulse: sn(0.95) },
  speaking: { screen: null, ball: [255, 250, 240], pulse: (n) => 0.55 + 0.45 * _t(n * 11) },
  working: { screen: null, ball: [110, 160, 255], pulse: (n) => n * 1.7 % 1 < 0.5 ? 1 : 0.35 },
  happy: { screen: null, ball: [255, 130, 200], pulse: (n) => 0.8 + 0.2 * Math.sin(n * 8) },
  error: { screen: [255, 70, 64], ball: [255, 60, 50], pulse: (n) => n * 3 % 1 < 0.5 ? 1 : 0.15 },
  sleeping: { screen: null, ball: [255, 250, 240], pulse: sn(0) }
}, Et = (n, t, s) => {
  const e = Math.hypot(n, t, s);
  return [n / e, t / e, s / e];
}, j = Et(-0.5, -0.78, 0.62), Gt = Et(0.85, 0.15, 0.5), Nt = Et(0.55, -0.55, -0.62), Yt = Et(j[0], j[1], j[2] + 1), rt = (n, t, s) => {
  const e = Math.min(1, Math.max(0, (s - n) / (t - n)));
  return e * e * (3 - 2 * e);
};
function Nn(n, t, s) {
  const e = -t, a = 0.05 + 0.12 * rt(-0.25, 0.3, e), i = 1.1 * rt(0.42, 0.78, e) * rt(-0.9, -0.2, s - 0.6 * Math.abs(n)), o = 2.6 * rt(0.86, 0.97, n * j[0] + t * j[1] + s * j[2]), r = 0.5 * rt(0.6, 0.85, -n) * rt(-0.35, 0.05, e) * (1 - rt(0.2, 0.5, e));
  return a + i + o + r;
}
const Bt = (n) => Math.pow(n / 255, 2.2);
function en(n) {
  return [Bt(n[0]), Bt(n[1]), Bt(n[2])];
}
function ut(n) {
  const t = n * (2.51 * n + 0.03) / (n * (2.43 * n + 0.59) + 0.14);
  return Math.round(255 * Math.pow(Math.min(1, Math.max(0, t)), 1 / 2.2));
}
function pn(n, t, s, e, a = [0, 0, 0]) {
  const i = t * j[0] + s * j[1] + e * j[2], o = Math.max(0, (i + 0.12) / 1.12), r = Math.max(0, t * Gt[0] + s * Gt[1] + e * Gt[2]), l = 0.5 - 0.5 * s, h = Math.max(0, e), c = n.f0 + (1 - n.f0) * Math.pow(1 - h, 5), g = 2 * h * t, f = 2 * h * s, u = 2 * h * e - 1, M = Nn(g, f, u) * c, m = n.spec * Math.pow(Math.max(0, t * Yt[0] + s * Yt[1] + e * Yt[2]), n.shininess), b = Math.max(0, t * Nt[0] + s * Nt[1] + e * Nt[2]), y = n.rim * b * b * Math.pow(1 - h, 1.6), v = 0.05 + 0.1 * l + 1.25 * o + 0.16 * r;
  for (let d = 0; d < 3; d++) {
    const S = n.albedo[d], p = 1 - n.metal + n.metal * S * 2.2, k = d === 0 ? 0.62 : d === 1 ? 0.78 : 1;
    a[d] = S * v * (1 - c * 0.6) + (M + m) * p + y * k * (0.35 + S);
  }
  return a;
}
function gn(n, t = 1) {
  return t >= 1 ? `rgb(${ut(n[0])},${ut(n[1])},${ut(n[2])})` : `rgba(${ut(n[0])},${ut(n[1])},${ut(n[2])},${t})`;
}
function on(n, t, s, e) {
  return gn(pn(n, t, s, e));
}
const J = (n, t) => {
  const s = document.createElement("canvas");
  return s.width = Math.max(1, Math.ceil(n)), s.height = Math.max(1, Math.ceil(t)), s;
}, At = (n, t, s) => {
  const e = Math.min(1, Math.max(0, (s - n) / (t - n)));
  return e * e * (3 - 2 * e);
}, It = (n, t) => {
  let s = Math.imul(n, 374761393) + Math.imul(t, 668265263);
  return s = Math.imul(s ^ s >>> 13, 1274126177), ((s ^ s >>> 16) >>> 0) / 4294967296;
}, xt = (() => {
  const n = Math.hypot(j[0], j[1], j[2] + 1);
  return [j[0] / n, j[1] / n, (j[2] + 1) / n];
})(), z = { antenna: 0.028 + X.stem + X.ball * 1.8, glow: 0.18, hop: 0.3, shadow: 0.22, ear: 0.105, overshoot: 0.13, knob: 0.035, margin: 0.02 }, an = 0.035, Dt = (n) => ({ hx: n.hx - B.glass, hy: n.hy - B.glass });
function Kt(n) {
  const t = Dt(n);
  return {
    hx: Math.max(t.hx, tt / 2 * n.pitch) + an,
    hy: Math.max(t.hy, nt / 2 * n.pitch) + an
  };
}
const Mn = (n) => ({ hx: n.hx - B.plate, hy: n.hy - B.plate });
function yn(n, t, s) {
  const e = Mn(n), a = Math.ceil(e.hx * 2 * t), i = Math.ceil(e.hy * 2 * t), o = J(a, i), r = o.getContext("2d"), l = r.createImageData(o.width, o.height), h = l.data, c = e.hx * 2 / o.width;
  for (let g = 0; g < o.height; g++) {
    const f = -e.hy + (g + 0.5) * c;
    for (let u = 0; u < o.width; u++) {
      const M = -e.hx + (u + 0.5) * c, m = n.sd(M, f, B.plate), b = Math.min(1, Math.max(0, 0.5 - m / c));
      if (b <= 0) continue;
      const y = s(M, f, c, u, g), v = (g * o.width + u) * 4, d = Math.min(1, Math.abs(y)) * b, S = y > 0 ? 255 : 0;
      h[v] = h[v + 1] = h[v + 2] = S, h[v + 3] = Math.round(d * 255);
    }
  }
  return r.putImageData(l, 0, 0), o;
}
function mt(n, t, s, e = 0.55, a = 36) {
  const i = Math.hypot(n, t, s);
  n /= i, t /= i, s /= i;
  const o = (n * j[0] + t * j[1] + s * j[2] - j[2]) * 0.95, r = e * Math.pow(Math.max(0, n * xt[0] + t * xt[1] + s * xt[2]), a);
  return o + r - e * Math.pow(xt[2], a);
}
function Pt(n, t, s) {
  const a = n(t + 15e-4, s) - n(t - 15e-4, s), i = n(t, s + 15e-4) - n(t, s - 15e-4), o = Math.hypot(a, i) || 1;
  return [a / o, i / o];
}
function mn(n, t, s, e, a) {
  const o = n - s, r = t - e, l = Math.hypot(o, r);
  if (l > 0.013 + 6e-3) return null;
  if (l > 0.013) return -0.5 * (1 - (l - 0.013) / 6e-3);
  const h = Math.sqrt(Math.max(0, 1 - (l / 0.013) ** 2)) + 0.6;
  let c = mt(o / 0.013, r / 0.013, h, 0.9, 30) * 1.3 + 0.08;
  const g = Math.cos(a), f = Math.sin(a);
  return Math.abs(o * -f + r * g) < 26e-4 && l < 0.013 * 0.8 && (c = -0.65), c;
}
function Yn(n, t) {
  const e = (o, r) => n.sd(o, r, B.hole), a = (o, r) => n.sd(o, r, B.glass), i = n.screws;
  return yn(n, t, (o, r, l, h, c) => {
    const g = (It(h, c) - 0.5) * 0.07;
    for (const [b, y, v] of i) {
      const d = mn(o, r, b, y, v);
      if (d !== null) return d;
    }
    const f = e(o, r);
    if (f >= 0) {
      if (f < 0.018) {
        const [b, y] = Pt(e, o, r), v = 1 - f / 0.018, d = v * v * 1.25;
        return mt(-b * Math.sin(d), -y * Math.sin(d), Math.cos(d)) + g;
      }
      return g;
    }
    const u = a(o, r);
    if (u >= 0) {
      const b = u / X.gasket, [y, v] = Pt(a, o, r), d = (b - 0.45) * 2.2;
      return mt(y * Math.sin(d), v * Math.sin(d), Math.cos(d), 0.22, 14) * 0.7 + g * 0.4;
    }
    const M = 0.05;
    return -(0.5 * At(-0.012, 0.012, a(o - j[0] * M, r - j[1] * M)) + 0.32 * Math.exp(u / 0.014));
  });
}
function Bn(n, t) {
  const s = [-0.12, -0.065, -0.01, 0.045, 0.1], e = (i, o) => n.sd(i, o, B.plate + 0.04), a = n.backScrews;
  return yn(n, t, (i, o, r, l, h) => {
    const c = (It(l, h) - 0.5) * 0.07;
    for (const [f, u, M] of a) {
      const m = mn(i, o, f, u, M);
      if (m !== null) return m;
    }
    const g = e(i, o);
    if (Math.abs(g) < 6e-3) {
      const [f, u] = Pt(e, i, o), M = g / 6e-3 * 1.1;
      return mt(-f * Math.sin(M), -u * Math.sin(M), Math.cos(M)) * 0.9 - 0.18;
    }
    for (const f of s) {
      const u = (m, b) => Math.hypot(Math.max(0, Math.abs(m) - 0.196), b - f) - 0.014, M = u(i, o);
      if (M < 0)
        return -0.72 - 0.15 * At(-0.014, 0, -(o - f));
      if (M < 0.01) {
        const [m, b] = Pt(u, i, o), y = (1 - M / 0.01) ** 2 * 1.2;
        return mt(-m * Math.sin(y), -b * Math.sin(y), Math.cos(y)) + c;
      }
    }
    return c;
  });
}
function Fn(n, t, s, e, a, i) {
  const o = J(n, t), r = o.getContext("2d"), l = r.createRadialGradient(n * 0.5, t * 0.45, 0, n * 0.5, t * 0.5, Math.max(n, t) * 0.65);
  l.addColorStop(0, "#111417"), l.addColorStop(1, "#050607"), r.fillStyle = l, r.fillRect(0, 0, n, t);
  const h = s * 0.8, c = (s - h) / 2, g = `rgba(${Math.round(60 + i[0] * 0.12)},${Math.round(64 + i[1] * 0.12)},${Math.round(70 + i[2] * 0.12)},0.34)`, f = -Math.ceil(e / s), u = Math.ceil((n - e) / s), M = -Math.ceil(a / s), m = Math.ceil((t - a) / s);
  r.fillStyle = g;
  for (let b = M; b < m; b++) for (let y = f; y < u; y++) r.fillRect(e + y * s + c, a + b * s + c, h, h);
  r.fillStyle = "rgba(255,255,255,0.05)";
  for (let b = M; b < m; b++) for (let y = f; y < u; y++) r.fillRect(e + y * s + c, a + b * s + c, h, Math.max(1, h * 0.16));
  return o;
}
function Zn(n, t) {
  const s = J(n, t), e = s.getContext("2d"), a = e.createRadialGradient(n / 2, t / 2, Math.min(n, t) * 0.3, n / 2, t / 2, Math.hypot(n, t) * 0.55);
  a.addColorStop(0, "rgba(0,0,0,0)"), a.addColorStop(1, "rgba(0,0,0,0.5)"), e.fillStyle = a, e.fillRect(0, 0, n, t);
  const i = e.createLinearGradient(0, 0, 0, t);
  i.addColorStop(0, "rgba(190,210,255,0.09)"), i.addColorStop(0.42, "rgba(190,210,255,0.015)"), i.addColorStop(0.43, "rgba(190,210,255,0)"), e.fillStyle = i, e.fillRect(0, 0, n, t), e.save(), e.translate(n * 0.3, t * 0.2), e.scale(1, 0.45);
  const o = e.createRadialGradient(0, 0, 0, 0, 0, n * 0.35);
  return o.addColorStop(0, "rgba(255,255,255,0.07)"), o.addColorStop(1, "rgba(255,255,255,0)"), e.fillStyle = o, e.fillRect(-n, -t * 3, n * 2, t * 6), e.restore(), s;
}
function _n(n) {
  const t = J(128, 128), s = t.getContext("2d"), e = s.createImageData(128, 128);
  for (let a = 0; a < 128 * 128; a++) {
    const o = It(a, 7) > 0.5 ? 255 : 0;
    e.data[a * 4] = e.data[a * 4 + 1] = e.data[a * 4 + 2] = o, e.data[a * 4 + 3] = Math.round(It(a, 13) * 9);
  }
  return s.putImageData(e, 0, 0), n.createPattern(t, "repeat");
}
const rn = /* @__PURE__ */ new Map();
function Dn(n, t) {
  const s = `${n.name}:${Math.round(t)}`;
  let e = rn.get(s);
  if (!e) {
    const a = Kt(n);
    e = { front: Yn(n, t), back: Bn(n, t), glass: Zn(a.hx * 2 * t, a.hy * 2 * t) }, rn.set(s, e);
  }
  return e;
}
const U = (n, t, s) => [n[0] + (t[0] - n[0]) * s, n[1] + (t[1] - n[1]) * s, n[2] + (t[2] - n[2]) * s];
class Kn {
  constructor() {
    this.shape = null, this.meshes = null, this.unit = 0, this.ledKey = "", this.front = null, this.back = null, this.screen = null, this.screenBase = null, this.glass = null, this.layer = null, this.tiny = J(tt, nt), this.tinyHalf = J(tt / 2, nt / 2), this.tinyImg = null, this.grain = null, this.grid = St(tt, nt), this.gridPrev = St(tt, nt), this.proj = new Float32Array(2048 * 3), this.screenGeo = { pitch: 0, x0: 0, y0: 0 };
  }
  prepare(t, s, e) {
    if (Math.abs(s - this.unit) > 0.5 || t !== this.shape) {
      this.unit = s, this.shape = t, this.meshes = $n(t);
      const i = Dn(t, s);
      this.front = i.front, this.back = i.back, this.glass = i.glass;
      const o = Kt(t);
      this.screen = J(o.hx * 2 * s, o.hy * 2 * s), this.ledKey = "";
      const r = Dt(t);
      this.grid = St(Math.ceil(r.hx * 2 / t.pitch), Math.ceil(r.hy * 2 / t.pitch)), this.gridPrev = St(this.grid.cols, this.grid.rows), this.tiny = J(this.grid.cols, this.grid.rows), this.tinyHalf = J(Math.ceil(this.grid.cols / 2), Math.ceil(this.grid.rows / 2)), this.tinyImg = null;
      const l = t.pitch * s;
      this.screenGeo = {
        pitch: l,
        x0: (this.screen.width - l * this.grid.cols) / 2,
        y0: (this.screen.height - l * this.grid.rows) / 2
      };
    }
    const a = e.join(",");
    if (a !== this.ledKey && this.screen) {
      this.ledKey = a;
      const { pitch: i, x0: o, y0: r } = this.screenGeo;
      this.screenBase = Fn(this.screen.width, this.screen.height, i, o, r, e);
    }
  }
  /* the LED matrix for this frame */
  compose(t, s) {
    const e = this.grid, a = e.v, { cols: i, rows: o } = e;
    if (a.fill(0), !t)
      return jt[s](e, { lookX: 0, lookY: 0, blink: 0, time: 0.4, side: 1, seed: 0 }), e;
    if (jt[t.shown](e, t.face), t.switched < 0.3) {
      const r = this.gridPrev;
      r.v.fill(0), jt[t.previous](r, { ...t.face, time: t.face.time + 10 });
      const l = t.switched / 0.3;
      for (let h = 0; h < a.length; h++) a[h] = a[h] * l + r.v[h] * (1 - l);
      if (t.switched < 0.13) {
        const h = Math.floor(t.time * 30);
        for (let c = 0; c < o; c++) {
          const g = Math.floor((Math.sin(h * 12.9 + c * 78.2) * 0.5 + 0.5) * 3) - 1;
          if (!g) continue;
          const f = a.slice(c * i, (c + 1) * i);
          for (let u = 0; u < i; u++) a[c * i + u] = f[(u - g + i) % i];
        }
        for (let c = 0; c < a.length; c++) Math.sin(c * 91.7 + h * 3.1) > 0.93 && (a[c] = Math.max(a[c], 0.3));
      }
    }
    if (t.age < 0.55) {
      const r = At(0.08, 0.5, t.age) * (o / 2 + 0.5);
      for (let l = 0; l < o; l++) {
        const h = Math.abs(l - (o - 1) / 2);
        for (let c = 0; c < i; c++) {
          const g = l * i + c;
          h > r ? a[g] = 0 : h > r - 1.2 && (a[g] = Math.max(a[g], 0.85 * (1 - t.age / 0.55)));
        }
      }
    }
    return e;
  }
  drawScreen(t, s) {
    const a = this.screen.getContext("2d"), { cols: i, rows: o, v: r } = t;
    a.globalCompositeOperation = "source-over", a.globalAlpha = 1, a.drawImage(this.screenBase, 0, 0);
    const { pitch: l, x0: h, y0: c } = this.screenGeo, f = `rgb(${U(s, [255, 255, 255], 0.6).map(Math.round).join(",")})`, u = `rgb(${s.map(Math.round).join(",")})`, M = l * 0.8, m = (l - M) / 2;
    for (let d = 0; d < o; d++)
      for (let S = 0; S < i; S++) {
        const p = r[d * i + S];
        p < 0.01 || (a.globalAlpha = Math.min(1, p * 0.4), a.fillStyle = u, a.fillRect(h + S * l + m * 0.4, c + d * l + m * 0.4, l - m * 0.8, l - m * 0.8), a.globalAlpha = Math.min(1, p), a.fillStyle = f, a.fillRect(h + S * l + m, c + d * l + m, M, M));
      }
    const b = this.tiny.getContext("2d");
    this.tinyImg || (this.tinyImg = b.createImageData(i, o));
    const y = this.tinyImg.data;
    for (let d = 0; d < i * o; d++)
      y[d * 4] = s[0], y[d * 4 + 1] = s[1], y[d * 4 + 2] = s[2], y[d * 4 + 3] = Math.round(Math.min(1, r[d]) * 255);
    b.putImageData(this.tinyImg, 0, 0);
    const v = this.tinyHalf.getContext("2d");
    v.clearRect(0, 0, this.tinyHalf.width, this.tinyHalf.height), v.imageSmoothingEnabled = !0, v.drawImage(this.tiny, 0, 0, this.tinyHalf.width, this.tinyHalf.height), a.imageSmoothingEnabled = !0, a.globalCompositeOperation = "lighter", a.globalAlpha = 0.7, a.drawImage(this.tiny, h, c, i * l, o * l), a.globalAlpha = 0.65, a.drawImage(this.tinyHalf, h - l, c - l, (i + 2) * l, (o + 2) * l), a.globalCompositeOperation = "source-over", a.globalAlpha = 1, a.drawImage(this.glass, 0, 0);
  }
  draw(t, s, e, a, i, o, r, l) {
    const h = l.antenna ? z.antenna + z.glow + z.hop : z.knob + z.hop + z.overshoot, c = z.shadow, g = s * (1 - 2 * z.margin), f = Math.min(g / (2 * o.hy + h + c), g / (2 * (o.earX + z.ear))), u = Mn(o), M = Dt(o), m = Kt(o), b = a ? a.shown : i, y = qt[b];
    let v = y.screen ?? r.led;
    if (a && a.switched < 0.3) {
      const C = qt[a.previous].screen ?? r.led;
      v = U(C, v, a.switched / 0.3).map(Math.round);
    }
    this.prepare(o, f, v), (!this.layer || this.layer.width !== t.canvas.width || this.layer.height !== t.canvas.height) && (this.layer = J(t.canvas.width, t.canvas.height), this.grain = _n(t));
    const d = this.layer.getContext("2d"), S = Wt(e.yaw, e.pitch, e.roll), p = s / 2 + e.x * f, k = (s - (2 * o.hy + h + c) * f) / 2 + (o.hy + h) * f, E = k - e.lift * f, H = E + o.hy * f, P = (C, R, Y) => {
      const T = at(S, C, R, Y);
      return [p + T[0] * f * e.sx, H + (E + T[1] * f - H) * e.sy, T[2]];
    }, I = (C, R, Y) => {
      const T = P(0, 0, R), G = P(Y ? -1 : 1, 0, R), st = P(0, 1, R);
      C.setTransform(G[0] - T[0], G[1] - T[1], st[0] - T[0], st[1] - T[1], T[0], T[1]);
    };
    if (t.setTransform(1, 0, 0, 1, 0, 0), t.clearRect(0, 0, t.canvas.width, t.canvas.height), l.floorShadow) {
      const C = Math.max(0, e.lift), R = k + (o.hy + 0.11) * f, Y = f * o.hx * (1 - C * 0.9) * e.sx;
      t.save(), t.translate(s / 2 + e.x * f, R), t.scale(1, 0.16);
      const T = t.createRadialGradient(0, 0, 0, 0, 0, Y), G = 0.55 * Math.max(0, 1 - C * 1.6);
      T.addColorStop(0, `rgba(0,0,0,${G})`), T.addColorStop(0.55, `rgba(0,0,0,${G * 0.45})`), T.addColorStop(1, "rgba(0,0,0,0)"), t.fillStyle = T, t.beginPath(), t.arc(0, 0, Y, 0, Math.PI * 2), t.fill(), t.restore();
    }
    const { body: A, earL: w, earR: O, collar: Q } = this.meshes, F = at(S, -o.earX - 0.05, X.earY, 0)[2], K = at(S, o.earX + 0.05, X.earY, 0)[2], ct = at(S, 0, -o.hy, 0)[2] < -0.012, N = (C, R, Y) => {
      const T = R.pos.length / 3, G = this.proj;
      for (let $ = 0; $ < T; $++) {
        const et = P(R.pos[$ * 3], R.pos[$ * 3 + 1], R.pos[$ * 3 + 2]);
        G[$ * 3] = et[0], G[$ * 3 + 1] = et[1], G[$ * 3 + 2] = et[2];
      }
      const st = [], Z = R.quads, V = R.normals;
      for (let $ = 0; $ < Z.length / 4; $++) {
        if (S[6] * V[$ * 3] + S[7] * V[$ * 3 + 1] + S[8] * V[$ * 3 + 2] < -0.03) continue;
        const Lt = G[Z[$ * 4] * 3 + 2] + G[Z[$ * 4 + 1] * 3 + 2] + G[Z[$ * 4 + 2] * 3 + 2] + G[Z[$ * 4 + 3] * 3 + 2];
        st.push([Lt, $]);
      }
      st.sort(($, et) => $[0] - et[0]), C.lineWidth = Math.max(0.6, f / 260), C.lineJoin = "round";
      for (const [, $] of st) {
        const et = V[$ * 3], Lt = V[$ * 3 + 1], Sn = V[$ * 3 + 2], Ht = at(S, et, Lt, Sn), Vt = on(Y, Ht[0], Ht[1], Ht[2]);
        C.beginPath();
        for (let bt = 0; bt < 4; bt++) {
          const wt = Z[$ * 4 + bt] * 3;
          bt ? C.lineTo(G[wt], G[wt + 1]) : C.moveTo(G[wt], G[wt + 1]);
        }
        C.closePath(), C.fillStyle = Vt, C.strokeStyle = Vt, C.fill(), C.stroke();
      }
    }, q = () => this.drawAntenna(t, P, f, e, r, a, b, y, Q, l.antenna);
    ct && q(), F < 0 && N(t, w, r.trim), K < 0 && N(t, O, r.trim), d.setTransform(1, 0, 0, 1, 0, 0), d.globalCompositeOperation = "source-over", d.clearRect(0, 0, this.layer.width, this.layer.height), N(d, A, r.shell);
    const _ = S[8], x = o.depth / 2, L = Math.abs(_) > 5e-3 ? _ > 0 ? 1 : -1 : 0;
    if (L) {
      I(d, L * x, L < 0);
      const R = (G, st) => {
        const Z = at(S, G * (L < 0 ? -1 : 1), st, L), V = Math.hypot(Z[0], Z[1], Z[2]);
        return gn(pn(r.shell, Z[0] / V, Z[1] / V, Z[2] / V));
      };
      d.beginPath(), o.path(d, B.plate - 2e-3);
      const Y = d.createLinearGradient(0, -u.hy, 0, u.hy);
      Y.addColorStop(0, R(0, -0.17)), Y.addColorStop(0.5, R(0, 0)), Y.addColorStop(1, R(0, 0.17)), d.fillStyle = Y, d.fill();
      const T = d.createLinearGradient(-u.hx, 0, u.hx, 0);
      T.addColorStop(0, R(-0.17, 0)), T.addColorStop(0.5, R(0, 0)), T.addColorStop(1, R(0.17, 0)), d.globalAlpha = 0.5, d.fillStyle = T, d.fill(), d.globalAlpha = 1;
    }
    if (this.grain) {
      d.setTransform(1, 0, 0, 1, 0, 0), d.globalCompositeOperation = "source-atop";
      const C = typeof DOMMatrix == "function" ? new DOMMatrix().translate(p, E) : null;
      C && "setTransform" in this.grain && this.grain.setTransform(C), d.fillStyle = this.grain, d.fillRect(0, 0, this.layer.width, this.layer.height), d.globalCompositeOperation = "source-over";
    }
    if (t.drawImage(this.layer, 0, 0), L > 0) {
      t.save(), I(t, x, !1), t.beginPath(), o.path(t, B.hole), t.fillStyle = "#060709", t.fill(), t.save(), t.beginPath(), o.path(t, B.glass), t.clip(), this.drawScreen(this.compose(a, i), v), I(t, x - X.recess, !1), t.drawImage(this.screen, -m.hx, -m.hy, m.hx * 2, m.hy * 2), I(t, x, !1);
      const C = -0.05 - e.yaw * 0.9 + e.pitch * 0.5, R = t.createLinearGradient(-0.55 + C, -0.35, 0.15 + C, 0.35);
      R.addColorStop(0, "rgba(255,255,255,0)"), R.addColorStop(0.36, "rgba(255,255,255,0)"), R.addColorStop(0.43, "rgba(220,232,255,0.075)"), R.addColorStop(0.5, "rgba(255,255,255,0)"), R.addColorStop(0.58, "rgba(255,255,255,0)"), R.addColorStop(0.61, "rgba(220,232,255,0.04)"), R.addColorStop(0.65, "rgba(255,255,255,0)"), t.fillStyle = R, t.fillRect(-M.hx, -M.hy, M.hx * 2, M.hy * 2), t.restore(), t.drawImage(this.front, -u.hx, -u.hy, u.hx * 2, u.hy * 2), t.restore();
    } else L < 0 && (t.save(), I(t, -x, !0), t.drawImage(this.back, -u.hx, -u.hy, u.hx * 2, u.hy * 2), t.restore());
    F >= 0 && N(t, w, r.trim), K >= 0 && N(t, O, r.trim), ct || q(), t.setTransform(1, 0, 0, 1, 0, 0);
  }
  drawAntenna(t, s, e, a, i, o, r, l, h, c) {
    const g = Wt(a.yaw, a.pitch, a.roll), f = this.proj, u = h.pos.length / 3;
    for (let x = 0; x < u; x++) {
      const L = s(h.pos[x * 3], h.pos[x * 3 + 1], h.pos[x * 3 + 2]);
      f[x * 3] = L[0], f[x * 3 + 1] = L[1], f[x * 3 + 2] = L[2];
    }
    const M = h.quads, m = h.normals;
    t.lineWidth = Math.max(0.6, e / 260);
    for (let x = 0; x < M.length / 4; x++) {
      const L = at(g, m[x * 3], m[x * 3 + 1], m[x * 3 + 2]);
      if (L[2] < -0.03) continue;
      const C = on(i.trim, L[0], L[1], L[2]);
      t.beginPath();
      for (let R = 0; R < 4; R++) {
        const Y = M[x * 4 + R] * 3;
        R ? t.lineTo(f[Y], f[Y + 1]) : t.moveTo(f[Y], f[Y + 1]);
      }
      t.closePath(), t.fillStyle = C, t.strokeStyle = C, t.fill(), t.stroke();
    }
    if (!c) return;
    const b = -this.shape.hy - 0.028, y = X.stem, v = a.antennaX, d = a.antennaZ, S = [Math.sin(v), -Math.cos(v) * Math.cos(d), Math.sin(d)], p = s(0, b, 0), k = s(0, b - y * 0.55, 0), E = s(S[0] * y, b + S[1] * y, S[2] * y), H = s(S[0] * (y + X.ball * 0.8), b + S[1] * (y + X.ball * 0.8), S[2] * (y + X.ball * 0.8));
    t.lineCap = "round", t.beginPath(), t.moveTo(p[0], p[1]), t.quadraticCurveTo(k[0], k[1], E[0], E[1]), t.lineWidth = e * 0.02, t.strokeStyle = "#4a5260", t.stroke(), t.lineWidth = e * 9e-3, t.strokeStyle = "#9aa3b1", t.stroke(), t.save(), t.translate(-e * 4e-3, 0), t.lineWidth = e * 4e-3, t.strokeStyle = "rgba(255,255,255,0.75)", t.stroke(), t.restore();
    let P = l.ball, I = l.pulse(o ? o.face.time : 0.3);
    if (o && o.switched < 0.3) {
      const x = qt[o.previous], L = o.switched / 0.3;
      P = U(x.ball, P, L), I = x.pulse(o.face.time + 10) * (1 - L) + I * L;
    }
    o && o.age < 0.55 && (I *= At(0.1, 0.5, o.age));
    const A = X.ball * e * a.sx, [w, O] = H, F = U([168, 174, 186], U(P, [255, 255, 255], 0.35), I), K = U([150, 158, 172], P, 0.5), Mt = U(F, K, 0.48), ct = U([70, 76, 88], U(P, [90, 96, 108], 0.5), I * 0.55), N = t.createRadialGradient(w - A * 0.18, O - A * 0.22, A * 0.05, w, O, A);
    if (N.addColorStop(0, `rgb(${U(F, [255, 255, 255], 0.6 + I * 0.3).map(Math.round).join(",")})`), N.addColorStop(0.38, `rgb(${F.map(Math.round).join(",")})`), N.addColorStop(0.78, `rgb(${Mt.map(Math.round).join(",")})`), N.addColorStop(1, `rgb(${ct.map(Math.round).join(",")})`), I > 0.01) {
      t.globalCompositeOperation = "lighter";
      const x = t.createRadialGradient(w, O, A * 0.6, w, O, A * 4.2), L = P.map(Math.round).join(",");
      x.addColorStop(0, `rgba(${L},${0.5 * I})`), x.addColorStop(0.35, `rgba(${L},${0.14 * I})`), x.addColorStop(1, `rgba(${L},0)`), t.fillStyle = x, t.beginPath(), t.arc(w, O, A * 4.2, 0, Math.PI * 2), t.fill(), t.globalCompositeOperation = "source-over";
    }
    const q = t.createRadialGradient(w, O + A * 0.9, 0, w, O + A * 0.9, A * 0.7);
    q.addColorStop(0, "rgba(20,24,32,0.28)"), q.addColorStop(1, "rgba(20,24,32,0)"), t.fillStyle = q, t.beginPath(), t.arc(w, O + A * 0.9, A * 0.7, 0, Math.PI * 2), t.fill(), t.beginPath(), t.arc(w, O, A, 0, Math.PI * 2), t.fillStyle = N, t.fill(), t.lineWidth = Math.max(0.75, A * 0.07), t.strokeStyle = "rgba(28,32,42,0.28)", t.stroke();
    const _ = t.createRadialGradient(w - A * 0.38, O - A * 0.42, 0, w - A * 0.38, O - A * 0.42, A * 0.38);
    _.addColorStop(0, "rgba(255,255,255,0.95)"), _.addColorStop(1, "rgba(255,255,255,0)"), t.fillStyle = _, t.fill();
  }
}
function Ft(n) {
  const t = n.trim(), s = t.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (s) {
    const a = s[1].length === 3 ? s[1].replace(/./g, (o) => o + o) : s[1], i = parseInt(a, 16);
    return [i >> 16 & 255, i >> 8 & 255, i & 255];
  }
  const e = t.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  return e ? [Number(e[1]), Number(e[2]), Number(e[3])] : null;
}
const ht = { x: NaN, y: NaN }, gt = /* @__PURE__ */ new Set();
let lt = 0, Rt = 0, hn = !1;
function bn() {
  lt = 0;
  // AKRA: draw the robot heads at 20 fps instead of 60 fps. The software
  // renderer was the top CPU user in the typing bar. A timer schedules the
  // 20 fps redraw directly instead of waking a 60 fps rAF loop that skips
  // two frames out of three.
  const n = performance.now();
  if (gt.size && !document.hidden && (!Rt || n - Rt >= 44)) {
    const t = Rt ? Math.min(0.1, (n - Rt) / 1e3) : 0;
    Rt = n, gt.forEach((s) => s(t));
  }
  gt.size && !document.hidden && (lt = setTimeout(bn, 50));
}
function wn() {
  lt || typeof document > "u" || document.hidden || (Rt = 0, lt = setTimeout(bn, 50));
}
function kn() {
  lt && clearTimeout(lt), lt = 0;
}
function Vn() {
  if (hn || typeof document > "u") return;
  hn = !0;
  const n = () => {
    ht.x = NaN, ht.y = NaN;
  };
  document.addEventListener("pointermove", (t) => {
    ht.x = t.clientX, ht.y = t.clientY;
  }, { passive: !0 }), document.addEventListener("pointerleave", n), window.addEventListener("blur", n), document.addEventListener("visibilitychange", () => {
    document.hidden ? kn() : gt.size && wn();
  });
}
function Wn(n) {
  return Vn(), gt.add(n), wn(), () => {
    gt.delete(n), gt.size || kn();
  };
}
const Un = ["rectangle", "square", "circle", "hexagon"], ns = ["idle", "thinking", "searching", "listening", "speaking", "working", "happy", "error", "sleeping"], ln = {
  idle: "idle",
  thinking: "thinking",
  searching: "searching",
  listening: "listening",
  speaking: "speaking",
  working: "working",
  happy: "happy",
  error: "error",
  sleeping: "sleeping"
};
function Jn(n) {
  let t = 2166136261;
  for (let s = 0; s < n.length; s++) t = Math.imul(t ^ n.charCodeAt(s), 16777619);
  return (t >>> 0) % 1e3 / 1e3;
}
const Qn = () => typeof matchMedia == "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
function cn(n, t, s) {
  const e = Ft(n) ?? [48, 80, 172], a = Ft(t) ?? [150, 168, 200], i = Ft(s) ?? [232, 242, 255];
  return {
    shell: { albedo: en(e), f0: 0.05, metal: 0.15, spec: 0.55, shininess: 70, rim: 0.9 },
    trim: { albedo: en(a), f0: 0.2, metal: 0.65, spec: 0.8, shininess: 45, rim: 0.7 },
    led: i
  };
}
const ss = vn(function({
  model: t = "tv",
  shape: s = "rectangle",
  state: e = "idle",
  size: a = 160,
  color: i = "#2b49a3",
  trimColor: o = "#93a6c8",
  screenColor: r = "#e8f2ff",
  speed: l = 1,
  paused: h = !1,
  interactive: c = !0,
  floorShadow: g = !0,
  antenna: f = !0,
  seed: u,
  className: M,
  style: m,
  onClick: b,
  "aria-label": y,
  ...v
}, d) {
  const S = ot(null);
  Cn(d, () => S.current);
  const p = Rn(), k = e in ln ? e : "idle", E = Un.includes(s) ? s : "rectangle", H = Math.min(1, Math.max(0, u ?? Jn(p))), P = h || !(l > 0), I = ot(null), A = ot(null), w = ot(cn(i, o, r));
  w.current = cn(i, o, r);
  const O = ot(l);
  O.current = l;
  const Q = ot(c);
  Q.current = c;
  const F = ot(g);
  F.current = g;
  const K = ot(f);
  K.current = f, I.current || (I.current = new Xn(H, k)), I.current.setState(k);
  const Mt = (N) => {
    const q = S.current;
    if (!q) return;
    const _ = Math.min(2, typeof devicePixelRatio == "number" && devicePixelRatio || 1), x = Math.round(a * _);
    (q.width !== x || q.height !== x) && (q.width = x, q.height = x);
    const L = q.getContext("2d");
    if (!L) return;
    A.current || (A.current = new Kn());
    const C = I.current;
    A.current.draw(L, x, N ? C.pose : jn(k), N ? C : null, k, En(E), w.current, { floorShadow: F.current, antenna: K.current });
  };
  An(() => {
    if (P || Qn()) {
      Mt(!1);
      return;
    }
    return Wn((N) => {
      const q = I.current, _ = S.current;
      if (_ && Q.current && Number.isFinite(ht.x)) {
        const x = _.getBoundingClientRect(), L = ht.x - (x.left + x.width / 2), C = ht.y - (x.top + x.height * 0.56);
        q.pointer = Math.hypot(L, C) < 700 ? { x: L, y: C } : null;
      } else q.pointer = null;
      q.update(N * O.current), Mt(!0);
    });
  }, [P, a, k, E, i, o, r, g, f]);
  const ct = (N) => {
    var q;
    c && !P && ((q = I.current) == null || q.poke()), b == null || b(N);
  };
  return /* @__PURE__ */ xn(
    "canvas",
    {
      ref: S,
      role: "img",
      "aria-label": y ?? `Robot, ${ln[k]}`,
      className: M,
      onClick: ct,
      style: { width: a, height: a, display: "block", cursor: c ? "pointer" : void 0, ...m },
      ...v
    }
  );
});
export {
  ss as RobotHead,
  Un as robotHeadShapes,
  ns as robotHeadStates
};
