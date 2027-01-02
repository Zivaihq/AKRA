"use strict";
(() => {
  // node_modules/.pnpm/preact@11.3.0/node_modules/preact/dist/preact.mjs
  var n;
  var t;
  var r;
  var i;
  var f;
  var u;
  var o;
  var e;
  var l;
  var c;
  var a;
  var s;
  var h = Symbol.for("pv");
  var p = {};
  var y = [];
  var v = /^m(i|n|o|s|text|space)$/;
  var w = Array.isArray;
  var d = y.slice;
  var _ = Object.assign;
  function g(n2) {
    n2 && n2.parentNode && n2.remove();
  }
  function k(n2, t3, r3) {
    var i3, f3, u3, o3 = {}, e3 = arguments.length;
    for (u3 in t3) "key" == u3 ? i3 = t3[u3] : "ref" == u3 && "function" != typeof n2 ? f3 = t3[u3] : o3[u3] = t3[u3];
    return e3 > 2 && (o3.children = e3 > 3 ? d.call(arguments, 2) : r3), m(n2, o3, i3, f3, null);
  }
  function m(r3, i3, f3, u3, o3) {
    var e3 = { type: r3, props: i3, key: f3, ref: u3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: h, __v: o3 || ++t, __i: -1, __u: 0 };
    return !o3 && n.vnode && n.vnode(e3), e3;
  }
  function $(n2) {
    return n2.children;
  }
  function x(n2, t3) {
    this.props = n2, this.context = t3, this.__g = 0;
  }
  function S(n2, t3) {
    if (null != t3) {
      for (var r3; t3 < n2.__k.length; t3++) if ((r3 = n2.__k[t3]) && r3.__e) return r3.__e;
      if ("function" != typeof n2.type || n2.props.__P) return null;
    }
    return n2.__ && S(n2.__, n2.__i + 1);
  }
  function C(t3) {
    (8 & t3.__g || (t3.__g |= 8, i.push(t3), u++)) && f == n.debounceRendering || ((f = n.debounceRendering) || queueMicrotask)(j);
  }
  function j() {
    try {
      for (var t3, r3, e3, l3, c3, a3, s3, p3 = 1; i.length; ) if (n.__k && n.__k(), i.length > p3 && i.sort(o), t3 = i.shift(), p3 = i.length, t3 && 8 & t3.__g && (c3 = t3.__P) && (l3 = (r3 = t3.__v).__e, a3 = [], s3 = [], (e3 = _({ constructor: h }, r3)).__v = r3.__v + 1, n.vnode && n.vnode(e3), N(c3, e3, r3, t3.__n, c3.namespaceURI, 32 & r3.__u ? [l3] : null, a3, l3 || S(r3), 32 & r3.__u, s3), e3.__v = r3.__v, e3.__.__k[e3.__i] = e3, B(a3, e3, s3), r3.__ = r3.__e = null, e3.__e != l3)) for (; (e3 = e3.__) && e3.__c && !e3.props.__P; ) e3.__e = null, e3.__k.some(function(n2) {
        return n2 && (e3.__e = n2.__e);
      });
    } finally {
      (u = i.length) && (f || queueMicrotask)(j);
    }
  }
  function L(n2, t3, r3, i3, f3, u3, o3, e3, l3, c3, a3) {
    var s3, h3, v3, d3, _3, g3, k3, b2 = i3.__k || y;
    for (w(t3) || (t3 = [t3]), l3 = H(r3, t3, b2, l3, g3 = t3.length), s3 = 0; s3 < g3; s3++) null != (v3 = r3.__k[s3]) && (h3 = ~v3.__i && b2[v3.__i] || p, v3.__i = s3, k3 = N(n2, v3, h3, f3, u3, o3, e3, l3, c3, a3), d3 = v3.__e, (h3.ref != v3.ref || 8 & h3.__u) && (h3.ref && E(h3.ref, null, v3, h3), v3.ref && a3.push(v3.ref, v3.__c || d3, v3)), _3 = _3 || d3, !(4 & v3.__u) || v3.__v && l3 && l3 == h3.__e && "function" == typeof v3.type ? "function" == typeof v3.type && void 0 !== k3 ? l3 = k3 : d3 && (l3 = d3.nextSibling) : l3 = I(v3, l3, n2, !h3.__v), h3.__ && (h3.__ = h3.__e = null), v3.__u &= -21);
    return r3.__e = _3, l3;
  }
  function H(n2, t3, r3, i3, f3) {
    var u3, o3, e3, l3, c3, a3, s3, p3, y3, v3 = r3.length, d3 = v3, _3 = 0, g3 = 0, k3 = n2.__k = Array(f3);
    for (u3 = 0; u3 < f3; u3++) null != (o3 = t3[u3]) && "boolean" != typeof o3 && "function" != typeof o3 ? ("object" != typeof o3 || o3.constructor === String ? o3 = k3[u3] = m(null, o3) : w(o3) ? o3 = k3[u3] = m($, { children: o3 }) : o3.constructor === h && o3.__b ? o3 = k3[u3] = m(o3.type, o3.props, o3.key, o3.ref, o3.__v) : k3[u3] = o3, l3 = u3 + _3, o3.__ = n2, o3.__b = n2.__b + 1, e3 = null, ~(c3 = o3.__i = A(o3, r3, l3, d3)) && (d3--, (e3 = r3[c3]) && (e3.__u |= 2)), e3 && e3.__v ? (o3.__u |= 16, c3 == l3 - 1 ? _3-- : c3 == l3 + 1 ? _3++ : c3 != l3 && (c3 > l3 ? _3-- : _3++, g3 = 1)) : (~c3 || (f3 > v3 ? _3-- : f3 < v3 && _3++), "function" != typeof o3.type && (o3.__u |= 4))) : k3[u3] = null;
    if (g3) {
      for (a3 = [], s3 = [], u3 = 0; u3 < f3; u3++) if ((o3 = k3[u3]) && 16 & o3.__u) {
        for (_3 = 0, p3 = a3.length; _3 < p3; ) a3[y3 = _3 + p3 >> 1] < o3.__i ? _3 = y3 + 1 : p3 = y3;
        a3[_3] = o3.__i, s3[u3] = _3 + 1;
      }
      for (_3 = a3.length; u3--; ) s3[u3] && (s3[u3] == _3 ? _3-- : k3[u3].__u |= 4);
    }
    if (d3) for (u3 = 0; u3 < v3; u3++) !(e3 = r3[u3]) || 2 & e3.__u || (e3.__e == i3 && (i3 = S(e3)), F(e3, e3));
    return i3;
  }
  function I(n2, t3, r3, i3) {
    var f3, u3, o3, e3, l3;
    if ("function" == typeof n2.type) {
      if (n2.props.__P) return t3;
      if (f3 = n2.__k) for (u3 = 0; u3 < f3.length; u3++) (o3 = f3[u3]) && (o3.__ = n2, t3 = I(o3, t3, r3, false));
      return t3;
    }
    for (t3 && !t3.parentNode && (t3 = S(n2)) && !t3.parentNode && (t3 = null), e3 = n2.__e, l3 = t3; l3 && 8 == l3.nodeType; ) l3 = l3.nextSibling;
    for (e3 != l3 && (!i3 && r3.moveBefore && e3.parentNode ? r3.moveBefore(e3, t3) : r3.insertBefore(e3, t3 || null)), t3 = e3; (t3 = t3 && t3.nextSibling) && 8 == t3.nodeType && !t3.data.startsWith("$s"); ) ;
    return t3;
  }
  function q(n2, t3) {
    return t3 = t3 || [], null != n2 && "boolean" != typeof n2 && (w(n2) ? n2.some(function(n3) {
      q(n3, t3);
    }) : t3.push(n2)), t3;
  }
  function A(n2, t3, r3, i3) {
    var f3, u3 = n2.key, o3 = n2.type, e3 = t3[r3], l3 = e3 && !(2 & e3.__u);
    if (null === e3 && null == u3 || l3 && u3 == e3.key && o3 == e3.type) return r3;
    if (i3 > (l3 ? 1 : 0)) {
      for (f3 = r3 - 1; f3 >= 0; f3--) if ((e3 = t3[f3]) && !(2 & e3.__u) && u3 == e3.key && o3 == e3.type) return f3;
      for (f3 = r3 + 1; f3 < t3.length; f3++) if ((e3 = t3[f3]) && !(2 & e3.__u) && u3 == e3.key && o3 == e3.type) return f3;
    }
    return -1;
  }
  function O(n2, t3, r3) {
    null == r3 && (r3 = ""), "-" == t3[0] ? n2.setProperty(t3, r3) : n2[t3] = r3;
  }
  function P(n2, t3, r3, i3, f3) {
    var u3, o3;
    if ("style" == t3) if ("string" == typeof r3) n2.style.cssText = r3;
    else {
      if ("string" == typeof i3 && (n2.style.cssText = i3 = ""), i3) for (t3 in i3) r3 && t3 in r3 || O(n2.style, t3);
      if (r3) for (t3 in r3) i3 && r3[t3] === i3[t3] || O(n2.style, t3, r3[t3]);
    }
    else if ("o" == t3[0] && "n" == t3[1]) "function" != typeof r3 && (r3 = null), (n2.__e || (n2.__e = {}))[t3] = r3, r3 && "function" == typeof i3 || (o3 = a[t3] || (a[t3] = T(t3)), (n2.__a || (n2.__a = {}))[t3] = c, u3 = t3 != (t3 = t3.replace(l, "$1")), (t3 = t3.slice(2))[0] < "a" && (t3 = t3.toLowerCase()), r3 ? n2.addEventListener(t3, o3, u3) : n2.removeEventListener(t3, o3, u3));
    else {
      if ("http://www.w3.org/2000/svg" == f3) t3 = t3.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
      else if ("width" != t3 && "height" != t3 && "href" != t3 && "list" != t3 && "form" != t3 && "tabIndex" != t3 && "download" != t3 && "rowSpan" != t3 && "colSpan" != t3 && "role" != t3 && "popover" != t3 && t3 in n2) try {
        return void (n2[t3] = null == r3 ? "" : r3);
      } catch (n3) {
      }
      if ("function" == typeof r3) return;
      null == r3 || false === r3 && "-" != t3[4] ? n2.removeAttribute(t3) : n2.setAttribute(t3, "popover" == t3 && 1 == r3 ? "" : r3);
    }
  }
  function T(t3) {
    return function(r3) {
      var i3 = this.__e;
      if (i3) {
        if (i3 = i3[t3], null == r3[e]) r3[e] = c++;
        else if (r3[e] < this.__a[t3]) return;
        return i3(n.event ? n.event(r3) : r3);
      }
    };
  }
  function N(t3, r3, i3, f3, u3, o3, e3, l3, c3, a3) {
    var s3, p3, v3, w4, d3, k3, b2, m3, M2, C3, j4, H3, I2, q3, A3, O3, P4, T3, N2 = r3.type;
    if (r3.constructor !== h) return null;
    128 & i3.__u && (c3 = 32 & i3.__u, s3 = i3.__c.__z) && (r3.__u |= c3, p3 = o3 = [], 8 == s3.nodeType ? l3 = V(s3, o3) : o3.push(s3), l3 = o3[0] || l3), (s3 = n.__b) && s3(r3);
    n: if ("function" == typeof N2) {
      v3 = e3.length;
      try {
        if (m3 = r3.props, M2 = (s3 = N2.prototype) && s3.render, C3 = (s3 = N2.contextType) && f3[s3.__c], j4 = s3 ? C3 ? C3.props.value : s3.__ : f3, (w4 = i3.__c) ? (r3.__c = w4, 2 & w4.__g && (w4.__g |= 1)) : (M2 ? r3.__c = w4 = new N2(m3, j4) : (r3.__c = w4 = new x(m3, j4), w4.constructor = N2, w4.render = G), C3 && C3.sub(w4), w4.state || (w4.state = {}), w4.__n = f3, w4.__g |= 8, w4.__h = [], w4.__k = []), M2 && (w4.__s || (w4.__s = w4.state), N2.getDerivedStateFromProps && (w4.__s == w4.state && (w4.__s = _({}, w4.__s)), _(w4.__s, N2.getDerivedStateFromProps(m3, w4.__s)))), d3 = w4.props, k3 = w4.state, w4.__v = r3, i3.__c) {
          if (m3 !== d3 && M2 && !N2.getDerivedStateFromProps && w4.componentWillReceiveProps && w4.componentWillReceiveProps(m3, j4), r3.__v == i3.__v && !(8 & w4.__g) || !(4 & w4.__g) && w4.shouldComponentUpdate && false === w4.shouldComponentUpdate(m3, w4.__s, j4)) {
            r3.__v != i3.__v && (w4.props = m3, w4.state = w4.__s, w4.__g &= -9), r3.__e = i3.__e, r3.__k = i3.__k, r3.__k.some(function(n2) {
              n2 && (n2.__ = r3);
            }), y.push.apply(w4.__h, w4.__k), w4.__k = [], w4.__h.length && e3.push(w4), l3 = S(i3);
            break n;
          }
          w4.componentWillUpdate && w4.componentWillUpdate(m3, w4.__s, j4), M2 && w4.componentDidUpdate && w4.__h.push(function() {
            w4.componentDidUpdate(d3, k3, b2);
          });
        } else M2 && !N2.getDerivedStateFromProps && w4.componentWillMount && w4.componentWillMount(), M2 && w4.componentDidMount && w4.__h.push(w4.componentDidMount);
        w4.context = j4, w4.props = m3, w4.__P = t3, w4.__g &= -5, H3 = n.__r, I2 = M2 ? 1 : 25;
        do {
          w4.__g &= -9, H3 && H3(r3), s3 = w4.render(w4.props, w4.state = w4.__s, w4.context);
        } while (8 & w4.__g && --I2);
        M2 && (y.push.apply(w4.__h, w4.__k), w4.__k = []), w4.state = w4.__s, w4.getChildContext && (f3 = _({}, f3, w4.getChildContext())), M2 && i3.__c && w4.getSnapshotBeforeUpdate && (b2 = w4.getSnapshotBeforeUpdate(d3, k3)), q3 = s3 && s3.type === $ && null == s3.key ? s3.props.children : s3, m3.__P && (s3 = l3, u3 = (t3 = m3.__P).namespaceURI, c3 = o3 = null, i3.props && i3.props.__P != t3 && (i3.__k.some(function(n2) {
          n2 && F(n2, n2);
        }), i3.__k = null), l3 = i3.__k && S(i3, 0)), l3 = L(t3, q3, r3, i3, f3, u3, o3, e3, l3, c3, a3), m3.__P && (r3.__e = null, l3 = s3), r3.__u &= -161, p3 && p3.some(g), w4.__h.length && e3.push(w4), 1 & w4.__g && (w4.__g &= -4);
      } catch (t4) {
        if (e3.length = v3, r3.__v = null, c3 || o3) if (t4 && t4.then) {
          if (r3.__u |= 128 | c3, o3) {
            for (~(P4 = o3.indexOf(l3 || void 0)) || (P4 = o3.length); (T3 = o3[P4 - 1]) && 8 == T3.nodeType; ) P4--;
            for (; P4 < o3.length; P4++) if (T3 = o3[P4]) if (o3[P4] = null, A3) {
              if (T3 == O3) break;
            } else {
              if (8 != T3.nodeType) break;
              T3.data.startsWith("$s") && (O3 = V(A3 = T3));
            }
          }
          if (!A3) {
            for (; l3 && 8 == l3.nodeType && l3.nextSibling; ) l3 = l3.nextSibling;
            A3 = l3;
          }
          (s3 = V(A3 = r3.__c.__z || (r3.__c.__z = A3))) ? (r3.__e = A3, l3 = s3) : r3.__e = l3, l3 = l3 && l3.nextSibling;
        } else o3 && o3.some(g);
        else r3.__e = i3.__e;
        r3.__k || (r3.__k = i3.__k || []), r3.__k.some(function(n2) {
          n2 && (n2.__ = r3);
        }), t4 && t4.then || z(r3), (s3 = i3.__c) && s3.__v != r3 && ((r3.__c = s3).__v = r3), n.__e(t4, r3, i3);
      }
    } else l3 = r3.__e = D(i3.__e, r3, i3, f3, u3, o3, e3, c3, a3, t3);
    return (s3 = n.diffed) && s3(r3), l3;
  }
  function V(n2, t3) {
    if (n2 && 8 == n2.nodeType && n2.data.startsWith("$s")) for (var r3 = 1; n2 = n2.nextSibling; ) {
      if (8 == n2.nodeType) {
        if (n2.data.startsWith("$s")) r3++;
        else if (n2.data.startsWith("/$s") && !--r3) return n2;
      }
      t3 && t3.push(n2);
    }
  }
  function z(n2) {
    n2 && (n2.__c && (n2.__c.__g |= 4), n2.__k && n2.__k.some(z));
  }
  function B(t3, r3, i3) {
    for (var f3 = 0; f3 < i3.length; ) E(i3[f3++], i3[f3++], i3[f3++]);
    n.__c && n.__c(r3, t3), t3.some(function(r4) {
      try {
        t3 = r4.__h, r4.__h = [], t3.some(function(n2) {
          n2.call(r4);
        });
      } catch (t4) {
        n.__e(t4, r4.__v);
      }
    });
  }
  function D(t3, r3, i3, f3, u3, o3, e3, l3, c3, a3) {
    var s3, h3, y3, w4, _3, k3, b2, m3, M2 = i3.props || p, $3 = r3.props, x4 = r3.type;
    if ("svg" == x4 ? u3 = "http://www.w3.org/2000/svg" : "math" == x4 ? u3 = "http://www.w3.org/1998/Math/MathML" : u3 || (u3 = "http://www.w3.org/1999/xhtml"), o3) {
      for (s3 = 0; s3 < o3.length; s3++) if ((_3 = o3[s3]) && (x4 ? _3.localName == x4 : 3 == _3.nodeType)) {
        t3 = _3, o3[s3] = null;
        break;
      }
    }
    if (!t3) {
      if (m3 = a3.ownerDocument || document, !x4) return m3.createTextNode($3);
      t3 = m3.createElementNS(u3, x4, $3.is ? $3 : a3), l3 && (n.__m && n.__m(r3, o3), l3 = false), o3 = null;
    }
    if (x4) {
      if (a3 = "template" == x4 && t3.content || t3, o3 = "textarea" == x4 && null != $3.defaultValue ? null : o3 && d.call(a3.childNodes), !l3 && o3) for (M2 = {}, s3 = 0; s3 < t3.attributes.length; s3++) M2[(_3 = t3.attributes[s3]).name] = _3.value;
      for (s3 in M2) _3 = M2[s3], "dangerouslySetInnerHTML" == s3 ? y3 = _3 : "children" == s3 || s3 in $3 || "value" == s3 && "defaultValue" in $3 || "checked" == s3 && "defaultChecked" in $3 || P(t3, s3, null, _3, u3);
      for (s3 in $3) _3 = $3[s3], "children" == s3 ? w4 = _3 : "dangerouslySetInnerHTML" == s3 ? h3 = _3 : "value" == s3 ? k3 = _3 : "checked" == s3 ? b2 = _3 : l3 && "function" != typeof _3 || M2[s3] === _3 || P(t3, s3, _3, M2[s3], u3);
      h3 ? (l3 || y3 && (h3.__html == y3.__html || h3.__html == t3.innerHTML) || (t3.innerHTML = h3.__html), r3.__k = []) : (y3 && (t3.textContent = ""), ("foreignObject" == x4 || "http://www.w3.org/1998/Math/MathML" == u3 && v.test(x4)) && (u3 = "http://www.w3.org/1999/xhtml"), L(a3, w4, r3, i3, f3, u3, o3, e3, o3 ? o3[0] : i3.__k && S(i3, 0), l3, c3), o3 && o3.some(g)), l3 && "textarea" != x4 || (s3 = "value", "progress" == x4 && null == k3 ? t3.removeAttribute(s3) : null == k3 || k3 === t3[s3] && ("progress" != x4 || k3) || P(t3, s3, k3, M2[s3], u3), s3 = "checked", null != b2 && b2 != t3[s3] && P(t3, s3, b2, M2[s3], u3));
    } else M2 === $3 || l3 && t3.data == $3 || (t3.data = $3);
    return t3;
  }
  function E(t3, r3, i3, f3) {
    try {
      "function" == typeof t3 ? r3 ? r3.__x = t3(r3) || 1 : f3 && (f3 = f3.__c || f3.__e) && (r3 = f3.__x) && (f3.__x = null, "function" == typeof r3 ? r3() : t3(null)) : t3.current = r3;
    } catch (t4) {
      n.__e(t4, i3);
    }
  }
  function F(t3, r3, i3) {
    var f3, u3, o3, e3;
    if (n.unmount && n.unmount(t3), !(f3 = t3.ref) || f3.current && f3.current != t3.__e || E(f3, null, r3, t3), f3 = t3.__c) {
      if (f3.componentWillUnmount) try {
        f3.componentWillUnmount();
      } catch (t4) {
        n.__e(t4, r3);
      }
      f3.__P = f3.__n = null;
    }
    if (f3 = t3.__k) for (e3 = 0; e3 < f3.length; e3++) f3[e3] && F(f3[e3], r3, "function" != typeof t3.type || i3 && !t3.props.__P);
    i3 || ((f3 = t3.__c) && (f3 = f3.__z) && (u3 = V(f3, o3 = [])) && (f3 == t3.__e && o3.some(g), g(u3), g(f3)), g(t3.__e)), t3.__e = t3.__c = t3.__ = null;
  }
  function G(n2, t3, r3) {
    return this.constructor(n2, r3);
  }
  function J(t3, r3) {
    var i3, f3, u3, o3;
    n.__ && n.__(t3, r3), 9 == r3.nodeType && (r3 = r3.documentElement), f3 = (i3 = t3 && 32 & t3.__u) ? null : r3.__k, r3.__k = m($, { children: [t3] }), u3 = [], o3 = [], N(r3, r3.__k, f3 || p, p, r3.namespaceURI, f3 ? null : r3.firstChild ? d.call(r3.childNodes) : null, u3, f3 ? f3.__e : r3.firstChild, i3, o3), B(u3, r3.__k, o3), r3.__k.props.children = null;
  }
  n = { __e: function(n2, t3, r3, i3) {
    for (var f3, o3, e3; t3 = t3.__; ) if ((f3 = t3.__c) && (t3 = f3.__v) && !(1 & f3.__g)) {
      f3.__g |= 4;
      try {
        if ((e3 = (o3 = f3.constructor) && o3.getDerivedStateFromError) && f3.setState(o3.getDerivedStateFromError(n2)), f3.componentDidCatch && (f3.componentDidCatch(n2, i3 || {}), e3 = 1), e3 && 8 & f3.__g) return void (f3.__g |= 2);
      } catch (t4) {
        n2 = t4;
      }
    }
    throw u = 0, n2;
  } }, t = 0, r = function(n2) {
    return null != n2 && n2.constructor === h;
  }, x.prototype.setState = function(n2, t3) {
    var r3 = this.__s;
    r3 && r3 != this.state || (r3 = this.__s = _({}, this.state)), "function" == typeof n2 && (n2 = n2(_({}, r3), this.props)), n2 && (_(r3, n2), this.__v && (t3 && this.__k.push(t3), C(this)));
  }, x.prototype.forceUpdate = function(n2) {
    this.__v && (this.__g |= 4, n2 && this.__h.push(n2), C(this));
  }, x.prototype.render = $, i = [], u = 0, o = function(n2, t3) {
    return n2.__v.__b - t3.__v.__b;
  }, e = Symbol(), l = /(PointerCapture)$|Capture$/i, c = 0, a = {}, s = 0;

  // node_modules/.pnpm/preact@11.3.0/node_modules/preact/hooks/dist/hooks.mjs
  var t2;
  var r2;
  var u2;
  var o2 = Object.is;
  var i2 = 0;
  var f2 = [];
  var c2 = [];
  var e2 = n;
  var a2 = e2.__r;
  var v2 = e2.diffed;
  var l2 = e2.__c;
  var h2 = e2.unmount;
  function m2(n2) {
    var u3 = t2++;
    e2.__h && e2.__h(r2, u3, i2 || n2), i2 = 0;
    var o3 = r2.__H || (r2.__H = { __: [], __h: [] });
    return o3.__[u3] || (o3.__[u3] = {});
  }
  function s2(n2) {
    return i2 = 1, p2(D2, n2);
  }
  function p2(n2, t3, u3) {
    var i3, f3 = m2(2);
    return f3.t = n2, f3.__c || (f3.__ = [u3 ? u3(t3) : D2(void 0, t3), function(n3) {
      var t4 = (f3.__N || f3.__)[0], r3 = f3.t(t4, n3);
      o2(t4, r3) || (f3.__N = [r3, f3.__[1]], f3.__c.setState({}));
    }], f3.__c = r2, r2.__f || (r2.__f = true, r2.shouldComponentUpdate = (i3 = r2.shouldComponentUpdate, function(n3, t4, r3) {
      var u4 = this.__H;
      if (!u4) return true;
      var f4 = false, c3 = this.props != n3;
      if (u4.__.some(function(n4) {
        n4.__N && (f4 = true, o2(n4.__[0], n4.__N[0]) || (c3 = true));
      }), i3) {
        var e3 = i3.call(this, n3, t4, r3);
        return f4 ? e3 || c3 : e3;
      }
      return !f4 || c3;
    }))), f3.__;
  }
  function y2(n2, t3) {
    var u3 = m2(3);
    !e2.__s && C2(u3.__H, t3) && (u3.__P = true, u3.__ = n2, u3.u = t3, r2.__H.__h.push(u3));
  }
  function _2(n2) {
    return i2 = 5, A2(function() {
      return { current: n2 };
    }, []);
  }
  function A2(n2, t3) {
    var r3 = m2(7);
    return C2(r3.__H, t3) && (r3.__ = n2(), r3.__H = t3), r3.__;
  }
  function x2(n2) {
    for (var t3, r3 = [], u3 = function() {
      try {
        z2(t3);
      } catch (u4) {
        n2 ? e2.__e(u4, { __: (t3 = t3.__P) && t3.__v }) : (t3.__c = function() {
          throw u4;
        }, r3.push(t3));
      }
    }; t3 = c2.shift(); ) u3();
    c2 = r3;
  }
  function O2() {
    var n2;
    do {
      for (x2(1); n2 = f2.shift(); ) {
        var t3 = n2.__H;
        if (n2.__P && t3) try {
          t3.__h.some(z2), t3.__h.some(B2), t3.__h = [];
        } catch (r3) {
          t3.__h = [], e2.__e(r3, n2.__v);
        }
      }
    } while (c2.length);
  }
  e2.__k = x2, e2.__r = function(n2) {
    a2 && a2(n2);
    var u3 = n2.__c, o3 = u3.__H;
    o3 && (r2 == u3 ? u3.__h = [] : (o3.__h.some(z2), o3.__h.some(B2)), o3.__h = [], o3.__.some(function(n3) {
      n3.__N && (n3.__ = n3.__N), n3.u = n3.__N = void 0;
    })), r2 = u3, t2 = 0;
  }, e2.diffed = function(n2) {
    v2 && v2(n2);
    var t3 = n2.__c;
    t3 && t3.__H && (t3.__H.__h.length && k2(f2.push(t3)), t3.__H.__.some(function(n3) {
      n3.u && (n3.__H = n3.u);
    })), r2 = null;
  }, e2.__c = function(n2, t3) {
    t3.some(function(n3) {
      try {
        n3.__h.some(z2), n3.__h = n3.__h.filter(function(n4) {
          return !n4.__ || B2(n4);
        });
      } catch (t4) {
        n3.__h = [function() {
          throw t4;
        }];
      }
    }), l2 && l2(n2, t3);
  }, e2.unmount = function(n2) {
    h2 && h2(n2);
    var t3, r3, u3 = n2.__c;
    u3 && u3.__H && (u3.__H.__.some(function(u4) {
      try {
        if (u4.__P && u4.__c) {
          if (void 0 === r3) {
            for (r3 = n2.__; r3 && (!r3.__c || !r3.__c.__P); ) r3 = r3.__;
            r3 = r3 && r3.__c;
          }
          u4.__P = r3, k2(c2.push(u4));
        } else z2(u4);
      } catch (n3) {
        t3 = n3;
      }
    }), u3.__H = void 0, t3 && e2.__e(t3, u3.__v));
  };
  var P2 = "function" == typeof requestAnimationFrame;
  function g2(n2) {
    var t3 = function() {
      clearTimeout(r3), P2 && cancelAnimationFrame(u3), setTimeout(n2);
    }, r3 = setTimeout(t3, 35), u3 = P2 && requestAnimationFrame(t3);
  }
  function k2(n2) {
    1 != n2 && u2 == e2.requestAnimationFrame || ((u2 = e2.requestAnimationFrame) || g2)(O2);
  }
  function z2(n2) {
    var t3 = n2.__c;
    "function" == typeof t3 && (n2.__c = void 0, t3());
  }
  function B2(n2) {
    n2.__c = n2.__();
  }
  function C2(n2, t3) {
    return !n2 || n2.length != t3.length || t3.some(function(t4, r3) {
      return !o2(t4, n2[r3]);
    });
  }
  function D2(n2, t3) {
    return "function" == typeof t3 ? t3(n2) : t3;
  }

  // node_modules/.pnpm/preact@11.3.0/node_modules/preact/compat/dist/compat.mjs
  var w3 = Object.assign;
  var x3 = /^(-|f[lo].*[^se]$|g.{5,}[^ps]$|z|o[pr]|(W.{5})?[lL]i.*(t|mp)$|an|(bo|s).{4}Im|sca|m.{6}[ds]|ta|c.*[st]$|wido|ini|asp|fill|st)/;
  var j3 = Symbol.for("react.forward_ref");
  var P3 = Symbol.for("react.element");
  var $2 = /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image(?!S)|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/;
  var z3 = /[A-Z0-9]/g;
  var H2 = typeof document < "u";
  var Y = function(n2) {
    return /fil|che|rad/.test(n2);
  };
  x.prototype.isReactComponent = true, ["componentWillMount", "componentWillReceiveProps", "componentWillUpdate"].forEach(function(n2) {
    Object.defineProperty(x.prototype, n2, { configurable: true, get: function() {
      return this["UNSAFE_" + n2];
    }, set: function(t3) {
      Object.defineProperty(this, n2, { configurable: true, writable: true, value: t3 });
    } });
  });
  var J2 = n.event;
  n.event = function(n2) {
    return J2 && (n2 = J2(n2)), n2.persist = function() {
    }, n2.isPropagationStopped = function() {
      return this.cancelBubble;
    }, n2.isDefaultPrevented = function() {
      return this.defaultPrevented;
    }, n2.nativeEvent = n2;
  };
  var K2 = { configurable: true, get: function() {
    return this.class;
  } };
  var Q2 = n.vnode;
  n.vnode = function(t3) {
    if ("string" == typeof t3.type) !function(t4) {
      var e4 = t4.props, r4 = t4.type, u3 = {}, i3 = -1 == r4.indexOf("-");
      for (var o3 in e4) {
        var f3 = e4[o3];
        if (!("value" == o3 && "defaultValue" in e4 && null == f3 || H2 && "children" == o3 && "noscript" == r4 || "class" == o3 || "className" == o3)) {
          if ("style" == o3 && f3 && f3.constructor == Object) {
            var l3 = void 0;
            for (var a3 in f3) "number" != typeof f3[a3] || x3.test(a3) || (l3 || (l3 = f3 = w3({}, f3)), f3[a3] += "px");
          } else if ("defaultValue" == o3 && "value" in e4 && null == e4.value) o3 = "value";
          else if ("download" == o3 && true === f3) f3 = "";
          else if ("translate" == o3 && "no" === f3) f3 = false;
          else if ("o" == o3[0] && "n" == o3[1]) {
            var c3 = o3.toLowerCase();
            "ondoubleclick" == c3 ? o3 = "ondblclick" : "onchange" != c3 || "input" != r4 && "textarea" != r4 || Y(e4.type) ? "onfocus" == c3 ? o3 = "onfocusin" : "onblur" == c3 && (o3 = "onfocusout") : c3 = o3 = "oninput", "oninput" == c3 && u3[o3 = c3] && (o3 = "oninputCapture");
          } else i3 && "children" != o3 && $2.test(o3) ? o3 = o3.replace(z3, "-$&").toLowerCase() : null === f3 && (f3 = void 0);
          u3[o3] = f3;
        }
      }
      "select" == r4 && function(t5, e5) {
        var r5 = null != e5.defaultValue ? e5.defaultValue : e5.multiple && Array.isArray(e5.value) ? e5.value : null;
        null != r5 && (e5.value = q(t5.children).forEach(function(n2) {
          n2.props.selected = e5.multiple ? -1 != r5.indexOf(n2.props.value) : r5 == n2.props.value;
        }));
      }(e4, u3), e4.class && !e4.className ? (u3.class = e4.class, Object.defineProperty(u3, "className", K2)) : e4.className && (u3.class = u3.className = e4.className), t4.props = u3;
    }(t3);
    else if ("function" == typeof t3.type && ("ref" in t3.props && "prototype" in t3.type && t3.type.prototype.render && (t3.ref = t3.props.ref, delete t3.props.ref), t3.type.defaultProps)) {
      var e3 = w3({}, t3.props);
      for (var r3 in t3.type.defaultProps) void 0 === e3[r3] && (e3[r3] = t3.type.defaultProps[r3]);
      t3.props = e3;
    }
    t3.ref && !("ref" in t3.props) && Object.defineProperty(t3.props, "ref", { value: t3.ref, configurable: true, writable: true }), t3.$$typeof = P3, Q2 && Q2(t3);
  };
  var en = Symbol.for("pv");

  // renderer/intro/neon-hello.tsx
  var RADIUS = 15.5;
  var HELLO = [[318, 396], [340, 386], [362, 373], [385, 353], [404, 330], [416, 305], [425, 278], [429, 254], [422, 239], [405, 234], [392, 243], [386, 262], [381, 290], [378, 320], [375, 350], [371, 380], [368, 404, 1], [378, 384], [393, 355], [403, 335], [409.6, 328.2], [417.9, 326], [424, 326], [432.2, 328.2], [438.3, 334.2], [440.5, 342.5], [440, 355], [438, 380], [442, 402], [455, 412], [472, 413], [490, 404], [512, 390], [533, 372], [544, 350], [540, 330], [522, 318], [502, 322], [490, 342], [489, 370], [498, 397], [514, 412], [535, 414], [557, 406], [578, 392], [599, 370], [623, 337], [639, 305], [650, 272], [651, 248], [641, 237], [626, 236], [610, 248], [602, 275], [598, 310], [596, 350], [598, 385], [607, 406], [625, 411], [650, 407], [669, 401], [684, 387], [704, 347], [725, 300], [739, 265], [739, 247], [730, 237], [714, 236], [699, 248], [691, 272], [687, 310], [685, 350], [688, 385], [698, 408], [718, 412], [739, 403], [755, 389], [767, 363], [777, 337], [795, 323], [815, 322], [835, 333], [845, 355], [843, 383], [830, 402], [808, 407], [786, 400], [772, 382], [768, 360], [774, 338], [790, 325], [812, 320], [838, 324], [857, 331], [873, 326], [888, 317]].map(([x4, y3, c3]) => c3 ? [x4 - 300, y3 - 410, 2] : [x4 - 300, y3 - 410]);
  var GLYPHS = {
    a: { p: "0 0,22 -42,50 -80,72 -88!,50 -94,28 -86,14 -60,14 -28,28 -4,50 -6,66 -36,74 -88!,72 -40,74 -12,86 0,104 -4", w: 104 },
    b: { p: "0 0,19 -13,39 -60,59 -103,72 -140,74 -162,64 -173,47 -174,28 -162,19 -135,17 -100,17 -60,20 -22,34 0,56 -6,70 -36,66 -70,50 -88,38 -76!,58 -80,78 -84,96 -82", w: 96, hi: true },
    c: { p: "0 0,22 -46,50 -82,68 -80,60 -92,40 -92,22 -74,14 -42,22 -12,42 2,64 0,84 -4", w: 84 },
    d: { p: "0 0,22 -42,50 -80,72 -88!,50 -94,28 -86,14 -60,14 -28,28 -4,50 -6,66 -36,74 -110,78 -172!,76 -110,74 -40,76 -12,86 0,104 -4", w: 104 },
    e: { p: "0 0,20 -10,44 -30,62 -55,64 -76,50 -88,30 -84,17 -62,14 -34,22 -10,40 2,62 2,84 -4", w: 84 },
    f: { p: "0 0,19 -13,39 -60,59 -103,72 -140,74 -162,64 -173,47 -174,30 -162,22 -130,20 -80,20 -10,20 40,22 80!,34 46,48 16,64 0,84 -4", w: 84 },
    g: { p: "0 0,22 -42,50 -80,72 -88!,50 -94,28 -86,14 -60,14 -28,28 -4,50 -6,66 -36,74 -88!,72 -20,66 40,50 76,30 82,18 64,36 30,66 6,94 -4", w: 94 },
    h: { p: "0 0,19 -13,39 -60,59 -103,72 -140,74 -162,64 -173,47 -174,28 -162,19 -135,17 -100,17 -60,17 -22,18 2!,28 -42,42 -74,60 -88,76 -78,80 -50,78 -20,86 0,104 0,120 -4", w: 120 },
    i: { p: "0 0,16 -30,28 -66,32 -88!,28 -50,28 -14,38 0,58 -4", w: 58, extra: ["30 -136,33 -139"] },
    j: { p: "0 0,16 -30,28 -66,32 -88!,30 -40,28 20,20 66,2 80,-12 64,2 30,26 6,50 -4", w: 50, extra: ["30 -136,33 -139"] },
    k: { p: "0 0,19 -13,39 -60,59 -103,72 -140,74 -162,64 -173,47 -174,28 -162,19 -135,17 -100,17 -60,17 -22,18 2!,28 -44,48 -80,70 -80,68 -56,42 -44!,60 -36,70 -14,82 0,104 -4", w: 104 },
    l: { p: "0 0,19 -13,39 -60,59 -103,72 -140,74 -162,64 -173,47 -174,28 -162,19 -135,17 -100,17 -60,20 -25,29 -3,47 3,72 0,92 -5", w: 92 },
    m: { p: "0 0,16 -50,30 -86,42 -72,40 -30,38 0!,46 -46,62 -84,78 -82,84 -52,82 0!,90 -46,106 -84,122 -82,128 -52,126 -16,134 0,152 -4", w: 152 },
    n: { p: "0 0,18 -50,32 -86,44 -72,42 -30,40 0!,48 -46,66 -84,84 -82,92 -52,90 -16,98 0,118 -4", w: 118 },
    o: { p: "0 0,16 -20,26 -56,44 -84,66 -86,80 -62,78 -28,60 -4,40 -2,26 -24,28 -62,46 -86,70 -90,96 -84", w: 96, hi: true },
    p: { p: "0 0,18 -46,32 -90!,28 -40,26 20,24 84!,30 20,40 -40,56 -82,76 -84,86 -60,80 -24,60 -2,40 -4!,62 0,80 0,96 -4", w: 96 },
    q: { p: "0 0,22 -42,50 -80,72 -88!,50 -94,28 -86,14 -60,14 -28,28 -4,50 -6,66 -36,74 -88!,72 -20,72 40,74 82!,84 40,96 6,112 -4", w: 112 },
    r: { p: "0 0,18 -50,32 -92!,46 -78,62 -82!,60 -40,62 -10,74 0,92 -4", w: 92 },
    s: { p: "0 0,22 -46,40 -92!,54 -62,62 -32,54 -8,34 0,20 -8!,40 0,62 0,80 -4", w: 80 },
    t: { p: "0 0,16 -40,30 -100,36 -140!,30 -90,28 -40,30 -10,42 2,64 -4", w: 64, extra: ["8 -92,58 -96"] },
    u: { p: "0 0,14 -30,24 -70,26 -88!,22 -50,24 -14,38 2,56 -6,70 -40,76 -88!,74 -40,76 -10,86 0,104 -4", w: 104 },
    v: { p: "0 0,18 -40,30 -88!,34 -50,44 -12,56 0,68 -30,76 -70,78 -88,84 -80,100 -84", w: 100, hi: true },
    w: { p: "0 0,16 -40,26 -88!,28 -50,38 -10,50 0,62 -30,66 -70!,70 -30,82 -4,96 -20,106 -60,108 -88,114 -80,130 -84", w: 130, hi: true },
    x: { p: "0 0,22 -50,40 -84,58 -84,64 -50,70 -16,84 0,104 -4", w: 104, extra: ["26 -2,52 -44,80 -88"] },
    y: { p: "0 0,14 -30,24 -70,26 -88!,22 -50,24 -14,38 2,56 -6,70 -40,76 -88!,74 -20,68 40,52 76,32 82,20 64,38 30,68 6,94 -4", w: 94 },
    z: { p: "0 0,22 -50,44 -86,66 -86,70 -66,52 -40,36 -30!,60 -26,70 -6,66 30,50 70,34 76,30 58,48 30,74 6,94 -4", w: 94 }
  };
  function parseGlyph(s3, dx) {
    return s3.split(",").map((t3) => {
      const cusp = t3.endsWith("!");
      const [x4, y3] = t3.replace("!", "").trim().split(/\s+/).map(Number);
      return cusp ? [x4 + dx, y3, 1] : [x4 + dx, y3];
    });
  }
  function wordStrokes(word) {
    const clean = word.trim().toLowerCase();
    if (clean === "hello") return [HELLO];
    const strokes = [];
    const extras = [];
    let x4 = 0;
    let cur = [];
    let hi = false;
    const flush = () => {
      if (cur.length > 1) {
        const a3 = cur[0], z4 = cur[cur.length - 1];
        cur.unshift([a3[0] - 34, a3[1] + 10]);
        cur.push([z4[0] + 26, z4[1] - 18]);
        strokes.push(cur);
      }
      cur = [];
      hi = false;
    };
    for (const ch of clean) {
      if (ch === " ") {
        flush();
        x4 += 70;
        continue;
      }
      const g3 = GLYPHS[ch];
      if (!g3) continue;
      let pts = parseGlyph(g3.p, x4);
      if (hi) {
        pts = [[x4, -84], ...pts.slice(1)];
      }
      if (cur.length) pts = pts.slice(1);
      cur.push(...pts);
      for (const e3 of g3.extra || []) extras.push(parseGlyph(e3, x4));
      hi = !!g3.hi;
      x4 += g3.w;
    }
    flush();
    return [...strokes, ...extras];
  }
  function buildPath(strokes) {
    const lines = [];
    let s3 = 0;
    let t3 = 0;
    let last = null;
    for (const ctrl of strokes) {
      const pieces = [];
      const kinds = [];
      let piece = [];
      for (const c3 of ctrl) {
        piece.push([c3[0], c3[1]]);
        if (c3[2] && piece.length > 1) {
          pieces.push(piece);
          kinds.push(c3[2]);
          piece = [[c3[0], c3[1]]];
        }
      }
      if (piece.length > 1) pieces.push(piece);
      if (!pieces.length) continue;
      const line = [];
      if (last) {
        const jump = Math.hypot(pieces[0][0][0] - last.x, pieces[0][0][1] - last.y);
        s3 += 3 * RADIUS;
        t3 += 4 * RADIUS + jump * 0.35;
      }
      pieces.forEach((P4, pi) => {
        const n2 = P4.length;
        const at = (i3) => i3 < 0 ? [2 * P4[0][0] - P4[1][0], 2 * P4[0][1] - P4[1][1]] : i3 >= n2 ? [2 * P4[n2 - 1][0] - P4[n2 - 2][0], 2 * P4[n2 - 1][1] - P4[n2 - 2][1]] : P4[i3];
        for (let i3 = 0; i3 < n2 - 1; i3++) {
          const p0 = at(i3 - 1), p1 = at(i3), p22 = at(i3 + 1), p3 = at(i3 + 2);
          const kt = (a3, b2) => Math.sqrt(Math.max(Math.hypot(b2[0] - a3[0], b2[1] - a3[1]), 1e-3));
          const t1 = kt(p0, p1), t22 = t1 + kt(p1, p22), t32 = t22 + kt(p22, p3);
          const steps = Math.max(2, Math.ceil(Math.hypot(p22[0] - p1[0], p22[1] - p1[1]) / 2.5));
          for (let j4 = i3 === 0 && pi === 0 ? 0 : 1; j4 <= steps; j4++) {
            if (j4 === 0 && i3 === 0 && pi > 0) continue;
            const u3 = t1 + (t22 - t1) * j4 / steps;
            const L2 = (a3, b2, ta, tb) => {
              const f3 = (u3 - ta) / (tb - ta);
              return [a3[0] + (b2[0] - a3[0]) * f3, a3[1] + (b2[1] - a3[1]) * f3];
            };
            const A1 = L2(p0, p1, 0, t1), A22 = L2(p1, p22, t1, t22), A3 = L2(p22, p3, t22, t32);
            const B1 = L2(A1, A22, 0, t22), B22 = L2(A22, A3, t1, t32);
            const q3 = L2(B1, B22, t1, t22);
            line.push({ x: q3[0], y: q3[1], s: 0, t: 0, k: 0, kr: 0, brk: j4 === steps && i3 === n2 - 2 && pi < pieces.length - 1 ? kinds[pi] : 0 });
          }
        }
      });
      for (let it = 0; it < 6; it++) {
        const px = line.map((v3) => v3.x), py = line.map((v3) => v3.y);
        for (let i3 = 1; i3 < line.length - 1; i3++) {
          if (line[i3].brk) continue;
          line[i3].x = px[i3] * 0.5 + (px[i3 - 1] + px[i3 + 1]) * 0.25;
          line[i3].y = py[i3] * 0.5 + (py[i3 - 1] + py[i3 + 1]) * 0.25;
        }
      }
      const span = Math.max(2, Math.round(1.2 * RADIUS / 2.5));
      for (let i3 = 0; i3 < line.length; i3++) {
        let a3 = i3, c3 = i3;
        while (a3 > 0 && i3 - a3 < span && !line[a3 - 1].brk) a3--;
        while (c3 < line.length - 1 && c3 - i3 < span && !line[c3].brk) c3++;
        if (c3 - a3 < 2) continue;
        const p3 = line[a3], q3 = line[Math.min(a3 + 1, c3)], r3 = line[Math.max(c3 - 1, a3)], w4 = line[c3];
        const ux = q3.x - p3.x, uy = q3.y - p3.y, vx = w4.x - r3.x, vy = w4.y - r3.y;
        let len = 0;
        for (let j4 = a3; j4 < c3; j4++) len += Math.hypot(line[j4 + 1].x - line[j4].x, line[j4 + 1].y - line[j4].y);
        if (len < 1e-6) continue;
        line[i3].k = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) / len;
      }
      for (let i3 = 1; i3 < line.length - 1; i3++) {
        const a3 = line[i3 - 1], b2 = line[i3], c3 = line[i3 + 1];
        if (b2.brk) continue;
        const ux = b2.x - a3.x, uy = b2.y - a3.y, vx = c3.x - b2.x, vy = c3.y - b2.y;
        const len = (Math.hypot(ux, uy) + Math.hypot(vx, vy)) / 2;
        if (len > 1e-6) b2.kr = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) / len;
      }
      for (let i3 = 1; i3 < line.length - 1; i3++) {
        const a3 = line[i3 - 1], b2 = line[i3], c3 = line[i3 + 1];
        const ux = b2.x - a3.x, uy = b2.y - a3.y, vx = c3.x - b2.x, vy = c3.y - b2.y;
        const corner = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
        const tight = Math.abs(b2.k) * RADIUS > 0.95 && Math.abs(b2.k) >= Math.abs(a3.k) && Math.abs(b2.k) >= Math.abs(c3.k);
        if (!b2.brk && !a3.brk && (corner > 0.6 || tight)) b2.brk = 1;
      }
      for (let i3 = 0; i3 < line.length; i3++) {
        if (i3 > 0) {
          const ds = Math.hypot(line[i3].x - line[i3 - 1].x, line[i3].y - line[i3 - 1].y);
          s3 += ds;
          t3 += ds * (1 + 1.1 * Math.min(Math.abs(line[i3].k) * RADIUS, 1.5));
          if (line[i3 - 1].brk) t3 += 1.4 * RADIUS;
        }
        line[i3].s = s3;
        line[i3].t = t3;
      }
      lines.push(line);
      last = line[line.length - 1];
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l3 of lines) for (const v3 of l3) {
      x0 = Math.min(x0, v3.x);
      y0 = Math.min(y0, v3.y);
      x1 = Math.max(x1, v3.x);
      y1 = Math.max(y1, v3.y);
    }
    if (!lines.length) [x0, y0, x1, y1] = [0, -88, 96, 0];
    return { lines, length: s3, time: t3, box: [x0 - RADIUS, y0 - RADIUS, x1 + RADIUS, y1 + RADIUS] };
  }
  var SEG_FLOATS = 24;
  function segmentData(path) {
    const out = [];
    for (const l3 of path.lines) {
      const open = l3[l3.length - 1].s - l3[0].s > 2.5 * RADIUS ? 1 : 0;
      let r0 = 0;
      for (let i3 = 0; i3 < l3.length - 1; i3++) {
        if (i3 > 0 && l3[i3].brk) r0 = i3;
        let r1 = i3 + 1;
        while (r1 < l3.length - 1 && !l3[r1].brk) r1++;
        const a3 = l3[i3], b2 = l3[i3 + 1];
        const capA = i3 === 0 || a3.brk === 1;
        const capB = i3 + 1 === l3.length - 1 || b2.brk > 0;
        const p3 = capA ? a3 : a3.brk ? { x: 2 * a3.x - b2.x, y: 2 * a3.y - b2.y } : l3[i3 - 1];
        const n2 = capB ? b2 : l3[i3 + 2];
        const s0 = l3[r0], s1 = l3[r1];
        const f0 = r0 === 0 ? open : s0.brk === 2 ? 2 : 3;
        const f1 = r1 === l3.length - 1 ? open : s1.brk === 2 ? 2 : 3;
        const flags = (capA ? 1 : 0) + (capB ? 2 : 0) + (b2.brk === 1 ? 4 : 0);
        out.push(a3.x, a3.y, b2.x, b2.y, p3.x, p3.y, n2.x, n2.y, a3.s, b2.s, flags, (a3.k + b2.k) / 2);
        out.push(s0.s, s1.s, f0, f1, s0.x, s0.y, s1.x, s1.y);
        out.push(Math.abs(a3.kr) > Math.abs(b2.kr) ? a3.kr : b2.kr, 0, 0, 0);
      }
    }
    return new Float32Array(out);
  }
  function arcAt(path, t3) {
    if (t3 <= 0) return 0;
    if (t3 >= path.time) return path.length;
    let prev = null;
    for (const l3 of path.lines) {
      if (prev && t3 < l3[0].t) return prev.s;
      let lo = 0, hi = l3.length - 1;
      if (t3 > l3[hi].t) {
        prev = l3[hi];
        continue;
      }
      while (hi - lo > 1) {
        const m3 = lo + hi >> 1;
        if (l3[m3].t < t3) lo = m3;
        else hi = m3;
      }
      const a3 = l3[lo], b2 = l3[hi];
      return a3.s + (b2.s - a3.s) * (t3 - a3.t) / Math.max(b2.t - a3.t, 1e-6);
    }
    return path.length;
  }
  function pointAt(path, s3) {
    for (const l4 of path.lines) {
      if (s3 > l4[l4.length - 1].s) continue;
      let lo = 0, hi = l4.length - 1;
      while (hi - lo > 1) {
        const m3 = lo + hi >> 1;
        if (l4[m3].s < s3) lo = m3;
        else hi = m3;
      }
      const a3 = l4[lo], b2 = l4[hi];
      const f3 = Math.min(1, Math.max(0, (s3 - a3.s) / Math.max(b2.s - a3.s, 1e-6)));
      return [a3.x + (b2.x - a3.x) * f3, a3.y + (b2.y - a3.y) * f3];
    }
    const l3 = path.lines[path.lines.length - 1];
    return [l3[l3.length - 1].x, l3[l3.length - 1].y];
  }
  var NEON_HELLO_COLORS = ["#ffffff", "#f4f4f5", "#e4e4e7", "#d4d4d8", "#c0c0c0", "#ffffff", "#a1a1aa", "#c0c0c0", "#fafafa", "#e5e5e5", "#d4d4d8", "#b8b8c0", "#ffffff", "#ebebef", "#c0c0c0", "#9ca3af"];
  var FRAME_NEAR = [[3.024, 3.024, 3.024], [1.617, 1.617, 1.702], [1.007, 1.007, 1.007], [1.282, 1.282, 1.352], [2.263, 2.263, 2.332], [0.719, 0.719, 0.791], [3.024, 3.024, 3.024], [1.007, 1.007, 1.007], [1.617, 1.617, 1.702], [1.282, 1.282, 1.352], [3.024, 3.024, 3.024], [0.921, 0.921, 1.007], [1.007, 1.007, 1.007], [2.831, 2.831, 2.831], [1.282, 1.282, 1.352], [0.719, 0.719, 0.791]];
  var FRAME_FAR = [[2.016, 2.016, 2.016], [1.078, 1.078, 1.134], [0.671, 0.671, 0.671], [0.854, 0.854, 0.901], [1.509, 1.509, 1.555], [0.479, 0.479, 0.527], [2.016, 2.016, 2.016], [0.671, 0.671, 0.671], [1.078, 1.078, 1.134], [0.854, 0.854, 0.901], [2.016, 2.016, 2.016], [0.614, 0.614, 0.671], [0.671, 0.671, 0.671], [1.887, 1.887, 1.887], [0.854, 0.854, 0.901], [0.479, 0.479, 0.527]];
  var FRAME_PROFILE = [3.3614, 5.07, 1.3328, 24, 0.1, 63];
  var FRAME_REF_AREA = 736 * 414;
  var NEON_HELLO_FRAME = ["#ffffff", "#e4e4e7", "#c0c0c0", "#d4d4d8", "#f4f4f5", "#a1a1aa", "#ffffff", "#c0c0c0", "#e4e4e7", "#d4d4d8", "#ffffff", "#b8b8c0", "#c0c0c0", "#fafafa", "#d4d4d8", "#a1a1aa"];
  var GLOW = [0.18, 0.2, 0.11];
  var LEAD = 0.4;
  var WRITE = 3.6;
  var HOLD = 4.3;
  var ERASE = 1.4;
  var REST = 0.3;
  var STILL = 0.55;
  var FLOW = 0.045;
  function timeline(path, hello) {
    const write = WRITE * Math.min(2.6, Math.max(0.45, Math.pow(path.time / hello.time, 0.75)));
    const loop = LEAD + write + HOLD + ERASE + REST;
    return { write, loop, still: LEAD + write + HOLD * STILL };
  }
  var QUAD_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;
  var SEG_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aAB;
layout(location = 2) in vec4 aPN;
layout(location = 3) in vec4 aS;
layout(location = 4) in vec4 aRun;
layout(location = 5) in vec4 aRunP;
layout(location = 6) in vec4 aKr;
uniform vec2 uRes;
uniform vec3 uMap;
uniform vec2 uWin;
uniform float uR;
uniform float uPx;
uniform vec3 uStops[32];
uniform float uNStops;
uniform vec2 uGrad;
uniform vec4 uEnds;
flat out vec4 vAB;
flat out vec4 vE;
flat out vec2 vF;
flat out vec3 vRun;
flat out float vSoftA;
flat out float vSoftB;
flat out float vKr;
flat out vec4 vN;
flat out vec2 vCap;
flat out vec3 vColA;
flat out vec3 vColB;
flat out float vK;

vec3 stop(float i) { return uStops[int(mod(i, uNStops))]; }
vec3 grad(float s) {
  float f = fract(s * uGrad.x - uGrad.y) * uNStops;
  float i = floor(f), u = f - i;
  vec3 a = stop(i - 1.0 + uNStops), b = stop(i), c = stop(i + 1.0), d = stop(i + 2.0);
  vec3 col = b + 0.5 * u * (c - a + u * (2.0 * a - 5.0 * b + 4.0 * c - d + u * (3.0 * (b - c) + d - a)));
  return max(col, 0.0);
}

void main() {
  vec2 A = aAB.xy, B = aAB.zw;
  float sA = aS.x, sB = aS.y;
  float capA = mod(aS.z, 2.0), capB = mod(floor(aS.z / 2.0 + 0.01), 2.0);
  vSoftB = floor(aS.z / 4.0 + 0.01);
  if (sB <= uWin.x || sA >= uWin.y || uWin.y <= uWin.x) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 d0 = aAB.zw - aAB.xy;
  if (sA < uWin.x) { A = aAB.xy + d0 * (uWin.x - aS.x) / (aS.y - aS.x); sA = uWin.x; capA = 1.0; }
  if (sB > uWin.y) { B = aAB.xy + d0 * (uWin.y - aS.x) / (aS.y - aS.x); sB = uWin.y; capB = 1.0; vSoftB = 0.0; }
  vec2 t = normalize(d0);
  vec2 tp = capA > 0.5 ? t : normalize(aAB.xy - aPN.xy);
  vec2 tn = capB > 0.5 ? t : normalize(aPN.zw - aAB.zw);
  vec2 nA = normalize(tp + t), nB = normalize(t + tn);
  float m = uR + 2.0 * uPx;
  float eA = capA > 0.5 ? m : min(m, m * abs(tp.x * t.y - tp.y * t.x) / max(1.0 + dot(tp, t), 0.05) + uPx);
  float eB = capB > 0.5 ? m : min(m, m * abs(t.x * tn.y - t.y * tn.x) / max(1.0 + dot(t, tn), 0.05) + uPx);
  vec2 n = vec2(-t.y, t.x);
  vec2 P = (aCorner.x < 0.0 ? A - t * eA : B + t * eB) + n * aCorner.y * m;
  vAB = vec4(A, B);
  vN = vec4(nA, nB);
  vCap = vec2(capA, capB);
  vColA = grad(sA);
  vColB = grad(sB);
  vec2 E0 = aRunP.xy, E1 = aRunP.zw;
  float f0 = aRun.z > 1.5 ? 0.0 : aRun.z, f1 = aRun.w > 2.5 ? 0.0 : min(aRun.w, 1.0), s0 = aRun.x, s1 = aRun.y;
  float cusp = (aRun.z > 1.5 && sA - aRun.x < 2.0 * uR) || (aRun.w > 1.5 && aRun.y - sB < 2.0 * uR) ? 1.0 : 0.0;
  vK = aS.w * (1.0 - cusp);
  vRun = vec3(sA, sB, aRun.z > 1.5 && aRun.z < 2.5 && uWin.x <= aRun.x ? aRun.x : -1.0);
  vSoftA = aRun.z > 2.5 && uWin.x <= aRun.x && sA - aRun.x < 0.5 ? 1.0 : 0.0;
  if (uWin.x > s0) { E0 = uEnds.xy; f0 = 1.0; s0 = uWin.x; }
  if (uWin.y < s1) { E1 = uEnds.zw; f1 = 1.0; s1 = uWin.y; }
  vE = vec4(E0, E1);
  vKr = aKr.x;
  vF = vec2(f0 * step(sA - s0, 2.5 * uR), f1 * step(s1 - sB, 2.5 * uR));
  vec2 dev = P * uMap.x + uMap.yz;
  gl_Position = vec4(dev.x / uRes.x * 2.0 - 1.0, 1.0 - dev.y / uRes.y * 2.0, 0.0, 1.0);
}
`;
  var SEG_FRAG = `#version 300 es
precision highp float;
flat in vec4 vAB;
flat in vec4 vN;
flat in vec2 vCap;
flat in vec3 vColA;
flat in vec3 vColB;
flat in float vK;
flat in vec4 vE;
flat in vec2 vF;
flat in vec3 vRun;
flat in float vSoftA;
flat in float vSoftB;
flat in float vKr;
uniform float uR;
uniform float uPx;
uniform vec2 uRes;
uniform vec3 uMap;
uniform vec4 uShade;
out vec4 o;
void main() {
  vec2 p = (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uMap.yz) / uMap.x;
  vec2 A = vAB.xy, B = vAB.zw;
  if (vCap.x < 0.5 && dot(p - A, vN.xy) < 0.0) discard;
  if (vCap.y < 0.5 && dot(p - B, vN.zw) >= 0.0) discard;
  vec2 ab = B - A;
  float l2 = dot(ab, ab);
  float u = l2 > 1e-8 ? clamp(dot(p - A, ab) / l2, 0.0, 1.0) : 0.0;
  vec2 q = A + ab * u;
  float d = length(p - q);
  float cov = clamp((uR - d) / uPx + 0.5, 0.0, 1.0);
  float inner = (ab.x * (p.y - A.y) - ab.y * (p.x - A.x)) * vKr;
  if (inner > 0.0 && abs(vKr) * uR > 1.05) cov *= 1.0 - smoothstep(0.8, 1.0, d * abs(vKr));
  if (cov <= 0.0) discard;
  float r = min(d / uR, 1.0);
  vec3 C = mix(vColA, vColB, u);
  float limb = 1.0 + uShade.y * r * r;
  float bend = (vSoftB > 0.5 && dot(p - B, ab) > 0.0) || (vSoftA > 0.5 && dot(p - A, ab) < 0.0) ? 0.25 : 1.0;
  float rim = exp(-pow((r - 0.9) / 0.085, 2.0)) * bend;
  vec3 L = C * (uShade.x * limb) + (C * 0.6 + 0.25) * rim * uShade.z;
  float side = (ab.x * (p.y - A.y) - ab.y * (p.x - A.x)) / max(sqrt(l2), 1e-6) / uR * sign(vK);
  float curl = smoothstep(0.03, 0.065, abs(vK));
  float hot = curl * smoothstep(0.4, 0.85, side) * exp(-pow((r - 0.86) / 0.13, 2.0)) * (1.0 - smoothstep(0.95, 1.05, abs(vKr) * uR));
  L += (C * 0.5 + 0.6) * hot * uShade.w;
  float de = 1e9;
  if (vF.x > 0.5) de = length(p - vE.xy);
  if (vF.y > 0.5) de = min(de, length(p - vE.zw));
  float face = clamp((uR - de) / uPx + 0.5, 0.0, 1.0);
  if (face > 0.0) {
    float rr = min(de / uR, 1.0);
    vec3 F = C * uShade.x * (0.5 + 0.62 * smoothstep(0.4, 0.97, rr)) + (C * 0.6 + 0.3) * exp(-pow((rr - 0.91) / 0.07, 2.0)) * uShade.z * 1.3;
    L = mix(L, F, face);
  }
  if (vRun.z >= 0.0) L *= smoothstep(0.0, 1.4 * uR, mix(vRun.x, vRun.y, u) - vRun.z);
  o = vec4(L * cov, cov);
}
`;
  var SPARK_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
uniform vec2 uRes;
uniform vec3 uMap;
uniform vec3 uSpark;
out vec2 vQ;
void main() {
  vQ = aCorner;
  vec2 dev = (uSpark.xy + aCorner * uSpark.z) * uMap.x + uMap.yz;
  gl_Position = vec4(dev.x / uRes.x * 2.0 - 1.0, 1.0 - dev.y / uRes.y * 2.0, 0.0, 1.0);
}
`;
  var SPARK_FRAG = `#version 300 es
precision highp float;
in vec2 vQ;
uniform vec4 uSparkCol;
out vec4 o;
void main() {
  float r2 = dot(vQ, vQ) * 6.0;
  o = vec4((uSparkCol.rgb * 0.7 + 0.8) * uSparkCol.a * exp(-r2), 0.0);
}
`;
  var DOWN_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy * 2.0 * uTexel;
  vec2 h = uTexel;
  vec4 s = texture(uTex, uv) * 4.0;
  s += texture(uTex, uv - h) + texture(uTex, uv + h);
  s += texture(uTex, uv + vec2(h.x, -h.y)) + texture(uTex, uv - vec2(h.x, -h.y));
  o = s / 8.0;
}
`;
  var UP_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uSelf;
uniform vec2 uTexel;
uniform vec2 uOut;
uniform float uW;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 h = uTexel * 0.5;
  vec4 s = texture(uTex, uv + vec2(-h.x * 2.0, 0.0)) + texture(uTex, uv + vec2(h.x * 2.0, 0.0));
  s += texture(uTex, uv + vec2(0.0, -h.y * 2.0)) + texture(uTex, uv + vec2(0.0, h.y * 2.0));
  s += (texture(uTex, uv + vec2(-h.x, h.y)) + texture(uTex, uv + vec2(h.x, h.y))) * 2.0;
  s += (texture(uTex, uv + vec2(-h.x, -h.y)) + texture(uTex, uv + vec2(h.x, -h.y))) * 2.0;
  o = s / 12.0 + texture(uSelf, uv) * uW;
}
`;
  var COMP_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uBody;
uniform sampler2D uGlow;
uniform vec2 uRes;
uniform vec2 uGlowTexel;
uniform vec4 uBox;
uniform vec3 uNear[16];
uniform vec3 uFar[16];
uniform vec4 uProf;
uniform vec2 uProf2;
uniform float uRot;
uniform vec3 uGain;
uniform vec4 uPointer;
uniform float uSeed;
out vec4 o;
const float GLOW_ON_GLASS = 0.7;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 nearAt(float i) { return uNear[int(mod(i, 16.0))]; }
vec3 farAt(float i) { return uFar[int(mod(i, 16.0))]; }
vec4 crw(float u) {
  float u2 = u * u, u3 = u2 * u;
  return vec4(-0.5 * u3 + u2 - 0.5 * u, 1.5 * u3 - 2.5 * u2 + 1.0, -1.5 * u3 + 2.0 * u2 + 0.5 * u, 0.5 * u3 - 0.5 * u2);
}
vec3 edge(float p, float d) {
  float f = mod(p, 4.0) * 4.0;
  float i = floor(f);
  vec4 w = crw(f - i);
  vec3 nr = nearAt(i + 15.0) * w.x + nearAt(i) * w.y + nearAt(i + 1.0) * w.z + nearAt(i + 2.0) * w.w;
  vec3 fr = farAt(i + 15.0) * w.x + farAt(i) * w.y + farAt(i + 1.0) * w.z + farAt(i + 2.0) * w.w;
  return nr * uProf.x * exp(-d / uProf.y) + fr * (uProf.z * exp(-d / uProf.w) + uProf2.x * exp(-d / uProf2.y));
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = fc / uRes;
  vec4 body = texture(uBody, uv);
  vec3 light = body.rgb * uGain.z;
  vec2 h = uGlowTexel * 0.5;
  vec3 g = texture(uGlow, uv + vec2(-h.x * 2.0, 0.0)).rgb + texture(uGlow, uv + vec2(h.x * 2.0, 0.0)).rgb;
  g += texture(uGlow, uv + vec2(0.0, -h.y * 2.0)).rgb + texture(uGlow, uv + vec2(0.0, h.y * 2.0)).rgb;
  g += (texture(uGlow, uv + vec2(-h.x, h.y)).rgb + texture(uGlow, uv + vec2(h.x, h.y)).rgb) * 2.0;
  g += (texture(uGlow, uv + vec2(-h.x, -h.y)).rgb + texture(uGlow, uv + vec2(h.x, -h.y)).rgb) * 2.0;
  light += g / 12.0 * uGain.y * uGain.z * (1.0 - GLOW_ON_GLASS * min(body.a, 1.0));

  if (uBox.w > 0.5) {
    float W = uBox.x, H = uBox.y;
    float x = fc.x / uBox.z, y = (uRes.y - fc.y) / uBox.z;
    vec3 f = edge(x / W + uRot, y) + edge(1.0 + y / H + uRot, W - x)
           + edge(3.0 - x / W + uRot, H - y) + edge(4.0 - y / H + uRot, x);
    vec2 dp = vec2(x, y) - uPointer.xy;
    float near = exp(-dot(dp, dp) / (uPointer.w * uPointer.w));
    light += f * uGain.x * (1.0 + 1.1 * uPointer.z * near);
  }
  vec3 col = 1.0 - exp(-max(light, 0.0));
  col += (hash(fc + uSeed) - 0.5) * (2.0 / 255.0);
  col = clamp(col, 0.0, 1.0);
  // Transparent backdrop: the glow carries its own alpha, so the desktop shows through.
  float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 1.0);
  o = vec4(col, alpha);
}
`;
  function compile(gl, type, src) {
    const s3 = gl.createShader(type);
    gl.shaderSource(s3, src);
    gl.compileShader(s3);
    if (!gl.getShaderParameter(s3, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(s3));
    }
    return s3;
  }
  function program(gl, vert, frag) {
    const prog = gl.createProgram();
    const vs = compile(gl, gl.VERTEX_SHADER, vert);
    const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    const cache = {};
    return { prog, u: (n2) => n2 in cache ? cache[n2] : cache[n2] = gl.getUniformLocation(prog, n2) };
  }
  function readColor(css, ctx) {
    const hex = css.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i);
    if (hex) {
      const h3 = hex[1].length === 3 ? hex[1].replace(/./g, "$&$&") : hex[1];
      return [parseInt(h3.slice(0, 2), 16) / 255, parseInt(h3.slice(2, 4), 16) / 255, parseInt(h3.slice(4, 6), 16) / 255];
    }
    if (!ctx) return [1, 1, 1];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const p3 = ctx.getImageData(0, 0, 1, 1).data;
    return [p3[0] / 255, p3[1] / 255, p3[2] / 255];
  }
  var toLight = (c3) => -Math.log(1 - Math.min(c3, 0.985));
  function step(s3, target, dt, omega) {
    const f3 = 1 + 2 * dt * omega;
    const oo = omega * omega;
    const det = 1 / (f3 + dt * dt * oo);
    const x4 = (f3 * s3.x + dt * s3.v + dt * dt * oo * target) * det;
    s3.v = (s3.v + dt * oo * (target - s3.x)) * det;
    s3.x = x4;
  }
  var smooth = (a3, b2, x4) => {
    const t3 = Math.min(1, Math.max(0, (x4 - a3) / (b2 - a3)));
    return t3 * t3 * (3 - 2 * t3);
  };
  function placeWord(path, w4, h3, scale) {
    const [x0, y0, x1, y1] = path.box;
    const bw = x1 - x0, bh = y1 - y0;
    const k3 = Math.min(scale * w4 / bw, 0.6 * h3 / bh);
    return { k: k3, ox: w4 / 2 - (x0 + x1) / 2 * k3, oy: 0.478 * h3 - (y0 + y1) / 2 * k3 };
  }
  function NeonHello({
    word = "hello",
    colors = NEON_HELLO_COLORS,
    frame = true,
    speed = 1,
    loop = true,
    interactive = true,
    scale = 0.76,
    children,
    label,
    className,
    style,
    onPointerMove,
    onPointerLeave,
    ...props
  }) {
    const rootRef = _2(null);
    const canvasRef = _2(null);
    const [fallback, setFallback] = s2(false);
    const pointer = _2({ x: 0, y: 0, on: 0 });
    const kick = _2(() => {
    });
    const colorKey = colors.join(",");
    const frameKey = Array.isArray(frame) ? frame.join(",") : String(frame);
    const path = A2(() => buildPath(wordStrokes(word)), [word]);
    y2(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, alpha: true, antialias: false });
      if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) {
        setFallback(true);
        return;
      }
      const seg = program(gl, SEG_VERT, SEG_FRAG);
      const spark = program(gl, SPARK_VERT, SPARK_FRAG);
      const down = program(gl, QUAD_VERT, DOWN_FRAG);
      const up = program(gl, QUAD_VERT, UP_FRAG);
      const comp = program(gl, QUAD_VERT, COMP_FRAG);
      if (!seg || !spark || !down || !up || !comp) {
        setFallback(true);
        return;
      }
      const tri = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, tri);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const triVao = gl.createVertexArray();
      gl.bindVertexArray(triVao);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const segs = segmentData(path);
      const nSeg = segs.length / SEG_FLOATS;
      const inst = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.bufferData(gl.ARRAY_BUFFER, segs, gl.STATIC_DRAW);
      const segVao = gl.createVertexArray();
      gl.bindVertexArray(segVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      for (let i3 = 0; i3 < 6; i3++) {
        gl.enableVertexAttribArray(1 + i3);
        gl.vertexAttribPointer(1 + i3, 4, gl.FLOAT, false, SEG_FLOATS * 4, i3 * 16);
        gl.vertexAttribDivisor(1 + i3, 1);
      }
      const sparkVao = gl.createVertexArray();
      gl.bindVertexArray(sparkVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      const probe = document.createElement("canvas");
      probe.width = probe.height = 1;
      const ctx = probe.getContext("2d", { willReadFrequently: true });
      const list = (colors.length ? colors : NEON_HELLO_COLORS).slice(0, 32);
      const stops = new Float32Array(96);
      list.forEach((c3, i3) => readColor(c3, ctx).forEach((v3, k3) => stops[i3 * 3 + k3] = toLight(v3)));
      const nStops = list.length;
      const stopAt = (f3) => {
        const x4 = (f3 % 1 + 1) % 1 * nStops;
        const i3 = Math.floor(x4), u3 = x4 - i3;
        const g3 = (j4, k3) => stops[((i3 + j4) % nStops + nStops) % nStops * 3 + k3];
        return [0, 1, 2].map((k3) => {
          const a3 = g3(-1, k3), b2 = g3(0, k3), c3 = g3(1, k3), d3 = g3(2, k3);
          return Math.max(0, b2 + 0.5 * u3 * (c3 - a3 + u3 * (2 * a3 - 5 * b2 + 4 * c3 - d3 + u3 * (3 * (b2 - c3) + d3 - a3))));
        });
      };
      const near = new Float32Array(48);
      const far = new Float32Array(48);
      if (Array.isArray(frame)) {
        const fl = frame.length ? frame : NEON_HELLO_FRAME;
        for (let i3 = 0; i3 < 16; i3++) {
          const f3 = i3 / 16 * fl.length;
          const a3 = readColor(fl[Math.floor(f3) % fl.length], ctx), b2 = readColor(fl[(Math.floor(f3) + 1) % fl.length], ctx);
          for (let k3 = 0; k3 < 3; k3++) {
            const v3 = toLight(a3[k3] + (b2[k3] - a3[k3]) * (f3 - Math.floor(f3)));
            near[i3 * 3 + k3] = v3 * 0.72;
            far[i3 * 3 + k3] = v3 * 0.48;
          }
        }
      } else {
        FRAME_NEAR.forEach((c3, i3) => near.set(c3, i3 * 3));
        FRAME_FAR.forEach((c3, i3) => far.set(c3, i3 * 3));
      }
      const hello = word.trim().toLowerCase() === "hello" ? path : buildPath([HELLO]);
      const tl = timeline(path, hello);
      const cycles = Math.max(1, Math.round(path.length / hello.length)) / Math.max(path.length, 1);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const moving = !reduce && speed > 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const halfFloat = gl.RGBA16F;
      const makeTarget = (w4, h3) => {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, halfFloat, w4, h3, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { tex, fb, w: w4, h: h3 };
      };
      const freeTarget = (t3) => {
        gl.deleteTexture(t3.tex);
        gl.deleteFramebuffer(t3.fb);
      };
      let body = null;
      let downs = [];
      let ups = [];
      let cw = 0, ch = 0, W = 1, H3 = 1;
      const resize = () => {
        const r3 = canvas.getBoundingClientRect();
        W = Math.max(1, r3.width);
        H3 = Math.max(1, r3.height);
        const nw = Math.max(1, Math.round(W * dpr));
        const nh = Math.max(1, Math.round(H3 * dpr));
        if (nw !== cw || nh !== ch || !body) {
          cw = nw;
          ch = nh;
          canvas.width = cw;
          canvas.height = ch;
          if (body) freeTarget(body);
          downs.forEach(freeTarget);
          ups.forEach(freeTarget);
          body = makeTarget(cw, ch);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            setFallback(true);
            return;
          }
          downs = [];
          ups = [];
          let w4 = cw, h3 = ch;
          while (downs.length < 8 && (downs.length === 0 || Math.min(w4, h3) > 12)) {
            w4 = Math.max(1, Math.ceil(w4 / 2));
            h3 = Math.max(1, Math.ceil(h3 / 2));
            downs.push(makeTarget(w4, h3));
            ups.push(makeTarget(w4, h3));
          }
        }
        kick.current();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);
      resize();
      const levelWeight = (texel, rDev) => {
        const x4 = Math.log2(texel / rDev);
        return GLOW[0] * Math.exp(-((x4 + 1.2) ** 2) / 1.2) + GLOW[1] * Math.exp(-((x4 - 1.4) ** 2) / 1.6) + GLOW[2] * Math.exp(-((x4 - 3.4) ** 2) / 1.5);
      };
      const render = {
        draw(t3, hover, px, py) {
          if (!body) return;
          const place = placeWord(path, W, H3, scale);
          const k3 = place.k * dpr;
          const rDev = RADIUS * k3;
          const lt = loop ? (t3 % tl.loop + tl.loop) % tl.loop : Math.min(t3, tl.still + 1e6);
          const w0 = LEAD, w1 = LEAD + tl.write, e0 = w1 + HOLD, e1 = e0 + ERASE;
          const pace = (x4) => x4 * 0.65 + 0.35 * x4 * x4 * (3 - 2 * x4);
          const wu = Math.min(1, Math.max(0, (lt - w0) / tl.write));
          const eu = loop ? Math.min(1, Math.max(0, (lt - e0) / ERASE)) : 0;
          const head = arcAt(path, pace(wu) * path.time);
          const tail = arcAt(path, eu * eu * (3 - 2 * eu) * path.time);
          const amount = smooth(0, 2.5 * RADIUS, head - tail);
          const flow = FLOW * (t3 - tl.still);
          const writing = wu > 0 && wu < 1;
          const erasing = eu > 0 && eu < 1;
          gl.bindFramebuffer(gl.FRAMEBUFFER, body.fb);
          gl.viewport(0, 0, cw, ch);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          if (head > tail && nSeg > 0) {
            gl.useProgram(seg.prog);
            gl.uniform2f(seg.u("uRes"), cw, ch);
            gl.uniform3f(seg.u("uMap"), k3, place.ox * dpr, place.oy * dpr);
            gl.uniform2f(seg.u("uWin"), tail, head);
            gl.uniform1f(seg.u("uR"), RADIUS);
            gl.uniform1f(seg.u("uPx"), 1 / k3);
            gl.uniform3fv(seg.u("uStops"), stops);
            gl.uniform1f(seg.u("uNStops"), nStops);
            gl.uniform2f(seg.u("uGrad"), cycles, flow);
            const tp = pointAt(path, tail), hp = pointAt(path, head);
            gl.uniform4f(seg.u("uEnds"), tp[0], tp[1], hp[0], hp[1]);
            gl.uniform4f(seg.u("uShade"), 0.82, 0.32, 0.55, 1.3);
            gl.bindVertexArray(segVao);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nSeg);
            const sp = writing ? smooth(0, 0.08, wu) * smooth(1, 0.94, wu) : erasing ? 0.6 * smooth(0, 0.1, eu) * smooth(1, 0.85, eu) : 0;
            if (sp > 1e-3) {
              const at = writing ? head : tail;
              const [sx, sy] = pointAt(path, at);
              const c3 = stopAt(at * cycles - flow);
              gl.useProgram(spark.prog);
              gl.uniform2f(spark.u("uRes"), cw, ch);
              gl.uniform3f(spark.u("uMap"), k3, place.ox * dpr, place.oy * dpr);
              gl.uniform3f(spark.u("uSpark"), sx, sy, RADIUS * 2.2);
              gl.uniform4f(spark.u("uSparkCol"), c3[0], c3[1], c3[2], 1.1 * sp);
              gl.bindVertexArray(sparkVao);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            }
          }
          gl.disable(gl.BLEND);
          gl.bindVertexArray(triVao);
          gl.useProgram(down.prog);
          let src = body;
          for (const d3 of downs) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, d3.fb);
            gl.viewport(0, 0, d3.w, d3.h);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, src.tex);
            gl.uniform1i(down.u("uTex"), 0);
            gl.uniform2f(down.u("uTexel"), 1 / src.w, 1 / src.h);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            src = d3;
          }
          gl.useProgram(up.prog);
          const n2 = downs.length;
          let acc = downs[n2 - 1];
          const top = Math.max(levelWeight(2 ** n2, rDev), 1e-4);
          for (let i3 = n2 - 2; i3 >= 0; i3--) {
            const d3 = downs[i3], o3 = ups[i3];
            gl.bindFramebuffer(gl.FRAMEBUFFER, o3.fb);
            gl.viewport(0, 0, o3.w, o3.h);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, acc.tex);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, d3.tex);
            gl.uniform1i(up.u("uTex"), 0);
            gl.uniform1i(up.u("uSelf"), 1);
            gl.uniform2f(up.u("uTexel"), 1 / acc.w, 1 / acc.h);
            gl.uniform2f(up.u("uOut"), o3.w, o3.h);
            gl.uniform1f(up.u("uW"), levelWeight(2 ** (i3 + 1), rDev) / top);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            acc = o3;
          }
          const pulse0 = w1 + 0.05;
          const pt = loop ? ((lt - pulse0) % tl.loop + tl.loop) % tl.loop : lt - pulse0;
          const pulse = pt > 0 ? 0.55 * (1 - Math.exp(-pt / 0.07)) * Math.exp(-pt / 0.75) : 0;
          const ph = 2 * Math.PI * (t3 - tl.still) / tl.loop;
          const breathe = 1 + 0.12 * Math.sin(2 * ph) + pulse;
          const bloom = 1 + 0.18 * Math.sin(3 * ph + 0.6) - 0.18 * Math.sin(0.6);
          const fk = Math.sqrt(W * H3 / FRAME_REF_AREA);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, cw, ch);
          gl.useProgram(comp.prog);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, body.tex);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, acc.tex);
          gl.uniform1i(comp.u("uBody"), 0);
          gl.uniform1i(comp.u("uGlow"), 1);
          gl.uniform2f(comp.u("uRes"), cw, ch);
          gl.uniform2f(comp.u("uGlowTexel"), 1 / acc.w, 1 / acc.h);
          gl.uniform4f(comp.u("uBox"), W, H3, dpr, frame === false ? 0 : 1);
          gl.uniform3fv(comp.u("uNear"), near);
          gl.uniform3fv(comp.u("uFar"), far);
          const P4 = FRAME_PROFILE;
          gl.uniform4f(comp.u("uProf"), P4[0], P4[1] * fk, P4[2], P4[3] * fk);
          gl.uniform2f(comp.u("uProf2"), P4[4], P4[5] * fk);
          gl.uniform1f(comp.u("uRot"), 4 * (t3 - tl.still) / tl.loop);
          gl.uniform3f(comp.u("uGain"), breathe, bloom * top, amount);
          gl.uniform4f(comp.u("uPointer"), px, py, hover, 0.28 * Math.min(W, H3));
          gl.uniform1f(comp.u("uSeed"), moving ? Math.floor(t3 * 30) % 97 : 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindVertexArray(null);
        }
      };
      const hoverS = { x: 0, v: 0 };
      const pxS = { x: 0, v: 0 };
      const pyS = { x: 0, v: 0 };
      let raf = 0;
      let visible = true;
      let last = -1;
      let clock = moving ? 0 : tl.still;
      const start = performance.now();
      const io = new IntersectionObserver(([e3]) => {
        visible = e3.isIntersecting;
        if (visible && !raf) raf = requestAnimationFrame(frameFn);
      });
      io.observe(canvas);
      function frameFn(now) {
        raf = 0;
        const dt = last < 0 ? 0 : Math.min(Math.max(now - last, 0) / 1e3, 1 / 20);
        last = now;
        if (moving) clock = (now - start) / 1e3 * speed;
        const p3 = pointer.current;
        const on = interactive ? p3.on : 0;
        if (hoverS.x < 0.01 && on) {
          pxS.x = p3.x;
          pyS.x = p3.y;
        }
        step(hoverS, on, dt, 5);
        step(pxS, p3.x, dt, 9);
        step(pyS, p3.y, dt, 9);
        render.draw(clock, Math.max(hoverS.x, 0), pxS.x, pyS.x);
        const settled = Math.abs(hoverS.x - on) + Math.abs(hoverS.v) + Math.abs(pxS.v) + Math.abs(pyS.v) < 1e-4;
        if (visible && (moving || !settled)) raf = requestAnimationFrame(frameFn);
      }
      kick.current = () => {
        if (visible && !raf) raf = requestAnimationFrame(frameFn);
      };
      raf = requestAnimationFrame(frameFn);
      const lost = (e3) => {
        e3.preventDefault();
        setFallback(true);
      };
      canvas.addEventListener("webglcontextlost", lost);
      return () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        kick.current = () => {
        };
        canvas.removeEventListener("webglcontextlost", lost);
        if (body) freeTarget(body);
        downs.forEach(freeTarget);
        ups.forEach(freeTarget);
        for (const p3 of [seg, spark, down, up, comp]) gl.deleteProgram(p3.prog);
        for (const b2 of [tri, quad, inst]) gl.deleteBuffer(b2);
        for (const v3 of [triVao, segVao, sparkVao]) gl.deleteVertexArray(v3);
      };
    }, [path, colorKey, frameKey, speed, loop, interactive, scale, fallback]);
    const track = (e3) => {
      const r3 = rootRef.current?.getBoundingClientRect();
      if (!r3) return;
      pointer.current.x = e3.clientX - r3.left;
      pointer.current.y = e3.clientY - r3.top;
      pointer.current.on = 1;
      kick.current();
    };
    return /* @__PURE__ */ k(
      "div",
      {
        ref: rootRef,
        role: "img",
        "aria-label": label ?? word,
        className: className ? `neon-hello-root ${className}` : "neon-hello-root",
        style: { position: "relative", overflow: "hidden", background: "transparent", ...style },
        onPointerMove: (e3) => {
          if (interactive) track(e3);
          onPointerMove?.(e3);
        },
        onPointerLeave: (e3) => {
          pointer.current.on = 0;
          kick.current();
          onPointerLeave?.(e3);
        },
        ...props
      },
      /* @__PURE__ */ k("style", null, `:where(.neon-hello-root){width:100%;height:100%}`),
      fallback ? /* @__PURE__ */ k(Fallback, { path, colors, frame, loop, speed }) : /* @__PURE__ */ k(
        "canvas",
        {
          ref: canvasRef,
          "aria-hidden": "true",
          style: { position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", pointerEvents: "none" }
        }
      ),
      children ? /* @__PURE__ */ k(
        "div",
        {
          style: {
            position: "absolute",
            left: 0,
            right: 0,
            bottom: "12%",
            display: "flex",
            justifyContent: "center",
            pointerEvents: "none"
          }
        },
        /* @__PURE__ */ k("div", { style: { pointerEvents: "auto" } }, children)
      ) : null
    );
  }
  function Fallback({
    path,
    colors,
    frame,
    loop,
    speed
  }) {
    const hello = A2(() => buildPath([HELLO]), []);
    const tl = timeline(path, hello);
    const dur = tl.loop / Math.max(speed, 0.01);
    const list = colors.length ? colors : NEON_HELLO_COLORS;
    const fl = Array.isArray(frame) ? frame.length ? frame : NEON_HELLO_FRAME : NEON_HELLO_FRAME;
    const [x0, y0, x1, y1] = path.box;
    const pad = RADIUS * 2.5;
    const pieces = [];
    for (const l3 of path.lines) {
      let i3 = 0;
      while (i3 < l3.length - 1) {
        let j4 = i3 + 1;
        while (j4 < l3.length - 1 && l3[j4].s - l3[i3].s < RADIUS * 3 && !l3[j4].brk) j4++;
        const pts = l3.slice(i3, j4 + 1);
        const mid = (pts[0].s + pts[pts.length - 1].s) / 2;
        const c3 = list[Math.floor(mid / path.length * list.length) % list.length];
        pieces.push({
          d: "M" + pts.map((p3) => `${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`).join("L"),
          len: pts[pts.length - 1].s - pts[0].s + 1,
          s0: pts[0].t,
          s1: pts[pts.length - 1].t,
          c: c3
        });
        i3 = j4;
      }
    }
    const pct = (sec) => (sec / tl.loop * 100).toFixed(2);
    const css = pieces.map((p3, i3) => {
      const a3 = LEAD + p3.s0 / path.time * tl.write;
      const b2 = LEAD + p3.s1 / path.time * tl.write;
      const e3 = LEAD + tl.write + HOLD;
      return loop ? `@keyframes neon-hello-w${i3}{0%,${pct(a3)}%{stroke-dashoffset:${p3.len.toFixed(1)};opacity:1}${pct(Math.max(b2, a3 + 0.01))}%,${pct(e3)}%{stroke-dashoffset:0;opacity:1}${pct(e3 + ERASE)}%,100%{stroke-dashoffset:0;opacity:0}}` : `@keyframes neon-hello-w${i3}{0%,${pct(a3)}%{stroke-dashoffset:${p3.len.toFixed(1)}}${pct(Math.max(b2, a3 + 0.01))}%,100%{stroke-dashoffset:0}}`;
    }).join("");
    const strip = (side, cols) => {
      const along = side === "top" || side === "bottom" ? "90deg" : "180deg";
      const inward = { top: "180deg", bottom: "0deg", left: "90deg", right: "270deg" }[side];
      const fade = `linear-gradient(${inward}, #000 0%, rgba(0,0,0,0.7) 3%, rgba(0,0,0,0.34) 12%, rgba(0,0,0,0.13) 28%, transparent 60%)`;
      const base = {
        position: "absolute",
        backgroundImage: `linear-gradient(${along}, ${cols.join(", ")})`,
        WebkitMaskImage: fade,
        maskImage: fade,
        mixBlendMode: "screen"
      };
      if (side === "top") return { ...base, left: 0, right: 0, top: 0, height: "60%" };
      if (side === "bottom") return { ...base, left: 0, right: 0, bottom: 0, height: "60%" };
      if (side === "left") return { ...base, top: 0, bottom: 0, left: 0, width: "60%" };
      return { ...base, top: 0, bottom: 0, right: 0, width: "60%" };
    };
    const q3 = Math.floor(fl.length / 4);
    const seq = (a3, b2, rev = false) => {
      const out = [];
      for (let i3 = a3; i3 <= b2; i3++) out.push(fl[i3 % fl.length]);
      return rev ? out.reverse() : out;
    };
    const pieceEls = pieces.map((p3, i3) => /* @__PURE__ */ k(
      "path",
      {
        key: i3,
        d: p3.d,
        stroke: p3.c,
        strokeDasharray: `${p3.len.toFixed(1)} ${(p3.len + 999).toFixed(0)}`,
        className: "neon-hello-piece",
        style: { animation: speed > 0 ? `neon-hello-w${i3} ${dur}s linear ${loop ? "infinite" : "1 forwards"}` : void 0 }
      }
    ));
    return /* @__PURE__ */ k($, null, frame !== false ? /* @__PURE__ */ k("div", { "aria-hidden": "true", className: "neon-hello-frame", style: { position: "absolute", inset: 0 } }, /* @__PURE__ */ k("div", { style: strip("top", seq(0, q3)) }), /* @__PURE__ */ k("div", { style: strip("right", seq(q3, 2 * q3)) }), /* @__PURE__ */ k("div", { style: strip("bottom", seq(2 * q3, 3 * q3, true)) }), /* @__PURE__ */ k("div", { style: strip("left", seq(3 * q3, 4 * q3, true)) }), /* @__PURE__ */ k("div", { style: { position: "absolute", inset: 0, boxShadow: "inset 0 0 3px 1px rgba(255,255,255,0.75), inset 0 0 14px 2px rgba(255,255,255,0.18)" } })) : null, /* @__PURE__ */ k(
      "svg",
      {
        "aria-hidden": "true",
        viewBox: `${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`,
        style: { position: "absolute", left: "14%", width: "72%", top: "18%", height: "60%", overflow: "visible" },
        fill: "none",
        strokeLinecap: "round",
        strokeLinejoin: "round"
      },
      /* @__PURE__ */ k("defs", null, /* @__PURE__ */ k("filter", { id: "neon-hello-glow", x: "-20%", y: "-40%", width: "140%", height: "180%" }, /* @__PURE__ */ k("feGaussianBlur", { stdDeviation: RADIUS * 0.9 }))),
      /* @__PURE__ */ k("g", { strokeWidth: RADIUS * 2.6, filter: "url(#neon-hello-glow)", opacity: 0.85 }, pieceEls),
      /* @__PURE__ */ k("g", { strokeWidth: RADIUS * 2, opacity: 0.92, style: { mixBlendMode: "screen" } }, pieceEls)
    ), /* @__PURE__ */ k("style", null, css + `@keyframes neon-hello-breathe{from{opacity:.82}to{opacity:1}}.neon-hello-frame{animation:neon-hello-breathe ${(dur / 2).toFixed(2)}s ease-in-out infinite alternate}@media (prefers-reduced-motion:reduce){.neon-hello-frame,.neon-hello-piece{animation:none!important;stroke-dashoffset:0!important;opacity:1!important}}`));
  }

  // renderer/intro/index.tsx
  var INTRO_ID = "akra-intro";
  var AUTO_DISMISS_MS = 9e3;
  var isOverlay = () => window.__AKRA_INTRO_OVERLAY === true;
  function mountIntro() {
    const overlay = isOverlay();
    if (!overlay && !window.electronAPI) return;
    if (new URLSearchParams(location.search).get("nointro") === "1") return;
    if (document.getElementById(INTRO_ID)) return;
    const host = document.createElement("div");
    host.id = INTRO_ID;
    host.setAttribute("role", "presentation");
    host.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483647",
      "background:transparent",
      "opacity:1",
      "cursor:pointer"
    ].join(";");
    let closed = false;
    let timer = 0;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      J(null, host);
      host.remove();
      if (overlay) window.close();
    };
    const sideGlow = (side) => ({
      position: "absolute",
      top: "20%",
      bottom: "20%",
      [side]: "10%",
      width: "16%",
      backgroundImage: side === "left" ? "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.16) 38%, rgba(228,228,231,0.10) 68%, rgba(192,192,192,0) 100%)" : "linear-gradient(270deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.16) 38%, rgba(228,228,231,0.10) 68%, rgba(192,192,192,0) 100%)",
      WebkitMaskImage: "linear-gradient(180deg, transparent 0%, #000 20%, #000 80%, transparent 100%)",
      maskImage: "linear-gradient(180deg, transparent 0%, #000 20%, #000 80%, transparent 100%)",
      pointerEvents: "none"
    });
    const enterButton = k(
      "button",
      {
        type: "button",
        style: {
          font: '600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          letterSpacing: "0.16em",
          textTransform: "uppercase",
          color: "#ffffff",
          background: "rgba(255,255,255,0.08)",
          border: "1px solid rgba(255,255,255,0.45)",
          borderRadius: "999px",
          padding: "13px 26px",
          cursor: "pointer"
        },
        onClick: (event) => {
          event.stopPropagation();
          close();
        }
      },
      "Enter Zivai"
    );
    J(
      k(
        "div",
        {
          className: "zivai-hero",
          style: { position: "relative", width: "100%", height: "100%", overflow: "hidden" }
        },
        [
          k("div", { key: "glow-left", "aria-hidden": "true", className: "zivai-hero-glow", style: sideGlow("left") }),
          k("div", { key: "glow-right", "aria-hidden": "true", className: "zivai-hero-glow", style: sideGlow("right") }),
          k(NeonHello, {
            word: "zivai",
            colors: [
              "#ffffff",
              "#f4f4f5",
              "#e4e4e7",
              "#d4d4d8",
              "#c0c0c0",
              "#ffffff",
              "#a1a1aa",
              "#c0c0c0"
            ],
            frame: false,
            scale: 0.72,
            speed: 1,
            loop: false,
            interactive: true,
            label: "zivai",
            children: enterButton
          })
        ]
      ),
      host
    );
    document.body.appendChild(host);
    host.addEventListener("click", close);
    const onKey = (event) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey, { once: true });
    timer = window.setTimeout(close, AUTO_DISMISS_MS);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountIntro, { once: true });
  } else {
    mountIntro();
  }
})();
