// The app's own packages/design, bundled unchanged from develop at 5c76e05. fast-png is MIT.
var DESIGN = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all) __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if ((from && typeof from === "object") || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, {
            get: () => from[key],
            enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable,
          });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // light-entry.ts
  var light_entry_exports = {};
  __export(light_entry_exports, {
    basePalette: () => basePalette,
    colorVariables: () => colorVariables,
    lightFromCover: () => lightFromCover,
    luminance: () => luminance,
    pngAddress: () => pngAddress,
    readable: () => readable,
    toHex: () => toHex,
    toOklab: () => toOklab,
    toRgb: () => toRgb,
  });

  // node_modules/fflate/esm/browser.js
  var u8 = Uint8Array;
  var u16 = Uint16Array;
  var i32 = Int32Array;
  var fleb = new u8([
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
    /* unused */
    0, 0,
    /* impossible */
    0,
  ]);
  var fdeb = new u8([
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
    13,
    /* unused */
    0, 0,
  ]);
  var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
  var freb = function (eb, start) {
    var b = new u16(31);
    for (var i2 = 0; i2 < 31; ++i2) {
      b[i2] = start += 1 << eb[i2 - 1];
    }
    var r = new i32(b[30]);
    for (var i2 = 1; i2 < 30; ++i2) {
      for (var j = b[i2]; j < b[i2 + 1]; ++j) {
        r[j] = ((j - b[i2]) << 5) | i2;
      }
    }
    return { b, r };
  };
  var _a = freb(fleb, 2);
  var fl = _a.b;
  var revfl = _a.r;
  ((fl[28] = 258), (revfl[258] = 28));
  var _b = freb(fdeb, 0);
  var fd = _b.b;
  var revfd = _b.r;
  var rev = new u16(32768);
  for (i = 0; i < 32768; ++i) {
    x = ((i & 43690) >> 1) | ((i & 21845) << 1);
    x = ((x & 52428) >> 2) | ((x & 13107) << 2);
    x = ((x & 61680) >> 4) | ((x & 3855) << 4);
    rev[i] = (((x & 65280) >> 8) | ((x & 255) << 8)) >> 1;
  }
  var x;
  var i;
  var hMap = function (cd, mb, r) {
    var s = cd.length;
    var i2 = 0;
    var l = new u16(mb);
    for (; i2 < s; ++i2) {
      if (cd[i2]) ++l[cd[i2] - 1];
    }
    var le = new u16(mb);
    for (i2 = 1; i2 < mb; ++i2) {
      le[i2] = (le[i2 - 1] + l[i2 - 1]) << 1;
    }
    var co;
    if (r) {
      co = new u16(1 << mb);
      var rvb = 15 - mb;
      for (i2 = 0; i2 < s; ++i2) {
        if (cd[i2]) {
          var sv = (i2 << 4) | cd[i2];
          var r_1 = mb - cd[i2];
          var v = le[cd[i2] - 1]++ << r_1;
          for (var m = v | ((1 << r_1) - 1); v <= m; ++v) {
            co[rev[v] >> rvb] = sv;
          }
        }
      }
    } else {
      co = new u16(s);
      for (i2 = 0; i2 < s; ++i2) {
        if (cd[i2]) {
          co[i2] = rev[le[cd[i2] - 1]++] >> (15 - cd[i2]);
        }
      }
    }
    return co;
  };
  var flt = new u8(288);
  for (i = 0; i < 144; ++i) flt[i] = 8;
  var i;
  for (i = 144; i < 256; ++i) flt[i] = 9;
  var i;
  for (i = 256; i < 280; ++i) flt[i] = 7;
  var i;
  for (i = 280; i < 288; ++i) flt[i] = 8;
  var i;
  var fdt = new u8(32);
  for (i = 0; i < 32; ++i) fdt[i] = 5;
  var i;
  var flm = /* @__PURE__ */ hMap(flt, 9, 0);
  var fdm = /* @__PURE__ */ hMap(fdt, 5, 0);
  var shft = function (p) {
    return ((p + 7) / 8) | 0;
  };
  var slc = function (v, s, e) {
    if (s == null || s < 0) s = 0;
    if (e == null || e > v.length) e = v.length;
    return new u8(v.subarray(s, e));
  };
  var wbits = function (d, p, v) {
    v <<= p & 7;
    var o = (p / 8) | 0;
    d[o] |= v;
    d[o + 1] |= v >> 8;
  };
  var wbits16 = function (d, p, v) {
    v <<= p & 7;
    var o = (p / 8) | 0;
    d[o] |= v;
    d[o + 1] |= v >> 8;
    d[o + 2] |= v >> 16;
  };
  var hTree = function (d, mb) {
    var t = [];
    for (var i2 = 0; i2 < d.length; ++i2) {
      if (d[i2]) t.push({ s: i2, f: d[i2] });
    }
    var s = t.length;
    var t2 = t.slice();
    if (s <= 1) {
      var c = s && t[0].s;
      var v = new u8(c + 1);
      v[c] = 1;
      return { t: v, l: 1 };
    }
    t.sort(function (a, b) {
      return a.f - b.f;
    });
    t.push({ s: -1, f: 25001 });
    var l = t[0],
      r = t[1],
      i0 = 0,
      i1 = 1,
      i22 = 2;
    t[0] = { s: -1, f: l.f + r.f, l, r };
    while (i1 != s - 1) {
      l = t[t[i0].f < t[i22].f ? i0++ : i22++];
      r = t[i0 != i1 && t[i0].f < t[i22].f ? i0++ : i22++];
      t[i1++] = { s: -1, f: l.f + r.f, l, r };
    }
    var maxSym = t2[0].s;
    for (var i2 = 1; i2 < s; ++i2) {
      if (t2[i2].s > maxSym) maxSym = t2[i2].s;
    }
    var tr = new u16(maxSym + 1);
    var mbt = ln(t[i1 - 1], tr, 0);
    if (mbt > mb) {
      var i2 = 0,
        dt = 0;
      var lft = mbt - mb,
        cst = 1 << lft;
      t2.sort(function (a, b) {
        return tr[b.s] - tr[a.s] || a.f - b.f;
      });
      for (; i2 < s; ++i2) {
        var i2_1 = t2[i2].s;
        if (tr[i2_1] > mb) {
          dt += cst - (1 << (mbt - tr[i2_1]));
          tr[i2_1] = mb;
        } else break;
      }
      dt >>= lft;
      while (dt > 0) {
        var i2_2 = t2[i2].s;
        if (tr[i2_2] < mb) dt -= 1 << (mb - tr[i2_2]++ - 1);
        else ++i2;
      }
      for (; i2 >= 0 && dt; --i2) {
        var i2_3 = t2[i2].s;
        if (tr[i2_3] == mb) {
          --tr[i2_3];
          ++dt;
        }
      }
      mbt = mb;
    }
    return { t: new u8(tr), l: mbt };
  };
  var ln = function (n, l, d) {
    return n.s == -1 ? Math.max(ln(n.l, l, d + 1), ln(n.r, l, d + 1)) : (l[n.s] = d);
  };
  var lc = function (c) {
    var s = c.length;
    while (s && !c[--s]);
    var cl = new u16(++s);
    var cli = 0,
      cln = c[0],
      cls = 1;
    var w = function (v) {
      cl[cli++] = v;
    };
    for (var i2 = 1; i2 <= s; ++i2) {
      if (c[i2] == cln && i2 != s) ++cls;
      else {
        if (!cln && cls > 2) {
          for (; cls > 138; cls -= 138) w(32754);
          if (cls > 2) {
            w(cls > 10 ? ((cls - 11) << 5) | 28690 : ((cls - 3) << 5) | 12305);
            cls = 0;
          }
        } else if (cls > 3) {
          (w(cln), --cls);
          for (; cls > 6; cls -= 6) w(8304);
          if (cls > 2) (w(((cls - 3) << 5) | 8208), (cls = 0));
        }
        while (cls--) w(cln);
        cls = 1;
        cln = c[i2];
      }
    }
    return { c: cl.subarray(0, cli), n: s };
  };
  var clen = function (cf, cl) {
    var l = 0;
    for (var i2 = 0; i2 < cl.length; ++i2) l += cf[i2] * cl[i2];
    return l;
  };
  var wfblk = function (out, pos, dat) {
    var s = dat.length;
    var o = shft(pos + 2);
    out[o] = s;
    out[o + 1] = s >> 8;
    out[o + 2] = out[o] ^ 255;
    out[o + 3] = out[o + 1] ^ 255;
    for (var i2 = 0; i2 < s; ++i2) out[o + i2 + 4] = dat[i2];
    return (o + 4 + s) * 8;
  };
  var wblk = function (dat, out, final, syms, lf, df, eb, li, bs, bl, p) {
    wbits(out, p++, final);
    ++lf[256];
    var _a2 = hTree(lf, 15),
      dlt = _a2.t,
      mlb = _a2.l;
    var _b2 = hTree(df, 15),
      ddt = _b2.t,
      mdb = _b2.l;
    var _c = lc(dlt),
      lclt = _c.c,
      nlc = _c.n;
    var _d = lc(ddt),
      lcdt = _d.c,
      ndc = _d.n;
    var lcfreq = new u16(19);
    for (var i2 = 0; i2 < lclt.length; ++i2) ++lcfreq[lclt[i2] & 31];
    for (var i2 = 0; i2 < lcdt.length; ++i2) ++lcfreq[lcdt[i2] & 31];
    var _e = hTree(lcfreq, 7),
      lct = _e.t,
      mlcb = _e.l;
    var nlcc = 19;
    for (; nlcc > 4 && !lct[clim[nlcc - 1]]; --nlcc);
    var flen = (bl + 5) << 3;
    var ftlen = clen(lf, flt) + clen(df, fdt) + eb;
    var dtlen =
      clen(lf, dlt) +
      clen(df, ddt) +
      eb +
      14 +
      3 * nlcc +
      clen(lcfreq, lct) +
      2 * lcfreq[16] +
      3 * lcfreq[17] +
      7 * lcfreq[18];
    if (bs >= 0 && flen <= ftlen && flen <= dtlen) return wfblk(out, p, dat.subarray(bs, bs + bl));
    var lm, ll, dm, dl;
    (wbits(out, p, 1 + (dtlen < ftlen)), (p += 2));
    if (dtlen < ftlen) {
      ((lm = hMap(dlt, mlb, 0)), (ll = dlt), (dm = hMap(ddt, mdb, 0)), (dl = ddt));
      var llm = hMap(lct, mlcb, 0);
      wbits(out, p, nlc - 257);
      wbits(out, p + 5, ndc - 1);
      wbits(out, p + 10, nlcc - 4);
      p += 14;
      for (var i2 = 0; i2 < nlcc; ++i2) wbits(out, p + 3 * i2, lct[clim[i2]]);
      p += 3 * nlcc;
      var lcts = [lclt, lcdt];
      for (var it = 0; it < 2; ++it) {
        var clct = lcts[it];
        for (var i2 = 0; i2 < clct.length; ++i2) {
          var len = clct[i2] & 31;
          (wbits(out, p, llm[len]), (p += lct[len]));
          if (len > 15) (wbits(out, p, (clct[i2] >> 5) & 127), (p += clct[i2] >> 12));
        }
      }
    } else {
      ((lm = flm), (ll = flt), (dm = fdm), (dl = fdt));
    }
    for (var i2 = 0; i2 < li; ++i2) {
      var sym = syms[i2];
      if (sym > 255) {
        var len = (sym >> 18) & 31;
        (wbits16(out, p, lm[len + 257]), (p += ll[len + 257]));
        if (len > 7) (wbits(out, p, (sym >> 23) & 31), (p += fleb[len]));
        var dst = sym & 31;
        (wbits16(out, p, dm[dst]), (p += dl[dst]));
        if (dst > 3) (wbits16(out, p, (sym >> 5) & 8191), (p += fdeb[dst]));
      } else {
        (wbits16(out, p, lm[sym]), (p += ll[sym]));
      }
    }
    wbits16(out, p, lm[256]);
    return p + ll[256];
  };
  var deo = /* @__PURE__ */ new i32([
    65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632,
  ]);
  var et = /* @__PURE__ */ new u8(0);
  var dflt = function (dat, lvl, plvl, pre, post, st) {
    var s = st.z == null ? dat.length : st.z;
    var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7e3)) + post);
    var w = o.subarray(pre, o.length - post);
    var lst = st.l;
    var pos = (st.r || 0) & 7,
      wi = st.w || 0;
    if (lvl) {
      if (pos) w[0] = st.r >> 3;
      var opt = deo[lvl - 1];
      var n = opt >> 13,
        c = opt & 8191;
      var msk_1 = (1 << plvl) - 1;
      var prev = st.p || new u16(32768),
        head = st.h || new u16(msk_1 + 1);
      var bs1_1 = Math.ceil(plvl / 3),
        bs2_1 = 2 * bs1_1;
      var hsh = function (i3) {
        return (dat[i3] ^ (dat[i3 + 1] << bs1_1) ^ (dat[i3 + 2] << bs2_1)) & msk_1;
      };
      var syms = new i32(25e3);
      var lf = new u16(288),
        df = new u16(32);
      var lc_1 = 0,
        eb = 0,
        i2 = st.i || 0,
        li = 0,
        bs = wi;
      for (; i2 + 2 < s; ++i2) {
        var hv = hsh(i2);
        var imod = i2 & 32767,
          pimod = head[hv];
        prev[imod] = pimod;
        head[hv] = imod;
        if (wi <= i2) {
          var rem = s - i2;
          if ((lc_1 > 7e3 || li > 24576) && (rem > 423 || !lst)) {
            pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i2 - bs, pos);
            ((li = lc_1 = eb = 0), (bs = i2));
            for (var j = 0; j < 286; ++j) lf[j] = 0;
            for (var j = 0; j < 30; ++j) df[j] = 0;
          }
          var l = 2,
            d = 0,
            ch_1 = c,
            dif = (imod - pimod) & 32767;
          if (rem > 2 && hv == hsh(i2 - dif)) {
            var maxn = Math.min(n, rem) - 1;
            var maxd = Math.min(32767, i2);
            var ml = Math.min(258, rem);
            while (dif <= maxd && --ch_1 && imod != pimod) {
              if (dat[i2 + l] == dat[i2 + l - dif]) {
                var nl = 0;
                for (; nl < ml && dat[i2 + nl] == dat[i2 + nl - dif]; ++nl);
                if (nl > l) {
                  ((l = nl), (d = dif));
                  if (nl > maxn) break;
                  var mmd = Math.min(dif, nl - 2);
                  var md = 0;
                  for (var j = 0; j < mmd; ++j) {
                    var ti = (i2 - dif + j) & 32767;
                    var pti = prev[ti];
                    var cd = (ti - pti) & 32767;
                    if (cd > md) ((md = cd), (pimod = ti));
                  }
                }
              }
              ((imod = pimod), (pimod = prev[imod]));
              dif += (imod - pimod) & 32767;
            }
          }
          if (d) {
            syms[li++] = 268435456 | (revfl[l] << 18) | revfd[d];
            var lin = revfl[l] & 31,
              din = revfd[d] & 31;
            eb += fleb[lin] + fdeb[din];
            ++lf[257 + lin];
            ++df[din];
            wi = i2 + l;
            ++lc_1;
          } else {
            syms[li++] = dat[i2];
            ++lf[dat[i2]];
          }
        }
      }
      for (i2 = Math.max(i2, wi); i2 < s; ++i2) {
        syms[li++] = dat[i2];
        ++lf[dat[i2]];
      }
      pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i2 - bs, pos);
      if (!lst) {
        st.r = (pos & 7) | (w[(pos / 8) | 0] << 3);
        pos -= 7;
        ((st.h = head), (st.p = prev), (st.i = i2));
      }
    } else {
      var z = Math.max(s, wi + lst);
      for (var i2 = wi; i2 < z; i2 += 65535) {
        var e = i2 + 65535;
        if (e >= s) {
          w[(pos / 8) | 0] = lst;
          e = s;
        }
        pos = wfblk(w, pos + 1, dat.subarray(i2, e));
      }
      st.i = s;
    }
    return slc(o, 0, pre + shft(pos) + post);
  };
  var adler = function () {
    var a = 1,
      b = 0;
    return {
      p: function (d) {
        var n = a,
          m = b;
        var l = d.length | 0;
        for (var i2 = 0; i2 != l;) {
          var e = Math.min(i2 + 2655, l);
          for (; i2 < e; ++i2) m += n += d[i2];
          ((n = (n & 65535) + 15 * (n >> 16)), (m = (m & 65535) + 15 * (m >> 16)));
        }
        ((a = n), (b = m));
      },
      d: function () {
        ((a %= 65521), (b %= 65521));
        return ((a & 255) << 24) | ((a & 65280) << 8) | ((b & 255) << 8) | (b >> 8);
      },
    };
  };
  var dopt = function (dat, opt, pre, post, st) {
    if (!st) {
      st = { l: 1 };
      if (opt.dictionary) {
        var dict = opt.dictionary.subarray(-32768);
        var newDat = new u8(dict.length + dat.length);
        newDat.set(dict);
        newDat.set(dat, dict.length);
        dat = newDat;
        st.w = dict.length;
      }
    }
    return dflt(
      dat,
      opt.level == null ? 6 : opt.level,
      opt.mem == null
        ? st.l
          ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5)
          : 20
        : 12 + opt.mem,
      pre,
      post,
      st,
    );
  };
  var wbytes = function (d, b, v) {
    for (; v; ++b) ((d[b] = v), (v >>>= 8));
  };
  var zlh = function (c, o) {
    var lv = o.level,
      fl2 = lv == 0 ? 0 : lv < 6 ? 1 : lv == 9 ? 3 : 2;
    ((c[0] = 120), (c[1] = (fl2 << 6) | (o.dictionary && 32)));
    c[1] |= 31 - (((c[0] << 8) | c[1]) % 31);
    if (o.dictionary) {
      var h = adler();
      h.p(o.dictionary);
      wbytes(c, 2, h.d());
    }
  };
  function zlibSync(data, opts) {
    if (!opts) opts = {};
    var a = adler();
    a.p(data);
    var d = dopt(data, opts, opts.dictionary ? 6 : 2, 4);
    return (zlh(d, opts), wbytes(d, d.length - 4, a.d()), d);
  }
  var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
  var tds = 0;
  try {
    td.decode(et, { stream: true });
    tds = 1;
  } catch (e) {}

  // node_modules/iobuffer/lib/text.js
  function decode(bytes, encoding = "utf8") {
    const decoder = new TextDecoder(encoding);
    return decoder.decode(bytes);
  }
  var encoder = new TextEncoder();
  function encode(str) {
    return encoder.encode(str);
  }

  // node_modules/iobuffer/lib/iobuffer.js
  var defaultByteLength = 1024 * 8;
  var hostBigEndian = (() => {
    const array = new Uint8Array(4);
    const view = new Uint32Array(array.buffer);
    return !((view[0] = 1) & array[0]);
  })();
  var typedArrays = {
    int8: globalThis.Int8Array,
    uint8: globalThis.Uint8Array,
    int16: globalThis.Int16Array,
    uint16: globalThis.Uint16Array,
    int32: globalThis.Int32Array,
    uint32: globalThis.Uint32Array,
    uint64: globalThis.BigUint64Array,
    int64: globalThis.BigInt64Array,
    float32: globalThis.Float32Array,
    float64: globalThis.Float64Array,
  };
  var IOBuffer = class _IOBuffer {
    /**
     * Reference to the internal ArrayBuffer object.
     */
    buffer;
    /**
     * Byte length of the internal ArrayBuffer.
     */
    byteLength;
    /**
     * Byte offset of the internal ArrayBuffer.
     */
    byteOffset;
    /**
     * Byte length of the internal ArrayBuffer.
     */
    length;
    /**
     * The current offset of the buffer's pointer.
     */
    offset;
    lastWrittenByte;
    littleEndian;
    _data;
    _mark;
    _marks;
    /**
     * Create a new IOBuffer.
     * @param data - The data to construct the IOBuffer with.
     * If data is a number, it will be the new buffer's length<br>
     * If data is `undefined`, the buffer will be initialized with a default length of 8Kb<br>
     * If data is an ArrayBuffer, SharedArrayBuffer, an ArrayBufferView (Typed Array), an IOBuffer instance,
     * or a Node.js Buffer, a view will be created over the underlying ArrayBuffer.
     * @param options - An object for the options.
     * @returns A new IOBuffer instance.
     */
    constructor(data = defaultByteLength, options = {}) {
      let dataIsGiven = false;
      if (typeof data === "number") {
        data = new ArrayBuffer(data);
      } else {
        dataIsGiven = true;
        this.lastWrittenByte = data.byteLength;
      }
      const offset = options.offset ? options.offset >>> 0 : 0;
      const byteLength = data.byteLength - offset;
      let dvOffset = offset;
      if (ArrayBuffer.isView(data) || data instanceof _IOBuffer) {
        if (data.byteLength !== data.buffer.byteLength) {
          dvOffset = data.byteOffset + offset;
        }
        data = data.buffer;
      }
      if (dataIsGiven) {
        this.lastWrittenByte = byteLength;
      } else {
        this.lastWrittenByte = 0;
      }
      this.buffer = data;
      this.length = byteLength;
      this.byteLength = byteLength;
      this.byteOffset = dvOffset;
      this.offset = 0;
      this.littleEndian = true;
      this._data = new DataView(this.buffer, dvOffset, byteLength);
      this._mark = 0;
      this._marks = [];
    }
    /**
     * Checks if the memory allocated to the buffer is sufficient to store more
     * bytes after the offset.
     * @param byteLength - The needed memory in bytes.
     * @returns `true` if there is sufficient space and `false` otherwise.
     */
    available(byteLength = 1) {
      return this.offset + byteLength <= this.length;
    }
    /**
     * Check if little-endian mode is used for reading and writing multi-byte
     * values.
     * @returns `true` if little-endian mode is used, `false` otherwise.
     */
    isLittleEndian() {
      return this.littleEndian;
    }
    /**
     * Set little-endian mode for reading and writing multi-byte values.
     * @returns This.
     */
    setLittleEndian() {
      this.littleEndian = true;
      return this;
    }
    /**
     * Check if big-endian mode is used for reading and writing multi-byte values.
     * @returns `true` if big-endian mode is used, `false` otherwise.
     */
    isBigEndian() {
      return !this.littleEndian;
    }
    /**
     * Switches to big-endian mode for reading and writing multi-byte values.
     * @returns This.
     */
    setBigEndian() {
      this.littleEndian = false;
      return this;
    }
    /**
     * Move the pointer n bytes forward.
     * @param n - Number of bytes to skip.
     * @returns This.
     */
    skip(n = 1) {
      this.offset += n;
      return this;
    }
    /**
     * Move the pointer n bytes backward.
     * @param n - Number of bytes to move back.
     * @returns This.
     */
    back(n = 1) {
      this.offset -= n;
      return this;
    }
    /**
     * Move the pointer to the given offset.
     * @param offset - The offset to move to.
     * @returns This.
     */
    seek(offset) {
      this.offset = offset;
      return this;
    }
    /**
     * Store the current pointer offset.
     * @see {@link IOBuffer#reset}
     * @returns This.
     */
    mark() {
      this._mark = this.offset;
      return this;
    }
    /**
     * Move the pointer back to the last pointer offset set by mark.
     * @see {@link IOBuffer#mark}
     * @returns This.
     */
    reset() {
      this.offset = this._mark;
      return this;
    }
    /**
     * Push the current pointer offset to the mark stack.
     * @see {@link IOBuffer#popMark}
     * @returns This.
     */
    pushMark() {
      this._marks.push(this.offset);
      return this;
    }
    /**
     * Pop the last pointer offset from the mark stack, and set the current
     * pointer offset to the popped value.
     * @see {@link IOBuffer#pushMark}
     * @returns This.
     */
    popMark() {
      const offset = this._marks.pop();
      if (offset === void 0) {
        throw new Error("Mark stack empty");
      }
      this.seek(offset);
      return this;
    }
    /**
     * Move the pointer offset back to 0.
     * @returns This.
     */
    rewind() {
      this.offset = 0;
      return this;
    }
    /**
     * Make sure the buffer has sufficient memory to write a given byteLength at
     * the current pointer offset.
     * If the buffer's memory is insufficient, this method will create a new
     * buffer (a copy) with a length that is twice (byteLength + current offset).
     * @param byteLength - The needed memory in bytes.
     * @returns This.
     */
    ensureAvailable(byteLength = 1) {
      if (!this.available(byteLength)) {
        const lengthNeeded = this.offset + byteLength;
        const newLength = lengthNeeded * 2;
        const newArray = new Uint8Array(newLength);
        newArray.set(new Uint8Array(this.buffer, this.byteOffset, this.byteLength));
        this.buffer = newArray.buffer;
        this.byteOffset = 0;
        this.length = newLength;
        this.byteLength = newLength;
        this._data = new DataView(this.buffer);
      }
      return this;
    }
    /**
     * Read a byte and return false if the byte's value is 0, or true otherwise.
     * Moves pointer forward by one byte.
     * @returns The read boolean.
     */
    readBoolean() {
      return this.readUint8() !== 0;
    }
    /**
     * Read a signed 8-bit integer and move pointer forward by 1 byte.
     * @returns The read byte.
     */
    readInt8() {
      return this._data.getInt8(this.offset++);
    }
    /**
     * Read an unsigned 8-bit integer and move pointer forward by 1 byte.
     * @returns The read byte.
     */
    readUint8() {
      return this._data.getUint8(this.offset++);
    }
    /**
     * Alias for {@link IOBuffer#readUint8}.
     * @returns The read byte.
     */
    readByte() {
      return this.readUint8();
    }
    /**
     * Read `n` bytes and move pointer forward by `n` bytes.
     * @param n - Number of bytes to read.
     * @returns The read bytes.
     */
    readBytes(n = 1) {
      return this.readArray(n, "uint8");
    }
    /**
     * Creates an array of corresponding to the type `type` and size `size`.
     * For example, type `uint8` will create a `Uint8Array`.
     * @param size - size of the resulting array
     * @param type - number type of elements to read
     * @returns The read array.
     */
    readArray(size, type) {
      const bytes = typedArrays[type].BYTES_PER_ELEMENT * size;
      const offset = this.byteOffset + this.offset;
      const slice = this.buffer.slice(offset, offset + bytes);
      if (this.littleEndian === hostBigEndian && type !== "uint8" && type !== "int8") {
        const slice2 = new Uint8Array(this.buffer.slice(offset, offset + bytes));
        slice2.reverse();
        const returnArray2 = new typedArrays[type](slice2.buffer);
        this.offset += bytes;
        returnArray2.reverse();
        return returnArray2;
      }
      const returnArray = new typedArrays[type](slice);
      this.offset += bytes;
      return returnArray;
    }
    /**
     * Read a 16-bit signed integer and move pointer forward by 2 bytes.
     * @returns The read value.
     */
    readInt16() {
      const value = this._data.getInt16(this.offset, this.littleEndian);
      this.offset += 2;
      return value;
    }
    /**
     * Read a 16-bit unsigned integer and move pointer forward by 2 bytes.
     * @returns The read value.
     */
    readUint16() {
      const value = this._data.getUint16(this.offset, this.littleEndian);
      this.offset += 2;
      return value;
    }
    /**
     * Read a 32-bit signed integer and move pointer forward by 4 bytes.
     * @returns The read value.
     */
    readInt32() {
      const value = this._data.getInt32(this.offset, this.littleEndian);
      this.offset += 4;
      return value;
    }
    /**
     * Read a 32-bit unsigned integer and move pointer forward by 4 bytes.
     * @returns The read value.
     */
    readUint32() {
      const value = this._data.getUint32(this.offset, this.littleEndian);
      this.offset += 4;
      return value;
    }
    /**
     * Read a 32-bit floating number and move pointer forward by 4 bytes.
     * @returns The read value.
     */
    readFloat32() {
      const value = this._data.getFloat32(this.offset, this.littleEndian);
      this.offset += 4;
      return value;
    }
    /**
     * Read a 64-bit floating number and move pointer forward by 8 bytes.
     * @returns The read value.
     */
    readFloat64() {
      const value = this._data.getFloat64(this.offset, this.littleEndian);
      this.offset += 8;
      return value;
    }
    /**
     * Read a 64-bit signed integer number and move pointer forward by 8 bytes.
     * @returns The read value.
     */
    readBigInt64() {
      const value = this._data.getBigInt64(this.offset, this.littleEndian);
      this.offset += 8;
      return value;
    }
    /**
     * Read a 64-bit unsigned integer number and move pointer forward by 8 bytes.
     * @returns The read value.
     */
    readBigUint64() {
      const value = this._data.getBigUint64(this.offset, this.littleEndian);
      this.offset += 8;
      return value;
    }
    /**
     * Read a 1-byte ASCII character and move pointer forward by 1 byte.
     * @returns The read character.
     */
    readChar() {
      return String.fromCharCode(this.readInt8());
    }
    /**
     * Read `n` 1-byte ASCII characters and move pointer forward by `n` bytes.
     * @param n - Number of characters to read.
     * @returns The read characters.
     */
    readChars(n = 1) {
      let result = "";
      for (let i2 = 0; i2 < n; i2++) {
        result += this.readChar();
      }
      return result;
    }
    /**
     * Read the next `n` bytes, return a UTF-8 decoded string and move pointer
     * forward by `n` bytes.
     * @param n - Number of bytes to read.
     * @returns The decoded string.
     */
    readUtf8(n = 1) {
      return decode(this.readBytes(n));
    }
    /**
     * Read the next `n` bytes, return a string decoded with `encoding` and move pointer
     * forward by `n` bytes.
     * If no encoding is passed, the function is equivalent to @see {@link IOBuffer#readUtf8}
     * @param n - Number of bytes to read.
     * @param encoding - The encoding to use. Default is 'utf8'.
     * @returns The decoded string.
     */
    decodeText(n = 1, encoding = "utf8") {
      return decode(this.readBytes(n), encoding);
    }
    /**
     * Write 0xff if the passed value is truthy, 0x00 otherwise and move pointer
     * forward by 1 byte.
     * @param value - The value to write.
     * @returns This.
     */
    writeBoolean(value) {
      this.writeUint8(value ? 255 : 0);
      return this;
    }
    /**
     * Write `value` as an 8-bit signed integer and move pointer forward by 1 byte.
     * @param value - The value to write.
     * @returns This.
     */
    writeInt8(value) {
      this.ensureAvailable(1);
      this._data.setInt8(this.offset++, value);
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as an 8-bit unsigned integer and move pointer forward by 1
     * byte.
     * @param value - The value to write.
     * @returns This.
     */
    writeUint8(value) {
      this.ensureAvailable(1);
      this._data.setUint8(this.offset++, value);
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * An alias for {@link IOBuffer#writeUint8}.
     * @param value - The value to write.
     * @returns This.
     */
    writeByte(value) {
      return this.writeUint8(value);
    }
    /**
     * Write all elements of `bytes` as uint8 values and move pointer forward by
     * `bytes.length` bytes.
     * @param bytes - The array of bytes to write.
     * @returns This.
     */
    writeBytes(bytes) {
      this.ensureAvailable(bytes.length);
      for (let i2 = 0; i2 < bytes.length; i2++) {
        this._data.setUint8(this.offset++, bytes[i2]);
      }
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 16-bit signed integer and move pointer forward by 2
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeInt16(value) {
      this.ensureAvailable(2);
      this._data.setInt16(this.offset, value, this.littleEndian);
      this.offset += 2;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 16-bit unsigned integer and move pointer forward by 2
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeUint16(value) {
      this.ensureAvailable(2);
      this._data.setUint16(this.offset, value, this.littleEndian);
      this.offset += 2;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 32-bit signed integer and move pointer forward by 4
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeInt32(value) {
      this.ensureAvailable(4);
      this._data.setInt32(this.offset, value, this.littleEndian);
      this.offset += 4;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 32-bit unsigned integer and move pointer forward by 4
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeUint32(value) {
      this.ensureAvailable(4);
      this._data.setUint32(this.offset, value, this.littleEndian);
      this.offset += 4;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 32-bit floating number and move pointer forward by 4
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeFloat32(value) {
      this.ensureAvailable(4);
      this._data.setFloat32(this.offset, value, this.littleEndian);
      this.offset += 4;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 64-bit floating number and move pointer forward by 8
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeFloat64(value) {
      this.ensureAvailable(8);
      this._data.setFloat64(this.offset, value, this.littleEndian);
      this.offset += 8;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 64-bit signed bigint and move pointer forward by 8
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeBigInt64(value) {
      this.ensureAvailable(8);
      this._data.setBigInt64(this.offset, value, this.littleEndian);
      this.offset += 8;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write `value` as a 64-bit unsigned bigint and move pointer forward by 8
     * bytes.
     * @param value - The value to write.
     * @returns This.
     */
    writeBigUint64(value) {
      this.ensureAvailable(8);
      this._data.setBigUint64(this.offset, value, this.littleEndian);
      this.offset += 8;
      this._updateLastWrittenByte();
      return this;
    }
    /**
     * Write the charCode of `str`'s first character as an 8-bit unsigned integer
     * and move pointer forward by 1 byte.
     * @param str - The character to write.
     * @returns This.
     */
    writeChar(str) {
      return this.writeUint8(str.charCodeAt(0));
    }
    /**
     * Write the charCodes of all `str`'s characters as 8-bit unsigned integers
     * and move pointer forward by `str.length` bytes.
     * @param str - The characters to write.
     * @returns This.
     */
    writeChars(str) {
      for (let i2 = 0; i2 < str.length; i2++) {
        this.writeUint8(str.charCodeAt(i2));
      }
      return this;
    }
    /**
     * UTF-8 encode and write `str` to the current pointer offset and move pointer
     * forward according to the encoded length.
     * @param str - The string to write.
     * @returns This.
     */
    writeUtf8(str) {
      return this.writeBytes(encode(str));
    }
    /**
     * Export a Uint8Array view of the internal buffer.
     * The view starts at the byte offset and its length
     * is calculated to stop at the last written byte or the original length.
     * @returns A new Uint8Array view.
     */
    toArray() {
      return new Uint8Array(this.buffer, this.byteOffset, this.lastWrittenByte);
    }
    /**
     *  Get the total number of bytes written so far, regardless of the current offset.
     * @returns - Total number of bytes.
     */
    getWrittenByteLength() {
      return this.lastWrittenByte - this.byteOffset;
    }
    /**
     * Update the last written byte offset
     * @private
     */
    _updateLastWrittenByte() {
      if (this.offset > this.lastWrittenByte) {
        this.lastWrittenByte = this.offset;
      }
    }
  };

  // node_modules/fast-png/lib/helpers/crc.js
  var crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      if (c & 1) {
        c = 3988292384 ^ (c >>> 1);
      } else {
        c = c >>> 1;
      }
    }
    crcTable[n] = c;
  }
  var initialCrc = 4294967295;
  function updateCrc(currentCrc, data, length) {
    let c = currentCrc;
    for (let n = 0; n < length; n++) {
      c = crcTable[(c ^ data[n]) & 255] ^ (c >>> 8);
    }
    return c;
  }
  function crc(data, length) {
    return (updateCrc(initialCrc, data, length) ^ initialCrc) >>> 0;
  }
  function writeCrc(buffer, length) {
    buffer.writeUint32(
      crc(
        new Uint8Array(buffer.buffer, buffer.byteOffset + buffer.offset - length, length),
        length,
      ),
    );
  }

  // node_modules/fast-png/lib/helpers/decode_interlace_adam7.js
  var uint16 = new Uint16Array([255]);
  var uint8 = new Uint8Array(uint16.buffer);
  var osIsLittleEndian = uint8[0] === 255;

  // node_modules/fast-png/lib/helpers/decode_interlace_null.js
  var uint162 = new Uint16Array([255]);
  var uint82 = new Uint8Array(uint162.buffer);
  var osIsLittleEndian2 = uint82[0] === 255;
  var empty = new Uint8Array(0);

  // node_modules/fast-png/lib/helpers/signature.js
  var pngSignature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  function writeSignature(buffer) {
    buffer.writeBytes(pngSignature);
  }

  // node_modules/fast-png/lib/helpers/text.js
  var textChunkName = "tEXt";
  var NULL = 0;
  var latin1Decoder = new TextDecoder("latin1");
  function validateKeyword(keyword) {
    validateLatin1(keyword);
    if (keyword.length === 0 || keyword.length > 79) {
      throw new Error("keyword length must be between 1 and 79");
    }
  }
  var latin1Regex = /^[\u0000-\u00FF]*$/;
  function validateLatin1(text) {
    if (!latin1Regex.test(text)) {
      throw new Error("invalid latin1 text");
    }
  }
  function encodetEXt(buffer, keyword, text) {
    validateKeyword(keyword);
    validateLatin1(text);
    const length = keyword.length + 1 + text.length;
    buffer.writeUint32(length);
    buffer.writeChars(textChunkName);
    buffer.writeChars(keyword);
    buffer.writeByte(NULL);
    buffer.writeChars(text);
    writeCrc(buffer, length + 4);
  }

  // node_modules/fast-png/lib/internal_types.js
  var ColorType = {
    UNKNOWN: -1,
    GREYSCALE: 0,
    TRUECOLOUR: 2,
    INDEXED_COLOUR: 3,
    GREYSCALE_ALPHA: 4,
    TRUECOLOUR_ALPHA: 6,
  };
  var CompressionMethod = {
    UNKNOWN: -1,
    DEFLATE: 0,
  };
  var FilterMethod = {
    UNKNOWN: -1,
    ADAPTIVE: 0,
  };
  var InterlaceMethod = {
    UNKNOWN: -1,
    NO_INTERLACE: 0,
    ADAM7: 1,
  };

  // node_modules/fast-png/lib/png_encoder.js
  var defaultZlibOptions = {
    level: 3,
  };
  var PngEncoder = class extends IOBuffer {
    _png;
    _zlibOptions;
    _colorType;
    _interlaceMethod;
    constructor(data, options = {}) {
      super();
      this._colorType = ColorType.UNKNOWN;
      this._zlibOptions = { ...defaultZlibOptions, ...options.zlib };
      this._png = this._checkData(data);
      this._interlaceMethod =
        (options.interlace === "Adam7" ? InterlaceMethod.ADAM7 : InterlaceMethod.NO_INTERLACE) ??
        InterlaceMethod.NO_INTERLACE;
      this.setBigEndian();
    }
    encode() {
      writeSignature(this);
      this.encodeIHDR();
      if (this._png.palette) {
        this.encodePLTE();
        if (this._png.palette[0].length === 4) {
          this.encodeTRNS();
        }
      }
      this.encodeData();
      if (this._png.text) {
        for (const [keyword, text] of Object.entries(this._png.text)) {
          encodetEXt(this, keyword, text);
        }
      }
      this.encodeIEND();
      return this.toArray();
    }
    // https://www.w3.org/TR/PNG/#11IHDR
    encodeIHDR() {
      this.writeUint32(13);
      this.writeChars("IHDR");
      this.writeUint32(this._png.width);
      this.writeUint32(this._png.height);
      this.writeByte(this._png.depth);
      this.writeByte(this._colorType);
      this.writeByte(CompressionMethod.DEFLATE);
      this.writeByte(FilterMethod.ADAPTIVE);
      this.writeByte(this._interlaceMethod);
      writeCrc(this, 17);
    }
    // https://www.w3.org/TR/PNG/#11IEND
    encodeIEND() {
      this.writeUint32(0);
      this.writeChars("IEND");
      writeCrc(this, 4);
    }
    encodePLTE() {
      const paletteLength = this._png.palette?.length * 3;
      this.writeUint32(paletteLength);
      this.writeChars("PLTE");
      for (const color of this._png.palette) {
        this.writeByte(color[0]);
        this.writeByte(color[1]);
        this.writeByte(color[2]);
      }
      writeCrc(this, 4 + paletteLength);
    }
    encodeTRNS() {
      const alpha = this._png.palette.filter((color) => {
        return color.at(-1) !== 255;
      });
      this.writeUint32(alpha.length);
      this.writeChars("tRNS");
      for (const el of alpha) {
        this.writeByte(el.at(-1));
      }
      writeCrc(this, 4 + alpha.length);
    }
    // https://www.w3.org/TR/PNG/#11IDAT
    encodeIDAT(data) {
      this.writeUint32(data.length);
      this.writeChars("IDAT");
      this.writeBytes(data);
      writeCrc(this, data.length + 4);
    }
    encodeData() {
      const { width, height, channels, depth, data } = this._png;
      const slotsPerLine =
        depth <= 8
          ? Math.ceil((width * depth) / 8) * channels
          : Math.ceil((((width * depth) / 8) * channels) / 2);
      const newData = new IOBuffer().setBigEndian();
      let offset = 0;
      if (this._interlaceMethod === InterlaceMethod.NO_INTERLACE) {
        for (let i2 = 0; i2 < height; i2++) {
          newData.writeByte(0);
          if (depth === 16) {
            offset = writeDataUint16(data, newData, slotsPerLine, offset);
          } else {
            offset = writeDataBytes(data, newData, slotsPerLine, offset);
          }
        }
      } else if (this._interlaceMethod === InterlaceMethod.ADAM7) {
        offset = writeDataInterlaced(this._png, data, newData, offset);
      }
      const buffer = newData.toArray();
      const compressed = zlibSync(buffer, this._zlibOptions);
      this.encodeIDAT(compressed);
    }
    _checkData(data) {
      const { colorType, channels, depth } = getColorType(data, data.palette);
      const png = {
        width: checkInteger(data.width, "width"),
        height: checkInteger(data.height, "height"),
        channels,
        data: data.data,
        depth,
        text: data.text,
        palette: data.palette,
      };
      this._colorType = colorType;
      const expectedSize =
        depth < 8
          ? Math.ceil((png.width * depth) / 8) * png.height * channels
          : png.width * png.height * channels;
      if (png.data.length !== expectedSize) {
        throw new RangeError(`wrong data size. Found ${png.data.length}, expected ${expectedSize}`);
      }
      return png;
    }
  };
  function checkInteger(value, name) {
    if (Number.isInteger(value) && value > 0) {
      return value;
    }
    throw new TypeError(`${name} must be a positive integer`);
  }
  function getColorType(data, palette) {
    const { channels = 4, depth = 8 } = data;
    if (channels !== 4 && channels !== 3 && channels !== 2 && channels !== 1) {
      throw new RangeError(`unsupported number of channels: ${channels}`);
    }
    const returnValue = {
      channels,
      depth,
      colorType: ColorType.UNKNOWN,
    };
    switch (channels) {
      case 4:
        returnValue.colorType = ColorType.TRUECOLOUR_ALPHA;
        break;
      case 3:
        returnValue.colorType = ColorType.TRUECOLOUR;
        break;
      case 1:
        if (palette) {
          returnValue.colorType = ColorType.INDEXED_COLOUR;
        } else {
          returnValue.colorType = ColorType.GREYSCALE;
        }
        break;
      case 2:
        returnValue.colorType = ColorType.GREYSCALE_ALPHA;
        break;
      default:
        throw new Error("unsupported number of channels");
    }
    return returnValue;
  }
  function writeDataBytes(data, newData, slotsPerLine, offset) {
    for (let j = 0; j < slotsPerLine; j++) {
      newData.writeByte(data[offset++]);
    }
    return offset;
  }
  function writeDataInterlaced(imageData, data, newData, offset) {
    const passes = [
      { x: 0, y: 0, xStep: 8, yStep: 8 },
      { x: 4, y: 0, xStep: 8, yStep: 8 },
      { x: 0, y: 4, xStep: 4, yStep: 8 },
      { x: 2, y: 0, xStep: 4, yStep: 4 },
      { x: 0, y: 2, xStep: 2, yStep: 4 },
      { x: 1, y: 0, xStep: 2, yStep: 2 },
      { x: 0, y: 1, xStep: 1, yStep: 2 },
    ];
    const { width, height, channels, depth } = imageData;
    let pixelSize;
    if (depth === 16) {
      pixelSize = (channels * depth) / 8 / 2;
    } else {
      pixelSize = (channels * depth) / 8;
    }
    for (let passIndex = 0; passIndex < 7; passIndex++) {
      const pass = passes[passIndex];
      const passWidth = Math.floor((width - pass.x + pass.xStep - 1) / pass.xStep);
      const passHeight = Math.floor((height - pass.y + pass.yStep - 1) / pass.yStep);
      if (passWidth <= 0 || passHeight <= 0) continue;
      const passLineBytes = passWidth * pixelSize;
      for (let y = 0; y < passHeight; y++) {
        const imageY = pass.y + y * pass.yStep;
        const rawScanline =
          depth <= 8 ? new Uint8Array(passLineBytes) : new Uint16Array(passLineBytes);
        let rawOffset = 0;
        for (let x2 = 0; x2 < passWidth; x2++) {
          const imageX = pass.x + x2 * pass.xStep;
          if (imageX < width && imageY < height) {
            const srcPos = (imageY * width + imageX) * pixelSize;
            for (let i2 = 0; i2 < pixelSize; i2++) {
              rawScanline[rawOffset++] = data[srcPos + i2];
            }
          }
        }
        newData.writeByte(0);
        if (depth === 8) {
          newData.writeBytes(rawScanline);
        } else if (depth === 16) {
          for (const value of rawScanline) {
            newData.writeByte((value >> 8) & 255);
            newData.writeByte(value & 255);
          }
        }
      }
    }
    return offset;
  }
  function writeDataUint16(data, newData, slotsPerLine, offset) {
    for (let j = 0; j < slotsPerLine; j++) {
      newData.writeUint16(data[offset++]);
    }
    return offset;
  }

  // node_modules/fast-png/lib/index.js
  function encodePng(png, options) {
    const encoder2 = new PngEncoder(png, options);
    return encoder2.encode();
  }

  // ../../../../../../../../.t3/worktrees/soundfold/calmer-color/packages/design/src/color.ts
  var LINEAR = Array.from({ length: 256 }, (_, byte) =>
    byte <= 10 ? byte / 3294.6 : ((byte / 255 + 0.055) / 1.055) ** 2.4,
  );
  var toLinear = (byte) => LINEAR[byte] ?? 0;
  function toByte(linear) {
    const value = Math.min(1, Math.max(0, linear));
    return Math.round(
      255 * (value <= 31308e-7 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055),
    );
  }
  function toOklab(rgb) {
    const [red, green, blue] = [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])];
    const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }
  function toLinearRgb({ lightness, chroma, hue }) {
    const a = chroma * Math.cos(hue);
    const b = chroma * Math.sin(hue);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  }
  function toRgb(color) {
    let { chroma } = color;
    let linear = toLinearRgb(color);
    while (chroma > 1e-3 && linear.some((value) => value < -5e-4 || value > 1.0005)) {
      chroma *= 0.94;
      linear = toLinearRgb({ ...color, chroma });
    }
    return [toByte(linear[0]), toByte(linear[1]), toByte(linear[2])];
  }
  var toHex = (rgb) => `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  var luminance = ([red, green, blue]) =>
    0.2126 * toLinear(red) + 0.7152 * toLinear(green) + 0.0722 * toLinear(blue);
  var contrast = (one, other) => (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
  function readable(color, grounds, least, towards) {
    const step = towards === "black" ? -0.01 : 0.01;
    let { lightness } = color;
    let rgb = toRgb(color);
    while (
      lightness > 0 &&
      lightness < 1 &&
      grounds.some((ground) => contrast(luminance(rgb), ground) < least)
    ) {
      lightness = Math.min(1, Math.max(0, lightness + step));
      rgb = toRgb({ ...color, lightness });
    }
    return rgb;
  }

  // ../../../../../../../../.t3/worktrees/soundfold/calmer-color/packages/design/src/tokens.ts
  var basePalette = {
    light: {
      background: "#edf5f7",
      foreground: "#101923",
      mutedForeground: "#465a69",
      card: "#ffffff",
      primary: "#12695f",
      primaryHover: "#1c2c3a",
      primaryForeground: "#edf5f7",
      secondary: "#d9e6ea",
      link: "#2b5db0",
      destructive: "#a8201f",
      border: "#bfd0d7",
      input: "#6c8395",
      coverEdge: "#10192329",
    },
    dark: {
      background: "#101923",
      foreground: "#edf5f7",
      mutedForeground: "#a9bac6",
      card: "#1c2c3a",
      primary: "#83ded0",
      primaryHover: "#a5eadf",
      primaryForeground: "#101923",
      secondary: "#263a4b",
      link: "#6699ef",
      destructive: "#ff9c98",
      border: "#34495a",
      input: "#728a9c",
      coverEdge: "#edf5f729",
    },
  };
  function colorVariables(palette) {
    return Object.fromEntries(
      Object.entries(palette).map(([role, color]) => [
        `--${role.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`,
        color,
      ]),
    );
  }

  // ../../../../../../../../.t3/worktrees/soundfold/calmer-color/packages/design/src/cover-light.ts
  var GLOW_REACH = 0.16;
  var BANDS = {
    light: { darkest: 0.74, lightest: 0.98, mostChroma: 0.12, towards: "black" },
    dark: { darkest: 0.16, lightest: 0.46, mostChroma: 0.13, towards: "white" },
  };
  var COLORED = 0.03;
  var LEAST_COLORED_PIXELS = 0.08;
  var CELLS = 10;
  var BACKDROP = 40;
  var SOFTNESS = 0.8;
  var GLOW_EDGE = GLOW_REACH / (1 + 2 * GLOW_REACH);
  var chromaOf = ([, a, b]) => Math.hypot(a, b);
  function average(pixels) {
    let [lightness, a, b, total] = [0, 0, 0, 0];
    for (const { color, opacity } of pixels) {
      lightness += color[0] * opacity;
      a += color[1] * opacity;
      b += color[2] * opacity;
      total += opacity;
    }
    return total === 0 ? void 0 : [lightness / total, a / total, b / total];
  }
  function mainColor(pixels) {
    const hues = 18;
    const groups = Array.from({ length: hues }, () => ({ a: 0, b: 0, count: 0, weight: 0 }));
    for (const { color, opacity } of pixels) {
      const chroma = chromaOf(color);
      const turn = Math.atan2(color[2], color[1]) / (2 * Math.PI) + 0.5;
      const group = groups[Math.floor(turn * hues) % hues];
      if (!group || chroma <= COLORED || opacity === 0) continue;
      group.a += color[1];
      group.b += color[2];
      group.count++;
      group.weight += chroma;
    }
    const { a, b, count } = groups.reduce((most, group) =>
      group.weight > most.weight ? group : most,
    );
    return { hue: Math.atan2(b, a), chroma: Math.hypot(a, b) / Math.max(1, count) };
  }
  function toCells(pixels, width, height, overall) {
    const range = (cell, size) => {
      const start = Math.floor((cell * size) / CELLS);
      return { start, end: Math.max(start + 1, Math.floor(((cell + 1) * size) / CELLS)) };
    };
    return Array.from({ length: CELLS * CELLS }, (_, cell) => {
      const across = range(cell % CELLS, width);
      const down = range(Math.floor(cell / CELLS), height);
      const inside = [];
      for (let y = down.start; y < down.end; y++) {
        inside.push(...pixels.slice(y * width + across.start, y * width + across.end));
      }
      return average(inside) ?? overall;
    });
  }
  var SHARES = Array.from({ length: BACKDROP }, (_, pixel) => {
    const position = ((pixel + 0.5) * CELLS) / BACKDROP - 0.5;
    const shares = Array.from({ length: CELLS }, (_cell, cell) =>
      Math.exp(-((cell - position) ** 2) / (2 * SOFTNESS ** 2)),
    );
    const total = shares.reduce((sum, share) => sum + share, 0);
    return shares.map((share) => share / total);
  });
  function blur(cells) {
    const rows = Array.from({ length: CELLS }, (_, row) =>
      SHARES.map((shares) =>
        shares.reduce((sum, share, column) => sum + share * (cells[row * CELLS + column] ?? 0), 0),
      ),
    );
    return SHARES.flatMap((shares) =>
      SHARES.map((_, x2) =>
        Math.round(shares.reduce((sum, share, row) => sum + share * (rows[row]?.[x2] ?? 0), 0)),
      ),
    );
  }
  var STRENGTHS = Array.from({ length: BACKDROP }, (_, pixel) => {
    const fromEdge = (Math.min(pixel, BACKDROP - 1 - pixel) + 0.5) / BACKDROP;
    return Math.min(1, fromEdge / GLOW_EDGE) ** 2;
  });
  var toPng = (channels, data) =>
    Uint8Array.from(encodePng({ width: BACKDROP, height: BACKDROP, channels, data }));
  function glowFrom(cells) {
    const colors = cells.map((cell) =>
      toRgb({ lightness: cell[0], chroma: chromaOf(cell), hue: Math.atan2(cell[2], cell[1]) }),
    );
    const parts = [0, 1, 2].map((part) => blur(colors.map((color) => color[part] ?? 0)));
    const picture = new Uint8Array(BACKDROP * BACKDROP * 4);
    for (let index = 0; index < BACKDROP * BACKDROP; index++) {
      const strength =
        (STRENGTHS[index % BACKDROP] ?? 0) * (STRENGTHS[Math.floor(index / BACKDROP)] ?? 0);
      picture.set(
        [...parts.map((part) => part[index] ?? 0), Math.round(255 * strength)],
        index * 4,
      );
    }
    return toPng(4, picture);
  }
  function lightFor(theme, cells, main) {
    const { darkest, lightest, mostChroma, towards } = BANDS[theme];
    const lit = cells.map((cell) =>
      toRgb({
        lightness: darkest + (lightest - darkest) * cell[0],
        chroma: main ? Math.min(mostChroma, chromaOf(cell) * 1.7) : 0,
        hue: Math.atan2(cell[2], cell[1]),
      }),
    );
    const [red, green, blue] = [0, 1, 2].map((part) => blur(lit.map((cell) => cell[part] ?? 0)));
    const picture = new Uint8Array(BACKDROP * BACKDROP * 3);
    let worst = theme === "light" ? 1 : 0;
    for (let index = 0; index < BACKDROP * BACKDROP; index++) {
      const pixel = [red?.[index] ?? 0, green?.[index] ?? 0, blue?.[index] ?? 0];
      picture.set(pixel, index * 3);
      worst = (theme === "light" ? Math.min : Math.max)(worst, luminance(pixel));
    }
    const { hue, chroma } = main ?? { hue: 0, chroma: 0 };
    const color = (lightness, most) => ({
      lightness,
      chroma: Math.min(chroma, most),
      hue,
    });
    const surface = (light, dark) =>
      toRgb(color(theme === "light" ? light : dark, theme === "light" ? 0.03 : 0.04));
    const background = surface(0.95, 0.2);
    const card = surface(0.985, 0.26);
    const secondary = surface(0.9, 0.32);
    const grounds = [worst, ...[background, card, secondary].map(luminance)];
    const readableOnAll = (light, dark, most, least) =>
      readable(color(theme === "light" ? light : dark, most), grounds, least, towards);
    const foreground = toHex(readableOnAll(0.27, 0.97, theme === "light" ? 0.06 : 0.01, 7));
    return {
      colors: {
        background: toHex(background),
        foreground,
        mutedForeground: toHex(readableOnAll(0.42, 0.84, 0.05, 4.6)),
        card: toHex(card),
        primary: toHex(readableOnAll(0.42, 0.86, 0.11, 4.6)),
        primaryHover: toHex(readableOnAll(0.3, 0.94, 0.08, 4.6)),
        primaryForeground: toHex(background),
        secondary: toHex(secondary),
        link: toHex(readableOnAll(0.42, 0.84, 0.14, 4.6)),
        // Red on every cover, whatever its main hue.
        destructive: toHex(
          readable(
            { lightness: theme === "light" ? 0.42 : 0.84, chroma: 0.16, hue: 0.45 },
            grounds,
            4.6,
            towards,
          ),
        ),
        border: toHex(surface(0.8, 0.42)),
        input: toHex(readableOnAll(0.55, 0.65, 0.05, 3.1)),
        coverEdge: `${foreground}29`,
      },
      backdrop: toPng(3, picture),
    };
  }
  var plain = {
    light: { colors: basePalette.light, backdrop: void 0, glow: void 0 },
    dark: { colors: basePalette.dark, backdrop: void 0, glow: void 0 },
  };
  function lightFromCover(cover) {
    if (!cover) return plain;
    const { width, height, data } = cover;
    const pixels = Array.from({ length: width * height }, (_, index) => {
      const part = (offset) => data[index * 4 + offset] ?? 0;
      return { color: toOklab([part(0), part(1), part(2)]), opacity: part(3) / 255 };
    });
    const overall = average(pixels);
    if (!overall) return plain;
    const seen = pixels.filter(({ opacity }) => opacity > 0);
    const colored = seen.filter(({ color }) => chromaOf(color) > COLORED).length;
    const main = colored / seen.length < LEAST_COLORED_PIXELS ? void 0 : mainColor(seen);
    const cells = toCells(pixels, width, height, overall);
    const glow = glowFrom(cells);
    return {
      light: { ...lightFor("light", cells, main), glow },
      dark: { ...lightFor("dark", cells, main), glow },
    };
  }

  // ../../../../../../../../.t3/worktrees/soundfold/calmer-color/packages/design/src/lit-screens.ts
  var pngAddress = (png) =>
    `data:image/png;base64,${btoa(Array.from(png, (byte) => String.fromCharCode(byte)).join(""))}`;
  var toScreen = ({ colors, backdrop, glow }) => ({
    colors,
    backdrop: backdrop && pngAddress(backdrop),
    glow: glow && pngAddress(glow),
  });
  var toScreens = ({ light, dark }) => ({
    light: toScreen(light),
    dark: toScreen(dark),
  });
  var unlit = toScreens(lightFromCover(void 0));
  return __toCommonJS(light_entry_exports);
})();
