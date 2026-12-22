"use strict";
(() => {
  // ../OpenMausBot/node_modules/.pnpm/preact@10.29.8/node_modules/preact/dist/preact.module.js
  var n;
  var l;
  var u;
  var t;
  var i;
  var r;
  var o;
  var e;
  var f;
  var c;
  var a;
  var s;
  var h;
  var p;
  var v;
  var y;
  var d = {};
  var w = [];
  var _ = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i;
  var g = Array.isArray;
  function m(n2, l3) {
    for (var u3 in l3) n2[u3] = l3[u3];
    return n2;
  }
  function b(n2) {
    n2 && n2.parentNode && n2.parentNode.removeChild(n2);
  }
  function k(l3, u3, t3) {
    var i3, r3, o3, e3 = {};
    for (o3 in u3) "key" == o3 ? i3 = u3[o3] : "ref" == o3 ? r3 = u3[o3] : e3[o3] = u3[o3];
    if (arguments.length > 2 && (e3.children = arguments.length > 3 ? n.call(arguments, 2) : t3), "function" == typeof l3 && null != l3.defaultProps) for (o3 in l3.defaultProps) void 0 === e3[o3] && (e3[o3] = l3.defaultProps[o3]);
    return x(l3, e3, i3, r3, null);
  }
  function x(n2, t3, i3, r3, o3) {
    var e3 = { type: n2, props: t3, key: i3, ref: r3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: null == o3 ? ++u : o3, __i: -1, __u: 0 };
    return null == o3 && null != l.vnode && l.vnode(e3), e3;
  }
  function S(n2) {
    return n2.children;
  }
  function C(n2, l3) {
    this.props = n2, this.context = l3;
  }
  function $(n2, l3) {
    if (null == l3) return n2.__ ? $(n2.__, n2.__i + 1) : null;
    for (var u3; l3 < n2.__k.length; l3++) if (null != (u3 = n2.__k[l3]) && null != u3.__e) return u3.__e;
    return "function" == typeof n2.type ? $(n2) : null;
  }
  function I(n2) {
    if (n2.__P && n2.__d) {
      var u3 = n2.__v, t3 = u3.__e, i3 = [], r3 = [], o3 = m({}, u3);
      o3.__v = u3.__v + 1, l.vnode && l.vnode(o3), q(n2.__P, o3, u3, n2.__n, n2.__P.namespaceURI, 32 & u3.__u ? [t3] : null, i3, null == t3 ? $(u3) : t3, !!(32 & u3.__u), r3), o3.__v = u3.__v, o3.__.__k[o3.__i] = o3, D(i3, o3, r3), u3.__e = u3.__ = null, o3.__e != t3 && P(o3);
    }
  }
  function P(n2) {
    if (null != (n2 = n2.__) && null != n2.__c) return n2.__e = n2.__c.base = null, n2.__k.some(function(l3) {
      if (null != l3 && null != l3.__e) return n2.__e = n2.__c.base = l3.__e;
    }), P(n2);
  }
  function A(n2) {
    (!n2.__d && (n2.__d = true) && i.push(n2) && !H.__r++ || r != l.debounceRendering) && ((r = l.debounceRendering) || o)(H);
  }
  function H() {
    try {
      for (var n2, l3 = 1; i.length; ) i.length > l3 && i.sort(e), n2 = i.shift(), l3 = i.length, I(n2);
    } finally {
      i.length = H.__r = 0;
    }
  }
  function L(n2, l3, u3, t3, i3, r3, o3, e3, f3, c3, a3) {
    var s3, h3, p3, v3, y3, _3, g4 = t3 && t3.__k || w, m3 = l3.length;
    for (f3 = T(u3, l3, g4, f3, m3), s3 = 0; s3 < m3; s3++) null != (p3 = u3.__k[s3]) && (h3 = -1 != p3.__i && g4[p3.__i] || d, p3.__i = s3, _3 = q(n2, p3, h3, i3, r3, o3, e3, f3, c3, a3), v3 = p3.__e, p3.ref && h3.ref != p3.ref && (h3.ref && J(h3.ref, null, p3), a3.push(p3.ref, p3.__c || v3, p3)), null == y3 && null != v3 && (y3 = v3), 4 & p3.__u ? (f3 = j(p3, f3, n2), h3.__e && (h3.__e = null)) : "function" == typeof p3.type && void 0 !== _3 ? f3 = _3 : v3 && (f3 = v3.nextSibling), p3.__u &= -7);
    return u3.__e = y3, f3;
  }
  function T(n2, l3, u3, t3, i3) {
    var r3, o3, e3, f3, c3, a3 = u3.length, s3 = a3, h3 = 0;
    for (n2.__k = new Array(i3), r3 = 0; r3 < i3; r3++) null != (o3 = l3[r3]) && "boolean" != typeof o3 && "function" != typeof o3 ? ("string" == typeof o3 || "number" == typeof o3 || "bigint" == typeof o3 || o3.constructor == String ? o3 = n2.__k[r3] = x(null, o3, null, null, null) : g(o3) ? o3 = n2.__k[r3] = x(S, { children: o3 }, null, null, null) : void 0 === o3.constructor && o3.__b > 0 ? o3 = n2.__k[r3] = x(o3.type, o3.props, o3.key, o3.ref ? o3.ref : null, o3.__v) : n2.__k[r3] = o3, f3 = r3 + h3, o3.__ = n2, o3.__b = n2.__b + 1, e3 = null, -1 != (c3 = o3.__i = O(o3, u3, f3, s3)) && (s3--, (e3 = u3[c3]) && (e3.__u |= 2)), null == e3 || null == e3.__v ? (-1 == c3 && (i3 > a3 ? h3-- : i3 < a3 && h3++), "function" != typeof o3.type && (o3.__u |= 4)) : c3 != f3 && (c3 == f3 - 1 ? h3-- : c3 == f3 + 1 ? h3++ : (c3 > f3 ? h3-- : h3++, o3.__u |= 4))) : n2.__k[r3] = null;
    if (s3) for (r3 = 0; r3 < a3; r3++) null != (e3 = u3[r3]) && 0 == (2 & e3.__u) && (e3.__e == t3 && (t3 = $(e3)), K(e3, e3));
    return t3;
  }
  function j(n2, l3, u3) {
    var t3, i3;
    if ("function" == typeof n2.type) {
      for (t3 = n2.__k, i3 = 0; t3 && i3 < t3.length; i3++) t3[i3] && (t3[i3].__ = n2, l3 = j(t3[i3], l3, u3));
      return l3;
    }
    n2.__e != l3 && (l3 && n2.type && !l3.parentNode && (l3 = $(n2)), l3 = u3.insertBefore(n2.__e, l3 || null));
    do {
      l3 = l3 && l3.nextSibling;
    } while (null != l3 && 8 == l3.nodeType);
    return l3;
  }
  function F(n2, l3) {
    return l3 = l3 || [], null == n2 || "boolean" == typeof n2 || (g(n2) ? n2.some(function(n3) {
      F(n3, l3);
    }) : l3.push(n2)), l3;
  }
  function O(n2, l3, u3, t3) {
    var i3, r3, o3, e3 = n2.key, f3 = n2.type, c3 = l3[u3], a3 = null != c3 && 0 == (2 & c3.__u);
    if (null === c3 && null == e3 || a3 && e3 == c3.key && f3 == c3.type) return u3;
    if (t3 > (a3 ? 1 : 0)) {
      for (i3 = u3 - 1, r3 = u3 + 1; i3 >= 0 || r3 < l3.length; ) if (null != (c3 = l3[o3 = i3 >= 0 ? i3-- : r3++]) && 0 == (2 & c3.__u) && e3 == c3.key && f3 == c3.type) return o3;
    }
    return -1;
  }
  function z(n2, l3, u3) {
    "-" == l3[0] ? n2.setProperty(l3, null == u3 ? "" : u3) : n2[l3] = null == u3 ? "" : "number" != typeof u3 || _.test(l3) ? u3 : u3 + "px";
  }
  function N(n2, l3, u3, t3, i3) {
    var r3, o3;
    n: if ("style" == l3) if ("string" == typeof u3) n2.style.cssText = u3;
    else {
      if ("string" == typeof t3 && (n2.style.cssText = t3 = ""), t3) for (l3 in t3) u3 && l3 in u3 || z(n2.style, l3, "");
      if (u3) for (l3 in u3) t3 && u3[l3] == t3[l3] || z(n2.style, l3, u3[l3]);
    }
    else if ("o" == l3[0] && "n" == l3[1]) r3 = l3 != (l3 = l3.replace(s, "$1")), o3 = l3.toLowerCase(), l3 = o3 in n2 || "onFocusOut" == l3 || "onFocusIn" == l3 ? o3.slice(2) : l3.slice(2), n2.l || (n2.l = {}), n2.l[l3 + r3] = u3, u3 ? t3 ? u3[a] = t3[a] : (u3[a] = h, n2.addEventListener(l3, r3 ? v : p, r3)) : n2.removeEventListener(l3, r3 ? v : p, r3);
    else {
      if ("http://www.w3.org/2000/svg" == i3) l3 = l3.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
      else if ("width" != l3 && "height" != l3 && "href" != l3 && "list" != l3 && "form" != l3 && "tabIndex" != l3 && "download" != l3 && "rowSpan" != l3 && "colSpan" != l3 && "role" != l3 && "popover" != l3 && l3 in n2) try {
        n2[l3] = null == u3 ? "" : u3;
        break n;
      } catch (n3) {
      }
      "function" == typeof u3 || (null == u3 || false === u3 && "-" != l3[4] ? n2.removeAttribute(l3) : n2.setAttribute(l3, "popover" == l3 && 1 == u3 ? "" : u3));
    }
  }
  function V(n2) {
    return function(u3) {
      if (this.l) {
        var t3 = this.l[u3.type + n2];
        if (null == u3[c]) u3[c] = h++;
        else if (u3[c] < t3[a]) return;
        return t3(l.event ? l.event(u3) : u3);
      }
    };
  }
  function q(n2, u3, t3, i3, r3, o3, e3, f3, c3, a3) {
    var s3, h3, p3, v3, y3, d3, _3, k3, x3, M3, I2, P4, A4, H3, T4, j4, F3 = u3.type;
    if (void 0 !== u3.constructor) return null;
    128 & t3.__u && (c3 = !!(32 & t3.__u), o3 = [f3 = u3.__e = t3.__e]), (s3 = l.__b) && s3(u3);
    n: if ("function" == typeof F3) {
      h3 = e3.length;
      try {
        if (x3 = u3.props, M3 = F3.prototype && F3.prototype.render, I2 = (s3 = F3.contextType) && i3[s3.__c], P4 = s3 ? I2 ? I2.props.value : s3.__ : i3, t3.__c ? k3 = (p3 = u3.__c = t3.__c).__ = p3.__E : (M3 ? u3.__c = p3 = new F3(x3, P4) : (u3.__c = p3 = new C(x3, P4), p3.constructor = F3, p3.render = Q), I2 && I2.sub(p3), p3.state || (p3.state = {}), p3.__n = i3, v3 = p3.__d = true, p3.__h = [], p3._sb = []), M3 && null == p3.__s && (p3.__s = p3.state), M3 && null != F3.getDerivedStateFromProps && (p3.__s == p3.state && (p3.__s = m({}, p3.__s)), m(p3.__s, F3.getDerivedStateFromProps(x3, p3.__s))), y3 = p3.props, d3 = p3.state, p3.__v = u3, v3) M3 && null == F3.getDerivedStateFromProps && null != p3.componentWillMount && p3.componentWillMount(), M3 && null != p3.componentDidMount && p3.__h.push(p3.componentDidMount);
        else {
          if (M3 && null == F3.getDerivedStateFromProps && x3 !== y3 && null != p3.componentWillReceiveProps && p3.componentWillReceiveProps(x3, P4), u3.__v == t3.__v || !p3.__e && null != p3.shouldComponentUpdate && false === p3.shouldComponentUpdate(x3, p3.__s, P4)) {
            u3.__v != t3.__v && (p3.props = x3, p3.state = p3.__s, p3.__d = false), u3.__e = t3.__e, u3.__k = t3.__k, u3.__k.some(function(n3) {
              n3 && (n3.__ = u3);
            }), w.push.apply(p3.__h, p3._sb), p3._sb = [], p3.__h.length && e3.push(p3), f3 = $(t3);
            break n;
          }
          null != p3.componentWillUpdate && p3.componentWillUpdate(x3, p3.__s, P4), M3 && null != p3.componentDidUpdate && p3.__h.push(function() {
            p3.componentDidUpdate(y3, d3, _3);
          });
        }
        if (p3.context = P4, p3.props = x3, p3.__P = n2, p3.__e = false, A4 = l.__r, H3 = 0, M3) p3.state = p3.__s, p3.__d = false, A4 && A4(u3), s3 = p3.render(p3.props, p3.state, p3.context), w.push.apply(p3.__h, p3._sb), p3._sb = [];
        else do {
          p3.__d = false, A4 && A4(u3), s3 = p3.render(p3.props, p3.state, p3.context), p3.state = p3.__s;
        } while (p3.__d && ++H3 < 25);
        p3.state = p3.__s, null != p3.getChildContext && (i3 = m(m({}, i3), p3.getChildContext())), M3 && !v3 && null != p3.getSnapshotBeforeUpdate && (_3 = p3.getSnapshotBeforeUpdate(y3, d3)), T4 = null != s3 && s3.type === S && null == s3.key ? E(s3.props.children) : s3, f3 = L(n2, g(T4) ? T4 : [T4], u3, t3, i3, r3, o3, e3, f3, c3, a3), p3.base = u3.__e, u3.__u &= -161, p3.__h.length && e3.push(p3), k3 && (p3.__E = p3.__ = null);
      } catch (n3) {
        if (e3.length = h3, u3.__v = null, c3 || null != o3) {
          if (n3.then) {
            for (u3.__u |= c3 ? 160 : 128; f3 && 8 == f3.nodeType && f3.nextSibling; ) f3 = f3.nextSibling;
            null != o3 && (o3[o3.indexOf(f3)] = null), u3.__e = f3;
          } else if (null != o3) for (j4 = o3.length; j4--; ) b(o3[j4]);
        } else u3.__e = t3.__e;
        null == u3.__k && (u3.__k = t3.__k || []), n3.then || B(u3), l.__e(n3, u3, t3);
      }
    } else null == o3 && u3.__v == t3.__v ? (u3.__k = t3.__k, u3.__e = t3.__e) : f3 = u3.__e = G(t3.__e, u3, t3, i3, r3, o3, e3, c3, a3);
    return (s3 = l.diffed) && s3(u3), 128 & u3.__u ? void 0 : f3;
  }
  function B(n2) {
    n2 && (n2.__c && (n2.__c.__e = true), n2.__k && n2.__k.some(B));
  }
  function D(n2, u3, t3) {
    for (var i3 = 0; i3 < t3.length; i3++) J(t3[i3], t3[++i3], t3[++i3]);
    l.__c && l.__c(u3, n2), n2.some(function(u4) {
      try {
        n2 = u4.__h, u4.__h = [], n2.some(function(n3) {
          n3.call(u4);
        });
      } catch (n3) {
        l.__e(n3, u4.__v);
      }
    });
  }
  function E(n2) {
    return "object" != typeof n2 || null == n2 || n2.__b > 0 ? n2 : g(n2) ? n2.map(E) : void 0 !== n2.constructor ? null : m({}, n2);
  }
  function G(u3, t3, i3, r3, o3, e3, f3, c3, a3) {
    var s3, h3, p3, v3, y3, w3, _3, m3 = i3.props || d, k3 = t3.props, x3 = t3.type;
    if ("svg" == x3 ? o3 = "http://www.w3.org/2000/svg" : "math" == x3 ? o3 = "http://www.w3.org/1998/Math/MathML" : o3 || (o3 = "http://www.w3.org/1999/xhtml"), null != e3) {
      for (s3 = 0; s3 < e3.length; s3++) if ((y3 = e3[s3]) && "setAttribute" in y3 == !!x3 && (x3 ? y3.localName == x3 : 3 == y3.nodeType)) {
        u3 = y3, e3[s3] = null;
        break;
      }
    }
    if (null == u3) {
      if (null == x3) return document.createTextNode(k3);
      u3 = document.createElementNS(o3, x3, k3.is && k3), c3 && (l.__m && l.__m(t3, e3), c3 = false), e3 = null;
    }
    if (null == x3) m3 === k3 || c3 && u3.data == k3 || (u3.data = k3);
    else {
      if (e3 = "textarea" == x3 && null != k3.defaultValue ? null : e3 && n.call(u3.childNodes), !c3 && null != e3) for (m3 = {}, s3 = 0; s3 < u3.attributes.length; s3++) m3[(y3 = u3.attributes[s3]).name] = y3.value;
      for (s3 in m3) y3 = m3[s3], "dangerouslySetInnerHTML" == s3 ? p3 = y3 : "children" == s3 || s3 in k3 || "value" == s3 && "defaultValue" in k3 || "checked" == s3 && "defaultChecked" in k3 || N(u3, s3, null, y3, o3);
      for (s3 in k3) y3 = k3[s3], "children" == s3 ? v3 = y3 : "dangerouslySetInnerHTML" == s3 ? h3 = y3 : "value" == s3 ? w3 = y3 : "checked" == s3 ? _3 = y3 : c3 && "function" != typeof y3 || m3[s3] === y3 || N(u3, s3, y3, m3[s3], o3);
      if (h3) c3 || p3 && (h3.__html == p3.__html || h3.__html == u3.innerHTML) || (u3.innerHTML = h3.__html), t3.__k = [];
      else if (p3 && (u3.innerHTML = ""), L("template" == t3.type ? u3.content : u3, g(v3) ? v3 : [v3], t3, i3, r3, "foreignObject" == x3 ? "http://www.w3.org/1999/xhtml" : o3, e3, f3, e3 ? e3[0] : i3.__k && $(i3, 0), c3, a3), null != e3) for (s3 = e3.length; s3--; ) b(e3[s3]);
      c3 && "textarea" != x3 || (s3 = "value", "progress" == x3 && null == w3 ? u3.removeAttribute("value") : null != w3 && (w3 !== u3[s3] || "progress" == x3 && !w3 || "option" == x3 && w3 != m3[s3]) && N(u3, s3, w3, m3[s3], o3), s3 = "checked", null != _3 && _3 != u3[s3] && N(u3, s3, _3, m3[s3], o3));
    }
    return u3;
  }
  function J(n2, u3, t3) {
    try {
      if ("function" == typeof n2) {
        var i3 = "function" == typeof n2.__u;
        i3 && n2.__u(), i3 && null == u3 || (n2.__u = n2(u3));
      } else n2.current = u3;
    } catch (n3) {
      l.__e(n3, t3);
    }
  }
  function K(n2, u3, t3) {
    var i3, r3;
    if (l.unmount && l.unmount(n2), (i3 = n2.ref) && (i3.current && i3.current != n2.__e || J(i3, null, u3)), null != (i3 = n2.__c)) {
      if (i3.componentWillUnmount) try {
        i3.componentWillUnmount();
      } catch (n3) {
        l.__e(n3, u3);
      }
      i3.base = i3.__P = i3.__n = null;
    }
    if (i3 = n2.__k) for (r3 = 0; r3 < i3.length; r3++) i3[r3] && K(i3[r3], u3, t3 || "function" != typeof n2.type);
    t3 || b(n2.__e), n2.__c = n2.__ = n2.__e = void 0;
  }
  function Q(n2, l3, u3) {
    return this.constructor(n2, u3);
  }
  function R(u3, t3, i3) {
    var r3, o3, e3, f3;
    t3 == document && (t3 = document.documentElement), l.__ && l.__(u3, t3), o3 = (r3 = "function" == typeof i3) ? null : i3 && i3.__k || t3.__k, e3 = [], f3 = [], q(t3, u3 = (!r3 && i3 || t3).__k = k(S, null, [u3]), o3 || d, d, t3.namespaceURI, !r3 && i3 ? [i3] : o3 ? null : t3.firstChild ? n.call(t3.childNodes) : null, e3, !r3 && i3 ? i3 : o3 ? o3.__e : t3.firstChild, r3, f3), D(e3, u3, f3), u3.props.children = null;
  }
  n = w.slice, l = { __e: function(n2, l3, u3, t3) {
    for (var i3, r3, o3; l3 = l3.__; ) if ((i3 = l3.__c) && !i3.__) try {
      if ((r3 = i3.constructor) && null != r3.getDerivedStateFromError && (i3.setState(r3.getDerivedStateFromError(n2)), o3 = i3.__d), null != i3.componentDidCatch && (i3.componentDidCatch(n2, t3 || {}), o3 = i3.__d), o3) return i3.__E = i3;
    } catch (l4) {
      n2 = l4;
    }
    throw n2;
  } }, u = 0, t = function(n2) {
    return null != n2 && void 0 === n2.constructor;
  }, C.prototype.setState = function(n2, l3) {
    var u3;
    u3 = null != this.__s && this.__s != this.state ? this.__s : this.__s = m({}, this.state), "function" == typeof n2 && (n2 = n2(m({}, u3), this.props)), n2 && m(u3, n2), null != n2 && this.__v && (l3 && this._sb.push(l3), A(this));
  }, C.prototype.forceUpdate = function(n2) {
    this.__v && (this.__e = true, n2 && this.__h.push(n2), A(this));
  }, C.prototype.render = S, i = [], o = "function" == typeof Promise ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, e = function(n2, l3) {
    return n2.__v.__b - l3.__v.__b;
  }, H.__r = 0, f = Math.random().toString(8), c = "__d" + f, a = "__a" + f, s = /(PointerCapture)$|Capture$/i, h = 0, p = V(false), v = V(true), y = 0;

  // ../OpenMausBot/node_modules/.pnpm/preact@10.29.8/node_modules/preact/hooks/dist/hooks.module.js
  var t2;
  var r2;
  var u2;
  var i2;
  var o2 = 0;
  var f2 = [];
  var c2 = l;
  var e2 = c2.__b;
  var a2 = c2.__r;
  var v2 = c2.diffed;
  var l2 = c2.__c;
  var m2 = c2.unmount;
  var p2 = c2.__;
  function s2(n2, t3) {
    c2.__h && c2.__h(r2, n2, o2 || t3), o2 = 0;
    var u3 = r2.__H || (r2.__H = { __: [], __h: [] });
    return n2 >= u3.__.length && u3.__.push({}), u3.__[n2];
  }
  function d2(n2) {
    return o2 = 1, y2(D2, n2);
  }
  function y2(n2, u3, i3) {
    var o3 = s2(t2++, 2);
    if (o3.t = n2, !o3.__c && (o3.__ = [i3 ? i3(u3) : D2(void 0, u3), function(n3) {
      var t3 = o3.__N ? o3.__N[0] : o3.__[0], r3 = o3.t(t3, n3);
      t3 !== r3 && (o3.__N = [r3, o3.__[1]], o3.__c.setState({}));
    }], o3.__c = r2, !r2.__f)) {
      var f3 = function(n3, t3, r3) {
        if (!o3.__c.__H) return true;
        var u4 = false, i4 = o3.__c.props !== n3;
        if (o3.__c.__H.__.some(function(n4) {
          if (n4.__N) {
            u4 = true;
            var t4 = n4.__[0];
            n4.__ = n4.__N, n4.__N = void 0, t4 !== n4.__[0] && (i4 = true);
          }
        }), c3) {
          var f4 = c3.call(this, n3, t3, r3);
          return u4 ? f4 || i4 : f4;
        }
        return !u4 || i4;
      };
      r2.__f = true;
      var c3 = r2.shouldComponentUpdate, e3 = r2.componentWillUpdate;
      r2.componentWillUpdate = function(n3, t3, r3) {
        if (this.__e) {
          var u4 = c3;
          c3 = void 0, f3(n3, t3, r3), c3 = u4;
        }
        e3 && e3.call(this, n3, t3, r3);
      }, r2.shouldComponentUpdate = f3;
    }
    return o3.__N || o3.__;
  }
  function h2(n2, u3) {
    var i3 = s2(t2++, 3);
    !c2.__s && C2(i3.__H, u3) && (i3.__ = n2, i3.u = u3, r2.__H.__h.push(i3));
  }
  function A2(n2) {
    return o2 = 5, T2(function() {
      return { current: n2 };
    }, []);
  }
  function T2(n2, r3) {
    var u3 = s2(t2++, 7);
    return C2(u3.__H, r3) && (u3.__ = n2(), u3.__H = r3, u3.__h = n2), u3.__;
  }
  function j2() {
    for (var n2; n2 = f2.shift(); ) {
      var t3 = n2.__H;
      if (n2.__P && t3) try {
        t3.__h.some(z2), t3.__h.some(B2), t3.__h = [];
      } catch (r3) {
        t3.__h = [], c2.__e(r3, n2.__v);
      }
    }
  }
  c2.__b = function(n2) {
    r2 = null, e2 && e2(n2);
  }, c2.__ = function(n2, t3) {
    n2 && t3.__k && t3.__k.__m && (n2.__m = t3.__k.__m), p2 && p2(n2, t3);
  }, c2.__r = function(n2) {
    a2 && a2(n2), t2 = 0;
    var i3 = (r2 = n2.__c).__H;
    i3 && (u2 === r2 ? (i3.__h = [], r2.__h = [], i3.__.some(function(n3) {
      n3.__N && (n3.__ = n3.__N), n3.u = n3.__N = void 0;
    })) : (i3.__h.some(z2), i3.__h.some(B2), i3.__h = [], t2 = 0)), u2 = r2;
  }, c2.diffed = function(n2) {
    v2 && v2(n2);
    var t3 = n2.__c;
    t3 && t3.__H && (t3.__H.__h.length && (1 !== f2.push(t3) && i2 === c2.requestAnimationFrame || ((i2 = c2.requestAnimationFrame) || w2)(j2)), t3.__H.__.some(function(n3) {
      n3.u && (n3.__H = n3.u, n3.u = void 0);
    })), u2 = r2 = null;
  }, c2.__c = function(n2, t3) {
    t3.some(function(n3) {
      try {
        n3.__h.some(z2), n3.__h = n3.__h.filter(function(n4) {
          return !n4.__ || B2(n4);
        });
      } catch (r3) {
        t3.some(function(n4) {
          n4.__h && (n4.__h = []);
        }), t3 = [], c2.__e(r3, n3.__v);
      }
    }), l2 && l2(n2, t3);
  }, c2.unmount = function(n2) {
    m2 && m2(n2);
    var t3, r3 = n2.__c;
    r3 && r3.__H && (r3.__H.__.some(function(n3) {
      try {
        z2(n3);
      } catch (n4) {
        t3 = n4;
      }
    }), r3.__H = void 0, t3 && c2.__e(t3, r3.__v));
  };
  var k2 = "function" == typeof requestAnimationFrame;
  function w2(n2) {
    var t3, r3 = function() {
      clearTimeout(u3), k2 && cancelAnimationFrame(t3), setTimeout(n2);
    }, u3 = setTimeout(r3, 35);
    k2 && (t3 = requestAnimationFrame(r3));
  }
  function z2(n2) {
    var t3 = r2, u3 = n2.__c;
    "function" == typeof u3 && (n2.__c = void 0, u3()), r2 = t3;
  }
  function B2(n2) {
    var t3 = r2;
    n2.__c = n2.__(), r2 = t3;
  }
  function C2(n2, t3) {
    return !n2 || n2.length !== t3.length || t3.some(function(t4, r3) {
      return t4 !== n2[r3];
    });
  }
  function D2(n2, t3) {
    return "function" == typeof t3 ? t3(n2) : t3;
  }

  // ../OpenMausBot/node_modules/.pnpm/preact@10.29.8/node_modules/preact/compat/dist/compat.module.js
  function g3(n2, t3) {
    for (var e3 in t3) n2[e3] = t3[e3];
    return n2;
  }
  function E2(n2, t3) {
    for (var e3 in n2) if ("__source" !== e3 && !(e3 in t3)) return true;
    for (var r3 in t3) if ("__source" !== r3 && n2[r3] !== t3[r3]) return true;
    return false;
  }
  function M2(n2, t3) {
    this.props = n2, this.context = t3;
  }
  (M2.prototype = new C()).isPureReactComponent = true, M2.prototype.shouldComponentUpdate = function(n2, t3) {
    return E2(this.props, n2) || E2(this.state, t3);
  };
  var T3 = l.__b;
  l.__b = function(n2) {
    n2.type && n2.type.__f && n2.ref && (n2.props.ref = n2.ref, n2.ref = null), T3 && T3(n2);
  };
  var A3 = "undefined" != typeof Symbol && Symbol.for && /* @__PURE__ */ Symbol.for("react.forward_ref") || 3911;
  var O2 = l.__e;
  l.__e = function(n2, t3, e3, r3) {
    if (n2.then) {
      for (var u3, o3 = t3; o3 = o3.__; ) if ((u3 = o3.__c) && u3.__c) return null == t3.__e && (t3.__e = e3.__e, t3.__k = e3.__k || []), u3.__c(n2, t3);
    }
    O2(n2, t3, e3, r3);
  };
  var U2 = l.unmount;
  function V2(n2, t3, e3) {
    return n2 && (n2.__c && n2.__c.__H && (n2.__c.__H.__.forEach(function(n3) {
      "function" == typeof n3.__c && n3.__c();
    }), n2.__c.__H = null), null != (n2 = g3({}, n2)).__c && (n2.__c.__P === e3 && (n2.__c.__P = t3), n2.__c.__e = true, n2.__c = null), n2.__k = n2.__k && n2.__k.map(function(n3) {
      return V2(n3, t3, e3);
    })), n2;
  }
  function W2(n2, t3, e3) {
    return n2 && e3 && (n2.__v = null, n2.__k = n2.__k && n2.__k.map(function(n3) {
      return W2(n3, t3, e3);
    }), n2.__c && n2.__c.__P === t3 && (n2.__e && e3.appendChild(n2.__e), n2.__c.__e = true, n2.__c.__P = e3)), n2;
  }
  function P3() {
    this.__u = 0, this.o = null, this.__b = null;
  }
  function j3(n2) {
    var t3 = n2.__ && n2.__.__c;
    return t3 && t3.__a && t3.__a(n2);
  }
  function B3() {
    this.i = null, this.l = null;
  }
  l.unmount = function(n2) {
    var t3 = n2.__c;
    t3 && (t3.__z = true), t3 && t3.__R && t3.__R(), t3 && 32 & n2.__u && (n2.type = null), U2 && U2(n2);
  }, (P3.prototype = new C()).__c = function(n2, t3) {
    var e3 = t3.__c, r3 = this;
    null == r3.o && (r3.o = []), r3.o.push(e3);
    var u3 = j3(r3.__v), o3 = false, i3 = function() {
      o3 || r3.__z || (o3 = true, e3.__R = null, u3 ? u3(f3) : f3());
    };
    e3.__R = i3;
    var l3 = e3.__P;
    e3.__P = null;
    var f3 = function() {
      if (!--r3.__u) {
        if (r3.state.__a) {
          var n3 = r3.state.__a;
          r3.__v.__k[0] = W2(n3, n3.__c.__P, n3.__c.__O);
        }
        var t4;
        for (r3.setState({ __a: r3.__b = null }); t4 = r3.o.pop(); ) t4.__P = l3, t4.forceUpdate();
      }
    };
    r3.__u++ || 32 & t3.__u || r3.setState({ __a: r3.__b = r3.__v.__k[0] }), n2.then(i3, i3);
  }, P3.prototype.componentWillUnmount = function() {
    this.o = [];
  }, P3.prototype.render = function(n2, e3) {
    if (this.__b) {
      if (this.__v.__k) {
        var r3 = document.createElement("div"), o3 = this.__v.__k[0].__c;
        this.__v.__k[0] = V2(this.__b, r3, o3.__O = o3.__P);
      }
      this.__b = null;
    }
    var i3 = e3.__a && k(S, null, n2.fallback);
    return i3 && (i3.__u &= -33), [k(S, null, e3.__a ? null : n2.children), i3];
  };
  var H2 = function(n2, t3, e3) {
    if (++e3[1] === e3[0] && n2.l.delete(t3), n2.props.revealOrder && ("t" !== n2.props.revealOrder[0] || !n2.l.size)) for (e3 = n2.i; e3; ) {
      for (; e3.length > 3; ) e3.pop()();
      if (e3[1] < e3[0]) break;
      n2.i = e3 = e3[2];
    }
  };
  (B3.prototype = new C()).__a = function(n2) {
    var t3 = this, e3 = j3(t3.__v), r3 = t3.l.get(n2);
    return r3[0]++, function(u3) {
      var o3 = function() {
        t3.props.revealOrder ? (r3.push(u3), H2(t3, n2, r3)) : u3();
      };
      e3 ? e3(o3) : o3();
    };
  }, B3.prototype.render = function(n2) {
    this.i = null, this.l = /* @__PURE__ */ new Map();
    var t3 = F(n2.children);
    n2.revealOrder && "b" === n2.revealOrder[0] && t3.reverse();
    for (var e3 = t3.length; e3--; ) this.l.set(t3[e3], this.i = [1, 0, this.i]);
    return n2.children;
  }, B3.prototype.componentDidUpdate = B3.prototype.componentDidMount = function() {
    var n2 = this;
    this.l.forEach(function(t3, e3) {
      H2(n2, e3, t3);
    });
  };
  var q3 = "undefined" != typeof Symbol && Symbol.for && /* @__PURE__ */ Symbol.for("react.element") || 60103;
  var G2 = /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image(!S)|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/;
  var J2 = /^on(Ani|Tra|Tou|BeforeInp|Compo)/;
  var K2 = /[A-Z0-9]/g;
  var Q2 = "undefined" != typeof document;
  var X2 = function(n2) {
    return ("undefined" != typeof Symbol && "symbol" == typeof /* @__PURE__ */ Symbol() ? /fil|che|rad/ : /fil|che|ra/).test(n2);
  };
  C.prototype.isReactComponent = true, ["componentWillMount", "componentWillReceiveProps", "componentWillUpdate"].forEach(function(t3) {
    Object.defineProperty(C.prototype, t3, { configurable: true, get: function() {
      return this["UNSAFE_" + t3];
    }, set: function(n2) {
      Object.defineProperty(this, t3, { configurable: true, writable: true, value: n2 });
    } });
  });
  var en = l.event;
  l.event = function(n2) {
    return en && (n2 = en(n2)), n2.persist = function() {
    }, n2.isPropagationStopped = function() {
      return this.cancelBubble;
    }, n2.isDefaultPrevented = function() {
      return this.defaultPrevented;
    }, n2.nativeEvent = n2;
  };
  var rn;
  var un = { configurable: true, get: function() {
    return this.class;
  } };
  var on = l.vnode;
  l.vnode = function(n2) {
    "string" == typeof n2.type && (function(n3) {
      var t3 = n3.props, e3 = n3.type, u3 = {}, o3 = -1 == e3.indexOf("-");
      for (var i3 in t3) {
        var l3 = t3[i3];
        if (!("value" === i3 && "defaultValue" in t3 && null == l3 || Q2 && "children" === i3 && "noscript" === e3 || "class" === i3 || "className" === i3)) {
          var f3 = i3.toLowerCase();
          "defaultValue" === i3 && "value" in t3 && null == t3.value ? i3 = "value" : "download" === i3 && true === l3 ? l3 = "" : "translate" === f3 && "no" === l3 ? l3 = false : "o" === f3[0] && "n" === f3[1] ? "ondoubleclick" === f3 ? i3 = "ondblclick" : "onchange" !== f3 || "input" !== e3 && "textarea" !== e3 || X2(t3.type) ? "onfocus" === f3 ? i3 = "onfocusin" : "onblur" === f3 ? i3 = "onfocusout" : J2.test(i3) && (i3 = f3) : f3 = i3 = "oninput" : o3 && G2.test(i3) ? i3 = i3.replace(K2, "-$&").toLowerCase() : null === l3 && (l3 = void 0), "oninput" === f3 && u3[i3 = f3] && (i3 = "oninputCapture"), u3[i3] = l3;
        }
      }
      "select" == e3 && (u3.multiple && Array.isArray(u3.value) && (u3.value = F(t3.children).forEach(function(n4) {
        n4.props.selected = -1 != u3.value.indexOf(n4.props.value);
      })), null != u3.defaultValue && (u3.value = F(t3.children).forEach(function(n4) {
        n4.props.selected = u3.multiple ? -1 != u3.defaultValue.indexOf(n4.props.value) : u3.defaultValue == n4.props.value;
      }))), t3.class && !t3.className ? (u3.class = t3.class, Object.defineProperty(u3, "className", un)) : t3.className && (u3.class = u3.className = t3.className), n3.props = u3;
    })(n2), n2.$$typeof = q3, on && on(n2);
  };
  var ln = l.__r;
  l.__r = function(n2) {
    ln && ln(n2), rn = n2.__c;
  };
  var fn = l.diffed;
  l.diffed = function(n2) {
    fn && fn(n2);
    var t3 = n2.props, e3 = n2.__e;
    null != e3 && "textarea" === n2.type && "value" in t3 && t3.value !== e3.value && (e3.value = null == t3.value ? "" : t3.value), rn = null;
  };

  // renderer/intro/neon-hello.tsx
  var RADIUS = 15.5;
  var HELLO = [[318, 396], [340, 386], [362, 373], [385, 353], [404, 330], [416, 305], [425, 278], [429, 254], [422, 239], [405, 234], [392, 243], [386, 262], [381, 290], [378, 320], [375, 350], [371, 380], [368, 404, 1], [378, 384], [393, 355], [403, 335], [409.6, 328.2], [417.9, 326], [424, 326], [432.2, 328.2], [438.3, 334.2], [440.5, 342.5], [440, 355], [438, 380], [442, 402], [455, 412], [472, 413], [490, 404], [512, 390], [533, 372], [544, 350], [540, 330], [522, 318], [502, 322], [490, 342], [489, 370], [498, 397], [514, 412], [535, 414], [557, 406], [578, 392], [599, 370], [623, 337], [639, 305], [650, 272], [651, 248], [641, 237], [626, 236], [610, 248], [602, 275], [598, 310], [596, 350], [598, 385], [607, 406], [625, 411], [650, 407], [669, 401], [684, 387], [704, 347], [725, 300], [739, 265], [739, 247], [730, 237], [714, 236], [699, 248], [691, 272], [687, 310], [685, 350], [688, 385], [698, 408], [718, 412], [739, 403], [755, 389], [767, 363], [777, 337], [795, 323], [815, 322], [835, 333], [845, 355], [843, 383], [830, 402], [808, 407], [786, 400], [772, 382], [768, 360], [774, 338], [790, 325], [812, 320], [838, 324], [857, 331], [873, 326], [888, 317]].map(([x3, y3, c3]) => c3 ? [x3 - 300, y3 - 410, 2] : [x3 - 300, y3 - 410]);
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
      const [x3, y3] = t3.replace("!", "").trim().split(/\s+/).map(Number);
      return cusp ? [x3 + dx, y3, 1] : [x3 + dx, y3];
    });
  }
  function wordStrokes(word) {
    const clean = word.trim().toLowerCase();
    if (clean === "hello") return [HELLO];
    const strokes = [];
    const extras = [];
    let x3 = 0;
    let cur = [];
    let hi = false;
    const flush = () => {
      if (cur.length > 1) {
        const a3 = cur[0], z3 = cur[cur.length - 1];
        cur.unshift([a3[0] - 34, a3[1] + 10]);
        cur.push([z3[0] + 26, z3[1] - 18]);
        strokes.push(cur);
      }
      cur = [];
      hi = false;
    };
    for (const ch of clean) {
      if (ch === " ") {
        flush();
        x3 += 70;
        continue;
      }
      const g4 = GLYPHS[ch];
      if (!g4) continue;
      let pts = parseGlyph(g4.p, x3);
      if (hi) {
        pts = [[x3, -84], ...pts.slice(1)];
      }
      if (cur.length) pts = pts.slice(1);
      cur.push(...pts);
      for (const e3 of g4.extra || []) extras.push(parseGlyph(e3, x3));
      hi = !!g4.hi;
      x3 += g4.w;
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
            const A1 = L2(p0, p1, 0, t1), A22 = L2(p1, p22, t1, t22), A32 = L2(p22, p3, t22, t32);
            const B1 = L2(A1, A22, 0, t22), B22 = L2(A22, A32, t1, t32);
            const q4 = L2(B1, B22, t1, t22);
            line.push({ x: q4[0], y: q4[1], s: 0, t: 0, k: 0, kr: 0, brk: j4 === steps && i3 === n2 - 2 && pi < pieces.length - 1 ? kinds[pi] : 0 });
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
        const p3 = line[a3], q4 = line[Math.min(a3 + 1, c3)], r3 = line[Math.max(c3 - 1, a3)], w3 = line[c3];
        const ux = q4.x - p3.x, uy = q4.y - p3.y, vx = w3.x - r3.x, vy = w3.y - r3.y;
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
  var FRAME_NEAR = [[0.258, 0.071, 1.701], [0.376, 0.343, 1.939], [0.241, 0.847, 1.322], [0.373, 1.388, 2.261], [0.32, 0.848, 1.213], [0.372, 1.192, 1.557], [0.223, 0.909, 1.847], [0.353, 0.3, 2.404], [0.496, 0.172, 1.566], [1.198, 0.305, 0.463], [1.073, 0.968, 0.174], [1.354, 1.019, 0.291], [0.785, 0.586, 0.096], [1.285, 1.079, 0.231], [1.212, 0.433, 0.642], [0.722, 0.151, 1.718]];
  var FRAME_FAR = [[0.61, 0.242, 1.219], [0.246, 0.279, 1.033], [0.155, 0.503, 1.166], [0.257, 1.041, 1.446], [0.284, 0.949, 1.3], [0.166, 0.304, 0.828], [0.133, 0.289, 0.87], [0.2, 0.202, 0.986], [0.453, 0.166, 1.063], [0.649, 0.21, 0.29], [0.931, 0.304, 0.113], [1.476, 0.533, 0.126], [1.217, 0.456, 0.14], [0.974, 0.189, 0.256], [0.989, 0.303, 0.53], [0.713, 0.23, 0.645]];
  var FRAME_PROFILE = [3.3614, 5.07, 1.3328, 24, 0.1, 63];
  var FRAME_REF_AREA = 736 * 414;
  var NEON_HELLO_FRAME = ["#8e42e9", "#6769e8", "#47abe1", "#68def3", "#67cae3", "#59aeda", "#419be2", "#5d57ee", "#8e41e3", "#c75976", "#d1a036", "#eab748", "#d59531", "#d99c59", "#d875a1", "#b64ad7"];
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
    const x3 = (f3 * s3.x + dt * s3.v + dt * dt * oo * target) * det;
    s3.v = (s3.v + dt * oo * (target - s3.x)) * det;
    s3.x = x3;
  }
  var smooth = (a3, b2, x3) => {
    const t3 = Math.min(1, Math.max(0, (x3 - a3) / (b2 - a3)));
    return t3 * t3 * (3 - 2 * t3);
  };
  function placeWord(path, w3, h3, scale) {
    const [x0, y0, x1, y1] = path.box;
    const bw = x1 - x0, bh = y1 - y0;
    const k3 = Math.min(scale * w3 / bw, 0.6 * h3 / bh);
    return { k: k3, ox: w3 / 2 - (x0 + x1) / 2 * k3, oy: 0.478 * h3 - (y0 + y1) / 2 * k3 };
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
    const rootRef = A2(null);
    const canvasRef = A2(null);
    const [fallback, setFallback] = d2(false);
    const pointer = A2({ x: 0, y: 0, on: 0 });
    const kick = A2(() => {
    });
    const colorKey = colors.join(",");
    const frameKey = Array.isArray(frame) ? frame.join(",") : String(frame);
    const path = T2(() => buildPath(wordStrokes(word)), [word]);
    h2(() => {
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
        const x3 = (f3 % 1 + 1) % 1 * nStops;
        const i3 = Math.floor(x3), u3 = x3 - i3;
        const g4 = (j4, k3) => stops[((i3 + j4) % nStops + nStops) % nStops * 3 + k3];
        return [0, 1, 2].map((k3) => {
          const a3 = g4(-1, k3), b2 = g4(0, k3), c3 = g4(1, k3), d3 = g4(2, k3);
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
      const makeTarget = (w3, h3) => {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, halfFloat, w3, h3, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { tex, fb, w: w3, h: h3 };
      };
      const freeTarget = (t3) => {
        gl.deleteTexture(t3.tex);
        gl.deleteFramebuffer(t3.fb);
      };
      let body = null;
      let downs = [];
      let ups = [];
      let cw = 0, ch = 0, W3 = 1, H3 = 1;
      const resize = () => {
        const r3 = canvas.getBoundingClientRect();
        W3 = Math.max(1, r3.width);
        H3 = Math.max(1, r3.height);
        const nw = Math.max(1, Math.round(W3 * dpr));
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
          let w3 = cw, h3 = ch;
          while (downs.length < 8 && (downs.length === 0 || Math.min(w3, h3) > 12)) {
            w3 = Math.max(1, Math.ceil(w3 / 2));
            h3 = Math.max(1, Math.ceil(h3 / 2));
            downs.push(makeTarget(w3, h3));
            ups.push(makeTarget(w3, h3));
          }
        }
        kick.current();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);
      resize();
      const levelWeight = (texel, rDev) => {
        const x3 = Math.log2(texel / rDev);
        return GLOW[0] * Math.exp(-((x3 + 1.2) ** 2) / 1.2) + GLOW[1] * Math.exp(-((x3 - 1.4) ** 2) / 1.6) + GLOW[2] * Math.exp(-((x3 - 3.4) ** 2) / 1.5);
      };
      const render = {
        draw(t3, hover, px, py) {
          if (!body) return;
          const place = placeWord(path, W3, H3, scale);
          const k3 = place.k * dpr;
          const rDev = RADIUS * k3;
          const lt = loop ? (t3 % tl.loop + tl.loop) % tl.loop : Math.min(t3, tl.still + 1e6);
          const w0 = LEAD, w1 = LEAD + tl.write, e0 = w1 + HOLD, e1 = e0 + ERASE;
          const pace = (x3) => x3 * 0.65 + 0.35 * x3 * x3 * (3 - 2 * x3);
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
          const fk = Math.sqrt(W3 * H3 / FRAME_REF_AREA);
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
          gl.uniform4f(comp.u("uBox"), W3, H3, dpr, frame === false ? 0 : 1);
          gl.uniform3fv(comp.u("uNear"), near);
          gl.uniform3fv(comp.u("uFar"), far);
          const P4 = FRAME_PROFILE;
          gl.uniform4f(comp.u("uProf"), P4[0], P4[1] * fk, P4[2], P4[3] * fk);
          gl.uniform2f(comp.u("uProf2"), P4[4], P4[5] * fk);
          gl.uniform1f(comp.u("uRot"), 4 * (t3 - tl.still) / tl.loop);
          gl.uniform3f(comp.u("uGain"), breathe, bloom * top, amount);
          gl.uniform4f(comp.u("uPointer"), px, py, hover, 0.28 * Math.min(W3, H3));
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
        const on2 = interactive ? p3.on : 0;
        if (hoverS.x < 0.01 && on2) {
          pxS.x = p3.x;
          pyS.x = p3.y;
        }
        step(hoverS, on2, dt, 5);
        step(pxS, p3.x, dt, 9);
        step(pyS, p3.y, dt, 9);
        render.draw(clock, Math.max(hoverS.x, 0), pxS.x, pyS.x);
        const settled = Math.abs(hoverS.x - on2) + Math.abs(hoverS.v) + Math.abs(pxS.v) + Math.abs(pyS.v) < 1e-4;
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
    const hello = T2(() => buildPath([HELLO]), []);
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
    const q4 = Math.floor(fl.length / 4);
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
    return /* @__PURE__ */ k(S, null, frame !== false ? /* @__PURE__ */ k("div", { "aria-hidden": "true", className: "neon-hello-frame", style: { position: "absolute", inset: 0 } }, /* @__PURE__ */ k("div", { style: strip("top", seq(0, q4)) }), /* @__PURE__ */ k("div", { style: strip("right", seq(q4, 2 * q4)) }), /* @__PURE__ */ k("div", { style: strip("bottom", seq(2 * q4, 3 * q4, true)) }), /* @__PURE__ */ k("div", { style: strip("left", seq(3 * q4, 4 * q4, true)) }), /* @__PURE__ */ k("div", { style: { position: "absolute", inset: 0, boxShadow: "inset 0 0 3px 1px rgba(255,255,255,0.75), inset 0 0 14px 2px rgba(255,255,255,0.18)" } })) : null, /* @__PURE__ */ k(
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
      "transition:opacity 520ms ease",
      "cursor:pointer"
    ].join(";");
    let closed = false;
    let timer = 0;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      host.style.opacity = "0";
      setTimeout(() => {
        R(null, host);
        host.remove();
        if (overlay) window.close();
      }, 560);
    };
    const enterButton = k(
      "button",
      {
        type: "button",
        style: {
          font: '600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          letterSpacing: "0.16em",
          textTransform: "uppercase",
          color: "#ffffff",
          background: "rgba(192,192,192,0.18)",
          border: "1px solid rgba(255,255,255,0.45)",
          borderRadius: "999px",
          padding: "13px 26px",
          cursor: "pointer",
          backdropFilter: "blur(8px)"
        },
        onClick: (event) => {
          event.stopPropagation();
          close();
        }
      },
      "Enter Zivai"
    );
    R(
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
        scale: 0.72,
        speed: 1,
        loop: false,
        interactive: true,
        label: "zivai",
        children: enterButton
      }),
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
