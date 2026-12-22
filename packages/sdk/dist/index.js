"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod2) => function __require() {
  return mod2 || (0, cb[__getOwnPropNames(cb)[0]])((mod2 = { exports: {} }).exports, mod2), mod2.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod2, isNodeMode, target) => (target = mod2 != null ? __create(__getProtoOf(mod2)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod2 || !mod2.__esModule ? __defProp(target, "default", { value: mod2, enumerable: true }) : target,
  mod2
));
var __toCommonJS = (mod2) => __copyProps(__defProp({}, "__esModule", { value: true }), mod2);

// node_modules/wasmcurves/src/utils.js
var require_utils = __commonJS({
  "node_modules/wasmcurves/src/utils.js"(exports2) {
    "use strict";
    exports2.bigInt2BytesLE = function bigInt2BytesLE(_a, len) {
      const b = Array(len);
      let v = BigInt(_a);
      for (let i = 0; i < len; i++) {
        b[i] = Number(v & 0xFFn);
        v = v >> 8n;
      }
      return b;
    };
    exports2.bigInt2U32LE = function bigInt2BytesLE(_a, len) {
      const b = Array(len);
      let v = BigInt(_a);
      for (let i = 0; i < len; i++) {
        b[i] = Number(v & 0xFFFFFFFFn);
        v = v >> 32n;
      }
      return b;
    };
    exports2.isOcamNum = function(a) {
      if (!Array.isArray(a)) return false;
      if (a.length != 3) return false;
      if (typeof a[0] !== "number") return false;
      if (typeof a[1] !== "number") return false;
      if (!Array.isArray(a[2])) return false;
      return true;
    };
  }
});

// node_modules/wasmcurves/src/build_int.js
var require_build_int = __commonJS({
  "node_modules/wasmcurves/src/build_int.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildInt(module3, n64, _prefix) {
      const prefix = _prefix || "int";
      if (module3.modules[prefix]) return prefix;
      module3.modules[prefix] = {};
      const n32 = n64 * 2;
      const n8 = n64 * 8;
      function buildCopy() {
        const f = module3.addFunction(prefix + "_copy");
        f.addParam("px", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        for (let i = 0; i < n64; i++) {
          f.addCode(
            c.i64_store(
              c.getLocal("pr"),
              i * 8,
              c.i64_load(
                c.getLocal("px"),
                i * 8
              )
            )
          );
        }
      }
      function buildZero() {
        const f = module3.addFunction(prefix + "_zero");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        for (let i = 0; i < n64; i++) {
          f.addCode(
            c.i64_store(
              c.getLocal("pr"),
              i * 8,
              c.i64_const(0)
            )
          );
        }
      }
      function buildOne() {
        const f = module3.addFunction(prefix + "_one");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.i64_store(
            c.getLocal("pr"),
            0,
            c.i64_const(1)
          )
        );
        for (let i = 1; i < n64; i++) {
          f.addCode(
            c.i64_store(
              c.getLocal("pr"),
              i * 8,
              c.i64_const(0)
            )
          );
        }
      }
      function buildIsZero() {
        const f = module3.addFunction(prefix + "_isZero");
        f.addParam("px", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        function getCompCode(n) {
          if (n == 0) {
            return c.ret(c.i64_eqz(
              c.i64_load(c.getLocal("px"))
            ));
          }
          return c.if(
            c.i64_eqz(
              c.i64_load(c.getLocal("px"), n * 8)
            ),
            getCompCode(n - 1),
            c.ret(c.i32_const(0))
          );
        }
        f.addCode(getCompCode(n64 - 1));
        f.addCode(c.ret(c.i32_const(0)));
      }
      function buildEq() {
        const f = module3.addFunction(prefix + "_eq");
        f.addParam("px", "i32");
        f.addParam("py", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        function getCompCode(n) {
          if (n == 0) {
            return c.ret(c.i64_eq(
              c.i64_load(c.getLocal("px")),
              c.i64_load(c.getLocal("py"))
            ));
          }
          return c.if(
            c.i64_eq(
              c.i64_load(c.getLocal("px"), n * 8),
              c.i64_load(c.getLocal("py"), n * 8)
            ),
            getCompCode(n - 1),
            c.ret(c.i32_const(0))
          );
        }
        f.addCode(getCompCode(n64 - 1));
        f.addCode(c.ret(c.i32_const(0)));
      }
      function buildGte() {
        const f = module3.addFunction(prefix + "_gte");
        f.addParam("px", "i32");
        f.addParam("py", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        function getCompCode(n) {
          if (n == 0) {
            return c.ret(c.i64_ge_u(
              c.i64_load(c.getLocal("px")),
              c.i64_load(c.getLocal("py"))
            ));
          }
          return c.if(
            c.i64_lt_u(
              c.i64_load(c.getLocal("px"), n * 8),
              c.i64_load(c.getLocal("py"), n * 8)
            ),
            c.ret(c.i32_const(0)),
            c.if(
              c.i64_gt_u(
                c.i64_load(c.getLocal("px"), n * 8),
                c.i64_load(c.getLocal("py"), n * 8)
              ),
              c.ret(c.i32_const(1)),
              getCompCode(n - 1)
            )
          );
        }
        f.addCode(getCompCode(n64 - 1));
        f.addCode(c.ret(c.i32_const(0)));
      }
      function buildAdd() {
        const f = module3.addFunction(prefix + "_add");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        f.setReturnType("i32");
        f.addLocal("c", "i64");
        const c = f.getCodeBuilder();
        f.addCode(c.setLocal(
          "c",
          c.i64_add(
            c.i64_load32_u(c.getLocal("x")),
            c.i64_load32_u(c.getLocal("y"))
          )
        ));
        f.addCode(c.i64_store32(
          c.getLocal("r"),
          c.getLocal("c")
        ));
        for (let i = 1; i < n32; i++) {
          f.addCode(c.setLocal(
            "c",
            c.i64_add(
              c.i64_add(
                c.i64_load32_u(c.getLocal("x"), 4 * i),
                c.i64_load32_u(c.getLocal("y"), 4 * i)
              ),
              c.i64_shr_u(c.getLocal("c"), c.i64_const(32))
            )
          ));
          f.addCode(c.i64_store32(
            c.getLocal("r"),
            i * 4,
            c.getLocal("c")
          ));
        }
        f.addCode(c.i32_wrap_i64(c.i64_shr_u(c.getLocal("c"), c.i64_const(32))));
      }
      function buildSub() {
        const f = module3.addFunction(prefix + "_sub");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        f.setReturnType("i32");
        f.addLocal("c", "i64");
        const c = f.getCodeBuilder();
        f.addCode(c.setLocal(
          "c",
          c.i64_sub(
            c.i64_load32_u(c.getLocal("x")),
            c.i64_load32_u(c.getLocal("y"))
          )
        ));
        f.addCode(c.i64_store32(
          c.getLocal("r"),
          c.i64_and(
            c.getLocal("c"),
            c.i64_const("0xFFFFFFFF")
          )
        ));
        for (let i = 1; i < n32; i++) {
          f.addCode(c.setLocal(
            "c",
            c.i64_add(
              c.i64_sub(
                c.i64_load32_u(c.getLocal("x"), 4 * i),
                c.i64_load32_u(c.getLocal("y"), 4 * i)
              ),
              c.i64_shr_s(c.getLocal("c"), c.i64_const(32))
            )
          ));
          f.addCode(c.i64_store32(
            c.getLocal("r"),
            i * 4,
            c.i64_and(c.getLocal("c"), c.i64_const("0xFFFFFFFF"))
          ));
        }
        f.addCode(c.i32_wrap_i64(c.i64_shr_s(c.getLocal("c"), c.i64_const(32))));
      }
      function buildMul() {
        const f = module3.addFunction(prefix + "_mul");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        f.addLocal("c0", "i64");
        f.addLocal("c1", "i64");
        for (let i = 0; i < n32; i++) {
          f.addLocal("x" + i, "i64");
          f.addLocal("y" + i, "i64");
        }
        const c = f.getCodeBuilder();
        const loadX = [];
        const loadY = [];
        function mulij(i, j) {
          let X, Y;
          if (!loadX[i]) {
            X = c.teeLocal("x" + i, c.i64_load32_u(c.getLocal("x"), i * 4));
            loadX[i] = true;
          } else {
            X = c.getLocal("x" + i);
          }
          if (!loadY[j]) {
            Y = c.teeLocal("y" + j, c.i64_load32_u(c.getLocal("y"), j * 4));
            loadY[j] = true;
          } else {
            Y = c.getLocal("y" + j);
          }
          return c.i64_mul(X, Y);
        }
        let c0 = "c0";
        let c1 = "c1";
        for (let k = 0; k < n32 * 2 - 1; k++) {
          for (let i = Math.max(0, k - n32 + 1); i <= k && i < n32; i++) {
            const j = k - i;
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulij(i, j)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          f.addCode(
            c.i64_store32(
              c.getLocal("r"),
              k * 4,
              c.getLocal(c0)
            )
          );
          [c0, c1] = [c1, c0];
          f.addCode(
            c.setLocal(
              c1,
              c.i64_shr_u(
                c.getLocal(c0),
                c.i64_const(32)
              )
            )
          );
        }
        f.addCode(
          c.i64_store32(
            c.getLocal("r"),
            n32 * 4 * 2 - 4,
            c.getLocal(c0)
          )
        );
      }
      function buildSquare() {
        const f = module3.addFunction(prefix + "_square");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        f.addLocal("c0", "i64");
        f.addLocal("c1", "i64");
        f.addLocal("c0_old", "i64");
        f.addLocal("c1_old", "i64");
        for (let i = 0; i < n32; i++) {
          f.addLocal("x" + i, "i64");
        }
        const c = f.getCodeBuilder();
        const loadX = [];
        function mulij(i, j) {
          let X, Y;
          if (!loadX[i]) {
            X = c.teeLocal("x" + i, c.i64_load32_u(c.getLocal("x"), i * 4));
            loadX[i] = true;
          } else {
            X = c.getLocal("x" + i);
          }
          if (!loadX[j]) {
            Y = c.teeLocal("x" + j, c.i64_load32_u(c.getLocal("x"), j * 4));
            loadX[j] = true;
          } else {
            Y = c.getLocal("x" + j);
          }
          return c.i64_mul(X, Y);
        }
        let c0 = "c0";
        let c1 = "c1";
        let c0_old = "c0_old";
        let c1_old = "c1_old";
        for (let k = 0; k < n32 * 2 - 1; k++) {
          f.addCode(
            c.setLocal(c0, c.i64_const(0)),
            c.setLocal(c1, c.i64_const(0))
          );
          for (let i = Math.max(0, k - n32 + 1); i < k + 1 >> 1 && i < n32; i++) {
            const j = k - i;
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulij(i, j)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          f.addCode(
            c.setLocal(
              c0,
              c.i64_shl(
                c.i64_and(
                  c.getLocal(c0),
                  c.i64_const(4294967295)
                ),
                c.i64_const(1)
              )
            )
          );
          f.addCode(
            c.setLocal(
              c1,
              c.i64_add(
                c.i64_shl(
                  c.getLocal(c1),
                  c.i64_const(1)
                ),
                c.i64_shr_u(
                  c.getLocal(c0),
                  c.i64_const(32)
                )
              )
            )
          );
          if (k % 2 == 0) {
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulij(k >> 1, k >> 1)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          if (k > 0) {
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  c.i64_and(
                    c.getLocal(c0_old),
                    c.i64_const(4294967295)
                  )
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.i64_add(
                    c.getLocal(c1),
                    c.i64_shr_u(
                      c.getLocal(c0),
                      c.i64_const(32)
                    )
                  ),
                  c.getLocal(c1_old)
                )
              )
            );
          }
          f.addCode(
            c.i64_store32(
              c.getLocal("r"),
              k * 4,
              c.getLocal(c0)
            )
          );
          f.addCode(
            c.setLocal(
              c0_old,
              c.getLocal(c1)
            ),
            c.setLocal(
              c1_old,
              c.i64_shr_u(
                c.getLocal(c0_old),
                c.i64_const(32)
              )
            )
          );
        }
        f.addCode(
          c.i64_store32(
            c.getLocal("r"),
            n32 * 4 * 2 - 4,
            c.getLocal(c0_old)
          )
        );
      }
      function buildSquareOld() {
        const f = module3.addFunction(prefix + "_squareOld");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(prefix + "_mul", c.getLocal("x"), c.getLocal("x"), c.getLocal("r")));
      }
      function _buildMul1() {
        const f = module3.addFunction(prefix + "__mul1");
        f.addParam("px", "i32");
        f.addParam("y", "i64");
        f.addParam("pr", "i32");
        f.addLocal("c", "i64");
        const c = f.getCodeBuilder();
        f.addCode(c.setLocal(
          "c",
          c.i64_mul(
            c.i64_load32_u(c.getLocal("px"), 0, 0),
            c.getLocal("y")
          )
        ));
        f.addCode(c.i64_store32(
          c.getLocal("pr"),
          0,
          0,
          c.getLocal("c")
        ));
        for (let i = 1; i < n32; i++) {
          f.addCode(c.setLocal(
            "c",
            c.i64_add(
              c.i64_mul(
                c.i64_load32_u(c.getLocal("px"), 4 * i, 0),
                c.getLocal("y")
              ),
              c.i64_shr_u(c.getLocal("c"), c.i64_const(32))
            )
          ));
          f.addCode(c.i64_store32(
            c.getLocal("pr"),
            i * 4,
            0,
            c.getLocal("c")
          ));
        }
      }
      function _buildAdd1() {
        const f = module3.addFunction(prefix + "__add1");
        f.addParam("x", "i32");
        f.addParam("y", "i64");
        f.addLocal("c", "i64");
        f.addLocal("px", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.setLocal("px", c.getLocal("x")));
        f.addCode(c.setLocal(
          "c",
          c.i64_add(
            c.i64_load32_u(c.getLocal("px"), 0, 0),
            c.getLocal("y")
          )
        ));
        f.addCode(c.i64_store32(
          c.getLocal("px"),
          0,
          0,
          c.getLocal("c")
        ));
        f.addCode(c.setLocal(
          "c",
          c.i64_shr_u(
            c.getLocal("c"),
            c.i64_const(32)
          )
        ));
        f.addCode(c.block(c.loop(
          c.br_if(
            1,
            c.i64_eqz(c.getLocal("c"))
          ),
          c.setLocal(
            "px",
            c.i32_add(
              c.getLocal("px"),
              c.i32_const(4)
            )
          ),
          c.setLocal(
            "c",
            c.i64_add(
              c.i64_load32_u(c.getLocal("px"), 0, 0),
              c.getLocal("c")
            )
          ),
          c.i64_store32(
            c.getLocal("px"),
            0,
            0,
            c.getLocal("c")
          ),
          c.setLocal(
            "c",
            c.i64_shr_u(
              c.getLocal("c"),
              c.i64_const(32)
            )
          ),
          c.br(0)
        )));
      }
      function buildDiv() {
        _buildMul1();
        _buildAdd1();
        const f = module3.addFunction(prefix + "_div");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("c", "i32");
        f.addParam("r", "i32");
        f.addLocal("rr", "i32");
        f.addLocal("cc", "i32");
        f.addLocal("eX", "i32");
        f.addLocal("eY", "i32");
        f.addLocal("sy", "i64");
        f.addLocal("sx", "i64");
        f.addLocal("ec", "i32");
        const c = f.getCodeBuilder();
        const Y = c.i32_const(module3.alloc(n8));
        const Caux = c.i32_const(module3.alloc(n8));
        const Raux = c.i32_const(module3.alloc(n8));
        const C2 = c.getLocal("cc");
        const R = c.getLocal("rr");
        const pr1 = module3.alloc(n8 * 2);
        const R1 = c.i32_const(pr1);
        const R2 = c.i32_const(pr1 + n8);
        f.addCode(c.if(
          c.getLocal("c"),
          c.setLocal("cc", c.getLocal("c")),
          c.setLocal("cc", Caux)
        ));
        f.addCode(c.if(
          c.getLocal("r"),
          c.setLocal("rr", c.getLocal("r")),
          c.setLocal("rr", Raux)
        ));
        f.addCode(c.call(prefix + "_copy", c.getLocal("x"), R));
        f.addCode(c.call(prefix + "_copy", c.getLocal("y"), Y));
        f.addCode(c.call(prefix + "_zero", C2));
        f.addCode(c.call(prefix + "_zero", R1));
        f.addCode(c.setLocal("eX", c.i32_const(n8 - 1)));
        f.addCode(c.setLocal("eY", c.i32_const(n8 - 1)));
        f.addCode(c.block(c.loop(
          c.br_if(
            1,
            c.i32_or(
              c.i32_load8_u(
                c.i32_add(Y, c.getLocal("eY")),
                0,
                0
              ),
              c.i32_eq(
                c.getLocal("eY"),
                c.i32_const(3)
              )
            )
          ),
          c.setLocal("eY", c.i32_sub(c.getLocal("eY"), c.i32_const(1))),
          c.br(0)
        )));
        f.addCode(
          c.setLocal(
            "sy",
            c.i64_add(
              c.i64_load32_u(
                c.i32_sub(
                  c.i32_add(Y, c.getLocal("eY")),
                  c.i32_const(3)
                ),
                0,
                0
              ),
              c.i64_const(1)
            )
          )
        );
        f.addCode(
          c.if(
            c.i64_eq(
              c.getLocal("sy"),
              c.i64_const(1)
            ),
            c.drop(c.i64_div_u(c.i64_const(0), c.i64_const(0)))
          )
        );
        f.addCode(c.block(c.loop(
          // while (eX>7)&&(Y[eX]==0) ex--;
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_or(
                c.i32_load8_u(
                  c.i32_add(R, c.getLocal("eX")),
                  0,
                  0
                ),
                c.i32_eq(
                  c.getLocal("eX"),
                  c.i32_const(7)
                )
              )
            ),
            c.setLocal("eX", c.i32_sub(c.getLocal("eX"), c.i32_const(1))),
            c.br(0)
          )),
          c.setLocal(
            "sx",
            c.i64_load(
              c.i32_sub(
                c.i32_add(R, c.getLocal("eX")),
                c.i32_const(7)
              ),
              0,
              0
            )
          ),
          c.setLocal(
            "sx",
            c.i64_div_u(
              c.getLocal("sx"),
              c.getLocal("sy")
            )
          ),
          c.setLocal(
            "ec",
            c.i32_sub(
              c.i32_sub(
                c.getLocal("eX"),
                c.getLocal("eY")
              ),
              c.i32_const(4)
            )
          ),
          // While greater than 32 bits or ec is neg, shr and inc exp
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_and(
                c.i64_eqz(
                  c.i64_and(
                    c.getLocal("sx"),
                    c.i64_const("0xFFFFFFFF00000000")
                  )
                ),
                c.i32_ge_s(
                  c.getLocal("ec"),
                  c.i32_const(0)
                )
              )
            ),
            c.setLocal(
              "sx",
              c.i64_shr_u(
                c.getLocal("sx"),
                c.i64_const(8)
              )
            ),
            c.setLocal(
              "ec",
              c.i32_add(
                c.getLocal("ec"),
                c.i32_const(1)
              )
            ),
            c.br(0)
          )),
          c.if(
            c.i64_eqz(c.getLocal("sx")),
            [
              ...c.br_if(
                2,
                c.i32_eqz(c.call(prefix + "_gte", R, Y))
              ),
              ...c.setLocal("sx", c.i64_const(1)),
              ...c.setLocal("ec", c.i32_const(0))
            ]
          ),
          c.call(prefix + "__mul1", Y, c.getLocal("sx"), R2),
          c.drop(c.call(
            prefix + "_sub",
            R,
            c.i32_sub(R2, c.getLocal("ec")),
            R
          )),
          c.call(
            prefix + "__add1",
            c.i32_add(C2, c.getLocal("ec")),
            c.getLocal("sx")
          ),
          c.br(0)
        )));
      }
      function buildInverseMod() {
        const f = module3.addFunction(prefix + "_inverseMod");
        f.addParam("px", "i32");
        f.addParam("pm", "i32");
        f.addParam("pr", "i32");
        f.addLocal("t", "i32");
        f.addLocal("newt", "i32");
        f.addLocal("r", "i32");
        f.addLocal("qq", "i32");
        f.addLocal("qr", "i32");
        f.addLocal("newr", "i32");
        f.addLocal("swp", "i32");
        f.addLocal("x", "i32");
        f.addLocal("signt", "i32");
        f.addLocal("signnewt", "i32");
        f.addLocal("signx", "i32");
        const c = f.getCodeBuilder();
        const aux1 = c.i32_const(module3.alloc(n8));
        const aux2 = c.i32_const(module3.alloc(n8));
        const aux3 = c.i32_const(module3.alloc(n8));
        const aux4 = c.i32_const(module3.alloc(n8));
        const aux5 = c.i32_const(module3.alloc(n8));
        const aux6 = c.i32_const(module3.alloc(n8));
        const mulBuff = c.i32_const(module3.alloc(n8 * 2));
        const aux7 = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.setLocal("t", aux1),
          c.call(prefix + "_zero", aux1),
          c.setLocal("signt", c.i32_const(0))
        );
        f.addCode(
          c.setLocal("r", aux2),
          c.call(prefix + "_copy", c.getLocal("pm"), aux2)
        );
        f.addCode(
          c.setLocal("newt", aux3),
          c.call(prefix + "_one", aux3),
          c.setLocal("signnewt", c.i32_const(0))
        );
        f.addCode(
          c.setLocal("newr", aux4),
          c.call(prefix + "_copy", c.getLocal("px"), aux4)
        );
        f.addCode(c.setLocal("qq", aux5));
        f.addCode(c.setLocal("qr", aux6));
        f.addCode(c.setLocal("x", aux7));
        f.addCode(c.block(c.loop(
          c.br_if(
            1,
            c.call(prefix + "_isZero", c.getLocal("newr"))
          ),
          c.call(prefix + "_div", c.getLocal("r"), c.getLocal("newr"), c.getLocal("qq"), c.getLocal("qr")),
          c.call(prefix + "_mul", c.getLocal("qq"), c.getLocal("newt"), mulBuff),
          c.if(
            c.getLocal("signt"),
            c.if(
              c.getLocal("signnewt"),
              c.if(
                c.call(prefix + "_gte", mulBuff, c.getLocal("t")),
                [
                  ...c.drop(c.call(prefix + "_sub", mulBuff, c.getLocal("t"), c.getLocal("x"))),
                  ...c.setLocal("signx", c.i32_const(0))
                ],
                [
                  ...c.drop(c.call(prefix + "_sub", c.getLocal("t"), mulBuff, c.getLocal("x"))),
                  ...c.setLocal("signx", c.i32_const(1))
                ]
              ),
              [
                ...c.drop(c.call(prefix + "_add", mulBuff, c.getLocal("t"), c.getLocal("x"))),
                ...c.setLocal("signx", c.i32_const(1))
              ]
            ),
            c.if(
              c.getLocal("signnewt"),
              [
                ...c.drop(c.call(prefix + "_add", mulBuff, c.getLocal("t"), c.getLocal("x"))),
                ...c.setLocal("signx", c.i32_const(0))
              ],
              c.if(
                c.call(prefix + "_gte", c.getLocal("t"), mulBuff),
                [
                  ...c.drop(c.call(prefix + "_sub", c.getLocal("t"), mulBuff, c.getLocal("x"))),
                  ...c.setLocal("signx", c.i32_const(0))
                ],
                [
                  ...c.drop(c.call(prefix + "_sub", mulBuff, c.getLocal("t"), c.getLocal("x"))),
                  ...c.setLocal("signx", c.i32_const(1))
                ]
              )
            )
          ),
          c.setLocal("swp", c.getLocal("t")),
          c.setLocal("t", c.getLocal("newt")),
          c.setLocal("newt", c.getLocal("x")),
          c.setLocal("x", c.getLocal("swp")),
          c.setLocal("signt", c.getLocal("signnewt")),
          c.setLocal("signnewt", c.getLocal("signx")),
          c.setLocal("swp", c.getLocal("r")),
          c.setLocal("r", c.getLocal("newr")),
          c.setLocal("newr", c.getLocal("qr")),
          c.setLocal("qr", c.getLocal("swp")),
          c.br(0)
        )));
        f.addCode(c.if(
          c.getLocal("signt"),
          c.drop(c.call(prefix + "_sub", c.getLocal("pm"), c.getLocal("t"), c.getLocal("pr"))),
          c.call(prefix + "_copy", c.getLocal("t"), c.getLocal("pr"))
        ));
      }
      buildCopy();
      buildZero();
      buildIsZero();
      buildOne();
      buildEq();
      buildGte();
      buildAdd();
      buildSub();
      buildMul();
      buildSquare();
      buildSquareOld();
      buildDiv();
      buildInverseMod();
      module3.exportFunction(prefix + "_copy");
      module3.exportFunction(prefix + "_zero");
      module3.exportFunction(prefix + "_one");
      module3.exportFunction(prefix + "_isZero");
      module3.exportFunction(prefix + "_eq");
      module3.exportFunction(prefix + "_gte");
      module3.exportFunction(prefix + "_add");
      module3.exportFunction(prefix + "_sub");
      module3.exportFunction(prefix + "_mul");
      module3.exportFunction(prefix + "_square");
      module3.exportFunction(prefix + "_squareOld");
      module3.exportFunction(prefix + "_div");
      module3.exportFunction(prefix + "_inverseMod");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_timesscalar.js
var require_build_timesscalar = __commonJS({
  "node_modules/wasmcurves/src/build_timesscalar.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildTimesScalar(module3, fnName, elementLen, opAB, opAA, opCopy, opInit) {
      const f = module3.addFunction(fnName);
      f.addParam("base", "i32");
      f.addParam("scalar", "i32");
      f.addParam("scalarLength", "i32");
      f.addParam("r", "i32");
      f.addLocal("i", "i32");
      f.addLocal("b", "i32");
      const c = f.getCodeBuilder();
      const aux = c.i32_const(module3.alloc(elementLen));
      f.addCode(
        c.if(
          c.i32_eqz(c.getLocal("scalarLength")),
          [
            ...c.call(opInit, c.getLocal("r")),
            ...c.ret([])
          ]
        )
      );
      f.addCode(c.call(opCopy, c.getLocal("base"), aux));
      f.addCode(c.call(opInit, c.getLocal("r")));
      f.addCode(c.setLocal("i", c.getLocal("scalarLength")));
      f.addCode(c.block(c.loop(
        c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
        c.setLocal(
          "b",
          c.i32_load8_u(
            c.i32_add(
              c.getLocal("scalar"),
              c.getLocal("i")
            )
          )
        ),
        ...innerLoop(),
        c.br_if(1, c.i32_eqz(c.getLocal("i"))),
        c.br(0)
      )));
      function innerLoop() {
        const code = [];
        for (let i = 0; i < 8; i++) {
          code.push(
            ...c.call(opAA, c.getLocal("r"), c.getLocal("r")),
            ...c.if(
              c.i32_ge_u(c.getLocal("b"), c.i32_const(128 >> i)),
              [
                ...c.setLocal(
                  "b",
                  c.i32_sub(
                    c.getLocal("b"),
                    c.i32_const(128 >> i)
                  )
                ),
                ...c.call(opAB, c.getLocal("r"), aux, c.getLocal("r"))
              ]
            )
          );
        }
        return code;
      }
    };
  }
});

// node_modules/wasmcurves/src/build_batchinverse.js
var require_build_batchinverse = __commonJS({
  "node_modules/wasmcurves/src/build_batchinverse.js"(exports2, module2) {
    "use strict";
    module2.exports = buildBatchInverse;
    function buildBatchInverse(module3, prefix) {
      const n8 = module3.modules[prefix].n64 * 8;
      const f = module3.addFunction(prefix + "_batchInverse");
      f.addParam("pIn", "i32");
      f.addParam("inStep", "i32");
      f.addParam("n", "i32");
      f.addParam("pOut", "i32");
      f.addParam("outStep", "i32");
      f.addLocal("itAux", "i32");
      f.addLocal("itIn", "i32");
      f.addLocal("itOut", "i32");
      f.addLocal("i", "i32");
      const c = f.getCodeBuilder();
      const AUX = c.i32_const(module3.alloc(n8));
      f.addCode(
        c.setLocal("itAux", c.i32_load(c.i32_const(0))),
        c.i32_store(
          c.i32_const(0),
          c.i32_add(
            c.getLocal("itAux"),
            c.i32_mul(
              c.i32_add(
                c.getLocal("n"),
                c.i32_const(1)
              ),
              c.i32_const(n8)
            )
          )
        )
      );
      f.addCode(
        // aux[0] = a;
        c.call(prefix + "_one", c.getLocal("itAux")),
        // for (i=0;i<n;i++) aux[i] = aux[i-1]*in[i]
        c.setLocal("itIn", c.getLocal("pIn")),
        c.setLocal("itAux", c.i32_add(c.getLocal("itAux"), c.i32_const(n8))),
        c.setLocal("i", c.i32_const(0)),
        c.block(c.loop(
          c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
          c.if(
            c.call(prefix + "_isZero", c.getLocal("itIn")),
            c.call(
              prefix + "_copy",
              c.i32_sub(c.getLocal("itAux"), c.i32_const(n8)),
              c.getLocal("itAux")
            ),
            c.call(
              prefix + "_mul",
              c.getLocal("itIn"),
              c.i32_sub(c.getLocal("itAux"), c.i32_const(n8)),
              c.getLocal("itAux")
            )
          ),
          c.setLocal("itIn", c.i32_add(c.getLocal("itIn"), c.getLocal("inStep"))),
          c.setLocal("itAux", c.i32_add(c.getLocal("itAux"), c.i32_const(n8))),
          c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
          c.br(0)
        )),
        // point to the last
        c.setLocal("itIn", c.i32_sub(c.getLocal("itIn"), c.getLocal("inStep"))),
        c.setLocal("itAux", c.i32_sub(c.getLocal("itAux"), c.i32_const(n8))),
        // itOut = pOut + (n-1)*stepOut   // Point to the last
        c.setLocal(
          "itOut",
          c.i32_add(
            c.getLocal("pOut"),
            c.i32_mul(
              c.i32_sub(c.getLocal("n"), c.i32_const(1)),
              c.getLocal("outStep")
            )
          )
        ),
        // aux[n-1] = 1/aux[n-1]
        c.call(prefix + "_inverse", c.getLocal("itAux"), c.getLocal("itAux")),
        c.block(c.loop(
          c.br_if(1, c.i32_eqz(c.getLocal("i"))),
          c.if(
            c.call(prefix + "_isZero", c.getLocal("itIn")),
            [
              ...c.call(
                prefix + "_copy",
                c.getLocal("itAux"),
                c.i32_sub(c.getLocal("itAux"), c.i32_const(n8))
              ),
              ...c.call(
                prefix + "_zero",
                c.getLocal("itOut")
              )
            ],
            [
              ...c.call(prefix + "_copy", c.i32_sub(c.getLocal("itAux"), c.i32_const(n8)), AUX),
              ...c.call(
                prefix + "_mul",
                c.getLocal("itAux"),
                c.getLocal("itIn"),
                c.i32_sub(c.getLocal("itAux"), c.i32_const(n8))
              ),
              ...c.call(
                prefix + "_mul",
                c.getLocal("itAux"),
                AUX,
                c.getLocal("itOut")
              )
            ]
          ),
          c.setLocal("itIn", c.i32_sub(c.getLocal("itIn"), c.getLocal("inStep"))),
          c.setLocal("itOut", c.i32_sub(c.getLocal("itOut"), c.getLocal("outStep"))),
          c.setLocal("itAux", c.i32_sub(c.getLocal("itAux"), c.i32_const(n8))),
          c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
          c.br(0)
        ))
      );
      f.addCode(
        c.i32_store(
          c.i32_const(0),
          c.getLocal("itAux")
        )
      );
    }
  }
});

// node_modules/wasmcurves/src/build_batchconvertion.js
var require_build_batchconvertion = __commonJS({
  "node_modules/wasmcurves/src/build_batchconvertion.js"(exports2, module2) {
    "use strict";
    module2.exports = buildBatchConvertion;
    function buildBatchConvertion(module3, fnName, internalFnName, sizeIn, sizeOut, reverse) {
      if (typeof reverse === "undefined") {
        if (sizeIn < sizeOut) {
          reverse = true;
        } else {
          reverse = false;
        }
      }
      const f = module3.addFunction(fnName);
      f.addParam("pIn", "i32");
      f.addParam("n", "i32");
      f.addParam("pOut", "i32");
      f.addLocal("i", "i32");
      f.addLocal("itIn", "i32");
      f.addLocal("itOut", "i32");
      const c = f.getCodeBuilder();
      if (reverse) {
        f.addCode(
          c.setLocal(
            "itIn",
            c.i32_add(
              c.getLocal("pIn"),
              c.i32_mul(
                c.i32_sub(
                  c.getLocal("n"),
                  c.i32_const(1)
                ),
                c.i32_const(sizeIn)
              )
            )
          ),
          c.setLocal(
            "itOut",
            c.i32_add(
              c.getLocal("pOut"),
              c.i32_mul(
                c.i32_sub(
                  c.getLocal("n"),
                  c.i32_const(1)
                ),
                c.i32_const(sizeOut)
              )
            )
          ),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
            c.call(internalFnName, c.getLocal("itIn"), c.getLocal("itOut")),
            c.setLocal("itIn", c.i32_sub(c.getLocal("itIn"), c.i32_const(sizeIn))),
            c.setLocal("itOut", c.i32_sub(c.getLocal("itOut"), c.i32_const(sizeOut))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      } else {
        f.addCode(
          c.setLocal("itIn", c.getLocal("pIn")),
          c.setLocal("itOut", c.getLocal("pOut")),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
            c.call(internalFnName, c.getLocal("itIn"), c.getLocal("itOut")),
            c.setLocal("itIn", c.i32_add(c.getLocal("itIn"), c.i32_const(sizeIn))),
            c.setLocal("itOut", c.i32_add(c.getLocal("itOut"), c.i32_const(sizeOut))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
    }
  }
});

// node_modules/wasmcurves/src/build_batchop.js
var require_build_batchop = __commonJS({
  "node_modules/wasmcurves/src/build_batchop.js"(exports2, module2) {
    "use strict";
    module2.exports = buildBatchConvertion;
    function buildBatchConvertion(module3, fnName, internalFnName, sizeIn, sizeOut, reverse) {
      if (typeof reverse === "undefined") {
        if (sizeIn < sizeOut) {
          reverse = true;
        } else {
          reverse = false;
        }
      }
      const f = module3.addFunction(fnName);
      f.addParam("pIn1", "i32");
      f.addParam("pIn2", "i32");
      f.addParam("n", "i32");
      f.addParam("pOut", "i32");
      f.addLocal("i", "i32");
      f.addLocal("itIn1", "i32");
      f.addLocal("itIn2", "i32");
      f.addLocal("itOut", "i32");
      const c = f.getCodeBuilder();
      if (reverse) {
        f.addCode(
          c.setLocal(
            "itIn1",
            c.i32_add(
              c.getLocal("pIn1"),
              c.i32_mul(
                c.i32_sub(
                  c.getLocal("n"),
                  c.i32_const(1)
                ),
                c.i32_const(sizeIn)
              )
            )
          ),
          c.setLocal(
            "itIn2",
            c.i32_add(
              c.getLocal("pIn2"),
              c.i32_mul(
                c.i32_sub(
                  c.getLocal("n"),
                  c.i32_const(1)
                ),
                c.i32_const(sizeIn)
              )
            )
          ),
          c.setLocal(
            "itOut",
            c.i32_add(
              c.getLocal("pOut"),
              c.i32_mul(
                c.i32_sub(
                  c.getLocal("n"),
                  c.i32_const(1)
                ),
                c.i32_const(sizeOut)
              )
            )
          ),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
            c.call(internalFnName, c.getLocal("itIn1"), c.getLocal("itIn2"), c.getLocal("itOut")),
            c.setLocal("itIn1", c.i32_sub(c.getLocal("itIn1"), c.i32_const(sizeIn))),
            c.setLocal("itIn2", c.i32_sub(c.getLocal("itIn2"), c.i32_const(sizeIn))),
            c.setLocal("itOut", c.i32_sub(c.getLocal("itOut"), c.i32_const(sizeOut))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      } else {
        f.addCode(
          c.setLocal("itIn1", c.getLocal("pIn1")),
          c.setLocal("itIn2", c.getLocal("pIn2")),
          c.setLocal("itOut", c.getLocal("pOut")),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
            c.call(internalFnName, c.getLocal("itIn1"), c.getLocal("itIn2"), c.getLocal("itOut")),
            c.setLocal("itIn1", c.i32_add(c.getLocal("itIn1"), c.i32_const(sizeIn))),
            c.setLocal("itIn2", c.i32_add(c.getLocal("itIn2"), c.i32_const(sizeIn))),
            c.setLocal("itOut", c.i32_add(c.getLocal("itOut"), c.i32_const(sizeOut))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
    }
  }
});

// node_modules/wasmcurves/src/bigint.js
var require_bigint = __commonJS({
  "node_modules/wasmcurves/src/bigint.js"(exports2, module2) {
    "use strict";
    function compare(a, b) {
      return a === b ? 0 : a > b ? 1 : -1;
    }
    function square(n) {
      return n * n;
    }
    function isOdd2(n) {
      return n % 2n !== 0n;
    }
    function isEven(n) {
      return n % 2n === 0n;
    }
    function isNegative2(n) {
      return n < 0n;
    }
    function isPositive(n) {
      return n > 0n;
    }
    function bitLength2(n) {
      if (isNegative2(n)) {
        return n.toString(2).length - 1;
      } else {
        return n.toString(2).length;
      }
    }
    function abs(n) {
      return n < 0n ? -n : n;
    }
    function isUnit(n) {
      return abs(n) === 1n;
    }
    function modInv(a, n) {
      var t = 0n, newT = 1n, r = n, newR = abs(a), q, lastT, lastR;
      while (newR !== 0n) {
        q = r / newR;
        lastT = t;
        lastR = r;
        t = newT;
        r = newR;
        newT = lastT - q * newT;
        newR = lastR - q * newR;
      }
      if (!isUnit(r)) throw new Error(a.toString() + " and " + n.toString() + " are not co-prime");
      if (compare(t, 0n) === -1) {
        t = t + n;
      }
      if (isNegative2(a)) {
        return -t;
      }
      return t;
    }
    function modPow(n, exp2, mod2) {
      if (mod2 === 0n) throw new Error("Cannot take modPow with modulus 0");
      var r = 1n, base = n % mod2;
      if (isNegative2(exp2)) {
        exp2 = exp2 * -1n;
        base = modInv(base, mod2);
      }
      while (isPositive(exp2)) {
        if (base === 0n) return 0n;
        if (isOdd2(exp2)) r = r * base % mod2;
        exp2 = exp2 / 2n;
        base = square(base) % mod2;
      }
      return r;
    }
    function compareAbs(a, b) {
      a = a >= 0n ? a : -a;
      b = b >= 0n ? b : -b;
      return a === b ? 0 : a > b ? 1 : -1;
    }
    function isDivisibleBy(a, n) {
      if (n === 0n) return false;
      if (isUnit(n)) return true;
      if (compareAbs(n, 2n) === 0) return isEven(a);
      return a % n === 0n;
    }
    function isBasicPrime(v) {
      var n = abs(v);
      if (isUnit(n)) return false;
      if (n === 2n || n === 3n || n === 5n) return true;
      if (isEven(n) || isDivisibleBy(n, 3n) || isDivisibleBy(n, 5n)) return false;
      if (n < 49n) return true;
    }
    function prev(n) {
      return n - 1n;
    }
    function millerRabinTest(n, a) {
      var nPrev = prev(n), b = nPrev, r = 0, d, i, x;
      while (isEven(b)) b = b / 2n, r++;
      next: for (i = 0; i < a.length; i++) {
        if (n < a[i]) continue;
        x = modPow(BigInt(a[i]), b, n);
        if (isUnit(x) || x === nPrev) continue;
        for (d = r - 1; d != 0; d--) {
          x = square(x) % n;
          if (isUnit(x)) return false;
          if (x === nPrev) continue next;
        }
        return false;
      }
      return true;
    }
    function isPrime(p) {
      var isPrime2 = isBasicPrime(p);
      if (isPrime2 !== void 0) return isPrime2;
      var n = abs(p);
      var bits2 = bitLength2(n);
      if (bits2 <= 64)
        return millerRabinTest(n, [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37]);
      var logN = Math.log(2) * Number(bits2);
      var t = Math.ceil(logN);
      for (var a = [], i = 0; i < t; i++) {
        a.push(BigInt(i + 2));
      }
      return millerRabinTest(n, a);
    }
    module2.exports.bitLength = bitLength2;
    module2.exports.isOdd = isOdd2;
    module2.exports.isNegative = isNegative2;
    module2.exports.abs = abs;
    module2.exports.isUnit = isUnit;
    module2.exports.compare = compare;
    module2.exports.modInv = modInv;
    module2.exports.modPow = modPow;
    module2.exports.isPrime = isPrime;
    module2.exports.square = square;
  }
});

// node_modules/wasmcurves/src/build_f1m.js
var require_build_f1m = __commonJS({
  "node_modules/wasmcurves/src/build_f1m.js"(exports2, module2) {
    "use strict";
    var buildInt = require_build_int();
    var utils = require_utils();
    var buildExp = require_build_timesscalar();
    var buildBatchInverse = require_build_batchinverse();
    var buildBatchConvertion = require_build_batchconvertion();
    var buildBatchOp = require_build_batchop();
    var { bitLength: bitLength2, modInv, modPow, isPrime, isOdd: isOdd2, square } = require_bigint();
    module2.exports = function buildF1m(module3, _q, _prefix, _intPrefix) {
      const q = BigInt(_q);
      const n64 = Math.floor((bitLength2(q - 1n) - 1) / 64) + 1;
      const n32 = n64 * 2;
      const n8 = n64 * 8;
      const prefix = _prefix || "f1m";
      if (module3.modules[prefix]) return prefix;
      const intPrefix = buildInt(module3, n64, _intPrefix);
      const pq = module3.alloc(n8, utils.bigInt2BytesLE(q, n8));
      const pR2 = module3.alloc(utils.bigInt2BytesLE(square(1n << BigInt(n64 * 64)) % q, n8));
      const pOne = module3.alloc(utils.bigInt2BytesLE((1n << BigInt(n64 * 64)) % q, n8));
      const pZero = module3.alloc(utils.bigInt2BytesLE(0n, n8));
      const _minusOne = q - 1n;
      const _e = _minusOne >> 1n;
      const pe = module3.alloc(n8, utils.bigInt2BytesLE(_e, n8));
      const _ePlusOne = _e + 1n;
      const pePlusOne = module3.alloc(n8, utils.bigInt2BytesLE(_ePlusOne, n8));
      module3.modules[prefix] = {
        pq,
        pR2,
        n64,
        q,
        pOne,
        pZero,
        pePlusOne
      };
      function buildOne() {
        const f = module3.addFunction(prefix + "_one");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(intPrefix + "_copy", c.i32_const(pOne), c.getLocal("pr")));
      }
      function buildAdd() {
        const f = module3.addFunction(prefix + "_add");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.if(
            c.call(intPrefix + "_add", c.getLocal("x"), c.getLocal("y"), c.getLocal("r")),
            c.drop(c.call(intPrefix + "_sub", c.getLocal("r"), c.i32_const(pq), c.getLocal("r"))),
            c.if(
              c.call(intPrefix + "_gte", c.getLocal("r"), c.i32_const(pq)),
              c.drop(c.call(intPrefix + "_sub", c.getLocal("r"), c.i32_const(pq), c.getLocal("r")))
            )
          )
        );
      }
      function buildSub() {
        const f = module3.addFunction(prefix + "_sub");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.if(
            c.call(intPrefix + "_sub", c.getLocal("x"), c.getLocal("y"), c.getLocal("r")),
            c.drop(c.call(intPrefix + "_add", c.getLocal("r"), c.i32_const(pq), c.getLocal("r")))
          )
        );
      }
      function buildNeg() {
        const f = module3.addFunction(prefix + "_neg");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(prefix + "_sub", c.i32_const(pZero), c.getLocal("x"), c.getLocal("r"))
        );
      }
      function buildIsNegative() {
        const f = module3.addFunction(prefix + "_isNegative");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.call(prefix + "_fromMontgomery", c.getLocal("x"), AUX),
          c.call(intPrefix + "_gte", AUX, c.i32_const(pePlusOne))
        );
      }
      function buildSign() {
        const f = module3.addFunction(prefix + "_sign");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(intPrefix + "_isZero", c.getLocal("x")),
            c.ret(c.i32_const(0))
          ),
          c.call(prefix + "_fromMontgomery", c.getLocal("x"), AUX),
          c.if(
            c.call(intPrefix + "_gte", AUX, c.i32_const(pePlusOne)),
            c.ret(c.i32_const(-1))
          ),
          c.ret(c.i32_const(1))
        );
      }
      function buildMReduct() {
        const carries = module3.alloc(n32 * n32 * 8);
        const f = module3.addFunction(prefix + "_mReduct");
        f.addParam("t", "i32");
        f.addParam("r", "i32");
        f.addLocal("np32", "i64");
        f.addLocal("c", "i64");
        f.addLocal("m", "i64");
        const c = f.getCodeBuilder();
        const np32 = Number(0x100000000n - modInv(q, 0x100000000n));
        f.addCode(c.setLocal("np32", c.i64_const(np32)));
        for (let i = 0; i < n32; i++) {
          f.addCode(c.setLocal("c", c.i64_const(0)));
          f.addCode(
            c.setLocal(
              "m",
              c.i64_and(
                c.i64_mul(
                  c.i64_load32_u(c.getLocal("t"), i * 4),
                  c.getLocal("np32")
                ),
                c.i64_const("0xFFFFFFFF")
              )
            )
          );
          for (let j = 0; j < n32; j++) {
            f.addCode(
              c.setLocal(
                "c",
                c.i64_add(
                  c.i64_add(
                    c.i64_load32_u(c.getLocal("t"), (i + j) * 4),
                    c.i64_shr_u(c.getLocal("c"), c.i64_const(32))
                  ),
                  c.i64_mul(
                    c.i64_load32_u(c.i32_const(pq), j * 4),
                    c.getLocal("m")
                  )
                )
              )
            );
            f.addCode(
              c.i64_store32(
                c.getLocal("t"),
                (i + j) * 4,
                c.getLocal("c")
              )
            );
          }
          f.addCode(
            c.i64_store32(
              c.i32_const(carries),
              i * 4,
              c.i64_shr_u(c.getLocal("c"), c.i64_const(32))
            )
          );
        }
        f.addCode(
          c.call(
            prefix + "_add",
            c.i32_const(carries),
            c.i32_add(
              c.getLocal("t"),
              c.i32_const(n32 * 4)
            ),
            c.getLocal("r")
          )
        );
      }
      function buildMul() {
        const f = module3.addFunction(prefix + "_mul");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        f.addLocal("c0", "i64");
        f.addLocal("c1", "i64");
        f.addLocal("np32", "i64");
        for (let i = 0; i < n32; i++) {
          f.addLocal("x" + i, "i64");
          f.addLocal("y" + i, "i64");
          f.addLocal("m" + i, "i64");
          f.addLocal("q" + i, "i64");
        }
        const c = f.getCodeBuilder();
        const np32 = Number(0x100000000n - modInv(q, 0x100000000n));
        f.addCode(c.setLocal("np32", c.i64_const(np32)));
        const loadX = [];
        const loadY = [];
        const loadQ = [];
        function mulij(i, j) {
          let X, Y;
          if (!loadX[i]) {
            X = c.teeLocal("x" + i, c.i64_load32_u(c.getLocal("x"), i * 4));
            loadX[i] = true;
          } else {
            X = c.getLocal("x" + i);
          }
          if (!loadY[j]) {
            Y = c.teeLocal("y" + j, c.i64_load32_u(c.getLocal("y"), j * 4));
            loadY[j] = true;
          } else {
            Y = c.getLocal("y" + j);
          }
          return c.i64_mul(X, Y);
        }
        function mulqm(i, j) {
          let Q, M2;
          if (!loadQ[i]) {
            Q = c.teeLocal("q" + i, c.i64_load32_u(c.i32_const(0), pq + i * 4));
            loadQ[i] = true;
          } else {
            Q = c.getLocal("q" + i);
          }
          M2 = c.getLocal("m" + j);
          return c.i64_mul(Q, M2);
        }
        let c0 = "c0";
        let c1 = "c1";
        for (let k = 0; k < n32 * 2 - 1; k++) {
          for (let i = Math.max(0, k - n32 + 1); i <= k && i < n32; i++) {
            const j = k - i;
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulij(i, j)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          for (let i = Math.max(1, k - n32 + 1); i <= k && i < n32; i++) {
            const j = k - i;
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulqm(i, j)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          if (k < n32) {
            f.addCode(
              c.setLocal(
                "m" + k,
                c.i64_and(
                  c.i64_mul(
                    c.i64_and(
                      c.getLocal(c0),
                      c.i64_const(4294967295)
                    ),
                    c.getLocal("np32")
                  ),
                  c.i64_const("0xFFFFFFFF")
                )
              )
            );
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulqm(0, k)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          if (k >= n32) {
            f.addCode(
              c.i64_store32(
                c.getLocal("r"),
                (k - n32) * 4,
                c.getLocal(c0)
              )
            );
          }
          [c0, c1] = [c1, c0];
          f.addCode(
            c.setLocal(
              c1,
              c.i64_shr_u(
                c.getLocal(c0),
                c.i64_const(32)
              )
            )
          );
        }
        f.addCode(
          c.i64_store32(
            c.getLocal("r"),
            n32 * 4 - 4,
            c.getLocal(c0)
          )
        );
        f.addCode(
          c.if(
            c.i32_wrap_i64(c.getLocal(c1)),
            c.drop(c.call(intPrefix + "_sub", c.getLocal("r"), c.i32_const(pq), c.getLocal("r"))),
            c.if(
              c.call(intPrefix + "_gte", c.getLocal("r"), c.i32_const(pq)),
              c.drop(c.call(intPrefix + "_sub", c.getLocal("r"), c.i32_const(pq), c.getLocal("r")))
            )
          )
        );
      }
      function buildSquare() {
        const f = module3.addFunction(prefix + "_square");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        f.addLocal("c0", "i64");
        f.addLocal("c1", "i64");
        f.addLocal("c0_old", "i64");
        f.addLocal("c1_old", "i64");
        f.addLocal("np32", "i64");
        for (let i = 0; i < n32; i++) {
          f.addLocal("x" + i, "i64");
          f.addLocal("m" + i, "i64");
          f.addLocal("q" + i, "i64");
        }
        const c = f.getCodeBuilder();
        const np32 = Number(0x100000000n - modInv(q, 0x100000000n));
        f.addCode(c.setLocal("np32", c.i64_const(np32)));
        const loadX = [];
        const loadQ = [];
        function mulij(i, j) {
          let X, Y;
          if (!loadX[i]) {
            X = c.teeLocal("x" + i, c.i64_load32_u(c.getLocal("x"), i * 4));
            loadX[i] = true;
          } else {
            X = c.getLocal("x" + i);
          }
          if (!loadX[j]) {
            Y = c.teeLocal("x" + j, c.i64_load32_u(c.getLocal("x"), j * 4));
            loadX[j] = true;
          } else {
            Y = c.getLocal("x" + j);
          }
          return c.i64_mul(X, Y);
        }
        function mulqm(i, j) {
          let Q, M2;
          if (!loadQ[i]) {
            Q = c.teeLocal("q" + i, c.i64_load32_u(c.i32_const(0), pq + i * 4));
            loadQ[i] = true;
          } else {
            Q = c.getLocal("q" + i);
          }
          M2 = c.getLocal("m" + j);
          return c.i64_mul(Q, M2);
        }
        let c0 = "c0";
        let c1 = "c1";
        let c0_old = "c0_old";
        let c1_old = "c1_old";
        for (let k = 0; k < n32 * 2 - 1; k++) {
          f.addCode(
            c.setLocal(c0, c.i64_const(0)),
            c.setLocal(c1, c.i64_const(0))
          );
          for (let i = Math.max(0, k - n32 + 1); i < k + 1 >> 1 && i < n32; i++) {
            const j = k - i;
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulij(i, j)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          f.addCode(
            c.setLocal(
              c0,
              c.i64_shl(
                c.i64_and(
                  c.getLocal(c0),
                  c.i64_const(4294967295)
                ),
                c.i64_const(1)
              )
            )
          );
          f.addCode(
            c.setLocal(
              c1,
              c.i64_add(
                c.i64_shl(
                  c.getLocal(c1),
                  c.i64_const(1)
                ),
                c.i64_shr_u(
                  c.getLocal(c0),
                  c.i64_const(32)
                )
              )
            )
          );
          if (k % 2 == 0) {
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulij(k >> 1, k >> 1)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          if (k > 0) {
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  c.i64_and(
                    c.getLocal(c0_old),
                    c.i64_const(4294967295)
                  )
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.i64_add(
                    c.getLocal(c1),
                    c.i64_shr_u(
                      c.getLocal(c0),
                      c.i64_const(32)
                    )
                  ),
                  c.getLocal(c1_old)
                )
              )
            );
          }
          for (let i = Math.max(1, k - n32 + 1); i <= k && i < n32; i++) {
            const j = k - i;
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulqm(i, j)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          if (k < n32) {
            f.addCode(
              c.setLocal(
                "m" + k,
                c.i64_and(
                  c.i64_mul(
                    c.i64_and(
                      c.getLocal(c0),
                      c.i64_const(4294967295)
                    ),
                    c.getLocal("np32")
                  ),
                  c.i64_const("0xFFFFFFFF")
                )
              )
            );
            f.addCode(
              c.setLocal(
                c0,
                c.i64_add(
                  c.i64_and(
                    c.getLocal(c0),
                    c.i64_const(4294967295)
                  ),
                  mulqm(0, k)
                )
              )
            );
            f.addCode(
              c.setLocal(
                c1,
                c.i64_add(
                  c.getLocal(c1),
                  c.i64_shr_u(
                    c.getLocal(c0),
                    c.i64_const(32)
                  )
                )
              )
            );
          }
          if (k >= n32) {
            f.addCode(
              c.i64_store32(
                c.getLocal("r"),
                (k - n32) * 4,
                c.getLocal(c0)
              )
            );
          }
          f.addCode(
            c.setLocal(
              c0_old,
              c.getLocal(c1)
            ),
            c.setLocal(
              c1_old,
              c.i64_shr_u(
                c.getLocal(c0_old),
                c.i64_const(32)
              )
            )
          );
        }
        f.addCode(
          c.i64_store32(
            c.getLocal("r"),
            n32 * 4 - 4,
            c.getLocal(c0_old)
          )
        );
        f.addCode(
          c.if(
            c.i32_wrap_i64(c.getLocal(c1_old)),
            c.drop(c.call(intPrefix + "_sub", c.getLocal("r"), c.i32_const(pq), c.getLocal("r"))),
            c.if(
              c.call(intPrefix + "_gte", c.getLocal("r"), c.i32_const(pq)),
              c.drop(c.call(intPrefix + "_sub", c.getLocal("r"), c.i32_const(pq), c.getLocal("r")))
            )
          )
        );
      }
      function buildSquareOld() {
        const f = module3.addFunction(prefix + "_squareOld");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(prefix + "_mul", c.getLocal("x"), c.getLocal("x"), c.getLocal("r")));
      }
      function buildToMontgomery() {
        const f = module3.addFunction(prefix + "_toMontgomery");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(prefix + "_mul", c.getLocal("x"), c.i32_const(pR2), c.getLocal("r")));
      }
      function buildFromMontgomery() {
        const pAux2 = module3.alloc(n8 * 2);
        const f = module3.addFunction(prefix + "_fromMontgomery");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(intPrefix + "_copy", c.getLocal("x"), c.i32_const(pAux2)));
        f.addCode(c.call(intPrefix + "_zero", c.i32_const(pAux2 + n8)));
        f.addCode(c.call(prefix + "_mReduct", c.i32_const(pAux2), c.getLocal("r")));
      }
      function buildInverse() {
        const f = module3.addFunction(prefix + "_inverse");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(prefix + "_fromMontgomery", c.getLocal("x"), c.getLocal("r")));
        f.addCode(c.call(intPrefix + "_inverseMod", c.getLocal("r"), c.i32_const(pq), c.getLocal("r")));
        f.addCode(c.call(prefix + "_toMontgomery", c.getLocal("r"), c.getLocal("r")));
      }
      let _nqr = 2n;
      if (isPrime(q)) {
        while (modPow(_nqr, _e, q) !== _minusOne) _nqr = _nqr + 1n;
      }
      let s2 = 0;
      let _t = _minusOne;
      while (!isOdd2(_t) && _t !== 0n) {
        s2++;
        _t = _t >> 1n;
      }
      const pt = module3.alloc(n8, utils.bigInt2BytesLE(_t, n8));
      const _nqrToT = modPow(_nqr, _t, q);
      const pNqrToT = module3.alloc(utils.bigInt2BytesLE((_nqrToT << BigInt(n64 * 64)) % q, n8));
      const _tPlusOneOver2 = _t + 1n >> 1n;
      const ptPlusOneOver2 = module3.alloc(n8, utils.bigInt2BytesLE(_tPlusOneOver2, n8));
      function buildSqrt2() {
        const f = module3.addFunction(prefix + "_sqrt");
        f.addParam("n", "i32");
        f.addParam("r", "i32");
        f.addLocal("m", "i32");
        f.addLocal("i", "i32");
        f.addLocal("j", "i32");
        const c = f.getCodeBuilder();
        const ONE = c.i32_const(pOne);
        const C2 = c.i32_const(module3.alloc(n8));
        const T = c.i32_const(module3.alloc(n8));
        const R = c.i32_const(module3.alloc(n8));
        const SQ = c.i32_const(module3.alloc(n8));
        const B = c.i32_const(module3.alloc(n8));
        f.addCode(
          // If (n==0) return 0
          c.if(
            c.call(prefix + "_isZero", c.getLocal("n")),
            c.ret(
              c.call(prefix + "_zero", c.getLocal("r"))
            )
          ),
          c.setLocal("m", c.i32_const(s2)),
          c.call(prefix + "_copy", c.i32_const(pNqrToT), C2),
          c.call(prefix + "_exp", c.getLocal("n"), c.i32_const(pt), c.i32_const(n8), T),
          c.call(prefix + "_exp", c.getLocal("n"), c.i32_const(ptPlusOneOver2), c.i32_const(n8), R),
          c.block(c.loop(
            c.br_if(1, c.call(prefix + "_eq", T, ONE)),
            c.call(prefix + "_square", T, SQ),
            c.setLocal("i", c.i32_const(1)),
            c.block(c.loop(
              c.br_if(1, c.call(prefix + "_eq", SQ, ONE)),
              c.call(prefix + "_square", SQ, SQ),
              c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
              c.br(0)
            )),
            c.call(prefix + "_copy", C2, B),
            c.setLocal("j", c.i32_sub(c.i32_sub(c.getLocal("m"), c.getLocal("i")), c.i32_const(1))),
            c.block(c.loop(
              c.br_if(1, c.i32_eqz(c.getLocal("j"))),
              c.call(prefix + "_square", B, B),
              c.setLocal("j", c.i32_sub(c.getLocal("j"), c.i32_const(1))),
              c.br(0)
            )),
            c.setLocal("m", c.getLocal("i")),
            c.call(prefix + "_square", B, C2),
            c.call(prefix + "_mul", T, C2, T),
            c.call(prefix + "_mul", R, B, R),
            c.br(0)
          )),
          c.if(
            c.call(prefix + "_isNegative", R),
            c.call(prefix + "_neg", R, c.getLocal("r")),
            c.call(prefix + "_copy", R, c.getLocal("r"))
          )
        );
      }
      function buildIsSquare() {
        const f = module3.addFunction(prefix + "_isSquare");
        f.addParam("n", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const ONE = c.i32_const(pOne);
        const AUX = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("n")),
            c.ret(c.i32_const(1))
          ),
          c.call(prefix + "_exp", c.getLocal("n"), c.i32_const(pe), c.i32_const(n8), AUX),
          c.call(prefix + "_eq", AUX, ONE)
        );
      }
      function buildLoad() {
        const f = module3.addFunction(prefix + "_load");
        f.addParam("scalar", "i32");
        f.addParam("scalarLen", "i32");
        f.addParam("r", "i32");
        f.addLocal("p", "i32");
        f.addLocal("l", "i32");
        f.addLocal("i", "i32");
        f.addLocal("j", "i32");
        const c = f.getCodeBuilder();
        const R = c.i32_const(module3.alloc(n8));
        const pAux = module3.alloc(n8);
        const AUX = c.i32_const(pAux);
        f.addCode(
          c.call(intPrefix + "_zero", c.getLocal("r")),
          c.setLocal("i", c.i32_const(n8)),
          c.setLocal("p", c.getLocal("scalar")),
          c.block(c.loop(
            c.br_if(1, c.i32_gt_u(c.getLocal("i"), c.getLocal("scalarLen"))),
            c.if(
              c.i32_eq(c.getLocal("i"), c.i32_const(n8)),
              c.call(prefix + "_one", R),
              c.call(prefix + "_mul", R, c.i32_const(pR2), R)
            ),
            c.call(prefix + "_mul", c.getLocal("p"), R, AUX),
            c.call(prefix + "_add", c.getLocal("r"), AUX, c.getLocal("r")),
            c.setLocal("p", c.i32_add(c.getLocal("p"), c.i32_const(n8))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(n8))),
            c.br(0)
          )),
          c.setLocal("l", c.i32_rem_u(c.getLocal("scalarLen"), c.i32_const(n8))),
          c.if(c.i32_eqz(c.getLocal("l")), c.ret([])),
          c.call(intPrefix + "_zero", AUX),
          c.setLocal("j", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(1, c.i32_eq(c.getLocal("j"), c.getLocal("l"))),
            c.i32_store8(
              c.getLocal("j"),
              pAux,
              c.i32_load8_u(c.getLocal("p"))
            ),
            c.setLocal("p", c.i32_add(c.getLocal("p"), c.i32_const(1))),
            c.setLocal("j", c.i32_add(c.getLocal("j"), c.i32_const(1))),
            c.br(0)
          )),
          c.if(
            c.i32_eq(c.getLocal("i"), c.i32_const(n8)),
            c.call(prefix + "_one", R),
            c.call(prefix + "_mul", R, c.i32_const(pR2), R)
          ),
          c.call(prefix + "_mul", AUX, R, AUX),
          c.call(prefix + "_add", c.getLocal("r"), AUX, c.getLocal("r"))
        );
      }
      function buildTimesScalar() {
        const f = module3.addFunction(prefix + "_timesScalar");
        f.addParam("x", "i32");
        f.addParam("scalar", "i32");
        f.addParam("scalarLen", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.call(prefix + "_load", c.getLocal("scalar"), c.getLocal("scalarLen"), AUX),
          c.call(prefix + "_toMontgomery", AUX, AUX),
          c.call(prefix + "_mul", c.getLocal("x"), AUX, c.getLocal("r"))
        );
      }
      function buildIsOne() {
        const f = module3.addFunction(prefix + "_isOne");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.ret(c.call(intPrefix + "_eq", c.getLocal("x"), c.i32_const(pOne)))
        );
      }
      module3.exportFunction(intPrefix + "_copy", prefix + "_copy");
      module3.exportFunction(intPrefix + "_zero", prefix + "_zero");
      module3.exportFunction(intPrefix + "_isZero", prefix + "_isZero");
      module3.exportFunction(intPrefix + "_eq", prefix + "_eq");
      buildIsOne();
      buildAdd();
      buildSub();
      buildNeg();
      buildMReduct();
      buildMul();
      buildSquare();
      buildSquareOld();
      buildToMontgomery();
      buildFromMontgomery();
      buildIsNegative();
      buildSign();
      buildInverse();
      buildOne();
      buildLoad();
      buildTimesScalar();
      buildBatchInverse(module3, prefix);
      buildBatchConvertion(module3, prefix + "_batchToMontgomery", prefix + "_toMontgomery", n8, n8);
      buildBatchConvertion(module3, prefix + "_batchFromMontgomery", prefix + "_fromMontgomery", n8, n8);
      buildBatchConvertion(module3, prefix + "_batchNeg", prefix + "_neg", n8, n8);
      buildBatchOp(module3, prefix + "_batchAdd", prefix + "_add", n8, n8);
      buildBatchOp(module3, prefix + "_batchSub", prefix + "_sub", n8, n8);
      buildBatchOp(module3, prefix + "_batchMul", prefix + "_mul", n8, n8);
      module3.exportFunction(prefix + "_add");
      module3.exportFunction(prefix + "_sub");
      module3.exportFunction(prefix + "_neg");
      module3.exportFunction(prefix + "_isNegative");
      module3.exportFunction(prefix + "_isOne");
      module3.exportFunction(prefix + "_sign");
      module3.exportFunction(prefix + "_mReduct");
      module3.exportFunction(prefix + "_mul");
      module3.exportFunction(prefix + "_square");
      module3.exportFunction(prefix + "_squareOld");
      module3.exportFunction(prefix + "_fromMontgomery");
      module3.exportFunction(prefix + "_toMontgomery");
      module3.exportFunction(prefix + "_inverse");
      module3.exportFunction(prefix + "_one");
      module3.exportFunction(prefix + "_load");
      module3.exportFunction(prefix + "_timesScalar");
      buildExp(
        module3,
        prefix + "_exp",
        n8,
        prefix + "_mul",
        prefix + "_square",
        intPrefix + "_copy",
        prefix + "_one"
      );
      module3.exportFunction(prefix + "_exp");
      module3.exportFunction(prefix + "_batchInverse");
      if (isPrime(q)) {
        buildSqrt2();
        buildIsSquare();
        module3.exportFunction(prefix + "_sqrt");
        module3.exportFunction(prefix + "_isSquare");
      }
      module3.exportFunction(prefix + "_batchToMontgomery");
      module3.exportFunction(prefix + "_batchFromMontgomery");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_f1.js
var require_build_f1 = __commonJS({
  "node_modules/wasmcurves/src/build_f1.js"(exports2, module2) {
    "use strict";
    var buildF1m = require_build_f1m();
    var { bitLength: bitLength2 } = require_bigint();
    module2.exports = function buildF1(module3, _q, _prefix, _f1mPrefix, _intPrefix) {
      const q = BigInt(_q);
      const n64 = Math.floor((bitLength2(q - 1n) - 1) / 64) + 1;
      const n8 = n64 * 8;
      const prefix = _prefix || "f1";
      if (module3.modules[prefix]) return prefix;
      module3.modules[prefix] = {
        n64
      };
      const intPrefix = _intPrefix || "int";
      const f1mPrefix = buildF1m(module3, q, _f1mPrefix, intPrefix);
      const pR2 = module3.modules[f1mPrefix].pR2;
      const pq = module3.modules[f1mPrefix].pq;
      const pePlusOne = module3.modules[f1mPrefix].pePlusOne;
      function buildMul() {
        const pAux1 = module3.alloc(n8);
        const f = module3.addFunction(prefix + "_mul");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(f1mPrefix + "_mul", c.getLocal("x"), c.getLocal("y"), c.i32_const(pAux1)));
        f.addCode(c.call(f1mPrefix + "_mul", c.i32_const(pAux1), c.i32_const(pR2), c.getLocal("r")));
      }
      function buildSquare() {
        const f = module3.addFunction(prefix + "_square");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(prefix + "_mul", c.getLocal("x"), c.getLocal("x"), c.getLocal("r")));
      }
      function buildInverse() {
        const f = module3.addFunction(prefix + "_inverse");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(intPrefix + "_inverseMod", c.getLocal("x"), c.i32_const(pq), c.getLocal("r")));
      }
      function buildIsNegative() {
        const f = module3.addFunction(prefix + "_isNegative");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(intPrefix + "_gte", c.getLocal("x"), c.i32_const(pePlusOne))
        );
      }
      buildMul();
      buildSquare();
      buildInverse();
      buildIsNegative();
      module3.exportFunction(f1mPrefix + "_add", prefix + "_add");
      module3.exportFunction(f1mPrefix + "_sub", prefix + "_sub");
      module3.exportFunction(f1mPrefix + "_neg", prefix + "_neg");
      module3.exportFunction(prefix + "_mul");
      module3.exportFunction(prefix + "_square");
      module3.exportFunction(prefix + "_inverse");
      module3.exportFunction(prefix + "_isNegative");
      module3.exportFunction(f1mPrefix + "_copy", prefix + "_copy");
      module3.exportFunction(f1mPrefix + "_zero", prefix + "_zero");
      module3.exportFunction(f1mPrefix + "_one", prefix + "_one");
      module3.exportFunction(f1mPrefix + "_isZero", prefix + "_isZero");
      module3.exportFunction(f1mPrefix + "_eq", prefix + "_eq");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_f2m.js
var require_build_f2m = __commonJS({
  "node_modules/wasmcurves/src/build_f2m.js"(exports2, module2) {
    "use strict";
    var buildExp = require_build_timesscalar();
    var buildBatchInverse = require_build_batchinverse();
    var utils = require_utils();
    module2.exports = function buildF2m(module3, mulNonResidueFn, prefix, f1mPrefix) {
      if (module3.modules[prefix]) return prefix;
      const f1n8 = module3.modules[f1mPrefix].n64 * 8;
      const q = module3.modules[f1mPrefix].q;
      module3.modules[prefix] = {
        n64: module3.modules[f1mPrefix].n64 * 2
      };
      function buildAdd() {
        const f = module3.addFunction(prefix + "_add");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_add", x0, y0, r0),
          c.call(f1mPrefix + "_add", x1, y1, r1)
        );
      }
      function buildTimesScalar() {
        const f = module3.addFunction(prefix + "_timesScalar");
        f.addParam("x", "i32");
        f.addParam("scalar", "i32");
        f.addParam("scalarLen", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_timesScalar", x0, c.getLocal("scalar"), c.getLocal("scalarLen"), r0),
          c.call(f1mPrefix + "_timesScalar", x1, c.getLocal("scalar"), c.getLocal("scalarLen"), r1)
        );
      }
      function buildSub() {
        const f = module3.addFunction(prefix + "_sub");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_sub", x0, y0, r0),
          c.call(f1mPrefix + "_sub", x1, y1, r1)
        );
      }
      function buildNeg() {
        const f = module3.addFunction(prefix + "_neg");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_neg", x0, r0),
          c.call(f1mPrefix + "_neg", x1, r1)
        );
      }
      function buildConjugate() {
        const f = module3.addFunction(prefix + "_conjugate");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_copy", x0, r0),
          c.call(f1mPrefix + "_neg", x1, r1)
        );
      }
      function buildIsNegative() {
        const f = module3.addFunction(prefix + "_isNegative");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        f.addCode(
          c.if(
            c.call(f1mPrefix + "_isZero", x1),
            c.ret(c.call(f1mPrefix + "_isNegative", x0))
          ),
          c.ret(c.call(f1mPrefix + "_isNegative", x1))
        );
      }
      function buildMul() {
        const f = module3.addFunction(prefix + "_mul");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const A = c.i32_const(module3.alloc(f1n8));
        const B = c.i32_const(module3.alloc(f1n8));
        const C2 = c.i32_const(module3.alloc(f1n8));
        const D = c.i32_const(module3.alloc(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_mul", x0, y0, A),
          // A = x0*y0
          c.call(f1mPrefix + "_mul", x1, y1, B),
          // B = x1*y1
          c.call(f1mPrefix + "_add", x0, x1, C2),
          // C = x0 + x1
          c.call(f1mPrefix + "_add", y0, y1, D),
          // D = y0 + y1
          c.call(f1mPrefix + "_mul", C2, D, C2),
          // C = (x0 + x1)*(y0 + y1) = x0*y0+x0*y1+x1*y0+x1*y1
          //  c.call(f1mPrefix + "_mul", B, c.i32_const(pNonResidue), r0),  // r0 = nr*(x1*y1)
          c.call(mulNonResidueFn, B, r0),
          // r0 = nr*(x1*y1)
          c.call(f1mPrefix + "_add", A, r0, r0),
          // r0 = x0*y0 + nr*(x1*y1)
          c.call(f1mPrefix + "_add", A, B, r1),
          // r1 = x0*y0+x1*y1
          c.call(f1mPrefix + "_sub", C2, r1, r1)
          // r1 = x0*y0+x0*y1+x1*y0+x1*y1 - x0*y0+x1*y1 = x0*y1+x1*y0
        );
      }
      function buildMul1() {
        const f = module3.addFunction(prefix + "_mul1");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const y = c.getLocal("y");
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_mul", x0, y, r0),
          // A = x0*y
          c.call(f1mPrefix + "_mul", x1, y, r1)
          // B = x1*y
        );
      }
      function buildSquare() {
        const f = module3.addFunction(prefix + "_square");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const AB = c.i32_const(module3.alloc(f1n8));
        const APB = c.i32_const(module3.alloc(f1n8));
        const APNB = c.i32_const(module3.alloc(f1n8));
        const ABPNAB = c.i32_const(module3.alloc(f1n8));
        f.addCode(
          // AB = x0*y1
          c.call(f1mPrefix + "_mul", x0, x1, AB),
          // APB = x0+y1
          c.call(f1mPrefix + "_add", x0, x1, APB),
          // APBN0 = x0 + nr*x1
          c.call(mulNonResidueFn, x1, APNB),
          c.call(f1mPrefix + "_add", x0, APNB, APNB),
          // ABPNAB = ab + nr*ab
          c.call(mulNonResidueFn, AB, ABPNAB),
          c.call(f1mPrefix + "_add", ABPNAB, AB, ABPNAB),
          // r0 = APB * APNB - ABPNAB
          c.call(f1mPrefix + "_mul", APB, APNB, r0),
          c.call(f1mPrefix + "_sub", r0, ABPNAB, r0),
          // r1 = AB + AB
          c.call(f1mPrefix + "_add", AB, AB, r1)
        );
      }
      function buildToMontgomery() {
        const f = module3.addFunction(prefix + "_toMontgomery");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_toMontgomery", x0, r0),
          c.call(f1mPrefix + "_toMontgomery", x1, r1)
        );
      }
      function buildFromMontgomery() {
        const f = module3.addFunction(prefix + "_fromMontgomery");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_fromMontgomery", x0, r0),
          c.call(f1mPrefix + "_fromMontgomery", x1, r1)
        );
      }
      function buildCopy() {
        const f = module3.addFunction(prefix + "_copy");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_copy", x0, r0),
          c.call(f1mPrefix + "_copy", x1, r1)
        );
      }
      function buildZero() {
        const f = module3.addFunction(prefix + "_zero");
        f.addParam("x", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_zero", x0),
          c.call(f1mPrefix + "_zero", x1)
        );
      }
      function buildOne() {
        const f = module3.addFunction(prefix + "_one");
        f.addParam("x", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_one", x0),
          c.call(f1mPrefix + "_zero", x1)
        );
      }
      function buildEq() {
        const f = module3.addFunction(prefix + "_eq");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        f.addCode(
          c.i32_and(
            c.call(f1mPrefix + "_eq", x0, y0),
            c.call(f1mPrefix + "_eq", x1, y1)
          )
        );
      }
      function buildIsZero() {
        const f = module3.addFunction(prefix + "_isZero");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        f.addCode(
          c.i32_and(
            c.call(f1mPrefix + "_isZero", x0),
            c.call(f1mPrefix + "_isZero", x1)
          )
        );
      }
      function buildInverse() {
        const f = module3.addFunction(prefix + "_inverse");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const t0 = c.i32_const(module3.alloc(f1n8));
        const t1 = c.i32_const(module3.alloc(f1n8));
        const t2 = c.i32_const(module3.alloc(f1n8));
        const t3 = c.i32_const(module3.alloc(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_square", x0, t0),
          c.call(f1mPrefix + "_square", x1, t1),
          // c.call(f1mPrefix+"_mul", t1, c.i32_const(pNonResidue), t2),
          c.call(mulNonResidueFn, t1, t2),
          c.call(f1mPrefix + "_sub", t0, t2, t2),
          c.call(f1mPrefix + "_inverse", t2, t3),
          c.call(f1mPrefix + "_mul", x0, t3, r0),
          c.call(f1mPrefix + "_mul", x1, t3, r1),
          c.call(f1mPrefix + "_neg", r1, r1)
        );
      }
      function buildSign() {
        const f = module3.addFunction(prefix + "_sign");
        f.addParam("x", "i32");
        f.addLocal("s", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        f.addCode(
          c.setLocal("s", c.call(f1mPrefix + "_sign", x1)),
          c.if(
            c.getLocal("s"),
            c.ret(c.getLocal("s"))
          ),
          c.ret(c.call(f1mPrefix + "_sign", x0))
        );
      }
      function buildIsOne() {
        const f = module3.addFunction(prefix + "_isOne");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        f.addCode(
          c.ret(c.i32_and(
            c.call(f1mPrefix + "_isOne", x0),
            c.call(f1mPrefix + "_isZero", x1)
          ))
        );
      }
      function buildSqrt2() {
        const f = module3.addFunction(prefix + "_sqrt");
        f.addParam("a", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const e34 = c.i32_const(module3.alloc(utils.bigInt2BytesLE((BigInt(q || 0) - 3n) / 4n, f1n8)));
        const e12 = c.i32_const(module3.alloc(utils.bigInt2BytesLE((BigInt(q || 0) - 1n) / 2n, f1n8)));
        const a = c.getLocal("a");
        const a1 = c.i32_const(module3.alloc(f1n8 * 2));
        const alpha = c.i32_const(module3.alloc(f1n8 * 2));
        const a0 = c.i32_const(module3.alloc(f1n8 * 2));
        const pn1 = module3.alloc(f1n8 * 2);
        const n1 = c.i32_const(pn1);
        const n1a = c.i32_const(pn1);
        const n1b = c.i32_const(pn1 + f1n8);
        const x0 = c.i32_const(module3.alloc(f1n8 * 2));
        const b = c.i32_const(module3.alloc(f1n8 * 2));
        f.addCode(
          c.call(prefix + "_one", n1),
          c.call(prefix + "_neg", n1, n1),
          // const a1 = F.pow(a, F.sqrt_e34);
          c.call(prefix + "_exp", a, e34, c.i32_const(f1n8), a1),
          // const a1 = F.pow(a, F.sqrt_e34);
          c.call(prefix + "_square", a1, alpha),
          c.call(prefix + "_mul", a, alpha, alpha),
          // const a0 = F.mul(F.frobenius(1, alfa), alfa);
          c.call(prefix + "_conjugate", alpha, a0),
          c.call(prefix + "_mul", a0, alpha, a0),
          // if (F.eq(a0, F.negone)) return null;
          c.if(c.call(prefix + "_eq", a0, n1), c.unreachable()),
          // const x0 = F.mul(a1, a);
          c.call(prefix + "_mul", a1, a, x0),
          // if (F.eq(alfa, F.negone)) {
          c.if(
            c.call(prefix + "_eq", alpha, n1),
            [
              // x = F.mul(x0, [F.F.zero, F.F.one]);
              ...c.call(f1mPrefix + "_zero", n1a),
              ...c.call(f1mPrefix + "_one", n1b),
              ...c.call(prefix + "_mul", n1, x0, c.getLocal("pr"))
            ],
            [
              // const b = F.pow(F.add(F.one, alfa), F.sqrt_e12);
              ...c.call(prefix + "_one", b),
              ...c.call(prefix + "_add", b, alpha, b),
              ...c.call(prefix + "_exp", b, e12, c.i32_const(f1n8), b),
              // x = F.mul(b, x0);
              ...c.call(prefix + "_mul", b, x0, c.getLocal("pr"))
            ]
          )
        );
      }
      function buildIsSquare() {
        const f = module3.addFunction(prefix + "_isSquare");
        f.addParam("a", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const e34 = c.i32_const(module3.alloc(utils.bigInt2BytesLE((BigInt(q || 0) - 3n) / 4n, f1n8)));
        const a = c.getLocal("a");
        const a1 = c.i32_const(module3.alloc(f1n8 * 2));
        const alpha = c.i32_const(module3.alloc(f1n8 * 2));
        const a0 = c.i32_const(module3.alloc(f1n8 * 2));
        const pn1 = module3.alloc(f1n8 * 2);
        const n1 = c.i32_const(pn1);
        f.addCode(
          c.call(prefix + "_one", n1),
          c.call(prefix + "_neg", n1, n1),
          // const a1 = F.pow(a, F.sqrt_e34);
          c.call(prefix + "_exp", a, e34, c.i32_const(f1n8), a1),
          // const a1 = F.pow(a, F.sqrt_e34);
          c.call(prefix + "_square", a1, alpha),
          c.call(prefix + "_mul", a, alpha, alpha),
          // const a0 = F.mul(F.frobenius(1, alfa), alfa);
          c.call(prefix + "_conjugate", alpha, a0),
          c.call(prefix + "_mul", a0, alpha, a0),
          // if (F.eq(a0, F.negone)) return null;
          c.if(
            c.call(
              prefix + "_eq",
              a0,
              n1
            ),
            c.ret(c.i32_const(0))
          ),
          c.ret(c.i32_const(1))
        );
      }
      buildIsZero();
      buildIsOne();
      buildZero();
      buildOne();
      buildCopy();
      buildMul();
      buildMul1();
      buildSquare();
      buildAdd();
      buildSub();
      buildNeg();
      buildConjugate();
      buildToMontgomery();
      buildFromMontgomery();
      buildEq();
      buildInverse();
      buildTimesScalar();
      buildSign();
      buildIsNegative();
      module3.exportFunction(prefix + "_isZero");
      module3.exportFunction(prefix + "_isOne");
      module3.exportFunction(prefix + "_zero");
      module3.exportFunction(prefix + "_one");
      module3.exportFunction(prefix + "_copy");
      module3.exportFunction(prefix + "_mul");
      module3.exportFunction(prefix + "_mul1");
      module3.exportFunction(prefix + "_square");
      module3.exportFunction(prefix + "_add");
      module3.exportFunction(prefix + "_sub");
      module3.exportFunction(prefix + "_neg");
      module3.exportFunction(prefix + "_sign");
      module3.exportFunction(prefix + "_conjugate");
      module3.exportFunction(prefix + "_fromMontgomery");
      module3.exportFunction(prefix + "_toMontgomery");
      module3.exportFunction(prefix + "_eq");
      module3.exportFunction(prefix + "_inverse");
      buildBatchInverse(module3, prefix);
      buildExp(
        module3,
        prefix + "_exp",
        f1n8 * 2,
        prefix + "_mul",
        prefix + "_square",
        prefix + "_copy",
        prefix + "_one"
      );
      buildSqrt2();
      buildIsSquare();
      module3.exportFunction(prefix + "_exp");
      module3.exportFunction(prefix + "_timesScalar");
      module3.exportFunction(prefix + "_batchInverse");
      module3.exportFunction(prefix + "_sqrt");
      module3.exportFunction(prefix + "_isSquare");
      module3.exportFunction(prefix + "_isNegative");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_f3m.js
var require_build_f3m = __commonJS({
  "node_modules/wasmcurves/src/build_f3m.js"(exports2, module2) {
    "use strict";
    var buildExp = require_build_timesscalar();
    var buildBatchInverse = require_build_batchinverse();
    module2.exports = function buildF3m(module3, mulNonResidueFn, prefix, f1mPrefix) {
      if (module3.modules[prefix]) return prefix;
      const f1n8 = module3.modules[f1mPrefix].n64 * 8;
      module3.modules[prefix] = {
        n64: module3.modules[f1mPrefix].n64 * 3
      };
      function buildAdd() {
        const f = module3.addFunction(prefix + "_add");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        const y2 = c.i32_add(c.getLocal("y"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_add", x0, y0, r0),
          c.call(f1mPrefix + "_add", x1, y1, r1),
          c.call(f1mPrefix + "_add", x2, y2, r2)
        );
      }
      function buildTimesScalar() {
        const f = module3.addFunction(prefix + "_timesScalar");
        f.addParam("x", "i32");
        f.addParam("scalar", "i32");
        f.addParam("scalarLen", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_timesScalar", x0, c.getLocal("scalar"), c.getLocal("scalarLen"), r0),
          c.call(f1mPrefix + "_timesScalar", x1, c.getLocal("scalar"), c.getLocal("scalarLen"), r1),
          c.call(f1mPrefix + "_timesScalar", x2, c.getLocal("scalar"), c.getLocal("scalarLen"), r2)
        );
      }
      function buildSub() {
        const f = module3.addFunction(prefix + "_sub");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        const y2 = c.i32_add(c.getLocal("y"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_sub", x0, y0, r0),
          c.call(f1mPrefix + "_sub", x1, y1, r1),
          c.call(f1mPrefix + "_sub", x2, y2, r2)
        );
      }
      function buildNeg() {
        const f = module3.addFunction(prefix + "_neg");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_neg", x0, r0),
          c.call(f1mPrefix + "_neg", x1, r1),
          c.call(f1mPrefix + "_neg", x2, r2)
        );
      }
      function buildIsNegative() {
        const f = module3.addFunction(prefix + "_isNegative");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        f.addCode(
          c.if(
            c.call(f1mPrefix + "_isZero", x2),
            c.if(
              c.call(f1mPrefix + "_isZero", x1),
              c.ret(c.call(f1mPrefix + "_isNegative", x0)),
              c.ret(c.call(f1mPrefix + "_isNegative", x1))
            )
          ),
          c.ret(c.call(f1mPrefix + "_isNegative", x2))
        );
      }
      function buildMul() {
        const f = module3.addFunction(prefix + "_mul");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.addParam("r", "i32");
        const cd = f.getCodeBuilder();
        const a = cd.getLocal("x");
        const b = cd.i32_add(cd.getLocal("x"), cd.i32_const(f1n8));
        const c = cd.i32_add(cd.getLocal("x"), cd.i32_const(2 * f1n8));
        const A = cd.getLocal("y");
        const B = cd.i32_add(cd.getLocal("y"), cd.i32_const(f1n8));
        const C2 = cd.i32_add(cd.getLocal("y"), cd.i32_const(2 * f1n8));
        const r0 = cd.getLocal("r");
        const r1 = cd.i32_add(cd.getLocal("r"), cd.i32_const(f1n8));
        const r2 = cd.i32_add(cd.getLocal("r"), cd.i32_const(2 * f1n8));
        const aA = cd.i32_const(module3.alloc(f1n8));
        const bB = cd.i32_const(module3.alloc(f1n8));
        const cC = cd.i32_const(module3.alloc(f1n8));
        const a_b = cd.i32_const(module3.alloc(f1n8));
        const A_B = cd.i32_const(module3.alloc(f1n8));
        const a_c = cd.i32_const(module3.alloc(f1n8));
        const A_C = cd.i32_const(module3.alloc(f1n8));
        const b_c = cd.i32_const(module3.alloc(f1n8));
        const B_C = cd.i32_const(module3.alloc(f1n8));
        const aA_bB = cd.i32_const(module3.alloc(f1n8));
        const aA_cC = cd.i32_const(module3.alloc(f1n8));
        const bB_cC = cd.i32_const(module3.alloc(f1n8));
        const AUX = cd.i32_const(module3.alloc(f1n8));
        f.addCode(
          cd.call(f1mPrefix + "_mul", a, A, aA),
          cd.call(f1mPrefix + "_mul", b, B, bB),
          cd.call(f1mPrefix + "_mul", c, C2, cC),
          cd.call(f1mPrefix + "_add", a, b, a_b),
          cd.call(f1mPrefix + "_add", A, B, A_B),
          cd.call(f1mPrefix + "_add", a, c, a_c),
          cd.call(f1mPrefix + "_add", A, C2, A_C),
          cd.call(f1mPrefix + "_add", b, c, b_c),
          cd.call(f1mPrefix + "_add", B, C2, B_C),
          cd.call(f1mPrefix + "_add", aA, bB, aA_bB),
          cd.call(f1mPrefix + "_add", aA, cC, aA_cC),
          cd.call(f1mPrefix + "_add", bB, cC, bB_cC),
          cd.call(f1mPrefix + "_mul", b_c, B_C, r0),
          cd.call(f1mPrefix + "_sub", r0, bB_cC, r0),
          cd.call(mulNonResidueFn, r0, r0),
          cd.call(f1mPrefix + "_add", aA, r0, r0),
          cd.call(f1mPrefix + "_mul", a_b, A_B, r1),
          cd.call(f1mPrefix + "_sub", r1, aA_bB, r1),
          cd.call(mulNonResidueFn, cC, AUX),
          cd.call(f1mPrefix + "_add", r1, AUX, r1),
          cd.call(f1mPrefix + "_mul", a_c, A_C, r2),
          cd.call(f1mPrefix + "_sub", r2, aA_cC, r2),
          cd.call(f1mPrefix + "_add", r2, bB, r2)
        );
      }
      function buildSquare() {
        const f = module3.addFunction(prefix + "_square");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const A = c.getLocal("x");
        const B = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const C2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        const s0 = c.i32_const(module3.alloc(f1n8));
        const ab = c.i32_const(module3.alloc(f1n8));
        const s1 = c.i32_const(module3.alloc(f1n8));
        const s2 = c.i32_const(module3.alloc(f1n8));
        const bc = c.i32_const(module3.alloc(f1n8));
        const s3 = c.i32_const(module3.alloc(f1n8));
        const s4 = c.i32_const(module3.alloc(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_square", A, s0),
          c.call(f1mPrefix + "_mul", A, B, ab),
          c.call(f1mPrefix + "_add", ab, ab, s1),
          c.call(f1mPrefix + "_sub", A, B, s2),
          c.call(f1mPrefix + "_add", s2, C2, s2),
          c.call(f1mPrefix + "_square", s2, s2),
          c.call(f1mPrefix + "_mul", B, C2, bc),
          c.call(f1mPrefix + "_add", bc, bc, s3),
          c.call(f1mPrefix + "_square", C2, s4),
          c.call(mulNonResidueFn, s3, r0),
          c.call(f1mPrefix + "_add", s0, r0, r0),
          c.call(mulNonResidueFn, s4, r1),
          c.call(f1mPrefix + "_add", s1, r1, r1),
          c.call(f1mPrefix + "_add", s0, s4, r2),
          c.call(f1mPrefix + "_sub", s3, r2, r2),
          c.call(f1mPrefix + "_add", s2, r2, r2),
          c.call(f1mPrefix + "_add", s1, r2, r2)
        );
      }
      function buildToMontgomery() {
        const f = module3.addFunction(prefix + "_toMontgomery");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_toMontgomery", x0, r0),
          c.call(f1mPrefix + "_toMontgomery", x1, r1),
          c.call(f1mPrefix + "_toMontgomery", x2, r2)
        );
      }
      function buildFromMontgomery() {
        const f = module3.addFunction(prefix + "_fromMontgomery");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_fromMontgomery", x0, r0),
          c.call(f1mPrefix + "_fromMontgomery", x1, r1),
          c.call(f1mPrefix + "_fromMontgomery", x2, r2)
        );
      }
      function buildCopy() {
        const f = module3.addFunction(prefix + "_copy");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_copy", x0, r0),
          c.call(f1mPrefix + "_copy", x1, r1),
          c.call(f1mPrefix + "_copy", x2, r2)
        );
      }
      function buildZero() {
        const f = module3.addFunction(prefix + "_zero");
        f.addParam("x", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_zero", x0),
          c.call(f1mPrefix + "_zero", x1),
          c.call(f1mPrefix + "_zero", x2)
        );
      }
      function buildOne() {
        const f = module3.addFunction(prefix + "_one");
        f.addParam("x", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        f.addCode(
          c.call(f1mPrefix + "_one", x0),
          c.call(f1mPrefix + "_zero", x1),
          c.call(f1mPrefix + "_zero", x2)
        );
      }
      function buildEq() {
        const f = module3.addFunction(prefix + "_eq");
        f.addParam("x", "i32");
        f.addParam("y", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const y0 = c.getLocal("y");
        const y1 = c.i32_add(c.getLocal("y"), c.i32_const(f1n8));
        const y2 = c.i32_add(c.getLocal("y"), c.i32_const(2 * f1n8));
        f.addCode(
          c.i32_and(
            c.i32_and(
              c.call(f1mPrefix + "_eq", x0, y0),
              c.call(f1mPrefix + "_eq", x1, y1)
            ),
            c.call(f1mPrefix + "_eq", x2, y2)
          )
        );
      }
      function buildIsZero() {
        const f = module3.addFunction(prefix + "_isZero");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        f.addCode(
          c.i32_and(
            c.i32_and(
              c.call(f1mPrefix + "_isZero", x0),
              c.call(f1mPrefix + "_isZero", x1)
            ),
            c.call(f1mPrefix + "_isZero", x2)
          )
        );
      }
      function buildInverse() {
        const f = module3.addFunction(prefix + "_inverse");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        const r0 = c.getLocal("r");
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(f1n8));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f1n8));
        const t0 = c.i32_const(module3.alloc(f1n8));
        const t1 = c.i32_const(module3.alloc(f1n8));
        const t2 = c.i32_const(module3.alloc(f1n8));
        const t3 = c.i32_const(module3.alloc(f1n8));
        const t4 = c.i32_const(module3.alloc(f1n8));
        const t5 = c.i32_const(module3.alloc(f1n8));
        const c0 = c.i32_const(module3.alloc(f1n8));
        const c1 = c.i32_const(module3.alloc(f1n8));
        const c2 = c.i32_const(module3.alloc(f1n8));
        const t6 = c.i32_const(module3.alloc(f1n8));
        const AUX = c.i32_const(module3.alloc(f1n8));
        f.addCode(
          c.call(f1mPrefix + "_square", x0, t0),
          c.call(f1mPrefix + "_square", x1, t1),
          c.call(f1mPrefix + "_square", x2, t2),
          c.call(f1mPrefix + "_mul", x0, x1, t3),
          c.call(f1mPrefix + "_mul", x0, x2, t4),
          c.call(f1mPrefix + "_mul", x1, x2, t5),
          c.call(mulNonResidueFn, t5, c0),
          c.call(f1mPrefix + "_sub", t0, c0, c0),
          c.call(mulNonResidueFn, t2, c1),
          c.call(f1mPrefix + "_sub", c1, t3, c1),
          c.call(f1mPrefix + "_sub", t1, t4, c2),
          c.call(f1mPrefix + "_mul", x2, c1, t6),
          c.call(f1mPrefix + "_mul", x1, c2, AUX),
          c.call(f1mPrefix + "_add", t6, AUX, t6),
          c.call(mulNonResidueFn, t6, t6),
          c.call(f1mPrefix + "_mul", x0, c0, AUX),
          c.call(f1mPrefix + "_add", AUX, t6, t6),
          c.call(f1mPrefix + "_inverse", t6, t6),
          c.call(f1mPrefix + "_mul", t6, c0, r0),
          c.call(f1mPrefix + "_mul", t6, c1, r1),
          c.call(f1mPrefix + "_mul", t6, c2, r2)
        );
      }
      function buildSign() {
        const f = module3.addFunction(prefix + "_sign");
        f.addParam("x", "i32");
        f.addLocal("s", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f1n8));
        f.addCode(
          c.setLocal("s", c.call(f1mPrefix + "_sign", x2)),
          c.if(
            c.getLocal("s"),
            c.ret(c.getLocal("s"))
          ),
          c.setLocal("s", c.call(f1mPrefix + "_sign", x1)),
          c.if(
            c.getLocal("s"),
            c.ret(c.getLocal("s"))
          ),
          c.ret(c.call(f1mPrefix + "_sign", x0))
        );
      }
      function buildIsOne() {
        const f = module3.addFunction(prefix + "_isOne");
        f.addParam("x", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(f1n8 * 2));
        f.addCode(
          c.ret(
            c.i32_and(
              c.i32_and(
                c.call(f1mPrefix + "_isOne", x0),
                c.call(f1mPrefix + "_isZero", x1)
              ),
              c.call(f1mPrefix + "_isZero", x2)
            )
          )
        );
      }
      buildIsZero();
      buildIsOne();
      buildZero();
      buildOne();
      buildCopy();
      buildMul();
      buildSquare();
      buildAdd();
      buildSub();
      buildNeg();
      buildSign();
      buildToMontgomery();
      buildFromMontgomery();
      buildEq();
      buildInverse();
      buildTimesScalar();
      buildIsNegative();
      module3.exportFunction(prefix + "_isZero");
      module3.exportFunction(prefix + "_isOne");
      module3.exportFunction(prefix + "_zero");
      module3.exportFunction(prefix + "_one");
      module3.exportFunction(prefix + "_copy");
      module3.exportFunction(prefix + "_mul");
      module3.exportFunction(prefix + "_square");
      module3.exportFunction(prefix + "_add");
      module3.exportFunction(prefix + "_sub");
      module3.exportFunction(prefix + "_neg");
      module3.exportFunction(prefix + "_sign");
      module3.exportFunction(prefix + "_fromMontgomery");
      module3.exportFunction(prefix + "_toMontgomery");
      module3.exportFunction(prefix + "_eq");
      module3.exportFunction(prefix + "_inverse");
      buildBatchInverse(module3, prefix);
      buildExp(
        module3,
        prefix + "_exp",
        f1n8 * 3,
        prefix + "_mul",
        prefix + "_square",
        prefix + "_copy",
        prefix + "_one"
      );
      module3.exportFunction(prefix + "_exp");
      module3.exportFunction(prefix + "_timesScalar");
      module3.exportFunction(prefix + "_batchInverse");
      module3.exportFunction(prefix + "_isNegative");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_timesscalarnaf.js
var require_build_timesscalarnaf = __commonJS({
  "node_modules/wasmcurves/src/build_timesscalarnaf.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildTimesScalarNAF(module3, fnName, elementLen, opAB, opAA, opAmB, opCopy, opInit) {
      const f = module3.addFunction(fnName);
      f.addParam("base", "i32");
      f.addParam("scalar", "i32");
      f.addParam("scalarLength", "i32");
      f.addParam("r", "i32");
      f.addLocal("old0", "i32");
      f.addLocal("nbits", "i32");
      f.addLocal("i", "i32");
      f.addLocal("last", "i32");
      f.addLocal("cur", "i32");
      f.addLocal("carry", "i32");
      f.addLocal("p", "i32");
      const c = f.getCodeBuilder();
      const aux = c.i32_const(module3.alloc(elementLen));
      function getBit(IDX) {
        return c.i32_and(
          c.i32_shr_u(
            c.i32_load(
              c.i32_add(
                c.getLocal("scalar"),
                c.i32_and(
                  c.i32_shr_u(
                    IDX,
                    c.i32_const(3)
                  ),
                  c.i32_const(4294967292)
                )
              )
            ),
            c.i32_and(
              IDX,
              c.i32_const(31)
            )
          ),
          c.i32_const(1)
        );
      }
      function pushBit(b) {
        return [
          ...c.i32_store8(
            c.getLocal("p"),
            c.i32_const(b)
          ),
          ...c.setLocal(
            "p",
            c.i32_add(
              c.getLocal("p"),
              c.i32_const(1)
            )
          )
        ];
      }
      f.addCode(
        c.if(
          c.i32_eqz(c.getLocal("scalarLength")),
          [
            ...c.call(opInit, c.getLocal("r")),
            ...c.ret([])
          ]
        ),
        c.setLocal("nbits", c.i32_shl(c.getLocal("scalarLength"), c.i32_const(3))),
        c.setLocal("old0", c.i32_load(c.i32_const(0))),
        c.setLocal("p", c.getLocal("old0")),
        c.i32_store(
          c.i32_const(0),
          c.i32_and(
            c.i32_add(
              c.i32_add(
                c.getLocal("old0"),
                c.i32_const(32)
              ),
              c.getLocal("nbits")
            ),
            c.i32_const(4294967288)
          )
        ),
        c.setLocal("i", c.i32_const(1)),
        c.setLocal("last", getBit(c.i32_const(0))),
        c.setLocal("carry", c.i32_const(0)),
        c.block(c.loop(
          c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("nbits"))),
          c.setLocal("cur", getBit(c.getLocal("i"))),
          c.if(
            c.getLocal("last"),
            c.if(
              c.getLocal("cur"),
              c.if(
                c.getLocal("carry"),
                [
                  ...c.setLocal("last", c.i32_const(0)),
                  ...c.setLocal("carry", c.i32_const(1)),
                  ...pushBit(1)
                ],
                [
                  ...c.setLocal("last", c.i32_const(0)),
                  ...c.setLocal("carry", c.i32_const(1)),
                  ...pushBit(255)
                ]
              ),
              c.if(
                c.getLocal("carry"),
                [
                  ...c.setLocal("last", c.i32_const(0)),
                  ...c.setLocal("carry", c.i32_const(1)),
                  ...pushBit(255)
                ],
                [
                  ...c.setLocal("last", c.i32_const(0)),
                  ...c.setLocal("carry", c.i32_const(0)),
                  ...pushBit(1)
                ]
              )
            ),
            c.if(
              c.getLocal("cur"),
              c.if(
                c.getLocal("carry"),
                [
                  ...c.setLocal("last", c.i32_const(0)),
                  ...c.setLocal("carry", c.i32_const(1)),
                  ...pushBit(0)
                ],
                [
                  ...c.setLocal("last", c.i32_const(1)),
                  ...c.setLocal("carry", c.i32_const(0)),
                  ...pushBit(0)
                ]
              ),
              c.if(
                c.getLocal("carry"),
                [
                  ...c.setLocal("last", c.i32_const(1)),
                  ...c.setLocal("carry", c.i32_const(0)),
                  ...pushBit(0)
                ],
                [
                  ...c.setLocal("last", c.i32_const(0)),
                  ...c.setLocal("carry", c.i32_const(0)),
                  ...pushBit(0)
                ]
              )
            )
          ),
          c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
          c.br(0)
        )),
        c.if(
          c.getLocal("last"),
          c.if(
            c.getLocal("carry"),
            [
              ...pushBit(255),
              ...pushBit(0),
              ...pushBit(1)
            ],
            [
              ...pushBit(1)
            ]
          ),
          c.if(
            c.getLocal("carry"),
            [
              ...pushBit(0),
              ...pushBit(1)
            ]
          )
        ),
        c.setLocal("p", c.i32_sub(c.getLocal("p"), c.i32_const(1))),
        // p already points to the last bit
        c.call(opCopy, c.getLocal("base"), aux),
        c.call(opInit, c.getLocal("r")),
        c.block(c.loop(
          c.call(opAA, c.getLocal("r"), c.getLocal("r")),
          c.setLocal(
            "cur",
            c.i32_load8_u(
              c.getLocal("p")
            )
          ),
          c.if(
            c.getLocal("cur"),
            c.if(
              c.i32_eq(c.getLocal("cur"), c.i32_const(1)),
              c.call(opAB, c.getLocal("r"), aux, c.getLocal("r")),
              c.call(opAmB, c.getLocal("r"), aux, c.getLocal("r"))
            )
          ),
          c.br_if(1, c.i32_eq(c.getLocal("old0"), c.getLocal("p"))),
          c.setLocal("p", c.i32_sub(c.getLocal("p"), c.i32_const(1))),
          c.br(0)
        )),
        c.i32_store(c.i32_const(0), c.getLocal("old0"))
      );
    };
  }
});

// node_modules/wasmcurves/src/build_multiexp.js
var require_build_multiexp = __commonJS({
  "node_modules/wasmcurves/src/build_multiexp.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildMultiexp2(module3, prefix, fnName, opAdd, n8b) {
      const n64g = module3.modules[prefix].n64;
      const n8g = n64g * 8;
      function buildGetChunk() {
        const f = module3.addFunction(fnName + "_getChunk");
        f.addParam("pScalar", "i32");
        f.addParam("scalarSize", "i32");
        f.addParam("startBit", "i32");
        f.addParam("chunkSize", "i32");
        f.addLocal("bitsToEnd", "i32");
        f.addLocal("mask", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.setLocal(
            "bitsToEnd",
            c.i32_sub(
              c.i32_mul(
                c.getLocal("scalarSize"),
                c.i32_const(8)
              ),
              c.getLocal("startBit")
            )
          ),
          c.if(
            c.i32_gt_s(
              c.getLocal("chunkSize"),
              c.getLocal("bitsToEnd")
            ),
            c.setLocal(
              "mask",
              c.i32_sub(
                c.i32_shl(
                  c.i32_const(1),
                  c.getLocal("bitsToEnd")
                ),
                c.i32_const(1)
              )
            ),
            c.setLocal(
              "mask",
              c.i32_sub(
                c.i32_shl(
                  c.i32_const(1),
                  c.getLocal("chunkSize")
                ),
                c.i32_const(1)
              )
            )
          ),
          c.i32_and(
            c.i32_shr_u(
              c.i32_load(
                c.i32_add(
                  c.getLocal("pScalar"),
                  c.i32_shr_u(
                    c.getLocal("startBit"),
                    c.i32_const(3)
                  )
                ),
                0,
                // offset
                0
                // align to byte.
              ),
              c.i32_and(
                c.getLocal("startBit"),
                c.i32_const(7)
              )
            ),
            c.getLocal("mask")
          )
        );
      }
      function buildMutiexpChunk() {
        const f = module3.addFunction(fnName + "_chunk");
        f.addParam("pBases", "i32");
        f.addParam("pScalars", "i32");
        f.addParam("scalarSize", "i32");
        f.addParam("n", "i32");
        f.addParam("startBit", "i32");
        f.addParam("chunkSize", "i32");
        f.addParam("pr", "i32");
        f.addLocal("nChunks", "i32");
        f.addLocal("itScalar", "i32");
        f.addLocal("endScalar", "i32");
        f.addLocal("itBase", "i32");
        f.addLocal("i", "i32");
        f.addLocal("j", "i32");
        f.addLocal("nTable", "i32");
        f.addLocal("pTable", "i32");
        f.addLocal("idx", "i32");
        f.addLocal("pIdxTable", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.if(
            c.i32_eqz(c.getLocal("n")),
            [
              ...c.call(prefix + "_zero", c.getLocal("pr")),
              ...c.ret([])
            ]
          ),
          // Allocate memory
          c.setLocal(
            "nTable",
            c.i32_shl(
              c.i32_const(1),
              c.getLocal("chunkSize")
            )
          ),
          c.setLocal("pTable", c.i32_load(c.i32_const(0))),
          c.i32_store(
            c.i32_const(0),
            c.i32_add(
              c.getLocal("pTable"),
              c.i32_mul(
                c.getLocal("nTable"),
                c.i32_const(n8g)
              )
            )
          ),
          // Reset Table
          c.setLocal("j", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("j"),
                c.getLocal("nTable")
              )
            ),
            c.call(
              prefix + "_zero",
              c.i32_add(
                c.getLocal("pTable"),
                c.i32_mul(
                  c.getLocal("j"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal("j", c.i32_add(c.getLocal("j"), c.i32_const(1))),
            c.br(0)
          )),
          // Distribute elements
          c.setLocal("itBase", c.getLocal("pBases")),
          c.setLocal("itScalar", c.getLocal("pScalars")),
          c.setLocal(
            "endScalar",
            c.i32_add(
              c.getLocal("pScalars"),
              c.i32_mul(
                c.getLocal("n"),
                c.getLocal("scalarSize")
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("itScalar"),
                c.getLocal("endScalar")
              )
            ),
            c.setLocal(
              "idx",
              c.call(
                fnName + "_getChunk",
                c.getLocal("itScalar"),
                c.getLocal("scalarSize"),
                c.getLocal("startBit"),
                c.getLocal("chunkSize")
              )
            ),
            c.if(
              c.getLocal("idx"),
              [
                ...c.setLocal(
                  "pIdxTable",
                  c.i32_add(
                    c.getLocal("pTable"),
                    c.i32_mul(
                      c.i32_sub(
                        c.getLocal("idx"),
                        c.i32_const(1)
                      ),
                      c.i32_const(n8g)
                    )
                  )
                ),
                ...c.call(
                  opAdd,
                  c.getLocal("pIdxTable"),
                  c.getLocal("itBase"),
                  c.getLocal("pIdxTable")
                )
              ]
            ),
            c.setLocal("itScalar", c.i32_add(c.getLocal("itScalar"), c.getLocal("scalarSize"))),
            c.setLocal("itBase", c.i32_add(c.getLocal("itBase"), c.i32_const(n8b))),
            c.br(0)
          )),
          c.call(fnName + "_reduceTable", c.getLocal("pTable"), c.getLocal("chunkSize")),
          c.call(
            prefix + "_copy",
            c.getLocal("pTable"),
            c.getLocal("pr")
          ),
          c.i32_store(
            c.i32_const(0),
            c.getLocal("pTable")
          )
        );
      }
      function buildMultiexp3() {
        const f = module3.addFunction(fnName);
        f.addParam("pBases", "i32");
        f.addParam("pScalars", "i32");
        f.addParam("scalarSize", "i32");
        f.addParam("n", "i32");
        f.addParam("pr", "i32");
        f.addLocal("chunkSize", "i32");
        f.addLocal("nChunks", "i32");
        f.addLocal("itScalar", "i32");
        f.addLocal("endScalar", "i32");
        f.addLocal("itBase", "i32");
        f.addLocal("itBit", "i32");
        f.addLocal("i", "i32");
        f.addLocal("j", "i32");
        f.addLocal("nTable", "i32");
        f.addLocal("pTable", "i32");
        f.addLocal("idx", "i32");
        f.addLocal("pIdxTable", "i32");
        const c = f.getCodeBuilder();
        const aux = c.i32_const(module3.alloc(n8g));
        const pTSizes = module3.alloc([
          17,
          17,
          17,
          17,
          17,
          17,
          17,
          17,
          17,
          17,
          16,
          16,
          15,
          14,
          13,
          13,
          12,
          11,
          10,
          9,
          8,
          7,
          7,
          6,
          5,
          4,
          3,
          2,
          1,
          1,
          1,
          1
        ]);
        f.addCode(
          c.call(prefix + "_zero", c.getLocal("pr")),
          c.if(
            c.i32_eqz(c.getLocal("n")),
            c.ret([])
          ),
          c.setLocal("chunkSize", c.i32_load8_u(c.i32_clz(c.getLocal("n")), pTSizes)),
          c.setLocal(
            "nChunks",
            c.i32_add(
              c.i32_div_u(
                c.i32_sub(
                  c.i32_shl(
                    c.getLocal("scalarSize"),
                    c.i32_const(3)
                  ),
                  c.i32_const(1)
                ),
                c.getLocal("chunkSize")
              ),
              c.i32_const(1)
            )
          ),
          // Allocate memory
          c.setLocal(
            "itBit",
            c.i32_mul(
              c.i32_sub(
                c.getLocal("nChunks"),
                c.i32_const(1)
              ),
              c.getLocal("chunkSize")
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_lt_s(
                c.getLocal("itBit"),
                c.i32_const(0)
              )
            ),
            // Double nChunk times
            c.if(
              c.i32_eqz(c.call(prefix + "_isZero", c.getLocal("pr"))),
              [
                ...c.setLocal("j", c.i32_const(0)),
                ...c.block(c.loop(
                  c.br_if(
                    1,
                    c.i32_eq(
                      c.getLocal("j"),
                      c.getLocal("chunkSize")
                    )
                  ),
                  c.call(prefix + "_double", c.getLocal("pr"), c.getLocal("pr")),
                  c.setLocal("j", c.i32_add(c.getLocal("j"), c.i32_const(1))),
                  c.br(0)
                ))
              ]
            ),
            c.call(
              fnName + "_chunk",
              c.getLocal("pBases"),
              c.getLocal("pScalars"),
              c.getLocal("scalarSize"),
              c.getLocal("n"),
              c.getLocal("itBit"),
              c.getLocal("chunkSize"),
              aux
            ),
            c.call(
              prefix + "_add",
              c.getLocal("pr"),
              aux,
              c.getLocal("pr")
            ),
            c.setLocal("itBit", c.i32_sub(c.getLocal("itBit"), c.getLocal("chunkSize"))),
            c.br(0)
          ))
        );
      }
      function buildReduceTable() {
        const f = module3.addFunction(fnName + "_reduceTable");
        f.addParam("pTable", "i32");
        f.addParam("p", "i32");
        f.addLocal("half", "i32");
        f.addLocal("it1", "i32");
        f.addLocal("it2", "i32");
        f.addLocal("pAcc", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.if(
            c.i32_eq(c.getLocal("p"), c.i32_const(1)),
            c.ret([])
          ),
          c.setLocal(
            "half",
            c.i32_shl(
              c.i32_const(1),
              c.i32_sub(
                c.getLocal("p"),
                c.i32_const(1)
              )
            )
          ),
          c.setLocal("it1", c.getLocal("pTable")),
          c.setLocal(
            "it2",
            c.i32_add(
              c.getLocal("pTable"),
              c.i32_mul(
                c.getLocal("half"),
                c.i32_const(n8g)
              )
            )
          ),
          c.setLocal(
            "pAcc",
            c.i32_sub(
              c.getLocal("it2"),
              c.i32_const(n8g)
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("it1"),
                c.getLocal("pAcc")
              )
            ),
            c.call(
              prefix + "_add",
              c.getLocal("it1"),
              c.getLocal("it2"),
              c.getLocal("it1")
            ),
            c.call(
              prefix + "_add",
              c.getLocal("pAcc"),
              c.getLocal("it2"),
              c.getLocal("pAcc")
            ),
            c.setLocal("it1", c.i32_add(c.getLocal("it1"), c.i32_const(n8g))),
            c.setLocal("it2", c.i32_add(c.getLocal("it2"), c.i32_const(n8g))),
            c.br(0)
          )),
          c.call(
            fnName + "_reduceTable",
            c.getLocal("pTable"),
            c.i32_sub(
              c.getLocal("p"),
              c.i32_const(1)
            )
          ),
          c.setLocal("p", c.i32_sub(c.getLocal("p"), c.i32_const(1))),
          c.block(c.loop(
            c.br_if(1, c.i32_eqz(c.getLocal("p"))),
            c.call(prefix + "_double", c.getLocal("pAcc"), c.getLocal("pAcc")),
            c.setLocal("p", c.i32_sub(c.getLocal("p"), c.i32_const(1))),
            c.br(0)
          )),
          c.call(prefix + "_add", c.getLocal("pTable"), c.getLocal("pAcc"), c.getLocal("pTable"))
        );
      }
      buildGetChunk();
      buildReduceTable();
      buildMutiexpChunk();
      buildMultiexp3();
      module3.exportFunction(fnName);
      module3.exportFunction(fnName + "_chunk");
    };
  }
});

// node_modules/wasmcurves/src/build_curve_jacobian_a0.js
var require_build_curve_jacobian_a0 = __commonJS({
  "node_modules/wasmcurves/src/build_curve_jacobian_a0.js"(exports2, module2) {
    "use strict";
    var buildTimesScalarNAF = require_build_timesscalarnaf();
    var buildBatchConvertion = require_build_batchconvertion();
    var buildMultiexp2 = require_build_multiexp();
    module2.exports = function buildCurve(module3, prefix, prefixField, pB) {
      const n64 = module3.modules[prefixField].n64;
      const n8 = n64 * 8;
      if (module3.modules[prefix]) return prefix;
      module3.modules[prefix] = {
        n64: n64 * 3
      };
      function buildIsZero() {
        const f = module3.addFunction(prefix + "_isZero");
        f.addParam("p1", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_isZero",
          c.i32_add(
            c.getLocal("p1"),
            c.i32_const(n8 * 2)
          )
        ));
      }
      function buildIsZeroAffine() {
        const f = module3.addFunction(prefix + "_isZeroAffine");
        f.addParam("p1", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.i32_and(
            c.call(
              prefixField + "_isZero",
              c.getLocal("p1")
            ),
            c.call(
              prefixField + "_isZero",
              c.i32_add(
                c.getLocal("p1"),
                c.i32_const(n8)
              )
            )
          )
        );
      }
      function buildCopy() {
        const f = module3.addFunction(prefix + "_copy");
        f.addParam("ps", "i32");
        f.addParam("pd", "i32");
        const c = f.getCodeBuilder();
        for (let i = 0; i < n64 * 3; i++) {
          f.addCode(
            c.i64_store(
              c.getLocal("pd"),
              i * 8,
              c.i64_load(
                c.getLocal("ps"),
                i * 8
              )
            )
          );
        }
      }
      function buildCopyAffine() {
        const f = module3.addFunction(prefix + "_copyAffine");
        f.addParam("ps", "i32");
        f.addParam("pd", "i32");
        const c = f.getCodeBuilder();
        for (let i = 0; i < n64 * 2; i++) {
          f.addCode(
            c.i64_store(
              c.getLocal("pd"),
              i * 8,
              c.i64_load(
                c.getLocal("ps"),
                i * 8
              )
            )
          );
        }
      }
      function buildZero() {
        const f = module3.addFunction(prefix + "_zero");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_zero",
          c.getLocal("pr")
        ));
        f.addCode(c.call(
          prefixField + "_one",
          c.i32_add(
            c.getLocal("pr"),
            c.i32_const(n8)
          )
        ));
        f.addCode(c.call(
          prefixField + "_zero",
          c.i32_add(
            c.getLocal("pr"),
            c.i32_const(n8 * 2)
          )
        ));
      }
      function buildZeroAffine() {
        const f = module3.addFunction(prefix + "_zeroAffine");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_zero",
          c.getLocal("pr")
        ));
        f.addCode(c.call(
          prefixField + "_zero",
          c.i32_add(
            c.getLocal("pr"),
            c.i32_const(n8)
          )
        ));
      }
      function buildEq() {
        const f = module3.addFunction(prefix + "_eq");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.setReturnType("i32");
        f.addLocal("z1", "i32");
        f.addLocal("z2", "i32");
        const c = f.getCodeBuilder();
        const x1 = c.getLocal("p1");
        const y1 = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        f.addCode(c.setLocal("z1", c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2))));
        const z1 = c.getLocal("z1");
        const x2 = c.getLocal("p2");
        const y2 = c.i32_add(c.getLocal("p2"), c.i32_const(n8));
        f.addCode(c.setLocal("z2", c.i32_add(c.getLocal("p2"), c.i32_const(n8 * 2))));
        const z2 = c.getLocal("z2");
        const Z1Z1 = c.i32_const(module3.alloc(n8));
        const Z2Z2 = c.i32_const(module3.alloc(n8));
        const U1 = c.i32_const(module3.alloc(n8));
        const U2 = c.i32_const(module3.alloc(n8));
        const Z1_cubed = c.i32_const(module3.alloc(n8));
        const Z2_cubed = c.i32_const(module3.alloc(n8));
        const S1 = c.i32_const(module3.alloc(n8));
        const S2 = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            c.ret(c.call(prefix + "_isZero", c.getLocal("p2")))
          ),
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p2")),
            c.ret(c.i32_const(0))
          ),
          c.if(
            c.call(prefixField + "_isOne", z1),
            c.ret(c.call(prefix + "_eqMixed", c.getLocal("p2"), c.getLocal("p1")))
          ),
          c.if(
            c.call(prefixField + "_isOne", z2),
            c.ret(c.call(prefix + "_eqMixed", c.getLocal("p1"), c.getLocal("p2")))
          ),
          c.call(prefixField + "_square", z1, Z1Z1),
          c.call(prefixField + "_square", z2, Z2Z2),
          c.call(prefixField + "_mul", x1, Z2Z2, U1),
          c.call(prefixField + "_mul", x2, Z1Z1, U2),
          c.call(prefixField + "_mul", z1, Z1Z1, Z1_cubed),
          c.call(prefixField + "_mul", z2, Z2Z2, Z2_cubed),
          c.call(prefixField + "_mul", y1, Z2_cubed, S1),
          c.call(prefixField + "_mul", y2, Z1_cubed, S2),
          c.if(
            c.call(prefixField + "_eq", U1, U2),
            c.if(
              c.call(prefixField + "_eq", S1, S2),
              c.ret(c.i32_const(1))
            )
          ),
          c.ret(c.i32_const(0))
        );
      }
      function buildEqMixed() {
        const f = module3.addFunction(prefix + "_eqMixed");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.setReturnType("i32");
        f.addLocal("z1", "i32");
        const c = f.getCodeBuilder();
        const x1 = c.getLocal("p1");
        const y1 = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        f.addCode(c.setLocal("z1", c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2))));
        const z1 = c.getLocal("z1");
        const x2 = c.getLocal("p2");
        const y2 = c.i32_add(c.getLocal("p2"), c.i32_const(n8));
        const Z1Z1 = c.i32_const(module3.alloc(n8));
        const U2 = c.i32_const(module3.alloc(n8));
        const Z1_cubed = c.i32_const(module3.alloc(n8));
        const S2 = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            c.ret(c.call(prefix + "_isZeroAffine", c.getLocal("p2")))
          ),
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("p2")),
            c.ret(c.i32_const(0))
          ),
          c.if(
            c.call(prefixField + "_isOne", z1),
            c.ret(c.call(prefix + "_eqAffine", c.getLocal("p1"), c.getLocal("p2")))
          ),
          c.call(prefixField + "_square", z1, Z1Z1),
          c.call(prefixField + "_mul", x2, Z1Z1, U2),
          c.call(prefixField + "_mul", z1, Z1Z1, Z1_cubed),
          c.call(prefixField + "_mul", y2, Z1_cubed, S2),
          c.if(
            c.call(prefixField + "_eq", x1, U2),
            c.if(
              c.call(prefixField + "_eq", y1, S2),
              c.ret(c.i32_const(1))
            )
          ),
          c.ret(c.i32_const(0))
        );
      }
      function buildDouble() {
        const f = module3.addFunction(prefix + "_double");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const z = c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        const A = c.i32_const(module3.alloc(n8));
        const B = c.i32_const(module3.alloc(n8));
        const C2 = c.i32_const(module3.alloc(n8));
        const D = c.i32_const(module3.alloc(n8));
        const E = c.i32_const(module3.alloc(n8));
        const F = c.i32_const(module3.alloc(n8));
        const G = c.i32_const(module3.alloc(n8));
        const eightC = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            [
              ...c.call(prefix + "_copy", c.getLocal("p1"), c.getLocal("pr")),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefixField + "_isOne", z),
            [
              ...c.ret(c.call(prefix + "_doubleAffine", c.getLocal("p1"), c.getLocal("pr"))),
              ...c.ret([])
            ]
          ),
          c.call(prefixField + "_square", x, A),
          c.call(prefixField + "_square", y, B),
          c.call(prefixField + "_square", B, C2),
          c.call(prefixField + "_add", x, B, D),
          c.call(prefixField + "_square", D, D),
          c.call(prefixField + "_sub", D, A, D),
          c.call(prefixField + "_sub", D, C2, D),
          c.call(prefixField + "_add", D, D, D),
          c.call(prefixField + "_add", A, A, E),
          c.call(prefixField + "_add", E, A, E),
          c.call(prefixField + "_square", E, F),
          c.call(prefixField + "_mul", y, z, G),
          c.call(prefixField + "_add", D, D, x3),
          c.call(prefixField + "_sub", F, x3, x3),
          c.call(prefixField + "_add", C2, C2, eightC),
          c.call(prefixField + "_add", eightC, eightC, eightC),
          c.call(prefixField + "_add", eightC, eightC, eightC),
          c.call(prefixField + "_sub", D, x3, y3),
          c.call(prefixField + "_mul", y3, E, y3),
          c.call(prefixField + "_sub", y3, eightC, y3),
          c.call(prefixField + "_add", G, G, z3)
        );
      }
      function buildDoubleAffine() {
        const f = module3.addFunction(prefix + "_doubleAffine");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        const XX = c.i32_const(module3.alloc(n8));
        const YY = c.i32_const(module3.alloc(n8));
        const YYYY = c.i32_const(module3.alloc(n8));
        const S = c.i32_const(module3.alloc(n8));
        const M2 = c.i32_const(module3.alloc(n8));
        const eightYYYY = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("p1")),
            [
              ...c.call(prefix + "_toJacobian", c.getLocal("p1"), c.getLocal("pr")),
              ...c.ret([])
            ]
          ),
          // XX = X1^2
          c.call(prefixField + "_square", x, XX),
          // YY = Y1^2
          c.call(prefixField + "_square", y, YY),
          // YYYY = YY^2
          c.call(prefixField + "_square", YY, YYYY),
          // S = 2*((X1+YY)^2-XX-YYYY)
          c.call(prefixField + "_add", x, YY, S),
          c.call(prefixField + "_square", S, S),
          c.call(prefixField + "_sub", S, XX, S),
          c.call(prefixField + "_sub", S, YYYY, S),
          c.call(prefixField + "_add", S, S, S),
          // M = 3*XX+a  (Hera a=0)
          c.call(prefixField + "_add", XX, XX, M2),
          c.call(prefixField + "_add", M2, XX, M2),
          // Z3 = 2*Y1
          c.call(prefixField + "_add", y, y, z3),
          // T = M^2-2*S
          // X3 = T
          c.call(prefixField + "_square", M2, x3),
          c.call(prefixField + "_sub", x3, S, x3),
          c.call(prefixField + "_sub", x3, S, x3),
          // Y3 = M*(S-T)-8*YYYY
          c.call(prefixField + "_add", YYYY, YYYY, eightYYYY),
          c.call(prefixField + "_add", eightYYYY, eightYYYY, eightYYYY),
          c.call(prefixField + "_add", eightYYYY, eightYYYY, eightYYYY),
          c.call(prefixField + "_sub", S, x3, y3),
          c.call(prefixField + "_mul", y3, M2, y3),
          c.call(prefixField + "_sub", y3, eightYYYY, y3)
        );
      }
      function buildEqAffine() {
        const f = module3.addFunction(prefix + "_eqAffine");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.setReturnType("i32");
        f.addLocal("z1", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.ret(c.i32_and(
            c.call(
              prefixField + "_eq",
              c.getLocal("p1"),
              c.getLocal("p2")
            ),
            c.call(
              prefixField + "_eq",
              c.i32_add(c.getLocal("p1"), c.i32_const(n8)),
              c.i32_add(c.getLocal("p2"), c.i32_const(n8))
            )
          ))
        );
      }
      function buildToMontgomery() {
        const f = module3.addFunction(prefix + "_toMontgomery");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_toMontgomery",
          c.getLocal("p1"),
          c.getLocal("pr")
        ));
        for (let i = 1; i < 3; i++) {
          f.addCode(c.call(
            prefixField + "_toMontgomery",
            c.i32_add(c.getLocal("p1"), c.i32_const(i * n8)),
            c.i32_add(c.getLocal("pr"), c.i32_const(i * n8))
          ));
        }
      }
      function buildToMontgomeryAffine() {
        const f = module3.addFunction(prefix + "_toMontgomeryAffine");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_toMontgomery",
          c.getLocal("p1"),
          c.getLocal("pr")
        ));
        for (let i = 1; i < 2; i++) {
          f.addCode(c.call(
            prefixField + "_toMontgomery",
            c.i32_add(c.getLocal("p1"), c.i32_const(i * n8)),
            c.i32_add(c.getLocal("pr"), c.i32_const(i * n8))
          ));
        }
      }
      function buildFromMontgomery() {
        const f = module3.addFunction(prefix + "_fromMontgomery");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_fromMontgomery",
          c.getLocal("p1"),
          c.getLocal("pr")
        ));
        for (let i = 1; i < 3; i++) {
          f.addCode(c.call(
            prefixField + "_fromMontgomery",
            c.i32_add(c.getLocal("p1"), c.i32_const(i * n8)),
            c.i32_add(c.getLocal("pr"), c.i32_const(i * n8))
          ));
        }
      }
      function buildFromMontgomeryAffine() {
        const f = module3.addFunction(prefix + "_fromMontgomeryAffine");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(c.call(
          prefixField + "_fromMontgomery",
          c.getLocal("p1"),
          c.getLocal("pr")
        ));
        for (let i = 1; i < 2; i++) {
          f.addCode(c.call(
            prefixField + "_fromMontgomery",
            c.i32_add(c.getLocal("p1"), c.i32_const(i * n8)),
            c.i32_add(c.getLocal("pr"), c.i32_const(i * n8))
          ));
        }
      }
      function buildAdd() {
        const f = module3.addFunction(prefix + "_add");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.addParam("pr", "i32");
        f.addLocal("z1", "i32");
        f.addLocal("z2", "i32");
        const c = f.getCodeBuilder();
        const x1 = c.getLocal("p1");
        const y1 = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        f.addCode(c.setLocal("z1", c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2))));
        const z1 = c.getLocal("z1");
        const x2 = c.getLocal("p2");
        const y2 = c.i32_add(c.getLocal("p2"), c.i32_const(n8));
        f.addCode(c.setLocal("z2", c.i32_add(c.getLocal("p2"), c.i32_const(n8 * 2))));
        const z2 = c.getLocal("z2");
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        const Z1Z1 = c.i32_const(module3.alloc(n8));
        const Z2Z2 = c.i32_const(module3.alloc(n8));
        const U1 = c.i32_const(module3.alloc(n8));
        const U2 = c.i32_const(module3.alloc(n8));
        const Z1_cubed = c.i32_const(module3.alloc(n8));
        const Z2_cubed = c.i32_const(module3.alloc(n8));
        const S1 = c.i32_const(module3.alloc(n8));
        const S2 = c.i32_const(module3.alloc(n8));
        const H = c.i32_const(module3.alloc(n8));
        const S2_minus_S1 = c.i32_const(module3.alloc(n8));
        const I = c.i32_const(module3.alloc(n8));
        const J = c.i32_const(module3.alloc(n8));
        const r = c.i32_const(module3.alloc(n8));
        const r2 = c.i32_const(module3.alloc(n8));
        const V = c.i32_const(module3.alloc(n8));
        const V2 = c.i32_const(module3.alloc(n8));
        const S1_J2 = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            [
              ...c.call(prefix + "_copy", c.getLocal("p2"), c.getLocal("pr")),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p2")),
            [
              ...c.call(prefix + "_copy", c.getLocal("p1"), c.getLocal("pr")),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefixField + "_isOne", z1),
            [
              ...c.call(prefix + "_addMixed", x2, x1, x3),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefixField + "_isOne", z2),
            [
              ...c.call(prefix + "_addMixed", x1, x2, x3),
              ...c.ret([])
            ]
          ),
          c.call(prefixField + "_square", z1, Z1Z1),
          c.call(prefixField + "_square", z2, Z2Z2),
          c.call(prefixField + "_mul", x1, Z2Z2, U1),
          c.call(prefixField + "_mul", x2, Z1Z1, U2),
          c.call(prefixField + "_mul", z1, Z1Z1, Z1_cubed),
          c.call(prefixField + "_mul", z2, Z2Z2, Z2_cubed),
          c.call(prefixField + "_mul", y1, Z2_cubed, S1),
          c.call(prefixField + "_mul", y2, Z1_cubed, S2),
          c.if(
            c.call(prefixField + "_eq", U1, U2),
            c.if(
              c.call(prefixField + "_eq", S1, S2),
              [
                ...c.call(prefix + "_double", c.getLocal("p1"), c.getLocal("pr")),
                ...c.ret([])
              ]
            )
          ),
          c.call(prefixField + "_sub", U2, U1, H),
          c.call(prefixField + "_sub", S2, S1, S2_minus_S1),
          c.call(prefixField + "_add", H, H, I),
          c.call(prefixField + "_square", I, I),
          c.call(prefixField + "_mul", H, I, J),
          c.call(prefixField + "_add", S2_minus_S1, S2_minus_S1, r),
          c.call(prefixField + "_mul", U1, I, V),
          c.call(prefixField + "_square", r, r2),
          c.call(prefixField + "_add", V, V, V2),
          c.call(prefixField + "_sub", r2, J, x3),
          c.call(prefixField + "_sub", x3, V2, x3),
          c.call(prefixField + "_mul", S1, J, S1_J2),
          c.call(prefixField + "_add", S1_J2, S1_J2, S1_J2),
          c.call(prefixField + "_sub", V, x3, y3),
          c.call(prefixField + "_mul", y3, r, y3),
          c.call(prefixField + "_sub", y3, S1_J2, y3),
          c.call(prefixField + "_add", z1, z2, z3),
          c.call(prefixField + "_square", z3, z3),
          c.call(prefixField + "_sub", z3, Z1Z1, z3),
          c.call(prefixField + "_sub", z3, Z2Z2, z3),
          c.call(prefixField + "_mul", z3, H, z3)
        );
      }
      function buildAddMixed() {
        const f = module3.addFunction(prefix + "_addMixed");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.addParam("pr", "i32");
        f.addLocal("z1", "i32");
        const c = f.getCodeBuilder();
        const x1 = c.getLocal("p1");
        const y1 = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        f.addCode(c.setLocal("z1", c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2))));
        const z1 = c.getLocal("z1");
        const x2 = c.getLocal("p2");
        const y2 = c.i32_add(c.getLocal("p2"), c.i32_const(n8));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        const Z1Z1 = c.i32_const(module3.alloc(n8));
        const U2 = c.i32_const(module3.alloc(n8));
        const Z1_cubed = c.i32_const(module3.alloc(n8));
        const S2 = c.i32_const(module3.alloc(n8));
        const H = c.i32_const(module3.alloc(n8));
        const HH = c.i32_const(module3.alloc(n8));
        const S2_minus_y1 = c.i32_const(module3.alloc(n8));
        const I = c.i32_const(module3.alloc(n8));
        const J = c.i32_const(module3.alloc(n8));
        const r = c.i32_const(module3.alloc(n8));
        const r2 = c.i32_const(module3.alloc(n8));
        const V = c.i32_const(module3.alloc(n8));
        const V2 = c.i32_const(module3.alloc(n8));
        const y1_J2 = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            [
              ...c.call(prefix + "_copyAffine", c.getLocal("p2"), c.getLocal("pr")),
              ...c.call(prefixField + "_one", c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2))),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("p2")),
            [
              ...c.call(prefix + "_copy", c.getLocal("p1"), c.getLocal("pr")),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefixField + "_isOne", z1),
            [
              ...c.call(prefix + "_addAffine", x1, x2, x3),
              ...c.ret([])
            ]
          ),
          c.call(prefixField + "_square", z1, Z1Z1),
          c.call(prefixField + "_mul", x2, Z1Z1, U2),
          c.call(prefixField + "_mul", z1, Z1Z1, Z1_cubed),
          c.call(prefixField + "_mul", y2, Z1_cubed, S2),
          c.if(
            c.call(prefixField + "_eq", x1, U2),
            c.if(
              c.call(prefixField + "_eq", y1, S2),
              [
                ...c.call(prefix + "_doubleAffine", c.getLocal("p2"), c.getLocal("pr")),
                ...c.ret([])
              ]
            )
          ),
          c.call(prefixField + "_sub", U2, x1, H),
          c.call(prefixField + "_sub", S2, y1, S2_minus_y1),
          c.call(prefixField + "_square", H, HH),
          c.call(prefixField + "_add", HH, HH, I),
          c.call(prefixField + "_add", I, I, I),
          c.call(prefixField + "_mul", H, I, J),
          c.call(prefixField + "_add", S2_minus_y1, S2_minus_y1, r),
          c.call(prefixField + "_mul", x1, I, V),
          c.call(prefixField + "_square", r, r2),
          c.call(prefixField + "_add", V, V, V2),
          c.call(prefixField + "_sub", r2, J, x3),
          c.call(prefixField + "_sub", x3, V2, x3),
          c.call(prefixField + "_mul", y1, J, y1_J2),
          c.call(prefixField + "_add", y1_J2, y1_J2, y1_J2),
          c.call(prefixField + "_sub", V, x3, y3),
          c.call(prefixField + "_mul", y3, r, y3),
          c.call(prefixField + "_sub", y3, y1_J2, y3),
          c.call(prefixField + "_add", z1, H, z3),
          c.call(prefixField + "_square", z3, z3),
          c.call(prefixField + "_sub", z3, Z1Z1, z3),
          c.call(prefixField + "_sub", z3, HH, z3)
        );
      }
      function buildAddAffine() {
        const f = module3.addFunction(prefix + "_addAffine");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.addParam("pr", "i32");
        f.addLocal("z1", "i32");
        const c = f.getCodeBuilder();
        const x1 = c.getLocal("p1");
        const y1 = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        f.addCode(c.setLocal("z1", c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2))));
        const x2 = c.getLocal("p2");
        const y2 = c.i32_add(c.getLocal("p2"), c.i32_const(n8));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        const H = c.i32_const(module3.alloc(n8));
        const HH = c.i32_const(module3.alloc(n8));
        const y2_minus_y1 = c.i32_const(module3.alloc(n8));
        const I = c.i32_const(module3.alloc(n8));
        const J = c.i32_const(module3.alloc(n8));
        const r = c.i32_const(module3.alloc(n8));
        const r2 = c.i32_const(module3.alloc(n8));
        const V = c.i32_const(module3.alloc(n8));
        const V2 = c.i32_const(module3.alloc(n8));
        const y1_J2 = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("p1")),
            [
              ...c.call(prefix + "_copyAffine", c.getLocal("p2"), c.getLocal("pr")),
              ...c.call(prefixField + "_one", c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2))),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("p2")),
            [
              ...c.call(prefix + "_copyAffine", c.getLocal("p1"), c.getLocal("pr")),
              ...c.call(prefixField + "_one", c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2))),
              ...c.ret([])
            ]
          ),
          c.if(
            c.call(prefixField + "_eq", x1, x2),
            c.if(
              c.call(prefixField + "_eq", y1, y2),
              [
                ...c.call(prefix + "_doubleAffine", c.getLocal("p2"), c.getLocal("pr")),
                ...c.ret([])
              ]
            )
          ),
          c.call(prefixField + "_sub", x2, x1, H),
          c.call(prefixField + "_sub", y2, y1, y2_minus_y1),
          c.call(prefixField + "_square", H, HH),
          c.call(prefixField + "_add", HH, HH, I),
          c.call(prefixField + "_add", I, I, I),
          c.call(prefixField + "_mul", H, I, J),
          c.call(prefixField + "_add", y2_minus_y1, y2_minus_y1, r),
          c.call(prefixField + "_mul", x1, I, V),
          c.call(prefixField + "_square", r, r2),
          c.call(prefixField + "_add", V, V, V2),
          c.call(prefixField + "_sub", r2, J, x3),
          c.call(prefixField + "_sub", x3, V2, x3),
          c.call(prefixField + "_mul", y1, J, y1_J2),
          c.call(prefixField + "_add", y1_J2, y1_J2, y1_J2),
          c.call(prefixField + "_sub", V, x3, y3),
          c.call(prefixField + "_mul", y3, r, y3),
          c.call(prefixField + "_sub", y3, y1_J2, y3),
          c.call(prefixField + "_add", H, H, z3)
        );
      }
      function buildNeg() {
        const f = module3.addFunction(prefix + "_neg");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const z = c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        f.addCode(
          c.call(prefixField + "_copy", x, x3),
          c.call(prefixField + "_neg", y, y3),
          c.call(prefixField + "_copy", z, z3)
        );
      }
      function buildNegAffine() {
        const f = module3.addFunction(prefix + "_negAffine");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        f.addCode(
          c.call(prefixField + "_copy", x, x3),
          c.call(prefixField + "_neg", y, y3)
        );
      }
      function buildSub() {
        const f = module3.addFunction(prefix + "_sub");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8 * 3));
        f.addCode(
          c.call(prefix + "_neg", c.getLocal("p2"), AUX),
          c.call(prefix + "_add", c.getLocal("p1"), AUX, c.getLocal("pr"))
        );
      }
      function buildSubMixed() {
        const f = module3.addFunction(prefix + "_subMixed");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8 * 3));
        f.addCode(
          c.call(prefix + "_negAffine", c.getLocal("p2"), AUX),
          c.call(prefix + "_addMixed", c.getLocal("p1"), AUX, c.getLocal("pr"))
        );
      }
      function buildSubAffine() {
        const f = module3.addFunction(prefix + "_subAffine");
        f.addParam("p1", "i32");
        f.addParam("p2", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8 * 3));
        f.addCode(
          c.call(prefix + "_negAffine", c.getLocal("p2"), AUX),
          c.call(prefix + "_addAffine", c.getLocal("p1"), AUX, c.getLocal("pr"))
        );
      }
      function buildNormalize() {
        const f = module3.addFunction(prefix + "_normalize");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const z = c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        const Z_inv = c.i32_const(module3.alloc(n8));
        const Z2_inv = c.i32_const(module3.alloc(n8));
        const Z3_inv = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            c.call(prefix + "_zero", c.getLocal("pr")),
            [
              ...c.call(prefixField + "_inverse", z, Z_inv),
              ...c.call(prefixField + "_square", Z_inv, Z2_inv),
              ...c.call(prefixField + "_mul", Z_inv, Z2_inv, Z3_inv),
              ...c.call(prefixField + "_mul", x, Z2_inv, x3),
              ...c.call(prefixField + "_mul", y, Z3_inv, y3),
              ...c.call(prefixField + "_one", z3)
            ]
          )
        );
      }
      function buildToAffine() {
        const f = module3.addFunction(prefix + "_toAffine");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const z = c.i32_add(c.getLocal("p1"), c.i32_const(n8 * 2));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const Z_inv = c.i32_const(module3.alloc(n8));
        const Z2_inv = c.i32_const(module3.alloc(n8));
        const Z3_inv = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZero", c.getLocal("p1")),
            [
              ...c.call(prefixField + "_zero", x3),
              ...c.call(prefixField + "_zero", y3)
            ],
            [
              ...c.call(prefixField + "_inverse", z, Z_inv),
              ...c.call(prefixField + "_square", Z_inv, Z2_inv),
              ...c.call(prefixField + "_mul", Z_inv, Z2_inv, Z3_inv),
              ...c.call(prefixField + "_mul", x, Z2_inv, x3),
              ...c.call(prefixField + "_mul", y, Z3_inv, y3)
            ]
          )
        );
      }
      function buildToJacobian() {
        const f = module3.addFunction(prefix + "_toJacobian");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(n8));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2));
        f.addCode(
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("p1")),
            c.call(prefix + "_zero", c.getLocal("pr")),
            [
              ...c.call(prefixField + "_one", z3),
              ...c.call(prefixField + "_copy", y, y3),
              ...c.call(prefixField + "_copy", x, x3)
            ]
          )
        );
      }
      function buildBatchToAffine() {
        const f = module3.addFunction(prefix + "_batchToAffine");
        f.addParam("pIn", "i32");
        f.addParam("n", "i32");
        f.addParam("pOut", "i32");
        f.addLocal("pAux", "i32");
        f.addLocal("itIn", "i32");
        f.addLocal("itAux", "i32");
        f.addLocal("itOut", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const tmp = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.setLocal("pAux", c.i32_load(c.i32_const(0))),
          c.i32_store(
            c.i32_const(0),
            c.i32_add(
              c.getLocal("pAux"),
              c.i32_mul(c.getLocal("n"), c.i32_const(n8))
            )
          ),
          c.call(
            prefixField + "_batchInverse",
            c.i32_add(c.getLocal("pIn"), c.i32_const(n8 * 2)),
            c.i32_const(n8 * 3),
            c.getLocal("n"),
            c.getLocal("pAux"),
            c.i32_const(n8)
          ),
          c.setLocal("itIn", c.getLocal("pIn")),
          c.setLocal("itAux", c.getLocal("pAux")),
          c.setLocal("itOut", c.getLocal("pOut")),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
            c.if(
              c.call(prefixField + "_isZero", c.getLocal("itAux")),
              [
                ...c.call(prefixField + "_zero", c.getLocal("itOut")),
                ...c.call(prefixField + "_zero", c.i32_add(c.getLocal("itOut"), c.i32_const(n8)))
              ],
              [
                ...c.call(
                  prefixField + "_mul",
                  c.getLocal("itAux"),
                  c.i32_add(c.getLocal("itIn"), c.i32_const(n8)),
                  tmp
                ),
                ...c.call(
                  prefixField + "_square",
                  c.getLocal("itAux"),
                  c.getLocal("itAux")
                ),
                ...c.call(
                  prefixField + "_mul",
                  c.getLocal("itAux"),
                  c.getLocal("itIn"),
                  c.getLocal("itOut")
                ),
                ...c.call(
                  prefixField + "_mul",
                  c.getLocal("itAux"),
                  tmp,
                  c.i32_add(c.getLocal("itOut"), c.i32_const(n8))
                )
              ]
            ),
            c.setLocal("itIn", c.i32_add(c.getLocal("itIn"), c.i32_const(n8 * 3))),
            c.setLocal("itOut", c.i32_add(c.getLocal("itOut"), c.i32_const(n8 * 2))),
            c.setLocal("itAux", c.i32_add(c.getLocal("itAux"), c.i32_const(n8))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          )),
          c.i32_store(
            c.i32_const(0),
            c.getLocal("pAux")
          )
        );
      }
      function buildReverseBytes() {
        const f = module3.addFunction(prefix + "__reverseBytes");
        f.addParam("pIn", "i32");
        f.addParam("n", "i32");
        f.addParam("pOut", "i32");
        f.addLocal("itOut", "i32");
        f.addLocal("itIn", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.setLocal(
            "itOut",
            c.i32_sub(
              c.i32_add(
                c.getLocal("pOut"),
                c.getLocal("n")
              ),
              c.i32_const(1)
            )
          ),
          c.setLocal(
            "itIn",
            c.getLocal("pIn")
          ),
          c.block(c.loop(
            c.br_if(1, c.i32_lt_s(c.getLocal("itOut"), c.getLocal("pOut"))),
            c.i32_store8(
              c.getLocal("itOut"),
              c.i32_load8_u(c.getLocal("itIn"))
            ),
            c.setLocal("itOut", c.i32_sub(c.getLocal("itOut"), c.i32_const(1))),
            c.setLocal("itIn", c.i32_add(c.getLocal("itIn"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildLEMtoC() {
        const f = module3.addFunction(prefix + "_LEMtoC");
        f.addParam("pIn", "i32");
        f.addParam("pOut", "i32");
        const c = f.getCodeBuilder();
        const tmp = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("pIn")),
            [
              ...c.call(prefixField + "_zero", c.getLocal("pOut")),
              ...c.i32_store8(
                c.getLocal("pOut"),
                c.i32_const(64)
              ),
              ...c.ret([])
            ]
          ),
          c.call(prefixField + "_fromMontgomery", c.getLocal("pIn"), tmp),
          c.call(prefix + "__reverseBytes", tmp, c.i32_const(n8), c.getLocal("pOut")),
          c.if(
            c.i32_eq(
              c.call(prefixField + "_sign", c.i32_add(c.getLocal("pIn"), c.i32_const(n8))),
              c.i32_const(-1)
            ),
            c.i32_store8(
              c.getLocal("pOut"),
              c.i32_or(
                c.i32_load8_u(c.getLocal("pOut")),
                c.i32_const(128)
              )
            )
          )
        );
      }
      function buildLEMtoU() {
        const f = module3.addFunction(prefix + "_LEMtoU");
        f.addParam("pIn", "i32");
        f.addParam("pOut", "i32");
        const c = f.getCodeBuilder();
        const pTmp = module3.alloc(n8 * 2);
        const tmp = c.i32_const(pTmp);
        const tmpX = c.i32_const(pTmp);
        const tmpY = c.i32_const(pTmp + n8);
        f.addCode(
          c.if(
            c.call(prefix + "_isZeroAffine", c.getLocal("pIn")),
            [
              ...c.call(prefix + "_zeroAffine", c.getLocal("pOut")),
              ...c.ret([])
            ]
          ),
          c.call(prefix + "_fromMontgomeryAffine", c.getLocal("pIn"), tmp),
          c.call(prefix + "__reverseBytes", tmpX, c.i32_const(n8), c.getLocal("pOut")),
          c.call(prefix + "__reverseBytes", tmpY, c.i32_const(n8), c.i32_add(c.getLocal("pOut"), c.i32_const(n8)))
        );
      }
      function buildUtoLEM() {
        const f = module3.addFunction(prefix + "_UtoLEM");
        f.addParam("pIn", "i32");
        f.addParam("pOut", "i32");
        const c = f.getCodeBuilder();
        const pTmp = module3.alloc(n8 * 2);
        const tmp = c.i32_const(pTmp);
        const tmpX = c.i32_const(pTmp);
        const tmpY = c.i32_const(pTmp + n8);
        f.addCode(
          c.if(
            c.i32_and(c.i32_load8_u(c.getLocal("pIn")), c.i32_const(64)),
            [
              ...c.call(prefix + "_zeroAffine", c.getLocal("pOut")),
              ...c.ret([])
            ]
          ),
          c.call(prefix + "__reverseBytes", c.getLocal("pIn"), c.i32_const(n8), tmpX),
          c.call(prefix + "__reverseBytes", c.i32_add(c.getLocal("pIn"), c.i32_const(n8)), c.i32_const(n8), tmpY),
          c.call(prefix + "_toMontgomeryAffine", tmp, c.getLocal("pOut"))
        );
      }
      function buildCtoLEM() {
        const f = module3.addFunction(prefix + "_CtoLEM");
        f.addParam("pIn", "i32");
        f.addParam("pOut", "i32");
        f.addLocal("firstByte", "i32");
        f.addLocal("greatest", "i32");
        const c = f.getCodeBuilder();
        const pTmp = module3.alloc(n8 * 2);
        const tmpX = c.i32_const(pTmp);
        const tmpY = c.i32_const(pTmp + n8);
        f.addCode(
          c.setLocal("firstByte", c.i32_load8_u(c.getLocal("pIn"))),
          c.if(
            c.i32_and(
              c.getLocal("firstByte"),
              c.i32_const(64)
            ),
            [
              ...c.call(prefix + "_zeroAffine", c.getLocal("pOut")),
              ...c.ret([])
            ]
          ),
          c.setLocal(
            "greatest",
            c.i32_and(
              c.getLocal("firstByte"),
              c.i32_const(128)
            )
          ),
          c.call(prefixField + "_copy", c.getLocal("pIn"), tmpY),
          c.i32_store8(tmpY, c.i32_and(c.getLocal("firstByte"), c.i32_const(63))),
          c.call(prefix + "__reverseBytes", tmpY, c.i32_const(n8), tmpX),
          c.call(prefixField + "_toMontgomery", tmpX, c.getLocal("pOut")),
          c.call(prefixField + "_square", c.getLocal("pOut"), tmpY),
          c.call(prefixField + "_mul", c.getLocal("pOut"), tmpY, tmpY),
          c.call(prefixField + "_add", tmpY, c.i32_const(pB), tmpY),
          c.call(prefixField + "_sqrt", tmpY, tmpY),
          c.call(prefixField + "_neg", tmpY, tmpX),
          c.if(
            c.i32_eq(
              c.call(prefixField + "_sign", tmpY),
              c.i32_const(-1)
            ),
            c.if(
              c.getLocal("greatest"),
              c.call(prefixField + "_copy", tmpY, c.i32_add(c.getLocal("pOut"), c.i32_const(n8))),
              c.call(prefixField + "_neg", tmpY, c.i32_add(c.getLocal("pOut"), c.i32_const(n8)))
            ),
            c.if(
              c.getLocal("greatest"),
              c.call(prefixField + "_neg", tmpY, c.i32_add(c.getLocal("pOut"), c.i32_const(n8))),
              c.call(prefixField + "_copy", tmpY, c.i32_add(c.getLocal("pOut"), c.i32_const(n8)))
            )
          )
        );
      }
      function buildInCurveAffine() {
        const f = module3.addFunction(prefix + "_inCurveAffine");
        f.addParam("pIn", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("pIn");
        const y = c.i32_add(c.getLocal("pIn"), c.i32_const(n8));
        const y2 = c.i32_const(module3.alloc(n8));
        const x3b = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.call(prefixField + "_square", y, y2),
          c.call(prefixField + "_square", x, x3b),
          c.call(prefixField + "_mul", x, x3b, x3b),
          c.call(prefixField + "_add", x3b, c.i32_const(pB), x3b),
          c.ret(
            c.call(prefixField + "_eq", y2, x3b)
          )
        );
      }
      function buildInCurve() {
        const f = module3.addFunction(prefix + "_inCurve");
        f.addParam("pIn", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const aux = c.i32_const(module3.alloc(n8 * 2));
        f.addCode(
          c.call(prefix + "_toAffine", c.getLocal("pIn"), aux),
          c.ret(
            c.call(prefix + "_inCurveAffine", aux)
          )
        );
      }
      buildIsZeroAffine();
      buildIsZero();
      buildZeroAffine();
      buildZero();
      buildCopyAffine();
      buildCopy();
      buildToJacobian();
      buildEqAffine();
      buildEqMixed();
      buildEq();
      buildDoubleAffine();
      buildDouble();
      buildAddAffine();
      buildAddMixed();
      buildAdd();
      buildNegAffine();
      buildNeg();
      buildSubAffine();
      buildSubMixed();
      buildSub();
      buildFromMontgomeryAffine();
      buildFromMontgomery();
      buildToMontgomeryAffine();
      buildToMontgomery();
      buildToAffine();
      buildInCurveAffine();
      buildInCurve();
      buildBatchToAffine();
      buildNormalize();
      buildReverseBytes();
      buildLEMtoU();
      buildLEMtoC();
      buildUtoLEM();
      buildCtoLEM();
      buildBatchConvertion(module3, prefix + "_batchLEMtoU", prefix + "_LEMtoU", n8 * 2, n8 * 2);
      buildBatchConvertion(module3, prefix + "_batchLEMtoC", prefix + "_LEMtoC", n8 * 2, n8);
      buildBatchConvertion(module3, prefix + "_batchUtoLEM", prefix + "_UtoLEM", n8 * 2, n8 * 2);
      buildBatchConvertion(module3, prefix + "_batchCtoLEM", prefix + "_CtoLEM", n8, n8 * 2, true);
      buildBatchConvertion(module3, prefix + "_batchToJacobian", prefix + "_toJacobian", n8 * 2, n8 * 3, true);
      buildMultiexp2(module3, prefix, prefix + "_multiexp", prefix + "_add", n8 * 3);
      buildMultiexp2(module3, prefix, prefix + "_multiexpAffine", prefix + "_addMixed", n8 * 2);
      buildTimesScalarNAF(
        module3,
        prefix + "_timesScalar",
        n8 * 3,
        prefix + "_add",
        prefix + "_double",
        prefix + "_sub",
        prefix + "_copy",
        prefix + "_zero"
      );
      buildTimesScalarNAF(
        module3,
        prefix + "_timesScalarAffine",
        n8 * 2,
        prefix + "_addMixed",
        prefix + "_double",
        prefix + "_subMixed",
        prefix + "_copyAffine",
        prefix + "_zero"
      );
      module3.exportFunction(prefix + "_isZero");
      module3.exportFunction(prefix + "_isZeroAffine");
      module3.exportFunction(prefix + "_eq");
      module3.exportFunction(prefix + "_eqMixed");
      module3.exportFunction(prefix + "_eqAffine");
      module3.exportFunction(prefix + "_copy");
      module3.exportFunction(prefix + "_copyAffine");
      module3.exportFunction(prefix + "_zero");
      module3.exportFunction(prefix + "_zeroAffine");
      module3.exportFunction(prefix + "_double");
      module3.exportFunction(prefix + "_doubleAffine");
      module3.exportFunction(prefix + "_add");
      module3.exportFunction(prefix + "_addMixed");
      module3.exportFunction(prefix + "_addAffine");
      module3.exportFunction(prefix + "_neg");
      module3.exportFunction(prefix + "_negAffine");
      module3.exportFunction(prefix + "_sub");
      module3.exportFunction(prefix + "_subMixed");
      module3.exportFunction(prefix + "_subAffine");
      module3.exportFunction(prefix + "_fromMontgomery");
      module3.exportFunction(prefix + "_fromMontgomeryAffine");
      module3.exportFunction(prefix + "_toMontgomery");
      module3.exportFunction(prefix + "_toMontgomeryAffine");
      module3.exportFunction(prefix + "_timesScalar");
      module3.exportFunction(prefix + "_timesScalarAffine");
      module3.exportFunction(prefix + "_normalize");
      module3.exportFunction(prefix + "_LEMtoU");
      module3.exportFunction(prefix + "_LEMtoC");
      module3.exportFunction(prefix + "_UtoLEM");
      module3.exportFunction(prefix + "_CtoLEM");
      module3.exportFunction(prefix + "_batchLEMtoU");
      module3.exportFunction(prefix + "_batchLEMtoC");
      module3.exportFunction(prefix + "_batchUtoLEM");
      module3.exportFunction(prefix + "_batchCtoLEM");
      module3.exportFunction(prefix + "_toAffine");
      module3.exportFunction(prefix + "_toJacobian");
      module3.exportFunction(prefix + "_batchToAffine");
      module3.exportFunction(prefix + "_batchToJacobian");
      module3.exportFunction(prefix + "_inCurve");
      module3.exportFunction(prefix + "_inCurveAffine");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_fft.js
var require_build_fft = __commonJS({
  "node_modules/wasmcurves/src/build_fft.js"(exports2, module2) {
    "use strict";
    var { isOdd: isOdd2, modInv, modPow } = require_bigint();
    var utils = require_utils();
    module2.exports = function buildFFT2(module3, prefix, gPrefix, fPrefix, opGtimesF) {
      const n64f = module3.modules[fPrefix].n64;
      const n8f = n64f * 8;
      const n64g = module3.modules[gPrefix].n64;
      const n8g = n64g * 8;
      const q = module3.modules[fPrefix].q;
      let rem = q - 1n;
      let maxBits = 0;
      while (!isOdd2(rem)) {
        maxBits++;
        rem = rem >> 1n;
      }
      let nr = 2n;
      while (modPow(nr, q >> 1n, q) === 1n) nr = nr + 1n;
      const w = new Array(maxBits + 1);
      w[maxBits] = modPow(nr, rem, q);
      let n = maxBits - 1;
      while (n >= 0) {
        w[n] = modPow(w[n + 1], 2n, q);
        n--;
      }
      const bytes = [];
      const R = (1n << BigInt(n8f * 8)) % q;
      for (let i = 0; i < w.length; i++) {
        const m = w[i] * R % q;
        bytes.push(...utils.bigInt2BytesLE(m, n8f));
      }
      const ROOTs = module3.alloc(bytes);
      const i2 = new Array(maxBits + 1);
      i2[0] = 1n;
      for (let i = 1; i <= maxBits; i++) {
        i2[i] = i2[i - 1] * 2n;
      }
      const bytesi2 = [];
      for (let i = 0; i <= maxBits; i++) {
        const m = modInv(i2[i], q) * R % q;
        bytesi2.push(...utils.bigInt2BytesLE(m, n8f));
      }
      const INV2 = module3.alloc(bytesi2);
      const shift = modPow(nr, 2n, q);
      const bytesShiftToSmallM = [];
      const bytesSConst = [];
      for (let i = 0; i <= maxBits; i++) {
        const shiftToSmallM = modPow(shift, 2n ** BigInt(i), q);
        const sConst = modInv(q + 1n - shiftToSmallM, q);
        bytesShiftToSmallM.push(...utils.bigInt2BytesLE(shiftToSmallM * R % q, n8f));
        bytesSConst.push(...utils.bigInt2BytesLE(sConst * R % q, n8f));
      }
      const SHIFT_TO_M = module3.alloc(bytesShiftToSmallM);
      const SCONST = module3.alloc(bytesSConst);
      function rev(x) {
        let r = 0;
        for (let i = 0; i < 8; i++) {
          if (x & 1 << i) {
            r = r | 128 >> i;
          }
        }
        return r;
      }
      const rtable = Array(256);
      for (let i = 0; i < 256; i++) {
        rtable[i] = rev(i);
      }
      const REVTABLE = module3.alloc(rtable);
      function buildLog2() {
        const f = module3.addFunction(prefix + "__log2");
        f.addParam("n", "i32");
        f.setReturnType("i32");
        f.addLocal("bits", "i32");
        f.addLocal("aux", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.setLocal(
            "aux",
            c.i32_shr_u(
              c.getLocal("n"),
              c.i32_const(1)
            )
          )
        );
        f.addCode(c.setLocal("bits", c.i32_const(0)));
        f.addCode(c.block(c.loop(
          c.br_if(
            1,
            c.i32_eqz(c.getLocal("aux"))
          ),
          c.setLocal(
            "aux",
            c.i32_shr_u(
              c.getLocal("aux"),
              c.i32_const(1)
            )
          ),
          c.setLocal(
            "bits",
            c.i32_add(
              c.getLocal("bits"),
              c.i32_const(1)
            )
          ),
          c.br(0)
        )));
        f.addCode(c.if(
          c.i32_ne(
            c.getLocal("n"),
            c.i32_shl(
              c.i32_const(1),
              c.getLocal("bits")
            )
          ),
          c.unreachable()
        ));
        f.addCode(c.if(
          c.i32_gt_u(
            c.getLocal("bits"),
            c.i32_const(maxBits)
          ),
          c.unreachable()
        ));
        f.addCode(c.getLocal("bits"));
      }
      function buildFFT3() {
        const f = module3.addFunction(prefix + "_fft");
        f.addParam("px", "i32");
        f.addParam("n", "i32");
        f.addLocal("bits", "i32");
        const c = f.getCodeBuilder();
        const One = c.i32_const(module3.alloc(n8f));
        f.addCode(
          c.setLocal(
            "bits",
            c.call(
              prefix + "__log2",
              c.getLocal("n")
            )
          ),
          c.call(fPrefix + "_one", One),
          c.call(
            prefix + "_rawfft",
            c.getLocal("px"),
            c.getLocal("bits"),
            c.i32_const(0),
            One
          )
        );
      }
      function buildIFFT() {
        const f = module3.addFunction(prefix + "_ifft");
        f.addParam("px", "i32");
        f.addParam("n", "i32");
        f.addLocal("bits", "i32");
        f.addLocal("pInv2", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.setLocal(
            "bits",
            c.call(
              prefix + "__log2",
              c.getLocal("n")
            )
          ),
          c.setLocal(
            "pInv2",
            c.i32_add(
              c.i32_const(INV2),
              c.i32_mul(
                c.getLocal("bits"),
                c.i32_const(n8f)
              )
            )
          ),
          c.call(
            prefix + "_rawfft",
            c.getLocal("px"),
            c.getLocal("bits"),
            c.i32_const(1),
            c.getLocal("pInv2")
          )
        );
      }
      function buildRawFFT() {
        const f = module3.addFunction(prefix + "_rawfft");
        f.addParam("px", "i32");
        f.addParam("bits", "i32");
        f.addParam("reverse", "i32");
        f.addParam("mulFactor", "i32");
        f.addLocal("s", "i32");
        f.addLocal("k", "i32");
        f.addLocal("j", "i32");
        f.addLocal("m", "i32");
        f.addLocal("mdiv2", "i32");
        f.addLocal("n", "i32");
        f.addLocal("pwm", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        const c = f.getCodeBuilder();
        const W = c.i32_const(module3.alloc(n8f));
        const T = c.i32_const(module3.alloc(n8g));
        const U = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.call(prefix + "__reversePermutation", c.getLocal("px"), c.getLocal("bits")),
          c.setLocal("n", c.i32_shl(c.i32_const(1), c.getLocal("bits"))),
          c.setLocal("s", c.i32_const(1)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_gt_u(
                c.getLocal("s"),
                c.getLocal("bits")
              )
            ),
            c.setLocal("m", c.i32_shl(c.i32_const(1), c.getLocal("s"))),
            c.setLocal(
              "pwm",
              c.i32_add(
                c.i32_const(ROOTs),
                c.i32_mul(
                  c.getLocal("s"),
                  c.i32_const(n8f)
                )
              )
            ),
            c.setLocal("k", c.i32_const(0)),
            c.block(c.loop(
              c.br_if(
                1,
                c.i32_ge_u(
                  c.getLocal("k"),
                  c.getLocal("n")
                )
              ),
              c.call(fPrefix + "_one", W),
              c.setLocal("mdiv2", c.i32_shr_u(c.getLocal("m"), c.i32_const(1))),
              c.setLocal("j", c.i32_const(0)),
              c.block(c.loop(
                c.br_if(
                  1,
                  c.i32_ge_u(
                    c.getLocal("j"),
                    c.getLocal("mdiv2")
                  )
                ),
                c.setLocal(
                  "idx1",
                  c.i32_add(
                    c.getLocal("px"),
                    c.i32_mul(
                      c.i32_add(
                        c.getLocal("k"),
                        c.getLocal("j")
                      ),
                      c.i32_const(n8g)
                    )
                  )
                ),
                c.setLocal(
                  "idx2",
                  c.i32_add(
                    c.getLocal("idx1"),
                    c.i32_mul(
                      c.getLocal("mdiv2"),
                      c.i32_const(n8g)
                    )
                  )
                ),
                c.call(
                  opGtimesF,
                  c.getLocal("idx2"),
                  W,
                  T
                ),
                c.call(
                  gPrefix + "_copy",
                  c.getLocal("idx1"),
                  U
                ),
                c.call(
                  gPrefix + "_add",
                  U,
                  T,
                  c.getLocal("idx1")
                ),
                c.call(
                  gPrefix + "_sub",
                  U,
                  T,
                  c.getLocal("idx2")
                ),
                c.call(
                  fPrefix + "_mul",
                  W,
                  c.getLocal("pwm"),
                  W
                ),
                c.setLocal("j", c.i32_add(c.getLocal("j"), c.i32_const(1))),
                c.br(0)
              )),
              c.setLocal("k", c.i32_add(c.getLocal("k"), c.getLocal("m"))),
              c.br(0)
            )),
            c.setLocal("s", c.i32_add(c.getLocal("s"), c.i32_const(1))),
            c.br(0)
          )),
          c.call(
            prefix + "__fftFinal",
            c.getLocal("px"),
            c.getLocal("bits"),
            c.getLocal("reverse"),
            c.getLocal("mulFactor")
          )
        );
      }
      function buildFinalInverse() {
        const f = module3.addFunction(prefix + "__fftFinal");
        f.addParam("px", "i32");
        f.addParam("bits", "i32");
        f.addParam("reverse", "i32");
        f.addParam("mulFactor", "i32");
        f.addLocal("n", "i32");
        f.addLocal("ndiv2", "i32");
        f.addLocal("pInv2", "i32");
        f.addLocal("i", "i32");
        f.addLocal("mask", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        const c = f.getCodeBuilder();
        const T = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.if(
            c.i32_and(
              c.i32_eqz(c.getLocal("reverse")),
              c.call(fPrefix + "_isOne", c.getLocal("mulFactor"))
            ),
            c.ret([])
          ),
          c.setLocal("n", c.i32_shl(c.i32_const(1), c.getLocal("bits"))),
          c.setLocal("mask", c.i32_sub(c.getLocal("n"), c.i32_const(1))),
          c.setLocal("i", c.i32_const(1)),
          c.setLocal(
            "ndiv2",
            c.i32_shr_u(
              c.getLocal("n"),
              c.i32_const(1)
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_ge_u(
                c.getLocal("i"),
                c.getLocal("ndiv2")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("px"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("px"),
                c.i32_mul(
                  c.i32_sub(
                    c.getLocal("n"),
                    c.getLocal("i")
                  ),
                  c.i32_const(n8g)
                )
              )
            ),
            c.if(
              c.getLocal("reverse"),
              c.if(
                c.call(fPrefix + "_isOne", c.getLocal("mulFactor")),
                [
                  ...c.call(gPrefix + "_copy", c.getLocal("idx1"), T),
                  ...c.call(gPrefix + "_copy", c.getLocal("idx2"), c.getLocal("idx1")),
                  ...c.call(gPrefix + "_copy", T, c.getLocal("idx2"))
                ],
                [
                  ...c.call(gPrefix + "_copy", c.getLocal("idx1"), T),
                  ...c.call(opGtimesF, c.getLocal("idx2"), c.getLocal("mulFactor"), c.getLocal("idx1")),
                  ...c.call(opGtimesF, T, c.getLocal("mulFactor"), c.getLocal("idx2"))
                ]
              ),
              c.if(
                c.call(fPrefix + "_isOne", c.getLocal("mulFactor")),
                [
                  // Do nothing (It should not be here)
                ],
                [
                  ...c.call(opGtimesF, c.getLocal("idx1"), c.getLocal("mulFactor"), c.getLocal("idx1")),
                  ...c.call(opGtimesF, c.getLocal("idx2"), c.getLocal("mulFactor"), c.getLocal("idx2"))
                ]
              )
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          )),
          c.if(
            c.call(fPrefix + "_isOne", c.getLocal("mulFactor")),
            [
              // Do nothing (It should not be here)
            ],
            [
              ...c.call(opGtimesF, c.getLocal("px"), c.getLocal("mulFactor"), c.getLocal("px")),
              ...c.setLocal(
                "idx2",
                c.i32_add(
                  c.getLocal("px"),
                  c.i32_mul(
                    c.getLocal("ndiv2"),
                    c.i32_const(n8g)
                  )
                )
              ),
              ...c.call(opGtimesF, c.getLocal("idx2"), c.getLocal("mulFactor"), c.getLocal("idx2"))
            ]
          )
        );
      }
      function buildReversePermutation() {
        const f = module3.addFunction(prefix + "__reversePermutation");
        f.addParam("px", "i32");
        f.addParam("bits", "i32");
        f.addLocal("n", "i32");
        f.addLocal("i", "i32");
        f.addLocal("ri", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        const c = f.getCodeBuilder();
        const T = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.setLocal("n", c.i32_shl(c.i32_const(1), c.getLocal("bits"))),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("n")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("px"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal("ri", c.call(prefix + "__rev", c.getLocal("i"), c.getLocal("bits"))),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("px"),
                c.i32_mul(
                  c.getLocal("ri"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.if(
              c.i32_lt_u(
                c.getLocal("i"),
                c.getLocal("ri")
              ),
              [
                ...c.call(gPrefix + "_copy", c.getLocal("idx1"), T),
                ...c.call(gPrefix + "_copy", c.getLocal("idx2"), c.getLocal("idx1")),
                ...c.call(gPrefix + "_copy", T, c.getLocal("idx2"))
              ]
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildRev() {
        const f = module3.addFunction(prefix + "__rev");
        f.addParam("x", "i32");
        f.addParam("bits", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.i32_rotl(
            c.i32_add(
              c.i32_add(
                c.i32_shl(
                  c.i32_load8_u(
                    c.i32_and(
                      c.getLocal("x"),
                      c.i32_const(255)
                    ),
                    REVTABLE,
                    0
                  ),
                  c.i32_const(24)
                ),
                c.i32_shl(
                  c.i32_load8_u(
                    c.i32_and(
                      c.i32_shr_u(
                        c.getLocal("x"),
                        c.i32_const(8)
                      ),
                      c.i32_const(255)
                    ),
                    REVTABLE,
                    0
                  ),
                  c.i32_const(16)
                )
              ),
              c.i32_add(
                c.i32_shl(
                  c.i32_load8_u(
                    c.i32_and(
                      c.i32_shr_u(
                        c.getLocal("x"),
                        c.i32_const(16)
                      ),
                      c.i32_const(255)
                    ),
                    REVTABLE,
                    0
                  ),
                  c.i32_const(8)
                ),
                c.i32_load8_u(
                  c.i32_and(
                    c.i32_shr_u(
                      c.getLocal("x"),
                      c.i32_const(24)
                    ),
                    c.i32_const(255)
                  ),
                  REVTABLE,
                  0
                )
              )
            ),
            c.getLocal("bits")
          )
        );
      }
      function buildFFTJoin() {
        const f = module3.addFunction(prefix + "_fftJoin");
        f.addParam("pBuff1", "i32");
        f.addParam("pBuff2", "i32");
        f.addParam("n", "i32");
        f.addParam("first", "i32");
        f.addParam("inc", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const W = c.i32_const(module3.alloc(n8f));
        const T = c.i32_const(module3.alloc(n8g));
        const U = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.call(fPrefix + "_copy", c.getLocal("first"), W),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("n")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("pBuff1"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("pBuff2"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              W,
              T
            ),
            c.call(
              gPrefix + "_copy",
              c.getLocal("idx1"),
              U
            ),
            c.call(
              gPrefix + "_add",
              U,
              T,
              c.getLocal("idx1")
            ),
            c.call(
              gPrefix + "_sub",
              U,
              T,
              c.getLocal("idx2")
            ),
            c.call(
              fPrefix + "_mul",
              W,
              c.getLocal("inc"),
              W
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildFFTJoinExt() {
        const f = module3.addFunction(prefix + "_fftJoinExt");
        f.addParam("pBuff1", "i32");
        f.addParam("pBuff2", "i32");
        f.addParam("n", "i32");
        f.addParam("first", "i32");
        f.addParam("inc", "i32");
        f.addParam("totalBits", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        f.addLocal("i", "i32");
        f.addLocal("pShiftToM", "i32");
        const c = f.getCodeBuilder();
        const W = c.i32_const(module3.alloc(n8f));
        const U = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.setLocal(
            "pShiftToM",
            c.i32_add(
              c.i32_const(SHIFT_TO_M),
              c.i32_mul(
                c.getLocal("totalBits"),
                c.i32_const(n8f)
              )
            )
          ),
          c.call(fPrefix + "_copy", c.getLocal("first"), W),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("n")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("pBuff1"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("pBuff2"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.call(
              gPrefix + "_add",
              c.getLocal("idx1"),
              c.getLocal("idx2"),
              U
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              c.getLocal("pShiftToM"),
              c.getLocal("idx2")
            ),
            c.call(
              gPrefix + "_add",
              c.getLocal("idx1"),
              c.getLocal("idx2"),
              c.getLocal("idx2")
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              W,
              c.getLocal("idx2")
            ),
            c.call(
              gPrefix + "_copy",
              U,
              c.getLocal("idx1")
            ),
            c.call(
              fPrefix + "_mul",
              W,
              c.getLocal("inc"),
              W
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildFFTJoinExtInv() {
        const f = module3.addFunction(prefix + "_fftJoinExtInv");
        f.addParam("pBuff1", "i32");
        f.addParam("pBuff2", "i32");
        f.addParam("n", "i32");
        f.addParam("first", "i32");
        f.addParam("inc", "i32");
        f.addParam("totalBits", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        f.addLocal("i", "i32");
        f.addLocal("pShiftToM", "i32");
        f.addLocal("pSConst", "i32");
        const c = f.getCodeBuilder();
        const W = c.i32_const(module3.alloc(n8f));
        const U = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.setLocal(
            "pShiftToM",
            c.i32_add(
              c.i32_const(SHIFT_TO_M),
              c.i32_mul(
                c.getLocal("totalBits"),
                c.i32_const(n8f)
              )
            )
          ),
          c.setLocal(
            "pSConst",
            c.i32_add(
              c.i32_const(SCONST),
              c.i32_mul(
                c.getLocal("totalBits"),
                c.i32_const(n8f)
              )
            )
          ),
          c.call(fPrefix + "_copy", c.getLocal("first"), W),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("n")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("pBuff1"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("pBuff2"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              W,
              U
            ),
            c.call(
              gPrefix + "_sub",
              c.getLocal("idx1"),
              U,
              c.getLocal("idx2")
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              c.getLocal("pSConst"),
              c.getLocal("idx2")
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx1"),
              c.getLocal("pShiftToM"),
              c.getLocal("idx1")
            ),
            c.call(
              gPrefix + "_sub",
              U,
              c.getLocal("idx1"),
              c.getLocal("idx1")
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx1"),
              c.getLocal("pSConst"),
              c.getLocal("idx1")
            ),
            c.call(
              fPrefix + "_mul",
              W,
              c.getLocal("inc"),
              W
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildPrepareLagrangeEvaluation() {
        const f = module3.addFunction(prefix + "_prepareLagrangeEvaluation");
        f.addParam("pBuff1", "i32");
        f.addParam("pBuff2", "i32");
        f.addParam("n", "i32");
        f.addParam("first", "i32");
        f.addParam("inc", "i32");
        f.addParam("totalBits", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        f.addLocal("i", "i32");
        f.addLocal("pShiftToM", "i32");
        f.addLocal("pSConst", "i32");
        const c = f.getCodeBuilder();
        const W = c.i32_const(module3.alloc(n8f));
        const U = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.setLocal(
            "pShiftToM",
            c.i32_add(
              c.i32_const(SHIFT_TO_M),
              c.i32_mul(
                c.getLocal("totalBits"),
                c.i32_const(n8f)
              )
            )
          ),
          c.setLocal(
            "pSConst",
            c.i32_add(
              c.i32_const(SCONST),
              c.i32_mul(
                c.getLocal("totalBits"),
                c.i32_const(n8f)
              )
            )
          ),
          c.call(fPrefix + "_copy", c.getLocal("first"), W),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("n")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("pBuff1"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("pBuff2"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx1"),
              c.getLocal("pShiftToM"),
              U
            ),
            c.call(
              gPrefix + "_sub",
              c.getLocal("idx2"),
              U,
              U
            ),
            c.call(
              gPrefix + "_sub",
              c.getLocal("idx1"),
              c.getLocal("idx2"),
              c.getLocal("idx2")
            ),
            c.call(
              opGtimesF,
              U,
              c.getLocal("pSConst"),
              c.getLocal("idx1")
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              W,
              c.getLocal("idx2")
            ),
            c.call(
              fPrefix + "_mul",
              W,
              c.getLocal("inc"),
              W
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildFFTMix() {
        const f = module3.addFunction(prefix + "_fftMix");
        f.addParam("pBuff", "i32");
        f.addParam("n", "i32");
        f.addParam("exp", "i32");
        f.addLocal("nGroups", "i32");
        f.addLocal("nPerGroup", "i32");
        f.addLocal("nPerGroupDiv2", "i32");
        f.addLocal("pairOffset", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        f.addLocal("i", "i32");
        f.addLocal("j", "i32");
        f.addLocal("pwm", "i32");
        const c = f.getCodeBuilder();
        const W = c.i32_const(module3.alloc(n8f));
        const T = c.i32_const(module3.alloc(n8g));
        const U = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.setLocal("nPerGroup", c.i32_shl(c.i32_const(1), c.getLocal("exp"))),
          c.setLocal("nPerGroupDiv2", c.i32_shr_u(c.getLocal("nPerGroup"), c.i32_const(1))),
          c.setLocal("nGroups", c.i32_shr_u(c.getLocal("n"), c.getLocal("exp"))),
          c.setLocal("pairOffset", c.i32_mul(c.getLocal("nPerGroupDiv2"), c.i32_const(n8g))),
          c.setLocal(
            "pwm",
            c.i32_add(
              c.i32_const(ROOTs),
              c.i32_mul(
                c.getLocal("exp"),
                c.i32_const(n8f)
              )
            )
          ),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("nGroups")
              )
            ),
            c.call(fPrefix + "_one", W),
            c.setLocal("j", c.i32_const(0)),
            c.block(c.loop(
              c.br_if(
                1,
                c.i32_eq(
                  c.getLocal("j"),
                  c.getLocal("nPerGroupDiv2")
                )
              ),
              c.setLocal(
                "idx1",
                c.i32_add(
                  c.getLocal("pBuff"),
                  c.i32_mul(
                    c.i32_add(
                      c.i32_mul(
                        c.getLocal("i"),
                        c.getLocal("nPerGroup")
                      ),
                      c.getLocal("j")
                    ),
                    c.i32_const(n8g)
                  )
                )
              ),
              c.setLocal(
                "idx2",
                c.i32_add(
                  c.getLocal("idx1"),
                  c.getLocal("pairOffset")
                )
              ),
              c.call(
                opGtimesF,
                c.getLocal("idx2"),
                W,
                T
              ),
              c.call(
                gPrefix + "_copy",
                c.getLocal("idx1"),
                U
              ),
              c.call(
                gPrefix + "_add",
                U,
                T,
                c.getLocal("idx1")
              ),
              c.call(
                gPrefix + "_sub",
                U,
                T,
                c.getLocal("idx2")
              ),
              c.call(
                fPrefix + "_mul",
                W,
                c.getLocal("pwm"),
                W
              ),
              c.setLocal("j", c.i32_add(c.getLocal("j"), c.i32_const(1))),
              c.br(0)
            )),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildFFTFinal() {
        const f = module3.addFunction(prefix + "_fftFinal");
        f.addParam("pBuff", "i32");
        f.addParam("n", "i32");
        f.addParam("factor", "i32");
        f.addLocal("idx1", "i32");
        f.addLocal("idx2", "i32");
        f.addLocal("i", "i32");
        f.addLocal("ndiv2", "i32");
        const c = f.getCodeBuilder();
        const T = c.i32_const(module3.alloc(n8g));
        f.addCode(
          c.setLocal("ndiv2", c.i32_shr_u(c.getLocal("n"), c.i32_const(1))),
          c.if(
            c.i32_and(
              c.getLocal("n"),
              c.i32_const(1)
            ),
            c.call(
              opGtimesF,
              c.i32_add(
                c.getLocal("pBuff"),
                c.i32_mul(
                  c.getLocal("ndiv2"),
                  c.i32_const(n8g)
                )
              ),
              c.getLocal("factor"),
              c.i32_add(
                c.getLocal("pBuff"),
                c.i32_mul(
                  c.getLocal("ndiv2"),
                  c.i32_const(n8g)
                )
              )
            )
          ),
          c.setLocal("i", c.i32_const(0)),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_ge_u(
                c.getLocal("i"),
                c.getLocal("ndiv2")
              )
            ),
            c.setLocal(
              "idx1",
              c.i32_add(
                c.getLocal("pBuff"),
                c.i32_mul(
                  c.getLocal("i"),
                  c.i32_const(n8g)
                )
              )
            ),
            c.setLocal(
              "idx2",
              c.i32_add(
                c.getLocal("pBuff"),
                c.i32_mul(
                  c.i32_sub(
                    c.i32_sub(
                      c.getLocal("n"),
                      c.i32_const(1)
                    ),
                    c.getLocal("i")
                  ),
                  c.i32_const(n8g)
                )
              )
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx2"),
              c.getLocal("factor"),
              T
            ),
            c.call(
              opGtimesF,
              c.getLocal("idx1"),
              c.getLocal("factor"),
              c.getLocal("idx2")
            ),
            c.call(
              gPrefix + "_copy",
              T,
              c.getLocal("idx1")
            ),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      buildRev();
      buildReversePermutation();
      buildFinalInverse();
      buildRawFFT();
      buildLog2();
      buildFFT3();
      buildIFFT();
      buildFFTJoin();
      buildFFTJoinExt();
      buildFFTJoinExtInv();
      buildFFTMix();
      buildFFTFinal();
      buildPrepareLagrangeEvaluation();
      module3.exportFunction(prefix + "_fft");
      module3.exportFunction(prefix + "_ifft");
      module3.exportFunction(prefix + "_rawfft");
      module3.exportFunction(prefix + "_fftJoin");
      module3.exportFunction(prefix + "_fftJoinExt");
      module3.exportFunction(prefix + "_fftJoinExtInv");
      module3.exportFunction(prefix + "_fftMix");
      module3.exportFunction(prefix + "_fftFinal");
      module3.exportFunction(prefix + "_prepareLagrangeEvaluation");
    };
  }
});

// node_modules/wasmcurves/src/build_pol.js
var require_build_pol = __commonJS({
  "node_modules/wasmcurves/src/build_pol.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildPol(module3, prefix, prefixField) {
      const n64 = module3.modules[prefixField].n64;
      const n8 = n64 * 8;
      function buildZero() {
        const f = module3.addFunction(prefix + "_zero");
        f.addParam("px", "i32");
        f.addParam("n", "i32");
        f.addLocal("lastp", "i32");
        f.addLocal("p", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.setLocal("p", c.getLocal("px")),
          c.setLocal(
            "lastp",
            c.i32_add(
              c.getLocal("px"),
              c.i32_mul(
                c.getLocal("n"),
                c.i32_const(n8)
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("p"),
                c.getLocal("lastp")
              )
            ),
            c.call(prefixField + "_zero", c.getLocal("p")),
            c.setLocal("p", c.i32_add(c.getLocal("p"), c.i32_const(n8))),
            c.br(0)
          ))
        );
      }
      function buildConstructLC() {
        const f = module3.addFunction(prefix + "_constructLC");
        f.addParam("ppolynomials", "i32");
        f.addParam("psignals", "i32");
        f.addParam("nSignals", "i32");
        f.addParam("pres", "i32");
        f.addLocal("i", "i32");
        f.addLocal("j", "i32");
        f.addLocal("pp", "i32");
        f.addLocal("ps", "i32");
        f.addLocal("pd", "i32");
        f.addLocal("ncoefs", "i32");
        const c = f.getCodeBuilder();
        const aux = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.setLocal("i", c.i32_const(0)),
          c.setLocal("pp", c.getLocal("ppolynomials")),
          c.setLocal("ps", c.getLocal("psignals")),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("i"),
                c.getLocal("nSignals")
              )
            ),
            c.setLocal("ncoefs", c.i32_load(c.getLocal("pp"))),
            c.setLocal("pp", c.i32_add(c.getLocal("pp"), c.i32_const(4))),
            c.setLocal("j", c.i32_const(0)),
            c.block(c.loop(
              c.br_if(
                1,
                c.i32_eq(
                  c.getLocal("j"),
                  c.getLocal("ncoefs")
                )
              ),
              c.setLocal(
                "pd",
                c.i32_add(
                  c.getLocal("pres"),
                  c.i32_mul(
                    c.i32_load(c.getLocal("pp")),
                    c.i32_const(n8)
                  )
                )
              ),
              c.setLocal("pp", c.i32_add(c.getLocal("pp"), c.i32_const(4))),
              c.call(
                prefixField + "_mul",
                c.getLocal("ps"),
                c.getLocal("pp"),
                aux
              ),
              c.call(
                prefixField + "_add",
                aux,
                c.getLocal("pd"),
                c.getLocal("pd")
              ),
              c.setLocal("pp", c.i32_add(c.getLocal("pp"), c.i32_const(n8))),
              c.setLocal("j", c.i32_add(c.getLocal("j"), c.i32_const(1))),
              c.br(0)
            )),
            c.setLocal("ps", c.i32_add(c.getLocal("ps"), c.i32_const(n8))),
            c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      buildZero();
      buildConstructLC();
      module3.exportFunction(prefix + "_zero");
      module3.exportFunction(prefix + "_constructLC");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_qap.js
var require_build_qap = __commonJS({
  "node_modules/wasmcurves/src/build_qap.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildQAP(module3, prefix, prefixField) {
      const n64 = module3.modules[prefixField].n64;
      const n8 = n64 * 8;
      function buildBuildABC() {
        const f = module3.addFunction(prefix + "_buildABC");
        f.addParam("pCoefs", "i32");
        f.addParam("nCoefs", "i32");
        f.addParam("pWitness", "i32");
        f.addParam("pA", "i32");
        f.addParam("pB", "i32");
        f.addParam("pC", "i32");
        f.addParam("offsetOut", "i32");
        f.addParam("nOut", "i32");
        f.addParam("offsetWitness", "i32");
        f.addParam("nWitness", "i32");
        f.addLocal("it", "i32");
        f.addLocal("ita", "i32");
        f.addLocal("itb", "i32");
        f.addLocal("last", "i32");
        f.addLocal("m", "i32");
        f.addLocal("c", "i32");
        f.addLocal("s", "i32");
        f.addLocal("pOut", "i32");
        const c = f.getCodeBuilder();
        const aux = c.i32_const(module3.alloc(n8));
        f.addCode(
          // Set output a and b to 0
          c.setLocal("ita", c.getLocal("pA")),
          c.setLocal("itb", c.getLocal("pB")),
          c.setLocal(
            "last",
            c.i32_add(
              c.getLocal("pA"),
              c.i32_mul(
                c.getLocal("nOut"),
                c.i32_const(n8)
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("ita"),
                c.getLocal("last")
              )
            ),
            c.call(prefixField + "_zero", c.getLocal("ita")),
            c.call(prefixField + "_zero", c.getLocal("itb")),
            c.setLocal("ita", c.i32_add(c.getLocal("ita"), c.i32_const(n8))),
            c.setLocal("itb", c.i32_add(c.getLocal("itb"), c.i32_const(n8))),
            c.br(0)
          )),
          c.setLocal("it", c.getLocal("pCoefs")),
          c.setLocal(
            "last",
            c.i32_add(
              c.getLocal("pCoefs"),
              c.i32_mul(
                c.getLocal("nCoefs"),
                c.i32_const(n8 + 12)
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("it"),
                c.getLocal("last")
              )
            ),
            c.setLocal(
              "s",
              c.i32_load(c.getLocal("it"), 8)
            ),
            c.if(
              c.i32_or(
                c.i32_lt_u(
                  c.getLocal("s"),
                  c.getLocal("offsetWitness")
                ),
                c.i32_ge_u(
                  c.getLocal("s"),
                  c.i32_add(
                    c.getLocal("offsetWitness"),
                    c.getLocal("nWitness")
                  )
                )
              ),
              [
                ...c.setLocal("it", c.i32_add(c.getLocal("it"), c.i32_const(n8 + 12))),
                ...c.br(1)
              ]
            ),
            c.setLocal(
              "m",
              c.i32_load(c.getLocal("it"))
            ),
            c.if(
              c.i32_eq(c.getLocal("m"), c.i32_const(0)),
              c.setLocal("pOut", c.getLocal("pA")),
              c.if(
                c.i32_eq(c.getLocal("m"), c.i32_const(1)),
                c.setLocal("pOut", c.getLocal("pB")),
                [
                  ...c.setLocal("it", c.i32_add(c.getLocal("it"), c.i32_const(n8 + 12))),
                  ...c.br(1)
                ]
              )
            ),
            c.setLocal(
              "c",
              c.i32_load(c.getLocal("it"), 4)
            ),
            c.if(
              c.i32_or(
                c.i32_lt_u(
                  c.getLocal("c"),
                  c.getLocal("offsetOut")
                ),
                c.i32_ge_u(
                  c.getLocal("c"),
                  c.i32_add(
                    c.getLocal("offsetOut"),
                    c.getLocal("nOut")
                  )
                )
              ),
              [
                ...c.setLocal("it", c.i32_add(c.getLocal("it"), c.i32_const(n8 + 12))),
                ...c.br(1)
              ]
            ),
            c.setLocal(
              "pOut",
              c.i32_add(
                c.getLocal("pOut"),
                c.i32_mul(
                  c.i32_sub(
                    c.getLocal("c"),
                    c.getLocal("offsetOut")
                  ),
                  c.i32_const(n8)
                )
              )
            ),
            c.call(
              prefixField + "_mul",
              c.i32_add(
                c.getLocal("pWitness"),
                c.i32_mul(
                  c.i32_sub(c.getLocal("s"), c.getLocal("offsetWitness")),
                  c.i32_const(n8)
                )
              ),
              c.i32_add(c.getLocal("it"), c.i32_const(12)),
              aux
            ),
            c.call(
              prefixField + "_add",
              c.getLocal("pOut"),
              aux,
              c.getLocal("pOut")
            ),
            c.setLocal("it", c.i32_add(c.getLocal("it"), c.i32_const(n8 + 12))),
            c.br(0)
          )),
          c.setLocal("ita", c.getLocal("pA")),
          c.setLocal("itb", c.getLocal("pB")),
          c.setLocal("it", c.getLocal("pC")),
          c.setLocal(
            "last",
            c.i32_add(
              c.getLocal("pA"),
              c.i32_mul(
                c.getLocal("nOut"),
                c.i32_const(n8)
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("ita"),
                c.getLocal("last")
              )
            ),
            c.call(
              prefixField + "_mul",
              c.getLocal("ita"),
              c.getLocal("itb"),
              c.getLocal("it")
            ),
            c.setLocal("ita", c.i32_add(c.getLocal("ita"), c.i32_const(n8))),
            c.setLocal("itb", c.i32_add(c.getLocal("itb"), c.i32_const(n8))),
            c.setLocal("it", c.i32_add(c.getLocal("it"), c.i32_const(n8))),
            c.br(0)
          ))
        );
      }
      function buildJoinABC() {
        const f = module3.addFunction(prefix + "_joinABC");
        f.addParam("pA", "i32");
        f.addParam("pB", "i32");
        f.addParam("pC", "i32");
        f.addParam("n", "i32");
        f.addParam("pP", "i32");
        f.addLocal("ita", "i32");
        f.addLocal("itb", "i32");
        f.addLocal("itc", "i32");
        f.addLocal("itp", "i32");
        f.addLocal("last", "i32");
        const c = f.getCodeBuilder();
        const aux = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.setLocal("ita", c.getLocal("pA")),
          c.setLocal("itb", c.getLocal("pB")),
          c.setLocal("itc", c.getLocal("pC")),
          c.setLocal("itp", c.getLocal("pP")),
          c.setLocal(
            "last",
            c.i32_add(
              c.getLocal("pA"),
              c.i32_mul(
                c.getLocal("n"),
                c.i32_const(n8)
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("ita"),
                c.getLocal("last")
              )
            ),
            c.call(
              prefixField + "_mul",
              c.getLocal("ita"),
              c.getLocal("itb"),
              aux
            ),
            c.call(
              prefixField + "_sub",
              aux,
              c.getLocal("itc"),
              c.getLocal("itp")
            ),
            c.setLocal("ita", c.i32_add(c.getLocal("ita"), c.i32_const(n8))),
            c.setLocal("itb", c.i32_add(c.getLocal("itb"), c.i32_const(n8))),
            c.setLocal("itc", c.i32_add(c.getLocal("itc"), c.i32_const(n8))),
            c.setLocal("itp", c.i32_add(c.getLocal("itp"), c.i32_const(n8))),
            c.br(0)
          ))
        );
      }
      function buildBatchAdd() {
        const f = module3.addFunction(prefix + "_batchAdd");
        f.addParam("pa", "i32");
        f.addParam("pb", "i32");
        f.addParam("n", "i32");
        f.addParam("pr", "i32");
        f.addLocal("ita", "i32");
        f.addLocal("itb", "i32");
        f.addLocal("itr", "i32");
        f.addLocal("last", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.setLocal("ita", c.getLocal("pa")),
          c.setLocal("itb", c.getLocal("pb")),
          c.setLocal("itr", c.getLocal("pr")),
          c.setLocal(
            "last",
            c.i32_add(
              c.getLocal("pa"),
              c.i32_mul(
                c.getLocal("n"),
                c.i32_const(n8)
              )
            )
          ),
          c.block(c.loop(
            c.br_if(
              1,
              c.i32_eq(
                c.getLocal("ita"),
                c.getLocal("last")
              )
            ),
            c.call(
              prefixField + "_add",
              c.getLocal("ita"),
              c.getLocal("itb"),
              c.getLocal("itr")
            ),
            c.setLocal("ita", c.i32_add(c.getLocal("ita"), c.i32_const(n8))),
            c.setLocal("itb", c.i32_add(c.getLocal("itb"), c.i32_const(n8))),
            c.setLocal("itr", c.i32_add(c.getLocal("itr"), c.i32_const(n8))),
            c.br(0)
          ))
        );
      }
      buildBuildABC();
      buildJoinABC();
      buildBatchAdd();
      module3.exportFunction(prefix + "_buildABC");
      module3.exportFunction(prefix + "_joinABC");
      module3.exportFunction(prefix + "_batchAdd");
      return prefix;
    };
  }
});

// node_modules/wasmcurves/src/build_applykey.js
var require_build_applykey = __commonJS({
  "node_modules/wasmcurves/src/build_applykey.js"(exports2, module2) {
    "use strict";
    module2.exports = function buildApplyKey(module3, fnName, gPrefix, frPrefix, sizeGIn, sizeGOut, sizeF, opGtimesF) {
      const f = module3.addFunction(fnName);
      f.addParam("pIn", "i32");
      f.addParam("n", "i32");
      f.addParam("pFirst", "i32");
      f.addParam("pInc", "i32");
      f.addParam("pOut", "i32");
      f.addLocal("pOldFree", "i32");
      f.addLocal("i", "i32");
      f.addLocal("pFrom", "i32");
      f.addLocal("pTo", "i32");
      const c = f.getCodeBuilder();
      const t = c.i32_const(module3.alloc(sizeF));
      f.addCode(
        c.setLocal("pFrom", c.getLocal("pIn")),
        c.setLocal("pTo", c.getLocal("pOut"))
      );
      f.addCode(
        c.call(
          frPrefix + "_copy",
          c.getLocal("pFirst"),
          t
        )
      );
      f.addCode(
        c.setLocal("i", c.i32_const(0)),
        c.block(c.loop(
          c.br_if(1, c.i32_eq(c.getLocal("i"), c.getLocal("n"))),
          c.call(
            opGtimesF,
            c.getLocal("pFrom"),
            t,
            c.getLocal("pTo")
          ),
          c.setLocal("pFrom", c.i32_add(c.getLocal("pFrom"), c.i32_const(sizeGIn))),
          c.setLocal("pTo", c.i32_add(c.getLocal("pTo"), c.i32_const(sizeGOut))),
          // t = t* inc
          c.call(
            frPrefix + "_mul",
            t,
            c.getLocal("pInc"),
            t
          ),
          c.setLocal("i", c.i32_add(c.getLocal("i"), c.i32_const(1))),
          c.br(0)
        ))
      );
      module3.exportFunction(fnName);
    };
  }
});

// node_modules/wasmcurves/src/bn128/build_bn128.js
var require_build_bn128 = __commonJS({
  "node_modules/wasmcurves/src/bn128/build_bn128.js"(exports2, module2) {
    "use strict";
    var utils = require_utils();
    var buildF1m = require_build_f1m();
    var buildF1 = require_build_f1();
    var buildF2m = require_build_f2m();
    var buildF3m = require_build_f3m();
    var buildCurve = require_build_curve_jacobian_a0();
    var buildFFT2 = require_build_fft();
    var buildPol = require_build_pol();
    var buildQAP = require_build_qap();
    var buildApplyKey = require_build_applykey();
    var { bitLength: bitLength2, modInv, isOdd: isOdd2, isNegative: isNegative2 } = require_bigint();
    module2.exports = function buildBN128(module3, _prefix) {
      const prefix = _prefix || "bn128";
      if (module3.modules[prefix]) return prefix;
      const q = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
      const r = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
      const n64 = Math.floor((bitLength2(q - 1n) - 1) / 64) + 1;
      const n8 = n64 * 8;
      const frsize = n8;
      const f1size = n8;
      const f2size = f1size * 2;
      const ftsize = f1size * 12;
      const pr = module3.alloc(utils.bigInt2BytesLE(r, frsize));
      const f1mPrefix = buildF1m(module3, q, "f1m");
      buildF1(module3, r, "fr", "frm");
      const pG1b = module3.alloc(utils.bigInt2BytesLE(toMontgomery(3n), f1size));
      const g1mPrefix = buildCurve(module3, "g1m", "f1m", pG1b);
      buildFFT2(module3, "frm", "frm", "frm", "frm_mul");
      buildPol(module3, "pol", "frm");
      buildQAP(module3, "qap", "frm");
      const f2mPrefix = buildF2m(module3, "f1m_neg", "f2m", "f1m");
      const pG2b = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(19485874751759354771024239261021720505790618469301721065564631296452457478373n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(266929791119991161246907387137283842545076965332900288569378510910307636690n), f1size)
      ]);
      const g2mPrefix = buildCurve(module3, "g2m", "f2m", pG2b);
      function buildGTimesFr(fnName, opMul) {
        const f = module3.addFunction(fnName);
        f.addParam("pG", "i32");
        f.addParam("pFr", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8));
        f.addCode(
          c.call("frm_fromMontgomery", c.getLocal("pFr"), AUX),
          c.call(
            opMul,
            c.getLocal("pG"),
            AUX,
            c.i32_const(n8),
            c.getLocal("pr")
          )
        );
        module3.exportFunction(fnName);
      }
      buildGTimesFr("g1m_timesFr", "g1m_timesScalar");
      buildFFT2(module3, "g1m", "g1m", "frm", "g1m_timesFr");
      buildGTimesFr("g2m_timesFr", "g2m_timesScalar");
      buildFFT2(module3, "g2m", "g2m", "frm", "g2m_timesFr");
      buildGTimesFr("g1m_timesFrAffine", "g1m_timesScalarAffine");
      buildGTimesFr("g2m_timesFrAffine", "g2m_timesScalarAffine");
      buildApplyKey(module3, "frm_batchApplyKey", "fmr", "frm", n8, n8, n8, "frm_mul");
      buildApplyKey(module3, "g1m_batchApplyKey", "g1m", "frm", n8 * 3, n8 * 3, n8, "g1m_timesFr");
      buildApplyKey(module3, "g1m_batchApplyKeyMixed", "g1m", "frm", n8 * 2, n8 * 3, n8, "g1m_timesFrAffine");
      buildApplyKey(module3, "g2m_batchApplyKey", "g2m", "frm", n8 * 2 * 3, n8 * 3 * 2, n8, "g2m_timesFr");
      buildApplyKey(module3, "g2m_batchApplyKeyMixed", "g2m", "frm", n8 * 2 * 2, n8 * 3 * 2, n8, "g2m_timesFrAffine");
      function toMontgomery(a) {
        return BigInt(a) * (1n << BigInt(f1size * 8)) % q;
      }
      const G1gen = [
        1n,
        2n,
        1n
      ];
      const pG1gen = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G1gen[0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1gen[1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1gen[2]), f1size)
        ]
      );
      const G1zero = [
        0n,
        1n,
        0n
      ];
      const pG1zero = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G1zero[0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1zero[1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1zero[2]), f1size)
        ]
      );
      const G2gen = [
        [
          10857046999023057135944570762232829481370756359578518086990519993285655852781n,
          11559732032986387107991004021392285783925812861821192530917403151452391805634n
        ],
        [
          8495653923123431417604973247489272438418190587263600148770280649306958101930n,
          4082367875863433681332203403145435568316851327593401208105741076214120093531n
        ],
        [
          1n,
          0n
        ]
      ];
      const pG2gen = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[0][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[0][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[1][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[1][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[2][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[2][1]), f1size)
        ]
      );
      const G2zero = [
        [
          0n,
          0n
        ],
        [
          1n,
          0n
        ],
        [
          0n,
          0n
        ]
      ];
      const pG2zero = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[0][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[0][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[1][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[1][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[2][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[2][1]), f1size)
        ]
      );
      const pOneT = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(1), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0), f1size)
      ]);
      const pNonResidueF6 = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(9), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(1), f1size)
      ]);
      const pTwoInv = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(modInv(2n, q)), f1size),
        ...utils.bigInt2BytesLE(0n, f1size)
      ]);
      const pAltBn128Twist = pNonResidueF6;
      const pTwistCoefB = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(19485874751759354771024239261021720505790618469301721065564631296452457478373n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(266929791119991161246907387137283842545076965332900288569378510910307636690n), f1size)
      ]);
      function build_mulNR6() {
        const f = module3.addFunction(prefix + "_mulNR6");
        f.addParam("x", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(
            f2mPrefix + "_mul",
            c.i32_const(pNonResidueF6),
            c.getLocal("x"),
            c.getLocal("pr")
          )
        );
      }
      build_mulNR6();
      const f6mPrefix = buildF3m(module3, prefix + "_mulNR6", "f6m", "f2m");
      function build_mulNR12() {
        const f = module3.addFunction(prefix + "_mulNR12");
        f.addParam("x", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(
            f2mPrefix + "_mul",
            c.i32_const(pNonResidueF6),
            c.i32_add(c.getLocal("x"), c.i32_const(n8 * 4)),
            c.getLocal("pr")
          ),
          c.call(
            f2mPrefix + "_copy",
            c.getLocal("x"),
            c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 2))
          ),
          c.call(
            f2mPrefix + "_copy",
            c.i32_add(c.getLocal("x"), c.i32_const(n8 * 2)),
            c.i32_add(c.getLocal("pr"), c.i32_const(n8 * 4))
          )
        );
      }
      build_mulNR12();
      const ftmPrefix = buildF2m(module3, prefix + "_mulNR12", "ftm", f6mPrefix);
      const ateLoopCount = 29793968203157093288n;
      const ateLoopBitBytes = bits2(ateLoopCount);
      const pAteLoopBitBytes = module3.alloc(ateLoopBitBytes);
      const isLoopNegative = false;
      const ateCoefSize = 3 * f2size;
      const ateNDblCoefs = ateLoopBitBytes.length - 1;
      const ateNAddCoefs = ateLoopBitBytes.reduce((acc, b) => acc + (b != 0 ? 1 : 0), 0);
      const ateNCoefs = ateNAddCoefs + ateNDblCoefs + 1;
      const prePSize = 3 * 2 * n8;
      const preQSize = 3 * n8 * 2 + ateNCoefs * ateCoefSize;
      const finalExpIsNegative = false;
      module3.modules[prefix] = {
        n64,
        pG1gen,
        pG1zero,
        pG1b,
        pG2gen,
        pG2zero,
        pG2b,
        pq: module3.modules["f1m"].pq,
        pr,
        pOneT,
        prePSize,
        preQSize,
        r: r.toString(),
        q: q.toString()
      };
      const finalExpZ = 4965661367192848881n;
      function naf2(n) {
        let E = n;
        const res = [];
        while (E > 0n) {
          if (isOdd2(E)) {
            const z = 2 - Number(E % 4n);
            res.push(z);
            E = E - BigInt(z);
          } else {
            res.push(0);
          }
          E = E >> 1n;
        }
        return res;
      }
      function bits2(n) {
        let E = n;
        const res = [];
        while (E > 0n) {
          if (isOdd2(E)) {
            res.push(1);
          } else {
            res.push(0);
          }
          E = E >> 1n;
        }
        return res;
      }
      function buildPrepareG1() {
        const f = module3.addFunction(prefix + "_prepareG1");
        f.addParam("pP", "i32");
        f.addParam("ppreP", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(g1mPrefix + "_normalize", c.getLocal("pP"), c.getLocal("ppreP"))
          // TODO Remove if already in affine
        );
      }
      function buildPrepAddStep() {
        const f = module3.addFunction(prefix + "_prepAddStep");
        f.addParam("pQ", "i32");
        f.addParam("pR", "i32");
        f.addParam("pCoef", "i32");
        const c = f.getCodeBuilder();
        const X2 = c.getLocal("pQ");
        const Y2 = c.i32_add(c.getLocal("pQ"), c.i32_const(f2size));
        const X1 = c.getLocal("pR");
        const Y1 = c.i32_add(c.getLocal("pR"), c.i32_const(f2size));
        const Z1 = c.i32_add(c.getLocal("pR"), c.i32_const(2 * f2size));
        const ELL_0 = c.getLocal("pCoef");
        const ELL_VW = c.i32_add(c.getLocal("pCoef"), c.i32_const(f2size));
        const ELL_VV = c.i32_add(c.getLocal("pCoef"), c.i32_const(2 * f2size));
        const D = ELL_VW;
        const E = c.i32_const(module3.alloc(f2size));
        const F = c.i32_const(module3.alloc(f2size));
        const G = c.i32_const(module3.alloc(f2size));
        const H = c.i32_const(module3.alloc(f2size));
        const I = c.i32_const(module3.alloc(f2size));
        const J = c.i32_const(module3.alloc(f2size));
        const AUX = c.i32_const(module3.alloc(f2size));
        f.addCode(
          // D = X1 - X2*Z1
          c.call(f2mPrefix + "_mul", X2, Z1, D),
          c.call(f2mPrefix + "_sub", X1, D, D),
          // E = Y1 - Y2*Z1
          c.call(f2mPrefix + "_mul", Y2, Z1, E),
          c.call(f2mPrefix + "_sub", Y1, E, E),
          // F = D^2
          c.call(f2mPrefix + "_square", D, F),
          // G = E^2
          c.call(f2mPrefix + "_square", E, G),
          // H = D*F
          c.call(f2mPrefix + "_mul", D, F, H),
          // I = X1 * F
          c.call(f2mPrefix + "_mul", X1, F, I),
          // J = H + Z1*G - (I+I)
          c.call(f2mPrefix + "_add", I, I, AUX),
          c.call(f2mPrefix + "_mul", Z1, G, J),
          c.call(f2mPrefix + "_add", H, J, J),
          c.call(f2mPrefix + "_sub", J, AUX, J),
          // X3 (X1) = D*J
          c.call(f2mPrefix + "_mul", D, J, X1),
          // Y3 (Y1) = E*(I-J)-(H*Y1)
          c.call(f2mPrefix + "_mul", H, Y1, Y1),
          c.call(f2mPrefix + "_sub", I, J, AUX),
          c.call(f2mPrefix + "_mul", E, AUX, AUX),
          c.call(f2mPrefix + "_sub", AUX, Y1, Y1),
          // Z3 (Z1) = Z1*H
          c.call(f2mPrefix + "_mul", Z1, H, Z1),
          // ell_0 = xi * (E * X2 - D * Y2)
          c.call(f2mPrefix + "_mul", D, Y2, AUX),
          c.call(f2mPrefix + "_mul", E, X2, ELL_0),
          c.call(f2mPrefix + "_sub", ELL_0, AUX, ELL_0),
          c.call(f2mPrefix + "_mul", ELL_0, c.i32_const(pAltBn128Twist), ELL_0),
          // ell_VV = - E (later: * xP)
          c.call(f2mPrefix + "_neg", E, ELL_VV)
          // ell_VW = D (later: * yP    )
          // Already assigned
        );
      }
      function buildPrepDoubleStep() {
        const f = module3.addFunction(prefix + "_prepDblStep");
        f.addParam("pR", "i32");
        f.addParam("pCoef", "i32");
        const c = f.getCodeBuilder();
        const X1 = c.getLocal("pR");
        const Y1 = c.i32_add(c.getLocal("pR"), c.i32_const(f2size));
        const Z1 = c.i32_add(c.getLocal("pR"), c.i32_const(2 * f2size));
        const ELL_0 = c.getLocal("pCoef");
        const ELL_VW = c.i32_add(c.getLocal("pCoef"), c.i32_const(f2size));
        const ELL_VV = c.i32_add(c.getLocal("pCoef"), c.i32_const(2 * f2size));
        const A = c.i32_const(module3.alloc(f2size));
        const B = c.i32_const(module3.alloc(f2size));
        const C2 = c.i32_const(module3.alloc(f2size));
        const D = c.i32_const(module3.alloc(f2size));
        const E = c.i32_const(module3.alloc(f2size));
        const F = c.i32_const(module3.alloc(f2size));
        const G = c.i32_const(module3.alloc(f2size));
        const H = c.i32_const(module3.alloc(f2size));
        const I = c.i32_const(module3.alloc(f2size));
        const J = c.i32_const(module3.alloc(f2size));
        const E2 = c.i32_const(module3.alloc(f2size));
        const AUX = c.i32_const(module3.alloc(f2size));
        f.addCode(
          // A = X1 * Y1 / 2
          c.call(f2mPrefix + "_mul", Y1, c.i32_const(pTwoInv), A),
          c.call(f2mPrefix + "_mul", X1, A, A),
          // B = Y1^2
          c.call(f2mPrefix + "_square", Y1, B),
          // C = Z1^2
          c.call(f2mPrefix + "_square", Z1, C2),
          // D = 3 * C
          c.call(f2mPrefix + "_add", C2, C2, D),
          c.call(f2mPrefix + "_add", D, C2, D),
          // E = twist_b * D
          c.call(f2mPrefix + "_mul", c.i32_const(pTwistCoefB), D, E),
          // F = 3 * E
          c.call(f2mPrefix + "_add", E, E, F),
          c.call(f2mPrefix + "_add", E, F, F),
          // G = (B+F)/2
          c.call(f2mPrefix + "_add", B, F, G),
          c.call(f2mPrefix + "_mul", G, c.i32_const(pTwoInv), G),
          // H = (Y1+Z1)^2-(B+C)
          c.call(f2mPrefix + "_add", B, C2, AUX),
          c.call(f2mPrefix + "_add", Y1, Z1, H),
          c.call(f2mPrefix + "_square", H, H),
          c.call(f2mPrefix + "_sub", H, AUX, H),
          // I = E-B
          c.call(f2mPrefix + "_sub", E, B, I),
          // J = X1^2
          c.call(f2mPrefix + "_square", X1, J),
          // E_squared = E^2
          c.call(f2mPrefix + "_square", E, E2),
          // X3 (X1) = A * (B-F)
          c.call(f2mPrefix + "_sub", B, F, AUX),
          c.call(f2mPrefix + "_mul", A, AUX, X1),
          // Y3 (Y1) = G^2 - 3*E^2
          c.call(f2mPrefix + "_add", E2, E2, AUX),
          c.call(f2mPrefix + "_add", E2, AUX, AUX),
          c.call(f2mPrefix + "_square", G, Y1),
          c.call(f2mPrefix + "_sub", Y1, AUX, Y1),
          // Z3 (Z1) = B * H
          c.call(f2mPrefix + "_mul", B, H, Z1),
          // ell_0 = xi * I
          c.call(f2mPrefix + "_mul", c.i32_const(pAltBn128Twist), I, ELL_0),
          // ell_VW = - H (later: * yP)
          c.call(f2mPrefix + "_neg", H, ELL_VW),
          // ell_VV = 3*J (later: * xP)
          c.call(f2mPrefix + "_add", J, J, ELL_VV),
          c.call(f2mPrefix + "_add", J, ELL_VV, ELL_VV)
        );
      }
      function buildMulByQ() {
        const f = module3.addFunction(prefix + "_mulByQ");
        f.addParam("p1", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("p1");
        const y = c.i32_add(c.getLocal("p1"), c.i32_const(f2size));
        const z = c.i32_add(c.getLocal("p1"), c.i32_const(f2size * 2));
        const x3 = c.getLocal("pr");
        const y3 = c.i32_add(c.getLocal("pr"), c.i32_const(f2size));
        const z3 = c.i32_add(c.getLocal("pr"), c.i32_const(f2size * 2));
        const MulByQX = c.i32_const(module3.alloc([
          ...utils.bigInt2BytesLE(toMontgomery("21575463638280843010398324269430826099269044274347216827212613867836435027261"), f1size),
          ...utils.bigInt2BytesLE(toMontgomery("10307601595873709700152284273816112264069230130616436755625194854815875713954"), f1size)
        ]));
        const MulByQY = c.i32_const(module3.alloc([
          ...utils.bigInt2BytesLE(toMontgomery("2821565182194536844548159561693502659359617185244120367078079554186484126554"), f1size),
          ...utils.bigInt2BytesLE(toMontgomery("3505843767911556378687030309984248845540243509899259641013678093033130930403"), f1size)
        ]));
        f.addCode(
          // The frobeniusMap(1) in this field, is the conjugate
          c.call(f2mPrefix + "_conjugate", x, x3),
          c.call(f2mPrefix + "_mul", MulByQX, x3, x3),
          c.call(f2mPrefix + "_conjugate", y, y3),
          c.call(f2mPrefix + "_mul", MulByQY, y3, y3),
          c.call(f2mPrefix + "_conjugate", z, z3)
        );
      }
      function buildPrepareG2() {
        buildMulByQ();
        const f = module3.addFunction(prefix + "_prepareG2");
        f.addParam("pQ", "i32");
        f.addParam("ppreQ", "i32");
        f.addLocal("pCoef", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const QX = c.getLocal("pQ");
        const pR = module3.alloc(f2size * 3);
        const R = c.i32_const(pR);
        const RX = c.i32_const(pR);
        const RY = c.i32_const(pR + f2size);
        const RZ = c.i32_const(pR + 2 * f2size);
        const cQX = c.i32_add(c.getLocal("ppreQ"), c.i32_const(0));
        const cQY = c.i32_add(c.getLocal("ppreQ"), c.i32_const(f2size));
        const pQ1 = module3.alloc(f2size * 3);
        const Q1 = c.i32_const(pQ1);
        const pQ2 = module3.alloc(f2size * 3);
        const Q2 = c.i32_const(pQ2);
        const Q2Y = c.i32_const(pQ2 + f2size);
        f.addCode(
          c.call(g2mPrefix + "_normalize", QX, cQX),
          // TODO Remove if already in affine
          c.call(f2mPrefix + "_copy", cQX, RX),
          c.call(f2mPrefix + "_copy", cQY, RY),
          c.call(f2mPrefix + "_one", RZ)
        );
        f.addCode(
          c.setLocal("pCoef", c.i32_add(c.getLocal("ppreQ"), c.i32_const(f2size * 3))),
          c.setLocal("i", c.i32_const(ateLoopBitBytes.length - 2)),
          c.block(c.loop(
            c.call(prefix + "_prepDblStep", R, c.getLocal("pCoef")),
            c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize))),
            c.if(
              c.i32_load8_s(c.getLocal("i"), pAteLoopBitBytes),
              [
                ...c.call(prefix + "_prepAddStep", cQX, R, c.getLocal("pCoef")),
                ...c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize)))
              ]
            ),
            c.br_if(1, c.i32_eqz(c.getLocal("i"))),
            c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
        f.addCode(
          c.call(prefix + "_mulByQ", cQX, Q1),
          c.call(prefix + "_mulByQ", Q1, Q2)
        );
        if (isLoopNegative) {
          f.addCode(
            c.call(f2mPrefix + "_neg", RY, RY)
          );
        }
        f.addCode(
          c.call(f2mPrefix + "_neg", Q2Y, Q2Y),
          c.call(prefix + "_prepAddStep", Q1, R, c.getLocal("pCoef")),
          c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize))),
          c.call(prefix + "_prepAddStep", Q2, R, c.getLocal("pCoef")),
          c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize)))
        );
      }
      function buildMulBy024Old() {
        const f = module3.addFunction(prefix + "__mulBy024Old");
        f.addParam("pEll0", "i32");
        f.addParam("pEllVW", "i32");
        f.addParam("pEllVV", "i32");
        f.addParam("pR", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("pEll0");
        const x2 = c.getLocal("pEllVV");
        const x4 = c.getLocal("pEllVW");
        const z0 = c.getLocal("pR");
        const pAUX12 = module3.alloc(ftsize);
        const AUX12 = c.i32_const(pAUX12);
        const AUX12_0 = c.i32_const(pAUX12);
        const AUX12_2 = c.i32_const(pAUX12 + f2size);
        const AUX12_4 = c.i32_const(pAUX12 + f2size * 2);
        const AUX12_6 = c.i32_const(pAUX12 + f2size * 3);
        const AUX12_8 = c.i32_const(pAUX12 + f2size * 4);
        const AUX12_10 = c.i32_const(pAUX12 + f2size * 5);
        f.addCode(
          c.call(f2mPrefix + "_copy", x0, AUX12_0),
          c.call(f2mPrefix + "_zero", AUX12_2),
          c.call(f2mPrefix + "_copy", x2, AUX12_4),
          c.call(f2mPrefix + "_zero", AUX12_6),
          c.call(f2mPrefix + "_copy", x4, AUX12_8),
          c.call(f2mPrefix + "_zero", AUX12_10),
          c.call(ftmPrefix + "_mul", AUX12, z0, z0)
        );
      }
      function buildMulBy024() {
        const f = module3.addFunction(prefix + "__mulBy024");
        f.addParam("pEll0", "i32");
        f.addParam("pEllVW", "i32");
        f.addParam("pEllVV", "i32");
        f.addParam("pR", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("pEll0");
        const x2 = c.getLocal("pEllVV");
        const x4 = c.getLocal("pEllVW");
        const z0 = c.getLocal("pR");
        const z1 = c.i32_add(c.getLocal("pR"), c.i32_const(2 * n8));
        const z2 = c.i32_add(c.getLocal("pR"), c.i32_const(4 * n8));
        const z3 = c.i32_add(c.getLocal("pR"), c.i32_const(6 * n8));
        const z4 = c.i32_add(c.getLocal("pR"), c.i32_const(8 * n8));
        const z5 = c.i32_add(c.getLocal("pR"), c.i32_const(10 * n8));
        const t0 = c.i32_const(module3.alloc(f2size));
        const t1 = c.i32_const(module3.alloc(f2size));
        const t2 = c.i32_const(module3.alloc(f2size));
        const s0 = c.i32_const(module3.alloc(f2size));
        const T3 = c.i32_const(module3.alloc(f2size));
        const T4 = c.i32_const(module3.alloc(f2size));
        const D0 = c.i32_const(module3.alloc(f2size));
        const D2 = c.i32_const(module3.alloc(f2size));
        const D4 = c.i32_const(module3.alloc(f2size));
        const S1 = c.i32_const(module3.alloc(f2size));
        const AUX = c.i32_const(module3.alloc(f2size));
        f.addCode(
          // D0 = z0 * x0;
          c.call(f2mPrefix + "_mul", z0, x0, D0),
          // D2 = z2 * x2;
          c.call(f2mPrefix + "_mul", z2, x2, D2),
          // D4 = z4 * x4;
          c.call(f2mPrefix + "_mul", z4, x4, D4),
          // t2 = z0 + z4;
          c.call(f2mPrefix + "_add", z0, z4, t2),
          // t1 = z0 + z2;
          c.call(f2mPrefix + "_add", z0, z2, t1),
          // s0 = z1 + z3 + z5;
          c.call(f2mPrefix + "_add", z1, z3, s0),
          c.call(f2mPrefix + "_add", s0, z5, s0),
          // For z.a_.a_ = z0.
          // S1 = z1 * x2;
          c.call(f2mPrefix + "_mul", z1, x2, S1),
          // T3 = S1 + D4;
          c.call(f2mPrefix + "_add", S1, D4, T3),
          // T4 = my_Fp6::non_residue * T3 + D0;
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), T3, T4),
          c.call(f2mPrefix + "_add", T4, D0, z0),
          // z0 = T4;
          // For z.a_.b_ = z1
          // T3 = z5 * x4;
          c.call(f2mPrefix + "_mul", z5, x4, T3),
          // S1 = S1 + T3;
          c.call(f2mPrefix + "_add", S1, T3, S1),
          // T3 = T3 + D2;
          c.call(f2mPrefix + "_add", T3, D2, T3),
          // T4 = my_Fp6::non_residue * T3;
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), T3, T4),
          // T3 = z1 * x0;
          c.call(f2mPrefix + "_mul", z1, x0, T3),
          // S1 = S1 + T3;
          c.call(f2mPrefix + "_add", S1, T3, S1),
          // T4 = T4 + T3;
          c.call(f2mPrefix + "_add", T4, T3, z1),
          // z1 = T4;
          // For z.a_.c_ = z2
          // t0 = x0 + x2;
          c.call(f2mPrefix + "_add", x0, x2, t0),
          // T3 = t1 * t0 - D0 - D2;
          c.call(f2mPrefix + "_mul", t1, t0, T3),
          c.call(f2mPrefix + "_add", D0, D2, AUX),
          c.call(f2mPrefix + "_sub", T3, AUX, T3),
          // T4 = z3 * x4;
          c.call(f2mPrefix + "_mul", z3, x4, T4),
          // S1 = S1 + T4;
          c.call(f2mPrefix + "_add", S1, T4, S1),
          // For z.b_.a_ = z3 (z3 needs z2)
          // t0 = z2 + z4;
          c.call(f2mPrefix + "_add", z2, z4, t0),
          // T3 = T3 + T4;
          // z2 = T3;
          c.call(f2mPrefix + "_add", T3, T4, z2),
          // t1 = x2 + x4;
          c.call(f2mPrefix + "_add", x2, x4, t1),
          // T3 = t0 * t1 - D2 - D4;
          c.call(f2mPrefix + "_mul", t1, t0, T3),
          c.call(f2mPrefix + "_add", D2, D4, AUX),
          c.call(f2mPrefix + "_sub", T3, AUX, T3),
          // T4 = my_Fp6::non_residue * T3;
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), T3, T4),
          // T3 = z3 * x0;
          c.call(f2mPrefix + "_mul", z3, x0, T3),
          // S1 = S1 + T3;
          c.call(f2mPrefix + "_add", S1, T3, S1),
          // T4 = T4 + T3;
          c.call(f2mPrefix + "_add", T4, T3, z3),
          // z3 = T4;
          // For z.b_.b_ = z4
          // T3 = z5 * x2;
          c.call(f2mPrefix + "_mul", z5, x2, T3),
          // S1 = S1 + T3;
          c.call(f2mPrefix + "_add", S1, T3, S1),
          // T4 = my_Fp6::non_residue * T3;
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), T3, T4),
          // t0 = x0 + x4;
          c.call(f2mPrefix + "_add", x0, x4, t0),
          // T3 = t2 * t0 - D0 - D4;
          c.call(f2mPrefix + "_mul", t2, t0, T3),
          c.call(f2mPrefix + "_add", D0, D4, AUX),
          c.call(f2mPrefix + "_sub", T3, AUX, T3),
          // T4 = T4 + T3;
          c.call(f2mPrefix + "_add", T4, T3, z4),
          // z4 = T4;
          // For z.b_.c_ = z5.
          // t0 = x0 + x2 + x4;
          c.call(f2mPrefix + "_add", x0, x2, t0),
          c.call(f2mPrefix + "_add", t0, x4, t0),
          // T3 = s0 * t0 - S1;
          c.call(f2mPrefix + "_mul", s0, t0, T3),
          c.call(f2mPrefix + "_sub", T3, S1, z5)
          // z5 = T3;
        );
      }
      function buildMillerLoop() {
        const f = module3.addFunction(prefix + "_millerLoop");
        f.addParam("ppreP", "i32");
        f.addParam("ppreQ", "i32");
        f.addParam("r", "i32");
        f.addLocal("pCoef", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const preP_PX = c.getLocal("ppreP");
        const preP_PY = c.i32_add(c.getLocal("ppreP"), c.i32_const(f1size));
        const ELL_0 = c.getLocal("pCoef");
        const ELL_VW = c.i32_add(c.getLocal("pCoef"), c.i32_const(f2size));
        const ELL_VV = c.i32_add(c.getLocal("pCoef"), c.i32_const(2 * f2size));
        const pVW = module3.alloc(f2size);
        const VW = c.i32_const(pVW);
        const pVV = module3.alloc(f2size);
        const VV = c.i32_const(pVV);
        const F = c.getLocal("r");
        f.addCode(
          c.call(ftmPrefix + "_one", F),
          c.setLocal("pCoef", c.i32_add(c.getLocal("ppreQ"), c.i32_const(f2size * 3))),
          c.setLocal("i", c.i32_const(ateLoopBitBytes.length - 2)),
          c.block(c.loop(
            c.call(ftmPrefix + "_square", F, F),
            c.call(f2mPrefix + "_mul1", ELL_VW, preP_PY, VW),
            c.call(f2mPrefix + "_mul1", ELL_VV, preP_PX, VV),
            c.call(prefix + "__mulBy024", ELL_0, VW, VV, F),
            c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize))),
            c.if(
              c.i32_load8_s(c.getLocal("i"), pAteLoopBitBytes),
              [
                ...c.call(f2mPrefix + "_mul1", ELL_VW, preP_PY, VW),
                ...c.call(f2mPrefix + "_mul1", ELL_VV, preP_PX, VV),
                ...c.call(prefix + "__mulBy024", ELL_0, VW, VV, F),
                ...c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize)))
              ]
            ),
            c.br_if(1, c.i32_eqz(c.getLocal("i"))),
            c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
        if (isLoopNegative) {
          f.addCode(
            c.call(ftmPrefix + "_inverse", F, F)
          );
        }
        f.addCode(
          c.call(f2mPrefix + "_mul1", ELL_VW, preP_PY, VW),
          c.call(f2mPrefix + "_mul1", ELL_VV, preP_PX, VV),
          c.call(prefix + "__mulBy024", ELL_0, VW, VV, F),
          c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize))),
          c.call(f2mPrefix + "_mul1", ELL_VW, preP_PY, VW),
          c.call(f2mPrefix + "_mul1", ELL_VV, preP_PX, VV),
          c.call(prefix + "__mulBy024", ELL_0, VW, VV, F),
          c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize)))
        );
      }
      function buildFrobeniusMap(n) {
        const F12 = [
          [
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n]
          ],
          [
            [1n, 0n],
            [8376118865763821496583973867626364092589906065868298776909617916018768340080n, 16469823323077808223889137241176536799009286646108169935659301613961712198316n],
            [21888242871839275220042445260109153167277707414472061641714758635765020556617n, 0n],
            [11697423496358154304825782922584725312912383441159505038794027105778954184319n, 303847389135065887422783454877609941456349188919719272345083954437860409601n],
            [21888242871839275220042445260109153167277707414472061641714758635765020556616n, 0n],
            [3321304630594332808241809054958361220322477375291206261884409189760185844239n, 5722266937896532885780051958958348231143373700109372999374820235121374419868n],
            [21888242871839275222246405745257275088696311157297823662689037894645226208582n, 0n],
            [13512124006075453725662431877630910996106405091429524885779419978626457868503n, 5418419548761466998357268504080738289687024511189653727029736280683514010267n],
            [2203960485148121921418603742825762020974279258880205651966n, 0n],
            [10190819375481120917420622822672549775783927716138318623895010788866272024264n, 21584395482704209334823622290379665147239961968378104390343953940207365798982n],
            [2203960485148121921418603742825762020974279258880205651967n, 0n],
            [18566938241244942414004596690298913868373833782006617400804628704885040364344n, 16165975933942742336466353786298926857552937457188450663314217659523851788715n]
          ]
        ];
        const F6 = [
          [
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n]
          ],
          [
            [1n, 0n],
            [21575463638280843010398324269430826099269044274347216827212613867836435027261n, 10307601595873709700152284273816112264069230130616436755625194854815875713954n],
            [21888242871839275220042445260109153167277707414472061641714758635765020556616n, 0n],
            [3772000881919853776433695186713858239009073593817195771773381919316419345261n, 2236595495967245188281701248203181795121068902605861227855261137820944008926n],
            [2203960485148121921418603742825762020974279258880205651966n, 0n],
            [18429021223477853657660792034369865839114504446431234726392080002137598044644n, 9344045779998320333812420223237981029506012124075525679208581902008406485703n]
          ],
          [
            [1n, 0n],
            [2581911344467009335267311115468803099551665605076196740867805258568234346338n, 19937756971775647987995932169929341994314640652964949448313374472400716661030n],
            [2203960485148121921418603742825762020974279258880205651966n, 0n],
            [5324479202449903542726783395506214481928257762400643279780343368557297135718n, 16208900380737693084919495127334387981393726419856888799917914180988844123039n],
            [21888242871839275220042445260109153167277707414472061641714758635765020556616n, 0n],
            [13981852324922362344252311234282257507216387789820983642040889267519694726527n, 7629828391165209371577384193250820201684255241773809077146787135900891633097n]
          ]
        ];
        const f = module3.addFunction(prefix + "__frobeniusMap" + n);
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        for (let i = 0; i < 6; i++) {
          const X = i == 0 ? c.getLocal("x") : c.i32_add(c.getLocal("x"), c.i32_const(i * f2size));
          const Xc0 = X;
          const Xc1 = c.i32_add(c.getLocal("x"), c.i32_const(i * f2size + f1size));
          const R = i == 0 ? c.getLocal("r") : c.i32_add(c.getLocal("r"), c.i32_const(i * f2size));
          const Rc0 = R;
          const Rc1 = c.i32_add(c.getLocal("r"), c.i32_const(i * f2size + f1size));
          const coef = mul2(F12[Math.floor(i / 3)][n % 12], F6[i % 3][n % 6]);
          const pCoef = module3.alloc([
            ...utils.bigInt2BytesLE(toMontgomery(coef[0]), 32),
            ...utils.bigInt2BytesLE(toMontgomery(coef[1]), 32)
          ]);
          if (n % 2 == 1) {
            f.addCode(
              c.call(f1mPrefix + "_copy", Xc0, Rc0),
              c.call(f1mPrefix + "_neg", Xc1, Rc1),
              c.call(f2mPrefix + "_mul", R, c.i32_const(pCoef), R)
            );
          } else {
            f.addCode(c.call(f2mPrefix + "_mul", X, c.i32_const(pCoef), R));
          }
        }
        function mul2(a, b) {
          const ac0 = BigInt(a[0]);
          const ac1 = BigInt(a[1]);
          const bc0 = BigInt(b[0]);
          const bc1 = BigInt(b[1]);
          const res = [
            (ac0 * bc0 - ac1 * bc1) % q,
            (ac0 * bc1 + ac1 * bc0) % q
          ];
          if (isNegative2(res[0])) res[0] = res[0] + q;
          return res;
        }
      }
      function buildFinalExponentiationFirstChunk() {
        const f = module3.addFunction(prefix + "__finalExponentiationFirstChunk");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const elt = c.getLocal("x");
        const eltC0 = elt;
        const eltC1 = c.i32_add(elt, c.i32_const(n8 * 6));
        const r2 = c.getLocal("r");
        const pA = module3.alloc(ftsize);
        const A = c.i32_const(pA);
        const Ac0 = A;
        const Ac1 = c.i32_const(pA + n8 * 6);
        const B = c.i32_const(module3.alloc(ftsize));
        const C2 = c.i32_const(module3.alloc(ftsize));
        const D = c.i32_const(module3.alloc(ftsize));
        f.addCode(
          // const alt_bn128_Fq12 A = alt_bn128_Fq12(elt.c0,-elt.c1);
          c.call(f6mPrefix + "_copy", eltC0, Ac0),
          c.call(f6mPrefix + "_neg", eltC1, Ac1),
          // const alt_bn128_Fq12 B = elt.inverse();
          c.call(ftmPrefix + "_inverse", elt, B),
          // const alt_bn128_Fq12 C = A * B;
          c.call(ftmPrefix + "_mul", A, B, C2),
          // const alt_bn128_Fq12 D = C.Frobenius_map(2);
          c.call(prefix + "__frobeniusMap2", C2, D),
          // const alt_bn128_Fq12 result = D * C;
          c.call(ftmPrefix + "_mul", C2, D, r2)
        );
      }
      function buildCyclotomicSquare() {
        const f = module3.addFunction(prefix + "__cyclotomicSquare");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x4 = c.i32_add(c.getLocal("x"), c.i32_const(f2size));
        const x3 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f2size));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(3 * f2size));
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(4 * f2size));
        const x5 = c.i32_add(c.getLocal("x"), c.i32_const(5 * f2size));
        const r0 = c.getLocal("r");
        const r4 = c.i32_add(c.getLocal("r"), c.i32_const(f2size));
        const r3 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f2size));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(3 * f2size));
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(4 * f2size));
        const r5 = c.i32_add(c.getLocal("r"), c.i32_const(5 * f2size));
        const t0 = c.i32_const(module3.alloc(f2size));
        const t1 = c.i32_const(module3.alloc(f2size));
        const t2 = c.i32_const(module3.alloc(f2size));
        const t3 = c.i32_const(module3.alloc(f2size));
        const t4 = c.i32_const(module3.alloc(f2size));
        const t5 = c.i32_const(module3.alloc(f2size));
        const tmp = c.i32_const(module3.alloc(f2size));
        const AUX = c.i32_const(module3.alloc(f2size));
        f.addCode(
          //    // t0 + t1*y = (z0 + z1*y)^2 = a^2
          //    tmp = z0 * z1;
          //    t0 = (z0 + z1) * (z0 + my_Fp6::non_residue * z1) - tmp - my_Fp6::non_residue * tmp;
          //    t1 = tmp + tmp;
          c.call(f2mPrefix + "_mul", x0, x1, tmp),
          c.call(f2mPrefix + "_mul", x1, c.i32_const(pNonResidueF6), t0),
          c.call(f2mPrefix + "_add", x0, t0, t0),
          c.call(f2mPrefix + "_add", x0, x1, AUX),
          c.call(f2mPrefix + "_mul", AUX, t0, t0),
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), tmp, AUX),
          c.call(f2mPrefix + "_add", tmp, AUX, AUX),
          c.call(f2mPrefix + "_sub", t0, AUX, t0),
          c.call(f2mPrefix + "_add", tmp, tmp, t1),
          //  // t2 + t3*y = (z2 + z3*y)^2 = b^2
          //  tmp = z2 * z3;
          //  t2 = (z2 + z3) * (z2 + my_Fp6::non_residue * z3) - tmp - my_Fp6::non_residue * tmp;
          //  t3 = tmp + tmp;
          c.call(f2mPrefix + "_mul", x2, x3, tmp),
          c.call(f2mPrefix + "_mul", x3, c.i32_const(pNonResidueF6), t2),
          c.call(f2mPrefix + "_add", x2, t2, t2),
          c.call(f2mPrefix + "_add", x2, x3, AUX),
          c.call(f2mPrefix + "_mul", AUX, t2, t2),
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), tmp, AUX),
          c.call(f2mPrefix + "_add", tmp, AUX, AUX),
          c.call(f2mPrefix + "_sub", t2, AUX, t2),
          c.call(f2mPrefix + "_add", tmp, tmp, t3),
          //  // t4 + t5*y = (z4 + z5*y)^2 = c^2
          //  tmp = z4 * z5;
          //  t4 = (z4 + z5) * (z4 + my_Fp6::non_residue * z5) - tmp - my_Fp6::non_residue * tmp;
          //  t5 = tmp + tmp;
          c.call(f2mPrefix + "_mul", x4, x5, tmp),
          c.call(f2mPrefix + "_mul", x5, c.i32_const(pNonResidueF6), t4),
          c.call(f2mPrefix + "_add", x4, t4, t4),
          c.call(f2mPrefix + "_add", x4, x5, AUX),
          c.call(f2mPrefix + "_mul", AUX, t4, t4),
          c.call(f2mPrefix + "_mul", c.i32_const(pNonResidueF6), tmp, AUX),
          c.call(f2mPrefix + "_add", tmp, AUX, AUX),
          c.call(f2mPrefix + "_sub", t4, AUX, t4),
          c.call(f2mPrefix + "_add", tmp, tmp, t5),
          // For A
          // z0 = 3 * t0 - 2 * z0
          c.call(f2mPrefix + "_sub", t0, x0, r0),
          c.call(f2mPrefix + "_add", r0, r0, r0),
          c.call(f2mPrefix + "_add", t0, r0, r0),
          // z1 = 3 * t1 + 2 * z1
          c.call(f2mPrefix + "_add", t1, x1, r1),
          c.call(f2mPrefix + "_add", r1, r1, r1),
          c.call(f2mPrefix + "_add", t1, r1, r1),
          // For B
          // z2 = 3 * (xi * t5) + 2 * z2
          c.call(f2mPrefix + "_mul", t5, c.i32_const(pAltBn128Twist), AUX),
          c.call(f2mPrefix + "_add", AUX, x2, r2),
          c.call(f2mPrefix + "_add", r2, r2, r2),
          c.call(f2mPrefix + "_add", AUX, r2, r2),
          // z3 = 3 * t4 - 2 * z3
          c.call(f2mPrefix + "_sub", t4, x3, r3),
          c.call(f2mPrefix + "_add", r3, r3, r3),
          c.call(f2mPrefix + "_add", t4, r3, r3),
          // For C
          // z4 = 3 * t2 - 2 * z4
          c.call(f2mPrefix + "_sub", t2, x4, r4),
          c.call(f2mPrefix + "_add", r4, r4, r4),
          c.call(f2mPrefix + "_add", t2, r4, r4),
          // z5 = 3 * t3 + 2 * z5
          c.call(f2mPrefix + "_add", t3, x5, r5),
          c.call(f2mPrefix + "_add", r5, r5, r5),
          c.call(f2mPrefix + "_add", t3, r5, r5)
        );
      }
      function buildCyclotomicExp(exponent, fnName) {
        const exponentNafBytes = naf2(exponent).map((b) => b == -1 ? 255 : b);
        const pExponentNafBytes = module3.alloc(exponentNafBytes);
        const f = module3.addFunction(prefix + "__cyclotomicExp_" + fnName);
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        f.addLocal("bit", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("x");
        const res = c.getLocal("r");
        const inverse = c.i32_const(module3.alloc(ftsize));
        f.addCode(
          c.call(ftmPrefix + "_conjugate", x, inverse),
          c.call(ftmPrefix + "_one", res),
          c.if(
            c.teeLocal("bit", c.i32_load8_s(c.i32_const(exponentNafBytes.length - 1), pExponentNafBytes)),
            c.if(
              c.i32_eq(
                c.getLocal("bit"),
                c.i32_const(1)
              ),
              c.call(ftmPrefix + "_mul", res, x, res),
              c.call(ftmPrefix + "_mul", res, inverse, res)
            )
          ),
          c.setLocal("i", c.i32_const(exponentNafBytes.length - 2)),
          c.block(c.loop(
            c.call(prefix + "__cyclotomicSquare", res, res),
            c.if(
              c.teeLocal("bit", c.i32_load8_s(c.getLocal("i"), pExponentNafBytes)),
              c.if(
                c.i32_eq(
                  c.getLocal("bit"),
                  c.i32_const(1)
                ),
                c.call(ftmPrefix + "_mul", res, x, res),
                c.call(ftmPrefix + "_mul", res, inverse, res)
              )
            ),
            c.br_if(1, c.i32_eqz(c.getLocal("i"))),
            c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildFinalExponentiationLastChunk() {
        buildCyclotomicSquare();
        buildCyclotomicExp(finalExpZ, "w0");
        const f = module3.addFunction(prefix + "__finalExponentiationLastChunk");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const elt = c.getLocal("x");
        const result = c.getLocal("r");
        const A = c.i32_const(module3.alloc(ftsize));
        const B = c.i32_const(module3.alloc(ftsize));
        const C2 = c.i32_const(module3.alloc(ftsize));
        const D = c.i32_const(module3.alloc(ftsize));
        const E = c.i32_const(module3.alloc(ftsize));
        const F = c.i32_const(module3.alloc(ftsize));
        const G = c.i32_const(module3.alloc(ftsize));
        const H = c.i32_const(module3.alloc(ftsize));
        const I = c.i32_const(module3.alloc(ftsize));
        const J = c.i32_const(module3.alloc(ftsize));
        const K = c.i32_const(module3.alloc(ftsize));
        const L = c.i32_const(module3.alloc(ftsize));
        const M2 = c.i32_const(module3.alloc(ftsize));
        const N = c.i32_const(module3.alloc(ftsize));
        const O = c.i32_const(module3.alloc(ftsize));
        const P = c.i32_const(module3.alloc(ftsize));
        const Q = c.i32_const(module3.alloc(ftsize));
        const R = c.i32_const(module3.alloc(ftsize));
        const S = c.i32_const(module3.alloc(ftsize));
        const T = c.i32_const(module3.alloc(ftsize));
        const U = c.i32_const(module3.alloc(ftsize));
        f.addCode(
          // A = exp_by_neg_z(elt)  // = elt^(-z)
          c.call(prefix + "__cyclotomicExp_w0", elt, A),
          finalExpIsNegative ? [] : c.call(ftmPrefix + "_conjugate", A, A),
          // B = A^2                // = elt^(-2*z)
          c.call(prefix + "__cyclotomicSquare", A, B),
          // C = B^2                // = elt^(-4*z)
          c.call(prefix + "__cyclotomicSquare", B, C2),
          // D = C * B              // = elt^(-6*z)
          c.call(ftmPrefix + "_mul", C2, B, D),
          // E = exp_by_neg_z(D)    // = elt^(6*z^2)
          c.call(prefix + "__cyclotomicExp_w0", D, E),
          finalExpIsNegative ? [] : c.call(ftmPrefix + "_conjugate", E, E),
          // F = E^2                // = elt^(12*z^2)
          c.call(prefix + "__cyclotomicSquare", E, F),
          // G = epx_by_neg_z(F)    // = elt^(-12*z^3)
          c.call(prefix + "__cyclotomicExp_w0", F, G),
          finalExpIsNegative ? [] : c.call(ftmPrefix + "_conjugate", G, G),
          // H = conj(D)            // = elt^(6*z)
          c.call(ftmPrefix + "_conjugate", D, H),
          // I = conj(G)            // = elt^(12*z^3)
          c.call(ftmPrefix + "_conjugate", G, I),
          // J = I * E              // = elt^(12*z^3 + 6*z^2)
          c.call(ftmPrefix + "_mul", I, E, J),
          // K = J * H              // = elt^(12*z^3 + 6*z^2 + 6*z)
          c.call(ftmPrefix + "_mul", J, H, K),
          // L = K * B              // = elt^(12*z^3 + 6*z^2 + 4*z)
          c.call(ftmPrefix + "_mul", K, B, L),
          // M = K * E              // = elt^(12*z^3 + 12*z^2 + 6*z)
          c.call(ftmPrefix + "_mul", K, E, M2),
          // N = M * elt            // = elt^(12*z^3 + 12*z^2 + 6*z + 1)
          c.call(ftmPrefix + "_mul", M2, elt, N),
          // O = L.Frobenius_map(1) // = elt^(q*(12*z^3 + 6*z^2 + 4*z))
          c.call(prefix + "__frobeniusMap1", L, O),
          // P = O * N              // = elt^(q*(12*z^3 + 6*z^2 + 4*z) * (12*z^3 + 12*z^2 + 6*z + 1))
          c.call(ftmPrefix + "_mul", O, N, P),
          // Q = K.Frobenius_map(2) // = elt^(q^2 * (12*z^3 + 6*z^2 + 6*z))
          c.call(prefix + "__frobeniusMap2", K, Q),
          // R = Q * P              // = elt^(q^2 * (12*z^3 + 6*z^2 + 6*z) + q*(12*z^3 + 6*z^2 + 4*z) * (12*z^3 + 12*z^2 + 6*z + 1))
          c.call(ftmPrefix + "_mul", Q, P, R),
          // S = conj(elt)          // = elt^(-1)
          c.call(ftmPrefix + "_conjugate", elt, S),
          // T = S * L              // = elt^(12*z^3 + 6*z^2 + 4*z - 1)
          c.call(ftmPrefix + "_mul", S, L, T),
          // U = T.Frobenius_map(3) // = elt^(q^3(12*z^3 + 6*z^2 + 4*z - 1))
          c.call(prefix + "__frobeniusMap3", T, U),
          // V = U * R              // = elt^(q^3(12*z^3 + 6*z^2 + 4*z - 1) + q^2 * (12*z^3 + 6*z^2 + 6*z) + q*(12*z^3 + 6*z^2 + 4*z) * (12*z^3 + 12*z^2 + 6*z + 1))
          c.call(ftmPrefix + "_mul", U, R, result)
          // result = V
        );
      }
      function buildFinalExponentiation() {
        buildFinalExponentiationFirstChunk();
        buildFinalExponentiationLastChunk();
        const f = module3.addFunction(prefix + "_finalExponentiation");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const elt = c.getLocal("x");
        const result = c.getLocal("r");
        const eltToFirstChunk = c.i32_const(module3.alloc(ftsize));
        f.addCode(
          c.call(prefix + "__finalExponentiationFirstChunk", elt, eltToFirstChunk),
          c.call(prefix + "__finalExponentiationLastChunk", eltToFirstChunk, result)
        );
      }
      function buildFinalExponentiationOld() {
        const f = module3.addFunction(prefix + "_finalExponentiationOld");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const exponent = 552484233613224096312617126783173147097382103762957654188882734314196910839907541213974502761540629817009608548654680343627701153829446747810907373256841551006201639677726139946029199968412598804882391702273019083653272047566316584365559776493027495458238373902875937659943504873220554161550525926302303331747463515644711876653177129578303191095900909191624817826566688241804408081892785725967931714097716709526092261278071952560171111444072049229123565057483750161460024353346284167282452756217662335528813519139808291170539072125381230815729071544861602750936964829313608137325426383735122175229541155376346436093930287402089517426973178917569713384748081827255472576937471496195752727188261435633271238710131736096299798168852925540549342330775279877006784354801422249722573783561685179618816480037695005515426162362431072245638324744480n;
        const pExponent = module3.alloc(utils.bigInt2BytesLE(exponent, 352));
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(ftmPrefix + "_exp", c.getLocal("x"), c.i32_const(pExponent), c.i32_const(352), c.getLocal("r"))
        );
      }
      const pPreP = module3.alloc(prePSize);
      const pPreQ = module3.alloc(preQSize);
      function buildPairingEquation(nPairings) {
        const f = module3.addFunction(prefix + "_pairingEq" + nPairings);
        for (let i = 0; i < nPairings; i++) {
          f.addParam("p_" + i, "i32");
          f.addParam("q_" + i, "i32");
        }
        f.addParam("c", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const resT = c.i32_const(module3.alloc(ftsize));
        const auxT = c.i32_const(module3.alloc(ftsize));
        f.addCode(c.call(ftmPrefix + "_one", resT));
        for (let i = 0; i < nPairings; i++) {
          f.addCode(c.call(prefix + "_prepareG1", c.getLocal("p_" + i), c.i32_const(pPreP)));
          f.addCode(c.call(prefix + "_prepareG2", c.getLocal("q_" + i), c.i32_const(pPreQ)));
          f.addCode(c.call(prefix + "_millerLoop", c.i32_const(pPreP), c.i32_const(pPreQ), auxT));
          f.addCode(c.call(ftmPrefix + "_mul", resT, auxT, resT));
        }
        f.addCode(c.call(prefix + "_finalExponentiation", resT, resT));
        f.addCode(c.call(ftmPrefix + "_eq", resT, c.getLocal("c")));
      }
      function buildPairing2() {
        const f = module3.addFunction(prefix + "_pairing");
        f.addParam("p", "i32");
        f.addParam("q", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const resT = c.i32_const(module3.alloc(ftsize));
        f.addCode(c.call(prefix + "_prepareG1", c.getLocal("p"), c.i32_const(pPreP)));
        f.addCode(c.call(prefix + "_prepareG2", c.getLocal("q"), c.i32_const(pPreQ)));
        f.addCode(c.call(prefix + "_millerLoop", c.i32_const(pPreP), c.i32_const(pPreQ), resT));
        f.addCode(c.call(prefix + "_finalExponentiation", resT, c.getLocal("r")));
      }
      buildPrepAddStep();
      buildPrepDoubleStep();
      buildPrepareG1();
      buildPrepareG2();
      buildMulBy024();
      buildMulBy024Old();
      buildMillerLoop();
      for (let i = 0; i < 10; i++) {
        buildFrobeniusMap(i);
        module3.exportFunction(prefix + "__frobeniusMap" + i);
      }
      buildFinalExponentiationOld();
      buildFinalExponentiation();
      for (let i = 1; i <= 5; i++) {
        buildPairingEquation(i);
        module3.exportFunction(prefix + "_pairingEq" + i);
      }
      buildPairing2();
      module3.exportFunction(prefix + "_pairing");
      module3.exportFunction(prefix + "_prepareG1");
      module3.exportFunction(prefix + "_prepareG2");
      module3.exportFunction(prefix + "_millerLoop");
      module3.exportFunction(prefix + "_finalExponentiation");
      module3.exportFunction(prefix + "_finalExponentiationOld");
      module3.exportFunction(prefix + "__mulBy024");
      module3.exportFunction(prefix + "__mulBy024Old");
      module3.exportFunction(prefix + "__cyclotomicSquare");
      module3.exportFunction(prefix + "__cyclotomicExp_w0");
    };
  }
});

// node_modules/wasmcurves/src/bls12381/build_bls12381.js
var require_build_bls12381 = __commonJS({
  "node_modules/wasmcurves/src/bls12381/build_bls12381.js"(exports2, module2) {
    "use strict";
    var utils = require_utils();
    var buildF1m = require_build_f1m();
    var buildF1 = require_build_f1();
    var buildF2m = require_build_f2m();
    var buildF3m = require_build_f3m();
    var buildCurve = require_build_curve_jacobian_a0();
    var buildFFT2 = require_build_fft();
    var buildPol = require_build_pol();
    var buildQAP = require_build_qap();
    var buildApplyKey = require_build_applykey();
    var { bitLength: bitLength2, isOdd: isOdd2, isNegative: isNegative2 } = require_bigint();
    module2.exports = function buildBLS12381(module3, _prefix) {
      const prefix = _prefix || "bls12381";
      if (module3.modules[prefix]) return prefix;
      const q = 0x1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaabn;
      const r = 0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001n;
      const n64q = Math.floor((bitLength2(q - 1n) - 1) / 64) + 1;
      const n8q = n64q * 8;
      const f1size = n8q;
      const f2size = f1size * 2;
      const ftsize = f1size * 12;
      const n64r = Math.floor((bitLength2(r - 1n) - 1) / 64) + 1;
      const n8r = n64r * 8;
      const frsize = n8r;
      const pr = module3.alloc(utils.bigInt2BytesLE(r, frsize));
      const f1mPrefix = buildF1m(module3, q, "f1m", "intq");
      buildF1(module3, r, "fr", "frm", "intr");
      const pG1b = module3.alloc(utils.bigInt2BytesLE(toMontgomery(4n), f1size));
      const g1mPrefix = buildCurve(module3, "g1m", "f1m", pG1b);
      buildFFT2(module3, "frm", "frm", "frm", "frm_mul");
      buildPol(module3, "pol", "frm");
      buildQAP(module3, "qap", "frm");
      const f2mPrefix = buildF2m(module3, "f1m_neg", "f2m", "f1m");
      const pG2b = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(4n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(4n), f1size)
      ]);
      const g2mPrefix = buildCurve(module3, "g2m", "f2m", pG2b);
      function buildGTimesFr(fnName, opMul) {
        const f = module3.addFunction(fnName);
        f.addParam("pG", "i32");
        f.addParam("pFr", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const AUX = c.i32_const(module3.alloc(n8r));
        f.addCode(
          c.call("frm_fromMontgomery", c.getLocal("pFr"), AUX),
          c.call(
            opMul,
            c.getLocal("pG"),
            AUX,
            c.i32_const(n8r),
            c.getLocal("pr")
          )
        );
        module3.exportFunction(fnName);
      }
      buildGTimesFr("g1m_timesFr", "g1m_timesScalar");
      buildFFT2(module3, "g1m", "g1m", "frm", "g1m_timesFr");
      buildGTimesFr("g2m_timesFr", "g2m_timesScalar");
      buildFFT2(module3, "g2m", "g2m", "frm", "g2m_timesFr");
      buildGTimesFr("g1m_timesFrAffine", "g1m_timesScalarAffine");
      buildGTimesFr("g2m_timesFrAffine", "g2m_timesScalarAffine");
      buildApplyKey(module3, "frm_batchApplyKey", "fmr", "frm", n8r, n8r, n8r, "frm_mul");
      buildApplyKey(module3, "g1m_batchApplyKey", "g1m", "frm", n8q * 3, n8q * 3, n8r, "g1m_timesFr");
      buildApplyKey(module3, "g1m_batchApplyKeyMixed", "g1m", "frm", n8q * 2, n8q * 3, n8r, "g1m_timesFrAffine");
      buildApplyKey(module3, "g2m_batchApplyKey", "g2m", "frm", n8q * 2 * 3, n8q * 3 * 2, n8r, "g2m_timesFr");
      buildApplyKey(module3, "g2m_batchApplyKeyMixed", "g2m", "frm", n8q * 2 * 2, n8q * 3 * 2, n8r, "g2m_timesFrAffine");
      function toMontgomery(a) {
        return BigInt(a) * (1n << BigInt(f1size * 8)) % q;
      }
      const G1gen = [
        3685416753713387016781088315183077757961620795782546409894578378688607592378376318836054947676345821548104185464507n,
        1339506544944476473020471379941921221584933875938349620426543736416511423956333506472724655353366534992391756441569n,
        1n
      ];
      const pG1gen = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G1gen[0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1gen[1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1gen[2]), f1size)
        ]
      );
      const G1zero = [
        0n,
        1n,
        0n
      ];
      const pG1zero = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G1zero[0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1zero[1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G1zero[2]), f1size)
        ]
      );
      const G2gen = [
        [
          352701069587466618187139116011060144890029952792775240219908644239793785735715026873347600343865175952761926303160n,
          3059144344244213709971259814753781636986470325476647558659373206291635324768958432433509563104347017837885763365758n
        ],
        [
          1985150602287291935568054521177171638300868978215655730859378665066344726373823718423869104263333984641494340347905n,
          927553665492332455747201965776037880757740193453592970025027978793976877002675564980949289727957565575433344219582n
        ],
        [
          1n,
          0n
        ]
      ];
      const pG2gen = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[0][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[0][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[1][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[1][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[2][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2gen[2][1]), f1size)
        ]
      );
      const G2zero = [
        [
          0n,
          0n
        ],
        [
          1n,
          0n
        ],
        [
          0n,
          0n
        ]
      ];
      const pG2zero = module3.alloc(
        [
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[0][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[0][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[1][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[1][1]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[2][0]), f1size),
          ...utils.bigInt2BytesLE(toMontgomery(G2zero[2][1]), f1size)
        ]
      );
      const pOneT = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(1n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(0n), f1size)
      ]);
      const pBls12381Twist = module3.alloc([
        ...utils.bigInt2BytesLE(toMontgomery(1n), f1size),
        ...utils.bigInt2BytesLE(toMontgomery(1n), f1size)
      ]);
      function build_mulNR2() {
        const f = module3.addFunction(f2mPrefix + "_mulNR");
        f.addParam("x", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const x0c = c.i32_const(module3.alloc(f1size));
        const x0 = c.getLocal("x");
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(f1size));
        const r0 = c.getLocal("pr");
        const r1 = c.i32_add(c.getLocal("pr"), c.i32_const(f1size));
        f.addCode(
          c.call(f1mPrefix + "_copy", x0, x0c),
          c.call(f1mPrefix + "_sub", x0, x1, r0),
          c.call(f1mPrefix + "_add", x0c, x1, r1)
        );
      }
      build_mulNR2();
      const f6mPrefix = buildF3m(module3, f2mPrefix + "_mulNR", "f6m", "f2m");
      function build_mulNR6() {
        const f = module3.addFunction(f6mPrefix + "_mulNR");
        f.addParam("x", "i32");
        f.addParam("pr", "i32");
        const c = f.getCodeBuilder();
        const c0copy = c.i32_const(module3.alloc(f1size * 2));
        f.addCode(
          c.call(
            f2mPrefix + "_copy",
            c.getLocal("x"),
            c0copy
          ),
          c.call(
            f2mPrefix + "_mulNR",
            c.i32_add(c.getLocal("x"), c.i32_const(n8q * 4)),
            c.getLocal("pr")
          ),
          c.call(
            f2mPrefix + "_copy",
            c.i32_add(c.getLocal("x"), c.i32_const(n8q * 2)),
            c.i32_add(c.getLocal("pr"), c.i32_const(n8q * 4))
          ),
          c.call(
            f2mPrefix + "_copy",
            c0copy,
            c.i32_add(c.getLocal("pr"), c.i32_const(n8q * 2))
          )
        );
      }
      build_mulNR6();
      const ftmPrefix = buildF2m(module3, f6mPrefix + "_mulNR", "ftm", f6mPrefix);
      const ateLoopCount = 0xd201000000010000n;
      const ateLoopBitBytes = bits2(ateLoopCount);
      const pAteLoopBitBytes = module3.alloc(ateLoopBitBytes);
      const isLoopNegative = true;
      const ateCoefSize = 3 * f2size;
      const ateNDblCoefs = ateLoopBitBytes.length - 1;
      const ateNAddCoefs = ateLoopBitBytes.reduce((acc, b) => acc + (b != 0 ? 1 : 0), 0);
      const ateNCoefs = ateNAddCoefs + ateNDblCoefs + 1;
      const prePSize = 3 * 2 * n8q;
      const preQSize = 3 * n8q * 2 + ateNCoefs * ateCoefSize;
      const finalExpIsNegative = true;
      const finalExpZ = 15132376222941642752n;
      module3.modules[prefix] = {
        n64q,
        n64r,
        n8q,
        n8r,
        pG1gen,
        pG1zero,
        pG1b,
        pG2gen,
        pG2zero,
        pG2b,
        pq: module3.modules["f1m"].pq,
        pr,
        pOneT,
        r,
        q,
        prePSize,
        preQSize
      };
      function naf2(n) {
        let E = n;
        const res = [];
        while (E > 0n) {
          if (isOdd2(E)) {
            const z = 2 - Number(E % 4n);
            res.push(z);
            E = E - BigInt(z);
          } else {
            res.push(0);
          }
          E = E >> 1n;
        }
        return res;
      }
      function bits2(n) {
        let E = n;
        const res = [];
        while (E > 0n) {
          if (isOdd2(E)) {
            res.push(1);
          } else {
            res.push(0);
          }
          E = E >> 1n;
        }
        return res;
      }
      function buildPrepareG1() {
        const f = module3.addFunction(prefix + "_prepareG1");
        f.addParam("pP", "i32");
        f.addParam("ppreP", "i32");
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(g1mPrefix + "_normalize", c.getLocal("pP"), c.getLocal("ppreP"))
          // TODO Remove if already in affine
        );
      }
      function buildPrepDoubleStep() {
        const f = module3.addFunction(prefix + "_prepDblStep");
        f.addParam("R", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const Rx = c.getLocal("R");
        const Ry = c.i32_add(c.getLocal("R"), c.i32_const(2 * n8q));
        const Rz = c.i32_add(c.getLocal("R"), c.i32_const(4 * n8q));
        const t0 = c.getLocal("r");
        const t3 = c.i32_add(c.getLocal("r"), c.i32_const(2 * n8q));
        const t6 = c.i32_add(c.getLocal("r"), c.i32_const(4 * n8q));
        const zsquared = c.i32_const(module3.alloc(f2size));
        const t1 = c.i32_const(module3.alloc(f2size));
        const t2 = c.i32_const(module3.alloc(f2size));
        const t4 = c.i32_const(module3.alloc(f2size));
        const t5 = c.i32_const(module3.alloc(f2size));
        f.addCode(
          // tmp0 = r.x.square();
          c.call(f2mPrefix + "_square", Rx, t0),
          // tmp1 = r.y.square();
          c.call(f2mPrefix + "_square", Ry, t1),
          // tmp2 = tmp1.square();
          c.call(f2mPrefix + "_square", t1, t2),
          // tmp3 = (tmp1 + r.x).square() - tmp0 - tmp2;
          c.call(f2mPrefix + "_add", t1, Rx, t3),
          c.call(f2mPrefix + "_square", t3, t3),
          c.call(f2mPrefix + "_sub", t3, t0, t3),
          c.call(f2mPrefix + "_sub", t3, t2, t3),
          // tmp3 = tmp3 + tmp3;
          c.call(f2mPrefix + "_add", t3, t3, t3),
          // tmp4 = tmp0 + tmp0 + tmp0;
          c.call(f2mPrefix + "_add", t0, t0, t4),
          c.call(f2mPrefix + "_add", t4, t0, t4),
          // tmp6 = r.x + tmp4;
          c.call(f2mPrefix + "_add", Rx, t4, t6),
          // tmp5 = tmp4.square();
          c.call(f2mPrefix + "_square", t4, t5),
          // zsquared = r.z.square();
          c.call(f2mPrefix + "_square", Rz, zsquared),
          // r.x = tmp5 - tmp3 - tmp3;
          c.call(f2mPrefix + "_sub", t5, t3, Rx),
          c.call(f2mPrefix + "_sub", Rx, t3, Rx),
          // r.z = (r.z + r.y).square() - tmp1 - zsquared;
          c.call(f2mPrefix + "_add", Rz, Ry, Rz),
          c.call(f2mPrefix + "_square", Rz, Rz),
          c.call(f2mPrefix + "_sub", Rz, t1, Rz),
          c.call(f2mPrefix + "_sub", Rz, zsquared, Rz),
          // r.y = (tmp3 - r.x) * tmp4;
          c.call(f2mPrefix + "_sub", t3, Rx, Ry),
          c.call(f2mPrefix + "_mul", Ry, t4, Ry),
          // tmp2 = tmp2 + tmp2;
          c.call(f2mPrefix + "_add", t2, t2, t2),
          // tmp2 = tmp2 + tmp2;
          c.call(f2mPrefix + "_add", t2, t2, t2),
          // tmp2 = tmp2 + tmp2;
          c.call(f2mPrefix + "_add", t2, t2, t2),
          // r.y -= tmp2;
          c.call(f2mPrefix + "_sub", Ry, t2, Ry),
          // tmp3 = tmp4 * zsquared;
          c.call(f2mPrefix + "_mul", t4, zsquared, t3),
          // tmp3 = tmp3 + tmp3;
          c.call(f2mPrefix + "_add", t3, t3, t3),
          // tmp3 = -tmp3;
          c.call(f2mPrefix + "_neg", t3, t3),
          // tmp6 = tmp6.square() - tmp0 - tmp5;
          c.call(f2mPrefix + "_square", t6, t6),
          c.call(f2mPrefix + "_sub", t6, t0, t6),
          c.call(f2mPrefix + "_sub", t6, t5, t6),
          // tmp1 = tmp1 + tmp1;
          c.call(f2mPrefix + "_add", t1, t1, t1),
          // tmp1 = tmp1 + tmp1;
          c.call(f2mPrefix + "_add", t1, t1, t1),
          // tmp6 = tmp6 - tmp1;
          c.call(f2mPrefix + "_sub", t6, t1, t6),
          // tmp0 = r.z * zsquared;
          c.call(f2mPrefix + "_mul", Rz, zsquared, t0),
          // tmp0 = tmp0 + tmp0;
          c.call(f2mPrefix + "_add", t0, t0, t0)
        );
      }
      function buildPrepAddStep() {
        const f = module3.addFunction(prefix + "_prepAddStep");
        f.addParam("R", "i32");
        f.addParam("Q", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const Rx = c.getLocal("R");
        const Ry = c.i32_add(c.getLocal("R"), c.i32_const(2 * n8q));
        const Rz = c.i32_add(c.getLocal("R"), c.i32_const(4 * n8q));
        const Qx = c.getLocal("Q");
        const Qy = c.i32_add(c.getLocal("Q"), c.i32_const(2 * n8q));
        const t10 = c.getLocal("r");
        const t1 = c.i32_add(c.getLocal("r"), c.i32_const(2 * n8q));
        const t9 = c.i32_add(c.getLocal("r"), c.i32_const(4 * n8q));
        const zsquared = c.i32_const(module3.alloc(f2size));
        const ysquared = c.i32_const(module3.alloc(f2size));
        const ztsquared = c.i32_const(module3.alloc(f2size));
        const t0 = c.i32_const(module3.alloc(f2size));
        const t2 = c.i32_const(module3.alloc(f2size));
        const t3 = c.i32_const(module3.alloc(f2size));
        const t4 = c.i32_const(module3.alloc(f2size));
        const t5 = c.i32_const(module3.alloc(f2size));
        const t6 = c.i32_const(module3.alloc(f2size));
        const t7 = c.i32_const(module3.alloc(f2size));
        const t8 = c.i32_const(module3.alloc(f2size));
        f.addCode(
          // zsquared = r.z.square();
          c.call(f2mPrefix + "_square", Rz, zsquared),
          // ysquared = q.y.square();
          c.call(f2mPrefix + "_square", Qy, ysquared),
          // t0 = zsquared * q.x;
          c.call(f2mPrefix + "_mul", zsquared, Qx, t0),
          // t1 = ((q.y + r.z).square() - ysquared - zsquared) * zsquared;
          c.call(f2mPrefix + "_add", Qy, Rz, t1),
          c.call(f2mPrefix + "_square", t1, t1),
          c.call(f2mPrefix + "_sub", t1, ysquared, t1),
          c.call(f2mPrefix + "_sub", t1, zsquared, t1),
          c.call(f2mPrefix + "_mul", t1, zsquared, t1),
          // t2 = t0 - r.x;
          c.call(f2mPrefix + "_sub", t0, Rx, t2),
          // t3 = t2.square();
          c.call(f2mPrefix + "_square", t2, t3),
          // t4 = t3 + t3;
          c.call(f2mPrefix + "_add", t3, t3, t4),
          // t4 = t4 + t4;
          c.call(f2mPrefix + "_add", t4, t4, t4),
          // t5 = t4 * t2;
          c.call(f2mPrefix + "_mul", t4, t2, t5),
          // t6 = t1 - r.y - r.y;
          c.call(f2mPrefix + "_sub", t1, Ry, t6),
          c.call(f2mPrefix + "_sub", t6, Ry, t6),
          // t9 = t6 * q.x;
          c.call(f2mPrefix + "_mul", t6, Qx, t9),
          // t7 = t4 * r.x;
          c.call(f2mPrefix + "_mul", t4, Rx, t7),
          // r.x = t6.square() - t5 - t7 - t7;
          c.call(f2mPrefix + "_square", t6, Rx),
          c.call(f2mPrefix + "_sub", Rx, t5, Rx),
          c.call(f2mPrefix + "_sub", Rx, t7, Rx),
          c.call(f2mPrefix + "_sub", Rx, t7, Rx),
          // r.z = (r.z + t2).square() - zsquared - t3;
          c.call(f2mPrefix + "_add", Rz, t2, Rz),
          c.call(f2mPrefix + "_square", Rz, Rz),
          c.call(f2mPrefix + "_sub", Rz, zsquared, Rz),
          c.call(f2mPrefix + "_sub", Rz, t3, Rz),
          // t10 = q.y + r.z;
          c.call(f2mPrefix + "_add", Qy, Rz, t10),
          // t8 = (t7 - r.x) * t6;
          c.call(f2mPrefix + "_sub", t7, Rx, t8),
          c.call(f2mPrefix + "_mul", t8, t6, t8),
          // t0 = r.y * t5;
          c.call(f2mPrefix + "_mul", Ry, t5, t0),
          // t0 = t0 + t0;
          c.call(f2mPrefix + "_add", t0, t0, t0),
          // r.y = t8 - t0;
          c.call(f2mPrefix + "_sub", t8, t0, Ry),
          // t10 = t10.square() - ysquared;
          c.call(f2mPrefix + "_square", t10, t10),
          c.call(f2mPrefix + "_sub", t10, ysquared, t10),
          // ztsquared = r.z.square();
          c.call(f2mPrefix + "_square", Rz, ztsquared),
          // t10 = t10 - ztsquared;
          c.call(f2mPrefix + "_sub", t10, ztsquared, t10),
          // t9 = t9 + t9 - t10;
          c.call(f2mPrefix + "_add", t9, t9, t9),
          c.call(f2mPrefix + "_sub", t9, t10, t9),
          // t10 = r.z + r.z;
          c.call(f2mPrefix + "_add", Rz, Rz, t10),
          // t6 = -t6;
          c.call(f2mPrefix + "_neg", t6, t6),
          // t1 = t6 + t6;
          c.call(f2mPrefix + "_add", t6, t6, t1)
        );
      }
      function buildPrepareG2() {
        const f = module3.addFunction(prefix + "_prepareG2");
        f.addParam("pQ", "i32");
        f.addParam("ppreQ", "i32");
        f.addLocal("pCoef", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const Q = c.getLocal("pQ");
        const pR = module3.alloc(f2size * 3);
        const R = c.i32_const(pR);
        const base = c.getLocal("ppreQ");
        f.addCode(
          c.call(g2mPrefix + "_normalize", Q, base),
          c.if(
            c.call(g2mPrefix + "_isZero", base),
            c.ret([])
          ),
          c.call(g2mPrefix + "_copy", base, R),
          c.setLocal("pCoef", c.i32_add(c.getLocal("ppreQ"), c.i32_const(f2size * 3)))
        );
        f.addCode(
          c.setLocal("i", c.i32_const(ateLoopBitBytes.length - 2)),
          c.block(c.loop(
            c.call(prefix + "_prepDblStep", R, c.getLocal("pCoef")),
            c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize))),
            c.if(
              c.i32_load8_s(c.getLocal("i"), pAteLoopBitBytes),
              [
                ...c.call(prefix + "_prepAddStep", R, base, c.getLocal("pCoef")),
                ...c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize)))
              ]
            ),
            c.br_if(1, c.i32_eqz(c.getLocal("i"))),
            c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
      }
      function buildF6Mul1() {
        const f = module3.addFunction(f6mPrefix + "_mul1");
        f.addParam("pA", "i32");
        f.addParam("pC1", "i32");
        f.addParam("pR", "i32");
        const c = f.getCodeBuilder();
        const A_c0 = c.getLocal("pA");
        const A_c1 = c.i32_add(c.getLocal("pA"), c.i32_const(f1size * 2));
        const A_c2 = c.i32_add(c.getLocal("pA"), c.i32_const(f1size * 4));
        const c1 = c.getLocal("pC1");
        const t1 = c.getLocal("pR");
        const t2 = c.i32_add(c.getLocal("pR"), c.i32_const(f1size * 2));
        const b_b = c.i32_add(c.getLocal("pR"), c.i32_const(f1size * 4));
        const Ac0_Ac1 = c.i32_const(module3.alloc(f1size * 2));
        const Ac1_Ac2 = c.i32_const(module3.alloc(f1size * 2));
        f.addCode(
          c.call(f2mPrefix + "_add", A_c0, A_c1, Ac0_Ac1),
          c.call(f2mPrefix + "_add", A_c1, A_c2, Ac1_Ac2),
          // let b_b = self.c1 * c1;
          c.call(f2mPrefix + "_mul", A_c1, c1, b_b),
          // let t1 = (self.c1 + self.c2) * c1 - b_b;
          c.call(f2mPrefix + "_mul", Ac1_Ac2, c1, t1),
          c.call(f2mPrefix + "_sub", t1, b_b, t1),
          // let t1 = t1.mul_by_nonresidue();
          c.call(f2mPrefix + "_mulNR", t1, t1),
          // let t2 = (self.c0 + self.c1) * c1 - b_b;
          c.call(f2mPrefix + "_mul", Ac0_Ac1, c1, t2),
          c.call(f2mPrefix + "_sub", t2, b_b, t2)
        );
      }
      buildF6Mul1();
      function buildF6Mul01() {
        const f = module3.addFunction(f6mPrefix + "_mul01");
        f.addParam("pA", "i32");
        f.addParam("pC0", "i32");
        f.addParam("pC1", "i32");
        f.addParam("pR", "i32");
        const c = f.getCodeBuilder();
        const A_c0 = c.getLocal("pA");
        const A_c1 = c.i32_add(c.getLocal("pA"), c.i32_const(f1size * 2));
        const A_c2 = c.i32_add(c.getLocal("pA"), c.i32_const(f1size * 4));
        const c0 = c.getLocal("pC0");
        const c1 = c.getLocal("pC1");
        const t1 = c.getLocal("pR");
        const t2 = c.i32_add(c.getLocal("pR"), c.i32_const(f1size * 2));
        const t3 = c.i32_add(c.getLocal("pR"), c.i32_const(f1size * 4));
        const a_a = c.i32_const(module3.alloc(f1size * 2));
        const b_b = c.i32_const(module3.alloc(f1size * 2));
        const Ac0_Ac1 = c.i32_const(module3.alloc(f1size * 2));
        const Ac0_Ac2 = c.i32_const(module3.alloc(f1size * 2));
        f.addCode(
          // let a_a = self.c0 * c0;
          c.call(f2mPrefix + "_mul", A_c0, c0, a_a),
          // let b_b = self.c1 * c1;
          c.call(f2mPrefix + "_mul", A_c1, c1, b_b),
          c.call(f2mPrefix + "_add", A_c0, A_c1, Ac0_Ac1),
          c.call(f2mPrefix + "_add", A_c0, A_c2, Ac0_Ac2),
          // let t1 = (self.c1 + self.c2) * c1 - b_b;
          c.call(f2mPrefix + "_add", A_c1, A_c2, t1),
          c.call(f2mPrefix + "_mul", t1, c1, t1),
          c.call(f2mPrefix + "_sub", t1, b_b, t1),
          // let t1 = t1.mul_by_nonresidue() + a_a;
          c.call(f2mPrefix + "_mulNR", t1, t1),
          c.call(f2mPrefix + "_add", t1, a_a, t1),
          // let t2 = (c0 + c1) * (self.c0 + self.c1) - a_a - b_b;
          c.call(f2mPrefix + "_add", c0, c1, t2),
          c.call(f2mPrefix + "_mul", t2, Ac0_Ac1, t2),
          c.call(f2mPrefix + "_sub", t2, a_a, t2),
          c.call(f2mPrefix + "_sub", t2, b_b, t2),
          // let t3 = (self.c0 + self.c2) * c0 - a_a + b_b;
          c.call(f2mPrefix + "_mul", Ac0_Ac2, c0, t3),
          c.call(f2mPrefix + "_sub", t3, a_a, t3),
          c.call(f2mPrefix + "_add", t3, b_b, t3)
        );
      }
      buildF6Mul01();
      function buildF12Mul014() {
        const f = module3.addFunction(ftmPrefix + "_mul014");
        f.addParam("pA", "i32");
        f.addParam("pC0", "i32");
        f.addParam("pC1", "i32");
        f.addParam("pC4", "i32");
        f.addParam("pR", "i32");
        const c = f.getCodeBuilder();
        const A_c0 = c.getLocal("pA");
        const A_c1 = c.i32_add(c.getLocal("pA"), c.i32_const(f1size * 6));
        const c0 = c.getLocal("pC0");
        const c1 = c.getLocal("pC1");
        const c4 = c.getLocal("pC4");
        const aa = c.i32_const(module3.alloc(f1size * 6));
        const bb = c.i32_const(module3.alloc(f1size * 6));
        const o = c.i32_const(module3.alloc(f1size * 2));
        const R_c0 = c.getLocal("pR");
        const R_c1 = c.i32_add(c.getLocal("pR"), c.i32_const(f1size * 6));
        f.addCode(
          // let aa = self.c0.mul_by_01(c0, c1);
          c.call(f6mPrefix + "_mul01", A_c0, c0, c1, aa),
          // let bb = self.c1.mul_by_1(c4);
          c.call(f6mPrefix + "_mul1", A_c1, c4, bb),
          // let o = c1 + c4;
          c.call(f2mPrefix + "_add", c1, c4, o),
          // let c1 = self.c1 + self.c0;
          c.call(f6mPrefix + "_add", A_c1, A_c0, R_c1),
          // let c1 = c1.mul_by_01(c0, &o);
          c.call(f6mPrefix + "_mul01", R_c1, c0, o, R_c1),
          // let c1 = c1 - aa - bb;
          c.call(f6mPrefix + "_sub", R_c1, aa, R_c1),
          c.call(f6mPrefix + "_sub", R_c1, bb, R_c1),
          // let c0 = bb;
          c.call(f6mPrefix + "_copy", bb, R_c0),
          // let c0 = c0.mul_by_nonresidue();
          c.call(f6mPrefix + "_mulNR", R_c0, R_c0),
          // let c0 = c0 + aa;
          c.call(f6mPrefix + "_add", R_c0, aa, R_c0)
        );
      }
      buildF12Mul014();
      function buildELL() {
        const f = module3.addFunction(prefix + "_ell");
        f.addParam("pP", "i32");
        f.addParam("pCoefs", "i32");
        f.addParam("pF", "i32");
        const c = f.getCodeBuilder();
        const Px = c.getLocal("pP");
        const Py = c.i32_add(c.getLocal("pP"), c.i32_const(n8q));
        const F = c.getLocal("pF");
        const coef0_0 = c.getLocal("pCoefs");
        const coef0_1 = c.i32_add(c.getLocal("pCoefs"), c.i32_const(f1size));
        const coef1_0 = c.i32_add(c.getLocal("pCoefs"), c.i32_const(f1size * 2));
        const coef1_1 = c.i32_add(c.getLocal("pCoefs"), c.i32_const(f1size * 3));
        const coef2 = c.i32_add(c.getLocal("pCoefs"), c.i32_const(f1size * 4));
        const pc0 = module3.alloc(f1size * 2);
        const c0 = c.i32_const(pc0);
        const c0_c0 = c.i32_const(pc0);
        const c0_c1 = c.i32_const(pc0 + f1size);
        const pc1 = module3.alloc(f1size * 2);
        const c1 = c.i32_const(pc1);
        const c1_c0 = c.i32_const(pc1);
        const c1_c1 = c.i32_const(pc1 + f1size);
        f.addCode(
          //     let mut c0 = coeffs.0;
          //     let mut c1 = coeffs.1;
          //
          //    c0.c0 *= p.y;
          //    c0.c1 *= p.y;
          //
          //    c1.c0 *= p.x;
          //    c1.c1 *= p.x;
          //
          //     f.mul_by_014(&coeffs.2, &c1, &c0)
          c.call(f1mPrefix + "_mul", coef0_0, Py, c0_c0),
          c.call(f1mPrefix + "_mul", coef0_1, Py, c0_c1),
          c.call(f1mPrefix + "_mul", coef1_0, Px, c1_c0),
          c.call(f1mPrefix + "_mul", coef1_1, Px, c1_c1),
          c.call(ftmPrefix + "_mul014", F, coef2, c1, c0, F)
        );
      }
      buildELL();
      function buildMillerLoop() {
        const f = module3.addFunction(prefix + "_millerLoop");
        f.addParam("ppreP", "i32");
        f.addParam("ppreQ", "i32");
        f.addParam("r", "i32");
        f.addLocal("pCoef", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const preP = c.getLocal("ppreP");
        const coefs = c.getLocal("pCoef");
        const F = c.getLocal("r");
        f.addCode(
          c.call(ftmPrefix + "_one", F),
          c.if(
            c.call(g1mPrefix + "_isZero", preP),
            c.ret([])
          ),
          c.if(
            c.call(g1mPrefix + "_isZero", c.getLocal("ppreQ")),
            c.ret([])
          ),
          c.setLocal("pCoef", c.i32_add(c.getLocal("ppreQ"), c.i32_const(f2size * 3))),
          c.setLocal("i", c.i32_const(ateLoopBitBytes.length - 2)),
          c.block(c.loop(
            c.call(prefix + "_ell", preP, coefs, F),
            c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize))),
            c.if(
              c.i32_load8_s(c.getLocal("i"), pAteLoopBitBytes),
              [
                ...c.call(prefix + "_ell", preP, coefs, F),
                ...c.setLocal("pCoef", c.i32_add(c.getLocal("pCoef"), c.i32_const(ateCoefSize)))
              ]
            ),
            c.call(ftmPrefix + "_square", F, F),
            c.br_if(1, c.i32_eq(c.getLocal("i"), c.i32_const(1))),
            c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          )),
          c.call(prefix + "_ell", preP, coefs, F)
        );
        if (isLoopNegative) {
          f.addCode(
            c.call(ftmPrefix + "_conjugate", F, F)
          );
        }
      }
      function buildFrobeniusMap(n) {
        const F12 = [
          [
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n]
          ],
          [
            [1n, 0n],
            [3850754370037169011952147076051364057158807420970682438676050522613628423219637725072182697113062777891589506424760n, 151655185184498381465642749684540099398075398968325446656007613510403227271200139370504932015952886146304766135027n],
            [793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620351n, 0n],
            [2973677408986561043442465346520108879172042883009249989176415018091420807192182638567116318576472649347015917690530n, 1028732146235106349975324479215795277384839936929757896155643118032610843298655225875571310552543014690878354869257n],
            [793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620350n, 0n],
            [3125332594171059424908108096204648978570118281977575435832422631601824034463382777937621250592425535493320683825557n, 877076961050607968509681729531255177986764537961432449499635504522207616027455086505066378536590128544573588734230n],
            [4002409555221667393417789825735904156556882819939007885332058136124031650490837864442687629129015664037894272559786n, 0n],
            [151655185184498381465642749684540099398075398968325446656007613510403227271200139370504932015952886146304766135027n, 3850754370037169011952147076051364057158807420970682438676050522613628423219637725072182697113062777891589506424760n],
            [4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939436n, 0n],
            [1028732146235106349975324479215795277384839936929757896155643118032610843298655225875571310552543014690878354869257n, 2973677408986561043442465346520108879172042883009249989176415018091420807192182638567116318576472649347015917690530n],
            [4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939437n, 0n],
            [877076961050607968509681729531255177986764537961432449499635504522207616027455086505066378536590128544573588734230n, 3125332594171059424908108096204648978570118281977575435832422631601824034463382777937621250592425535493320683825557n]
          ]
        ];
        const F6 = [
          [
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n],
            [1n, 0n]
          ],
          [
            [1n, 0n],
            [0n, 4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939436n],
            [793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620350n, 0n],
            [0n, 1n],
            [4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939436n, 0n],
            [0n, 793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620350n]
          ],
          [
            [1n, 0n],
            [4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939437n, 0n],
            [4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939436n, 0n],
            [4002409555221667393417789825735904156556882819939007885332058136124031650490837864442687629129015664037894272559786n, 0n],
            [793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620350n, 0n],
            [793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620351n, 0n]
          ]
        ];
        const f = module3.addFunction(ftmPrefix + "_frobeniusMap" + n);
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        for (let i = 0; i < 6; i++) {
          const X = i == 0 ? c.getLocal("x") : c.i32_add(c.getLocal("x"), c.i32_const(i * f2size));
          const Xc0 = X;
          const Xc1 = c.i32_add(c.getLocal("x"), c.i32_const(i * f2size + f1size));
          const R = i == 0 ? c.getLocal("r") : c.i32_add(c.getLocal("r"), c.i32_const(i * f2size));
          const Rc0 = R;
          const Rc1 = c.i32_add(c.getLocal("r"), c.i32_const(i * f2size + f1size));
          const coef = mul2(F12[Math.floor(i / 3)][n % 12], F6[i % 3][n % 6]);
          const pCoef = module3.alloc([
            ...utils.bigInt2BytesLE(toMontgomery(coef[0]), n8q),
            ...utils.bigInt2BytesLE(toMontgomery(coef[1]), n8q)
          ]);
          if (n % 2 == 1) {
            f.addCode(
              c.call(f1mPrefix + "_copy", Xc0, Rc0),
              c.call(f1mPrefix + "_neg", Xc1, Rc1),
              c.call(f2mPrefix + "_mul", R, c.i32_const(pCoef), R)
            );
          } else {
            f.addCode(c.call(f2mPrefix + "_mul", X, c.i32_const(pCoef), R));
          }
        }
        function mul2(a, b) {
          const ac0 = a[0];
          const ac1 = a[1];
          const bc0 = b[0];
          const bc1 = b[1];
          const res = [
            (ac0 * bc0 - ac1 * bc1) % q,
            (ac0 * bc1 + ac1 * bc0) % q
          ];
          if (isNegative2(res[0])) res[0] = res[0] + q;
          return res;
        }
      }
      function buildCyclotomicSquare() {
        const f = module3.addFunction(prefix + "__cyclotomicSquare");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const x0 = c.getLocal("x");
        const x4 = c.i32_add(c.getLocal("x"), c.i32_const(f2size));
        const x3 = c.i32_add(c.getLocal("x"), c.i32_const(2 * f2size));
        const x2 = c.i32_add(c.getLocal("x"), c.i32_const(3 * f2size));
        const x1 = c.i32_add(c.getLocal("x"), c.i32_const(4 * f2size));
        const x5 = c.i32_add(c.getLocal("x"), c.i32_const(5 * f2size));
        const r0 = c.getLocal("r");
        const r4 = c.i32_add(c.getLocal("r"), c.i32_const(f2size));
        const r3 = c.i32_add(c.getLocal("r"), c.i32_const(2 * f2size));
        const r2 = c.i32_add(c.getLocal("r"), c.i32_const(3 * f2size));
        const r1 = c.i32_add(c.getLocal("r"), c.i32_const(4 * f2size));
        const r5 = c.i32_add(c.getLocal("r"), c.i32_const(5 * f2size));
        const t0 = c.i32_const(module3.alloc(f2size));
        const t1 = c.i32_const(module3.alloc(f2size));
        const t2 = c.i32_const(module3.alloc(f2size));
        const t3 = c.i32_const(module3.alloc(f2size));
        const t4 = c.i32_const(module3.alloc(f2size));
        const t5 = c.i32_const(module3.alloc(f2size));
        const tmp = c.i32_const(module3.alloc(f2size));
        const AUX = c.i32_const(module3.alloc(f2size));
        f.addCode(
          //    // t0 + t1*y = (z0 + z1*y)^2 = a^2
          //    tmp = z0 * z1;
          //    t0 = (z0 + z1) * (z0 + my_Fp6::non_residue * z1) - tmp - my_Fp6::non_residue * tmp;
          //    t1 = tmp + tmp;
          c.call(f2mPrefix + "_mul", x0, x1, tmp),
          c.call(f2mPrefix + "_mulNR", x1, t0),
          c.call(f2mPrefix + "_add", x0, t0, t0),
          c.call(f2mPrefix + "_add", x0, x1, AUX),
          c.call(f2mPrefix + "_mul", AUX, t0, t0),
          c.call(f2mPrefix + "_mulNR", tmp, AUX),
          c.call(f2mPrefix + "_add", tmp, AUX, AUX),
          c.call(f2mPrefix + "_sub", t0, AUX, t0),
          c.call(f2mPrefix + "_add", tmp, tmp, t1),
          //  // t2 + t3*y = (z2 + z3*y)^2 = b^2
          //  tmp = z2 * z3;
          //  t2 = (z2 + z3) * (z2 + my_Fp6::non_residue * z3) - tmp - my_Fp6::non_residue * tmp;
          //  t3 = tmp + tmp;
          c.call(f2mPrefix + "_mul", x2, x3, tmp),
          c.call(f2mPrefix + "_mulNR", x3, t2),
          c.call(f2mPrefix + "_add", x2, t2, t2),
          c.call(f2mPrefix + "_add", x2, x3, AUX),
          c.call(f2mPrefix + "_mul", AUX, t2, t2),
          c.call(f2mPrefix + "_mulNR", tmp, AUX),
          c.call(f2mPrefix + "_add", tmp, AUX, AUX),
          c.call(f2mPrefix + "_sub", t2, AUX, t2),
          c.call(f2mPrefix + "_add", tmp, tmp, t3),
          //  // t4 + t5*y = (z4 + z5*y)^2 = c^2
          //  tmp = z4 * z5;
          //  t4 = (z4 + z5) * (z4 + my_Fp6::non_residue * z5) - tmp - my_Fp6::non_residue * tmp;
          //  t5 = tmp + tmp;
          c.call(f2mPrefix + "_mul", x4, x5, tmp),
          c.call(f2mPrefix + "_mulNR", x5, t4),
          c.call(f2mPrefix + "_add", x4, t4, t4),
          c.call(f2mPrefix + "_add", x4, x5, AUX),
          c.call(f2mPrefix + "_mul", AUX, t4, t4),
          c.call(f2mPrefix + "_mulNR", tmp, AUX),
          c.call(f2mPrefix + "_add", tmp, AUX, AUX),
          c.call(f2mPrefix + "_sub", t4, AUX, t4),
          c.call(f2mPrefix + "_add", tmp, tmp, t5),
          // For A
          // z0 = 3 * t0 - 2 * z0
          c.call(f2mPrefix + "_sub", t0, x0, r0),
          c.call(f2mPrefix + "_add", r0, r0, r0),
          c.call(f2mPrefix + "_add", t0, r0, r0),
          // z1 = 3 * t1 + 2 * z1
          c.call(f2mPrefix + "_add", t1, x1, r1),
          c.call(f2mPrefix + "_add", r1, r1, r1),
          c.call(f2mPrefix + "_add", t1, r1, r1),
          // For B
          // z2 = 3 * (xi * t5) + 2 * z2
          c.call(f2mPrefix + "_mul", t5, c.i32_const(pBls12381Twist), AUX),
          c.call(f2mPrefix + "_add", AUX, x2, r2),
          c.call(f2mPrefix + "_add", r2, r2, r2),
          c.call(f2mPrefix + "_add", AUX, r2, r2),
          // z3 = 3 * t4 - 2 * z3
          c.call(f2mPrefix + "_sub", t4, x3, r3),
          c.call(f2mPrefix + "_add", r3, r3, r3),
          c.call(f2mPrefix + "_add", t4, r3, r3),
          // For C
          // z4 = 3 * t2 - 2 * z4
          c.call(f2mPrefix + "_sub", t2, x4, r4),
          c.call(f2mPrefix + "_add", r4, r4, r4),
          c.call(f2mPrefix + "_add", t2, r4, r4),
          // z5 = 3 * t3 + 2 * z5
          c.call(f2mPrefix + "_add", t3, x5, r5),
          c.call(f2mPrefix + "_add", r5, r5, r5),
          c.call(f2mPrefix + "_add", t3, r5, r5)
        );
      }
      function buildCyclotomicExp(exponent, isExpNegative, fnName) {
        const exponentNafBytes = naf2(exponent).map((b) => b == -1 ? 255 : b);
        const pExponentNafBytes = module3.alloc(exponentNafBytes);
        const f = module3.addFunction(prefix + "__cyclotomicExp_" + fnName);
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        f.addLocal("bit", "i32");
        f.addLocal("i", "i32");
        const c = f.getCodeBuilder();
        const x = c.getLocal("x");
        const res = c.getLocal("r");
        const inverse = c.i32_const(module3.alloc(ftsize));
        f.addCode(
          c.call(ftmPrefix + "_conjugate", x, inverse),
          c.call(ftmPrefix + "_one", res),
          c.if(
            c.teeLocal("bit", c.i32_load8_s(c.i32_const(exponentNafBytes.length - 1), pExponentNafBytes)),
            c.if(
              c.i32_eq(
                c.getLocal("bit"),
                c.i32_const(1)
              ),
              c.call(ftmPrefix + "_mul", res, x, res),
              c.call(ftmPrefix + "_mul", res, inverse, res)
            )
          ),
          c.setLocal("i", c.i32_const(exponentNafBytes.length - 2)),
          c.block(c.loop(
            c.call(prefix + "__cyclotomicSquare", res, res),
            c.if(
              c.teeLocal("bit", c.i32_load8_s(c.getLocal("i"), pExponentNafBytes)),
              c.if(
                c.i32_eq(
                  c.getLocal("bit"),
                  c.i32_const(1)
                ),
                c.call(ftmPrefix + "_mul", res, x, res),
                c.call(ftmPrefix + "_mul", res, inverse, res)
              )
            ),
            c.br_if(1, c.i32_eqz(c.getLocal("i"))),
            c.setLocal("i", c.i32_sub(c.getLocal("i"), c.i32_const(1))),
            c.br(0)
          ))
        );
        if (isExpNegative) {
          f.addCode(
            c.call(ftmPrefix + "_conjugate", res, res)
          );
        }
      }
      function buildFinalExponentiation() {
        buildCyclotomicSquare();
        buildCyclotomicExp(finalExpZ, finalExpIsNegative, "w0");
        const f = module3.addFunction(prefix + "_finalExponentiation");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const elt = c.getLocal("x");
        const res = c.getLocal("r");
        const t0 = c.i32_const(module3.alloc(ftsize));
        const t1 = c.i32_const(module3.alloc(ftsize));
        const t2 = c.i32_const(module3.alloc(ftsize));
        const t3 = c.i32_const(module3.alloc(ftsize));
        const t4 = c.i32_const(module3.alloc(ftsize));
        const t5 = c.i32_const(module3.alloc(ftsize));
        const t6 = c.i32_const(module3.alloc(ftsize));
        f.addCode(
          // let mut t0 = f.frobenius_map(6)
          c.call(ftmPrefix + "_frobeniusMap6", elt, t0),
          // let t1 = f.invert()
          c.call(ftmPrefix + "_inverse", elt, t1),
          // let mut t2 = t0 * t1;
          c.call(ftmPrefix + "_mul", t0, t1, t2),
          // t1 = t2.clone();
          c.call(ftmPrefix + "_copy", t2, t1),
          // t2 = t2.frobenius_map().frobenius_map();
          c.call(ftmPrefix + "_frobeniusMap2", t2, t2),
          // t2 *= t1;
          c.call(ftmPrefix + "_mul", t2, t1, t2),
          // t1 = cyclotomic_square(t2).conjugate();
          c.call(prefix + "__cyclotomicSquare", t2, t1),
          c.call(ftmPrefix + "_conjugate", t1, t1),
          // let mut t3 = cycolotomic_exp(t2);
          c.call(prefix + "__cyclotomicExp_w0", t2, t3),
          // let mut t4 = cyclotomic_square(t3);
          c.call(prefix + "__cyclotomicSquare", t3, t4),
          // let mut t5 = t1 * t3;
          c.call(ftmPrefix + "_mul", t1, t3, t5),
          // t1 = cycolotomic_exp(t5);
          c.call(prefix + "__cyclotomicExp_w0", t5, t1),
          // t0 = cycolotomic_exp(t1);
          c.call(prefix + "__cyclotomicExp_w0", t1, t0),
          // let mut t6 = cycolotomic_exp(t0);
          c.call(prefix + "__cyclotomicExp_w0", t0, t6),
          // t6 *= t4;
          c.call(ftmPrefix + "_mul", t6, t4, t6),
          // t4 = cycolotomic_exp(t6);
          c.call(prefix + "__cyclotomicExp_w0", t6, t4),
          // t5 = t5.conjugate();
          c.call(ftmPrefix + "_conjugate", t5, t5),
          // t4 *= t5 * t2;
          c.call(ftmPrefix + "_mul", t4, t5, t4),
          c.call(ftmPrefix + "_mul", t4, t2, t4),
          // t5 = t2.conjugate();
          c.call(ftmPrefix + "_conjugate", t2, t5),
          // t1 *= t2;
          c.call(ftmPrefix + "_mul", t1, t2, t1),
          // t1 = t1.frobenius_map().frobenius_map().frobenius_map();
          c.call(ftmPrefix + "_frobeniusMap3", t1, t1),
          // t6 *= t5;
          c.call(ftmPrefix + "_mul", t6, t5, t6),
          // t6 = t6.frobenius_map();
          c.call(ftmPrefix + "_frobeniusMap1", t6, t6),
          // t3 *= t0;
          c.call(ftmPrefix + "_mul", t3, t0, t3),
          // t3 = t3.frobenius_map().frobenius_map();
          c.call(ftmPrefix + "_frobeniusMap2", t3, t3),
          // t3 *= t1;
          c.call(ftmPrefix + "_mul", t3, t1, t3),
          // t3 *= t6;
          c.call(ftmPrefix + "_mul", t3, t6, t3),
          // f = t3 * t4;
          c.call(ftmPrefix + "_mul", t3, t4, res)
        );
      }
      function buildFinalExponentiationOld() {
        const f = module3.addFunction(prefix + "_finalExponentiationOld");
        f.addParam("x", "i32");
        f.addParam("r", "i32");
        const exponent = 322277361516934140462891564586510139908379969514828494218366688025288661041104682794998680497580008899973249814104447692778988208376779573819485263026159588510513834876303014016798809919343532899164848730280942609956670917565618115867287399623286813270357901731510188149934363360381614501334086825442271920079363289954510565375378443704372994881406797882676971082200626541916413184642520269678897559532260949334760604962086348898118982248842634379637598665468817769075878555493752214492790122785850202957575200176084204422751485957336465472324810982833638490904279282696134323072515220044451592646885410572234451732790590013479358343841220074174848221722017083597872017638514103174122784843925578370430843522959600095676285723737049438346544753168912974976791528535276317256904336520179281145394686565050419250614107803233314658825463117900250701199181529205942363159325765991819433914303908860460720581408201373164047773794825411011922305820065611121544561808414055302212057471395719432072209245600258134364584636810093520285711072578721435517884103526483832733289802426157301542744476740008494780363354305116978805620671467071400711358839553375340724899735460480144599782014906586543813292157922220645089192130209334926661588737007768565838519456601560804957985667880395221049249803753582637708560n;
        const pExponent = module3.alloc(utils.bigInt2BytesLE(exponent, 544));
        const c = f.getCodeBuilder();
        f.addCode(
          c.call(ftmPrefix + "_exp", c.getLocal("x"), c.i32_const(pExponent), c.i32_const(544), c.getLocal("r"))
        );
      }
      const pPreP = module3.alloc(prePSize);
      const pPreQ = module3.alloc(preQSize);
      function buildPairingEquation(nPairings) {
        const f = module3.addFunction(prefix + "_pairingEq" + nPairings);
        for (let i = 0; i < nPairings; i++) {
          f.addParam("p_" + i, "i32");
          f.addParam("q_" + i, "i32");
        }
        f.addParam("c", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const resT = c.i32_const(module3.alloc(ftsize));
        const auxT = c.i32_const(module3.alloc(ftsize));
        f.addCode(c.call(ftmPrefix + "_one", resT));
        for (let i = 0; i < nPairings; i++) {
          f.addCode(c.call(prefix + "_prepareG1", c.getLocal("p_" + i), c.i32_const(pPreP)));
          f.addCode(c.call(prefix + "_prepareG2", c.getLocal("q_" + i), c.i32_const(pPreQ)));
          f.addCode(
            c.if(
              c.i32_eqz(c.call(g1mPrefix + "_inGroupAffine", c.i32_const(pPreP))),
              c.ret(c.i32_const(0))
            ),
            c.if(
              c.i32_eqz(c.call(g2mPrefix + "_inGroupAffine", c.i32_const(pPreQ))),
              c.ret(c.i32_const(0))
            )
          );
          f.addCode(c.call(prefix + "_millerLoop", c.i32_const(pPreP), c.i32_const(pPreQ), auxT));
          f.addCode(c.call(ftmPrefix + "_mul", resT, auxT, resT));
        }
        f.addCode(c.call(prefix + "_finalExponentiation", resT, resT));
        f.addCode(c.call(ftmPrefix + "_eq", resT, c.getLocal("c")));
      }
      function buildPairing2() {
        const f = module3.addFunction(prefix + "_pairing");
        f.addParam("p", "i32");
        f.addParam("q", "i32");
        f.addParam("r", "i32");
        const c = f.getCodeBuilder();
        const resT = c.i32_const(module3.alloc(ftsize));
        f.addCode(c.call(prefix + "_prepareG1", c.getLocal("p"), c.i32_const(pPreP)));
        f.addCode(c.call(prefix + "_prepareG2", c.getLocal("q"), c.i32_const(pPreQ)));
        f.addCode(c.call(prefix + "_millerLoop", c.i32_const(pPreP), c.i32_const(pPreQ), resT));
        f.addCode(c.call(prefix + "_finalExponentiation", resT, c.getLocal("r")));
      }
      function buildInGroupG2() {
        const f = module3.addFunction(g2mPrefix + "_inGroupAffine");
        f.addParam("p", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const WINV = [
          2001204777610833696708894912867952078278441409969503942666029068062015825245418932221343814564507832018947136279894n,
          2001204777610833696708894912867952078278441409969503942666029068062015825245418932221343814564507832018947136279893n
        ];
        const FROB2X = 4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939436n;
        const FROB3Y = [
          2973677408986561043442465346520108879172042883009249989176415018091420807192182638567116318576472649347015917690530n,
          2973677408986561043442465346520108879172042883009249989176415018091420807192182638567116318576472649347015917690530n
        ];
        const wInv = c.i32_const(module3.alloc([
          ...utils.bigInt2BytesLE(toMontgomery(WINV[0]), n8q),
          ...utils.bigInt2BytesLE(toMontgomery(WINV[1]), n8q)
        ]));
        const frob2X = c.i32_const(module3.alloc(utils.bigInt2BytesLE(toMontgomery(FROB2X), n8q)));
        const frob3Y = c.i32_const(module3.alloc([
          ...utils.bigInt2BytesLE(toMontgomery(FROB3Y[0]), n8q),
          ...utils.bigInt2BytesLE(toMontgomery(FROB3Y[1]), n8q)
        ]));
        const z = c.i32_const(module3.alloc(utils.bigInt2BytesLE(finalExpZ, 8)));
        const px = c.getLocal("p");
        const py = c.i32_add(c.getLocal("p"), c.i32_const(f2size));
        const aux = c.i32_const(module3.alloc(f1size));
        const x_winv = c.i32_const(module3.alloc(f2size));
        const y_winv = c.i32_const(module3.alloc(f2size));
        const pf2 = module3.alloc(f2size * 2);
        const f2 = c.i32_const(pf2);
        const f2x = c.i32_const(pf2);
        const f2x_c1 = c.i32_const(pf2);
        const f2x_c2 = c.i32_const(pf2 + f1size);
        const f2y = c.i32_const(pf2 + f2size);
        const f2y_c1 = c.i32_const(pf2 + f2size);
        const f2y_c2 = c.i32_const(pf2 + f2size + f1size);
        const pf3 = module3.alloc(f2size * 3);
        const f3 = c.i32_const(pf3);
        const f3x = c.i32_const(pf3);
        const f3x_c1 = c.i32_const(pf3);
        const f3x_c2 = c.i32_const(pf3 + f1size);
        const f3y = c.i32_const(pf3 + f2size);
        const f3y_c1 = c.i32_const(pf3 + f2size);
        const f3y_c2 = c.i32_const(pf3 + f2size + f1size);
        const f3z = c.i32_const(pf3 + f2size * 2);
        f.addCode(
          c.if(
            c.call(g2mPrefix + "_isZeroAffine", c.getLocal("p")),
            c.ret(c.i32_const(1))
          ),
          c.if(
            c.i32_eqz(c.call(g2mPrefix + "_inCurveAffine", c.getLocal("p"))),
            c.ret(c.i32_const(0))
          ),
          c.call(f2mPrefix + "_mul", px, wInv, x_winv),
          c.call(f2mPrefix + "_mul", py, wInv, y_winv),
          c.call(f2mPrefix + "_mul1", x_winv, frob2X, f2x),
          c.call(f2mPrefix + "_neg", y_winv, f2y),
          c.call(f2mPrefix + "_neg", x_winv, f3x),
          c.call(f2mPrefix + "_mul", y_winv, frob3Y, f3y),
          c.call(f1mPrefix + "_sub", f2x_c1, f2x_c2, aux),
          c.call(f1mPrefix + "_add", f2x_c1, f2x_c2, f2x_c2),
          c.call(f1mPrefix + "_copy", aux, f2x_c1),
          c.call(f1mPrefix + "_sub", f2y_c1, f2y_c2, aux),
          c.call(f1mPrefix + "_add", f2y_c1, f2y_c2, f2y_c2),
          c.call(f1mPrefix + "_copy", aux, f2y_c1),
          c.call(f1mPrefix + "_add", f3x_c1, f3x_c2, aux),
          c.call(f1mPrefix + "_sub", f3x_c1, f3x_c2, f3x_c2),
          c.call(f1mPrefix + "_copy", aux, f3x_c1),
          c.call(f1mPrefix + "_sub", f3y_c2, f3y_c1, aux),
          c.call(f1mPrefix + "_add", f3y_c1, f3y_c2, f3y_c2),
          c.call(f1mPrefix + "_copy", aux, f3y_c1),
          c.call(f2mPrefix + "_one", f3z),
          c.call(g2mPrefix + "_timesScalar", f3, z, c.i32_const(8), f3),
          c.call(g2mPrefix + "_addMixed", f3, f2, f3),
          c.ret(
            c.call(g2mPrefix + "_eqMixed", f3, c.getLocal("p"))
          )
        );
        const fInGroup = module3.addFunction(g2mPrefix + "_inGroup");
        fInGroup.addParam("pIn", "i32");
        fInGroup.setReturnType("i32");
        const c2 = fInGroup.getCodeBuilder();
        const aux2 = c2.i32_const(module3.alloc(f2size * 2));
        fInGroup.addCode(
          c2.call(g2mPrefix + "_toAffine", c2.getLocal("pIn"), aux2),
          c2.ret(
            c2.call(g2mPrefix + "_inGroupAffine", aux2)
          )
        );
      }
      function buildInGroupG1() {
        const f = module3.addFunction(g1mPrefix + "_inGroupAffine");
        f.addParam("p", "i32");
        f.setReturnType("i32");
        const c = f.getCodeBuilder();
        const BETA = 4002409555221667392624310435006688643935503118305586438271171395842971157480381377015405980053539358417135540939436n;
        const BETA2 = 793479390729215512621379701633421447060886740281060493010456487427281649075476305620758731620350n;
        const Z2M1D3 = (finalExpZ * finalExpZ - 1n) / 3n;
        const beta = c.i32_const(module3.alloc(utils.bigInt2BytesLE(toMontgomery(BETA), n8q)));
        const beta2 = c.i32_const(module3.alloc(utils.bigInt2BytesLE(toMontgomery(BETA2), n8q)));
        const z2m1d3 = c.i32_const(module3.alloc(utils.bigInt2BytesLE(Z2M1D3, 16)));
        const px = c.getLocal("p");
        const py = c.i32_add(c.getLocal("p"), c.i32_const(f1size));
        const psp = module3.alloc(f1size * 3);
        const sp = c.i32_const(psp);
        const spx = c.i32_const(psp);
        const spy = c.i32_const(psp + f1size);
        const ps2p = module3.alloc(f1size * 2);
        const s2p = c.i32_const(ps2p);
        const s2px = c.i32_const(ps2p);
        const s2py = c.i32_const(ps2p + f1size);
        f.addCode(
          c.if(
            c.call(g1mPrefix + "_isZeroAffine", c.getLocal("p")),
            c.ret(c.i32_const(1))
          ),
          c.if(
            c.i32_eqz(c.call(g1mPrefix + "_inCurveAffine", c.getLocal("p"))),
            c.ret(c.i32_const(0))
          ),
          c.call(f1mPrefix + "_mul", px, beta, spx),
          c.call(f1mPrefix + "_copy", py, spy),
          c.call(f1mPrefix + "_mul", px, beta2, s2px),
          c.call(f1mPrefix + "_copy", py, s2py),
          c.call(g1mPrefix + "_doubleAffine", sp, sp),
          c.call(g1mPrefix + "_subMixed", sp, c.getLocal("p"), sp),
          c.call(g1mPrefix + "_subMixed", sp, s2p, sp),
          c.call(g1mPrefix + "_timesScalar", sp, z2m1d3, c.i32_const(16), sp),
          c.ret(
            c.call(g1mPrefix + "_eqMixed", sp, s2p)
          )
        );
        const fInGroup = module3.addFunction(g1mPrefix + "_inGroup");
        fInGroup.addParam("pIn", "i32");
        fInGroup.setReturnType("i32");
        const c2 = fInGroup.getCodeBuilder();
        const aux2 = c2.i32_const(module3.alloc(f1size * 2));
        fInGroup.addCode(
          c2.call(g1mPrefix + "_toAffine", c2.getLocal("pIn"), aux2),
          c2.ret(
            c2.call(g1mPrefix + "_inGroupAffine", aux2)
          )
        );
      }
      for (let i = 0; i < 10; i++) {
        buildFrobeniusMap(i);
        module3.exportFunction(ftmPrefix + "_frobeniusMap" + i);
      }
      buildInGroupG1();
      buildInGroupG2();
      buildPrepAddStep();
      buildPrepDoubleStep();
      buildPrepareG1();
      buildPrepareG2();
      buildMillerLoop();
      buildFinalExponentiationOld();
      buildFinalExponentiation();
      for (let i = 1; i <= 5; i++) {
        buildPairingEquation(i);
        module3.exportFunction(prefix + "_pairingEq" + i);
      }
      buildPairing2();
      module3.exportFunction(prefix + "_pairing");
      module3.exportFunction(prefix + "_prepareG1");
      module3.exportFunction(prefix + "_prepareG2");
      module3.exportFunction(prefix + "_millerLoop");
      module3.exportFunction(prefix + "_finalExponentiation");
      module3.exportFunction(prefix + "_finalExponentiationOld");
      module3.exportFunction(prefix + "__cyclotomicSquare");
      module3.exportFunction(prefix + "__cyclotomicExp_w0");
      module3.exportFunction(f6mPrefix + "_mul1");
      module3.exportFunction(f6mPrefix + "_mul01");
      module3.exportFunction(ftmPrefix + "_mul014");
      module3.exportFunction(g1mPrefix + "_inGroupAffine");
      module3.exportFunction(g1mPrefix + "_inGroup");
      module3.exportFunction(g2mPrefix + "_inGroupAffine");
      module3.exportFunction(g2mPrefix + "_inGroup");
    };
  }
});

// node_modules/wasmcurves/index.js
var require_wasmcurves = __commonJS({
  "node_modules/wasmcurves/index.js"(exports2, module2) {
    "use strict";
    module2.exports.buildBn128 = require_build_bn128();
    module2.exports.buildBls12381 = require_build_bls12381();
    module2.exports.buildF1m = require_build_f1m();
  }
});

// node_modules/web-worker/cjs/node.js
var require_node = __commonJS({
  "node_modules/web-worker/cjs/node.js"(exports2, module2) {
    "use strict";
    var URL2 = require("url");
    var VM = require("vm");
    var threads = require("worker_threads");
    var WORKER = /* @__PURE__ */ Symbol.for("worker");
    var EVENTS = /* @__PURE__ */ Symbol.for("events");
    var EventTarget = class {
      constructor() {
        Object.defineProperty(this, EVENTS, {
          value: /* @__PURE__ */ new Map()
        });
      }
      dispatchEvent(event) {
        event.target = event.currentTarget = this;
        if (this["on" + event.type]) {
          try {
            this["on" + event.type](event);
          } catch (err) {
            console.error(err);
          }
        }
        const list = this[EVENTS].get(event.type);
        if (list == null) return;
        list.forEach((handler) => {
          try {
            handler.call(this, event);
          } catch (err) {
            console.error(err);
          }
        });
      }
      addEventListener(type, fn) {
        let events = this[EVENTS].get(type);
        if (!events) this[EVENTS].set(type, events = []);
        events.push(fn);
      }
      removeEventListener(type, fn) {
        let events = this[EVENTS].get(type);
        if (events) {
          const index = events.indexOf(fn);
          if (index !== -1) events.splice(index, 1);
        }
      }
    };
    function Event(type, target) {
      this.type = type;
      this.timeStamp = Date.now();
      this.target = this.currentTarget = this.data = null;
    }
    module2.exports = threads.isMainThread ? mainThread() : workerThread();
    var baseUrl = URL2.pathToFileURL(process.cwd() + "/");
    function mainThread() {
      class Worker3 extends EventTarget {
        constructor(url, options) {
          super();
          const {
            name,
            type
          } = options || {};
          url += "";
          let mod2;
          if (/^data:/.test(url)) {
            mod2 = url;
          } else {
            mod2 = URL2.fileURLToPath(new URL2.URL(url, baseUrl));
          }
          const worker = new threads.Worker(__filename, {
            workerData: {
              mod: mod2,
              name,
              type
            }
          });
          Object.defineProperty(this, WORKER, {
            value: worker
          });
          worker.on("message", (data) => {
            const event = new Event("message");
            event.data = data;
            this.dispatchEvent(event);
          });
          worker.on("error", (error) => {
            error.type = "error";
            this.dispatchEvent(error);
          });
          worker.on("exit", () => {
            this.dispatchEvent(new Event("close"));
          });
        }
        postMessage(data, transferList) {
          this[WORKER].postMessage(data, transferList);
        }
        terminate() {
          this[WORKER].terminate();
        }
      }
      Worker3.prototype.onmessage = Worker3.prototype.onerror = Worker3.prototype.onclose = null;
      return Worker3;
    }
    function workerThread() {
      let {
        mod: mod2,
        name,
        type
      } = threads.workerData;
      const self = global.self = global;
      let q = [];
      function flush() {
        const buffered = q;
        q = null;
        buffered.forEach((event) => {
          self.dispatchEvent(event);
        });
      }
      threads.parentPort.on("message", (data) => {
        const event = new Event("message");
        event.data = data;
        if (q == null) self.dispatchEvent(event);
        else q.push(event);
      });
      threads.parentPort.on("error", (err) => {
        err.type = "Error";
        self.dispatchEvent(err);
      });
      class WorkerGlobalScope extends EventTarget {
        postMessage(data, transferList) {
          threads.parentPort.postMessage(data, transferList);
        }
        // Emulates https://developer.mozilla.org/en-US/docs/Web/API/DedicatedWorkerGlobalScope/close
        close() {
          process.exit();
        }
      }
      let proto = Object.getPrototypeOf(global);
      delete proto.constructor;
      Object.defineProperties(WorkerGlobalScope.prototype, proto);
      proto = Object.setPrototypeOf(global, new WorkerGlobalScope());
      ["postMessage", "addEventListener", "removeEventListener", "dispatchEvent"].forEach((fn) => {
        proto[fn] = proto[fn].bind(global);
      });
      global.name = name;
      const isDataUrl = /^data:/.test(mod2);
      if (type === "module") {
        import(mod2).catch((err) => {
          if (isDataUrl && err.message === "Not supported") {
            console.warn("Worker(): Importing data: URLs requires Node 12.10+. Falling back to classic worker.");
            return evaluateDataUrl(mod2, name);
          }
          console.error(err);
        }).then(flush);
      } else {
        try {
          if (/^data:/.test(mod2)) {
            evaluateDataUrl(mod2, name);
          } else {
            require(mod2);
          }
        } catch (err) {
          console.error(err);
        }
        Promise.resolve().then(flush);
      }
    }
    function evaluateDataUrl(url, name) {
      const {
        data
      } = parseDataUrl(url);
      return VM.runInThisContext(data, {
        filename: "worker.<" + (name || "data:") + ">"
      });
    }
    function parseDataUrl(url) {
      let [m, type, encoding, data] = url.match(/^data: *([^;,]*)(?: *; *([^,]*))? *,(.*)$/) || [];
      if (!m) throw Error("Invalid Data URL.");
      if (encoding) switch (encoding.toLowerCase()) {
        case "base64":
          data = Buffer.from(data, "base64").toString();
          break;
        default:
          throw Error('Unknown Data URL encoding "' + encoding + '"');
      }
      return {
        type,
        data
      };
    }
  }
});

// src/index.ts
var index_exports = {};
__export(index_exports, {
  AbortError: () => AbortError,
  BN254_FIELD_MODULUS: () => BN254_FIELD_MODULUS,
  B_COORDINATE_ORDER: () => B_COORDINATE_ORDER,
  CIRCUIT_COMPATIBILITY: () => CIRCUIT_COMPATIBILITY,
  CIRCUIT_IDS: () => CIRCUIT_IDS,
  CONTRACT_IDS: () => CONTRACT_IDS,
  CacheError: () => CacheError,
  DEPRECATION_POLICY: () => DEPRECATION_POLICY,
  DOMAIN_TAGS: () => DOMAIN_TAGS,
  ERROR_CODES: () => ERROR_CODES,
  ErrorCodes: () => ErrorCodes,
  FIELD_BYTES: () => FIELD_BYTES,
  G1_LEN: () => G1_LEN,
  G2_LEN: () => G2_LEN,
  HEADER_BYTES: () => HEADER_BYTES,
  InvalidInputError: () => InvalidInputError,
  KeyIntegrityError: () => KeyIntegrityError,
  KeyLoadError: () => KeyLoadError,
  KeysNotLoadedError: () => KeysNotLoadedError,
  KeysNotVerifiedError: () => KeysNotVerifiedError,
  NUM_PUBLIC_SIGNALS: () => NUM_PUBLIC_SIGNALS,
  NUM_PUBLIC_SIGNALS_BY_CIRCUIT: () => NUM_PUBLIC_SIGNALS_BY_CIRCUIT,
  NetworkError: () => NetworkError,
  PROOF_FORMAT: () => PROOF_FORMAT,
  PROOF_FORMAT_VERSION: () => PROOF_FORMAT_VERSION,
  PROOF_OFFSETS: () => PROOF_OFFSETS,
  PROTOCOL_SCHEMA_VERSION: () => PROTOCOL_SCHEMA_VERSION,
  PUBLIC_SIGNALS: () => PUBLIC_SIGNALS,
  ProofCurveId: () => ProofCurveId,
  ProofFormatError: () => ProofFormatError,
  ProofGenerationError: () => ProofGenerationError,
  SEMVER_POLICY: () => SEMVER_POLICY,
  SERIALIZED_PROOF_LEN: () => SERIALIZED_PROOF_LEN,
  UnsupportedCircuitVersionError: () => UnsupportedCircuitVersionError,
  VERSION: () => VERSION,
  VK_IC_LENGTH: () => VK_IC_LENGTH,
  VK_SHAPE: () => VK_SHAPE,
  VerificationError: () => VerificationError,
  WorkerUnavailableError: () => WorkerUnavailableError,
  ZKVoteError: () => ZKVoteError,
  areKeysLoaded: () => areKeysLoaded,
  assertCircuitReady: () => assertCircuitReady,
  assertSignalCount: () => assertSignalCount,
  buildClaimCircuitInputs: () => buildClaimCircuitInputs,
  buildVoteCircuitInputs: () => buildVoteCircuitInputs,
  checkCircuitVersion: () => checkCircuitVersion,
  clearCache: () => clearCache,
  computeArtifactHash: () => computeArtifactHash,
  computeArtifactSize: () => computeArtifactSize,
  computeIntegrityHash: () => computeIntegrityHash,
  configureCache: () => configureCache,
  createHttpRegistryClient: () => createHttpRegistryClient,
  createStaticRegistryClient: () => createStaticRegistryClient,
  deleteCached: () => deleteCached,
  deriveCircuitClaimNullifier: () => deriveCircuitClaimNullifier,
  deriveCircuitCommitment: () => deriveCircuitCommitment,
  deriveCircuitNullifier: () => deriveCircuitNullifier,
  deriveIdentityCommitment: () => deriveIdentityCommitment,
  deriveNullifier: () => deriveNullifier,
  deriveTrapdoor: () => deriveTrapdoor,
  deserializeProofBytes: () => deserializeProofBytes,
  encodePublicSignalsBE: () => encodePublicSignalsBE,
  fieldFromBytes: () => fieldFromBytes,
  fieldToHex: () => fieldToHex,
  generateClaimProof: () => generateClaimProof,
  generateSecret: () => generateSecret,
  generateVoteProof: () => generateVoteProof,
  generateVoteProofInWorker: () => generateVoteProofInWorker,
  getCacheStats: () => getCacheStats,
  getCached: () => getCached,
  getCompatibilityReport: () => getCompatibilityReport,
  getKey: () => getKey,
  getPinnedVerificationKey: () => getPinnedVerificationKey,
  getSupportedCircuitVersions: () => getSupportedCircuitVersions,
  getVerificationKey: () => getVerificationKey,
  getVersion: () => getVersion,
  invalidateRegistryVK: () => invalidateRegistryVK,
  isCircuitCompatible: () => isCircuitCompatible,
  labelToField: () => labelToField,
  listLoadedKeys: () => listLoadedKeys,
  loadKeys: () => loadKeys,
  poseidonHash: () => poseidonHash,
  poseidonHashDecimal: () => poseidonHashDecimal,
  proveWithArtifacts: () => proveWithArtifacts,
  resetKeys: () => resetKeys,
  resolveRegistryVK: () => resolveRegistryVK,
  serializeProofBytes: () => serializeProofBytes,
  setCached: () => setCached,
  setPinnedVerificationKey: () => setPinnedVerificationKey,
  snarkjsToZkv1: () => snarkjsToZkv1,
  verifyChecksum: () => verifyChecksum,
  verifyKeyIntegrity: () => verifyKeyIntegrity,
  verifyKeyIntegrityOrThrow: () => verifyKeyIntegrityOrThrow,
  verifyProofWithKey: () => verifyProofWithKey,
  verifyTally: () => verifyTally,
  verifyVoteProof: () => verifyVoteProof,
  zkv1ToSnarkjs: () => zkv1ToSnarkjs
});
module.exports = __toCommonJS(index_exports);

// src/keys.ts
var import_crypto = require("crypto");

// src/version.ts
var VERSION = "2.0.0";
var CIRCUIT_COMPATIBILITY = {
  "2.0.0": ["1.0", "0.9"],
  "1.0.0": ["1.0", "0.9"],
  "0.9.0": ["0.9", "0.8"]
};
function isCircuitCompatible(circuitVersion) {
  const compatible = CIRCUIT_COMPATIBILITY[VERSION];
  return compatible ? compatible.includes(circuitVersion) : false;
}
function getVersion() {
  return VERSION;
}
function getSupportedCircuitVersions() {
  return CIRCUIT_COMPATIBILITY[VERSION] || [];
}
var UnsupportedCircuitVersionError = class extends Error {
  check;
  constructor(check) {
    super(
      check.registryCurrentVersion === null ? `Circuit "${check.circuitId}" is not a circuit this registry knows about.` : `Circuit "${check.circuitId}" version ${check.declaredVersion} is not supported (registry current version: ${check.registryCurrentVersion}). This SDK (${VERSION}) only supports a circuit's current version and the one immediately before it.`
    );
    this.name = "UnsupportedCircuitVersionError";
    this.check = check;
  }
};
async function checkCircuitVersion(circuitId, declaredVersion, registry) {
  const matrix = await registry.getCompatibilityMatrix();
  const entry = matrix.find((e2) => e2.circuitId === circuitId);
  const registryCurrentVersion = entry?.currentVersion ?? null;
  if (registryCurrentVersion === null) {
    throw new UnsupportedCircuitVersionError({
      circuitId,
      declaredVersion,
      registryCurrentVersion,
      compatible: false,
      usedFallback: false
    });
  }
  if (declaredVersion === registryCurrentVersion) {
    return {
      circuitId,
      declaredVersion,
      registryCurrentVersion,
      compatible: true,
      usedFallback: false
    };
  }
  if (declaredVersion === registryCurrentVersion - 1) {
    return {
      circuitId,
      declaredVersion,
      registryCurrentVersion,
      compatible: true,
      usedFallback: true,
      warning: `Using circuit "${circuitId}" version ${declaredVersion}, one version behind the registry's current version ${registryCurrentVersion} (N-1 fallback window). Upgrade soon - this SDK does not support N-2.`
    };
  }
  throw new UnsupportedCircuitVersionError({
    circuitId,
    declaredVersion,
    registryCurrentVersion,
    compatible: false,
    usedFallback: false
  });
}
var SEMVER_POLICY = {
  MAJOR: "Breaking API changes or dropping circuit version N-1 compatibility",
  MINOR: "Backwards-compatible features or adding support for new circuit version N+1",
  PATCH: "Backwards-compatible bug fixes and internal performance optimizations"
};
var DEPRECATION_POLICY = {
  SUPPORTED_WINDOW: "Current circuit version (N) and immediately prior version (N-1)",
  DEPRECATION_WARNING_WINDOW: "N-1 circuit fallback with warning notification",
  UNSUPPORTED_ACTION: "Refuse proof generation with UnsupportedCircuitVersionError",
  DEPRECATION_CYCLE_DAYS: 90
};
function verifyChecksum(actualHex, expectedHex) {
  if (!actualHex || !expectedHex) return false;
  return actualHex.toLowerCase().trim() === expectedHex.toLowerCase().trim();
}

// src/keys.ts
var import_sha2562 = require("@noble/hashes/sha256");
var import_utils2 = require("@noble/hashes/utils");

// src/types.ts
var ErrorCodes = {
  KEYS_NOT_LOADED: "KEYS_NOT_LOADED",
  KEYS_NOT_VERIFIED: "KEYS_NOT_VERIFIED",
  INVALID_INPUT: "INVALID_INPUT",
  PROOF_GENERATION_FAILED: "PROOF_GENERATION_FAILED",
  VERIFICATION_FAILED: "VERIFICATION_FAILED",
  NETWORK_ERROR: "NETWORK_ERROR",
  CACHE_ERROR: "CACHE_ERROR",
  KEY_LOAD_FAILED: "KEY_LOAD_FAILED",
  KEY_INTEGRITY_FAILED: "KEY_INTEGRITY_FAILED",
  WORKER_UNAVAILABLE: "WORKER_UNAVAILABLE",
  ABORTED: "ABORTED"
};
var ZKVoteError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
  toJSON() {
    return { code: this.code, message: this.message, details: this.details };
  }
};
var InvalidInputError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.INVALID_INPUT, message, details);
  }
};
var KeysNotLoadedError = class extends ZKVoteError {
  constructor(message = "Proving keys are not loaded. Call loadKeys() first.", details) {
    super(ErrorCodes.KEYS_NOT_LOADED, message, details);
  }
};
var KeysNotVerifiedError = class extends ZKVoteError {
  constructor(message = "Proving keys have not been verified. Call verifyKeyIntegrity() first.", details) {
    super(ErrorCodes.KEYS_NOT_VERIFIED, message, details);
  }
};
var KeyLoadError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.KEY_LOAD_FAILED, message, details);
  }
};
var KeyIntegrityError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.KEY_INTEGRITY_FAILED, message, details);
  }
};
var ProofGenerationError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.PROOF_GENERATION_FAILED, message, details);
  }
};
var VerificationError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.VERIFICATION_FAILED, message, details);
  }
};
var NetworkError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.NETWORK_ERROR, message, details);
  }
};
var CacheError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.CACHE_ERROR, message, details);
  }
};
var WorkerUnavailableError = class extends ZKVoteError {
  constructor(message, details) {
    super(ErrorCodes.WORKER_UNAVAILABLE, message, details);
  }
};
var AbortError = class extends ZKVoteError {
  constructor(message = "Proof generation was aborted", details) {
    super(ErrorCodes.ABORTED, message, details);
  }
};

// src/cache.ts
var import_sha256 = require("@noble/hashes/sha256");
var import_utils = require("@noble/hashes/utils");
function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const obj = value;
  return "{" + Object.keys(obj).sort().map((k) => JSON.stringify(k) + ":" + stableStringify(obj[k])).join(",") + "}";
}
function computeIntegrityHash(value) {
  let bytes;
  if (value instanceof Uint8Array) {
    bytes = value;
  } else if (value instanceof ArrayBuffer) {
    bytes = new Uint8Array(value);
  } else if (typeof value === "string") {
    bytes = new TextEncoder().encode(value);
  } else {
    bytes = new TextEncoder().encode(stableStringify(value));
  }
  return (0, import_utils.bytesToHex)((0, import_sha256.sha256)(bytes));
}
var CacheManager = class {
  cache = /* @__PURE__ */ new Map();
  policy = {
    enabled: true,
    ttl: 3600,
    // 1 hour default
    maxSize: 100 * 1024 * 1024,
    // 100MB default
    strategy: "lru",
    version: "1",
    verifyIntegrity: true
  };
  currentSize = 0;
  hits = 0;
  misses = 0;
  evictions = 0;
  integrityFailures = 0;
  /** Configure cache policy. Changing the version invalidates cached entries. */
  configure(policy) {
    const previousVersion = this.policy.version;
    this.policy = { ...this.policy, ...policy };
    if (policy.version !== void 0 && policy.version !== previousVersion) {
      this.clear();
    }
    if (policy.maxSize !== void 0 && this.currentSize > this.policy.maxSize) {
      while (this.currentSize > this.policy.maxSize && this.cache.size > 0) this.evict();
    }
  }
  /** Get value from cache, verifying TTL, version and integrity digest. */
  get(key) {
    if (!this.policy.enabled) {
      this.misses++;
      return void 0;
    }
    const entry = this.cache.get(key);
    if (!entry) {
      this.misses++;
      return void 0;
    }
    const age = (Date.now() - entry.timestamp) / 1e3;
    if (age > this.policy.ttl || (entry.version ?? "1") !== (this.policy.version ?? "1")) {
      this.delete(key);
      this.misses++;
      return void 0;
    }
    if (this.policy.verifyIntegrity && entry.hash && computeIntegrityHash(entry.value) !== entry.hash) {
      this.delete(key);
      this.integrityFailures++;
      this.misses++;
      return void 0;
    }
    entry.accessCount++;
    entry.lastAccess = Date.now();
    this.hits++;
    return entry.value;
  }
  /** Insert a value, evicting as needed. */
  set(key, value, sizeBytes, options = {}) {
    if (!this.policy.enabled) return;
    const hash = options.hash ?? (this.policy.verifyIntegrity ? computeIntegrityHash(value) : void 0);
    const version = options.version ?? this.policy.version;
    if (this.cache.has(key)) this.delete(key);
    while (this.currentSize + sizeBytes > this.policy.maxSize && this.cache.size > 0) {
      this.evict();
    }
    if (sizeBytes > this.policy.maxSize) return;
    const now = Date.now();
    this.cache.set(key, {
      key,
      value,
      timestamp: now,
      lastAccess: now,
      accessCount: 0,
      size: sizeBytes,
      hash,
      version
    });
    this.currentSize += sizeBytes;
  }
  delete(key) {
    const entry = this.cache.get(key);
    if (!entry) return false;
    const removed = this.cache.delete(key);
    this.currentSize -= entry.size;
    return removed;
  }
  clear() {
    this.cache.clear();
    this.currentSize = 0;
  }
  getStats() {
    return {
      entries: this.cache.size,
      sizeBytes: this.currentSize,
      maxSize: this.policy.maxSize,
      utilizationPercent: this.policy.maxSize > 0 ? this.currentSize / this.policy.maxSize * 100 : 0,
      version: this.policy.version,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      integrityFailures: this.integrityFailures
    };
  }
  evict() {
    let keyToEvict;
    switch (this.policy.strategy) {
      case "lru":
        keyToEvict = this.evictLRU();
        break;
      case "fifo":
        keyToEvict = this.cache.keys().next().value;
        break;
      case "lfu":
        keyToEvict = this.evictLFU();
        break;
    }
    if (keyToEvict !== void 0) {
      this.delete(keyToEvict);
      this.evictions++;
    }
  }
  evictLRU() {
    let oldest;
    let oldestKey;
    for (const [key, entry] of this.cache.entries()) {
      if (!oldest || entry.lastAccess < oldest.lastAccess) {
        oldest = entry;
        oldestKey = key;
      }
    }
    return oldestKey;
  }
  evictLFU() {
    let leastUsed;
    let leastUsedKey;
    for (const [key, entry] of this.cache.entries()) {
      if (!leastUsed || entry.accessCount < leastUsed.accessCount) {
        leastUsed = entry;
        leastUsedKey = key;
      }
    }
    return leastUsedKey;
  }
};
var cacheManager = new CacheManager();
function configureCache(policy) {
  cacheManager.configure(policy);
}
function getCached(key) {
  return cacheManager.get(key);
}
function setCached(key, value, sizeBytes, options) {
  cacheManager.set(key, value, sizeBytes, options);
}
function deleteCached(key) {
  return cacheManager.delete(key);
}
function clearCache() {
  cacheManager.clear();
}
function getCacheStats() {
  return cacheManager.getStats();
}

// src/keys.ts
function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new KeyLoadError("Expected binary artifact data (Uint8Array or ArrayBuffer)");
}
function canonicalVkeyBytes(vkey) {
  const sorted = {};
  for (const key of Object.keys(vkey).sort()) {
    sorted[key] = vkey[key];
  }
  return new TextEncoder().encode(JSON.stringify(sorted));
}
function computeArtifactHash(artifacts) {
  const total = artifacts.wasm.length + artifacts.zkey.length + canonicalVkeyBytes(artifacts.vkey).length;
  const bundle = new Uint8Array(total);
  bundle.set(artifacts.wasm, 0);
  bundle.set(artifacts.zkey, artifacts.wasm.length);
  bundle.set(canonicalVkeyBytes(artifacts.vkey), artifacts.wasm.length + artifacts.zkey.length);
  return "sha256:" + (0, import_utils2.bytesToHex)((0, import_sha2562.sha256)(bundle));
}
function computeArtifactSize(artifacts) {
  return artifacts.wasm.length + artifacts.zkey.length + canonicalVkeyBytes(artifacts.vkey).length;
}
function normaliseHash(hash) {
  return hash.startsWith("sha256:") ? hash : "sha256:" + hash;
}
function assertVerificationKey(value) {
  if (!value || typeof value !== "object") {
    throw new KeyIntegrityError("Verification key is not a JSON object");
  }
  const vk = value;
  if (vk.protocol !== "groth16" || vk.curve !== "bn128") {
    throw new KeyIntegrityError("Verification key has the wrong protocol or curve", {
      protocol: vk.protocol,
      curve: vk.curve
    });
  }
  if (!Array.isArray(vk.IC) || typeof vk.nPublic !== "number" || vk.IC.length !== vk.nPublic + 1) {
    throw new KeyIntegrityError("Verification key IC vector length does not match nPublic", {
      nPublic: vk.nPublic,
      icLength: Array.isArray(vk.IC) ? vk.IC.length : null
    });
  }
  return vk;
}
function legacyKey(circuitName) {
  return {
    wasm: `wasm_${circuitName}`,
    zkey: `zkey_${circuitName}`,
    vkey: `vkey_${circuitName}`
  };
}
function hashLegacyKey(key) {
  const hash = (0, import_crypto.createHash)("sha256");
  hash.update(JSON.stringify(key));
  return "sha256:" + hash.digest("hex");
}
function hasLegacyReferences(info) {
  return [info.wasm, info.zkey, info.vkey].every(
    (ref) => typeof ref === "string" && ref.length > 0 && ref.length < 32 && !/[/.]/.test(ref)
  );
}
function isLegacyKey(key) {
  return typeof key.wasm === "string";
}
var KeyManager = class {
  manifest;
  loadedKeys = /* @__PURE__ */ new Map();
  hashes = /* @__PURE__ */ new Map();
  verified = false;
  /** Per-circuit registry compatibility result from the most recent loadKeys() (ZV-113). */
  compatibility = /* @__PURE__ */ new Map();
  /** Circuits whose registry check threw during loadKeys(), by circuit name, re-thrown by getKey()/assertCircuitReady(). */
  unsupported = /* @__PURE__ */ new Map();
  async loadKeys(options) {
    console.log("Loading proving keys...");
    this.compatibility.clear();
    this.unsupported.clear();
    let manifest;
    let base = "";
    let hasLegacyKeys = false;
    if (options.artifacts && Object.keys(options.artifacts).length > 0) {
      manifest = options.manifest ?? {
        version: "embedded",
        keys: Object.fromEntries(
          Object.entries(options.artifacts).map(([name, a]) => [
            name,
            { wasm: "", zkey: "", vkey: "", hash: computeArtifactHash(a), size: computeArtifactSize(a) }
          ])
        )
      };
      this.assertManifestHash(manifest, options.expectedManifestHash);
      for (const [name, artifactsForCircuit] of Object.entries(options.artifacts)) {
        const decoded = {
          wasm: toBytes(artifactsForCircuit.wasm),
          zkey: toBytes(artifactsForCircuit.zkey),
          vkey: assertVerificationKey(artifactsForCircuit.vkey)
        };
        this.loadedKeys.set(name, decoded);
        this.hashes.set(name, computeArtifactHash(decoded));
      }
    } else {
      if (options.manifest) {
        manifest = options.manifest;
        base = manifest.baseUrl ?? "";
      } else if (options.manifestUrl) {
        manifest = await this.fetchManifest(options.manifestUrl, options.fetchImpl);
        base = new URL(".", options.manifestUrl).toString();
      } else if (options.offlinePack) {
        const offlineBase = typeof options.offlinePack === "string" ? options.offlinePack : "./keys";
        base = offlineBase.replace(/\/?$/, "/");
        manifest = await this.fetchManifest(base + "manifest.json", options.fetchImpl);
      } else {
        throw new InvalidInputError("Must provide manifestUrl, offlinePack, manifest or artifacts");
      }
      this.assertManifestHash(manifest, options.expectedManifestHash);
      for (const [circuitName, info] of Object.entries(manifest.keys)) {
        if (hasLegacyReferences(info)) {
          const legacy = legacyKey(circuitName);
          this.loadedKeys.set(circuitName, legacy);
          this.hashes.set(circuitName, hashLegacyKey(legacy));
          hasLegacyKeys = true;
        } else {
          const circuitArtifacts = await this.loadArtifact(circuitName, info, base, options.fetchImpl);
          this.loadedKeys.set(circuitName, circuitArtifacts);
          this.hashes.set(circuitName, computeArtifactHash(circuitArtifacts));
        }
      }
    }
    this.manifest = manifest;
    this.verified = true;
    if (!hasLegacyKeys) this.verifyIntegrityOrThrow();
    if (options.registry) {
      await this.checkCompatibility(options.registry);
    }
  }
  /**
   * Run the registry-backed version check (ZV-113) for every manifest key
   * that declares a `circuitId`/`circuitVersion`. Keys without either are
   * skipped (no registry claim is being made about them). An unsupported
   * result does not throw here - it is recorded and re-thrown lazily from
   * `getKey()`/`assertCircuitReady()`, so a caller that never actually
   * tries to prove with that one bad circuit isn't blocked from using the
   * others in the same manifest.
   */
  async checkCompatibility(registry) {
    if (!this.manifest) return;
    for (const [circuitName, keyInfo] of Object.entries(this.manifest.keys)) {
      if (!keyInfo.circuitId || keyInfo.circuitVersion === void 0) continue;
      try {
        const result = await checkCircuitVersion(keyInfo.circuitId, keyInfo.circuitVersion, registry);
        this.compatibility.set(circuitName, result);
        if (result.warning) {
          console.warn(`[zkvote-sdk] ${result.warning}`);
        }
      } catch (err) {
        if (err instanceof UnsupportedCircuitVersionError) {
          this.unsupported.set(circuitName, err);
          console.error(`[zkvote-sdk] ${err.message}`);
        } else {
          throw err;
        }
      }
    }
  }
  /**
   * Compatibility results from the most recent loadKeys() call that
   * provided a `registry`. Includes N-1 fallback warnings so callers can
   * surface them (#953 "N-1 fallback is tested and reported to callers").
   */
  getCompatibilityReport() {
    return {
      checks: Array.from(this.compatibility.values()),
      unsupported: Array.from(this.unsupported.keys())
    };
  }
  /**
   * Throws if `circuitName` failed its registry compatibility check
   * during the most recent loadKeys(). Does nothing (including: does not
   * require that a check was ever run) if the circuit has no recorded
   * failure - callers that never passed a `registry` to loadKeys() are
   * unaffected, same as before this change.
   */
  assertCircuitReady(circuitName) {
    const failure = this.unsupported.get(circuitName);
    if (failure) {
      throw failure;
    }
  }
  /** Verify all loaded artifacts against the manifest. Returns false on mismatch. */
  async verifyKeyIntegrity() {
    try {
      this.verifyIntegrityOrThrow();
      return this.verified;
    } catch {
      this.verified = false;
      return false;
    }
  }
  /** Verify all loaded artifacts, throwing a typed error on mismatch. */
  verifyIntegrityOrThrow() {
    if (!this.manifest) throw new KeyLoadError("No key manifest has been loaded");
    if (this.loadedKeys.size === 0) throw new KeyLoadError("No key artifacts have been loaded");
    for (const [circuitName, info] of Object.entries(this.manifest.keys)) {
      const key = this.loadedKeys.get(circuitName);
      if (!key) {
        throw new KeyIntegrityError(`Key not loaded: ${circuitName}`);
      }
      if (isLegacyKey(key)) {
        const hash2 = hashLegacyKey(key);
        if (info.hash && normaliseHash(info.hash) !== hash2) {
          throw new KeyIntegrityError(`Hash mismatch for ${circuitName}`, {
            expected: normaliseHash(info.hash),
            actual: hash2
          });
        }
        continue;
      }
      const artifacts = key;
      if (artifacts.wasm.length === 0 || artifacts.zkey.length === 0) {
        throw new KeyIntegrityError(`Key artifact is empty: ${circuitName}`);
      }
      const size = computeArtifactSize(artifacts);
      if (info.size > 0 && size !== info.size) {
        throw new KeyIntegrityError(`Size mismatch for ${circuitName}`, {
          expected: info.size,
          actual: size
        });
      }
      const hash = computeArtifactHash(artifacts);
      if (info.hash && normaliseHash(info.hash) !== hash) {
        throw new KeyIntegrityError(`Hash mismatch for ${circuitName}`, {
          expected: normaliseHash(info.hash),
          actual: hash
        });
      }
    }
    this.verified = true;
  }
  /** Get decoded artifacts for a circuit. */
  getKey(circuitName) {
    const key = this.loadedKeys.get(circuitName);
    if (!key) throw new KeysNotLoadedError(`No artifacts loaded for circuit: ${circuitName}`);
    if (!this.verified) throw new KeysNotVerifiedError();
    this.assertCircuitReady(circuitName);
    return key;
  }
  /** Get the pinned verification key for a circuit. */
  getVerificationKey(circuitName = "vote") {
    return this.getKey(circuitName).vkey;
  }
  isLoaded() {
    return this.loadedKeys.size > 0;
  }
  listLoadedKeys() {
    return Array.from(this.loadedKeys.keys());
  }
  /** Discard all loaded artifacts (mainly for tests / key rotation). */
  reset() {
    this.manifest = void 0;
    this.loadedKeys.clear();
    this.hashes.clear();
    this.verified = false;
    this.compatibility.clear();
    this.unsupported.clear();
  }
  async fetchManifest(url, fetchImpl) {
    try {
      const bytes = await this.fetchBytes(url, fetchImpl);
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      if (!parsed || typeof parsed.version !== "string" || !parsed.keys || typeof parsed.keys !== "object") {
        throw new KeyIntegrityError("Malformed key manifest", { url });
      }
      return parsed;
    } catch (err) {
      if (err instanceof KeyIntegrityError) throw err;
      throw new KeyLoadError(`Failed to load key manifest: ${url}`, { cause: err });
    }
  }
  async loadArtifact(circuitName, info, base, fetchImpl) {
    if (!info.wasm || !info.zkey || !info.vkey) {
      throw new KeyLoadError(`Manifest is missing artifact references for ${circuitName}`);
    }
    const wasmBytes = await this.fetchCached(info.wasm, base, fetchImpl);
    const zkeyBytes = await this.fetchCached(info.zkey, base, fetchImpl);
    const vkeyBytes = await this.fetchCached(info.vkey, base, fetchImpl);
    let vkey;
    try {
      vkey = assertVerificationKey(JSON.parse(new TextDecoder().decode(vkeyBytes)));
    } catch (err) {
      if (err instanceof KeyIntegrityError) throw err;
      throw new KeyIntegrityError(`Malformed verification key for ${circuitName}`, { cause: err });
    }
    return { wasm: wasmBytes, zkey: zkeyBytes, vkey };
  }
  async fetchCached(ref, base, fetchImpl) {
    const url = this.resolve(ref, base);
    const cacheKey = `zkvote:artifact:${url}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;
    const bytes = await this.fetchBytes(url, fetchImpl);
    setCached(cacheKey, bytes, bytes.byteLength, { hash: void 0 });
    return bytes;
  }
  resolve(ref, base) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return ref;
    if (!base) return ref;
    if (/^https?:\/\//i.test(base)) return new URL(ref, base).toString();
    return base.replace(/\/?$/, "/") + ref.replace(/^\.?\//, "");
  }
  async fetchBytes(url, fetchImpl) {
    if (/^https?:\/\//i.test(url)) {
      const doFetch = fetchImpl ?? globalThis.fetch;
      if (typeof doFetch !== "function") {
        throw new NetworkError(`fetch is unavailable; cannot load ${url}`);
      }
      let response;
      try {
        response = await doFetch(url);
      } catch (err) {
        throw new NetworkError(`Failed to fetch ${url}`, { cause: err });
      }
      if (!response.ok) {
        throw new NetworkError(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
      }
      const bytes = await this.responseBytes(response);
      if (bytes.byteLength === 0) throw new KeyIntegrityError(`Empty artifact: ${url}`);
      return bytes;
    }
    try {
      const { readFile } = await import("fs/promises");
      const data = await readFile(url);
      if (data.byteLength === 0) throw new KeyIntegrityError(`Empty artifact: ${url}`);
      return data;
    } catch (err) {
      if (err instanceof KeyIntegrityError) throw err;
      throw new KeyLoadError(`Failed to read local artifact: ${url}`, { cause: err });
    }
  }
  /** Read a response body, tolerating test doubles that only implement json(). */
  async responseBytes(response) {
    if (typeof response.arrayBuffer === "function") {
      const buffer = await response.arrayBuffer();
      if (!buffer || buffer.byteLength === 0) throw new KeyIntegrityError("Empty response body");
      return new Uint8Array(buffer);
    }
    const json = response.json;
    if (typeof json === "function") {
      const data = await json.call(response);
      return new TextEncoder().encode(JSON.stringify(data));
    }
    throw new KeyIntegrityError("Response body is unreadable");
  }
  /**
   * Compute a manifest's content hash and, if `expected` is given, throw
   * on mismatch before a single key is loaded (#953 "offline packs carry
   * matching manifest hashes"). A manifest that declares its own
   * `manifestHash` is also self-checked, independent of `expected`.
   */
  assertManifestHash(manifest, expected) {
    const computed = this.computeManifestHash(manifest);
    if (manifest.manifestHash && manifest.manifestHash !== computed) {
      throw new Error(
        `Manifest self-reported hash ${manifest.manifestHash} does not match its computed hash ${computed} - the manifest is corrupt or was tampered with.`
      );
    }
    if (expected && expected !== computed) {
      throw new Error(
        `Manifest hash ${computed} does not match the expected hash ${expected} pinned by the caller.`
      );
    }
  }
  computeManifestHash(manifest) {
    const hash = (0, import_crypto.createHash)("sha256");
    hash.update(JSON.stringify(manifest.keys));
    return "sha256:" + hash.digest("hex");
  }
};
var registryVkCache = /* @__PURE__ */ new Map();
function registryCacheKey(circuitId, version, circuitType) {
  return `${circuitId}::${circuitType}::${version}`;
}
async function resolveRegistryVK(circuitId, version, options = {}) {
  const circuitType = options.circuitType ?? "Vote";
  const key = registryCacheKey(circuitId, version, circuitType);
  const cached = registryVkCache.get(key);
  if (cached) return cached;
  const base = (options.relayerUrl ?? "http://localhost:3001").replace(/\/$/, "");
  const url = `${base}/circuits/vk/${encodeURIComponent(circuitId)}/${version}?type=${circuitType.toLowerCase()}`;
  const response = await (options.fetchFn ?? fetch)(url);
  if (response.status === 410 || response.status === 409) {
    invalidateRegistryVK(circuitId, circuitType);
    throw new Error(`Stale VK for ${circuitId} v${version}`);
  }
  if (!response.ok) {
    throw new Error(`Failed to resolve registry VK: HTTP ${response.status}`);
  }
  const data = await response.json();
  const entry = {
    circuitId,
    circuitType,
    version: data.version ?? version,
    vk: data.vk,
    hash: data.hash ?? "",
    numPublicSignals: data.numPublicSignals ?? 0,
    currentVersion: data.currentVersion ?? data.version ?? version
  };
  if (data.hashScheme === "registry-v1") {
    const canonical = (0, import_crypto.createHash)("sha256").update(JSON.stringify({
      circuitId,
      circuitType,
      version: entry.version,
      vk: entry.vk,
      numPublicSignals: entry.numPublicSignals
    })).digest("hex");
    if (entry.hash !== canonical) {
      throw new Error(`VK hash mismatch for ${circuitId} v${version}: registry response is not authoritative`);
    }
  }
  registryVkCache.set(key, entry);
  return entry;
}
function invalidateRegistryVK(circuitId, circuitType = "Vote", version) {
  if (!circuitId) {
    registryVkCache.clear();
    return;
  }
  if (version !== void 0) {
    registryVkCache.delete(registryCacheKey(circuitId, version, circuitType));
    return;
  }
  for (const key of Array.from(registryVkCache.keys())) {
    if (key.startsWith(`${circuitId}::`)) registryVkCache.delete(key);
  }
}
var keyManager = new KeyManager();
async function loadKeys(options) {
  return keyManager.loadKeys(options);
}
async function verifyKeyIntegrity() {
  return keyManager.verifyKeyIntegrity();
}
function verifyKeyIntegrityOrThrow() {
  keyManager.verifyIntegrityOrThrow();
}
function getKey(circuitName) {
  return keyManager.getKey(circuitName);
}
function getVerificationKey(circuitName = "vote") {
  return keyManager.getVerificationKey(circuitName);
}
function areKeysLoaded() {
  return keyManager.isLoaded();
}
function getCompatibilityReport() {
  return keyManager.getCompatibilityReport();
}
function assertCircuitReady(circuitName) {
  keyManager.assertCircuitReady(circuitName);
}
function listLoadedKeys() {
  return keyManager.listLoadedKeys();
}
function resetKeys() {
  keyManager.reset();
}

// node_modules/ffjavascript/src/scalar.js
var hexLen = [0, 1, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4];
function fromString(s, radix) {
  if (!radix || radix == 10) {
    return BigInt(s);
  } else if (radix == 16) {
    if (s.slice(0, 2) == "0x") {
      return BigInt(s);
    } else {
      return BigInt("0x" + s);
    }
  }
}
var e = fromString;
function bitLength(a) {
  const aS = a.toString(16);
  return (aS.length - 1) * 4 + hexLen[parseInt(aS[0], 16)];
}
function isZero(a) {
  return !a;
}
function shiftRight(a, n) {
  return BigInt(a) >> BigInt(n);
}
function isOdd(a) {
  return (BigInt(a) & BigInt(1)) == BigInt(1);
}
function bits(n) {
  let E = BigInt(n);
  const res = [];
  while (E) {
    if (E & BigInt(1)) {
      res.push(1);
    } else {
      res.push(0);
    }
    E = E >> BigInt(1);
  }
  return res;
}
function toNumber(s) {
  if (s > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Number too big");
  }
  return Number(s);
}
function sub(a, b) {
  return BigInt(a) - BigInt(b);
}
function pow(a, b) {
  return BigInt(a) ** BigInt(b);
}
function div(a, b) {
  return BigInt(a) / BigInt(b);
}
function mod(a, b) {
  return BigInt(a) % BigInt(b);
}
function eq(a, b) {
  return BigInt(a) == BigInt(b);
}
function band(a, b) {
  return BigInt(a) & BigInt(b);
}
function toRprLE(buff, o, e2, n8) {
  const s = "0000000" + e2.toString(16);
  const v = new Uint32Array(buff.buffer, buff.byteOffset + o, n8 / 4);
  const l = ((s.length - 7) * 4 - 1 >> 5) + 1;
  for (let i = 0; i < l; i++) v[i] = parseInt(s.substring(s.length - 8 * i - 8, s.length - 8 * i), 16);
  for (let i = l; i < v.length; i++) v[i] = 0;
  for (let i = v.length * 4; i < n8; i++) buff[i] = toNumber(band(shiftRight(e2, i * 8), 255));
}
function toRprBE(buff, o, e2, n8) {
  const s = "0000000" + e2.toString(16);
  const v = new DataView(buff.buffer, buff.byteOffset + o, n8);
  const l = ((s.length - 7) * 4 - 1 >> 5) + 1;
  for (let i = 0; i < l; i++) v.setUint32(n8 - i * 4 - 4, parseInt(s.substring(s.length - 8 * i - 8, s.length - 8 * i), 16), false);
  for (let i = 0; i < n8 / 4 - l; i++) v[i] = 0;
}
function fromRprLE(buff, o, n8) {
  n8 = n8 || buff.byteLength;
  o = o || 0;
  const v = new Uint32Array(buff.buffer, buff.byteOffset + o, n8 / 4);
  const a = new Array(n8 / 4);
  v.forEach((ch, i) => a[a.length - i - 1] = ch.toString(16).padStart(8, "0"));
  return fromString(a.join(""), 16);
}
function fromRprBE(buff, o, n8) {
  n8 = n8 || buff.byteLength;
  o = o || 0;
  const v = new DataView(buff.buffer, buff.byteOffset + o, n8);
  const a = new Array(n8 / 4);
  for (let i = 0; i < n8 / 4; i++) {
    a[i] = v.getUint32(i * 4, false).toString(16).padStart(8, "0");
  }
  return fromString(a.join(""), 16);
}
var zero = e(0);
var one = e(1);

// node_modules/ffjavascript/src/polfield.js
var _revTable = [];
for (let i = 0; i < 256; i++) {
  _revTable[i] = _revSlow(i, 8);
}
function _revSlow(idx, bits2) {
  let res = 0;
  let a = idx;
  for (let i = 0; i < bits2; i++) {
    res <<= 1;
    res = res | a & 1;
    a >>= 1;
  }
  return res;
}

// node_modules/ffjavascript/src/futils.js
function exp(F, base, e2) {
  if (isZero(e2)) return F.one;
  const n = bits(e2);
  if (n.length == 0) return F.one;
  let res = base;
  for (let i = n.length - 2; i >= 0; i--) {
    res = F.square(res);
    if (n[i]) {
      res = F.mul(res, base);
    }
  }
  return res;
}

// node_modules/ffjavascript/src/fsqrt.js
function buildSqrt(F) {
  if (F.m % 2 == 1) {
    if (eq(mod(F.p, 4), 1)) {
      if (eq(mod(F.p, 8), 1)) {
        if (eq(mod(F.p, 16), 1)) {
          alg5_tonelliShanks(F);
        } else if (eq(mod(F.p, 16), 9)) {
          alg4_kong(F);
        } else {
          throw new Error("Field withot sqrt");
        }
      } else if (eq(mod(F.p, 8), 5)) {
        alg3_atkin(F);
      } else {
        throw new Error("Field withot sqrt");
      }
    } else if (eq(mod(F.p, 4), 3)) {
      alg2_shanks(F);
    }
  } else {
    const pm2mod4 = mod(pow(F.p, F.m / 2), 4);
    if (pm2mod4 == 1) {
      alg10_adj(F);
    } else if (pm2mod4 == 3) {
      alg9_adj(F);
    } else {
      alg8_complex(F);
    }
  }
}
function alg5_tonelliShanks(F) {
  F.sqrt_q = pow(F.p, F.m);
  F.sqrt_s = 0;
  F.sqrt_t = sub(F.sqrt_q, 1);
  while (!isOdd(F.sqrt_t)) {
    F.sqrt_s = F.sqrt_s + 1;
    F.sqrt_t = div(F.sqrt_t, 2);
  }
  let c0 = F.one;
  while (F.eq(c0, F.one)) {
    const c = F.random();
    F.sqrt_z = F.pow(c, F.sqrt_t);
    c0 = F.pow(F.sqrt_z, 2 ** (F.sqrt_s - 1));
  }
  F.sqrt_tm1d2 = div(sub(F.sqrt_t, 1), 2);
  F.sqrt = function(a) {
    const F2 = this;
    if (F2.isZero(a)) return F2.zero;
    let w = F2.pow(a, F2.sqrt_tm1d2);
    const a0 = F2.pow(F2.mul(F2.square(w), a), 2 ** (F2.sqrt_s - 1));
    if (F2.eq(a0, F2.negone)) return null;
    let v = F2.sqrt_s;
    let x = F2.mul(a, w);
    let b = F2.mul(x, w);
    let z = F2.sqrt_z;
    while (!F2.eq(b, F2.one)) {
      let b2k = F2.square(b);
      let k = 1;
      while (!F2.eq(b2k, F2.one)) {
        b2k = F2.square(b2k);
        k++;
      }
      w = z;
      for (let i = 0; i < v - k - 1; i++) {
        w = F2.square(w);
      }
      z = F2.square(w);
      b = F2.mul(b, z);
      x = F2.mul(x, w);
      v = k;
    }
    return F2.geq(x, F2.zero) ? x : F2.neg(x);
  };
}
function alg4_kong(F) {
  F.sqrt = function() {
    throw new Error("Sqrt alg 4 not implemented");
  };
}
function alg3_atkin(F) {
  F.sqrt = function() {
    throw new Error("Sqrt alg 3 not implemented");
  };
}
function alg2_shanks(F) {
  F.sqrt_q = pow(F.p, F.m);
  F.sqrt_e1 = div(sub(F.sqrt_q, 3), 4);
  F.sqrt = function(a) {
    if (this.isZero(a)) return this.zero;
    const a1 = this.pow(a, this.sqrt_e1);
    const a0 = this.mul(this.square(a1), a);
    if (this.eq(a0, this.negone)) return null;
    const x = this.mul(a1, a);
    return F.geq(x, F.zero) ? x : F.neg(x);
  };
}
function alg10_adj(F) {
  F.sqrt = function() {
    throw new Error("Sqrt alg 10 not implemented");
  };
}
function alg9_adj(F) {
  F.sqrt_q = pow(F.p, F.m / 2);
  F.sqrt_e34 = div(sub(F.sqrt_q, 3), 4);
  F.sqrt_e12 = div(sub(F.sqrt_q, 1), 2);
  F.frobenius = function(n, x) {
    if (n % 2 == 1) {
      return F.conjugate(x);
    } else {
      return x;
    }
  };
  F.sqrt = function(a) {
    const F2 = this;
    const a1 = F2.pow(a, F2.sqrt_e34);
    const alfa = F2.mul(F2.square(a1), a);
    const a0 = F2.mul(F2.frobenius(1, alfa), alfa);
    if (F2.eq(a0, F2.negone)) return null;
    const x0 = F2.mul(a1, a);
    let x;
    if (F2.eq(alfa, F2.negone)) {
      x = F2.mul(x0, [F2.F.zero, F2.F.one]);
    } else {
      const b = F2.pow(F2.add(F2.one, alfa), F2.sqrt_e12);
      x = F2.mul(b, x0);
    }
    return F2.geq(x, F2.zero) ? x : F2.neg(x);
  };
}
function alg8_complex(F) {
  F.sqrt = function() {
    throw new Error("Sqrt alg 8 not implemented");
  };
}

// node_modules/ffjavascript/src/random.js
var import_crypto2 = __toESM(require("crypto"), 1);
function getRandomBytes(n) {
  let array = new Uint8Array(n);
  if (process.browser) {
    if (typeof globalThis.crypto !== "undefined") {
      globalThis.crypto.getRandomValues(array);
    } else {
      for (let i = 0; i < n; i++) {
        array[i] = Math.random() * 4294967296 >>> 0;
      }
    }
  } else {
    import_crypto2.default.randomFillSync(array);
  }
  return array;
}

// node_modules/ffjavascript/src/fft.js
var FFT = class {
  constructor(G, F, opMulGF) {
    this.F = F;
    this.G = G;
    this.opMulGF = opMulGF;
    let rem = F.sqrt_t || F.t;
    let s = F.sqrt_s || F.s;
    let nqr = F.one;
    while (F.eq(F.pow(nqr, F.half), F.one)) nqr = F.add(nqr, F.one);
    this.w = new Array(s + 1);
    this.wi = new Array(s + 1);
    this.w[s] = this.F.pow(nqr, rem);
    this.wi[s] = this.F.inv(this.w[s]);
    let n = s - 1;
    while (n >= 0) {
      this.w[n] = this.F.square(this.w[n + 1]);
      this.wi[n] = this.F.square(this.wi[n + 1]);
      n--;
    }
    this.roots = [];
    this._setRoots(Math.min(s, 15));
  }
  _setRoots(n) {
    for (let i = n; i >= 0 && !this.roots[i]; i--) {
      let r = this.F.one;
      const nroots = 1 << i;
      const rootsi = new Array(nroots);
      for (let j = 0; j < nroots; j++) {
        rootsi[j] = r;
        r = this.F.mul(r, this.w[i]);
      }
      this.roots[i] = rootsi;
    }
  }
  fft(p) {
    if (p.length <= 1) return p;
    const bits2 = log2(p.length - 1) + 1;
    this._setRoots(bits2);
    const m = 1 << bits2;
    if (p.length != m) {
      throw new Error("Size must be multiple of 2");
    }
    const res = __fft(this, p, bits2, 0, 1);
    return res;
  }
  ifft(p) {
    if (p.length <= 1) return p;
    const bits2 = log2(p.length - 1) + 1;
    this._setRoots(bits2);
    const m = 1 << bits2;
    if (p.length != m) {
      throw new Error("Size must be multiple of 2");
    }
    const res = __fft(this, p, bits2, 0, 1);
    const twoinvm = this.F.inv(this.F.mulScalar(this.F.one, m));
    const resn = new Array(m);
    for (let i = 0; i < m; i++) {
      resn[i] = this.opMulGF(res[(m - i) % m], twoinvm);
    }
    return resn;
  }
};
function log2(V) {
  return ((V & 4294901760) !== 0 ? (V &= 4294901760, 16) : 0) | ((V & 4278255360) !== 0 ? (V &= 4278255360, 8) : 0) | ((V & 4042322160) !== 0 ? (V &= 4042322160, 4) : 0) | ((V & 3435973836) !== 0 ? (V &= 3435973836, 2) : 0) | (V & 2863311530) !== 0;
}
function __fft(PF, pall, bits2, offset, step) {
  const n = 1 << bits2;
  if (n == 1) {
    return [pall[offset]];
  } else if (n == 2) {
    return [
      PF.G.add(pall[offset], pall[offset + step]),
      PF.G.sub(pall[offset], pall[offset + step])
    ];
  }
  const ndiv2 = n >> 1;
  const p1 = __fft(PF, pall, bits2 - 1, offset, step * 2);
  const p2 = __fft(PF, pall, bits2 - 1, offset + step, step * 2);
  const out = new Array(n);
  for (let i = 0; i < ndiv2; i++) {
    out[i] = PF.G.add(p1[i], PF.opMulGF(p2[i], PF.roots[bits2][i]));
    out[i + ndiv2] = PF.G.sub(p1[i], PF.opMulGF(p2[i], PF.roots[bits2][i]));
  }
  return out;
}

// node_modules/ffjavascript/src/f1field.js
var ZqField = class {
  constructor(p) {
    this.type = "F1";
    this.one = BigInt(1);
    this.zero = BigInt(0);
    this.p = BigInt(p);
    this.m = 1;
    this.negone = this.p - this.one;
    this.two = BigInt(2);
    this.half = this.p >> this.one;
    this.bitLength = bitLength(this.p);
    this.mask = (this.one << BigInt(this.bitLength)) - this.one;
    this.n64 = Math.floor((this.bitLength - 1) / 64) + 1;
    this.n32 = this.n64 * 2;
    this.n8 = this.n64 * 8;
    this.R = this.e(this.one << BigInt(this.n64 * 64));
    this.Ri = this.inv(this.R);
    const e2 = this.negone >> this.one;
    this.nqr = this.two;
    let r = this.pow(this.nqr, e2);
    while (!this.eq(r, this.negone)) {
      this.nqr = this.nqr + this.one;
      r = this.pow(this.nqr, e2);
    }
    this.s = 0;
    this.t = this.negone;
    while ((this.t & this.one) == this.zero) {
      this.s = this.s + 1;
      this.t = this.t >> this.one;
    }
    this.nqr_to_t = this.pow(this.nqr, this.t);
    buildSqrt(this);
    this.FFT = new FFT(this, this, this.mul.bind(this));
    this.fft = this.FFT.fft.bind(this.FFT);
    this.ifft = this.FFT.ifft.bind(this.FFT);
    this.w = this.FFT.w;
    this.wi = this.FFT.wi;
    this.shift = this.square(this.nqr);
    this.k = this.exp(this.nqr, 2 ** this.s);
  }
  e(a, b) {
    let res;
    if (!b) {
      res = BigInt(a);
    } else if (b == 16) {
      res = BigInt("0x" + a);
    }
    if (res < 0) {
      let nres = -res;
      if (nres >= this.p) nres = nres % this.p;
      return this.p - nres;
    } else {
      return res >= this.p ? res % this.p : res;
    }
  }
  add(a, b) {
    const res = a + b;
    return res >= this.p ? res - this.p : res;
  }
  sub(a, b) {
    return a >= b ? a - b : this.p - b + a;
  }
  neg(a) {
    return a ? this.p - a : a;
  }
  mul(a, b) {
    return a * b % this.p;
  }
  mulScalar(base, s) {
    return base * this.e(s) % this.p;
  }
  square(a) {
    return a * a % this.p;
  }
  eq(a, b) {
    return a == b;
  }
  neq(a, b) {
    return a != b;
  }
  lt(a, b) {
    const aa = a > this.half ? a - this.p : a;
    const bb = b > this.half ? b - this.p : b;
    return aa < bb;
  }
  gt(a, b) {
    const aa = a > this.half ? a - this.p : a;
    const bb = b > this.half ? b - this.p : b;
    return aa > bb;
  }
  leq(a, b) {
    const aa = a > this.half ? a - this.p : a;
    const bb = b > this.half ? b - this.p : b;
    return aa <= bb;
  }
  geq(a, b) {
    const aa = a > this.half ? a - this.p : a;
    const bb = b > this.half ? b - this.p : b;
    return aa >= bb;
  }
  div(a, b) {
    return this.mul(a, this.inv(b));
  }
  idiv(a, b) {
    if (!b) throw new Error("Division by zero");
    return a / b;
  }
  inv(a) {
    if (!a) throw new Error("Division by zero");
    let t = this.zero;
    let r = this.p;
    let newt = this.one;
    let newr = a % this.p;
    while (newr) {
      let q = r / newr;
      [t, newt] = [newt, t - q * newt];
      [r, newr] = [newr, r - q * newr];
    }
    if (t < this.zero) t += this.p;
    return t;
  }
  mod(a, b) {
    return a % b;
  }
  pow(b, e2) {
    return exp(this, b, e2);
  }
  exp(b, e2) {
    return exp(this, b, e2);
  }
  band(a, b) {
    const res = a & b & this.mask;
    return res >= this.p ? res - this.p : res;
  }
  bor(a, b) {
    const res = (a | b) & this.mask;
    return res >= this.p ? res - this.p : res;
  }
  bxor(a, b) {
    const res = (a ^ b) & this.mask;
    return res >= this.p ? res - this.p : res;
  }
  bnot(a) {
    const res = a ^ this.mask;
    return res >= this.p ? res - this.p : res;
  }
  shl(a, b) {
    if (Number(b) < this.bitLength) {
      const res = a << b & this.mask;
      return res >= this.p ? res - this.p : res;
    } else {
      const nb = this.p - b;
      if (Number(nb) < this.bitLength) {
        return a >> nb;
      } else {
        return this.zero;
      }
    }
  }
  shr(a, b) {
    if (Number(b) < this.bitLength) {
      return a >> b;
    } else {
      const nb = this.p - b;
      if (Number(nb) < this.bitLength) {
        const res = a << nb & this.mask;
        return res >= this.p ? res - this.p : res;
      } else {
        return 0;
      }
    }
  }
  land(a, b) {
    return a && b ? this.one : this.zero;
  }
  lor(a, b) {
    return a || b ? this.one : this.zero;
  }
  lnot(a) {
    return a ? this.zero : this.one;
  }
  sqrt_old(n) {
    if (n == this.zero) return this.zero;
    const res = this.pow(n, this.negone >> this.one);
    if (res != this.one) return null;
    let m = this.s;
    let c = this.nqr_to_t;
    let t = this.pow(n, this.t);
    let r = this.pow(n, this.add(this.t, this.one) >> this.one);
    while (t != this.one) {
      let sq = this.square(t);
      let i = 1;
      while (sq != this.one) {
        i++;
        sq = this.square(sq);
      }
      let b = c;
      for (let j = 0; j < m - i - 1; j++) b = this.square(b);
      m = i;
      c = this.square(b);
      t = this.mul(t, c);
      r = this.mul(r, b);
    }
    if (r > this.p >> this.one) {
      r = this.neg(r);
    }
    return r;
  }
  normalize(a, b) {
    a = BigInt(a, b);
    if (a < 0) {
      let na = -a;
      if (na >= this.p) na = na % this.p;
      return this.p - na;
    } else {
      return a >= this.p ? a % this.p : a;
    }
  }
  random() {
    const nBytes = this.bitLength * 2 / 8;
    let res = this.zero;
    for (let i = 0; i < nBytes; i++) {
      res = (res << BigInt(8)) + BigInt(getRandomBytes(1)[0]);
    }
    return res % this.p;
  }
  toString(a, base) {
    base = base || 10;
    let vs;
    if (a > this.half && base == 10) {
      const v = this.p - a;
      vs = "-" + v.toString(base);
    } else {
      vs = a.toString(base);
    }
    return vs;
  }
  isZero(a) {
    return a == this.zero;
  }
  fromRng(rng) {
    let v;
    do {
      v = this.zero;
      for (let i = 0; i < this.n64; i++) {
        v += rng.nextU64() << BigInt(64 * i);
      }
      v &= this.mask;
    } while (v >= this.p);
    v = v * this.Ri % this.p;
    return v;
  }
  fft(a) {
    return this.FFT.fft(a);
  }
  ifft(a) {
    return this.FFT.ifft(a);
  }
  // Returns a buffer with Little Endian Representation
  toRprLE(buff, o, e2) {
    toRprLE(buff, o, e2, this.n64 * 8);
  }
  // Returns a buffer with Big Endian Representation
  toRprBE(buff, o, e2) {
    toRprBE(buff, o, e2, this.n64 * 8);
  }
  // Returns a buffer with Big Endian Montgomery Representation
  toRprBEM(buff, o, e2) {
    return this.toRprBE(buff, o, this.mul(this.R, e2));
  }
  toRprLEM(buff, o, e2) {
    return this.toRprLE(buff, o, this.mul(this.R, e2));
  }
  // Pases a buffer with Little Endian Representation
  fromRprLE(buff, o) {
    return fromRprLE(buff, o, this.n8);
  }
  // Pases a buffer with Big Endian Representation
  fromRprBE(buff, o) {
    return fromRprBE(buff, o, this.n8);
  }
  fromRprLEM(buff, o) {
    return this.mul(this.fromRprLE(buff, o), this.Ri);
  }
  fromRprBEM(buff, o) {
    return this.mul(this.fromRprBE(buff, o), this.Ri);
  }
  toObject(a) {
    return a;
  }
};

// node_modules/ffjavascript/src/bn128.js
var import_wasmcurves = __toESM(require_wasmcurves(), 1);

// node_modules/ffjavascript/src/utils.js
var _revTable2 = [];
for (let i = 0; i < 256; i++) {
  _revTable2[i] = _revSlow2(i, 8);
}
function _revSlow2(idx, bits2) {
  let res = 0;
  let a = idx;
  for (let i = 0; i < bits2; i++) {
    res <<= 1;
    res = res | a & 1;
    a >>= 1;
  }
  return res;
}

// node_modules/ffjavascript/src/bigbuffer.js
var PAGE_SIZE = 1 << 30;

// node_modules/ffjavascript/src/threadman_thread.js
function thread(self) {
  const MAXMEM = 32767;
  let instance;
  let memory;
  if (self) {
    self.onmessage = function(e2) {
      let data;
      if (e2.data) {
        data = e2.data;
      } else {
        data = e2;
      }
      if (data[0].cmd == "INIT") {
        init(data[0]).then(function() {
          self.postMessage(data.result);
        });
      } else if (data[0].cmd == "TERMINATE") {
        self.close();
      } else {
        const res = runTask(data);
        self.postMessage(res);
      }
    };
  }
  async function init(data) {
    const code = new Uint8Array(data.code);
    const wasmModule = await WebAssembly.compile(code);
    memory = new WebAssembly.Memory({ initial: data.init, maximum: MAXMEM });
    instance = await WebAssembly.instantiate(wasmModule, {
      env: {
        "memory": memory
      }
    });
  }
  function alloc(length) {
    const u322 = new Uint32Array(memory.buffer, 0, 1);
    while (u322[0] & 3) u322[0]++;
    const res = u322[0];
    u322[0] += length;
    if (u322[0] + length > memory.buffer.byteLength) {
      const currentPages = memory.buffer.byteLength / 65536;
      let requiredPages = Math.floor((u322[0] + length) / 65536) + 1;
      if (requiredPages > MAXMEM) requiredPages = MAXMEM;
      memory.grow(requiredPages - currentPages);
    }
    return res;
  }
  function allocBuffer(buffer) {
    const p = alloc(buffer.byteLength);
    setBuffer(p, buffer);
    return p;
  }
  function getBuffer(pointer, length) {
    const u8 = new Uint8Array(memory.buffer);
    return new Uint8Array(u8.buffer, u8.byteOffset + pointer, length);
  }
  function setBuffer(pointer, buffer) {
    const u8 = new Uint8Array(memory.buffer);
    u8.set(new Uint8Array(buffer), pointer);
  }
  function runTask(task) {
    if (task[0].cmd == "INIT") {
      return init(task[0]);
    }
    const ctx = {
      vars: [],
      out: []
    };
    const u32a = new Uint32Array(memory.buffer, 0, 1);
    const oldAlloc = u32a[0];
    for (let i = 0; i < task.length; i++) {
      switch (task[i].cmd) {
        case "ALLOCSET":
          ctx.vars[task[i].var] = allocBuffer(task[i].buff);
          break;
        case "ALLOC":
          ctx.vars[task[i].var] = alloc(task[i].len);
          break;
        case "SET":
          setBuffer(ctx.vars[task[i].var], task[i].buff);
          break;
        case "CALL": {
          const params = [];
          for (let j = 0; j < task[i].params.length; j++) {
            const p = task[i].params[j];
            if (typeof p.var !== "undefined") {
              params.push(ctx.vars[p.var] + (p.offset || 0));
            } else if (typeof p.val != "undefined") {
              params.push(p.val);
            }
          }
          instance.exports[task[i].fnName](...params);
          break;
        }
        case "GET":
          ctx.out[task[i].out] = getBuffer(ctx.vars[task[i].var], task[i].len).slice();
          break;
        default:
          throw new Error("Invalid cmd");
      }
    }
    const u32b = new Uint32Array(memory.buffer, 0, 1);
    u32b[0] = oldAlloc;
    return ctx.out;
  }
  return runTask;
}

// node_modules/ffjavascript/src/threadman.js
var import_web_worker = __toESM(require_node(), 1);
var workerSource;
var threadStr = `(${thread.toString()})(self)`;
if (process.browser) {
  if (globalThis?.Blob) {
    const threadBytes = new TextEncoder().encode(threadStr);
    const workerBlob = new Blob([threadBytes], { type: "application/javascript" });
    workerSource = URL.createObjectURL(workerBlob);
  } else {
    workerSource = "data:application/javascript;base64," + globalThis.btoa(threadStr);
  }
} else {
  workerSource = "data:application/javascript;base64," + Buffer.from(threadStr).toString("base64");
}

// node_modules/ffjavascript/src/bn128.js
globalThis.curve_bn128 = null;

// node_modules/ffjavascript/src/bls12381.js
var import_wasmcurves2 = __toESM(require_wasmcurves(), 1);
globalThis.curve_bls12381 = null;

// node_modules/ffjavascript/src/curves.js
var bls12381r = e("73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001", 16);
var bn128r = e("21888242871839275222246405745257275088548364400416034343698204186575808495617");
var bls12381q = e("1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaab", 16);
var bn128q = e("21888242871839275222246405745257275088696311157297823662689037894645226208583");

// src/derive.ts
var BN254_FIELD_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
var DOMAIN_TAGS = {
  IDENTITY_COMMITMENT: 19666041591797403834655481403982443037438503980743793537655983658411276515161n,
  NULLIFIER: 15875618264936328662514354283090664831903677874359830537814606507517493341372n,
  TRAPDOOR: 20258770661040428916679906959497048183114913181202886496643573808026992484n,
  CLAIM: 427020085613n
};
var FIELD = new ZqField("0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001");
var N_ROUNDS_F = 8;
var N_ROUNDS_P = [56, 57, 56, 60, 60, 63, 64, 63, 60, 66, 60, 65, 70, 60, 64, 68];
var ROUND_CONSTANTS = [
  [0x09c46e9ec68e9bd4fe1faaba294cba38a71aa177534cdd1b6c7dc0dbd0abd7a7n, 0x0c0356530896eec42a97ed937f3135cfc5142b3ae405b8343c1d83ffa604cb81n, 0x1e28a1d935698ad1142e51182bb54cf4a00ea5aabd6268bd317ea977cc154a30n, 0x27af2d831a9d2748080965db30e298e40e5757c3e008db964cf9e2b12b91251fn, 0x1e6f11ce60fc8f513a6a3cfe16ae175a41291462f214cd0879aaf43545b74e03n, 0x2a67384d3bbd5e438541819cb681f0be04462ed14c3613d8f719206268d142d3n, 0x0b66fdf356093a611609f8e12fbfecf0b985e381f025188936408f5d5c9f45d0n, 0x012ee3ec1e78d470830c61093c2ade370b26c83cc5cebeeddaa6852dbdb09e21n, 0x0252ba5f6760bfbdfd88f67f8175e3fd6cd1c431b099b6bb2d108e7b445bb1b9n, 0x179474cceca5ff676c6bec3cef54296354391a8935ff71d6ef5aeaad7ca932f1n, 0x2c24261379a51bfa9228ff4a503fd4ed9c1f974a264969b37e1a2589bbed2b91n, 0x1cc1d7b62692e63eac2f288bd0695b43c2f63f5001fc0fc553e66c0551801b05n, 0x255059301aada98bb2ed55f852979e9600784dbf17fbacd05d9eff5fd9c91b56n, 0x28437be3ac1cb2e479e1f5c0eccd32b3aea24234970a8193b11c29ce7e59efd9n, 0x28216a442f2e1f711ca4fa6b53766eb118548da8fb4f78d4338762c37f5f2043n, 0x2c1f47cd17fa5adf1f39f4e7056dd03feee1efce03094581131f2377323482c9n, 0x07abad02b7a5ebc48632bcc9356ceb7dd9dafca276638a63646b8566a621afc9n, 0x0230264601ffdf29275b33ffaab51dfe9429f90880a69cd137da0c4d15f96c3cn, 0x1bc973054e51d905a0f168656497ca40a864414557ee289e717e5d66899aa0a9n, 0x2e1c22f964435008206c3157e86341edd249aff5c2d8421f2a6b22288f0a67fcn, 0x1224f38df67c5378121c1d5f461bbc509e8ea1598e46c9f7a70452bc2bba86b8n, 0x02e4e69d8ba59e519280b4bd9ed0068fd7bfe8cd9dfeda1969d2989186cde20en, 0x1f1eccc34aaba0137f5df81fc04ff3ee4f19ee364e653f076d47e9735d98018en, 0x1672ad3d709a353974266c3039a9a7311424448032cd1819eacb8a4d4284f582n, 0x283e3fdc2c6e420c56f44af5192b4ae9cda6961f284d24991d2ed602df8c8fc7n, 0x1c2a3d120c550ecfd0db0957170fa013683751f8fdff59d6614fbd69ff394bccn, 0x216f84877aac6172f7897a7323456efe143a9a43773ea6f296cb6b8177653fbdn, 0x2c0d272becf2a75764ba7e8e3e28d12bceaa47ea61ca59a411a1f51552f94788n, 0x16e34299865c0e28484ee7a74c454e9f170a5480abe0508fcb4a6c3d89546f43n, 0x175ceba599e96f5b375a232a6fb9cc71772047765802290f48cd939755488fc5n, 0x0c7594440dc48c16fead9e1758b028066aa410bfbc354f54d8c5ffbb44a1ee32n, 0x1a3c29bc39f21bb5c466db7d7eb6fd8f760e20013ccf912c92479882d919fd8dn, 0x0ccfdd906f3426e5c0986ea049b253400855d349074f5a6695c8eeabcd22e68fn, 0x14f6bc81d9f186f62bdb475ce6c9411866a7a8a3fd065b3ce0e699b67dd9e796n, 0x0962b82789fb3d129702ca70b2f6c5aacc099810c9c495c888edeb7386b97052n, 0x1a880af7074d18b3bf20c79de25127bc13284ab01ef02575afef0c8f6a31a86dn, 0x10cba18419a6a332cd5e77f0211c154b20af2924fc20ff3f4c3012bb7ae9311bn, 0x057e62a9a8f89b3ebdc76ba63a9eaca8fa27b7319cae3406756a2849f302f10dn, 0x287c971de91dc0abd44adf5384b4988cb961303bbf65cff5afa0413b44280ceen, 0x21df3388af1687bbb3bca9da0cca908f1e562bc46d4aba4e6f7f7960e306891dn, 0x1be5c887d25bce703e25cc974d0934cd789df8f70b498fd83eff8b560e1682b3n, 0x268da36f76e568fb68117175cea2cd0dd2cb5d42fda5acea48d59c2706a0d5c1n, 0x0e17ab091f6eae50c609beaf5510ececc5d8bb74135ebd05bd06460cc26a5ed6n, 0x04d727e728ffa0a67aee535ab074a43091ef62d8cf83d270040f5caa1f62af40n, 0x0ddbd7bf9c29341581b549762bc022ed33702ac10f1bfd862b15417d7e39ca6en, 0x2790eb3351621752768162e82989c6c234f5b0d1d3af9b588a29c49c8789654bn, 0x1e457c601a63b73e4471950193d8a570395f3d9ab8b2fd0984b764206142f9e9n, 0x21ae64301dca9625638d6ab2bbe7135ffa90ecd0c43ff91fc4c686fc46e091b0n, 0x0379f63c8ce3468d4da293166f494928854be9e3432e09555858534eed8d350bn, 0x002d56420359d0266a744a080809e054ca0e4921a46686ac8c9f58a324c35049n, 0x123158e5965b5d9b1d68b3cd32e10bbeda8d62459e21f4090fc2c5af963515a6n, 0x0be29fc40847a941661d14bbf6cbe0420fbb2b6f52836d4e60c80eb49cad9ec1n, 0x1ac96991dec2bb0557716142015a453c36db9d859cad5f9a233802f24fdf4c1an, 0x1596443f763dbcc25f4964fc61d23b3e5e12c9fa97f18a9251ca3355bcb0627en, 0x12e0bcd3654bdfa76b2861d4ec3aeae0f1857d9f17e715aed6d049eae3ba3212n, 0x0fc92b4f1bbea82b9ea73d4af9af2a50ceabac7f37154b1904e6c76c7cf964ban, 0x1f9c0b1610446442d6f2e592a8013f40b14f7c7722236f4f9c7e965233872762n, 0x0ebd74244ae72675f8cde06157a782f4050d914da38b4c058d159f643dbbf4d3n, 0x2cb7f0ed39e16e9f69a9fafd4ab951c03b0671e97346ee397a839839dccfc6d1n, 0x1a9d6e2ecff022cc5605443ee41bab20ce761d0514ce526690c72bca7352d9bfn, 0x2a115439607f335a5ea83c3bc44a9331d0c13326a9a7ba3087da182d648ec72fn, 0x23f9b6529b5d040d15b8fa7aee3e3410e738b56305cd44f29535c115c5a4c060n, 0x05872c16db0f72a2249ac6ba484bb9c3a3ce97c16d58b68b260eb939f0e6e8a7n, 0x1300bdee08bb7824ca20fb80118075f40219b6151d55b5c52b624a7cdeddf6a7n, 0x19b9b63d2f108e17e63817863a8f6c288d7ad29916d98cb1072e4e7b7d52b376n, 0x015bee1357e3c015b5bda237668522f613d1c88726b5ec4224a20128481b4f7fn, 0x2953736e94bb6b9f1b9707a4f1615e4efe1e1ce4bab218cbea92c785b128ffd1n, 0x0b069353ba091618862f806180c0385f851b98d372b45f544ce7266ed6608dfcn, 0x304f74d461ccc13115e4e0bcfb93817e55aeb7eb9306b64e4f588ac97d81f429n, 0x15bbf146ce9bca09e8a33f5e77dfe4f5aad2a164a4617a4cb8ee5415cde913fcn, 0x0ab4dfe0c2742cde44901031487964ed9b8f4b850405c10ca9ff23859572c8c6n, 0x0e32db320a044e3197f45f7649a19675ef5eedfea546dea9251de39f9639779an, 0x0a1756aa1f378ca4b27635a78b6888e66797733a82774896a3078efa516da016n, 0x044c4a33b10f693447fd17177f952ef895e61d328f85efa94254d6a2a25d93efn, 0x2ed3611b725b8a70be655b537f66f700fe0879d79a496891d37b07b5466c4b8bn, 0x1f9ba4e8bab7ce42c8ecc3d722aa2e0eadfdeb9cfdd347b5d8339ea7120858aan, 0x1b233043052e8c288f7ee907a84e518aa38e82ac4502066db74056f865c5d3dan, 0x2431e1cc164bb8d074031ab72bd55b4c902053bfc0f14db0ca2f97b020875954n, 0x082f934c91f5aac330cd6953a0a7db45a13e322097583319a791f273965801fdn, 0x2b9a0a223e7538b0a34be074315542a3c77245e2ae7cbe999ad6bb930c48997cn, 0x0e1cd91edd2cfa2cceb85483b887a9be8164163e75a8a00eb0b589cc70214e7dn, 0x2e1eac0f2bfdfd63c951f61477e3698999774f19854d00f588d324601cebe2f9n, 0x0cbfa95f37fb74060c76158e769d6d157345784d8efdb33c23d748115b500b83n, 0x08f05b3be923ed44d65ad49d8a61e9a676d991e3a77513d9980c232dfa4a4f84n, 0x22719e2a070bcd0852bf8e21984d0443e7284925dc0758a325a2dd510c047ef6n, 0x041f596a9ee1cb2bc060f7fcc3a1ab4c7bdbf036119982c0f41f62b2f26830c0n, 0x233fd35de1be520a87628eb06f6b1d4c021be1c2d0dc464a19fcdd0986b10f89n, 0x0524b46d1aa87a5e4325e0a423ebc810d31e078aa1b4707eefcb453c61c9c267n, 0x2c34f424c81e5716ce47fcac894b85824227bb954b0f3199cc4486237c515211n, 0x0b5f2a4b63387819207effc2b5541fb72dd2025b5457cc97f33010327de4915en, 0x22207856082ccc54c5b72fe439d2cfd6c17435d2f57af6ceaefac41fe05c659fn, 0x24d57a8bf5da63fe4e24159b7f8950b5cdfb210194caf79f27854048ce2c8171n, 0x0afab181fdd5e0583b371d75bd693f98374ad7097bb01a8573919bb23b79396en, 0x2dba9b108f208772998a52efac7cbd5676c0057194c16c0bf16290d62b1128een, 0x26349b66edb8b16f56f881c788f53f83cbb83de0bd592b255aff13e6bce420b3n, 0x25af7ce0e5e10357685e95f92339753ad81a56d28ecc193b235288a3e6f137dbn, 0x25b4ce7bd2294390c094d6a55edd68b970eed7aae88b2bff1f7c0187fe35011fn, 0x22c543f10f6c89ec387e53f1908a88e5de9cef28ebdf30b18cb9d54c1e02b631n, 0x0236f93e7789c4724fc7908a9f191e1e425e906a919d7a34df668e74882f87a9n, 0x29350b401166ca010e7d27e37d05da99652bdae114eb01659cb497af980c4b52n, 0x0eed787d65820d3f6bd31bbab547f75a65edb75d844ebb89ee1260916652363fn, 0x07cc1170f13b46f2036a753f520b3291fdcd0e99bd94297d1906f656f4de6fadn, 0x22b939233b1d7205f49bcf613a3d30b1908786d7f9f5d10c2059435689e8acean, 0x01451762a0aab81c8aad1dc8bc33e870740f083a5aa85438add650ace60ae5a6n, 0x23506bb5d8727d4461fabf1025d46d1fe32eaa61dec7da57e704fec0892fce89n, 0x2e484c44e838aea0bac06ae3f71bdd092a3709531e1efea97f8bd68907355522n, 0x0f4bc7d07ebafd64379e78c50bd2e42baf4a594545cedc2545418da26835b54cn, 0x1f4d3c8f6583e9e5fa76637862faaee851582388725df460e620996d50d8e74en, 0x093514e0c70711f82660d07be0e4a988fae02abc7b681d9153eb9bcb48fe7389n, 0x1adab0c8e2b3bad346699a2b5f3bc03643ee83ece47228f24a58e0a347e153d8n, 0x1672b1726057d99dd14709ebb474641a378c1b94b8072bac1a22dbef9e80dad2n, 0x1dfd53d4576af2e38f44f53fdcab468cc5d8e2fae0acc4ee30d47b239b479c14n, 0x0c6888a10b75b0f3a70a36263a37e17fe6d77d640f6fc3debc7f207753205c60n, 0x1addb933a65be77092b34a7e77d12fe8611a61e00ee6848b85091ecca9d1e508n, 0x00d7540dcd268a845c10ae18d1de933cf638ff5425f0afff7935628e299d1791n, 0x140c0e42687e9ead01b2827a5664ca9c26fedde4acd99db1d316939d20b82c0en, 0x2f0c3a115d4317d191ba89b8d13d1806c20a0f9b24f8c5edc091e2ae56565984n, 0x0c4ee778ff7c14553006ed220cf9c81008a0cff670b22b82d8c538a1dc958c61n, 0x1704f2766d46f82c3693f00440ccc3609424ed26c0acc66227c3d7485de74c69n, 0x2f2d19cc3ea5d78ea7a02c1b51d244abf0769c9f8544e40239b66fe9009c3cfan, 0x1ae03853b75fcaba5053f112e2a8e8dcdd7ee6cb9cfed9c7d6c766a806fc6629n, 0x0971aabf795241df51d131d0fa61aa5f3556921b2d6f014e4e41a86ddaf056d5n, 0x1408c316e6014e1a91d4cf6b6e0de73eda624f8380df1c875f5c29f7bfe2f646n, 0x1667f3fe2edbe850248abe42b543093b6c89f1f773ef285341691f39822ef5bdn, 0x13bf7c5d0d2c4376a48b0a03557cdf915b81718409e5c133424c69576500fe37n, 0x07620a6dfb0b6cec3016adf3d3533c24024b95347856b79719bc0ba743a62c2cn, 0x1574c7ef0c43545f36a8ca08bdbdd8b075d2959e2f322b731675de3e1982b4d0n, 0x269e4b5b7a2eb21afd567970a717ceec5bd4184571c254fdc06e03a7ff8378f0n],
  [0x0ee9a592ba9a9518d05986d656f40c2114c4993c11bb29938d21d47304cd8e6en, 0x00f1445235f2148c5986587169fc1bcd887b08d4d00868df5696fff40956e864n, 0x08dff3487e8ac99e1f29a058d0fa80b930c728730b7ab36ce879f3890ecf73f5n, 0x2f27be690fdaee46c3ce28f7532b13c856c35342c84bda6e20966310fadc01d0n, 0x2b2ae1acf68b7b8d2416bebf3d4f6234b763fe04b8043ee48b8327bebca16cf2n, 0x0319d062072bef7ecca5eac06f97d4d55952c175ab6b03eae64b44c7dbf11cfan, 0x28813dcaebaeaa828a376df87af4a63bc8b7bf27ad49c6298ef7b387bf28526dn, 0x2727673b2ccbc903f181bf38e1c1d40d2033865200c352bc150928adddf9cb78n, 0x234ec45ca27727c2e74abd2b2a1494cd6efbd43e340587d6b8fb9e31e65cc632n, 0x15b52534031ae18f7f862cb2cf7cf760ab10a8150a337b1ccd99ff6e8797d428n, 0x0dc8fad6d9e4b35f5ed9a3d186b79ce38e0e8a8d1b58b132d701d4eecf68d1f6n, 0x1bcd95ffc211fbca600f705fad3fb567ea4eb378f62e1fec97805518a47e4d9cn, 0x10520b0ab721cadfe9eff81b016fc34dc76da36c2578937817cb978d069de559n, 0x1f6d48149b8e7f7d9b257d8ed5fbbaf42932498075fed0ace88a9eb81f5627f6n, 0x1d9655f652309014d29e00ef35a2089bfff8dc1c816f0dc9ca34bdb5460c8705n, 0x04df5a56ff95bcafb051f7b1cd43a99ba731ff67e47032058fe3d4185697cc7dn, 0x0672d995f8fff640151b3d290cedaf148690a10a8c8424a7f6ec282b6e4be828n, 0x099952b414884454b21200d7ffafdd5f0c9a9dcc06f2708e9fc1d8209b5c75b9n, 0x052cba2255dfd00c7c483143ba8d469448e43586a9b4cd9183fd0e843a6b9fa6n, 0x0b8badee690adb8eb0bd74712b7999af82de55707251ad7716077cb93c464ddcn, 0x119b1590f13307af5a1ee651020c07c749c15d60683a8050b963d0a8e4b2bdd1n, 0x03150b7cd6d5d17b2529d36be0f67b832c4acfc884ef4ee5ce15be0bfb4a8d09n, 0x2cc6182c5e14546e3cf1951f173912355374efb83d80898abe69cb317c9ea565n, 0x005032551e6378c450cfe129a404b3764218cadedac14e2b92d2cd73111bf0f9n, 0x233237e3289baa34bb147e972ebcb9516469c399fcc069fb88f9da2cc28276b5n, 0x05c8f4f4ebd4a6e3c980d31674bfbe6323037f21b34ae5a4e80c2d4c24d60280n, 0x0a7b1db13042d396ba05d818a319f25252bcf35ef3aeed91ee1f09b2590fc65bn, 0x2a73b71f9b210cf5b14296572c9d32dbf156e2b086ff47dc5df542365a404ec0n, 0x1ac9b0417abcc9a1935107e9ffc91dc3ec18f2c4dbe7f22976a760bb5c50c460n, 0x12c0339ae08374823fabb076707ef479269f3e4d6cb104349015ee046dc93fc0n, 0x0b7475b102a165ad7f5b18db4e1e704f52900aa3253baac68246682e56e9a28en, 0x037c2849e191ca3edb1c5e49f6e8b8917c843e379366f2ea32ab3aa88d7f8448n, 0x05a6811f8556f014e92674661e217e9bd5206c5c93a07dc145fdb176a716346fn, 0x29a795e7d98028946e947b75d54e9f044076e87a7b2883b47b675ef5f38bd66en, 0x20439a0c84b322eb45a3857afc18f5826e8c7382c8a1585c507be199981fd22fn, 0x2e0ba8d94d9ecf4a94ec2050c7371ff1bb50f27799a84b6d4a2a6f2a0982c887n, 0x143fd115ce08fb27ca38eb7cce822b4517822cd2109048d2e6d0ddcca17d71c8n, 0x0c64cbecb1c734b857968dbbdcf813cdf8611659323dbcbfc84323623be9caf1n, 0x028a305847c683f646fca925c163ff5ae74f348d62c2b670f1426cef9403da53n, 0x2e4ef510ff0b6fda5fa940ab4c4380f26a6bcb64d89427b824d6755b5db9e30cn, 0x0081c95bc43384e663d79270c956ce3b8925b4f6d033b078b96384f50579400en, 0x2ed5f0c91cbd9749187e2fade687e05ee2491b349c039a0bba8a9f4023a0bb38n, 0x30509991f88da3504bbf374ed5aae2f03448a22c76234c8c990f01f33a735206n, 0x1c3f20fd55409a53221b7c4d49a356b9f0a1119fb2067b41a7529094424ec6adn, 0x10b4e7f3ab5df003049514459b6e18eec46bb2213e8e131e170887b47ddcb96cn, 0x2a1982979c3ff7f43ddd543d891c2abddd80f804c077d775039aa3502e43adefn, 0x1c74ee64f15e1db6feddbead56d6d55dba431ebc396c9af95cad0f1315bd5c91n, 0x07533ec850ba7f98eab9303cace01b4b9e4f2e8b82708cfa9c2fe45a0ae146a0n, 0x21576b438e500449a151e4eeaf17b154285c68f42d42c1808a11abf3764c0750n, 0x2f17c0559b8fe79608ad5ca193d62f10bce8384c815f0906743d6930836d4a9en, 0x2d477e3862d07708a79e8aae946170bc9775a4201318474ae665b0b1b7e2730en, 0x162f5243967064c390e095577984f291afba2266c38f5abcd89be0f5b2747eabn, 0x2b4cb233ede9ba48264ecd2c8ae50d1ad7a8596a87f29f8a7777a70092393311n, 0x2c8fbcb2dd8573dc1dbaf8f4622854776db2eece6d85c4cf4254e7c35e03b07an, 0x1d6f347725e4816af2ff453f0cd56b199e1b61e9f601e9ade5e88db870949da9n, 0x204b0c397f4ebe71ebc2d8b3df5b913df9e6ac02b68d31324cd49af5c4565529n, 0x0c4cb9dc3c4fd8174f1149b3c63c3c2f9ecb827cd7dc25534ff8fb75bc79c502n, 0x174ad61a1448c899a25416474f4930301e5c49475279e0639a616ddc45bc7b54n, 0x1a96177bcf4d8d89f759df4ec2f3cde2eaaa28c177cc0fa13a9816d49a38d2efn, 0x066d04b24331d71cd0ef8054bc60c4ff05202c126a233c1a8242ace360b8a30an, 0x2a4c4fc6ec0b0cf52195782871c6dd3b381cc65f72e02ad527037a62aa1bd804n, 0x13ab2d136ccf37d447e9f2e14a7cedc95e727f8446f6d9d7e55afc01219fd649n, 0x1121552fca26061619d24d843dc82769c1b04fcec26f55194c2e3e869acc6a9an, 0x00ef653322b13d6c889bc81715c37d77a6cd267d595c4a8909a5546c7c97cff1n, 0x0e25483e45a665208b261d8ba74051e6400c776d652595d9845aca35d8a397d3n, 0x29f536dcb9dd7682245264659e15d88e395ac3d4dde92d8c46448db979eeba89n, 0x2a56ef9f2c53febadfda33575dbdbd885a124e2780bbea170e456baace0fa5ben, 0x1c8361c78eb5cf5decfb7a2d17b5c409f2ae2999a46762e8ee416240a8cb9af1n, 0x151aff5f38b20a0fc0473089aaf0206b83e8e68a764507bfd3d0ab4be74319c5n, 0x04c6187e41ed881dc1b239c88f7f9d43a9f52fc8c8b6cdd1e76e47615b51f100n, 0x13b37bd80f4d27fb10d84331f6fb6d534b81c61ed15776449e801b7ddc9c2967n, 0x01a5c536273c2d9df578bfbd32c17b7a2ce3664c2a52032c9321ceb1c4e8a8e4n, 0x2ab3561834ca73835ad05f5d7acb950b4a9a2c666b9726da832239065b7c3b02n, 0x1d4d8ec291e720db200fe6d686c0d613acaf6af4e95d3bf69f7ed516a597b646n, 0x041294d2cc484d228f5784fe7919fd2bb925351240a04b711514c9c80b65af1dn, 0x154ac98e01708c611c4fa715991f004898f57939d126e392042971dd90e81fc6n, 0x0b339d8acca7d4f83eedd84093aef51050b3684c88f8b0b04524563bc6ea4da4n, 0x0955e49e6610c94254a4f84cfbab344598f0e71eaff4a7dd81ed95b50839c82en, 0x06746a6156eba54426b9e22206f15abca9a6f41e6f535c6f3525401ea0654626n, 0x0f18f5a0ecd1423c496f3820c549c27838e5790e2bd0a196ac917c7ff32077fbn, 0x04f6eeca1751f7308ac59eff5beb261e4bb563583ede7bc92a738223d6f76e13n, 0x2b56973364c4c4f5c1a3ec4da3cdce038811eb116fb3e45bc1768d26fc0b3758n, 0x123769dd49d5b054dcd76b89804b1bcb8e1392b385716a5d83feb65d437f29efn, 0x2147b424fc48c80a88ee52b91169aacea989f6446471150994257b2fb01c63e9n, 0x0fdc1f58548b85701a6c5505ea332a29647e6f34ad4243c2ea54ad897cebe54dn, 0x12373a8251fea004df68abcf0f7786d4bceff28c5dbbe0c3944f685cc0a0b1f2n, 0x21e4f4ea5f35f85bad7ea52ff742c9e8a642756b6af44203dd8a1f35c1a90035n, 0x16243916d69d2ca3dfb4722224d4c462b57366492f45e90d8a81934f1bc3b147n, 0x1efbe46dd7a578b4f66f9adbc88b4378abc21566e1a0453ca13a4159cac04ac2n, 0x07ea5e8537cf5dd08886020e23a7f387d468d5525be66f853b672cc96a88969an, 0x05a8c4f9968b8aa3b7b478a30f9a5b63650f19a75e7ce11ca9fe16c0b76c00bcn, 0x20f057712cc21654fbfe59bd345e8dac3f7818c701b9c7882d9d57b72a32e83fn, 0x04a12ededa9dfd689672f8c67fee31636dcd8e88d01d49019bd90b33eb33db69n, 0x27e88d8c15f37dcee44f1e5425a51decbd136ce5091a6767e49ec9544ccd101an, 0x2feed17b84285ed9b8a5c8c5e95a41f66e096619a7703223176c41ee433de4d1n, 0x1ed7cc76edf45c7c404241420f729cf394e5942911312a0d6972b8bd53aff2b8n, 0x15742e99b9bfa323157ff8c586f5660eac6783476144cdcadf2874be45466b1an, 0x1aac285387f65e82c895fc6887ddf40577107454c6ec0317284f033f27d0c785n, 0x25851c3c845d4790f9ddadbdb6057357832e2e7a49775f71ec75a96554d67c77n, 0x15a5821565cc2ec2ce78457db197edf353b7ebba2c5523370ddccc3d9f146a67n, 0x2411d57a4813b9980efa7e31a1db5966dcf64f36044277502f15485f28c71727n, 0x002e6f8d6520cd4713e335b8c0b6d2e647e9a98e12f4cd2558828b5ef6cb4c9bn, 0x2ff7bc8f4380cde997da00b616b0fcd1af8f0e91e2fe1ed7398834609e0315d2n, 0x00b9831b948525595ee02724471bcd182e9521f6b7bb68f1e93be4febb0d3cben, 0x0a2f53768b8ebf6a86913b0e57c04e011ca408648a4743a87d77adbf0c9c3512n, 0x00248156142fd0373a479f91ff239e960f599ff7e94be69b7f2a290305e1198dn, 0x171d5620b87bfb1328cf8c02ab3f0c9a397196aa6a542c2350eb512a2b2bcda9n, 0x170a4f55536f7dc970087c7c10d6fad760c952172dd54dd99d1045e4ec34a808n, 0x29aba33f799fe66c2ef3134aea04336ecc37e38c1cd211ba482eca17e2dbfae1n, 0x1e9bc179a4fdd758fdd1bb1945088d47e70d114a03f6a0e8b5ba650369e64973n, 0x1dd269799b660fad58f7f4892dfb0b5afeaad869a9c4b44f9c9e1c43bdaf8f09n, 0x22cdbc8b70117ad1401181d02e15459e7ccd426fe869c7c95d1dd2cb0f24af38n, 0x0ef042e454771c533a9f57a55c503fcefd3150f52ed94a7cd5ba93b9c7dacefdn, 0x11609e06ad6c8fe2f287f3036037e8851318e8b08a0359a03b304ffca62e8284n, 0x1166d9e554616dba9e753eea427c17b7fecd58c076dfe42708b08f5b783aa9afn, 0x2de52989431a859593413026354413db177fbf4cd2ac0b56f855a888357ee466n, 0x3006eb4ffc7a85819a6da492f3a8ac1df51aee5b17b8e89d74bf01cf5f71e9adn, 0x2af41fbb61ba8a80fdcf6fff9e3f6f422993fe8f0a4639f962344c8225145086n, 0x119e684de476155fe5a6b41a8ebc85db8718ab27889e85e781b214bace4827c3n, 0x1835b786e2e8925e188bea59ae363537b51248c23828f047cff784b97b3fd800n, 0x28201a34c594dfa34d794996c6433a20d152bac2a7905c926c40e285ab32eeb6n, 0x083efd7a27d1751094e80fefaf78b000864c82eb571187724a761f88c22cc4e7n, 0x0b6f88a3577199526158e61ceea27be811c16df7774dd8519e079564f61fd13bn, 0x0ec868e6d15e51d9644f66e1d6471a94589511ca00d29e1014390e6ee4254f5bn, 0x2af33e3f866771271ac0c9b3ed2e1142ecd3e74b939cd40d00d937ab84c98591n, 0x0b520211f904b5e7d09b5d961c6ace7734568c547dd6858b364ce5e47951f178n, 0x0b2d722d0919a1aad8db58f10062a92ea0c56ac4270e822cca228620188a1d40n, 0x1f790d4d7f8cf094d980ceb37c2453e957b54a9991ca38bbe0061d1ed6e562d4n, 0x0171eb95dfbf7d1eaea97cd385f780150885c16235a2a6a8da92ceb01e504233n, 0x0c2d0e3b5fd57549329bf6885da66b9b790b40defd2c8650762305381b168873n, 0x1162fb28689c27154e5a8228b4e72b377cbcafa589e283c35d3803054407a18dn, 0x2f1459b65dee441b64ad386a91e8310f282c5a92a89e19921623ef8249711bc0n, 0x1e6ff3216b688c3d996d74367d5cd4c1bc489d46754eb712c243f70d1b53cfbbn, 0x01ca8be73832b8d0681487d27d157802d741a6f36cdc2a0576881f9326478875n, 0x1f7735706ffe9fc586f976d5bdf223dc680286080b10cea00b9b5de315f9650en, 0x2522b60f4ea3307640a0c2dce041fba921ac10a3d5f096ef4745ca838285f019n, 0x23f0bee001b1029d5255075ddc957f833418cad4f52b6c3f8ce16c235572575bn, 0x2bc1ae8b8ddbb81fcaac2d44555ed5685d142633e9df905f66d9401093082d59n, 0x0f9406b8296564a37304507b8dba3ed162371273a07b1fc98011fcd6ad72205fn, 0x2360a8eb0cc7defa67b72998de90714e17e75b174a52ee4acb126c8cd995f0a8n, 0x15871a5cddead976804c803cbaef255eb4815a5e96df8b006dcbbc2767f88948n, 0x193a56766998ee9e0a8652dd2f3b1da0362f4f54f72379544f957ccdeefb420fn, 0x2a394a43934f86982f9be56ff4fab1703b2e63c8ad334834e4309805e777ae0fn, 0x1859954cfeb8695f3e8b635dcb345192892cd11223443ba7b4166e8876c0d142n, 0x04e1181763050e58013444dbcb99f1902b11bc25d90bbdca408d3819f4fed32bn, 0x0fdb253dee83869d40c335ea64de8c5bb10eb82db08b5e8b1f5e5552bfd05f23n, 0x058cbe8a9a5027bdaa4efb623adead6275f08686f1c08984a9d7c5bae9b4f1c0n, 0x1382edce9971e186497eadb1aeb1f52b23b4b83bef023ab0d15228b4cceca59an, 0x03464990f045c6ee0819ca51fd11b0be7f61b8eb99f14b77e1e6634601d9e8b5n, 0x23f7bfc8720dc296fff33b41f98ff83c6fcab4605db2eb5aaa5bc137aeb70a58n, 0x0a59a158e3eec2117e6e94e7f0e9decf18c3ffd5e1531a9219636158bbaf62f2n, 0x06ec54c80381c052b58bf23b312ffd3ce2c4eba065420af8f4c23ed0075fd07bn, 0x118872dc832e0eb5476b56648e867ec8b09340f7a7bcb1b4962f0ff9ed1f9d01n, 0x13d69fa127d834165ad5c7cba7ad59ed52e0b0f0e42d7fea95e1906b520921b1n, 0x169a177f63ea681270b1c6877a73d21bde143942fb71dc55fd8a49f19f10c77bn, 0x04ef51591c6ead97ef42f287adce40d93abeb032b922f66ffb7e9a5a7450544dn, 0x256e175a1dc079390ecd7ca703fb2e3b19ec61805d4f03ced5f45ee6dd0f69ecn, 0x30102d28636abd5fe5f2af412ff6004f75cc360d3205dd2da002813d3e2ceeb2n, 0x10998e42dfcd3bbf1c0714bc73eb1bf40443a3fa99bef4a31fd31be182fcc792n, 0x193edd8e9fcf3d7625fa7d24b598a1d89f3362eaf4d582efecad76f879e36860n, 0x18168afd34f2d915d0368ce80b7b3347d1c7a561ce611425f2664d7aa51f0b5dn, 0x29383c01ebd3b6ab0c017656ebe658b6a328ec77bc33626e29e2e95b33ea6111n, 0x10646d2f2603de39a1f4ae5e7771a64a702db6e86fb76ab600bf573f9010c711n, 0x0beb5e07d1b27145f575f1395a55bf132f90c25b40da7b3864d0242dcb1117fbn, 0x16d685252078c133dc0d3ecad62b5c8830f95bb2e54b59abdffbf018d96fa336n, 0x0a6abd1d833938f33c74154e0404b4b40a555bbbec21ddfafd672dd62047f01an, 0x1a679f5d36eb7b5c8ea12a4c2dedc8feb12dffeec450317270a6f19b34cf1860n, 0x0980fb233bd456c23974d50e0ebfde4726a423eada4e8f6ffbc7592e3f1b93d6n, 0x161b42232e61b84cbf1810af93a38fc0cece3d5628c9282003ebacb5c312c72bn, 0x0ada10a90c7f0520950f7d47a60d5e6a493f09787f1564e5d09203db47de1a0bn, 0x1a730d372310ba82320345a29ac4238ed3f07a8a2b4e121bb50ddb9af407f451n, 0x2c8120f268ef054f817064c369dda7ea908377feaba5c4dffbda10ef58e8c556n, 0x1c7c8824f758753fa57c00789c684217b930e95313bcb73e6e7b8649a4968f70n, 0x2cd9ed31f5f8691c8e39e4077a74faa0f400ad8b491eb3f7b47b27fa3fd1cf77n, 0x23ff4f9d46813457cf60d92f57618399a5e022ac321ca550854ae23918a22eean, 0x09945a5d147a4f66ceece6405dddd9d0af5a2c5103529407dff1ea58f180426dn, 0x188d9c528025d4c2b67660c6b771b90f7c7da6eaa29d3f268a6dd223ec6fc630n, 0x3050e37996596b7f81f68311431d8734dba7d926d3633595e0c0d8ddf4f0f47fn, 0x15af1169396830a91600ca8102c35c426ceae5461e3f95d89d829518d30afd78n, 0x1da6d09885432ea9a06d9f37f873d985dae933e351466b2904284da3320d8accn, 0x2796ea90d269af29f5f8acf33921124e4e4fad3dbe658945e546ee411ddaa9cbn, 0x202d7dd1da0f6b4b0325c8b3307742f01e15612ec8e9304a7cb0319e01d32d60n, 0x096d6790d05bb759156a952ba263d672a2d7f9c788f4c831a29dace4c0f8be5fn, 0x054efa1f65b0fce283808965275d877b438da23ce5b13e1963798cb1447d25a4n, 0x1b162f83d917e93edb3308c29802deb9d8aa690113b2e14864ccf6e18e4165f1n, 0x21e5241e12564dd6fd9f1cdd2a0de39eedfefc1466cc568ec5ceb745a0506edcn, 0x1cfb5662e8cf5ac9226a80ee17b36abecb73ab5f87e161927b4349e10e4bdf08n, 0x0f21177e302a771bbae6d8d1ecb373b62c99af346220ac0129c53f666eb24100n, 0x1671522374606992affb0dd7f71b12bec4236aede6290546bcef7e1f515c2320n, 0x0fa3ec5b9488259c2eb4cf24501bfad9be2ec9e42c5cc8ccd419d2a692cad870n, 0x193c0e04e0bd298357cb266c1506080ed36edce85c648cc085e8c57b1ab54bban, 0x102adf8ef74735a27e9128306dcbc3c99f6f7291cd406578ce14ea2adaba68f8n, 0x0fe0af7858e49859e2a54d6f1ad945b1316aa24bfbdd23ae40a6d0cb70c3eab1n, 0x216f6717bbc7dedb08536a2220843f4e2da5f1daa9ebdefde8a5ea7344798d22n, 0x1da55cc900f0d21f4a3e694391918a1b3c23b2ac773c6b3ef88e2e4228325161n],
  [0x19b849f69450b06848da1d39bd5e4a4302bb86744edc26238b0878e269ed23e5n, 0x265ddfe127dd51bd7239347b758f0a1320eb2cc7450acc1dad47f80c8dcf34d6n, 0x199750ec472f1809e0f66a545e1e51624108ac845015c2aa3dfc36bab497d8aan, 0x157ff3fe65ac7208110f06a5f74302b14d743ea25067f0ffd032f787c7f1cdf8n, 0x2e49c43c4569dd9c5fd35ac45fca33f10b15c590692f8beefe18f4896ac94902n, 0x0e35fb89981890520d4aef2b6d6506c3cb2f0b6973c24fa82731345ffa2d1f1en, 0x251ad47cb15c4f1105f109ae5e944f1ba9d9e7806d667ffec6fe723002e0b996n, 0x13da07dc64d428369873e97160234641f8beb56fdd05e5f3563fa39d9c22df4en, 0x0c009b84e650e6d23dc00c7dccef7483a553939689d350cd46e7b89055fd4738n, 0x011f16b1c63a854f01992e3956f42d8b04eb650c6d535eb0203dec74befdca06n, 0x0ed69e5e383a688f209d9a561daa79612f3f78d0467ad45485df07093f367549n, 0x04dba94a7b0ce9e221acad41472b6bbe3aec507f5eb3d33f463672264c9f789bn, 0x0a3f2637d840f3a16eb094271c9d237b6036757d4bb50bf7ce732ff1d4fa28e8n, 0x259a666f129eea198f8a1c502fdb38fa39b1f075569564b6e54a485d1182323fn, 0x28bf7459c9b2f4c6d8e7d06a4ee3a47f7745d4271038e5157a32fdf7ede0d6a1n, 0x0a1ca941f057037526ea200f489be8d4c37c85bbcce6a2aeec91bd6941432447n, 0x0c6f8f958be0e93053d7fd4fc54512855535ed1539f051dcb43a26fd926361cfn, 0x123106a93cd17578d426e8128ac9d90aa9e8a00708e296e084dd57e69caaf811n, 0x26e1ba52ad9285d97dd3ab52f8e840085e8fa83ff1e8f1877b074867cd2dee75n, 0x1cb55cad7bd133de18a64c5c47b9c97cbe4d8b7bf9e095864471537e6a4ae2c5n, 0x1dcd73e46acd8f8e0e2c7ce04bde7f6d2a53043d5060a41c7143f08e6e9055d0n, 0x011003e32f6d9c66f5852f05474a4def0cda294a0eb4e9b9b12b9bb4512e5574n, 0x2b1e809ac1d10ab29ad5f20d03a57dfebadfe5903f58bafed7c508dd2287ae8cn, 0x2539de1785b735999fb4dac35ee17ed0ef995d05ab2fc5faeaa69ae87bcec0a5n, 0x0c246c5a2ef8ee0126497f222b3e0a0ef4e1c3d41c86d46e43982cb11d77951dn, 0x192089c4974f68e95408148f7c0632edbb09e6a6ad1a1c2f3f0305f5d03b527bn, 0x1eae0ad8ab68b2f06a0ee36eeb0d0c058529097d91096b756d8fdc2fb5a60d85n, 0x179190e5d0e22179e46f8282872abc88db6e2fdc0dee99e69768bd98c5d06bfbn, 0x29bb9e2c9076732576e9a81c7ac4b83214528f7db00f31bf6cafe794a9b3cd1cn, 0x225d394e42207599403efd0c2464a90d52652645882aac35b10e590e6e691e08n, 0x064760623c25c8cf753d238055b444532be13557451c087de09efd454b23fd59n, 0x10ba3a0e01df92e87f301c4b716d8a394d67f4bf42a75c10922910a78f6b5b87n, 0x0e070bf53f8451b24f9c6e96b0c2a801cb511bc0c242eb9d361b77693f21471cn, 0x1b94cd61b051b04dd39755ff93821a73ccd6cb11d2491d8aa7f921014de252fbn, 0x1d7cb39bafb8c744e148787a2e70230f9d4e917d5713bb050487b5aa7d74070bn, 0x2ec93189bd1ab4f69117d0fe980c80ff8785c2961829f701bb74ac1f303b17dbn, 0x2db366bfdd36d277a692bb825b86275beac404a19ae07a9082ea46bd83517926n, 0x062100eb485db06269655cf186a68532985275428450359adc99cec6960711b8n, 0x0761d33c66614aaa570e7f1e8244ca1120243f92fa59e4f900c567bf41f5a59bn, 0x20fc411a114d13992c2705aa034e3f315d78608a0f7de4ccf7a72e494855ad0dn, 0x25b5c004a4bdfcb5add9ec4e9ab219ba102c67e8b3effb5fc3a30f317250bc5an, 0x23b1822d278ed632a494e58f6df6f5ed038b186d8474155ad87e7dff62b37f4bn, 0x22734b4c5c3f9493606c4ba9012499bf0f14d13bfcfcccaa16102a29cc2f69e0n, 0x26c0c8fe09eb30b7e27a74dc33492347e5bdff409aa3610254413d3fad795ce5n, 0x070dd0ccb6bd7bbae88eac03fa1fbb26196be3083a809829bbd626df348ccad9n, 0x12b6595bdb329b6fb043ba78bb28c3bec2c0a6de46d8c5ad6067c4ebfd4250dan, 0x248d97d7f76283d63bec30e7a5876c11c06fca9b275c671c5e33d95bb7e8d729n, 0x1a306d439d463b0816fc6fd64cc939318b45eb759ddde4aa106d15d9bd9baaaan, 0x28a8f8372e3c38daced7c00421cb4621f4f1b54ddc27821b0d62d3d6ec7c56cfn, 0x0094975717f9a8a8bb35152f24d43294071ce320c829f388bc852183e1e2ce7en, 0x04d5ee4c3aa78f7d80fde60d716480d3593f74d4f653ae83f4103246db2e8d65n, 0x2a6cf5e9aa03d4336349ad6fb8ed2269c7bef54b8822cc76d08495c12efde187n, 0x2304d31eaab960ba9274da43e19ddeb7f792180808fd6e43baae48d7efcba3f3n, 0x03fd9ac865a4b2a6d5e7009785817249bff08a7e0726fcb4e1c11d39d199f0b0n, 0x00b7258ded52bbda2248404d55ee5044798afc3a209193073f7954d4d63b0b64n, 0x159f81ada0771799ec38fca2d4bf65ebb13d3a74f3298db36272c5ca65e92d9an, 0x1ef90e67437fbc8550237a75bc28e3bb9000130ea25f0c5471e144cf4264431fn, 0x1e65f838515e5ff0196b49aa41a2d2568df739bc176b08ec95a79ed82932e30dn, 0x2b1b045def3a166cec6ce768d079ba74b18c844e570e1f826575c1068c94c33fn, 0x0832e5753ceb0ff6402543b1109229c165dc2d73bef715e3f1c6e07c168bb173n, 0x02f614e9cedfb3dc6b762ae0a37d41bab1b841c2e8b6451bc5a8e3c390b6ad16n, 0x0e2427d38bd46a60dd640b8e362cad967370ebb777bedff40f6a0be27e7ed705n, 0x0493630b7c670b6deb7c84d414e7ce79049f0ec098c3c7c50768bbe29214a53an, 0x22ead100e8e482674decdab17066c5a26bb1515355d5461a3dc06cc85327cea9n, 0x25b3e56e655b42cdaae2626ed2554d48583f1ae35626d04de5084e0b6d2a6f16n, 0x1e32752ada8836ef5837a6cde8ff13dbb599c336349e4c584b4fdc0a0cf6f9d0n, 0x2fa2a871c15a387cc50f68f6f3c3455b23c00995f05078f672a9864074d412e5n, 0x2f569b8a9a4424c9278e1db7311e889f54ccbf10661bab7fcd18e7c7a7d83505n, 0x044cb455110a8fdd531ade530234c518a7df93f7332ffd2144165374b246b43dn, 0x227808de93906d5d420246157f2e42b191fe8c90adfe118178ddc723a5319025n, 0x02fcca2934e046bc623adead873579865d03781ae090ad4a8579d2e7a6800355n, 0x0ef915f0ac120b876abccceb344a1d36bad3f3c5ab91a8ddcbec2e060d8befacn, 0x1797130f4b7a3e1777eb757bc6f287f6ab0fb85f6be63b09f3b16ef2b1405d38n, 0x0a76225dc04170ae3306c85abab59e608c7f497c20156d4d36c668555decc6e5n, 0x1fffb9ec1992d66ba1e77a7b93209af6f8fa76d48acb664796174b5326a31a5cn, 0x25721c4fc15a3f2853b57c338fa538d85f8fbba6c6b9c6090611889b797b9c5fn, 0x0c817fd42d5f7a41215e3d07ba197216adb4c3790705da95eb63b982bfcaf75an, 0x13abe3f5239915d39f7e13c2c24970b6df8cf86ce00a22002bc15866e52b5a96n, 0x2106feea546224ea12ef7f39987a46c85c1bc3dc29bdbd7a92cd60acb4d391cen, 0x21ca859468a746b6aaa79474a37dab49f1ca5a28c748bc7157e1b3345bb0f959n, 0x05ccd6255c1e6f0c5cf1f0df934194c62911d14d0321662a8f1a48999e34185bn, 0x0f0e34a64b70a626e464d846674c4c8816c4fb267fe44fe6ea28678cb09490a4n, 0x0558531a4e25470c6157794ca36d0e9647dbfcfe350d64838f5b1a8a2de0d4bfn, 0x09d3dca9173ed2faceea125157683d18924cadad3f655a60b72f5864961f1455n, 0x0328cbd54e8c0913493f866ed03d218bf23f92d68aaec48617d4c722e5bd4335n, 0x2bf07216e2aff0a223a487b1a7094e07e79e7bcc9798c648ee3347dd5329d34bn, 0x1daf345a58006b736499c583cb76c316d6f78ed6a6dffc82111e11a63fe412dfn, 0x176563472456aaa746b694c60e1823611ef39039b2edc7ff391e6f2293d2c404n, 0x2ef1e0fad9f08e87a3bb5e47d7e33538ca964d2b7d1083d4fb0225035bd3f8dbn, 0x226c9b1af95babcf17b2b1f57c7310179c1803dec5ae8f0a1779ed36c817ae2an, 0x14bce3549cc3db7428126b4c3a15ae0ff8148c89f13fb35d35734eb5d4ad0defn, 0x2debff156e276bb5742c3373f2635b48b8e923d301f372f8e550cfd4034212c7n, 0x2d4083cf5a87f5b6fc2395b22e356b6441afe1b6b29c47add7d0432d1d4760c7n, 0x0c225b7bcd04bf9c34b911262fdc9c1b91bf79a10c0184d89c317c53d7161c29n, 0x03152169d4f3d06ec33a79bfac91a02c99aa0200db66d5aa7b835265f9c9c8f3n, 0x0b61811a9210be78b05974587486d58bddc8f51bfdfebbb87afe8b7aa7d3199cn, 0x203e000cad298daaf7eba6a5c5921878b8ae48acf7048f16046d637a533b6f78n, 0x1a44bf0937c722d1376672b69f6c9655ba7ee386fda1112c0757143d1bfa9146n, 0x0376b4fae08cb03d3500afec1a1f56acb8e0fde75a2106d7002f59c5611d4daan, 0x00780af2ca1cad6465a2171250fdfc32d6fc241d3214177f3d553ef363182185n, 0x10774d9ab80c25bdeb808bedfd72a8d9b75dbe18d5221c87e9d857079bdc31d5n, 0x10dc6e9c006ea38b04b1e03b4bd9490c0d03f98929ca1d7fb56821fd19d3b6e8n, 0x00544b8338791518b2c7645a50392798b21f75bb60e3596170067d00141cac16n, 0x222c01175718386f2e2e82eb122789e352e105a3b8fa852613bc534433ee428cn, 0x2840d045e9bc22b259cfb8811b1e0f45b77f7bdb7f7e2b46151a1430f608e3c5n, 0x062752f86eebe11a009c937e468c335b04554574c2990196508e01fa5860186bn, 0x06041bdac48205ac87adb87c20a478a71c9950c12a80bc0a55a8e83eaaf04746n, 0x04a533f236c422d1ff900a368949b0022c7a2ae092f308d82b1dcbbf51f5000dn, 0x13e31d7a67232fd811d6a955b3d4f25dfe066d1e7dc33df04bde50a2b2d05b2an, 0x011c2683ae91eb4dfbc13d6357e8599a9279d1648ff2c95d2f79905bb13920f1n, 0x0b0d219346b8574525b1a270e0b4cba5d56c928e3e2c2bd0a1ecaed015aaf6aen, 0x14abdec8db9c6dc970291ee638690209b65080781ef9fd13d84c7a726b5f1364n, 0x1a0b70b4b26fdc28fcd32aa3d266478801eb12202ef47ced988d0376610be106n, 0x278543721f96d1307b6943f9804e7fe56401deb2ef99c4d12704882e7278b607n, 0x16eb59494a9776cf57866214dbd1473f3f0738a325638d8ba36535e011d58259n, 0x2567a658a81ffb444f240088fa5524c69a9e53eeab6b7f8c41c3479dcf8c644an, 0x29aa1d7c151e9ad0a7ab39f1abd9cf77ab78e0215a5715a6b882ade840bb13d8n, 0x15c091233e60efe0d4bbfce2b36415006a4f017f9a85388ce206b91f99f2c984n, 0x16bd7d22ff858e5e0882c2c999558d77e7673ad5f1915f9feb679a8115f014cfn, 0x02db50480a07be0eb2c2e13ed6ef4074c0182d9b668b8e08ffe6769250042025n, 0x05e4a220e6a3bc9f7b6806ec9d6cdba186330ef2bf7adb4c13ba866343b73119n, 0x1dda05ebc30170bc98cbf2a5ee3b50e8b5f70bc424d39fa4104d37f1cbcf7a42n, 0x0184bef721888187f645b6fee3667f3c91da214414d89ba5cd301f22b0de8990n, 0x1498a307e68900065f5e8276f62aef1c37414b84494e1577ad1a6d64341b78ecn, 0x25f40f82b31dacc4f4939800b9d2c3eacef737b8fab1f864fe33548ad46bd49dn, 0x09d317cc670251943f6f5862a30d2ea9e83056ce4907bfbbcb1ff31ce5bb9650n, 0x2f77d77786d979b23ba4ce4a4c1b3bd0a41132cd467a86ab29b913b6cf3149d0n, 0x0f53dafd535a9f4473dc266b6fccc6841bbd336963f254c152f89e785f729bbfn, 0x25c1fd72e223045265c3a099e17526fa0e6976e1c00baf16de96de85deef2fa2n, 0x2a902c8980c17faae368d385d52d16be41af95c84eaea3cf893e65d6ce4a8f62n, 0x1ce1580a3452ecf302878c8976b82be96676dd114d1dc8d25527405762f83529n, 0x24a6073f91addc33a49a1fa306df008801c5ec569609034d2fc50f7f0f4d0056n, 0x25e52dbd6124530d9fc27fe306d71d4583e07ca554b5d1577f256c68b0be2b74n, 0x23dffae3c423fa7a93468dbccfb029855974be4d0a7b29946796e5b6cd70f15dn, 0x06342da370cc0d8c49b77594f6b027c480615d50be36243a99591bc9924ed6f5n, 0x2754114281286546b75f09f115fc751b4778303d0405c1b4cc7df0d8e9f63925n, 0x15c19e8534c5c1a8862c2bc1d119eddeabf214153833d7bdb59ee197f8187cf5n, 0x265fe062766d08fab4c78d0d9ef3cabe366f3be0a821061679b4b3d2d77d5f3en, 0x13ccf689d67a3ec9f22cb7cd0ac3a327d377ac5cd0146f048debfd098d3ec7ben, 0x17662f7456789739f81cd3974827a887d92a5e05bdf3fe6b9fbccca4524aaebdn, 0x21b29c76329b31c8ef18631e515f7f2f82ca6a5cca70cee4e809fd624be7ad5dn, 0x18137478382aadba441eb97fe27901989c06738165215319939eb17b01fa975cn, 0x2bc07ea2bfad68e8dc724f5fef2b37c2d34f761935ffd3b739ceec4668f37e88n, 0x2ddb2e376f54d64a563840480df993feb4173203c2bd94ad0e602077aef9a03en, 0x277eb50f2baa706106b41cb24c602609e8a20f8d72f613708adb25373596c3f7n, 0x0d4de47e1aba34269d0c620904f01a56b33fc4b450c0db50bb7f87734c9a1fe5n, 0x0b8442bfe9e4a1b4428673b6bd3eea6f9f445697058f134aae908d0279a29f0cn, 0x11fe5b18fbbea1a86e06930cb89f7d4a26e186a65945e96574247fddb720f8f5n, 0x224026f6dfaf71e24d25d8f6d9f90021df5b774dcad4d883170e4ad89c33a0d6n, 0x0b2ca6a999fe6887e0704dad58d03465a96bc9e37d1091f61bc9f9c62bbeb824n, 0x221b63d66f0b45f9d40c54053a28a06b1d0a4ce41d364797a1a7e0c96529f421n, 0x30185c48b7b2f1d53d4120801b047d087493bce64d4d24aedce2f4836bb84ad4n, 0x23f5d372a3f0e3cba989e223056227d3533356f0faa48f27f8267318632a61f0n, 0x2716683b32c755fd1bf8235ea162b1f388e1e0090d06162e8e6dfbe4328f3e3bn, 0x0977545836866fa204ca1d853ec0909e3d140770c80ac67dc930c69748d5d4bcn, 0x1444e8f592bdbfd8025d91ab4982dd425f51682d31472b05e81c43c0f9434b31n, 0x26e04b65e9ca8270beb74a1c5cb8fee8be3ffbfe583f7012a00f874e7718fbe3n, 0x22a5c2fa860d11fe34ee47a5cd9f869800f48f4febe29ad6df69816fb1a914d2n, 0x174b54d9907d8f5c6afd672a738f42737ec338f3a0964c629f7474dd44c5c8d7n, 0x1db1db8aa45283f31168fa66694cf2808d2189b87c8c8143d56c871907b39b87n, 0x1530bf0f46527e889030b8c7b7dfde126f65faf8cce0ab66387341d813d1bfd1n, 0x0b73f613993229f59f01c1cec8760e9936ead9edc8f2814889330a2f2bade457n, 0x29c25a22fe2164604552aaea377f448d587ab977fc8227787bd2dc0f36bcf41en, 0x2b30d53ed1759bfb8503da66c92cf4077abe82795dc272b377df57d77c875526n, 0x12f6d703b5702aab7b7b7e69359d53a2756c08c85ede7227cf5f0a2916787cd2n, 0x2520e18300afda3f61a40a0b8837293a55ad01071028d4841ffa9ac706364113n, 0x1ec9daea860971ecdda8ed4f346fa967ac9bc59278277393c68f09fa03b8b95fn, 0x0a99b3e178db2e2e432f5cd5bef8fe4483bf5cbf70ed407c08aae24b830ad725n, 0x07cda9e63db6e39f086b89b601c2bbe407ee0abac3c817a1317abad7c5778492n, 0x08c9c65a4f955e8952d571b191bb0adb49bd8290963203b35d48aab38f8fc3a3n, 0x2737f8ce1d5a67b349590ddbfbd709ed9af54a2a3f2719d33801c9c17bdd9c9en, 0x1049a6c65ff019f0d28770072798e8b7909432bd0c129813a9f179ba627f7d6an, 0x18b4fe968732c462c0ea5a9beb27cecbde8868944fdf64ee60a5122361daeddbn, 0x2ff2b6fd22df49d2440b2eaeeefa8c02a6f478cfcf11f1b2a4f7473483885d19n, 0x2ec5f2f1928fe932e56c789b8f6bbcb3e8be4057cbd8dbd18a1b352f5cef42ffn, 0x265a5eccd8b92975e33ad9f75bf3426d424a4c6a7794ee3f08c1d100378e545en, 0x2405eaa4c0bde1129d6242bb5ada0e68778e656cfcb366bf20517da1dfd4279cn, 0x094c97d8c194c42e88018004cbbf2bc5fdb51955d8b2d66b76dd98a2dbf60417n, 0x2c30d5f33bb32c5c22b9979a605bf64d508b705221e6a686330c9625c2afe0b8n, 0x01a75666f6241f6825d01cc6dcb1622d4886ea583e87299e6aa2fc716fdb6cf5n, 0x0a3290e8398113ea4d12ac091e87be7c6d359ab9a66979fcf47bf2e87d382fcbn, 0x154ade9ca36e268dfeb38461425bb0d8c31219d8fa0dfc75ecd21bf69aa0cc74n, 0x27aa8d3e25380c0b1b172d79c6f22eee99231ef5dc69d8dc13a4b5095d028772n, 0x2cf4051e6cab48301a8b2e3bca6099d756bbdf485afa1f549d395bbcbd806461n, 0x301e70f729f3c94b1d3f517ddff9f2015131feab8afa5eebb0843d7f84b23e71n, 0x298beb64f812d25d8b4d9620347ab02332dc4cef113ae60d17a8d7a4c91f83bcn, 0x1b362e72a5f847f84d03fd291c3c471ed1c14a15b221680acf11a3f02e46aa95n, 0x0dc8a2146110c0b375432902999223d5aa1ef6e78e1e5ebcbc1d9ba41dc1c737n, 0x0a48663b34ce5e1c05dc93092cb69778cb21729a72ddc03a08afa1eb922ff279n, 0x0a87391fb1cd8cdf6096b64a82f9e95f0fe46f143b702d74545bb314881098een, 0x1b5b2946f7c28975f0512ff8e6ca362f8826edd7ea9c29f382ba8a2a0892fd5dn, 0x01001cf512ac241d47ebe2239219bc6a173a8bbcb8a5b987b4eac1f533315b6bn, 0x2fd977c70f645db4f704fa7d7693da727ac093d3fb5f5febc72beb17d8358a32n, 0x23c0039a3fab4ad3c2d7cc688164f39e761d5355c05444d99be763a97793a9c4n, 0x19d43ee0c6081c052c9c0df6161eaac1aec356cf435888e79f27f22ff03fa25dn, 0x2d9b10c2f2e7ac1afddccffd94a563028bf29b646d020830919f9d5ca1cefe59n, 0x2457ca6c2f2aa30ec47e4aff5a66f5ce2799283e166fc81cdae2f2b9f83e4267n, 0x0abc392fe85eda855820592445094022811ee8676ed6f0c3044dfb54a7c10b35n, 0x19d2cc5ca549d1d40cebcd37f3ea54f31161ac3993acf3101d2c2bc30eac1eb0n, 0x0f97ae3033ffa01608aafb26ae13cd393ee0e4ec041ba644a3d3ab546e98c9c8n, 0x16dbc78fd28b7fb8260e404cf1d427a7fa15537ea4e168e88a166496e88cfecan, 0x240faf28f11499b916f085f73bc4f22eef8344e576f8ad3d1827820366d5e07bn, 0x0a1bb075aa37ff0cfe6c8531e55e1770eaba808c8fdb6dbf46f8cab58d9ef1afn, 0x2e47e15ea4a47ff1a6a853aaf3a644ca38d5b085ac1042fdc4a705a7ce089f4dn, 0x166e5bf073378348860ca4a9c09d39e1673ab059935f4df35fb14528375772b6n, 0x18b42d7ffdd2ea4faf235902f057a2740cacccd027233001ed10f96538f0916fn, 0x089cb1b032238f5e4914788e3e3c7ead4fc368020b3ed38221deab1051c37702n, 0x242acd3eb3a2f72baf7c7076dd165adf89f9339c7b971921d9e70863451dd8d1n, 0x174fbb104a4ee302bf47f2bd82fce896eac9a068283f326474af860457245c3bn, 0x17340e71d96f466d61f3058ce092c67d2891fb2bb318613f780c275fe1116c6bn, 0x1e8e40ac853b7d42f00f2e383982d024f098b9f8fd455953a2fd380c4df7f6b2n, 0x0529898dc0649907e1d4d5e284b8d1075198c55cad66e8a9bf40f92938e2e961n, 0x2162754db0baa030bf7de5bb797364dce8c77aa017ee1d7bf65f21c4d4e5df8fn, 0x12c7553698c4bf6f3ceb250ae00c58c2a9f9291efbde4c8421bef44741752ec6n, 0x292643e3ba2026affcb8c5279313bd51a733c93353e9d9c79cb723136526508en, 0x00ccf13e0cb6f9d81d52951bea990bd5b6c07c5d98e66ff71db6e74d5b87d158n, 0x185d1e20e23b0917dd654128cf2f3aaab6723873cb30fc22b0f86c15ab645b4bn, 0x14c61c836d55d3df742bdf11c60efa186778e3de0f024c0f13fe53f8d8764e1fn, 0x0f356841b3f556fce5dbe4680457691c2919e2af53008184d03ee1195d72449en, 0x1b8fd9ff39714e075df124f887bf40b383143374fd2080ba0c0a6b6e8fa5b3e8n, 0x0e86a8c2009c140ca3f873924e2aaa14fc3c8ae04e9df0b3e9103418796f6024n, 0x2e6c5e898f5547770e5462ad932fcdd2373fc43820ca2b16b0861421e79155c8n, 0x05d797f1ab3647237c14f9d1df032bc9ff9fe1a0ecd377972ce5fd5a0c014604n, 0x29a3110463a5aae76c3d152875981d0c1daf2dcd65519ef5ca8929851da8c008n, 0x2974da7bc074322273c3a4b91c05354cdc71640a8bbd1f864b732f8163883314n, 0x1ed0fb06699ba249b2a30621c05eb12ca29cb91aa082c8bfcce9c522889b47dcn, 0x1c793ef0dcc51123654ff26d8d863feeae29e8c572eca912d80c8ae36e40fe9bn, 0x1e6aac1c6d3dd3157956257d3d234ef18c91e82589a78169fbb4a8770977dc2fn, 0x1a20ada7576234eee6273dd6fa98b25ed037748080a47d948fcda33256fb6bf5n, 0x191033d6d85ceaa6fc7a9a23a6fd9996642d772045ece51335d49306728af96cn, 0x006e5979da7e7ef53a825aa6fddc3abfc76f200b3740b8b232ef481f5d06297bn, 0x0b0d7e69c651910bbef3e68d417e9fa0fbd57f596c8f29831eff8c0174cdb06dn, 0x25caf5b0c1b93bc516435ec084e2ecd44ac46dbbb033c5112c4b20a25c9cdf9dn, 0x12c1ea892cc31e0d9af8b796d9645872f7f77442d62fd4c8085b2f150f72472an, 0x16af29695157aba9b8bbe3afeb245feee5a929d9f928b9b81de6dadc78c32aaen, 0x0136df457c80588dd687fb2f3be18691705b87ec5a4cfdc168d31084256b67dcn, 0x1639a28c5b4c81166aea984fba6e71479e07b1efbc74434db95a285060e7b089n, 0x03d62fbf82fd1d4313f8e650f587ec06816c28b700bdc50f7e232bd9b5ca9b76n, 0x11aeeb527dc8ce44b4d14aaddca3cfe2f77a1e40fc6da97c249830de1edfde54n, 0x13f9b9a41274129479c5e6138c6c8ee36a670e6bc68c7a49642b645807bfc824n, 0x0e4772fa3d75179dc8484cd26c7c1f635ddeeed7a939440c506cae8b7ebcd15bn, 0x1b39a00cbc81e427de4bdec58febe8d8b5971752067a612b39fc46a68c5d4db4n, 0x2bedb66e1ad5a1d571e16e2953f48731f66463c2eb54a245444d1c0a3a25707en, 0x2cf0a09a55ca93af8abd068f06a7287fb08b193b608582a27379ce35da915decn, 0x2d1bd78fa90e77aa88830cabfef2f8d27d1a512050ba7db0753c8fb863efb387n, 0x065610c6f4f92491f423d3071eb83539f7c0d49c1387062e630d7fd283dc3394n, 0x2d933ff19217a5545013b12873452bebcc5f9969033f15ec642fb464bd607368n, 0x1aa9d3fe4c644910f76b92b3e13b30d500dae5354e79508c3c49c8aa99e0258bn, 0x027ef04869e482b1c748638c59111c6b27095fa773e1aca078cea1f1c8450bddn, 0x2b7d524c5172cbbb15db4e00668a8c449f67a2605d9ec03802e3fa136ad0b8fbn, 0x0c7c382443c6aa787c8718d86747c7f74693ae25b1e55df13f7c3c1dd735db0fn, 0x00b4567186bc3f7c62a7b56acf4f76207a1f43c2d30d0fe4a627dcdd9bd79078n, 0x1e41fc29b825454fe6d61737fe08b47fb07fe739e4c1e61d0337490883db4fd5n, 0x12507cd556b7bbcc72ee6dafc616584421e1af872d8c0e89002ae8d3ba0653b6n, 0x13d437083553006bcef312e5e6f52a5d97eb36617ef36fe4d77d3e97f71cb5dbn, 0x163ec73251f85443687222487dda9a65467d90b22f0b38664686077c6a4486d5n],
  [0x0eb544fee2815dda7f53e29ccac98ed7d889bb4ebd47c3864f3c2bd81a6da891n, 0x0554d736315b8662f02fdba7dd737fbca197aeb12ea64713ba733f28475128cbn, 0x2f83b9df259b2b68bcd748056307c37754907df0c0fb0035f5087c58d5e8c2d4n, 0x2ca70e2e8d7f39a12447ac83052451b461f15f8b41a75ef31915208f5aba9683n, 0x1cb5f9319be6a45e91b04d7222271c94994196f12ed22c5d4ec719cb83ecfea9n, 0x2eb4f99c69f966ebf8a42192de7ff61621c7bb47b93750c2b9ea08d18446c122n, 0x224a28e5a35385a7c5198169e405d9ea0fc7da8b93ee13b6d5f7d099e299520en, 0x0f7411b465e600eed8afdd6afca49c3036f33ecbd9a0f97823796b993bbd82f7n, 0x0f9d0d5aad2c9555a2be7150392d8d9819b208ae3370f99a0626f9ff5d90e4e3n, 0x1e9a96dc8292bb596f52a59538d329229732b25259cf744b6a12d30702d6fba0n, 0x08780514ccd90380887d578c45555e593cfe52eab4b945c6c2cd4d528fb3fe3cn, 0x272498fced686c7ac8149fa3f73ef8c2ced64717e3556d5a59f119d629ccb5fcn, 0x01ef8f9dd7c93aac4b7cb80930bd06eb45bd350aff585f10e3d0ef8a782ef7dfn, 0x045b9f59b6595e614dc08f222b469b138e886e64bf3c40aa97ea0ae754934d30n, 0x0ac1e91c57d9da919fd6f59d2a40ff8ea3e41e24e247a387adf2584295d61c66n, 0x028a1621a94054b0c7f9a421353cd89d0fd67061aee99979d12e68f04e62d134n, 0x26b41802c071ea4c9632647ed059236e50c19c3fb3c96d09d02aae2a0dcd9dbcn, 0x2fb5dda8072bb72cbaac2f63e468215e05c9de06758db6a94af34384aedb462bn, 0x2212d3a0f5fccaf244ff3547fd823249ad8ab8ba2a18d383dd05c56ee894d850n, 0x1b041ad5b2f0684258e4dfaeea09be56a3276fdb19f44c015cd0c7eed465e2e3n, 0x0a01776bb22f4b6b8eccff33e76fded3144fb7e3ac14e846a91e64afb1500effn, 0x2b7b5674aaecc3cbf34d3f275066d549a4f33ae8c15cf827f7936440810ace43n, 0x29d299b80cd4489e4cf75779ed54b48c60b042257b78fc004c1b803381a3bdfdn, 0x1c46831d9a74529357641c219d721a74a427110032b5e1dd19dde30424be401en, 0x06d7626c953ccb72f37141dc34d578e036296c0657674f80739ae1d883e91269n, 0x28ffddc86f18c136c54002748e0c410edc5c440a3022cd960f108c71cda2930cn, 0x2e67f7ee5e4aa295f85deed09e400b17be67f1b7ed2ab6adb8ec0619f6fbc5e9n, 0x26ce38fa636c90630e97f25114a79a2dca56859ef759e53ce7abf22c24e80f27n, 0x2e6e07c3c95bf7c34dd7a01d00a7ffec42cb3d16a1f72721afacb4c4cfd35db1n, 0x2aa74f7597f0c9f45f91d7961c3a54fb8890d276612e1246384b1470da24d8ccn, 0x287d681a46a2faae2c7c090f668ab45b8a71313c1509183e2ec0ca639b7f73fen, 0x212bd19df812eaaef4a40600528f3d7da5d3106ff565aa3b11e29f3305e73c04n, 0x1154f7cf519186bf1aafb14b350eb860f97fd9740926dab93809c28404713504n, 0x1dff6385cb31f1c24637810a4bd1b16fbf5152905be36583da747e79661fc207n, 0x0e444582d22b4e76c081d34c44c18e424011a34d5476252863ea3c606b551e5cn, 0x0323c9e433ba66c4abab6638328f02f1815773e9c2846323ff72d3aab7e4eff8n, 0x12746bbd71791059193bba79cdec448f25b8cf002740112db70f2c6876a9c29dn, 0x1173b7d112c2a798fd9b9d3751842c75d466c837cf50d73efd049eb4438a2240n, 0x13d51c1090a1ad4876d1e555d7fed13da8e5713b25026ebe5fdb4808703243dan, 0x00874c1344a4ad51ff8dcb7cbd2d9743cb72743f0394efe7f4a58ebeb956baa1n, 0x22df22131aaab85865ce236b07f244fa0eea48d3546e97d6a32a562074fef08fn, 0x0bf964d2dbd25b908708b437a445fc3e984524a59101e6c18bf5eb05a919f155n, 0x09b18d9b917a55bca302be1f7f181e0e640b9d73a9ab298c69b435b5fc502f32n, 0x094f5534444fae36a4bfc1d5bf3dc05bfbbbc70a6365366dd6745a5067289e43n, 0x2999bab1a5f25210519fa6622af53a15a3e240c0da5701cb784fddc0dc23f01fn, 0x2f6898c07581f6371ca94db73710e88084301bce8a93d13669575a11b03a3d23n, 0x07268eaaba08bc19ec16d7e1318a4740565deb1e8e5742f862174b1a6866fccbn, 0x186279b003454db01339ff77113bc9eb62603e078e1c6689a6c9582c41a0529fn, 0x18a3f736509197d6e4915bdd04d3e5ddb67e2cc5de9a22750768e5524737172cn, 0x0a21fa1988cf38d877cc1e2ed24c808c725e2d4bcb2d3a007b5987b87085671dn, 0x15b285cbe26c467f1faf5ef6a64625228328c184a2c43bc00b36a135e785fba2n, 0x164b7062c4671cf08c08b8c3f9806d560b7775b7c902f5788cd28de3e779f161n, 0x0890ba0819ac0a6f86d9865fe7e50ef361c61d3d43b6e65d7a24f651249baa70n, 0x2fbea4d65d7ed425a42712e5a721e4eaa627ac5cb0eb878ccc2ee0aed543e922n, 0x0492bf383c36fa55540303a3b536f85e7b70a58e854ab9b9103d7f5f379abaaan, 0x05e91fe944e944104e20251c565142d61d6185a9ce85675f6a969d56292dc24en, 0x12fe5c2029e4b33893d463cb041acad0995b9621e6e49c3b7e380a76e36e6c1cn, 0x024154adf0255d47958f7723921474131f2629fadc89496906cd01dc6fa0784en, 0x18824a09e6afaf4a36ed2462a86bd0bad798815644f2bbde8813c13457a45550n, 0x0c8b482dba0ad51be9f255de0c3dbddddf84a630af68d50bbb06983e3d5d58a5n, 0x17325fd0ab635871363e0a1667d3b67c5a4fa67fcd6aaf86441392878fdb05e6n, 0x050ae95f6d2f1519122f5af67b690f31e550773fa8d18bf71cc6d0e911fa402en, 0x0f0d139a0e81e943038cb288d62636764bbb6295f07569885771ec84edc50c40n, 0x1c0f8697795689cdf70fd2f2c0f93d1a79b39ebc7a1b1c549dbbca7b8e747cd6n, 0x2bd0f940ad936b796d2bc2e048bc979e49be23a4b13598f9fe536a16dc1d81e6n, 0x27eb1be27c9c4e934778c09a0053337fa06ebb275e096d167ce54d1e96ee62cbn, 0x2e4889d830a67e5a8f96bdd3155a7ca3284fbd307d1f71b0f151be62548e2aean, 0x193fe3db0ab47d3c5d2ec5e9c5bd9983c9891f2cadc165db6064bbe6fcc1e305n, 0x2bf3086e96c36c7bce415907ad0c40ed6e9661c009679e4e37cb13027c83e525n, 0x12f16e2de6d4ad46a98cdb697c6cad5dd5e7e413f741ccf29ff2ea486e59bb28n, 0x2a72147d230119f3a0262e3653ddd19f33f3d5d6ec6c4bf0ad919b0343b92d2fn, 0x21be0e2c4bfd64e56dc47f957806dc5f0a2d9bcc26412e2977df79acc10ba974n, 0x0e2d7e1dc946d70b2749a3b54367b25a71b84fb911aa57ae137fd4b6c21b444an, 0x2667f7fb5a4fa1246170a745d8a4188cc31adb0eae3325dc9f3f07d4b92b3e2en, 0x2ccc6f431fb7400730a783b66064697a1550c12b08dfeb72830e107da78e3405n, 0x08888a94fc5a2ca34f0201462420001fae6dbee9e8ca0c242ec50621e38e6e5dn, 0x02977b34eeaa3cb6ad40dd42c9b6fdd7a0d2fbe753af88b36acfcd3ccbc53f2an, 0x120ccce13d28b75cfd6fb6c9ea13a648bfcfe0d7e6ff8e9610b5e9f971e16b9an, 0x09fad2269c4a8e93c81e1b9770ea098c92787a4575b2bd73a0bf2af32f86ff3cn, 0x026091fd3d4c44d50a4b310e4ac6f0fa0debdb70775eeb8af630cffb60092d6fn, 0x29404aa2ba565b77bb7fba9dfb6fc3212543cc56afad6afcb904fd2bca893994n, 0x2749475c399aaf39d4e87c2548695b4ef1ffd86590e0827de7201351b7c883f9n, 0x098c842322479f7239912b50424685cba2ebe2dc2e4da70ac7557dab65ffa222n, 0x18cef581222b647e31238e57fead7d5c758ace14c93c4da40191d0c053b51936n, 0x13177839c68a5080d4e746745e43711d3cbc0ca4a108f98d63b2aa681698de60n, 0x020ca696f531e43ec088f56f4b74325626cc4df712c0e5f0a907d88e5f0deffdn, 0x27230eede9cccfc9fa805a30fc548db693d13708c646841d16e028387c7ac022n, 0x01645911c1198b01d64fde34a342a1786497c05969a015439057d2fe75bb281cn, 0x2c323fe16481bf496e439c88341ce25f198971e14487056cfdca4a451a5d8643n, 0x0fc082dfe70728e8450bd2074c3e22e1b022c124d3bffe8b5af88ae6db5085c8n, 0x2052c174800db209d8cdca568dcc25b3be9642116ac4c77efe8a488b423521een, 0x28e420e10df2fbb5af96d621d55423190be351ce8129065a8dd9fd05b3ece9c0n, 0x25698ca5e24a1b799f783c4462a24db655d6ae1bdacd1cb549d6e0bc3ae5069an, 0x160a9981a5c89a57cf8ffbfa57d51049a297b61074422ac134d9b857d6984d35n, 0x21c91a39e145c3bc34d9b694b843f3bf8b7cebf59ddbb0a064642b069997f3d4n, 0x1ac8d80dcd5ee876d2b09345ef112345d6eaa029d93f03b6d10975461e41734cn, 0x0ab3e6ad0ecf8b8e7c1662a4174c52225d822895e2755544b8dbcea5657ce02cn, 0x1c675182512620ae27e3b0b917b3a21ca52ef3ef5909b4e1c5b2237cbdab3377n, 0x2cdbc998dfd7affd3d948d0c85bad2e2e37a4a3e07a7d75d0c8a9092ac2bed45n, 0x23b584a56e2117b0774bf67cc0dee33324337350309dff833e491a133bb63b2en, 0x1e9e2b310f60ba9f8cb73030a3c9d2a10d133bc6ba4ec1152f3d20de1465e9a5n, 0x0e01e365ba5b3031abc3e720140ae746c9ab5dab987520c460bcd4f1fa5b22dbn, 0x040884cdcfc64bfc7b7127340498d5c443382011b61c9a4b1387d85bc1264e68n, 0x190b1ee1205eb9500c74a3998f2bea36353f1724d6067ed0a0a17de311ef9668n, 0x1647c72aec6c4388d04f52fc23cd9c08c1dfcf65ce61e165fc28d1f832bd3b2cn, 0x2430006346a0145f799880cc4c8736269f5494d89fb48b02842e595b71e4541dn, 0x177b9a08343917e1365107a3da3ae7f69d853902bb16bacb3221850252b757afn, 0x04a420e642b11ae94e58862a68f5e32609cd53d0ae29423439b11d04666df4f8n, 0x25d0e0f739fb39fc105a88fab0afd810de2461858e956ccccdfabeddb6a25c8fn, 0x04476d91b7eff2fd85905cbf58651edc320cb15610eaed452c4d4ffa0c740a27n, 0x1090c0b68b3d7d7b8bc9ca2419eb8dea1c28f6d5e1250cb5e9780fd9ca286faen, 0x25393ce3b9256d50448a725c5c7cd5ad376f2d435855c10ebf2899cb5c6617ben, 0x25931c0c7371f4f1fc862f306e6e5830ed824388d6b9342697d144f0fab46630n, 0x2396cb501700bbe6c82aad51b0fb79cf8a4d353185d5808203f73f22afbf62f6n, 0x26a363483348b58954ea748a7129a7b0a3dc9068c3cca7b5b3f0ce03b8724884n, 0x27ca107ca204f2a18d6f1535b92c5478c99b893334215f6ba7a0e5b45fcd6897n, 0x26da28fc097ed77ce4662bde326b2cceac15f7301178581d8d2d02b3b2d91056n, 0x056ab351691d8bb3703e3055070ac9cc655774c1bb35d57572971ba56ee0cb89n, 0x2638b57f23b754aec76d109a2f481aa3c22547a11ffc50152d729af632376a90n, 0x304754bb8c57d60732f492c2605184fdc33e46a532bdec80ea7bc5519ede7cefn, 0x00d1727f8457ee03514f155b5806cbf748ec6857fc554010752ac93a9b7619acn, 0x00ee1f3c66fbc05c43ba295a303c72fab5bca86805ec9419c588e50947761fa3n, 0x0afafadcf5b4dd4a4a76b5a1d82415fd10a19fbcfc59078c61f9297eb675d972n, 0x0b2449f39746085e86ce45e8eed108ee65a234835a0a6a5ea8996d124dd04d0an, 0x206b0ce2f1b2c5b7c9f37b0045227095f6c6f071ec3bdda76a7ddf4823dd5dd6n, 0x0feba4fb87834c7cb696e67433628cd6caffc3a4ef20fea852c7e1029459409cn, 0x254dbfac74c49b0b8926752e084e02513b06f1315e6d70e18173e972336e55d3n, 0x0addb1372cee4e164655168c367559e19606c5bd17910aeb37719edfa0ca8762n, 0x26b25b7e257f3e97c799024fb019f65c6ca4d8d81b1ae16221a589d68831d759n, 0x090995b79acec240413b8d4c658787e5a4657b9ab00bdb5b1960b1059e113ba3n, 0x08dbdc2e21ef11f2c57299687843cea3eb0d8e40e99131f42974178d44f73b7bn, 0x09e8aba671481197679faf752a0f78e342fe9c491596ab6758f170939785179fn, 0x1deb05180e833e45659052a7ebaf816c7efd12a7f9eec94b7bc7c683f1363d5cn, 0x19a70ec6bdfc9098a926efbcc04aa9ee248997e8b2c24af335fd6523e5250879n, 0x21d773660adafb8a879986f9aab4890566353a3777d8a3f1eb93abe10bbf1f64n, 0x09f1890f72e9dc713e20ba637b89d5d397a6b01fcd667347f6f46617841c3901n, 0x05af459361eb454d2a300c61e446998d48fa1f897bf219d608c2145c33b111c3n, 0x0fa1a1d6829f0345664a66dc75a657335f336f15f340756cfa12fc850cc8b513n, 0x02e47a35bcc0c3a0bda0b1c0307ad543f4280fcf87f636f853655cf97a628bb0n, 0x14f773e9834c6bdeb8f90e78bf4c24b7203411460112491036621895204d0f12n, 0x102d98cf502ed843255cf19d29bc7d8e642abe7cfd639992ffb091962fc8f7ccn, 0x043dd5f4aa5a76dd4c47f6c65da7ca2320d4c73ad3294738cba686a7e91373c2n, 0x21833819c3337194a6c0d29a48d4f2676f0e7c79743a306f4cfdb2b26bd11efan, 0x0f281925cf5ee649b474a6819d116ca3eb4eca246c311ecadc53262a3cff2b53n, 0x0d3e2477a7b10beb44709c7746d6824edf625dd60504d5dc93ce662f15c238d6n, 0x2cd7f641bedbf66956ff8a01be9cde35d80f80ab51e73b49acbfc3eff5aefc44n, 0x29e95b492bf2f95f4d09380f98b74e389149d24045811d7a86dd861310463cf8n, 0x22da66bc62e8f011266efca86a6c810f9ae4c51af6ffeb57f8b3c50df83cc13en, 0x0fe6d30de7a82d163023491794f4aca3220db79e8129df3643072d841925554an, 0x0050e842a1299909123c46eff185c23ad312d03fef1adfecc7e07ecb298fd67fn, 0x2130a3a7b3221222be34cc53a42d7733666f9ddf714ed7c5885cbbdb63108c21n, 0x2df9ee294edf99e3d8d5883fe0566c24aa66731f34a93280e1d328e67b33c9fan, 0x1bf7d6e489ad8c0cf26eb68cc21ff54158132396dc250aeba4b6fc5fc3372762n, 0x0c602fa155be958761eaf739617ab136cf7b807728bf7fe35d4778d311780e54n, 0x2e50e2c5b36aa20532407d86b8d22d7d5154080a24972faeb63faf0121ed7f21n, 0x17c2510982a7b5825710d6290ec4f782f674995ee8409b42b459123b180332e1n, 0x0b0d52f03c8af7276803ecf2465b885b21337b538eabd2f6b2ab255f376b42a8n, 0x0f5633df1972b9455953d88a63f80647a9ac77c6c0f85d4561972dd8fab8bd14n, 0x0ebf7ad29ca13804e1422e939681155124780ff43e76e929035498130a7f1572n, 0x1aff13c81bda47e80b02962173bba343e18f94bee27c8a57661b1103a720ffe2n, 0x210449dbf5cf3061da2465be85505862d3f31de1a3b58ff35713be57efac6c07n, 0x088230c2794e50c57d75cd6d3c7b9dbe19d1e2f1d3001044b93ad1c3ee629817n, 0x1c408c256490b0a1da08dc464138dfc78cce9a9e16c7705617a4d6dbb20e7e3an, 0x074517e081eb4c1f22d1771200fb07658f7c77654d58440490dd6f557e9e3903n, 0x02d04e9c21df1dbd88524bdb203691b4cee5530559d6cf0fa05adf61e12fdcbfn, 0x2eb7a011b8bce91082e13ebd75de3b58eb9b4650dae9f11aa81db32cf1b67b13n, 0x2efda77ed35f4af0299f75d6e8a849b54d2ac6bf95368304e6030c18f0cf17b5n, 0x09199dcafd50ce642eddbeda65206d4f61a73d10852b8114c51b2440192ae064n, 0x268c5cfc446d399c4dd319db666a75b5cb655d8c1797e9fa76181cb4216e1562n, 0x2303a652c949071826b0e9a36c80578697b44e912cce6687012854eda11a18dcn, 0x27c53563b12a6ee2c3f041f31dc45922bc5353eb110868d237073f4efb35fbdfn, 0x1201a87eaf4ae618f02bd82d0a5109049969b5248cfe90f42c278f22615d2b0en, 0x2c43169439fcd69ead8214997bb069becafcb1ba2c51e5706cb4b43dab2a443dn, 0x0683597315359040ea03c45d6984c6894f46cbb36d702e3c4fb9847e6304d944n, 0x03545706706eab36afb93b128febd16fb0425e158314197b77795ad3a798d183n, 0x1a33c254ec117619d35f1fc051b31728740bed23a6a37870edb393b71a0c0e6bn, 0x1ffe6968a4470cd567b0c002281caf996e88f71e759b87e6f338e517f1690c78n, 0x0fd66e03ba8808ffecb059c899fd80f4140ddd5d2a5c4483107f4e02e355b393n, 0x263ab69f13b966f8197394552906b17e6c8617a7bdd5d74a7be3396b7fe013abn, 0x16a425e47d1110625054d5a165de413e3bd87d5aa3958fdd6eb7e03e39ba4046n, 0x2dc510a4719ec10cad752f03c673f0e253cc31d13e39e909fcc5f73af9138d9an, 0x24df8e8d856c5b5e1bd1cad23d07dda3423c5179329b7a82cb4aa709a94576e5n, 0x2bcc94ff4fc3c76f3cd5c68915a042e87628249a01b09561bdf24a6cdce5620fn, 0x076c1e88dc540c8d8de54e343df7c429d3295f52c38cffe6b48be86852da97dfn, 0x09b5f209a451ac431c051fb12d9a5e4fe40ee1601120947da990fb8e12cb46e1n, 0x205f17b0d8729e2eaa88d6a44135a6ab64e9424f55b0f1ea0683af75eb677c07n, 0x281c5c688836f6cf912638c38be046cd091681f0a41761720cdd1edf9f237029n, 0x1a053e6878e900f45f4d67448c471cf3009a44e7a02ea50e4afa44f2592621f5n, 0x100dc7d426debe3007fb7ceac84e4f5468efcb897e7bbee981742839d59e064cn, 0x17022672a016a957bb87e2cfadc8b75fb28905bdb62c82c80b1cb31b411e49c8n, 0x1086db7e2760fc8b71053a87ebe151239fb8b547182b170de0c27203f954f4d2n, 0x15384fe39d73b63302460ae4c2942fac2b41fb65a185536fb85dd24fd7584064n, 0x2ebb599fe9136d424bf4abc5342c6c7447b1a853205fcfb5519e551357709008n, 0x1b4b5e87cfb9262cfec3c0f0542e4c5a4cf278292b4ce3eed996fac6f4d37288n, 0x2465053ae50b6885801f3f82e302cafbbb4a7581bb4fba60b637febe659e5057n, 0x114f32edcdea09cd095c5bb5d38f1b97da9f05e18b3708bf6e0ab9d3d54859efn, 0x2bc70dfeb2baab2f6b387cd77be779ac2e5e5519f3d18123ee28d8c2543c7148n, 0x01c9bf7a203ce22b775e3a61ad7e77b6a78348b9f6ec68a412e49bfe32c05415n, 0x0514b0fe5909ea887bedb0295fbbcec355cfb575ff6a97cd9f4ad00ccb57ee9bn, 0x267c76ec81934cc81a132a8b058910a12092520b12a201af03e3202d7b6c1b7en, 0x29170e3322b3d8d5c78c84babbb470adf1622493ce83e95cfb151cf757bde5d6n, 0x019f6a8124b19e33af33e5d3873f9c335c6f09a45486cab536dd596ca41d9519n, 0x1904aa4d6908544a8b348e9db1981c27009ed8ea171518ae5405d036242b60e9n, 0x26f17873949bc679f7f043956694e422b3cee1de9dd6f6473b932a476455ff1an, 0x1ac668f612b8243c193b33720b8aa54040c476031197131ebdcac9b18bc48f75n, 0x0996d961a75c0d07196dae45bf624766ccfbf8555be9796da52f81568ef0663dn, 0x030c97e1b8cad1d4fd50d1b4383fbe6674d171f99c63febb5425b395c24fc819n, 0x06e3ad6a46900e2d3953370255b68f89b3e523f1fe502642ee226f2d8bd0848fn, 0x1d6b3755331cd0216b6880e42f9880f565cb94b0e0455153a329890588cc916en, 0x28e4dcba4b96f12a59b041535e730ac8c35189dc0b85ac033dd38c08bae531f2n, 0x08b6086046a835508ccf484f2974b6a6b0712a476260376c7a3b3e4bc4a47a14n, 0x162cd2ca7fe3b5f1444bcec97812019bb6fd85fba6a0536a89643e15b9bb3b52n, 0x28f1e03baaea9bbc05af5b11937e4f5cb5c9a9c1192063d1998c01c64d483a76n, 0x1bdb062778d7c15da395af2734c25faa0127d2aab4aa71366031a0bb6791ce10n, 0x2375839502e09890cb2914e829627e0e0fc98870b2324a8b50329ebdd24749cbn, 0x1fa8662fbcb61fb3ad7c55668dc9423a332dc87cfb2df456e92d33611ed7bb50n, 0x1e4fad2dd6b0a6f1f8707f721716c8a446e2fb2c47a5138f3f7f9736079d7694n, 0x211256d16c7269fd6df6f5fcdd1fa788ba3bd050059f53d261b0f5f13731ffe7n, 0x2e49084b336eceaa4f8e2a2e6af08318f42060e574dda341f4a1079b12bcc5a5n, 0x0ce19f54cdc39f7f3bf35192ac6808211aecea08dfe14cab758d25891fb00bb9n, 0x0011c5d56c390e893cc394221261d8748dc60451e4ae4e1c84a8468bab2c14cbn, 0x17d79ff06b63ac2a8a9e05ee6af3dbb7ca60e17bfa39b47514a8cd8051579b4cn, 0x19a7d3a446cb5393dc74560093592b06b1a8b35cd6416a2ecab00173639015fan, 0x030c00a0933dcdba2a808b2e1b9282f331f04596d8928da7aa6c3c97237037a6n, 0x16bcb447ce2d50f3ae25ad080695382e935d2d00184c4acc9370be8aab64139cn, 0x12341b46b0150aa25ea4ec8715312997e62124f37cab7b6d39255b7cd66feb1dn, 0x0e86d13917f44050b72a97b2bf610c84002fc28e296d1044dc89212db6a49ff4n, 0x08e6eb4089d37d66d357e00b53d7f30d1052a181f8f2eb14d059025b110c7262n, 0x2ea123856245f6c84738d15dd1481a0c0415ccb351a1e0cee10c48ce97ca7b18n, 0x2dca72b2ebcab8c23446e00330b163104195789025413abf664db0f9c84dfa6fn, 0x06ff9ed50d327e8463329f585ec924b3f2f6b4235f036fa4c64a26cbd42b6a6bn, 0x246a10b7e3e0089947f7c9bda3d54df8e2a60e0cca84ea2ac630a4535afbf730n, 0x22a63501c5f04b9018719ed99d700ee52f846a715ae67ad75c96b39d688b6691n, 0x2f4c50477f7fd9c671799ac5d2e224cdb9164f58351d8aa140ec07e514fae937n, 0x10ffb7aad1f51c7d13b17f4d876d9a1e38f0ba8a4a23d4b50cda32cad851567en, 0x0e9cefddc3c2d3bea4d39722532d5420784027352187e7af1a056935c35803aen, 0x07af84a4d3141e7ac23352e6dc6ea4afa1656f96a33c8978a3e83bdd4ba62b41n, 0x2d9e31a10aebc761f8de00d14b1e566d1a39323d6e89b638e940f3ec8a22c3c5n, 0x27f19a6532e66b5333db1afd592f66f1d36034b314dad8447656747be27e64c7n, 0x0058fa3c8454d63354b2024c3b4a577a180ed99f8f3155cd7e4d617d47d07ffdn, 0x041627b6715b780967957c080699343eb0414a205d3a175d708964956816a5d5n, 0x006ac49dd9253edc7f632e57b958ccecd98201471cf1f66589888f12b727c52dn, 0x0131adffd8bd7254b1d8c3616bbe3386ec0c9c0d6d25a9a4ec46a6bf18301398n, 0x1c4a6f52c9fccf7a4138e413ef62a28377977ad7e25e49a3cf030e1cd8f9f5b6n, 0x03f2a6be51ec677f946551b3860ea479fee048ae2078aeb7d1f7958d2c2645f6n, 0x2da770aad2c2eb09391a0cb78ef3a9648a1372d8543119564d7376396b8ddc62n, 0x15278463665f74cddc1802febfab02cec9d45fe866c359c738062afb75d64a03n, 0x12fe278aa36544eac9731027090518d434e38ea966a08a6f8d580638ac54c773n, 0x149b9c802182558a4c45d119d3f4cc7fd8587604ca4f0d6e21b06ff30b6a23b6n, 0x0812e7b4d847bc8517d19319772f3c9855e044fd60dbac9a0adc4959b691dfe4n, 0x02ed8d8ddeafe3d9d8df7f28a0bfaa7f555813c7e7503aea2a66973703a0c61bn, 0x0ebd073ba0537b514deb6029f921029e55e5e4d9a03d6b6ba1304038662d4db8n, 0x15c754d5b14b2c4205c6ba8d2ccd028255b3e792c6afa08b44ee75b62eff9f59n, 0x169515c89ac5479db0ed8fa6fa311b391cc1235270f4cbc5c29e7cbc30e8732an, 0x25479fbfb3a68f982388f2621001101608bdc29f6ff037696d9161f5cd9a4fefn, 0x14475c4bd520451f3c852cb0311a578ca7f8e6e972182196ce09486e94be6071n, 0x045a691066cc66bec9baf2798833a1dfd3a847502aec8d5f5c4e73363d097799n, 0x26029c0c267c799fb833ac8a11e3a3f0147a8ca037221b90013b8bcb37eba683n, 0x163facb34ff572fbf7c946969c1c260873ce12a6a94a3e45b8101d5b948d1641n, 0x2c714e96e1913b351d969320cc69d5ec13e06a6275e58688af8ee00c4240ee28n, 0x1c1661e2a7ce74b75aba84665ecd2bf9ddd6268f06debfe2d52b804eff1d5fa6n, 0x06a69ae795ee9bfe5e5af3e6619a47d26635b34c2a0889fea8c3c068b7dc2c71n, 0x113d58535d892115c5d28b4c19a3609374dbdbadf54195c731416c85d731d46an, 0x2ab89102e2b8d5e638ff97d761da6042e534f1ff47f7917a2ca1a74063b46101n, 0x03c11ca79e41fdfe962730c45e699546349031893da2b4fd39804fd6a15ad1b3n, 0x27096c672621403888014ddbbbfc9da1f7f67b4d4cfe846c6adf040faaf2669cn, 0x2de32ad15497aef4d504d4deeb53b13c66db790ce486130caa9dc2b57ef5be0dn, 0x0dc108f2b0a280d2fd5d341310722a2d28c738dddaec9f3d255754448eefd001n, 0x1869f3b763fe8164c96858a1bb9efad5bcdc3eebc409be7c7d34ca50365d832fn, 0x022ed3a2d9ff31cbf82559fe6a911843b616945e16a568d48c6d33767129682dn, 0x2155d6005210169e3944ed1365bd0e7292fca1f27c19c26610c6aec077d026bcn, 0x0de1ba7a562a8f7acae93263f5f1b4bbec0c0556c91af3db3ea5928c8caeae85n, 0x05dbb4406024beabcfce5bf46ec7da38126f740bce8d637b6351dfa7da902563n, 0x05d4149baac413bed4d8dc8ad778d32c00e789e3fcd72dccc97e5427a368fd5en, 0x01cdf8b452d97c2b9be5046e7397e76ff0b6802fa941c7879212e22172c27b2en, 0x1fc6a71867027f56af8085ff81adce33c4d7c5015eced8c71b0a22279d46c07cn, 0x1040bef4c642d0345d4d59a5a7a3a42ba9e185b75306d9c3568e0fda96aaafc2n, 0x16b79c3a6bf316e0ff2c91b289334a4d2b21e95676431918a8081475ab8fad0dn, 0x20dff1bc30f6db6b434b3a1387e3c8c6a34070e52b601fc13cbe1cdcd59f474en, 0x0212ac2ab7a6eaaec254955030a970f8062dd4171a726a8bdfb7fd8512ae060dn, 0x2f29377491474442869a109c9215637cb02dc03134f0044213c8119f6996ae09n, 0x0984ca6a5f9185d525ec93c33fea603273be9f3866aa284c5837d9f32d814bfan, 0x0d080a6b6b3b60700d299bd6fa81220de491361c8a6bd19ceb0ee9294b24f028n, 0x0e65cd99e84b052f6789530638cb0ad821acc85b6400264dce929ed7c85a4544n, 0x2e208875bc7ac1224808f72c716cd05ee30e3d20380ff6a655975da12736920bn, 0x2989f3ae477c2fd376a0b0ff3d7dfac1ae2e3b894afd29f64a60d1aa8592bad5n, 0x11361ce544e941379222d101e6fac0ce918106a463290a3e3a74c3cea7189459n, 0x1e8d014b86cb5a7da539e10c173f6a75d122a822b8fb366c34c8bd05a2061438n, 0x173f65adec8deee27ba812ad29558e23a0c2324167ef6c91212ee2c28ee98733n, 0x01c36daaf9f01f1bafee8bd0c779ac3e5da5df7ad45499d0991bd695310eddd9n, 0x1353acb08c05adb4aa9ab1c485bb85fff277d1a3f2fc89944a6f5741f381e562n, 0x2e5abd2537207cad1860e71ea1188ee4009d33deb4f93aeb20f1c87a3b064d34n, 0x191d5c5edaef42d3d02eedbb7ab8562513deb4eb34913a13421726ba8f69455cn, 0x11d7f8d1f269264282a263fea6d7599d82a04c74c127de9dee7939dd2dcd089en, 0x04218fde366829ed90f79ad5e67997973445cb4cd6bc6f951bad085286cac971n, 0x0070772f7cf52453048397ca5f47a202027b73b489301c3227b71c730d76d6ddn, 0x038a389baef5d9a7c865b065687a1d9b67681a98cd051634c1dc04dbe3d2b861n, 0x09a5eefab8b36a80cda446b2b4b59ccd0f39d00966a50beaf19860789015a6e5n, 0x01b588848b8b47c8b969c145109b4b583d9ec99edfacb7489d16212c7584cd8cn, 0x0b846e4a390e560f6e1af6dfc3341419545e5abfa323d817fed91e30d42954a6n, 0x23a6679c7d9adb660d43a02ddb900040eb1513bc394fc4f985cabfe85ce72fe3n, 0x2e0374a699197e343e5caa35f1351e9f4c3402fb7c85ecccf72f31d6fe089254n, 0x0752cd899e52dc4d7f7a08af4cde3ff64b8cc0b1176bb9ec37d41913a7a27b48n, 0x068f8813127299dac349a2b6d57397a50275142b664b802c99e2873dd7ae55a7n, 0x2ba70a102355d549677574167434b3f986872d04a295b5b8b374330f2da202b5n, 0x2c467af88748abf6a334d1df03b5521309f9099b825dd289b8609e70a0b50828n, 0x05c5f20bef1bd82701009a2b448ae881e3a52c2d1a31957296d29e5763e8f497n, 0x0dc6385fdc567be5842a381f6006e2c60cd083a2c649d9f23ac8c9fe61b73871n, 0x142d3983f3dc7f7e19d49911b8670fa70378d5b84150d25ed255baa8114b369cn, 0x29a01efb2f6aa894fd7e6d98c96a0fa0f36f86a7a99aa35c00fa18c1b2df67bfn, 0x0525ffee737d605138c4a5066644ec630ab9e8afc64555b7d2a1af04eb613a76n, 0x1e807dca81d79581f076677ca0e822767e164f614910264ef177cf4238301dc8n, 0x0385fb3f89c74dc993510816472474d34c0223e0f733a52fdba56082dbd8757cn, 0x037640dc1afc0143e1a6298e53cae59fcfabd7016fd6ef1af558f337bab0ea01n, 0x1341999a1ed86919f12a6c5260829eee5fd56cf031da8050b7e4c0de896074b4n, 0x069eb075866b0af356906d4bafb10ad773afd642efdcc5657b244f65bed8ece7n, 0x171c0b81e62136e395b38e8e08b3e646d2726101d3afaa02ea1909a619033696n, 0x2c81814c9453f51cb6eb55c311753e84cbbdcb39bfe696f95575107502acced8n, 0x29d843c0415d35d9e3b33fadcf274b2ab04b39032adca92ce39b8a86a7c3a604n, 0x085d6a1070f3513d8436bccdabb78750d8e15ea5947f2cdaa7669cf3fae7728bn, 0x11820363ed541daa10a44ba665bf302cdbf1dd4e6706b02c9e2a5cda412fc394n, 0x201935a58f5c57fc02b60d61a83785bddfd3150e05f1df5d105840b751a16317n, 0x0a8c2820c56971aae27a952abd33a03d46794eedd686cd8ecfed610e87c02e9an, 0x180638ff301a64ca04abd6d0bd7500b6650b65ff33e6be1fd50dbc163a281877n, 0x095c716266f1de59044f97114a4158a3f85ca8a937cfbec63e9b321a812dd36bn, 0x17c31ea02fbc378320d86ffed6c7ca1583b618c5c1a687818d4087a497d73490n, 0x05b86c4bb8ef318b6a7227e4192d149d3c17a9764ccd660de4d50a77f192a91bn, 0x265bc95df4a4c4876ff70d7ea2fde2c7ab15f4a6ae0d237cd6ce74ba986c7a7bn, 0x24752b47bc6c6bc8d9bbe48f5fef2f6908701739c5f5b4b3d6c886d4715c7929n, 0x14814a1e0f492a4ea0d86e527a96482178d624b98da96ee5e583b9324d974efen, 0x10def931073b6479bd60577378f29381997c8e041d3cfb3dc7523bca906f00bdn, 0x14f7ae770bf7e95f7f706c0d8ab4ed03fa0b880d28c69d031b4592c98610175fn, 0x1aef50a0cee751b59f926af40e8035d19decc9d428ebe4e775c5cc9dce1ce589n, 0x041935607172f68eba65ca60068dfe3b086c2a2d57d09602951214b57e73cf5an, 0x26863e9dd24255d1573bd083959b856c0493fbefe83c819837a151d3bf452cb8n, 0x2036efb6f9830965eb3d7a068bd087c9f5adf251ba62052c652738e63ff8b3afn, 0x0c712a975b74dc9d766b639a029969ca30be4f75a753f854b00fa4f1b4f4ee9bn, 0x08014dab3cd1667e27afc99bfac1e6807afdff6456492ca3375731d387539699n, 0x198d07192db4fac2a82a4a79839d6a2b97c4dd4d37b4e8f3b53009f79b34e6a4n, 0x29eb1de42a3ad381b23b4131426897a32709b29d53bb946dfd15784d1f63e572n]
];
var MDS_MATRICES = [
  [
    [0x066f6f85d6f68a85ec10345351a23a3aaf07f38af8c952a7bceca70bd2af7ad5n, 0x2b9d4b4110c9ae997782e1509b1d0fdb20a7c02bbd8bea7305462b9f8125b1e8n],
    [0x0cc57cdbb08507d62bf67a4493cc262fb6c09d557013fff1f573f431221f8ff9n, 0x1274e649a32ed355a31a6ed69724e1adade857e86eb5c3a121bcd147943203c8n]
  ],
  [
    [0x109b7f411ba0e4c9b2b70caf5c36a7b194be7c11ad24378bfedb68592ba8118bn, 0x16ed41e13bb9c0c66ae119424fddbcbc9314dc9fdbdeea55d6c64543dc4903e0n, 0x2b90bba00fca0589f617e7dcbfe82e0df706ab640ceb247b791a93b74e36736dn],
    [0x2969f27eed31a480b9c36c764379dbca2cc8fdd1415c3dded62940bcde0bd771n, 0x2e2419f9ec02ec394c9871c832963dc1b89d743c8c7b964029b2311687b1fe23n, 0x101071f0032379b697315876690f053d148d4e109f5fb065c8aacc55a0f89bfan],
    [0x143021ec686a3f330d5f9e654638065ce6cd79e28c5b3753326244ee65a1b1a7n, 0x176cc029695ad02582a70eff08a6fd99d057e12e58e7d7b6b16cdfabc8ee2911n, 0x19a3fc0a56702bf417ba7fee3802593fa644470307043f7773279cd71d25d5e0n]
  ],
  [
    [0x236d13393ef85cc48a351dd786dd7a1de5e39942296127fd87947223ae5108adn, 0x277686494f7644bbc4a9b194e10724eb967f1dc58718e59e3cedc821b2a7ae19n, 0x023db68784e3f0cc0b85618826a9b3505129c16479973b0a84a4529e66b09c62n, 0x1d359d245f286c12d50d663bae733f978af08cdbd63017c57b3a75646ff382c1n],
    [0x2a75a171563b807db525be259699ab28fe9bc7fb1f70943ff049bc970e841a0cn, 0x083abff5e10051f078e2827d092e1ae808b4dd3e15ccc3706f38ce4157b6770en, 0x1a5ad71bbbecd8a97dc49cfdbae303ad24d5c4741eab8b7568a9ff8253a1eb6fn, 0x0d745fd00dd167fb86772133640f02ce945004a7bc2c59e8790f725c5d84f0afn],
    [0x2070679e798782ef592a52ca9cef820d497ad2eecbaa7e42f366b3e521c4ed42n, 0x2e18c8570d20bf5df800739a53da75d906ece318cd224ab6b3a2be979e2d7eabn, 0x0fa86f0f27e4d3dd7f3367ce86f684f1f2e4386d3e5b9f38fa283c6aa723b608n, 0x03f3e6fab791f16628168e4b14dbaeb657035ee3da6b2ca83f0c2491e0b403ebn],
    [0x2f545e578202c9732488540e41f783b68ff0613fd79375f8ba8b3d30958e7677n, 0x23810bf82877fc19bff7eefeae3faf4bb8104c32ba4cd701596a15623d01476en, 0x014fcd5eb0be6d5beeafc4944034cf321c068ef930f10be2207ed58d2a34cdd6n, 0x00c15fc3a1d5733dd835eae0823e377f8ba4a8b627627cc2bb661c25d20fb52an]
  ],
  [
    [0x251e7fdf99591080080b0af133b9e4369f22e57ace3cd7f64fc6fdbcf38d7da1n, 0x25fb50b65acf4fb047cbd3b1c17d97c7fe26ea9ca238d6e348550486e91c7765n, 0x293d617d7da72102355f39ebf62f91b06deb5325f367a4556ea1e31ed5767833n, 0x104d0295ab00c85e960111ac25da474366599e575a9b7edf6145f14ba6d3c1c4n, 0x0aaa35e2c84baf117dea3e336cd96a39792b3813954fe9bf3ed5b90f2f69c977n],
    [0x2a70b9f1d4bbccdbc03e17c1d1dcdb02052903dc6609ea6969f661b2eb74c839n, 0x281154651c921e746315a9934f1b8a1bba9f92ad8ef4b979115b8e2e991ccd7an, 0x28c2be2f8264f95f0b53c732134efa338ccd8fdb9ee2b45fb86a894f7db36c37n, 0x21888041e6febd546d427c890b1883bb9b626d8cb4dc18dcc4ec8fa75e530a13n, 0x14ddb5fada0171db80195b9592d8cf2be810930e3ea4574a350d65e2cbff4941n],
    [0x2f69a7198e1fbcc7dea43265306a37ed55b91bff652ad69aa4fa8478970d401dn, 0x001c1edd62645b73ad931ab80e37bbb267ba312b34140e716d6a3747594d3052n, 0x15b98ce93e47bc64ce2f2c96c69663c439c40c603049466fa7f9a4b228bfc32bn, 0x12c7e2adfa524e5958f65be2fbac809fcba8458b28e44d9265051de33163cf9cn, 0x2efc2b90d688134849018222e7b8922eaf67ce79816ef468531ec2de53bbd167n],
    [0x0c3f050a6bf5af151981e55e3e1a29a13c3ffa4550bd2514f1afd6c5f721f830n, 0x0dec54e6dbf75205fa75ba7992bd34f08b2efe2ecd424a73eda7784320a1a36en, 0x1c482a25a729f5df20225815034b196098364a11f4d988fb7cc75cf32d8136fan, 0x2625ce48a7b39a4252732624e4ab94360812ac2fc9a14a5fb8b607ae9fd8514an, 0x07f017a7ebd56dd086f7cd4fd710c509ed7ef8e300b9a8bb9fb9f28af710251fn],
    [0x2a20e3a4a0e57d92f97c9d6186c6c3ea7c5e55c20146259be2f78c2ccc2e3595n, 0x1049f8210566b51faafb1e9a5d63c0ee701673aed820d9c4403b01feb727a549n, 0x02ecac687ef5b4b568002bd9d1b96b4bef357a69e3e86b5561b9299b82d69c8en, 0x2d3a1aea2e6d44466808f88c9ba903d3bdcb6b58ba40441ed4ebcf11bbe1e37bn, 0x14074bb14c982c81c9ad171e4f35fe49b39c4a7a72dbb6d9c98d803bfed65e64n]
  ]
];
var C = ROUND_CONSTANTS.map((width) => width.map((c) => FIELD.e(c)));
var M = MDS_MATRICES.map((width) => width.map((row) => row.map((m) => FIELD.e(m))));
function pow5(a) {
  const a2 = FIELD.square(a);
  return FIELD.mul(a, FIELD.square(a2));
}
function toUnsignedDecimal(value) {
  let n = BigInt(FIELD.toString(value));
  if (n < 0n) n += BN254_FIELD_MODULUS;
  return n.toString();
}
function toFieldElement(value) {
  let n;
  if (typeof value === "bigint") n = value;
  else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new InvalidInputError("Poseidon inputs must be safe integers, strings or bigints");
    }
    n = BigInt(value);
  } else {
    const trimmed = value.trim();
    if (/^0x[0-9a-fA-F]+$/.test(trimmed)) n = BigInt(trimmed);
    else if (/^[0-9]+$/.test(trimmed)) n = BigInt(trimmed);
    else throw new InvalidInputError(`Invalid field element: ${value}`);
  }
  if (n < 0n || n >= BN254_FIELD_MODULUS) n = (n % BN254_FIELD_MODULUS + BN254_FIELD_MODULUS) % BN254_FIELD_MODULUS;
  return FIELD.e(n);
}
function poseidonHash(inputs) {
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 4) {
    throw new InvalidInputError("Poseidon requires between 1 and 4 inputs", { count: inputs?.length });
  }
  const width = inputs.length + 1;
  const idx = width - 2;
  const c = C[idx];
  const m = M[idx];
  const nRoundsP = N_ROUNDS_P[idx];
  let state = [FIELD.zero, ...inputs.map(toFieldElement)];
  for (let r = 0; r < N_ROUNDS_F + nRoundsP; r++) {
    state = state.map((a, i) => FIELD.add(a, c[r * width + i]));
    if (r < N_ROUNDS_F / 2 || r >= N_ROUNDS_F / 2 + nRoundsP) {
      state = state.map(pow5);
    } else {
      state[0] = pow5(state[0]);
    }
    state = state.map(
      (_, i) => state.reduce((acc, a, j) => FIELD.add(acc, FIELD.mul(m[i][j], a)), FIELD.zero)
    );
  }
  return BigInt(toUnsignedDecimal(state[0]));
}
function poseidonHashDecimal(inputs) {
  return poseidonHash(inputs).toString();
}
function fieldToHex(value) {
  const n = BigInt(value);
  if (n < 0n || n >= BN254_FIELD_MODULUS) {
    throw new InvalidInputError("Field element out of range", { value: String(value) });
  }
  return "0x" + n.toString(16).padStart(64, "0");
}
function fieldFromBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new InvalidInputError("Expected a Uint8Array");
  }
  let n = 0n;
  for (const byte of bytes) n = n << 8n | BigInt(byte);
  return n % BN254_FIELD_MODULUS;
}
function labelToField(label) {
  if (typeof label !== "string") throw new InvalidInputError("Label must be a string");
  let n = 0n;
  for (const byte of new TextEncoder().encode(label)) n = n << 8n | BigInt(byte);
  return n % BN254_FIELD_MODULUS;
}
function assertSecret(secret) {
  if (!(secret instanceof Uint8Array) || secret.length !== 32) {
    throw new InvalidInputError("Secret must be a 32-byte Uint8Array");
  }
}
function deriveIdentityCommitment(secret) {
  assertSecret(secret);
  return poseidonHashDecimal([DOMAIN_TAGS.IDENTITY_COMMITMENT, fieldFromBytes(secret)]);
}
function deriveNullifier(secret, pollId) {
  assertSecret(secret);
  if (typeof pollId !== "string" || pollId.trim() === "") {
    throw new InvalidInputError("Poll ID is required");
  }
  const pollHash = poseidonHash([DOMAIN_TAGS.NULLIFIER, labelToField(pollId)]);
  return poseidonHashDecimal([DOMAIN_TAGS.NULLIFIER, fieldFromBytes(secret), pollHash]);
}
function deriveTrapdoor(secret) {
  assertSecret(secret);
  return poseidonHashDecimal([DOMAIN_TAGS.TRAPDOOR, fieldFromBytes(secret)]);
}
function deriveCircuitCommitment(secret, salt, blindingFactor) {
  return poseidonHashDecimal([DOMAIN_TAGS.IDENTITY_COMMITMENT, secret, salt, blindingFactor]);
}
function deriveCircuitNullifier(secret, daoId, proposalId) {
  return poseidonHashDecimal([secret, daoId, proposalId]);
}
function deriveCircuitClaimNullifier(secret, daoId, proposalId) {
  return poseidonHashDecimal([secret, daoId, proposalId, DOMAIN_TAGS.CLAIM]);
}
function generateSecret() {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    return globalThis.crypto.getRandomValues(new Uint8Array(32));
  }
  const nodeCrypto = require("crypto");
  return nodeCrypto.randomBytes(32);
}

// src/prove.ts
function assertSecret2(secret) {
  if (!(secret instanceof Uint8Array) || secret.length !== 32) {
    throw new InvalidInputError("Identity secret must be a 32-byte Uint8Array");
  }
}
function assertMerkleProof(proof) {
  if (!proof || typeof proof.root !== "string" || proof.root.trim() === "") {
    throw new InvalidInputError("Merkle root is required");
  }
  if (!Array.isArray(proof.siblings) || !Array.isArray(proof.pathIndices)) {
    throw new InvalidInputError("Merkle siblings and pathIndices arrays are required");
  }
  if (proof.siblings.length !== proof.pathIndices.length) {
    throw new InvalidInputError("Merkle siblings and pathIndices must have the same length");
  }
  for (const index of proof.pathIndices) {
    if (index !== 0 && index !== 1) {
      throw new InvalidInputError("Merkle path indices must be 0 or 1");
    }
  }
}
function toFieldString(value, label) {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new InvalidInputError(`${label} must be a safe integer`);
    return BigInt(value).toString();
  }
  if (typeof value === "bigint") return (value % BN254_FIELD_MODULUS).toString();
  const trimmed = value.trim();
  if (/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(trimmed)) return (BigInt(trimmed) % BN254_FIELD_MODULUS).toString();
  return poseidonHash([DOMAIN_TAGS.NULLIFIER, labelToField(trimmed)]).toString();
}
function withAbort(work, signal) {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(new AbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new AbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}
async function proveWithArtifacts(inputs, artifacts, options = {}) {
  if (options.signal?.aborted) throw new AbortError();
  if (!artifacts?.wasm?.byteLength || !artifacts?.zkey?.byteLength) {
    throw new ProofGenerationError("Circuit artifacts are missing or empty");
  }
  try {
    const snarkjs = await import("snarkjs");
    const groth162 = snarkjs.groth16;
    const result = await withAbort(groth162.fullProve(inputs, artifacts.wasm, artifacts.zkey), options.signal);
    const proof = result.proof;
    if (proof.protocol !== "groth16" || proof.curve !== "bn128") {
      throw new ProofGenerationError("snarkjs produced an unexpected proof format", { proof });
    }
    return { proof, publicSignals: result.publicSignals.map((s) => String(s)) };
  } catch (err) {
    if (err instanceof AbortError || err instanceof ProofGenerationError) throw err;
    throw new ProofGenerationError("Groth16 proof generation failed", { cause: err });
  }
}
function buildVoteCircuitInputs(params) {
  assertSecret2(params.identitySecret);
  assertMerkleProof(params.merkleProof);
  if (!params.pollId || !params.choice) throw new InvalidInputError("Poll ID and choice are required");
  const secret = fieldFromBytes(params.identitySecret);
  const daoId = toFieldString(params.daoId ?? params.pollId, "daoId");
  const proposalId = toFieldString(params.proposalId ?? params.pollId, "proposalId");
  const voteChoice = toFieldString(params.choice, "choice");
  const numCandidatesValue = params.numCandidates ?? Number(voteChoice) + 1;
  if (!Number.isSafeInteger(numCandidatesValue) || numCandidatesValue <= Number(voteChoice)) {
    throw new InvalidInputError("numCandidates must be greater than the vote choice");
  }
  const salt = params.salt ? toFieldString(params.salt, "salt") : poseidonHash([DOMAIN_TAGS.TRAPDOOR, secret]).toString();
  const blindingFactor = params.blindingFactor ? toFieldString(params.blindingFactor, "blindingFactor") : poseidonHash([DOMAIN_TAGS.NULLIFIER, secret, salt]).toString();
  const nullifier = poseidonHash([secret, daoId, proposalId]).toString();
  return {
    root: toFieldString(params.merkleProof.root, "root"),
    nullifier,
    daoId,
    proposalId,
    voteChoice,
    numCandidates: String(numCandidatesValue),
    secret: secret.toString(),
    salt,
    blindingFactor,
    pathElements: params.merkleProof.siblings.map((s) => toFieldString(s, "sibling")),
    pathIndices: params.merkleProof.pathIndices.map((i) => String(i))
  };
}
function buildClaimCircuitInputs(params) {
  assertSecret2(params.identitySecret);
  assertMerkleProof(params.membershipProof);
  if (!params.daoId) throw new InvalidInputError("DAO ID is required");
  const secret = fieldFromBytes(params.identitySecret);
  const daoId = toFieldString(params.daoId, "daoId");
  const proposalId = toFieldString(params.proposalId ?? params.daoId, "proposalId");
  const salt = params.salt ? toFieldString(params.salt, "salt") : poseidonHash([DOMAIN_TAGS.TRAPDOOR, secret]).toString();
  const voteNullifier = params.voteNullifier ? toFieldString(params.voteNullifier, "voteNullifier") : poseidonHash([secret, daoId, proposalId]).toString();
  const claimNullifier = params.claimNullifier ? toFieldString(params.claimNullifier, "claimNullifier") : poseidonHash([secret, daoId, proposalId, DOMAIN_TAGS.CLAIM]).toString();
  return {
    root: toFieldString(params.membershipProof.root, "root"),
    voteNullifier,
    claimNullifier,
    daoId,
    proposalId,
    secret: secret.toString(),
    salt,
    pathElements: params.membershipProof.siblings.map((s) => toFieldString(s, "sibling")),
    pathIndices: params.membershipProof.pathIndices.map((i) => String(i))
  };
}
async function generateVoteProof(params, options = {}) {
  assertCircuitReady(options.circuitName ?? params.circuitName ?? "vote");
  const artifacts = getKey(options.circuitName ?? params.circuitName ?? "vote");
  return proveWithArtifacts(buildVoteCircuitInputs(params), artifacts, options);
}
async function generateClaimProof(params, options = {}) {
  assertCircuitReady(options.circuitName ?? params.circuitName ?? "claim");
  const artifacts = getKey(options.circuitName ?? params.circuitName ?? "claim");
  return proveWithArtifacts(buildClaimCircuitInputs(params), artifacts, options);
}
var NODE_WORKER_SOURCE = `
const { parentPort, workerData } = require('worker_threads');
(async () => {
  try {
    const snarkjs = require(workerData.snarkjsPath);
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      workerData.inputs, workerData.wasm, workerData.zkey
    );
    parentPort.postMessage({ ok: true, proof, publicSignals: publicSignals.map(String) });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: String(err && err.message || err) });
  }
})();
`;
var BROWSER_WORKER_SOURCE = `
self.onmessage = async (event) => {
  const { inputs, wasm, zkey, snarkjsUrl } = event.data;
  try {
    importScripts(snarkjsUrl);
    const result = await self.snarkjs.groth16.fullProve(inputs, wasm, zkey);
    self.postMessage({ ok: true, proof: result.proof, publicSignals: result.publicSignals.map(String) });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message || err) });
  }
};
`;
function detectWorkerRuntime(options) {
  if (options.workerScriptUrl) return typeof Worker !== "undefined" ? "browser" : null;
  if (typeof process !== "undefined" && process.versions?.node) return "node";
  if (typeof Worker !== "undefined" && typeof options.snarkjsUrl === "string") return "browser";
  return null;
}
async function proveInWorker(inputs, artifacts, options) {
  const runtime = detectWorkerRuntime(options);
  if (!runtime) {
    return proveWithArtifacts(inputs, artifacts, options);
  }
  const timeoutMs = options.workerTimeoutMs ?? 5 * 60 * 1e3;
  if (runtime === "node") {
    let WorkerCtor;
    let snarkjsPath = "snarkjs";
    try {
      WorkerCtor = (await import("worker_threads")).Worker;
      const { createRequire } = await import("module");
      snarkjsPath = createRequire(process.cwd() + "/").resolve("snarkjs");
    } catch {
      return proveWithArtifacts(inputs, artifacts, options);
    }
    let worker2;
    try {
      worker2 = new WorkerCtor(NODE_WORKER_SOURCE, {
        eval: true,
        workerData: { inputs, wasm: artifacts.wasm, zkey: artifacts.zkey, snarkjsPath }
      });
    } catch (err) {
      throw new WorkerUnavailableError("Node worker could not be started", { cause: err });
    }
    try {
      const result = await withAbort(
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new ProofGenerationError("Worker proof generation timed out")), timeoutMs);
          worker2.once("message", (msg) => {
            clearTimeout(timer);
            resolve(msg);
          });
          worker2.once("error", (err) => {
            clearTimeout(timer);
            reject(new ProofGenerationError("Worker proof generation failed", { cause: err }));
          });
          worker2.once("exit", (code) => {
            clearTimeout(timer);
            if (code !== 0) reject(new ProofGenerationError(`Worker exited with code ${code}`));
          });
        }),
        options.signal
      );
      return workerResultToProof(result);
    } finally {
      await worker2.terminate();
    }
  }
  const blob = new Blob([BROWSER_WORKER_SOURCE], { type: "application/javascript" });
  const url = options.workerScriptUrl ?? URL.createObjectURL(blob);
  const worker = new Worker(url);
  try {
    const result = await withAbort(
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new ProofGenerationError("Worker proof generation timed out")), timeoutMs);
        worker.onmessage = (event) => {
          clearTimeout(timer);
          resolve(event.data);
        };
        worker.onerror = (event) => {
          clearTimeout(timer);
          reject(new ProofGenerationError("Worker proof generation failed", { cause: event.message }));
        };
        worker.postMessage({ inputs, wasm: artifacts.wasm, zkey: artifacts.zkey, snarkjsUrl: options.snarkjsUrl });
      }),
      options.signal
    );
    return workerResultToProof(result);
  } finally {
    worker.terminate();
    if (!options.workerScriptUrl) URL.revokeObjectURL(url);
  }
}
function workerResultToProof(result) {
  if (!result?.ok || !result.proof || !result.publicSignals) {
    throw new ProofGenerationError("Worker did not produce a proof", { error: result?.error });
  }
  if (result.proof.protocol !== "groth16" || result.proof.curve !== "bn128") {
    throw new ProofGenerationError("Worker produced an unexpected proof format");
  }
  return { proof: result.proof, publicSignals: result.publicSignals };
}
async function generateVoteProofInWorker(params, options = {}) {
  assertCircuitReady(options.circuitName ?? params.circuitName ?? "vote");
  const artifacts = getKey(options.circuitName ?? params.circuitName ?? "vote");
  return proveInWorker(buildVoteCircuitInputs(params), artifacts, options);
}

// src/verify.ts
var import_snarkjs = require("snarkjs");
var pinnedVerificationKey;
function setPinnedVerificationKey(vk) {
  pinnedVerificationKey = assertVerificationKey2(vk);
}
function getPinnedVerificationKey() {
  return pinnedVerificationKey;
}
function assertVerificationKey2(vk) {
  if (!vk || typeof vk !== "object") throw new VerificationError("Verification key is missing");
  const key = vk;
  if (key.protocol !== "groth16") {
    throw new VerificationError("Unsupported proof/verification-key protocol", { protocol: key.protocol });
  }
  if (key.curve !== "bn128") {
    throw new VerificationError("Unsupported curve", { curve: key.curve });
  }
  if (!Array.isArray(key.IC) || typeof key.nPublic !== "number" || key.IC.length !== key.nPublic + 1) {
    throw new VerificationError("Verification key IC vector length does not match nPublic", {
      nPublic: key.nPublic,
      icLength: Array.isArray(key.IC) ? key.IC.length : null
    });
  }
  return key;
}
function isVerificationKey(value) {
  return !!value && typeof value === "object" && ("nPublic" in value || "IC" in value);
}
function assertProofShape(proof) {
  if (!proof || typeof proof !== "object") throw new VerificationError("Proof is missing");
  const p = proof.proof;
  if (!p || typeof p !== "object") throw new VerificationError("Proof body is missing");
  if (p.protocol !== "groth16") {
    throw new VerificationError("Wrong protocol: expected groth16", { protocol: p.protocol });
  }
  if (p.curve !== "bn128") {
    throw new VerificationError("Wrong curve: expected bn128", { curve: p.curve });
  }
  const isCoord = (v) => typeof v === "string" && /^(0x[0-9a-fA-F]+|[0-9]+)$/.test(v);
  if (!Array.isArray(p.pi_a) || p.pi_a.length !== 3 || !p.pi_a.every(isCoord) || !Array.isArray(p.pi_c) || p.pi_c.length !== 3 || !p.pi_c.every(isCoord) || !Array.isArray(p.pi_b) || p.pi_b.length !== 3 || !p.pi_b.every((point) => Array.isArray(point) && point.length === 2 && point.every(isCoord))) {
    throw new VerificationError("Malformed proof point coordinates");
  }
  if (!Array.isArray(proof.publicSignals) || !proof.publicSignals.every(isCoord)) {
    throw new VerificationError("Malformed public signals");
  }
}
function resolveVerificationKey(options) {
  if (options.vk) return assertVerificationKey2(options.vk);
  if (pinnedVerificationKey) return pinnedVerificationKey;
  if (areKeysLoaded()) return assertVerificationKey2(getVerificationKey(options.circuitName ?? "vote"));
  throw new VerificationError(
    "No verification key available: pass options.vk, call setPinnedVerificationKey(), or loadKeys() first."
  );
}
function sameSignals(actual, expected) {
  return actual.length === expected.length && actual.every((signal, i) => signal === expected[i]);
}
async function verifyProofWithKey(proof, publicSignals, vk) {
  assertProofShape(proof);
  assertVerificationKey2(vk);
  if (!Array.isArray(publicSignals) || publicSignals.length !== vk.nPublic) {
    return false;
  }
  if (!publicSignals.every((s) => typeof s === "string" && /^(0x[0-9a-fA-F]+|[0-9]+)$/.test(s))) {
    return false;
  }
  try {
    return await import_snarkjs.groth16.verify(vk, publicSignals, proof.proof) === true;
  } catch {
    return false;
  }
}
async function verifyVoteProof(proof, expectedSignals, verificationKeyOrOptions) {
  const directKey = isVerificationKey(verificationKeyOrOptions);
  const options = directKey ? { vk: verificationKeyOrOptions } : verificationKeyOrOptions ?? {};
  if (!proof || !Array.isArray(proof.publicSignals) || !Array.isArray(expectedSignals)) return false;
  if (proof.publicSignals.length !== expectedSignals.length) return false;
  if (directKey && !sameSignals(proof.publicSignals, expectedSignals)) return false;
  let expected;
  try {
    expected = expectedSignals.map((s) => {
      if (typeof s !== "string" || !/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(s.trim())) {
        throw new InvalidInputError("Expected public signals must be decimal or 0x-hex field elements");
      }
      return BigInt(s.trim()).toString();
    });
  } catch (err) {
    if (err instanceof InvalidInputError) throw err;
    return false;
  }
  let vk;
  try {
    vk = resolveVerificationKey(options);
  } catch (err) {
    if (err instanceof VerificationError) return false;
    throw err;
  }
  if (expected.length !== vk.nPublic) return false;
  try {
    return await verifyProofWithKey(proof, expected, vk);
  } catch (err) {
    if (err instanceof VerificationError) return false;
    throw err;
  }
}
async function verifyTally(params, options = {}) {
  if (!params?.proof || !params.proof.publicSignals || !params.expectedResult || !params.merkleRoot) {
    return false;
  }
  if (!Number.isSafeInteger(params.expectedResult.totalVotes) || params.expectedResult.totalVotes < 0) {
    return false;
  }
  if (!params.expectedResult.results || typeof params.expectedResult.results !== "object") return false;
  if (params.expectedSignals && !sameSignals(params.proof.publicSignals, params.expectedSignals)) {
    return false;
  }
  let vk;
  try {
    vk = params.verificationKey ? assertVerificationKey2(params.verificationKey) : resolveVerificationKey(options);
  } catch (err) {
    if (err instanceof VerificationError) return false;
    throw err;
  }
  let valid;
  try {
    valid = await verifyProofWithKey(params.proof, params.proof.publicSignals, vk);
  } catch (err) {
    if (err instanceof VerificationError) return false;
    throw err;
  }
  if (!valid) return false;
  try {
    const expectedRoot = BigInt(params.merkleRoot.trim()).toString();
    return params.proof.publicSignals.some((s) => BigInt(s.trim()).toString() === expectedRoot);
  } catch {
    return false;
  }
}

// src/registry.ts
function createHttpRegistryClient(baseUrl) {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  return {
    async getCompatibilityMatrix() {
      const response = await fetch(`${normalizedBase}/circuits/compatibility-matrix`);
      if (!response.ok) {
        throw new Error(
          `Circuit registry request failed: ${response.status} ${response.statusText}`
        );
      }
      const data = await response.json();
      if (!Array.isArray(data.matrix)) {
        throw new Error("Circuit registry returned a malformed compatibility matrix");
      }
      return data.matrix;
    }
  };
}
function createStaticRegistryClient(matrix) {
  return {
    async getCompatibilityMatrix() {
      return matrix;
    }
  };
}

// src/generated/zkv1.ts
var PROTOCOL_SCHEMA_VERSION = 1;
var CONTRACT_IDS = {
  "REGISTRY_ID": "CBGK5YFR5544QNHUNR4WKB5ECL75DAY3R4M5UNALA42ZBPKOFNL5RM43",
  "SBT_ID": "CCHLRCF47DJFQY6AR2PE3WRDRT7SDKSQJSJUGU77COW7GZMY5YTEUWYX",
  "TREE_ID": "CAZC3WSRGE3PI6AZ3NHRKIZFVBEOOLFDP7RD6BMHIMRYV4VEYC42ARQZ",
  "VOTING_ID": "CCYGWEUNWOBHJ6JIHDMTK2XSSDVMQ7ZGBJQE6QR2VYD4FRQGZR5EYKJ2",
  "COMMENTS_ID": "CCUZNVADC24GEOPRD5A6PBCZGOQ6QOKJU6E5UBXI6RKDC7AWN5ATXNFF"
};
var CIRCUIT_IDS = [
  "vote_v1",
  "vote_v2",
  "weighted_vote",
  "quadratic_vote",
  "comment_v2",
  "delegation_vote",
  "tally",
  "bridge",
  "claim",
  "encrypted_vote"
];
var PUBLIC_SIGNALS = {
  "vote_v1": [
    "root",
    "nullifier",
    "daoId",
    "proposalId",
    "voteChoice",
    "numCandidates"
  ],
  "vote_v2": [
    "root",
    "nullifier",
    "familyNullifier",
    "daoId",
    "proposalId",
    "voteChoice",
    "numCandidates",
    "chainId",
    "nonce",
    "relayerAddress"
  ],
  "quadratic_vote": [
    "root",
    "daoId",
    "nullifier",
    "proposalId",
    "voteChoice",
    "creditsRemaining"
  ],
  "comment_v2": [
    "root",
    "nullifier",
    "daoId",
    "proposalId",
    "commentNonce",
    "commitment",
    "parentCommentId"
  ],
  "delegation_vote": [
    "root",
    "delegationNullifier",
    "delegateeKey",
    "daoId",
    "proposalId",
    "weight"
  ],
  "tally": [
    "resultCommitment",
    "batchRoot",
    "startVotes",
    "endVotes",
    "daoId",
    "proposalId"
  ],
  "bridge": [
    "sourceChainId",
    "targetChainId",
    "sourceRoot",
    "targetNullifier",
    "transferHash"
  ]
};
var NUM_PUBLIC_SIGNALS_BY_CIRCUIT = {
  "vote_v1": 6,
  "vote_v2": 10,
  "quadratic_vote": 6,
  "comment_v2": 7,
  "delegation_vote": 6,
  "tally": 6,
  "bridge": 5
};
var NUM_PUBLIC_SIGNALS = 6;
var VK_IC_LENGTH = NUM_PUBLIC_SIGNALS + 1;
var PROOF_FORMAT_VERSION = 1;
var FIELD_BYTES = 32;
var G1_LEN = 64;
var G2_LEN = 128;
var HEADER_BYTES = 2;
var SERIALIZED_PROOF_LEN = 258;
var PROOF_OFFSETS = {
  "version": 0,
  "curveId": 1,
  "a": 2,
  "b": 66,
  "c": 194
};
var B_COORDINATE_ORDER = [
  "x_c1",
  "x_c0",
  "y_c1",
  "y_c0"
];
var ProofCurveId = {
  "Bn254": 0,
  "Bls12381": 1
};
var PROOF_FORMAT = {
  "name": "ZKV1",
  "version": 1,
  "fieldBytes": 32,
  "g1Bytes": 64,
  "g2Bytes": 128,
  "totalBytes": 258,
  "headerBytes": 2,
  "offsets": {
    "version": 0,
    "curveId": 1,
    "a": 2,
    "b": 66,
    "c": 194
  },
  "bCoordinateOrder": [
    "x_c1",
    "x_c0",
    "y_c1",
    "y_c0"
  ],
  "curveIds": {
    "Bn254": 0,
    "Bls12381": 1
  },
  "canonical": true
};
var VK_SHAPE = {
  "icPointBytes": 64,
  "icLengthForVote": 7,
  "fields": [
    "alpha",
    "beta",
    "gamma",
    "delta",
    "IC"
  ]
};
var ERROR_CODES = {
  "Groth16Error": {
    "InvalidProofFormat": 33
  },
  "VotingError": {
    "StorageVersionDowngrade": 65,
    "UpgradeVersionMismatch": 66,
    "UpgradePayloadTooLarge": 67
  }
};
var ProofFormatError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ProofFormatError";
  }
};
var HEX_RE = /^(0x)?[0-9a-fA-F]*$/;
function toFixedHex(value, bytes, label) {
  if (typeof value !== "string" || !HEX_RE.test(value)) {
    throw new ProofFormatError(label + " must be a hex string");
  }
  const digits = value.startsWith("0x") ? value.slice(2) : value;
  if (digits.length > bytes * 2) {
    throw new ProofFormatError(label + " exceeds " + bytes + " bytes");
  }
  return digits.toLowerCase().padStart(bytes * 2, "0");
}
function finiteField(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ProofFormatError(label + " is missing");
  }
  let n;
  try {
    n = BigInt(value);
  } catch {
    throw new ProofFormatError(label + " is not an integer");
  }
  if (n < 0n) throw new ProofFormatError(label + " must be non-negative");
  return n.toString(16).padStart(FIELD_BYTES * 2, "0");
}
function isZeroHex(hex) {
  return /^0+$/.test(hex);
}
function serializeProofBytes(proof, curve = ProofCurveId.Bn254) {
  if (!proof || typeof proof !== "object") throw new ProofFormatError("Invalid proof: expected an object");
  const a = toFixedHex(proof.a, G1_LEN, "proof.a");
  const b = toFixedHex(proof.b, G2_LEN, "proof.b");
  const c = toFixedHex(proof.c, G1_LEN, "proof.c");
  if (isZeroHex(a) || isZeroHex(b) || isZeroHex(c)) {
    throw new ProofFormatError("Invalid proof: component is the point at infinity");
  }
  if (curve !== ProofCurveId.Bn254 && curve !== ProofCurveId.Bls12381) {
    throw new ProofFormatError("Unknown curve id: " + curve);
  }
  const out = new Uint8Array(SERIALIZED_PROOF_LEN);
  out[PROOF_OFFSETS.version] = PROOF_FORMAT_VERSION;
  out[PROOF_OFFSETS.curveId] = curve;
  let p = PROOF_OFFSETS.a;
  for (const hex of [a, b, c]) {
    for (let i = 0; i < hex.length; i += 2) out[p++] = parseInt(hex.slice(i, i + 2), 16);
  }
  return out;
}
function deserializeProofBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new ProofFormatError("Expected Uint8Array");
  if (bytes.length !== SERIALIZED_PROOF_LEN) {
    throw new ProofFormatError("Invalid proof length: expected " + SERIALIZED_PROOF_LEN + ", got " + bytes.length);
  }
  if (bytes[PROOF_OFFSETS.version] !== PROOF_FORMAT_VERSION) {
    throw new ProofFormatError("Unsupported proof format version: " + bytes[PROOF_OFFSETS.version]);
  }
  const curve = bytes[PROOF_OFFSETS.curveId];
  if (curve !== ProofCurveId.Bn254 && curve !== ProofCurveId.Bls12381) {
    throw new ProofFormatError("Unknown curve id: " + curve);
  }
  const slice = (from, len) => Array.from(bytes.subarray(from, from + len), (b) => b.toString(16).padStart(2, "0")).join("");
  return {
    proof: {
      a: "0x" + slice(PROOF_OFFSETS.a, G1_LEN),
      b: "0x" + slice(PROOF_OFFSETS.b, G2_LEN),
      c: "0x" + slice(PROOF_OFFSETS.c, G1_LEN)
    },
    curve
  };
}
function snarkjsToZkv1(snarkjs) {
  if (!snarkjs || !Array.isArray(snarkjs.pi_a) || !Array.isArray(snarkjs.pi_b) || !Array.isArray(snarkjs.pi_c)) {
    throw new ProofFormatError("Invalid snarkjs proof shape");
  }
  const a = finiteField(snarkjs.pi_a[0], "pi_a[0]") + finiteField(snarkjs.pi_a[1], "pi_a[1]");
  const b = finiteField(snarkjs.pi_b[0][1], "pi_b[0][1]") + finiteField(snarkjs.pi_b[0][0], "pi_b[0][0]") + finiteField(snarkjs.pi_b[1][1], "pi_b[1][1]") + finiteField(snarkjs.pi_b[1][0], "pi_b[1][0]");
  const c = finiteField(snarkjs.pi_c[0], "pi_c[0]") + finiteField(snarkjs.pi_c[1], "pi_c[1]");
  return { a: "0x" + a, b: "0x" + b, c: "0x" + c };
}
function zkv1ToSnarkjs(proof) {
  const a = toFixedHex(proof.a, G1_LEN, "proof.a");
  const b = toFixedHex(proof.b, G2_LEN, "proof.b");
  const c = toFixedHex(proof.c, G1_LEN, "proof.c");
  const field = (hex, start) => BigInt("0x" + hex.slice(start, start + FIELD_BYTES * 2)).toString();
  return {
    pi_a: [field(a, 0), field(a, FIELD_BYTES * 2), "1"],
    pi_b: [
      [field(b, FIELD_BYTES * 2), field(b, 0)],
      [field(b, FIELD_BYTES * 6), field(b, FIELD_BYTES * 4)],
      ["1", "0"]
    ],
    pi_c: [field(c, 0), field(c, FIELD_BYTES * 2), "1"],
    protocol: "groth16",
    curve: "bn128"
  };
}
function encodePublicSignalsBE(signals) {
  return signals.map((s) => finiteField(s, "public signal"));
}
function assertSignalCount(circuit, signals) {
  const expected = NUM_PUBLIC_SIGNALS_BY_CIRCUIT[circuit];
  if (expected === void 0) throw new ProofFormatError("Unknown circuit: " + circuit);
  if (signals.length !== expected) {
    throw new ProofFormatError(circuit + " expects " + expected + " public signals, got " + signals.length);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AbortError,
  BN254_FIELD_MODULUS,
  B_COORDINATE_ORDER,
  CIRCUIT_COMPATIBILITY,
  CIRCUIT_IDS,
  CONTRACT_IDS,
  CacheError,
  DEPRECATION_POLICY,
  DOMAIN_TAGS,
  ERROR_CODES,
  ErrorCodes,
  FIELD_BYTES,
  G1_LEN,
  G2_LEN,
  HEADER_BYTES,
  InvalidInputError,
  KeyIntegrityError,
  KeyLoadError,
  KeysNotLoadedError,
  KeysNotVerifiedError,
  NUM_PUBLIC_SIGNALS,
  NUM_PUBLIC_SIGNALS_BY_CIRCUIT,
  NetworkError,
  PROOF_FORMAT,
  PROOF_FORMAT_VERSION,
  PROOF_OFFSETS,
  PROTOCOL_SCHEMA_VERSION,
  PUBLIC_SIGNALS,
  ProofCurveId,
  ProofFormatError,
  ProofGenerationError,
  SEMVER_POLICY,
  SERIALIZED_PROOF_LEN,
  UnsupportedCircuitVersionError,
  VERSION,
  VK_IC_LENGTH,
  VK_SHAPE,
  VerificationError,
  WorkerUnavailableError,
  ZKVoteError,
  areKeysLoaded,
  assertCircuitReady,
  assertSignalCount,
  buildClaimCircuitInputs,
  buildVoteCircuitInputs,
  checkCircuitVersion,
  clearCache,
  computeArtifactHash,
  computeArtifactSize,
  computeIntegrityHash,
  configureCache,
  createHttpRegistryClient,
  createStaticRegistryClient,
  deleteCached,
  deriveCircuitClaimNullifier,
  deriveCircuitCommitment,
  deriveCircuitNullifier,
  deriveIdentityCommitment,
  deriveNullifier,
  deriveTrapdoor,
  deserializeProofBytes,
  encodePublicSignalsBE,
  fieldFromBytes,
  fieldToHex,
  generateClaimProof,
  generateSecret,
  generateVoteProof,
  generateVoteProofInWorker,
  getCacheStats,
  getCached,
  getCompatibilityReport,
  getKey,
  getPinnedVerificationKey,
  getSupportedCircuitVersions,
  getVerificationKey,
  getVersion,
  invalidateRegistryVK,
  isCircuitCompatible,
  labelToField,
  listLoadedKeys,
  loadKeys,
  poseidonHash,
  poseidonHashDecimal,
  proveWithArtifacts,
  resetKeys,
  resolveRegistryVK,
  serializeProofBytes,
  setCached,
  setPinnedVerificationKey,
  snarkjsToZkv1,
  verifyChecksum,
  verifyKeyIntegrity,
  verifyKeyIntegrityOrThrow,
  verifyProofWithKey,
  verifyTally,
  verifyVoteProof,
  zkv1ToSnarkjs
});
