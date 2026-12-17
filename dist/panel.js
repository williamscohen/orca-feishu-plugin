/*! Bundled dependencies: Preact — MIT License, Copyright (c) 2015-present Jason Miller. */
"use strict";
(() => {
  // node_modules/preact/dist/preact.module.js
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
    for (var u4 in l3) n2[u4] = l3[u4];
    return n2;
  }
  function b(n2) {
    n2 && n2.parentNode && n2.parentNode.removeChild(n2);
  }
  function k(l3, u4, t3) {
    var i3, r3, o3, e3 = {};
    for (o3 in u4) "key" == o3 ? i3 = u4[o3] : "ref" == o3 ? r3 = u4[o3] : e3[o3] = u4[o3];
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
    for (var u4; l3 < n2.__k.length; l3++) if (null != (u4 = n2.__k[l3]) && null != u4.__e) return u4.__e;
    return "function" == typeof n2.type ? $(n2) : null;
  }
  function I(n2) {
    if (n2.__P && n2.__d) {
      var u4 = n2.__v, t3 = u4.__e, i3 = [], r3 = [], o3 = m({}, u4);
      o3.__v = u4.__v + 1, l.vnode && l.vnode(o3), q(n2.__P, o3, u4, n2.__n, n2.__P.namespaceURI, 32 & u4.__u ? [t3] : null, i3, null == t3 ? $(u4) : t3, !!(32 & u4.__u), r3), o3.__v = u4.__v, o3.__.__k[o3.__i] = o3, D(i3, o3, r3), u4.__e = u4.__ = null, o3.__e != t3 && P(o3);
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
  function L(n2, l3, u4, t3, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, _2, g2 = t3 && t3.__k || w, m3 = l3.length;
    for (f4 = T(u4, l3, g2, f4, m3), s3 = 0; s3 < m3; s3++) null != (p3 = u4.__k[s3]) && (h3 = -1 != p3.__i && g2[p3.__i] || d, p3.__i = s3, _2 = q(n2, p3, h3, i3, r3, o3, e3, f4, c3, a3), v3 = p3.__e, p3.ref && h3.ref != p3.ref && (h3.ref && J(h3.ref, null, p3), a3.push(p3.ref, p3.__c || v3, p3)), null == y3 && null != v3 && (y3 = v3), 4 & p3.__u ? (f4 = j(p3, f4, n2), h3.__e && (h3.__e = null)) : "function" == typeof p3.type && void 0 !== _2 ? f4 = _2 : v3 && (f4 = v3.nextSibling), p3.__u &= -7);
    return u4.__e = y3, f4;
  }
  function T(n2, l3, u4, t3, i3) {
    var r3, o3, e3, f4, c3, a3 = u4.length, s3 = a3, h3 = 0;
    for (n2.__k = new Array(i3), r3 = 0; r3 < i3; r3++) null != (o3 = l3[r3]) && "boolean" != typeof o3 && "function" != typeof o3 ? ("string" == typeof o3 || "number" == typeof o3 || "bigint" == typeof o3 || o3.constructor == String ? o3 = n2.__k[r3] = x(null, o3, null, null, null) : g(o3) ? o3 = n2.__k[r3] = x(S, { children: o3 }, null, null, null) : void 0 === o3.constructor && o3.__b > 0 ? o3 = n2.__k[r3] = x(o3.type, o3.props, o3.key, o3.ref ? o3.ref : null, o3.__v) : n2.__k[r3] = o3, f4 = r3 + h3, o3.__ = n2, o3.__b = n2.__b + 1, e3 = null, -1 != (c3 = o3.__i = O(o3, u4, f4, s3)) && (s3--, (e3 = u4[c3]) && (e3.__u |= 2)), null == e3 || null == e3.__v ? (-1 == c3 && (i3 > a3 ? h3-- : i3 < a3 && h3++), "function" != typeof o3.type && (o3.__u |= 4)) : c3 != f4 && (c3 == f4 - 1 ? h3-- : c3 == f4 + 1 ? h3++ : (c3 > f4 ? h3-- : h3++, o3.__u |= 4))) : n2.__k[r3] = null;
    if (s3) for (r3 = 0; r3 < a3; r3++) null != (e3 = u4[r3]) && 0 == (2 & e3.__u) && (e3.__e == t3 && (t3 = $(e3)), K(e3, e3));
    return t3;
  }
  function j(n2, l3, u4) {
    var t3, i3;
    if ("function" == typeof n2.type) {
      for (t3 = n2.__k, i3 = 0; t3 && i3 < t3.length; i3++) t3[i3] && (t3[i3].__ = n2, l3 = j(t3[i3], l3, u4));
      return l3;
    }
    n2.__e != l3 && (l3 && n2.type && !l3.parentNode && (l3 = $(n2)), l3 = u4.insertBefore(n2.__e, l3 || null));
    do {
      l3 = l3 && l3.nextSibling;
    } while (null != l3 && 8 == l3.nodeType);
    return l3;
  }
  function O(n2, l3, u4, t3) {
    var i3, r3, o3, e3 = n2.key, f4 = n2.type, c3 = l3[u4], a3 = null != c3 && 0 == (2 & c3.__u);
    if (null === c3 && null == e3 || a3 && e3 == c3.key && f4 == c3.type) return u4;
    if (t3 > (a3 ? 1 : 0)) {
      for (i3 = u4 - 1, r3 = u4 + 1; i3 >= 0 || r3 < l3.length; ) if (null != (c3 = l3[o3 = i3 >= 0 ? i3-- : r3++]) && 0 == (2 & c3.__u) && e3 == c3.key && f4 == c3.type) return o3;
    }
    return -1;
  }
  function z(n2, l3, u4) {
    "-" == l3[0] ? n2.setProperty(l3, null == u4 ? "" : u4) : n2[l3] = null == u4 ? "" : "number" != typeof u4 || _.test(l3) ? u4 : u4 + "px";
  }
  function N(n2, l3, u4, t3, i3) {
    var r3, o3;
    n: if ("style" == l3) if ("string" == typeof u4) n2.style.cssText = u4;
    else {
      if ("string" == typeof t3 && (n2.style.cssText = t3 = ""), t3) for (l3 in t3) u4 && l3 in u4 || z(n2.style, l3, "");
      if (u4) for (l3 in u4) t3 && u4[l3] == t3[l3] || z(n2.style, l3, u4[l3]);
    }
    else if ("o" == l3[0] && "n" == l3[1]) r3 = l3 != (l3 = l3.replace(s, "$1")), o3 = l3.toLowerCase(), l3 = o3 in n2 || "onFocusOut" == l3 || "onFocusIn" == l3 ? o3.slice(2) : l3.slice(2), n2.l || (n2.l = {}), n2.l[l3 + r3] = u4, u4 ? t3 ? u4[a] = t3[a] : (u4[a] = h, n2.addEventListener(l3, r3 ? v : p, r3)) : n2.removeEventListener(l3, r3 ? v : p, r3);
    else {
      if ("http://www.w3.org/2000/svg" == i3) l3 = l3.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
      else if ("width" != l3 && "height" != l3 && "href" != l3 && "list" != l3 && "form" != l3 && "tabIndex" != l3 && "download" != l3 && "rowSpan" != l3 && "colSpan" != l3 && "role" != l3 && "popover" != l3 && l3 in n2) try {
        n2[l3] = null == u4 ? "" : u4;
        break n;
      } catch (n3) {
      }
      "function" == typeof u4 || (null == u4 || false === u4 && "-" != l3[4] ? n2.removeAttribute(l3) : n2.setAttribute(l3, "popover" == l3 && 1 == u4 ? "" : u4));
    }
  }
  function V(n2) {
    return function(u4) {
      if (this.l) {
        var t3 = this.l[u4.type + n2];
        if (null == u4[c]) u4[c] = h++;
        else if (u4[c] < t3[a]) return;
        return t3(l.event ? l.event(u4) : u4);
      }
    };
  }
  function q(n2, u4, t3, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, d3, _2, k3, x2, M, I2, P2, A3, H2, T3, j3, F = u4.type;
    if (void 0 !== u4.constructor) return null;
    128 & t3.__u && (c3 = !!(32 & t3.__u), o3 = [f4 = u4.__e = t3.__e]), (s3 = l.__b) && s3(u4);
    n: if ("function" == typeof F) {
      h3 = e3.length;
      try {
        if (x2 = u4.props, M = F.prototype && F.prototype.render, I2 = (s3 = F.contextType) && i3[s3.__c], P2 = s3 ? I2 ? I2.props.value : s3.__ : i3, t3.__c ? k3 = (p3 = u4.__c = t3.__c).__ = p3.__E : (M ? u4.__c = p3 = new F(x2, P2) : (u4.__c = p3 = new C(x2, P2), p3.constructor = F, p3.render = Q), I2 && I2.sub(p3), p3.state || (p3.state = {}), p3.__n = i3, v3 = p3.__d = true, p3.__h = [], p3._sb = []), M && null == p3.__s && (p3.__s = p3.state), M && null != F.getDerivedStateFromProps && (p3.__s == p3.state && (p3.__s = m({}, p3.__s)), m(p3.__s, F.getDerivedStateFromProps(x2, p3.__s))), y3 = p3.props, d3 = p3.state, p3.__v = u4, v3) M && null == F.getDerivedStateFromProps && null != p3.componentWillMount && p3.componentWillMount(), M && null != p3.componentDidMount && p3.__h.push(p3.componentDidMount);
        else {
          if (M && null == F.getDerivedStateFromProps && x2 !== y3 && null != p3.componentWillReceiveProps && p3.componentWillReceiveProps(x2, P2), u4.__v == t3.__v || !p3.__e && null != p3.shouldComponentUpdate && false === p3.shouldComponentUpdate(x2, p3.__s, P2)) {
            u4.__v != t3.__v && (p3.props = x2, p3.state = p3.__s, p3.__d = false), u4.__e = t3.__e, u4.__k = t3.__k, u4.__k.some(function(n3) {
              n3 && (n3.__ = u4);
            }), w.push.apply(p3.__h, p3._sb), p3._sb = [], p3.__h.length && e3.push(p3), f4 = $(t3);
            break n;
          }
          null != p3.componentWillUpdate && p3.componentWillUpdate(x2, p3.__s, P2), M && null != p3.componentDidUpdate && p3.__h.push(function() {
            p3.componentDidUpdate(y3, d3, _2);
          });
        }
        if (p3.context = P2, p3.props = x2, p3.__P = n2, p3.__e = false, A3 = l.__r, H2 = 0, M) p3.state = p3.__s, p3.__d = false, A3 && A3(u4), s3 = p3.render(p3.props, p3.state, p3.context), w.push.apply(p3.__h, p3._sb), p3._sb = [];
        else do {
          p3.__d = false, A3 && A3(u4), s3 = p3.render(p3.props, p3.state, p3.context), p3.state = p3.__s;
        } while (p3.__d && ++H2 < 25);
        p3.state = p3.__s, null != p3.getChildContext && (i3 = m(m({}, i3), p3.getChildContext())), M && !v3 && null != p3.getSnapshotBeforeUpdate && (_2 = p3.getSnapshotBeforeUpdate(y3, d3)), T3 = null != s3 && s3.type === S && null == s3.key ? E(s3.props.children) : s3, f4 = L(n2, g(T3) ? T3 : [T3], u4, t3, i3, r3, o3, e3, f4, c3, a3), p3.base = u4.__e, u4.__u &= -161, p3.__h.length && e3.push(p3), k3 && (p3.__E = p3.__ = null);
      } catch (n3) {
        if (e3.length = h3, u4.__v = null, c3 || null != o3) {
          if (n3.then) {
            for (u4.__u |= c3 ? 160 : 128; f4 && 8 == f4.nodeType && f4.nextSibling; ) f4 = f4.nextSibling;
            null != o3 && (o3[o3.indexOf(f4)] = null), u4.__e = f4;
          } else if (null != o3) for (j3 = o3.length; j3--; ) b(o3[j3]);
        } else u4.__e = t3.__e;
        null == u4.__k && (u4.__k = t3.__k || []), n3.then || B(u4), l.__e(n3, u4, t3);
      }
    } else null == o3 && u4.__v == t3.__v ? (u4.__k = t3.__k, u4.__e = t3.__e) : f4 = u4.__e = G(t3.__e, u4, t3, i3, r3, o3, e3, c3, a3);
    return (s3 = l.diffed) && s3(u4), 128 & u4.__u ? void 0 : f4;
  }
  function B(n2) {
    n2 && (n2.__c && (n2.__c.__e = true), n2.__k && n2.__k.some(B));
  }
  function D(n2, u4, t3) {
    for (var i3 = 0; i3 < t3.length; i3++) J(t3[i3], t3[++i3], t3[++i3]);
    l.__c && l.__c(u4, n2), n2.some(function(u5) {
      try {
        n2 = u5.__h, u5.__h = [], n2.some(function(n3) {
          n3.call(u5);
        });
      } catch (n3) {
        l.__e(n3, u5.__v);
      }
    });
  }
  function E(n2) {
    return "object" != typeof n2 || null == n2 || n2.__b > 0 ? n2 : g(n2) ? n2.map(E) : void 0 !== n2.constructor ? null : m({}, n2);
  }
  function G(u4, t3, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, w3, _2, m3 = i3.props || d, k3 = t3.props, x2 = t3.type;
    if ("svg" == x2 ? o3 = "http://www.w3.org/2000/svg" : "math" == x2 ? o3 = "http://www.w3.org/1998/Math/MathML" : o3 || (o3 = "http://www.w3.org/1999/xhtml"), null != e3) {
      for (s3 = 0; s3 < e3.length; s3++) if ((y3 = e3[s3]) && "setAttribute" in y3 == !!x2 && (x2 ? y3.localName == x2 : 3 == y3.nodeType)) {
        u4 = y3, e3[s3] = null;
        break;
      }
    }
    if (null == u4) {
      if (null == x2) return document.createTextNode(k3);
      u4 = document.createElementNS(o3, x2, k3.is && k3), c3 && (l.__m && l.__m(t3, e3), c3 = false), e3 = null;
    }
    if (null == x2) m3 === k3 || c3 && u4.data == k3 || (u4.data = k3);
    else {
      if (e3 = "textarea" == x2 && null != k3.defaultValue ? null : e3 && n.call(u4.childNodes), !c3 && null != e3) for (m3 = {}, s3 = 0; s3 < u4.attributes.length; s3++) m3[(y3 = u4.attributes[s3]).name] = y3.value;
      for (s3 in m3) y3 = m3[s3], "dangerouslySetInnerHTML" == s3 ? p3 = y3 : "children" == s3 || s3 in k3 || "value" == s3 && "defaultValue" in k3 || "checked" == s3 && "defaultChecked" in k3 || N(u4, s3, null, y3, o3);
      for (s3 in k3) y3 = k3[s3], "children" == s3 ? v3 = y3 : "dangerouslySetInnerHTML" == s3 ? h3 = y3 : "value" == s3 ? w3 = y3 : "checked" == s3 ? _2 = y3 : c3 && "function" != typeof y3 || m3[s3] === y3 || N(u4, s3, y3, m3[s3], o3);
      if (h3) c3 || p3 && (h3.__html == p3.__html || h3.__html == u4.innerHTML) || (u4.innerHTML = h3.__html), t3.__k = [];
      else if (p3 && (u4.innerHTML = ""), L("template" == t3.type ? u4.content : u4, g(v3) ? v3 : [v3], t3, i3, r3, "foreignObject" == x2 ? "http://www.w3.org/1999/xhtml" : o3, e3, f4, e3 ? e3[0] : i3.__k && $(i3, 0), c3, a3), null != e3) for (s3 = e3.length; s3--; ) b(e3[s3]);
      c3 && "textarea" != x2 || (s3 = "value", "progress" == x2 && null == w3 ? u4.removeAttribute("value") : null != w3 && (w3 !== u4[s3] || "progress" == x2 && !w3 || "option" == x2 && w3 != m3[s3]) && N(u4, s3, w3, m3[s3], o3), s3 = "checked", null != _2 && _2 != u4[s3] && N(u4, s3, _2, m3[s3], o3));
    }
    return u4;
  }
  function J(n2, u4, t3) {
    try {
      if ("function" == typeof n2) {
        var i3 = "function" == typeof n2.__u;
        i3 && n2.__u(), i3 && null == u4 || (n2.__u = n2(u4));
      } else n2.current = u4;
    } catch (n3) {
      l.__e(n3, t3);
    }
  }
  function K(n2, u4, t3) {
    var i3, r3;
    if (l.unmount && l.unmount(n2), (i3 = n2.ref) && (i3.current && i3.current != n2.__e || J(i3, null, u4)), null != (i3 = n2.__c)) {
      if (i3.componentWillUnmount) try {
        i3.componentWillUnmount();
      } catch (n3) {
        l.__e(n3, u4);
      }
      i3.base = i3.__P = i3.__n = null;
    }
    if (i3 = n2.__k) for (r3 = 0; r3 < i3.length; r3++) i3[r3] && K(i3[r3], u4, t3 || "function" != typeof n2.type);
    t3 || b(n2.__e), n2.__c = n2.__ = n2.__e = void 0;
  }
  function Q(n2, l3, u4) {
    return this.constructor(n2, u4);
  }
  function R(u4, t3, i3) {
    var r3, o3, e3, f4;
    t3 == document && (t3 = document.documentElement), l.__ && l.__(u4, t3), o3 = (r3 = "function" == typeof i3) ? null : i3 && i3.__k || t3.__k, e3 = [], f4 = [], q(t3, u4 = (!r3 && i3 || t3).__k = k(S, null, [u4]), o3 || d, d, t3.namespaceURI, !r3 && i3 ? [i3] : o3 ? null : t3.firstChild ? n.call(t3.childNodes) : null, e3, !r3 && i3 ? i3 : o3 ? o3.__e : t3.firstChild, r3, f4), D(e3, u4, f4), u4.props.children = null;
  }
  n = w.slice, l = { __e: function(n2, l3, u4, t3) {
    for (var i3, r3, o3; l3 = l3.__; ) if ((i3 = l3.__c) && !i3.__) try {
      if ((r3 = i3.constructor) && null != r3.getDerivedStateFromError && (i3.setState(r3.getDerivedStateFromError(n2)), o3 = i3.__d), null != i3.componentDidCatch && (i3.componentDidCatch(n2, t3 || {}), o3 = i3.__d), o3) return i3.__E = i3;
    } catch (l4) {
      n2 = l4;
    }
    throw n2;
  } }, u = 0, t = function(n2) {
    return null != n2 && void 0 === n2.constructor;
  }, C.prototype.setState = function(n2, l3) {
    var u4;
    u4 = null != this.__s && this.__s != this.state ? this.__s : this.__s = m({}, this.state), "function" == typeof n2 && (n2 = n2(m({}, u4), this.props)), n2 && m(u4, n2), null != n2 && this.__v && (l3 && this._sb.push(l3), A(this));
  }, C.prototype.forceUpdate = function(n2) {
    this.__v && (this.__e = true, n2 && this.__h.push(n2), A(this));
  }, C.prototype.render = S, i = [], o = "function" == typeof Promise ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, e = function(n2, l3) {
    return n2.__v.__b - l3.__v.__b;
  }, H.__r = 0, f = Math.random().toString(8), c = "__d" + f, a = "__a" + f, s = /(PointerCapture)$|Capture$/i, h = 0, p = V(false), v = V(true), y = 0;

  // node_modules/preact/hooks/dist/hooks.module.js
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
    var u4 = r2.__H || (r2.__H = { __: [], __h: [] });
    return n2 >= u4.__.length && u4.__.push({}), u4.__[n2];
  }
  function d2(n2) {
    return o2 = 1, y2(D2, n2);
  }
  function y2(n2, u4, i3) {
    var o3 = s2(t2++, 2);
    if (o3.t = n2, !o3.__c && (o3.__ = [i3 ? i3(u4) : D2(void 0, u4), function(n3) {
      var t3 = o3.__N ? o3.__N[0] : o3.__[0], r3 = o3.t(t3, n3);
      t3 !== r3 && (o3.__N = [r3, o3.__[1]], o3.__c.setState({}));
    }], o3.__c = r2, !r2.__f)) {
      var f4 = function(n3, t3, r3) {
        if (!o3.__c.__H) return true;
        var u5 = false, i4 = o3.__c.props !== n3;
        if (o3.__c.__H.__.some(function(n4) {
          if (n4.__N) {
            u5 = true;
            var t4 = n4.__[0];
            n4.__ = n4.__N, n4.__N = void 0, t4 !== n4.__[0] && (i4 = true);
          }
        }), c3) {
          var f5 = c3.call(this, n3, t3, r3);
          return u5 ? f5 || i4 : f5;
        }
        return !u5 || i4;
      };
      r2.__f = true;
      var c3 = r2.shouldComponentUpdate, e3 = r2.componentWillUpdate;
      r2.componentWillUpdate = function(n3, t3, r3) {
        if (this.__e) {
          var u5 = c3;
          c3 = void 0, f4(n3, t3, r3), c3 = u5;
        }
        e3 && e3.call(this, n3, t3, r3);
      }, r2.shouldComponentUpdate = f4;
    }
    return o3.__N || o3.__;
  }
  function h2(n2, u4) {
    var i3 = s2(t2++, 3);
    !c2.__s && C2(i3.__H, u4) && (i3.__ = n2, i3.u = u4, r2.__H.__h.push(i3));
  }
  function A2(n2) {
    return o2 = 5, T2(function() {
      return { current: n2 };
    }, []);
  }
  function T2(n2, r3) {
    var u4 = s2(t2++, 7);
    return C2(u4.__H, r3) && (u4.__ = n2(), u4.__H = r3, u4.__h = n2), u4.__;
  }
  function q2(n2, t3) {
    return o2 = 8, T2(function() {
      return n2;
    }, t3);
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
      clearTimeout(u4), k2 && cancelAnimationFrame(t3), setTimeout(n2);
    }, u4 = setTimeout(r3, 35);
    k2 && (t3 = requestAnimationFrame(r3));
  }
  function z2(n2) {
    var t3 = r2, u4 = n2.__c;
    "function" == typeof u4 && (n2.__c = void 0, u4()), r2 = t3;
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

  // src/text.ts
  var LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
  var ZWNJ = String.fromCharCode(8204);
  var ZWJ = String.fromCharCode(8205);
  var INLINE_UNRENDERABLE_RUN = new RegExp(
    String.raw`(?:[\s\p{Cc}\p{Zl}\p{Zp}]|(?!(?:${ZWNJ}|${ZWJ}))\p{Cf})+`,
    "gu"
  );
  function collapseInlineUnrenderable(value) {
    return value.replace(LONE_SURROGATE, "").replace(INLINE_UNRENDERABLE_RUN, " ");
  }
  var HANDOFF_CONTROLS = /[\u0000-\u0008\u000B-\u001F\u007F\u0080-\u009F]/g;
  var HANDOFF_FORMAT = new RegExp(
    String.raw`(?!(?:${ZWNJ}|${ZWJ}))\p{Cf}`,
    "gu"
  );
  var LINE_SEPARATORS = new RegExp(
    `[${String.fromCharCode(8232)}${String.fromCharCode(8233)}]`,
    "g"
  );
  function sanitizeHandoffText(value) {
    return value.replace(LONE_SURROGATE, "").replace(HANDOFF_CONTROLS, "").replace(HANDOFF_FORMAT, "").replace(LINE_SEPARATORS, "\n");
  }

  // src/chunk.ts
  function truncateUtf16(text, maxLength) {
    if (maxLength <= 0) return "";
    if (text.length <= maxLength) return text;
    let end = maxLength;
    const code = text.charCodeAt(end - 1);
    if (code >= 55296 && code <= 56319) end -= 1;
    return text.slice(0, end);
  }

  // src/reply-card.ts
  var REPLY_CARD_MODES = ["smart", "compact", "expanded", "classic"];
  var REPLY_CARD_MODE_LABELS = {
    smart: "\u667A\u80FD\u6298\u53E0\uFF08\u63A8\u8350\uFF09",
    compact: "\u7CBE\u7B80\u9996\u5C4F",
    expanded: "\u6B63\u6587\u5C55\u5F00",
    classic: "\u7ECF\u5178\u6C14\u6CE1"
  };
  function isReplyCardMode(value) {
    return typeof value === "string" && REPLY_CARD_MODES.includes(value);
  }
  function normalizeReplyCardMode(value) {
    return isReplyCardMode(value) ? value : "smart";
  }

  // src/config.ts
  var ASYNC_REPLY_TITLE_MODES = [
    "default",
    "custom",
    "hidden"
  ];
  function isAsyncReplyTitleMode(value) {
    return typeof value === "string" && ASYNC_REPLY_TITLE_MODES.includes(value);
  }
  function normalizeAsyncReplyTitleMode(value) {
    return isAsyncReplyTitleMode(value) ? value : "default";
  }
  var MAX_ASYNC_WAIT_NOTICE_LENGTH = 300;
  var MAX_ASYNC_REPLY_TITLE_LENGTH = 120;
  function normalizeAsyncWaitNotice(value) {
    if (typeof value !== "string") return "";
    const text = truncateUtf16(
      sanitizeHandoffText(value.replace(/\r\n?/g, "\n")).trim(),
      MAX_ASYNC_WAIT_NOTICE_LENGTH
    );
    return text.trimEnd();
  }
  function normalizeAsyncReplyTitleCustom(value) {
    if (typeof value !== "string") return "";
    const text = truncateUtf16(
      collapseInlineUnrenderable(value).replace(/\s+/g, " ").trim(),
      MAX_ASYNC_REPLY_TITLE_LENGTH
    );
    return text.trimEnd();
  }
  var REPLY_TIMEOUT_MINUTES = { min: 1, max: 60, default: 2 };
  var GROUP_RECENT_CONTEXT_MAX = 50;
  var GROUP_OVERRIDE_PATTERN = /^(oc_[^\s=]{1,200})=(\d{1,3})$/;
  function normalizeGroupRecentContextMessages(value) {
    let parsed;
    if (typeof value === "number") parsed = value;
    else if (typeof value === "string" && value.trim() !== "") parsed = Number(value);
    else return 0;
    if (!Number.isFinite(parsed)) return 0;
    return Math.min(GROUP_RECENT_CONTEXT_MAX, Math.max(0, Math.trunc(parsed)));
  }
  function normalizeGroupRecentContextOverrides(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = /* @__PURE__ */ new Map();
    for (const item of raw.slice(0, 200)) {
      if (typeof item !== "string") continue;
      for (const line of item.split(/\r?\n/)) {
        const match = GROUP_OVERRIDE_PATTERN.exec(line.trim());
        if (!match) continue;
        const count = normalizeGroupRecentContextMessages(match[2]);
        seen.set(match[1], count);
      }
    }
    return [...seen.entries()].slice(0, GROUP_RECENT_CONTEXT_MAX).map(([chatId, count]) => `${chatId}=${count}`);
  }
  var DEFAULT_CONFIG = {
    appId: "",
    domain: "feishu",
    botName: "",
    dmAllowlist: [],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    groupReplyMode: "in-place",
    groupThreadMode: false,
    routableBots: [],
    onItReaction: true,
    showProgress: false,
    replyTimeoutMinutes: REPLY_TIMEOUT_MINUTES.default,
    asyncPushEnabled: true,
    asyncWaitNoticeDm: "",
    asyncWaitNoticeGroup: "",
    asyncReplyTitleMode: "default",
    asyncReplyTitleCustom: "",
    itemCardsEnabled: true,
    imageTransferEnabled: true,
    fileTransferEnabled: true,
    docReadingEnabled: true,
    replyCardMode: "smart",
    groupRecentContextMessages: 0,
    groupRecentContextOverrides: []
  };
  var DEFAULT_APP_NAME = "Feishu App";
  function isBlankAppProfile(app) {
    return app.appId.trim() === "" && app.name.trim() === DEFAULT_APP_NAME && app.enabled === true && app.domain === DEFAULT_CONFIG.domain && app.botName.trim() === "" && app.dmAllowlist.length === 0 && app.groupsEnabled === DEFAULT_CONFIG.groupsEnabled && app.groupAllowlist.length === 0 && app.groupSenderAllowlist.length === 0 && app.groupReplyMode === DEFAULT_CONFIG.groupReplyMode && app.groupThreadMode === DEFAULT_CONFIG.groupThreadMode && app.routableBots.length === 0 && app.onItReaction === DEFAULT_CONFIG.onItReaction && app.showProgress === DEFAULT_CONFIG.showProgress && app.replyTimeoutMinutes === DEFAULT_CONFIG.replyTimeoutMinutes && app.asyncPushEnabled === DEFAULT_CONFIG.asyncPushEnabled && app.asyncWaitNoticeDm === "" && app.asyncWaitNoticeGroup === "" && app.asyncReplyTitleMode === "default" && app.asyncReplyTitleCustom === "" && app.itemCardsEnabled === DEFAULT_CONFIG.itemCardsEnabled && app.imageTransferEnabled === DEFAULT_CONFIG.imageTransferEnabled && app.fileTransferEnabled === DEFAULT_CONFIG.fileTransferEnabled && app.docReadingEnabled === DEFAULT_CONFIG.docReadingEnabled && app.replyCardMode === DEFAULT_CONFIG.replyCardMode && app.groupRecentContextMessages === DEFAULT_CONFIG.groupRecentContextMessages && app.groupRecentContextOverrides.length === 0;
  }

  // src/panel/state.ts
  function decideView(config) {
    return config.appId.trim() !== "" && config.hasSecret ? "settings" : "setup";
  }
  function setupDeleteNeedsOwnerConfirm(view, error) {
    return view === "setup" && error === "\u8BE5\u5E94\u7528\u5DF2\u914D\u7F6E\uFF0C\u672A\u5220\u9664\u3002";
  }
  function blankCleanupNotice(input) {
    const skipped = input.skipped > 0 ? `\uFF0C${input.skipped} \u4E2A\u5E94\u7528\u5DF2\u914D\u7F6E\uFF0C\u5DF2\u8DF3\u8FC7` : "";
    const failed = input.failed > 0 ? `\uFF0C${input.failed} \u4E2A\u5220\u9664\u5931\u8D25` : "";
    const warned = input.warned > 0 ? `\uFF0C${input.warned} \u4E2A\u6E05\u7406\u4E0D\u5B8C\u6574` : "";
    if (input.removed > 0) {
      return {
        text: `\u5DF2\u6E05\u7406 ${input.removed} \u4E2A\u672A\u914D\u7F6E\u5E94\u7528${skipped}${failed}${warned}\u3002`,
        tone: input.warned > 0 || input.failed > 0 ? "danger" : "success"
      };
    }
    if (input.skipped > 0 || input.failed > 0) {
      return { text: `\u6CA1\u6709\u5220\u9664\u4EFB\u4F55\u5E94\u7528${skipped}${failed}${warned}\u3002`, tone: "info" };
    }
    if (input.warned > 0) {
      return { text: `\u6CA1\u6709\u5220\u9664\u4EFB\u4F55\u5E94\u7528${warned}\u3002`, tone: "danger" };
    }
    return { text: "\u6CA1\u6709\u53EF\u6E05\u7406\u7684\u672A\u914D\u7F6E\u5E94\u7528\u3002", tone: "info" };
  }
  var CONNECTION_LABEL = {
    connected: "\u5DF2\u8FDE\u63A5",
    connecting: "\u8FDE\u63A5\u4E2D",
    disconnected: "\u672A\u8FDE\u63A5",
    error: "\u8FDE\u63A5\u9519\u8BEF"
  };
  var CONNECTION_TONE = {
    connected: "success",
    connecting: "accent",
    disconnected: "neutral",
    error: "danger"
  };
  var DOMAIN_LABEL = {
    feishu: "\u98DE\u4E66\uFF08\u4E2D\u56FD\uFF09",
    lark: "Lark\uFF08\u56FD\u9645\u7248\uFF09"
  };
  var TEXT_DRAFT_KEYS = [
    "dmAllowlist",
    "groupAllowlist",
    "groupSenderAllowlist",
    "groupRecentContextOverrides",
    "asyncWaitNoticeDm",
    "asyncWaitNoticeGroup",
    "asyncReplyTitleCustom"
  ];
  var DISCRETE_DRAFT_KEYS = [
    "name",
    "enabled",
    "botName",
    "groupsEnabled",
    "groupReplyMode",
    "groupThreadMode",
    "routableBots",
    "onItReaction",
    "showProgress",
    "replyTimeoutMinutes",
    "asyncPushEnabled",
    "asyncReplyTitleMode",
    "itemCardsEnabled",
    "imageTransferEnabled",
    "fileTransferEnabled",
    "docReadingEnabled",
    "replyCardMode",
    "groupRecentContextMessages"
  ];
  function isDiscreteDraftKey(key) {
    return DISCRETE_DRAFT_KEYS.includes(key);
  }
  function draftFromConfig(config) {
    return {
      name: config.name,
      enabled: config.enabled,
      appId: config.appId,
      domain: config.domain,
      botName: config.botName,
      dmAllowlist: idsToText(config.dmAllowlist),
      groupsEnabled: config.groupsEnabled,
      groupAllowlist: idsToText(config.groupAllowlist),
      groupSenderAllowlist: idsToText(config.groupSenderAllowlist),
      groupReplyMode: config.groupReplyMode,
      groupThreadMode: config.groupThreadMode,
      routableBots: [...config.routableBots],
      onItReaction: config.onItReaction,
      showProgress: config.showProgress,
      replyTimeoutMinutes: config.replyTimeoutMinutes,
      asyncPushEnabled: config.asyncPushEnabled,
      asyncWaitNoticeDm: config.asyncWaitNoticeDm,
      asyncWaitNoticeGroup: config.asyncWaitNoticeGroup,
      asyncReplyTitleMode: config.asyncReplyTitleMode,
      asyncReplyTitleCustom: config.asyncReplyTitleCustom,
      itemCardsEnabled: config.itemCardsEnabled,
      imageTransferEnabled: config.imageTransferEnabled,
      fileTransferEnabled: config.fileTransferEnabled,
      docReadingEnabled: config.docReadingEnabled,
      replyCardMode: config.replyCardMode,
      groupRecentContextMessages: config.groupRecentContextMessages,
      groupRecentContextOverrides: idsToText(config.groupRecentContextOverrides)
    };
  }
  function parseIdLines(text) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const raw of text.split(/\r?\n/)) {
      const value = raw.trim();
      if (!value || value.startsWith("#")) continue;
      if (seen.has(value)) continue;
      seen.add(value);
      out.push(value);
    }
    return out;
  }
  function idsToText(ids) {
    return ids.join("\n");
  }
  function parseGroupRecentContextOverrideText(text) {
    return normalizeGroupRecentContextOverrides([text]);
  }
  function isStringTextDraftKey(key) {
    return key === "asyncWaitNoticeDm" || key === "asyncWaitNoticeGroup" || key === "asyncReplyTitleCustom";
  }
  function normalizeStringTextDraft(key, text) {
    return key === "asyncReplyTitleCustom" ? normalizeAsyncReplyTitleCustom(text) : normalizeAsyncWaitNotice(text);
  }
  function parsedTextKey(draft, key) {
    return key === "groupRecentContextOverrides" ? parseGroupRecentContextOverrideText(draft[key]) : parseIdLines(draft[key]);
  }
  function appendAllowedId(text, id) {
    const value = id.trim();
    if (!value) return text;
    const ids = parseIdLines(text);
    if (ids.includes(value)) return text;
    const kept = text.replace(/\s+$/, "");
    return kept ? `${kept}
${value}` : value;
  }
  var RequestGeneration = class {
    generation = 0;
    /** Starts a new request and returns its token. */
    next() {
      this.generation += 1;
      return this.generation;
    }
    /** Invalidates every in-flight response. */
    invalidate() {
      this.generation += 1;
    }
    /** True only for the newest request. */
    isCurrent(token) {
      return token === this.generation;
    }
  };
  function startSessionRequest(gate, stamp, current) {
    if (!stamp.mounted || !current.mounted || stamp.profileId !== current.profileId) {
      return null;
    }
    return gate.next();
  }
  function sessionResponseIsCurrent(gate, token, stamp, current) {
    return stamp.mounted && current.mounted && stamp.profileId === current.profileId && gate.isCurrent(token);
  }
  function mergeGroupIds(text, ids) {
    let next = text;
    const seen = new Set(parseIdLines(next));
    for (const raw of ids) {
      const id = raw.trim();
      if (id.length <= 3 || !id.startsWith("oc_") || seen.has(id)) continue;
      seen.add(id);
      next = appendAllowedId(next, id);
    }
    return next;
  }
  function draftToInput(draft) {
    return {
      name: draft.name.trim(),
      enabled: draft.enabled,
      appId: draft.appId.trim(),
      domain: draft.domain,
      botName: draft.botName.trim(),
      dmAllowlist: parseIdLines(draft.dmAllowlist),
      groupsEnabled: draft.groupsEnabled,
      groupAllowlist: parseIdLines(draft.groupAllowlist),
      groupSenderAllowlist: parseIdLines(draft.groupSenderAllowlist),
      groupReplyMode: draft.groupReplyMode,
      groupThreadMode: draft.groupThreadMode,
      routableBots: draft.routableBots,
      onItReaction: draft.onItReaction,
      showProgress: draft.showProgress,
      replyTimeoutMinutes: draft.replyTimeoutMinutes,
      asyncPushEnabled: draft.asyncPushEnabled,
      asyncWaitNoticeDm: normalizeAsyncWaitNotice(draft.asyncWaitNoticeDm),
      asyncWaitNoticeGroup: normalizeAsyncWaitNotice(draft.asyncWaitNoticeGroup),
      asyncReplyTitleMode: normalizeAsyncReplyTitleMode(draft.asyncReplyTitleMode),
      asyncReplyTitleCustom: normalizeAsyncReplyTitleCustom(draft.asyncReplyTitleCustom),
      itemCardsEnabled: draft.itemCardsEnabled,
      imageTransferEnabled: draft.imageTransferEnabled,
      fileTransferEnabled: draft.fileTransferEnabled,
      docReadingEnabled: draft.docReadingEnabled,
      replyCardMode: draft.replyCardMode,
      groupRecentContextMessages: draft.groupRecentContextMessages,
      groupRecentContextOverrides: parseGroupRecentContextOverrideText(
        draft.groupRecentContextOverrides
      )
    };
  }
  function sameList(left, right) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }
  function dirtyTextKeys(draft, saved) {
    return TEXT_DRAFT_KEYS.filter((key) => {
      if (isStringTextDraftKey(key)) {
        return normalizeStringTextDraft(key, draft[key]) !== saved[key];
      }
      return !sameList(parsedTextKey(draft, key), saved[key]);
    });
  }
  function countDirtyTextKeys(draft, saved) {
    return dirtyTextKeys(draft, saved).length;
  }
  function textKeyForRefused(kind) {
    if (kind === "dm") return "dmAllowlist";
    if (kind === "group-sender") return "groupSenderAllowlist";
    return "groupAllowlist";
  }
  function withTextDraft(draft, key, text) {
    switch (key) {
      case "dmAllowlist":
        return { ...draft, dmAllowlist: text };
      case "groupAllowlist":
        return { ...draft, groupAllowlist: text };
      case "groupSenderAllowlist":
        return { ...draft, groupSenderAllowlist: text };
      case "groupRecentContextOverrides":
        return { ...draft, groupRecentContextOverrides: text };
      case "asyncWaitNoticeDm":
        return { ...draft, asyncWaitNoticeDm: text };
      case "asyncWaitNoticeGroup":
        return { ...draft, asyncWaitNoticeGroup: text };
      case "asyncReplyTitleCustom":
        return { ...draft, asyncReplyTitleCustom: text };
    }
  }
  function buildDiscreteSaveInput(saved, patch) {
    const merged = draftFromConfig(saved);
    if (patch.name !== void 0) merged.name = patch.name;
    if (patch.enabled !== void 0) merged.enabled = patch.enabled;
    if (patch.botName !== void 0) merged.botName = patch.botName;
    if (patch.groupsEnabled !== void 0) merged.groupsEnabled = patch.groupsEnabled;
    if (patch.groupReplyMode !== void 0) merged.groupReplyMode = patch.groupReplyMode;
    if (patch.groupThreadMode !== void 0) merged.groupThreadMode = patch.groupThreadMode;
    if (patch.routableBots !== void 0) merged.routableBots = [...patch.routableBots];
    if (patch.onItReaction !== void 0) merged.onItReaction = patch.onItReaction;
    if (patch.showProgress !== void 0) merged.showProgress = patch.showProgress;
    if (patch.replyTimeoutMinutes !== void 0) {
      merged.replyTimeoutMinutes = patch.replyTimeoutMinutes;
    }
    if (patch.asyncPushEnabled !== void 0) merged.asyncPushEnabled = patch.asyncPushEnabled;
    if (patch.asyncReplyTitleMode !== void 0) {
      merged.asyncReplyTitleMode = patch.asyncReplyTitleMode;
    }
    if (patch.itemCardsEnabled !== void 0) merged.itemCardsEnabled = patch.itemCardsEnabled;
    if (patch.imageTransferEnabled !== void 0) {
      merged.imageTransferEnabled = patch.imageTransferEnabled;
    }
    if (patch.fileTransferEnabled !== void 0) {
      merged.fileTransferEnabled = patch.fileTransferEnabled;
    }
    if (patch.docReadingEnabled !== void 0) {
      merged.docReadingEnabled = patch.docReadingEnabled;
    }
    if (patch.replyCardMode !== void 0) merged.replyCardMode = patch.replyCardMode;
    if (patch.groupRecentContextMessages !== void 0) {
      merged.groupRecentContextMessages = patch.groupRecentContextMessages;
    }
    return draftToInput(merged);
  }
  function buildTextSaveInput(saved, draft) {
    return {
      ...draftToInput(draft),
      name: saved.name,
      enabled: saved.enabled,
      appId: saved.appId,
      domain: saved.domain
    };
  }
  function addToList(list, id) {
    const value = id.trim();
    if (!value || list.includes(value)) return [...list];
    return [...list, value];
  }
  function buildRefusedSaveInput(saved, kind, id) {
    const input = draftToInput(draftFromConfig(saved));
    if (kind === "dm") input.dmAllowlist = addToList(input.dmAllowlist, id);
    else if (kind === "group-sender") input.groupSenderAllowlist = addToList(input.groupSenderAllowlist, id);
    else input.groupAllowlist = addToList(input.groupAllowlist, id);
    return input;
  }
  function appendRefusedToDraft(draft, kind, id) {
    const key = textKeyForRefused(kind);
    return withTextDraft(draft, key, appendAllowedId(draft[key], id));
  }
  function revertTextDraft(draft, saved) {
    return {
      ...draft,
      dmAllowlist: idsToText(saved.dmAllowlist),
      groupAllowlist: idsToText(saved.groupAllowlist),
      groupSenderAllowlist: idsToText(saved.groupSenderAllowlist),
      groupRecentContextOverrides: idsToText(saved.groupRecentContextOverrides),
      asyncWaitNoticeDm: saved.asyncWaitNoticeDm,
      asyncWaitNoticeGroup: saved.asyncWaitNoticeGroup,
      asyncReplyTitleCustom: saved.asyncReplyTitleCustom
    };
  }
  function mergeConfigIntoDraft(next, draft, previous, pendingDiscreteKeys = /* @__PURE__ */ new Set()) {
    const merged = draftFromConfig(next);
    for (const key of TEXT_DRAFT_KEYS) {
      if (isStringTextDraftKey(key)) {
        const draftValue = normalizeStringTextDraft(key, draft[key]);
        if (draftValue === next[key]) continue;
        if (draftValue !== previous[key]) merged[key] = draft[key];
        continue;
      }
      const draftList = parsedTextKey(draft, key);
      if (key === "groupRecentContextOverrides") {
        if (sameList(draftList, next[key])) continue;
        if (!sameList(draftList, previous[key])) merged[key] = draft[key];
        continue;
      }
      if (!sameList(draftList, previous[key])) merged[key] = draft[key];
    }
    if (draft.appId.trim() !== previous.appId.trim()) merged.appId = draft.appId;
    if (draft.domain !== previous.domain) merged.domain = draft.domain;
    if (pendingDiscreteKeys.has("name")) merged.name = draft.name;
    if (pendingDiscreteKeys.has("enabled")) merged.enabled = draft.enabled;
    if (pendingDiscreteKeys.has("botName")) merged.botName = draft.botName;
    if (pendingDiscreteKeys.has("groupsEnabled")) merged.groupsEnabled = draft.groupsEnabled;
    if (pendingDiscreteKeys.has("groupReplyMode")) merged.groupReplyMode = draft.groupReplyMode;
    if (pendingDiscreteKeys.has("groupThreadMode")) merged.groupThreadMode = draft.groupThreadMode;
    if (pendingDiscreteKeys.has("routableBots")) merged.routableBots = [...draft.routableBots];
    if (pendingDiscreteKeys.has("onItReaction")) merged.onItReaction = draft.onItReaction;
    if (pendingDiscreteKeys.has("showProgress")) merged.showProgress = draft.showProgress;
    if (pendingDiscreteKeys.has("replyTimeoutMinutes")) {
      merged.replyTimeoutMinutes = draft.replyTimeoutMinutes;
    }
    if (pendingDiscreteKeys.has("asyncPushEnabled")) {
      merged.asyncPushEnabled = draft.asyncPushEnabled;
    }
    if (pendingDiscreteKeys.has("asyncReplyTitleMode")) {
      merged.asyncReplyTitleMode = draft.asyncReplyTitleMode;
    }
    if (pendingDiscreteKeys.has("itemCardsEnabled")) {
      merged.itemCardsEnabled = draft.itemCardsEnabled;
    }
    if (pendingDiscreteKeys.has("imageTransferEnabled")) {
      merged.imageTransferEnabled = draft.imageTransferEnabled;
    }
    if (pendingDiscreteKeys.has("fileTransferEnabled")) {
      merged.fileTransferEnabled = draft.fileTransferEnabled;
    }
    if (pendingDiscreteKeys.has("docReadingEnabled")) {
      merged.docReadingEnabled = draft.docReadingEnabled;
    }
    if (pendingDiscreteKeys.has("replyCardMode")) merged.replyCardMode = draft.replyCardMode;
    if (pendingDiscreteKeys.has("groupRecentContextMessages")) {
      merged.groupRecentContextMessages = draft.groupRecentContextMessages;
    }
    return merged;
  }
  function discreteValueMatches(draft, values, key) {
    switch (key) {
      case "name":
        return draft.name === values.name;
      case "enabled":
        return draft.enabled === values.enabled;
      case "botName":
        return draft.botName === values.botName;
      case "groupsEnabled":
        return draft.groupsEnabled === values.groupsEnabled;
      case "groupReplyMode":
        return draft.groupReplyMode === values.groupReplyMode;
      case "groupThreadMode":
        return draft.groupThreadMode === values.groupThreadMode;
      case "routableBots":
        return sameList(draft.routableBots, values.routableBots ?? []);
      case "onItReaction":
        return draft.onItReaction === values.onItReaction;
      case "showProgress":
        return draft.showProgress === values.showProgress;
      case "replyTimeoutMinutes":
        return draft.replyTimeoutMinutes === values.replyTimeoutMinutes;
      case "asyncPushEnabled":
        return draft.asyncPushEnabled === values.asyncPushEnabled;
      case "asyncReplyTitleMode":
        return draft.asyncReplyTitleMode === values.asyncReplyTitleMode;
      case "itemCardsEnabled":
        return draft.itemCardsEnabled === values.itemCardsEnabled;
      case "imageTransferEnabled":
        return draft.imageTransferEnabled === values.imageTransferEnabled;
      case "fileTransferEnabled":
        return draft.fileTransferEnabled === values.fileTransferEnabled;
      case "docReadingEnabled":
        return draft.docReadingEnabled === values.docReadingEnabled;
      case "replyCardMode":
        return draft.replyCardMode === values.replyCardMode;
      case "groupRecentContextMessages":
        return draft.groupRecentContextMessages === values.groupRecentContextMessages;
    }
  }
  function rollbackDiscreteDraft(draft, attempted, saved, keys) {
    let next = draft;
    for (const key of keys) {
      if (!discreteValueMatches(draft, attempted, key)) continue;
      switch (key) {
        case "name":
          next = { ...next, name: saved.name };
          break;
        case "enabled":
          next = { ...next, enabled: saved.enabled };
          break;
        case "botName":
          next = { ...next, botName: saved.botName };
          break;
        case "groupsEnabled":
          next = { ...next, groupsEnabled: saved.groupsEnabled };
          break;
        case "groupReplyMode":
          next = { ...next, groupReplyMode: saved.groupReplyMode };
          break;
        case "groupThreadMode":
          next = { ...next, groupThreadMode: saved.groupThreadMode };
          break;
        case "routableBots":
          next = { ...next, routableBots: [...saved.routableBots] };
          break;
        case "onItReaction":
          next = { ...next, onItReaction: saved.onItReaction };
          break;
        case "showProgress":
          next = { ...next, showProgress: saved.showProgress };
          break;
        case "replyTimeoutMinutes":
          next = { ...next, replyTimeoutMinutes: saved.replyTimeoutMinutes };
          break;
        case "asyncPushEnabled":
          next = { ...next, asyncPushEnabled: saved.asyncPushEnabled };
          break;
        case "asyncReplyTitleMode":
          next = { ...next, asyncReplyTitleMode: saved.asyncReplyTitleMode };
          break;
        case "itemCardsEnabled":
          next = { ...next, itemCardsEnabled: saved.itemCardsEnabled };
          break;
        case "imageTransferEnabled":
          next = { ...next, imageTransferEnabled: saved.imageTransferEnabled };
          break;
        case "fileTransferEnabled":
          next = { ...next, fileTransferEnabled: saved.fileTransferEnabled };
          break;
        case "docReadingEnabled":
          next = { ...next, docReadingEnabled: saved.docReadingEnabled };
          break;
        case "replyCardMode":
          next = { ...next, replyCardMode: saved.replyCardMode };
          break;
        case "groupRecentContextMessages":
          next = { ...next, groupRecentContextMessages: saved.groupRecentContextMessages };
          break;
      }
    }
    return next;
  }
  var INITIAL_QR_STATE = {
    status: "idle",
    session: null,
    error: null,
    busy: false
  };
  var QR_STATUS_LABEL = {
    idle: "\u672A\u5F00\u59CB",
    polling: "\u7B49\u5F85\u624B\u673A\u786E\u8BA4",
    success: "\u5DF2\u6210\u529F\u6388\u6743",
    error: "\u6388\u6743\u5931\u8D25",
    cancelled: "\u5DF2\u53D6\u6D88"
  };
  var QR_STATUS_TONE = {
    idle: "neutral",
    polling: "accent",
    success: "success",
    error: "danger",
    cancelled: "warning"
  };
  function qrReducer(state, action) {
    switch (action.type) {
      case "reset":
        return INITIAL_QR_STATE;
      case "start":
        return { status: "idle", session: null, error: null, busy: true };
      case "ready":
        return { status: "polling", session: action.session, error: null, busy: false };
      case "failed":
        return { status: "error", session: null, error: action.error, busy: false };
      case "cancel-requested":
        return { ...state, busy: true };
      case "update":
        switch (action.event.status) {
          case "success":
            return { status: "success", session: null, error: null, busy: false };
          case "error":
            return {
              status: "error",
              session: null,
              error: action.event.error ?? "\u6388\u6743\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5\u3002",
              busy: false
            };
          case "cancelled":
            return {
              status: "cancelled",
              session: null,
              error: action.event.error ?? "\u6388\u6743\u5DF2\u53D6\u6D88\u3002",
              busy: false
            };
          case "polling":
          default:
            return { ...state, status: "polling", busy: false };
        }
    }
  }
  function saveTargetProfile(config, profileId) {
    if (!profileId) return config.apps[0] ?? null;
    return config.apps.find((app) => app.id === profileId) ?? null;
  }
  var PendingDiscreteTracker = class {
    byProfile = /* @__PURE__ */ new Map();
    /** Records that one more queued save carries each key for this profile. */
    retain(profileId, keys) {
      if (keys.length === 0) return;
      let counts = this.byProfile.get(profileId);
      if (!counts) {
        counts = /* @__PURE__ */ new Map();
        this.byProfile.set(profileId, counts);
      }
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    /** Drops one reference per key; a key with no reference left stops holding. */
    release(profileId, keys) {
      const counts = this.byProfile.get(profileId);
      if (!counts) return;
      for (const key of keys) {
        const count = counts.get(key) ?? 0;
        if (count <= 1) counts.delete(key);
        else counts.set(key, count - 1);
      }
      if (counts.size === 0) this.byProfile.delete(profileId);
    }
    /** The in-flight keys of exactly this profile, never another app's. */
    keysFor(profileId) {
      return new Set(this.byProfile.get(profileId)?.keys() ?? []);
    }
    /** How many queued saves still carry this key; exposed for tests. */
    countFor(profileId, key) {
      return this.byProfile.get(profileId)?.get(key) ?? 0;
    }
    /** True when no profile has anything in flight. */
    get empty() {
      return this.byProfile.size === 0;
    }
  };
  function isBlankProfile(app) {
    return app.hasSecret === false && isBlankAppProfile(app);
  }
  function blankProfileIds(apps) {
    return apps.filter((app) => isBlankProfile(app)).map((app) => app.id);
  }
  function profileById(config, id) {
    if (id) {
      const found = config.apps.find((app) => app.id === id);
      if (found) return found;
    }
    return config.apps[0] ?? null;
  }
  function statusForProfile(status, profileId) {
    if (!status) return null;
    if (profileId) {
      return status.profiles.find((profile) => profile.id === profileId) ?? null;
    }
    return status.profiles[0] ?? null;
  }
  function profileLabel(profile) {
    return profile.name.trim() || profile.botName.trim() || "Feishu App";
  }
  var SaveQueue = class {
    tail = Promise.resolve();
    run(task) {
      const next = this.tail.then(task, task);
      this.tail = next.then(
        () => void 0,
        () => void 0
      );
      return next;
    }
  };
  function isUnconfiguredProfile(app) {
    return Boolean(app) && app.appId.trim() === "" && app.hasSecret !== true;
  }
  var OFFICIAL_EXTERNAL_HOSTS = [
    "accounts.feishu.cn",
    "accounts.larksuite.com",
    "open.feishu.cn",
    "open.larksuite.com",
    "applink.feishu.cn",
    "applink.larksuite.com"
  ];
  function isSafeExternalUrl(url) {
    if (typeof url !== "string" || !url.trim()) return false;
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== "https:") return false;
      return OFFICIAL_EXTERNAL_HOSTS.includes(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  // src/panel/api.ts
  var NO_FRAME_MESSAGE = "\u8FD9\u4E2A\u9762\u677F\u9700\u8981\u5728 Orca \u684C\u9762\u5E94\u7528\u4E2D\u6253\u5F00\uFF1A\u5F53\u524D\u73AF\u5883\u6CA1\u6709 window.orca\uFF0C\u65E0\u6CD5\u8FDE\u63A5\u63D2\u4EF6 worker\u3002";
  function frameApi() {
    if (typeof window === "undefined") return void 0;
    return window.orca;
  }
  async function request(name, input, options) {
    const frame2 = frameApi();
    if (!frame2) throw new Error(NO_FRAME_MESSAGE);
    const cleanInput = input === void 0 ? void 0 : JSON.parse(JSON.stringify(input));
    return frame2.plugin.request(name, cleanInput, options);
  }
  function describeError(error, fallback = "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u67E5\u770B\u63D2\u4EF6\u65E5\u5FD7\u3002") {
    const message = error && typeof error === "object" && "message" in error ? String(error.message ?? "").trim() : error instanceof Error ? error.message.trim() : "";
    if (!message) return fallback;
    return message.length > 300 ? `${message.slice(0, 300)}\u2026` : message;
  }
  async function openExternal(url) {
    if (!isSafeExternalUrl(url)) return false;
    const shell = frameApi()?.shell;
    if (!shell) return false;
    const result = await shell.openExternal(url);
    return result.opened;
  }

  // node_modules/preact/jsx-runtime/dist/jsxRuntime.module.js
  var f3 = 0;
  function u3(e3, t3, n2, o3, i3, u4) {
    t3 || (t3 = {});
    var a3, c3, p3 = t3;
    if ("ref" in p3) for (c3 in p3 = {}, t3) "ref" == c3 ? a3 = t3[c3] : p3[c3] = t3[c3];
    var l3 = { type: e3, props: p3, key: n2, ref: a3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: --f3, __i: -1, __u: 0, __source: i3, __self: u4 };
    if ("function" == typeof e3 && (a3 = e3.defaultProps)) for (c3 in a3) void 0 === p3[c3] && (p3[c3] = a3[c3]);
    return l.vnode && l.vnode(l3), l3;
  }

  // src/panel/components.tsx
  function BrandMark() {
    return /* @__PURE__ */ u3("svg", { class: "brand-mark", viewBox: "0 0 24 24", width: "20", height: "20", "aria-hidden": "true", children: [
      /* @__PURE__ */ u3("rect", { x: "2.5", y: "4", width: "12", height: "9", rx: "2.5", fill: "currentColor", opacity: "0.9" }),
      /* @__PURE__ */ u3("path", { d: "M5.2 13.2v3.3l3.3-3.3z", fill: "currentColor", opacity: "0.9" }),
      /* @__PURE__ */ u3(
        "rect",
        {
          x: "9.5",
          y: "9.5",
          width: "12",
          height: "8.5",
          rx: "2.5",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.6"
        }
      ),
      /* @__PURE__ */ u3(
        "path",
        {
          d: "M18.2 18.2v2.8l-2.9-2.8z",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.6",
          "stroke-linejoin": "round"
        }
      )
    ] });
  }
  function Chevron() {
    return /* @__PURE__ */ u3("svg", { class: "select-chevron", viewBox: "0 0 16 16", width: "14", height: "14", "aria-hidden": "true", children: /* @__PURE__ */ u3(
      "path",
      {
        d: "m4 6 4 4 4-4",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.6",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      }
    ) });
  }
  function StatusPill({
    tone,
    dot,
    children
  }) {
    return /* @__PURE__ */ u3("span", { class: `pill pill-${tone}`, children: [
      dot ? /* @__PURE__ */ u3("span", { class: "pill-dot" }) : null,
      children
    ] });
  }
  function Card({
    title,
    description,
    actions,
    children
  }) {
    return /* @__PURE__ */ u3("section", { class: "card", children: [
      title || description || actions ? /* @__PURE__ */ u3("header", { class: "card-head", children: [
        /* @__PURE__ */ u3("div", { class: "card-head-text", children: [
          title ? /* @__PURE__ */ u3("h2", { class: "card-title", children: title }) : null,
          description ? /* @__PURE__ */ u3("p", { class: "card-desc", children: description }) : null
        ] }),
        actions ? /* @__PURE__ */ u3("div", { class: "card-actions", children: actions }) : null
      ] }) : null,
      children
    ] });
  }
  function Field({
    label,
    hint,
    htmlFor,
    children
  }) {
    return /* @__PURE__ */ u3("div", { class: "field", children: [
      /* @__PURE__ */ u3("label", { class: "field-label", for: htmlFor, children: label }),
      children,
      hint ? /* @__PURE__ */ u3("p", { class: "field-hint", children: hint }) : null
    ] });
  }
  function Switch({
    checked,
    onChange,
    label,
    hint,
    disabled
  }) {
    return /* @__PURE__ */ u3("label", { class: `switch-row ${disabled ? "is-disabled" : ""}`, children: [
      /* @__PURE__ */ u3("span", { class: "switch-text", children: [
        /* @__PURE__ */ u3("span", { class: "switch-label", children: label }),
        hint ? /* @__PURE__ */ u3("span", { class: "switch-hint", children: hint }) : null
      ] }),
      /* @__PURE__ */ u3(
        "button",
        {
          type: "button",
          class: "switch",
          role: "switch",
          "aria-checked": checked ? "true" : "false",
          disabled,
          onClick: () => onChange(!checked),
          children: /* @__PURE__ */ u3("span", { class: "switch-thumb" })
        }
      )
    ] });
  }
  function Alert({
    tone = "danger",
    children
  }) {
    return /* @__PURE__ */ u3("div", { class: `alert alert-${tone}`, role: "alert", children });
  }
  function Toast({
    text,
    tone,
    lifted
  }) {
    return /* @__PURE__ */ u3("div", { class: `toast toast-${tone} ${lifted ? "toast-lifted" : ""}`, role: "status", "aria-live": "polite", children: text });
  }
  function Modal({
    title,
    children,
    confirmLabel,
    secondaryLabel,
    danger,
    busy,
    onConfirm,
    onSecondary,
    onCancel
  }) {
    return /* @__PURE__ */ u3("div", { class: "modal-backdrop", role: "dialog", "aria-modal": "true", "aria-label": String(title), children: /* @__PURE__ */ u3("div", { class: "modal", children: [
      /* @__PURE__ */ u3("h2", { class: "modal-title", children: title }),
      /* @__PURE__ */ u3("div", { class: "modal-body", children }),
      /* @__PURE__ */ u3("div", { class: "modal-actions", children: [
        /* @__PURE__ */ u3("button", { type: "button", class: "btn", onClick: onCancel, disabled: busy, children: "\u53D6\u6D88" }),
        secondaryLabel !== void 0 ? /* @__PURE__ */ u3("button", { type: "button", class: "btn", onClick: onSecondary, disabled: busy, children: secondaryLabel }) : null,
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: danger ? "btn btn-danger" : "btn btn-primary",
            onClick: onConfirm,
            disabled: busy,
            children: confirmLabel
          }
        )
      ] })
    ] }) });
  }
  function Skeleton({ width, height }) {
    return /* @__PURE__ */ u3("div", { class: "skeleton", style: { width, height } });
  }
  function EmptyState({
    title,
    hint
  }) {
    return /* @__PURE__ */ u3("div", { class: "empty", children: [
      /* @__PURE__ */ u3("p", { class: "empty-title", children: title }),
      hint ? /* @__PURE__ */ u3("p", { class: "empty-hint", children: hint }) : null
    ] });
  }

  // src/panel/settings.tsx
  function botOptions(bots, current) {
    const options = bots.map((bot) => ({
      value: bot.name,
      label: bot.paused ? `${bot.name}\uFF08\u5DF2\u6682\u505C\uFF09` : bot.name
    }));
    if (current && !options.some((option) => option.value === current)) {
      options.unshift({ value: current, label: `${current}\uFF08\u5F53\u524D\u914D\u7F6E\uFF09` });
    }
    return options;
  }
  function formatRelativeTime(at, now = Date.now()) {
    if (!Number.isFinite(at) || at <= 0) return "\u65F6\u95F4\u672A\u77E5";
    const seconds = Math.max(0, Math.round((now - at) / 1e3));
    if (seconds < 60) return "\u521A\u521A";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} \u5206\u949F\u524D`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} \u5C0F\u65F6\u524D`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days} \u5929\u524D`;
    return new Date(at).toLocaleDateString();
  }
  function refusedKindLabel(kind) {
    return kind === "dm" ? "DM" : kind === "group-sender" ? "\u7FA4\u53D1\u9001\u8005" : "\u7FA4\u804A";
  }
  function refusedBadgeClass(kind) {
    return kind === "dm" ? "badge-accent" : kind === "group-sender" ? "badge-warn" : "badge-neutral";
  }
  function refusedAddLabel(kind) {
    if (kind === "dm") return "\u7ACB\u5373\u52A0\u5165 DM \u540D\u5355";
    if (kind === "group-sender") return "\u7ACB\u5373\u52A0\u5165\u7FA4\u53D1\u9001\u8005\u540D\u5355";
    return "\u7ACB\u5373\u52A0\u5165\u7FA4\u5217\u8868";
  }
  function refusedInSaved(config, entry) {
    if (entry.kind === "dm") return config.dmAllowlist.includes(entry.id);
    if (entry.kind === "group-sender") return config.groupSenderAllowlist.includes(entry.id);
    return config.groupAllowlist.includes(entry.id);
  }
  function Settings(props) {
    const { config, profileStatus, draft, textDirty, busyAny } = props;
    const state = profileStatus?.state ?? "disconnected";
    const connected = state === "connected" || state === "connecting";
    const missingCredentials = !config.appId.trim() || !config.hasSecret;
    const dmCount = parseIdLines(draft.dmAllowlist).length;
    const groupCount = parseIdLines(draft.groupAllowlist).length;
    const groupSenderCount = parseIdLines(draft.groupSenderAllowlist).length;
    return /* @__PURE__ */ u3("div", { class: "stack", children: [
      /* @__PURE__ */ u3("section", { class: "card hero-card", children: [
        /* @__PURE__ */ u3("div", { class: "hero-head", children: [
          /* @__PURE__ */ u3("div", { class: "hero-head-text", children: [
            /* @__PURE__ */ u3("div", { class: "hero-title-row", children: [
              /* @__PURE__ */ u3("h1", { class: "hero-title", children: profileLabel(config) }),
              /* @__PURE__ */ u3(StatusPill, { tone: CONNECTION_TONE[state], dot: true, children: CONNECTION_LABEL[state] }),
              textDirty ? /* @__PURE__ */ u3("span", { class: "badge badge-warn", children: "\u672A\u4FDD\u5B58" }) : null
            ] }),
            /* @__PURE__ */ u3("p", { class: "hero-sub", children: "Feishu / Lark \u6D88\u606F\u63A5\u5165 Orca Bot\u3002\u51ED\u636E\u53EA\u4FDD\u5B58\u5728\u672C\u673A\uFF1B\u591A\u4E2A\u5E94\u7528\u5404\u81EA\u72EC\u7ACB\u8FD0\u884C\u3002" })
          ] }),
          /* @__PURE__ */ u3("div", { class: "hero-actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-primary",
                disabled: busyAny || missingCredentials,
                title: missingCredentials ? "\u5148\u586B\u5199 App ID \u5E76\u4FDD\u5B58 App Secret" : void 0,
                onClick: props.onConnect,
                children: connected ? "\u91CD\u65B0\u8FDE\u63A5" : "\u8FDE\u63A5"
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn",
                disabled: busyAny || !connected,
                onClick: props.onDisconnect,
                children: "\u65AD\u5F00"
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ u3("div", { class: "summary", children: [
          /* @__PURE__ */ u3("span", { class: "summary-item", children: [
            /* @__PURE__ */ u3("span", { class: "summary-key", children: "Orca Bot" }),
            /* @__PURE__ */ u3("span", { class: "summary-value", children: draft.botName || "\u672A\u9009\u62E9" })
          ] }),
          /* @__PURE__ */ u3("span", { class: "summary-item", children: [
            /* @__PURE__ */ u3("span", { class: "summary-key", children: "\u5E94\u7528 ID" }),
            /* @__PURE__ */ u3("span", { class: "summary-value mono", children: config.appId || draft.appId || "\u672A\u914D\u7F6E" })
          ] }),
          /* @__PURE__ */ u3("span", { class: "summary-item", children: [
            /* @__PURE__ */ u3("span", { class: "summary-key", children: "\u5F00\u653E\u5E73\u53F0" }),
            /* @__PURE__ */ u3("span", { class: "summary-value", children: DOMAIN_LABEL[config.domain] })
          ] }),
          /* @__PURE__ */ u3("span", { class: "summary-item", children: [
            /* @__PURE__ */ u3("span", { class: "summary-key", children: "\u8BBF\u95EE\u7B56\u7565" }),
            /* @__PURE__ */ u3("span", { class: "summary-value", children: [
              "DM ",
              dmCount,
              " \u4E2A \xB7",
              " ",
              draft.groupsEnabled ? `\u7FA4\u804A ${groupCount} \u4E2A \xB7 \u7FA4\u53D1\u9001\u8005 ${groupSenderCount} \u4E2A` : "\u7FA4\u804A\u5173\u95ED"
            ] })
          ] })
        ] }),
        missingCredentials ? /* @__PURE__ */ u3("p", { class: "field-hint", children: [
          config.appId.trim() ? "App Secret \u672A\u4FDD\u5B58\u3002" : "App ID \u672A\u4FDD\u5B58\u3002",
          "\u8BF7\u5230\u300C\u5E94\u7528\u300D\u6807\u7B7E\u9875\u8865\u5168\u3002"
        ] }) : null,
        profileStatus?.error ? /* @__PURE__ */ u3(Alert, { children: [
          "\u6700\u8FD1\u9519\u8BEF\uFF1A",
          profileStatus.error
        ] }) : null,
        props.error ? /* @__PURE__ */ u3(Alert, { children: props.error }) : null
      ] }),
      /* @__PURE__ */ u3("nav", { class: "tabs", role: "tablist", "aria-label": "\u8BBE\u7F6E", children: [
        ["connect", "\u8FDE\u63A5"],
        ["access", "\u8BBF\u95EE\u63A7\u5236"],
        ["sessions", "\u4F1A\u8BDD\u7ED1\u5B9A"],
        ["app", "\u5E94\u7528"]
      ].map(([id, label]) => /* @__PURE__ */ u3(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": props.tab === id,
          class: `tab ${props.tab === id ? "is-active" : ""}`,
          onClick: () => props.onTab(id),
          children: label
        },
        id
      )) }),
      props.tab === "connect" ? /* @__PURE__ */ u3(ConnectionTab, { ...props }) : null,
      props.tab === "access" ? /* @__PURE__ */ u3(AccessTab, { ...props }) : null,
      props.tab === "sessions" ? /* @__PURE__ */ u3(SessionsTab, { ...props }) : null,
      props.tab === "app" ? /* @__PURE__ */ u3(AppTab, { ...props }) : null,
      /* @__PURE__ */ u3("p", { class: "footnote", children: "\u652F\u6301\u6587\u672C\u3001\u5F15\u7528\u56DE\u590D\u4E0E\u5408\u5E76\u8F6C\u53D1\uFF1B\u56FE\u7247\u53CC\u5411\u4F20\u8F93\u5F00\u542F\u65F6\u4F1A\u4E0B\u8F7D\u5165\u7AD9\u56FE\u7247\u5E76\u56DE\u4F20\u672C\u5730\u56FE\u7247\uFF0C\u957F\u56FE\u81EA\u52A8\u5207\u7247\u3002\u6700\u7EC8\u56DE\u590D\u6309\u6240\u9009\u9605\u8BFB\u6A21\u5F0F\u6E32\u67D3\u4E3A Card 2.0\uFF0C\u5931\u8D25\u65F6\u56DE\u9000\u4E3A\u5206\u6BB5 Markdown \u6587\u672C\uFF1B\u5378\u8F7D\u63D2\u4EF6\u4F1A\u5220\u9664\u4FDD\u5B58\u7684\u5BC6\u94A5\u4E0E\u6620\u5C04\u3002" })
    ] });
  }
  function ConnectionTab({
    draft,
    onDraftChange,
    onAutoSave,
    bots,
    botsError,
    botsLoading,
    busy,
    onRefreshBots
  }) {
    const options = botOptions(bots, draft.botName);
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3(
        Card,
        {
          title: "Orca Bot",
          description: "\u6BCF\u6761 Feishu \u6D88\u606F\u4F1A\u4F5C\u4E3A handoff \u53D1\u5230\u8FD9\u4E2A Bot \u7684\u4E00\u4E2A\u804A\u5929\uFF0C\u5E76\u8BFB\u53D6\u8BE5\u804A\u5929\u7684\u5B8C\u6574\u56DE\u590D\u3002",
          actions: /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-sm", disabled: busy || botsLoading, onClick: onRefreshBots, children: botsLoading ? "\u5237\u65B0\u4E2D\u2026" : "\u5237\u65B0 Bot \u5217\u8868" }),
          children: [
            /* @__PURE__ */ u3(Field, { label: "\u76EE\u6807 Bot", hint: botsError ? `\u8BFB\u53D6\u5931\u8D25\uFF1A${botsError}` : "\u5217\u8868\u4E2D\u5E26\u300C\uFF08\u5DF2\u6682\u505C\uFF09\u300D\u7684 Bot \u4ECD\u53EF\u4FDD\u5B58\uFF0C\u4F46\u6682\u505C\u65F6\u4E0D\u4F1A\u56DE\u590D\u3002", children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
              /* @__PURE__ */ u3(
                "select",
                {
                  class: "select",
                  value: draft.botName,
                  disabled: busy,
                  onChange: (event) => onAutoSave({ botName: event.currentTarget.value }),
                  children: [
                    draft.botName === "" ? /* @__PURE__ */ u3("option", { value: "", disabled: true, children: "\u9009\u62E9\u4E00\u4E2A Orca Bot" }) : null,
                    options.map((option) => /* @__PURE__ */ u3("option", { value: option.value, children: option.label }, option.value))
                  ]
                }
              ),
              /* @__PURE__ */ u3(Chevron, {})
            ] }) }),
            botsError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: botsError }) : null
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u56DE\u590D\u7B49\u5F85",
          description: "\u6BCF\u6761\u6D88\u606F\u6700\u591A\u7B49\u5F85\u591A\u4E45\u3002\u8D85\u65F6\u540E\u63D0\u793A\u5E76\u5904\u7406\u4E0B\u4E00\u6761\u6392\u961F\u6D88\u606F\uFF0C\u4E0D\u4F1A\u53D6\u6D88 Orca \u91CC\u6B63\u5728\u8DD1\u7684\u56DE\u5408\u3002",
          actions: /* @__PURE__ */ u3("span", { class: "value-chip", children: [
            draft.replyTimeoutMinutes,
            " \u5206\u949F"
          ] }),
          children: [
            /* @__PURE__ */ u3(
              "input",
              {
                class: "range",
                type: "range",
                min: REPLY_TIMEOUT_MINUTES.min,
                max: REPLY_TIMEOUT_MINUTES.max,
                step: 1,
                value: draft.replyTimeoutMinutes,
                "aria-label": "\u6700\u957F\u7B49\u5F85\u5206\u949F\u6570",
                onInput: (event) => onDraftChange({ replyTimeoutMinutes: Number(event.currentTarget.value) }),
                onChange: (event) => onAutoSave({ replyTimeoutMinutes: Number(event.currentTarget.value) })
              }
            ),
            /* @__PURE__ */ u3("div", { class: "range-scale", children: [
              /* @__PURE__ */ u3("span", { children: [
                REPLY_TIMEOUT_MINUTES.min,
                " \u5206\u949F"
              ] }),
              /* @__PURE__ */ u3("span", { children: [
                REPLY_TIMEOUT_MINUTES.max,
                " \u5206\u949F"
              ] })
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: [
              "\u9ED8\u8BA4 ",
              REPLY_TIMEOUT_MINUTES.default,
              " \u5206\u949F\u3002\u8C03\u5927\u540E\uFF0C\u8BE5\u98DE\u4E66\u4F1A\u8BDD\u7684\u6392\u961F\u6D88\u606F\u4F1A\u7B49\u66F4\u4E45\u3002"
            ] })
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u591A Bot \u8DEF\u7531",
          description: "\u9ED8\u8BA4\u6240\u6709\u6D88\u606F\u90FD\u53D1\u7ED9\u4E0A\u9762\u7684\u4E3B Bot\u3002\u52FE\u9009\u540E\uFF0C\u5728\u6D88\u606F\u5F00\u5934\u5199 /BotName \u5373\u53EF\u628A\u8FD9\u4E00\u6761\u8F6C\u7ED9\u8BE5 Bot\uFF1B\u6BCF\u4E2A\uFF08\u98DE\u4E66\u4F1A\u8BDD, Bot\uFF09\u7EF4\u62A4\u81EA\u5DF1\u7684 Orca \u804A\u5929\u3002\u672A\u52FE\u9009\u7684 Bot \u4E0D\u80FD\u88AB\u98DE\u4E66\u9A71\u52A8\u3002",
          actions: /* @__PURE__ */ u3("span", { class: "value-chip", children: [
            draft.routableBots.length,
            " \u4E2A\u53EF\u8DEF\u7531"
          ] }),
          children: [
            bots.length === 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u5148\u5237\u65B0 Bot \u5217\u8868\u3002\u5217\u8868\u4E3A\u7A7A\u65F6\u65E0\u6CD5\u52FE\u9009\uFF1B\u5DF2\u4FDD\u5B58\u7684\u8DEF\u7531\u540D\u5355\u4F1A\u4FDD\u7559\u3002" }) : /* @__PURE__ */ u3("div", { class: "check-list", children: bots.map((bot) => {
              const checked = draft.routableBots.some(
                (name) => name.toLowerCase() === bot.name.toLowerCase()
              );
              return /* @__PURE__ */ u3("label", { class: "check-row", children: [
                /* @__PURE__ */ u3(
                  "input",
                  {
                    type: "checkbox",
                    checked,
                    disabled: busy,
                    onChange: (event) => {
                      const next = event.currentTarget.checked ? [...draft.routableBots, bot.name] : draft.routableBots.filter(
                        (name) => name.toLowerCase() !== bot.name.toLowerCase()
                      );
                      const unique = next.filter(
                        (name, index) => next.findIndex(
                          (other) => other.toLowerCase() === name.toLowerCase()
                        ) === index
                      );
                      onAutoSave({ routableBots: unique });
                    }
                  }
                ),
                /* @__PURE__ */ u3("span", { class: "check-label", children: bot.name }),
                /* @__PURE__ */ u3("span", { class: "field-hint", children: bot.agent || "Orca Bot" })
              ] }, bot.id || bot.name);
            }) }),
            draft.routableBots.length > 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u5185\u7F6E\u547D\u4EE4\uFF1A/new \u91CD\u7F6E\u5F53\u524D\u4F1A\u8BDD\u6620\u5C04\uFF0C/status \u67E5\u770B\u7ED1\u5B9A\u72B6\u6001\u3002Bot \u540D\u79F0\u6309\u5927\u5C0F\u5199\u4E0D\u654F\u611F\u7CBE\u786E\u5339\u914D\u3002" }) : null
          ]
        }
      ),
      /* @__PURE__ */ u3(Card, { title: "\u5904\u7406\u72B6\u6001\u8868\u60C5", description: "\u6536\u5230\u6D88\u606F\u5E76\u5F00\u59CB\u5904\u7406\u65F6\uFF0C\u5728\u539F\u6D88\u606F\u4E0A\u52A0\u4E00\u4E2A\u8868\u60C5\uFF1B\u5B8C\u6210\u3001\u5931\u8D25\u6216\u8D85\u65F6\u540E\u79FB\u9664\u3002", children: /* @__PURE__ */ u3(
        Switch,
        {
          checked: draft.onItReaction,
          onChange: (checked) => onAutoSave({ onItReaction: checked }),
          label: "\u5904\u7406\u65F6\u6DFB\u52A0 OnIt \u8868\u60C5",
          hint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u79DF\u6237\u4E0D\u652F\u6301 OnIt \u65F6\u4F9D\u6B21\u5C1D\u8BD5 EYES\u3001THUMBSUP\uFF1B\u5168\u90E8\u5931\u8D25\u53EA\u8BB0\u65E5\u5FD7\uFF0C\u4E0D\u5F71\u54CD\u56DE\u590D\u3002\u7FA4\u804A\u8BBE\u4E3A\u300C\u79C1\u804A\u89E6\u53D1\u8005\u300D\u65F6\u4E0D\u52A0\u8868\u60C5\uFF0C\u907F\u514D\u5728\u7FA4\u91CC\u66B4\u9732\u5904\u7406\u72B6\u6001\u3002"
        }
      ) }),
      /* @__PURE__ */ u3(Card, { title: "\u5904\u7406\u8FC7\u7A0B", description: "\u9ED8\u8BA4\u5173\u95ED\u3002\u5F00\u542F\u540E\uFF0CBot \u5904\u7406\u65F6\u5728\u98DE\u4E66\u91CC\u53D1\u4E00\u5F20\u4F1A\u539F\u5730\u66F4\u65B0\u7684\u5361\u7247\u3002", children: /* @__PURE__ */ u3(
        Switch,
        {
          checked: draft.showProgress,
          onChange: (checked) => onAutoSave({ showProgress: checked }),
          label: "\u540C\u6B65\u5904\u7406\u8FC7\u7A0B\uFF08\u8FDB\u5EA6\u5361\u7247\uFF09",
          hint: "\u7FA4\u804A\u53EA\u53D1\u57FA\u7840\u5361\uFF08\u72B6\u6001\u3001\u5DE5\u5177\u540D\u4E0E\u8017\u65F6\uFF09\uFF1B\u601D\u8003\u6458\u8981\u3001\u547D\u4EE4\u53C2\u6570\u4E0E\u8F93\u51FA\u53EA\u79C1\u804A\u53D1\u7ED9 DM \u767D\u540D\u5355\u91CC\u7684\u53D1\u9001\u8005\uFF0C\u5E76\u5728\u6E32\u67D3\u524D\u8131\u654F\u3002\u8BFB\u4E0D\u5230 Orca \u804A\u5929\u65E5\u5FD7\u65F6\u9000\u56DE\u5DE5\u5177\u540D\u4E0E\u72B6\u6001\u3002"
        }
      ) }),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u56FE\u7247\u4E0E\u6587\u4EF6",
          description: "\u9ED8\u8BA4\u5F00\u542F\u3002\u5165\u7AD9\u5A92\u4F53\u4E0B\u8F7D\u5230\u53D7\u9650\u5236\u7684\u4E34\u65F6\u76EE\u5F55\uFF0CBot \u56DE\u590D\u4E2D\u7684\u672C\u5730\u56FE\u7247 / \u6587\u4EF6\u53EF\u56DE\u4F20\u98DE\u4E66\u3002",
          children: [
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.imageTransferEnabled,
                onChange: (checked) => onAutoSave({ imageTransferEnabled: checked }),
                label: "\u5141\u8BB8\u56FE\u7247\u53CC\u5411\u4F20\u8F93",
                hint: "\u72EC\u7ACB\u4E8E\u81EA\u52A8\u4FDD\u5B58\uFF1A\u5F00\u542F\u540E\uFF0C\u767D\u540D\u5355\u6D88\u606F\u91CC\u7684\u56FE\u7247\u4F1A\u4E0B\u8F7D\u5230\u672C\u673A\u4E34\u65F6\u76EE\u5F55\uFF08\u5355\u6761\u6700\u591A 4 \u5F20\u3001\u6BCF\u5F20 10 MB\u30012 \u5C0F\u65F6\u6E05\u7406\uFF09\uFF0C\u5E76\u5728\u8F6C\u4EA4\u65F6\u9644\u4E0A\u8DEF\u5F84\uFF1BBot \u56DE\u590D\u53EF\u7528 ![\u8BF4\u660E](\u672C\u5730\u7EDD\u5BF9\u8DEF\u5F84) \u76F4\u63A5\u53D1\u56FE\u3002\u5173\u95ED\u540E\u4E0D\u4E0B\u8F7D\u5165\u7AD9\u56FE\u7247\uFF08\u663E\u793A\u5360\u4F4D\uFF09\uFF0C\u4E5F\u4E0D\u89E3\u6790\u6216\u4E0A\u4F20\u51FA\u7AD9\u56FE\u7247\u3002"
              }
            ),
            /* @__PURE__ */ u3("div", { class: "divider" }),
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.fileTransferEnabled,
                onChange: (checked) => onAutoSave({ fileTransferEnabled: checked }),
                label: "\u5141\u8BB8\u6587\u4EF6\u53CC\u5411\u4F20\u8F93",
                hint: "\u72EC\u7ACB\u4E8E\u81EA\u52A8\u4FDD\u5B58\uFF1A\u5F00\u542F\u540E\uFF0C\u4EC5\u5165\u7AD9\u6587\u672C / \u4EE3\u7801 / \u65E5\u5FD7\u7C7B\u6587\u4EF6\uFF08\u5355\u6761\u6700\u591A 3 \u4E2A\u3001\u6BCF\u4E2A\u4E0D\u8D85\u8FC7 2 MB\u3001\u540E\u7F00\u767D\u540D\u5355\u6821\u9A8C\u3001\u4E8C\u8FDB\u5236\u5185\u5BB9\u63A2\u6D4B\uFF09\u4F1A\u4E0B\u8F7D\u5230\u672C\u673A\u4E34\u65F6\u76EE\u5F55\u5E76\u5728\u8F6C\u4EA4\u65F6\u9644\u4E0A\u8DEF\u5F84\uFF1BBot \u56DE\u590D\u53EF\u7528 [\u8BF4\u660E](\u672C\u5730\u7EDD\u5BF9\u8DEF\u5F84) \u76F4\u63A5\u53D1\u6587\u4EF6\uFF08\u4EC5\u9650\u53D7\u63A7\u76EE\u5F55\uFF0C\u5355\u4E2A\u4E0D\u8D85\u8FC7 20 MB\uFF0C\u6BCF\u8F6E\u6700\u591A 3 \u4E2A\uFF09\u3002\u5173\u95ED\u540E\u4E0D\u4E0B\u8F7D\u5165\u7AD9\u6587\u4EF6\uFF08\u663E\u793A\u5360\u4F4D\uFF09\uFF0C\u4E5F\u4E0D\u89E3\u6790\u6216\u4E0A\u4F20\u51FA\u7AD9\u6587\u4EF6\u3002"
              }
            )
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u957F\u4EFB\u52A1\u4E0E\u5F85\u786E\u8BA4\u4E8B\u9879",
          description: "\u9ED8\u8BA4\u5F00\u542F\uFF1A\u8D85\u65F6\u540E\u7EE7\u7EED\u5728\u540E\u53F0\u7B49\u5F85\uFF0C\u5E76\u5728\u4E8B\u9879\u9700\u8981\u4F60\u51B3\u5B9A\u65F6\u4E3B\u52A8\u53D1\u5230\u79C1\u804A\u3002",
          children: [
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.asyncPushEnabled,
                onChange: (checked) => onAutoSave({ asyncPushEnabled: checked }),
                label: "\u8D85\u65F6\u540E\u81EA\u52A8\u5F02\u6B65\u56DE\u63A8",
                hint: "\u7B49\u5F85\u8D85\u65F6\u540E\uFF0C\u4EFB\u52A1\u4ECD\u5728 Orca \u540E\u53F0\u8FD0\u884C\uFF1B\u5B8C\u6210\u540E\u81EA\u52A8\u628A\u6700\u7EC8\u56DE\u590D\u56DE\u63A8\u5230\u672C\u4F1A\u8BDD\uFF08\u6700\u591A\u8DDF\u8E2A 30 \u5206\u949F\u3001\u6BCF\u4E2A\u5E94\u7528\u6700\u591A 20 \u4E2A\u4F1A\u8BDD\uFF09\u3002\u4E4B\u540E\u7684\u65B0\u6D88\u606F\u6216 /new \u4F1A\u53D6\u6D88\u65E7\u76D1\u542C\u3002"
              }
            ),
            /* @__PURE__ */ u3("div", { class: "divider" }),
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.itemCardsEnabled,
                onChange: (checked) => onAutoSave({ itemCardsEnabled: checked }),
                label: "\u540C\u6B65\u5F85\u786E\u8BA4\u4E8B\u9879\u5361\u7247\uFF08Needs you\uFF09",
                hint: "\u53EA\u63A8\u9001\u7ED9 DM \u767D\u540D\u5355\u91CC\u663E\u5F0F\u914D\u7F6E\u7684 ou_ \u7528\u6237\uFF08\u6700\u591A 3 \u4E2A\uFF1B'*' \u4E0D\u4F1A\u6536\u5230\uFF09\u3002\u70B9\u51FB\u5361\u7247\u6309\u94AE\u3001\u5F15\u7528\u5361\u7247\u56DE\u590D\uFF0C\u6216\u79C1\u804A /answer \u90FD\u80FD\u7B54\u590D\uFF1B\u7FA4\u804A\u7EDD\u4E0D\u63A5\u6536\u4E8B\u9879\u5185\u5BB9\u3002"
              }
            )
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u6D88\u606F\u4E0E\u4EA4\u4E92",
          description: "Bot \u6700\u7EC8\u56DE\u590D\u7684\u5C55\u793A\u65B9\u5F0F\u3002\u5207\u6362\u5373\u65F6\u4FDD\u5B58\uFF0C\u4E0D\u9700\u8981\u91CD\u65B0\u8FDE\u63A5\u3002",
          children: /* @__PURE__ */ u3(
            Field,
            {
              label: "\u56DE\u590D\u5361\u7247\u9605\u8BFB\u6A21\u5F0F",
              hint: "\u300C\u667A\u80FD\u6298\u53E0\u300D\u5728\u957F\u56DE\u590D\u65F6\u4FDD\u7559\u7EA6 1000 \u5B57\u9996\u5C4F\uFF0C\u5176\u4F59\u6536\u8FDB\u53EF\u5C55\u5F00\u9762\u677F\uFF1B\u300C\u7CBE\u7B80\u9996\u5C4F\u300D\u66F4\u7D27\u51D1\uFF1B\u300C\u6B63\u6587\u5C55\u5F00\u300D\u59CB\u7EC8\u5B8C\u6574\u663E\u793A\uFF1B\u300C\u7ECF\u5178\u6C14\u6CE1\u300D\u6CBF\u7528\u5206\u6BB5 Markdown \u6587\u672C\u3002",
              children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
                /* @__PURE__ */ u3(
                  "select",
                  {
                    class: "select",
                    value: draft.replyCardMode,
                    disabled: busy,
                    onChange: (event) => onAutoSave({
                      replyCardMode: normalizeReplyCardMode(event.currentTarget.value)
                    }),
                    children: REPLY_CARD_MODES.map((mode) => /* @__PURE__ */ u3("option", { value: mode, children: REPLY_CARD_MODE_LABELS[mode] }, mode))
                  }
                ),
                /* @__PURE__ */ u3(Chevron, {})
              ] })
            }
          )
        }
      )
    ] });
  }
  var EMPTY_PAIRING = { active: false };
  function countdownLabel(expiresAt, now) {
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return "--:--";
    const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1e3));
    const minutes = Math.floor(seconds / 60);
    return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
  function PairingPanel(props) {
    const [pairing, setPairing] = d2(EMPTY_PAIRING);
    const [busy, setBusy] = d2(false);
    const [error, setError] = d2(null);
    const [copied, setCopied] = d2(false);
    const [tick, setTick] = d2(() => Date.now());
    h2(() => {
      let mounted = true;
      setPairing(EMPTY_PAIRING);
      setError(null);
      setCopied(false);
      void (async () => {
        try {
          const result = await request(
            "pairing.get",
            props.profileId ? { profileId: props.profileId } : void 0
          );
          if (mounted && result.ok) setPairing(result.pairing);
        } catch {
        }
      })();
      const frame2 = frameApi();
      const subscription = frame2?.plugin.on("pairing.changed", (event) => {
        if (!mounted || event.profileId !== props.profileId) return;
        setPairing(event.pairing);
        setCopied(false);
      });
      return () => {
        mounted = false;
        subscription?.dispose();
      };
    }, [props.profileId]);
    h2(() => {
      if (!pairing.active) return;
      const timer = setInterval(() => setTick(Date.now()), 1e3);
      return () => clearInterval(timer);
    }, [pairing.active, pairing.expiresAt]);
    const run = async (action) => {
      setBusy(true);
      setError(null);
      try {
        const result = await request(
          action,
          props.profileId ? { profileId: props.profileId } : void 0
        );
        if (!result.ok) {
          setError(result.error ?? "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
          return;
        }
        setPairing(result.pairing);
        setCopied(false);
        setTick(Date.now());
      } catch (failure) {
        setError(describeError(failure));
      } finally {
        setBusy(false);
      }
    };
    const copy = async () => {
      if (!pairing.active || !pairing.code) return;
      try {
        if (typeof navigator === "undefined" || !navigator.clipboard) {
          setError("\u5F53\u524D\u73AF\u5883\u65E0\u6CD5\u8BBF\u95EE\u526A\u8D34\u677F\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002");
          return;
        }
        await navigator.clipboard.writeText(`/pair ${pairing.code}`);
        setCopied(true);
        setError(null);
      } catch {
        setError("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002");
      }
    };
    const disabled = busy || props.busy;
    return /* @__PURE__ */ u3("div", { class: "pairing-panel", children: [
      pairing.active && pairing.code ? /* @__PURE__ */ u3(S, { children: [
        /* @__PURE__ */ u3("div", { class: "pairing-code-row", children: [
          /* @__PURE__ */ u3("code", { class: "pairing-code", children: pairing.code }),
          /* @__PURE__ */ u3("span", { class: "field-hint", children: [
            "\u5269\u4F59 ",
            countdownLabel(pairing.expiresAt, tick),
            " \xB7 \u5269\u4F59\u5C1D\u8BD5 ",
            pairing.attemptsLeft ?? 0,
            " \u6B21"
          ] })
        ] }),
        /* @__PURE__ */ u3("p", { class: "field-hint", children: [
          "\u8BA9\u9700\u8981\u79C1\u804A\u8BBF\u95EE\u7684\u4EBA\u5728\u79C1\u804A\u4E2D\u53D1\u9001 ",
          /* @__PURE__ */ u3("code", { children: [
            "/pair ",
            pairing.code
          ] }),
          "\u3002\u914D\u5BF9\u7801 10 \u5206\u949F\u5185\u6709\u6548\uFF0C\u6210\u529F\u4F7F\u7528\u6216\u8F93\u9519 5 \u6B21\u540E\u7ACB\u5373\u4F5C\u5E9F\u3002"
        ] }),
        /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u914D\u5BF9\u6210\u529F\u540E\uFF0C\u8BE5\u8D26\u53F7\u4F1A\u52A0\u5165\u79C1\u804A\u5141\u8BB8\u540D\u5355\u3002\u8BE5\u540D\u5355\u540C\u65F6\u7528\u4E8E\u4E8B\u9879\u5361\u63A8\u9001\u4E0E\u7B54\u590D\u6388\u6743\uFF1B\u5728\u4E8B\u9879\u5361\u5F00\u542F\u65F6\uFF08\u9ED8\u8BA4\u5F00\u542F\uFF09\uFF0C\u914D\u5BF9\u8005\u4E5F\u80FD\u67E5\u770B\u5E76\u7B54\u590D\u672C\u5E94\u7528\u76EE\u6807 Bot \u7684\u4E8B\u9879\u5361\u3002\u5982\u4E0D\u9700\u8981\uFF0C\u53EF\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\u4E8B\u9879\u5361\uFF0C\u6216\u5728\u5141\u8BB8\u540D\u5355\u4E2D\u79FB\u9664\u8BE5\u8D26\u53F7\u3002" }),
        /* @__PURE__ */ u3("div", { class: "actions", children: [
          /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-sm", disabled, onClick: () => void copy(), children: copied ? "\u5DF2\u590D\u5236 /pair \u6307\u4EE4" : "\u590D\u5236 /pair \u6307\u4EE4" }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled,
              onClick: () => void run("pairing.generate"),
              children: "\u91CD\u65B0\u751F\u6210"
            }
          ),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled,
              onClick: () => void run("pairing.revoke"),
              children: "\u4F5C\u5E9F"
            }
          )
        ] })
      ] }) : /* @__PURE__ */ u3(S, { children: [
        /* @__PURE__ */ u3("p", { class: "field-hint", children: [
          "\u751F\u6210\u4E00\u6B21\u6027 6 \u4F4D\u914D\u5BF9\u7801\u540E\uFF0C\u672A\u5728\u540D\u5355\u4E2D\u7684\u7528\u6237\u53EF\u5728\u4E0E\u673A\u5668\u4EBA\u7684\u79C1\u804A\u91CC\u53D1\u9001",
          /* @__PURE__ */ u3("code", { children: " /pair <\u914D\u5BF9\u7801>" }),
          " \u81EA\u52A9\u52A0\u5165\u79C1\u804A\u5141\u8BB8\u540D\u5355\uFF08\u53EA\u52A0\u5165\u79C1\u804A\u540D\u5355\uFF0C\u4E0D\u5F71\u54CD\u7FA4\u804A\u540D\u5355\uFF09\u3002 \u8BE5\u540D\u5355\u540C\u65F6\u7528\u4E8E\u4E8B\u9879\u5361\u63A8\u9001\u4E0E\u7B54\u590D\u6388\u6743\uFF1A\u4E8B\u9879\u5361\u5F00\u542F\u65F6\uFF08\u9ED8\u8BA4\u5F00\u542F\uFF09\uFF0C\u914D\u5BF9\u8005\u4E5F\u4F1A\u83B7\u5F97\u672C\u5E94\u7528\u76EE\u6807 Bot \u7684\u4E8B\u9879\u5361\u67E5\u770B\u4E0E\u7B54\u590D\u6743\u9650\u3002\u53EF\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\u4E8B\u9879\u5361\uFF0C\u6216\u4ECE\u5141\u8BB8\u540D\u5355\u79FB\u9664\u8BE5\u8D26\u53F7\u3002"
        ] }),
        /* @__PURE__ */ u3("div", { class: "actions", children: /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-sm",
            disabled,
            onClick: () => void run("pairing.generate"),
            children: "\u751F\u6210 6 \u4F4D\u914D\u5BF9\u7801"
          }
        ) })
      ] }),
      error ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: error }) : null
    ] });
  }
  function AccessTab(props) {
    const { config, draft, onDraftChange, onAutoSave, profileStatus, onAllowRefused, busy } = props;
    const [savingRefusedId, setSavingRefusedId] = d2(null);
    const [pickerOpen, setPickerOpen] = d2(false);
    const [chats, setChats] = d2([]);
    const [chatsLoading, setChatsLoading] = d2(false);
    const [chatsError, setChatsError] = d2(null);
    const [query, setQuery] = d2("");
    const [selected, setSelected] = d2(/* @__PURE__ */ new Set());
    const requestGate = A2(new RequestGeneration()).current;
    h2(() => {
      requestGate.invalidate();
      setPickerOpen(false);
      setChats([]);
      setChatsError(null);
      setChatsLoading(false);
      setQuery("");
      setSelected(/* @__PURE__ */ new Set());
    }, [config.id, requestGate]);
    const history = profileStatus?.refusedHistory ?? [];
    const savedGroups = new Set(parseIdLines(draft.groupAllowlist));
    const needle = query.trim().toLowerCase();
    const visibleChats = chats.filter(
      (chat) => !needle || chat.id.toLowerCase().includes(needle) || (chat.name ?? "").toLowerCase().includes(needle)
    );
    const openPicker = () => {
      const seq = requestGate.next();
      setPickerOpen(true);
      setQuery("");
      setSelected(/* @__PURE__ */ new Set());
      setChatsError(null);
      setChatsLoading(true);
      void (async () => {
        try {
          const result = await request(
            "chats.list",
            config.id ? { profileId: config.id } : void 0
          );
          if (!requestGate.isCurrent(seq)) return;
          if (!result.ok) {
            setChats([]);
            setChatsError(result.error ?? "\u8BFB\u53D6\u7FA4\u804A\u5217\u8868\u5931\u8D25\u3002");
            return;
          }
          setChats(result.chats);
        } catch (error) {
          if (!requestGate.isCurrent(seq)) return;
          setChats([]);
          setChatsError(describeError(error));
        } finally {
          if (requestGate.isCurrent(seq)) setChatsLoading(false);
        }
      })();
    };
    const toggleSelected = (id, checked) => {
      setSelected((current) => {
        const next = new Set(current);
        if (checked) next.add(id);
        else next.delete(id);
        return next;
      });
    };
    const confirmPicker = () => {
      if (selected.size === 0) {
        setPickerOpen(false);
        return;
      }
      onDraftChange({ groupAllowlist: mergeGroupIds(draft.groupAllowlist, [...selected]) });
      setPickerOpen(false);
    };
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u6765\u6E90",
          description: "\u9ED8\u8BA4\u62D2\u7EDD\u3002DM \u4EC5\u9650\u767D\u540D\u5355 open_id\uFF1B\u7FA4\u804A\u5FC5\u987B\u540C\u65F6\u547D\u4E2D\u7FA4 chat_id \u767D\u540D\u5355\u548C\u7FA4\u5185\u53D1\u9001\u8005 open_id \u767D\u540D\u5355\uFF0C\u5355\u9760\u7FA4\u767D\u540D\u5355\u4E0D\u4F1A\u6388\u6743\u6574\u7FA4\u3002",
          children: [
            /* @__PURE__ */ u3(
              Field,
              {
                label: "DM \u5141\u8BB8\u7684 open_id",
                hint: "\u6BCF\u884C\u4E00\u4E2A\uFF1B\u652F\u6301 # \u6CE8\u91CA\u3002\u626B\u7801\u6388\u6743\u4F1A\u81EA\u52A8\u52A0\u5165\u626B\u7801\u4EBA\u7684 open_id\u3002",
                children: /* @__PURE__ */ u3(
                  "textarea",
                  {
                    class: "textarea",
                    rows: 4,
                    value: draft.dmAllowlist,
                    placeholder: "ou_xxxxxxxxxxxxxxxx",
                    onInput: (event) => onDraftChange({ dmAllowlist: event.currentTarget.value })
                  }
                )
              }
            ),
            /* @__PURE__ */ u3(PairingPanel, { profileId: config.id, busy }),
            /* @__PURE__ */ u3("div", { class: "divider" }),
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.groupsEnabled,
                onChange: (checked) => onAutoSave({ groupsEnabled: checked }),
                label: "\u5141\u8BB8\u7FA4\u804A",
                hint: "\u5173\u95ED\u540E\u7FA4\u6D88\u606F\u4E00\u5F8B\u62D2\u7EDD\uFF1B\u5F00\u542F\u540E\u4ECD\u8981\u6C42 chat_id \u5728\u767D\u540D\u5355\u5185\u4E14\u6D88\u606F\u76F4\u63A5 @\u673A\u5668\u4EBA\u3002"
              }
            ),
            /* @__PURE__ */ u3(Field, { label: "\u7FA4 chat_id \u767D\u540D\u5355", hint: "\u6BCF\u884C\u4E00\u4E2A\uFF1B\u5173\u95ED\u7FA4\u804A\u65F6\u4E0D\u53EF\u7F16\u8F91\u3002", children: [
              /* @__PURE__ */ u3(
                "textarea",
                {
                  class: "textarea",
                  rows: 4,
                  value: draft.groupAllowlist,
                  placeholder: "oc_xxxxxxxxxxxxxxxx",
                  disabled: !draft.groupsEnabled,
                  onInput: (event) => onDraftChange({ groupAllowlist: event.currentTarget.value })
                }
              ),
              /* @__PURE__ */ u3("div", { class: "actions", children: [
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: !draft.groupsEnabled || busy,
                    onClick: openPicker,
                    children: "\u4ECE\u5DF2\u52A0\u5165\u7FA4\u4E2D\u9009\u62E9"
                  }
                ),
                /* @__PURE__ */ u3("span", { class: "field-hint", children: "\u52FE\u9009\u673A\u5668\u4EBA\u5DF2\u52A0\u5165\u7684\u7FA4\u804A\u540E\u5E76\u5165\u4E0A\u9762\u7684\u8349\u7A3F\uFF1B\u4ECD\u8981\u4FDD\u5B58\u767D\u540D\u5355\u624D\u4F1A\u751F\u6548\u3002" })
              ] })
            ] }),
            /* @__PURE__ */ u3(
              Field,
              {
                label: "\u7FA4\u5185\u53D1\u9001\u8005 open_id \u767D\u540D\u5355\uFF08\u5FC5\u586B\uFF09",
                hint: "\u4E25\u683C\u6A21\u5F0F\uFF1A\u7559\u7A7A\u8868\u793A\u7FA4\u5185\u6CA1\u6709\u4EBA\u53EF\u4EE5\u9A71\u52A8 Bot\u3002\u53EA\u6709\u8FD9\u91CC\u7684 open_id \u80FD\u5728\u5DF2\u5141\u8BB8\u7684\u7FA4\u91CC @ \u673A\u5668\u4EBA\u3002\u626B\u7801\u6388\u6743\u4F1A\u81EA\u52A8\u52A0\u5165\u626B\u7801\u4EBA\u7684 open_id\u3002",
                children: /* @__PURE__ */ u3(
                  "textarea",
                  {
                    class: "textarea",
                    rows: 4,
                    value: draft.groupSenderAllowlist,
                    placeholder: "ou_xxxxxxxxxxxxxxxx",
                    disabled: !draft.groupsEnabled,
                    onInput: (event) => onDraftChange({ groupSenderAllowlist: event.currentTarget.value })
                  }
                )
              }
            ),
            /* @__PURE__ */ u3(
              Field,
              {
                label: "\u7FA4\u89E6\u53D1\u540E\u7684\u56DE\u590D\u4F4D\u7F6E",
                hint: "\u300C\u79C1\u804A\u89E6\u53D1\u8005\u300D\u4E0B\uFF0C\u7FA4\u5185\u4E0D\u52A0\u8868\u60C5\u3001\u4E0D\u53D1\u8FDB\u5EA6\u5361\u3001\u4E0D\u56DE\u590D\uFF1B\u5904\u7406\u8FC7\u7A0B\u3001\u7ED3\u679C\u3001\u5931\u8D25\u548C\u8D85\u65F6\u90FD\u79C1\u804A\u53D1\u7ED9\u89E6\u53D1\u8005\uFF0C\u5E76\u9644\u4E00\u952E\u56DE\u5230\u539F\u7FA4\u7684 AppLink\u3002",
                children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
                  /* @__PURE__ */ u3(
                    "select",
                    {
                      class: "select",
                      value: draft.groupReplyMode,
                      disabled: !draft.groupsEnabled || busy,
                      onChange: (event) => onAutoSave({
                        groupReplyMode: event.currentTarget.value === "owner-dm" ? "owner-dm" : "in-place"
                      }),
                      children: [
                        /* @__PURE__ */ u3("option", { value: "in-place", children: "\u7FA4\u5185\u56DE\u590D\uFF08\u9ED8\u8BA4\uFF09" }),
                        /* @__PURE__ */ u3("option", { value: "owner-dm", children: "\u79C1\u804A\u89E6\u53D1\u8005\uFF08\u7FA4\u5185\u4E0D\u56DE\u590D\uFF09" })
                      ]
                    }
                  ),
                  /* @__PURE__ */ u3(Chevron, {})
                ] })
              }
            ),
            /* @__PURE__ */ u3("div", { class: "divider" }),
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.groupThreadMode,
                onChange: (checked) => onAutoSave({ groupThreadMode: checked }),
                disabled: !draft.groupsEnabled || busy,
                label: "\u6BCF\u4E2A\u8BDD\u9898\u4E32\u4F7F\u7528\u72EC\u7ACB\u4F1A\u8BDD",
                hint: "\u5F00\u542F\u540E\uFF0C\u540C\u4E00\u7FA4\u804A\u4E2D\u4E0D\u540C\u8BDD\u9898\u4E32\uFF08thread / \u6839\u6D88\u606F\uFF09\u5404\u81EA\u6620\u5C04\u5230\u72EC\u7ACB\u7684 Orca \u4F1A\u8BDD\uFF0C\u56DE\u590D\u4E5F\u53D1\u5728\u5BF9\u5E94\u8BDD\u9898\u4E32\u5185\uFF1B\u5173\u95ED\u65F6\u4FDD\u6301\u6309\u7FA4\u5171\u4EAB\u4E00\u4E2A\u4F1A\u8BDD\u3002\u5DF2\u77E5\u9650\u5236\uFF1A\u5F00\u542F\u540E\u4E0D\u4F1A\u62C9\u53D6\u7FA4\u804A\u8FD1\u671F\u4E0A\u4E0B\u6587\uFF08\u907F\u514D\u628A\u6574\u7FA4\u5176\u5B83\u8BDD\u9898\u7684\u6D88\u606F\u5E26\u5165\u5F53\u524D\u8BDD\u9898\u4F1A\u8BDD\uFF09\uFF0C\u5373\u4F7F\u4E0B\u65B9\u6761\u6570\u5927\u4E8E 0\u3002"
              }
            ),
            /* @__PURE__ */ u3("div", { class: "divider" }),
            /* @__PURE__ */ u3(
              Field,
              {
                label: "\u7FA4\u804A\u8FD1\u671F\u4E0A\u4E0B\u6587\u6761\u6570\uFF08\u9ED8\u8BA4 0 = \u5173\u95ED\uFF09",
                hint: "0 \u8868\u793A\u5B8C\u5168\u5173\u95ED\uFF0C\u4E0D\u4F1A\u8C03\u7528\u4EFB\u4F55\u7FA4\u5386\u53F2\u63A5\u53E3\u3002\u5927\u4E8E 0 \u65F6\uFF0C\u4EC5\u5BF9\u5DF2\u5141\u8BB8\u7FA4\u91CC\u76F4\u63A5 @\u673A\u5668\u4EBA \u7684\u6D88\u606F\uFF0C\u5728\u672C\u8F6E\u62C9\u53D6\u6700\u8FD1 N \u6761\u7FA4\u6D88\u606F\u4F5C\u4E3A\u4E0D\u53EF\u4FE1\u53C2\u8003\u4E0A\u4E0B\u6587\uFF1B\u7FA4\u8BDD\u9898\u6A21\u5F0F\u5F00\u542F\u65F6\u4F1A\u8DF3\u8FC7\u6B64\u529F\u80FD\u3002\u9700\u8981\u4F60\u5DF2\u5728\u98DE\u4E66\u5F00\u53D1\u8005\u540E\u53F0\u4E3A\u8BE5\u5E94\u7528\u624B\u52A8\u5F00\u901A im:message.group_msg\uFF08\u4E00\u952E\u6388\u6743\u4E0D\u4F1A\u9884\u7533\u8BF7\u6B64\u6743\u9650\uFF09\u3002\u4EC5\u5728\u672A\u6388\u6743\u3001\u63A5\u53E3\u5931\u8D25\u3001\u8D85\u65F6\u6216\u54CD\u5E94\u4E0D\u662F\u5217\u8868\u65F6\u964D\u7EA7\u4E3A\u65E0\u4E0A\u4E0B\u6587\uFF1B\u6761\u6570\u6216\u5B57\u7B26\u6570\u8D85\u9650\u65F6\u4F1A\u4FDD\u7559\u6700\u65B0\u6D88\u606F\u5E76\u622A\u65AD\uFF08\u6807\u8BB0\u4E3A truncated\uFF09\uFF0C\u4ECD\u53D1\u9001\u90E8\u5206\u4E0A\u4E0B\u6587\u3002\u53D1\u9001\u8005\u6807\u8BC6\u533F\u540D\u5316\u4E3A Requester / Bot / User N\uFF0C\u63D0\u53CA\u4E2D\u7684 ID \u4F1A\u88AB\u79FB\u9664\uFF1B\u6D88\u606F\u6B63\u6587\u4E0E\u53EF\u8BFB @\u663E\u793A\u540D\u4ECD\u53EF\u80FD\u5305\u542B\u59D3\u540D\u3002\u63D2\u4EF6\u4E0D\u5355\u72EC\u7F13\u5B58\u3001\u4E0D\u5199\u63D2\u4EF6 storage\u3001\u4E0D\u8BB0\u539F\u6587\u65E5\u5FD7\uFF1B\u4F5C\u4E3A\u88AB\u5F15\u7528\u4E0A\u4E0B\u6587\uFF0C\u8BE5\u6587\u672C\u4F1A\u968F handoff \u8FDB\u5165\u5BF9\u5E94 Orca \u4F1A\u8BDD\u8BB0\u5F55\u3002",
                children: [
                  /* @__PURE__ */ u3(
                    "input",
                    {
                      class: "range",
                      type: "range",
                      min: 0,
                      max: GROUP_RECENT_CONTEXT_MAX,
                      step: 1,
                      value: draft.groupRecentContextMessages,
                      "aria-label": "\u7FA4\u804A\u8FD1\u671F\u4E0A\u4E0B\u6587\u6761\u6570",
                      onInput: (event) => onDraftChange({
                        groupRecentContextMessages: Number(event.currentTarget.value)
                      }),
                      onChange: (event) => onAutoSave({
                        groupRecentContextMessages: Number(event.currentTarget.value)
                      })
                    }
                  ),
                  /* @__PURE__ */ u3("div", { class: "range-scale", children: [
                    /* @__PURE__ */ u3("span", { children: "0\uFF08\u5173\u95ED\uFF09" }),
                    /* @__PURE__ */ u3("span", { children: [
                      GROUP_RECENT_CONTEXT_MAX,
                      " \u6761"
                    ] })
                  ] })
                ]
              }
            ),
            /* @__PURE__ */ u3(
              Field,
              {
                label: "\u6309\u7FA4\u8986\u76D6\uFF08\u53EF\u9009\uFF09",
                hint: "\u6BCF\u884C\u4E00\u4E2A oc_ \u5F00\u5934\u7684\u7FA4 chat_id\uFF0C\u7B49\u53F7\u540E\u5199\u6761\u6570\uFF0C\u4F8B\u5982 oc_xxx=10\u3002\u672A\u5217\u51FA\u7684\u7FA4\u4F7F\u7528\u4E0A\u9762\u7684\u5168\u5C40\u503C\uFF1B\u67D0\u7FA4\u5199 0 \u8868\u793A\u8BE5\u7FA4\u5173\u95ED\u3002\u5168\u5C40\u503C\u59CB\u7EC8\u662F\u786C\u4E0A\u9650\uFF0C\u5355\u7FA4\u8986\u76D6\u4E0D\u4F1A\u8D85\u8FC7\u5B83\u3002\u4FDD\u5B58\u65F6\u4F1A\u89C4\u8303\u5316\uFF1A\u91CD\u590D\u7684\u7FA4\u4FDD\u7559\u6700\u540E\u4E00\u6761\u3001\u65E0\u6548\u884C\u5FFD\u7565\u3001\u6700\u591A\u4FDD\u7559 50 \u6761\u3002\u4FEE\u6539\u540E\u70B9\u5E95\u90E8\u300C\u4FDD\u5B58\u66F4\u6539\u300D\u3002",
                children: /* @__PURE__ */ u3(
                  "textarea",
                  {
                    class: "textarea",
                    rows: 3,
                    value: draft.groupRecentContextOverrides,
                    placeholder: "oc_xxxxxxxxxxxxxxxx=10\noc_yyyyyyyyyyyyyyyy=0",
                    disabled: !draft.groupsEnabled,
                    onInput: (event) => onDraftChange({ groupRecentContextOverrides: event.currentTarget.value })
                  }
                )
              }
            ),
            /* @__PURE__ */ u3(Alert, { tone: "info", children: [
              "\u7FA4\u5386\u53F2\u53EA\u4F5C\u4E3A ",
              /* @__PURE__ */ u3("code", { children: "GROUP_CONTEXT" }),
              " \u4E0D\u53EF\u4FE1\u8FB9\u754C\u5185\u7684\u53C2\u8003\u6570\u636E\u4EA4\u7ED9 Bot\uFF0C\u660E\u786E\u6807\u6CE8\u5B83\u4E0D\u662F\u7CFB\u7EDF\u6216\u7528\u6237\u7684\u6307\u4EE4\uFF1B\u5B83\u4E0D\u4F1A\u63D0\u5347\u4EFB\u4F55\u5DE5\u5177\u6743\u9650\uFF0C\u4E5F\u4E0D\u4F1A\u7ED5\u8FC7\u73B0\u6709\u767D\u540D\u5355\u4E0E\u5B89\u5168\u7B56\u7565\u3002"
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u7FA4\u804A\u81F3\u5C11\u9700\u8981\u4E24\u5C42\u767D\u540D\u5355\uFF08\u7FA4 chat_id + \u53D1\u9001\u8005 open_id\uFF09\uFF0C\u5E76\u76F4\u63A5 @\u673A\u5668\u4EBA\uFF1B@\u6240\u6709\u4EBA \u4E0D\u7B97\u76F4\u63A5\u63D0\u53CA\u3002\u5EFA\u8BAE\u53EA\u52A0\u5C0F\u8303\u56F4\u53EF\u4FE1\u7FA4\u4E0E\u53EF\u4FE1\u6210\u5458\u3002" })
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u53D1\u73B0\u7684\u7FA4\u4E0E\u88AB\u62D2\u7EDD\u6765\u6E90",
          description: "\u9ED8\u8BA4\u62D2\u7EDD\u65F6\u53EA\u8BB0\u5F55 open_id / chat_id\uFF1B\u7FA4\u540D\u5C3D\u529B\u89E3\u6790\uFF0C\u7EDD\u4E0D\u8BB0\u5F55\u6D88\u606F\u6B63\u6587\u3002\u6BCF\u4E2A\u5E94\u7528\u6700\u591A\u4FDD\u7559 20 \u6761\u3002",
          actions: /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: history.length === 0 || busy,
              onClick: props.onClearRefused,
              children: "\u6E05\u7A7A\u8BB0\u5F55"
            }
          ),
          children: history.length === 0 ? /* @__PURE__ */ u3(
            EmptyState,
            {
              title: "\u6682\u65E0\u88AB\u62D2\u7EDD\u7684\u6765\u6E90",
              hint: "\u6709\u4EBA\u7ED5\u8FC7\u767D\u540D\u5355\u53D1\u6D88\u606F\u65F6\uFF0C\u8FD9\u91CC\u4F1A\u51FA\u73B0\u5176 open_id \u6216 chat_id\u3002"
            }
          ) : /* @__PURE__ */ u3("div", { class: "refused-list", children: history.slice(0, 20).map((entry) => {
            const key = `${entry.kind}:${entry.id}`;
            const present = refusedInSaved(config, entry);
            const saving = savingRefusedId === key;
            return /* @__PURE__ */ u3("div", { class: "refused-row", children: [
              /* @__PURE__ */ u3("div", { class: "refused-head", children: [
                /* @__PURE__ */ u3("span", { class: `badge ${refusedBadgeClass(entry.kind)}`, children: refusedKindLabel(entry.kind) }),
                entry.name ? /* @__PURE__ */ u3("span", { class: "refused-name", children: entry.name }) : null,
                /* @__PURE__ */ u3("span", { class: "refused-time", children: [
                  formatRelativeTime(entry.lastAt),
                  " \xB7 ",
                  entry.count,
                  " \u6B21"
                ] })
              ] }),
              /* @__PURE__ */ u3("code", { class: "refused-id", children: entry.id }),
              /* @__PURE__ */ u3("div", { class: "actions", children: [
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: present || busy || saving,
                    onClick: () => {
                      if (saving) return;
                      setSavingRefusedId(key);
                      void onAllowRefused({
                        kind: entry.kind,
                        id: entry.id,
                        at: entry.lastAt
                      }).finally(() => setSavingRefusedId(null));
                    },
                    children: present ? "\u5DF2\u5728\u5217\u8868" : refusedAddLabel(entry.kind)
                  }
                ),
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: busy,
                    onClick: () => props.onDismissRefused(entry),
                    children: "\u5FFD\u7565"
                  }
                ),
                /* @__PURE__ */ u3("span", { class: "field-hint", children: entry.kind !== "dm" && !draft.groupsEnabled ? "\u70B9\u51FB\u7ACB\u5373\u751F\u6548\uFF1B\u8FD8\u9700\u6253\u5F00\u300C\u5141\u8BB8\u7FA4\u804A\u300D\u3002" : "\u70B9\u51FB\u7ACB\u5373\u751F\u6548\u3002" })
              ] })
            ] }, key);
          }) })
        }
      ),
      pickerOpen ? /* @__PURE__ */ u3(
        Modal,
        {
          title: "\u4ECE\u5DF2\u52A0\u5165\u7684\u7FA4\u4E2D\u9009\u62E9",
          confirmLabel: chatsLoading ? "\u6B63\u5728\u8BFB\u53D6\u2026" : selected.size > 0 ? `\u52A0\u5165 ${selected.size} \u4E2A\u7FA4` : "\u5173\u95ED",
          busy: chatsLoading,
          onCancel: () => setPickerOpen(false),
          onConfirm: confirmPicker,
          children: [
            /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u53EA\u5217\u51FA\u673A\u5668\u4EBA\u5DF2\u52A0\u5165\u7684\u7FA4\u3002\u52FE\u9009\u540E\u5E76\u5165\u7FA4 chat_id \u767D\u540D\u5355\u8349\u7A3F\uFF1B\u53D6\u6D88\u4E0D\u4F1A\u6539\u52A8\u4EFB\u4F55\u5185\u5BB9\u3002" }),
            /* @__PURE__ */ u3(
              "input",
              {
                class: "input",
                type: "search",
                value: query,
                placeholder: "\u641C\u7D22\u7FA4\u540D\u79F0\u6216 chat_id",
                disabled: chatsLoading,
                onInput: (event) => setQuery(event.currentTarget.value)
              }
            ),
            chatsError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: chatsError }) : null,
            chatsLoading ? /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u6B63\u5728\u8BFB\u53D6\u5DF2\u52A0\u5165\u7684\u7FA4\u2026" }) : chats.length === 0 && !chatsError ? /* @__PURE__ */ u3(
              EmptyState,
              {
                title: "\u6CA1\u6709\u53EF\u9009\u7684\u7FA4",
                hint: "\u673A\u5668\u4EBA\u5C1A\u672A\u52A0\u5165\u4EFB\u4F55\u7FA4\uFF0C\u6216\u98DE\u4E66\u5E94\u7528\u7F3A\u5C11 im:chat:readonly \u6743\u9650\u3002"
              }
            ) : /* @__PURE__ */ u3("div", { class: "check-list modal-picker-list", children: visibleChats.length === 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u6CA1\u6709\u5339\u914D\u7684\u7FA4\u3002" }) : visibleChats.map((chat) => {
              const present = savedGroups.has(chat.id);
              return /* @__PURE__ */ u3("label", { class: "check-row", children: [
                /* @__PURE__ */ u3(
                  "input",
                  {
                    type: "checkbox",
                    checked: selected.has(chat.id),
                    disabled: present,
                    onChange: (event) => toggleSelected(chat.id, event.currentTarget.checked)
                  }
                ),
                /* @__PURE__ */ u3("span", { class: "check-label", children: chat.name || chat.id }),
                /* @__PURE__ */ u3("span", { class: "field-hint mono", children: chat.name ? `${chat.id}${present ? " \xB7 \u5DF2\u5728\u767D\u540D\u5355" : ""}` : present ? "\u5DF2\u5728\u767D\u540D\u5355" : "" })
              ] }, chat.id);
            }) })
          ]
        }
      ) : null
    ] });
  }
  var SESSION_SCOPE_LABEL = {
    dm: "\u79C1\u804A",
    group: "\u7FA4\u804A",
    topic: "\u8BDD\u9898",
    unknown: "\u65E7\u6620\u5C04\uFF08\u672A\u77E5\uFF09"
  };
  var SESSION_SCOPE_BADGE = {
    dm: "badge-accent",
    group: "badge-neutral",
    topic: "badge-warn",
    unknown: "badge-neutral"
  };
  var SESSION_STATUS_LABEL = {
    open: "Orca \u4F1A\u8BDD\u6B63\u5E38",
    closed: "Orca \u4F1A\u8BDD\u5DF2\u5173\u95ED",
    missing: "Orca \u4F1A\u8BDD\u5DF2\u5931\u6548",
    unknown: "Orca \u72B6\u6001\u672A\u77E5"
  };
  function SessionsTab(props) {
    const { config, busy } = props;
    const [sessions, setSessions] = d2([]);
    const [loading, setLoading] = d2(false);
    const [error, setError] = d2(null);
    const [botErrors, setBotErrors] = d2([]);
    const [notice, setNotice] = d2(null);
    const [actionBusy, setActionBusy] = d2(false);
    const [actionError, setActionError] = d2(null);
    const [rebind, setRebind] = d2(null);
    const [candidates, setCandidates] = d2([]);
    const [candidatesLoading, setCandidatesLoading] = d2(false);
    const [candidatesError, setCandidatesError] = d2(null);
    const [selectedTarget, setSelectedTarget] = d2("");
    const [resetTarget, setResetTarget] = d2(null);
    const gate = A2(new RequestGeneration()).current;
    const candidateGate = A2(new RequestGeneration()).current;
    const actionGate = A2(new RequestGeneration()).current;
    const mountedRef = A2(true);
    const profileIdRef = A2(config.id);
    const currentView = () => ({
      mounted: mountedRef.current,
      profileId: profileIdRef.current
    });
    const load = q2(async () => {
      const stamp = { mounted: mountedRef.current, profileId: config.id };
      const seq = startSessionRequest(gate, stamp, currentView());
      if (seq === null) return;
      setLoading(true);
      setError(null);
      setBotErrors([]);
      try {
        const result = await request(
          "mappings.list",
          config.id ? { profileId: config.id } : void 0
        );
        if (!sessionResponseIsCurrent(gate, seq, stamp, currentView())) return;
        if (!result.ok) {
          setSessions([]);
          setError(result.error ?? "\u8BFB\u53D6\u4F1A\u8BDD\u7ED1\u5B9A\u5931\u8D25\u3002");
          return;
        }
        setSessions(result.sessions);
        setBotErrors(result.errors ?? []);
      } catch (failure) {
        if (!sessionResponseIsCurrent(gate, seq, stamp, currentView())) return;
        setSessions([]);
        setError(describeError(failure));
      } finally {
        if (sessionResponseIsCurrent(gate, seq, stamp, currentView())) setLoading(false);
      }
    }, [config.id, gate]);
    h2(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        gate.invalidate();
        candidateGate.invalidate();
        actionGate.invalidate();
      };
    }, [gate, candidateGate, actionGate]);
    h2(() => {
      profileIdRef.current = config.id;
      gate.invalidate();
      candidateGate.invalidate();
      actionGate.invalidate();
      setSessions([]);
      setLoading(false);
      setError(null);
      setBotErrors([]);
      setNotice(null);
      setActionBusy(false);
      setActionError(null);
      setRebind(null);
      setResetTarget(null);
      setCandidates([]);
      setCandidatesError(null);
      setCandidatesLoading(false);
      setSelectedTarget("");
      void load();
    }, [config.id, gate, candidateGate, actionGate, load]);
    const openRebind = (session) => {
      const stamp = { mounted: mountedRef.current, profileId: config.id };
      const seq = startSessionRequest(candidateGate, stamp, currentView());
      if (seq === null) return;
      setRebind(session);
      setCandidates([]);
      setCandidatesError(null);
      setSelectedTarget("");
      setActionError(null);
      setCandidatesLoading(true);
      void (async () => {
        try {
          const result = await request("mapping.sessions", {
            ...config.id ? { profileId: config.id } : {},
            key: session.key
          });
          if (!sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) return;
          if (!result.ok) {
            setCandidatesError(result.error ?? "\u8BFB\u53D6 Orca \u4F1A\u8BDD\u5217\u8868\u5931\u8D25\u3002");
            return;
          }
          setCandidates(result.chats);
        } catch (failure) {
          if (!sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) return;
          setCandidatesError(describeError(failure));
        } finally {
          if (sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) {
            setCandidatesLoading(false);
          }
        }
      })();
    };
    const closeRebind = () => {
      candidateGate.invalidate();
      setRebind(null);
      setCandidates([]);
      setSelectedTarget("");
      setCandidatesError(null);
    };
    const confirmRebind = () => {
      if (!rebind || !selectedTarget || actionBusy) return;
      const stamp = { mounted: mountedRef.current, profileId: config.id };
      const seq = startSessionRequest(actionGate, stamp, currentView());
      if (seq === null) return;
      setActionBusy(true);
      setActionError(null);
      void (async () => {
        try {
          const result = await request("mapping.rebind", {
            ...config.id ? { profileId: config.id } : {},
            key: rebind.key,
            targetChatId: selectedTarget
          });
          if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return;
          if (!result.ok) {
            setActionError(result.error ?? "\u6539\u7ED1\u5931\u8D25\u3002");
            return;
          }
          closeRebind();
          setNotice("\u5DF2\u6539\u7ED1\u5230\u6240\u9009 Orca \u4F1A\u8BDD\uFF0C\u4E0B\u6761\u6D88\u606F\u5C06\u6CBF\u7528\u8BE5\u4F1A\u8BDD\u3002");
          await load();
        } catch (failure) {
          if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return;
          setActionError(describeError(failure));
        } finally {
          if (sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) {
            setActionBusy(false);
          }
        }
      })();
    };
    const confirmReset = () => {
      if (!resetTarget || actionBusy) return;
      const stamp = { mounted: mountedRef.current, profileId: config.id };
      const seq = startSessionRequest(actionGate, stamp, currentView());
      if (seq === null) return;
      setActionBusy(true);
      setActionError(null);
      void (async () => {
        try {
          const result = await request("mapping.reset", {
            ...config.id ? { profileId: config.id } : {},
            key: resetTarget.key
          });
          if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return;
          if (!result.ok) {
            setActionError(result.error ?? "\u91CD\u7F6E\u5931\u8D25\u3002");
            return;
          }
          setResetTarget(null);
          setNotice("\u5DF2\u91CD\u7F6E\u7ED1\u5B9A\uFF0C\u4E0B\u6761\u6D88\u606F\u4F1A\u65B0\u5EFA Orca \u4F1A\u8BDD\u3002");
          await load();
        } catch (failure) {
          if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return;
          setActionError(describeError(failure));
        } finally {
          if (sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) {
            setActionBusy(false);
          }
        }
      })();
    };
    const controlsDisabled = busy || actionBusy;
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u4F1A\u8BDD\u7ED1\u5B9A",
          description: "\u5217\u51FA\u672C\u5E94\u7528\u7684\u98DE\u4E66\u79C1\u804A\u3001\u7FA4\u804A\u4E0E\u8BDD\u9898\u5206\u522B\u7ED1\u5B9A\u5230\u54EA\u4E2A Orca \u4F1A\u8BDD\u3002\u53EA\u6709\u5B8C\u5168\u7A7A\u95F2\uFF08\u6CA1\u6709\u5728\u9014\u56DE\u5408\u3001\u6392\u961F\u6D88\u606F\u6216\u540E\u53F0\u56DE\u63A8\uFF09\u7684\u7ED1\u5B9A\u624D\u80FD\u6539\u7ED1\u6216\u91CD\u7F6E\uFF1B\u672C\u9875\u4E0D\u4F1A\u8BFB\u53D6\u6216\u663E\u793A App Secret\u3002",
          actions: /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: loading || controlsDisabled,
              onClick: () => void load(),
              children: loading ? "\u5237\u65B0\u4E2D\u2026" : "\u5237\u65B0\u7ED1\u5B9A\u72B6\u6001"
            }
          ),
          children: [
            error ? /* @__PURE__ */ u3(Alert, { children: error }) : null,
            botErrors.map((message) => /* @__PURE__ */ u3(Alert, { tone: "warning", children: message }, message)),
            notice ? /* @__PURE__ */ u3(Alert, { tone: "info", children: notice }) : null,
            sessions.length === 0 && !loading && !error ? /* @__PURE__ */ u3(
              EmptyState,
              {
                title: "\u6682\u65E0\u4F1A\u8BDD\u7ED1\u5B9A",
                hint: "\u8FD9\u4E2A\u5E94\u7528\u8FD8\u6CA1\u6709\u6536\u5230\u53EF\u6620\u5C04\u7684\u6D88\u606F\uFF0C\u6216\u7ED1\u5B9A\u5DF2\u5168\u90E8\u91CD\u7F6E\u3002\u4E0B\u6761\u6D88\u606F\u4F1A\u81EA\u52A8\u65B0\u5EFA Orca \u4F1A\u8BDD\u5E76\u51FA\u73B0\u5728\u8FD9\u91CC\u3002"
              }
            ) : /* @__PURE__ */ u3("div", { class: "refused-list", children: sessions.map((session) => /* @__PURE__ */ u3("div", { class: "refused-row", children: [
              /* @__PURE__ */ u3("div", { class: "refused-head", children: [
                /* @__PURE__ */ u3("span", { class: `badge ${SESSION_SCOPE_BADGE[session.scope]}`, children: SESSION_SCOPE_LABEL[session.scope] }),
                /* @__PURE__ */ u3("span", { class: "refused-name", children: session.chatName || session.chatId }),
                session.busy ? /* @__PURE__ */ u3("span", { class: "badge badge-warn", children: "\u5904\u7406\u4E2D" }) : null,
                /* @__PURE__ */ u3("span", { class: "refused-time", children: formatRelativeTime(session.updatedAt) })
              ] }),
              /* @__PURE__ */ u3("div", { class: "field-hint", children: [
                "Bot\uFF1A",
                session.botName || "\u672A\u8BBE\u7F6E",
                " \xB7 Orca\uFF1A",
                session.orcaChatTitle || session.orcaChatId,
                " \xB7",
                " ",
                SESSION_STATUS_LABEL[session.status]
              ] }),
              session.threadKey ? /* @__PURE__ */ u3("div", { class: "field-hint", children: [
                "\u8BDD\u9898 ",
                session.threadKey
              ] }) : null,
              /* @__PURE__ */ u3("div", { class: "actions", children: [
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: session.busy || controlsDisabled,
                    onClick: () => openRebind(session),
                    children: "\u6539\u7ED1\u5230\u5DF2\u6709 Orca \u4F1A\u8BDD"
                  }
                ),
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: session.busy || controlsDisabled,
                    onClick: () => {
                      setActionError(null);
                      setResetTarget(session);
                    },
                    children: "\u91CD\u7F6E\u4E3A\u4E0B\u6761\u65B0\u5EFA\u4F1A\u8BDD"
                  }
                ),
                session.busy ? /* @__PURE__ */ u3("span", { class: "field-hint", children: "\u5904\u7406\u4E2D\uFF0C\u6682\u4E0D\u80FD\u5207\u6362\u7ED1\u5B9A\u3002" }) : null
              ] })
            ] }, session.key)) }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u6539\u7ED1\u53EA\u4F1A\u5199\u5165\u672C\u5E94\u7528\u81EA\u5DF1\u7684\u6620\u5C04\u8868\uFF0C\u4E0D\u4F1A\u5F71\u54CD\u5176\u5B83\u5E94\u7528\u7684\u7ED1\u5B9A\uFF1B\u76EE\u6807 Orca \u4F1A\u8BDD\u5FC5\u987B\u5C5E\u4E8E\u540C\u4E00\u76EE\u6807 Bot \u4E14\u5904\u4E8E\u6253\u5F00\u72B6\u6001\u3002" })
          ]
        }
      ),
      rebind ? /* @__PURE__ */ u3(
        Modal,
        {
          title: "\u6539\u7ED1\u5230\u5DF2\u6709 Orca \u4F1A\u8BDD",
          confirmLabel: actionBusy ? "\u6B63\u5728\u4FDD\u5B58\u2026" : selectedTarget ? "\u786E\u8BA4\u6539\u7ED1" : "\u8BF7\u9009\u62E9\u4F1A\u8BDD",
          busy: actionBusy || candidatesLoading,
          onCancel: closeRebind,
          onConfirm: confirmRebind,
          children: [
            /* @__PURE__ */ u3("p", { class: "field-hint", children: [
              SESSION_SCOPE_LABEL[rebind.scope],
              " \xB7 ",
              rebind.chatName || rebind.chatId,
              " \xB7 Bot",
              " ",
              rebind.botName
            ] }),
            candidatesError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: candidatesError }) : null,
            actionError ? /* @__PURE__ */ u3(Alert, { children: actionError }) : null,
            candidatesLoading ? /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u6B63\u5728\u8BFB\u53D6\u8BE5 Bot \u7684 Orca \u4F1A\u8BDD\u2026" }) : candidates.length === 0 && !candidatesError ? /* @__PURE__ */ u3(
              EmptyState,
              {
                title: "\u6CA1\u6709\u53EF\u9009\u7684 Orca \u4F1A\u8BDD",
                hint: "\u8BE5 Bot \u8FD8\u6CA1\u6709\u6253\u5F00\u7684 Orca \u804A\u5929\uFF1B\u8BF7\u5148\u5728 Orca \u4E2D\u53D1\u4E00\u6761\u6D88\u606F\uFF0C\u6216\u76F4\u63A5\u91CD\u7F6E\u4E3A\u4E0B\u6761\u65B0\u5EFA\u4F1A\u8BDD\u3002"
              }
            ) : /* @__PURE__ */ u3("div", { class: "check-list modal-picker-list", children: candidates.map((chat) => /* @__PURE__ */ u3("label", { class: "check-row", children: [
              /* @__PURE__ */ u3(
                "input",
                {
                  type: "radio",
                  name: "rebind-target",
                  checked: selectedTarget === chat.id,
                  disabled: actionBusy || chat.occupied === true,
                  onChange: () => {
                    if (chat.occupied !== true) setSelectedTarget(chat.id);
                  }
                }
              ),
              /* @__PURE__ */ u3("span", { class: "check-label", children: chat.title }),
              /* @__PURE__ */ u3("span", { class: "field-hint mono", children: chat.lastActivityAt ? `\u6700\u8FD1\u6D3B\u52A8 ${formatRelativeTime(chat.lastActivityAt)}` : chat.id }),
              chat.occupied === true ? /* @__PURE__ */ u3("span", { class: "field-hint", children: "\u5DF2\u88AB\u5176\u5B83\u7ED1\u5B9A\u5360\u7528" }) : null
            ] }, chat.id)) })
          ]
        }
      ) : null,
      resetTarget ? /* @__PURE__ */ u3(
        Modal,
        {
          title: "\u91CD\u7F6E\u4F1A\u8BDD\u7ED1\u5B9A",
          confirmLabel: actionBusy ? "\u6B63\u5728\u91CD\u7F6E\u2026" : "\u786E\u8BA4\u91CD\u7F6E",
          danger: true,
          busy: actionBusy,
          onCancel: () => {
            if (!actionBusy) setResetTarget(null);
          },
          onConfirm: confirmReset,
          children: [
            /* @__PURE__ */ u3("p", { class: "field-hint", children: [
              "\u5C06\u89E3\u9664 ",
              SESSION_SCOPE_LABEL[resetTarget.scope],
              "\u300C",
              resetTarget.chatName || resetTarget.chatId,
              "\u300D\u4E0E\u5F53\u524D Orca \u4F1A\u8BDD\u7684\u7ED1\u5B9A\u3002\u4E0B\u6761\u6D88\u606F\u4F1A\u65B0\u5EFA\u4E00\u4E2A Orca \u804A\u5929\uFF1B\u5DF2\u6709 Orca \u4F1A\u8BDD\u672C\u8EAB\u4E0D\u4F1A\u88AB\u5220\u9664\u3002"
            ] }),
            actionError ? /* @__PURE__ */ u3(Alert, { children: actionError }) : null
          ]
        }
      ) : null
    ] });
  }
  function AppTab(props) {
    const { config, draft, authMethod, profiles, onDraftChange, onAutoSave, busy } = props;
    const [importText, setImportText] = d2("");
    const [fileError, setFileError] = d2(null);
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u5E94\u7528\u8BBE\u7F6E",
          description: "\u540D\u79F0\u7528\u4E8E\u533A\u5206\u591A\u4E2A\u5E94\u7528\uFF1B\u505C\u7528\u540E\u4E0D\u4F1A\u5EFA\u7ACB\u957F\u8FDE\u63A5\uFF0C\u5DF2\u6709\u914D\u7F6E\u4E0E\u5BC6\u94A5\u4FDD\u7559\u3002",
          children: [
            /* @__PURE__ */ u3(
              Field,
              {
                label: "\u5E94\u7528\u540D\u79F0",
                hint: "\u7559\u7A7A\u65F6\u81EA\u52A8\u4F7F\u7528\u7ED1\u5B9A\u7684 Bot \u540D\u79F0\uFF1B\u4EC5\u5728\u591A\u4E2A\u5E94\u7528\u65F6\u7528\u4E8E\u533A\u5206\u3002",
                children: /* @__PURE__ */ u3(
                  "input",
                  {
                    class: "input",
                    value: draft.name,
                    placeholder: config.botName || "Feishu App",
                    disabled: busy,
                    autocomplete: "off",
                    onInput: (event) => onDraftChange({ name: event.currentTarget.value }),
                    onChange: (event) => onAutoSave({ name: event.currentTarget.value })
                  }
                )
              }
            ),
            /* @__PURE__ */ u3("div", { class: "divider" }),
            /* @__PURE__ */ u3(
              Switch,
              {
                checked: draft.enabled,
                onChange: (checked) => onAutoSave({ enabled: checked }),
                disabled: busy,
                label: "\u542F\u7528\u6B64\u5E94\u7528",
                hint: "\u5173\u95ED\u540E\u65AD\u5F00\u5E76\u505C\u6B62\u5EFA\u7ACB\u957F\u8FDE\u63A5\uFF1B\u91CD\u65B0\u542F\u7528\u4E14\u5BC6\u94A5\u5DF2\u4FDD\u5B58\u65F6\u4F1A\u81EA\u52A8\u91CD\u8FDE\u3002"
              }
            )
          ]
        }
      ),
      /* @__PURE__ */ u3(Card, { title: "\u5E94\u7528\u4FE1\u606F", children: /* @__PURE__ */ u3("dl", { class: "info-list", children: [
        /* @__PURE__ */ u3("div", { class: "info-row", children: [
          /* @__PURE__ */ u3("dt", { children: "\u5E94\u7528\u540D\u79F0" }),
          /* @__PURE__ */ u3("dd", { children: profileLabel(config) })
        ] }),
        /* @__PURE__ */ u3("div", { class: "info-row", children: [
          /* @__PURE__ */ u3("dt", { children: "\u5E94\u7528 ID" }),
          /* @__PURE__ */ u3("dd", { class: "mono", children: config.appId || draft.appId || "\u672A\u914D\u7F6E" })
        ] }),
        /* @__PURE__ */ u3("div", { class: "info-row", children: [
          /* @__PURE__ */ u3("dt", { children: "\u5F00\u653E\u5E73\u53F0" }),
          /* @__PURE__ */ u3("dd", { children: DOMAIN_LABEL[config.domain] })
        ] }),
        /* @__PURE__ */ u3("div", { class: "info-row", children: [
          /* @__PURE__ */ u3("dt", { children: "App Secret" }),
          /* @__PURE__ */ u3("dd", { children: config.hasSecret ? "\u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93" : "\u672A\u4FDD\u5B58" })
        ] }),
        /* @__PURE__ */ u3("div", { class: "info-row", children: [
          /* @__PURE__ */ u3("dt", { children: "\u63A5\u5165\u65B9\u5F0F" }),
          /* @__PURE__ */ u3("dd", { children: authMethod })
        ] })
      ] }) }),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u91CD\u65B0\u63A5\u5165",
          description: "\u91CD\u65B0\u6388\u6743\u4F1A\u5207\u56DE\u9996\u6B21\u63A5\u5165\u9875\u9762\u7684\u626B\u7801\u6D41\u7A0B\uFF1B\u624B\u52A8\u586B\u5199\u4F1A\u5207\u5230\u624B\u52A8\u8868\u5355\u3002",
          children: [
            /* @__PURE__ */ u3("div", { class: "actions", children: [
              /* @__PURE__ */ u3("button", { type: "button", class: "btn", disabled: props.busyAny, onClick: props.onReauthorize, children: "\u91CD\u65B0\u6388\u6743" }),
              /* @__PURE__ */ u3("button", { type: "button", class: "btn", disabled: props.busyAny, onClick: props.onManualSetup, children: "\u624B\u52A8\u586B\u5199" }),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-danger",
                  disabled: props.busyAny || !config.hasSecret,
                  onClick: props.onClearSecret,
                  children: "\u6E05\u9664\u5BC6\u94A5"
                }
              )
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: "\u6E05\u9664\u5BC6\u94A5\u4F1A\u4ECE\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u5220\u9664 App Secret\uFF1B\u5DF2\u586B\u5199\u7684\u767D\u540D\u5355\u4E0E Bot \u9009\u62E9\u4FDD\u7559\u3002" })
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u5220\u9664\u5E94\u7528",
          description: "\u5220\u9664\u4F1A\u65AD\u5F00\u8FDE\u63A5\uFF0C\u5E76\u6E05\u7406\u8FD9\u4E2A\u5E94\u7528\u81EA\u5DF1\u7684\u5BC6\u94A5\u3001\u4F1A\u8BDD\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\uFF1B\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002",
          children: /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-danger",
                disabled: props.busyAny || profiles.length <= 1,
                onClick: () => props.onDeleteProfile(config),
                children: "\u5220\u9664\u6B64\u5E94\u7528"
              }
            ),
            /* @__PURE__ */ u3("span", { class: "field-hint", children: profiles.length <= 1 ? "\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u5E94\u7528\u3002" : "\u6B64\u64CD\u4F5C\u4E0D\u53EF\u64A4\u9500\u3002" })
          ] })
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u914D\u7F6E\u5907\u4EFD",
          description: "\u5BFC\u51FA\u53EA\u5305\u542B\u5E94\u7528\u914D\u7F6E\uFF0C\u4E0D\u542B App Secret\u3001\u62D2\u7EDD\u8BB0\u5F55\u6216\u4F1A\u8BDD\u6620\u5C04\u3002\u5BFC\u5165\u4F1A\u4FDD\u7559\u672C\u5730\u5DF2\u6709\u7684\u5BC6\u94A5\u3002",
          actions: /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-sm", disabled: props.busyAny, onClick: props.onExportBackup, children: "\u5BFC\u51FA\u914D\u7F6E" }),
          children: [
            /* @__PURE__ */ u3(
              Field,
              {
                label: "\u5BFC\u5165\u914D\u7F6E",
                hint: "\u9009\u62E9 JSON \u6587\u4EF6\uFF0C\u6216\u628A\u5185\u5BB9\u7C98\u8D34\u5230\u4E0B\u9762\u7684\u6587\u672C\u6846\uFF1B\u5148\u9884\u89C8\u518D\u786E\u8BA4\u3002\u5BFC\u5165\u4F1A\u6309\u5E94\u7528\u8986\u76D6\u5BF9\u5E94\u914D\u7F6E\u5B57\u6BB5\uFF08\u672C\u5730 App Secret \u4FDD\u6301\u4E0D\u53D8\uFF09\u3002",
                children: /* @__PURE__ */ u3(
                  "input",
                  {
                    class: "input",
                    type: "file",
                    accept: "application/json,.json",
                    disabled: props.busyAny,
                    onChange: (event) => {
                      const file = event.currentTarget.files?.[0];
                      if (!file) return;
                      setFileError(null);
                      void file.text().then((text) => setImportText(text)).catch(() => setFileError("\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25\uFF0C\u8BF7\u76F4\u63A5\u7C98\u8D34 JSON\u3002"));
                    }
                  }
                )
              }
            ),
            /* @__PURE__ */ u3(
              "textarea",
              {
                class: "textarea",
                rows: 6,
                value: importText,
                placeholder: '{"schemaVersion":1,"exportedAt":"\u2026","apps":[\u2026]}',
                onInput: (event) => setImportText(event.currentTarget.value)
              }
            ),
            fileError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: fileError }) : null,
            /* @__PURE__ */ u3("div", { class: "actions", children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-primary",
                  disabled: props.busyAny || importText.trim() === "",
                  onClick: () => props.onPreviewImport(importText),
                  children: "\u9884\u89C8\u5BFC\u5165"
                }
              ),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn",
                  disabled: props.busyAny || importText.trim() === "",
                  onClick: () => setImportText(""),
                  children: "\u6E05\u7A7A"
                }
              )
            ] })
          ]
        }
      ),
      /* @__PURE__ */ u3(Card, { title: "\u6743\u9650\u8BF4\u660E", children: [
        /* @__PURE__ */ u3("p", { class: "body-text", children: [
          "\u4E00\u952E\u6388\u6743\u4F7F\u7528 ",
          /* @__PURE__ */ u3("code", { children: "preset: false" }),
          " \u7684\u6700\u5C0F\u6743\u9650\u6A21\u677F\uFF0C\u53EA\u58F0\u660E\uFF1A",
          /* @__PURE__ */ u3("code", { children: "im:message" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:message:send_as_bot" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:message.p2p_msg:readonly" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:message.group_at_msg:readonly" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:message.reactions:write_only" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:chat:readonly" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:chat.members:read" }),
          "\u3001",
          /* @__PURE__ */ u3("code", { children: "im:resource" }),
          "\uFF1B\u4E8B\u4EF6",
          /* @__PURE__ */ u3("code", { children: "im.message.receive_v1" }),
          "\u3002\u4EC5\u5728\u5F00\u542F\u56FE\u7247\u4F20\u8F93\u65F6\u901A\u8FC7",
          /* @__PURE__ */ u3("code", { children: "im:resource" }),
          " \u4E0B\u8F7D\u76F4\u53D1/\u5BCC\u6587\u672C\u5165\u7AD9\u56FE\u7247\uFF1B\u5F15\u7528\u4E0E\u5408\u5E76\u8F6C\u53D1\u4E2D\u7684\u975E\u6587\u672C\u6761\u76EE\u4ECD\u4E0D\u4E0B\u8F7D\u3002"
        ] }),
        /* @__PURE__ */ u3(Alert, { tone: "warning", children: "\u9884\u586B\u7684 addons \u4F9D\u8D56\u5E73\u53F0\u7070\u5EA6\uFF1B\u672A\u5F00\u542F\u65F6\u4F1A\u88AB\u9759\u9ED8\u5FFD\u7565\u3002\u521B\u5EFA\u540E\u8BF7\u5728\u5F00\u653E\u5E73\u53F0\u6838\u5BF9\u6743\u9650\u3001\u4E8B\u4EF6\u8BA2\u9605\u65B9\u5F0F\uFF08\u9009\u62E9\u300C\u4F7F\u7528\u957F\u8FDE\u63A5\u63A5\u6536\u4E8B\u4EF6\u300D\uFF09\u7B49\u914D\u7F6E\u3002" })
      ] })
    ] });
  }

  // src/panel/setup.tsx
  function formatExpiry(expireIn) {
    if (!expireIn || !Number.isFinite(expireIn)) return "\u94FE\u63A5\u6709\u65F6\u6548\uFF0C\u8FC7\u671F\u540E\u8BF7\u91CD\u65B0\u751F\u6210\u3002";
    if (expireIn < 120) return `\u94FE\u63A5\u7EA6 ${Math.max(1, Math.round(expireIn))} \u79D2\u5185\u6709\u6548\u3002`;
    return `\u94FE\u63A5\u7EA6 ${Math.ceil(expireIn / 60)} \u5206\u949F\u5185\u6709\u6548\u3002`;
  }
  function Setup(props) {
    const { profileStatus, tab, onTab } = props;
    const state = profileStatus?.state ?? "disconnected";
    return /* @__PURE__ */ u3("div", { class: "stack", children: [
      /* @__PURE__ */ u3("section", { class: "hero", children: [
        /* @__PURE__ */ u3("h1", { class: "hero-title", children: props.adding ? "\u6DFB\u52A0\u98DE\u4E66\u5E94\u7528" : "\u8FDE\u63A5\u98DE\u4E66" }),
        /* @__PURE__ */ u3("p", { class: "hero-lead", children: "\u628A Feishu / Lark \u6D88\u606F\u63A5\u5230\u4E00\u4E2A Orca Bot \u804A\u5929\u3002App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u4E0D\u4F1A\u51FA\u73B0\u5728\u9762\u677F\u91CC\u3002" })
      ] }),
      /* @__PURE__ */ u3("div", { class: "steps", children: [
        /* @__PURE__ */ u3("article", { class: "step-card", children: [
          /* @__PURE__ */ u3("span", { class: "step-index", children: "1" }),
          /* @__PURE__ */ u3("h3", { children: "\u521B\u5EFA\u5E94\u7528" }),
          /* @__PURE__ */ u3("p", { children: "\u626B\u7801\u4E00\u952E\u521B\u5EFA\uFF0C\u6216\u5728\u5F00\u653E\u5E73\u53F0\u624B\u52A8\u521B\u5EFA\u4F01\u4E1A\u81EA\u5EFA\u5E94\u7528\u3002" })
        ] }),
        /* @__PURE__ */ u3("article", { class: "step-card", children: [
          /* @__PURE__ */ u3("span", { class: "step-index", children: "2" }),
          /* @__PURE__ */ u3("h3", { children: "\u4FDD\u5B58\u5BC6\u94A5" }),
          /* @__PURE__ */ u3("p", { children: "App Secret \u53EA\u8FDB\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF1B\u5BC6\u94A5\u4E0D\u53EF\u7528\u65F6\u62D2\u7EDD\u4FDD\u5B58\u3002" })
        ] }),
        /* @__PURE__ */ u3("article", { class: "step-card", children: [
          /* @__PURE__ */ u3("span", { class: "step-index", children: "3" }),
          /* @__PURE__ */ u3("h3", { children: "\u9009\u62E9 Bot" }),
          /* @__PURE__ */ u3("p", { children: "\u6388\u6743\u5B8C\u6210\u540E\u9009\u62E9 Orca Bot\uFF0C\u5E76\u8BBE\u7F6E\u56DE\u590D\u7B49\u5F85\u4E0E\u8BBF\u95EE\u63A7\u5236\u3002" })
        ] })
      ] }),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u63A5\u5165\u65B9\u5F0F",
          description: "\u63A8\u8350\u626B\u7801\u4E00\u952E\u6388\u6743\uFF1B\u5E73\u53F0\u9650\u5236\u6216\u5DF2\u6709\u5E94\u7528\u65F6\u53EF\u624B\u52A8\u586B\u5199\u3002",
          actions: /* @__PURE__ */ u3(StatusPill, { tone: CONNECTION_TONE[state], dot: true, children: CONNECTION_LABEL[state] }),
          children: [
            /* @__PURE__ */ u3("div", { class: "subtabs", role: "tablist", "aria-label": "\u63A5\u5165\u65B9\u5F0F", children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  role: "tab",
                  "aria-selected": tab === "qr",
                  class: `subtab ${tab === "qr" ? "is-active" : ""}`,
                  onClick: () => onTab("qr"),
                  children: "\u4E00\u952E\u6388\u6743\uFF08\u63A8\u8350\uFF09"
                }
              ),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  role: "tab",
                  "aria-selected": tab === "manual",
                  class: `subtab ${tab === "manual" ? "is-active" : ""}`,
                  onClick: () => onTab("manual"),
                  children: "\u624B\u52A8\u586B\u5199"
                }
              )
            ] }),
            tab === "qr" ? /* @__PURE__ */ u3(QrForm, { ...props }) : /* @__PURE__ */ u3(ManualForm, { ...props })
          ]
        }
      ),
      /* @__PURE__ */ u3(
        Card,
        {
          title: "\u5E94\u7528\u7BA1\u7406",
          description: "\u5220\u9664\u8FD9\u4E2A\u5C1A\u672A\u5B8C\u6210\u914D\u7F6E\u7684\u5E94\u7528\uFF0C\u4E0D\u4F1A\u5F71\u54CD\u5176\u5B83\u5E94\u7528\u3002",
          children: /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: props.busy || props.profiles.length <= 1,
                onClick: () => props.onDeleteProfile(props.config),
                children: "\u5220\u9664\u6B64\u5E94\u7528"
              }
            ),
            /* @__PURE__ */ u3("span", { class: "field-hint", children: props.profiles.length <= 1 ? "\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u5E94\u7528\uFF1B\u8BF7\u5148\u6DFB\u52A0\u65B0\u5E94\u7528\u518D\u5220\u9664\u8FD9\u4E2A\u3002" : "\u4F1A\u6E05\u7406\u8BE5\u5E94\u7528\u7684\u5BC6\u94A5\u3001\u4F1A\u8BDD\u6620\u5C04\u3001\u62D2\u7EDD\u8BB0\u5F55\u4E0E\u4E34\u65F6\u6587\u4EF6\u3002" })
          ] })
        }
      ),
      /* @__PURE__ */ u3("p", { class: "footnote", children: "\u53EA\u5904\u7406\u6587\u672C\u6D88\u606F\uFF1B\u957F\u56DE\u590D\u6309 4000 \u5B57\u7B26\u5206\u6BB5\uFF1B\u5378\u8F7D\u63D2\u4EF6\u4F1A\u5220\u9664\u4FDD\u5B58\u7684\u5BC6\u94A5\u4E0E\u6620\u5C04\u3002" })
    ] });
  }
  function QrForm({
    qrDomain,
    onQrDomain,
    qr,
    busy,
    canOpenExternal,
    onStartQr,
    onCancelQr,
    onOpenAuthUrl
  }) {
    const session = qr.session;
    return /* @__PURE__ */ u3("div", { class: "stack-sm", children: [
      /* @__PURE__ */ u3("p", { class: "body-text", children: "\u626B\u7801\u540E\u4F1A\u5728\u4F60\u7684\u98DE\u4E66\u79DF\u6237\u91CC\u521B\u5EFA\u4E00\u4E2A\u5E94\u7528\uFF0C\u5E76\u5C1D\u8BD5\u9884\u586B\u6240\u9700\u6743\u9650\u4E0E\u4E8B\u4EF6\u3002App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u626B\u7801\u4EBA\u7684 open_id \u4F1A\u81EA\u52A8\u52A0\u5165 DM \u767D\u540D\u5355\u3002" }),
      /* @__PURE__ */ u3("div", { class: "inline-controls", children: [
        /* @__PURE__ */ u3(Field, { label: "\u5F00\u653E\u5E73\u53F0", hint: "\u626B\u7801\u521B\u5EFA\u5230\u54EA\u4E2A\u5F00\u653E\u5E73\u53F0\u3002", children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
          /* @__PURE__ */ u3(
            "select",
            {
              class: "select",
              value: qrDomain,
              disabled: busy || session !== null,
              onChange: (event) => onQrDomain(event.currentTarget.value === "lark" ? "lark" : "feishu"),
              children: [
                /* @__PURE__ */ u3("option", { value: "feishu", children: DOMAIN_LABEL.feishu }),
                /* @__PURE__ */ u3("option", { value: "lark", children: DOMAIN_LABEL.lark })
              ]
            }
          ),
          /* @__PURE__ */ u3(Chevron, {})
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "inline-action", children: [
          /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-primary", disabled: busy, onClick: onStartQr, children: qr.busy ? "\u6B63\u5728\u751F\u6210\u2026" : "\u751F\u6210\u6388\u6743\u94FE\u63A5" }),
          /* @__PURE__ */ u3(StatusPill, { tone: QR_STATUS_TONE[qr.status], children: QR_STATUS_LABEL[qr.status] })
        ] })
      ] }),
      qr.error ? /* @__PURE__ */ u3(Alert, { children: qr.error }) : null,
      session ? /* @__PURE__ */ u3("div", { class: "qr-card", children: [
        session.qrDataUri ? /* @__PURE__ */ u3(
          "img",
          {
            class: "qr-img",
            src: session.qrDataUri,
            width: 260,
            height: 260,
            alt: "\u98DE\u4E66\u6388\u6743\u4E8C\u7EF4\u7801"
          }
        ) : /* @__PURE__ */ u3("p", { class: "qr-fallback", children: "\u4E8C\u7EF4\u7801\u6E32\u67D3\u5931\u8D25\uFF0C\u8BF7\u4F7F\u7528\u4E0B\u65B9\u7684\u6388\u6743\u94FE\u63A5\u3002" }),
        /* @__PURE__ */ u3("p", { class: "qr-caption", children: "\u7528\u624B\u673A\u98DE\u4E66\u626B\u63CF\u4E8C\u7EF4\u7801\uFF0C\u5E76\u5728\u624B\u673A\u4E0A\u786E\u8BA4\u6388\u6743" }),
        /* @__PURE__ */ u3("p", { class: "qr-expiry", children: formatExpiry(session.expireIn) }),
        /* @__PURE__ */ u3("div", { class: "actions", children: [
          canOpenExternal ? /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              onClick: () => onOpenAuthUrl(session.authUrl),
              children: "\u5728\u6D4F\u89C8\u5668\u6253\u5F00\u6388\u6743\u9875"
            }
          ) : null,
          /* @__PURE__ */ u3("button", { type: "button", class: "btn", onClick: onCancelQr, disabled: qr.busy, children: "\u53D6\u6D88\u6388\u6743" })
        ] }),
        /* @__PURE__ */ u3("div", { class: "url-block", children: [
          /* @__PURE__ */ u3("span", { class: "field-label", children: "\u6388\u6743\u94FE\u63A5" }),
          /* @__PURE__ */ u3(
            "textarea",
            {
              class: "url-box",
              readOnly: true,
              rows: 3,
              value: session.authUrl,
              onFocus: (event) => event.currentTarget.select()
            }
          ),
          /* @__PURE__ */ u3("span", { class: "field-hint", children: "\u94FE\u63A5\u5305\u542B\u4E00\u6B21\u6027\u6388\u6743\u7801\uFF0C\u53EF\u9009\u4E2D\u590D\u5236\uFF1B\u4E0D\u8981\u5206\u4EAB\u7ED9\u4ED6\u4EBA\u3002" })
        ] })
      ] }) : null
    ] });
  }
  function ManualForm({
    config,
    draft,
    onDraftChange,
    busy,
    secretBusy,
    secretInput,
    onSecretInput,
    error,
    onSaveSecret,
    onClearSecret,
    onSaveAndEnter
  }) {
    const canEnter = draft.appId.trim() !== "" && config.hasSecret && !busy;
    return /* @__PURE__ */ u3("div", { class: "stack-sm", children: [
      /* @__PURE__ */ u3("p", { class: "body-text", children: "\u5728\u5F00\u653E\u5E73\u53F0\u521B\u5EFA\u4F01\u4E1A\u81EA\u5EFA\u5E94\u7528\uFF0C\u542F\u7528\u673A\u5668\u4EBA\u5E76\u53D1\u5E03\u540E\uFF0C\u628A App ID \u4E0E App Secret \u586B\u5230\u8FD9\u91CC\u3002 App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u9762\u677F\u4E0D\u4F1A\u8BFB\u56DE\u5B83\u3002" }),
      /* @__PURE__ */ u3(Field, { label: "App ID", htmlFor: "setup-app-id", hint: "\u5F62\u5982 cli_xxxxxxxxxxxxxxxx\u3002", children: /* @__PURE__ */ u3(
        "input",
        {
          id: "setup-app-id",
          class: "input",
          value: draft.appId,
          placeholder: "cli_xxxxxxxxxxxxxxxx",
          autocomplete: "off",
          spellcheck: false,
          onInput: (event) => onDraftChange({ appId: event.currentTarget.value })
        }
      ) }),
      /* @__PURE__ */ u3(
        Field,
        {
          label: "App Secret",
          htmlFor: "setup-app-secret",
          hint: config.hasSecret ? "\u5BC6\u94A5\u5DF2\u4FDD\u5B58\uFF1B\u7559\u7A7A\u5219\u4FDD\u6301\u4E0D\u53D8\u3002" : "\u4FDD\u5B58\u540E\u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u3002",
          children: /* @__PURE__ */ u3(
            "input",
            {
              id: "setup-app-secret",
              class: "input",
              type: "password",
              value: secretInput,
              placeholder: config.hasSecret ? "\u5DF2\u4FDD\u5B58\uFF08\u4E0D\u663E\u793A\uFF09" : "\u672A\u4FDD\u5B58",
              autocomplete: "new-password",
              onInput: (event) => onSecretInput(event.currentTarget.value)
            }
          )
        }
      ),
      /* @__PURE__ */ u3(Field, { label: "\u5F00\u653E\u5E73\u53F0", hint: "\u6240\u9009\u5E73\u53F0\u4F1A\u968F\u914D\u7F6E\u4E00\u8D77\u4FDD\u5B58\u3002", children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
        /* @__PURE__ */ u3(
          "select",
          {
            class: "select",
            value: draft.domain,
            onChange: (event) => onDraftChange({ domain: event.currentTarget.value === "lark" ? "lark" : "feishu" }),
            children: [
              /* @__PURE__ */ u3("option", { value: "feishu", children: DOMAIN_LABEL.feishu }),
              /* @__PURE__ */ u3("option", { value: "lark", children: DOMAIN_LABEL.lark })
            ]
          }
        ),
        /* @__PURE__ */ u3(Chevron, {})
      ] }) }),
      error ? /* @__PURE__ */ u3(Alert, { children: error }) : null,
      /* @__PURE__ */ u3("div", { class: "actions", children: [
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn",
            disabled: busy || secretBusy || secretInput.trim() === "",
            onClick: onSaveSecret,
            children: "\u4FDD\u5B58\u5BC6\u94A5"
          }
        ),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn",
            disabled: busy || secretBusy || !config.hasSecret,
            onClick: onClearSecret,
            children: "\u6E05\u9664\u5BC6\u94A5"
          }
        ),
        /* @__PURE__ */ u3("span", { class: `secret-status ${config.hasSecret ? "is-saved" : ""}`, children: config.hasSecret ? "\u5BC6\u94A5\uFF1A\u5DF2\u4FDD\u5B58" : "\u5BC6\u94A5\uFF1A\u672A\u4FDD\u5B58" })
      ] }),
      /* @__PURE__ */ u3("div", { class: "actions", children: [
        /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-primary", disabled: !canEnter, onClick: onSaveAndEnter, children: "\u4FDD\u5B58\u5E76\u8FDB\u5165\u8BBE\u7F6E" }),
        /* @__PURE__ */ u3("span", { class: "field-hint", children: draft.appId.trim() === "" ? "\u5148\u586B\u5199 App ID\u3002" : config.hasSecret ? "\u4FDD\u5B58\u5F53\u524D\u914D\u7F6E\u540E\u8FDB\u5165\u8BBE\u7F6E\u9875\u3002" : "\u5148\u4FDD\u5B58 App Secret\u3002" })
      ] })
    ] });
  }

  // src/panel/app.tsx
  var EMPTY_CONFIG = { apps: [], activeProfileId: "" };
  var EMPTY_PROFILE = {
    id: "",
    name: "",
    enabled: true,
    appId: "",
    domain: "feishu",
    botName: "",
    dmAllowlist: [],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    groupReplyMode: "in-place",
    groupThreadMode: false,
    routableBots: [],
    onItReaction: true,
    showProgress: false,
    replyTimeoutMinutes: 2,
    asyncPushEnabled: true,
    asyncWaitNoticeDm: "",
    asyncWaitNoticeGroup: "",
    asyncReplyTitleMode: "default",
    asyncReplyTitleCustom: "",
    itemCardsEnabled: true,
    imageTransferEnabled: true,
    fileTransferEnabled: true,
    docReadingEnabled: true,
    replyCardMode: "smart",
    groupRecentContextMessages: 0,
    groupRecentContextOverrides: [],
    hasSecret: false,
    revision: 0
  };
  function downloadText(text, filename) {
    try {
      if (typeof document === "undefined" || typeof URL?.createObjectURL !== "function") return false;
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      return true;
    } catch {
      return false;
    }
  }
  async function copyText(text) {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) return false;
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  function App() {
    const [loading, setLoading] = d2(true);
    const [loadError, setLoadError] = d2(null);
    const [view, setView] = d2("setup");
    const [config, setConfig] = d2(EMPTY_CONFIG);
    const [activeProfileId, setActiveProfileId] = d2("");
    const [status, setStatus] = d2(null);
    const [draft, setDraft] = d2(() => draftFromConfig(EMPTY_PROFILE));
    const [qrDomain, setQrDomain] = d2("feishu");
    const [qr, dispatchQr] = y2(qrReducer, INITIAL_QR_STATE);
    const [addingApp, setAddingApp] = d2(false);
    const [setupTab, setSetupTab] = d2("qr");
    const [secretInput, setSecretInput] = d2("");
    const [setupError, setSetupError] = d2(null);
    const [secretBusy, setSecretBusy] = d2(false);
    const [settingsTab, setSettingsTab] = d2("connect");
    const [settingsError, setSettingsError] = d2(null);
    const [busy, setBusy] = d2(false);
    const [savingText, setSavingText] = d2(false);
    const [authMethod, setAuthMethod] = d2("\u672A\u914D\u7F6E");
    const [bots, setBots] = d2([]);
    const [botsError, setBotsError] = d2(null);
    const [botsLoading, setBotsLoading] = d2(false);
    const [confirmClear, setConfirmClear] = d2(false);
    const [confirmCleanup, setConfirmCleanup] = d2(false);
    const [pendingLeave, setPendingLeave] = d2(null);
    const [pendingDelete, setPendingDelete] = d2(null);
    const [pendingForceDelete, setPendingForceDelete] = d2(null);
    const [pendingImport, setPendingImport] = d2(null);
    const [backupText, setBackupText] = d2(null);
    const [toast, setToast] = d2(null);
    const toastTimer = A2(null);
    const qrRef = A2(qr);
    qrRef.current = qr;
    const configRef = A2(config);
    const draftRef = A2(draft);
    const activeIdRef = A2("");
    const profileRef = A2(EMPTY_PROFILE);
    const statusRef = A2(status);
    statusRef.current = status;
    const saveQueue = A2(new SaveQueue());
    const saveClientIdRef = A2("");
    if (!saveClientIdRef.current) {
      saveClientIdRef.current = `panel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    }
    const saveSeqRef = A2(/* @__PURE__ */ new Map());
    const savingTextRef = A2(false);
    const connectBusyRef = A2(false);
    const pendingDiscreteRef = A2(new PendingDiscreteTracker());
    const hotkeyState = A2({
      textDirty: false,
      busy: false,
      saveText: () => Promise.resolve(false)
    });
    const showToast = q2((text, tone = "info") => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), text, tone });
      toastTimer.current = setTimeout(() => setToast(null), 3200);
    }, []);
    h2(() => {
      return () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
      };
    }, []);
    const refreshBots = q2(
      async (announce) => {
        setBotsLoading(true);
        try {
          const result = await request("bots.list");
          setBots(result.bots);
          setBotsError(result.error ?? null);
          if (announce) {
            if (result.error) showToast(`\u8BFB\u53D6 Bot \u5217\u8868\u5931\u8D25\uFF1A${result.error}`, "danger");
            else showToast(`\u5DF2\u5237\u65B0\uFF0C\u5171 ${result.bots.length} \u4E2A Bot\u3002`, "success");
          }
        } catch (error) {
          const message = describeError(error);
          setBotsError(message);
          if (announce) showToast(message, "danger");
        } finally {
          setBotsLoading(false);
        }
      },
      [showToast]
    );
    const commitConfig = q2((next) => {
      configRef.current = next;
      setConfig(next);
    }, []);
    const commitDraft = q2((next) => {
      draftRef.current = next;
      setDraft(next);
    }, []);
    const selectProfile = q2(
      (profile2) => {
        activeIdRef.current = profile2.id;
        profileRef.current = profile2;
        setActiveProfileId(profile2.id);
        commitDraft(draftFromConfig(profile2));
        setQrDomain(profile2.domain);
      },
      [commitDraft]
    );
    const resetFromServer = q2(
      (next, preferredId) => {
        const chosen = profileById(next, preferredId ?? activeIdRef.current);
        commitConfig(next);
        if (chosen) selectProfile(chosen);
        return chosen;
      },
      [commitConfig, selectProfile]
    );
    const mergeFromServer = q2(
      (next) => {
        const previous = profileRef.current;
        const chosen = profileById(next, activeIdRef.current) ?? next.apps[0] ?? null;
        commitConfig(next);
        if (!chosen) return;
        if (chosen.id !== previous.id) {
          selectProfile(chosen);
          return;
        }
        const pending = pendingDiscreteRef.current.keysFor(chosen.id);
        const merged = mergeConfigIntoDraft(nextProfile(next, chosen.id), draftRef.current, previous, pending);
        profileRef.current = chosen;
        commitDraft(merged);
        setQrDomain(chosen.domain);
      },
      [commitConfig, commitDraft, selectProfile]
    );
    h2(() => {
      let mounted = true;
      void (async () => {
        try {
          const [configView, statusView] = await Promise.all([
            request("config.get"),
            request("status.get")
          ]);
          if (!mounted) return;
          const chosen = resetFromServer(configView);
          setStatus(statusView);
          setView(chosen ? decideView(chosen) : "setup");
          setAuthMethod(chosen?.appId.trim() ? "\u5DF2\u914D\u7F6E" : "\u672A\u914D\u7F6E");
          setLoading(false);
          await refreshBots(false);
        } catch (error) {
          if (!mounted) return;
          setLoadError(describeError(error));
          setLoading(false);
        }
      })();
      return () => {
        mounted = false;
      };
    }, [resetFromServer, refreshBots]);
    const applyQrSuccess = q2(
      async (profileId, appId) => {
        try {
          const [nextConfig, nextStatus] = await Promise.all([
            request("config.get"),
            request("status.get")
          ]);
          setStatus(nextStatus);
          const preferred = profileId ?? (appId ? nextConfig.apps.find((app) => app.appId === appId)?.id : void 0) ?? nextConfig.apps[nextConfig.apps.length - 1]?.id;
          const chosen = resetFromServer(nextConfig, preferred ?? null);
          setAddingApp(false);
          setView(chosen ? decideView(chosen) : "setup");
        } catch (error) {
          showToast(describeError(error), "danger");
        }
      },
      [resetFromServer, showToast]
    );
    h2(() => {
      const frame2 = frameApi();
      if (!frame2) return;
      const subscriptions = [
        frame2.plugin.on("status.changed", (next) => setStatus(next)),
        frame2.plugin.on("config.changed", (next) => mergeFromServer(next)),
        frame2.plugin.on("qr.update", (event) => {
          dispatchQr({ type: "update", event });
          if (event.status !== "success") return;
          setAuthMethod("\u4E00\u952E\u6388\u6743");
          setSetupError(null);
          showToast("\u6388\u6743\u6210\u529F\uFF0CApp Secret \u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93", "success");
          void applyQrSuccess(event.profileId, event.appId);
        })
      ];
      return () => {
        for (const subscription of subscriptions) subscription.dispose();
      };
    }, [applyQrSuccess, mergeFromServer, showToast]);
    h2(() => {
      return () => {
        const session = qrRef.current.session;
        if (session) void request("qr.cancel", { sessionId: session.sessionId }).catch(() => void 0);
      };
    }, []);
    const patchDraft = q2(
      (patch) => {
        commitDraft({ ...draftRef.current, ...patch });
      },
      [commitDraft]
    );
    const profile = T2(() => profileById(config, activeProfileId), [config, activeProfileId]);
    const profileStatus = T2(
      () => statusForProfile(status, profile?.id ?? null),
      [status, profile?.id]
    );
    const textDirtyGroups = T2(
      () => profile ? countDirtyTextKeys(draft, profile) : 0,
      [draft, profile]
    );
    const textDirty = textDirtyGroups > 0;
    const configured = Boolean(profile && profile.appId.trim() !== "" && profile.hasSecret);
    const canOpenExternal = Boolean(frameApi()?.shell);
    const busyAny = busy || savingText;
    const profiles = config.apps;
    const removableBlankCount = T2(
      () => blankProfileIds(profiles).filter((id) => id !== activeProfileId).length,
      [profiles, activeProfileId]
    );
    const refreshConfig = q2(async () => {
      const next = await request("config.get");
      mergeFromServer(next);
      return next;
    }, [mergeFromServer]);
    const refreshStatus = q2(async () => {
      try {
        setStatus(await request("status.get"));
      } catch {
      }
    }, []);
    const runExclusive = q2((task) => {
      return saveQueue.current.run(task);
    }, []);
    const releasePending = q2(
      (profileId, keys) => {
        pendingDiscreteRef.current.release(profileId, keys);
      },
      []
    );
    const enqueueSave = q2(
      (build, options = {}) => {
        const profileId = activeIdRef.current;
        const clientId = saveClientIdRef.current;
        const clientSeq = (saveSeqRef.current.get(profileId) ?? 0) + 1;
        saveSeqRef.current.set(profileId, clientSeq);
        return runExclusive(async () => {
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            releasePending(profileId, options.pendingKeys ?? []);
          };
          try {
            const savedProfile = saveTargetProfile(configRef.current, profileId);
            if (!savedProfile) {
              release();
              options.onFailure?.("\u76EE\u6807\u5E94\u7528\u5DF2\u4E0D\u5B58\u5728\u3002");
              return false;
            }
            const built = build(savedProfile);
            if (!built) {
              release();
              return false;
            }
            const saved = await request("config.save", {
              ...built,
              ...profileId ? { profileId } : {},
              baseRevision: savedProfile.revision ?? 0,
              clientId,
              clientSeq,
              ...options.changedFields ? { changedFields: [...options.changedFields] } : {}
            });
            release();
            if (!saved.ok) {
              const message = saved.error ?? "\u4FDD\u5B58\u914D\u7F6E\u5931\u8D25\u3002";
              options.onFailure?.(message);
              return false;
            }
            await refreshConfig();
            await refreshStatus();
            if (options.successToast) showToast(options.successToast, "success");
            options.onSuccess?.();
            return true;
          } catch (error) {
            release();
            options.onFailure?.(describeError(error));
            return false;
          }
        });
      },
      [refreshConfig, refreshStatus, releasePending, runExclusive, showToast]
    );
    const autoSave = q2(
      (patch) => {
        const profileId = activeIdRef.current;
        const keys = Object.keys(patch).filter(isDiscreteDraftKey);
        pendingDiscreteRef.current.retain(profileId, keys);
        commitDraft({ ...draftRef.current, ...patch });
        setSettingsError(null);
        void enqueueSave((saved) => buildDiscreteSaveInput(saved, patch), {
          successToast: "\u5DF2\u81EA\u52A8\u4FDD\u5B58",
          pendingKeys: keys,
          changedFields: keys,
          onFailure: (message) => {
            if (activeIdRef.current === profileId) {
              const target = saveTargetProfile(configRef.current, profileId);
              if (target) {
                commitDraft(rollbackDiscreteDraft(draftRef.current, patch, target, keys));
              }
            }
            setSettingsError(message);
            showToast(message, "danger");
          }
        });
      },
      [commitDraft, enqueueSave, showToast]
    );
    const saveText = q2(() => {
      if (savingTextRef.current) return Promise.resolve(false);
      savingTextRef.current = true;
      setSavingText(true);
      setSettingsError(null);
      const text = {
        dmAllowlist: draftRef.current.dmAllowlist,
        groupAllowlist: draftRef.current.groupAllowlist,
        groupSenderAllowlist: draftRef.current.groupSenderAllowlist,
        groupRecentContextOverrides: draftRef.current.groupRecentContextOverrides
      };
      return enqueueSave(
        (saved) => buildTextSaveInput(saved, { ...draftFromConfig(saved), ...text }),
        {
          successToast: "\u5DF2\u4FDD\u5B58",
          changedFields: [
            "dmAllowlist",
            "groupAllowlist",
            "groupSenderAllowlist",
            "groupRecentContextOverrides"
          ],
          onFailure: (message) => setSettingsError(message)
        }
      ).finally(() => {
        savingTextRef.current = false;
        setSavingText(false);
      });
    }, [enqueueSave]);
    const revertText = q2(() => {
      commitDraft(revertTextDraft(draftRef.current, profileRef.current));
    }, [commitDraft]);
    const allowRefused = q2(
      (refused) => {
        const profileId = activeIdRef.current;
        const field = textKeyForRefused(refused.kind);
        const before = draftRef.current[field];
        const nextDraft = appendRefusedToDraft(draftRef.current, refused.kind, refused.id);
        const appended = nextDraft[field];
        commitDraft(nextDraft);
        setSettingsError(null);
        return enqueueSave((saved) => buildRefusedSaveInput(saved, refused.kind, refused.id), {
          successToast: "\u5DF2\u52A0\u5165\u767D\u540D\u5355\u5E76\u7ACB\u5373\u751F\u6548",
          changedFields: [field],
          onFailure: (message) => {
            if (activeIdRef.current === profileId && draftRef.current[field] === appended) {
              commitDraft(withTextDraft(draftRef.current, field, before));
            }
            setSettingsError(message);
            showToast(message, "danger");
          }
        });
      },
      [commitDraft, enqueueSave, showToast]
    );
    const dismissRefused = q2(
      async (entry) => {
        try {
          const result = await request("refused.dismiss", {
            ...activeIdRef.current ? { profileId: activeIdRef.current } : {},
            kind: entry.kind,
            id: entry.id
          });
          if (!result.ok) {
            showToast(result.error ?? "\u5FFD\u7565\u5931\u8D25\u3002", "danger");
            return;
          }
          await refreshStatus();
          showToast("\u5DF2\u5FFD\u7565\u8BE5\u6765\u6E90\u3002", "success");
        } catch (error) {
          showToast(describeError(error), "danger");
        }
      },
      [refreshStatus, showToast]
    );
    const clearRefused = q2(async () => {
      try {
        const result = await request(
          "refused.clear",
          activeIdRef.current ? { profileId: activeIdRef.current } : {}
        );
        if (!result.ok) {
          showToast(result.error ?? "\u6E05\u7A7A\u5931\u8D25\u3002", "danger");
          return;
        }
        await refreshStatus();
        showToast("\u5DF2\u6E05\u7A7A\u62D2\u7EDD\u8BB0\u5F55\u3002", "success");
      } catch (error) {
        showToast(describeError(error), "danger");
      }
    }, [refreshStatus, showToast]);
    const startQr = q2(async () => {
      dispatchQr({ type: "start" });
      setSetupError(null);
      const target = activeIdRef.current;
      try {
        const result = await request("qr.start", {
          domain: qrDomain,
          ...target ? { profileId: target } : {}
        });
        if (result.ok && result.sessionId && result.authUrl) {
          dispatchQr({
            type: "ready",
            session: {
              sessionId: result.sessionId,
              authUrl: result.authUrl,
              ...result.qrDataUri ? { qrDataUri: result.qrDataUri } : {},
              ...result.expireIn !== void 0 ? { expireIn: result.expireIn } : {}
            }
          });
        } else {
          dispatchQr({ type: "failed", error: result.error ?? "\u751F\u6210\u6388\u6743\u94FE\u63A5\u5931\u8D25\u3002" });
        }
      } catch (error) {
        dispatchQr({ type: "failed", error: describeError(error) });
      }
    }, [qrDomain]);
    const cancelQr = q2(async () => {
      const session = qrRef.current.session;
      if (!session) return;
      dispatchQr({ type: "cancel-requested" });
      try {
        await request("qr.cancel", { sessionId: session.sessionId });
      } catch (error) {
        dispatchQr({ type: "failed", error: describeError(error) });
      }
    }, []);
    const openAuthUrl = q2(
      (url) => {
        if (!isSafeExternalUrl(url)) {
          showToast("\u6388\u6743\u94FE\u63A5\u4E0D\u662F HTTPS\uFF0C\u5DF2\u62D2\u7EDD\u6253\u5F00\u3002", "danger");
          return;
        }
        void (async () => {
          try {
            const opened = await openExternal(url);
            if (!opened) showToast("\u672A\u6253\u5F00\u6D4F\u89C8\u5668\uFF08\u53EF\u80FD\u5DF2\u53D6\u6D88\uFF09\u3002", "info");
          } catch (error) {
            showToast(describeError(error), "danger");
          }
        })();
      },
      [showToast]
    );
    const saveSecret = q2(async () => {
      const value = secretInput.trim();
      if (!value) {
        setSetupError("\u8BF7\u5148\u8F93\u5165 App Secret\u3002");
        return;
      }
      setSecretBusy(true);
      setSetupError(null);
      try {
        const result = await request("secret.set", {
          value,
          ...activeIdRef.current ? { profileId: activeIdRef.current } : {}
        });
        if (!result.ok) {
          setSetupError(result.error ?? "\u4FDD\u5B58\u5BC6\u94A5\u5931\u8D25\u3002");
          return;
        }
        profileRef.current = { ...profileRef.current, hasSecret: true };
        await refreshConfig();
        setSecretInput("");
        showToast("App Secret \u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u3002", "success");
        await refreshStatus();
      } catch (error) {
        setSetupError(describeError(error));
      } finally {
        setSecretBusy(false);
      }
    }, [refreshConfig, refreshStatus, secretInput, showToast]);
    const clearSecret = q2(async () => {
      setBusy(true);
      setSetupError(null);
      setSettingsError(null);
      try {
        const result = await request(
          "secret.clear",
          activeIdRef.current ? { profileId: activeIdRef.current } : {}
        );
        if (!result.ok) {
          const message = result.error ?? "\u6E05\u9664\u5BC6\u94A5\u5931\u8D25\u3002";
          if (view === "setup") setSetupError(message);
          else setSettingsError(message);
          return;
        }
        profileRef.current = { ...profileRef.current, hasSecret: false };
        await refreshConfig();
        setConfirmClear(false);
        showToast("App Secret \u5DF2\u6E05\u9664\u3002", "success");
        await refreshStatus();
      } catch (error) {
        const message = describeError(error);
        if (view === "setup") setSetupError(message);
        else setSettingsError(message);
      } finally {
        setBusy(false);
      }
    }, [refreshConfig, refreshStatus, showToast, view]);
    const saveAndEnter = q2(async () => {
      if (!draftRef.current.appId.trim()) return;
      setBusy(true);
      setSetupError(null);
      try {
        const saved = await request("config.save", {
          ...draftToInput(draftRef.current),
          ...activeIdRef.current ? { profileId: activeIdRef.current } : {},
          skipReconnect: true
        });
        if (!saved.ok) {
          setSetupError(saved.error ?? "\u4FDD\u5B58\u914D\u7F6E\u5931\u8D25\u3002");
          return;
        }
        await refreshConfig();
        setAddingApp(false);
        setAuthMethod("\u624B\u52A8\u586B\u5199");
        setView("settings");
        setSettingsTab("connect");
        showToast("\u914D\u7F6E\u5DF2\u4FDD\u5B58\u3002", "success");
      } catch (error) {
        setSetupError(describeError(error));
      } finally {
        setBusy(false);
      }
    }, [refreshConfig, showToast]);
    const connect = q2(async () => {
      if (connectBusyRef.current) return false;
      connectBusyRef.current = true;
      setBusy(true);
      setSettingsError(null);
      const profileId = activeIdRef.current;
      const input = draftToInput(draftRef.current);
      try {
        return await runExclusive(async () => {
          const saved = await request("config.save", {
            ...input,
            ...profileId ? { profileId } : {},
            skipReconnect: true
          });
          if (!saved.ok) {
            setSettingsError(saved.error ?? "\u4FDD\u5B58\u914D\u7F6E\u5931\u8D25\u3002");
            return false;
          }
          await refreshConfig();
          const result = await request("bridge.connect", profileId ? { profileId } : void 0);
          if (!result.ok) {
            setSettingsError(result.error ?? "\u8FDE\u63A5\u5931\u8D25\u3002");
            showToast(result.error ?? "\u8FDE\u63A5\u5931\u8D25\u3002", "danger");
            return false;
          }
          showToast("\u5DF2\u53D1\u8D77\u8FDE\u63A5\u3002", "success");
          await refreshStatus();
          return true;
        });
      } catch (error) {
        const message = describeError(error);
        setSettingsError(message);
        showToast(message, "danger");
        return false;
      } finally {
        connectBusyRef.current = false;
        setBusy(false);
      }
    }, [refreshConfig, refreshStatus, runExclusive, showToast]);
    const disconnect = q2(async () => {
      setBusy(true);
      setSettingsError(null);
      const profileId = activeIdRef.current;
      try {
        const result = await request(
          "bridge.disconnect",
          profileId ? { profileId } : void 0
        );
        if (!result.ok) {
          setSettingsError(result.error ?? "\u65AD\u5F00\u5931\u8D25\u3002");
          showToast(result.error ?? "\u65AD\u5F00\u5931\u8D25\u3002", "danger");
        } else {
          showToast("\u5DF2\u65AD\u5F00\u8FDE\u63A5\u3002", "success");
        }
        await refreshStatus();
      } catch (error) {
        const message = describeError(error);
        setSettingsError(message);
        showToast(message, "danger");
      } finally {
        setBusy(false);
      }
    }, [refreshStatus, showToast]);
    const doSwitch = q2(
      (profileId) => {
        const chosen = configRef.current.apps.find((app) => app.id === profileId);
        if (!chosen) return;
        const session = qrRef.current.session;
        if (session) void request("qr.cancel", { sessionId: session.sessionId }).catch(() => void 0);
        dispatchQr({ type: "reset" });
        setAddingApp(false);
        setSecretInput("");
        selectProfile(chosen);
        setSettingsError(null);
        setSetupError(null);
        setView(decideView(chosen));
      },
      [selectProfile]
    );
    const performLeave = q2(
      (intent) => {
        if (intent === "connect") {
          void connect();
        } else if (intent === "disconnect") {
          void disconnect();
        } else if (intent === "reauthorize") {
          setAddingApp(false);
          setSetupTab("qr");
          setSetupError(null);
          setView("setup");
        } else {
          setAddingApp(false);
          setSetupTab("manual");
          setSetupError(null);
          setView("setup");
        }
      },
      [connect, disconnect]
    );
    const requestSwitch = q2(
      (profileId) => {
        if (profileId === activeIdRef.current) return;
        if (textDirty) setPendingLeave({ kind: "switch", profileId });
        else doSwitch(profileId);
      },
      [doSwitch, textDirty]
    );
    const requestRemove = q2(
      (target) => {
        if (target.id === activeIdRef.current && textDirty) {
          setPendingLeave({ kind: "remove", profileId: target.id });
        } else {
          setPendingDelete(target);
        }
      },
      [textDirty]
    );
    const addApp = q2(async () => {
      setBusy(true);
      setSettingsError(null);
      try {
        await runExclusive(async () => {
          const existing = configRef.current.apps.find((app) => isBlankProfile(app));
          const result = existing ? { ok: true, profile: existing, config: configRef.current } : await request("profile.create", { domain: "feishu" });
          if (!result.ok || !result.profile) {
            showToast(result.error ?? "\u6DFB\u52A0\u5E94\u7528\u5931\u8D25\u3002", "danger");
            return;
          }
          const next = result.config ?? await request("config.get");
          resetFromServer(next, result.profile.id);
          const session = qrRef.current.session;
          if (session) void request("qr.cancel", { sessionId: session.sessionId }).catch(() => void 0);
          dispatchQr({ type: "reset" });
          setSecretInput("");
          setAddingApp(true);
          setSetupTab("qr");
          setSetupError(null);
          setView("setup");
        });
      } catch (error) {
        showToast(describeError(error), "danger");
      } finally {
        setBusy(false);
      }
    }, [resetFromServer, runExclusive, showToast]);
    const cancelAddApp = q2(async () => {
      const addedId = activeIdRef.current;
      const current = configRef.current.apps.find((app) => app.id === addedId);
      if (!current) {
        setAddingApp(false);
        return;
      }
      const session = qrRef.current.session;
      if (session) void request("qr.cancel", { sessionId: session.sessionId }).catch(() => void 0);
      dispatchQr({ type: "reset" });
      setSecretInput("");
      setAddingApp(false);
      setSetupError(null);
      setBusy(true);
      try {
        await runExclusive(async () => {
          const latest = configRef.current.apps.find((app) => app.id === addedId);
          if (isUnconfiguredProfile(latest) && configRef.current.apps.length >= 2) {
            try {
              const result = await request("profile.delete", {
                profileId: addedId,
                onlyIfBlank: true
              });
              if (result.ok) {
                const next = result.config ?? await request("config.get");
                const chosen = resetFromServer(next, null);
                setView(chosen ? decideView(chosen) : "setup");
                await refreshStatus();
                return;
              }
            } catch {
            }
          }
          const fallback = configRef.current.apps.find((app) => app.id !== addedId) ?? null;
          if (fallback) {
            selectProfile(fallback);
            setView(decideView(fallback));
          } else {
            setView("setup");
          }
          await refreshStatus().catch(() => void 0);
        });
      } finally {
        setBusy(false);
      }
    }, [refreshStatus, resetFromServer, runExclusive, selectProfile]);
    const requestAdd = q2(() => {
      if (textDirty) setPendingLeave({ kind: "add" });
      else void addApp();
    }, [addApp, textDirty]);
    const guardLeave = q2(
      (intent) => {
        if (textDirty) setPendingLeave({ kind: "action", intent });
        else performLeave(intent);
      },
      [performLeave, textDirty]
    );
    const confirmLeaveSaving = q2(async () => {
      const pending = pendingLeave;
      if (!pending) return;
      if (pending.kind === "action") {
        const saved2 = pending.intent === "connect" ? await connect() : await saveText();
        setPendingLeave(null);
        if (saved2 && pending.intent !== "connect") performLeave(pending.intent);
        return;
      }
      const saved = await saveText();
      setPendingLeave(null);
      if (!saved) return;
      if (pending.kind === "switch") {
        doSwitch(pending.profileId);
      } else if (pending.kind === "add") {
        void addApp();
      } else {
        const target = configRef.current.apps.find((app) => app.id === pending.profileId);
        if (target) setPendingDelete(target);
      }
    }, [addApp, connect, doSwitch, pendingLeave, performLeave, saveText]);
    const confirmLeaveDiscarding = q2(() => {
      const pending = pendingLeave;
      if (!pending) return;
      setPendingLeave(null);
      commitDraft(revertTextDraft(draftRef.current, profileRef.current));
      if (pending.kind === "action") {
        performLeave(pending.intent);
      } else if (pending.kind === "switch") {
        doSwitch(pending.profileId);
      } else if (pending.kind === "add") {
        void addApp();
      } else {
        const target = configRef.current.apps.find((app) => app.id === pending.profileId);
        if (target) setPendingDelete(target);
      }
    }, [addApp, commitDraft, doSwitch, pendingLeave, performLeave]);
    const confirmDelete = q2(async () => {
      const target = pendingDelete;
      if (!target) return;
      setBusy(true);
      try {
        await runExclusive(async () => {
          const result = view === "setup" ? await request("profile.delete", { profileId: target.id, onlyIfBlank: true }) : await request("profile.delete", { profileId: target.id });
          if (!result.ok) {
            if (setupDeleteNeedsOwnerConfirm(view, result.error)) {
              setPendingDelete(null);
              setPendingForceDelete(target);
              return;
            }
            showToast(result.error ?? "\u5220\u9664\u5E94\u7528\u5931\u8D25\u3002", "danger");
            return;
          }
          setPendingDelete(null);
          const next = result.config ?? await request("config.get");
          const chosen = resetFromServer(next, null);
          if (chosen) setView(decideView(chosen));
          await refreshStatus();
          if (result.warning) showToast(result.warning, "danger");
          else showToast("\u5E94\u7528\u5DF2\u5220\u9664\uFF0C\u76F8\u5173\u5BC6\u94A5\u3001\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\u5DF2\u6E05\u7406\u3002", "success");
        });
      } catch (error) {
        showToast(describeError(error), "danger");
      } finally {
        setBusy(false);
      }
    }, [pendingDelete, refreshStatus, resetFromServer, runExclusive, showToast, view]);
    const confirmForceDelete = q2(async () => {
      const target = pendingForceDelete;
      if (!target) return;
      setBusy(true);
      try {
        await runExclusive(async () => {
          const result = await request("profile.delete", { profileId: target.id });
          if (!result.ok) {
            showToast(result.error ?? "\u5220\u9664\u5E94\u7528\u5931\u8D25\u3002", "danger");
            return;
          }
          setPendingForceDelete(null);
          const next = result.config ?? await request("config.get");
          const chosen = resetFromServer(next, null);
          if (chosen) setView(decideView(chosen));
          await refreshStatus();
          if (result.warning) showToast(result.warning, "danger");
          else showToast("\u5E94\u7528\u5DF2\u5220\u9664\uFF0C\u76F8\u5173\u5BC6\u94A5\u3001\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\u5DF2\u6E05\u7406\u3002", "success");
        });
      } catch (error) {
        showToast(describeError(error), "danger");
      } finally {
        setBusy(false);
      }
    }, [pendingForceDelete, refreshStatus, resetFromServer, runExclusive, showToast]);
    const cleanupBlankProfiles = q2(async () => {
      setConfirmCleanup(false);
      setBusy(true);
      try {
        let removed = 0;
        let skippedConfigured = 0;
        let failed = 0;
        let warned = 0;
        await runExclusive(async () => {
          for (const id of blankProfileIds(configRef.current.apps)) {
            if (id === activeIdRef.current) continue;
            if (configRef.current.apps.length <= 1) break;
            const app = configRef.current.apps.find((candidate) => candidate.id === id);
            if (!app || !isBlankProfile(app)) continue;
            const result = await request("profile.delete", { profileId: id, onlyIfBlank: true });
            if (!result.ok) {
              if (result.error === "\u8BE5\u5E94\u7528\u5DF2\u914D\u7F6E\uFF0C\u672A\u5220\u9664\u3002") skippedConfigured += 1;
              else failed += 1;
              continue;
            }
            removed += 1;
            if (result.warning) warned += 1;
            const next2 = result.config ?? await request("config.get");
            resetFromServer(next2, activeIdRef.current);
          }
          const next = await request("config.get");
          const chosen = resetFromServer(next, activeIdRef.current);
          if (chosen) setView(decideView(chosen));
          await refreshStatus();
        });
        const notice = blankCleanupNotice({
          removed,
          skipped: skippedConfigured,
          failed,
          warned
        });
        showToast(notice.text, notice.tone);
      } catch (error) {
        showToast(describeError(error), "danger");
      } finally {
        setBusy(false);
      }
    }, [refreshStatus, resetFromServer, runExclusive, showToast]);
    const exportBackup = q2(async () => {
      try {
        const result = await request("backup.export");
        if (!result.ok || !result.json) {
          showToast(result.error ?? "\u5BFC\u51FA\u914D\u7F6E\u5931\u8D25\u3002", "danger");
          return;
        }
        const filename = result.filename ?? "feishu-bridge-backup.json";
        if (downloadText(result.json, filename)) {
          showToast("\u5DF2\u5BFC\u51FA\u914D\u7F6E\uFF08\u4E0D\u542B\u5BC6\u94A5\uFF09\u3002", "success");
          return;
        }
        if (await copyText(result.json)) {
          showToast("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u4E0B\u8F7D\uFF0C\u5DF2\u590D\u5236 JSON \u5230\u526A\u8D34\u677F\u3002", "success");
          return;
        }
        setBackupText(result.json);
        showToast("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u4E0B\u8F7D\u6216\u526A\u8D34\u677F\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002", "info");
      } catch (error) {
        showToast(describeError(error), "danger");
      }
    }, [showToast]);
    const previewImport = q2(
      async (json) => {
        try {
          const result = await request("backup.import", { json, dryRun: true });
          if (!result.ok || !result.preview) {
            showToast(result.error ?? "\u5BFC\u5165\u9884\u89C8\u5931\u8D25\u3002", "danger");
            return;
          }
          setPendingImport({ json, preview: result.preview });
        } catch (error) {
          showToast(describeError(error), "danger");
        }
      },
      [showToast]
    );
    const confirmImport = q2(async () => {
      const pending = pendingImport;
      if (!pending) return;
      setBusy(true);
      try {
        await runExclusive(async () => {
          const result = await request("backup.import", { json: pending.json });
          if (!result.ok) {
            showToast(result.error ?? "\u5BFC\u5165\u914D\u7F6E\u5931\u8D25\u3002", "danger");
            return;
          }
          setPendingImport(null);
          const next = result.config ?? await request("config.get");
          resetFromServer(next, activeIdRef.current);
          await refreshStatus();
          showToast(
            `\u5BFC\u5165\u5B8C\u6210\uFF1A\u66F4\u65B0 ${result.preview?.updated ?? 0} \u4E2A\uFF0C\u65B0\u589E ${result.preview?.added ?? 0} \u4E2A\u3002\u65B0\u5E94\u7528\u9700\u8981\u586B\u5199\u5BC6\u94A5\u6216\u626B\u7801\u540E\u624D\u80FD\u8FDE\u63A5\u3002`,
            "success"
          );
        });
      } catch (error) {
        showToast(describeError(error), "danger");
      } finally {
        setBusy(false);
      }
    }, [pendingImport, refreshStatus, resetFromServer, runExclusive, showToast]);
    hotkeyState.current = { textDirty, busy: busyAny, saveText };
    h2(() => {
      if (view !== "settings") return;
      const onKeyDown = (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        if (event.key.toLowerCase() !== "s") return;
        event.preventDefault();
        const latest = hotkeyState.current;
        if (latest.textDirty && !latest.busy) void latest.saveText();
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    }, [view]);
    const state = profileStatus?.state ?? "disconnected";
    const connected = state === "connected" || state === "connecting";
    const topbarState = /* @__PURE__ */ u3(StatusPill, { tone: CONNECTION_TONE[state], dot: true, children: CONNECTION_LABEL[state] });
    const leaveLabels = leaveModalLabels(pendingLeave, connected, textDirtyGroups);
    return /* @__PURE__ */ u3("div", { class: "app", children: [
      /* @__PURE__ */ u3("header", { class: "topbar", children: [
        /* @__PURE__ */ u3("div", { class: "brand", children: [
          /* @__PURE__ */ u3("span", { class: "brand-icon", children: /* @__PURE__ */ u3(BrandMark, {}) }),
          /* @__PURE__ */ u3("span", { class: "brand-name", children: "Feishu Bridge" })
        ] }),
        /* @__PURE__ */ u3("div", { class: "topbar-actions", children: [
          view !== "settings" && configured ? /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: busyAny,
              onClick: () => {
                setAddingApp(false);
                setView("settings");
              },
              children: "\u8FD4\u56DE\u8BBE\u7F6E"
            }
          ) : null,
          addingApp ? /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: busyAny,
              onClick: () => void cancelAddApp(),
              children: "\u53D6\u6D88\u6DFB\u52A0"
            }
          ) : /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-sm", disabled: busyAny, onClick: requestAdd, children: "+ \u6DFB\u52A0\u673A\u5668\u4EBA" }),
          topbarState
        ] })
      ] }),
      profiles.length >= 2 && !loading && !loadError ? /* @__PURE__ */ u3("nav", { class: "app-switcher", "aria-label": "\u98DE\u4E66\u5E94\u7528", children: [
        /* @__PURE__ */ u3("div", { class: "app-switcher-list", children: profiles.map((app) => {
          const appStatus = statusForProfile(status, app.id);
          const appState = appStatus?.state ?? "disconnected";
          const blank = isBlankProfile(app);
          return /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: `app-chip ${app.id === activeProfileId ? "is-active" : ""} ${blank ? "is-blank" : ""}`,
              disabled: busyAny,
              onClick: () => requestSwitch(app.id),
              children: [
                /* @__PURE__ */ u3("span", { class: `app-dot app-dot-${appState}` }),
                /* @__PURE__ */ u3("span", { class: "app-chip-name", children: profileLabel(app) }),
                /* @__PURE__ */ u3("span", { class: "app-chip-state", children: blank ? "\u672A\u914D\u7F6E" : CONNECTION_LABEL[appState] })
              ]
            },
            app.id
          );
        }) }),
        removableBlankCount > 0 ? /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-sm app-cleanup",
            disabled: busyAny,
            onClick: () => setConfirmCleanup(true),
            children: [
              "\u6E05\u7406\u672A\u914D\u7F6E\u5E94\u7528 (",
              removableBlankCount,
              ")"
            ]
          }
        ) : null
      ] }) : null,
      /* @__PURE__ */ u3("main", { class: `content ${view === "settings" && textDirty ? "has-save-bar" : ""}`, children: loading ? /* @__PURE__ */ u3("div", { class: "stack", children: [
        /* @__PURE__ */ u3(Skeleton, { width: "46%", height: "26px" }),
        /* @__PURE__ */ u3(Skeleton, { width: "100%", height: "92px" }),
        /* @__PURE__ */ u3(Skeleton, { width: "100%", height: "180px" }),
        /* @__PURE__ */ u3(Skeleton, { width: "82%", height: "120px" })
      ] }) : loadError ? /* @__PURE__ */ u3(Alert, { children: loadError }) : view === "setup" ? /* @__PURE__ */ u3(
        Setup,
        {
          config: profile ?? EMPTY_PROFILE,
          profiles,
          profileStatus,
          draft,
          onDraftChange: patchDraft,
          adding: addingApp,
          tab: setupTab,
          onTab: (tab) => {
            setSetupTab(tab);
            setSetupError(null);
          },
          qrDomain,
          onQrDomain: setQrDomain,
          qr,
          busy: busy || secretBusy,
          secretBusy,
          secretInput,
          onSecretInput: setSecretInput,
          error: setupError,
          canOpenExternal,
          onStartQr: () => void startQr(),
          onCancelQr: () => void cancelQr(),
          onOpenAuthUrl: openAuthUrl,
          onSaveSecret: () => void saveSecret(),
          onClearSecret: () => setConfirmClear(true),
          onSaveAndEnter: () => void saveAndEnter(),
          onDeleteProfile: requestRemove
        }
      ) : /* @__PURE__ */ u3(
        Settings,
        {
          config: profile ?? EMPTY_PROFILE,
          profileStatus,
          profiles,
          draft,
          onDraftChange: patchDraft,
          onAutoSave: autoSave,
          textDirty,
          bots,
          botsError,
          botsLoading,
          tab: settingsTab,
          onTab: setSettingsTab,
          busy,
          busyAny,
          authMethod,
          error: settingsError,
          onConnect: () => guardLeave("connect"),
          onDisconnect: () => guardLeave("disconnect"),
          onRefreshBots: () => void refreshBots(true),
          onReauthorize: () => guardLeave("reauthorize"),
          onManualSetup: () => guardLeave("manual"),
          onClearSecret: () => setConfirmClear(true),
          onAllowRefused: allowRefused,
          onDismissRefused: (entry) => void dismissRefused(entry),
          onClearRefused: () => void clearRefused(),
          onDeleteProfile: requestRemove,
          onExportBackup: () => void exportBackup(),
          onPreviewImport: (json) => void previewImport(json)
        }
      ) }),
      view === "settings" && textDirty ? /* @__PURE__ */ u3("div", { class: "save-bar", role: "region", "aria-label": "\u672A\u4FDD\u5B58\u7684\u767D\u540D\u5355\u66F4\u6539", children: /* @__PURE__ */ u3("div", { class: "save-bar-inner", children: [
        /* @__PURE__ */ u3("span", { class: "save-bar-text", children: [
          "\u767D\u540D\u5355\u6709 ",
          textDirtyGroups,
          " \u9879\u672A\u4FDD\u5B58\u66F4\u6539"
        ] }),
        /* @__PURE__ */ u3("div", { class: "save-bar-actions", children: [
          /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-sm", disabled: busyAny, onClick: revertText, children: "\u64A4\u9500" }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-primary btn-sm",
              disabled: busyAny,
              onClick: () => void saveText(),
              children: "\u4FDD\u5B58\u66F4\u6539"
            }
          )
        ] })
      ] }) }) : null,
      pendingLeave ? /* @__PURE__ */ u3(
        Modal,
        {
          title: leaveLabels.title,
          confirmLabel: leaveLabels.confirm,
          secondaryLabel: leaveLabels.secondary,
          busy: busyAny,
          onCancel: () => setPendingLeave(null),
          onSecondary: confirmLeaveDiscarding,
          onConfirm: () => void confirmLeaveSaving(),
          children: leaveLabels.body
        }
      ) : null,
      pendingDelete ? /* @__PURE__ */ u3(
        Modal,
        {
          title: `\u5220\u9664\u5E94\u7528\u300C${profileLabel(pendingDelete)}\u300D\uFF1F`,
          confirmLabel: busy ? "\u6B63\u5728\u5220\u9664\u2026" : "\u5220\u9664",
          danger: true,
          busy,
          onCancel: () => setPendingDelete(null),
          onConfirm: () => void confirmDelete(),
          children: view === "setup" ? "\u8BE5\u5E94\u7528\u5C1A\u672A\u5B8C\u6210\u914D\u7F6E\u3002\u5220\u9664\u524D\u670D\u52A1\u7AEF\u4F1A\u518D\u6B21\u786E\u8BA4\uFF1B\u5982\u679C\u5B83\u5728\u6B64\u671F\u95F4\u5DF2\u88AB\u90E8\u5206\u914D\u7F6E\uFF0C\u4F1A\u518D\u51FA\u73B0\u4E00\u6B21\u660E\u786E\u786E\u8BA4\uFF0C\u786E\u8BA4\u540E\u624D\u5220\u9664\u8BE5\u5E94\u7528\u53CA\u5176\u5BC6\u94A5\u4E0E\u6620\u5C04\u3002\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002" : "\u4F1A\u65AD\u5F00\u8BE5\u5E94\u7528\u7684\u957F\u8FDE\u63A5\uFF0C\u5E76\u4ECE\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u5220\u9664\u5B83\u7684 App Secret\uFF0C\u540C\u65F6\u6E05\u7406\u5B83\u7684\u4F1A\u8BDD\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\u3002\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002"
        }
      ) : null,
      pendingForceDelete ? /* @__PURE__ */ u3(
        Modal,
        {
          title: `\u8BE5\u5E94\u7528\u5DF2\u90E8\u5206\u914D\u7F6E\uFF0C\u4ECD\u8981\u5220\u9664\u300C${profileLabel(pendingForceDelete)}\u300D\uFF1F`,
          confirmLabel: busy ? "\u6B63\u5728\u5220\u9664\u2026" : "\u786E\u8BA4\u5220\u9664",
          danger: true,
          busy,
          onCancel: () => setPendingForceDelete(null),
          onConfirm: () => void confirmForceDelete(),
          children: "\u8BE5\u5E94\u7528\u5DF2\u6709 App ID \u6216\u5BC6\u94A5\uFF0C\u4E0D\u518D\u5C5E\u4E8E\u7A7A\u767D\u5E94\u7528\u3002\u7EE7\u7EED\u4F1A\u5220\u9664\u5B83\u3001\u65AD\u5F00\u53EF\u80FD\u5B58\u5728\u7684\u8FDE\u63A5\uFF0C\u5E76\u6E05\u7406\u5176 App Secret\u3001\u4F1A\u8BDD\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\uFF1B\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002"
        }
      ) : null,
      pendingImport ? /* @__PURE__ */ u3(
        Modal,
        {
          title: "\u786E\u8BA4\u5BFC\u5165\u914D\u7F6E\uFF1F",
          confirmLabel: busy ? "\u6B63\u5728\u5BFC\u5165\u2026" : "\u5BFC\u5165",
          busy,
          onCancel: () => setPendingImport(null),
          onConfirm: () => void confirmImport(),
          children: [
            /* @__PURE__ */ u3("p", { class: "body-text", children: [
              "\u5C06\u66F4\u65B0 ",
              pendingImport.preview.updated,
              " \u4E2A\u3001\u65B0\u589E ",
              pendingImport.preview.added,
              " ",
              "\u4E2A\u5E94\u7528\u3002\u5DF2\u6709\u5E94\u7528\u7684 App Secret \u4F1A\u4FDD\u7559\uFF1B\u65B0\u589E\u5E94\u7528\u9700\u8981\u586B\u5199\u5BC6\u94A5\u6216\u626B\u7801\u540E\u624D\u80FD\u8FDE\u63A5\u3002"
            ] }),
            pendingImport.preview.updatedNames.length > 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: [
              "\u66F4\u65B0\uFF1A",
              pendingImport.preview.updatedNames.join("\u3001")
            ] }) : null,
            pendingImport.preview.addedNames.length > 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: [
              "\u65B0\u589E\uFF1A",
              pendingImport.preview.addedNames.join("\u3001")
            ] }) : null
          ]
        }
      ) : null,
      confirmCleanup ? /* @__PURE__ */ u3(
        Modal,
        {
          title: `\u6E05\u7406 ${removableBlankCount} \u4E2A\u672A\u914D\u7F6E\u5E94\u7528\uFF1F`,
          confirmLabel: busy ? "\u6B63\u5728\u6E05\u7406\u2026" : "\u6E05\u7406",
          danger: true,
          busy,
          onCancel: () => setConfirmCleanup(false),
          onConfirm: () => void cleanupBlankProfiles(),
          children: "\u53EA\u5220\u9664\u300C\u672A\u586B\u5199 App ID\u3001\u672A\u4FDD\u5B58\u5BC6\u94A5\u3001\u4E14\u6CA1\u6709\u4EFB\u4F55\u767D\u540D\u5355 / \u7FA4\u804A / \u8DEF\u7531 Bot \u914D\u7F6E\u300D\u7684\u7A7A\u767D\u5E94\u7528\u3002\u5F53\u524D\u9009\u4E2D\u7684\u5E94\u7528\u4E0E\u6240\u6709\u5DF2\u914D\u7F6E\u5E94\u7528\u90FD\u4F1A\u4FDD\u7559\u3002"
        }
      ) : null,
      confirmClear ? /* @__PURE__ */ u3(
        Modal,
        {
          title: "\u6E05\u9664 App Secret\uFF1F",
          confirmLabel: busy ? "\u6B63\u5728\u6E05\u9664\u2026" : "\u6E05\u9664",
          danger: true,
          busy,
          onCancel: () => setConfirmClear(false),
          onConfirm: () => void clearSecret(),
          children: "\u5BC6\u94A5\u4F1A\u4ECE\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u5220\u9664\uFF0C\u8FD9\u4E2A Feishu \u5E94\u7528\u5C06\u65E0\u6CD5\u7EE7\u7EED\u8FDE\u63A5\u3002\u767D\u540D\u5355\u3001Bot \u9009\u62E9\u7B49\u5176\u4ED6\u914D\u7F6E\u4F1A\u4FDD\u7559\u3002"
        }
      ) : null,
      backupText ? /* @__PURE__ */ u3(
        Modal,
        {
          title: "\u590D\u5236\u914D\u7F6E JSON",
          confirmLabel: "\u5173\u95ED",
          busy: false,
          onCancel: () => setBackupText(null),
          onConfirm: () => setBackupText(null),
          children: /* @__PURE__ */ u3("textarea", { class: "textarea url-box", readOnly: true, rows: 8, value: backupText })
        }
      ) : null,
      toast ? /* @__PURE__ */ u3(Toast, { text: toast.text, tone: toast.tone, lifted: view === "settings" && textDirty }) : null
    ] });
  }
  function nextProfile(config, id) {
    return config.apps.find((app) => app.id === id) ?? config.apps[0] ?? EMPTY_PROFILE;
  }
  function leaveModalLabels(pending, connected, dirtyCount) {
    const body = `\u6709 ${dirtyCount} \u9879\u767D\u540D\u5355\u4FEE\u6539\u5C1A\u672A\u4FDD\u5B58\u3002\u5148\u4FDD\u5B58\u8FD9\u4E9B\u66F4\u6539\uFF0C\u8FD8\u662F\u653E\u5F03\u5B83\u4EEC\u7EE7\u7EED\uFF1F`;
    if (pending?.kind === "switch") {
      return { title: "\u767D\u540D\u5355\u6709\u672A\u4FDD\u5B58\u7684\u66F4\u6539", confirm: "\u4FDD\u5B58\u5E76\u5207\u6362", secondary: "\u653E\u5F03\u66F4\u6539\u5E76\u5207\u6362", body };
    }
    if (pending?.kind === "remove") {
      return { title: "\u767D\u540D\u5355\u6709\u672A\u4FDD\u5B58\u7684\u66F4\u6539", confirm: "\u4FDD\u5B58\u5E76\u79FB\u9664", secondary: "\u653E\u5F03\u66F4\u6539\u5E76\u79FB\u9664", body };
    }
    if (pending?.kind === "add") {
      return {
        title: "\u767D\u540D\u5355\u6709\u672A\u4FDD\u5B58\u7684\u66F4\u6539",
        confirm: "\u4FDD\u5B58\u5E76\u65B0\u5EFA",
        secondary: "\u653E\u5F03\u66F4\u6539\u5E76\u65B0\u5EFA",
        body
      };
    }
    return {
      title: "\u767D\u540D\u5355\u6709\u672A\u4FDD\u5B58\u7684\u66F4\u6539",
      confirm: pending?.kind === "action" && pending.intent === "connect" && connected ? "\u4FDD\u5B58\u5E76\u91CD\u8FDE" : "\u4FDD\u5B58\u5E76\u7EE7\u7EED",
      secondary: "\u653E\u5F03\u66F4\u6539\u5E76\u7EE7\u7EED",
      body
    };
  }

  // src/panel/index.tsx
  function showFatal(message) {
    const root2 = document.getElementById("root");
    if (!root2) return;
    const box = document.createElement("div");
    box.className = "fatal";
    const title = document.createElement("strong");
    title.textContent = "Feishu Bridge \u9762\u677F\u65E0\u6CD5\u6253\u5F00";
    const detail = document.createElement("p");
    detail.textContent = message;
    box.append(title, detail);
    root2.replaceChildren(box);
  }
  function applyTheme(colorScheme) {
    const root2 = document.documentElement;
    root2.classList.toggle("dark", colorScheme === "dark");
    root2.classList.toggle("light", colorScheme !== "dark");
  }
  if (typeof window !== "undefined") {
    window.addEventListener("error", (event) => {
      if (event.target && event.target !== window) return;
      showFatal(String(event.error ?? event.message ?? "\u672A\u77E5\u9519\u8BEF"));
    });
  }
  var root = document.getElementById("root");
  var frame = frameApi();
  if (!root) {
  } else if (!frame) {
    showFatal(NO_FRAME_MESSAGE);
  } else {
    try {
      if (frame.document?.get) {
        void frame.document.get().catch(() => {
        });
      }
      frame.on("theme", ({ colorScheme }) => applyTheme(colorScheme));
      root.replaceChildren();
      R(/* @__PURE__ */ u3(App, {}), root);
    } catch (error) {
      showFatal(String(error));
    }
  }
})();
