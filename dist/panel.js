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
  function k(l3, u4, t4) {
    var i3, r3, o3, e3 = {};
    for (o3 in u4) "key" == o3 ? i3 = u4[o3] : "ref" == o3 ? r3 = u4[o3] : e3[o3] = u4[o3];
    if (arguments.length > 2 && (e3.children = arguments.length > 3 ? n.call(arguments, 2) : t4), "function" == typeof l3 && null != l3.defaultProps) for (o3 in l3.defaultProps) void 0 === e3[o3] && (e3[o3] = l3.defaultProps[o3]);
    return x(l3, e3, i3, r3, null);
  }
  function x(n2, t4, i3, r3, o3) {
    var e3 = { type: n2, props: t4, key: i3, ref: r3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: null == o3 ? ++u : o3, __i: -1, __u: 0 };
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
      var u4 = n2.__v, t4 = u4.__e, i3 = [], r3 = [], o3 = m({}, u4);
      o3.__v = u4.__v + 1, l.vnode && l.vnode(o3), q(n2.__P, o3, u4, n2.__n, n2.__P.namespaceURI, 32 & u4.__u ? [t4] : null, i3, null == t4 ? $(u4) : t4, !!(32 & u4.__u), r3), o3.__v = u4.__v, o3.__.__k[o3.__i] = o3, D(i3, o3, r3), u4.__e = u4.__ = null, o3.__e != t4 && P(o3);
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
  function L(n2, l3, u4, t4, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, _2, g2 = t4 && t4.__k || w, m3 = l3.length;
    for (f4 = T(u4, l3, g2, f4, m3), s3 = 0; s3 < m3; s3++) null != (p3 = u4.__k[s3]) && (h3 = -1 != p3.__i && g2[p3.__i] || d, p3.__i = s3, _2 = q(n2, p3, h3, i3, r3, o3, e3, f4, c3, a3), v3 = p3.__e, p3.ref && h3.ref != p3.ref && (h3.ref && J(h3.ref, null, p3), a3.push(p3.ref, p3.__c || v3, p3)), null == y3 && null != v3 && (y3 = v3), 4 & p3.__u ? (f4 = j(p3, f4, n2), h3.__e && (h3.__e = null)) : "function" == typeof p3.type && void 0 !== _2 ? f4 = _2 : v3 && (f4 = v3.nextSibling), p3.__u &= -7);
    return u4.__e = y3, f4;
  }
  function T(n2, l3, u4, t4, i3) {
    var r3, o3, e3, f4, c3, a3 = u4.length, s3 = a3, h3 = 0;
    for (n2.__k = new Array(i3), r3 = 0; r3 < i3; r3++) null != (o3 = l3[r3]) && "boolean" != typeof o3 && "function" != typeof o3 ? ("string" == typeof o3 || "number" == typeof o3 || "bigint" == typeof o3 || o3.constructor == String ? o3 = n2.__k[r3] = x(null, o3, null, null, null) : g(o3) ? o3 = n2.__k[r3] = x(S, { children: o3 }, null, null, null) : void 0 === o3.constructor && o3.__b > 0 ? o3 = n2.__k[r3] = x(o3.type, o3.props, o3.key, o3.ref ? o3.ref : null, o3.__v) : n2.__k[r3] = o3, f4 = r3 + h3, o3.__ = n2, o3.__b = n2.__b + 1, e3 = null, -1 != (c3 = o3.__i = O(o3, u4, f4, s3)) && (s3--, (e3 = u4[c3]) && (e3.__u |= 2)), null == e3 || null == e3.__v ? (-1 == c3 && (i3 > a3 ? h3-- : i3 < a3 && h3++), "function" != typeof o3.type && (o3.__u |= 4)) : c3 != f4 && (c3 == f4 - 1 ? h3-- : c3 == f4 + 1 ? h3++ : (c3 > f4 ? h3-- : h3++, o3.__u |= 4))) : n2.__k[r3] = null;
    if (s3) for (r3 = 0; r3 < a3; r3++) null != (e3 = u4[r3]) && 0 == (2 & e3.__u) && (e3.__e == t4 && (t4 = $(e3)), K(e3, e3));
    return t4;
  }
  function j(n2, l3, u4) {
    var t4, i3;
    if ("function" == typeof n2.type) {
      for (t4 = n2.__k, i3 = 0; t4 && i3 < t4.length; i3++) t4[i3] && (t4[i3].__ = n2, l3 = j(t4[i3], l3, u4));
      return l3;
    }
    n2.__e != l3 && (l3 && n2.type && !l3.parentNode && (l3 = $(n2)), l3 = u4.insertBefore(n2.__e, l3 || null));
    do {
      l3 = l3 && l3.nextSibling;
    } while (null != l3 && 8 == l3.nodeType);
    return l3;
  }
  function O(n2, l3, u4, t4) {
    var i3, r3, o3, e3 = n2.key, f4 = n2.type, c3 = l3[u4], a3 = null != c3 && 0 == (2 & c3.__u);
    if (null === c3 && null == e3 || a3 && e3 == c3.key && f4 == c3.type) return u4;
    if (t4 > (a3 ? 1 : 0)) {
      for (i3 = u4 - 1, r3 = u4 + 1; i3 >= 0 || r3 < l3.length; ) if (null != (c3 = l3[o3 = i3 >= 0 ? i3-- : r3++]) && 0 == (2 & c3.__u) && e3 == c3.key && f4 == c3.type) return o3;
    }
    return -1;
  }
  function z(n2, l3, u4) {
    "-" == l3[0] ? n2.setProperty(l3, null == u4 ? "" : u4) : n2[l3] = null == u4 ? "" : "number" != typeof u4 || _.test(l3) ? u4 : u4 + "px";
  }
  function N(n2, l3, u4, t4, i3) {
    var r3, o3;
    n: if ("style" == l3) if ("string" == typeof u4) n2.style.cssText = u4;
    else {
      if ("string" == typeof t4 && (n2.style.cssText = t4 = ""), t4) for (l3 in t4) u4 && l3 in u4 || z(n2.style, l3, "");
      if (u4) for (l3 in u4) t4 && u4[l3] == t4[l3] || z(n2.style, l3, u4[l3]);
    }
    else if ("o" == l3[0] && "n" == l3[1]) r3 = l3 != (l3 = l3.replace(s, "$1")), o3 = l3.toLowerCase(), l3 = o3 in n2 || "onFocusOut" == l3 || "onFocusIn" == l3 ? o3.slice(2) : l3.slice(2), n2.l || (n2.l = {}), n2.l[l3 + r3] = u4, u4 ? t4 ? u4[a] = t4[a] : (u4[a] = h, n2.addEventListener(l3, r3 ? v : p, r3)) : n2.removeEventListener(l3, r3 ? v : p, r3);
    else {
      if ("http:"+"//www.w3.org/2000/svg" == i3) l3 = l3.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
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
        var t4 = this.l[u4.type + n2];
        if (null == u4[c]) u4[c] = h++;
        else if (u4[c] < t4[a]) return;
        return t4(l.event ? l.event(u4) : u4);
      }
    };
  }
  function q(n2, u4, t4, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, d3, _2, k3, x2, M, I2, P2, A3, H2, T3, j3, F = u4.type;
    if (void 0 !== u4.constructor) return null;
    128 & t4.__u && (c3 = !!(32 & t4.__u), o3 = [f4 = u4.__e = t4.__e]), (s3 = l.__b) && s3(u4);
    n: if ("function" == typeof F) {
      h3 = e3.length;
      try {
        if (x2 = u4.props, M = F.prototype && F.prototype.render, I2 = (s3 = F.contextType) && i3[s3.__c], P2 = s3 ? I2 ? I2.props.value : s3.__ : i3, t4.__c ? k3 = (p3 = u4.__c = t4.__c).__ = p3.__E : (M ? u4.__c = p3 = new F(x2, P2) : (u4.__c = p3 = new C(x2, P2), p3.constructor = F, p3.render = Q), I2 && I2.sub(p3), p3.state || (p3.state = {}), p3.__n = i3, v3 = p3.__d = true, p3.__h = [], p3._sb = []), M && null == p3.__s && (p3.__s = p3.state), M && null != F.getDerivedStateFromProps && (p3.__s == p3.state && (p3.__s = m({}, p3.__s)), m(p3.__s, F.getDerivedStateFromProps(x2, p3.__s))), y3 = p3.props, d3 = p3.state, p3.__v = u4, v3) M && null == F.getDerivedStateFromProps && null != p3.componentWillMount && p3.componentWillMount(), M && null != p3.componentDidMount && p3.__h.push(p3.componentDidMount);
        else {
          if (M && null == F.getDerivedStateFromProps && x2 !== y3 && null != p3.componentWillReceiveProps && p3.componentWillReceiveProps(x2, P2), u4.__v == t4.__v || !p3.__e && null != p3.shouldComponentUpdate && false === p3.shouldComponentUpdate(x2, p3.__s, P2)) {
            u4.__v != t4.__v && (p3.props = x2, p3.state = p3.__s, p3.__d = false), u4.__e = t4.__e, u4.__k = t4.__k, u4.__k.some(function(n3) {
              n3 && (n3.__ = u4);
            }), w.push.apply(p3.__h, p3._sb), p3._sb = [], p3.__h.length && e3.push(p3), f4 = $(t4);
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
        p3.state = p3.__s, null != p3.getChildContext && (i3 = m(m({}, i3), p3.getChildContext())), M && !v3 && null != p3.getSnapshotBeforeUpdate && (_2 = p3.getSnapshotBeforeUpdate(y3, d3)), T3 = null != s3 && s3.type === S && null == s3.key ? E(s3.props.children) : s3, f4 = L(n2, g(T3) ? T3 : [T3], u4, t4, i3, r3, o3, e3, f4, c3, a3), p3.base = u4.__e, u4.__u &= -161, p3.__h.length && e3.push(p3), k3 && (p3.__E = p3.__ = null);
      } catch (n3) {
        if (e3.length = h3, u4.__v = null, c3 || null != o3) {
          if (n3.then) {
            for (u4.__u |= c3 ? 160 : 128; f4 && 8 == f4.nodeType && f4.nextSibling; ) f4 = f4.nextSibling;
            null != o3 && (o3[o3.indexOf(f4)] = null), u4.__e = f4;
          } else if (null != o3) for (j3 = o3.length; j3--; ) b(o3[j3]);
        } else u4.__e = t4.__e;
        null == u4.__k && (u4.__k = t4.__k || []), n3.then || B(u4), l.__e(n3, u4, t4);
      }
    } else null == o3 && u4.__v == t4.__v ? (u4.__k = t4.__k, u4.__e = t4.__e) : f4 = u4.__e = G(t4.__e, u4, t4, i3, r3, o3, e3, c3, a3);
    return (s3 = l.diffed) && s3(u4), 128 & u4.__u ? void 0 : f4;
  }
  function B(n2) {
    n2 && (n2.__c && (n2.__c.__e = true), n2.__k && n2.__k.some(B));
  }
  function D(n2, u4, t4) {
    for (var i3 = 0; i3 < t4.length; i3++) J(t4[i3], t4[++i3], t4[++i3]);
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
  function G(u4, t4, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, w3, _2, m3 = i3.props || d, k3 = t4.props, x2 = t4.type;
    if ("svg" == x2 ? o3 = "http:"+"//www.w3.org/2000/svg" : "math" == x2 ? o3 = "http:"+"//www.w3.org/1998/Math/MathML" : o3 || (o3 = "http:"+"//www.w3.org/1999/xhtml"), null != e3) {
      for (s3 = 0; s3 < e3.length; s3++) if ((y3 = e3[s3]) && "setAttribute" in y3 == !!x2 && (x2 ? y3.localName == x2 : 3 == y3.nodeType)) {
        u4 = y3, e3[s3] = null;
        break;
      }
    }
    if (null == u4) {
      if (null == x2) return document.createTextNode(k3);
      u4 = document.createElementNS(o3, x2, k3.is && k3), c3 && (l.__m && l.__m(t4, e3), c3 = false), e3 = null;
    }
    if (null == x2) m3 === k3 || c3 && u4.data == k3 || (u4.data = k3);
    else {
      if (e3 = "textarea" == x2 && null != k3.defaultValue ? null : e3 && n.call(u4.childNodes), !c3 && null != e3) for (m3 = {}, s3 = 0; s3 < u4.attributes.length; s3++) m3[(y3 = u4.attributes[s3]).name] = y3.value;
      for (s3 in m3) y3 = m3[s3], "dangerouslySetInnerHTML" == s3 ? p3 = y3 : "children" == s3 || s3 in k3 || "value" == s3 && "defaultValue" in k3 || "checked" == s3 && "defaultChecked" in k3 || N(u4, s3, null, y3, o3);
      for (s3 in k3) y3 = k3[s3], "children" == s3 ? v3 = y3 : "dangerouslySetInnerHTML" == s3 ? h3 = y3 : "value" == s3 ? w3 = y3 : "checked" == s3 ? _2 = y3 : c3 && "function" != typeof y3 || m3[s3] === y3 || N(u4, s3, y3, m3[s3], o3);
      if (h3) c3 || p3 && (h3.__html == p3.__html || h3.__html == u4.innerHTML) || (u4.innerHTML = h3.__html), t4.__k = [];
      else if (p3 && (u4.innerHTML = ""), L("template" == t4.type ? u4.content : u4, g(v3) ? v3 : [v3], t4, i3, r3, "foreignObject" == x2 ? "http:"+"//www.w3.org/1999/xhtml" : o3, e3, f4, e3 ? e3[0] : i3.__k && $(i3, 0), c3, a3), null != e3) for (s3 = e3.length; s3--; ) b(e3[s3]);
      c3 && "textarea" != x2 || (s3 = "value", "progress" == x2 && null == w3 ? u4.removeAttribute("value") : null != w3 && (w3 !== u4[s3] || "progress" == x2 && !w3 || "option" == x2 && w3 != m3[s3]) && N(u4, s3, w3, m3[s3], o3), s3 = "checked", null != _2 && _2 != u4[s3] && N(u4, s3, _2, m3[s3], o3));
    }
    return u4;
  }
  function J(n2, u4, t4) {
    try {
      if ("function" == typeof n2) {
        var i3 = "function" == typeof n2.__u;
        i3 && n2.__u(), i3 && null == u4 || (n2.__u = n2(u4));
      } else n2.current = u4;
    } catch (n3) {
      l.__e(n3, t4);
    }
  }
  function K(n2, u4, t4) {
    var i3, r3;
    if (l.unmount && l.unmount(n2), (i3 = n2.ref) && (i3.current && i3.current != n2.__e || J(i3, null, u4)), null != (i3 = n2.__c)) {
      if (i3.componentWillUnmount) try {
        i3.componentWillUnmount();
      } catch (n3) {
        l.__e(n3, u4);
      }
      i3.base = i3.__P = i3.__n = null;
    }
    if (i3 = n2.__k) for (r3 = 0; r3 < i3.length; r3++) i3[r3] && K(i3[r3], u4, t4 || "function" != typeof n2.type);
    t4 || b(n2.__e), n2.__c = n2.__ = n2.__e = void 0;
  }
  function Q(n2, l3, u4) {
    return this.constructor(n2, u4);
  }
  function R(u4, t4, i3) {
    var r3, o3, e3, f4;
    t4 == document && (t4 = document.documentElement), l.__ && l.__(u4, t4), o3 = (r3 = "function" == typeof i3) ? null : i3 && i3.__k || t4.__k, e3 = [], f4 = [], q(t4, u4 = (!r3 && i3 || t4).__k = k(S, null, [u4]), o3 || d, d, t4.namespaceURI, !r3 && i3 ? [i3] : o3 ? null : t4.firstChild ? n.call(t4.childNodes) : null, e3, !r3 && i3 ? i3 : o3 ? o3.__e : t4.firstChild, r3, f4), D(e3, u4, f4), u4.props.children = null;
  }
  n = w.slice, l = { __e: function(n2, l3, u4, t4) {
    for (var i3, r3, o3; l3 = l3.__; ) if ((i3 = l3.__c) && !i3.__) try {
      if ((r3 = i3.constructor) && null != r3.getDerivedStateFromError && (i3.setState(r3.getDerivedStateFromError(n2)), o3 = i3.__d), null != i3.componentDidCatch && (i3.componentDidCatch(n2, t4 || {}), o3 = i3.__d), o3) return i3.__E = i3;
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
  function s2(n2, t4) {
    c2.__h && c2.__h(r2, n2, o2 || t4), o2 = 0;
    var u4 = r2.__H || (r2.__H = { __: [], __h: [] });
    return n2 >= u4.__.length && u4.__.push({}), u4.__[n2];
  }
  function d2(n2) {
    return o2 = 1, y2(D2, n2);
  }
  function y2(n2, u4, i3) {
    var o3 = s2(t2++, 2);
    if (o3.t = n2, !o3.__c && (o3.__ = [i3 ? i3(u4) : D2(void 0, u4), function(n3) {
      var t4 = o3.__N ? o3.__N[0] : o3.__[0], r3 = o3.t(t4, n3);
      t4 !== r3 && (o3.__N = [r3, o3.__[1]], o3.__c.setState({}));
    }], o3.__c = r2, !r2.__f)) {
      var f4 = function(n3, t4, r3) {
        if (!o3.__c.__H) return true;
        var u5 = false, i4 = o3.__c.props !== n3;
        if (o3.__c.__H.__.some(function(n4) {
          if (n4.__N) {
            u5 = true;
            var t5 = n4.__[0];
            n4.__ = n4.__N, n4.__N = void 0, t5 !== n4.__[0] && (i4 = true);
          }
        }), c3) {
          var f5 = c3.call(this, n3, t4, r3);
          return u5 ? f5 || i4 : f5;
        }
        return !u5 || i4;
      };
      r2.__f = true;
      var c3 = r2.shouldComponentUpdate, e3 = r2.componentWillUpdate;
      r2.componentWillUpdate = function(n3, t4, r3) {
        if (this.__e) {
          var u5 = c3;
          c3 = void 0, f4(n3, t4, r3), c3 = u5;
        }
        e3 && e3.call(this, n3, t4, r3);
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
  function q2(n2, t4) {
    return o2 = 8, T2(function() {
      return n2;
    }, t4);
  }
  function j2() {
    for (var n2; n2 = f2.shift(); ) {
      var t4 = n2.__H;
      if (n2.__P && t4) try {
        t4.__h.some(z2), t4.__h.some(B2), t4.__h = [];
      } catch (r3) {
        t4.__h = [], c2.__e(r3, n2.__v);
      }
    }
  }
  c2.__b = function(n2) {
    r2 = null, e2 && e2(n2);
  }, c2.__ = function(n2, t4) {
    n2 && t4.__k && t4.__k.__m && (n2.__m = t4.__k.__m), p2 && p2(n2, t4);
  }, c2.__r = function(n2) {
    a2 && a2(n2), t2 = 0;
    var i3 = (r2 = n2.__c).__H;
    i3 && (u2 === r2 ? (i3.__h = [], r2.__h = [], i3.__.some(function(n3) {
      n3.__N && (n3.__ = n3.__N), n3.u = n3.__N = void 0;
    })) : (i3.__h.some(z2), i3.__h.some(B2), i3.__h = [], t2 = 0)), u2 = r2;
  }, c2.diffed = function(n2) {
    v2 && v2(n2);
    var t4 = n2.__c;
    t4 && t4.__H && (t4.__H.__h.length && (1 !== f2.push(t4) && i2 === c2.requestAnimationFrame || ((i2 = c2.requestAnimationFrame) || w2)(j2)), t4.__H.__.some(function(n3) {
      n3.u && (n3.__H = n3.u, n3.u = void 0);
    })), u2 = r2 = null;
  }, c2.__c = function(n2, t4) {
    t4.some(function(n3) {
      try {
        n3.__h.some(z2), n3.__h = n3.__h.filter(function(n4) {
          return !n4.__ || B2(n4);
        });
      } catch (r3) {
        t4.some(function(n4) {
          n4.__h && (n4.__h = []);
        }), t4 = [], c2.__e(r3, n3.__v);
      }
    }), l2 && l2(n2, t4);
  }, c2.unmount = function(n2) {
    m2 && m2(n2);
    var t4, r3 = n2.__c;
    r3 && r3.__H && (r3.__H.__.some(function(n3) {
      try {
        z2(n3);
      } catch (n4) {
        t4 = n4;
      }
    }), r3.__H = void 0, t4 && c2.__e(t4, r3.__v));
  };
  var k2 = "function" == typeof requestAnimationFrame;
  function w2(n2) {
    var t4, r3 = function() {
      clearTimeout(u4), k2 && cancelAnimationFrame(t4), setTimeout(n2);
    }, u4 = setTimeout(r3, 35);
    k2 && (t4 = requestAnimationFrame(r3));
  }
  function z2(n2) {
    var t4 = r2, u4 = n2.__c;
    "function" == typeof u4 && (n2.__c = void 0, u4()), r2 = t4;
  }
  function B2(n2) {
    var t4 = r2;
    n2.__c = n2.__(), r2 = t4;
  }
  function C2(n2, t4) {
    return !n2 || n2.length !== t4.length || t4.some(function(t5, r3) {
      return t5 !== n2[r3];
    });
  }
  function D2(n2, t4) {
    return "function" == typeof t4 ? t4(n2) : t4;
  }

  // src/protocol.ts
  var MAX_DIRECT_SEND_LENGTH = 4e3;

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
  function normalizeDirectSendText(value) {
    return sanitizeHandoffText(value.replace(/\r\n?/g, "\n")).trim();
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
  var NEEDS_YOU_URGENT_MODES = ["off", "on-timeout", "always"];
  function normalizeNeedsYouUrgentMode(value) {
    return value === "on-timeout" || value === "always" ? value : "off";
  }
  var NEEDS_YOU_IDLE_MINUTES = { default: 5, min: 1, max: 60 };
  var NEEDS_YOU_HOLD_MAX_MINUTES = { default: 10, min: 1, max: 240 };
  var NEEDS_YOU_URGENT_AFTER_MINUTES = { default: 10, min: 1, max: 120 };
  function normalizeBoundedMinutes(value, spec) {
    let parsed;
    if (typeof value === "number") parsed = value;
    else if (typeof value === "string" && value.trim() !== "") parsed = Number(value);
    else return spec.default;
    if (!Number.isFinite(parsed)) return spec.default;
    const whole = Math.trunc(parsed);
    return Math.min(spec.max, Math.max(spec.min, whole));
  }
  function normalizeNeedsYouIdleMinutes(value) {
    return normalizeBoundedMinutes(value, NEEDS_YOU_IDLE_MINUTES);
  }
  function normalizeNeedsYouHoldMaxMinutes(value) {
    return normalizeBoundedMinutes(value, NEEDS_YOU_HOLD_MAX_MINUTES);
  }
  function normalizeNeedsYouUrgentAfterMinutes(value) {
    return normalizeBoundedMinutes(value, NEEDS_YOU_URGENT_AFTER_MINUTES);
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
  var MAX_GROUP_READ_ONLY_ALLOWLIST = 500;
  var GROUP_READ_ONLY_PATTERN = /^(oc_[^\s=,]{1,200})=(ou_[^\s=,]{1,200})$/;
  function normalizeGroupReadOnlyAllowlist(raw) {
    if (typeof raw === "string") return normalizeGroupReadOnlyAllowlist([raw]);
    if (!Array.isArray(raw)) return [];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const item of raw) {
      if (typeof item !== "string") continue;
      for (const line of item.split(/\r?\n/)) {
        const value = line.trim();
        if (!value || value.startsWith("#")) continue;
        const match = GROUP_READ_ONLY_PATTERN.exec(value);
        if (!match) continue;
        const canonical = `${match[1]}=${match[2]}`;
        if (seen.has(canonical)) continue;
        seen.add(canonical);
        out.push(canonical);
        if (out.length >= MAX_GROUP_READ_ONLY_ALLOWLIST) return out;
      }
    }
    return out;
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
    streamingReplyEnabled: true,
    replyCardMetaFooter: false,
    groupRecentContextMessages: 0,
    groupRecentContextOverrides: [],
    groupContextMode: "incremental"
  };
  var DEFAULT_APP_NAME = "Feishu App";
  function isBlankAppProfile(app) {
    return app.appId.trim() === "" && app.name.trim() === DEFAULT_APP_NAME && app.enabled === true && app.domain === DEFAULT_CONFIG.domain && app.botName.trim() === "" && app.dmAllowlist.length === 0 && app.groupsEnabled === DEFAULT_CONFIG.groupsEnabled && app.groupAllowlist.length === 0 && app.groupSenderAllowlist.length === 0 && app.groupReplyMode === DEFAULT_CONFIG.groupReplyMode && app.groupThreadMode === DEFAULT_CONFIG.groupThreadMode && app.routableBots.length === 0 && app.onItReaction === DEFAULT_CONFIG.onItReaction && app.showProgress === DEFAULT_CONFIG.showProgress && app.replyTimeoutMinutes === DEFAULT_CONFIG.replyTimeoutMinutes && app.asyncPushEnabled === DEFAULT_CONFIG.asyncPushEnabled && app.asyncWaitNoticeDm === "" && app.asyncWaitNoticeGroup === "" && app.asyncReplyTitleMode === "default" && app.asyncReplyTitleCustom === "" && app.itemCardsEnabled === DEFAULT_CONFIG.itemCardsEnabled && app.imageTransferEnabled === DEFAULT_CONFIG.imageTransferEnabled && app.fileTransferEnabled === DEFAULT_CONFIG.fileTransferEnabled && app.docReadingEnabled === DEFAULT_CONFIG.docReadingEnabled && app.replyCardMode === DEFAULT_CONFIG.replyCardMode && app.streamingReplyEnabled === DEFAULT_CONFIG.streamingReplyEnabled && app.replyCardMetaFooter === DEFAULT_CONFIG.replyCardMetaFooter && app.groupRecentContextMessages === DEFAULT_CONFIG.groupRecentContextMessages && app.groupRecentContextOverrides.length === 0 && app.groupContextMode === DEFAULT_CONFIG.groupContextMode;
  }

  // src/panel/state.ts
  var INSTALLED_PLUGIN_VERSION = "1.0.0";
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
  var CONNECTION_TONE = {
    connected: "success",
    connecting: "accent",
    disconnected: "neutral",
    error: "danger"
  };
  var TEXT_DRAFT_KEYS = [
    "dmAllowlist",
    "groupAllowlist",
    "groupSenderAllowlist",
    "groupRecentContextOverrides",
    "groupReadOnlyAllowlist",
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
    "streamingReplyEnabled",
    "replyCardMetaFooter",
    "groupRecentContextMessages",
    "groupContextMode",
    "needsYouHoldWhenActive",
    "needsYouIdleMinutes",
    "needsYouHoldMaxMinutes",
    "needsYouUrgentMode",
    "needsYouUrgentAfterMinutes",
    "groupThreadSticky"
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
      streamingReplyEnabled: config.streamingReplyEnabled,
      replyCardMetaFooter: config.replyCardMetaFooter,
      groupRecentContextMessages: config.groupRecentContextMessages,
      groupRecentContextOverrides: idsToText(config.groupRecentContextOverrides),
      groupContextMode: config.groupContextMode,
      groupReadOnlyAllowlist: idsToText(config.groupReadOnlyAllowlist ?? []),
      needsYouHoldWhenActive: config.needsYouHoldWhenActive === true,
      needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(config.needsYouIdleMinutes),
      needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(config.needsYouHoldMaxMinutes),
      needsYouUrgentMode: normalizeNeedsYouUrgentMode(config.needsYouUrgentMode),
      needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
        config.needsYouUrgentAfterMinutes
      ),
      groupThreadSticky: config.groupThreadSticky === true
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
  function parseGroupReadOnlyAllowlistText(text) {
    return normalizeGroupReadOnlyAllowlist([text]);
  }
  function explicitDmTargetsInText(text) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const id of parseIdLines(text)) {
      if (!id.startsWith("ou_") || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }
  function isStringTextDraftKey(key) {
    return key === "asyncWaitNoticeDm" || key === "asyncWaitNoticeGroup" || key === "asyncReplyTitleCustom";
  }
  function normalizeStringTextDraft(key, text) {
    return key === "asyncReplyTitleCustom" ? normalizeAsyncReplyTitleCustom(text) : normalizeAsyncWaitNotice(text);
  }
  function parsedTextKey(draft, key) {
    return key === "groupRecentContextOverrides" ? parseGroupRecentContextOverrideText(draft[key]) : key === "groupReadOnlyAllowlist" ? parseGroupReadOnlyAllowlistText(draft[key]) : parseIdLines(draft[key]);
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
      streamingReplyEnabled: draft.streamingReplyEnabled,
      replyCardMetaFooter: draft.replyCardMetaFooter,
      groupRecentContextMessages: draft.groupRecentContextMessages,
      groupRecentContextOverrides: parseGroupRecentContextOverrideText(
        draft.groupRecentContextOverrides
      ),
      groupContextMode: draft.groupContextMode,
      groupReadOnlyAllowlist: parseGroupReadOnlyAllowlistText(draft.groupReadOnlyAllowlist),
      needsYouHoldWhenActive: draft.needsYouHoldWhenActive === true,
      needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(draft.needsYouIdleMinutes),
      needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(draft.needsYouHoldMaxMinutes),
      needsYouUrgentMode: normalizeNeedsYouUrgentMode(draft.needsYouUrgentMode),
      needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
        draft.needsYouUrgentAfterMinutes
      ),
      groupThreadSticky: draft.groupThreadSticky === true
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
      return !sameList(parsedTextKey(draft, key), saved[key] ?? []);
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
      case "groupReadOnlyAllowlist":
        return { ...draft, groupReadOnlyAllowlist: text };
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
    if (patch.streamingReplyEnabled !== void 0) {
      merged.streamingReplyEnabled = patch.streamingReplyEnabled;
    }
    if (patch.replyCardMetaFooter !== void 0) {
      merged.replyCardMetaFooter = patch.replyCardMetaFooter;
    }
    if (patch.groupRecentContextMessages !== void 0) {
      merged.groupRecentContextMessages = patch.groupRecentContextMessages;
    }
    if (patch.groupContextMode !== void 0) {
      merged.groupContextMode = patch.groupContextMode;
    }
    if (patch.needsYouHoldWhenActive !== void 0) {
      merged.needsYouHoldWhenActive = patch.needsYouHoldWhenActive;
    }
    if (patch.needsYouIdleMinutes !== void 0) {
      merged.needsYouIdleMinutes = patch.needsYouIdleMinutes;
    }
    if (patch.needsYouHoldMaxMinutes !== void 0) {
      merged.needsYouHoldMaxMinutes = patch.needsYouHoldMaxMinutes;
    }
    if (patch.needsYouUrgentMode !== void 0) {
      merged.needsYouUrgentMode = patch.needsYouUrgentMode;
    }
    if (patch.needsYouUrgentAfterMinutes !== void 0) {
      merged.needsYouUrgentAfterMinutes = patch.needsYouUrgentAfterMinutes;
    }
    if (patch.groupThreadSticky !== void 0) {
      merged.groupThreadSticky = patch.groupThreadSticky;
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
      groupReadOnlyAllowlist: idsToText(saved.groupReadOnlyAllowlist ?? []),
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
      const nextList = next[key] ?? [];
      const previousList = previous[key] ?? [];
      if (key === "groupRecentContextOverrides") {
        if (sameList(draftList, nextList)) continue;
        if (!sameList(draftList, previousList)) merged[key] = draft[key];
        continue;
      }
      if (key === "groupReadOnlyAllowlist") {
        const canonicalNext = nextList.join("\n");
        if (draft.groupReadOnlyAllowlist === canonicalNext) continue;
        if (sameList(nextList, previousList)) {
          merged[key] = draft[key];
        }
        continue;
      }
      if (!sameList(draftList, previousList)) merged[key] = draft[key];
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
    if (pendingDiscreteKeys.has("streamingReplyEnabled")) {
      merged.streamingReplyEnabled = draft.streamingReplyEnabled;
    }
    if (pendingDiscreteKeys.has("replyCardMetaFooter")) {
      merged.replyCardMetaFooter = draft.replyCardMetaFooter;
    }
    if (pendingDiscreteKeys.has("groupRecentContextMessages")) {
      merged.groupRecentContextMessages = draft.groupRecentContextMessages;
    }
    if (pendingDiscreteKeys.has("groupContextMode")) {
      merged.groupContextMode = draft.groupContextMode;
    }
    if (pendingDiscreteKeys.has("needsYouHoldWhenActive")) {
      merged.needsYouHoldWhenActive = draft.needsYouHoldWhenActive;
    }
    if (pendingDiscreteKeys.has("needsYouIdleMinutes")) {
      merged.needsYouIdleMinutes = draft.needsYouIdleMinutes;
    }
    if (pendingDiscreteKeys.has("needsYouHoldMaxMinutes")) {
      merged.needsYouHoldMaxMinutes = draft.needsYouHoldMaxMinutes;
    }
    if (pendingDiscreteKeys.has("needsYouUrgentMode")) {
      merged.needsYouUrgentMode = draft.needsYouUrgentMode;
    }
    if (pendingDiscreteKeys.has("needsYouUrgentAfterMinutes")) {
      merged.needsYouUrgentAfterMinutes = draft.needsYouUrgentAfterMinutes;
    }
    if (pendingDiscreteKeys.has("groupThreadSticky")) {
      merged.groupThreadSticky = draft.groupThreadSticky;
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
      case "streamingReplyEnabled":
        return draft.streamingReplyEnabled === values.streamingReplyEnabled;
      case "replyCardMetaFooter":
        return draft.replyCardMetaFooter === values.replyCardMetaFooter;
      case "groupRecentContextMessages":
        return draft.groupRecentContextMessages === values.groupRecentContextMessages;
      case "groupContextMode":
        return draft.groupContextMode === values.groupContextMode;
      case "needsYouHoldWhenActive":
        return draft.needsYouHoldWhenActive === values.needsYouHoldWhenActive;
      case "needsYouIdleMinutes":
        return draft.needsYouIdleMinutes === values.needsYouIdleMinutes;
      case "needsYouHoldMaxMinutes":
        return draft.needsYouHoldMaxMinutes === values.needsYouHoldMaxMinutes;
      case "needsYouUrgentMode":
        return draft.needsYouUrgentMode === values.needsYouUrgentMode;
      case "needsYouUrgentAfterMinutes":
        return draft.needsYouUrgentAfterMinutes === values.needsYouUrgentAfterMinutes;
      case "groupThreadSticky":
        return draft.groupThreadSticky === values.groupThreadSticky;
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
        case "streamingReplyEnabled":
          next = { ...next, streamingReplyEnabled: saved.streamingReplyEnabled };
          break;
        case "replyCardMetaFooter":
          next = { ...next, replyCardMetaFooter: saved.replyCardMetaFooter };
          break;
        case "groupRecentContextMessages":
          next = { ...next, groupRecentContextMessages: saved.groupRecentContextMessages };
          break;
        case "groupContextMode":
          next = { ...next, groupContextMode: saved.groupContextMode };
          break;
        case "needsYouHoldWhenActive":
          next = { ...next, needsYouHoldWhenActive: saved.needsYouHoldWhenActive === true };
          break;
        case "needsYouIdleMinutes":
          next = { ...next, needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(saved.needsYouIdleMinutes) };
          break;
        case "needsYouHoldMaxMinutes":
          next = {
            ...next,
            needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(saved.needsYouHoldMaxMinutes)
          };
          break;
        case "needsYouUrgentMode":
          next = { ...next, needsYouUrgentMode: normalizeNeedsYouUrgentMode(saved.needsYouUrgentMode) };
          break;
        case "needsYouUrgentAfterMinutes":
          next = {
            ...next,
            needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
              saved.needsYouUrgentAfterMinutes
            )
          };
          break;
        case "groupThreadSticky":
          next = { ...next, groupThreadSticky: saved.groupThreadSticky === true };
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
  var SAFE_UPGRADE_HOSTS = ["open.feishu.cn", "open.larksuite.com"];
  var UPGRADE_CLIENT_ID_RE = /^cli_[a-zA-Z0-9_-]{4,64}$/;
  var UPGRADE_ADDONS_RE = /^[A-Za-z0-9_-]{1,4096}$/;
  var CANONICAL_UPGRADE_URL_RE = /^https:\/\/(?:open\.feishu\.cn|open\.larksuite\.com)\/page\/launcher\?clientID=(cli_[A-Za-z0-9_-]{4,64})&addons=([A-Za-z0-9_-]{1,4096})$/;
  function isSafeUpgradeUrl(url) {
    if (typeof url !== "string") return false;
    if (/[\u0000-\u001f\u007f]/.test(url)) return false;
    const trimmed = url.trim();
    if (!trimmed || /\s/.test(trimmed) || trimmed.includes("#")) return false;
    if (!CANONICAL_UPGRADE_URL_RE.test(trimmed)) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return false;
      if (parsed.href !== trimmed) return false;
      if (parsed.port !== "") return false;
      if (parsed.username !== "" || parsed.password !== "") return false;
      if (parsed.hash !== "") return false;
      if (!SAFE_UPGRADE_HOSTS.includes(parsed.hostname)) return false;
      if (parsed.pathname !== "/page/launcher") return false;
      const keys = [...parsed.searchParams.keys()];
      if (keys.length !== 2 || keys[0] !== "clientID" || keys[1] !== "addons") return false;
      const clientIds = parsed.searchParams.getAll("clientID");
      const addons = parsed.searchParams.getAll("addons");
      if (clientIds.length !== 1 || addons.length !== 1) return false;
      if (!UPGRADE_CLIENT_ID_RE.test(clientIds[0]) || !UPGRADE_ADDONS_RE.test(addons[0])) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }
  var SAFE_RELEASE_PATH_RE = /^\/williamscohen\/orca-feishu-plugin\/releases\/tag\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  function isSafeReleaseUrl(url) {
    if (typeof url !== "string") return false;
    if (/[\u0000-\u001f\u007f]/.test(url)) return false;
    const trimmed = url.trim();
    if (!trimmed || /[\s?#]/.test(trimmed)) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return false;
      if (parsed.port !== "") return false;
      if (parsed.username !== "" || parsed.password !== "") return false;
      if (parsed.search !== "" || parsed.hash !== "") return false;
      if (parsed.hostname.toLowerCase() !== "github.com") return false;
      if (!SAFE_RELEASE_PATH_RE.test(parsed.pathname)) return false;
      return parsed.href.toLowerCase() === trimmed.toLowerCase();
    } catch {
      return false;
    }
  }
  function directSendSignature(binding, draft) {
    return [
      binding.key,
      binding.chatId,
      binding.threadKey ?? "",
      normalizeDirectSendText(draft)
    ].join("\0");
  }
  function resolveDirectSendRequest(previous, signature, generate) {
    if (previous && previous.requestId !== "" && previous.signature === signature) return previous;
    return { requestId: generate(), signature };
  }
  function clearDirectSendFeedback(state) {
    return { ...state, sending: false, sent: void 0, error: void 0 };
  }
  function directSendBlockedByRetryGuard(state, signature) {
    return (state?.partial === true || state?.uncertain === true) && state.requestSignature === signature;
  }
  var DirectSendDraftStore = class {
    profiles = /* @__PURE__ */ new Map();
    profile(profileId) {
      let profile = this.profiles.get(profileId);
      if (!profile) {
        profile = { drafts: {}, states: {} };
        this.profiles.set(profileId, profile);
      }
      return profile;
    }
    drafts(profileId) {
      const drafts = this.profiles.get(profileId)?.drafts;
      return drafts ? { ...drafts } : {};
    }
    states(profileId) {
      const source = this.profiles.get(profileId)?.states ?? {};
      return Object.fromEntries(
        Object.entries(source).map(([key, bySignature]) => [
          key,
          Object.fromEntries(
            Object.entries(bySignature).map(([signature, state]) => [signature, { ...state }])
          )
        ])
      );
    }
    setDraft(profileId, key, value) {
      const profile = this.profile(profileId);
      if (value === "") delete profile.drafts[key];
      else profile.drafts[key] = value;
    }
    setState(profileId, key, signature, state) {
      const profile = this.profile(profileId);
      profile.states[key] ??= {};
      profile.states[key][signature] = { ...state };
    }
    retain(profileIds) {
      const keep = new Set(profileIds);
      for (const profileId of this.profiles.keys()) {
        if (!keep.has(profileId)) this.profiles.delete(profileId);
      }
    }
  };
  var directSendDraftStore = new DirectSendDraftStore();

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
  async function openUpgradeUrl(url) {
    const trimmed = typeof url === "string" ? url.trim() : "";
    if (!isSafeUpgradeUrl(trimmed)) return false;
    const shell = frameApi()?.shell;
    if (!shell) return false;
    try {
      const result = await shell.openExternal(trimmed);
      return result.opened === true;
    } catch {
      return false;
    }
  }
  async function openReleaseUrl(url) {
    const trimmed = typeof url === "string" ? url.trim() : "";
    if (!isSafeReleaseUrl(trimmed)) return false;
    const shell = frameApi()?.shell;
    if (!shell) return false;
    try {
      const result = await shell.openExternal(trimmed);
      return result.opened === true;
    } catch {
      return false;
    }
  }

  // src/panel/format.ts
  var MAX_AVATAR_DATA_URI_LENGTH = 7e5;
  var AVATAR_DATA_URI_RE = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
  function safeAvatarDataUri(value) {
    if (typeof value !== "string") return void 0;
    if (value.length === 0 || value.length > MAX_AVATAR_DATA_URI_LENGTH) {
      return void 0;
    }
    const match = AVATAR_DATA_URI_RE.exec(value);
    if (!match) return void 0;
    const payload = match[2];
    if (payload.length < 4 || payload.length % 4 === 1) return void 0;
    return value;
  }
  function monogramFor(name) {
    const trimmed = (name ?? "").trim();
    if (!trimmed) return "FB";
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const first = Array.from(words[0])[0] ?? "";
      const second = Array.from(words[1])[0] ?? "";
      return (first + second).toUpperCase() || "FB";
    }
    const chars = Array.from(words[0]);
    return chars.slice(0, 2).join("").toUpperCase() || "FB";
  }
  function trimFixed(value, digits) {
    const fixed = value.toFixed(digits);
    return fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
  }
  function formatDuration(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "\u2014";
    if (ms < 1e3) return `${Math.round(ms)} ms`;
    if (ms < 6e4) return `${trimFixed(ms / 1e3, 1)} s`;
    const totalSeconds = Math.round(ms / 1e3);
    if (totalSeconds < 3600) {
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
    }
    if (totalSeconds < 86400) {
      const hours2 = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor(totalSeconds % 3600 / 60);
      return `${hours2}h ${String(minutes).padStart(2, "0")}m`;
    }
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor(totalSeconds % 86400 / 3600);
    return `${days}d ${hours}h`;
  }
  function pad2(value) {
    return String(value).padStart(2, "0");
  }
  function formatLocalTime(at) {
    if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return "\u2014";
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return "\u2014";
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }
  function formatLocalDateTime(at) {
    if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return "\u2014";
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return "\u2014";
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
      date.getHours()
    )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }
  function relativeTimeParts(at, now) {
    if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) {
      return { kind: "unknown", n: 0 };
    }
    const diff = Math.max(0, now - at);
    if (diff < 6e4) return { kind: "just-now", n: 0 };
    if (diff < 36e5) return { kind: "minutes", n: Math.floor(diff / 6e4) };
    if (diff < 864e5) return { kind: "hours", n: Math.floor(diff / 36e5) };
    return { kind: "days", n: Math.floor(diff / 864e5) };
  }
  function formatRelativeTime(at, now, tr) {
    const parts = relativeTimeParts(at, now);
    switch (parts.kind) {
      case "just-now":
        return tr("relativeJustNow");
      case "minutes":
        return tr("relativeMinutes", { n: parts.n });
      case "hours":
        return tr("relativeHours", { n: parts.n });
      case "days":
        return tr("relativeDays", { n: parts.n });
      default:
        return tr("timeUnknown");
    }
  }
  var LOG_LEVEL_FILTERS = [
    "all",
    "info",
    "warn",
    "error"
  ];
  function filterLogEntries(entries, level) {
    if (level === "all") return entries.slice();
    return entries.filter((entry) => entry.level === level);
  }
  function formatLogsText(entries, formatTime = formatLocalTime) {
    return entries.map((entry) => {
      const level = String(entry.level || "info").toUpperCase();
      const scope = entry.scope ? `[${entry.scope}] ` : "";
      return `${formatTime(entry.at)} ${level} ${scope}${entry.message}`;
    }).join("\n");
  }
  var BINDING_SCOPE_FILTERS = [
    "all",
    "dm",
    "group",
    "topic"
  ];
  function bindingHaystack(binding) {
    return [
      binding.chatName,
      binding.chatId,
      binding.botName,
      binding.threadKey,
      binding.orcaChatId,
      binding.orcaChatTitle,
      binding.key
    ].filter((part) => typeof part === "string" && part.length > 0).join("\n").toLowerCase();
  }
  function filterBindings(bindings, query, scope) {
    const needle = query.trim().toLowerCase();
    return bindings.filter((binding) => {
      if (scope !== "all" && binding.scope !== scope) return false;
      if (!needle) return true;
      return bindingHaystack(binding).includes(needle);
    });
  }
  function countBindingsByScope(bindings) {
    const counts = {
      all: bindings.length,
      dm: 0,
      group: 0,
      topic: 0
    };
    for (const binding of bindings) {
      if (binding.scope === "dm") counts.dm++;
      else if (binding.scope === "group") counts.group++;
      else if (binding.scope === "topic") counts.topic++;
    }
    return counts;
  }
  function countAllowlistIds(text) {
    if (!text) return 0;
    if (Array.isArray(text)) {
      const seen2 = /* @__PURE__ */ new Set();
      for (const raw of text) {
        const cleaned = typeof raw === "string" ? raw.trim() : "";
        if (cleaned) seen2.add(cleaned);
      }
      return seen2.size;
    }
    const seen = /* @__PURE__ */ new Set();
    for (const raw of String(text).split(/\r?\n/)) {
      const cleaned = raw.replace(/#.*$/, "").trim();
      if (cleaned) seen.add(cleaned);
    }
    return seen.size;
  }
  function systemCaState(systemCa) {
    if (!systemCa) return "unknown";
    const total = typeof systemCa.total === "number" ? systemCa.total : 0;
    const system = typeof systemCa.system === "number" ? systemCa.system : 0;
    return systemCa.installed === true && total > 0 && system >= 0 ? "ready" : "not-ready";
  }
  function trustSummary(profileStatus, systemCa, saved) {
    const ca = systemCa;
    const pending = profileStatus?.pendingItemsCount;
    return {
      caState: systemCaState(ca),
      caSystem: typeof ca?.system === "number" && ca.system >= 0 ? ca.system : 0,
      caTotal: typeof ca?.total === "number" && ca.total >= 0 ? ca.total : 0,
      dmCount: countAllowlistIds(saved?.dmAllowlist ?? saved?.allowedDmIds),
      groupCount: countAllowlistIds(saved?.groupAllowlist ?? saved?.allowedGroupIds),
      pendingCount: typeof pending === "number" && Number.isFinite(pending) && pending > 0 ? Math.floor(pending) : 0
    };
  }
  function metricCount(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      return void 0;
    }
    return Math.floor(value);
  }

  // node_modules/preact/jsx-runtime/dist/jsxRuntime.module.js
  var f3 = 0;
  function u3(e3, t4, n2, o3, i3, u4) {
    t4 || (t4 = {});
    var a3, c3, p3 = t4;
    if ("ref" in p3) for (c3 in p3 = {}, t4) "ref" == c3 ? a3 = t4[c3] : p3[c3] = t4[c3];
    var l3 = { type: e3, props: p3, key: n2, ref: a3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: --f3, __i: -1, __u: 0, __source: i3, __self: u4 };
    if ("function" == typeof e3 && (a3 = e3.defaultProps)) for (c3 in a3) void 0 === p3[c3] && (p3[c3] = a3[c3]);
    return l.vnode && l.vnode(l3), l3;
  }

  // src/panel/components.tsx
  function Avatar({
    name,
    dataUri,
    size = "md",
    status,
    alt
  }) {
    const safe = safeAvatarDataUri(dataUri);
    const [failed, setFailed] = d2(false);
    h2(() => {
      setFailed(false);
    }, [safe]);
    const sizeClass = size === "lg" ? " avatar-lg" : size === "sm" ? " avatar-sm" : "";
    return /* @__PURE__ */ u3(
      "span",
      {
        class: `avatar-box${sizeClass}`,
        role: "img",
        "aria-label": alt ?? name,
        children: [
          safe && !failed ? /* @__PURE__ */ u3(
            "img",
            {
              class: "avatar-img",
              src: safe,
              alt: "",
              draggable: false,
              onError: () => setFailed(true)
            }
          ) : /* @__PURE__ */ u3("span", { class: "avatar-monogram", "aria-hidden": "true", children: monogramFor(name) }),
          status ? /* @__PURE__ */ u3("span", { class: `status-dot${status === "connected" ? " is-connected" : ""}` }) : null
        ]
      }
    );
  }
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
  function SwitchButton({
    checked,
    onChange,
    disabled,
    label,
    title
  }) {
    return /* @__PURE__ */ u3(
      "button",
      {
        type: "button",
        class: "switch",
        role: "switch",
        "aria-checked": checked ? "true" : "false",
        "aria-label": label,
        title,
        disabled,
        onClick: () => onChange(!checked),
        children: /* @__PURE__ */ u3("span", { class: "switch-thumb" })
      }
    );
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
    cancelLabel,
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
        /* @__PURE__ */ u3("button", { type: "button", class: "btn", onClick: onCancel, disabled: busy, children: cancelLabel ?? "\u53D6\u6D88" }),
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

  // src/panel/i18n.ts
  var LANGS = ["zh", "en"];
  var LANG_STORAGE_KEY = "feishu-bridge.panel.lang";
  var THEME_STORAGE_KEY = "feishu-bridge.panel.theme";
  var I18N = {
    zh: {
      brandTitle: "Feishu Bridge",
      brandSub: "v1.0.0 \u63A7\u5236\u53F0",
      railApps: "\u98DE\u4E66\u5E94\u7528\uFF08{count}\uFF09",
      railAppsEmpty: "\u6682\u65E0\u5E94\u7528",
      addApp: "\u63A5\u5165\u98DE\u4E66\u5E94\u7528",
      cleanupBlank: "\u6E05\u7406\u672A\u914D\u7F6E\u5E94\u7528\uFF08{count}\uFF09",
      protoThemeLabel: "\u4E3B\u9898",
      themeToggleTitle: "\u5207\u6362\u4E3B\u9898\uFF1A\u8DDF\u968F Orca \u2192 \u6D45\u8272 \u2192 \u6DF1\u8272",
      themeAuto: "\u8DDF\u968F Orca",
      themeLight: "\u6D45\u8272",
      themeDark: "\u6DF1\u8272",
      langSwitch: "EN",
      langSwitchTitle: "Switch to English",
      autosaveReady: "\u5206\u5C42\u5373\u65F6\u4FDD\u5B58\u5C31\u7EEA",
      autosaveSaving: "\u6B63\u5728\u4FDD\u5B58\u2026",
      autosaveSaved: "\u5DF2\u81EA\u52A8\u4FDD\u5B58",
      autosaveDirty: "\u6709\u672A\u4FDD\u5B58\u66F4\u6539",
      autosaveError: "\u4FDD\u5B58\u5931\u8D25",
      connConnected: "\u5DF2\u8FDE\u63A5",
      connConnecting: "\u8FDE\u63A5\u4E2D",
      connDisconnected: "\u672A\u8FDE\u63A5",
      connError: "\u8FDE\u63A5\u9519\u8BEF",
      appStopped: "\u5DF2\u505C\u7528",
      appUnconfigured: "\u672A\u914D\u7F6E",
      domainFeishu: "\u98DE\u4E66\u5F00\u653E\u5E73\u53F0",
      domainLark: "Lark \u56FD\u9645\u7248",
      botFallback: "\u672A\u9009\u62E9 Bot",
      botChip: "\u2192 {bot}",
      avatarAlt: "{name} \u5934\u50CF",
      copyAppId: "\u70B9\u51FB\u590D\u5236 App ID",
      copySuccess: "\u5DF2\u590D\u5236",
      copyFailed: "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002",
      clipboardUnavailable: "\u5F53\u524D\u73AF\u5883\u65E0\u6CD5\u8BBF\u95EE\u526A\u8D34\u677F\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002",
      refreshAvatar: "\u5237\u65B0\u5934\u50CF",
      refreshAvatarTitle: "\u4ECE\u98DE\u4E66\u540C\u6B65\u673A\u5668\u4EBA\u5934\u50CF\u4E0E\u540D\u79F0",
      refreshAvatarOfflineHint: "\u8FDE\u63A5\u6210\u529F\u540E\u624D\u80FD\u540C\u6B65\u673A\u5668\u4EBA\u5934\u50CF\u3002",
      avatarRefreshFailed: "\u5237\u65B0\u5934\u50CF\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002",
      avatarRefreshEmpty: "\u98DE\u4E66\u672A\u8FD4\u56DE\u53EF\u7528\u7684\u5934\u50CF\u6216\u540D\u79F0\u3002",
      avatarRefreshed: "\u5DF2\u5237\u65B0\u673A\u5668\u4EBA\u5934\u50CF\u4E0E\u540D\u79F0\u3002",
      reconnect: "\u91CD\u65B0\u8FDE\u63A5",
      connect: "\u8FDE\u63A5",
      disconnect: "\u65AD\u5F00\u8FDE\u63A5",
      disconnectSuccess: "\u5DF2\u65AD\u5F00\u8FDE\u63A5\u3002",
      disconnectFailed: "\u65AD\u5F00\u5931\u8D25\u3002",
      connectStarted: "\u5DF2\u53D1\u8D77\u8FDE\u63A5\u3002",
      connectFailed: "\u8FDE\u63A5\u5931\u8D25\u3002",
      missingCredentialsHint: "\u5148\u586B\u5199 App ID \u5E76\u4FDD\u5B58 App Secret\u3002",
      trustCaps: "\u6700\u5C0F\u6743\u9650 \xB7 2 \u9879",
      trustCapsTip: "\u4EC5\u58F0\u660E secrets:own \u4E0E storage:own\uFF1B\u65E0 workspace\u3001agent \u6216\u901A\u77E5\u6743\u9650\u3002",
      trustTlsReady: "\u4F01\u4E1A TLS \xB7 \u6839\u8BC1\u4E66\u5C31\u7EEA",
      trustTlsNotReady: "\u4F01\u4E1A TLS \xB7 \u672A\u5C31\u7EEA",
      trustTlsUnknown: "\u4F01\u4E1A TLS \xB7 \u672A\u68C0\u6D4B",
      trustTlsReadyTip: "\u5DF2\u5408\u5E76 {system}/{total} \u4E2A\u7CFB\u7EDF\u6839\u8BC1\u4E66\uFF0C\u4F01\u4E1A\u5185\u7F51 TLS \u53EF\u7528\u4E14\u4FDD\u6301\u8BC1\u4E66\u6821\u9A8C\u3002",
      trustTlsNotReadyTip: "\u7CFB\u7EDF\u6839\u8BC1\u4E66\u5C1A\u672A\u5408\u5E76\uFF0C\u4F01\u4E1A\u5185\u7F51\u4EE3\u7406\u53EF\u80FD\u65E0\u6CD5\u8FDE\u63A5\u3002",
      trustTlsUnknownTip: "\u5F53\u524D worker \u672A\u62A5\u544A\u7CFB\u7EDF\u6839\u8BC1\u4E66\u72B6\u6001\u3002",
      trustDeny: "\u9ED8\u8BA4\u62D2\u7EDD \xB7 \u53CC\u5C42\u767D\u540D\u5355",
      trustDenyTip: "\u79C1\u804A\u767D\u540D\u5355 {dm} \u4E2A \xB7 \u7FA4\u767D\u540D\u5355 {group} \u4E2A\uFF1B\u7FA4\u804A\u8FD8\u9700\u7FA4\u6210\u5458\u767D\u540D\u5355\u3002",
      trustPendingZero: "\u5F85\u786E\u8BA4\u4E8B\u9879 \xB7 0",
      trustPending: "\u5F85\u786E\u8BA4\u4E8B\u9879 \xB7 {count}",
      trustPendingZeroTip: "\u5F53\u524D\u6CA1\u6709\u5F85\u786E\u8BA4\u4E8B\u9879\u3002",
      trustPendingTip: "\u6709 {count} \u4E2A\u4E8B\u9879\u7B49\u5F85\u4F60\u51B3\u5B9A\u3002",
      tabsAria: "\u8BBE\u7F6E\u9875\u7B7E",
      tabOverview: "\u6982\u89C8",
      tabRouting: "\u8DEF\u7531\u4E0E\u56DE\u590D",
      tabAccess: "\u5B89\u5168\u4E0E\u8BBF\u95EE",
      tabBindings: "\u4F1A\u8BDD\u7ED1\u5B9A",
      tabLogs: "\u8BCA\u65AD\u65E5\u5FD7",
      kpiMsgs: "\u4ECA\u65E5\u5904\u7406\u6D88\u606F",
      kpiMsgsSubOn: "\u6309\u672C\u673A\u65E5\u671F\u7EDF\u8BA1\uFF0C\u96F6\u70B9\u91CD\u7F6E",
      kpiMsgsSubOff: "\u5E94\u7528\u672A\u8FDE\u63A5",
      kpiMsgsSubStopped: "\u5E94\u7528\u5DF2\u505C\u7528",
      kpiSessions: "\u6D3B\u8DC3\u4F1A\u8BDD\u7ED1\u5B9A",
      kpiSessionsSub: "\u5F53\u524D\u6620\u5C04\u7684\u4F1A\u8BDD",
      kpiActive: "\u8FDB\u884C\u4E2D / \u5F02\u6B65\u8DDF\u8E2A",
      kpiActiveSub: "\u524D\u53F0\u56DE\u5408\u4E0E\u5F02\u6B65\u56DE\u63A8",
      kpiActiveSubWithRecovered: "\u524D\u53F0\u56DE\u5408\u4E0E\u5F02\u6B65\u56DE\u63A8 \xB7 \u5DF2\u6062\u590D {count} \u4E2A\u4EFB\u52A1",
      kpiRecovered: "\u5DF2\u6062\u590D {count} \u4E2A\u4EFB\u52A1",
      kpiBlocked: "\u5DF2\u62E6\u622A\u672A\u6388\u6743",
      kpiBlockedSub: "\u524D\u5F80\u62E6\u622A\u5BA1\u8BA1 \u2192",
      kpiBlockedSubZero: "\u6682\u65E0\u62E6\u622A\u8BB0\u5F55",
      needsYouTitle: "Needs you \xB7 \u7B49\u5F85\u4F60\u7684\u51B3\u5B9A",
      needsYouCount: "\u6709 {count} \u4E2A\u4E8B\u9879\u7B49\u5F85\u4F60\u51B3\u5B9A\u3002",
      needsYouHint: "\u53EF\u53D1\u9001 /items \u67E5\u770B\u5F85\u786E\u8BA4\u5217\u8868\uFF0C\u6216 /answer \u76F4\u63A5\u7B54\u590D\u3002",
      needsYouZeroTitle: "\u6682\u65E0\u5F85\u786E\u8BA4\u4E8B\u9879",
      needsYouZeroDesc: "\u4E8B\u9879\u9700\u8981\u4F60\u51B3\u5B9A\u65F6\u4F1A\u63A8\u9001\u5230\u79C1\u804A\u767D\u540D\u5355\u5361\u7247\uFF1B\u4E5F\u53EF\u5728 Orca \u4E2D\u5904\u7406\u3002",
      needsYouDisabled: "\u4E8B\u9879\u5361\u7247\u63A8\u9001\u5DF2\u5173\u95ED\uFF1B\u4ECD\u53EF\u5728 Orca \u4E2D\u5904\u7406\u5F85\u786E\u8BA4\u4E8B\u9879\u3002",
      recentTasks: "\u6700\u8FD1\u4EFB\u52A1",
      recentTasksEmptyTitle: "\u6682\u65E0\u6700\u8FD1\u4EFB\u52A1",
      recentTasksEmptyHint: "\u6536\u5230\u98DE\u4E66\u6D88\u606F\u6216\u6267\u884C /help \u7B49\u6307\u4EE4\u540E\uFF0C\u8FD9\u91CC\u4F1A\u663E\u793A\u5143\u6570\u636E\u6458\u8981\uFF08\u4E0D\u542B\u6B63\u6587\uFF09\u3002",
      recentTasksBadge: "Card 2.0 \xB7 {mode}",
      scopeDm: "\u79C1\u804A",
      scopeGroup: "\u7FA4\u804A",
      scopeTopic: "\u8BDD\u9898",
      scopeUnknown: "\u65E7\u6620\u5C04\uFF08\u672A\u77E5\uFF09",
      taskRunning: "\u8FDB\u884C\u4E2D",
      taskDone: "\u5DF2\u5B8C\u6210",
      taskError: "\u5931\u8D25",
      taskTimeout: "\u8D85\u65F6",
      taskCancelled: "\u5DF2\u53D6\u6D88",
      taskMessage: "\u6D88\u606F",
      taskMeta: "{time} \xB7 {scope} \xB7 \u2192 {bot}",
      boardTitle: "\u96F6 Token \u5185\u7F6E\u6307\u4EE4",
      boardDesc: "\u5728\u98DE\u4E66\u79C1\u804A\u53D1\u9001\u4EE5\u4E0B\u6307\u4EE4\uFF0C\u70B9\u51FB\u590D\u5236\u3002",
      boardStep1: "\u672A\u5728\u767D\u540D\u5355\u7684\u8D26\u53F7\u53EF\u79C1\u804A\u53D1\u9001\u4E00\u6B21\u6027 /pair \u914D\u5BF9\u7801\u81EA\u52A9\u6388\u6743\u3002",
      boardStep2: "\u5728\u98DE\u4E66\u79C1\u804A\u8BD5\u53D1\u5185\u7F6E\u6307\u4EE4\uFF1A",
      boardStep3: "\u8981\u5728\u7FA4\u91CC @\u673A\u5668\u4EBA\uFF0C\u8BF7\u5148\u5728\u300C\u5B89\u5168\u4E0E\u8BBF\u95EE\u300D\u5F00\u542F\u7FA4\u804A\u5E76\u914D\u7F6E\u53CC\u5C42\u767D\u540D\u5355\u3002",
      copiedCmd: "\u5DF2\u590D\u5236 {cmd}",
      copyCmd: "\u590D\u5236 {cmd}",
      updateTitle: "\u7248\u672C\u4E0E\u66F4\u65B0",
      updateDesc: "\u4EC5\u5728\u4F60\u624B\u52A8\u70B9\u51FB\u65F6\u68C0\u67E5 GitHub Releases\uFF0C\u4E0D\u540E\u53F0\u81EA\u52A8\u8054\u7F51\uFF0C\u96F6\u9065\u6D4B\u3002",
      updateCheckBtn: "\u68C0\u67E5\u66F4\u65B0",
      updateChecking: "\u68C0\u67E5\u4E2D\u2026",
      updateUpToDate: "\u5DF2\u662F\u6700\u65B0",
      updateUpToDateMeta: "\u5F53\u524D\u5DF2\u662F\u6700\u65B0\u7248\u672C v{version} \xB7 \u68C0\u67E5\u4E8E {time}",
      updateAvailableTitle: "\u53D1\u73B0\u65B0\u7248\u672C",
      updateAvailableRange: "v{current} \u2192 v{latest}",
      updatePublishedAt: "\u53D1\u5E03\u4E8E {date}",
      updateViewRelease: "\u67E5\u770B\u53D1\u5E03\u9875",
      updateCopyLink: "\u590D\u5236\u53D1\u5E03\u9875\u94FE\u63A5",
      updateLinkCopied: "\u5DF2\u590D\u5236\u53D1\u5E03\u9875\u94FE\u63A5\uFF0C\u8BF7\u5728\u6D4F\u89C8\u5668\u4E2D\u6253\u5F00\u3002",
      updateOpenFallbackCopied: "\u65E0\u6CD5\u76F4\u63A5\u62C9\u8D77\u5916\u90E8\u6D4F\u89C8\u5668\uFF0C\u5DF2\u81EA\u52A8\u590D\u5236\u53D1\u5E03\u9875\u94FE\u63A5\u3002",
      updateOpenFallbackManual: "\u65E0\u6CD5\u76F4\u63A5\u62C9\u8D77\u5916\u90E8\u6D4F\u89C8\u5668\uFF0C\u8BF7\u70B9\u51FB\u590D\u5236\u53D1\u5E03\u9875\u94FE\u63A5\u624B\u52A8\u6253\u5F00\u3002",
      updateCheckFailed: "\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002",
      credTitle: "\u51ED\u636E\u3001\u8FDE\u63A5\u4E0E\u914D\u7F6E\u5907\u4EFD",
      credBadgeSaved: "App Secret \u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93",
      credBadgeMissing: "App Secret \u672A\u4FDD\u5B58",
      credReauth: "\u91CD\u65B0\u626B\u7801\u6388\u6743",
      credManual: "\u624B\u52A8\u586B\u5199\u51ED\u636E",
      credExport: "\u5BFC\u51FA\u8131\u654F\u5907\u4EFD JSON",
      credImport: "\u9884\u89C8\u5BFC\u5165\u914D\u7F6E",
      appNameLabel: "\u5E94\u7528\u540D\u79F0",
      appNameHint: "\u7559\u7A7A\u65F6\u4F7F\u7528\u7ED1\u5B9A\u7684 Bot \u540D\u79F0\uFF1B\u4EC5\u5728\u591A\u4E2A\u5E94\u7528\u65F6\u7528\u4E8E\u533A\u5206\u3002",
      appIdLabel: "App ID",
      domainLabel: "\u5F00\u653E\u5E73\u53F0",
      secretLabel: "App Secret",
      authMethodLabel: "\u63A5\u5165\u65B9\u5F0F",
      secretSaved: "\u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93",
      secretMissing: "\u672A\u4FDD\u5B58",
      authMethodUnset: "\u672A\u914D\u7F6E",
      authMethodSet: "\u5DF2\u914D\u7F6E",
      authMethodQr: "\u4E00\u952E\u6388\u6743",
      authMethodManual: "\u624B\u52A8\u586B\u5199",
      backupTitle: "\u914D\u7F6E\u5907\u4EFD",
      backupDesc: "\u5BFC\u51FA\u53EA\u5305\u542B\u5E94\u7528\u914D\u7F6E\uFF0C\u4E0D\u542B App Secret\u3001\u62D2\u7EDD\u8BB0\u5F55\u3001\u4F1A\u8BDD\u6620\u5C04\u6216\u8BCA\u65AD\u65E5\u5FD7\u3002\u5BFC\u5165\u4F1A\u4FDD\u7559\u672C\u5730\u5DF2\u6709\u7684\u5BC6\u94A5\u3002",
      backupImportLabel: "\u5BFC\u5165\u914D\u7F6E",
      backupImportHint: "\u9009\u62E9 JSON \u6587\u4EF6\u6216\u7C98\u8D34\u5230\u4E0B\u65B9\u6587\u672C\u6846\uFF1B\u5148\u9884\u89C8\u518D\u786E\u8BA4\u3002\u5BFC\u5165\u6309\u5E94\u7528\u8986\u76D6\u5BF9\u5E94\u914D\u7F6E\u5B57\u6BB5\uFF0C\u672C\u5730 App Secret \u4FDD\u6301\u4E0D\u53D8\u3002",
      backupPreview: "\u9884\u89C8\u5BFC\u5165",
      backupClear: "\u6E05\u7A7A",
      backupFileError: "\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25\uFF0C\u8BF7\u76F4\u63A5\u7C98\u8D34 JSON\u3002",
      exportDone: "\u5DF2\u5BFC\u51FA\u914D\u7F6E\uFF08\u4E0D\u542B\u5BC6\u94A5\uFF09\u3002",
      exportFailed: "\u5BFC\u51FA\u914D\u7F6E\u5931\u8D25\u3002",
      exportCopied: "\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u4E0B\u8F7D\uFF0C\u5DF2\u590D\u5236 JSON \u5230\u526A\u8D34\u677F\u3002",
      exportManual: "\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u4E0B\u8F7D\u6216\u526A\u8D34\u677F\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002",
      exportManualTitle: "\u590D\u5236\u914D\u7F6E JSON",
      close: "\u5173\u95ED",
      permTitle: "\u6743\u9650\u8BF4\u660E",
      permDesc: "\u4E00\u952E\u6388\u6743\u4F7F\u7528 preset: false \u7684\u6700\u5C0F\u6743\u9650\u6A21\u677F\uFF0C\u53EA\u58F0\u660E\uFF1Aim:message\u3001im:message:send_as_bot\u3001im:message.p2p_msg:readonly\u3001im:message.group_at_msg:readonly\u3001im:message.reactions:write_only\u3001im:chat:readonly\u3001im:chat.members:read\u3001im:resource\u3001cardkit:card:write\uFF1B\u4E8B\u4EF6 im.message.receive_v1 \u4E0E im.message.recalled_v1\uFF08\u6D88\u606F\u64A4\u56DE\u53D6\u6D88\u590D\u7528\u65E2\u6709 im:message \u6743\u9650\uFF0C\u65E0\u9700\u65B0\u589E scope\uFF1B\u65E7\u5E94\u7528\u7F3A\u5931 cardkit:card:write \u65F6\u6D41\u5F0F\u56DE\u590D\u4F1A\u6309\u8FDE\u63A5\u9759\u9ED8\u964D\u7EA7\u4E3A\u6807\u51C6 Card 2.0\uFF09\u3002\u4EC5\u5728\u5F00\u542F\u56FE\u7247\u4F20\u8F93\u65F6\u901A\u8FC7 im:resource \u4E0B\u8F7D\u76F4\u53D1/\u5BCC\u6587\u672C\u5165\u7AD9\u56FE\u7247\uFF1B\u5F15\u7528\u4E0E\u5408\u5E76\u8F6C\u53D1\u4E2D\u7684\u975E\u6587\u672C\u6761\u76EE\u4ECD\u4E0D\u4E0B\u8F7D\u3002",
      permWarning: "\u9884\u586B\u7684 addons \u4F9D\u8D56\u5E73\u53F0\u7070\u5EA6\uFF1B\u672A\u5F00\u542F\u65F6\u4F1A\u88AB\u9759\u9ED8\u5FFD\u7565\u3002\u521B\u5EFA\u540E\u8BF7\u5728\u5F00\u653E\u5E73\u53F0\u6838\u5BF9\u6743\u9650\u3001\u4E8B\u4EF6\u8BA2\u9605\u65B9\u5F0F\uFF08\u9009\u62E9\u300C\u4F7F\u7528\u957F\u8FDE\u63A5\u63A5\u6536\u4E8B\u4EF6\u300D\uFF09\u7B49\u914D\u7F6E\u3002",
      credentialsTitleAccess: "\u51ED\u636E\u4E0E\u63A5\u5165",
      secretInputPlaceholder: "\u8F93\u5165\u65B0\u7684 App Secret",
      secretInputPlaceholderSaved: "\u5DF2\u4FDD\u5B58\uFF08\u4E0D\u663E\u793A\uFF1B\u7559\u7A7A\u4FDD\u6301\u4E0D\u53D8\uFF09",
      saveSecret: "\u4FDD\u5B58\u5BC6\u94A5",
      clearSecret: "\u6E05\u9664\u5BC6\u94A5",
      secretWriteOnlyHint: "App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u9762\u677F\u4E0D\u4F1A\u8BFB\u56DE\u6216\u663E\u793A\u5B83\u3002",
      secretSavedToast: "App Secret \u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u3002",
      secretClearedToast: "App Secret \u5DF2\u6E05\u9664\u3002",
      secretNeedValue: "\u8BF7\u5148\u8F93\u5165 App Secret\u3002",
      secretSaveFailed: "\u4FDD\u5B58\u5BC6\u94A5\u5931\u8D25\u3002",
      secretClearFailed: "\u6E05\u9664\u5BC6\u94A5\u5931\u8D25\u3002",
      reauth: "\u91CD\u65B0\u626B\u7801\u6388\u6743",
      manualSetup: "\u624B\u52A8\u586B\u5199\u51ED\u636E",
      accessInfoTitle: "\u5E94\u7528\u4FE1\u606F",
      dangerTitle: "\u5371\u9669\u533A",
      dangerDesc: "\u53EA\u5F71\u54CD\u5F53\u524D\u5E94\u7528\u7684\u8FDE\u63A5\u3001\u5BC6\u94A5\u3001\u4F1A\u8BDD\u7ED1\u5B9A\u4E0E\u62D2\u7EDD\u8BB0\u5F55\uFF1B\u5176\u5B83\u5E94\u7528\u548C\u5DF2\u6709 Orca \u4F1A\u8BDD\u4E0D\u53D7\u5F71\u54CD\u3002",
      deleteApp: "\u5220\u9664\u5E94\u7528",
      deleteAppLast: "\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u5E94\u7528\u3002",
      deleteAppIrreversible: "\u6B64\u64CD\u4F5C\u4E0D\u53EF\u64A4\u9500\u3002",
      disconnectHint: "\u65AD\u5F00\u5F53\u524D\u5E94\u7528\u7684\u957F\u8FDE\u63A5\uFF1B\u914D\u7F6E\u4E0E\u5BC6\u94A5\u4FDD\u7559\u3002",
      deleteHint: "\u5220\u9664\u4F1A\u6E05\u7406\u8BE5\u5E94\u7528\u7684\u5BC6\u94A5\u3001\u4F1A\u8BDD\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\u3002",
      primaryBotTitle: "\u4E3B Bot \u4E0E /BotName \u591A Bot \u8DEF\u7531",
      primaryBotDesc: "\u9ED8\u8BA4\u6D88\u606F\u53D1\u5F80\u4E3B Bot\uFF1B\u52FE\u9009\u53EF\u8DEF\u7531 Bot \u540E\uFF0C\u6D88\u606F\u5F00\u5934\u5199 /BotName \u5373\u53EF\u5207\u6362\u3002",
      primaryBotLabel: "\u9ED8\u8BA4\u4E3B Bot",
      botSelectPlaceholder: "\u9009\u62E9\u4E00\u4E2A Orca Bot",
      botPaused: "{name}\uFF08\u5DF2\u6682\u505C\uFF09",
      botCurrent: "{name}\uFF08\u5F53\u524D\u914D\u7F6E\uFF09",
      botHint: "\u6BCF\u6761 Feishu \u6D88\u606F\u4F1A\u4F5C\u4E3A handoff \u53D1\u5230\u8FD9\u4E2A Bot \u7684\u4E00\u4E2A\u804A\u5929\uFF0C\u5E76\u8BFB\u53D6\u8BE5\u804A\u5929\u7684\u5B8C\u6574\u56DE\u590D\u3002\u6682\u505C\u7684 Bot \u4ECD\u53EF\u4FDD\u5B58\uFF0C\u4F46\u6682\u505C\u65F6\u4E0D\u4F1A\u56DE\u590D\u3002",
      refreshBots: "\u5237\u65B0 Bot \u5217\u8868",
      refreshing: "\u5237\u65B0\u4E2D\u2026",
      botsLoadFailed: "\u8BFB\u53D6 Bot \u5217\u8868\u5931\u8D25\uFF1A{error}",
      botsRefreshDone: "\u5DF2\u5237\u65B0\uFF0C\u5171 {count} \u4E2A Bot\u3002",
      botsLoadFailedPrefix: "\u8BFB\u53D6\u5931\u8D25\uFF1A{error}",
      botsEmptyHint: "\u5148\u5237\u65B0 Bot \u5217\u8868\uFF1B\u5217\u8868\u4E3A\u7A7A\u65F6\u65E0\u6CD5\u52FE\u9009\uFF0C\u5DF2\u4FDD\u5B58\u7684\u8DEF\u7531\u540D\u5355\u4F1A\u4FDD\u7559\u3002",
      routableLabel: "\u53EF\u88AB /BotName \u9A71\u52A8\u7684 Bot\uFF08\u672A\u52FE\u9009\u5219\u98DE\u4E66\u4E0D\u53EF\u89E6\u8FBE\uFF09",
      routableHint: "\u5185\u7F6E\u547D\u4EE4\uFF1A/new \u91CD\u7F6E\u5F53\u524D\u4F1A\u8BDD\u6620\u5C04\uFF0C/status \u67E5\u770B\u7ED1\u5B9A\u72B6\u6001\u3002Bot \u540D\u79F0\u6309\u5927\u5C0F\u5199\u4E0D\u654F\u611F\u7CBE\u786E\u5339\u914D\u3002",
      routableCount: "{count} \u4E2A\u53EF\u8DEF\u7531",
      cardModeTitle: "Card 2.0 \u56DE\u590D\u9605\u8BFB\u6A21\u5F0F",
      cardModeDesc: "\u5207\u6362\u5373\u81EA\u52A8\u4FDD\u5B58\uFF1B\u82E5\u79DF\u6237\u5361\u7247\u5F02\u5E38\u4F1A\u81EA\u52A8\u964D\u7EA7\u4E3A\u5206\u6BB5 Markdown \u6587\u672C\u3002",
      modeSmart: "\u667A\u80FD\u6298\u53E0",
      modeSmartTag: "\u63A8\u8350",
      modeSmartDesc: "\u4FDD\u7559\u7EA6 1000 \u5B57\u9996\u5C4F\uFF0C\u957F\u5185\u5BB9\u6536\u8FDB\u53EF\u5C55\u5F00\u9762\u677F\u3002",
      modeCompact: "\u7CBE\u7B80\u9996\u5C4F",
      modeCompactDesc: "\u4EC5\u5C55\u793A\u5173\u952E\u7ED3\u8BBA\uFF0C\u8BE6\u7EC6\u8FC7\u7A0B\u5168\u90E8\u6298\u53E0\u3002",
      modeExpanded: "\u6B63\u6587\u5C55\u5F00",
      modeExpandedDesc: "\u59CB\u7EC8\u5B8C\u6574\u5C55\u793A\u5168\u90E8\u56DE\u590D\uFF0C\u9002\u5408\u77ED\u6D88\u606F\u6216\u5BA1\u9605\u3002",
      modeClassic: "\u7ECF\u5178\u6C14\u6CE1",
      modeClassicDesc: "\u4E0D\u4F7F\u7528 Card 2.0 \u5361\u7247\uFF0C\u6CBF\u7528\u5206\u6BB5 Markdown \u6587\u672C\u3002",
      capStreamingReply: "CardKit 2.0 \u6D41\u5F0F\u56DE\u590D",
      capStreamingReplyHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u8FB9\u751F\u6210\u8FB9\u539F\u5730\u66F4\u65B0\u5361\u7247\uFF0C\u5B8C\u6210\u540E\u5347\u7EA7\u4E3A\u6700\u7EC8 Card 2.0\uFF1B\u65E7\u5E94\u7528\u7F3A\u5931 cardkit:card:write \u65F6\u6309\u8FDE\u63A5\u9759\u9ED8\u964D\u7EA7\u4E3A\u6807\u51C6 Card 2.0\uFF0C\u4E0D\u963B\u585E\u56DE\u590D\u3002",
      capReplyMetaFooter: "\u6781\u7B80\u5143\u4FE1\u606F\u9875\u811A\uFF08Bot \u540D \xB7 \u7528\u65F6 Xs\uFF09",
      capReplyMetaFooterHint: "\u9ED8\u8BA4\u5173\u95ED\u3002\u5728\u6700\u7EC8 Card 2.0 \u56DE\u590D\u5E95\u90E8\u9644\u4E00\u884C\u6781\u7B80\u5143\u4FE1\u606F\uFF08Bot \u540D \xB7 \u7528\u65F6 Xs\uFF09\uFF0C\u4E0E\u7FA4\u804A\u79C1\u804A\u6A21\u5F0F\u56DE\u7FA4\u94FE\u63A5\u517C\u5BB9\u3002",
      cardEnhancementsClassicHint: "\u5F53\u524D\u4E3A\u300C\u7ECF\u5178\u6C14\u6CE1\u300D\u6A21\u5F0F\uFF0C\u6D41\u5F0F\u56DE\u590D\u4E0E\u5143\u4FE1\u606F\u9875\u811A\u4EC5\u5728 Card 2.0 \u6A21\u5F0F\u4E0B\u751F\u6548\u3002",
      capabilitiesTitle: "\u4EA4\u4E92\u4F53\u9A8C\u4E0E\u4F20\u8F93\u80FD\u529B",
      capabilitiesDesc: "\u5F00\u5173\u5373\u65F6\u81EA\u52A8\u4FDD\u5B58\uFF0C\u4E0D\u9700\u8981\u91CD\u65B0\u8FDE\u63A5\u3002",
      capOnIt: "\u5904\u7406\u72B6\u6001\u8868\u60C5\uFF08OnIt\uFF09",
      capOnItHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u6536\u5230\u6D88\u606F\u5148\u8D34\u8868\u60C5\uFF0C\u5B8C\u6210\u3001\u5931\u8D25\u6216\u8D85\u65F6\u540E\u79FB\u9664\uFF1B\u79DF\u6237\u4E0D\u652F\u6301 OnIt \u65F6\u4F9D\u6B21\u5C1D\u8BD5 EYES\u3001THUMBSUP\u3002\u7FA4\u804A\u8BBE\u4E3A\u300C\u79C1\u804A\u89E6\u53D1\u8005\u300D\u65F6\u4E0D\u52A0\u8868\u60C5\u3002",
      capProgress: "\u540C\u6B65\u5904\u7406\u8FC7\u7A0B\uFF08\u8FDB\u5EA6\u5361\u7247\uFF09",
      capProgressHint: "\u9ED8\u8BA4\u5173\u95ED\u3002\u5F00\u542F\u540E\u5904\u7406\u65F6\u53D1\u9001\u4F1A\u539F\u5730\u66F4\u65B0\u7684\u5361\u7247\uFF1B\u7FA4\u804A\u53EA\u53D1\u57FA\u7840\u5361\uFF0C\u601D\u8003\u6458\u8981\u3001\u547D\u4EE4\u53C2\u6570\u4E0E\u8F93\u51FA\u4EC5\u79C1\u804A\u767D\u540D\u5355\u53D1\u9001\u8005\u53EF\u89C1\u5E76\u5728\u6E32\u67D3\u524D\u8131\u654F\u3002",
      capImages: "\u5141\u8BB8\u56FE\u7247\u53CC\u5411\u4F20\u8F93",
      capImagesHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u5165\u7AD9\u56FE\u7247\u4E0B\u8F7D\u5230\u672C\u673A\u4E34\u65F6\u76EE\u5F55\uFF08\u5355\u6761\u6700\u591A 4 \u5F20\u3001\u6BCF\u5F20 10 MB\u30012 \u5C0F\u65F6\u6E05\u7406\uFF09\uFF1BBot \u53EF\u7528 ![\u8BF4\u660E](\u672C\u5730\u7EDD\u5BF9\u8DEF\u5F84) \u53D1\u56FE\u3002\u5173\u95ED\u540E\u4E0D\u4E0B\u8F7D\u4E5F\u4E0D\u4E0A\u4F20\u3002",
      capFiles: "\u5141\u8BB8\u6587\u4EF6\u53CC\u5411\u4F20\u8F93",
      capFilesHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u5165\u7AD9\u6587\u672C/\u4EE3\u7801/\u65E5\u5FD7\u6587\u4EF6\u4E0B\u8F7D\u5230\u672C\u673A\u4E34\u65F6\u76EE\u5F55\uFF08\u5355\u6761\u6700\u591A 3 \u4E2A\u3001\u6BCF\u4E2A\u4E0D\u8D85\u8FC7 2 MB\u3001\u540E\u7F00\u6821\u9A8C\u4E0E\u4E8C\u8FDB\u5236\u63A2\u6D4B\uFF09\uFF1BBot \u53EF\u7528 [\u8BF4\u660E](\u672C\u5730\u7EDD\u5BF9\u8DEF\u5F84) \u53D1\u6587\u4EF6\uFF08\u4EC5\u9650\u53D7\u63A7\u76EE\u5F55\uFF0C\u5355\u4E2A\u4E0D\u8D85\u8FC7 20 MB\uFF0C\u6BCF\u8F6E\u6700\u591A 3 \u4E2A\uFF09\u3002",
      capAsync: "\u8D85\u65F6\u540E\u81EA\u52A8\u5F02\u6B65\u56DE\u63A8",
      capAsyncHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u7B49\u5F85\u8D85\u65F6\u540E\u4EFB\u52A1\u7EE7\u7EED\u5728 Orca \u540E\u53F0\u8FD0\u884C\uFF0C\u5B8C\u6210\u540E\u81EA\u52A8\u56DE\u63A8\u5230\u672C\u4F1A\u8BDD\uFF08\u6700\u957F\u8DDF\u8E2A 30 \u5206\u949F\u3001\u6BCF\u4E2A\u5E94\u7528\u6700\u591A 20 \u4E2A\u4F1A\u8BDD\uFF09\u3002\u4E4B\u540E\u7684\u65B0\u6D88\u606F\u6216 /new \u4F1A\u53D6\u6D88\u65E7\u76D1\u542C\u3002\u91CD\u542F\u6216\u91CD\u8FDE\u540E\u4F1A\u81EA\u52A8\u6062\u590D\u672A\u8FC7\u671F\u7684\u76D1\u542C\uFF1B\u53EA\u6709\u672C\u8F6E\u5DF2\u7ED3\u675F\u4E14\u6709\u52A9\u624B\u56DE\u590D\u65F6\u624D\u56DE\u63A8\u6700\u7EC8\u7ED3\u679C\uFF0Cworking\u3001running\u3001blocked\u3001waiting \u7B49\u672A\u7ED3\u675F\u72B6\u6001\u6216\u72B6\u6001\u672A\u77E5\u65F6\u4F1A\u7EE7\u7EED\u7B49\u5F85\uFF08\u5373\u4F7F\u6587\u672C\u76F8\u540C\uFF09\uFF1B\u5931\u8D25\u8F6E\u6B21\u4F1A\u63D0\u524D\u53D1\u9001\u8131\u654F\u7684\u5931\u8D25\u63D0\u793A\uFF08\u82E5 handoff \u4E4B\u540E\u5DF2\u6709\u52A9\u624B\u56DE\u590D\uFF0C\u5373\u4F7F\u72B6\u6001\u4E3A error/failed \u4E5F\u6309\u56DE\u590D\u63A8\u9001\u3001\u4E0D\u53D1\u5931\u8D25\u63D0\u793A\uFF1B\u82E5\u72B6\u6001\u5DF2\u7ED3\u675F\u4F46\u65E0\u52A9\u624B\u56DE\u590D\u4E14\u5B58\u5728\u9519\u8BEF\u6761\u76EE\uFF0C\u5219\u6309\u5931\u8D25\u5904\u7406\u5E76\u53D1\u5931\u8D25\u63D0\u793A\uFF09\uFF1B\u72B6\u6001\u672A\u77E5\u4E14\u6CA1\u6709\u9519\u8BEF\u6761\u76EE\u65F6\u4E00\u76F4\u7B49\u5230\u76D1\u542C\u5230\u671F\uFF0C\u5230\u671F\u540E\u4E0D\u63A8\u9001\u4EFB\u4F55\u5185\u5BB9\uFF1B\u76D1\u542C\u671F\u95F4 Orca \u4F1A\u8BDD\u5173\u95ED\u6216\u4E0D\u53EF\u8FBE\u65F6\u4F1A\u63D0\u524D\u7ED3\u675F\u5E76\u53D1\u9001\u5173\u95ED\u63D0\u793A\uFF0C\u4E0D\u4F1A\u7B49\u5230 30 \u5206\u949F\u3002\u53EF\u5728\u4E0B\u65B9\u81EA\u5B9A\u4E49\u7B49\u5F85\u63D0\u793A\u4E0E\u6700\u7EC8\u7ED3\u679C\u6807\u9898\u3002",
      asyncWaitNoticeDmLabel: "\u81EA\u5B9A\u4E49\u7B49\u5F85\u63D0\u793A\uFF08\u79C1\u804A\uFF09",
      asyncWaitNoticeGroupLabel: "\u81EA\u5B9A\u4E49\u7B49\u5F85\u63D0\u793A\uFF08\u7FA4\u804A\uFF09",
      asyncWaitNoticeDmPlaceholder: "\u6536\u5230\uFF0C\u6211\u8FD8\u5728\u6392\u67E5\u4E2D\uFF0C\u6709\u7ED3\u679C\u4E86\u4F1A\u5728\u8FD9\u91CC\u56DE\u590D\u4F60\u3002",
      asyncWaitNoticeGroupPlaceholder: "\u6536\u5230\uFF0C\u6211\u8FD8\u5728\u6392\u67E5\u4E2D\uFF0C\u6709\u7ED3\u679C\u4E86\u4F1A\u5728\u7FA4\u91CC\u56DE\u590D\u4F60\u3002",
      asyncWaitNoticeHint: "\u7559\u7A7A\u6CBF\u7528\u9ED8\u8BA4\u6587\u6848\u3002\u6309\u5B9E\u9645\u56DE\u590D\u4F4D\u7F6E\u9009\u7528\uFF1A\u7FA4\u804A\u8BBE\u4E3A\u300C\u79C1\u804A\u89E6\u53D1\u8005\u300D\u65F6\u4F7F\u7528\u79C1\u804A\u63D0\u793A\u3002\u8D85\u957F\u6216\u542B\u63A7\u5236\u5B57\u7B26\u7684\u6587\u6848\u4FDD\u5B58\u65F6\u4F1A\u81EA\u52A8\u6E05\u6D17\uFF08\u6700\u591A 300 \u5B57\u7B26\uFF09\u3002",
      asyncReplyTitleLabel: "\u5F02\u6B65\u56DE\u63A8\u6700\u7EC8\u7ED3\u679C\u6807\u9898",
      asyncReplyTitleModeDefault: "\u9ED8\u8BA4",
      asyncReplyTitleModeCustom: "\u81EA\u5B9A\u4E49",
      asyncReplyTitleModeHidden: "\u9690\u85CF",
      asyncReplyTitleHint: "\u9ED8\u8BA4\u6807\u9898\u4E3A\u300C\u{1F4EC} \u5F02\u6B65\u56DE\u63A8\uFF08Bot \u540D\uFF0C\u4EFB\u52A1\u5DF2\u5B8C\u6210\uFF09\u300D\u3002\u9009\u62E9\u300C\u81EA\u5B9A\u4E49\u300D\u53EF\u6539\u5199\u6807\u9898\uFF0C\u9009\u62E9\u300C\u9690\u85CF\u300D\u5219\u76F4\u63A5\u4ECE\u6B63\u6587\u5F00\u59CB\u3002",
      asyncReplyTitleCustomLabel: "\u81EA\u5B9A\u4E49\u6807\u9898",
      asyncReplyTitleCustomPlaceholder: "\u{1F4EC} \u5F02\u6B65\u56DE\u63A8\uFF08{bot}\uFF0C\u4EFB\u52A1\u5DF2\u5B8C\u6210\uFF09",
      asyncReplyTitleCustomHint: "\u652F\u6301\u53EF\u9009 {bot} \u5360\u4F4D\u7B26\uFF08\u5C55\u5F00\u4E3A Bot \u540D\uFF09\uFF1B\u7559\u7A7A\u56DE\u9000\u9ED8\u8BA4\u6807\u9898\u3002\u5355\u884C\u663E\u793A\uFF0C\u6700\u591A 120 \u5B57\u7B26\uFF1B\u4FEE\u6539\u540E\u7ECF\u5E95\u90E8\u4FDD\u5B58\u6761\u4FDD\u5B58\u3002",
      asyncReplyTitleHiddenHint: "\u9690\u85CF\u6807\u9898\uFF1A\u76F4\u63A5\u4ECE\u7ED3\u679C\u6B63\u6587\u5F00\u59CB\uFF0C\u4E0D\u7559\u7A7A\u884C\uFF1B\u4FDD\u7559\u539F\u6D88\u606F\u5F15\u7528\u3001\u5361\u7247\u683C\u5F0F\u3001\u56FE\u7247\u4E0E\u9644\u4EF6\uFF0C\u5E76\u7167\u5E38\u81EA\u52A8\u53D1\u9001\u6700\u7EC8\u7ED3\u679C\u3002",
      asyncCopyDisabledHint: "\u5F00\u542F\u300C\u8D85\u65F6\u540E\u81EA\u52A8\u5F02\u6B65\u56DE\u63A8\u300D\u540E\uFF0C\u53EF\u81EA\u5B9A\u4E49\u7B49\u5F85\u63D0\u793A\u4E0E\u6700\u7EC8\u7ED3\u679C\u6807\u9898\u3002",
      capItemCards: "\u540C\u6B65\u5F85\u786E\u8BA4\u4E8B\u9879\u5361\u7247\uFF08Needs you\uFF09",
      capItemCardsHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u53EA\u63A8\u9001\u7ED9 DM \u767D\u540D\u5355\u91CC\u663E\u5F0F\u914D\u7F6E\u7684 ou_ \u7528\u6237\uFF08\u6700\u591A 3 \u4E2A\uFF1B* \u4E0D\u4F1A\u6536\u5230\uFF09\u3002v0.9 \u8D77\u65B0\u626B\u7801\u5E94\u7528\u81EA\u52A8\u8BA2\u9605 card.action.trigger\uFF0C\u70B9\u51FB\u5361\u7247\u6309\u94AE\u53EF\u539F\u5730\u79D2\u66F4\u65B0\uFF1Bv0.9 \u524D\u5DF2\u6388\u6743\u5E94\u7528\u9700\u5728\u5F00\u653E\u5E73\u53F0\u624B\u52A8\u5F00\u542F card.action.trigger \u56DE\u8C03\u5E76\u53D1\u5E03\u7248\u672C\uFF0C\u5426\u5219\u53EF\u6539\u7528\u5F15\u7528\u5361\u7247\u56DE\u590D\uFF08\u4EC5\u9002\u7528\u4E8E v0.9+ \u53D1\u51FA\u4E14\u5F53\u524D worker \u672C\u5730\u8FFD\u8E2A\u7684\u5361\u7247\uFF09\u6216\u79C1\u804A /answer \u7B54\u590D\uFF08\u5BF9\u6240\u6709\u5361\u7247\u59CB\u7EC8\u6709\u6548\uFF09\u3002v1.0 \u8D77\u5361\u7247\u652F\u6301\u591A\u9009\u8868\u5355\uFF1A\u52FE\u9009\u540E\u539F\u5730\u53D8\u7EFF\u7EA6 2.2 \u79D2\u518D\u63D0\u4EA4\uFF0C\u670D\u52A1\u7AEF\u5E94\u7528\u524D\u4F1A\u7528 `orca bot item show` \u91CD\u65B0\u590D\u6838\u4E8B\u9879\uFF0C\u7A7A\u9009\u62E9\u4F1A\u88AB\u62D2\u7EDD\u3002\u7FA4\u804A\u7EDD\u4E0D\u4E0B\u53D1\u4E8B\u9879\u5185\u5BB9\u3002",
      capDocReading: "\u4E91\u6587\u6863\u76F4\u8BFB",
      capDocReadingHint: "\u9ED8\u8BA4\u5F00\u542F\u3002\u6D88\u606F\u91CC\u51FA\u73B0\u98DE\u4E66\u4E91\u6587\u6863\u6216\u77E5\u8BC6\u5E93\u94FE\u63A5\u65F6\uFF0C\u673A\u5668\u4EBA\u76F4\u63A5\u8BFB\u53D6\u7EAF\u6587\u672C\u6B63\u6587\u4F5C\u4E3A\u4E0D\u53EF\u4FE1\u53C2\u8003\u4E0A\u4E0B\u6587\uFF1B\u7EAF\u6587\u672C\u53EA\u8BFB\uFF0C\u4E0D\u4E0B\u8F7D\u5185\u5D4C\u56FE\u7247\u6216\u9644\u4EF6\uFF1B\u590D\u7528\u65E2\u6709\u6743\u9650\uFF0C\u672A\u6388\u6743\u6216\u8BFB\u53D6\u5931\u8D25\u65F6\u4F18\u96C5\u964D\u7EA7\u5E76\u7ED9\u51FA\u63D0\u793A\uFF0C\u4E0D\u963B\u585E\u539F\u6D88\u606F\u3002\u5173\u95ED\u540E\u4E0D\u518D\u8BFB\u53D6\u6587\u6863\uFF0C\u4EC5\u4FDD\u7559\u94FE\u63A5\u3002",
      replyTimeoutLabel: "\u56DE\u590D\u540C\u6B65\u7B49\u5F85\u65F6\u957F",
      replyTimeoutHint: "\u9ED8\u8BA4 {default} \u5206\u949F\u3002\u8D85\u65F6\u540E\u63D0\u793A\u5E76\u5904\u7406\u4E0B\u4E00\u6761\u6392\u961F\u6D88\u606F\uFF0C\u4E0D\u4F1A\u53D6\u6D88 Orca \u91CC\u6B63\u5728\u8DD1\u7684\u56DE\u5408\u3002",
      minutes: "{n} \u5206\u949F",
      groupTitle: "\u7FA4\u804A\u8BBE\u7F6E",
      groupsEnabled: "\u5141\u8BB8\u7FA4\u804A",
      groupsEnabledHint: "\u5173\u95ED\u540E\u7FA4\u6D88\u606F\u4E00\u5F8B\u62D2\u7EDD\uFF1B\u5F00\u542F\u540E\u4ECD\u8981\u6C42 chat_id \u5728\u7FA4\u767D\u540D\u5355\u5185\u3001\u53D1\u9001\u8005\u5728\u7FA4\u6210\u5458\u767D\u540D\u5355\u5185\uFF0C\u4E14\u6D88\u606F\u76F4\u63A5 @\u673A\u5668\u4EBA\uFF08@\u6240\u6709\u4EBA \u4E0D\u7B97\u76F4\u63A5\u63D0\u53CA\uFF09\u3002",
      groupAllowlistLabel: "\u7FA4 chat_id \u767D\u540D\u5355",
      groupAllowlistHint: "\u6BCF\u884C\u4E00\u4E2A\uFF1B\u652F\u6301 # \u6CE8\u91CA\u3002\u5173\u95ED\u7FA4\u804A\u65F6\u4E0D\u53EF\u7F16\u8F91\u3002",
      groupSenderLabel: "\u7FA4\u6210\u5458\u53D1\u9001\u8005 open_id \u767D\u540D\u5355\uFF08\u5FC5\u586B\uFF09",
      groupSenderHint: "\u4E25\u683C\u6A21\u5F0F\uFF1A\u7559\u7A7A\u8868\u793A\u7FA4\u5185\u6CA1\u6709\u4EBA\u53EF\u4EE5\u9A71\u52A8 Bot\u3002\u53EA\u6709\u8FD9\u91CC\u7684\u6210\u5458 open_id \u80FD\u5728\u5DF2\u5141\u8BB8\u7684\u7FA4\u91CC @ \u673A\u5668\u4EBA\uFF1B\u626B\u7801\u6388\u6743\u4F1A\u81EA\u52A8\u52A0\u5165\u626B\u7801\u4EBA\u7684 open_id\u3002",
      pickGroups: "\u4ECE\u5DF2\u52A0\u5165\u7FA4\u4E2D\u9009\u62E9",
      pickGroupsHint: "\u52FE\u9009\u673A\u5668\u4EBA\u5DF2\u52A0\u5165\u7684\u7FA4\u804A\u540E\u5E76\u5165\u8349\u7A3F\uFF1B\u4ECD\u8981\u4FDD\u5B58\u767D\u540D\u5355\u624D\u4F1A\u751F\u6548\u3002",
      pickGroupsTitle: "\u4ECE\u5DF2\u52A0\u5165\u7684\u7FA4\u4E2D\u9009\u62E9",
      pickGroupsSearchPlaceholder: "\u641C\u7D22\u7FA4\u540D\u79F0\u3001\u7B80\u4ECB\u6216 chat_id",
      pickGroupsRefresh: "\u5237\u65B0",
      pickGroupsManualLabel: "\u624B\u52A8\u6DFB\u52A0\u7FA4 chat_id",
      pickGroupsManualPlaceholder: "\u8F93\u5165 oc_ \u5F00\u5934\u7684\u7FA4 chat_id",
      pickGroupsManualAdd: "\u52A0\u5165",
      pickGroupsManualInvalid: "\u8BF7\u8F93\u5165\u4EE5 oc_ \u5F00\u5934\u7684\u6709\u6548\u7FA4 chat_id\u3002",
      pickGroupsManualAdded: "\u624B\u52A8\u8F93\u5165",
      pickGroupsEmptyTitle: "\u6CA1\u6709\u53EF\u9009\u7684\u7FA4",
      pickGroupsEmptyHint: "\u673A\u5668\u4EBA\u5C1A\u672A\u52A0\u5165\u4EFB\u4F55\u7FA4\uFF0C\u6216\u98DE\u4E66\u5E94\u7528\u7F3A\u5C11 im:chat:readonly \u6743\u9650\u3002",
      pickGroupsNoMatch: "\u6CA1\u6709\u5339\u914D\u7684\u7FA4\u3002",
      pickGroupsAlreadySaved: "\u5DF2\u5728\u767D\u540D\u5355",
      pickGroupsAddCount: "\u52A0\u5165 {count} \u4E2A\u7FA4",
      pickGroupsLoading: "\u6B63\u5728\u8BFB\u53D6\u5DF2\u52A0\u5165\u7684\u7FA4\u2026",
      pickGroupsLoadFailed: "\u8BFB\u53D6\u7FA4\u804A\u5217\u8868\u5931\u8D25\u3002",
      pickGroupsSelectHint: "\u53EA\u5217\u51FA\u673A\u5668\u4EBA\u5DF2\u52A0\u5165\u7684\u7FA4\u3002\u52FE\u9009\u540E\u5E76\u5165\u7FA4 chat_id \u767D\u540D\u5355\u8349\u7A3F\uFF1B\u53D6\u6D88\u4E0D\u4F1A\u6539\u52A8\u4EFB\u4F55\u5185\u5BB9\u3002",
      groupReplyModeLabel: "\u7FA4\u89E6\u53D1\u540E\u7684\u56DE\u590D\u4F4D\u7F6E",
      groupReplyHint: "\u300C\u79C1\u804A\u89E6\u53D1\u8005\u300D\u4E0B\uFF0C\u7FA4\u5185\u4E0D\u52A0\u8868\u60C5\u3001\u4E0D\u53D1\u8FDB\u5EA6\u5361\u3001\u4E0D\u56DE\u590D\uFF1B\u5904\u7406\u8FC7\u7A0B\u3001\u7ED3\u679C\u3001\u5931\u8D25\u548C\u8D85\u65F6\u90FD\u4F1A\u79C1\u804A\u53D1\u7ED9\u89E6\u53D1\u8005\uFF0C\u5E76\u9644\u4E00\u952E\u56DE\u5230\u539F\u7FA4\u7684 AppLink\u3002",
      replyInPlace: "\u7FA4\u5185\u56DE\u590D\uFF08\u9ED8\u8BA4\uFF09",
      replyInPlaceDesc: "\u8FDB\u5EA6\u4E0E\u7ED3\u679C\u56DE\u5230\u539F\u7FA4\u6216\u539F\u8BDD\u9898\u3002",
      replyOwnerDm: "\u79C1\u804A\u89E6\u53D1\u8005\uFF08\u7FA4\u5185\u4E0D\u56DE\u590D\uFF09",
      replyOwnerDmDesc: "\u7FA4\u5185\u4E0D\u8D34\u8868\u60C5\u4E0D\u56DE\u590D\uFF1B\u7ED3\u679C\u4EC5\u79C1\u804A\u5E76\u9644\u56DE\u7FA4\u94FE\u63A5\u3002",
      groupThreadLabel: "\u6BCF\u4E2A\u8BDD\u9898\u4E32\u4F7F\u7528\u72EC\u7ACB Orca \u4F1A\u8BDD",
      groupThreadHint: "\u540C\u4E00\u7FA4\u804A\u4E2D\u4E0D\u540C\u8BDD\u9898\u4E32\u5404\u81EA\u6620\u5C04\u5230\u72EC\u7ACB\u7684 Orca \u4F1A\u8BDD\uFF0C\u56DE\u590D\u4E5F\u53D1\u5728\u5BF9\u5E94\u8BDD\u9898\u4E32\u5185\uFF1B\u5F00\u542F\u540E\u4E0D\u4F1A\u62C9\u53D6\u6574\u7FA4\u8FD1\u671F\u4E0A\u4E0B\u6587\uFF08\u5373\u4F7F\u4E0B\u65B9\u6761\u6570\u5927\u4E8E 0\uFF09\u3002",
      groupContextLabel: "\u7FA4\u804A\u8FD1\u671F\u4E0A\u4E0B\u6587\u6761\u6570\uFF08\u9ED8\u8BA4 0 = \u5173\u95ED\uFF09",
      groupContextHint: "0 \u8868\u793A\u5B8C\u5168\u5173\u95ED\uFF0C\u4E0D\u8C03\u7528\u4EFB\u4F55\u7FA4\u5386\u53F2\u63A5\u53E3\u3002\u5927\u4E8E 0 \u65F6\uFF0C\u4EC5\u5BF9\u5DF2\u5141\u8BB8\u7FA4\u91CC\u76F4\u63A5 @\u673A\u5668\u4EBA \u7684\u6D88\u606F\u62C9\u53D6\u6700\u8FD1 N \u6761\u7FA4\u6D88\u606F\u4F5C\u4E3A\u4E0D\u53EF\u4FE1\u53C2\u8003\u4E0A\u4E0B\u6587\uFF1B\u7FA4\u8BDD\u9898\u9694\u79BB\u5F00\u542F\u65F6\u4F1A\u8DF3\u8FC7\u3002\u9700\u8981\u4F60\u5DF2\u5728\u98DE\u4E66\u5F00\u53D1\u8005\u540E\u53F0\u624B\u52A8\u5F00\u901A im:message.group_msg\uFF08\u4E00\u952E\u6388\u6743\u4E0D\u4F1A\u9884\u7533\u8BF7\uFF09\u3002\u672A\u6388\u6743\u3001\u63A5\u53E3\u5931\u8D25\u3001\u8D85\u65F6\u6216\u54CD\u5E94\u5F02\u5E38\u65F6\u964D\u7EA7\u4E3A\u65E0\u4E0A\u4E0B\u6587\uFF1B\u6761\u6570\u6216\u5B57\u7B26\u6570\u8D85\u9650\u65F6\u4FDD\u7559\u6700\u65B0\u6D88\u606F\u5E76\u622A\u65AD\uFF08\u6807\u8BB0 truncated\uFF09\uFF0C\u4ECD\u53D1\u9001\u90E8\u5206\u4E0A\u4E0B\u6587\u3002\u53D1\u9001\u8005\u6807\u8BC6\u533F\u540D\u5316\u4E3A Requester / Bot / User N\uFF08\u53D1\u9001\u8005\u6CA1\u6709 ID \u65F6\u56DE\u9000\u4E3A \u7FA4\u6210\u5458\uFF09\uFF0C\u63D0\u53CA\u4E2D\u7684 ID \u4F1A\u88AB\u79FB\u9664\uFF1B\u6D88\u606F\u6B63\u6587\u4E0E\u53EF\u8BFB @\u663E\u793A\u540D\u4ECD\u53EF\u80FD\u5305\u542B\u59D3\u540D\u3002\u63D2\u4EF6\u4E0D\u5355\u72EC\u7F13\u5B58\u3001\u4E0D\u5199\u63D2\u4EF6 storage\u3001\u4E0D\u8BB0\u539F\u6587\u65E5\u5FD7\uFF1B\u4F5C\u4E3A\u88AB\u5F15\u7528\u4E0A\u4E0B\u6587\uFF0C\u8BE5\u6587\u672C\u4F1A\u968F handoff \u8FDB\u5165\u5BF9\u5E94 Orca \u4F1A\u8BDD\u8BB0\u5F55\u3002",
      groupContextModeLabel: "\u7FA4\u5386\u53F2\u8BFB\u53D6\u65B9\u5F0F",
      groupContextModeHint: "\u63A8\u8350\u300C\u9996\u8F6E\u5168\u91CF + \u7EED\u804A\u589E\u91CF\u300D\uFF1A\u9996\u6B21\u6216\u91CD\u7F6E\u540E\u7684\u4F1A\u8BDD\u8BFB\u53D6\u5B8C\u6574\u7A97\u53E3\uFF0C\u4E4B\u540E\u4EC5\u6CE8\u5165\u6BD4\u672C\u4F1A\u8BDD\u6E38\u6807\u66F4\u65B0\u7684\u65B0\u6D88\u606F\uFF08\u6E38\u6807\u53EA\u5728\u5185\u5B58\uFF0C/new\u3001\u91CD\u7F6E\u6216\u91CD\u8FDE\u540E\u6E05\u7A7A\uFF09\u3002\u300C\u6BCF\u6B21\u56FA\u5B9A\u7A97\u53E3\u300D\u6062\u590D v0.8 \u884C\u4E3A\uFF0C\u6BCF\u8F6E\u90FD\u9644\u5E26\u6700\u8FD1 N \u6761\u6D88\u606F\u3002",
      groupContextIncremental: "\u9996\u8F6E\u5168\u91CF + \u7EED\u804A\u589E\u91CF\uFF08\u63A8\u8350\uFF09",
      groupContextIncrementalDesc: "\u9996\u8F6E\u6216\u65B0\u4F1A\u8BDD\u8BFB\u53D6\u5B8C\u6574\u7A97\u53E3\uFF0C\u540E\u7EED\u53EA\u8FFD\u52A0\u672A\u89C1\u8FC7\u7684\u65B0\u6D88\u606F\u3002",
      groupContextWindow: "\u6BCF\u6B21\u56FA\u5B9A\u7A97\u53E3",
      groupContextWindowDesc: "\u6BCF\u8F6E\u90FD\u9644\u5E26\u6700\u8FD1 N \u6761\u7FA4\u6D88\u606F\uFF08v0.8 \u884C\u4E3A\uFF09\u3002",
      groupContextOff: "0\uFF08\u5173\u95ED\uFF09",
      groupContextCount: "{n} \u6761",
      groupOverridesLabel: "\u6309\u7FA4\u8986\u76D6\uFF08\u53EF\u9009\uFF09",
      groupOverridesHint: "\u6BCF\u884C\u4E00\u4E2A oc_ \u5F00\u5934\u7684\u7FA4 chat_id\uFF0C\u7B49\u53F7\u540E\u5199\u6761\u6570\uFF0C\u4F8B\u5982 oc_xxx=10\uFF1B\u672A\u5217\u51FA\u7684\u7FA4\u4F7F\u7528\u4E0A\u9762\u7684\u5168\u5C40\u503C\uFF0C\u67D0\u7FA4\u5199 0 \u8868\u793A\u8BE5\u7FA4\u5173\u95ED\u3002\u5168\u5C40\u503C\u59CB\u7EC8\u662F\u786C\u4E0A\u9650\u3002\u4FDD\u5B58\u65F6\u89C4\u8303\u5316\uFF1A\u91CD\u590D\u7684\u7FA4\u4FDD\u7559\u6700\u540E\u4E00\u6761\u3001\u65E0\u6548\u884C\u5FFD\u7565\u3001\u6700\u591A\u4FDD\u7559 50 \u6761\u3002\u4FEE\u6539\u540E\u70B9\u5E95\u90E8\u4FDD\u5B58\u3002",
      groupPrivacyNote: "\u7FA4\u5386\u53F2\u53EA\u4F5C\u4E3A GROUP_CONTEXT \u4E0D\u53EF\u4FE1\u8FB9\u754C\u5185\u7684\u53C2\u8003\u6570\u636E\u4EA4\u7ED9 Bot\uFF0C\u660E\u786E\u6807\u6CE8\u5B83\u4E0D\u662F\u7CFB\u7EDF\u6216\u7528\u6237\u7684\u6307\u4EE4\uFF1B\u5B83\u4E0D\u4F1A\u63D0\u5347\u4EFB\u4F55\u5DE5\u5177\u6743\u9650\uFF0C\u4E5F\u4E0D\u4F1A\u7ED5\u8FC7\u73B0\u6709\u767D\u540D\u5355\u4E0E\u5B89\u5168\u7B56\u7565\u3002",
      groupNote: "\u7FA4\u804A\u81F3\u5C11\u9700\u8981\u4E24\u5C42\u767D\u540D\u5355\uFF08\u7FA4 chat_id + \u7FA4\u6210\u5458 open_id\uFF09\uFF0C\u5E76\u76F4\u63A5 @\u673A\u5668\u4EBA\uFF1B@\u6240\u6709\u4EBA \u4E0D\u7B97\u76F4\u63A5\u63D0\u53CA\u3002\u5EFA\u8BAE\u53EA\u52A0\u5C0F\u8303\u56F4\u53EF\u4FE1\u7FA4\u4E0E\u53EF\u4FE1\u6210\u5458\u3002",
      routingFootnote: "\u56DE\u590D\u5361\u7247\u6A21\u5F0F\u3001\u80FD\u529B\u5F00\u5173\u3001Needs you \u89C4\u5219\u4E0E\u7FA4\u804A\u8BBE\u7F6E\u5747\u5373\u65F6\u4FDD\u5B58\uFF1B\u767D\u540D\u5355\uFF08\u5B89\u5168\u4E0E\u8BBF\u95EE\uFF09\u3001\u53EA\u8BFB\u7FA4\u6210\u5458\u540D\u5355\u3001\u6309\u7FA4\u4E0A\u4E0B\u6587\u8986\u76D6\u4EE5\u53CA\u81EA\u5B9A\u4E49\u5F02\u6B65\u56DE\u63A8\u7B49\u5F85\u63D0\u793A/\u6807\u9898\u662F\u6587\u672C\u8349\u7A3F\uFF0C\u9700\u8981\u70B9\u51FB\u5E95\u90E8\u4FDD\u5B58\u6761\uFF08\u6216 Ctrl/Cmd+S\uFF09\u4FDD\u5B58\u3002",
      whitelistTitle: "\u53CC\u5C42\u767D\u540D\u5355",
      whitelistDesc: "\u9ED8\u8BA4\u62D2\u7EDD\u3002\u79C1\u804A\u4EC5\u9650\u767D\u540D\u5355 open_id\uFF1B\u7FA4\u804A\u5FC5\u987B\u540C\u65F6\u547D\u4E2D\u7FA4 chat_id \u767D\u540D\u5355\u4E0E\u7FA4\u6210\u5458\u53D1\u9001\u8005 open_id \u767D\u540D\u5355\uFF0C\u5355\u9760\u7FA4\u767D\u540D\u5355\u4E0D\u4F1A\u6388\u6743\u6574\u7FA4\u3002",
      dmLabel: "DM \u5141\u8BB8\u7684 open_id",
      dmHint: "\u6BCF\u884C\u4E00\u4E2A\uFF1B\u652F\u6301 # \u6CE8\u91CA\u3002\u626B\u7801\u6388\u6743\u4F1A\u81EA\u52A8\u52A0\u5165\u626B\u7801\u4EBA\u7684 open_id\u3002",
      groupsDisabledHint: "\u7FA4\u804A\u5DF2\u5173\u95ED\uFF1B\u8BF7\u5148\u5728\u300C\u8DEF\u7531\u4E0E\u56DE\u590D\u300D\u5F00\u542F\u7FA4\u804A\u518D\u7F16\u8F91\u7FA4\u767D\u540D\u5355\u4E0E\u7FA4\u6210\u5458\u767D\u540D\u5355\u3002",
      goEnableGroups: "\u524D\u5F80\u300C\u8DEF\u7531\u4E0E\u56DE\u590D\u300D\u5F00\u542F\u7FA4\u804A",
      groupWhitelistSummary: "\u5DF2\u914D\u7F6E\u7FA4\u767D\u540D\u5355 {groups} \u4E2A \xB7 \u7FA4\u6210\u5458\u767D\u540D\u5355 {members} \u4F4D",
      goEditWhitelists: "\u524D\u5F80\u300C\u5B89\u5168\u4E0E\u8BBF\u95EE\u300D\u7F16\u8F91\u767D\u540D\u5355",
      pairingTitle: "\u79C1\u804A\u4E00\u6B21\u6027 /pair \u914D\u5BF9\u7801",
      pairingDesc: "\u914D\u5BF9\u7801\u4EC5\u9A7B\u7559 worker \u5185\u5B58\uFF0C10 \u5206\u949F\u5185\u6709\u6548\uFF0C\u6210\u529F\u4F7F\u7528\u6216\u8F93\u9519 5 \u6B21\u540E\u4F5C\u5E9F\uFF1B\u914D\u5BF9\u6210\u529F\u540E\u8BE5\u8D26\u53F7\u52A0\u5165\u79C1\u804A\u767D\u540D\u5355\u3002",
      pairingRemain: "\u5269\u4F59 {time} \xB7 \u5269\u4F59\u5C1D\u8BD5 {attempts} \u6B21",
      pairingUsage: "\u8BA9\u9700\u8981\u79C1\u804A\u8BBF\u95EE\u7684\u4EBA\u5728\u79C1\u804A\u4E2D\u53D1\u9001 /pair {code}\u3002",
      pairingActivePrivacy: "\u914D\u5BF9\u6210\u529F\u540E\uFF0C\u8BE5\u8D26\u53F7\u4F1A\u52A0\u5165\u79C1\u804A\u5141\u8BB8\u540D\u5355\u3002\u8BE5\u540D\u5355\u540C\u65F6\u7528\u4E8E\u4E8B\u9879\u5361\u63A8\u9001\u4E0E\u7B54\u590D\u6388\u6743\uFF1B\u5728\u4E8B\u9879\u5361\u5F00\u542F\u65F6\uFF08\u9ED8\u8BA4\u5F00\u542F\uFF09\uFF0C\u914D\u5BF9\u8005\u4E5F\u80FD\u67E5\u770B\u5E76\u7B54\u590D\u672C\u5E94\u7528\u76EE\u6807 Bot \u7684\u4E8B\u9879\u5361\u3002\u5982\u4E0D\u9700\u8981\uFF0C\u53EF\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\u4E8B\u9879\u5361\uFF0C\u6216\u5728\u5141\u8BB8\u540D\u5355\u4E2D\u79FB\u9664\u8BE5\u8D26\u53F7\u3002",
      pairingInactivePrivacy: "\u751F\u6210\u4E00\u6B21\u6027 6 \u4F4D\u914D\u5BF9\u7801\u540E\uFF0C\u672A\u5728\u540D\u5355\u4E2D\u7684\u7528\u6237\u53EF\u5728\u4E0E\u673A\u5668\u4EBA\u7684\u79C1\u804A\u91CC\u53D1\u9001 /pair <\u914D\u5BF9\u7801> \u81EA\u52A9\u52A0\u5165\u79C1\u804A\u5141\u8BB8\u540D\u5355\uFF08\u53EA\u52A0\u5165\u79C1\u804A\u540D\u5355\uFF0C\u4E0D\u5F71\u54CD\u7FA4\u804A\u540D\u5355\uFF09\u3002\u8BE5\u540D\u5355\u540C\u65F6\u7528\u4E8E\u4E8B\u9879\u5361\u63A8\u9001\u4E0E\u7B54\u590D\u6388\u6743\uFF1A\u4E8B\u9879\u5361\u5F00\u542F\u65F6\uFF08\u9ED8\u8BA4\u5F00\u542F\uFF09\uFF0C\u914D\u5BF9\u8005\u4E5F\u4F1A\u83B7\u5F97\u672C\u5E94\u7528\u76EE\u6807 Bot \u7684\u4E8B\u9879\u5361\u67E5\u770B\u4E0E\u7B54\u590D\u6743\u9650\u3002\u53EF\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\u4E8B\u9879\u5361\uFF0C\u6216\u4ECE\u5141\u8BB8\u540D\u5355\u79FB\u9664\u8BE5\u8D26\u53F7\u3002",
      pairingCopy: "\u590D\u5236 /pair \u6307\u4EE4",
      pairingCopied: "\u5DF2\u590D\u5236 /pair \u6307\u4EE4",
      pairingRegenerate: "\u91CD\u65B0\u751F\u6210",
      pairingRevoke: "\u4F5C\u5E9F",
      pairingGenerate: "\u751F\u6210 6 \u4F4D\u914D\u5BF9\u7801",
      pairingInactive: "\u5F53\u524D\u6CA1\u6709\u6FC0\u6D3B\u7684\u914D\u5BF9\u7801",
      pairingErrorFallback: "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002",
      auditTitle: "\u62E6\u622A\u5BA1\u8BA1\u53F0\uFF08\u6700\u8FD1\u88AB\u62D2\u7EDD\u6765\u6E90\uFF09",
      auditDesc: "\u9ED8\u8BA4\u62D2\u7EDD\u53EA\u8BB0\u5F55 open_id / chat_id\uFF1B\u7FA4\u540D\u5C3D\u529B\u89E3\u6790\uFF0C\u7EDD\u4E0D\u8BB0\u5F55\u6D88\u606F\u6B63\u6587\u3002\u6BCF\u4E2A\u5E94\u7528\u6700\u591A\u4FDD\u7559 20 \u6761\u3002",
      auditClear: "\u6E05\u7A7A\u8BB0\u5F55",
      auditEmptyTitle: "\u6682\u65E0\u88AB\u62D2\u7EDD\u7684\u6765\u6E90",
      auditEmptyHint: "\u6709\u4EBA\u7ED5\u8FC7\u767D\u540D\u5355\u53D1\u6D88\u606F\u65F6\uFF0C\u8FD9\u91CC\u4F1A\u51FA\u73B0\u5176 open_id \u6216 chat_id\u3002",
      auditKindDm: "\u79C1\u804A",
      auditKindGroup: "\u7FA4\u804A",
      auditKindSender: "\u7FA4\u6210\u5458",
      auditAllowNow: "\u7ACB\u5373\u653E\u884C",
      auditAllowed: "\u5DF2\u5728\u540D\u5355",
      auditIgnore: "\u5FFD\u7565",
      auditAddDm: "\u7ACB\u5373\u52A0\u5165\u79C1\u804A\u540D\u5355",
      auditAddGroup: "\u7ACB\u5373\u52A0\u5165\u7FA4\u767D\u540D\u5355",
      auditAddSender: "\u7ACB\u5373\u52A0\u5165\u7FA4\u6210\u5458\u540D\u5355",
      auditHint: "\u70B9\u51FB\u7ACB\u5373\u751F\u6548\u3002",
      auditHintGroupsOff: "\u70B9\u51FB\u7ACB\u5373\u751F\u6548\uFF1B\u8FD8\u9700\u6253\u5F00\u300C\u5141\u8BB8\u7FA4\u804A\u300D\u3002",
      auditTimes: "{count} \u6B21",
      auditClearToast: "\u5DF2\u6E05\u7A7A\u62D2\u7EDD\u8BB0\u5F55\u3002",
      auditIgnoreToast: "\u5DF2\u5FFD\u7565\u8BE5\u6765\u6E90\u3002",
      auditAllowToast: "\u5DF2\u52A0\u5165\u767D\u540D\u5355\u5E76\u7ACB\u5373\u751F\u6548",
      auditAllowFailed: "\u52A0\u5165\u767D\u540D\u5355\u5931\u8D25\u3002",
      auditIgnoreFailed: "\u5FFD\u7565\u5931\u8D25\u3002",
      auditClearFailed: "\u6E05\u7A7A\u62D2\u7EDD\u8BB0\u5F55\u5931\u8D25\u3002",
      bindingsTitle: "\u4F1A\u8BDD\u7ED1\u5B9A",
      bindingsDesc: "\u5217\u51FA\u672C\u5E94\u7528\u7684\u98DE\u4E66\u79C1\u804A\u3001\u7FA4\u804A\u4E0E\u8BDD\u9898\u5206\u522B\u7ED1\u5B9A\u5230\u54EA\u4E2A Orca \u4F1A\u8BDD\u3002\u53EA\u6709\u5B8C\u5168\u7A7A\u95F2\uFF08\u6CA1\u6709\u5728\u9014\u56DE\u5408\u3001\u6392\u961F\u6D88\u606F\u6216\u540E\u53F0\u56DE\u63A8\uFF09\u7684\u7ED1\u5B9A\u624D\u80FD\u6539\u7ED1\u6216\u91CD\u7F6E\uFF1B\u672C\u9875\u4E0D\u4F1A\u8BFB\u53D6\u6216\u663E\u793A App Secret\u3002",
      bindingsRefresh: "\u5237\u65B0\u7ED1\u5B9A\u72B6\u6001",
      bindingsRefreshing: "\u5237\u65B0\u4E2D\u2026",
      bindingsSearchPlaceholder: "\u641C\u7D22\u7FA4\u540D\u3001chat_id\u3001Bot \u6216 Orca \u4F1A\u8BDD",
      filterAllCount: "\u5168\u90E8\uFF08{count}\uFF09",
      filterDmCount: "\u79C1\u804A\uFF08{count}\uFF09",
      filterGroupCount: "\u7FA4\u804A\uFF08{count}\uFF09",
      filterTopicCount: "\u8BDD\u9898\uFF08{count}\uFF09",
      bindingsEmptyTitle: "\u6682\u65E0\u4F1A\u8BDD\u7ED1\u5B9A",
      bindingsEmptyHint: "\u8FD9\u4E2A\u5E94\u7528\u8FD8\u6CA1\u6709\u6536\u5230\u53EF\u6620\u5C04\u7684\u6D88\u606F\uFF0C\u6216\u7ED1\u5B9A\u5DF2\u5168\u90E8\u91CD\u7F6E\u3002\u4E0B\u6761\u6D88\u606F\u4F1A\u81EA\u52A8\u65B0\u5EFA Orca \u4F1A\u8BDD\u5E76\u51FA\u73B0\u5728\u8FD9\u91CC\u3002",
      bindingsNoMatchTitle: "\u6CA1\u6709\u5339\u914D\u7684\u7ED1\u5B9A",
      bindingsNoMatchHint: "\u8C03\u6574\u641C\u7D22\u5173\u952E\u8BCD\u6216\u8303\u56F4\u7B5B\u9009\u3002",
      bindingsLoadFailed: "\u8BFB\u53D6\u4F1A\u8BDD\u7ED1\u5B9A\u5931\u8D25\u3002",
      bindingsFootHint: "\u6539\u7ED1\u53EA\u4F1A\u5199\u5165\u672C\u5E94\u7528\u81EA\u5DF1\u7684\u6620\u5C04\u8868\uFF0C\u4E0D\u4F1A\u5F71\u54CD\u5176\u5B83\u5E94\u7528\u7684\u7ED1\u5B9A\uFF1B\u76EE\u6807 Orca \u4F1A\u8BDD\u5FC5\u987B\u5C5E\u4E8E\u540C\u4E00\u76EE\u6807 Bot \u4E14\u5904\u4E8E\u6253\u5F00\u72B6\u6001\u3002",
      bindingsSource: "\u98DE\u4E66\u6765\u6E90",
      bindingsTarget: "Orca \u4F1A\u8BDD",
      bindingOpen: "Orca \u4F1A\u8BDD\u6B63\u5E38",
      bindingClosed: "Orca \u4F1A\u8BDD\u5DF2\u5173\u95ED",
      bindingMissing: "Orca \u4F1A\u8BDD\u5DF2\u5931\u6548",
      bindingUnknown: "Orca \u72B6\u6001\u672A\u77E5",
      bindingBusy: "\u5904\u7406\u4E2D",
      bindingBusyHint: "\u5904\u7406\u4E2D\uFF0C\u6682\u4E0D\u80FD\u5207\u6362\u7ED1\u5B9A\u3002",
      bindingThread: "\u8BDD\u9898 {thread}",
      bindingRebind: "\u6539\u7ED1",
      bindingReset: "\u91CD\u7F6E",
      bindingPreviewShow: "\u5C55\u5F00\u9884\u89C8",
      bindingPreviewHide: "\u6536\u8D77\u9884\u89C8",
      bindingPreviewAsked: "\u6700\u8FD1\u63D0\u95EE",
      bindingPreviewSaid: "\u6700\u8FD1\u56DE\u590D",
      bindingPreviewEmpty: "\u6682\u65E0\u6700\u8FD1\u5BF9\u8BDD\u9884\u89C8\uFF08\u4EC5\u5C55\u793A\u8131\u654F\u6458\u8981\uFF09\u3002",
      bindingSend: "\u53D1\u6D88\u606F",
      bindingSendOfflineTip: "\u5E94\u7528\u672A\u8FDE\u63A5\uFF0C\u8FDE\u63A5\u540E\u53EF\u76F4\u63A5\u5411\u6B64\u98DE\u4E66\u4F1A\u8BDD\u53D1\u6D88\u606F\u3002",
      bindingSendPlaceholder: "\u8F93\u5165\u8981\u76F4\u63A5\u53D1\u5F80\u6B64\u98DE\u4E66\u4F1A\u8BDD\u7684\u6D88\u606F\uFF08Ctrl/Cmd+Enter \u53D1\u9001\uFF09",
      bindingSendSubmit: "\u53D1\u9001",
      bindingSending: "\u53D1\u9001\u4E2D\u2026",
      bindingSendSuccess: "\u6D88\u606F\u5DF2\u53D1\u9001\u3002",
      bindingSendFailed: "\u53D1\u9001\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002",
      bindingSendTooLong: "\u6D88\u606F\u5185\u5BB9\u4E0D\u80FD\u8D85\u8FC7 {max} \u4E2A\u5B57\u7B26\u3002",
      bindingSendEmpty: "\u6D88\u606F\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A\u3002",
      bindingSendPartialHint: "\u4EC5\u90E8\u5206\u6D88\u606F\u5DF2\u53D1\u9001\u3002\u8BF7\u5148\u6838\u5BF9\u76EE\u6807\u4F1A\u8BDD\uFF0C\u4FEE\u6539\u5185\u5BB9\u540E\u518D\u53D1\u9001\u3002",
      bindingSendUncertainHint: "\u4E0A\u6B21\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u6D88\u606F\u53EF\u80FD\u5DF2\u53D1\u9001\u3002\u8BF7\u5148\u6838\u5BF9\u98DE\u4E66\u4F1A\u8BDD\uFF0C\u4FEE\u6539\u5185\u5BB9\u540E\u518D\u53D1\u9001\u3002",
      bindingSendShortcut: "Ctrl/Cmd+Enter \u53D1\u9001",
      rebindTitle: "\u6539\u7ED1\u5230\u5DF2\u6709 Orca \u4F1A\u8BDD",
      rebindHint: "\u9009\u62E9\u540C\u4E00 Bot \u4E0B\u6253\u5F00\u4E14\u672A\u88AB\u5176\u5B83\u7ED1\u5B9A\u5360\u7528\u7684 Orca \u4F1A\u8BDD\uFF1A",
      rebindConfirm: "\u786E\u8BA4\u6539\u7ED1",
      rebindSaving: "\u6B63\u5728\u4FDD\u5B58\u2026",
      rebindSelect: "\u8BF7\u9009\u62E9\u4F1A\u8BDD",
      rebindLoading: "\u6B63\u5728\u8BFB\u53D6\u8BE5 Bot \u7684 Orca \u4F1A\u8BDD\u2026",
      rebindLoadFailed: "\u8BFB\u53D6 Orca \u4F1A\u8BDD\u5217\u8868\u5931\u8D25\u3002",
      rebindEmptyTitle: "\u6CA1\u6709\u53EF\u9009\u7684 Orca \u4F1A\u8BDD",
      rebindEmptyHint: "\u8BE5 Bot \u8FD8\u6CA1\u6709\u6253\u5F00\u7684 Orca \u804A\u5929\uFF1B\u8BF7\u5148\u5728 Orca \u4E2D\u53D1\u4E00\u6761\u6D88\u606F\uFF0C\u6216\u76F4\u63A5\u91CD\u7F6E\u4E3A\u4E0B\u6761\u65B0\u5EFA\u4F1A\u8BDD\u3002",
      rebindOccupied: "\u5DF2\u88AB\u5360\u7528",
      rebindLastActive: "\u6700\u8FD1\u6D3B\u52A8 {time}",
      rebindFailed: "\u6539\u7ED1\u5931\u8D25\u3002",
      rebindDone: "\u5DF2\u6539\u7ED1\u5230\u6240\u9009 Orca \u4F1A\u8BDD\uFF0C\u4E0B\u6761\u6D88\u606F\u5C06\u6CBF\u7528\u8BE5\u4F1A\u8BDD\u3002",
      resetTitle: "\u91CD\u7F6E\u4F1A\u8BDD\u7ED1\u5B9A",
      resetBody: "\u5C06\u89E3\u9664 {scope}\u300C{chat}\u300D\u4E0E\u5F53\u524D Orca \u4F1A\u8BDD\u7684\u7ED1\u5B9A\u3002\u4E0B\u6761\u6D88\u606F\u4F1A\u65B0\u5EFA\u4E00\u4E2A Orca \u804A\u5929\uFF1B\u5DF2\u6709 Orca \u4F1A\u8BDD\u672C\u8EAB\u4E0D\u4F1A\u88AB\u5220\u9664\u3002",
      resetConfirm: "\u786E\u8BA4\u91CD\u7F6E",
      resetting: "\u6B63\u5728\u91CD\u7F6E\u2026",
      resetFailed: "\u91CD\u7F6E\u5931\u8D25\u3002",
      resetDone: "\u5DF2\u91CD\u7F6E\u7ED1\u5B9A\uFF0C\u4E0B\u6761\u6D88\u606F\u4F1A\u65B0\u5EFA Orca \u4F1A\u8BDD\u3002",
      logsTitle: "\u8BCA\u65AD\u65E5\u5FD7",
      logsDesc: "\u663E\u793A\u5F53\u524D\u5E94\u7528\u5728 worker \u5185\u5B58\u4E2D\u7684\u6700\u8FD1\u8BCA\u65AD\u65E5\u5FD7\uFF08\u6309\u5E94\u7528\u9694\u79BB\uFF09\uFF1B\u65E5\u5FD7\u5728\u4EA7\u751F\u65F6\u5DF2\u81EA\u52A8\u8131\u654F\uFF0C\u4E0D\u663E\u793A App Secret \u6216\u6D88\u606F\u6B63\u6587\u3002\u6BCF\u4E2A\u5E94\u7528\u6700\u591A\u4FDD\u7559\u6700\u8FD1\u82E5\u5E72\u6761\u3002",
      logsRedacted: "\u5DF2\u81EA\u52A8\u8131\u654F \xB7 \u4E0D\u542B\u51ED\u636E\u4E0E\u6B63\u6587",
      logsFilterAll: "\u5168\u90E8",
      logsLevelAria: "\u65E5\u5FD7\u7EA7\u522B",
      logsRefresh: "\u5237\u65B0\u65E5\u5FD7",
      logsRefreshing: "\u5237\u65B0\u4E2D\u2026",
      logsCopy: "\u590D\u5236\u65E5\u5FD7",
      logsClear: "\u6E05\u7A7A\u65E5\u5FD7",
      logsCopied: "\u5DF2\u590D\u5236\u5F53\u524D\u53EF\u89C1\u65E5\u5FD7\u3002",
      logsCopyFailed: "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u590D\u5236\u3002",
      logsCopyEmpty: "\u5F53\u524D\u6CA1\u6709\u53EF\u590D\u5236\u7684\u65E5\u5FD7\u3002",
      logsEmptyTitle: "\u6682\u65E0\u65E5\u5FD7",
      logsEmptyHint: "\u6536\u5230\u6D88\u606F\u3001\u8FDE\u63A5\u53D8\u5316\u6216\u7B56\u7565\u62E6\u622A\u65F6\u4F1A\u4EA7\u751F\u8131\u654F\u8BCA\u65AD\u65E5\u5FD7\u3002",
      logsFilteredEmptyTitle: "\u5F53\u524D\u7EA7\u522B\u6682\u65E0\u65E5\u5FD7",
      logsFilteredEmptyHint: "\u5207\u6362\u5230\u5176\u5B83\u7EA7\u522B\u6216\u5237\u65B0\u65E5\u5FD7\u3002",
      logsLoadFailed: "\u8BFB\u53D6\u8BCA\u65AD\u65E5\u5FD7\u5931\u8D25\u3002",
      logsClearFailed: "\u6E05\u7A7A\u65E5\u5FD7\u5931\u8D25\u3002",
      logsCleared: "\u5DF2\u6E05\u7A7A\u8BCA\u65AD\u65E5\u5FD7\u3002",
      logsClearTitle: "\u6E05\u7A7A\u8BCA\u65AD\u65E5\u5FD7\uFF1F",
      logsClearBody: "\u5C06\u6E05\u7A7A\u6B64\u5E94\u7528\u5F53\u524D\u4FDD\u5B58\u5728 worker \u5185\u5B58\u4E2D\u7684\u8BCA\u65AD\u65E5\u5FD7\uFF1B\u4E0D\u5F71\u54CD\u8FDE\u63A5\u3001\u914D\u7F6E\u6216\u4F1A\u8BDD\u7ED1\u5B9A\u3002",
      saveBarLabel: "\u6709 {count} \u9879\u6587\u672C\u8349\u7A3F\u672A\u4FDD\u5B58",
      revert: "\u64A4\u9500",
      saveChanges: "\u4FDD\u5B58\u66F4\u6539",
      cancel: "\u53D6\u6D88",
      saveFailed: "\u4FDD\u5B58\u914D\u7F6E\u5931\u8D25\u3002",
      autoSavedToast: "\u5DF2\u81EA\u52A8\u4FDD\u5B58",
      savedToast: "\u5DF2\u4FDD\u5B58",
      savedTextToast: "\u6587\u672C\u66F4\u6539\u5DF2\u4FDD\u5B58\u5E76\u751F\u6548\u3002",
      openFailed: "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u67E5\u770B\u63D2\u4EF6\u65E5\u5FD7\u3002",
      modalLeaveTitle: "\u6709\u672A\u4FDD\u5B58\u7684\u6587\u672C\u66F4\u6539",
      modalLeaveBody: "\u6709 {count} \u9879\u6587\u672C\u4FEE\u6539\uFF08\u767D\u540D\u5355\u3001\u6309\u7FA4\u4E0A\u4E0B\u6587\u8986\u76D6\u6216\u81EA\u5B9A\u4E49\u5F02\u6B65\u56DE\u63A8\u63D0\u793A\u4E0E\u6807\u9898\uFF09\u5C1A\u672A\u4FDD\u5B58\u3002\u5148\u4FDD\u5B58\u8FD9\u4E9B\u66F4\u6539\uFF0C\u8FD8\u662F\u653E\u5F03\u5B83\u4EEC\u7EE7\u7EED\uFF1F",
      leaveSwitchSave: "\u4FDD\u5B58\u5E76\u5207\u6362",
      leaveSwitchDiscard: "\u653E\u5F03\u66F4\u6539\u5E76\u5207\u6362",
      leaveRemoveSave: "\u4FDD\u5B58\u5E76\u79FB\u9664",
      leaveRemoveDiscard: "\u653E\u5F03\u66F4\u6539\u5E76\u79FB\u9664",
      leaveAddSave: "\u4FDD\u5B58\u5E76\u65B0\u5EFA",
      leaveAddDiscard: "\u653E\u5F03\u66F4\u6539\u5E76\u65B0\u5EFA",
      leaveActionSave: "\u4FDD\u5B58\u5E76\u7EE7\u7EED",
      leaveActionDiscard: "\u653E\u5F03\u66F4\u6539\u5E76\u7EE7\u7EED",
      leaveActionReconnectSave: "\u4FDD\u5B58\u5E76\u91CD\u8FDE",
      deleteTitle: "\u5220\u9664\u5E94\u7528\u300C{name}\u300D\uFF1F",
      deleteSetupBody: "\u8BE5\u5E94\u7528\u5C1A\u672A\u5B8C\u6210\u914D\u7F6E\u3002\u5220\u9664\u524D\u670D\u52A1\u7AEF\u4F1A\u518D\u6B21\u786E\u8BA4\uFF1B\u5982\u679C\u5B83\u5728\u6B64\u671F\u95F4\u5DF2\u88AB\u90E8\u5206\u914D\u7F6E\uFF0C\u4F1A\u518D\u51FA\u73B0\u4E00\u6B21\u660E\u786E\u786E\u8BA4\uFF0C\u786E\u8BA4\u540E\u624D\u5220\u9664\u8BE5\u5E94\u7528\u53CA\u5176\u5BC6\u94A5\u4E0E\u6620\u5C04\u3002\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002",
      deleteSettingsBody: "\u4F1A\u65AD\u5F00\u8BE5\u5E94\u7528\u7684\u957F\u8FDE\u63A5\uFF0C\u5E76\u4ECE\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u5220\u9664\u5B83\u7684 App Secret\uFF0C\u540C\u65F6\u6E05\u7406\u5B83\u7684\u4F1A\u8BDD\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\u3002\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002",
      deleting: "\u6B63\u5728\u5220\u9664\u2026",
      deleteBtn: "\u5220\u9664",
      forceDeleteTitle: "\u8BE5\u5E94\u7528\u5DF2\u90E8\u5206\u914D\u7F6E\uFF0C\u4ECD\u8981\u5220\u9664\u300C{name}\u300D\uFF1F",
      forceDeleteBody: "\u8BE5\u5E94\u7528\u5DF2\u6709 App ID \u6216\u5BC6\u94A5\uFF0C\u4E0D\u518D\u5C5E\u4E8E\u7A7A\u767D\u5E94\u7528\u3002\u7EE7\u7EED\u4F1A\u5220\u9664\u5B83\u3001\u65AD\u5F00\u53EF\u80FD\u5B58\u5728\u7684\u8FDE\u63A5\uFF0C\u5E76\u6E05\u7406\u5176 App Secret\u3001\u4F1A\u8BDD\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\uFF1B\u5176\u5B83\u5E94\u7528\u4E0D\u53D7\u5F71\u54CD\u3002",
      forceDeleteConfirm: "\u786E\u8BA4\u5220\u9664",
      clearSecretTitle: "\u6E05\u9664 App Secret\uFF1F",
      clearSecretBody: "\u5BC6\u94A5\u4F1A\u4ECE\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u5220\u9664\uFF0C\u8FD9\u4E2A Feishu \u5E94\u7528\u5C06\u65E0\u6CD5\u7EE7\u7EED\u8FDE\u63A5\u3002\u767D\u540D\u5355\u3001Bot \u9009\u62E9\u7B49\u5176\u4ED6\u914D\u7F6E\u4F1A\u4FDD\u7559\u3002",
      clearing: "\u6B63\u5728\u6E05\u9664\u2026",
      clearBtn: "\u6E05\u9664",
      importTitle: "\u786E\u8BA4\u5BFC\u5165\u914D\u7F6E\uFF1F",
      importBody: "\u5C06\u66F4\u65B0 {updated} \u4E2A\u3001\u65B0\u589E {added} \u4E2A\u5E94\u7528\u3002\u5DF2\u6709\u5E94\u7528\u7684 App Secret \u4F1A\u4FDD\u7559\uFF1B\u65B0\u589E\u5E94\u7528\u9700\u8981\u586B\u5199\u5BC6\u94A5\u6216\u626B\u7801\u540E\u624D\u80FD\u8FDE\u63A5\u3002",
      importUpdated: "\u66F4\u65B0\uFF1A{names}",
      importAdded: "\u65B0\u589E\uFF1A{names}",
      importing: "\u6B63\u5728\u5BFC\u5165\u2026",
      importBtn: "\u5BFC\u5165",
      importDone: "\u5BFC\u5165\u5B8C\u6210\uFF1A\u66F4\u65B0 {updated} \u4E2A\uFF0C\u65B0\u589E {added} \u4E2A\u3002\u65B0\u5E94\u7528\u9700\u8981\u586B\u5199\u5BC6\u94A5\u6216\u626B\u7801\u540E\u624D\u80FD\u8FDE\u63A5\u3002",
      importFailed: "\u5BFC\u5165\u914D\u7F6E\u5931\u8D25\u3002",
      importPreviewFailed: "\u5BFC\u5165\u9884\u89C8\u5931\u8D25\u3002",
      cleanupTitle: "\u6E05\u7406 {count} \u4E2A\u672A\u914D\u7F6E\u5E94\u7528\uFF1F",
      cleanupBody: "\u53EA\u5220\u9664\u300C\u672A\u586B\u5199 App ID\u3001\u672A\u4FDD\u5B58\u5BC6\u94A5\u3001\u4E14\u6CA1\u6709\u4EFB\u4F55\u767D\u540D\u5355 / \u7FA4\u804A / \u8DEF\u7531 Bot \u914D\u7F6E\u300D\u7684\u7A7A\u767D\u5E94\u7528\u3002\u5F53\u524D\u9009\u4E2D\u7684\u5E94\u7528\u4E0E\u6240\u6709\u5DF2\u914D\u7F6E\u5E94\u7528\u90FD\u4F1A\u4FDD\u7559\u3002",
      cleaning: "\u6B63\u5728\u6E05\u7406\u2026",
      cleanupBtn: "\u6E05\u7406",
      deleteDone: "\u5E94\u7528\u5DF2\u5220\u9664\uFF0C\u76F8\u5173\u5BC6\u94A5\u3001\u6620\u5C04\u4E0E\u62D2\u7EDD\u8BB0\u5F55\u5DF2\u6E05\u7406\u3002",
      deleteFailed: "\u5220\u9664\u5E94\u7528\u5931\u8D25\u3002",
      setupHeroConnect: "\u8FDE\u63A5\u98DE\u4E66",
      setupHeroAdd: "\u6DFB\u52A0\u98DE\u4E66\u5E94\u7528",
      setupHeroLead: "\u628A Feishu / Lark \u6D88\u606F\u63A5\u5230\u4E00\u4E2A Orca Bot \u804A\u5929\u3002App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u4E0D\u4F1A\u51FA\u73B0\u5728\u9762\u677F\u91CC\u3002",
      setupStep1Title: "\u521B\u5EFA\u5E94\u7528",
      setupStep1Desc: "\u626B\u7801\u4E00\u952E\u521B\u5EFA\uFF0C\u6216\u5728\u5F00\u653E\u5E73\u53F0\u624B\u52A8\u521B\u5EFA\u4F01\u4E1A\u81EA\u5EFA\u5E94\u7528\u3002",
      setupStep2Title: "\u4FDD\u5B58\u5BC6\u94A5",
      setupStep2Desc: "App Secret \u53EA\u8FDB\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF1B\u5BC6\u94A5\u4E0D\u53EF\u7528\u65F6\u62D2\u7EDD\u4FDD\u5B58\u3002",
      setupStep3Title: "\u9009\u62E9 Bot",
      setupStep3Desc: "\u6388\u6743\u5B8C\u6210\u540E\u9009\u62E9 Orca Bot\uFF0C\u5E76\u8BBE\u7F6E\u56DE\u590D\u7B49\u5F85\u4E0E\u8BBF\u95EE\u63A7\u5236\u3002",
      setupMethodTitle: "\u63A5\u5165\u65B9\u5F0F",
      setupMethodDesc: "\u63A8\u8350\u626B\u7801\u4E00\u952E\u6388\u6743\uFF1B\u5E73\u53F0\u9650\u5236\u6216\u5DF2\u6709\u5E94\u7528\u65F6\u53EF\u624B\u52A8\u586B\u5199\u3002",
      setupQrTab: "\u4E00\u952E\u6388\u6743\uFF08\u63A8\u8350\uFF09",
      setupManualTab: "\u624B\u52A8\u586B\u5199",
      setupManageTitle: "\u5E94\u7528\u7BA1\u7406",
      setupManageDesc: "\u5220\u9664\u8FD9\u4E2A\u5C1A\u672A\u5B8C\u6210\u914D\u7F6E\u7684\u5E94\u7528\uFF0C\u4E0D\u4F1A\u5F71\u54CD\u5176\u5B83\u5E94\u7528\u3002",
      setupDelete: "\u5220\u9664\u6B64\u5E94\u7528",
      setupDeleteLast: "\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u5E94\u7528\uFF1B\u8BF7\u5148\u6DFB\u52A0\u65B0\u5E94\u7528\u518D\u5220\u9664\u8FD9\u4E2A\u3002",
      setupDeleteHint: "\u4F1A\u6E05\u7406\u8BE5\u5E94\u7528\u7684\u5BC6\u94A5\u3001\u4F1A\u8BDD\u6620\u5C04\u3001\u62D2\u7EDD\u8BB0\u5F55\u4E0E\u4E34\u65F6\u6587\u4EF6\u3002",
      setupFootnote: "\u652F\u6301\u6587\u672C\u3001\u56FE\u7247\u4E0E\u6587\u4EF6\u53CC\u5411\u4F20\u8F93\uFF0C\u56DE\u590D\u4F7F\u7528 Card 2.0 \u5361\u7247\uFF08\u53EF\u5207\u6362\u7ECF\u5178\u6C14\u6CE1\uFF09\uFF1B\u957F\u56DE\u590D\u6309 4000 \u5B57\u7B26\u5206\u6BB5\uFF1B\u5378\u8F7D\u63D2\u4EF6\u4F1A\u5220\u9664\u4FDD\u5B58\u7684\u5BC6\u94A5\u4E0E\u6620\u5C04\u3002",
      setupQrIntro: "\u626B\u7801\u540E\u4F1A\u5728\u4F60\u7684\u98DE\u4E66\u79DF\u6237\u91CC\u521B\u5EFA\u4E00\u4E2A\u5E94\u7528\uFF0C\u5E76\u5C1D\u8BD5\u9884\u586B\u6240\u9700\u6743\u9650\u4E0E\u4E8B\u4EF6\u3002App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u626B\u7801\u4EBA\u7684 open_id \u4F1A\u81EA\u52A8\u52A0\u5165 DM \u767D\u540D\u5355\u3002",
      setupDomainLabel: "\u5F00\u653E\u5E73\u53F0",
      setupDomainHint: "\u626B\u7801\u521B\u5EFA\u5230\u54EA\u4E2A\u5F00\u653E\u5E73\u53F0\u3002",
      setupGenerate: "\u751F\u6210\u6388\u6743\u94FE\u63A5",
      setupGenerating: "\u6B63\u5728\u751F\u6210\u2026",
      qrIdle: "\u672A\u5F00\u59CB",
      qrPolling: "\u7B49\u5F85\u624B\u673A\u786E\u8BA4",
      qrSuccess: "\u5DF2\u6210\u529F\u6388\u6743",
      qrError: "\u6388\u6743\u5931\u8D25",
      qrCancelled: "\u5DF2\u53D6\u6D88",
      setupQrFallback: "\u4E8C\u7EF4\u7801\u6E32\u67D3\u5931\u8D25\uFF0C\u8BF7\u4F7F\u7528\u4E0B\u65B9\u7684\u6388\u6743\u94FE\u63A5\u3002",
      setupQrCaption: "\u7528\u624B\u673A\u98DE\u4E66\u626B\u63CF\u4E8C\u7EF4\u7801\uFF0C\u5E76\u5728\u624B\u673A\u4E0A\u786E\u8BA4\u6388\u6743",
      setupQrExpirySeconds: "\u94FE\u63A5\u7EA6 {n} \u79D2\u5185\u6709\u6548\u3002",
      setupQrExpiryMinutes: "\u94FE\u63A5\u7EA6 {n} \u5206\u949F\u5185\u6709\u6548\u3002",
      setupQrExpiryGeneric: "\u94FE\u63A5\u6709\u65F6\u6548\uFF0C\u8FC7\u671F\u540E\u8BF7\u91CD\u65B0\u751F\u6210\u3002",
      setupOpenBrowser: "\u5728\u6D4F\u89C8\u5668\u6253\u5F00\u6388\u6743\u9875",
      setupCancelAuth: "\u53D6\u6D88\u6388\u6743",
      setupAuthLink: "\u6388\u6743\u94FE\u63A5",
      setupAuthLinkHint: "\u94FE\u63A5\u5305\u542B\u4E00\u6B21\u6027\u6388\u6743\u7801\uFF0C\u53EF\u9009\u4E2D\u590D\u5236\uFF1B\u4E0D\u8981\u5206\u4EAB\u7ED9\u4ED6\u4EBA\u3002",
      setupManualIntro: "\u5728\u5F00\u653E\u5E73\u53F0\u521B\u5EFA\u4F01\u4E1A\u81EA\u5EFA\u5E94\u7528\uFF0C\u542F\u7528\u673A\u5668\u4EBA\u5E76\u53D1\u5E03\u540E\uFF0C\u628A App ID \u4E0E App Secret \u586B\u5230\u8FD9\u91CC\u3002App Secret \u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\uFF0C\u9762\u677F\u4E0D\u4F1A\u8BFB\u56DE\u5B83\u3002",
      setupAppIdLabel: "App ID",
      setupAppIdHint: "\u5F62\u5982 cli_xxxxxxxxxxxxxxxx\u3002",
      setupSecretLabel: "App Secret",
      setupSecretHintSaved: "\u5BC6\u94A5\u5DF2\u4FDD\u5B58\uFF1B\u7559\u7A7A\u5219\u4FDD\u6301\u4E0D\u53D8\u3002",
      setupSecretHintNew: "\u4FDD\u5B58\u540E\u53EA\u5199\u5165\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u3002",
      setupSecretPlaceholderSaved: "\u5DF2\u4FDD\u5B58\uFF08\u4E0D\u663E\u793A\uFF09",
      setupSecretPlaceholderNew: "\u672A\u4FDD\u5B58",
      setupDomainSaveHint: "\u6240\u9009\u5E73\u53F0\u4F1A\u968F\u914D\u7F6E\u4E00\u8D77\u4FDD\u5B58\u3002",
      setupSaveSecret: "\u4FDD\u5B58\u5BC6\u94A5",
      setupClearSecret: "\u6E05\u9664\u5BC6\u94A5",
      setupSecretSavedStatus: "\u5BC6\u94A5\uFF1A\u5DF2\u4FDD\u5B58",
      setupSecretMissingStatus: "\u5BC6\u94A5\uFF1A\u672A\u4FDD\u5B58",
      setupSaveEnter: "\u4FDD\u5B58\u5E76\u8FDB\u5165\u8BBE\u7F6E",
      setupNeedAppId: "\u5148\u586B\u5199 App ID\u3002",
      setupNeedSecret: "\u5148\u4FDD\u5B58 App Secret\u3002",
      setupCanEnter: "\u4FDD\u5B58\u5F53\u524D\u914D\u7F6E\u540E\u8FDB\u5165\u8BBE\u7F6E\u9875\u3002",
      setupSavedToast: "\u914D\u7F6E\u5DF2\u4FDD\u5B58\u3002",
      backToSettings: "\u8FD4\u56DE\u8BBE\u7F6E",
      cancelAdd: "\u53D6\u6D88\u6DFB\u52A0",
      topbarAdd: "+ \u6DFB\u52A0\u673A\u5668\u4EBA",
      appSwitcherAria: "\u98DE\u4E66\u5E94\u7528",
      appSettingsTitle: "\u5E94\u7528\u8BBE\u7F6E",
      appSettingsDesc: "\u540D\u79F0\u7528\u4E8E\u533A\u5206\u591A\u4E2A\u5E94\u7528\uFF1B\u505C\u7528\u540E\u4E0D\u4F1A\u5EFA\u7ACB\u957F\u8FDE\u63A5\uFF0C\u5DF2\u6709\u914D\u7F6E\u4E0E\u5BC6\u94A5\u4FDD\u7559\u3002",
      enableApp: "\u542F\u7528\u6B64\u5E94\u7528",
      enableAppHint: "\u5173\u95ED\u540E\u65AD\u5F00\u5E76\u505C\u6B62\u5EFA\u7ACB\u957F\u8FDE\u63A5\uFF1B\u91CD\u65B0\u542F\u7528\u4E14\u5BC6\u94A5\u5DF2\u4FDD\u5B58\u65F6\u4F1A\u81EA\u52A8\u91CD\u8FDE\u3002",
      qrImageAlt: "\u98DE\u4E66\u6388\u6743\u4E8C\u7EF4\u7801",
      rerenderQr: "\u91CD\u65B0\u751F\u6210",
      autoSavedFlash: "\u5DF2\u81EA\u52A8\u4FDD\u5B58",
      targetMissing: "\u76EE\u6807\u5E94\u7528\u5DF2\u4E0D\u5B58\u5728\u3002",
      qrStartFailed: "\u751F\u6210\u6388\u6743\u94FE\u63A5\u5931\u8D25\u3002",
      authUrlRejected: "\u6388\u6743\u94FE\u63A5\u4E0D\u662F HTTPS\uFF0C\u5DF2\u62D2\u7EDD\u6253\u5F00\u3002",
      browserNotOpened: "\u672A\u6253\u5F00\u6D4F\u89C8\u5668\uFF08\u53EF\u80FD\u5DF2\u53D6\u6D88\uFF09\u3002",
      addAppFailed: "\u6DFB\u52A0\u5E94\u7528\u5931\u8D25\u3002",
      qrAuthorizedToast: "\u6388\u6743\u6210\u529F\uFF0CApp Secret \u5DF2\u4FDD\u5B58\u5230\u7CFB\u7EDF\u5BC6\u94A5\u5E93\u3002",
      cleanupFailed: "\u6E05\u7406\u672A\u914D\u7F6E\u5E94\u7528\u5931\u8D25\u3002",
      relativeJustNow: "\u521A\u521A",
      relativeMinutes: "{n} \u5206\u949F\u524D",
      relativeHours: "{n} \u5C0F\u65F6\u524D",
      relativeDays: "{n} \u5929\u524D",
      relativeUnknown: "\u65F6\u95F4\u672A\u77E5",
      timeUnknown: "\u65F6\u95F4\u672A\u77E5",
      needsYouRulesTitle: "Needs you \u51B3\u7B56\u5361\u4E0E\u4EFB\u52A1\u63A7\u5236",
      needsYouRulesDesc: "\u51B3\u7B56\u5361\u7684\u5728\u573A\u6682\u7F13\u3001\u53EF\u9009\u7684\u5E94\u7528\u5185\u52A0\u6025\u63D0\u9192\u3001\u591A\u9009\u7B54\u590D\uFF0C\u4EE5\u53CA\u4EFB\u52A1\u505C\u6B62\u4E0E\u7528\u91CF\u6307\u4EE4\u3002\u65B0\u589E\u9879\u5747\u4E3A\u53EF\u9009\uFF0C\u9ED8\u8BA4\u4FDD\u6301\u5B89\u9759\u3002",
      needsYouHoldLabel: "\u684C\u9762\u6D3B\u8DC3\u65F6\u6682\u7F13\u53D1\u9001 Needs you \u51B3\u7B56\u5361",
      needsYouHoldHint: "\u9ED8\u8BA4\u5173\u95ED\u3002\u5F00\u542F\u540E\u4EC5\u5728\u684C\u9762\u6D3B\u8DC3\u63A2\u9488\u786E\u8BA4\u4F60\u6B63\u5728\u4F7F\u7528\u7535\u8111\u65F6\u6682\u7F13\u53D1\u9001\uFF1B\u63A2\u9488\u5728 macOS \u4F7F\u7528\u53EA\u8BFB ioreg\uFF0C\u5728 Windows \u4F7F\u7528\u56FA\u5B9A\u53EA\u8BFB PowerShell\uFF08GetLastInputInfo / OpenInputDesktop\uFF09\u67E5\u8BE2\uFF0C\u7ED3\u679C\u7F13\u5B58 15 \u79D2\u3002\u63A2\u9488\u4E0D\u53EF\u7528\u3001\u5931\u8D25\u6216\u72B6\u6001\u672A\u77E5\u65F6\u7ACB\u5373\u53D1\u9001\uFF0C\u4E0D\u963B\u585E\u4EFB\u52A1\uFF1B\u8FBE\u5230\u6700\u957F\u6682\u7F13\u65F6\u95F4\u540E\u4E5F\u4F1A\u53D1\u9001\u3002",
      needsYouIdleLabel: "\u684C\u9762\u7A7A\u95F2\u9608\u503C\uFF08\u6682\u7F13\u540E\u53D1\u9001\uFF09",
      needsYouIdleHint: "\u9ED8\u8BA4 5 \u5206\u949F\uFF0C\u53EF\u8C03 1\u201360 \u5206\u949F\uFF1B\u684C\u9762\u8FDE\u7EED\u7A7A\u95F2\u8FBE\u5230\u8BE5\u9608\u503C\u540E\uFF0C\u6682\u7F13\u7684\u5361\u7247\u624D\u4F1A\u53D1\u9001\u3002",
      needsYouHoldMaxLabel: "\u6700\u957F\u6682\u7F13\u65F6\u95F4",
      needsYouHoldMaxHint: "\u9ED8\u8BA4 10 \u5206\u949F\uFF0C\u53EF\u8C03 1\u2013240 \u5206\u949F\uFF1B\u5373\u4F7F\u684C\u9762\u6301\u7EED\u6D3B\u8DC3\uFF0C\u8FBE\u5230\u8BE5\u4E0A\u9650\u4E5F\u4F1A\u53D1\u9001\uFF0C\u907F\u514D\u5361\u7247\u65E0\u9650\u671F\u6EDE\u7559\u3002",
      needsYouHoldDisabledHint: "\u5148\u5F00\u542F\u201C\u684C\u9762\u6D3B\u8DC3\u65F6\u6682\u7F13\u53D1\u9001\u201D\uFF0C\u7A7A\u95F2\u9608\u503C\u4E0E\u6700\u957F\u6682\u7F13\u65F6\u95F4\u624D\u4F1A\u751F\u6548\u3002",
      needsYouUrgentModeLabel: "\u5E94\u7528\u5185\u52A0\u6025\u63D0\u9192\u6A21\u5F0F\uFF08\u53EF\u9009\uFF09",
      needsYouUrgentOff: "\u5173\u95ED",
      needsYouUrgentOffDesc: "\u4E0D\u53D1\u9001\u5E94\u7528\u5185\u52A0\u6025\u63D0\u9192\uFF08\u9ED8\u8BA4\uFF09\u3002",
      needsYouUrgentOnTimeout: "\u8D85\u65F6\u672A\u7B54\u65F6\u63D0\u9192",
      needsYouUrgentOnTimeoutDesc: "\u8D85\u8FC7\u9608\u503C\u4ECD\u672A\u88AB\u786E\u8BA4\u65F6\uFF0C\u6700\u591A\u52A0\u6025\u4E00\u6B21\u3002",
      needsYouUrgentAlways: "\u53D1\u9001\u65F6\u7ACB\u5373\u63D0\u9192",
      needsYouUrgentAlwaysDesc: "\u5361\u7247\u53D1\u9001\u65F6\u7ACB\u5373\u52A0\u6025\u4E00\u6B21\uFF0C\u4E0D\u7B49\u5F85\u786E\u8BA4\u3002",
      needsYouUrgentModeHint: "\u4EC5\u5728\u660E\u786E\u5F00\u542F\u540E\u624D\u4F1A\u8C03\u7528\u5E94\u7528\u5185\u52A0\u6025\uFF1B\u6BCF\u8F6E\u51B3\u7B56\u5361\u6700\u591A\u52A0\u6025\u4E00\u6B21\u4E14\u5931\u8D25\u4E0D\u91CD\u8BD5\u3002\u6743\u9650\u7F3A\u5931\u6216\u63A5\u53E3\u5931\u8D25\u65F6\u4F18\u96C5\u964D\u7EA7\uFF0C\u51B3\u7B56\u5361\u7167\u5E38\u53D1\u9001\u3002",
      needsYouUrgentAfterLabel: "\u8D85\u65F6\u52A0\u6025\u9608\u503C\uFF08\u5206\u949F\uFF09",
      needsYouUrgentAfterHint: "\u9ED8\u8BA4 10 \u5206\u949F\uFF0C\u53EF\u8C03 1\u2013120 \u5206\u949F\uFF1B\u4EC5\u5728\u201C\u8D85\u65F6\u672A\u7B54\u65F6\u63D0\u9192\u201D\u6A21\u5F0F\u4E0B\u751F\u6548\u3002",
      needsYouUrgentAfterDisabledHint: "\u4EC5\u5728\u201C\u8D85\u65F6\u672A\u7B54\u65F6\u63D0\u9192\u201D\u6A21\u5F0F\u4E0B\u53EF\u8C03\u6574\uFF1B\u201C\u5173\u95ED\u201D\u4E0E\u201C\u53D1\u9001\u65F6\u7ACB\u5373\u63D0\u9192\u201D\u4E0D\u4F7F\u7528\u6B64\u503C\u3002",
      needsYouUrgentScopeNote: "\u5E94\u7528\u5185\u52A0\u6025\u4F9D\u8D56\u53EF\u9009\u7684 im:message.urgent \u6743\u9650\uFF1B\u4E8C\u7EF4\u7801\u4E00\u952E\u6388\u6743\u53EA\u7533\u8BF7\u6807\u51C6 9 \u9879\u6743\u9650\uFF0C\u7EDD\u4E0D\u4F1A\u9884\u7533\u8BF7 im:message.group_msg \u6216 im:message.urgent\u3002\u9700\u8981\u65F6\u8BF7\u5728\u201C\u5B89\u5168\u4E0E\u8BBF\u95EE \u2192 \u5E94\u7528\u6743\u9650\u5347\u7EA7\u94FE\u63A5\u201D\u4E2D\u624B\u52A8\u786E\u8BA4\u6DFB\u52A0\u3002",
      taskControlTitle: "\u4EFB\u52A1\u505C\u6B62\u4E0E\u7528\u91CF\u6307\u4EE4",
      taskStopHint: "/stop \u53EF\u7ACB\u5373\u62A2\u5360\u5E76\u505C\u6B62\u5F53\u524D\u6392\u961F\u4EFB\u52A1\uFF08\u96F6\u6A21\u578B Token\uFF09\uFF1B\u8FDB\u5EA6\u5361\u4E0E\u6D41\u5F0F\u5361\u4E5F\u63D0\u4F9B\u505C\u6B62\u6309\u94AE\u3002\u4EC5\u539F\u59CB\u89E6\u53D1\u8005\u6216 DM \u767D\u540D\u5355\u4E2D\u663E\u5F0F\u5217\u51FA\u7684 ou_ \u6240\u6709\u8005\u53EF\u505C\u6B62\uFF0C\u5176\u4ED6\u53D1\u9001\u8005\u4F1A\u88AB\u62D2\u7EDD\u3002",
      taskUsageHint: "/usage \u53EA\u8BFB\u53D6\u5185\u5B58\u4E2D\u7684\u4E25\u683C\u8BA1\u6570\u5668\uFF0C\u4E0D\u505A\u78C1\u76D8\u626B\u63CF\uFF1B\u53EA\u8BFB\u8BBF\u5BA2\u4E0D\u53EF\u67E5\u770B\u7528\u91CF\uFF0C\u8BA1\u6570\u5668\u5C1A\u672A\u5C31\u7EEA\u65F6\u663E\u793A\u201C\u6682\u4E0D\u53EF\u7528\u201D\u800C\u4E0D\u4F1A\u4E2D\u65AD\u3002",
      groupReadOnlyLabel: "\u53EA\u8BFB\u7FA4\u6210\u5458\u767D\u540D\u5355\uFF08oc_\u7FA4=ou_\u6210\u5458\uFF09",
      groupReadOnlyCount: "{count} \u4E2A\u53EA\u8BFB\u5BF9",
      groupReadOnlyPlaceholder: "oc_xxxxxxxxxxxxxxxx=ou_xxxxxxxxxxxxxxxx\n# \u6CE8\u91CA",
      groupReadOnlyHint: "\u6BCF\u884C\u4E00\u6761\u89C4\u8303\u683C\u5F0F oc_\u7FA4chat_id=ou_\u6210\u5458open_id\uFF08\u9017\u53F7\u4E0D\u662F\u5206\u9694\u7B26\uFF09\uFF0C\u652F\u6301 # \u6CE8\u91CA\uFF1B\u7A7A\u884C\u4E0E\u65E0\u6548\u884C\u5FFD\u7565\uFF0C\u91CD\u590D\u5BF9\u53BB\u91CD\uFF0C\u6700\u591A\u4FDD\u7559 500 \u6761\uFF0C\u4FDD\u5B58\u65F6\u7EDF\u4E00\u4E3A\u89C4\u8303\u5F62\u5F0F\u3002\u4ECD\u8981\u6C42\u8BE5\u7FA4\u5728\u7FA4\u767D\u540D\u5355\u5185\uFF0C\u4E14\u8BE5\u6210\u5458\u76F4\u63A5 @\u673A\u5668\u4EBA\u3002\u53EA\u8BFB\u6210\u5458\u65E0\u9700\u52A0\u5165\u7FA4\u53D1\u9001\u8005\u767D\u540D\u5355\uFF1B\u540C\u4E00\u8D26\u53F7\u82E5\u5728\u7FA4\u53D1\u9001\u8005\u767D\u540D\u5355\u5185\u5219\u6309\u5168\u6743\u5904\u7406\u3002",
      groupReadOnlyBoundaryNote: "\u5B89\u5168\u8FB9\u754C\uFF1A[FEISHU_READ_ONLY_GROUP_MEMBER] \u53EA\u8BFB\u7FA4\u6210\u5458\u662F\u6865\u63A5\u5C42\u786C\u9694\u79BB + \u58F0\u660E\u6807\u8BB0\uFF0C\u4E0D\u662F Orca Agent \u5DE5\u5177\u6C99\u7BB1\u3002\u540C\u4E00\u6210\u5458\u540C\u65F6\u5728\u666E\u901A\u7FA4\u6210\u5458\u767D\u540D\u5355\u4E2D\u65F6\uFF0C\u4EE5\u5168\u6743\u53D1\u9001\u8005\u8EAB\u4EFD\u4F18\u5148\uFF1B\u53EA\u8BFB\u6210\u5458\u53EA\u80FD\u8FDB\u884C\u7EAF\u6587\u672C\u95EE\u7B54\u4E0E /help\uFF0C\u63A7\u5236\u6307\u4EE4\u3001\u4E91\u6587\u6863\u76F4\u8BFB\u3001\u6587\u6863\u56DE\u4F20\u3001\u672C\u5730\u6587\u4EF6/\u56FE\u7247\u56DE\u4F20\u4E0E\u51B3\u7B56\u5361\uFF08Needs you\uFF09\u5747\u7531\u6865\u63A5\u5C42\u62D2\u7EDD\u3002",
      groupThreadStickyLabel: "\u5168\u6743\u53D1\u9001\u8005\u5728\u5DF2\u7ED1\u5B9A\u8BDD\u9898\u5185\u514D @ \u7EED\u804A",
      groupThreadStickyHint: "\u9ED8\u8BA4\u5173\u95ED\uFF1B\u4EC5\u5728\u201C\u5141\u8BB8\u7FA4\u804A\u201D\u4E0E\u201C\u6309\u8BDD\u9898\u9694\u79BB\u4F1A\u8BDD\u201D\u90FD\u5F00\u542F\u65F6\u53EF\u7528\u3002\u5F00\u542F\u540E\uFF0C\u5DF2\u5728\u7FA4\u6210\u5458\u767D\u540D\u5355\u4E2D\u7684\u5168\u6743\u53D1\u9001\u8005\u53EF\u5728\u673A\u5668\u4EBA\u5DF2\u53C2\u4E0E\u4E14\u5DF2\u7ED1\u5B9A\u7684\u540C\u4E00\u8BDD\u9898\u5185\u7EE7\u7EED\u53D1\u6D88\u606F\uFF08\u65E0\u9700\u518D\u6B21 @\u673A\u5668\u4EBA\uFF09\uFF0C\u5E76\u6CBF\u7528\u8BE5\u8BDD\u9898\u65E2\u6709 Orca \u4F1A\u8BDD\u3002\u672A\u7ED1\u5B9A\u8BDD\u9898\u3001\u7FA4\u4E3B\u65F6\u95F4\u7EBF\u6216\u53EA\u8BFB\u6210\u5458\u6D88\u606F\u4F1A\u88AB\u9759\u9ED8\u4E22\u5F03\uFF0C\u4E0D\u4F1A\u65B0\u5EFA\u4F1A\u8BDD\u3002",
      groupThreadStickyDisabledHint: "\u9700\u5148\u540C\u65F6\u5F00\u542F\u201C\u5141\u8BB8\u7FA4\u804A\u201D\u548C\u201C\u6309\u8BDD\u9898\u9694\u79BB\u4F1A\u8BDD\u201D\uFF0C\u624D\u53EF\u5F00\u542F\u514D @ \u7EED\u804A\u3002",
      appUpgradeTitle: "\u5E94\u7528\u6743\u9650\u5347\u7EA7\u94FE\u63A5",
      appUpgradeDesc: "\u4E3A\u73B0\u6709\u5E94\u7528\u751F\u6210\u5F00\u653E\u5E73\u53F0\u4E00\u952E\u6743\u9650\u5347\u7EA7\u94FE\u63A5\uFF1A\u9009\u62E9\u9884\u8BBE\u540E\u5728\u672C\u5730\u751F\u6210\uFF0C\u901A\u8FC7\u4E25\u683C\u7684\u57DF\u540D\u767D\u540D\u5355\u6821\u9A8C\uFF08\u4EC5 open.feishu.cn / open.larksuite.com \u7684\u5347\u7EA7\u5165\u53E3 launcher \u94FE\u63A5\uFF09\u5E76\u7ECF openExternal \u6253\u5F00\uFF1B\u94FE\u63A5\u4E0E\u51ED\u636E\u53EA\u4FDD\u5B58\u5728\u9762\u677F\u5185\u5B58\uFF0C\u4E0D\u6301\u4E45\u5316\uFF0C\u5207\u6362\u5E94\u7528\u5373\u6E05\u7A7A\u3002\u65B0\u589E\u6743\u9650\u4ECD\u7531\u4F60\u5728\u5F00\u653E\u5E73\u53F0\u786E\u8BA4\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u9884\u6388\u6743\u3002",
      upgradePresetLabel: "\u5347\u7EA7\u9884\u8BBE",
      upgradePresetStandard: "\u6807\u51C6\u6743\u9650",
      upgradePresetStandardDesc: "\u8865\u9F50\u6807\u51C6 9 \u9879\u79DF\u6237\u6743\u9650\u3001\u4E8B\u4EF6\u4E0E\u56DE\u8C03\uFF0C\u4E0D\u542B\u7FA4\u5386\u53F2\u4E0E\u52A0\u6025\u3002",
      upgradePresetGroupHistory: "\u7FA4\u5386\u53F2\u6743\u9650",
      upgradePresetGroupHistoryDesc: "\u589E\u91CF\u6DFB\u52A0\u7FA4\u5386\u53F2\u8BFB\u53D6\uFF1Aim:message.group_msg\u3001im:chat:readonly\u3001im:chat:members:read\u3002",
      upgradePresetUrgent: "\u5E94\u7528\u5185\u52A0\u6025\u6743\u9650",
      upgradePresetUrgentDesc: "\u6DFB\u52A0 im:message.urgent\uFF0C\u7528\u4E8E\u53EF\u9009\u7684 Needs you \u5E94\u7528\u5185\u52A0\u6025\u3002",
      appUpgradeGenerate: "\u751F\u6210\u5347\u7EA7\u94FE\u63A5",
      appUpgradeGenerating: "\u751F\u6210\u4E2D\u2026",
      appUpgradeFailed: "\u751F\u6210\u6743\u9650\u5347\u7EA7\u94FE\u63A5\u5931\u8D25\u3002",
      appUpgradeNeedAppId: "\u5F53\u524D\u5E94\u7528\u6CA1\u6709 App ID\uFF0C\u65E0\u6CD5\u751F\u6210\u5347\u7EA7\u94FE\u63A5\u3002",
      appUpgradeResultTitle: "\u751F\u6210\u7ED3\u679C",
      appUpgradeResultBadge: "\u9884\u8BBE\uFF1A{preset} \xB7 {domain}",
      upgradeDomainFeishu: "\u98DE\u4E66\uFF08open.feishu.cn\uFF09",
      upgradeDomainLark: "Lark\uFF08open.larksuite.com\uFF09",
      appUpgradeCopy: "\u590D\u5236\u94FE\u63A5",
      appUpgradeCopied: "\u5347\u7EA7\u94FE\u63A5\u5DF2\u590D\u5236\u3002",
      appUpgradeCopyFailed: "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u94FE\u63A5\u590D\u5236\u3002",
      appUpgradeOpen: "\u6253\u5F00\u5347\u7EA7\u94FE\u63A5",
      appUpgradeOpenFailed: "\u672A\u6253\u5F00\u6D4F\u89C8\u5668\u6216\u65E0\u6CD5\u6253\u5F00\u5347\u7EA7\u94FE\u63A5\u3002",
      appUpgradeOpenHint: "\u4EC5\u5141\u8BB8 open.feishu.cn / open.larksuite.com \u7684\u5B98\u65B9\u5347\u7EA7\u5165\u53E3\u94FE\u63A5\uFF0C\u5E76\u7ECF\u7531 openExternal \u6253\u5F00\u3002",
      appUpgradeEmptyHint: "\u9009\u62E9\u9884\u8BBE\u5E76\u751F\u6210\u540E\uFF0C\u94FE\u63A5\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\uFF1B\u7ED3\u679C\u53EA\u4FDD\u7559\u5728\u5F53\u524D\u5E94\u7528\u5185\u5B58\u4E2D\u3002",
      appUpgradeGeneratingHint: "\u6B63\u5728\u672C\u5730\u751F\u6210\u5F00\u653E\u5E73\u53F0\u5347\u7EA7\u94FE\u63A5\u2026",
      appUpgradeInvalidUrl: "\u751F\u6210\u7684\u94FE\u63A5\u672A\u901A\u8FC7\u5F00\u653E\u5E73\u53F0 launcher \u94FE\u63A5\u6821\u9A8C\uFF0C\u5DF2\u62D2\u7EDD\u5C55\u793A\u4E0E\u6253\u5F00\u3002",
      appUpgradeNewInstallNote: "\u65B0\u5E94\u7528\u4E8C\u7EF4\u7801\u4E00\u952E\u521B\u5EFA\u4ECD\u53EA\u9884\u8BBE\u6807\u51C6 9 \u9879\u79DF\u6237\u6743\u9650\uFF0C\u7EDD\u4E0D\u4F1A\u9884\u7533\u8BF7 im:message.group_msg \u6216 im:message.urgent\uFF1B\u9700\u8981\u65F6\u8BF7\u7528\u4E0A\u65B9\u5347\u7EA7\u94FE\u63A5\u624B\u52A8\u786E\u8BA4\u3002",
      selfCheckTitle: "\u51B3\u7B56\u5361\u81EA\u68C0\u63A2\u6D4B",
      selfCheckDesc: "\u5411 DM \u767D\u540D\u5355\u4E2D\u7B2C\u4E00\u4E2A\u663E\u5F0F ou_ \u53D1\u9001\u4E00\u5F20\u81EA\u68C0\u5361\uFF1B\u4F60\u5728\u5361\u4E0A\u70B9\u51FB\u786E\u8BA4\u5373\u901A\u8FC7\uFF0C\u5E76\u539F\u5730\u53D8\u7EFF\u7EA6 2.2 \u79D2\u3002\u63A2\u6D4B\u4E0D\u4F1A\u5524\u9192 Orca Bot \u6216\u542F\u52A8\u4EFB\u52A1\uFF0C\u8FC7\u671F\u70B9\u51FB\u4F1A\u88AB\u62D2\u7EDD\uFF1B\u72B6\u6001\u53EA\u4FDD\u5B58\u5728\u5185\u5B58\uFF0C\u4E0D\u8F6E\u8BE2\uFF0C\u7531 status.changed \u63A8\u9001\u3002",
      selfCheckSend: "\u53D1\u9001\u81EA\u68C0\u5361",
      selfCheckSending: "\u53D1\u9001\u4E2D\u2026",
      selfCheckSentToast: "\u81EA\u68C0\u5361\u5DF2\u53D1\u9001\uFF0C\u7B49\u5F85\u4F60\u5728\u79C1\u804A\u4E2D\u70B9\u51FB\u786E\u8BA4\u3002",
      selfCheckSendFailed: "\u53D1\u9001\u81EA\u68C0\u5361\u5931\u8D25\u3002",
      selfCheckDisabledOffline: "\u5F53\u524D\u5E94\u7528\u672A\u8FDE\u63A5\uFF0C\u8FDE\u63A5\u540E\u624D\u80FD\u53D1\u9001\u81EA\u68C0\u5361\u3002",
      selfCheckDisabledNoDm: "DM \u767D\u540D\u5355\u4E2D\u6CA1\u6709\u663E\u5F0F ou_ \u6536\u4EF6\u4EBA\uFF1B\u8BF7\u5148\u6DFB\u52A0\u5E76\u4FDD\u5B58\u81F3\u5C11\u4E00\u4E2A ou_\uFF0C\u518D\u53D1\u9001\u81EA\u68C0\u5361\u3002",
      selfCheckTargetHint: "\u53D1\u9001\u76EE\u6807\uFF1A{target}",
      selfCheckBadgeIdle: "\u672A\u68C0\u67E5",
      selfCheckBadgePending: "\u7B49\u5F85\u786E\u8BA4",
      selfCheckBadgePassed: "\u5DF2\u901A\u8FC7",
      selfCheckBadgeFailed: "\u5931\u8D25",
      selfCheckIdleHint: "\u5C1A\u672A\u53D1\u9001\u81EA\u68C0\u63A2\u6D4B\u3002",
      selfCheckPendingHint: "\u81EA\u68C0\u5361\u5DF2\u53D1\u9001\uFF0C\u7B49\u5F85\u9996\u4E2A\u663E\u5F0F ou_ \u6536\u4EF6\u4EBA\u70B9\u51FB\u786E\u8BA4\u3002",
      selfCheckPassedHint: "\u81EA\u68C0\u901A\u8FC7\uFF1A\u6536\u4EF6\u4EBA\u5DF2\u786E\u8BA4\uFF0C\u5F80\u8FD4\u5EF6\u8FDF\u89C1\u4E0B\u65B9\u3002",
      selfCheckFailedHint: "\u81EA\u68C0\u672A\u901A\u8FC7\uFF1B\u4E0B\u65B9\u4E3A\u6E05\u6D17\u540E\u7684\u5931\u8D25\u539F\u56E0\u3002",
      selfCheckSentAtLabel: "\u53D1\u9001\u65F6\u95F4",
      selfCheckConfirmedAtLabel: "\u786E\u8BA4\u65F6\u95F4",
      selfCheckLatencyLabel: "\u5F80\u8FD4\u5EF6\u8FDF",
      selfCheckErrorLine: "\u5931\u8D25\u539F\u56E0\uFF1A{error}",
      selfCheckConfirmNote: "\u63A2\u6D4B\u5361\u53EA\u53D1\u7ED9\u9996\u4E2A\u663E\u5F0F ou_\uFF1B\u70B9\u51FB\u786E\u8BA4\u540E\u539F\u5730\u53D8\u7EFF\u7EA6 2.2 \u79D2\uFF0C\u8FC7\u671F\u5361\u7247\u7684\u70B9\u51FB\u4F1A\u88AB\u62D2\u7EDD\u3002\u4E0D\u542F\u52A8 Orca \u4EFB\u52A1\u3001\u4E0D\u5524\u9192 Bot\uFF0C\u4E5F\u4E0D\u4EA7\u751F\u6A21\u578B\u8C03\u7528\u3002",
      discoveredGroupsTitle: "\u5F85\u52A0\u5165\u7684\u7FA4\u804A\uFF08\u88AB\u62D2\u7EDD\u6765\u6E90\uFF09",
      discoveredGroupsDesc: "\u8BB0\u5F55 @\u673A\u5668\u4EBA \u4F46\u88AB\u767D\u540D\u5355\u62D2\u7EDD\u7684\u7FA4\u804A\u5143\u6570\u636E\uFF1A\u4EC5 chatId\u3001\u53EF\u9009 chatName\u3001lastSeenAt \u4E0E\u6B21\u6570\uFF1B\u6BCF\u4E2A\u5E94\u7528\u6700\u591A 20 \u6761\u300160 \u79D2\u8282\u6D41\uFF0C\u4E0D\u4FDD\u5B58\u6D88\u606F\u6B63\u6587\uFF0C\u4E0D\u8FDB\u5165\u5907\u4EFD\u6216\u65E5\u5FD7\u3002",
      discoveredGroupsCount: "{count} \u4E2A\u7FA4\u804A",
      discoveredGroupsEmptyTitle: "\u6682\u65E0\u5F85\u5904\u7406\u7684\u7FA4\u804A",
      discoveredGroupsEmptyHint: "\u5F53\u673A\u5668\u4EBA\u5728\u672A\u5141\u8BB8\u7684\u7FA4\u91CC\u88AB @ \u65F6\uFF0C\u8FD9\u91CC\u53EA\u663E\u793A\u7FA4\u804A\u5143\u6570\u636E\u3002",
      discoveredUnknownName: "\u7FA4\u540D\u79F0\u672A\u77E5",
      discoveredTimes: "{count} \u6B21",
      discoveredAddAllowlist: "\u52A0\u5165\u7FA4\u767D\u540D\u5355",
      discoveredAlreadyAllowed: "\u5DF2\u5728\u7FA4\u767D\u540D\u5355",
      discoveredInDraft: "\u5DF2\u52A0\u5165\u8349\u7A3F",
      discoveredDismiss: "\u5FFD\u7565",
      discoveredDismissing: "\u5904\u7406\u4E2D\u2026",
      discoveredDismissedToast: "\u5DF2\u5FFD\u7565\u8BE5\u7FA4\u804A\u8BB0\u5F55\u3002",
      discoveredDismissFailed: "\u5FFD\u7565\u7FA4\u804A\u8BB0\u5F55\u5931\u8D25\u3002",
      discoveredAddedDraftToast: "\u5DF2\u5E76\u5165\u7FA4\u767D\u540D\u5355\u8349\u7A3F\uFF0C\u4FDD\u5B58\u540E\u751F\u6548\u3002",
      discoveredAddHint: "\u201C\u52A0\u5165\u7FA4\u767D\u540D\u5355\u201D\u53EA\u628A chat_id \u5E76\u5165\u5F53\u524D\u8349\u7A3F\uFF0C\u9700\u901A\u8FC7\u5E95\u90E8\u4FDD\u5B58\u6761\u4FDD\u5B58\uFF1B\u4FDD\u5B58\u540E worker \u4F1A\u6309\u6700\u65B0\u7FA4\u767D\u540D\u5355\u81EA\u52A8\u6E05\u7406\u5DF2\u5141\u8BB8\u6216\u88AB\u79FB\u9664\u7684\u8BB0\u5F55\u3002",
      overviewV1Title: "v1.0 \u80FD\u529B\u6982\u89C8",
      overviewV1Desc: "\u4EE5\u4E0B\u80FD\u529B\u6309\u9700\u542F\u7528\uFF0C\u9ED8\u8BA4\u4FDD\u6301\u5B89\u9759\uFF0C\u4E0D\u65B0\u589E\u5916\u90E8\u6743\u9650\u7533\u8BF7\u3002",
      overviewV1NeedsYou: "Needs you\uFF1A\u684C\u9762\u6D3B\u8DC3\u65F6\u6682\u7F13\u53D1\u9001\uFF08\u63A2\u9488\u672A\u77E5\u6216\u4E0D\u53EF\u7528\u65F6\u7ACB\u5373\u53D1\u9001\uFF09\u3001\u53EF\u9009\u5E94\u7528\u5185\u52A0\u6025\uFF08\u6BCF\u8F6E\u6700\u591A\u4E00\u6B21\u3001\u4E0D\u91CD\u8BD5\u3001\u5931\u8D25\u4F18\u96C5\u964D\u7EA7\uFF09\u3001\u591A\u9009\u7B54\u590D\uFF08\u7EA6 2.2 \u79D2\u539F\u5730\u53D8\u7EFF\uFF0C\u670D\u52A1\u7AEF\u590D\u6838\u4E8B\u9879\uFF0C\u7A7A\u9009\u62E9\u62D2\u7EDD\uFF09\uFF1B\u8FDB\u5EA6\u5361\u4E0E\u6D41\u5F0F\u5361\u652F\u6301\u505C\u6B62\u4EFB\u52A1\u3002",
      overviewV1StopUsage: "\u4EFB\u52A1\u63A7\u5236\uFF1A/stop \u96F6 Token \u62A2\u5360\u6392\u961F\u4EFB\u52A1\uFF0C\u4EC5\u539F\u59CB\u89E6\u53D1\u8005\u6216\u663E\u5F0F DM \u767D\u540D\u5355 ou_ \u6240\u6709\u8005\u53EF\u505C\u6B62\uFF1B/usage \u8BFB\u53D6\u5185\u5B58\u4E25\u683C\u8BA1\u6570\uFF0C\u96F6\u78C1\u76D8\u626B\u63CF\uFF0C\u53EA\u8BFB\u8BBF\u5BA2\u4E0D\u53EF\u7528\u3002",
      overviewV1ReadOnly: "\u53EA\u8BFB\u7FA4\u6210\u5458\uFF1A\u6865\u63A5\u5C42\u786C\u9694\u79BB + [FEISHU_READ_ONLY_GROUP_MEMBER] \u58F0\u660E\uFF0C\u4E0D\u662F Orca Agent \u5DE5\u5177\u6C99\u76D2\uFF1B\u5168\u6743\u53D1\u9001\u8005\u4F18\u5148\uFF0C\u53EA\u8BFB\u6210\u5458\u4EC5\u80FD\u7EAF\u6587\u672C\u95EE\u7B54\u4E0E /help\uFF0C\u63A7\u5236\u6307\u4EE4\u3001\u4E91\u6587\u6863\u3001\u672C\u5730\u6587\u4EF6/\u56FE\u7247\u56DE\u4F20\u53CA\u51B3\u7B56\u5361\u5747\u7531\u6865\u63A5\u5C42\u62D2\u7EDD\u3002",
      overviewV1Tools: "\u63A7\u5236\u53F0\u5DE5\u5177\uFF1A\u8BBF\u95EE\u9875\u63D0\u4F9B\u51B3\u7B56\u5361\u81EA\u68C0\u3001\u5E94\u7528\u6743\u9650\u5347\u7EA7\u94FE\u63A5\uFF08\u4EC5\u5B98\u65B9 launcher \u5730\u5740\uFF09\u4E0E\u5F85\u52A0\u5165\u7FA4\u804A\u7BA1\u7406\uFF1B\u7FA4\u804A\u652F\u6301\u5DF2\u7ED1\u5B9A\u8BDD\u9898\u5185\u5168\u6743\u53D1\u9001\u8005\u514D @ \u7EED\u804A\u3002",
      noValue: "\u2014"
    },
    en: {
      brandTitle: "Feishu Bridge",
      brandSub: "v1.0.0 Console",
      railApps: "Feishu Apps ({count})",
      railAppsEmpty: "No apps yet",
      addApp: "Add Feishu app",
      cleanupBlank: "Clean unconfigured ({count})",
      protoThemeLabel: "Theme",
      themeToggleTitle: "Switch theme: Follow Orca \u2192 Light \u2192 Dark",
      themeAuto: "Follow Orca",
      themeLight: "Light",
      themeDark: "Dark",
      langSwitch: "\u4E2D\u6587",
      langSwitchTitle: "\u5207\u6362\u5230\u4E2D\u6587",
      autosaveReady: "Layered auto-save ready",
      autosaveSaving: "Saving\u2026",
      autosaveSaved: "Auto-saved",
      autosaveDirty: "Unsaved changes",
      autosaveError: "Save failed",
      connConnected: "Connected",
      connConnecting: "Connecting",
      connDisconnected: "Disconnected",
      connError: "Connection error",
      appStopped: "Disabled",
      appUnconfigured: "Unconfigured",
      domainFeishu: "Feishu Open Platform",
      domainLark: "Lark International",
      botFallback: "No Bot selected",
      botChip: "\u2192 {bot}",
      avatarAlt: "{name} avatar",
      copyAppId: "Click to copy App ID",
      copySuccess: "Copied",
      copyFailed: "Copy failed; copy manually.",
      clipboardUnavailable: "Clipboard is unavailable here; copy manually.",
      refreshAvatar: "Refresh avatar",
      refreshAvatarTitle: "Sync bot avatar and name from Feishu",
      refreshAvatarOfflineHint: "Connect before syncing the bot avatar.",
      avatarRefreshFailed: "Could not refresh the bot avatar; try again later.",
      avatarRefreshEmpty: "Feishu returned no usable avatar or name.",
      avatarRefreshed: "Bot avatar and name refreshed.",
      reconnect: "Reconnect",
      connect: "Connect",
      disconnect: "Disconnect",
      disconnectSuccess: "Disconnected.",
      disconnectFailed: "Disconnect failed.",
      connectStarted: "Connection started.",
      connectFailed: "Connection failed.",
      missingCredentialsHint: "Enter an App ID and save the App Secret first.",
      trustCaps: "Least privilege \xB7 2 caps",
      trustCapsTip: "Declares only secrets:own and storage:own; no workspace, agent or notification access.",
      trustTlsReady: "Enterprise TLS \xB7 Root CA ready",
      trustTlsNotReady: "Enterprise TLS \xB7 Not ready",
      trustTlsUnknown: "Enterprise TLS \xB7 Not detected",
      trustTlsReadyTip: "Merged {system}/{total} system root CAs; corporate TLS works with verification enabled.",
      trustTlsNotReadyTip: "System root CAs are not merged; a corporate TLS proxy may fail.",
      trustTlsUnknownTip: "This worker did not report system root CA status.",
      trustDeny: "Default deny \xB7 Two-layer allowlist",
      trustDenyTip: "DM allowlist {dm} \xB7 Group allowlist {group}; groups also require the member allowlist.",
      trustPendingZero: "Needs you \xB7 0",
      trustPending: "Needs you \xB7 {count}",
      trustPendingZeroTip: "No pending decisions right now.",
      trustPendingTip: "{count} item(s) await your decision.",
      tabsAria: "Settings tabs",
      tabOverview: "Overview",
      tabRouting: "Routing & Reply",
      tabAccess: "Security & Access",
      tabBindings: "Session Bindings",
      tabLogs: "Diagnostics",
      kpiMsgs: "Messages Today",
      kpiMsgsSubOn: "Counts today by local date; resets at midnight",
      kpiMsgsSubOff: "App not connected",
      kpiMsgsSubStopped: "App disabled",
      kpiSessions: "Active Bindings",
      kpiSessionsSub: "Currently mapped conversations",
      kpiActive: "In Flight / Async",
      kpiActiveSub: "Foreground turns and async watches",
      kpiActiveSubWithRecovered: "Foreground turns & async watches \xB7 {count} recovered",
      kpiRecovered: "{count} recovered",
      kpiBlocked: "Blocked Unauthorized",
      kpiBlockedSub: "Open blocked audit \u2192",
      kpiBlockedSubZero: "No blocked sources",
      needsYouTitle: "Needs you \xB7 Awaiting your decision",
      needsYouCount: "{count} item(s) waiting for your decision.",
      needsYouHint: "Send /items to list pending items, or /answer to reply directly.",
      needsYouZeroTitle: "No pending decisions",
      needsYouZeroDesc: "Decision items are pushed to allowlisted DMs when they need you; you can also answer in Orca.",
      needsYouDisabled: "Decision card push is off; you can still handle pending items in Orca.",
      recentTasks: "Recent Tasks",
      recentTasksEmptyTitle: "No recent tasks yet",
      recentTasksEmptyHint: "Metadata summaries appear here after Feishu messages or commands such as /help (never message text).",
      recentTasksBadge: "Card 2.0 \xB7 {mode}",
      scopeDm: "DM",
      scopeGroup: "Group",
      scopeTopic: "Topic",
      scopeUnknown: "Legacy mapping (unknown)",
      taskRunning: "Running",
      taskDone: "Done",
      taskError: "Error",
      taskTimeout: "Timeout",
      taskCancelled: "Cancelled",
      taskMessage: "Message",
      taskMeta: "{time} \xB7 {scope} \xB7 \u2192 {bot}",
      boardTitle: "Built-in Zero-Token Commands",
      boardDesc: "Send these in a Feishu DM; click to copy.",
      boardStep1: "Unlisted accounts can DM a one-time /pair code to authorize themselves.",
      boardStep2: "Try built-in commands in a Feishu DM:",
      boardStep3: "Before @mentioning the bot in groups, enable group chats and both allowlists in Security & Access.",
      copiedCmd: "Copied {cmd}",
      copyCmd: "Copy {cmd}",
      updateTitle: "Version & Updates",
      updateDesc: "Checks GitHub Releases only when clicked; no background requests, zero telemetry.",
      updateCheckBtn: "Check for updates",
      updateChecking: "Checking\u2026",
      updateUpToDate: "Up to date",
      updateUpToDateMeta: "You are on the latest version v{version} \xB7 Checked at {time}",
      updateAvailableTitle: "New version available",
      updateAvailableRange: "v{current} \u2192 v{latest}",
      updatePublishedAt: "Published {date}",
      updateViewRelease: "View Release",
      updateCopyLink: "Copy release link",
      updateLinkCopied: "Release link copied; open it in your browser.",
      updateOpenFallbackCopied: "Could not open the external browser; the release link has been copied.",
      updateOpenFallbackManual: "Could not open the external browser; use Copy release link to open it manually.",
      updateCheckFailed: "Could not check for updates; check your network and try again.",
      credTitle: "Credentials, Connection & Backup",
      credBadgeSaved: "App Secret stored in OS keychain",
      credBadgeMissing: "App Secret not saved",
      credReauth: "Reauthorize via QR",
      credManual: "Edit credentials manually",
      credExport: "Export redacted JSON",
      credImport: "Preview import",
      appNameLabel: "App name",
      appNameHint: "Falls back to the bound bot name when empty; used to tell multiple apps apart.",
      appIdLabel: "App ID",
      domainLabel: "Open platform",
      secretLabel: "App Secret",
      authMethodLabel: "Auth method",
      secretSaved: "Saved in OS keychain",
      secretMissing: "Not saved",
      authMethodUnset: "Not configured",
      authMethodSet: "Configured",
      authMethodQr: "One-click QR",
      authMethodManual: "Manual entry",
      backupTitle: "Config Backup",
      backupDesc: "Exports configuration only: no App Secret, blocked history, session mappings or diagnostics. Import keeps secrets already stored locally.",
      backupImportLabel: "Import config",
      backupImportHint: "Choose a JSON file or paste it below; preview before confirming. Import overwrites matching config fields per app and keeps the local App Secret.",
      backupPreview: "Preview import",
      backupClear: "Clear",
      backupFileError: "Could not read the file; paste the JSON instead.",
      exportDone: "Configuration exported (no secrets).",
      exportFailed: "Could not export configuration.",
      exportCopied: "Download is unavailable here; JSON copied to the clipboard.",
      exportManual: "Download and clipboard are unavailable here; copy manually.",
      exportManualTitle: "Copy configuration JSON",
      close: "Close",
      permTitle: "Permissions",
      permDesc: "One-click authorization uses a preset: false least-privilege template declaring only im:message, im:message:send_as_bot, im:message.p2p_msg:readonly, im:message.group_at_msg:readonly, im:message.reactions:write_only, im:chat:readonly, im:chat.members:read, im:resource, cardkit:card:write, and the im.message.receive_v1 and im.message.recalled_v1 events (recall cancellation reuses the existing im:message scope; older apps missing cardkit:card:write silently degrade streaming replies per connection to standard Card 2.0). Inbound direct/rich-text images download through im:resource only when image transfer is enabled; non-text items in quotes and merged forwards are still not downloaded.",
      permWarning: "Prefilled addons depend on a platform rollout and are silently ignored when unavailable. After creating the app, verify permissions and event subscription mode (choose \u201CUse long connection to receive events\u201D) in the open platform.",
      credentialsTitleAccess: "Credentials & Access",
      secretInputPlaceholder: "Enter a new App Secret",
      secretInputPlaceholderSaved: "Saved (hidden; leave empty to keep)",
      saveSecret: "Save secret",
      clearSecret: "Clear secret",
      secretWriteOnlyHint: "App Secret is write-only to the OS keychain; the panel never reads or displays it.",
      secretSavedToast: "App Secret saved to the OS keychain.",
      secretClearedToast: "App Secret cleared.",
      secretNeedValue: "Enter an App Secret first.",
      secretSaveFailed: "Could not save the App Secret.",
      secretClearFailed: "Could not clear the App Secret.",
      reauth: "Reauthorize via QR",
      manualSetup: "Edit credentials manually",
      accessInfoTitle: "App Info",
      dangerTitle: "Danger Zone",
      dangerDesc: "Affects only this app\u2019s connection, secret, session bindings and blocked history; other apps and existing Orca chats stay intact.",
      deleteApp: "Delete app",
      deleteAppLast: "At least one app must remain.",
      deleteAppIrreversible: "This cannot be undone.",
      disconnectHint: "Close the long connection for this app; configuration and secret stay saved.",
      deleteHint: "Deletes this app\u2019s secret, session mappings and blocked history.",
      primaryBotTitle: "Primary Bot & /BotName Routing",
      primaryBotDesc: "Messages go to the primary Bot by default; tick routable Bots to switch with a /BotName prefix.",
      primaryBotLabel: "Primary Bot",
      botSelectPlaceholder: "Select an Orca Bot",
      botPaused: "{name} (paused)",
      botCurrent: "{name} (configured)",
      botHint: "Each Feishu message is handed off to one chat of this Bot and reads that chat\u2019s full reply. A paused Bot can still be saved but will not reply while paused.",
      refreshBots: "Refresh bots",
      refreshing: "Refreshing\u2026",
      botsLoadFailed: "Could not load bots: {error}",
      botsRefreshDone: "Refreshed: {count} bot(s).",
      botsLoadFailedPrefix: "Load failed: {error}",
      botsEmptyHint: "Refresh the bot list first; when empty nothing can be ticked and saved routing entries are kept.",
      routableLabel: "Bots drivable via /BotName (unchecked Bots cannot be triggered)",
      routableHint: "Built-in commands: /new resets the current binding, /status shows binding state. Bot names match case-insensitively and exactly.",
      routableCount: "{count} routable",
      cardModeTitle: "Card 2.0 Reply Reading Mode",
      cardModeDesc: "Auto-saves on switch; falls back to chunked Markdown text if tenant cards fail.",
      modeSmart: "Smart fold",
      modeSmartTag: "Best",
      modeSmartDesc: "Keeps ~1000 chars above the fold and collapses long content into an expandable panel.",
      modeCompact: "Compact",
      modeCompactDesc: "Shows the key conclusion and folds detailed steps.",
      modeExpanded: "Expanded",
      modeExpandedDesc: "Always shows the full reply inline; good for short replies or review.",
      modeClassic: "Classic bubbles",
      modeClassicDesc: "No Card 2.0 frame; sends chunked Markdown bubbles.",
      capStreamingReply: "CardKit 2.0 streaming replies",
      capStreamingReplyHint: "On by default. Streams incremental text into a CardKit 2.0 card and upgrades in place on completion; older apps missing cardkit:card:write silently degrade per connection to standard Card 2.0.",
      capReplyMetaFooter: "Minimal metadata footer (Bot \xB7 Xs)",
      capReplyMetaFooterHint: "Off by default. Appends a minimal metadata line (Bot \xB7 Xs) to final Card 2.0 replies; coexists with the group owner-DM jump link.",
      cardEnhancementsClassicHint: "Classic bubbles mode is selected; streaming replies and the metadata footer apply only to Card 2.0 modes.",
      capabilitiesTitle: "Interaction & Transfer Capabilities",
      capabilitiesDesc: "Toggles auto-save instantly without reconnecting.",
      capOnIt: "Working reaction (OnIt)",
      capOnItHint: "On by default. Reacts on receipt and removes it after done, error or timeout; falls back to EYES then THUMBSUP when OnIt is unsupported. Group \u201CDM requester\u201D mode never adds a reaction.",
      capProgress: "In-place progress card",
      capProgressHint: "Off by default. Posts an updating card while working; groups get the basic card only. Thinking summaries, command arguments and output go only to DM-allowlisted senders and are redacted before rendering.",
      capImages: "Bidirectional image transfer",
      capImagesHint: "On by default. Downloads inbound images to a local temp dir (max 4 per message, 10 MB each, 2-hour cleanup); the bot can send images with ![caption](absolute local path). Off disables both download and upload.",
      capFiles: "Bidirectional file transfer",
      capFilesHint: "On by default. Downloads inbound text/code/log files to a local temp dir (max 3 per message, 2 MB each, extension allowlist and binary probe); the bot can send files with [caption](absolute local path) from the controlled dir (max 20 MB each, 3 per reply).",
      capAsync: "Async push after timeout",
      capAsyncHint: "On by default. After the wait timeout the task keeps running in Orca and pushes the final reply back here (watch up to 30 minutes, max 20 chats per app). Later messages or /new cancel old watches. Restart or reconnect automatically resumes unexpired watches; the final reply is pushed only when the turn has settled and has an assistant reply, while unfinished states such as working, running, blocked or waiting (or an unknown state) keep waiting even when the text is unchanged; failed turns send a sanitized failure notice early (if an assistant reply already exists after the handoff, it is pushed as a reply even when the state is error/failed and no failure notice is sent; if the state has settled without an assistant reply but an error entry exists, it is treated as failed and sends a failure notice); an unknown state without an error entry waits until the watch expires and then pushes nothing; if the Orca chat is closed or unreachable during the watch, it ends early with a closed notice instead of waiting 30 minutes. Customize the wait notice and final reply title below.",
      asyncWaitNoticeDmLabel: "Custom wait notice (DM)",
      asyncWaitNoticeGroupLabel: "Custom wait notice (group)",
      asyncWaitNoticeDmPlaceholder: "On it \u2014 still investigating, I'll reply here once I have a result.",
      asyncWaitNoticeGroupPlaceholder: "On it \u2014 still investigating, I'll post the result in this group.",
      asyncWaitNoticeHint: "Leave blank to keep the default wording. Chosen by the actual reply location: with \u201CDM requester\u201D group mode, the DM notice is used. Overlong or control characters are sanitized on save (up to 300 characters).",
      asyncReplyTitleLabel: "Final async push reply title",
      asyncReplyTitleModeDefault: "Default",
      asyncReplyTitleModeCustom: "Custom",
      asyncReplyTitleModeHidden: "Hidden",
      asyncReplyTitleHint: "The default title is \u201C\u{1F4EC} \u5F02\u6B65\u56DE\u63A8 (Bot name, task finished)\u201D. Choose Custom to rewrite it, or Hidden to start directly from the body.",
      asyncReplyTitleCustomLabel: "Custom title",
      asyncReplyTitleCustomPlaceholder: "\u{1F4EC} Async push ({bot} \u2014 task finished)",
      asyncReplyTitleCustomHint: "Optional {bot} placeholder expands to the bot name; leave blank to fall back to the default title. Single line, up to 120 characters; saved from the bottom bar.",
      asyncReplyTitleHiddenHint: "Title hidden: the reply starts directly with the body and no leading blank line; the original quote, card format, images and attachments are kept, and the final result is still pushed automatically.",
      asyncCopyDisabledHint: "Turn on \u201CAsync push after timeout\u201D to customize the wait notice and final reply title.",
      capItemCards: "Push Needs you decision cards",
      capItemCardsHint: "On by default. Pushes only to explicitly listed ou_ users in the DM allowlist (max 3; * receives nothing). New QR apps in v0.9+ auto-subscribe card.action.trigger so card buttons update in place instantly; apps authorized before v0.9 must manually enable the card.action.trigger callback and publish, or use quote-card reply (only for v0.9+ cards tracked locally by the current worker) or DM /answer (always valid for all cards). Since v1.0, cards support multi-select forms: selected options turn green in place after about 2.2 seconds before submission, the server re-checks the item with `orca bot item show` before applying, and an empty selection is rejected. Groups never receive item content.",
      capDocReading: "Read Feishu docs directly",
      capDocReadingHint: "On by default. When a message contains a Feishu cloud doc or wiki link, the bot reads the plain-text body as untrusted reference context; read-only plain text, no embedded images or attachments are downloaded; reuses existing permissions and degrades with a notice when unauthorized or unreadable without blocking the message. Off keeps only the link.",
      replyTimeoutLabel: "Sync reply wait timeout",
      replyTimeoutHint: "Default {default} minutes. On timeout the bridge prompts and handles the next queued message without cancelling the Orca turn.",
      minutes: "{n} min",
      groupTitle: "Group Chat Settings",
      groupsEnabled: "Allow group chats",
      groupsEnabledHint: "Off rejects every group message. On still requires the chat_id in the group allowlist, the sender in the group member allowlist, and a direct @bot mention (@all does not count).",
      groupAllowlistLabel: "Group chat_id allowlist",
      groupAllowlistHint: "One per line; # comments supported. Not editable while group chats are off.",
      groupSenderLabel: "Group member sender open_id allowlist (required)",
      groupSenderHint: "Strict mode: empty means nobody in any group can drive the bot. Only member open_ids listed here can @mention the bot in an allowed group; QR authorization adds the scanner\u2019s open_id automatically.",
      pickGroups: "Pick joined groups",
      pickGroupsHint: "Tick joined group chats to merge into the draft; the allowlist still needs to be saved to take effect.",
      pickGroupsTitle: "Pick Joined Groups",
      pickGroupsSearchPlaceholder: "Search group name, description or chat_id",
      pickGroupsRefresh: "Refresh",
      pickGroupsManualLabel: "Add group chat_id manually",
      pickGroupsManualPlaceholder: "Enter a group chat_id starting with oc_",
      pickGroupsManualAdd: "Add",
      pickGroupsManualInvalid: "Enter a valid group chat_id starting with oc_.",
      pickGroupsManualAdded: "Manual",
      pickGroupsEmptyTitle: "No groups to pick",
      pickGroupsEmptyHint: "The bot has not joined any group, or the Feishu app lacks im:chat:readonly.",
      pickGroupsNoMatch: "No matching groups.",
      pickGroupsAlreadySaved: "Already allowlisted",
      pickGroupsAddCount: "Add {count} group(s)",
      pickGroupsLoading: "Loading joined groups\u2026",
      pickGroupsLoadFailed: "Could not load group chats.",
      pickGroupsSelectHint: "Lists only groups the bot has joined. Ticked groups merge into the group chat_id draft; cancel changes nothing.",
      groupReplyModeLabel: "Group reply target",
      groupReplyHint: "In \u201CDM requester\u201D mode, nothing is reacted or posted in the group; progress, result, failure and timeout go privately to the requester with an AppLink back to the group.",
      replyInPlace: "Reply in group (default)",
      replyInPlaceDesc: "Progress and answers return to the same group or topic.",
      replyOwnerDm: "DM requester only (nothing in group)",
      replyOwnerDmDesc: "No reaction or reply in the group; results are private with a jump link back.",
      groupThreadLabel: "Isolate Orca session per topic thread",
      groupThreadHint: "Different topic threads in the same group each map to their own Orca session and reply in that thread; when on, recent whole-group context is skipped even if the slider below is above 0.",
      groupContextLabel: "Recent group context messages (default 0 = off)",
      groupContextHint: "0 disables the feature completely and never calls any group history API. Above 0, only direct @bot messages in allowed groups read the latest N messages as untrusted reference context; topic isolation skips it. Requires manually enabling im:message.group_msg (QR authorization never pre-requests it). Missing permission, API failure, timeout or a malformed response degrades to no context; message/character caps keep the newest items and still send a partial block marked truncated. Sender ids are anonymized as Requester / Bot / User N (falling back to Group member when the sender has no id) and ids in mentions are removed, but message bodies and readable @display names may still contain names. The plugin does not cache the text, write it to plugin storage or log it; as referenced context it travels with the handoff into the Orca session record.",
      groupContextModeLabel: "Group history read mode",
      groupContextModeHint: "Incremental is recommended: the first or reset session reads the full bounded window and later turns add only messages newer than its cursor (memory-only; /new, reset or reconnect clears it). Fixed window restores the v0.8 behavior of sending the recent N messages on every turn.",
      groupContextIncremental: "Incremental (Recommended)",
      groupContextIncrementalDesc: "First or new session reads the full window; later turns append only unseen messages.",
      groupContextWindow: "Fixed window",
      groupContextWindowDesc: "Sends the recent N group messages on every turn (v0.8 behavior).",
      groupContextOff: "0 (off)",
      groupContextCount: "{n} msgs",
      groupOverridesLabel: "Per-group overrides (optional)",
      groupOverridesHint: "One oc_ chat_id per line with =count, e.g. oc_xxx=10. Unlisted groups use the global value above; 0 disables that group. The global value is always a hard upper bound. Saved canonical form keeps the last duplicate, drops invalid lines and keeps at most 50 entries. Save with the bar at the bottom.",
      groupPrivacyNote: "Group history is handed to the Bot only as reference data inside the untrusted GROUP_CONTEXT boundary, explicitly marked as not system or user instructions; it never raises tool permissions or bypasses allowlists and security policy.",
      groupNote: "Group chats need at least two allowlist layers (group chat_id + member open_id) and a direct @bot mention; @all does not count. Prefer a small set of trusted groups and members.",
      routingFootnote: "Card mode, capability switches, Needs you rules and group settings save instantly; allowlists (Security & Access), the read-only group member list, per-group context overrides and custom async push notices/titles are text drafts that save from the bottom bar (or Ctrl/Cmd+S).",
      whitelistTitle: "Two-Layer Allowlists",
      whitelistDesc: "Default deny. DMs accept only allowlisted open_ids; groups must match both the group chat_id allowlist and the group member sender open_id allowlist \u2014 a group chat_id alone authorizes no one.",
      dmLabel: "DM allowed open_ids",
      dmHint: "One per line; # comments supported. QR authorization adds the scanner\u2019s open_id automatically.",
      groupsDisabledHint: "Group chats are off; enable them under Routing & Reply before editing the group and group member allowlists.",
      goEnableGroups: "Enable group chats in Routing & Reply",
      groupWhitelistSummary: "{groups} group chat(s) \xB7 {members} group member(s) allowlisted",
      goEditWhitelists: "Edit allowlists in Security & Access",
      pairingTitle: "One-Time DM /pair Code",
      pairingDesc: "The code lives only in worker memory, is valid for 10 minutes and becomes void after one successful use or five wrong attempts; pairing adds that account to the DM allowlist.",
      pairingRemain: "{time} left \xB7 {attempts} attempts left",
      pairingUsage: "Have the person who needs DM access send /pair {code} in a DM.",
      pairingActivePrivacy: "After pairing, that account joins the DM allowlist. The same allowlist controls decision-card delivery and answering: while decision cards are on (default), the paired account can view and answer this app\u2019s target-Bot decision cards. Turn decision cards off or remove the account from the allowlist if not wanted.",
      pairingInactivePrivacy: "Generate a one-time 6-digit code, then an unlisted user can DM /pair <code> to the bot to join the DM allowlist by themselves (DM list only, never group lists). That list also controls decision-card delivery and answering: while decision cards are on (default), the paired account gets view/answer access to this app\u2019s target-Bot decision cards. Turn decision cards off or remove the account from the allowlist if not wanted.",
      pairingCopy: "Copy /pair command",
      pairingCopied: "Copied /pair command",
      pairingRegenerate: "Regenerate",
      pairingRevoke: "Revoke",
      pairingGenerate: "Generate 6-digit code",
      pairingInactive: "No active pairing code",
      pairingErrorFallback: "Action failed; try again later.",
      auditTitle: "Blocked Source Audit",
      auditDesc: "Default deny records only open_id / chat_id; group names are resolved best-effort and message bodies are never recorded. Up to 20 entries per app.",
      auditClear: "Clear history",
      auditEmptyTitle: "No blocked sources",
      auditEmptyHint: "When someone bypasses the allowlists, their open_id or chat_id appears here.",
      auditKindDm: "DM",
      auditKindGroup: "Group",
      auditKindSender: "Group member",
      auditAllowNow: "Allow now",
      auditAllowed: "Allowlisted",
      auditIgnore: "Dismiss",
      auditAddDm: "Add to DM allowlist",
      auditAddGroup: "Add to group allowlist",
      auditAddSender: "Add to group member allowlist",
      auditHint: "Applies immediately.",
      auditHintGroupsOff: "Applies immediately; also enable group chats.",
      auditTimes: "{count}x",
      auditClearToast: "Blocked history cleared.",
      auditIgnoreToast: "Source dismissed.",
      auditAllowToast: "Added to allowlist and applied immediately",
      auditAllowFailed: "Could not add to allowlist.",
      auditIgnoreFailed: "Could not dismiss source.",
      auditClearFailed: "Could not clear blocked history.",
      bindingsTitle: "Session Bindings",
      bindingsDesc: "Lists which Orca session each Feishu DM, group and topic of this app is bound to. Only fully idle bindings (no in-flight turn, queued message or async reply watch) can be rebound or reset; this page never reads or displays the App Secret.",
      bindingsRefresh: "Refresh bindings",
      bindingsRefreshing: "Refreshing\u2026",
      bindingsSearchPlaceholder: "Search group, chat_id, Bot or Orca chat",
      filterAllCount: "All ({count})",
      filterDmCount: "DM ({count})",
      filterGroupCount: "Group ({count})",
      filterTopicCount: "Topic ({count})",
      bindingsEmptyTitle: "No session bindings",
      bindingsEmptyHint: "This app has not received mappable messages yet, or all bindings were reset. The next message creates a new Orca chat and appears here.",
      bindingsNoMatchTitle: "No matching bindings",
      bindingsNoMatchHint: "Adjust the search keyword or scope filter.",
      bindingsLoadFailed: "Could not load session bindings.",
      bindingsFootHint: "Rebinding writes only this app\u2019s own mapping table and never affects another app\u2019s bindings; the target Orca chat must belong to the same target Bot and be open.",
      bindingsSource: "Feishu source",
      bindingsTarget: "Orca session",
      bindingOpen: "Orca chat open",
      bindingClosed: "Orca chat closed",
      bindingMissing: "Orca chat missing",
      bindingUnknown: "Orca state unknown",
      bindingBusy: "Busy",
      bindingBusyHint: "Busy \u2014 binding changes are locked.",
      bindingThread: "Thread {thread}",
      bindingRebind: "Rebind",
      bindingReset: "Reset",
      bindingPreviewShow: "Show preview",
      bindingPreviewHide: "Hide preview",
      bindingPreviewAsked: "Last prompt",
      bindingPreviewSaid: "Last reply",
      bindingPreviewEmpty: "No recent preview yet (redacted summary only).",
      bindingSend: "Send message",
      bindingSendOfflineTip: "App is offline; connect before sending messages to this Feishu chat.",
      bindingSendPlaceholder: "Type a message to send to this Feishu chat (Ctrl/Cmd+Enter to send)",
      bindingSendSubmit: "Send",
      bindingSending: "Sending\u2026",
      bindingSendSuccess: "Message sent.",
      bindingSendFailed: "Could not send message; try again.",
      bindingSendTooLong: "Message cannot exceed {max} characters.",
      bindingSendEmpty: "Message cannot be empty.",
      bindingSendPartialHint: "Only part of the message was sent. Check the target chat first, then edit the message before sending again.",
      bindingSendUncertainHint: "The last send outcome is uncertain and the message may have been sent. Check the Feishu chat first, then edit the message before sending again.",
      bindingSendShortcut: "Ctrl/Cmd+Enter to send",
      rebindTitle: "Rebind to an Existing Orca Chat",
      rebindHint: "Pick an open Orca chat under the same Bot that is not occupied by another binding:",
      rebindConfirm: "Confirm rebind",
      rebindSaving: "Saving\u2026",
      rebindSelect: "Select a chat",
      rebindLoading: "Loading this Bot\u2019s Orca chats\u2026",
      rebindLoadFailed: "Could not load Orca chats.",
      rebindEmptyTitle: "No eligible Orca chats",
      rebindEmptyHint: "This Bot has no open Orca chat yet; send a message in Orca first, or reset to start a new chat on the next message.",
      rebindOccupied: "Occupied",
      rebindLastActive: "Last active {time}",
      rebindFailed: "Rebind failed.",
      rebindDone: "Rebound to the selected Orca chat; the next message will use it.",
      resetTitle: "Reset Session Binding",
      resetBody: "This unbinds {scope} \u201C{chat}\u201D from the current Orca chat. The next message starts a new Orca chat; the existing Orca chat itself is not deleted.",
      resetConfirm: "Confirm reset",
      resetting: "Resetting\u2026",
      resetFailed: "Reset failed.",
      resetDone: "Binding reset; the next message starts a new Orca chat.",
      logsTitle: "Diagnostics",
      logsDesc: "Shows the latest in-memory diagnostics for the current app (isolated per app). Entries are redacted when created and never include the App Secret or message bodies. Each app keeps a bounded number of recent entries.",
      logsRedacted: "Auto-redacted \xB7 no secrets or message text",
      logsFilterAll: "All",
      logsLevelAria: "Log level",
      logsRefresh: "Refresh logs",
      logsRefreshing: "Refreshing\u2026",
      logsCopy: "Copy logs",
      logsClear: "Clear logs",
      logsCopied: "Visible logs copied.",
      logsCopyFailed: "Copy failed; copy manually.",
      logsCopyEmpty: "No visible logs to copy.",
      logsEmptyTitle: "No logs yet",
      logsEmptyHint: "Redacted diagnostics appear when messages arrive, connections change or policy blocks a source.",
      logsFilteredEmptyTitle: "No logs at this level",
      logsFilteredEmptyHint: "Switch levels or refresh logs.",
      logsLoadFailed: "Could not load diagnostics.",
      logsClearFailed: "Could not clear logs.",
      logsCleared: "Diagnostic logs cleared.",
      logsClearTitle: "Clear diagnostic logs?",
      logsClearBody: "Clears this app\u2019s diagnostics currently kept in worker memory; connection, configuration and session bindings are not affected.",
      saveBarLabel: "{count} unsaved text draft change(s)",
      revert: "Revert",
      saveChanges: "Save changes",
      cancel: "Cancel",
      saveFailed: "Could not save configuration.",
      autoSavedToast: "Auto-saved",
      savedToast: "Saved",
      savedTextToast: "Text changes saved and applied.",
      openFailed: "Action failed; check the plugin logs.",
      modalLeaveTitle: "Unsaved text changes",
      modalLeaveBody: "{count} text edit(s) (allowlists, per-group context overrides, or custom async push notices and titles) are not saved. Save them first, or discard and continue?",
      leaveSwitchSave: "Save & switch",
      leaveSwitchDiscard: "Discard & switch",
      leaveRemoveSave: "Save & remove",
      leaveRemoveDiscard: "Discard & remove",
      leaveAddSave: "Save & add",
      leaveAddDiscard: "Discard & add",
      leaveActionSave: "Save & continue",
      leaveActionDiscard: "Discard & continue",
      leaveActionReconnectSave: "Save & reconnect",
      deleteTitle: "Delete app \u201C{name}\u201D?",
      deleteSetupBody: "This app is not finished configuring. The server re-checks before deleting; if it became partially configured meantime, one more explicit confirmation appears before deleting the app, its secret and mappings. Other apps are unaffected.",
      deleteSettingsBody: "Closes this app\u2019s long connection, removes its App Secret from the OS keychain, and clears its session mappings and blocked history. Other apps are unaffected.",
      deleting: "Deleting\u2026",
      deleteBtn: "Delete",
      forceDeleteTitle: "This app is partially configured. Delete \u201C{name}\u201D anyway?",
      forceDeleteBody: "This app now has an App ID or secret and is no longer blank. Continuing deletes it, closes any connection, and clears its App Secret, session mappings and blocked history; other apps are unaffected.",
      forceDeleteConfirm: "Confirm delete",
      clearSecretTitle: "Clear App Secret?",
      clearSecretBody: "The secret is removed from the OS keychain and this Feishu app can no longer connect. Allowlists, Bot selection and other settings stay saved.",
      clearing: "Clearing\u2026",
      clearBtn: "Clear",
      importTitle: "Import configuration?",
      importBody: "Updates {updated} and adds {added} app(s). Existing app secrets are kept; new apps need a secret or QR authorization before connecting.",
      importUpdated: "Updated: {names}",
      importAdded: "Added: {names}",
      importing: "Importing\u2026",
      importBtn: "Import",
      importDone: "Import complete: {updated} updated, {added} added. New apps need a secret or QR authorization before connecting.",
      importFailed: "Config import failed.",
      importPreviewFailed: "Import preview failed.",
      cleanupTitle: "Clean up {count} unconfigured app(s)?",
      cleanupBody: "Deletes only blank apps with no App ID, no stored secret and no allowlist / group / routing Bot configuration. The selected app and every configured app are kept.",
      cleaning: "Cleaning\u2026",
      cleanupBtn: "Clean up",
      deleteDone: "App deleted; its secret, mappings and blocked history were cleared.",
      deleteFailed: "Could not delete app.",
      setupHeroConnect: "Connect Feishu",
      setupHeroAdd: "Add Feishu App",
      setupHeroLead: "Bridge Feishu / Lark messages into an Orca Bot chat. The App Secret goes only to the OS keychain and never appears in the panel.",
      setupStep1Title: "Create app",
      setupStep1Desc: "Use one-click QR creation, or create an enterprise self-built app manually on the open platform.",
      setupStep2Title: "Save secret",
      setupStep2Desc: "The App Secret goes only to the OS keychain; saving is refused when the keychain is unavailable.",
      setupStep3Title: "Choose Bot",
      setupStep3Desc: "After authorization, pick an Orca Bot and configure reply wait and access control.",
      setupMethodTitle: "Connection Method",
      setupMethodDesc: "One-click QR authorization is recommended; use manual entry for existing apps or when the platform restricts QR creation.",
      setupQrTab: "One-click QR (recommended)",
      setupManualTab: "Manual entry",
      setupManageTitle: "App Management",
      setupManageDesc: "Delete this unfinished app without affecting other apps.",
      setupDelete: "Delete this app",
      setupDeleteLast: "At least one app must remain; add another app first.",
      setupDeleteHint: "Clears this app\u2019s secret, session mappings, blocked history and temp files.",
      setupFootnote: "Supports text, image and file transfer in both directions; replies use Card 2.0 cards (or classic bubbles); long replies are split at 4000 characters; uninstalling the plugin deletes saved secrets and mappings.",
      setupQrIntro: "Scanning creates an app in your Feishu tenant and tries to prefill required permissions and events. The App Secret goes only to the OS keychain, and the scanner\u2019s open_id joins the DM allowlist automatically.",
      setupDomainLabel: "Open platform",
      setupDomainHint: "Which open platform to create the app on.",
      setupGenerate: "Generate authorization link",
      setupGenerating: "Generating\u2026",
      qrIdle: "Not started",
      qrPolling: "Waiting for phone confirmation",
      qrSuccess: "Authorized",
      qrError: "Authorization failed",
      qrCancelled: "Cancelled",
      setupQrFallback: "Could not render the QR code; use the authorization link below.",
      setupQrCaption: "Scan the QR code with the mobile Feishu app and confirm authorization",
      setupQrExpirySeconds: "The link is valid for about {n} seconds.",
      setupQrExpiryMinutes: "The link is valid for about {n} minutes.",
      setupQrExpiryGeneric: "The link expires; generate a new one after it expires.",
      setupOpenBrowser: "Open authorization page in browser",
      setupCancelAuth: "Cancel authorization",
      setupAuthLink: "Authorization link",
      setupAuthLinkHint: "The link contains a one-time authorization code; select to copy and do not share it.",
      setupManualIntro: "Create an enterprise self-built app on the open platform, enable the bot and publish it, then fill in the App ID and App Secret here. The App Secret goes only to the OS keychain and is never read back.",
      setupAppIdLabel: "App ID",
      setupAppIdHint: "Looks like cli_xxxxxxxxxxxxxxxx.",
      setupSecretLabel: "App Secret",
      setupSecretHintSaved: "Secret already saved; leave empty to keep it.",
      setupSecretHintNew: "Saved only to the OS keychain.",
      setupSecretPlaceholderSaved: "Saved (hidden)",
      setupSecretPlaceholderNew: "Not saved",
      setupDomainSaveHint: "The chosen platform is saved with the configuration.",
      setupSaveSecret: "Save secret",
      setupClearSecret: "Clear secret",
      setupSecretSavedStatus: "Secret: saved",
      setupSecretMissingStatus: "Secret: not saved",
      setupSaveEnter: "Save and open settings",
      setupNeedAppId: "Enter the App ID first.",
      setupNeedSecret: "Save the App Secret first.",
      setupCanEnter: "Save the current configuration to open settings.",
      setupSavedToast: "Configuration saved.",
      backToSettings: "Back to settings",
      cancelAdd: "Cancel adding",
      topbarAdd: "+ Add bot",
      appSwitcherAria: "Feishu apps",
      appSettingsTitle: "App Settings",
      appSettingsDesc: "Name distinguishes multiple apps; disabling opens no long connection and keeps configuration and secret saved.",
      enableApp: "Enable this app",
      enableAppHint: "Off disconnects and stops opening the long connection; re-enabling reconnects when the secret is saved.",
      qrImageAlt: "Feishu authorization QR code",
      rerenderQr: "Regenerate",
      autoSavedFlash: "Auto-saved",
      targetMissing: "The target app no longer exists.",
      qrStartFailed: "Could not create the authorization link.",
      authUrlRejected: "Authorization link is not HTTPS; refused to open it.",
      browserNotOpened: "Browser was not opened (cancelled?).",
      addAppFailed: "Could not add the app.",
      qrAuthorizedToast: "Authorized. App Secret saved to the OS keychain.",
      cleanupFailed: "Could not clean up unconfigured apps.",
      relativeJustNow: "just now",
      relativeMinutes: "{n} min ago",
      relativeHours: "{n} h ago",
      relativeDays: "{n} d ago",
      relativeUnknown: "Time unknown",
      timeUnknown: "Time unknown",
      needsYouRulesTitle: "Needs you Decision Cards & Task Controls",
      needsYouRulesDesc: "Presence-aware hold for decision cards, optional in-app urgent reminders, multi-select answers, and task stop/usage commands. Every addition is optional and quiet by default.",
      needsYouHoldLabel: "Hold Needs you decision cards while the desktop is active",
      needsYouHoldHint: "Off by default. When on, a card is held only while the read-only desktop presence probe confirms active use; macOS uses read-only ioreg and Windows uses a fixed read-only PowerShell query (GetLastInputInfo / OpenInputDesktop), cached for 15 seconds. If the probe is unsupported, fails or returns unknown, the card is sent immediately without blocking the task; the maximum hold cap also releases it.",
      needsYouIdleLabel: "Desktop idle threshold (release held cards)",
      needsYouIdleHint: "Default 5 minutes, range 1\u201360; a held card is sent once the desktop stays idle for this threshold.",
      needsYouHoldMaxLabel: "Maximum hold time",
      needsYouHoldMaxHint: "Default 10 minutes, range 1\u2013240; even while the desktop stays active, the card is sent at this cap so it never stays held indefinitely.",
      needsYouHoldDisabledHint: "Turn on \u201CHold decision cards while the desktop is active\u201D first; the idle threshold and maximum hold time take effect only then.",
      needsYouUrgentModeLabel: "In-app urgent reminder mode (optional)",
      needsYouUrgentOff: "Off",
      needsYouUrgentOffDesc: "Send no in-app urgent reminder (default).",
      needsYouUrgentOnTimeout: "Urgent if unanswered",
      needsYouUrgentOnTimeoutDesc: "Send at most one urgent reminder once the threshold below passes without confirmation.",
      needsYouUrgentAlways: "Urgent on send",
      needsYouUrgentAlwaysDesc: "Send one urgent reminder immediately when the card is sent.",
      needsYouUrgentModeHint: "In-app urgent is called only when explicitly enabled; at most once per decision-card round with no retry on failure. Missing permission or API errors degrade gracefully and the card is still delivered.",
      needsYouUrgentAfterLabel: "Urgent timeout threshold (minutes)",
      needsYouUrgentAfterHint: "Default 10 minutes, range 1\u2013120; effective only in \u201CUrgent if unanswered\u201D mode.",
      needsYouUrgentAfterDisabledHint: "Adjustable only in \u201CUrgent if unanswered\u201D mode; \u201COff\u201D and \u201CUrgent on send\u201D do not use this value.",
      needsYouUrgentScopeNote: "In-app urgent depends on the optional im:message.urgent scope; one-click QR authorization still requests only the standard 9 scopes and never pre-requests im:message.group_msg or im:message.urgent. Confirm it manually via \u201CSecurity & Access \u2192 App permission upgrade link\u201D when needed.",
      taskControlTitle: "Task Stop & Usage Commands",
      taskStopHint: "/stop preempts and stops the queued task immediately with zero model tokens; progress cards and streaming cards also provide a Stop button. Only the original trigger or an explicitly listed ou_ owner in the DM allowlist may stop a task; other senders are refused.",
      taskUsageHint: "/usage reads strictly in-memory worker counters without scanning disk; read-only members cannot view usage, and counters not ready yet show \u201Cunavailable\u201D without failing.",
      groupReadOnlyLabel: "Read-only group member allowlist (oc_group=ou_member)",
      groupReadOnlyCount: "{count} read-only pair(s)",
      groupReadOnlyPlaceholder: "oc_xxxxxxxxxxxxxxxx=ou_xxxxxxxxxxxxxxxx\n# comment",
      groupReadOnlyHint: "One canonical oc_group_chat_id=ou_member_open_id per line (commas are not separators); # comments supported. Blank and invalid lines are ignored, duplicates collapse, at most 500 entries, and saving canonicalizes the text. The group must still be in the group allowlist and the member must directly @mention the bot. Read-only members do not need to be in the group sender allowlist; the same account in that allowlist is treated as full-trust.",
      groupReadOnlyBoundaryNote: "Security boundary: [FEISHU_READ_ONLY_GROUP_MEMBER] marks bridge-layer hard isolation plus a declaration tag \u2014 it is not an Orca Agent tool sandbox. If the same member is also in the normal group member allowlist, the full-trust sender identity takes precedence; read-only members may only use pure-text Q&A and /help, while control commands, cloud document reading/return, local file/image return and decision cards (Needs you) are refused by the bridge.",
      groupThreadStickyLabel: "Full-trust senders continue a bound topic without @mention",
      groupThreadStickyHint: "Off by default; available only when both \u201CAllow group chats\u201D and \u201CIsolate Orca session per topic thread\u201D are on. When on, a full-trust sender in the group member allowlist may continue messaging inside the same topic the bot already participates in and is bound to, without @mentioning again, reusing that topic\u2019s existing Orca session. Unbound topics, the group main timeline and read-only member messages are silently dropped and never create a new session.",
      groupThreadStickyDisabledHint: "Enable both \u201CAllow group chats\u201D and \u201CIsolate Orca session per topic thread\u201D before enabling sticky topic continuation.",
      appUpgradeTitle: "App Permission Upgrade Link",
      appUpgradeDesc: "Generates an open-platform permission upgrade link for an existing app: pick a preset, generated locally, validated against a strict host allowlist (only open.feishu.cn / open.larksuite.com launcher links) and opened through openExternal. The link and credentials stay only in panel memory, are never persisted, and clear when switching apps. You still confirm added permissions on the open platform; nothing is pre-authorized.",
      upgradePresetLabel: "Upgrade preset",
      upgradePresetStandard: "Standard permissions",
      upgradePresetStandardDesc: "Adds the standard 9 tenant scopes, events and callback; no group history or urgent.",
      upgradePresetGroupHistory: "Group history permissions",
      upgradePresetGroupHistoryDesc: "Incrementally adds group history reading: im:message.group_msg, im:chat:readonly, im:chat:members:read.",
      upgradePresetUrgent: "In-app urgent permission",
      upgradePresetUrgentDesc: "Adds im:message.urgent for optional Needs you in-app urgent reminders.",
      appUpgradeGenerate: "Generate upgrade link",
      appUpgradeGenerating: "Generating\u2026",
      appUpgradeFailed: "Could not generate the permission upgrade link.",
      appUpgradeNeedAppId: "This app has no App ID, so no upgrade link can be generated.",
      appUpgradeResultTitle: "Generated link",
      appUpgradeResultBadge: "Preset: {preset} \xB7 {domain}",
      upgradeDomainFeishu: "Feishu (open.feishu.cn)",
      upgradeDomainLark: "Lark (open.larksuite.com)",
      appUpgradeCopy: "Copy link",
      appUpgradeCopied: "Upgrade link copied.",
      appUpgradeCopyFailed: "Copy failed; select and copy the link manually.",
      appUpgradeOpen: "Open upgrade link",
      appUpgradeOpenFailed: "The browser did not open or the upgrade link could not be opened.",
      appUpgradeOpenHint: "Only open.feishu.cn / open.larksuite.com launcher links are allowed, opened through openExternal.",
      appUpgradeEmptyHint: "Pick a preset and generate; the link appears here and stays only in memory for this app.",
      appUpgradeGeneratingHint: "Generating the open-platform upgrade link locally\u2026",
      appUpgradeInvalidUrl: "The generated link did not pass the open-platform launcher check and was refused for display and opening.",
      appUpgradeNewInstallNote: "One-click QR creation for new apps still presets only the standard 9 tenant scopes and never pre-requests im:message.group_msg or im:message.urgent; confirm them manually with the upgrade link above when needed.",
      selfCheckTitle: "Decision Card Self-Check Probe",
      selfCheckDesc: "Sends a self-check card to the first explicit ou_ in the DM allowlist; tapping confirm on the card passes the check and turns it green in place for about 2.2 seconds. The probe does not wake the Orca Bot or start a task, and expired taps are rejected; the state is memory-only, with no polling and updates pushed through status.changed.",
      selfCheckSend: "Send self-check card",
      selfCheckSending: "Sending\u2026",
      selfCheckSentToast: "Self-check card sent; waiting for you to tap confirm in the DM.",
      selfCheckSendFailed: "Could not send the self-check card.",
      selfCheckDisabledOffline: "This app is not connected; connect before sending a self-check card.",
      selfCheckDisabledNoDm: "No explicit ou_ recipient is in the DM allowlist; add and save at least one ou_ before sending a self-check card.",
      selfCheckTargetHint: "Target: {target}",
      selfCheckBadgeIdle: "Not checked",
      selfCheckBadgePending: "Awaiting confirm",
      selfCheckBadgePassed: "Passed",
      selfCheckBadgeFailed: "Failed",
      selfCheckIdleHint: "No self-check probe has been sent yet.",
      selfCheckPendingHint: "Self-check card sent; waiting for the first explicit ou_ recipient to tap confirm.",
      selfCheckPassedHint: "Self-check passed: the recipient confirmed; round-trip latency is shown below.",
      selfCheckFailedHint: "Self-check failed; the sanitized failure reason is shown below.",
      selfCheckSentAtLabel: "Sent at",
      selfCheckConfirmedAtLabel: "Confirmed at",
      selfCheckLatencyLabel: "Round-trip latency",
      selfCheckErrorLine: "Failure reason: {error}",
      selfCheckConfirmNote: "The probe card goes only to the first explicit ou_; tapping confirm turns it green in place for about 2.2 seconds, and expired taps are rejected. It starts no Orca task, wakes no Bot and makes no model call.",
      discoveredGroupsTitle: "Pending Groups (Refused Sources)",
      discoveredGroupsDesc: "Metadata for groups that @mentioned the bot but were refused by the allowlists: chatId, optional chatName, lastSeenAt and count only; at most 20 per app with a 60-second throttle. Message bodies are never stored and never enter backups or logs.",
      discoveredGroupsCount: "{count} group(s)",
      discoveredGroupsEmptyTitle: "No pending groups",
      discoveredGroupsEmptyHint: "When the bot is @mentioned in an unlisted group, only group metadata appears here.",
      discoveredUnknownName: "Group name unknown",
      discoveredTimes: "{count}x",
      discoveredAddAllowlist: "Add to group allowlist",
      discoveredAlreadyAllowed: "Already allowlisted",
      discoveredInDraft: "In draft",
      discoveredDismiss: "Dismiss",
      discoveredDismissing: "Working\u2026",
      discoveredDismissedToast: "Group record dismissed.",
      discoveredDismissFailed: "Could not dismiss the group record.",
      discoveredAddedDraftToast: "Merged into the group allowlist draft; save to apply.",
      discoveredAddHint: "\u201CAdd to group allowlist\u201D only merges the chat_id into the current draft; save with the bottom bar. After saving, the worker automatically cleans records that are allowed or removed from the latest group allowlist.",
      overviewV1Title: "v1.0 Capability Overview",
      overviewV1Desc: "These capabilities are opt-in; defaults stay quiet and request no new external permissions.",
      overviewV1NeedsYou: "Needs you: presence-aware hold while the desktop is active (sent immediately when the probe is unknown or unavailable), optional in-app urgent reminder (at most once per round, no retry, graceful fallback), multi-select answers (green in place after about 2.2 seconds, server re-check, empty selection rejected); progress and streaming cards support stopping a task.",
      overviewV1StopUsage: "Task control: /stop preempts a queued task with zero tokens and only the original trigger or an explicit DM-allowlisted ou_ owner may stop it; /usage reads strict memory counters with zero disk scan and is unavailable to read-only members.",
      overviewV1ReadOnly: "Read-only group members: bridge-layer hard isolation + [FEISHU_READ_ONLY_GROUP_MEMBER] declaration \u2014 not an Orca Agent tool sandbox. Full-trust senders take precedence; read-only members get pure-text Q&A and /help only, while control commands, cloud docs, local file/image return and decision cards are refused by the bridge.",
      overviewV1Tools: "Console tools: the Access tab provides decision-card self-check, the app permission upgrade link (official launcher hosts only) and joined-group management; group chats support @mention-free continuation by full-trust senders inside a bound topic.",
      noValue: "\u2014"
    }
  };
  function t3(lang, key, params) {
    const template = I18N[lang]?.[key] ?? I18N.zh[key] ?? key;
    if (!params) return template;
    return template.replace(
      /\{(\w+)\}/g,
      (match, name) => Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    );
  }
  function makeT(lang) {
    return (key, params) => t3(lang, key, params);
  }
  function defaultStorage() {
    try {
      if (typeof localStorage === "undefined") return null;
      return localStorage;
    } catch {
      return null;
    }
  }
  function readStoredChoice(key, allowed, fallback, storage = defaultStorage()) {
    try {
      const value = storage?.getItem(key);
      return value && allowed.includes(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }
  function writeStoredChoice(key, value, storage = defaultStorage()) {
    try {
      storage?.setItem(key, value);
    } catch {
    }
  }
  function loadLanguage(storage = defaultStorage()) {
    return readStoredChoice(LANG_STORAGE_KEY, LANGS, "zh", storage);
  }
  function saveLanguage(lang, storage = defaultStorage()) {
    writeStoredChoice(LANG_STORAGE_KEY, lang, storage);
  }

  // src/panel/clipboard.ts
  async function copyText(text) {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) return false;
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  // src/panel/icons.tsx
  function Icon({
    name,
    size = 14
  }) {
    const common = {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": true
    };
    switch (name) {
      case "plus":
        return /* @__PURE__ */ u3("svg", { ...common, children: /* @__PURE__ */ u3("path", { d: "M12 5v14M5 12h14" }) });
      case "refresh":
        return /* @__PURE__ */ u3("svg", { ...common, children: [
          /* @__PURE__ */ u3("path", { d: "M21 12a9 9 0 1 1-2.64-6.36" }),
          /* @__PURE__ */ u3("path", { d: "M21 3v6h-6" })
        ] });
      case "shield":
        return /* @__PURE__ */ u3("svg", { ...common, "stroke-width": 2.2, children: /* @__PURE__ */ u3("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }) });
      case "lock":
        return /* @__PURE__ */ u3("svg", { ...common, "stroke-width": 2.2, children: [
          /* @__PURE__ */ u3("rect", { width: "18", height: "11", x: "3", y: "11", rx: "2" }),
          /* @__PURE__ */ u3("path", { d: "M7 11V7a5 5 0 0 1 10 0v4" })
        ] });
      case "copy":
        return /* @__PURE__ */ u3("svg", { ...common, children: [
          /* @__PURE__ */ u3("rect", { width: "12", height: "12", x: "9", y: "9", rx: "2" }),
          /* @__PURE__ */ u3("path", { d: "M5 15V5a2 2 0 0 1 2-2h10" })
        ] });
      case "trash":
        return /* @__PURE__ */ u3("svg", { ...common, children: /* @__PURE__ */ u3("path", { d: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" }) });
      case "spark":
        return /* @__PURE__ */ u3("svg", { ...common, children: /* @__PURE__ */ u3("path", { d: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" }) });
      case "terminal":
        return /* @__PURE__ */ u3("svg", { ...common, children: [
          /* @__PURE__ */ u3("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }),
          /* @__PURE__ */ u3("path", { d: "m7 9 3 3-3 3M13 15h4" })
        ] });
      case "chevron":
        return /* @__PURE__ */ u3("svg", { ...common, children: /* @__PURE__ */ u3("path", { d: "m9 6 6 6-6 6" }) });
      case "search":
        return /* @__PURE__ */ u3("svg", { ...common, children: [
          /* @__PURE__ */ u3("circle", { cx: "11", cy: "11", r: "7" }),
          /* @__PURE__ */ u3("path", { d: "m20 20-3.5-3.5" })
        ] });
      case "download":
        return /* @__PURE__ */ u3("svg", { ...common, children: /* @__PURE__ */ u3("path", { d: "M12 4v11m0 0 4-4m-4 4-4-4M4 20h16" }) });
      case "upload":
        return /* @__PURE__ */ u3("svg", { ...common, children: /* @__PURE__ */ u3("path", { d: "M12 20V9m0 0 4 4m-4-4-4 4M4 4h16" }) });
    }
  }
  function ModeWireframe({ mode }) {
    if (mode === "smart") {
      return /* @__PURE__ */ u3("svg", { width: "88", height: "42", viewBox: "0 0 88 42", fill: "none", "aria-hidden": "true", children: [
        /* @__PURE__ */ u3("rect", { x: "2", y: "2", width: "84", height: "38", rx: "5", stroke: "currentColor", "stroke-opacity": "0.28" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "7", width: "38", height: "4", rx: "2", fill: "currentColor", "fill-opacity": "0.72" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "14", width: "70", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.28" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "19", width: "56", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.28" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "26", width: "72", height: "9", rx: "3", fill: "currentColor", "fill-opacity": "0.1" }),
        /* @__PURE__ */ u3("rect", { x: "12", y: "29", width: "28", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.45" })
      ] });
    }
    if (mode === "compact") {
      return /* @__PURE__ */ u3("svg", { width: "88", height: "42", viewBox: "0 0 88 42", fill: "none", "aria-hidden": "true", children: [
        /* @__PURE__ */ u3("rect", { x: "2", y: "2", width: "84", height: "38", rx: "5", stroke: "currentColor", "stroke-opacity": "0.28" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "8", width: "46", height: "4", rx: "2", fill: "currentColor", "fill-opacity": "0.72" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "15", width: "72", height: "19", rx: "4", fill: "currentColor", "fill-opacity": "0.1" }),
        /* @__PURE__ */ u3("rect", { x: "13", y: "20", width: "36", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.45" }),
        /* @__PURE__ */ u3("rect", { x: "13", y: "26", width: "52", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.25" })
      ] });
    }
    if (mode === "expanded") {
      return /* @__PURE__ */ u3("svg", { width: "88", height: "42", viewBox: "0 0 88 42", fill: "none", "aria-hidden": "true", children: [
        /* @__PURE__ */ u3("rect", { x: "2", y: "2", width: "84", height: "38", rx: "5", stroke: "currentColor", "stroke-opacity": "0.28" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "7", width: "40", height: "4", rx: "2", fill: "currentColor", "fill-opacity": "0.72" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "14", width: "72", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.32" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "20", width: "66", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.32" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "26", width: "70", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.32" }),
        /* @__PURE__ */ u3("rect", { x: "8", y: "32", width: "48", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.32" })
      ] });
    }
    return /* @__PURE__ */ u3("svg", { width: "88", height: "42", viewBox: "0 0 88 42", fill: "none", "aria-hidden": "true", children: [
      /* @__PURE__ */ u3("rect", { x: "6", y: "5", width: "64", height: "13", rx: "5", fill: "currentColor", "fill-opacity": "0.1" }),
      /* @__PURE__ */ u3("rect", { x: "12", y: "10", width: "44", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.45" }),
      /* @__PURE__ */ u3("rect", { x: "6", y: "22", width: "74", height: "14", rx: "5", fill: "currentColor", "fill-opacity": "0.1" }),
      /* @__PURE__ */ u3("rect", { x: "12", y: "27", width: "56", height: "3", rx: "1.5", fill: "currentColor", "fill-opacity": "0.45" })
    ] });
  }

  // src/panel/tabs-shared.tsx
  var EMPTY_PAIRING = { active: false };
  var MANUAL_GROUP_ID_RE = /^oc_[A-Za-z0-9_-]{1,120}$/;
  function countdownLabel(expiresAt, now) {
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return "--:--";
    const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1e3));
    const minutes = Math.floor(seconds / 60);
    return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
  function GroupAvatar({
    name,
    dataUri
  }) {
    const safe = safeAvatarDataUri(dataUri);
    const [failed, setFailed] = d2(false);
    h2(() => {
      setFailed(false);
    }, [safe]);
    return /* @__PURE__ */ u3("span", { class: "group-picker-avatar", "aria-hidden": "true", children: safe && !failed ? /* @__PURE__ */ u3(
      "img",
      {
        class: "group-picker-avatar-img",
        src: safe,
        alt: "",
        draggable: false,
        onError: () => setFailed(true)
      }
    ) : /* @__PURE__ */ u3("span", { class: "group-picker-avatar-monogram", children: monogramFor(name) }) });
  }
  function GroupPickerModal({
    open,
    configId,
    draft,
    onDraftChange,
    onClose,
    tr
  }) {
    const [chats, setChats] = d2([]);
    const [manualChats, setManualChats] = d2([]);
    const [loading, setLoading] = d2(false);
    const [error, setError] = d2(null);
    const [query, setQuery] = d2("");
    const [manualInput, setManualInput] = d2("");
    const [manualError, setManualError] = d2(null);
    const [selected, setSelected] = d2(/* @__PURE__ */ new Set());
    const requestGate = A2(new RequestGeneration()).current;
    const mountedRef = A2(true);
    const trRef = A2(tr);
    trRef.current = tr;
    h2(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        requestGate.invalidate();
      };
    }, [requestGate]);
    const loadChats = q2(async () => {
      const seq = requestGate.next();
      setError(null);
      setLoading(true);
      try {
        const result = await request(
          "chats.list",
          configId ? { profileId: configId } : void 0
        );
        if (!mountedRef.current || !requestGate.isCurrent(seq)) return;
        if (!result.ok) {
          setChats([]);
          setError(result.error ?? trRef.current("pickGroupsLoadFailed"));
          return;
        }
        setChats(result.chats);
      } catch (failure) {
        if (!mountedRef.current || !requestGate.isCurrent(seq)) return;
        setChats([]);
        setError(describeError(failure, trRef.current("pickGroupsLoadFailed")));
      } finally {
        if (mountedRef.current && requestGate.isCurrent(seq)) setLoading(false);
      }
    }, [configId, requestGate]);
    h2(() => {
      requestGate.invalidate();
      setChats([]);
      setManualChats([]);
      setError(null);
      setLoading(false);
      setQuery("");
      setManualInput("");
      setManualError(null);
      setSelected(/* @__PURE__ */ new Set());
    }, [configId, requestGate]);
    h2(() => {
      if (!open) {
        requestGate.invalidate();
        return;
      }
      setQuery("");
      setManualInput("");
      setManualError(null);
      setManualChats([]);
      setSelected(/* @__PURE__ */ new Set());
      void loadChats();
    }, [open, configId, requestGate, loadChats]);
    if (!open) return null;
    const savedGroups = new Set(
      draft.groupAllowlist.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))
    );
    const mergedChats = [
      ...manualChats.filter((entry) => !chats.some((chat) => chat.id === entry.id)),
      ...chats
    ];
    const manualIds = new Set(manualChats.map((entry) => entry.id));
    const needle = query.trim().toLowerCase();
    const visibleChats = mergedChats.filter(
      (chat) => !needle || chat.id.toLowerCase().includes(needle) || (chat.name ?? "").toLowerCase().includes(needle) || (chat.description ?? "").toLowerCase().includes(needle)
    );
    const toggleSelected = (id, checked) => {
      setSelected((current) => {
        const next = new Set(current);
        if (checked) next.add(id);
        else next.delete(id);
        return next;
      });
    };
    const addManualGroup = () => {
      const id = manualInput.trim();
      if (!MANUAL_GROUP_ID_RE.test(id)) {
        setManualError(tr("pickGroupsManualInvalid"));
        return;
      }
      if (savedGroups.has(id)) {
        setManualError(tr("pickGroupsAlreadySaved"));
        return;
      }
      setManualError(null);
      setManualInput("");
      setManualChats(
        (current) => current.some((item) => item.id === id) ? current : [{ id }, ...current]
      );
      setSelected((current) => {
        const next = new Set(current);
        next.add(id);
        return next;
      });
    };
    const confirmPicker = () => {
      if (selected.size === 0) {
        onClose();
        return;
      }
      onDraftChange({ groupAllowlist: mergeGroupIds(draft.groupAllowlist, [...selected]) });
      onClose();
    };
    return /* @__PURE__ */ u3(
      Modal,
      {
        title: tr("pickGroupsTitle"),
        cancelLabel: tr("close"),
        confirmLabel: loading ? tr("refreshing") : selected.size > 0 ? tr("pickGroupsAddCount", { count: selected.size }) : tr("close"),
        busy: loading,
        onCancel: onClose,
        onConfirm: confirmPicker,
        children: [
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("pickGroupsSelectHint") }),
          /* @__PURE__ */ u3("div", { class: "group-picker-toolbar", children: [
            /* @__PURE__ */ u3("div", { class: "search-wrap", children: /* @__PURE__ */ u3(
              "input",
              {
                class: "input",
                type: "search",
                value: query,
                placeholder: tr("pickGroupsSearchPlaceholder"),
                "aria-label": tr("pickGroupsSearchPlaceholder"),
                disabled: loading,
                onInput: (event) => setQuery(event.currentTarget.value)
              }
            ) }),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: loading,
                onClick: () => void loadChats(),
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "refresh", size: 13 }),
                  /* @__PURE__ */ u3("span", { children: loading ? tr("refreshing") : tr("pickGroupsRefresh") })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "group-picker-manual", children: [
            /* @__PURE__ */ u3(
              "input",
              {
                class: "input mono",
                type: "text",
                value: manualInput,
                placeholder: tr("pickGroupsManualPlaceholder"),
                "aria-label": tr("pickGroupsManualLabel"),
                onInput: (event) => {
                  setManualInput(event.currentTarget.value);
                  if (manualError) setManualError(null);
                },
                onKeyDown: (event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (manualInput.trim() === "") return;
                    addManualGroup();
                  }
                }
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: manualInput.trim() === "",
                onClick: addManualGroup,
                children: tr("pickGroupsManualAdd")
              }
            )
          ] }),
          manualError ? /* @__PURE__ */ u3("p", { class: "field-hint group-picker-manual-error", children: manualError }) : null,
          error ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: error }) : null,
          loading ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("pickGroupsLoading") }) : mergedChats.length === 0 && !error ? /* @__PURE__ */ u3(EmptyState, { title: tr("pickGroupsEmptyTitle"), hint: tr("pickGroupsEmptyHint") }) : /* @__PURE__ */ u3("div", { class: "check-list modal-picker-list", children: visibleChats.length === 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("pickGroupsNoMatch") }) : visibleChats.map((chat) => {
            const present = savedGroups.has(chat.id);
            const displayName = chat.name || chat.id;
            const isManual = !chats.some((entry) => entry.id === chat.id) && manualIds.has(chat.id);
            return /* @__PURE__ */ u3("label", { class: "check-row group-picker-row", children: [
              /* @__PURE__ */ u3(
                "input",
                {
                  type: "checkbox",
                  checked: selected.has(chat.id),
                  disabled: present,
                  onChange: (event) => toggleSelected(chat.id, event.currentTarget.checked)
                }
              ),
              /* @__PURE__ */ u3(GroupAvatar, { name: displayName, dataUri: chat.avatarDataUri }),
              /* @__PURE__ */ u3("span", { class: "group-picker-info", children: [
                /* @__PURE__ */ u3("span", { class: "group-picker-title-row", children: [
                  /* @__PURE__ */ u3("span", { class: "check-label group-picker-name", children: displayName }),
                  present ? /* @__PURE__ */ u3("span", { class: "badge", children: tr("pickGroupsAlreadySaved") }) : isManual ? /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("pickGroupsManualAdded") }) : null
                ] }),
                chat.description ? /* @__PURE__ */ u3("span", { class: "group-picker-desc", title: chat.description, children: chat.description }) : null,
                /* @__PURE__ */ u3("span", { class: "group-picker-id mono", children: chat.id })
              ] })
            ] }, chat.id);
          }) })
        ]
      }
    );
  }
  function PairingPanel({
    profileId,
    busy,
    tr
  }) {
    const [pairing, setPairing] = d2(EMPTY_PAIRING);
    const [actionBusy, setActionBusy] = d2(false);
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
            profileId ? { profileId } : void 0
          );
          if (mounted && result.ok) setPairing(result.pairing);
        } catch {
        }
      })();
      const frame2 = frameApi();
      const subscription = frame2?.plugin.on("pairing.changed", (event) => {
        if (!mounted || event.profileId !== profileId) return;
        setPairing(event.pairing);
        setCopied(false);
      });
      return () => {
        mounted = false;
        subscription?.dispose();
      };
    }, [profileId]);
    h2(() => {
      if (!pairing.active) return;
      const timer = setInterval(() => setTick(Date.now()), 1e3);
      return () => clearInterval(timer);
    }, [pairing.active, pairing.expiresAt]);
    const run = q2(
      async (action) => {
        setActionBusy(true);
        setError(null);
        try {
          const result = await request(action, profileId ? { profileId } : void 0);
          if (!result.ok) {
            setError(result.error ?? tr("pairingErrorFallback"));
            return;
          }
          setPairing(result.pairing);
          setCopied(false);
          setTick(Date.now());
        } catch (failure) {
          setError(describeError(failure, tr("pairingErrorFallback")));
        } finally {
          setActionBusy(false);
        }
      },
      [profileId, tr]
    );
    const copy = async () => {
      if (!pairing.active || !pairing.code) return;
      try {
        if (typeof navigator === "undefined" || !navigator.clipboard) {
          setError(tr("clipboardUnavailable"));
          return;
        }
        await navigator.clipboard.writeText(`/pair ${pairing.code}`);
        setCopied(true);
        setError(null);
      } catch {
        setError(tr("copyFailed"));
      }
    };
    const disabled = actionBusy || busy;
    const pct = (() => {
      if (typeof pairing.expiresAt !== "number" || !Number.isFinite(pairing.expiresAt)) {
        return 0;
      }
      const remaining = pairing.expiresAt - tick;
      return Math.max(0, Math.min(100, Math.round(remaining / 6e5 * 100)));
    })();
    return /* @__PURE__ */ u3("div", { class: "pair-hero", children: [
      pairing.active && pairing.code ? /* @__PURE__ */ u3(S, { children: [
        /* @__PURE__ */ u3("div", { class: "pair-code-box", children: [
          /* @__PURE__ */ u3("span", { class: "pair-digits", "aria-label": pairing.code, children: [
            pairing.code.slice(0, 3),
            " ",
            pairing.code.slice(3)
          ] }),
          /* @__PURE__ */ u3("div", { class: "pair-actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-primary btn-sm",
                disabled,
                onClick: () => void copy(),
                children: copied ? tr("pairingCopied") : tr("pairingCopy")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled,
                onClick: () => void run("pairing.generate"),
                children: tr("pairingRegenerate")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-danger btn-sm",
                disabled,
                onClick: () => void run("pairing.revoke"),
                children: tr("pairingRevoke")
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ u3("div", { class: "pair-progress-track", "aria-hidden": "true", children: /* @__PURE__ */ u3("div", { class: "pair-progress-fill", style: { width: `${pct}%` } }) }),
        /* @__PURE__ */ u3("div", { class: "setting-hint", children: [
          tr("pairingRemain", {
            time: countdownLabel(pairing.expiresAt, tick),
            attempts: pairing.attemptsLeft ?? 0
          }),
          " ",
          "\xB7 ",
          /* @__PURE__ */ u3("code", { children: [
            "/pair ",
            pairing.code
          ] })
        ] }),
        /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("pairingActivePrivacy") })
      ] }) : /* @__PURE__ */ u3(S, { children: [
        /* @__PURE__ */ u3("div", { class: "pair-inactive-row", children: [
          /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("pairingInactive") }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-primary btn-sm",
              disabled,
              onClick: () => void run("pairing.generate"),
              children: tr("pairingGenerate")
            }
          )
        ] }),
        /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("pairingInactivePrivacy") })
      ] }),
      error ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: error }) : null
    ] });
  }
  function SecretForm({
    config,
    busyAny,
    onClearSecret,
    onSecretChanged,
    notify,
    tr
  }) {
    const [value, setValue] = d2("");
    const [busy, setBusy] = d2(false);
    const [error, setError] = d2(null);
    h2(() => {
      setValue("");
      setError(null);
    }, [config.id]);
    const save = async () => {
      const trimmed = value.trim();
      if (!trimmed) {
        setError(tr("secretNeedValue"));
        return;
      }
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const result = await request("secret.set", {
          value: trimmed,
          ...config.id ? { profileId: config.id } : {}
        });
        if (!result.ok) {
          setError(result.error ?? tr("secretSaveFailed"));
          return;
        }
        setValue("");
        await onSecretChanged();
        notify(tr("secretSavedToast"), "success");
      } catch (failure) {
        setError(describeError(failure, tr("secretSaveFailed")));
      } finally {
        setBusy(false);
      }
    };
    const disabled = busyAny || busy;
    return /* @__PURE__ */ u3("div", { class: "secret-form", children: [
      /* @__PURE__ */ u3("div", { class: "field", children: [
        /* @__PURE__ */ u3("label", { class: "field-label", for: "access-app-secret", children: tr("secretLabel") }),
        /* @__PURE__ */ u3(
          "input",
          {
            id: "access-app-secret",
            class: "input",
            type: "password",
            value,
            placeholder: config.hasSecret ? tr("secretInputPlaceholderSaved") : tr("secretInputPlaceholder"),
            autocomplete: "new-password",
            disabled,
            onInput: (event) => setValue(event.currentTarget.value),
            onKeyDown: (event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void save();
              }
            }
          }
        ),
        /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("secretWriteOnlyHint") })
      ] }),
      /* @__PURE__ */ u3("div", { class: "actions", children: [
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-primary btn-sm",
            disabled: disabled || value.trim() === "",
            onClick: () => void save(),
            children: tr("saveSecret")
          }
        ),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-danger btn-sm",
            disabled: disabled || !config.hasSecret,
            onClick: onClearSecret,
            children: tr("clearSecret")
          }
        ),
        /* @__PURE__ */ u3("span", { class: `badge ${config.hasSecret ? "badge-green" : "badge-amber"}`, children: config.hasSecret ? tr("secretSaved") : tr("secretMissing") })
      ] }),
      error ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: error }) : null
    ] });
  }
  function DangerZone({
    config,
    profilesCount,
    busyAny,
    onClearSecret,
    onDeleteProfile,
    tr
  }) {
    return /* @__PURE__ */ u3("div", { class: "danger-zone", children: [
      /* @__PURE__ */ u3("div", { class: "danger-text", children: [
        /* @__PURE__ */ u3("div", { class: "danger-title", children: tr("dangerTitle") }),
        /* @__PURE__ */ u3("div", { class: "setting-hint", children: tr("dangerDesc") }),
        /* @__PURE__ */ u3("div", { class: "setting-hint", children: tr("deleteHint") })
      ] }),
      /* @__PURE__ */ u3("div", { class: "danger-actions", children: [
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-danger btn-sm",
            disabled: busyAny || !config.hasSecret,
            onClick: onClearSecret,
            children: tr("clearSecret")
          }
        ),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-danger btn-sm",
            disabled: busyAny || profilesCount <= 1,
            onClick: () => onDeleteProfile(config),
            children: tr("deleteApp")
          }
        )
      ] }),
      profilesCount <= 1 ? /* @__PURE__ */ u3("p", { class: "field-hint danger-footnote", children: tr("deleteAppLast") }) : null
    ] });
  }

  // src/panel/access-tab.tsx
  var UPGRADE_PRESETS = [
    { id: "standard", title: "upgradePresetStandard", desc: "upgradePresetStandardDesc" },
    { id: "group-history", title: "upgradePresetGroupHistory", desc: "upgradePresetGroupHistoryDesc" },
    { id: "urgent", title: "upgradePresetUrgent", desc: "upgradePresetUrgentDesc" }
  ];
  var SELF_CHECK_BADGE = {
    pending: { label: "selfCheckBadgePending", cls: "badge-amber" },
    passed: { label: "selfCheckBadgePassed", cls: "badge-green" },
    failed: { label: "selfCheckBadgeFailed", cls: "badge-danger" }
  };
  function refusedKindLabel(kind, tr) {
    if (kind === "dm") return tr("auditKindDm");
    if (kind === "group-sender") return tr("auditKindSender");
    return tr("auditKindGroup");
  }
  function refusedBadgeClass(kind) {
    if (kind === "dm") return "badge-primary";
    if (kind === "group-sender") return "badge-amber";
    return "";
  }
  function refusedAddLabel(kind, tr) {
    if (kind === "dm") return tr("auditAddDm");
    if (kind === "group-sender") return tr("auditAddSender");
    return tr("auditAddGroup");
  }
  function refusedInSaved(config, entry) {
    if (entry.kind === "dm") return config.dmAllowlist.includes(entry.id);
    if (entry.kind === "group-sender") return config.groupSenderAllowlist.includes(entry.id);
    return config.groupAllowlist.includes(entry.id);
  }
  function authMethodLabel(props) {
    switch (props.authMethod) {
      case "qr":
        return props.tr("authMethodQr");
      case "manual":
        return props.tr("authMethodManual");
      case "configured":
        return props.tr("authMethodSet");
      default:
        return props.config.hasSecret ? props.tr("authMethodSet") : props.tr("authMethodUnset");
    }
  }
  function AccessTab(props) {
    const { tr, config, draft, profileStatus, busyAny } = props;
    const [pickerOpen, setPickerOpen] = d2(false);
    const [savingRefusedId, setSavingRefusedId] = d2(null);
    const [now] = d2(() => Date.now());
    const profileIdRef = A2(config.id);
    profileIdRef.current = config.id;
    const [upgradePreset, setUpgradePreset] = d2("standard");
    const [upgradeResult, setUpgradeResult] = d2(null);
    const [upgradeBusy, setUpgradeBusy] = d2(false);
    const [upgradeError, setUpgradeError] = d2(null);
    const [probeBusy, setProbeBusy] = d2(false);
    const [probeError, setProbeError] = d2(null);
    const [dismissingChatIds, setDismissingChatIds] = d2(() => /* @__PURE__ */ new Set());
    h2(() => {
      setUpgradePreset("standard");
      setUpgradeResult(null);
      setUpgradeError(null);
      setUpgradeBusy(false);
      setProbeBusy(false);
      setProbeError(null);
      setDismissingChatIds(/* @__PURE__ */ new Set());
    }, [config.id]);
    const history = profileStatus?.refusedHistory ?? [];
    const readOnlyCount = parseGroupReadOnlyAllowlistText(draft.groupReadOnlyAllowlist).length;
    const discoveredGroups = profileStatus?.discoveredGroups ?? [];
    const selfCheck = profileStatus?.selfCheck;
    const explicitTargets = explicitDmTargetsInText(config.dmAllowlist.join("\n"));
    const selfCheckTarget = explicitTargets[0];
    const connectionState = profileStatus?.state ?? "disconnected";
    const selfCheckOffline = connectionState !== "connected";
    const selfCheckNoDm = explicitTargets.length === 0;
    const generateUpgrade = async () => {
      const requested = config.id;
      setUpgradeBusy(true);
      setUpgradeError(null);
      setUpgradeResult(null);
      try {
        const result = await request("app.upgradeUrl", {
          ...requested ? { profileId: requested } : {},
          preset: upgradePreset
        });
        if (profileIdRef.current !== requested) return;
        if (!result.ok) {
          setUpgradeError(result.error ?? tr("appUpgradeFailed"));
          return;
        }
        if (!result.url || !isSafeUpgradeUrl(result.url)) {
          setUpgradeError(tr("appUpgradeInvalidUrl"));
          return;
        }
        setUpgradeResult({
          profileId: requested,
          preset: result.preset ?? upgradePreset,
          url: result.url,
          domain: result.domain ?? config.domain
        });
      } catch (error) {
        if (profileIdRef.current !== requested) return;
        setUpgradeError(describeError(error, tr("appUpgradeFailed")));
      } finally {
        if (profileIdRef.current === requested) setUpgradeBusy(false);
      }
    };
    const copyUpgrade = async (url) => {
      const copied = await copyText(url);
      props.notify(copied ? tr("appUpgradeCopied") : tr("appUpgradeCopyFailed"), copied ? "success" : "danger");
    };
    const openUpgrade = async (url) => {
      try {
        const opened = await openUpgradeUrl(url);
        if (!opened) props.notify(tr("appUpgradeOpenFailed"), "info");
      } catch (error) {
        props.notify(describeError(error, tr("appUpgradeOpenFailed")), "danger");
      }
    };
    const runSelfCheck = async () => {
      const requested = config.id;
      setProbeBusy(true);
      setProbeError(null);
      try {
        const result = await request("probe.send", requested ? { profileId: requested } : {});
        if (profileIdRef.current !== requested) return;
        if (!result.ok) {
          const message = result.error ?? tr("selfCheckSendFailed");
          setProbeError(message);
          props.notify(message, "danger");
          return;
        }
        props.notify(tr("selfCheckSentToast"), "success");
      } catch (error) {
        if (profileIdRef.current !== requested) return;
        const message = describeError(error, tr("selfCheckSendFailed"));
        setProbeError(message);
        props.notify(message, "danger");
      } finally {
        if (profileIdRef.current === requested) setProbeBusy(false);
      }
    };
    const dismissDiscovered = async (chatId) => {
      const requested = config.id;
      setDismissingChatIds((current) => new Set(current).add(chatId));
      try {
        const result = await request("groups.discovered.dismiss", {
          ...requested ? { profileId: requested } : {},
          chatId
        });
        if (profileIdRef.current !== requested) return;
        if (!result.ok) {
          props.notify(result.error ?? tr("discoveredDismissFailed"), "danger");
          return;
        }
        props.notify(tr("discoveredDismissedToast"), "success");
      } catch (error) {
        if (profileIdRef.current !== requested) return;
        props.notify(describeError(error, tr("discoveredDismissFailed")), "danger");
      } finally {
        if (profileIdRef.current === requested) {
          setDismissingChatIds((current) => {
            const next = new Set(current);
            next.delete(chatId);
            return next;
          });
        }
      }
    };
    const visibleUpgrade = upgradeResult && upgradeResult.profileId === config.id ? upgradeResult : null;
    const upgradePresetMeta = visibleUpgrade ? UPGRADE_PRESETS.find((preset) => preset.id === visibleUpgrade.preset) : void 0;
    const draftGroupIds = new Set(parseIdLines(draft.groupAllowlist));
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("pairingTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("pairingDesc") })
        ] }) }),
        /* @__PURE__ */ u3(PairingPanel, { profileId: config.id, busy: busyAny, tr })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("whitelistTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("whitelistDesc") })
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "field", children: [
          /* @__PURE__ */ u3("label", { class: "field-label", for: "access-dm-allowlist", children: tr("dmLabel") }),
          /* @__PURE__ */ u3(
            "textarea",
            {
              id: "access-dm-allowlist",
              class: "textarea",
              rows: 4,
              value: draft.dmAllowlist,
              placeholder: "ou_xxxxxxxxxxxxxxxx",
              onInput: (event) => props.onDraftChange({ dmAllowlist: event.currentTarget.value })
            }
          ),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("dmHint") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "field", children: [
          /* @__PURE__ */ u3("label", { class: "field-label", for: "access-group-allowlist", children: tr("groupAllowlistLabel") }),
          /* @__PURE__ */ u3(
            "textarea",
            {
              id: "access-group-allowlist",
              class: "textarea",
              rows: 3,
              value: draft.groupAllowlist,
              placeholder: "oc_xxxxxxxxxxxxxxxx",
              disabled: !draft.groupsEnabled,
              onInput: (event) => props.onDraftChange({ groupAllowlist: event.currentTarget.value })
            }
          ),
          /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: !draft.groupsEnabled || busyAny,
                onClick: () => setPickerOpen(true),
                children: tr("pickGroups")
              }
            ),
            /* @__PURE__ */ u3("span", { class: "field-hint", children: tr("pickGroupsHint") })
          ] })
        ] }),
        /* @__PURE__ */ u3("div", { class: "field", children: [
          /* @__PURE__ */ u3("label", { class: "field-label", for: "access-group-sender-allowlist", children: tr("groupSenderLabel") }),
          /* @__PURE__ */ u3(
            "textarea",
            {
              id: "access-group-sender-allowlist",
              class: "textarea",
              rows: 3,
              value: draft.groupSenderAllowlist,
              placeholder: "ou_xxxxxxxxxxxxxxxx",
              disabled: !draft.groupsEnabled,
              onInput: (event) => props.onDraftChange({ groupSenderAllowlist: event.currentTarget.value })
            }
          ),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupSenderHint") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "field", children: [
          /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
            /* @__PURE__ */ u3("label", { class: "field-label", for: "access-group-readonly-allowlist", children: tr("groupReadOnlyLabel") }),
            /* @__PURE__ */ u3("span", { class: "badge badge-amber", children: tr("groupReadOnlyCount", { count: readOnlyCount }) })
          ] }),
          /* @__PURE__ */ u3(
            "textarea",
            {
              id: "access-group-readonly-allowlist",
              class: "textarea",
              rows: 3,
              value: draft.groupReadOnlyAllowlist,
              placeholder: tr("groupReadOnlyPlaceholder"),
              disabled: !draft.groupsEnabled,
              onInput: (event) => props.onDraftChange({ groupReadOnlyAllowlist: event.currentTarget.value })
            }
          ),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupReadOnlyHint") }),
          /* @__PURE__ */ u3("div", { class: "readonly-boundary", children: /* @__PURE__ */ u3(Alert, { tone: "warning", children: tr("groupReadOnlyBoundaryNote") }) })
        ] }),
        !draft.groupsEnabled ? /* @__PURE__ */ u3("div", { class: "hint-bar", children: [
          /* @__PURE__ */ u3(Alert, { tone: "info", children: tr("groupsDisabledHint") }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              onClick: () => props.onTab("routing"),
              children: tr("goEnableGroups")
            }
          )
        ] }) : null,
        /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupNote") })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("discoveredGroupsTitle") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("discoveredGroupsDesc") })
          ] }),
          /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("discoveredGroupsCount", { count: discoveredGroups.length }) })
        ] }),
        discoveredGroups.length === 0 ? /* @__PURE__ */ u3(
          EmptyState,
          {
            title: tr("discoveredGroupsEmptyTitle"),
            hint: tr("discoveredGroupsEmptyHint")
          }
        ) : /* @__PURE__ */ u3("div", { class: "discovered-list", children: [
          discoveredGroups.slice(0, 20).map((group) => {
            const alreadySaved = config.groupAllowlist.includes(group.chatId);
            const inDraft = draftGroupIds.has(group.chatId);
            const dismissing = dismissingChatIds.has(group.chatId);
            return /* @__PURE__ */ u3("div", { class: "discovered-row", children: [
              /* @__PURE__ */ u3("div", { class: "audit-info", children: [
                /* @__PURE__ */ u3("div", { class: "audit-head", children: [
                  /* @__PURE__ */ u3("strong", { class: "audit-name", children: group.chatName || tr("discoveredUnknownName") }),
                  /* @__PURE__ */ u3("span", { class: "badge", children: tr("discoveredTimes", { count: group.count }) }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: formatRelativeTime(group.lastSeenAt, now, tr) })
                ] }),
                /* @__PURE__ */ u3("code", { class: "audit-id", children: group.chatId })
              ] }),
              /* @__PURE__ */ u3("div", { class: "audit-actions", children: [
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: busyAny || alreadySaved || inDraft,
                    onClick: () => {
                      if (alreadySaved || inDraft) return;
                      props.onDraftChange({
                        groupAllowlist: mergeGroupIds(draft.groupAllowlist, [group.chatId])
                      });
                      props.notify(tr("discoveredAddedDraftToast"), "info");
                    },
                    children: alreadySaved ? tr("discoveredAlreadyAllowed") : inDraft ? tr("discoveredInDraft") : tr("discoveredAddAllowlist")
                  }
                ),
                /* @__PURE__ */ u3(
                  "button",
                  {
                    class: "btn btn-sm",
                    type: "button",
                    disabled: busyAny || dismissing,
                    onClick: () => void dismissDiscovered(group.chatId),
                    children: dismissing ? tr("discoveredDismissing") : tr("discoveredDismiss")
                  }
                )
              ] })
            ] }, group.chatId);
          }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("discoveredAddHint") })
        ] })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("selfCheckTitle") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("selfCheckDesc") })
          ] }),
          /* @__PURE__ */ u3("span", { class: `badge ${selfCheck ? SELF_CHECK_BADGE[selfCheck.status]?.cls ?? "" : ""}`, children: tr(
            selfCheck ? SELF_CHECK_BADGE[selfCheck.status]?.label ?? "selfCheckBadgeIdle" : "selfCheckBadgeIdle"
          ) })
        ] }),
        !selfCheck ? /* @__PURE__ */ u3("div", { class: "selfcheck-panel", children: /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("selfCheckIdleHint") }) }) : /* @__PURE__ */ u3("div", { class: "selfcheck-panel", children: [
          /* @__PURE__ */ u3("p", { class: "field-hint", children: selfCheck.status === "pending" ? tr("selfCheckPendingHint") : selfCheck.status === "passed" ? tr("selfCheckPassedHint") : tr("selfCheckFailedHint") }),
          /* @__PURE__ */ u3("div", { class: "kv-grid", children: [
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("selfCheckSentAtLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val mono", children: formatLocalDateTime(selfCheck.sentAt) })
            ] }),
            selfCheck.confirmedAt ? /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("selfCheckConfirmedAtLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val mono", children: formatLocalDateTime(selfCheck.confirmedAt) })
            ] }) : null,
            typeof selfCheck.latencyMs === "number" ? /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("selfCheckLatencyLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val mono", children: formatDuration(selfCheck.latencyMs) })
            ] }) : null
          ] }),
          selfCheck.error ? /* @__PURE__ */ u3(Alert, { tone: "danger", children: tr("selfCheckErrorLine", { error: selfCheck.error }) }) : null
        ] }),
        /* @__PURE__ */ u3("div", { class: "actions selfcheck-actions", children: [
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: busyAny || probeBusy || selfCheckOffline || selfCheckNoDm,
              onClick: () => void runSelfCheck(),
              children: probeBusy ? tr("selfCheckSending") : tr("selfCheckSend")
            }
          ),
          selfCheckTarget ? /* @__PURE__ */ u3("span", { class: "field-hint", children: tr("selfCheckTargetHint", { target: selfCheckTarget }) }) : null
        ] }),
        selfCheckOffline ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("selfCheckDisabledOffline") }) : selfCheckNoDm ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("selfCheckDisabledNoDm") }) : null,
        probeError ? /* @__PURE__ */ u3(Alert, { tone: "danger", children: probeError }) : null,
        /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("selfCheckConfirmNote") })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("auditTitle") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("auditDesc") })
          ] }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: history.length === 0 || busyAny,
              onClick: props.onClearRefused,
              children: tr("auditClear")
            }
          )
        ] }),
        history.length === 0 ? /* @__PURE__ */ u3(EmptyState, { title: tr("auditEmptyTitle"), hint: tr("auditEmptyHint") }) : /* @__PURE__ */ u3("div", { class: "audit-list", children: history.slice(0, 20).map((entry) => {
          const key = `${entry.kind}:${entry.id}`;
          const present = refusedInSaved(config, entry);
          const saving = savingRefusedId === key;
          return /* @__PURE__ */ u3("div", { class: "audit-row", children: [
            /* @__PURE__ */ u3("div", { class: "audit-info", children: [
              /* @__PURE__ */ u3("div", { class: "audit-head", children: [
                /* @__PURE__ */ u3("span", { class: `badge ${refusedBadgeClass(entry.kind)}`, children: refusedKindLabel(entry.kind, tr) }),
                entry.name ? /* @__PURE__ */ u3("strong", { class: "audit-name", children: entry.name }) : null,
                /* @__PURE__ */ u3("span", { class: "setting-hint", children: [
                  formatRelativeTime(entry.lastAt, now, tr),
                  " \xB7",
                  " ",
                  tr("auditTimes", { count: entry.count })
                ] })
              ] }),
              /* @__PURE__ */ u3("code", { class: "audit-id", children: entry.id })
            ] }),
            /* @__PURE__ */ u3("div", { class: "audit-actions", children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-sm",
                  disabled: present || busyAny || saving,
                  onClick: () => {
                    if (saving) return;
                    setSavingRefusedId(key);
                    void props.onAllowRefused({
                      kind: entry.kind,
                      id: entry.id,
                      at: entry.lastAt
                    }).finally(() => setSavingRefusedId(null));
                  },
                  children: present ? tr("auditAllowed") : refusedAddLabel(entry.kind, tr)
                }
              ),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-sm",
                  disabled: busyAny,
                  onClick: () => props.onDismissRefused(entry),
                  children: tr("auditIgnore")
                }
              )
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint audit-hint", children: entry.kind !== "dm" && !draft.groupsEnabled ? tr("auditHintGroupsOff") : tr("auditHint") })
          ] }, key);
        }) })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("credentialsTitleAccess") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("secretWriteOnlyHint") })
          ] }),
          /* @__PURE__ */ u3("span", { class: `badge ${config.hasSecret ? "badge-green" : "badge-amber"}`, children: config.hasSecret ? tr("credBadgeSaved") : tr("credBadgeMissing") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "kv-grid", children: [
          /* @__PURE__ */ u3("div", { class: "kv-item", children: [
            /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("appIdLabel") }),
            /* @__PURE__ */ u3("div", { class: "kv-val mono", children: config.appId || tr("appUnconfigured") })
          ] }),
          /* @__PURE__ */ u3("div", { class: "kv-item", children: [
            /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("authMethodLabel") }),
            /* @__PURE__ */ u3("div", { class: "kv-val", children: authMethodLabel(props) })
          ] })
        ] }),
        /* @__PURE__ */ u3(
          SecretForm,
          {
            config,
            busyAny,
            onClearSecret: props.onClearSecret,
            onSecretChanged: props.onSecretChanged,
            notify: props.notify,
            tr
          }
        )
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("appUpgradeTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("appUpgradeDesc") })
        ] }) }),
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "setting-label field-label", children: tr("upgradePresetLabel") }),
          /* @__PURE__ */ u3("div", { class: "choice-3col", role: "group", "aria-label": tr("upgradePresetLabel"), children: UPGRADE_PRESETS.map((preset) => {
            const selected = upgradePreset === preset.id;
            return /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `choice-card${selected ? " is-selected" : ""}`,
                "aria-pressed": selected ? "true" : "false",
                disabled: busyAny || upgradeBusy,
                onClick: () => {
                  setUpgradePreset(preset.id);
                  setUpgradeResult(null);
                  setUpgradeError(null);
                },
                children: [
                  /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr(preset.title) }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr(preset.desc) })
                ]
              },
              preset.id
            );
          }) })
        ] }),
        /* @__PURE__ */ u3("div", { class: "actions upgrade-actions", children: [
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: busyAny || upgradeBusy || !config.appId.trim(),
              onClick: () => void generateUpgrade(),
              children: upgradeBusy ? tr("appUpgradeGenerating") : tr("appUpgradeGenerate")
            }
          ),
          !config.appId.trim() ? /* @__PURE__ */ u3("span", { class: "field-hint", children: tr("appUpgradeNeedAppId") }) : null
        ] }),
        upgradeError ? /* @__PURE__ */ u3(Alert, { tone: "danger", children: upgradeError }) : null,
        visibleUpgrade ? /* @__PURE__ */ u3("div", { class: "upgrade-result", children: [
          /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
            /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("appUpgradeResultTitle") }),
            /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("appUpgradeResultBadge", {
              preset: upgradePresetMeta ? tr(upgradePresetMeta.title) : visibleUpgrade.preset,
              domain: visibleUpgrade.domain === "lark" ? tr("upgradeDomainLark") : tr("upgradeDomainFeishu")
            }) })
          ] }),
          /* @__PURE__ */ u3("code", { class: "upgrade-url", children: visibleUpgrade.url }),
          /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                onClick: () => void copyUpgrade(visibleUpgrade.url),
                children: tr("appUpgradeCopy")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                onClick: () => void openUpgrade(visibleUpgrade.url),
                children: tr("appUpgradeOpen")
              }
            ),
            /* @__PURE__ */ u3("span", { class: "field-hint", children: tr("appUpgradeOpenHint") })
          ] })
        ] }) : upgradeBusy ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("appUpgradeGeneratingHint") }) : /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("appUpgradeEmptyHint") }),
        /* @__PURE__ */ u3(Alert, { tone: "info", children: tr("appUpgradeNewInstallNote") })
      ] }),
      /* @__PURE__ */ u3(
        DangerZone,
        {
          config,
          profilesCount: props.profiles.length,
          busyAny,
          onClearSecret: props.onClearSecret,
          onDeleteProfile: props.onDeleteProfile,
          tr
        }
      ),
      /* @__PURE__ */ u3(
        GroupPickerModal,
        {
          open: pickerOpen,
          configId: config.id,
          draft,
          onDraftChange: props.onDraftChange,
          onClose: () => setPickerOpen(false),
          tr
        }
      ),
      /* @__PURE__ */ u3("p", { class: "footnote", children: tr("routingFootnote") })
    ] });
  }

  // src/panel/logs-tab.tsx
  var STATUS_REFRESH_THROTTLE_MS = 1500;
  function levelLabel(level, tr) {
    return level === "all" ? tr("logsFilterAll") : level.toUpperCase();
  }
  function LogsTab(props) {
    const { tr, config } = props;
    const [entries, setEntries] = d2([]);
    const [loading, setLoading] = d2(false);
    const [error, setError] = d2(null);
    const [level, setLevel] = d2("all");
    const [confirmClear, setConfirmClear] = d2(false);
    const [clearing, setClearing] = d2(false);
    const gate = A2(new RequestGeneration()).current;
    const mountedRef = A2(true);
    const profileIdRef = A2(config.id);
    const load = q2(async () => {
      if (!config.id) {
        gate.invalidate();
        setEntries([]);
        setError(null);
        setLoading(false);
        return;
      }
      const seq = gate.next();
      setLoading(true);
      setError(null);
      try {
        const result = await request("logs.list", {
          profileId: config.id,
          ...level === "all" ? {} : { level }
        });
        if (!gate.isCurrent(seq)) return;
        if (!result.ok) {
          setError(result.error ?? tr("logsLoadFailed"));
          return;
        }
        setEntries(result.entries);
      } catch (failure) {
        if (!gate.isCurrent(seq)) return;
        setError(describeError(failure, tr("logsLoadFailed")));
      } finally {
        if (gate.isCurrent(seq)) setLoading(false);
      }
    }, [config.id, gate, level, tr]);
    h2(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        gate.invalidate();
      };
    }, [gate]);
    h2(() => {
      profileIdRef.current = config.id;
      gate.invalidate();
      setEntries([]);
      setLoading(false);
      setError(null);
      setLevel("all");
      setConfirmClear(false);
      setClearing(false);
    }, [config.id, gate]);
    h2(() => {
      void load();
    }, [load]);
    h2(() => {
      const frame2 = frameApi();
      if (!frame2) return;
      let timer = null;
      let lastRun = 0;
      const trigger = () => {
        lastRun = Date.now();
        timer = null;
        if (mountedRef.current && profileIdRef.current === config.id) void load();
      };
      const subscription = frame2.plugin.on("status.changed", () => {
        const elapsed = Date.now() - lastRun;
        if (elapsed >= STATUS_REFRESH_THROTTLE_MS) {
          trigger();
        } else if (!timer) {
          timer = setTimeout(trigger, STATUS_REFRESH_THROTTLE_MS - elapsed);
        }
      });
      return () => {
        subscription.dispose();
        if (timer) clearTimeout(timer);
      };
    }, [config.id, load]);
    const visible = filterLogEntries(entries, level);
    const copyVisible = async () => {
      if (visible.length === 0) {
        props.notify(tr("logsCopyEmpty"), "info");
        return;
      }
      const ok = await copyText(formatLogsText(visible, (at) => formatLocalTime(at)));
      props.notify(ok ? tr("logsCopied") : tr("logsCopyFailed"), ok ? "success" : "danger");
    };
    const clearLogs = async () => {
      if (!config.id || clearing) return;
      setClearing(true);
      try {
        const result = await request("logs.clear", { profileId: config.id });
        if (!result.ok) {
          props.notify(result.error ?? tr("logsClearFailed"), "danger");
          return;
        }
        setConfirmClear(false);
        props.notify(tr("logsCleared"), "success");
        await load();
      } catch (failure) {
        props.notify(describeError(failure, tr("logsClearFailed")), "danger");
      } finally {
        setClearing(false);
      }
    };
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("logsTitle") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("logsDesc") })
          ] }),
          /* @__PURE__ */ u3("div", { class: "logs-head-actions", children: [
            /* @__PURE__ */ u3("span", { class: "badge badge-green", children: tr("logsRedacted") }),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: loading,
                onClick: () => void load(),
                children: loading ? tr("logsRefreshing") : tr("logsRefresh")
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ u3("div", { class: "logs-toolbar", children: [
          /* @__PURE__ */ u3("div", { class: "filter-pills", role: "group", "aria-label": tr("logsLevelAria"), children: LOG_LEVEL_FILTERS.map((filterKey) => /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: `filter-pill${level === filterKey ? " is-active" : ""}`,
              "aria-pressed": level === filterKey ? "true" : "false",
              onClick: () => setLevel(filterKey),
              children: levelLabel(filterKey, tr)
            },
            filterKey
          )) }),
          /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: visible.length === 0,
                onClick: () => void copyVisible(),
                children: tr("logsCopy")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-danger btn-sm",
                disabled: !config.id || entries.length === 0 || clearing,
                onClick: () => setConfirmClear(true),
                children: tr("logsClear")
              }
            )
          ] })
        ] }),
        error ? /* @__PURE__ */ u3(Alert, { children: error }) : null,
        entries.length === 0 && !loading && !error ? /* @__PURE__ */ u3(EmptyState, { title: tr("logsEmptyTitle"), hint: tr("logsEmptyHint") }) : visible.length === 0 && !loading && !error ? /* @__PURE__ */ u3(EmptyState, { title: tr("logsFilteredEmptyTitle"), hint: tr("logsFilteredEmptyHint") }) : /* @__PURE__ */ u3("div", { class: "log-box", role: "log", "aria-live": "off", "aria-label": tr("logsTitle"), children: visible.map((entry) => /* @__PURE__ */ u3("div", { class: "log-line", children: [
          /* @__PURE__ */ u3("span", { class: "log-ts", children: formatLocalTime(entry.at) }),
          /* @__PURE__ */ u3("span", { class: `log-lvl-${entry.level}`, children: [
            "[",
            String(entry.level).toUpperCase(),
            "]"
          ] }),
          entry.scope ? /* @__PURE__ */ u3("span", { class: "log-scope", children: [
            "[",
            entry.scope,
            "]"
          ] }) : null,
          /* @__PURE__ */ u3("span", { class: "log-msg", children: entry.message })
        ] }, entry.id)) })
      ] }),
      confirmClear ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("logsClearTitle"),
          cancelLabel: tr("cancel"),
          confirmLabel: clearing ? tr("clearing") : tr("logsClear"),
          danger: true,
          busy: clearing,
          onCancel: () => {
            if (!clearing) setConfirmClear(false);
          },
          onConfirm: () => void clearLogs(),
          children: /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("logsClearBody") })
        }
      ) : null
    ] });
  }

  // src/panel/overview-tab.tsx
  function formatReleaseDate(iso) {
    if (typeof iso !== "string") return null;
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
    return match ? match[1] : null;
  }
  var MODE_LABEL_KEYS = {
    smart: "modeSmart",
    compact: "modeCompact",
    expanded: "modeExpanded",
    classic: "modeClassic"
  };
  function taskStatusLabel(status, tr) {
    switch (status) {
      case "running":
        return tr("taskRunning");
      case "done":
        return tr("taskDone");
      case "error":
        return tr("taskError");
      case "timeout":
        return tr("taskTimeout");
      case "cancelled":
        return tr("taskCancelled");
      default:
        return tr("noValue");
    }
  }
  function taskStatusBadge(status) {
    switch (status) {
      case "running":
        return "badge-primary";
      case "done":
        return "badge-green";
      case "error":
        return "badge-danger";
      case "timeout":
      case "cancelled":
        return "badge-amber";
      default:
        return "";
    }
  }
  function scopeLabel(scope, tr) {
    if (scope === "dm") return tr("scopeDm");
    if (scope === "group") return tr("scopeGroup");
    if (scope === "topic") return tr("scopeTopic");
    return scope || tr("noValue");
  }
  function authMethodLabel2(props) {
    switch (props.authMethod) {
      case "qr":
        return props.tr("authMethodQr");
      case "manual":
        return props.tr("authMethodManual");
      case "configured":
        return props.tr("authMethodSet");
      default:
        return props.config.hasSecret ? props.tr("authMethodSet") : props.tr("authMethodUnset");
    }
  }
  function OverviewTab(props) {
    const { tr, draft, profileStatus, config, notify, onTab } = props;
    const [importOpen, setImportOpen] = d2(false);
    const [importText, setImportText] = d2("");
    const [fileError, setFileError] = d2(null);
    const [now, setNow] = d2(() => Date.now());
    const [updateChecking, setUpdateChecking] = d2(false);
    const [updateResult, setUpdateResult] = d2(null);
    const [updateError, setUpdateError] = d2(null);
    const [releaseOpenFallback, setReleaseOpenFallback] = d2(false);
    const hasCheckedUpdateRef = A2(false);
    const updateGate = A2(new RequestGeneration()).current;
    const mountedRef = A2(true);
    h2(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        updateGate.invalidate();
      };
    }, [updateGate]);
    h2(() => {
      const timer = setInterval(() => setNow(Date.now()), 3e4);
      return () => clearInterval(timer);
    }, []);
    const checkForUpdates = async () => {
      const seq = updateGate.next();
      const force = hasCheckedUpdateRef.current;
      hasCheckedUpdateRef.current = true;
      setUpdateChecking(true);
      setUpdateError(null);
      setReleaseOpenFallback(false);
      try {
        const result = await request("update.check", { force });
        if (!mountedRef.current || !updateGate.isCurrent(seq)) return;
        if (!result.ok) {
          setUpdateResult(result.currentVersion ? result : null);
          setUpdateError(result.error ?? tr("updateCheckFailed"));
          return;
        }
        setUpdateResult(result);
        setUpdateError(null);
      } catch (failure) {
        if (!mountedRef.current || !updateGate.isCurrent(seq)) return;
        setUpdateResult(null);
        setUpdateError(describeError(failure, tr("updateCheckFailed")));
      } finally {
        if (mountedRef.current && updateGate.isCurrent(seq)) {
          setUpdateChecking(false);
        }
      }
    };
    const currentVersion = updateResult?.currentVersion || INSTALLED_PLUGIN_VERSION;
    const safeReleaseUrl = updateResult?.releaseUrl && isSafeReleaseUrl(updateResult.releaseUrl) ? updateResult.releaseUrl.trim() : null;
    const releaseDate = formatReleaseDate(updateResult?.publishedAt);
    const handleViewRelease = async () => {
      if (!safeReleaseUrl) return;
      const opened = await openReleaseUrl(safeReleaseUrl);
      if (!mountedRef.current) return;
      if (!opened) {
        setReleaseOpenFallback(true);
        const copied = await copyText(safeReleaseUrl);
        if (!mountedRef.current) return;
        notify(
          copied ? tr("updateOpenFallbackCopied") : tr("updateOpenFallbackManual"),
          "info"
        );
      }
    };
    const handleCopyReleaseLink = async () => {
      if (!safeReleaseUrl) return;
      const copied = await copyText(safeReleaseUrl);
      if (!mountedRef.current) return;
      notify(copied ? tr("updateLinkCopied") : tr("copyFailed"), copied ? "success" : "danger");
    };
    const state = profileStatus?.state ?? "disconnected";
    const metrics = profileStatus?.metrics;
    const messagesToday = metricCount(metrics?.messagesToday);
    const activeBindings = metricCount(metrics?.activeBindings);
    const activeCount = metricCount(metrics?.activeCount);
    const recoveredRuns = metricCount(profileStatus?.recoveredRuns) ?? 0;
    const refusedCount = metricCount(metrics?.refusedCount) ?? 0;
    const pendingCount = metricCount(profileStatus?.pendingItemsCount) ?? 0;
    const tasks = profileStatus?.recentTasks ?? [];
    const modeKey = MODE_LABEL_KEYS[draft.replyCardMode] ?? "modeSmart";
    const copyCommand = async (command) => {
      const ok = await copyText(command);
      notify(ok ? tr("copiedCmd", { cmd: command }) : tr("copyFailed"), ok ? "success" : "danger");
    };
    const msgsSub = !draft.enabled ? tr("kpiMsgsSubStopped") : state !== "connected" ? tr("kpiMsgsSubOff") : tr("kpiMsgsSubOn");
    const commandChips = /* @__PURE__ */ u3("div", { class: "cmd-chips", children: ["/help", "/bots", "/items", "/answer", "/new", "/status", "/pair", "/stop", "/usage"].map((command) => /* @__PURE__ */ u3(
      "button",
      {
        type: "button",
        class: "cmd-chip",
        title: command,
        onClick: () => void copyCommand(command),
        children: command
      },
      command
    )) });
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3("div", { class: "kpi-grid", children: [
        /* @__PURE__ */ u3("div", { class: "kpi-card", children: [
          /* @__PURE__ */ u3("div", { class: "kpi-label", children: tr("kpiMsgs") }),
          /* @__PURE__ */ u3("div", { class: "kpi-value", children: messagesToday ?? "\u2014" }),
          /* @__PURE__ */ u3("div", { class: `kpi-sub${draft.enabled && state === "connected" && messagesToday !== void 0 ? " is-up" : ""}`, children: msgsSub })
        ] }),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "kpi-card is-clickable",
            onClick: () => onTab("sessions"),
            title: tr("tabBindings"),
            children: [
              /* @__PURE__ */ u3("div", { class: "kpi-label", children: tr("kpiSessions") }),
              /* @__PURE__ */ u3("div", { class: "kpi-value", children: activeBindings ?? "\u2014" }),
              /* @__PURE__ */ u3("div", { class: "kpi-sub", children: tr("kpiSessionsSub") })
            ]
          }
        ),
        /* @__PURE__ */ u3("div", { class: "kpi-card", children: [
          /* @__PURE__ */ u3("div", { class: "kpi-label", children: tr("kpiActive") }),
          /* @__PURE__ */ u3("div", { class: "kpi-value", children: activeCount ?? "\u2014" }),
          /* @__PURE__ */ u3("div", { class: `kpi-sub${(activeCount ?? 0) > 0 || recoveredRuns > 0 ? " is-up" : ""}`, children: (activeCount ?? 0) > 0 ? recoveredRuns > 0 ? tr("kpiActiveSubWithRecovered", { count: recoveredRuns }) : tr("kpiActiveSub") : recoveredRuns > 0 ? tr("kpiRecovered", { count: recoveredRuns }) : "\u2014" })
        ] }),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "kpi-card is-clickable",
            onClick: () => onTab("access"),
            title: tr("tabAccess"),
            children: [
              /* @__PURE__ */ u3("div", { class: "kpi-label", children: tr("kpiBlocked") }),
              /* @__PURE__ */ u3("div", { class: "kpi-value", children: metricCount(metrics?.refusedCount) ?? "\u2014" }),
              /* @__PURE__ */ u3("div", { class: `kpi-sub${refusedCount > 0 ? " is-warn" : ""}`, children: refusedCount > 0 ? tr("kpiBlockedSub") : tr("kpiBlockedSubZero") })
            ]
          }
        )
      ] }),
      pendingCount > 0 ? /* @__PURE__ */ u3("div", { class: "decision-banner", children: [
        /* @__PURE__ */ u3("div", { class: "decision-left", children: [
          /* @__PURE__ */ u3("div", { class: "decision-title", children: tr("needsYouTitle") }),
          /* @__PURE__ */ u3("div", { class: "decision-meta", children: draft.itemCardsEnabled ? tr("needsYouCount", { count: pendingCount }) : tr("needsYouDisabled") }),
          draft.itemCardsEnabled ? /* @__PURE__ */ u3("div", { class: "setting-hint", children: tr("needsYouHint") }) : null
        ] }),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-sm",
            onClick: () => void copyCommand("/items"),
            children: tr("copyCmd", { cmd: "/items" })
          }
        )
      ] }) : null,
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("overviewV1Title") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("overviewV1Desc") })
          ] }),
          /* @__PURE__ */ u3("span", { class: "badge badge-primary mono", children: "v1.0" })
        ] }),
        /* @__PURE__ */ u3("ul", { class: "v1-list", children: [
          /* @__PURE__ */ u3("li", { children: tr("overviewV1NeedsYou") }),
          /* @__PURE__ */ u3("li", { children: tr("overviewV1StopUsage") }),
          /* @__PURE__ */ u3("li", { children: tr("overviewV1ReadOnly") }),
          /* @__PURE__ */ u3("li", { children: tr("overviewV1Tools") })
        ] })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card update-card", children: [
        /* @__PURE__ */ u3("div", { class: "update-row", children: [
          /* @__PURE__ */ u3("div", { class: "update-info", children: [
            /* @__PURE__ */ u3("div", { class: "update-title-line", children: [
              /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("updateTitle") }),
              /* @__PURE__ */ u3("span", { class: "badge mono", children: [
                "v",
                currentVersion
              ] }),
              updateResult && updateResult.ok && !updateResult.hasUpdate && !updateChecking ? /* @__PURE__ */ u3("span", { class: "badge badge-green", children: tr("updateUpToDate") }) : null,
              updateResult && updateResult.ok && updateResult.hasUpdate && !updateChecking ? /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("updateAvailableTitle") }) : null
            ] }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: updateResult && updateResult.ok && !updateResult.hasUpdate && !updateChecking ? tr("updateUpToDateMeta", {
              version: currentVersion,
              time: formatLocalTime(updateResult.checkedAt)
            }) : tr("updateDesc") })
          ] }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: updateChecking,
              onClick: () => void checkForUpdates(),
              children: [
                /* @__PURE__ */ u3(Icon, { name: "refresh", size: 13 }),
                /* @__PURE__ */ u3("span", { children: updateChecking ? tr("updateChecking") : tr("updateCheckBtn") })
              ]
            }
          )
        ] }),
        updateResult && updateResult.ok && updateResult.hasUpdate && updateResult.latestVersion ? /* @__PURE__ */ u3("div", { class: "update-banner", role: "status", children: [
          /* @__PURE__ */ u3("div", { class: "update-banner-text", children: [
            /* @__PURE__ */ u3("div", { class: "update-banner-title", children: tr("updateAvailableRange", {
              current: currentVersion,
              latest: updateResult.latestVersion
            }) }),
            releaseDate ? /* @__PURE__ */ u3("div", { class: "setting-hint", children: tr("updatePublishedAt", { date: releaseDate }) }) : null
          ] }),
          safeReleaseUrl ? /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-primary btn-sm",
                onClick: () => void handleViewRelease(),
                children: tr("updateViewRelease")
              }
            ),
            releaseOpenFallback ? /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                onClick: () => void handleCopyReleaseLink(),
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "copy", size: 13 }),
                  /* @__PURE__ */ u3("span", { children: tr("updateCopyLink") })
                ]
              }
            ) : null
          ] }) : null
        ] }) : null,
        updateError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: updateError }) : null
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("recentTasks") }) }),
          tasks.length > 0 ? /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("recentTasksBadge", { mode: tr(modeKey) }) }) : null
        ] }),
        tasks.length === 0 ? /* @__PURE__ */ u3("div", { class: "onboard-box", children: [
          /* @__PURE__ */ u3("div", { class: "onboard-step", children: [
            /* @__PURE__ */ u3("span", { class: "onboard-num", children: "1" }),
            /* @__PURE__ */ u3("div", { class: "onboard-text", children: tr("boardStep1") })
          ] }),
          /* @__PURE__ */ u3("div", { class: "onboard-step", children: [
            /* @__PURE__ */ u3("span", { class: "onboard-num", children: "2" }),
            /* @__PURE__ */ u3("div", { class: "onboard-text", children: [
              /* @__PURE__ */ u3("div", { children: tr("boardDesc") }),
              commandChips
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "onboard-step", children: [
            /* @__PURE__ */ u3("span", { class: "onboard-num", children: "3" }),
            /* @__PURE__ */ u3("div", { class: "onboard-text", children: tr("boardStep3") })
          ] })
        ] }) : /* @__PURE__ */ u3(S, { children: [
          /* @__PURE__ */ u3("div", { class: "task-list", children: tasks.map((task) => /* @__PURE__ */ u3("div", { class: "task-row", children: [
            /* @__PURE__ */ u3("span", { class: `task-dot${task.status === "running" ? " is-running" : ""}` }),
            /* @__PURE__ */ u3("div", { class: "task-main", children: [
              /* @__PURE__ */ u3("div", { class: "task-title", children: task.commandKind === "message" ? tr("taskMessage") : task.commandKind }),
              /* @__PURE__ */ u3("div", { class: "task-meta", children: tr("taskMeta", {
                time: formatRelativeTime(task.at, now, tr),
                scope: scopeLabel(task.scope, tr),
                bot: task.botName || tr("botFallback")
              }) })
            ] }),
            /* @__PURE__ */ u3("span", { class: `badge ${taskStatusBadge(task.status)}`, children: [
              taskStatusLabel(task.status, tr),
              task.durationMs >= 0 && Number.isFinite(task.durationMs) ? ` \xB7 ${formatDuration(task.durationMs)}` : ""
            ] })
          ] }, task.id)) }),
          /* @__PURE__ */ u3("div", { class: "cmd-row", children: [
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("boardTitle") }),
            commandChips
          ] })
        ] })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("appSettingsTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("appSettingsDesc") })
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "field", children: [
          /* @__PURE__ */ u3("label", { class: "field-label", for: "overview-app-name", children: tr("appNameLabel") }),
          /* @__PURE__ */ u3(
            "input",
            {
              id: "overview-app-name",
              class: "input",
              value: draft.name,
              placeholder: config.botName || "Feishu App",
              disabled: props.busy,
              autocomplete: "off",
              onInput: (event) => props.onDraftChange({ name: event.currentTarget.value }),
              onChange: (event) => props.onAutoSave({ name: event.currentTarget.value })
            }
          ),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("appNameHint") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "setting-group", children: /* @__PURE__ */ u3(
          Switch,
          {
            checked: draft.enabled,
            onChange: (checked) => props.onAutoSave({ enabled: checked }),
            disabled: props.busy,
            label: tr("enableApp"),
            hint: tr("enableAppHint")
          }
        ) })
      ] }),
      /* @__PURE__ */ u3("details", { class: "fb-details", children: [
        /* @__PURE__ */ u3("summary", { class: "fb-details-summary", children: [
          /* @__PURE__ */ u3("span", { class: "fb-details-left", children: [
            /* @__PURE__ */ u3("span", { class: "chevron", "aria-hidden": "true" }),
            /* @__PURE__ */ u3("span", { children: tr("credTitle") })
          ] }),
          /* @__PURE__ */ u3("span", { class: `badge ${config.hasSecret ? "badge-green" : "badge-amber"}`, children: config.hasSecret ? tr("credBadgeSaved") : tr("credBadgeMissing") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "fb-details-body", children: [
          /* @__PURE__ */ u3("div", { class: "kv-grid", children: [
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("appIdLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val mono", children: config.appId || draft.appId || tr("appUnconfigured") })
            ] }),
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("secretLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val mono", children: config.hasSecret ? `\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (${tr("secretSaved")})` : tr("secretMissing") })
            ] }),
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: "Orca Bot" }),
              /* @__PURE__ */ u3("div", { class: "kv-val", children: draft.botName || tr("botFallback") })
            ] }),
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("domainLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val", children: config.domain === "lark" ? tr("domainLark") : tr("domainFeishu") })
            ] }),
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("authMethodLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val", children: authMethodLabel2(props) })
            ] }),
            /* @__PURE__ */ u3("div", { class: "kv-item", children: [
              /* @__PURE__ */ u3("div", { class: "kv-label", children: tr("replyTimeoutLabel") }),
              /* @__PURE__ */ u3("div", { class: "kv-val", children: tr("minutes", { n: draft.replyTimeoutMinutes }) })
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: props.busyAny || !(state === "connected" || state === "connecting"),
                onClick: props.onDisconnect,
                children: tr("disconnect")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: props.busyAny,
                onClick: props.onReauthorize,
                children: tr("credReauth")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: props.busyAny,
                onClick: props.onManualSetup,
                children: tr("credManual")
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: props.busyAny,
                onClick: props.onExportBackup,
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "download", size: 13 }),
                  tr("credExport")
                ]
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: props.busyAny,
                "aria-expanded": importOpen ? "true" : "false",
                onClick: () => setImportOpen((open) => !open),
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "upload", size: 13 }),
                  tr("credImport")
                ]
              }
            )
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("backupDesc") }),
          importOpen ? /* @__PURE__ */ u3("div", { class: "import-panel", children: [
            /* @__PURE__ */ u3("div", { class: "field", children: [
              /* @__PURE__ */ u3("label", { class: "field-label", for: "overview-import-json", children: tr("backupImportLabel") }),
              /* @__PURE__ */ u3(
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
                    void file.text().then((text) => setImportText(text)).catch(() => setFileError(tr("backupFileError")));
                  }
                }
              ),
              /* @__PURE__ */ u3(
                "textarea",
                {
                  id: "overview-import-json",
                  class: "textarea",
                  rows: 5,
                  value: importText,
                  placeholder: '{"schemaVersion":1,"exportedAt":"\u2026","apps":[\u2026]}',
                  onInput: (event) => setImportText(event.currentTarget.value)
                }
              ),
              /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("backupImportHint") })
            ] }),
            fileError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: fileError }) : null,
            /* @__PURE__ */ u3("div", { class: "actions", children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-primary btn-sm",
                  disabled: props.busyAny || importText.trim() === "",
                  onClick: () => props.onPreviewImport(importText),
                  children: tr("backupPreview")
                }
              ),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-sm",
                  disabled: props.busyAny || importText.trim() === "",
                  onClick: () => setImportText(""),
                  children: tr("backupClear")
                }
              )
            ] })
          ] }) : null
        ] })
      ] }),
      /* @__PURE__ */ u3("details", { class: "fb-details", children: [
        /* @__PURE__ */ u3("summary", { class: "fb-details-summary", children: [
          /* @__PURE__ */ u3("span", { class: "fb-details-left", children: [
            /* @__PURE__ */ u3("span", { class: "chevron", "aria-hidden": "true" }),
            /* @__PURE__ */ u3("span", { children: tr("permTitle") })
          ] }),
          /* @__PURE__ */ u3("span", { class: "badge", children: tr("trustCaps") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "fb-details-body", children: [
          /* @__PURE__ */ u3("p", { class: "body-text", children: tr("permDesc") }),
          /* @__PURE__ */ u3(Alert, { tone: "warning", children: tr("permWarning") })
        ] })
      ] }),
      /* @__PURE__ */ u3(
        DangerZone,
        {
          config,
          profilesCount: props.profiles.length,
          busyAny: props.busyAny,
          onClearSecret: props.onClearSecret,
          onDeleteProfile: props.onDeleteProfile,
          tr
        }
      )
    ] });
  }

  // src/panel/routing-tab.tsx
  var MODE_KEYS = {
    smart: { title: "modeSmart", desc: "modeSmartDesc", tag: "modeSmartTag" },
    compact: { title: "modeCompact", desc: "modeCompactDesc" },
    expanded: { title: "modeExpanded", desc: "modeExpandedDesc" },
    classic: { title: "modeClassic", desc: "modeClassicDesc" }
  };
  var TITLE_MODE_KEYS = {
    default: "asyncReplyTitleModeDefault",
    custom: "asyncReplyTitleModeCustom",
    hidden: "asyncReplyTitleModeHidden"
  };
  var URGENT_MODE_KEYS = {
    off: { title: "needsYouUrgentOff", desc: "needsYouUrgentOffDesc" },
    "on-timeout": { title: "needsYouUrgentOnTimeout", desc: "needsYouUrgentOnTimeoutDesc" },
    always: { title: "needsYouUrgentAlways", desc: "needsYouUrgentAlwaysDesc" }
  };
  function botOptions(bots, current, tr) {
    const options = bots.map((bot) => ({
      value: bot.name,
      label: bot.paused ? tr("botPaused", { name: bot.name }) : bot.name
    }));
    if (current && !options.some((option) => option.value === current)) {
      options.unshift({ value: current, label: tr("botCurrent", { name: current }) });
    }
    return options;
  }
  function RoutingTab(props) {
    const { tr, draft, bots, botsError, botsLoading, busy } = props;
    const options = botOptions(bots, draft.botName, tr);
    const botList = bots.length > 0 ? bots : draft.botName ? [{ id: "current", name: draft.botName, agent: "", paused: false }] : [];
    const groupCount = countAllowlistIds(draft.groupAllowlist);
    const groupMemberCount = countAllowlistIds(draft.groupSenderAllowlist);
    const isClassicCard = draft.replyCardMode === "classic";
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("primaryBotTitle") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("primaryBotDesc") })
          ] }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: busy || botsLoading,
              onClick: props.onRefreshBots,
              children: [
                /* @__PURE__ */ u3(Icon, { name: "refresh", size: 13 }),
                botsLoading ? tr("refreshing") : tr("refreshBots")
              ]
            }
          )
        ] }),
        /* @__PURE__ */ u3("div", { class: "field", children: [
          /* @__PURE__ */ u3("label", { class: "field-label", for: "routing-primary-bot", children: tr("primaryBotLabel") }),
          /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
            /* @__PURE__ */ u3(
              "select",
              {
                id: "routing-primary-bot",
                class: "select",
                value: draft.botName,
                disabled: busy,
                onChange: (event) => props.onAutoSave({ botName: event.currentTarget.value }),
                children: [
                  draft.botName === "" ? /* @__PURE__ */ u3("option", { value: "", disabled: true, children: tr("botSelectPlaceholder") }) : null,
                  options.map((option) => /* @__PURE__ */ u3("option", { value: option.value, children: option.label }, option.value))
                ]
              }
            ),
            /* @__PURE__ */ u3(Chevron, {})
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: botsError ? tr("botsLoadFailedPrefix", { error: botsError }) : tr("botHint") })
        ] }),
        botsError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: botsError }) : null,
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
            /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("routableLabel") }),
            /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("routableCount", { count: draft.routableBots.length }) })
          ] }),
          botList.length === 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("botsEmptyHint") }) : /* @__PURE__ */ u3("div", { class: "chip-matrix", children: botList.map((bot) => {
            const checked = draft.routableBots.some(
              (name) => name.toLowerCase() === bot.name.toLowerCase()
            );
            return /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `route-chip${checked ? " is-checked" : ""}`,
                "aria-pressed": checked ? "true" : "false",
                disabled: busy,
                onClick: () => {
                  const next = checked ? draft.routableBots.filter(
                    (name) => name.toLowerCase() !== bot.name.toLowerCase()
                  ) : [...draft.routableBots, bot.name];
                  const unique = next.filter(
                    (name, index) => next.findIndex(
                      (other) => other.toLowerCase() === name.toLowerCase()
                    ) === index
                  );
                  props.onAutoSave({ routableBots: unique });
                },
                children: [
                  /* @__PURE__ */ u3("span", { children: checked ? "\u2713" : "+" }),
                  /* @__PURE__ */ u3("span", { children: [
                    "/",
                    bot.name
                  ] }),
                  bot.paused ? /* @__PURE__ */ u3("span", { class: "badge badge-amber", children: tr("appStopped") }) : null
                ]
              },
              bot.id || bot.name
            );
          }) }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("routableHint") })
        ] })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("cardModeTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("cardModeDesc") })
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "mode-grid", role: "group", "aria-label": tr("cardModeTitle"), children: REPLY_CARD_MODES.map((mode) => {
          const meta = MODE_KEYS[mode] ?? MODE_KEYS.smart;
          const selected = draft.replyCardMode === mode;
          return /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: `mode-card${selected ? " is-selected" : ""}`,
              "aria-pressed": selected ? "true" : "false",
              disabled: busy,
              onClick: () => props.onAutoSave({ replyCardMode: normalizeReplyCardMode(mode) }),
              children: [
                /* @__PURE__ */ u3("span", { class: "mode-wireframe", children: /* @__PURE__ */ u3(ModeWireframe, { mode }) }),
                /* @__PURE__ */ u3("span", { class: "mode-title-row", children: [
                  /* @__PURE__ */ u3("span", { children: tr(meta.title) }),
                  meta.tag ? /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr(meta.tag) }) : null
                ] }),
                /* @__PURE__ */ u3("span", { class: "mode-desc", children: tr(meta.desc) })
              ]
            },
            mode
          );
        }) }),
        /* @__PURE__ */ u3("div", { class: "setting-group", children: [
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.streamingReplyEnabled,
              onChange: (checked) => props.onAutoSave({ streamingReplyEnabled: checked }),
              disabled: busy || isClassicCard,
              label: tr("capStreamingReply"),
              hint: tr("capStreamingReplyHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.replyCardMetaFooter,
              onChange: (checked) => props.onAutoSave({ replyCardMetaFooter: checked }),
              disabled: busy || isClassicCard,
              label: tr("capReplyMetaFooter"),
              hint: tr("capReplyMetaFooterHint")
            }
          )
        ] }),
        isClassicCard ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("cardEnhancementsClassicHint") }) : null
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("capabilitiesTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("capabilitiesDesc") })
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "setting-group", children: [
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.onItReaction,
              onChange: (checked) => props.onAutoSave({ onItReaction: checked }),
              label: tr("capOnIt"),
              hint: tr("capOnItHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.showProgress,
              onChange: (checked) => props.onAutoSave({ showProgress: checked }),
              label: tr("capProgress"),
              hint: tr("capProgressHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.imageTransferEnabled,
              onChange: (checked) => props.onAutoSave({ imageTransferEnabled: checked }),
              label: tr("capImages"),
              hint: tr("capImagesHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.fileTransferEnabled,
              onChange: (checked) => props.onAutoSave({ fileTransferEnabled: checked }),
              label: tr("capFiles"),
              hint: tr("capFilesHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.asyncPushEnabled,
              onChange: (checked) => props.onAutoSave({ asyncPushEnabled: checked }),
              label: tr("capAsync"),
              hint: tr("capAsyncHint")
            }
          ),
          /* @__PURE__ */ u3("div", { class: "async-copy-settings", children: [
            /* @__PURE__ */ u3("div", { class: "field", children: [
              /* @__PURE__ */ u3("label", { class: "field-label", for: "routing-async-wait-dm", children: tr("asyncWaitNoticeDmLabel") }),
              /* @__PURE__ */ u3(
                "textarea",
                {
                  id: "routing-async-wait-dm",
                  class: "textarea",
                  rows: 2,
                  maxLength: MAX_ASYNC_WAIT_NOTICE_LENGTH,
                  value: draft.asyncWaitNoticeDm,
                  placeholder: tr("asyncWaitNoticeDmPlaceholder"),
                  disabled: !draft.asyncPushEnabled,
                  "aria-label": tr("asyncWaitNoticeDmLabel"),
                  onInput: (event) => props.onDraftChange({ asyncWaitNoticeDm: event.currentTarget.value })
                }
              )
            ] }),
            /* @__PURE__ */ u3("div", { class: "field", children: [
              /* @__PURE__ */ u3("label", { class: "field-label", for: "routing-async-wait-group", children: tr("asyncWaitNoticeGroupLabel") }),
              /* @__PURE__ */ u3(
                "textarea",
                {
                  id: "routing-async-wait-group",
                  class: "textarea",
                  rows: 2,
                  maxLength: MAX_ASYNC_WAIT_NOTICE_LENGTH,
                  value: draft.asyncWaitNoticeGroup,
                  placeholder: tr("asyncWaitNoticeGroupPlaceholder"),
                  disabled: !draft.asyncPushEnabled,
                  "aria-label": tr("asyncWaitNoticeGroupLabel"),
                  onInput: (event) => props.onDraftChange({ asyncWaitNoticeGroup: event.currentTarget.value })
                }
              )
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("asyncWaitNoticeHint") }),
            /* @__PURE__ */ u3("div", { children: [
              /* @__PURE__ */ u3("div", { class: "field-label", children: tr("asyncReplyTitleLabel") }),
              /* @__PURE__ */ u3(
                "div",
                {
                  class: "async-title-modes",
                  role: "group",
                  "aria-label": tr("asyncReplyTitleLabel"),
                  children: ASYNC_REPLY_TITLE_MODES.map((mode) => /* @__PURE__ */ u3(
                    "button",
                    {
                      type: "button",
                      class: `choice-card async-title-mode${draft.asyncReplyTitleMode === mode ? " is-selected" : ""}`,
                      "aria-pressed": draft.asyncReplyTitleMode === mode ? "true" : "false",
                      disabled: !draft.asyncPushEnabled || busy,
                      onClick: () => props.onAutoSave({ asyncReplyTitleMode: mode }),
                      children: /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr(TITLE_MODE_KEYS[mode]) })
                    },
                    mode
                  ))
                }
              ),
              /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("asyncReplyTitleHint") }),
              draft.asyncReplyTitleMode === "custom" ? /* @__PURE__ */ u3("div", { class: "field", children: [
                /* @__PURE__ */ u3("label", { class: "field-label", for: "routing-async-title-custom", children: tr("asyncReplyTitleCustomLabel") }),
                /* @__PURE__ */ u3(
                  "input",
                  {
                    id: "routing-async-title-custom",
                    class: "input",
                    type: "text",
                    maxLength: MAX_ASYNC_REPLY_TITLE_LENGTH,
                    value: draft.asyncReplyTitleCustom,
                    placeholder: tr("asyncReplyTitleCustomPlaceholder"),
                    disabled: !draft.asyncPushEnabled,
                    "aria-label": tr("asyncReplyTitleCustomLabel"),
                    onInput: (event) => props.onDraftChange({ asyncReplyTitleCustom: event.currentTarget.value })
                  }
                ),
                /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("asyncReplyTitleCustomHint") })
              ] }) : null,
              draft.asyncReplyTitleMode === "hidden" ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("asyncReplyTitleHiddenHint") }) : null
            ] }),
            !draft.asyncPushEnabled ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("asyncCopyDisabledHint") }) : null
          ] }),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.itemCardsEnabled,
              onChange: (checked) => props.onAutoSave({ itemCardsEnabled: checked }),
              label: tr("capItemCards"),
              hint: tr("capItemCardsHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.docReadingEnabled,
              onChange: (checked) => props.onAutoSave({ docReadingEnabled: checked }),
              label: tr("capDocReading"),
              hint: tr("capDocReadingHint")
            }
          )
        ] }),
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "fb-card-head range-head", children: [
            /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("replyTimeoutLabel") }),
            /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("minutes", { n: draft.replyTimeoutMinutes }) })
          ] }),
          /* @__PURE__ */ u3("div", { class: "range-row", children: [
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: REPLY_TIMEOUT_MINUTES.min }),
            /* @__PURE__ */ u3(
              "input",
              {
                class: "range fb-range",
                type: "range",
                min: REPLY_TIMEOUT_MINUTES.min,
                max: REPLY_TIMEOUT_MINUTES.max,
                step: 1,
                value: draft.replyTimeoutMinutes,
                "aria-label": tr("replyTimeoutLabel"),
                onInput: (event) => props.onDraftChange({ replyTimeoutMinutes: Number(event.currentTarget.value) }),
                onChange: (event) => props.onAutoSave({ replyTimeoutMinutes: Number(event.currentTarget.value) })
              }
            ),
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: REPLY_TIMEOUT_MINUTES.max })
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("replyTimeoutHint", { default: REPLY_TIMEOUT_MINUTES.default }) })
        ] })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("needsYouRulesTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("needsYouRulesDesc") })
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "setting-group", children: /* @__PURE__ */ u3(
          Switch,
          {
            checked: draft.needsYouHoldWhenActive,
            onChange: (checked) => props.onAutoSave({ needsYouHoldWhenActive: checked }),
            disabled: busy,
            label: tr("needsYouHoldLabel"),
            hint: tr("needsYouHoldHint")
          }
        ) }),
        /* @__PURE__ */ u3("div", { class: `needs-you-hold${draft.needsYouHoldWhenActive ? "" : " is-disabled"}`, children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("div", { class: "fb-card-head range-head", children: [
              /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("needsYouIdleLabel") }),
              /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("minutes", { n: normalizeNeedsYouIdleMinutes(draft.needsYouIdleMinutes) }) })
            ] }),
            /* @__PURE__ */ u3("div", { class: "range-row", children: [
              /* @__PURE__ */ u3("span", { class: "setting-hint", children: NEEDS_YOU_IDLE_MINUTES.min }),
              /* @__PURE__ */ u3(
                "input",
                {
                  class: "range fb-range",
                  type: "range",
                  min: NEEDS_YOU_IDLE_MINUTES.min,
                  max: NEEDS_YOU_IDLE_MINUTES.max,
                  step: 1,
                  value: normalizeNeedsYouIdleMinutes(draft.needsYouIdleMinutes),
                  disabled: busy || !draft.needsYouHoldWhenActive,
                  "aria-label": tr("needsYouIdleLabel"),
                  onInput: (event) => props.onDraftChange({ needsYouIdleMinutes: Number(event.currentTarget.value) }),
                  onChange: (event) => props.onAutoSave({
                    needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(
                      Number(event.currentTarget.value)
                    )
                  })
                }
              ),
              /* @__PURE__ */ u3("span", { class: "setting-hint", children: NEEDS_YOU_IDLE_MINUTES.max })
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("needsYouIdleHint") })
          ] }),
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("div", { class: "fb-card-head range-head", children: [
              /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("needsYouHoldMaxLabel") }),
              /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("minutes", {
                n: normalizeNeedsYouHoldMaxMinutes(draft.needsYouHoldMaxMinutes)
              }) })
            ] }),
            /* @__PURE__ */ u3("div", { class: "range-row", children: [
              /* @__PURE__ */ u3("span", { class: "setting-hint", children: NEEDS_YOU_HOLD_MAX_MINUTES.min }),
              /* @__PURE__ */ u3(
                "input",
                {
                  class: "range fb-range",
                  type: "range",
                  min: NEEDS_YOU_HOLD_MAX_MINUTES.min,
                  max: NEEDS_YOU_HOLD_MAX_MINUTES.max,
                  step: 1,
                  value: normalizeNeedsYouHoldMaxMinutes(draft.needsYouHoldMaxMinutes),
                  disabled: busy || !draft.needsYouHoldWhenActive,
                  "aria-label": tr("needsYouHoldMaxLabel"),
                  onInput: (event) => props.onDraftChange({
                    needsYouHoldMaxMinutes: Number(event.currentTarget.value)
                  }),
                  onChange: (event) => props.onAutoSave({
                    needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(
                      Number(event.currentTarget.value)
                    )
                  })
                }
              ),
              /* @__PURE__ */ u3("span", { class: "setting-hint", children: NEEDS_YOU_HOLD_MAX_MINUTES.max })
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("needsYouHoldMaxHint") })
          ] }),
          !draft.needsYouHoldWhenActive ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("needsYouHoldDisabledHint") }) : null
        ] }),
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "setting-label field-label", children: tr("needsYouUrgentModeLabel") }),
          /* @__PURE__ */ u3("div", { class: "choice-3col", role: "group", "aria-label": tr("needsYouUrgentModeLabel"), children: NEEDS_YOU_URGENT_MODES.map((mode) => {
            const meta = URGENT_MODE_KEYS[mode];
            const selected = draft.needsYouUrgentMode === mode;
            return /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `choice-card${selected ? " is-selected" : ""}`,
                "aria-pressed": selected ? "true" : "false",
                disabled: busy,
                onClick: () => props.onAutoSave({ needsYouUrgentMode: normalizeNeedsYouUrgentMode(mode) }),
                children: [
                  /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr(meta.title) }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr(meta.desc) })
                ]
              },
              mode
            );
          }) }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("needsYouUrgentModeHint") })
        ] }),
        /* @__PURE__ */ u3("div", { class: `needs-you-urgent-after${draft.needsYouUrgentMode === "on-timeout" ? "" : " is-disabled"}`, children: [
          /* @__PURE__ */ u3("div", { class: "fb-card-head range-head", children: [
            /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("needsYouUrgentAfterLabel") }),
            /* @__PURE__ */ u3("span", { class: "badge badge-primary", children: tr("minutes", {
              n: normalizeNeedsYouUrgentAfterMinutes(draft.needsYouUrgentAfterMinutes)
            }) })
          ] }),
          /* @__PURE__ */ u3("div", { class: "range-row", children: [
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: NEEDS_YOU_URGENT_AFTER_MINUTES.min }),
            /* @__PURE__ */ u3(
              "input",
              {
                class: "range fb-range",
                type: "range",
                min: NEEDS_YOU_URGENT_AFTER_MINUTES.min,
                max: NEEDS_YOU_URGENT_AFTER_MINUTES.max,
                step: 1,
                value: normalizeNeedsYouUrgentAfterMinutes(draft.needsYouUrgentAfterMinutes),
                disabled: busy || draft.needsYouUrgentMode !== "on-timeout",
                "aria-label": tr("needsYouUrgentAfterLabel"),
                onInput: (event) => props.onDraftChange({
                  needsYouUrgentAfterMinutes: Number(event.currentTarget.value)
                }),
                onChange: (event) => props.onAutoSave({
                  needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
                    Number(event.currentTarget.value)
                  )
                })
              }
            ),
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: NEEDS_YOU_URGENT_AFTER_MINUTES.max })
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("needsYouUrgentAfterHint") }),
          draft.needsYouUrgentMode !== "on-timeout" ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("needsYouUrgentAfterDisabledHint") }) : null
        ] }),
        /* @__PURE__ */ u3(Alert, { tone: "info", children: tr("needsYouUrgentScopeNote") }),
        /* @__PURE__ */ u3("div", { class: "task-control-note", children: [
          /* @__PURE__ */ u3("div", { class: "setting-label", children: tr("taskControlTitle") }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("taskStopHint") }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("taskUsageHint") })
        ] })
      ] }),
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("groupTitle") }),
          /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("groupNote") })
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "setting-group", children: /* @__PURE__ */ u3(
          Switch,
          {
            checked: draft.groupsEnabled,
            onChange: (checked) => props.onAutoSave({ groupsEnabled: checked }),
            label: tr("groupsEnabled"),
            hint: tr("groupsEnabledHint")
          }
        ) }),
        /* @__PURE__ */ u3("div", { class: "hint-bar", children: [
          /* @__PURE__ */ u3("span", { class: "hint-bar-text", children: tr("groupWhitelistSummary", {
            groups: groupCount,
            members: groupMemberCount
          }) }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              onClick: () => props.onTab("access"),
              children: tr("goEditWhitelists")
            }
          )
        ] }),
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "setting-label field-label", children: tr("groupReplyModeLabel") }),
          /* @__PURE__ */ u3("div", { class: "choice-2col", role: "group", "aria-label": tr("groupReplyModeLabel"), children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `choice-card${draft.groupReplyMode === "in-place" ? " is-selected" : ""}`,
                "aria-pressed": draft.groupReplyMode === "in-place" ? "true" : "false",
                disabled: !draft.groupsEnabled || busy,
                onClick: () => props.onAutoSave({ groupReplyMode: "in-place" }),
                children: [
                  /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr("replyInPlace") }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("replyInPlaceDesc") })
                ]
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `choice-card${draft.groupReplyMode === "owner-dm" ? " is-selected" : ""}`,
                "aria-pressed": draft.groupReplyMode === "owner-dm" ? "true" : "false",
                disabled: !draft.groupsEnabled || busy,
                onClick: () => props.onAutoSave({ groupReplyMode: "owner-dm" }),
                children: [
                  /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr("replyOwnerDm") }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("replyOwnerDmDesc") })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupReplyHint") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "setting-group", children: [
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.groupThreadMode,
              onChange: (checked) => props.onAutoSave({ groupThreadMode: checked }),
              disabled: !draft.groupsEnabled || busy,
              label: tr("groupThreadLabel"),
              hint: tr("groupThreadHint")
            }
          ),
          /* @__PURE__ */ u3(
            Switch,
            {
              checked: draft.groupThreadSticky,
              onChange: (checked) => props.onAutoSave({ groupThreadSticky: checked }),
              disabled: !draft.groupsEnabled || !draft.groupThreadMode || busy,
              label: tr("groupThreadStickyLabel"),
              hint: tr("groupThreadStickyHint")
            }
          ),
          !draft.groupsEnabled || !draft.groupThreadMode ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupThreadStickyDisabledHint") }) : null
        ] }),
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "fb-card-head range-head", children: [
            /* @__PURE__ */ u3("span", { class: "setting-label", children: tr("groupContextLabel") }),
            /* @__PURE__ */ u3("span", { class: `badge${draft.groupRecentContextMessages > 0 ? " badge-amber" : ""}`, children: draft.groupRecentContextMessages === 0 ? tr("groupContextOff") : tr("groupContextCount", { n: draft.groupRecentContextMessages }) })
          ] }),
          /* @__PURE__ */ u3("div", { class: "range-row", children: [
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: "0" }),
            /* @__PURE__ */ u3(
              "input",
              {
                class: "range fb-range",
                type: "range",
                min: 0,
                max: GROUP_RECENT_CONTEXT_MAX,
                step: 1,
                value: draft.groupRecentContextMessages,
                "aria-label": tr("groupContextLabel"),
                onInput: (event) => props.onDraftChange({
                  groupRecentContextMessages: Number(event.currentTarget.value)
                }),
                onChange: (event) => props.onAutoSave({
                  groupRecentContextMessages: Number(event.currentTarget.value)
                })
              }
            ),
            /* @__PURE__ */ u3("span", { class: "setting-hint", children: GROUP_RECENT_CONTEXT_MAX })
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupContextHint") })
        ] }),
        /* @__PURE__ */ u3("div", { children: [
          /* @__PURE__ */ u3("div", { class: "setting-label field-label", children: tr("groupContextModeLabel") }),
          /* @__PURE__ */ u3("div", { class: "choice-2col", role: "group", "aria-label": tr("groupContextModeLabel"), children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `choice-card${draft.groupContextMode === "incremental" ? " is-selected" : ""}`,
                "aria-pressed": draft.groupContextMode === "incremental" ? "true" : "false",
                disabled: !draft.groupsEnabled || draft.groupRecentContextMessages === 0 || busy,
                onClick: () => props.onAutoSave({ groupContextMode: "incremental" }),
                children: [
                  /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr("groupContextIncremental") }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("groupContextIncrementalDesc") })
                ]
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `choice-card${draft.groupContextMode === "window" ? " is-selected" : ""}`,
                "aria-pressed": draft.groupContextMode === "window" ? "true" : "false",
                disabled: !draft.groupsEnabled || draft.groupRecentContextMessages === 0 || busy,
                onClick: () => props.onAutoSave({ groupContextMode: "window" }),
                children: [
                  /* @__PURE__ */ u3("strong", { class: "choice-title", children: tr("groupContextWindow") }),
                  /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("groupContextWindowDesc") })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupContextModeHint") })
        ] }),
        /* @__PURE__ */ u3("details", { class: "fb-details nested-details", children: [
          /* @__PURE__ */ u3("summary", { class: "fb-details-summary", children: [
            /* @__PURE__ */ u3("span", { class: "fb-details-left", children: [
              /* @__PURE__ */ u3("span", { class: "chevron", "aria-hidden": "true" }),
              /* @__PURE__ */ u3("span", { children: tr("groupOverridesLabel") })
            ] }),
            /* @__PURE__ */ u3("span", { class: "badge", children: draft.groupRecentContextOverrides.trim() ? tr("groupContextCount", { n: draft.groupRecentContextOverrides.split(/\r?\n/).filter((line) => line.trim()).length }) : tr("groupContextOff") })
          ] }),
          /* @__PURE__ */ u3("div", { class: "fb-details-body", children: [
            /* @__PURE__ */ u3(
              "textarea",
              {
                class: "textarea",
                rows: 3,
                value: draft.groupRecentContextOverrides,
                placeholder: "oc_xxxxxxxxxxxxxxxx=10\noc_yyyyyyyyyyyyyyyy=0",
                "aria-label": tr("groupOverridesLabel"),
                disabled: !draft.groupsEnabled,
                onInput: (event) => props.onDraftChange({ groupRecentContextOverrides: event.currentTarget.value })
              }
            ),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("groupOverridesHint") })
          ] })
        ] }),
        /* @__PURE__ */ u3(Alert, { tone: "info", children: tr("groupPrivacyNote") })
      ] }),
      /* @__PURE__ */ u3("p", { class: "footnote", children: tr("routingFootnote") })
    ] });
  }

  // src/panel/sessions-tab.tsx
  function scopeLabel2(scope, tr) {
    if (scope === "dm") return tr("scopeDm");
    if (scope === "group") return tr("scopeGroup");
    if (scope === "topic") return tr("scopeTopic");
    return tr("scopeUnknown");
  }
  function scopeBadgeClass(scope) {
    if (scope === "dm") return "badge-primary";
    if (scope === "topic") return "badge-amber";
    return "";
  }
  function bindingStatusLabel(status, tr) {
    switch (status) {
      case "open":
        return tr("bindingOpen");
      case "closed":
        return tr("bindingClosed");
      case "missing":
        return tr("bindingMissing");
      default:
        return tr("bindingUnknown");
    }
  }
  function filterLabel(filter, count, tr) {
    if (filter === "all") return tr("filterAllCount", { count });
    if (filter === "dm") return tr("filterDmCount", { count });
    if (filter === "group") return tr("filterGroupCount", { count });
    return tr("filterTopicCount", { count });
  }
  function putSendState(current, key, signature, state) {
    const existing = current[key] ?? {};
    return { ...current, [key]: { ...existing, [signature]: state } };
  }
  function newClientRequestId() {
    try {
      if (typeof globalThis.crypto?.randomUUID === "function") {
        return globalThis.crypto.randomUUID();
      }
    } catch {
    }
    return `send_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
  function SessionsTab(props) {
    const { tr, config, profileStatus } = props;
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
    const [query, setQuery] = d2("");
    const [scopeFilter, setScopeFilter] = d2("all");
    const [expandedPreviews, setExpandedPreviews] = d2(/* @__PURE__ */ new Set());
    const [openComposers, setOpenComposers] = d2(/* @__PURE__ */ new Set());
    const [sendDrafts, setSendDrafts] = d2(
      () => directSendDraftStore.drafts(config.id)
    );
    const [sendStates, setSendStates] = d2(
      () => directSendDraftStore.states(config.id)
    );
    const [now, setNow] = d2(() => Date.now());
    const gate = A2(new RequestGeneration()).current;
    const candidateGate = A2(new RequestGeneration()).current;
    const actionGate = A2(new RequestGeneration()).current;
    const sendGates = A2(/* @__PURE__ */ new Map()).current;
    const mountedRef = A2(true);
    const profileIdRef = A2(config.id);
    const trRef = A2(tr);
    trRef.current = tr;
    const currentView = () => ({
      mounted: mountedRef.current,
      profileId: profileIdRef.current
    });
    const invalidateSendGates = q2(() => {
      for (const keyGate of sendGates.values()) keyGate.invalidate();
      sendGates.clear();
    }, [sendGates]);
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
          setError(result.error ?? trRef.current("bindingsLoadFailed"));
          return;
        }
        setSessions(result.sessions);
        setBotErrors(result.errors ?? []);
        setNow(Date.now());
      } catch (failure) {
        if (!sessionResponseIsCurrent(gate, seq, stamp, currentView())) return;
        setSessions([]);
        setError(describeError(failure, trRef.current("bindingsLoadFailed")));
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
        invalidateSendGates();
      };
    }, [gate, candidateGate, actionGate, invalidateSendGates]);
    h2(() => {
      if (props.profiles.length > 0) {
        directSendDraftStore.retain(props.profiles.map((profile) => profile.id));
      }
    }, [props.profiles]);
    h2(() => {
      profileIdRef.current = config.id;
      gate.invalidate();
      candidateGate.invalidate();
      actionGate.invalidate();
      invalidateSendGates();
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
      setQuery("");
      setScopeFilter("all");
      setExpandedPreviews(/* @__PURE__ */ new Set());
      setOpenComposers(/* @__PURE__ */ new Set());
      setSendDrafts(directSendDraftStore.drafts(config.id));
      setSendStates(directSendDraftStore.states(config.id));
      void load();
    }, [config.id, gate, candidateGate, actionGate, invalidateSendGates, load]);
    h2(() => {
      const timer = setInterval(() => setNow(Date.now()), 3e4);
      return () => clearInterval(timer);
    }, []);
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
            setCandidatesError(result.error ?? tr("rebindLoadFailed"));
            return;
          }
          setCandidates(result.chats);
        } catch (failure) {
          if (!sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) return;
          setCandidatesError(describeError(failure, tr("rebindLoadFailed")));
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
            setActionError(result.error ?? tr("rebindFailed"));
            return;
          }
          closeRebind();
          setNotice(tr("rebindDone"));
          await load();
        } catch (failure) {
          if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return;
          setActionError(describeError(failure, tr("rebindFailed")));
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
            setActionError(result.error ?? tr("resetFailed"));
            return;
          }
          setResetTarget(null);
          setNotice(tr("resetDone"));
          await load();
        } catch (failure) {
          if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return;
          setActionError(describeError(failure, tr("resetFailed")));
        } finally {
          if (sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) {
            setActionBusy(false);
          }
        }
      })();
    };
    const isConnected = profileStatus?.state === "connected";
    const controlsDisabled = props.busyAny || actionBusy;
    const counts = countBindingsByScope(sessions);
    const visible = filterBindings(sessions, query, scopeFilter);
    const togglePreview = (key) => {
      setExpandedPreviews((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    };
    const toggleComposer = (key) => {
      setOpenComposers((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    };
    const updateDraft = (profileId, key, value) => {
      directSendDraftStore.setDraft(profileId, key, value);
      if (profileIdRef.current !== profileId) return;
      setSendDrafts((current) => ({ ...current, [key]: value }));
    };
    const persistSendState = (profileId, key, signature, state) => {
      directSendDraftStore.setState(profileId, key, signature, state);
    };
    const updateSendState = (profileId, key, signature, state) => {
      persistSendState(profileId, key, signature, state);
      if (profileIdRef.current !== profileId) return;
      setSendStates((current) => putSendState(current, key, signature, state));
    };
    const sendDirectMessage = async (session) => {
      if (!isConnected || props.busyAny) return;
      const profileId = config.id;
      const key = session.key;
      const raw = sendDrafts[key] ?? "";
      const text = normalizeDirectSendText(raw);
      const signature = directSendSignature(session, raw);
      const previousState = sendStates[key]?.[signature];
      if (!text) {
        updateSendState(profileId, key, signature, {
          ...previousState ?? { sending: false },
          sending: false,
          sent: void 0,
          error: tr("bindingSendEmpty")
        });
        return;
      }
      if (directSendBlockedByRetryGuard(previousState, signature)) return;
      if (text.length > MAX_DIRECT_SEND_LENGTH) {
        updateSendState(profileId, key, signature, {
          sending: false,
          error: tr("bindingSendTooLong", { max: MAX_DIRECT_SEND_LENGTH })
        });
        return;
      }
      if (previousState?.sending) return;
      const previousRequest = previousState?.requestId && previousState.requestSignature ? { requestId: previousState.requestId, signature: previousState.requestSignature } : void 0;
      const requestState = resolveDirectSendRequest(previousRequest, signature, newClientRequestId);
      let keyGate = sendGates.get(key);
      if (!keyGate) {
        keyGate = new RequestGeneration();
        sendGates.set(key, keyGate);
      }
      const stamp = { mounted: mountedRef.current, profileId: config.id };
      const seq = startSessionRequest(keyGate, stamp, currentView());
      if (seq === null) return;
      updateSendState(profileId, key, signature, {
        sending: true,
        requestId: requestState.requestId,
        requestSignature: requestState.signature
      });
      try {
        const result = await request("mapping.send", {
          ...profileId ? { profileId } : {},
          key,
          text,
          clientRequestId: requestState.requestId
        });
        if (!result.ok) {
          const failedState = {
            sending: false,
            error: result.error ?? tr("bindingSendFailed"),
            partial: result.partial === true,
            uncertain: result.uncertain === true,
            requestId: requestState.requestId,
            requestSignature: requestState.signature
          };
          persistSendState(profileId, key, signature, failedState);
          if (!sessionResponseIsCurrent(keyGate, seq, stamp, currentView())) return;
          setSendStates((current) => putSendState(current, key, signature, failedState));
          return;
        }
        const successState = { sending: false, sent: true };
        directSendDraftStore.setDraft(profileId, key, "");
        persistSendState(profileId, key, signature, successState);
        if (!sessionResponseIsCurrent(keyGate, seq, stamp, currentView())) return;
        setSendDrafts((current) => ({ ...current, [key]: "" }));
        setSendStates((current) => putSendState(current, key, signature, successState));
        props.notify(tr("bindingSendSuccess"), "success");
      } catch (failure) {
        const uncertainState = {
          sending: false,
          error: describeError(failure, tr("bindingSendFailed")),
          uncertain: true,
          requestId: requestState.requestId,
          requestSignature: requestState.signature
        };
        persistSendState(profileId, key, signature, uncertainState);
        if (!sessionResponseIsCurrent(keyGate, seq, stamp, currentView())) return;
        setSendStates((current) => putSendState(current, key, signature, uncertainState));
      }
    };
    return /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3("section", { class: "fb-card", children: [
        /* @__PURE__ */ u3("div", { class: "fb-card-head", children: [
          /* @__PURE__ */ u3("div", { children: [
            /* @__PURE__ */ u3("h3", { class: "fb-card-title", children: tr("bindingsTitle") }),
            /* @__PURE__ */ u3("p", { class: "fb-card-desc", children: tr("bindingsDesc") })
          ] }),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-sm",
              disabled: loading || controlsDisabled,
              onClick: () => void load(),
              children: loading ? tr("bindingsRefreshing") : tr("bindingsRefresh")
            }
          )
        ] }),
        /* @__PURE__ */ u3("div", { class: "binding-toolbar", children: [
          /* @__PURE__ */ u3(
            "input",
            {
              class: "input",
              type: "search",
              value: query,
              placeholder: tr("bindingsSearchPlaceholder"),
              "aria-label": tr("bindingsSearchPlaceholder"),
              onInput: (event) => setQuery(event.currentTarget.value)
            }
          ),
          /* @__PURE__ */ u3("div", { class: "filter-pills", role: "group", "aria-label": tr("bindingsTitle"), children: BINDING_SCOPE_FILTERS.map((filter) => /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: `filter-pill${scopeFilter === filter ? " is-active" : ""}`,
              "aria-pressed": scopeFilter === filter ? "true" : "false",
              onClick: () => setScopeFilter(filter),
              children: filterLabel(filter, counts[filter], tr)
            },
            filter
          )) })
        ] }),
        error ? /* @__PURE__ */ u3(Alert, { children: error }) : null,
        botErrors.map((message) => /* @__PURE__ */ u3(Alert, { tone: "warning", children: message }, message)),
        notice ? /* @__PURE__ */ u3(Alert, { tone: "info", children: notice }) : null,
        actionError && !rebind && !resetTarget ? /* @__PURE__ */ u3(Alert, { children: actionError }) : null,
        sessions.length === 0 && !loading && !error ? /* @__PURE__ */ u3(EmptyState, { title: tr("bindingsEmptyTitle"), hint: tr("bindingsEmptyHint") }) : visible.length === 0 && sessions.length > 0 ? /* @__PURE__ */ u3(EmptyState, { title: tr("bindingsNoMatchTitle"), hint: tr("bindingsNoMatchHint") }) : /* @__PURE__ */ u3("div", { class: "binding-list", children: visible.map((session) => {
          const previewOpen = expandedPreviews.has(session.key);
          const composerOpen = openComposers.has(session.key);
          const draftText = sendDrafts[session.key] ?? "";
          const normalizedDraft = normalizeDirectSendText(draftText);
          const signature = directSendSignature(session, draftText);
          const sendState = sendStates[session.key]?.[signature];
          const sending = sendState?.sending === true;
          const sendBlocked = directSendBlockedByRetryGuard(sendState, signature);
          return /* @__PURE__ */ u3("article", { class: "binding-card", children: [
            /* @__PURE__ */ u3("div", { class: "binding-head", children: [
              /* @__PURE__ */ u3("div", { class: "binding-source", children: [
                /* @__PURE__ */ u3("span", { class: `badge ${scopeBadgeClass(session.scope)}`, children: scopeLabel2(session.scope, tr) }),
                /* @__PURE__ */ u3("strong", { class: "binding-title", children: session.chatName || session.chatId }),
                session.busy ? /* @__PURE__ */ u3("span", { class: "badge badge-amber", children: tr("bindingBusy") }) : null
              ] }),
              /* @__PURE__ */ u3(
                "span",
                {
                  class: `badge${!session.busy && session.status === "open" ? " badge-green" : !session.busy ? " badge-amber" : ""}`,
                  children: session.busy ? tr("bindingBusy") : bindingStatusLabel(session.status, tr)
                }
              )
            ] }),
            /* @__PURE__ */ u3("div", { class: "bridge-link-row", children: [
              /* @__PURE__ */ u3("span", { class: "mono bridge-id", children: session.chatId }),
              /* @__PURE__ */ u3("span", { class: "bridge-arrow", "aria-hidden": "true", children: "\u2500\u2500\u2192" }),
              /* @__PURE__ */ u3("span", { children: [
                /* @__PURE__ */ u3("strong", { children: session.botName || tr("botFallback") }),
                " \xB7",
                " ",
                session.orcaChatTitle || session.orcaChatId
              ] })
            ] }),
            session.threadKey ? /* @__PURE__ */ u3("div", { class: "setting-hint", children: tr("bindingThread", { thread: session.threadKey }) }) : null,
            /* @__PURE__ */ u3("div", { class: "binding-foot", children: [
              /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("rebindLastActive", {
                time: formatRelativeTime(session.updatedAt, now, tr)
              }) }),
              /* @__PURE__ */ u3("div", { class: "actions", children: [
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    "aria-expanded": previewOpen ? "true" : "false",
                    onClick: () => togglePreview(session.key),
                    children: previewOpen ? tr("bindingPreviewHide") : tr("bindingPreviewShow")
                  }
                ),
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    "aria-expanded": composerOpen ? "true" : "false",
                    disabled: !isConnected || controlsDisabled,
                    title: !isConnected ? tr("bindingSendOfflineTip") : void 0,
                    onClick: () => toggleComposer(session.key),
                    children: tr("bindingSend")
                  }
                ),
                /* @__PURE__ */ u3(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm",
                    disabled: session.busy || controlsDisabled,
                    onClick: () => openRebind(session),
                    children: tr("bindingRebind")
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
                    children: tr("bindingReset")
                  }
                )
              ] })
            ] }),
            previewOpen ? /* @__PURE__ */ u3("div", { class: "binding-preview", children: session.lastAsked || session.lastSaid ? /* @__PURE__ */ u3(S, { children: [
              session.lastAsked ? /* @__PURE__ */ u3("div", { class: "binding-preview-row", children: [
                /* @__PURE__ */ u3("span", { class: "binding-preview-label", children: tr("bindingPreviewAsked") }),
                /* @__PURE__ */ u3("span", { class: "binding-preview-text", children: session.lastAsked })
              ] }) : null,
              session.lastSaid ? /* @__PURE__ */ u3("div", { class: "binding-preview-row", children: [
                /* @__PURE__ */ u3("span", { class: "binding-preview-label", children: tr("bindingPreviewSaid") }),
                /* @__PURE__ */ u3("span", { class: "binding-preview-text", children: session.lastSaid })
              ] }) : null
            ] }) : /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("bindingPreviewEmpty") }) }) : null,
            composerOpen ? /* @__PURE__ */ u3("div", { class: "binding-composer", children: [
              /* @__PURE__ */ u3(
                "textarea",
                {
                  class: "textarea binding-composer-input",
                  rows: 2,
                  maxLength: MAX_DIRECT_SEND_LENGTH,
                  value: draftText,
                  placeholder: tr("bindingSendPlaceholder"),
                  "aria-label": tr("bindingSend"),
                  disabled: !isConnected || sending || props.busyAny,
                  onInput: (event) => {
                    const value = event.currentTarget.value;
                    updateDraft(config.id, session.key, value);
                    if (value !== draftText && (sendState?.sent || sendState?.error)) {
                      updateSendState(
                        config.id,
                        session.key,
                        signature,
                        clearDirectSendFeedback(sendState)
                      );
                    }
                  },
                  onKeyDown: (event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                      event.preventDefault();
                      if (!sendBlocked) void sendDirectMessage(session);
                    }
                  }
                }
              ),
              /* @__PURE__ */ u3("div", { class: "binding-composer-foot", children: [
                /* @__PURE__ */ u3("span", { class: "setting-hint mono", children: [
                  normalizedDraft.length,
                  "/",
                  MAX_DIRECT_SEND_LENGTH,
                  " \xB7 ",
                  tr("bindingSendShortcut")
                ] }),
                /* @__PURE__ */ u3("div", { class: "actions", children: [
                  /* @__PURE__ */ u3(
                    "button",
                    {
                      type: "button",
                      class: "btn btn-sm",
                      disabled: sending,
                      onClick: () => toggleComposer(session.key),
                      children: tr("cancel")
                    }
                  ),
                  /* @__PURE__ */ u3(
                    "button",
                    {
                      type: "button",
                      class: "btn btn-primary btn-sm",
                      disabled: !isConnected || sending || props.busyAny || sendBlocked || normalizedDraft === "",
                      onClick: () => void sendDirectMessage(session),
                      children: sending ? tr("bindingSending") : tr("bindingSendSubmit")
                    }
                  )
                ] })
              ] }),
              sendState?.error ? /* @__PURE__ */ u3(Alert, { tone: "danger", children: sendState.error }) : null,
              sendBlocked ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: sendState?.partial ? tr("bindingSendPartialHint") : tr("bindingSendUncertainHint") }) : null,
              sendState?.sent ? /* @__PURE__ */ u3("div", { class: "binding-send-ok", role: "status", children: tr("bindingSendSuccess") }) : null
            ] }) : null,
            session.busy ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("bindingBusyHint") }) : null
          ] }, session.key);
        }) }),
        /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("bindingsFootHint") })
      ] }),
      rebind ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("rebindTitle"),
          cancelLabel: tr("cancel"),
          confirmLabel: actionBusy ? tr("rebindSaving") : selectedTarget ? tr("rebindConfirm") : tr("rebindSelect"),
          busy: actionBusy || candidatesLoading,
          onCancel: closeRebind,
          onConfirm: confirmRebind,
          children: [
            /* @__PURE__ */ u3("p", { class: "field-hint", children: [
              scopeLabel2(rebind.scope, tr),
              " \xB7 ",
              rebind.chatName || rebind.chatId,
              " \xB7 Bot",
              " ",
              rebind.botName
            ] }),
            /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("rebindHint") }),
            candidatesError ? /* @__PURE__ */ u3(Alert, { tone: "warning", children: candidatesError }) : null,
            actionError ? /* @__PURE__ */ u3(Alert, { children: actionError }) : null,
            candidatesLoading ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("rebindLoading") }) : candidates.length === 0 && !candidatesError ? /* @__PURE__ */ u3(EmptyState, { title: tr("rebindEmptyTitle"), hint: tr("rebindEmptyHint") }) : /* @__PURE__ */ u3("div", { class: "check-list modal-picker-list", children: candidates.map((chat) => /* @__PURE__ */ u3("label", { class: "check-row", children: [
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
              /* @__PURE__ */ u3("span", { class: "field-hint mono", children: chat.lastActivityAt ? tr("rebindLastActive", {
                time: formatRelativeTime(chat.lastActivityAt, now, tr)
              }) : chat.id }),
              chat.occupied === true ? /* @__PURE__ */ u3("span", { class: "badge badge-amber", children: tr("rebindOccupied") }) : null
            ] }, chat.id)) })
          ]
        }
      ) : null,
      resetTarget ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("resetTitle"),
          cancelLabel: tr("cancel"),
          confirmLabel: actionBusy ? tr("resetting") : tr("resetConfirm"),
          danger: true,
          busy: actionBusy,
          onCancel: () => {
            if (!actionBusy) setResetTarget(null);
          },
          onConfirm: confirmReset,
          children: [
            /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("resetBody", {
              scope: scopeLabel2(resetTarget.scope, tr),
              chat: resetTarget.chatName || resetTarget.chatId
            }) }),
            actionError ? /* @__PURE__ */ u3(Alert, { children: actionError }) : null
          ]
        }
      ) : null
    ] });
  }

  // src/panel/settings.tsx
  var CONNECTION_KEYS = {
    connected: "connConnected",
    connecting: "connConnecting",
    disconnected: "connDisconnected",
    error: "connError"
  };
  var AUTOSAVE_KEYS = {
    ready: "autosaveReady",
    saving: "autosaveSaving",
    saved: "autosaveSaved",
    dirty: "autosaveDirty",
    error: "autosaveError"
  };
  var THEME_KEYS = {
    auto: "themeAuto",
    light: "themeLight",
    dark: "themeDark"
  };
  var NEXT_THEME = {
    auto: "light",
    light: "dark",
    dark: "auto"
  };
  var TABS = [
    ["overview", "tabOverview"],
    ["routing", "tabRouting"],
    ["access", "tabAccess"],
    ["sessions", "tabBindings"],
    ["logs", "tabLogs"]
  ];
  function Console(props) {
    const { tr, config, draft, profiles, profileStatus, status, tab } = props;
    const state = profileStatus?.state ?? "disconnected";
    const connected = state === "connected" || state === "connecting";
    const missingCredentials = !config.appId.trim() || !config.hasSecret;
    const appId = config.appId || draft.appId;
    const trust = trustSummary(profileStatus, status?.systemCa, config);
    const caState = systemCaState(status?.systemCa);
    const caLabel = caState === "ready" ? tr("trustTlsReady") : caState === "not-ready" ? tr("trustTlsNotReady") : tr("trustTlsUnknown");
    const caTip = caState === "ready" ? tr("trustTlsReadyTip", { system: trust.caSystem, total: trust.caTotal }) : caState === "not-ready" ? tr("trustTlsNotReadyTip") : tr("trustTlsUnknownTip");
    const displayName = profileLabel(config);
    const avatarName = profileStatus?.botDisplayName || displayName;
    const avatarRefreshDisabled = props.busyAny || props.avatarBusy || state !== "connected" || missingCredentials;
    const avatarRefreshTitle = missingCredentials ? tr("missingCredentialsHint") : state !== "connected" ? tr("refreshAvatarOfflineHint") : tr("refreshAvatarTitle");
    const themeControls = () => /* @__PURE__ */ u3(S, { children: [
      /* @__PURE__ */ u3(
        "button",
        {
          type: "button",
          class: "tool-btn",
          title: tr("themeToggleTitle"),
          "aria-label": tr("themeToggleTitle"),
          onClick: () => props.onTheme(NEXT_THEME[props.theme]),
          children: tr(THEME_KEYS[props.theme])
        }
      ),
      /* @__PURE__ */ u3(
        "button",
        {
          type: "button",
          class: "tool-btn",
          title: tr("langSwitchTitle"),
          "aria-label": tr("langSwitchTitle"),
          onClick: props.onToggleLanguage,
          children: tr("langSwitch")
        }
      )
    ] });
    const copyAppId = async () => {
      if (!appId) return;
      const ok = await copyText(appId);
      props.notify(ok ? tr("copySuccess") : tr("copyFailed"), ok ? "success" : "danger");
    };
    return /* @__PURE__ */ u3("div", { class: "console-shell", children: /* @__PURE__ */ u3("div", { class: "console-window", children: [
      /* @__PURE__ */ u3("div", { class: "narrow-topbar", children: [
        /* @__PURE__ */ u3("div", { class: "narrow-app-pills", role: "group", "aria-label": tr("appSwitcherAria"), children: profiles.length === 0 ? /* @__PURE__ */ u3("span", { class: "setting-hint", children: tr("railAppsEmpty") }) : profiles.map((app) => {
          const appStatus = props.statusFor(app.id);
          const appState = appStatus?.state ?? "disconnected";
          const appConnected = appState === "connected" || appState === "connecting";
          const selected = app.id === config.id;
          const label = profileLabel(app);
          return /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: `narrow-app-chip${selected ? " is-selected" : ""}`,
              "aria-current": selected ? "true" : void 0,
              disabled: props.busyAny,
              onClick: () => props.onSwitchProfile(app.id),
              children: [
                /* @__PURE__ */ u3(
                  Avatar,
                  {
                    name: label,
                    dataUri: props.avatarFor(app),
                    size: "sm",
                    status: appConnected ? "connected" : "idle",
                    alt: tr("avatarAlt", { name: label })
                  }
                ),
                /* @__PURE__ */ u3("span", { children: label })
              ]
            },
            app.id
          );
        }) }),
        /* @__PURE__ */ u3("div", { class: "narrow-actions", children: [
          /* @__PURE__ */ u3(
            SwitchButton,
            {
              checked: draft.enabled,
              disabled: props.busyAny,
              label: tr("enableApp"),
              title: tr("enableApp"),
              onChange: (checked) => props.onAutoSave({ enabled: checked })
            }
          ),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-icon",
              title: missingCredentials ? tr("missingCredentialsHint") : tr("reconnect"),
              "aria-label": tr("reconnect"),
              disabled: props.busyAny || missingCredentials,
              onClick: props.onConnect,
              children: /* @__PURE__ */ u3(Icon, { name: "refresh" })
            }
          ),
          /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-icon",
              title: tr("addApp"),
              "aria-label": tr("addApp"),
              disabled: props.busyAny,
              onClick: props.onAddApp,
              children: /* @__PURE__ */ u3(Icon, { name: "plus" })
            }
          ),
          themeControls()
        ] })
      ] }),
      /* @__PURE__ */ u3("div", { class: "console-main", children: [
        /* @__PURE__ */ u3("aside", { class: "rail", children: [
          /* @__PURE__ */ u3("div", { class: "brand-row", children: [
            /* @__PURE__ */ u3("span", { class: "brand-badge", children: /* @__PURE__ */ u3(BrandMark, {}) }),
            /* @__PURE__ */ u3("div", { class: "brand-text", children: [
              /* @__PURE__ */ u3("div", { class: "brand-title", children: tr("brandTitle") }),
              /* @__PURE__ */ u3("div", { class: "brand-sub", children: tr("brandSub") })
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "rail-section-label", children: tr("railApps", { count: profiles.length }) }),
          /* @__PURE__ */ u3("div", { class: "rail-list", children: profiles.length === 0 ? /* @__PURE__ */ u3("p", { class: "field-hint rail-empty", children: tr("railAppsEmpty") }) : profiles.map((app) => {
            const appStatus = props.statusFor(app.id);
            const appState = appStatus?.state ?? "disconnected";
            const appConnected = appState === "connected" || appState === "connecting";
            const selected = app.id === config.id;
            const label = profileLabel(app);
            const stateText = !app.appId.trim() ? tr("appUnconfigured") : !app.enabled ? tr("appStopped") : tr(CONNECTION_KEYS[appState] ?? "connDisconnected");
            return /* @__PURE__ */ u3(
              "div",
              {
                class: `app-item${selected ? " is-selected" : ""}`,
                children: [
                  /* @__PURE__ */ u3(
                    "button",
                    {
                      type: "button",
                      class: "app-select-btn",
                      title: label,
                      "aria-current": selected ? "true" : void 0,
                      disabled: props.busyAny,
                      onClick: () => props.onSwitchProfile(app.id),
                      children: [
                        /* @__PURE__ */ u3(
                          Avatar,
                          {
                            name: label,
                            dataUri: props.avatarFor(app),
                            status: appConnected ? "connected" : "idle",
                            alt: tr("avatarAlt", { name: label })
                          }
                        ),
                        /* @__PURE__ */ u3("span", { class: "app-meta", children: [
                          /* @__PURE__ */ u3("span", { class: "app-name", children: label }),
                          /* @__PURE__ */ u3("span", { class: "app-sub", children: [
                            app.botName || tr("botFallback"),
                            " \xB7 ",
                            stateText
                          ] })
                        ] })
                      ]
                    }
                  ),
                  /* @__PURE__ */ u3(
                    SwitchButton,
                    {
                      checked: app.enabled,
                      disabled: props.busyAny,
                      label,
                      title: tr("enableApp"),
                      onChange: (checked) => props.onToggleProfileEnabled(app, checked)
                    }
                  )
                ]
              },
              app.id
            );
          }) }),
          /* @__PURE__ */ u3("div", { class: "rail-foot", children: [
            /* @__PURE__ */ u3("div", { class: "rail-tools", children: themeControls() }),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn rail-add-btn",
                disabled: props.busyAny,
                onClick: props.onAddApp,
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "plus", size: 13 }),
                  /* @__PURE__ */ u3("span", { children: tr("addApp") })
                ]
              }
            ),
            props.removableBlankCount > 0 ? /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm rail-cleanup-btn",
                disabled: props.busyAny,
                onClick: props.onCleanupBlank,
                children: tr("cleanupBlank", { count: props.removableBlankCount })
              }
            ) : null
          ] })
        ] }),
        /* @__PURE__ */ u3("main", { class: "workspace", children: [
          /* @__PURE__ */ u3("div", { class: "detail-head", children: [
            /* @__PURE__ */ u3("div", { class: "identity-left", children: [
              /* @__PURE__ */ u3(
                Avatar,
                {
                  name: avatarName,
                  dataUri: props.avatarFor(config),
                  size: "lg",
                  status: connected ? "connected" : "idle",
                  alt: tr("avatarAlt", { name: avatarName })
                }
              ),
              /* @__PURE__ */ u3("div", { class: "identity-text", children: [
                /* @__PURE__ */ u3("div", { class: "identity-title-row", children: [
                  /* @__PURE__ */ u3("h2", { class: "identity-name", children: displayName }),
                  /* @__PURE__ */ u3("span", { class: `state-text${connected && draft.enabled ? "" : " is-stopped"}`, children: [
                    connected && draft.enabled ? "\u25CF" : "\u25CB",
                    " ",
                    !draft.enabled ? tr("appStopped") : tr(CONNECTION_KEYS[state] ?? "connDisconnected")
                  ] }),
                  /* @__PURE__ */ u3("span", { class: "bot-target-chip", children: tr("botChip", {
                    bot: draft.botName || tr("botFallback")
                  }) })
                ] }),
                /* @__PURE__ */ u3("div", { class: "identity-sub", children: [
                  /* @__PURE__ */ u3("span", { children: config.domain === "lark" ? tr("domainLark") : tr("domainFeishu") }),
                  /* @__PURE__ */ u3("span", { "aria-hidden": "true", children: "\xB7" }),
                  /* @__PURE__ */ u3(
                    "button",
                    {
                      type: "button",
                      class: "copy-id-btn",
                      title: tr("copyAppId"),
                      disabled: !appId,
                      onClick: () => void copyAppId(),
                      children: appId || tr("appUnconfigured")
                    }
                  )
                ] })
              ] })
            ] }),
            /* @__PURE__ */ u3("div", { class: "head-right-btns", children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-sm",
                  title: avatarRefreshTitle,
                  disabled: avatarRefreshDisabled,
                  onClick: () => props.onRefreshAvatar(config.id),
                  children: [
                    /* @__PURE__ */ u3(Icon, { name: "refresh", size: 13 }),
                    /* @__PURE__ */ u3("span", { children: tr("refreshAvatar") })
                  ]
                }
              ),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-sm",
                  title: missingCredentials ? tr("missingCredentialsHint") : tr("reconnect"),
                  disabled: props.busyAny || missingCredentials,
                  onClick: props.onConnect,
                  children: [
                    /* @__PURE__ */ u3(Icon, { name: "refresh", size: 13 }),
                    /* @__PURE__ */ u3("span", { children: tr("reconnect") })
                  ]
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "trust-strip", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "trust-pill is-green",
                title: tr("trustCapsTip"),
                onClick: () => props.notify(tr("trustCapsTip"), "info"),
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "shield", size: 12 }),
                  /* @__PURE__ */ u3("span", { children: tr("trustCaps") })
                ]
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `trust-pill${caState === "ready" ? " is-green" : caState === "not-ready" ? " is-amber" : ""}`,
                title: caTip,
                onClick: () => props.notify(caTip, "info"),
                children: [
                  /* @__PURE__ */ u3(Icon, { name: "lock", size: 12 }),
                  /* @__PURE__ */ u3("span", { children: caLabel })
                ]
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "trust-pill",
                title: tr("trustDenyTip", {
                  dm: trust.dmCount,
                  group: trust.groupCount
                }),
                onClick: () => props.onTab("access"),
                children: /* @__PURE__ */ u3("span", { children: tr("trustDeny") })
              }
            ),
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: `trust-pill${trust.pendingCount > 0 ? " is-amber" : ""}`,
                title: trust.pendingCount > 0 ? tr("trustPendingTip", { count: trust.pendingCount }) : tr("trustPendingZeroTip"),
                onClick: () => props.onTab("overview"),
                children: /* @__PURE__ */ u3("span", { children: trust.pendingCount > 0 ? tr("trustPending", { count: trust.pendingCount }) : tr("trustPendingZero") })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "tabs-row", children: [
            /* @__PURE__ */ u3("nav", { class: "tabs-bar", role: "tablist", "aria-label": tr("tabsAria"), children: TABS.map(([id, key]) => /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                role: "tab",
                "aria-selected": tab === id ? "true" : "false",
                class: `tab-btn${tab === id ? " is-active" : ""}`,
                onClick: () => props.onTab(id),
                children: tr(key)
              },
              id
            )) }),
            props.autosaveStatus !== "ready" ? /* @__PURE__ */ u3(
              "span",
              {
                class: `autosave-pill is-${props.autosaveStatus}`,
                role: "status",
                "aria-live": "polite",
                children: [
                  /* @__PURE__ */ u3("span", { class: "autosave-dot" }),
                  /* @__PURE__ */ u3("span", { children: tr(AUTOSAVE_KEYS[props.autosaveStatus]) })
                ]
              }
            ) : null
          ] }),
          /* @__PURE__ */ u3("div", { class: `tab-body${props.textDirty ? " has-floating-bar" : ""}`, children: [
            tab === "overview" ? /* @__PURE__ */ u3(OverviewTab, { ...props }) : null,
            tab === "routing" ? /* @__PURE__ */ u3(RoutingTab, { ...props }) : null,
            tab === "access" ? /* @__PURE__ */ u3(AccessTab, { ...props }) : null,
            tab === "sessions" ? /* @__PURE__ */ u3(SessionsTab, { ...props }) : null,
            tab === "logs" ? /* @__PURE__ */ u3(LogsTab, { ...props }) : null
          ] }),
          props.textDirty ? /* @__PURE__ */ u3("div", { class: "floating-savebar", role: "region", "aria-label": tr("modalLeaveTitle"), children: [
            /* @__PURE__ */ u3("span", { class: "savebar-label", children: tr("saveBarLabel", { count: props.textDirtyGroups }) }),
            /* @__PURE__ */ u3("div", { class: "savebar-actions", children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-sm",
                  disabled: props.busyAny,
                  onClick: props.onRevertText,
                  children: tr("revert")
                }
              ),
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  class: "btn btn-primary btn-sm",
                  disabled: props.busyAny,
                  onClick: () => void props.onSaveText(),
                  children: props.savingText ? tr("autosaveSaving") : tr("saveChanges")
                }
              )
            ] })
          ] }) : null
        ] })
      ] })
    ] }) });
  }

  // src/panel/setup.tsx
  var QR_STATUS_KEYS = {
    idle: "qrIdle",
    polling: "qrPolling",
    success: "qrSuccess",
    error: "qrError",
    cancelled: "qrCancelled"
  };
  function formatExpiry(expireIn, tr) {
    if (!expireIn || !Number.isFinite(expireIn)) return tr("setupQrExpiryGeneric");
    if (expireIn < 120) return tr("setupQrExpirySeconds", { n: Math.max(1, Math.round(expireIn)) });
    return tr("setupQrExpiryMinutes", { n: Math.ceil(expireIn / 60) });
  }
  function Setup(props) {
    const { tr, profileStatus, tab, onTab } = props;
    const state = profileStatus?.state ?? "disconnected";
    return /* @__PURE__ */ u3("div", { class: "stack setup-stack", children: [
      /* @__PURE__ */ u3("section", { class: "hero", children: [
        /* @__PURE__ */ u3("h1", { class: "hero-title", children: props.adding ? tr("setupHeroAdd") : tr("setupHeroConnect") }),
        /* @__PURE__ */ u3("p", { class: "hero-lead", children: tr("setupHeroLead") })
      ] }),
      /* @__PURE__ */ u3("div", { class: "steps", children: [
        /* @__PURE__ */ u3("article", { class: "step-card", children: [
          /* @__PURE__ */ u3("span", { class: "step-index", children: "1" }),
          /* @__PURE__ */ u3("h3", { children: tr("setupStep1Title") }),
          /* @__PURE__ */ u3("p", { children: tr("setupStep1Desc") })
        ] }),
        /* @__PURE__ */ u3("article", { class: "step-card", children: [
          /* @__PURE__ */ u3("span", { class: "step-index", children: "2" }),
          /* @__PURE__ */ u3("h3", { children: tr("setupStep2Title") }),
          /* @__PURE__ */ u3("p", { children: tr("setupStep2Desc") })
        ] }),
        /* @__PURE__ */ u3("article", { class: "step-card", children: [
          /* @__PURE__ */ u3("span", { class: "step-index", children: "3" }),
          /* @__PURE__ */ u3("h3", { children: tr("setupStep3Title") }),
          /* @__PURE__ */ u3("p", { children: tr("setupStep3Desc") })
        ] })
      ] }),
      /* @__PURE__ */ u3(
        Card,
        {
          title: tr("setupMethodTitle"),
          description: tr("setupMethodDesc"),
          actions: /* @__PURE__ */ u3(StatusPill, { tone: CONNECTION_TONE[state], dot: true, children: tr(
            state === "connected" ? "connConnected" : state === "connecting" ? "connConnecting" : state === "error" ? "connError" : "connDisconnected"
          ) }),
          children: [
            /* @__PURE__ */ u3("div", { class: "subtabs", role: "tablist", "aria-label": tr("setupMethodTitle"), children: [
              /* @__PURE__ */ u3(
                "button",
                {
                  type: "button",
                  role: "tab",
                  "aria-selected": tab === "qr",
                  class: `subtab ${tab === "qr" ? "is-active" : ""}`,
                  onClick: () => onTab("qr"),
                  children: tr("setupQrTab")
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
                  children: tr("setupManualTab")
                }
              )
            ] }),
            tab === "qr" ? /* @__PURE__ */ u3(QrForm, { ...props }) : /* @__PURE__ */ u3(ManualForm, { ...props })
          ]
        }
      ),
      /* @__PURE__ */ u3(Card, { title: tr("setupManageTitle"), description: tr("setupManageDesc"), children: /* @__PURE__ */ u3("div", { class: "actions", children: [
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn btn-sm",
            disabled: props.busy || props.profiles.length <= 1,
            onClick: () => props.onDeleteProfile(props.config),
            children: tr("setupDelete")
          }
        ),
        /* @__PURE__ */ u3("span", { class: "field-hint", children: props.profiles.length <= 1 ? tr("setupDeleteLast") : tr("setupDeleteHint") })
      ] }) }),
      /* @__PURE__ */ u3("p", { class: "footnote", children: tr("setupFootnote") })
    ] });
  }
  function QrForm({
    tr,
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
      /* @__PURE__ */ u3("p", { class: "body-text", children: tr("setupQrIntro") }),
      /* @__PURE__ */ u3("div", { class: "inline-controls", children: [
        /* @__PURE__ */ u3(Field, { label: tr("setupDomainLabel"), hint: tr("setupDomainHint"), children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
          /* @__PURE__ */ u3(
            "select",
            {
              class: "select",
              value: qrDomain,
              disabled: busy || session !== null,
              onChange: (event) => onQrDomain(event.currentTarget.value === "lark" ? "lark" : "feishu"),
              children: [
                /* @__PURE__ */ u3("option", { value: "feishu", children: tr("domainFeishu") }),
                /* @__PURE__ */ u3("option", { value: "lark", children: tr("domainLark") })
              ]
            }
          ),
          /* @__PURE__ */ u3(Chevron, {})
        ] }) }),
        /* @__PURE__ */ u3("div", { class: "inline-action", children: [
          /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-primary", disabled: busy, onClick: onStartQr, children: qr.busy ? tr("setupGenerating") : tr("setupGenerate") }),
          /* @__PURE__ */ u3(StatusPill, { tone: QR_STATUS_TONE[qr.status], children: tr(QR_STATUS_KEYS[qr.status]) })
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
            alt: tr("qrImageAlt")
          }
        ) : /* @__PURE__ */ u3("p", { class: "qr-fallback", children: tr("setupQrFallback") }),
        /* @__PURE__ */ u3("p", { class: "qr-caption", children: tr("setupQrCaption") }),
        /* @__PURE__ */ u3("p", { class: "qr-expiry", children: formatExpiry(session.expireIn, tr) }),
        /* @__PURE__ */ u3("div", { class: "actions", children: [
          canOpenExternal ? /* @__PURE__ */ u3(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              onClick: () => onOpenAuthUrl(session.authUrl),
              children: tr("setupOpenBrowser")
            }
          ) : null,
          /* @__PURE__ */ u3("button", { type: "button", class: "btn", onClick: onCancelQr, disabled: qr.busy, children: tr("setupCancelAuth") })
        ] }),
        /* @__PURE__ */ u3("div", { class: "url-block", children: [
          /* @__PURE__ */ u3("span", { class: "field-label", children: tr("setupAuthLink") }),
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
          /* @__PURE__ */ u3("span", { class: "field-hint", children: tr("setupAuthLinkHint") })
        ] })
      ] }) : null
    ] });
  }
  function ManualForm({
    tr,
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
      /* @__PURE__ */ u3("p", { class: "body-text", children: tr("setupManualIntro") }),
      /* @__PURE__ */ u3(Field, { label: tr("setupAppIdLabel"), htmlFor: "setup-app-id", hint: tr("setupAppIdHint"), children: /* @__PURE__ */ u3(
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
          label: tr("setupSecretLabel"),
          htmlFor: "setup-app-secret",
          hint: config.hasSecret ? tr("setupSecretHintSaved") : tr("setupSecretHintNew"),
          children: /* @__PURE__ */ u3(
            "input",
            {
              id: "setup-app-secret",
              class: "input",
              type: "password",
              value: secretInput,
              placeholder: config.hasSecret ? tr("setupSecretPlaceholderSaved") : tr("setupSecretPlaceholderNew"),
              autocomplete: "new-password",
              onInput: (event) => onSecretInput(event.currentTarget.value)
            }
          )
        }
      ),
      /* @__PURE__ */ u3(Field, { label: tr("setupDomainLabel"), hint: tr("setupDomainSaveHint"), children: /* @__PURE__ */ u3("div", { class: "select-wrap", children: [
        /* @__PURE__ */ u3(
          "select",
          {
            class: "select",
            value: draft.domain,
            onChange: (event) => onDraftChange({ domain: event.currentTarget.value === "lark" ? "lark" : "feishu" }),
            children: [
              /* @__PURE__ */ u3("option", { value: "feishu", children: tr("domainFeishu") }),
              /* @__PURE__ */ u3("option", { value: "lark", children: tr("domainLark") })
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
            children: tr("setupSaveSecret")
          }
        ),
        /* @__PURE__ */ u3(
          "button",
          {
            type: "button",
            class: "btn",
            disabled: busy || secretBusy || !config.hasSecret,
            onClick: onClearSecret,
            children: tr("setupClearSecret")
          }
        ),
        /* @__PURE__ */ u3("span", { class: `secret-status ${config.hasSecret ? "is-saved" : ""}`, children: config.hasSecret ? tr("setupSecretSavedStatus") : tr("setupSecretMissingStatus") })
      ] }),
      /* @__PURE__ */ u3("div", { class: "actions", children: [
        /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-primary", disabled: !canEnter, onClick: onSaveAndEnter, children: tr("setupSaveEnter") }),
        /* @__PURE__ */ u3("span", { class: "field-hint", children: draft.appId.trim() === "" ? tr("setupNeedAppId") : config.hasSecret ? tr("setupCanEnter") : tr("setupNeedSecret") })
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
    streamingReplyEnabled: true,
    replyCardMetaFooter: false,
    groupRecentContextMessages: 0,
    groupRecentContextOverrides: [],
    groupContextMode: "incremental",
    groupReadOnlyAllowlist: [],
    needsYouHoldWhenActive: false,
    needsYouIdleMinutes: 5,
    needsYouHoldMaxMinutes: 10,
    needsYouUrgentMode: "off",
    needsYouUrgentAfterMinutes: 10,
    groupThreadSticky: false,
    hasSecret: false,
    revision: 0
  };
  var CONNECTION_KEYS2 = {
    connected: "connConnected",
    connecting: "connConnecting",
    disconnected: "connDisconnected",
    error: "connError"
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
  async function copyText2(text) {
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
    const [settingsTab, setSettingsTab] = d2("overview");
    const [settingsError, setSettingsError] = d2(null);
    const [busy, setBusy] = d2(false);
    const [savingText, setSavingText] = d2(false);
    const [authMethod, setAuthMethod] = d2("unset");
    const [lang, setLang] = d2(() => loadLanguage());
    const tr = T2(() => makeT(lang), [lang]);
    const [theme, setTheme] = d2(
      () => readStoredChoice(THEME_STORAGE_KEY, ["auto", "light", "dark"], "auto")
    );
    const [avatarBusy, setAvatarBusy] = d2(false);
    const [autosaveStatus, setAutosaveStatus] = d2("ready");
    const autosaveTimer = A2(null);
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
        if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
      };
    }, []);
    h2(() => {
      saveLanguage(lang);
    }, [lang]);
    h2(() => {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      } catch {
      }
      document.documentElement.dataset.fbTheme = theme;
    }, [theme]);
    const flashAutosave = q2((status2) => {
      setAutosaveStatus(status2);
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
      if (status2 === "saved") {
        autosaveTimer.current = setTimeout(() => setAutosaveStatus("ready"), 1700);
      }
    }, []);
    const refreshBots = q2(
      async (announce) => {
        setBotsLoading(true);
        try {
          const result = await request("bots.list");
          setBots(result.bots);
          setBotsError(result.error ?? null);
          if (announce) {
            if (result.error) showToast(tr("botsLoadFailed", { error: result.error }), "danger");
            else showToast(tr("botsRefreshDone", { count: result.bots.length }), "success");
          }
        } catch (error) {
          const message = describeError(error, tr("openFailed"));
          setBotsError(message);
          if (announce) showToast(message, "danger");
        } finally {
          setBotsLoading(false);
        }
      },
      [showToast, tr]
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
          setAuthMethod(chosen?.appId.trim() ? "configured" : "unset");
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
          setAuthMethod("qr");
          setSetupError(null);
          showToast(tr("qrAuthorizedToast"), "success");
          void applyQrSuccess(event.profileId, event.appId);
        })
      ];
      return () => {
        for (const subscription of subscriptions) subscription.dispose();
      };
    }, [applyQrSuccess, mergeFromServer, showToast, tr]);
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
        const profileId = options.targetProfileId ?? activeIdRef.current;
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
              options.onFailure?.(tr("targetMissing"));
              return false;
            }
            const built = build(savedProfile);
            if (!built) {
              release();
              return false;
            }
            setAutosaveStatus("saving");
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
              const message = saved.error ?? tr("saveFailed");
              flashAutosave("error");
              options.onFailure?.(message);
              return false;
            }
            await refreshConfig();
            await refreshStatus();
            flashAutosave("saved");
            if (options.successToast) showToast(options.successToast, "success");
            options.onSuccess?.();
            return true;
          } catch (error) {
            release();
            flashAutosave("error");
            options.onFailure?.(describeError(error, tr("saveFailed")));
            return false;
          }
        });
      },
      [flashAutosave, refreshConfig, refreshStatus, releasePending, runExclusive, showToast, tr]
    );
    const autoSave = q2(
      (patch) => {
        const profileId = activeIdRef.current;
        const keys = Object.keys(patch).filter(isDiscreteDraftKey);
        pendingDiscreteRef.current.retain(profileId, keys);
        commitDraft({ ...draftRef.current, ...patch });
        setSettingsError(null);
        void enqueueSave((saved) => buildDiscreteSaveInput(saved, patch), {
          successToast: tr("autoSavedToast"),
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
      [commitDraft, enqueueSave, showToast, tr]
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
        groupRecentContextOverrides: draftRef.current.groupRecentContextOverrides,
        groupReadOnlyAllowlist: draftRef.current.groupReadOnlyAllowlist,
        asyncWaitNoticeDm: draftRef.current.asyncWaitNoticeDm,
        asyncWaitNoticeGroup: draftRef.current.asyncWaitNoticeGroup,
        asyncReplyTitleCustom: draftRef.current.asyncReplyTitleCustom
      };
      return enqueueSave(
        (saved) => buildTextSaveInput(saved, { ...draftFromConfig(saved), ...text }),
        {
          successToast: tr("savedToast"),
          changedFields: [
            "dmAllowlist",
            "groupAllowlist",
            "groupSenderAllowlist",
            "groupRecentContextOverrides",
            "groupReadOnlyAllowlist",
            "asyncWaitNoticeDm",
            "asyncWaitNoticeGroup",
            "asyncReplyTitleCustom"
          ],
          onFailure: (message) => setSettingsError(message)
        }
      ).finally(() => {
        savingTextRef.current = false;
        setSavingText(false);
      });
    }, [enqueueSave, tr]);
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
          successToast: tr("auditAllowToast"),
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
      [commitDraft, enqueueSave, showToast, tr]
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
            showToast(result.error ?? tr("auditIgnoreFailed"), "danger");
            return;
          }
          await refreshStatus();
          showToast(tr("auditIgnoreToast"), "success");
        } catch (error) {
          showToast(describeError(error), "danger");
        }
      },
      [refreshStatus, showToast, tr]
    );
    const clearRefused = q2(async () => {
      try {
        const result = await request(
          "refused.clear",
          activeIdRef.current ? { profileId: activeIdRef.current } : {}
        );
        if (!result.ok) {
          showToast(result.error ?? tr("auditClearFailed"), "danger");
          return;
        }
        await refreshStatus();
        showToast(tr("auditClearToast"), "success");
      } catch (error) {
        showToast(describeError(error, tr("auditClearFailed")), "danger");
      }
    }, [refreshStatus, showToast, tr]);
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
          dispatchQr({ type: "failed", error: result.error ?? tr("qrStartFailed") });
        }
      } catch (error) {
        dispatchQr({ type: "failed", error: describeError(error, tr("qrStartFailed")) });
      }
    }, [qrDomain, tr]);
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
          showToast(tr("authUrlRejected"), "danger");
          return;
        }
        void (async () => {
          try {
            const opened = await openExternal(url);
            if (!opened) showToast(tr("browserNotOpened"), "info");
          } catch (error) {
            showToast(describeError(error, tr("openFailed")), "danger");
          }
        })();
      },
      [showToast, tr]
    );
    const saveSecret = q2(async () => {
      const value = secretInput.trim();
      if (!value) {
        setSetupError(tr("secretNeedValue"));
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
          setSetupError(result.error ?? tr("secretSaveFailed"));
          return;
        }
        profileRef.current = { ...profileRef.current, hasSecret: true };
        await refreshConfig();
        setSecretInput("");
        showToast(tr("secretSavedToast"), "success");
        await refreshStatus();
      } catch (error) {
        setSetupError(describeError(error, tr("secretSaveFailed")));
      } finally {
        setSecretBusy(false);
      }
    }, [refreshConfig, refreshStatus, secretInput, showToast, tr]);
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
          const message = result.error ?? tr("secretClearFailed");
          if (view === "setup") setSetupError(message);
          else setSettingsError(message);
          return;
        }
        profileRef.current = { ...profileRef.current, hasSecret: false };
        await refreshConfig();
        setConfirmClear(false);
        showToast(tr("secretClearedToast"), "success");
        await refreshStatus();
      } catch (error) {
        const message = describeError(error, tr("secretClearFailed"));
        if (view === "setup") setSetupError(message);
        else setSettingsError(message);
      } finally {
        setBusy(false);
      }
    }, [refreshConfig, refreshStatus, showToast, tr, view]);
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
          setSetupError(saved.error ?? tr("saveFailed"));
          return;
        }
        await refreshConfig();
        setAddingApp(false);
        setAuthMethod("manual");
        setView("settings");
        setSettingsTab("overview");
        showToast(tr("setupSavedToast"), "success");
      } catch (error) {
        setSetupError(describeError(error, tr("saveFailed")));
      } finally {
        setBusy(false);
      }
    }, [refreshConfig, showToast, tr]);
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
            setSettingsError(saved.error ?? tr("saveFailed"));
            return false;
          }
          await refreshConfig();
          const result = await request("bridge.connect", profileId ? { profileId } : void 0);
          if (!result.ok) {
            setSettingsError(result.error ?? tr("connectFailed"));
            showToast(result.error ?? tr("connectFailed"), "danger");
            return false;
          }
          showToast(tr("connectStarted"), "success");
          await refreshStatus();
          return true;
        });
      } catch (error) {
        const message = describeError(error, tr("connectFailed"));
        setSettingsError(message);
        showToast(message, "danger");
        return false;
      } finally {
        connectBusyRef.current = false;
        setBusy(false);
      }
    }, [refreshConfig, refreshStatus, runExclusive, showToast, tr]);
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
          setSettingsError(result.error ?? tr("disconnectFailed"));
          showToast(result.error ?? tr("disconnectFailed"), "danger");
        } else {
          showToast(tr("disconnectSuccess"), "success");
        }
        await refreshStatus();
      } catch (error) {
        const message = describeError(error, tr("disconnectFailed"));
        setSettingsError(message);
        showToast(message, "danger");
      } finally {
        setBusy(false);
      }
    }, [refreshStatus, showToast, tr]);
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
            showToast(result.error ?? tr("addAppFailed"), "danger");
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
        showToast(describeError(error, tr("addAppFailed")), "danger");
      } finally {
        setBusy(false);
      }
    }, [resetFromServer, runExclusive, showToast, tr]);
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
            showToast(result.error ?? tr("deleteFailed"), "danger");
            return;
          }
          setPendingDelete(null);
          const next = result.config ?? await request("config.get");
          const chosen = resetFromServer(next, null);
          if (chosen) setView(decideView(chosen));
          await refreshStatus();
          if (result.warning) showToast(result.warning, "danger");
          else showToast(tr("deleteDone"), "success");
        });
      } catch (error) {
        showToast(describeError(error, tr("deleteFailed")), "danger");
      } finally {
        setBusy(false);
      }
    }, [pendingDelete, refreshStatus, resetFromServer, runExclusive, showToast, tr, view]);
    const confirmForceDelete = q2(async () => {
      const target = pendingForceDelete;
      if (!target) return;
      setBusy(true);
      try {
        await runExclusive(async () => {
          const result = await request("profile.delete", { profileId: target.id });
          if (!result.ok) {
            showToast(result.error ?? tr("deleteFailed"), "danger");
            return;
          }
          setPendingForceDelete(null);
          const next = result.config ?? await request("config.get");
          const chosen = resetFromServer(next, null);
          if (chosen) setView(decideView(chosen));
          await refreshStatus();
          if (result.warning) showToast(result.warning, "danger");
          else showToast(tr("deleteDone"), "success");
        });
      } catch (error) {
        showToast(describeError(error, tr("deleteFailed")), "danger");
      } finally {
        setBusy(false);
      }
    }, [pendingForceDelete, refreshStatus, resetFromServer, runExclusive, showToast, tr]);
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
        showToast(describeError(error, tr("cleanupFailed")), "danger");
      } finally {
        setBusy(false);
      }
    }, [refreshStatus, resetFromServer, runExclusive, showToast, tr]);
    const exportBackup = q2(async () => {
      try {
        const result = await request("backup.export");
        if (!result.ok || !result.json) {
          showToast(result.error ?? tr("exportFailed"), "danger");
          return;
        }
        const filename = result.filename ?? "feishu-bridge-backup.json";
        if (downloadText(result.json, filename)) {
          showToast(tr("exportDone"), "success");
          return;
        }
        if (await copyText2(result.json)) {
          showToast(tr("exportCopied"), "success");
          return;
        }
        setBackupText(result.json);
        showToast(tr("exportManual"), "info");
      } catch (error) {
        showToast(describeError(error, tr("exportFailed")), "danger");
      }
    }, [showToast, tr]);
    const previewImport = q2(
      async (json) => {
        try {
          const result = await request("backup.import", { json, dryRun: true });
          if (!result.ok || !result.preview) {
            showToast(result.error ?? tr("importPreviewFailed"), "danger");
            return;
          }
          setPendingImport({ json, preview: result.preview });
        } catch (error) {
          showToast(describeError(error, tr("importPreviewFailed")), "danger");
        }
      },
      [showToast, tr]
    );
    const confirmImport = q2(async () => {
      const pending = pendingImport;
      if (!pending) return;
      setBusy(true);
      try {
        await runExclusive(async () => {
          const result = await request("backup.import", { json: pending.json });
          if (!result.ok) {
            showToast(result.error ?? tr("importFailed"), "danger");
            return;
          }
          setPendingImport(null);
          const next = result.config ?? await request("config.get");
          resetFromServer(next, activeIdRef.current);
          await refreshStatus();
          showToast(
            tr("importDone", {
              updated: result.preview?.updated ?? 0,
              added: result.preview?.added ?? 0
            }),
            "success"
          );
        });
      } catch (error) {
        showToast(describeError(error, tr("importFailed")), "danger");
      } finally {
        setBusy(false);
      }
    }, [pendingImport, refreshStatus, resetFromServer, runExclusive, showToast, tr]);
    const toggleProfileEnabled = q2(
      (target, enabled) => {
        if (target.enabled === enabled) return;
        if (target.id === activeIdRef.current) {
          autoSave({ enabled });
          return;
        }
        const profileId = target.id;
        pendingDiscreteRef.current.retain(profileId, ["enabled"]);
        setSettingsError(null);
        void enqueueSave((saved) => buildDiscreteSaveInput(saved, { enabled }), {
          targetProfileId: profileId,
          successToast: tr("autoSavedToast"),
          pendingKeys: ["enabled"],
          changedFields: ["enabled"],
          onFailure: (message) => {
            if (activeIdRef.current === profileId) {
              const current = saveTargetProfile(configRef.current, profileId);
              if (current) {
                commitDraft(
                  rollbackDiscreteDraft(draftRef.current, { enabled }, current, ["enabled"])
                );
              }
            }
            showToast(message, "danger");
          }
        });
      },
      [autoSave, commitDraft, enqueueSave, showToast, tr]
    );
    const refreshAvatar = q2(
      async (profileId) => {
        if (avatarBusy) return;
        const targetId = profileId ?? activeIdRef.current;
        setAvatarBusy(true);
        try {
          const result = await request(
            "avatar.refresh",
            targetId ? { profileId: targetId } : void 0
          );
          if (!result.ok) {
            showToast(result.error ?? tr("avatarRefreshFailed"), "danger");
            return;
          }
          const safe = safeAvatarDataUri(result.avatarDataUri);
          if (!safe && !result.botDisplayName) {
            showToast(tr("avatarRefreshEmpty"), "info");
            return;
          }
          await refreshStatus();
          showToast(tr("avatarRefreshed"), "success");
        } catch (error) {
          showToast(describeError(error, tr("avatarRefreshFailed")), "danger");
        } finally {
          setAvatarBusy(false);
        }
      },
      [avatarBusy, refreshStatus, showToast, tr]
    );
    const onSecretChanged = q2(async () => {
      await refreshConfig();
      await refreshStatus();
    }, [refreshConfig, refreshStatus]);
    const avatarFor = q2(
      (app) => {
        const row = statusForProfile(status, app.id);
        return safeAvatarDataUri(row?.avatarDataUri);
      },
      [status]
    );
    const statusFor = q2(
      (profileId) => statusForProfile(status, profileId),
      [status]
    );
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
    const topbarState = /* @__PURE__ */ u3(StatusPill, { tone: CONNECTION_TONE[state], dot: true, children: tr(CONNECTION_KEYS2[state] ?? "connDisconnected") });
    const leaveLabels = leaveModalLabels(pendingLeave, connected, textDirtyGroups, tr);
    const autosaveForView = textDirty && autosaveStatus === "ready" ? "dirty" : autosaveStatus;
    const currentProfile = profile ?? EMPTY_PROFILE;
    const showConsole = view === "settings" && !loading && !loadError;
    const listSep = lang === "zh" ? "\u3001" : ", ";
    return /* @__PURE__ */ u3("div", { class: `app theme-${theme} view-${view}`, children: [
      showConsole ? /* @__PURE__ */ u3(
        Console,
        {
          tr,
          lang,
          config: currentProfile,
          profileStatus,
          profiles,
          status,
          draft,
          onDraftChange: patchDraft,
          onAutoSave: autoSave,
          textDirty,
          textDirtyGroups,
          savingText,
          onRevertText: revertText,
          onSaveText: saveText,
          bots,
          botsError,
          botsLoading,
          tab: settingsTab,
          onTab: setSettingsTab,
          busy,
          busyAny,
          authMethod,
          error: settingsError,
          autosaveStatus: autosaveForView,
          theme,
          onTheme: setTheme,
          onToggleLanguage: () => setLang((current) => current === "zh" ? "en" : "zh"),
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
          onPreviewImport: (json) => void previewImport(json),
          onSwitchProfile: requestSwitch,
          onAddApp: requestAdd,
          onCleanupBlank: () => setConfirmCleanup(true),
          removableBlankCount,
          onToggleProfileEnabled: toggleProfileEnabled,
          onRefreshAvatar: (profileId) => void refreshAvatar(profileId),
          avatarBusy,
          avatarFor,
          statusFor,
          onSecretChanged,
          notify: showToast
        }
      ) : /* @__PURE__ */ u3(S, { children: [
        /* @__PURE__ */ u3("header", { class: "topbar", children: [
          /* @__PURE__ */ u3("div", { class: "brand", children: [
            /* @__PURE__ */ u3("span", { class: "brand-icon", children: /* @__PURE__ */ u3(BrandMark, {}) }),
            /* @__PURE__ */ u3("span", { class: "brand-name", children: tr("brandTitle") })
          ] }),
          /* @__PURE__ */ u3("div", { class: "topbar-actions", children: [
            /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "tool-btn",
                title: tr("langSwitchTitle"),
                "aria-label": tr("langSwitchTitle"),
                onClick: () => setLang((current) => current === "zh" ? "en" : "zh"),
                children: tr("langSwitch")
              }
            ),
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
                children: tr("backToSettings")
              }
            ) : null,
            addingApp ? /* @__PURE__ */ u3(
              "button",
              {
                type: "button",
                class: "btn btn-sm",
                disabled: busyAny,
                onClick: () => void cancelAddApp(),
                children: tr("cancelAdd")
              }
            ) : /* @__PURE__ */ u3("button", { type: "button", class: "btn btn-sm", disabled: busyAny, onClick: requestAdd, children: tr("topbarAdd") }),
            topbarState
          ] })
        ] }),
        profiles.length >= 2 && !loading && !loadError ? /* @__PURE__ */ u3("nav", { class: "app-switcher", "aria-label": tr("appSwitcherAria"), children: [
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
                  /* @__PURE__ */ u3("span", { class: "app-chip-state", children: blank ? tr("appUnconfigured") : tr(CONNECTION_KEYS2[appState] ?? "connDisconnected") })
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
              children: tr("cleanupBlank", { count: removableBlankCount })
            }
          ) : null
        ] }) : null,
        /* @__PURE__ */ u3("main", { class: "content", children: loading ? /* @__PURE__ */ u3("div", { class: "stack", children: [
          /* @__PURE__ */ u3(Skeleton, { width: "46%", height: "26px" }),
          /* @__PURE__ */ u3(Skeleton, { width: "100%", height: "92px" }),
          /* @__PURE__ */ u3(Skeleton, { width: "100%", height: "180px" }),
          /* @__PURE__ */ u3(Skeleton, { width: "82%", height: "120px" })
        ] }) : loadError ? /* @__PURE__ */ u3(Alert, { children: loadError }) : /* @__PURE__ */ u3(
          Setup,
          {
            tr,
            config: currentProfile,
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
        ) })
      ] }),
      pendingLeave ? /* @__PURE__ */ u3(
        Modal,
        {
          title: leaveLabels.title,
          cancelLabel: tr("cancel"),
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
          title: tr("deleteTitle", { name: profileLabel(pendingDelete) }),
          cancelLabel: tr("cancel"),
          confirmLabel: busy ? tr("deleting") : tr("deleteBtn"),
          danger: true,
          busy,
          onCancel: () => setPendingDelete(null),
          onConfirm: () => void confirmDelete(),
          children: view === "setup" ? tr("deleteSetupBody") : tr("deleteSettingsBody")
        }
      ) : null,
      pendingForceDelete ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("forceDeleteTitle", { name: profileLabel(pendingForceDelete) }),
          cancelLabel: tr("cancel"),
          confirmLabel: busy ? tr("deleting") : tr("forceDeleteConfirm"),
          danger: true,
          busy,
          onCancel: () => setPendingForceDelete(null),
          onConfirm: () => void confirmForceDelete(),
          children: tr("forceDeleteBody")
        }
      ) : null,
      pendingImport ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("importTitle"),
          cancelLabel: tr("cancel"),
          confirmLabel: busy ? tr("importing") : tr("importBtn"),
          busy,
          onCancel: () => setPendingImport(null),
          onConfirm: () => void confirmImport(),
          children: [
            /* @__PURE__ */ u3("p", { class: "body-text", children: tr("importBody", {
              updated: pendingImport.preview.updated,
              added: pendingImport.preview.added
            }) }),
            pendingImport.preview.updatedNames.length > 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("importUpdated", { names: pendingImport.preview.updatedNames.join(listSep) }) }) : null,
            pendingImport.preview.addedNames.length > 0 ? /* @__PURE__ */ u3("p", { class: "field-hint", children: tr("importAdded", { names: pendingImport.preview.addedNames.join(listSep) }) }) : null
          ]
        }
      ) : null,
      confirmCleanup ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("cleanupTitle", { count: removableBlankCount }),
          cancelLabel: tr("cancel"),
          confirmLabel: busy ? tr("cleaning") : tr("cleanupBtn"),
          danger: true,
          busy,
          onCancel: () => setConfirmCleanup(false),
          onConfirm: () => void cleanupBlankProfiles(),
          children: tr("cleanupBody")
        }
      ) : null,
      confirmClear ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("clearSecretTitle"),
          cancelLabel: tr("cancel"),
          confirmLabel: busy ? tr("clearing") : tr("clearBtn"),
          danger: true,
          busy,
          onCancel: () => setConfirmClear(false),
          onConfirm: () => void clearSecret(),
          children: tr("clearSecretBody")
        }
      ) : null,
      backupText ? /* @__PURE__ */ u3(
        Modal,
        {
          title: tr("exportManualTitle"),
          cancelLabel: tr("close"),
          confirmLabel: tr("close"),
          busy: false,
          onCancel: () => setBackupText(null),
          onConfirm: () => setBackupText(null),
          children: /* @__PURE__ */ u3("textarea", { class: "textarea url-box", readOnly: true, rows: 8, value: backupText })
        }
      ) : null,
      toast ? /* @__PURE__ */ u3(Toast, { text: toast.text, tone: toast.tone, lifted: showConsole && textDirty }) : null
    ] });
  }
  function nextProfile(config, id) {
    return config.apps.find((app) => app.id === id) ?? config.apps[0] ?? EMPTY_PROFILE;
  }
  function leaveModalLabels(pending, connected, dirtyCount, tr) {
    const body = tr("modalLeaveBody", { count: dirtyCount });
    const title = tr("modalLeaveTitle");
    if (pending?.kind === "switch") {
      return {
        title,
        confirm: tr("leaveSwitchSave"),
        secondary: tr("leaveSwitchDiscard"),
        body
      };
    }
    if (pending?.kind === "remove") {
      return {
        title,
        confirm: tr("leaveRemoveSave"),
        secondary: tr("leaveRemoveDiscard"),
        body
      };
    }
    if (pending?.kind === "add") {
      return {
        title,
        confirm: tr("leaveAddSave"),
        secondary: tr("leaveAddDiscard"),
        body
      };
    }
    return {
      title,
      confirm: pending?.kind === "action" && pending.intent === "connect" && connected ? tr("leaveActionReconnectSave") : tr("leaveActionSave"),
      secondary: tr("leaveActionDiscard"),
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
