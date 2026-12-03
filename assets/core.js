/* One self-contained factory, executed in the page and serialized into the offline worker. */
(function (host) {
  function createCore() {
    const globalThis = {
      TE: {}
    };
    /* SI units. No dependencies; shared by browser, worker and Node tests. */
    (function (TE) {
      'use strict';

      TE.assert = (ok, message) => {
        if (!ok) throw new Error(message);
      };
      // Largest meshes, in nodes (Nx + 1)(Ny + 1). A steady run solves one state and stays within seconds
      // at 25 000 nodes. A periodic run solves and retains every time step of every cycle, so its run time
      // and its stored data set a lower limit; the retained-data estimate may reject a mesh below it.
      TE.nodeLimits = Object.freeze({steady: 25000, periodic: 6400});
      TE.nodeLimit = mode => mode === 'periodic' ? TE.nodeLimits.periodic : TE.nodeLimits.steady;
      TE.phaseRadians = degrees => {
        TE.assert(Number.isFinite(degrees), 'Phase must be finite.');
        return degrees % 360 * Math.PI / 180;
      };
      // Hot-path checks (finite, evaluate, checkRange) build their message only when they fail: they run for
      // every node and link of every iteration, and an eager template string would be built millions of times.
      TE.finite = (x, name) => {
        if (!Number.isFinite(x)) throw new Error(`${name} must be finite.`);
        return x;
      };
      TE.law = (p, T) => {
        if (typeof p === 'function') return p(T);
        if (typeof p === 'number') return p;
        TE.assert(p && ['linear', 'inverseLinear'].includes(p.type), 'Unknown material law.');
        const v = p.value,
          slope = p.slope ?? 0,
          ref = p.reference ?? 300;
        return p.type === 'linear' ? v + slope * (T - ref) : v / (1 + slope * (T - ref));
      };
      class ThermoelectricMaterial {
        constructor({
          rho,
          Cp,
          k,
          sigma,
          alpha,
          name = 'Material',
          hall = 0,
          nernst = 0,
          righiLeduc = 0,
          magnetoresistance = 0
        }) {
          Object.assign(this, {
            rho,
            Cp,
            k,
            sigma,
            alpha,
            name,
            // Magnetic coefficients (constant): Hall R_H (m³/C), Nernst N (V/(K·T)), Righi–Leduc S (1/T)
            // and magnetoresistance m (1/T²), defined in the equation guide.
            hall,
            nernst,
            righiLeduc,
            magnetoresistance
          });
        }
        evaluate(key, T) {
          TE.assert(Number.isFinite(T) && T > 0, 'Temperature must be finite and > 0 K.');
          const v = TE.law(this[key], T);
          if (!Number.isFinite(v)) throw new Error(`${this.name}: ${key} must be finite.`);
          if (key !== 'alpha' && !(v > 0)) throw new Error(`${this.name}: ${key} must be positive.`);
          return v;
        }
        density(T) {
          return this.evaluate('rho', T);
        }
        heatCapacity(T) {
          return this.evaluate('Cp', T);
        }
        thermalConductivity(T) {
          return this.evaluate('k', T);
        }
        electricalConductivity(T) {
          return this.evaluate('sigma', T);
        }
        seebeck(T) {
          return this.evaluate('alpha', T);
        }
        electricalResistivity(T) {
          return 1 / this.electricalConductivity(T);
        }
      }
      TE.ThermoelectricMaterial = ThermoelectricMaterial;
      // Boundary nodes of an electrode: position u along the side (0…1) within its range. The solver, the
      // maps and the report figures all use this test, so a drawn contact bar matches the solver's nodes.
      TE.onElectrode = (u, range) => u >= range[0] - 1e-12 && u <= range[1] + 1e-12;
      // First and last covered node positions on a side of `count` cells, or null when no node is covered.
      TE.electrodeExtent = (count, range) => {
        let first = null, last = null;
        for (let i = 0; i <= count; i++) if (TE.onElectrode(i / count, range)) {
          if (first === null) first = i / count;
          last = i / count;
        }
        return first === null ? null : [first, last];
      };
    })(globalThis.TE = globalThis.TE || {});

    /* Conservative application operating envelope, not material certification. */
    (function (TE) {
      TE.resultLimits = Object.freeze({
        temperature: 2000,
        voltage: 1e6,
        current: 1e6,
        Jx: 1e12,
        Jy: 1e12,
        qx: 1e12,
        qy: 1e12,
        power: 1e12
      });
      TE.checkRange = (value, key) => {
        const limit = TE.resultLimits[key];
        if (!(Number.isFinite(value) && Math.abs(value) <= limit && (key !== 'temperature' || value >= 1))) throw new Error(`Result rejected: ${key} is outside the application operating range (${key === 'temperature' ? '1–2000 K' : 'absolute limit ' + limit + ' SI units'}). Check units, dimensions, excitation and material properties. No clipped result is used.`);
        return value;
      };
      TE.checkResult = r => {
        const periodic = r.method !== 'steady';
        for (const key of ['temperature', 'voltage', 'current', 'terminalVoltage', 'Jx', 'Jy', 'qx', 'qy']) {
          const kind = key === 'terminalVoltage' ? 'voltage' : key,
            value = r[key];
          const scan = v => {
            if (Array.isArray(v)) v.forEach(scan);else TE.checkRange(v, kind);
          };
          scan(value);
        }
        if (periodic) for (const [key, orders] of Object.entries(r.harmonics)) {
          const kind = key === 'terminalVoltage' ? 'voltage' : key;
          const scan = z => {
            if (Array.isArray(z)) z.forEach(scan);else {
              TE.assert(Number.isFinite(z.re) && Number.isFinite(z.im), 'Result rejected: nonfinite harmonic.');
              TE.assert(Math.hypot(z.re, z.im) <= TE.resultLimits[kind] * 2, 'Result rejected: harmonic exceeds the application operating range.');
            }
          };
          scan(orders);
        }
        return r;
      };
    })(globalThis.TE);
    (function (TE) {
      // Peak phasors: u(t)=U0+Re(sum(Un*exp(i*n*omega*t))).
      TE.extractHarmonics = (history, count = 3) => {
        const n = history.length,
          scalar = typeof history[0] === 'number';
        TE.assert(Number.isInteger(count) && count >= 0 && n > 2 * count, 'Too few samples for requested harmonics.');
        const data = scalar ? history.map(v => [v]) : history,
          width = data[0].length;
        return Array.from({
          length: count + 1
        }, (_, k) => {
          const row = Array.from({
            length: width
          }, () => ({
            re: 0,
            im: 0
          }));
          for (let i = 0; i < n; i++) {
            const a = 2 * Math.PI * k * i / n,
              scale = (k ? 2 : 1) / n;
            for (let j = 0; j < width; j++) {
              row[j].re += data[i][j] * Math.cos(a) * scale;
              row[j].im -= data[i][j] * Math.sin(a) * scale;
            }
          }
          return scalar ? row[0] : row;
        });
      };
      // Aitken-style extrapolation of three successive cycle-start states a, b, c. Returns the shift
      // d·λ/(1 − λ) along d = c − b when the drift is geometric (0 < λ < maxRatio) along a stable
      // direction (cosine between successive drifts > minCosine); otherwise null. The factor is capped:
      // above λ = maxFactor/(1 + maxFactor) = 0.995 the jump covers only part of the way to the limit, and
      // is repeated. A drift that does not decay (λ = 1: no periodic state) is never extrapolated.
      TE.cycleExtrapolation = ([a, b, c], {
        maxRatio = .9995,
        minCosine = .999,
        maxFactor = 200
      } = {}) => {
        let d11 = 0,
          d12 = 0,
          d22 = 0;
        for (let i = 0; i < c.length; i++) {
          const d1 = b[i] - a[i],
            d2 = c[i] - b[i];
          d11 += d1 * d1;
          d12 += d1 * d2;
          d22 += d2 * d2;
        }
        if (!(d11 > 0 && d22 > 0 && Number.isFinite(d11 + d12 + d22))) return null;
        const ratio = d12 / d11,
          cosine = d12 / Math.sqrt(d11 * d22);
        if (!(ratio > 0 && ratio < maxRatio && cosine > minCosine)) return null;
        const factor = Math.min(ratio / (1 - ratio), maxFactor);
        return {
          ratio,
          factor,
          shift: c.map((v, i) => (v - b[i]) * factor)
        };
      };
    })(globalThis.TE);
    (function (TE) {
      class Mesh2D {
        constructor({
          nx,
          ny,
          lx,
          ly,
          depth = 1,
          materialMap
        }) {
          TE.assert(Number.isInteger(nx) && Number.isInteger(ny) && nx >= 2 && ny >= 1, 'Use at least 2 cells along x and 1 along y.');
          TE.assert((nx + 1) * (ny + 1) <= TE.nodeLimits.steady, `Maximum ${TE.nodeLimits.steady} nodes.`);
          TE.assert([lx, ly, depth].every(v => Number.isFinite(v) && v > 0), 'Dimensions and depth must be positive.');
          Object.assign(this, {
            nx,
            ny,
            lx,
            ly,
            depth
          });
          this.dx = lx / nx;
          this.dy = ly / ny;
          this.n = (nx + 1) * (ny + 1);
          this.map = materialMap ?? Array(nx * ny).fill(0);
          TE.assert(this.map.length === nx * ny, 'Material map size does not match the grid.');
          this.x = [];
          this.y = [];
          this.cells = [];
          this.links = [];
          this.volumes = Array(this.n).fill(0);
          for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
            this.x.push(i * this.dx);
            this.y.push(j * this.dy);
          }
          const volume = this.dx * this.dy * depth;
          TE.assert([volume / 4, this.dx * depth / 2, this.dy * depth / 2].every(v => Number.isFinite(v) && v > 0), 'Dimensions produce zero or overflowing volumes/areas.');
          for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const a = j * (nx + 1) + i,
              b = a + 1,
              c = a + nx + 1,
              d = c + 1,
              id = j * nx + i,
              m = this.map[id];
            const nodes = [a, b, c, d];
            nodes.forEach(n => this.volumes[n] += volume / 4);
            const first = this.links.length;
            this.links.push({
              a,
              b,
              m,
              A: this.dy * depth / 2,
              L: this.dx,
              axis: 0,
              cell: id
            }, {
              a: c,
              b: d,
              m,
              A: this.dy * depth / 2,
              L: this.dx,
              axis: 0,
              cell: id
            }, {
              a,
              b: c,
              m,
              A: this.dx * depth / 2,
              L: this.dy,
              axis: 1,
              cell: id
            }, {
              a: b,
              b: d,
              m,
              A: this.dx * depth / 2,
              L: this.dy,
              axis: 1,
              cell: id
            });
            this.cells.push({
              nodes,
              m,
              volume,
              links: [first, first + 1, first + 2, first + 3]
            });
          }
          this.sides = {
            left: [],
            right: [],
            bottom: [],
            top: []
          };
          for (let j = 0; j <= ny; j++) {
            const A = this.dy * depth * (j === 0 || j === ny ? .5 : 1);
            this.sides.left.push({
              node: j * (nx + 1),
              A,
              u: j / ny
            });
            this.sides.right.push({
              node: j * (nx + 1) + nx,
              A,
              u: j / ny
            });
          }
          for (let i = 0; i <= nx; i++) {
            const A = this.dx * depth * (i === 0 || i === nx ? .5 : 1);
            this.sides.bottom.push({
              node: i,
              A,
              u: i / nx
            });
            this.sides.top.push({
              node: ny * (nx + 1) + i,
              A,
              u: i / nx
            });
          }
        }
        electrode(side, range = [0, 1]) {
          TE.assert(this.sides[side] && range.length === 2 && range.every(Number.isFinite) && range[0] >= 0 && range[1] <= 1 && range[1] > range[0], 'Invalid electrode side/range.');
          const nodes = this.sides[side].filter(f => TE.onElectrode(f.u, range)).map(f => f.node);
          TE.assert(nodes.length >= 2, 'Each electrode needs at least two boundary nodes. Refine the grid or increase coverage.');
          return nodes;
        }
      }
      TE.Mesh2D = Mesh2D;
    })(globalThis.TE);
    (function (TE) {
      // Cache only topology and work buffers: conductances and boundary values are rebuilt.
      const layouts = new WeakMap();
      function graphLayout(mesh, fixed) {
        let cache = layouts.get(mesh);
        if (!cache) layouts.set(mesh, cache = new Map());
        const key = [...fixed.keys()].sort((a, b) => a - b).join(',');
        if (cache.has(key)) return cache.get(key);
        const idx = new Int32Array(mesh.n).fill(-1),
          free = [];
        for (let i = 0; i < mesh.n; i++) if (!fixed.has(i)) {
          idx[i] = free.length;
          free.push(i);
        }
        const endpoints = mesh.links.map(e => [idx[e.a], idx[e.b]]);
        // Flat typed arrays of the edges joining two free nodes: the hot matrix-vector product then avoids
        // per-link array destructuring and boundary tests. An interior edge carries two parallel half-face
        // links, one from each adjacent cell: they share one entry (innerEdge maps each link to its edge),
        // whose conductance is their sum, which nearly halves the product.
        const inner = [],
          innerEdge = [],
          edgeA = [],
          edgeB = [],
          edges = new Map();
        endpoints.forEach(([a, b], l) => {
          if (a < 0 || b < 0) return;
          const key = a < b ? a * free.length + b : b * free.length + a;
          let edge = edges.get(key);
          if (edge === undefined) {
            edges.set(key, edge = edgeA.length);
            edgeA.push(a);
            edgeB.push(b);
          }
          inner.push(l);
          innerEdge.push(edge);
        });
        const layout = {
          idx,
          free,
          endpoints,
          innerLink: Int32Array.from(inner),
          innerEdge: Int32Array.from(innerEdge),
          innerA: Int32Array.from(edgeA),
          innerB: Int32Array.from(edgeB),
          innerG: new Float64Array(edgeA.length)
        };
        for (const name of ['D', 'b', 'x', 'r', 'z', 'p', 'Ap']) layout[name] = new Float64Array(free.length);
        // Bounded cache for callers that repeatedly change boundary-node selections.
        if (cache.size >= 8) cache.delete(cache.keys().next().value);
        cache.set(key, layout);
        return layout;
      }
      // maxIter: by default the larger of 4000 and four times the number of unknowns. Conjugate gradients
      // carry information one link per iteration, so a strip of N cells between its electrodes needs at
      // least N iterations (in exact arithmetic at most one per unknown); a fixed limit rejected long meshes.
      TE.graphSolve = (mesh, conductance, diagonal, rhs, fixed, {
        rtol = 2e-12,
        maxIter,
        initial
      } = {}) => {
        TE.assert(Number.isFinite(rtol) && rtol > 0 && rtol < 1, 'Linear relative tolerance must satisfy 0 < rtol < 1.');
        TE.assert(maxIter === undefined || Number.isInteger(maxIter) && maxIter > 0, 'Linear iteration limit must be positive.');
        TE.assert(conductance.length === mesh.links.length && conductance.every(g => Number.isFinite(g) && g > 0), 'Invalid face conductance.');
        TE.assert(!initial || initial.length === mesh.n && initial.every(Number.isFinite), 'Invalid linear initial guess.');
        TE.assert(rhs.length === mesh.n && diagonal.length === mesh.n && rhs.every(Number.isFinite) && diagonal.every(v => Number.isFinite(v) && v >= 0), 'Invalid linear coefficients.');
        for (const [i, v] of fixed) TE.assert(Number.isInteger(i) && i >= 0 && i < mesh.n && Number.isFinite(v), 'Invalid fixed boundary value.');
        const {
          free,
          endpoints,
          innerLink,
          innerEdge,
          innerA,
          innerB,
          innerG,
          D,
          b,
          x,
          r,
          z,
          p,
          Ap
        } = graphLayout(mesh, fixed);
        const out = new Array(mesh.n);
        for (const [i, v] of fixed) out[i] = v;
        const nf = free.length;
        if (!nf) return out;
        for (let k = 0; k < nf; k++) {
          const i = free[k];
          D[k] = diagonal[i];
          b[k] = rhs[i];
          x[k] = initial ? initial[i] : 0;
        }
        for (let l = 0; l < mesh.links.length; l++) {
          const [a, bb] = endpoints[l],
            e = mesh.links[l],
            g = conductance[l];
          if (a >= 0) {
            D[a] += g;
            if (bb < 0) b[a] += g * fixed.get(e.b);
          }
          if (bb >= 0) {
            D[bb] += g;
            if (a < 0) b[bb] += g * fixed.get(e.a);
          }
        }
        for (const d of D) TE.assert(d > 0 && Number.isFinite(d), 'Unanchored or invalid system.');
        // Jacobi-weighted residual norm √(rᵀD⁻¹r) = √(r·z). The unweighted norm is dominated by
        // high-conductance rows (Cu) and stopped before low-conductance regions were resolved.
        let bDb = 0;
        for (let i = 0; i < nf; i++) bDb += b[i] * b[i] / D[i];
        // Zero right-hand side: the SPD system has the exact solution 0. Returning it directly keeps
        // warm starts safe (a nonzero guess could never meet a zero relative target).
        if (bDb === 0) {
          free.forEach(node => out[node] = 0);
          return out;
        }
        const ni = innerG.length;
        innerG.fill(0);
        for (let k = 0; k < innerLink.length; k++) innerG[innerEdge[k]] += conductance[innerLink[k]];
        const multiply = v => {
          for (let i = 0; i < nf; i++) Ap[i] = D[i] * v[i];
          for (let k = 0; k < ni; k++) {
            const a = innerA[k],
              bb = innerB[k],
              g = innerG[k];
            Ap[a] -= g * v[bb];
            Ap[bb] -= g * v[a];
          }
        };
        const dot = (a, b) => {
          let v = 0;
          for (let i = 0; i < nf; i++) v += a[i] * b[i];
          return v;
        };
        multiply(x);
        for (let i = 0; i < nf; i++) {
          r[i] = b[i] - Ap[i];
          z[i] = r[i] / D[i];
          p[i] = z[i];
        }
        let rz = dot(r, z),
          norm = Math.sqrt(Math.max(rz, 0));
        const target = rtol * Math.max(Math.sqrt(bDb), 1e-300);
        TE.assert(Number.isFinite(target) && Number.isFinite(norm) && Number.isFinite(rz), 'Linear system exceeds the finite numerical range.');
        const limit = maxIter ?? Math.max(4000, 4 * nf);
        let iteration = 0;
        while (norm > target && iteration++ < limit) {
          multiply(p);
          const den = dot(p, Ap);
          TE.assert(den > 0 && Number.isFinite(den), 'CG failed: matrix not positive definite.');
          const step = rz / den;
          for (let i = 0; i < nf; i++) {
            x[i] += step * p[i];
            r[i] -= step * Ap[i];
            z[i] = r[i] / D[i];
          }
          const next = dot(r, z),
            beta = next / rz;
          for (let i = 0; i < nf; i++) p[i] = z[i] + beta * p[i];
          rz = next;
          norm = Math.sqrt(Math.max(rz, 0));
        }
        if (!(norm <= target && x.every(Number.isFinite))) throw Object.assign(new Error(`Sparse linear solver did not converge to a finite result in ${limit} iterations.`), {iterationLimit: true});
        free.forEach((node, i) => out[node] = x[i]);
        return out;
      };
    })(globalThis.TE);
    (function (TE) {
      // Direct solver for the non-symmetric systems of the magnetic model (Hall, Righi–Leduc).
      // Free nodes are numbered along the shorter mesh direction, so a cell couples rows at most
      // min(nx, ny) + 2 apart. Banded Gaussian elimination with partial pivoting then costs about
      // n·w² operations (a few hundred million at the 25 000-node limit of steady runs) and is exact at any Hall angle.
      const layouts = new WeakMap();
      function bandLayout(mesh, fixed) {
        let cache = layouts.get(mesh);
        if (!cache) layouts.set(mesh, cache = new Map());
        const key = [...fixed.keys()].sort((a, b) => a - b).join(',');
        if (cache.has(key)) return cache.get(key);
        const {nx, ny} = mesh,
          pos = new Int32Array(mesh.n).fill(-1),
          order = [];
        const visit = node => {
          if (!fixed.has(node)) {
            pos[node] = order.length;
            order.push(node);
          }
        };
        if (ny < nx) for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) visit(j * (nx + 1) + i);
        else for (let node = 0; node < mesh.n; node++) visit(node);
        let w = 0;
        for (const cell of mesh.cells) {
          const rows = cell.nodes.map(v => pos[v]).filter(v => v >= 0);
          for (const a of rows) for (const b of rows) w = Math.max(w, Math.abs(a - b));
        }
        const layout = {pos, order, w};
        if (cache.size >= 8) cache.delete(cache.keys().next().value);
        cache.set(key, layout);
        return layout;
      }
      // cellMatrices: 16 entries per cell, row-major over the cell nodes [a, b, c, d] (mesh.cells[].nodes).
      // Entry (p, q) is the outflow at node p per volt (or kelvin) at node q. diagonal: extra term per node.
      // Returns solve(rhs, fixedValues): one factorization serves any number of right-hand sides.
      TE.cellSystem = (mesh, cellMatrices, diagonal, fixed) => {
        TE.assert(cellMatrices.length === 16 * mesh.cells.length && diagonal.length === mesh.n, 'Invalid cell system.');
        const {pos, order, w} = bandLayout(mesh, fixed),
          n = order.length,
          kl = w,
          W = 3 * w + 1,
          A = new Float64Array(n * W),
          couplings = [];
        // Row r stores columns r − kl … r + 2·kl (the upper kl diagonals take the pivoting fill-in).
        // `upper[r]` tracks the rightmost column in row r that can hold a nonzero, avoiding work on empty fill-in slots.
        const upper = new Int32Array(n);
        for (let r = 0; r < n; r++) {
          A[r * W + kl] += diagonal[order[r]];
          upper[r] = r;
        }
        mesh.cells.forEach((cell, c) => {
          for (let p = 0; p < 4; p++) {
            const row = pos[cell.nodes[p]];
            if (row < 0) continue;
            for (let q = 0; q < 4; q++) {
              const v = cellMatrices[16 * c + 4 * p + q];
              if (v === 0) continue;
              const node = cell.nodes[q],
                col = pos[node];
              if (col >= 0) {
                A[row * W + col - row + kl] += v;
                if (col > upper[row]) upper[row] = col;
              } else couplings.push(row, node, v);
            }
          }
        });
        TE.assert(A.every(Number.isFinite), 'Linear system exceeds the finite numerical range.');
        const piv = new Int32Array(n);
        for (let k = 0; k < n; k++) {
          const last = Math.min(n - 1, k + kl),
            kBase = k * W - k + kl;
          let p = k,
            best = Math.abs(A[k * W + kl]);
          for (let r = k + 1; r <= last; r++) {
            const v = Math.abs(A[r * W + k - r + kl]);
            if (v > best) {
              best = v;
              p = r;
            }
          }
          TE.assert(best > 0, 'Singular linear system: check that the domain is anchored.');
          piv[k] = p;
          if (p !== k) {
            const swapEnd = Math.max(upper[k], upper[p]),
              pBase = p * W - p + kl;
            for (let c = k; c <= swapEnd; c++) {
              const t = A[kBase + c];
              A[kBase + c] = A[pBase + c];
              A[pBase + c] = t;
            }
            const u = upper[k];
            upper[k] = upper[p];
            upper[p] = u;
          }
          const uk = upper[k],
            pivot = A[k * W + kl];
          for (let r = k + 1; r <= last; r++) {
            const rBase = r * W - r + kl,
              ir = rBase + k,
              f = A[ir] / pivot;
            A[ir] = f;
            if (f !== 0) {
              if (uk > upper[r]) upper[r] = uk;
              for (let c = k + 1; c <= uk; c++) A[rBase + c] -= f * A[kBase + c];
            }
          }
        }
        return (rhs, fixedValues) => {
          const b = new Float64Array(n);
          for (let r = 0; r < n; r++) b[r] = rhs[order[r]];
          for (let i = 0; i < couplings.length; i += 3) b[couplings[i]] -= couplings[i + 2] * fixedValues.get(couplings[i + 1]);
          for (let k = 0; k < n; k++) {
            const p = piv[k];
            if (p !== k) {
              const t = b[k];
              b[k] = b[p];
              b[p] = t;
            }
            const bk = b[k],
              last = Math.min(n - 1, k + kl);
            if (bk !== 0) for (let r = k + 1; r <= last; r++) b[r] -= A[r * W + k - r + kl] * bk;
          }
          for (let k = n - 1; k >= 0; k--) {
            const uk = upper[k],
              kBase = k * W - k + kl;
            let s = b[k];
            for (let c = k + 1; c <= uk; c++) s -= A[kBase + c] * b[c];
            b[k] = s / A[k * W + kl];
          }
          const out = new Array(mesh.n);
          for (const [node, v] of fixedValues) out[node] = v;
          for (let r = 0; r < n; r++) out[order[r]] = b[r];
          TE.assert(out.every(Number.isFinite), 'Linear solve produced a nonfinite result.');
          return out;
        };
      };
    })(globalThis.TE);
    (function (TE) {
      TE.signal2D = (s, t, f) => {
        if (typeof s === 'number') return TE.finite(s, 'Boundary');
        TE.assert(s && typeof s === 'object' && !Array.isArray(s), 'Invalid boundary signal.');
        for (const k of ['bias', 'amplitude', 'phase']) if (s[k] !== undefined) TE.assert(typeof s[k] === 'number' && Number.isFinite(s[k]), 'Boundary ' + k + ' must be a finite number.');
        return TE.finite((s.bias ?? 0) + (s.amplitude ?? 0) * Math.cos(2 * Math.PI * f * t + TE.phaseRadians(s.phase ?? 0)), 'Boundary');
      };
      // Local links of a cell (mesh.cells[].links order) as [from, to] in cell-node order [a, b, c, d]:
      // x bottom a→b, x top c→d, y left a→c, y right b→d.
      const LINK_NODES = [[0, 1], [2, 3], [0, 2], [1, 3]];
      // Node matrix of a cell from its 4×4 link weights W (16 per cell in a flat array): link k carries
      // Σ_m W[k][m]·Δ_m/L_m, Δ_m the difference along link m (from node minus to node).
      function addCellMatrix(W, L, c, out) {
        const o = 16 * c;
        for (let k = 0; k < 4; k++) for (let m = 0; m < 4; m++) {
          const w = W[o + 4 * k + m] / L[4 * c + m];
          if (w === 0) continue;
          const [ka, kb] = LINK_NODES[k],
            [ma, mb] = LINK_NODES[m];
          out[o + 4 * ka + ma] += w;
          out[o + 4 * ka + mb] -= w;
          out[o + 4 * kb + ma] -= w;
          out[o + 4 * kb + mb] += w;
        }
      }
      // Link weights for longitudinal coefficients l0…l3 and transverse coefficients t0…t3: x links take
      // +t/2 from each y link of the cell, y links −t/2 from each x link (J = σ̂·field, σ̂ = [[l, t], [−t, l]]).
      function setTensorWeights(W, c, l0, l1, l2, l3, t0, t1, t2, t3) {
        const o = 16 * c;
        W[o] = l0; W[o + 1] = 0; W[o + 2] = t0 / 2; W[o + 3] = t0 / 2;
        W[o + 4] = 0; W[o + 5] = l1; W[o + 6] = t1 / 2; W[o + 7] = t1 / 2;
        W[o + 8] = -t2 / 2; W[o + 9] = -t2 / 2; W[o + 10] = l2; W[o + 11] = 0;
        W[o + 12] = -t3 / 2; W[o + 13] = -t3 / 2; W[o + 14] = 0; W[o + 15] = l3;
      }
      // Flows of all links for node values x: I_k = Σ_m W[k][m]·Δ_m/L_m (+ base[k] when given).
      function cellFlows(geometry, W, x, base) {
        const {nodes, links, L} = geometry,
          out = new Array(geometry.linkCount);
        for (let c = 0, nc = nodes.length / 4; c < nc; c++) {
          const o = 4 * c,
            a = x[nodes[o]],
            b = x[nodes[o + 1]],
            cc = x[nodes[o + 2]],
            d = x[nodes[o + 3]],
            f0 = (a - b) / L[o],
            f1 = (cc - d) / L[o + 1],
            f2 = (a - cc) / L[o + 2],
            f3 = (b - d) / L[o + 3];
          for (let k = 0; k < 4; k++) {
            const w = 16 * c + 4 * k;
            out[links[o + k]] = (base ? base[o + k] : 0) + W[w] * f0 + W[w + 1] * f1 + W[w + 2] * f2 + W[w + 3] * f3;
          }
        }
        return out;
      }
      // The one explanation of a failed electrical solve, with or without magnetic field. A solver that ran
      // out of iterations (error.iterationLimit) has not shown that an insulator is in the way: the contrast
      // is then named as the likely cause, not as a fact.
      TE.electricalSolveError = error => new Error(`Electrical solve failed (${error.message}) ` + (error?.iterationLimit
        ? 'The iterative solver ran out of iterations. The likely cause is a conductivity contrast beyond about 1E14 between materials that carry current: check the conductivities and the electrode positions.'
        : 'Current must cross material that is far too insulating compared with the conductors (contrast beyond about 1E14), for example an electrode placed on an insulator. Move the electrode onto a conductor or raise the insulator conductivity.'));
      TE.electricalConnectionMessage = 'Source and sink have no conducting path within double-precision resolution (conductivity contrast beyond about 1E14). The terminal voltage cannot be resolved. Connect the electrodes through conducting material or reduce the conductivity contrast; a small leakage conductivity does not imply zero open-circuit voltage.';
      // The complete rectangular nodal graph is connected. Discard only links beyond the same
      // conductivity contrast used by electrode validation, then test the remaining graph. Links
      // sharing a corner node and nodes tied together by an equipotential electrode do connect.
      TE.hasResolvedElectricalPath = (nodeCount, source, sink, visitLinks) => {
        let best = 0, least = Infinity;
        visitLinks((a, b, sigma) => { best = Math.max(best, sigma); least = Math.min(least, sigma); });
        const floor = best * 1e-14;
        if (least >= floor) return true;
        const parent = Int32Array.from({length: nodeCount}, (_, i) => i), rank = new Uint8Array(nodeCount);
        const find = i => {
          while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
          return i;
        };
        const join = (a, b) => {
          a = find(a); b = find(b);
          if (a === b) return;
          if (rank[a] < rank[b]) [a, b] = [b, a];
          parent[b] = a;
          if (rank[a] === rank[b]) rank[a]++;
        };
        for (const nodes of [source, sink]) for (const node of nodes) join(nodes[0], node);
        visitLinks((a, b, sigma) => { if (sigma >= floor) join(a, b); });
        return find(source[0]) === find(sink[0]);
      };
      // Second-law limit of the magnetic model. With the Peltier tensor T·(α + N·B·R) (Onsager), the entropy
      // production is T·ṡ = ρ′|J|² + 2·N·B·J·(R∇T) + κ|∇T|²/T: the Seebeck and Hall terms cancel. It stays
      // nonnegative for every J and ∇T only while the Ettingshausen figure of merit
      // Z_E·T = N²B²T/(ρ′κ) = σ′N²B²T/κ is below 1 (ρ′ = ρₑ(1 + m·B²)). Returns Z_E·T, 0 at B = 0.
      TE.ettingshausenMerit = (rhoE, kappa, m, T, B) => {
        if (!B || !m.nernst) return 0;
        const n = m.nernst * B;
        return T * n * n / (rhoE * (1 + (m.magnetoresistance ?? 0) * B * B) * kappa);
      };
      TE.ettingshausenMessage = merit => `At ${merit.T.toPrecision(4)} K, ${merit.name} has an Ettingshausen figure of merit σN²B²T/κ = ${merit.value.toPrecision(3)} ≥ 1: entropy production is no longer positive (the Nernst-driven current carries heat up the gradient), so the state violates the second law and is not physical. Reduce N, Bz or the heating.`;
      class Solver2D {
        constructor(mesh, materials, boundaries, electrical, {
          magneticField = 0
        } = {}) {
          this.mesh = mesh;
          this.materials = materials;
          this.boundaries = boundaries;
          this.electrical = electrical;
          this.frequency = 0;
          this.undampedFailures = 0;
          TE.assert(Number.isFinite(magneticField), 'Magnetic field must be finite.');
          this.B = magneticField;
          const used = [...new Set(mesh.map)].map(id => materials[id]),
            any = key => magneticField !== 0 && used.some(m => m && m[key]);
          // Hall, magnetoresistance and Nernst act in the electrical solve; Ettingshausen (from Nernst)
          // and Righi–Leduc in the heat balance. Without them the 2D equations are solved unchanged.
          this.hallActive = any('hall') || any('magnetoresistance') || any('nernst');
          this.nernstActive = any('nernst');
          this.righiLeducActive = any('righiLeduc');
          if (this.hallActive || this.righiLeducActive) {
            const nc = mesh.cells.length,
              geometry = {nodes: new Int32Array(4 * nc), links: new Int32Array(4 * nc), A: new Float64Array(4 * nc), L: new Float64Array(4 * nc), linkCount: mesh.links.length};
            mesh.cells.forEach((cell, c) => cell.links.forEach((k, i) => {
              geometry.nodes[4 * c + i] = cell.nodes[i];
              geometry.links[4 * c + i] = k;
              geometry.A[4 * c + i] = mesh.links[k].A;
              geometry.L[4 * c + i] = mesh.links[k].L;
            }));
            this.cellGeometry = geometry;
          }
          mesh.map.forEach(id => TE.assert(Number.isInteger(id) && materials[id], 'Unknown material in map.'));
          TE.assert(['voltage', 'current', 'open_circuit'].includes(electrical.kind), 'Unknown electrical mode.');
          this.source = mesh.electrode(electrical.sourceSide, electrical.sourceRange);
          this.sink = mesh.electrode(electrical.sinkSide, electrical.sinkRange);
          const sourceSet = new Set(this.source);
          TE.assert(!this.sink.some(i => sourceSet.has(i)), 'Electrodes overlap at a node.');
          this.sourceSet = sourceSet;
          for (const side of ['left', 'right', 'bottom', 'top']) {
            const b = boundaries[side];
            TE.assert(b && ['temperature', 'flux', 'convection'].includes(b.kind), 'Define all four thermal boundaries.');
            TE.assert(Number.isFinite(b.h ?? 0) && (b.h ?? 0) >= 0, 'Convection coefficient must be nonnegative.');
          }
        }
        properties(T) {
          T.forEach(v => TE.checkRange(v, 'temperature'));
          const m = this.mesh,
            cap = Array(m.n).fill(0);
          m.cells.forEach(c => c.nodes.forEach(i => {
            const a = this.materials[c.m];
            cap[i] += a.density(T[i]) * a.heatCapacity(T[i]) * c.volume / 4;
          }));
          const p = m.links.map(e => {
            const a = this.materials[e.m],
              Ta = T[e.a],
              Tb = T[e.b],
              rho = (a.electricalResistivity(Ta) + a.electricalResistivity(Tb)) / 2;
            const link = {
              g: e.A / (e.L * rho),
              k: e.A / e.L * (a.thermalConductivity(Ta) + a.thermalConductivity(Tb)) / 2,
              alpha: (a.seebeck(Ta) + a.seebeck(Tb)) / 2,
              rho
            };
            if (this.righiLeducActive) link.kappa = (a.thermalConductivity(Ta) + a.thermalConductivity(Tb)) / 2;
            return link;
          });
          TE.assert(cap.every(v => Number.isFinite(v) && v > 0), 'Heat capacities overflow or underflow the numerical range.');
          return {
            p,
            cap
          };
        }
        thermal(t) {
          const m = this.mesh,
            fixed = new Map(),
            diag = Array(m.n).fill(0),
            rhs = Array(m.n).fill(0),
            flux = Array(m.n).fill(0);
          for (const [side, faces] of Object.entries(m.sides)) {
            const b = this.boundaries[side],
              v = TE.signal2D(b.value, t, this.frequency);
            // An inactive convection side (h = 0) adds nothing, so its ambient value is not checked.
            if (b.kind === 'temperature' || b.kind === 'convection' && (b.h ?? 0) > 0) TE.assert(v > 0, side + ' temperature must remain strictly above 0 K.');
            for (const {
              node,
              A
            } of faces) {
              if (b.kind === 'temperature') {
                TE.assert(v > 0, 'Temperature must be >0 K.');
                if (fixed.has(node)) TE.assert(Math.abs(fixed.get(node) - v) < 1e-8, 'Conflicting temperatures at a corner. Use compatible boundary temperatures.');
                fixed.set(node, v);
              }
              if (b.kind === 'flux') {
                rhs[node] -= v * A;
                flux[node] += v * A;
              }
              if (b.kind === 'convection') {
                diag[node] += (b.h ?? 0) * A;
                rhs[node] += (b.h ?? 0) * A * v;
              }
            }
          }
          return {
            fixed,
            diag,
            rhs,
            flux
          };
        }
        checkElectricalConnection(p) {
          if (this.electrical.kind === 'voltage') return;
          const m = this.mesh;
          if (!TE.hasResolvedElectricalPath(m.n, this.source, this.sink,
            visit => m.links.forEach((link, k) => visit(link.a, link.b, 1 / p[k].rho)))) {
            throw new Error(TE.electricalConnectionMessage);
          }
        }
        electric(T, p, t) {
          if (this.hallActive) return this.magneticElectric(T, p, t);
          this.checkElectricalConnection(p);
          const m = this.mesh,
            e = this.electrical,
            g = p.map(v => v.g),
            zero = Array(m.n).fill(0),
            rhs = [...zero],
            fixed = new Map();
          this.source.forEach(i => fixed.set(i, 0));
          this.sink.forEach(i => fixed.set(i, 0));
          m.links.forEach((l, k) => {
            const s = p[k].g * p[k].alpha * (T[l.b] - T[l.a]);
            rhs[l.a] += s;
            rhs[l.b] -= s;
          });
          const seebeck = m.links.map((l, k) => p[k].alpha * (T[l.b] - T[l.a]));
          const current = V => m.links.map((l, k) => g[k] * (V[l.a] - V[l.b] - seebeck[k]));
          // Passive sign convention: the sink is grounded, the terminal voltage is
          // U = V(source) − V(sink), and I is the current entering at the source, so a resistor
          // gives U = R·I and absorbs U·I.
          // Superpose V = base + U·unit (base: both electrodes at 0 V with Seebeck sources;
          // unit: source at 1 V, sink at 0 V, no sources). Terminal currents are evaluated by
          // reciprocity over the whole domain, NOT from potential differences across the
          // electrode links. Those differences are tiny inside highly conductive contacts (Cu)
          // and lose all precision when a resistive region sets the current; the link formula
          // then effectively ignored the resistor. Current entering the source:
          //   I = Σ I_k (u_a - u_b)  ⇒  Iunit = Σ g(Δu)²,  Ibase = -Σ g·s·Δu.
          // Warm starts from the previous solutions (same electrodes, slowly varying conductances)
          // reach the unchanged CG tolerance in fewer iterations than a start from zero.
          // Validation keeps electrodes on conductors; this message covers any remaining unresolvable contrast.
          const solve = (source, initial) => {
            try {
              return TE.graphSolve(m, g, zero, source, fixed, initial ? {
                initial
              } : undefined);
            } catch (error) {
              throw TE.electricalSolveError(error);
            }
          };
          const base = solve(rhs, this.lastBase);
          this.source.forEach(i => fixed.set(i, 1));
          const unit = solve(zero, this.lastUnit);
          this.lastBase = base;
          this.lastUnit = unit;
          let Iunit = 0,
            Ibase = 0;
          m.links.forEach((l, k) => {
            const du = unit[l.a] - unit[l.b];
            Iunit += g[k] * du * du;
            Ibase -= g[k] * seebeck[k] * du;
          });
          TE.assert(Iunit > 0 && Number.isFinite(Iunit) && Number.isFinite(Ibase), 'Electrodes have no conducting connection.');
          let terminalVoltage;
          if (e.kind === 'voltage') terminalVoltage = TE.signal2D(e.value, t, this.frequency);else {
            const target = e.kind === 'open_circuit' ? 0 : TE.signal2D(e.value, t, this.frequency);
            terminalVoltage = (target - Ibase) / Iunit;
          }
          const V = base.map((v, i) => v + terminalVoltage * unit[i]);
          TE.assert(V.every(Number.isFinite), 'Voltage exceeds the finite numerical range. Check excitation and material values.');
          V.forEach(v => TE.checkRange(v, 'voltage'));
          const I = current(V),
            terminalCurrent = Ibase + terminalVoltage * Iunit;
          TE.checkRange(terminalCurrent, 'current');
          TE.assert(I.every(Number.isFinite) && Number.isFinite(terminalCurrent) && Number.isFinite(terminalVoltage), 'Current or terminal voltage exceeds the finite numerical range.');
          return {
            V,
            I,
            terminalVoltage,
            current: terminalCurrent
          };
        }
        // Electrical solve in a perpendicular field Bz. With ρ̂ = ρ(1 + mB²)·I + R_H·B·R (R: rotation by
        // +90°) and 𝓔 = E − ε̂∇T, ε̂ = α·I + N·B·R, the current is J = ρ̂⁻¹𝓔. Each link keeps its own
        // longitudinal field; the transverse field is the cell average of the two perpendicular links.
        // The operator is non-symmetric, so the base and unit problems share one banded LU factorization.
        // Terminal current: I = Σ I_k·Δu_k holds for any currents that satisfy KCL, symmetric or not.
        magneticElectric(T, p, t) {
          this.checkElectricalConnection(p);
          const m = this.mesh,
            e = this.electrical,
            B = this.B,
            G = this.cellGeometry,
            nc = m.cells.length,
            flow0 = new Float64Array(4 * nc),
            src = new Float64Array(m.n),
            zero = new Float64Array(m.n);
          // The matrix depends on temperature only through ρ(T): its factorization is reused while every
          // link resistivity is unchanged (for β = 0, for the whole run).
          let cache = this.electricCache;
          if (!cache || p.some((v, k) => v.rho !== cache.rho[k])) {
            const W = new Float64Array(16 * nc),
              K = new Float64Array(16 * nc),
              l = new Float64Array(4 * nc),
              tr = new Float64Array(4 * nc);
            for (let c = 0; c < nc; c++) {
              const mat = this.materials[m.cells[c].m],
                h = mat.hall * B,
                mr = 1 + mat.magnetoresistance * B * B,
                o = 4 * c;
              for (let i = 0; i < 4; i++) {
                const r = p[G.links[o + i]].rho * mr,
                  D = r * r + h * h;
                l[o + i] = G.A[o + i] * r / D;
                tr[o + i] = G.A[o + i] * h / D;
              }
              setTensorWeights(W, c, l[o], l[o + 1], l[o + 2], l[o + 3], tr[o], tr[o + 1], tr[o + 2], tr[o + 3]);
              addCellMatrix(W, G.L, c, K);
            }
            const fixed = new Map();
            this.source.forEach(i => fixed.set(i, 0));
            this.sink.forEach(i => fixed.set(i, 0));
            let solve, unit;
            try {
              solve = TE.cellSystem(m, K, zero, fixed);
              this.source.forEach(i => fixed.set(i, 1));
              unit = solve(zero, fixed);
            } catch (error) {
              throw TE.electricalSolveError(error);
            }
            const Ihom = cellFlows(G, W, unit);
            let Iunit = 0;
            m.links.forEach((l, k) => {
              Iunit += Ihom[k] * (unit[l.a] - unit[l.b]);
            });
            cache = this.electricCache = {rho: p.map(v => v.rho), W, l, tr, solve, unit, Ihom, Iunit};
          }
          const {W, l: lw, tr: tw, unit, Ihom, Iunit} = cache;
          for (let c = 0; c < nc; c++) {
            const NB = this.materials[m.cells[c].m].nernst * B,
              o = 4 * c,
              l = [lw[o], lw[o + 1], lw[o + 2], lw[o + 3]],
              tr = [tw[o], tw[o + 1], tw[o + 2], tw[o + 3]],
              s = [0, 0, 0, 0];
            for (let i = 0; i < 4; i++) {
              const k = G.links[o + i],
                link = m.links[k];
              s[i] = p[k].alpha * (T[link.b] - T[link.a]) / G.L[o + i]; // Seebeck EMF per length
            }
            const Ta = T[G.nodes[o]],
              Tb = T[G.nodes[o + 1]],
              Tc = T[G.nodes[o + 2]],
              Td = T[G.nodes[o + 3]],
              gx = (Tb - Ta + Td - Tc) / (2 * m.dx),
              gy = (Tc - Ta + Td - Tb) / (2 * m.dy),
              nernst = [l[0] * NB * gy - tr[0] * NB * gx, l[1] * NB * gy - tr[1] * NB * gx, -l[2] * NB * gx - tr[2] * NB * gy, -l[3] * NB * gx - tr[3] * NB * gy];
            for (let k = 0; k < 4; k++) {
              const w = 16 * c + 4 * k,
                f = nernst[k] - (W[w] * s[0] + W[w + 1] * s[1] + W[w + 2] * s[2] + W[w + 3] * s[3]);
              flow0[o + k] = f; // link current at zero potential: Seebeck and Nernst EMFs
              src[G.nodes[o + LINK_NODES[k][0]]] += f;
              src[G.nodes[o + LINK_NODES[k][1]]] -= f;
            }
          }
          const fixed = new Map();
          this.source.forEach(i => fixed.set(i, 0));
          this.sink.forEach(i => fixed.set(i, 0));
          // Same diagnosis as the solve without field (electric): a singular or nonfinite banded solve.
          let base;
          try {
            base = cache.solve(src.map(v => -v), fixed);
          } catch (error) {
            throw TE.electricalSolveError(error);
          }
          const Ibase = cellFlows(G, W, base, flow0);
          let IbaseTotal = 0;
          m.links.forEach((l, k) => {
            IbaseTotal += Ibase[k] * (unit[l.a] - unit[l.b]);
          });
          TE.assert(Iunit > 0 && Number.isFinite(Iunit) && Number.isFinite(IbaseTotal), 'Electrodes have no conducting connection.');
          let terminalVoltage;
          if (e.kind === 'voltage') terminalVoltage = TE.signal2D(e.value, t, this.frequency);else {
            const target = e.kind === 'open_circuit' ? 0 : TE.signal2D(e.value, t, this.frequency);
            terminalVoltage = (target - IbaseTotal) / Iunit;
          }
          const V = base.map((v, i) => v + terminalVoltage * unit[i]);
          TE.assert(V.every(Number.isFinite), 'Voltage exceeds the finite numerical range. Check excitation and material values.');
          V.forEach(v => TE.checkRange(v, 'voltage'));
          const I = Ibase.map((v, k) => v + terminalVoltage * Ihom[k]),
            terminalCurrent = IbaseTotal + terminalVoltage * Iunit;
          TE.checkRange(terminalCurrent, 'current');
          TE.assert(I.every(Number.isFinite) && Number.isFinite(terminalCurrent) && Number.isFinite(terminalVoltage), 'Current or terminal voltage exceeds the finite numerical range.');
          return {
            V,
            I,
            terminalVoltage,
            current: terminalCurrent
          };
        }
        // Heat flow a→b along each link by conduction. In a field, the Righi–Leduc (thermal Hall) term
        // q = −κ(I − S·B·R)∇T couples each link to the transverse links of its cell.
        conductionFlows(T, p) {
          if (!this.righiLeducActive) return this.mesh.links.map((e, k) => p[k].k * (T[e.a] - T[e.b]));
          return cellFlows(this.cellGeometry, this.thermalWeights(p), T);
        }
        thermalWeights(p) {
          const m = this.mesh,
            G = this.cellGeometry,
            nc = m.cells.length,
            W = new Float64Array(16 * nc);
          for (let c = 0; c < nc; c++) {
            const SB = this.materials[m.cells[c].m].righiLeduc * this.B,
              o = 4 * c,
              l = [0, 1, 2, 3].map(i => G.A[o + i] * p[G.links[o + i]].kappa);
            setTensorWeights(W, c, l[0], l[1], l[2], l[3], l[0] * SB, l[1] * SB, l[2] * SB, l[3] * SB);
          }
          return W;
        }
        // Thermal linear solve: conjugate gradients for the symmetric 2D operator; banded LU for the
        // non-symmetric ones, with Righi–Leduc conduction or the implicit Ettingshausen matrix `extra`.
        // Reuses the banded LU factorization whenever the cell matrix, diagonal and fixed nodes are unchanged.
        thermalSolve(p, diag, rhs, fixed, initial, rtol, extra = null) {
          const m = this.mesh;
          if (!this.righiLeducActive && !extra) return TE.graphSolve(m, p.map(v => v.k), diag, rhs, fixed, {
            initial,
            rtol
          });
          let K;
          if (!extra) {
            // Only Righi–Leduc conduction reaches this branch (without it, the CG solve above returned).
            let base = this.thermalBaseCache;
            if (!base || p.some((v, k) => v.kappa !== base.cond[k])) {
              const K0 = new Float64Array(16 * m.cells.length),
                W = this.thermalWeights(p);
              for (let c = 0; c < m.cells.length; c++) addCellMatrix(W, this.cellGeometry.L, c, K0);
              base = this.thermalBaseCache = {cond: p.map(v => v.kappa), K0};
            }
            K = base.K0;
          } else {
            K = Float64Array.from(extra);
            if (this.righiLeducActive) {
              const W = this.thermalWeights(p);
              for (let c = 0; c < m.cells.length; c++) addCellMatrix(W, this.cellGeometry.L, c, K);
            } else m.cells.forEach((cell, c) => cell.links.forEach((k, i) => {
              const g = p[k].k, [a, b] = LINK_NODES[i], o = 16 * c;
              K[o + 5 * a] += g; K[o + 4 * a + b] -= g; K[o + 4 * b + a] -= g; K[o + 5 * b] += g;
            }));
          }
          const fixedKeys = [...fixed.keys()];
          let cache = this.thermalCache;
          const same = cache && cache.K.length === K.length && cache.diag.length === diag.length &&
            cache.fixedKeys.length === fixedKeys.length &&
            cache.fixedKeys.every((v, i) => v === fixedKeys[i]) &&
            diag.every((v, i) => v === cache.diag[i]) &&
            (cache.K === K || K.every((v, i) => v === cache.K[i]));
          if (!same) {
            cache = this.thermalCache = {
              K,
              diag: Float64Array.from(diag),
              fixedKeys,
              solve: TE.cellSystem(m, K, diag, fixed)
            };
          }
          return cache.solve(rhs, fixed);
        }
        balance(T, t) {
          const m = this.mesh,
            {
              p,
              cap
            } = this.properties(T),
            elect = this.electric(T, p, t),
            source = Array(m.n).fill(0),
            peltier = Array(m.n).fill(0),
            q = [],
            work = [];
          m.links.forEach((l, k) => {
            const I = elect.I[k],
              P = I * (elect.V[l.a] - elect.V[l.b]),
              pel = p[k].alpha * (T[l.a] + T[l.b]) / 2 * I;
            TE.checkRange(P, 'power');
            TE.checkRange(pel, 'power');
            TE.assert([I, P, pel].every(Number.isFinite), 'Electrical/thermal power exceeds the finite numerical range.');
            source[l.a] += -pel + P / 2;
            source[l.b] += pel + P / 2;
            // With P = I²/g + αI(Tb − Ta), the link adds −αI·Ta + I²/2g to node a and +αI·Tb + I²/2g
            // to node b: every node source is −T_i·peltier_i + Joule, exactly (Peltier and Thomson).
            peltier[l.a] += p[k].alpha * I;
            peltier[l.b] -= p[k].alpha * I;
            q.push(pel - p[k].k * (T[l.b] - T[l.a]));
            work.push(P);
          });
          const ettingshausen = this.nernstActive ? new Float64Array(16 * m.cells.length) : null;
          if (this.nernstActive || this.righiLeducActive) this.magneticHeat(T, p, elect.I, source, q, ettingshausen);
          TE.assert([...source, ...q, ...work].every(Number.isFinite), 'Heat balance exceeds the finite numerical range.');
          return {
            p,
            cap,
            ...elect,
            source,
            peltier,
            ettingshausen,
            q,
            work
          };
        }
        // Ettingshausen transport q = T·N·B·(ẑ × J), from the Peltier tensor Π = T·ε̂ (Onsager), and the
        // Righi–Leduc part of conduction in the link heat flows q. Heat moves along links from node to node,
        // so the global energy balance stays exact; the Ettingshausen part enters the node sources.
        // jacobian (optional, 16 per cell): the outflow of each cell node per kelvin at each cell node due to the
        // Ettingshausen flows at fixed current, T_mid·s with s = ∓A·N·B·J̄. Picard treats it implicitly.
        magneticHeat(T, p, I, source, q, jacobian = null) {
          const m = this.mesh;
          if (this.righiLeducActive) {
            const flows = this.conductionFlows(T, p);
            m.links.forEach((e, k) => q[k] += flows[k] + p[k].k * (T[e.b] - T[e.a]));
          }
          if (this.nernstActive) m.cells.forEach((cell, c) => {
            const NB = this.materials[cell.m].nernst * this.B;
            if (NB === 0) return;
            const [k0, k1, k2, k3] = cell.links,
              Jx = (I[k0] + I[k1]) / (m.dy * m.depth),
              Jy = (I[k2] + I[k3]) / (m.dx * m.depth);
            cell.links.forEach((k, i) => {
              const e = m.links[k],
                Tm = (T[e.a] + T[e.b]) / 2,
                s = i < 2 ? -e.A * NB * Jy : e.A * NB * Jx,
                ett = s * Tm;
              TE.checkRange(ett, 'power');
              source[e.a] -= ett;
              source[e.b] += ett;
              q[k] += ett;
              if (jacobian) {
                const [a, b] = LINK_NODES[i], o = 16 * c, h = s / 2;
                jacobian[o + 4 * a + a] += h; jacobian[o + 4 * a + b] += h;
                jacobian[o + 4 * b + a] -= h; jacobian[o + 4 * b + b] -= h;
              }
            });
          });
        }
        initial(T0) {
          let T = T0 ? [...T0] : Array(this.mesh.n).fill(300);
          TE.assert(T.length === this.mesh.n, 'T0 length mismatch.');
          for (const [i, v] of this.thermal(0).fixed) T[i] = v;
          this.properties(T);
          return T;
        }
        heatResidual(T, t, target, gammaDt, atol = 1e-9, rtol = 1e-7) {
          const b = this.balance(T, t),
            bc = this.thermal(t),
            m = this.mesh;
          // Reused by the next time step, which starts from this exact state and time.
          this.lastBalance = {
            T,
            t,
            current: b.current,
            terminalVoltage: b.terminalVoltage
          };
          const residual = b.source.map((v, i) => v + bc.rhs[i] - bc.diag[i] * T[i] - (gammaDt ? b.cap[i] * (T[i] - target[i]) / gammaDt : 0));
          const scale = b.source.map((v, i) => Math.abs(v) + Math.abs(bc.rhs[i] - bc.diag[i] * T[i]) + (gammaDt ? Math.abs(b.cap[i] * (T[i] - target[i]) / gammaDt) : 0));
          const flows = this.righiLeducActive ? this.conductionFlows(T, b.p) : null;
          m.links.forEach((e, k) => {
            const q = flows ? flows[k] : b.p[k].k * (T[e.a] - T[e.b]);
            residual[e.a] -= q;
            residual[e.b] += q;
            scale[e.a] += Math.abs(q);
            scale[e.b] += Math.abs(q);
          });
          let normalized = 0,
            watts = 0;
          for (let i = 0; i < m.n; i++) if (!bc.fixed.has(i)) {
            watts = Math.max(watts, Math.abs(residual[i]));
            normalized = Math.max(normalized, Math.abs(residual[i]) / (atol + rtol * scale[i]));
          }
          TE.assert(Number.isFinite(normalized), 'Nonfinite heat-balance residual.');
          return {
            normalized,
            watts
          };
        }
        // Damping caps the Picard contraction at (1 − relaxation) per iteration: about 10 iterations
        // per step at 0.85, versus 2–3 undamped. Acceptance tests are identical, so the damped
        // iteration is only a fallback, used when the undamped one fails or stops contracting.
        // After repeated failures the solver stays damped for the rest of the run.
        implicit(t, target, gammaDt, options = {}) {
          if (options.relaxation === undefined && this.undampedFailures < 3) {
            try {
              return this.picard(t, target, gammaDt, {
                ...options,
                relaxation: 1,
                abortOnStall: true
              });
            } catch (error) {
              // A converged state beyond the second-law limit is rejected at once: damping converges to it again.
              if (error?.final) throw error;
              this.undampedFailures++;
            }
          }
          return this.picard(t, target, gammaDt, options);
        }
        picard(t, target, gammaDt, {
          initial,
          tolerance = 2e-9,
          maxIterations = 100,
          relaxation = .85,
          residualAtol = 1e-9,
          residualRtol = 1e-7,
          abortOnStall = false
        } = {}) {
          TE.assert(Number.isFinite(tolerance) && tolerance > 0, 'Nonlinear tolerance must be positive.');
          TE.assert(Number.isInteger(maxIterations) && maxIterations >= 1, 'Nonlinear iteration limit must be a positive integer.');
          TE.assert(Number.isFinite(relaxation) && relaxation > 0 && relaxation <= 1, 'Relaxation must satisfy 0 < value <= 1.');
          TE.assert([residualAtol, residualRtol].every(v => Number.isFinite(v) && v > 0), 'Heat residual tolerances must be positive and finite.');
          const m = this.mesh,
            bc = this.thermal(t);
          let T = [...initial],
            error = Infinity,
            stalls = 0,
            linearRtol = 2e-12,
            lastResidual = null;
          for (const [i, v] of bc.fixed) T[i] = v;
          // With a Nernst coefficient, the Nernst field redistributes the current and the current the
          // Ettingshausen heat: one slow Picard mode, which contracts only by about the Ettingshausen
          // figure of merit N²B²σT/κ per iteration (0.8 for a Bi2Te3-like strength). Anderson acceleration
          // over the last iterates removes it. Without Nernst the iteration is unchanged.
          const history = this.nernstActive ? [] : null;
          for (let iteration = 0; iteration < maxIterations; iteration++) {
            // Semi-implicit Peltier: a node source −T·c with c > 0 (Peltier cooling) is moved to the
            // diagonal by adding c·T to both sides. The fixed point, the SPD matrix and the acceptance
            // test are unchanged; a lagged cooling term would make Picard oscillate at high current.
            // Ettingshausen flows T_mid·s carry heat from node to node like a convection term: their exact
            // linearization at the current J goes into the matrix (banded LU), and K·T into the right-hand
            // side, so the fixed point is again unchanged. Lagged, they stall Picard or make it diverge.
            const b = this.balance(T, t),
              implicitPeltier = b.peltier.map(v => v > 0 ? v : 0),
              diag = bc.diag.map((v, i) => v + implicitPeltier[i] + (gammaDt ? b.cap[i] / gammaDt : 0)),
              rhs = b.source.map((v, i) => v + implicitPeltier[i] * T[i] + bc.rhs[i] + (gammaDt ? b.cap[i] / gammaDt * target[i] : 0));
            if (b.ettingshausen) m.cells.forEach((cell, c) => {
              const o = 16 * c;
              for (let r = 0; r < 4; r++) for (let col = 0; col < 4; col++) rhs[cell.nodes[r]] += b.ettingshausen[o + 4 * r + col] * T[cell.nodes[col]];
            });
            const candidate = this.thermalSolve(b.p, diag, rhs, bc.fixed, T, linearRtol, b.ettingshausen);
            const previousError = error;
            error = Math.max(...candidate.map((v, i) => Math.abs(v - T[i])));
            stalls = error > tolerance && error >= previousError ? stalls + 1 : 0;
            TE.assert(!abortOnStall || stalls < 2, 'Picard iteration is not contracting.');
            TE.assert(candidate.every(v => Number.isFinite(v) && v > 0), 'Nonphysical temperature. Check excitation and material laws.');
            candidate.forEach(v => TE.checkRange(v, 'temperature'));
            if (error <= tolerance) {
              const residual = this.heatResidual(candidate, t, target, gammaDt, residualAtol, residualRtol);
              this.lastNonlinearDiagnostics = {
                iterations: iteration + 1,
                updateKelvin: error,
                heatResidualWatts: residual.watts,
                heatResidualNormalized: residual.normalized
              };
              if (residual.normalized <= 1) {
                // Converged, but a state past the second-law limit is not physical: reject it like any
                // result outside the operating range.
                const merit = this.nernstActive ? this.maxEttingshausenMerit(candidate) : null;
                if (merit && merit.value >= 1) throw Object.assign(new Error(TE.ettingshausenMessage(merit)), {final: true});
                return candidate;
              }
              // The update has converged but the heat balance has not. With small time steps the CG
              // tolerance, relative to capacity × absolute temperature, is looser than the balance
              // test, and the warm-started solve would return the same state. Tighten it, down to 2E-14: closer
              // to rounding, conjugate gradients would stall and fail with an unrelated message. The banded LU
              // of the magnetic model is exact to rounding and has no tolerance: there the next
              // iteration only relinearizes.
              lastResidual = residual.normalized;
              if (!this.righiLeducActive && !b.ettingshausen) linearRtol = Math.max(linearRtol / 100, 2e-14);
            }
            const step = candidate.map((v, i) => bc.fixed.has(i) ? v : T[i] + relaxation * (v - T[i]));
            T = history ? this.anderson(history, T, candidate, step, relaxation, bc.fixed) : step;
          }
          const merit = this.nernstActive ? this.maxEttingshausenMerit(T) : null;
          throw new Error(`Nonlinear thermal iteration failed (update ${error.toExponential(2)} K${lastResidual === null ? '' : `, heat-balance residual ${lastResidual.toExponential(2)}`}). ` +
            (merit && merit.value >= 1 ? TE.ettingshausenMessage(merit) + ' ' : '') +
            (gammaDt ? 'Reduce the excitation or use more time steps per period.' : 'Reduce the excitation or check the material laws.'));
        }
        // Largest Ettingshausen figure of merit over the nodes (see TE.ettingshausenMerit), for error messages.
        maxEttingshausenMerit(T) {
          let best = {value: 0, T: 0, name: ''};
          this.mesh.cells.forEach(cell => {
            const a = this.materials[cell.m];
            for (const i of cell.nodes) {
              const value = TE.ettingshausenMerit(a.electricalResistivity(T[i]), a.thermalConductivity(T[i]), a, T[i], this.B);
              if (value > best.value) best = {value, T: T[i], name: a.name};
            }
          });
          return best;
        }
        // Anderson acceleration (depth 3) of the fixed-point map T → candidate. With f = candidate − T and
        // the differences ΔT, Δf of successive iterates, γ minimizes |f − Δf·γ| and the next iterate is
        // T + β·f − (ΔT + β·Δf)·γ (β = relaxation). An accelerated iterate that is not finite or leaves the
        // operating range is replaced by the plain step. Acceptance tests are unchanged.
        anderson(history, T, candidate, step, beta, fixed) {
          const f = candidate.map((v, i) => fixed.has(i) ? 0 : v - T[i]);
          history.push({T, f});
          if (history.length > 4) history.shift();
          const m = history.length - 1;
          if (m < 1) return step;
          const dT = [], dF = [];
          for (let j = 0; j < m; j++) {
            dT.push(history[j + 1].T.map((v, i) => v - history[j].T[i]));
            dF.push(history[j + 1].f.map((v, i) => v - history[j].f[i]));
          }
          // Normal equations (m ≤ 3), with a relative Tikhonov term against nearly parallel differences.
          const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0),
            A = dF.map(a => dF.map(b => dot(a, b))),
            rhs = dF.map(a => dot(a, f)),
            trace = A.reduce((sum, row, i) => sum + row[i], 0);
          if (!(trace > 0)) return step;
          A.forEach((row, i) => row[i] += 1e-10 * trace);
          for (let k = 0; k < m; k++) for (let r = k + 1; r < m; r++) {
            const q = A[r][k] / A[k][k];
            for (let c = k; c < m; c++) A[r][c] -= q * A[k][c];
            rhs[r] -= q * rhs[k];
          }
          const gamma = Array(m).fill(0);
          for (let k = m - 1; k >= 0; k--) {
            let v = rhs[k];
            for (let c = k + 1; c < m; c++) v -= A[k][c] * gamma[c];
            gamma[k] = v / A[k][k];
          }
          const next = T.map((v, i) => {
            if (fixed.has(i)) return step[i];
            let x = v + beta * f[i];
            for (let j = 0; j < m; j++) x -= gamma[j] * (dT[j][i] + beta * dF[j][i]);
            return x;
          });
          if (!next.every(v => Number.isFinite(v) && v >= 1 && v <= 2000)) return step;
          try {
            this.properties(next);
            return next;
          } catch {
            return step;
          }
        }
        snapshot(T, t = 0) {
          const m = this.mesh,
            b = this.balance(T, t),
            Jx = [],
            Jy = [],
            qx = [],
            qy = [];
          m.cells.forEach(c => {
            const [a, bb, cc, d] = c.links;
            Jx.push((b.I[a] + b.I[bb]) / (m.dy * m.depth));
            Jy.push((b.I[cc] + b.I[d]) / (m.dx * m.depth));
            qx.push((b.q[a] + b.q[bb]) / (m.dy * m.depth));
            qy.push((b.q[cc] + b.q[d]) / (m.dx * m.depth));
          });
          for (const [key, values] of Object.entries({
            Jx,
            Jy,
            qx,
            qy
          })) values.forEach(v => TE.checkRange(v, key));
          const bc = this.thermal(t),
            res = b.source.map((v, i) => v + bc.rhs[i] - bc.diag[i] * T[i]);
          const flows = this.righiLeducActive ? this.conductionFlows(T, b.p) : null;
          m.links.forEach((e, k) => {
            const v = flows ? flows[k] : b.p[k].k * (T[e.a] - T[e.b]);
            res[e.a] -= v;
            res[e.b] += v;
          });
          let heatOut = 0;
          for (const [side, faces] of Object.entries(m.sides)) {
            const c = this.boundaries[side],
              v = TE.signal2D(c.value, t, this.frequency);
            if (c.kind !== 'temperature') for (const {
              node,
              A
            } of faces) heatOut += A * (c.kind === 'flux' ? v : (c.h ?? 0) * (T[node] - v));
          }
          for (const [i] of bc.fixed) heatOut += res[i];
          const electricalPower = b.current * b.terminalVoltage;
          TE.checkRange(electricalPower, 'power');
          TE.assert([...Jx, ...Jy, ...qx, ...qy, electricalPower, heatOut, ...res].every(Number.isFinite), 'Derived current density, heat flux or power exceeds the finite numerical range.');
          return {
            temperature: [...T],
            voltage: b.V,
            Jx,
            Jy,
            qx,
            qy,
            current: b.current,
            terminalVoltage: b.terminalVoltage,
            electricalPower,
            // Heat leaving through the boundaries minus absorbed electrical power U·I: zero in a steady state.
            // In a periodic run it is the rate of change of the stored heat, and only its cycle mean vanishes.
            energyResidual: heatOut - electricalPower,
            freeResidualWatts: Math.max(0, ...res.filter((_, i) => !bc.fixed.has(i)).map(Math.abs))
          };
        }
        solveSteady(options = {}) {
          this.frequency = 0;
          TE.assert(TE.hasThermalAnchor({thermal: this.boundaries}), 'Steady state requires a thermal anchor.');
          const T = this.implicit(0, null, 0, {
            ...options,
            initial: this.initial(options.T0)
          });
          return {
            ...this.snapshot(T, 0),
            diagnostics: {
              ...this.lastNonlinearDiagnostics
            },
            method: 'steady',
            converged: true
          };
        }
        solvePeriodic(frequency, {
          samples = 128,
          maxPeriods = 100,
          minPeriods = 3,
          periodicAtol = 2e-7,
          periodicRtol = 1e-10,
          tolerance = 2e-9,
          harmonicVoltageAtol = null,
          harmonicCurrentAtol = 1e-10,
          harmonicRtol = 1e-6,
          extrapolate = true,
          checkpointEvery = 5,
          checkpointIntervalMs = 1000,
          T0,
          onProgress = () => {},
          onCheckpoint
        } = {}) {
          TE.assert(Number.isFinite(frequency) && frequency > 0, 'Frequency must be positive.');
          TE.assert(Number.isInteger(samples) && samples >= 32 && samples <= 2048, 'Use 32–2048 integer steps per period.');
          TE.assert(Number.isInteger(maxPeriods) && maxPeriods <= 1000 && Number.isInteger(minPeriods) && maxPeriods >= minPeriods && minPeriods >= 2, 'Invalid cycle limit.');
          TE.assert([periodicAtol, periodicRtol, tolerance, harmonicCurrentAtol, harmonicRtol].every(v => Number.isFinite(v) && v > 0) && (harmonicVoltageAtol === null || Number.isFinite(harmonicVoltageAtol) && harmonicVoltageAtol > 0), 'Solver tolerances must be positive and finite.');
          TE.assert(Number.isInteger(checkpointEvery) && checkpointEvery >= 1 && Number.isFinite(checkpointIntervalMs) && checkpointIntervalMs >= 0, 'Invalid checkpoint cadence.');
          TE.assert(Number.isFinite(1 / (frequency * samples)) && 1 / (frequency * samples) > 0, 'Unrepresentable time step.');
          TE.assert(TE.estimateRetainedBytes({
            nx: this.mesh.nx,
            ny: this.mesh.ny,
            samples
          }) <= TE.retainedMemoryLimit, 'Periodic retained data exceeds the 256 MiB estimate. Reduce mesh size or time steps.');
          this.frequency = frequency;
          let T = this.initial(T0),
            older = null,
            previous = null,
            previousTerminal = null,
            history,
            terminal,
            cycle,
            error = Infinity;
          let temperatureError = Infinity,
            harmonicError = Infinity,
            lastCheckpoint = 0,
            packageMs = 0,
            maxHeatResidual = 0,
            maxHeatResidualWatts = 0,
            cycleStarts = [],
            extrapolations = 0;
          const dt = 1 / (frequency * samples),
            anchored = TE.hasThermalAnchor({thermal: this.boundaries});
          // Keep the voltage test consistent with the temperature test: a cycle-to-cycle temperature
          // change of periodicAtol across the strongest Seebeck coefficient moves the terminal voltage
          // by about αmax·periodicAtol. A much stricter voltage tolerance would set the cycle count
          // through the slowly settling DC Seebeck offset, long after 1ω had converged.
          const alphaMax = this.properties(T).p.reduce((s, v) => Math.max(s, Math.abs(v.alpha)), 0);
          harmonicVoltageAtol = harmonicVoltageAtol ?? Math.max(1e-12, alphaMax * periodicAtol);
          const packageCycle = converged => {
            const traces = {
              temperature: history,
              voltage: [],
              Jx: [],
              Jy: [],
              qx: [],
              qy: [],
              current: terminal.current,
              terminalVoltage: terminal.terminalVoltage
            };
            // Build retained fields directly; avoid a second full array of snapshot objects.
            // Cycle energy balance: in a periodic state the stored heat returns to its starting value, so the
            // cycle means of the boundary heat outflow and of U·I are equal. Their difference is the mean rate
            // of heat storage: an independent check of periodicity (thermal drift, missing anchor).
            let cycleEnergyResidual = 0,
              cycleMeanPower = 0;
            // The snapshots re-solve the electrical problem at every saved sample, which would leave their
            // potentials as the warm start of the next time step. Checkpoints follow the wall clock, so the
            // run would then differ in its last digits from one execution to the next: keep the warm start.
            const warmStart = [this.lastBase, this.lastUnit];
            for (let i = 0; i < samples; i++) {
              const record = this.snapshot(history[i], ((cycle - 1) * samples + i) * dt);
              for (const key of ['voltage', 'Jx', 'Jy', 'qx', 'qy']) traces[key].push(record[key]);
              cycleEnergyResidual += record.energyResidual / samples;
              cycleMeanPower += record.electricalPower / samples;
            }
            [this.lastBase, this.lastUnit] = warmStart;
            const harmonics = {};
            for (const [key, value] of Object.entries(traces)) harmonics[key] = TE.extractHarmonics(value, 3);
            return {
              ...traces,
              harmonics,
              time: Array.from({
                length: samples
              }, (_, i) => i * dt),
              frequency,
              samples,
              periods: cycle,
              cycleStartTime: (cycle - 1) / frequency,
              periodicError: Number.isFinite(error) ? error : null,
              finalTemperature: [...T],
              method: this.hallActive || this.righiLeducActive
                ? `BDF2 / nonlinear Picard / ${this.hallActive ? 'banded LU' : 'matrix-free CG'} (electrical), ${this.righiLeducActive || this.nernstActive ? 'banded LU' : 'matrix-free CG'} (thermal)`
                : 'BDF2 / nonlinear Picard / matrix-free CG',
              converged,
              diagnostics: {
                temperatureCycleError: Number.isFinite(temperatureError) ? temperatureError : null,
                terminalHarmonicError: Number.isFinite(harmonicError) ? harmonicError : null,
                heatResidualNormalized: maxHeatResidual,
                heatResidualWatts: maxHeatResidualWatts,
                cycleEnergyResidualWatts: cycleEnergyResidual,
                cycleMeanPowerWatts: cycleMeanPower,
                harmonicVoltageAtol,
                harmonicCurrentAtol,
                harmonicRtol,
                cycleExtrapolations: extrapolations
              }
            };
          };
          for (cycle = 1; cycle <= maxPeriods; cycle++) {
            history = [];
            terminal = {
              current: [],
              terminalVoltage: []
            };
            maxHeatResidual = 0;
            maxHeatResidualWatts = 0;
            for (let j = 0; j < samples; j++) {
              history.push([...T]);
              const time = ((cycle - 1) * samples + j) * dt;
              const cached = this.lastBalance,
                electrical = cached && cached.T === T && cached.t === time ? cached : this.electric(T, this.properties(T).p, time);
              terminal.current.push(electrical.current);
              terminal.terminalVoltage.push(electrical.terminalVoltage);
              const target = T.map((v, i) => older ? 4 * v / 3 - older[i] / 3 : v),
                gamma = older ? 2 / 3 : 1;
              const next = this.implicit(((cycle - 1) * samples + j + 1) * dt, target, gamma * dt, {
                initial: T,
                tolerance
              });
              older = T;
              T = next;
              maxHeatResidual = Math.max(maxHeatResidual, this.lastNonlinearDiagnostics.heatResidualNormalized);
              maxHeatResidualWatts = Math.max(maxHeatResidualWatts, this.lastNonlinearDiagnostics.heatResidualWatts);
              if (j % Math.max(1, Math.floor(samples / 20)) === 0 || j === samples - 1) onProgress({
                cycle,
                maxPeriods,
                step: j + 1,
                samples,
                error: Number.isFinite(error) ? error : null
              });
            }
            const terminalHarmonics = {
              current: TE.extractHarmonics(terminal.current),
              terminalVoltage: TE.extractHarmonics(terminal.terminalVoltage)
            };
            if (previous) {
              temperatureError = 0;
              history.forEach((row, j) => row.forEach((v, i) => temperatureError = Math.max(temperatureError, Math.abs(v - previous[j][i]) / (periodicAtol + periodicRtol * Math.max(Math.abs(v), Math.abs(previous[j][i]))))));
              harmonicError = 0;
              for (const key of ['current', 'terminalVoltage']) for (let n = 0; n <= 3; n++) {
                const a = terminalHarmonics[key][n],
                  b = previousTerminal[key][n],
                  atol = key === 'current' ? harmonicCurrentAtol : harmonicVoltageAtol;
                harmonicError = Math.max(harmonicError, Math.hypot(a.re - b.re, a.im - b.im) / (atol + harmonicRtol * Math.max(Math.hypot(a.re, a.im), Math.hypot(b.re, b.im))));
              }
              error = Math.max(temperatureError, harmonicError, maxHeatResidual);
            }
            onProgress({
              cycle,
              maxPeriods,
              step: samples,
              samples,
              error: Number.isFinite(error) ? error : null,
              temperatureError: Number.isFinite(temperatureError) ? temperatureError : null,
              harmonicError: Number.isFinite(harmonicError) ? harmonicError : null
            });
            if (cycle >= minPeriods && error <= 1) return packageCycle(true);
            // First and last cycles are always saved. Intermediate checkpoints re-evaluate every sample
            // and are throttled so packaging stays below about 10% of the run time.
            const now = Date.now();
            if (onCheckpoint && (cycle === 1 || cycle === maxPeriods || (cycle % checkpointEvery === 0 || now - lastCheckpoint >= checkpointIntervalMs) && now - lastCheckpoint >= 9 * packageMs)) {
              onCheckpoint(packageCycle(false));
              const done = Date.now();
              packageMs = done - now;
              lastCheckpoint = done;
            }
            previous = history;
            previousTerminal = terminalHarmonics;
            // Cycle extrapolation. The approach to the periodic state is dominated by the slowest
            // thermal mode, so successive cycle-start states differ by d_k ≈ λ·d_(k−1). Jump to the
            // limit along that mode, then run at least two plain cycles: acceptance still compares
            // two unextrapolated cycles with unchanged tolerances. Never within the last two cycles.
            cycleStarts.push(T);
            if (cycleStarts.length > 3) cycleStarts.shift();
            if (extrapolate && older && cycleStarts.length === 3 && cycle <= maxPeriods - 2) {
              // Without a thermal anchor, net heating leaves a drift whose ratio approaches 1 from below: the
              // wide window would throw such a state toward the operating limit, so the narrow one applies.
              const jump = TE.cycleExtrapolation(cycleStarts, anchored ? {} : {maxRatio: .995});
              let shifted = jump && T.map((v, i) => v + jump.shift[i]);
              if (shifted) try {
                this.properties(shifted);
              } catch {
                shifted = null; // Outside the operating range or a material law: keep integrating.
              }
              if (shifted) {
                T = shifted;
                older = older.map((v, i) => v + jump.shift[i]);
                previous = null;
                previousTerminal = null;
                cycleStarts = [];
                error = temperatureError = harmonicError = Infinity;
                extrapolations++;
              }
            }
          }
          const failure = new Error(`Periodic state not reached in ${maxPeriods} cycles (combined error ${error.toExponential(2)}).${anchored ? '' : ' ' + TE.anchorHint}`);
          failure.unconverged = true;
          throw failure;
        }
      }
      TE.Solver2D = Solver2D;
    })(globalThis.TE);

    /* Conservative retained-data budget, separate from temporary export memory. */
    (function (TE) {
      TE.retainedMemoryLimit = 256 * 1024 * 1024;
      TE.estimateRetainedBytes = (c, points = 1) => points * c.samples * (2 * (c.nx + 1) * (c.ny + 1) + 4 * c.nx * c.ny) * 32;
    })(globalThis.TE);

    /* Shared validation for UI, JSON import and worker. Errors retain field paths. */
    (function (TE) {
      TE.validate2DConfig = c => {
        const errors = [],
          add = (path, message) => errors.push({
            path,
            message
          });
        const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
        const finite = (v, p) => {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            add(p, 'Must be a finite number.');
            return false;
          }
          return true;
        };
        const positive = (v, p) => {
          if (!finite(v, p)) return false;
          if (v <= 0) {
            add(p, 'Must be strictly positive (greater than zero).');
            return false;
          }
          return true;
        };
        const integer = (v, p, min, max = Infinity) => {
          if (!finite(v, p)) return false;
          if (!Number.isInteger(v) || v < min || v > max) {
            add(p, `Must be an integer from ${min}${max === Infinity ? ' upward' : ' to ' + max}.`);
            return false;
          }
          return true;
        };
        if (!object(c)) return [{
          path: 'model',
          message: 'The model must be a JSON object.'
        }];
        if (!['steady', 'periodic'].includes(c.mode)) add('mode', 'Select steady or periodic mode.');
        const periodic = c.mode === 'periodic';
        // Magnetic field Bz (T), perpendicular to the plane; absent means 0.
        const field = c.magneticField === undefined ? 0 : c.magneticField;
        if (finite(field, 'magneticField') && Math.abs(field) > 100) add('magneticField', 'Use a field between −100 and 100 T.');
        const nxOK = integer(c.nx, 'nx', 2),
          nyOK = integer(c.ny, 'ny', 1),
          nodeLimit = TE.nodeLimit(c.mode);
        if (nxOK && nyOK && (c.nx + 1) * (c.ny + 1) > nodeLimit) {
          const kind = periodic ? 'A periodic (AC) model' : 'The mesh';
          add('nx', `${kind} may contain at most ${nodeLimit} nodes; this mesh has ${(c.nx + 1) * (c.ny + 1)}.`);
          add('ny', `Reduce Nx or Ny to stay at or below ${nodeLimit} nodes.`);
        }
        const lxOK = positive(c.lx, 'lx'),
          lyOK = positive(c.ly, 'ly'),
          depthOK = positive(c.depth, 'depth');
        if (nxOK && nyOK && lxOK && lyOK && depthOK) {
          const dx = c.lx / c.nx,
            dy = c.ly / c.ny;
          for (const v of [dx, dy, dx * dy * c.depth / 4, dx * c.depth / 2, dy * c.depth / 2, c.lx * c.ly * c.depth]) if (!Number.isFinite(v) || v <= 0) {
            add('depth', 'Dimensions produce zero or overflowing cell volumes/areas. Use numerically representable dimensions.');
            break;
          }
        }
        if (finite(c.frequency, 'frequency') && (periodic ? c.frequency <= 0 : c.frequency < 0)) add('frequency', periodic ? 'Frequency must be strictly positive for a periodic run.' : 'Frequency cannot be negative.');
        // 64–1024 steps per period, as the editor offers and project import requires. The solver's own
        // guard (solvePeriodic) stays wider for direct numerical use.
        const samplesOK = integer(c.samples, 'samples', 64, 1024);
        if (periodic && nxOK && nyOK && samplesOK && TE.estimateRetainedBytes(c) > TE.retainedMemoryLimit) add('samples', 'Periodic retained data exceeds the 256 MiB estimate. Reduce mesh size or time steps.');
        integer(c.maxPeriods, 'maxPeriods', 3, 1000);
        if (periodic && Number.isFinite(c.frequency) && c.frequency > 0 && samplesOK) {
          const dt = 1 / (c.frequency * c.samples);
          if (!Number.isFinite(dt) || dt <= 0) add('frequency', 'The frequency and step count produce an unrepresentable time step.');
        }
        function signal(s, path) {
          if (typeof s === 'number') {
            finite(s, path + '.bias');
            return {
              bias: s,
              amplitude: 0,
              phase: 0
            };
          }
          if (!object(s)) {
            add(path, 'Use a finite scalar or a bias/amplitude/phase object.');
            return null;
          }
          const p = {
            bias: s.bias ?? 0,
            amplitude: s.amplitude ?? 0,
            phase: s.phase ?? 0
          };
          for (const k of Object.keys(p)) if (s[k] === null) {
            add(path + '.' + k, 'Null is not a number.');
            p[k] = NaN;
          } else finite(p[k], path + '.' + k);
          if (Number.isFinite(p.bias) && Number.isFinite(p.amplitude) && (!Number.isFinite(p.bias + Math.abs(p.amplitude)) || !Number.isFinite(p.bias - Math.abs(p.amplitude)))) add(path + '.amplitude', 'Bias and amplitude overflow the representable signal range.');
          return p;
        }
        const probeTemperatures = new Set([300]),
          thermalSignals = {};
        if (!object(c.thermal)) add('thermal', 'Define all four thermal boundaries.');
        else for (const side of Object.keys(c.thermal)) if (!['left', 'right', 'bottom', 'top'].includes(side)) add('thermal', 'Unknown thermal boundary: ' + side);
        for (const side of ['left', 'right', 'bottom', 'top']) {
          const b = c.thermal?.[side],
            p = 'thermal.' + side;
          if (!object(b)) {
            add(p, 'Define this thermal boundary.');
            continue;
          }
          if (!['temperature', 'flux', 'convection'].includes(b.kind)) add(p + '.kind', 'Unknown thermal condition.');
          const s = signal(b.value, p + '.value');
          thermalSignals[side] = s;
          const h = b.h === undefined ? 0 : b.h;
          if (finite(h, p + '.h') && h < 0) add(p + '.h', 'Convection h must be nonnegative.');
          // A convection side with h = 0 exchanges no heat: its ambient value is inactive and not checked.
          const active = b.kind === 'temperature' || b.kind === 'convection' && Number.isFinite(h) && h > 0;
          if (s && active && Object.values(s).every(Number.isFinite)) {
            const low = s.bias - (periodic ? Math.abs(s.amplitude) : 0),
              high = s.bias + (periodic ? Math.abs(s.amplitude) : 0);
            if (low <= 0 || !Number.isFinite(high)) {
              const msg = periodic ? 'Temperature must stay above 0 K for the entire cycle: DC > |AC peak|.' : 'Absolute temperature must be strictly greater than 0 K.';
              add(p + '.value.bias', msg);
              if (periodic) add(p + '.value.amplitude', msg);
            } else if (b.kind === 'temperature' && (low < 1 || high > TE.resultLimits.temperature)) {
              const msg = `Prescribed temperature must stay within the application operating range 1–${TE.resultLimits.temperature} K${periodic ? ' for the entire cycle' : ''}.`;
              add(p + '.value.bias', msg);
              if (periodic) add(p + '.value.amplitude', msg);
            } else {
              // Convection specifies the ambient, not the solid temperature. Material laws are
              // evaluated only within the solid's operating envelope; runtime checks still apply.
              probeTemperatures.add(Math.max(1, Math.min(TE.resultLimits.temperature, low)));
              probeTemperatures.add(Math.max(1, Math.min(TE.resultLimits.temperature, high)));
            }
          }
        }
        // Compare whole prescribed waveforms at shared Dirichlet corners, not only t=0.
        for (const [a, b] of [['left', 'bottom'], ['left', 'top'], ['right', 'bottom'], ['right', 'top']]) {
          if (c.thermal?.[a]?.kind !== 'temperature' || c.thermal?.[b]?.kind !== 'temperature') continue;
          const x = thermalSignals[a],
            y = thermalSignals[b];
          if (!x || !y || ![...Object.values(x), ...Object.values(y)].every(Number.isFinite)) continue;
          const phasor = s => [s.bias, periodic ? s.amplitude * Math.cos(TE.phaseRadians(s.phase)) : 0, periodic ? s.amplitude * Math.sin(TE.phaseRadians(s.phase)) : 0];
          const X = phasor(x),
            Y = phasor(y);
          if (X.some((v, i) => Math.abs(v - Y[i]) > 1e-8)) {
            add(`thermal.${a}.value.bias`, `Temperature waveforms conflict at the ${a}/${b} corner.`);
            add(`thermal.${b}.value.bias`, `Temperature waveforms conflict at the ${a}/${b} corner.`);
          }
        }
        if (c.mode === 'steady' && object(c.thermal) && !TE.hasThermalAnchor(c)) add('thermal', 'A steady problem needs a thermal anchor: an imposed temperature or convection with h > 0.');
        const mats = c.materials;
        if (!Array.isArray(mats) || mats.length < 1 || mats.length > 12) add('materials', 'Define between 1 and 12 materials.');else mats.forEach((m, i) => {
          const p = `materials.${i}`;
          if (!object(m)) {
            add(p, 'Invalid material definition.');
            return;
          }
          if (m.name !== undefined && (typeof m.name !== 'string' || !m.name.trim())) add(p + '.name', 'Material name cannot be empty.');
          else if (m.name !== undefined && m.name.length > 200) add(p + '.name', 'Material name must have at most 200 characters.');
          function law(value, path, isPositive) {
            if (typeof value === 'number') {
              if (isPositive) positive(value, path);else finite(value, path);
              return;
            }
            if (typeof value === 'function') return; // Supported only through the source/API, never through JSON eval.
            if (!object(value) || !['linear', 'inverseLinear'].includes(value.type)) {
              add(path, 'Use a number or a supported temperature-dependent law.');
              return;
            }
            finite(value.value, path);
            if (value.slope !== undefined) finite(value.slope, path);
            if (value.reference !== undefined) positive(value.reference, path);
          }
          for (const k of ['rho', 'Cp', 'k', 'sigma', 'alpha']) law(m[k], p + '.' + k, k !== 'alpha');
          for (const k of ['beta', 'alphaSlope', 'hall', 'nernst', 'righiLeduc', 'magnetoresistance']) if (m[k] !== undefined) finite(m[k], p + '.' + k);
          if (typeof m.magnetoresistance === 'number' && Number.isFinite(field) && !(1 + m.magnetoresistance * field * field > 0)) add(p + '.magnetoresistance', 'Resistivity must stay positive in the field: 1 + m·B² > 0.');
          // Catch inadmissible laws at the reference, initial and prescribed extreme temperatures.
          for (const key of ['rho', 'Cp', 'k', 'sigma', 'alpha']) {
            if (errors.some(e => e.path === p + '.' + key)) continue;
            let prop = m[key];
            if (key === 'sigma' && typeof prop === 'number') prop = {
              type: 'inverseLinear',
              value: prop,
              slope: m.beta ?? 0,
              reference: 300
            };
            if (key === 'alpha' && typeof prop === 'number') prop = {
              type: 'linear',
              value: prop,
              slope: m.alphaSlope ?? 0,
              reference: 300
            };
            for (const T of probeTemperatures) {
              try {
                const v = TE.law(prop, T);
                if (!Number.isFinite(v) || key !== 'alpha' && v <= 0) throw new Error();
              } catch {
                add(p + '.' + key, `${key} must be ${key === 'alpha' ? 'finite' : 'finite and strictly positive'} at ${T.toPrecision(6)} K. Check its temperature law.`);
                break;
              }
            }
          }
          if (!errors.some(e => e.path === p + '.rho' || e.path === p + '.Cp')) for (const T of probeTemperatures) {
            try {
              const capacity = TE.law(m.rho, T) * TE.law(m.Cp, T);
              if (!Number.isFinite(capacity) || capacity <= 0) throw new Error();
            } catch {
              add(p + '.Cp', 'Density × heat capacity must be finite and strictly positive.');
              break;
            }
          }
          // Second law in the field: the Ettingshausen figure of merit must stay below 1 (TE.ettingshausenMerit).
          if (typeof m.nernst === 'number' && m.nernst !== 0 && Number.isFinite(field) && field !== 0 && !errors.some(e => e.path.startsWith(p + '.'))) for (const T of probeTemperatures) {
            const sigma = typeof m.sigma === 'number' ? {type: 'inverseLinear', value: m.sigma, slope: m.beta ?? 0, reference: 300} : m.sigma;
            let merit;
            try {
              merit = TE.ettingshausenMerit(1 / TE.law(sigma, T), TE.law(m.k, T), m, T, field);
            } catch {
              continue;
            }
            if (!(merit < 1)) {
              add(p + '.nernst', `With Bz = ${field} T, the Ettingshausen figure of merit σN²B²T/κ is ${merit.toPrecision(3)} at ${T.toPrecision(4)} K: it must stay below 1, or entropy production is no longer positive and no stable state exists (second law). Reduce N or Bz.`);
              break;
            }
          }
        });
        // With an invalid Nx or Ny (already reported), the map cannot be checked against them: no second error.
        const meshOK = nxOK && nyOK && (c.nx + 1) * (c.ny + 1) <= TE.nodeLimits.steady;
        if (!Array.isArray(c.materialMap)) add('materialMap', 'Material map must have exactly Nx × Ny cells.');else if (!meshOK) {} else if (c.materialMap.length !== c.nx * c.ny) add('materialMap', 'Material map must have exactly Nx × Ny cells.');else if (!Array.isArray(mats) || c.materialMap.some(id => !Number.isInteger(id) || id < 0 || id >= mats.length)) add('materialMap', 'Every cell must reference an existing material.');
        const e = c.electrical,
          contacts = {};
        if (!object(e)) add('electrical', 'Define the electrical contacts and control mode.');else {
          if (!['voltage', 'current', 'open_circuit'].includes(e.kind)) add('electrical.kind', 'Unknown electrical control mode.');
          signal(e.value, 'electrical.value');
          for (const name of ['source', 'sink']) {
            const side = e[name + 'Side'],
              range = e[name + 'Range'],
              p = 'electrical.' + name + 'Range';
            const sideOK = ['left', 'right', 'bottom', 'top'].includes(side);
            if (!sideOK) add('electrical.' + name + 'Side', 'Select a valid boundary side.');
            const rangeOK = Array.isArray(range) && range.length === 2 && range.every(v => typeof v === 'number' && Number.isFinite(v)) && range[0] >= 0 && range[1] <= 1 && range[0] < range[1];
            if (!rangeOK) add(p, 'Electrode range must satisfy 0% ≤ start < end ≤ 100%.');
            if (sideOK && rangeOK && meshOK) {
              const count = ['left', 'right'].includes(side) ? c.ny : c.nx,
                ids = [];
              for (let k = 0; k <= count; k++) if (TE.onElectrode(k / count, range)) ids.push(side === 'left' ? k * (c.nx + 1) : side === 'right' ? k * (c.nx + 1) + c.nx : side === 'bottom' ? k : c.ny * (c.nx + 1) + k);
              contacts[name] = ids;
              if (ids.length < 2) add(p, 'Electrode must cover at least two boundary nodes. Enlarge its range or refine the mesh.');
            }
          }
          if (contacts.source && contacts.sink) {
            const set = new Set(contacts.source);
            if (contacts.sink.some(n => set.has(n))) {
              add('electrical.sourceRange', 'Source and sink electrodes overlap at a node.');
              add('electrical.sinkRange', 'Source and sink electrodes must not overlap.');
            }
          }
          // Each electrode must touch conducting material. Forcing current through a near-insulator next
          // to good conductors (contrast beyond ~1E14) cannot be resolved in double precision.
          if (contacts.source && contacts.sink && Array.isArray(mats) && Array.isArray(c.materialMap) && !errors.some(e => e.path.startsWith('materials') || e.path === 'materialMap')) {
            const sigma = mats.map(m => {
              try {
                const v = typeof m.sigma === 'number' ? m.sigma : TE.law(m.sigma, 300);
                return Number.isFinite(v) && v > 0 ? v : NaN;
              } catch {
                return NaN;
              }
            });
            const best = Math.max(...new Set(c.materialMap.map(id => sigma[id])));
            for (const name of ['source', 'sink']) {
              if (contacts[name].length < 2) continue;
              let touching = 0;
              for (const node of contacts[name]) {
                const i = node % (c.nx + 1),
                  j = Math.floor(node / (c.nx + 1));
                for (const jj of [j - 1, j]) for (const ii of [i - 1, i]) if (ii >= 0 && jj >= 0 && ii < c.nx && jj < c.ny) touching = Math.max(touching, sigma[c.materialMap[jj * c.nx + ii]]);
              }
              if (Number.isFinite(best) && touching < 1e-14 * best) add('electrical.' + name + 'Range', `The ${name} electrode touches only near-insulating material (σ ≤ ${touching.toPrecision(3)} S/m, against ${best.toPrecision(3)} S/m elsewhere). Place it on a conductor.`);
            }
            const drive = typeof e.value === 'number' ? e.value : e.value?.bias ?? 0,
              peak = periodic && typeof e.value === 'object' ? e.value?.amplitude ?? 0 : 0;
            if (e.kind === 'current' && (drive !== 0 || peak !== 0) && !errors.some(issue => issue.path.startsWith('electrical'))) {
              const stride = c.nx + 1;
              const connected = TE.hasResolvedElectricalPath(stride * (c.ny + 1), contacts.source, contacts.sink, visit => {
                for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) {
                  const a = j * stride + i, s = sigma[c.materialMap[j * c.nx + i]];
                  visit(a, a + 1, s); visit(a + stride, a + stride + 1, s);
                  visit(a, a + stride, s); visit(a + 1, a + stride + 1, s);
                }
              });
              if (!connected) add('electrical', TE.electricalConnectionMessage);
            }
          }
        }
        if (c.hallProbes !== undefined) {
          const probes = c.hallProbes,
            ok = name => object(probes?.[name]) && [probes[name].x, probes[name].y].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1);
          if (!object(probes)) add('hallProbes', 'Define the Hall voltage probes P+ and P−.');
          else {
            for (const name of ['plus', 'minus']) if (!ok(name)) add('hallProbes.' + name, 'Probe coordinates must be between 0 and 100 %.');
            if (ok('plus') && ok('minus') && nxOK && nyOK) {
              const node = q => Math.round(q.y * c.ny) * (c.nx + 1) + Math.round(q.x * c.nx);
              if (node(probes.plus) === node(probes.minus)) add('hallProbes.minus', 'P+ and P− snap to the same node. Move them apart.');
            }
          }
        }
        return errors;
      };
      // A fixed temperature, or convection with h > 0, sets the temperature level. Without one a steady
      // problem is singular, and a periodic run drifts with any net heating (Joule heat, a DC heat flux).
      TE.hasThermalAnchor = c => Object.values(c?.thermal ?? {}).some(b => b?.kind === 'temperature' || b?.kind === 'convection' && Number.isFinite(b.h) && b.h > 0);
      TE.anchorHint = 'No thermal anchor fixes the mean temperature, so any net heating makes it drift every cycle and no periodic state is reached: fix a temperature on one edge or use convection with h > 0.';
      // Non-blocking advice: the model is valid and runs, but probably not as intended.
      // Weak-field range of the constant magnetic coefficients: R_H, N and S are first-order terms in the
      // Hall angle μ_H·B = σ|R_H|·B and m·B² a second-order one, so beyond these values the neglected
      // field dependence of the coefficients (and of α and κ) is no longer small.
      TE.weakFieldLimits = Object.freeze({hallAngle: .3, magnetoresistance: .1});
      TE.fieldWarnings = c => {
        const B = c?.magneticField;
        if (typeof B !== 'number' || !Number.isFinite(B) || B === 0 || !Array.isArray(c.materials) || !Array.isArray(c.materialMap)) return [];
        const used = new Set(c.materialMap),
          number = v => typeof v === 'number' && Number.isFinite(v) ? v : 0,
          out = [];
        c.materials.forEach((m, i) => {
          if (!used.has(i) || !m || typeof m !== 'object') return;
          let sigma = 0;
          try {
            sigma = number(typeof m.sigma === 'number' ? m.sigma : TE.law(m.sigma, 300));
          } catch {}
          const angle = sigma * Math.abs(number(m.hall) * B),
            mr = Math.abs(number(m.magnetoresistance)) * B * B,
            over = [];
          if (angle > TE.weakFieldLimits.hallAngle) over.push(`Hall angle σ|R_H·Bz| = ${angle.toPrecision(2)} (weak-field range: up to ${TE.weakFieldLimits.hallAngle})`);
          if (mr > TE.weakFieldLimits.magnetoresistance) over.push(`magnetoresistance m·Bz² = ${mr.toPrecision(2)} (weak-field range: up to ${TE.weakFieldLimits.magnetoresistance})`);
          if (over.length) out.push({
            path: 'magneticField',
            message: `${typeof m.name === 'string' && m.name ? m.name : 'Material ' + i}: ${over.join('; ')}. The constant coefficients R_H, N, S and m describe weak fields only: at this field the real coefficients depend on Bz, and so do α and κ, so expect errors of the order of these values. Reduce Bz or enter coefficients measured at this field.`
          });
        });
        return out;
      };
      TE.modelWarnings = c => !c || typeof c !== 'object' ? [] : [
        ...(c.mode === 'periodic' && c.thermal && typeof c.thermal === 'object' && !TE.hasThermalAnchor(c) ? [{
          path: 'thermal',
          message: TE.anchorHint
        }] : []),
        ...TE.fieldWarnings(c)
      ];
      TE.assertValid2DConfig = c => {
        const issues = TE.validate2DConfig(c);
        if (issues.length) {
          const e = new Error(issues.map(v => `${v.path}: ${v.message}`).join('\n'));
          e.validationIssues = issues;
          throw e;
        }
        return c;
      };
    })(globalThis.TE);
    (function (TE) {
      // Model file format version, checked when models and projects are imported (3D format).
      TE.modelVersion = 3;
      // The copper of lib/Copper.json, the one copper of every example: the startup leg and the Joule example use
      // it directly, and the module and RC examples fall back to it when the file cannot be read (app.libraryCopies).
      // The regression suite checks that it equals the file.
      TE.libraryCopper = Object.freeze({
        name: 'Copper',
        rho: 8960,
        Cp: 385,
        k: 401,
        sigma: 57478566.4581124,
        beta: 0.004176967424511028,
        alpha: 1.83e-6,
        alphaSlope: 0,
        hall: -5.17e-11,
        nernst: 0,
        righiLeduc: -0.002972,
        magnetoresistance: 8.83e-6,
        color: '#edaf6e'
      });
      // Startup example ("Cu / BiTe / Cu · thermoelectric leg"): a p-type BiTe leg between two copper
      // contacts, run as a Peltier cooler. The other examples derived from it set what they change.
      TE.default2D = () => ({
        version: TE.modelVersion,
        description: 'Thermoelectric leg Cu / BiTe / Cu: a 2 mm p-type BiTe leg between two 0.5 mm copper contacts (1 mm × 1 mm cross-section), driven by 2 A DC from left to right. ' +
          'Positive current enters the BiTe at the left junction, where the Seebeck coefficient rises: Peltier heat αT·I is absorbed there (cold junction) and released at the right junction (hot junction), ' +
          'from where it leaves through the right contact, held at 300 K. The left contact is insulated (no heat load), so the cold side falls to its no-load limit, about 230 K: ' +
          'with constant properties, α·Tc·I = I²R/2 + (300 K − Tc)/R_th, R = L/(σA) = 20 mΩ and R_th = L/(kA) = 1333 K/W. ' +
          'Try: current arrows on the Results map; the temperature profile (nearly uniform in each copper contact, curved in BiTe by Joule heat); more current (cooling improves up to about α·Tc/R ≈ 2.4 A, then Joule heat wins); ' +
          'a heat load on the cold side as a negative left flux (positive = outward); −1 A (the junctions swap and the insulated left side heats, to about 444 K: beyond about −1.7 A no steady state exists, because the Peltier heat αT·I grows with T); ' +
          'open circuit with the left side at 350 K (Seebeck generator); an AC current with zero DC bias: the 1ω Peltier heat has opposite signs at the two junctions (compare the 1ω phase map), while Joule heat appears at DC and 2ω.',
        mode: 'steady',
        nx: 24,
        ny: 8,
        lx: .003,
        ly: .001,
        depth: .001,
        frequency: 2,
        samples: 128,
        maxPeriods: 100,
        magneticField: 0,
        hallProbes: {
          plus: {x: .5, y: 0},
          minus: {x: .5, y: 1}
        },
        materials: [{...TE.libraryCopper}, {
          name: 'BiTe',
          rho: 7700,
          Cp: 150,
          k: 1.5,
          sigma: 1e5,
          beta: .002,
          alpha: 2e-4,
          alphaSlope: 2e-7,
          color: '#73d8d0'
        }],
        // 0.5 mm copper | 2 mm BiTe | 0.5 mm copper, cells of 0.125 mm.
        materialMap: Array.from({
          length: 24 * 8
        }, (_, i) => i % 24 < 4 || i % 24 >= 20 ? 0 : 1),
        thermal: {
          left: {
            kind: 'flux',
            value: {
              bias: 0,
              amplitude: 0,
              phase: 0
            },
            h: 0
          },
          right: {
            kind: 'temperature',
            value: {
              bias: 300,
              amplitude: 0,
              phase: 0
            },
            h: 0
          },
          bottom: {
            kind: 'flux',
            value: {
              bias: 0,
              amplitude: 0,
              phase: 0
            },
            h: 0
          },
          top: {
            kind: 'flux',
            value: {
              bias: 0,
              amplitude: 0,
              phase: 0
            },
            h: 0
          }
        },
        electrical: {
          kind: 'current',
          value: {
            bias: 2,
            amplitude: 0,
            phase: 0
          },
          sourceSide: 'left',
          sinkSide: 'right',
          sourceRange: [0, 1],
          sinkRange: [0, 1]
        }
      });
      TE.from2DConfig = c => {
        TE.assertValid2DConfig(c);
        TE.assert(['steady', 'periodic'].includes(c.mode), 'Unknown simulation mode.');
        TE.assert(Array.isArray(c.materials) && c.materials.length > 0, 'Define at least one material.');
        const mesh = new TE.Mesh2D({
          nx: c.nx,
          ny: c.ny,
          lx: c.lx,
          ly: c.ly,
          depth: c.depth,
          materialMap: c.materialMap
        });
        const materials = c.materials.map(m => new TE.ThermoelectricMaterial({
          ...m,
          sigma: typeof m.sigma === 'number' ? {
            type: 'inverseLinear',
            value: m.sigma,
            slope: m.beta ?? 0,
            reference: 300
          } : m.sigma,
          alpha: typeof m.alpha === 'number' ? {
            type: 'linear',
            value: m.alpha,
            slope: m.alphaSlope ?? 0,
            reference: 300
          } : m.alpha
        }));
        const thermal = JSON.parse(JSON.stringify(c.thermal)),
          electric = JSON.parse(JSON.stringify(c.electrical));
        if (c.mode === 'steady') {
          const dc = v => typeof v === 'number' ? v : v.bias ?? 0;
          for (const b of Object.values(thermal)) b.value = dc(b.value);
          electric.value = dc(electric.value);
        }
        return new TE.Solver2D(mesh, materials, thermal, electric, {
          magneticField: c.magneticField ?? 0
        });
      };
      TE.run2D = (c, progress, checkpoint) => {
        const s = TE.from2DConfig(c);
        const decorate = r => ({
          ...TE.checkResult(r),
          config: c,
          mesh: {
            nx: c.nx,
            ny: c.ny,
            lx: c.lx,
            ly: c.ly,
            depth: c.depth,
            x: s.mesh.x,
            y: s.mesh.y,
            materialMap: s.mesh.map
          },
          convention: 'Peak phasors: u(t)=U0+Re(sum(Un exp(i n omega t))). Terminal voltage U = V(source)-V(sink), V(sink) = 0; current I enters the source; absorbed power = U*I.'
        });
        const r = c.mode === 'steady' ? s.solveSteady() : s.solvePeriodic(c.frequency, {
          samples: c.samples,
          maxPeriods: c.maxPeriods,
          onProgress: progress,
          onCheckpoint: checkpoint ? r => checkpoint(decorate(r)) : undefined
        });
        return decorate(r);
      };
    })(globalThis.TE);

    /* Presentation helpers: displayed rounding never replaces an unchanged raw value. */
    (function (TE) {
      TE.formatInputNumber = value => {
        if (!Number.isFinite(value)) return String(value);
        const rounded = Number(value.toPrecision(10));
        if (rounded !== 0 && (Math.abs(rounded) >= 1e4 || Math.abs(rounded) < 1e-3)) return rounded.toExponential().replace('e+', 'E').replace('e', 'E');
        return String(rounded);
      };
      TE.setNumberInput = (element, value) => {
        const display = TE.formatInputNumber(value);
        element.value = display;
        element.dataset.rawNumber = String(value);
        element.dataset.displayNumber = display;
      };
      TE.readNumberInput = element => {
        TE.assert(element.value.trim() !== '', 'A numerical value is required.');
        const raw = element.dataset.rawNumber;
        return TE.finite(Number(raw !== undefined && element.value === element.dataset.displayNumber ? raw : element.value), 'Numerical value');
      };
      // Exact decimal rescaling for unit-scaled inputs (mm, %, µV/K): the decimal text is shifted by a power
      // of ten and parsed once, as JSON would: 10.14 µV/K reads as 1.014e-5 V/K, whereas 10.14 / 1e6 is 1 ulp off.
      TE.shiftDecimal = (text, exponent) => {
        const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+))?\s*$/.exec(String(text));
        return match ? Number(`${match[1]}e${Number(match[2] ?? 0) + exponent}`) : Number(text) * 10 ** exponent;
      };
      // A scaled input shows value·10^exponent and keeps the SI value itself, used while that display is unchanged.
      TE.setScaledInput = (element, value, exponent) => {
        TE.setNumberInput(element, TE.shiftDecimal(String(value), exponent));
        element.dataset.siNumber = String(value);
        element.dataset.siDisplay = element.dataset.displayNumber;
      };
      TE.readScaledInput = (element, exponent) => {
        TE.assert(element.value.trim() !== '', 'A numerical value is required.');
        const {siNumber, siDisplay, rawNumber, displayNumber} = element.dataset;
        if (siNumber !== undefined && element.value === siDisplay) return TE.finite(Number(siNumber), 'Numerical value');
        const text = rawNumber !== undefined && element.value === displayNumber ? rawNumber : element.value;
        return TE.finite(TE.shiftDecimal(text, -exponent), 'Numerical value');
      };
      TE.escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[c]);
      // Heat-map palette shared by the interactive maps and the exported figures; t from 0 to 1.
      TE.heatColor = t => {
        const stops = [[24, 44, 89], [36, 107, 153], [87, 182, 173], [227, 193, 110], [244, 141, 75]],
          x = typeof t === 'number' && !Number.isNaN(t) ? t : .5,
          u = Math.max(0, Math.min(1, x)) * 4,
          i = Math.min(3, Math.floor(u)),
          f = u - i;
        return `rgb(${stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f)).join(',')})`;
      };
      // Painting colours are #rrggbb in lower case, as <input type=color> reports them; anything else
      // (missing, named or malformed) shows and saves as the default colour.
      TE.defaultMaterialColor = '#73d8d0';
      TE.materialColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : TE.defaultMaterialColor;
      TE.historyForPlot = (result, values) => {
        const time = result.time.map(v => v * 1000),
          y = [...values];
        // Only a converged periodic history may be closed back to its first sample.
        if (result.converged) {
          time.push(1000 / result.frequency);
          y.push(values[0]);
        }
        return {
          time,
          values: y
        };
      };
      TE.remeshConfig = (config, {
        nx,
        ny,
        lx,
        ly,
        depth
      }) => {
        // Validate before allocating or mutating the displayed model.
        TE.assert(Number.isInteger(nx) && Number.isInteger(ny) && nx >= 2 && ny >= 1, 'Element counts must be integers: Nx ≥ 2 and Ny ≥ 1.');
        TE.assert((nx + 1) * (ny + 1) <= TE.nodeLimits.steady, `Requested mesh: ${nx * ny} elements, ${(nx + 1) * (ny + 1)} nodes. The limit is ${TE.nodeLimits.steady} nodes; reduce Nx or Ny.`);
        TE.assert([lx, ly, depth].every(v => Number.isFinite(v) && v > 0), 'Dimensions and depth must be positive.');
        const next = {
          ...config,
          nx,
          ny,
          lx,
          ly,
          depth
        };
        next.materialMap = Array.from({
          length: nx * ny
        }, (_, k) => {
          const i = k % nx,
            j = Math.floor(k / nx),
            oldI = Math.min(config.nx - 1, Math.floor((i + .5) / nx * config.nx)),
            oldJ = Math.min(config.ny - 1, Math.floor((j + .5) / ny * config.ny));
          return config.materialMap[oldJ * config.nx + oldI];
        });
        return next;
      };
    })(globalThis.TE);
    (function (TE) {
      TE.inferSimulationMode = c => {
        const ac = v => typeof v === 'object' && v !== null && Number.isFinite(v.amplitude) && v.amplitude !== 0;
        if (c.electrical.kind !== 'open_circuit' && ac(c.electrical.value)) return 'periodic';
        if (Object.values(c.thermal).some(b => ac(b.value) && (b.kind !== 'convection' || b.h > 0))) return 'periodic';
        return 'steady';
      };
    })(globalThis.TE);
    (function (TE) {
      TE.surfaceField = (r, key, sample = 0) => {
        TE.assert(['temperature', 'voltage', 'Jx', 'Jy', 'J', 'qx', 'qy'].includes(key), 'Unknown surface field.');
        const periodic = r.method !== 'steady',
          c = r.config;
        TE.assert(Number.isInteger(sample) && sample >= 0 && sample < (periodic ? r.samples : 1), 'Invalid surface sample.');
        const get = k => periodic ? r[k][sample] : r[k],
          nodal = ['temperature', 'voltage'].includes(key);
        const raw = key === 'J' ? get('Jx').map((v, i) => Math.hypot(v, get('Jy')[i])) : get(key);
        const cells = nodal ? Array.from({
          length: c.nx * c.ny
        }, (_, k) => {
          const i = k % c.nx,
            j = Math.floor(k / c.nx),
            a = j * (c.nx + 1) + i;
          return (raw[a] + raw[a + 1] + raw[a + c.nx + 1] + raw[a + c.nx + 2]) / 4;
        }) : [...raw];
        return {
          cells,
          nodal,
          range: TE.valueRange(cells, nodal ? raw : []),
          unit: key === 'temperature' ? 'K' : key === 'voltage' ? 'V' : ['qx', 'qy'].includes(key) ? 'W/m²' : 'A/m²'
        };
      };
      // Hall voltage V_H = V(P+) − V(P−) between the probe nodes nearest to the given fractions. With the
      // default probes (P+ bottom middle, P− top middle) a long bar with current along +x gives R_H·I·B/t.
      TE.hallProbeNodes = c => {
        const probes = c.hallProbes ?? {plus: {x: .5, y: 0}, minus: {x: .5, y: 1}},
          node = q => Math.round(q.y * c.ny) * (c.nx + 1) + Math.round(q.x * c.nx);
        return {plus: node(probes.plus), minus: node(probes.minus)};
      };
      TE.hallVoltage = r => {
        const {plus, minus} = TE.hallProbeNodes(r.config);
        if (r.method === 'steady') return {value: r.voltage[plus] - r.voltage[minus]};
        return {
          history: r.voltage.map(row => row[plus] - row[minus]),
          harmonics: r.harmonics.voltage.map(row => ({re: row[plus].re - row[minus].re, im: row[plus].im - row[minus].im}))
        };
      };
      // Shared canvas/SVG label placement. Thin strips can put inward-facing labels on top of
      // each other; place those labels on opposite horizontal sides of their markers instead.
      TE.hallProbeLayout = (c, {left, top, w, h}, {fontSize = 10, lowerOffset = -8, upperOffset = 16} = {}) => {
        const {plus, minus} = TE.hallProbeNodes(c);
        const markers = [[plus, 'P+'], [minus, 'P−']].map(([node, label]) => {
          const i = node % (c.nx + 1), j = Math.floor(node / (c.nx + 1)),
            x = left + i / c.nx * w, y = top + h - j / c.ny * h;
          return {label, x, y, tx: x, ty: y + (j < c.ny / 2 ? lowerOffset : upperOffset), anchor: 'middle'};
        });
        const [a, b] = markers;
        if (Math.abs(a.ty - b.ty) < fontSize + 4 && Math.abs(a.tx - b.tx) < 3 * fontSize) {
          const ordered = a.x <= b.x ? [a, b] : [b, a];
          ordered[0].tx -= 8; ordered[0].anchor = 'end';
          ordered[1].tx += 8; ordered[1].anchor = 'start';
        }
        return markers;
      };
      // Field-induced transport in the painted materials, by the solver's own activation rule (Solver2D:
      // hallActive, nernstActive, righiLeducActive). Bz = 0 or all-zero coefficients solve exactly the 2D model.
      TE.fieldEffects = c => {
        const B = c.magneticField ?? 0,
          used = new Set(c.materialMap ?? []),
          any = key => B !== 0 && (c.materials ?? []).some((m, i) => used.has(i) && Boolean(m?.[key]));
        return {
          electrical: any('hall') || any('magnetoresistance') || any('nernst'),
          thermal: any('righiLeduc') || any('nernst'),
          // A transverse (Hall-type) voltage needs a Hall, Nernst or Righi–Leduc coefficient.
          transverse: any('hall') || any('nernst') || any('righiLeduc')
        };
      };
      TE.linearSolvers = c => {
        const f = TE.fieldEffects(c),
          name = lu => lu ? 'banded LU' : 'matrix-free CG';
        return `${name(f.electrical)} (electrical), ${name(f.thermal)} (thermal)`;
      };
      // V(P+) − V(P−) is a Hall voltage only when the field acts transversely. Otherwise it is just the
      // potential difference between two points (e.g. across a floating insulator) and is not reported.
      TE.hallStatus = c => {
        if (!(c.magneticField ?? 0)) return {active: false, reason: 'Bz = 0: no Hall voltage.'};
        if (!TE.fieldEffects(c).transverse) return {active: false, reason: 'No Hall, Nernst or Righi–Leduc coefficient in the painted materials: no Hall voltage.'};
        return {active: true, reason: ''};
      };
      const complexRatio = (a, b) => {
        const d = b.re * b.re + b.im * b.im;
        return {re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d};
      };
      // Terminal peak phasors (DC to 3ω; steady: DC only), the 1ω impedance U₁/I₁ and the absorbed power
      // (U·I, or its mean over the saved cycle). Ratios need a terminal current: none in open circuit, and
      // none below currentFloor, the numerical resolution relative to the largest current phasor.
      TE.terminalQuantities = r => {
        const periodic = r.method !== 'steady',
          voltage = periodic ? r.harmonics.terminalVoltage : [{re: r.terminalVoltage, im: 0}],
          current = periodic ? r.harmonics.current : [{re: r.current, im: 0}],
          openCircuit = r.config.electrical.kind === 'open_circuit',
          size = z => Math.hypot(z.re, z.im),
          voltageFloor = Math.max(1e-16, 1e-10 * Math.max(...voltage.map(size))),
          currentFloor = Math.max(1e-15, 1e-10 * Math.max(...current.map(size)));
        let meanPower = r.electricalPower ?? r.terminalVoltage * r.current;
        if (periodic) {
          meanPower = 0;
          for (let j = 0; j < r.samples; j++) meanPower += r.terminalVoltage[j] * r.current[j];
          meanPower /= r.samples;
        }
        const impedance = periodic && !openCircuit && size(current[1]) > currentFloor ? complexRatio(voltage[1], current[1]) : null;
        return {periodic, voltage, current, impedance, meanPower, openCircuit, voltageFloor, currentFloor};
      };
      // Hall voltage (DC, or the 1ω phasor) with R_xy = V_H/I, when the field acts transversely.
      TE.hallSummary = r => {
        const status = TE.hallStatus(r.config);
        if (!status.active) return {...status, voltage: null, resistance: null};
        const t = TE.terminalQuantities(r),
          hall = TE.hallVoltage(r),
          voltage = t.periodic ? hall.harmonics[1] : {re: hall.value, im: 0},
          i = t.current[t.periodic ? 1 : 0];
        return {...status, voltage, resistance: !t.openCircuit && Math.hypot(i.re, i.im) > t.currentFloor ? complexRatio(voltage, i) : null};
      };
      // Steady probe difference ΔV = V(P+) − V(P−) and R₄ = ΔV/I, at any field. A difference below the
      // resolution of the electrical solve is rounding noise and reads as zero: conjugate gradients stop at
      // a relative tolerance of 2E-12, which leaves about 1E-12 of the potential span between two nodes
      // (floor 1E-9); the banded LU of the magnetic model is exact to rounding (floor 1E-12).
      TE.fourTerminal = r => {
        TE.assert(r.method === 'steady', 'The four-terminal readout applies to steady results.');
        const t = TE.terminalQuantities(r),
          raw = TE.hallVoltage(r).value,
          span = TE.valueRange(r.voltage),
          floor = (TE.fieldEffects(r.config).electrical ? 1e-12 : 1e-9) * Math.max(Math.abs(r.terminalVoltage), span.hi - span.lo, 1e-15),
          voltage = Math.abs(raw) > floor ? raw : 0;
        return {voltage, floor, resistance: !t.openCircuit && Math.abs(r.current) > t.currentFloor ? voltage / r.current : null};
      };
      // Arrows show the current pattern Re(Ĵₙ·exp(iθ)), the field at nωt = θ. θ is the phase at which the
      // terminal current of that harmonic peaks; without one (open circuit, or a harmonic absent from the
      // terminals), it is the phase that maximizes Σ|J|². DC uses the mean field (θ = 0).
      TE.arrowPhase = (r, n) => {
        if (r.method === 'steady' || !n) return {theta: 0, basis: 'dc'};
        const size = z => Math.hypot(z.re, z.im),
          I = r.harmonics.current[n],
          peak = Math.max(...r.harmonics.current.slice(1).map(size));
        if (r.config.electrical.kind !== 'open_circuit' && size(I) > Math.max(1e-15, 1e-6 * peak)) return {theta: -Math.atan2(I.im, I.re), basis: 'terminal'};
        const x = r.harmonics.Jx[n],
          y = r.harmonics.Jy[n];
        let A = 0,
          B = 0,
          C = 0;
        for (let k = 0; k < x.length; k++) {
          A += x[k].re * x[k].re + y[k].re * y[k].re;
          B += x[k].im * x[k].im + y[k].im * y[k].im;
          C += x[k].re * x[k].im + y[k].re * y[k].im;
        }
        // Σ|Re(Ĵe^{iθ})|² = A cos²θ + B sin²θ − 2C sinθ cosθ is largest at θ = ½·atan2(−2C, A − B).
        return {theta: A === B && C === 0 ? 0 : Math.atan2(-2 * C, A - B) / 2, basis: 'pattern'};
      };
      // Colour-scale range over displayed cell values and, for nodal fields, the nodal values: cell
      // averages never reach the nodal extremes (e.g. a prescribed boundary temperature).
      TE.valueRange = (...lists) => {
        let lo = Infinity,
          hi = -Infinity;
        for (const list of lists) for (const v of list) if (v !== null && Number.isFinite(v)) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        return lo <= hi ? {
          lo,
          hi
        } : {
          lo: 0,
          hi: 0
        };
      };
      TE.arrowNoiseFloor = r => {
        let reference = 0;
        const p = r.method !== 'steady';
        if (p) {
          for (let n = 0; n < r.harmonics.Jx.length; n++) for (let i = 0; i < r.harmonics.Jx[n].length; i++) {
            const a = r.harmonics.Jx[n][i],
              b = r.harmonics.Jy[n][i];
            reference = Math.max(reference, Math.hypot(a.re, a.im, b.re, b.im));
          }
        } else for (let i = 0; i < r.Jx.length; i++) reference = Math.max(reference, Math.hypot(r.Jx[i], r.Jy[i]));
        return Math.max(1e-12, reference * 1e-8);
      };
    })(globalThis.TE);

    /* Frequency sweep orchestration and complex-response analysis. No DOM dependencies. */
    (function (TE) {
      'use strict';

      TE.sweepFrequencies = s => {
        TE.assert(s && Number.isFinite(s.min) && s.min > 0 && Number.isFinite(s.max) && s.max > s.min, 'Sweep: require 0 < minimum < maximum frequency.');
        TE.assert(Number.isInteger(s.points) && s.points >= 2 && s.points <= 100, 'Sweep: use 2–100 frequency points.');
        TE.assert(['log', 'linear'].includes(s.spacing), 'Sweep: choose logarithmic or linear spacing.');
        const f = Array.from({
          length: s.points
        }, (_, i) => i === 0 ? s.min : i === s.points - 1 ? s.max : s.spacing === 'log' ? Math.exp(Math.log(s.min) + (Math.log(s.max) - Math.log(s.min)) * i / (s.points - 1)) : s.min + (s.max - s.min) * i / (s.points - 1));
        TE.assert(f.every((v, i) => Number.isFinite(v) && v > 0 && (!i || v > f[i - 1])), 'Sweep frequencies are too close to resolve.');
        return f;
      };
      TE.validateSweep = c => {
        const frequencies = TE.sweepFrequencies(c.sweep);
        TE.assert(TE.inferSimulationMode(c) === 'periodic', 'A frequency sweep needs a nonzero active electrical or thermal AC excitation.');
        const bytes = TE.estimateRetainedBytes(c, frequencies.length);
        TE.assert(bytes <= TE.retainedMemoryLimit, 'Sweep retained data exceeds the 256 MiB estimate. Reduce frequency points, mesh size or time steps.');
        // The model is validated once: in TE.validate2DConfig only the frequency check and the time step
        // 1/(f·samples) depend on the frequency. Every frequency is positive (sweepFrequencies); the time
        // step is checked per point below. A new frequency-dependent check must be repeated here as well.
        TE.assertValid2DConfig({
          ...c,
          mode: 'periodic',
          frequency: frequencies[0]
        });
        for (const frequency of frequencies) {
          const dt = 1 / (frequency * c.samples);
          if (!(Number.isFinite(dt) && dt > 0)) throw Object.assign(new Error('frequency: The frequency and step count produce an unrepresentable time step.'), {
            validationIssues: [{path: 'frequency', message: 'The frequency and step count produce an unrepresentable time step.'}]
          });
        }
        return frequencies;
      };
      TE.runSweep = (c, emit = () => {}) => {
        const frequencies = TE.validateSweep(c);
        let completed = 0,
          unconverged = 0;
        for (let index = 0; index < frequencies.length; index++) {
          const frequency = frequencies[index],
            point = {
              index,
              frequency,
              total: frequencies.length
            };
          emit({
            type: 'sweepStart',
            ...point
          });
          let last = null;
          try {
            const r = TE.run2D({
              ...c,
              sweep: {
                ...c.sweep,
                enabled: false
              },
              mode: 'periodic',
              frequency
            }, p => emit({
              type: 'progress',
              progress: p,
              ...point
            }), r => {
              last = r;
              emit({
                type: 'checkpoint',
                result: r,
                ...point
              });
            });
            emit({
              type: 'sweepPoint',
              result: r,
              ...point
            });
            completed++;
          } catch (e) {
            // The final cycle is always checkpointed before the budget error is thrown.
            if (e?.unconverged && last && !last.converged && last.periods === last.config.maxPeriods) {
              emit({
                type: 'sweepPoint',
                result: last,
                message: e.message,
                ...point
              });
              unconverged++;
              continue;
            }
            emit({
              type: 'sweepError',
              message: String(e?.message ?? e),
              ...point
            });
            return;
          }
        }
        emit({
          type: 'sweepDone',
          completed,
          unconverged
        });
      };
      const mag = z => Math.hypot(z.re, z.im),
        angle = z => Math.atan2(z.im, z.re) * 180 / Math.PI,
        wrap = v => ((v + 180) % 360 + 360) % 360 - 180;
      const signal = s => {
        const a = typeof s === 'number' ? 0 : s?.amplitude ?? 0,
          p = TE.phaseRadians(s?.phase ?? 0);
        return {
          re: a * Math.cos(p),
          im: a * Math.sin(p)
        };
      };
      TE.bodeRows = (results, o = {}) => {
        const {
          quantity = 'terminalVoltage',
          harmonic = 1,
          reference = 'drive',
          normalization = 'raw',
          phaseFloor = 1e-12,
          unwrap = false,
          x = .5,
          y = .5
        } = o;
        TE.assert(['terminalVoltage', 'current', 'impedance', 'hallVoltage', 'temperature', 'voltage', 'Jx', 'Jy', 'qx', 'qy'].includes(quantity), 'Unknown Bode quantity.');
        TE.assert([1, 2, 3].includes(harmonic), 'Choose harmonic 1, 2 or 3.');
        TE.assert(['raw', 'fundamental', 'power'].includes(normalization), 'Unknown Bode normalization.');
        TE.assert(['time', 'drive', 'current', 'terminalVoltage', 'left', 'right', 'top', 'bottom'].includes(reference), 'Unknown phase reference.');
        TE.assert(Number.isFinite(phaseFloor) && phaseFloor >= 0, 'Phase threshold must be finite and nonnegative.');
        TE.assert([x, y].every(v => Number.isFinite(v) && v >= 0 && v <= 1), 'Probe coordinates must be between 0 and 100%.');
        TE.assert(quantity !== 'impedance' || harmonic === 1, 'Impedance uses the fundamental (1ω).');
        TE.assert(quantity === 'impedance' || reference !== 'time' || normalization === 'raw', 'Time reference has no amplitude for normalization.');
        let previous = null;
        return results.map(r => {
          const c = r.config,
            n = quantity === 'impedance' ? 1 : harmonic,
            nodal = ['temperature', 'voltage'].includes(quantity),
            i = nodal ? Math.round(x * c.nx) : Math.min(c.nx - 1, Math.floor(x * c.nx)),
            j = nodal ? Math.round(y * c.ny) : Math.min(c.ny - 1, Math.floor(y * c.ny));
          const index = j * (c.nx + (nodal ? 1 : 0)) + i;
          const z = quantity === 'impedance' ? r.harmonics.terminalVoltage[1] : ['terminalVoltage', 'current'].includes(quantity) ? r.harmonics[quantity][n] : quantity === 'hallVoltage' ? TE.hallVoltage(r).harmonics[n] : r.harmonics[quantity][n][index];
          let unit = quantity === 'impedance' ? 'Ω' : quantity === 'current' ? 'A' : quantity === 'temperature' ? 'K' : ['terminalVoltage', 'voltage', 'hallVoltage'].includes(quantity) ? 'V' : ['qx', 'qy'].includes(quantity) ? 'W/m²' : 'A/m²',
            ref = {
              re: 1,
              im: 0
            },
            refUnit = '',
            reason = '';
          if (quantity === 'impedance' || reference === 'current') {
            ref = r.harmonics.current[1];
            refUnit = 'A';
            if (c.electrical.kind === 'open_circuit') reason = 'Open circuit: zero terminal-current reference.';
          } else if (reference === 'terminalVoltage') {
            ref = r.harmonics.terminalVoltage[1];
            refUnit = 'V';
          } else if (reference === 'drive') {
            ref = signal(c.electrical.value);
            refUnit = c.electrical.kind === 'current' ? 'A' : 'V';
            if (c.electrical.kind === 'open_circuit') reason = 'Electrical drive is inactive in open circuit.';
          } else if (reference !== 'time') {
            const b = c.thermal[reference];
            ref = signal(b.value);
            refUnit = b.kind === 'flux' ? 'W/m²' : 'K';
            if (b.kind === 'convection' && !((b.h ?? 0) > 0)) reason = 'Convection reference is inactive (h = 0).';
          }
          const a = mag(z),
            refMag = mag(ref),
            refSeries = quantity === 'impedance' || reference === 'current' ? r.harmonics.current : reference === 'terminalVoltage' ? r.harmonics.terminalVoltage : null;
          // Relative noise gate for measured terminal references; imposed references are exact inputs.
          const refFloor = reference === 'time' && quantity !== 'impedance' ? 0 : Math.max(refUnit === 'K' || refUnit === 'W/m²' ? 1e-9 : 1e-12, refSeries ? Math.max(...refSeries.map(mag)) * 1e-10 : 0);
          if (!Number.isFinite(refMag) || refMag <= refFloor) reason = reason || 'Reference amplitude is zero or below numerical resolution.';
          const exponent = normalization === 'power' ? n : 1,
            divisor = quantity === 'impedance' ? refMag : normalization === 'raw' ? 1 : refMag ** exponent;
          let magnitude = reason && (quantity === 'impedance' || normalization !== 'raw') ? null : a / divisor;
          if (magnitude !== null && !Number.isFinite(magnitude)) {
            magnitude = null;
            reason = reason || 'Normalization exceeds the finite numerical range.';
          }
          if (quantity !== 'impedance' && normalization !== 'raw') unit += '/(' + refUnit + (exponent === 1 ? '' : '^' + exponent) + ')';
          // Impedance U/I needs no sign flip: U = V(source) − V(sink) and I enters the source.
          let phase = !reason && a > phaseFloor ? wrap(angle(z) - n * angle(ref)) : null;
          if (magnitude !== null && magnitude > 1e15) {
            magnitude = null;
            phase = null;
            reason = 'Normalized magnitude exceeds the display limit (1E15). Check reference amplitude and units.';
          }
          if (!r.converged) {
            magnitude = null;
            phase = null;
            reason = 'Unconverged point: excluded from Bode.';
          }
          if (phase !== null && unwrap && previous !== null) phase += 360 * Math.round((previous - phase) / 360);
          // Points without a phase (below threshold or unconverged) keep the last valid phase as reference.
          if (phase !== null) previous = phase;
          // Cartesian components exist even at zero amplitude. Rotate the original phasor without
          // passing through the thresholded/wrapped phase; an invalid reference still excludes them.
          const theta = n * Math.atan2(ref.im, ref.re), cos = Math.cos(theta), sin = Math.sin(theta),
            complex = magnitude !== null && !reason,
            re = complex ? z.re / divisor : 0, im = complex ? z.im / divisor : 0;
          return {
            frequency: r.frequency,
            outputFrequency: n * r.frequency,
            magnitude,
            phase,
            real: complex ? re * cos + im * sin : null,
            imag: complex ? im * cos - re * sin : null,
            unit,
            rawMagnitude: a,
            referenceMagnitude: refMag,
            converged: r.converged,
            reason: reason || (phase === null ? 'Output below phase threshold.' : ''),
            nodeOrCell: ['terminalVoltage', 'current', 'impedance', 'hallVoltage'].includes(quantity) ? null : index,
            x_m: nodal ? i * c.lx / c.nx : (i + .5) * c.lx / c.nx,
            y_m: nodal ? j * c.ly / c.ny : (j + .5) * c.ly / c.ny
          };
        });
      };
      // Cartesian columns retain valid tiny/zero outputs even when the phase column is blank.
      TE.bodeCsv = rows => ['frequency_Hz,output_frequency_Hz,magnitude,unit,phase_deg,raw_magnitude,reference_magnitude,converged,node_or_cell,x_m,y_m,status,real_part,imag_part', ...rows.map(r => {
        return [r.frequency, r.outputFrequency, r.magnitude, r.unit, r.phase, r.rawMagnitude, r.referenceMagnitude, r.converged, r.nodeOrCell, r.x_m, r.y_m, r.reason, r.real, r.imag].map(v => v == null ? '' : '"' + String(v).replace(/"/g, '""') + '"').join(',');
      })].join('\n');
    })(globalThis.TE);

    /* Shared text for the interface and printed report. */
    (function (TE) {
      TE.equationGuide = [{
        "title": "Governing equations and boundaries",
        "html": "<h3>Unknown fields and constitutive laws</h3><p>T(x,y,t) is absolute temperature (K), V(x,y,t) electric potential (V). The local material defines σ(T) and α(T); its thermal conductivity k, density ρ and heat capacity Cp are constant. J is electric current density; q is total heat flux. The two constitutive laws below hold at Bz = 0; in a field they are replaced by the tensor laws of the Magnetic field section, while ∇·J = 0, the energy equation and the boundary conditions are unchanged.</p><p>J = −σ(T)[∇V + α(T)∇T]<br>∇·J = 0<br>q = α(T)TJ − k∇T<br>ρCp ∂T/∂t = −∇·q − J·∇V</p><h3>Thermoelectric coupling</h3><p>Within a smooth homogeneous material at Bz = 0, these equations give:<br>ρCp ∂T/∂t = ∇·(k∇T) + |J|²/σ − T(dα/dT)J·∇T.<br>The last two terms are Joule and Thomson heating. Π = αT is the Peltier coefficient; discontinuities in α produce interface Peltier transport through q. These effects are already included in total flux and must not be added a second time.</p><h3>Boundary and interface conditions</h3><p>Electrical contacts are equipotential; the sink is grounded, V(sink) = 0. The terminal voltage is U = V(source) − V(sink) and the terminal current I enters at the source (passive sign convention: a resistor gives U = RI and absorbs UI). Voltage mode prescribes U; current mode prescribes I; open circuit imposes I = 0. The external leads are ideal conductors with zero Seebeck coefficient: U is measured against an α = 0 reference, and an electrode on thermoelectric material exchanges the contact Peltier heat αTI (absorbed where positive current enters a material with α &gt; 0). Other edges satisfy J·n = 0. Thermal edges prescribe T, q·n = qout, or q·n = h(T − Tambient), where n is the outward normal. Zero total flux includes Peltier transport and, in a field, Ettingshausen transport and the Righi–Leduc part of conduction. Ideal interfaces have continuous T, V, normal J and total normal q; contact resistance is absent. Peltier coupling changes the conductive-flux balance: qcond,right − qcond,left = −Jn T(αright − αleft). Temperature itself remains continuous; its slope generally changes at an interface. Opposite interfaces in Cu/Bi₂Te₃/Cu have opposite Peltier signs for the same current direction. Strong Joule heating can mask cooling. With zero-bias sinusoidal current, inspect the signed 1ω temperature response (real part or phase), not only its DC mean or unsigned amplitude.</p>"
      }, {
        "title": "Excitation and numerical method",
        "html": "<h3>DC and harmonic excitation</h3><p>DC solves the stationary system with ∂T/∂t = 0, using only DC biases. Periodic inputs use b + A cos(2πft + φ); φ is in degrees in the editor. The nonlinear time-domain solution generates harmonics:<br>u(t) = U₀ + Re[Σ Uₙ exp(inωt)], n = 1,2,3.<br>Coefficients are peak phasors, not RMS. Instantaneous spatial profiles use stored time samples, including all resolved harmonics; they are not reconstructed from only 1ω–3ω.</p><h3>Discretization and iteration</h3><p>Each rectangular cell contributes four half-face links. For a link a→b of length L and half-face area A:<br>g = A/[L mean(ρₑ(Ta),ρₑ(Tb))]<br>Iab = g[Va − Vb − αmean(Tb − Ta)]<br>Qab = αmean(Ta + Tb)Iab/2 − kmean A(Tb − Ta)/L.<br>Electrical work Iab(Va − Vb) is shared between the two nodes. Cell heat capacity is split among its four corners. Coupled equations are iterated with Picard, undamped first and damped when an undamped step fails or stops contracting; Peltier cooling at a node, a source proportional to −T, is treated implicitly on the matrix diagonal. The terminal current is I = Σ Iab(ua − ub) over all links, where u is the unit solution (u = 1 on the source, 0 on the sink); this weighting is exact for any link currents that satisfy Kirchhoff's law. Symmetric linear systems use warm-started, Jacobi-preconditioned conjugate gradients; the non-symmetric systems of the magnetic field use banded LU. BDF2 advances periodic runs after one backward-Euler startup step. Cycle convergence checks successive temperature histories and terminal DC/1ω–3ω phasors; the voltage tolerance follows the temperature tolerance through the largest Seebeck coefficient. When the cycle-to-cycle drift decays geometrically along a stable direction, the cycle start is extrapolated to its limit, and convergence is then checked on two plain cycles. Nonlinear acceptance also requires a normalized heat-balance residual ≤ 1.</p><p>Ly × depth gives the cross-section of a 1D reduction. Ny = 1, full left/right contacts and zero top/bottom flux produce the transverse-uniform limit. Grid/time refinement remains necessary, especially for weak 3ω: BDF2 shifts the effective frequency of harmonic n by about (2πn/N)²/3 with N steps per period, about 3 % at 3ω with 64 steps and 0.2 % with 256. The model assumes isotropic material properties (apart from the field-induced terms of the Magnetic field section), perfect interfaces and no front/back heat losses.</p>"
      }, {
        "title": "Magnetic field (3D)",
        "html": "<h3>Galvanomagnetic and thermomagnetic transport</h3><p>A uniform field Bz (T) acts perpendicular to the plane; positive Bz points out of the screen (x right, y up). With R the rotation by +90° (R·v = ẑ × v):<br>E = ρ(1 + mB²)J + R_H·B·RJ + α∇T + N·B·R∇T<br>q = T(αJ + N·B·RJ) − κ(∇T − S·B·R∇T)</p><p>These replace J = −σ(∇V + α∇T) and q = αTJ − k∇T; ∇·J = 0 and ρCp ∂T/∂t = −∇·q − J·∇V hold unchanged. Solved for the current, with E = −∇V, ρ′ = ρₑ(T)(1 + mB²) and h = R_H·B:<br>J = σ̂(E − α∇T − N·B·R∇T), σ̂ = (ρ′ − h·R)/(ρ′² + h²)<br>Within a smooth homogeneous material:<br>ρCp ∂T/∂t = ∇·(κ∇T) + ρ′|J|² − T(dα/dT)J·∇T + 2N·B·ẑ·(∇T × J) + N·B·T·ẑ·(∇ × J)<br>The Hall term does no work, and the Righi–Leduc term only redistributes heat. Entropy production stays positive only while the Ettingshausen figure of merit N²B²T/(ρ′κ) is below 1. The constant coefficients describe weak fields (Hall angle σ|R_H·Bz| up to about 0.3) and do not follow σ(T).</p><p>R_H is the Hall coefficient (m³/C), m the magnetoresistance (1/T²), N the Nernst coefficient (V/(K·T)) and S the Righi–Leduc coefficient (1/T), all constant. The Peltier tensor T(α + N·B·R) follows from Onsager reciprocity, so the Ettingshausen coefficient is P = TN/κ (Bridgman relation). In a long bar with current along x: E_y = R_H·B·J_x (Hall) and ∂T/∂y = (TN/κ)·B·J_x (Ettingshausen). Without current and with ∇T along x: E_y = N·B·∂T/∂x (Nernst) and ∂T/∂y = S·B·∂T/∂x (Righi–Leduc).</p><h3>Hall voltage and numerics</h3><p>The Hall voltage is V_H = V(P+) − V(P−) between two point probes. The default probes, P+ at the bottom middle and P− at the top middle, give V_H = R_H·I·B/t for current along +x (t = depth). In the discretization, each link keeps its own longitudinal field and takes the transverse field from the cell average of the two perpendicular links. For a link a→b of length L and half-face area A, with e = [Va − Vb − αmean(Tb − Ta)]/L, ē the cell average of e over the two links of the other direction, ∂T/∂x and ∂T/∂y the cell-average gradients, ρ′ the link-mean ρₑ times (1 + mB²), σL = ρ′/(ρ′² + h²) and σH = h/(ρ′² + h²):<br>x link: Iab = A[σL(e + N·B·∂T/∂y) + σH(ēy − N·B·∂T/∂x)]<br>y link: Iab = A[σL(e − N·B·∂T/∂x) − σH(ēx + N·B·∂T/∂y)]<br>x link: Qab = αmean(Ta + Tb)Iab/2 − κmean A[(Tb − Ta)/L + S·B·∂T/∂y] − A·Tmid·N·B·J̄y<br>y link: Qab = αmean(Ta + Tb)Iab/2 − κmean A[(Tb − Ta)/L − S·B·∂T/∂x] + A·Tmid·N·B·J̄x<br>J̄ is the cell-average current density and Tmid = (Ta + Tb)/2. Electrical work Iab(Va − Vb) is shared between the two nodes, as at Bz = 0. The non-symmetric systems are solved by banded LU, with one factorization per resistivity state. With Bz = 0 the equations and numerics are exactly those of the 2D model.</p>"
      }];
    })(globalThis.TE);

    /* Shared phase masking for interactive maps and exported figures. */
    (function (TE) {
      TE.phaseMapSettings = Object.freeze({
        relative: 1e-6,
        absolute: Object.freeze({
          temperature: 1e-7,
          voltage: 1e-12,
          Jx: 1e-9,
          Jy: 1e-9,
          qx: 1e-9,
          qy: 1e-9
        })
      });
      TE.cellPhasors = (r, key, n) => {
        const raw = r.method === 'steady' ? r[key].map(re => ({re, im: 0})) : r.harmonics[key][n];
        if (!['temperature', 'voltage'].includes(key)) return raw;
        const c = r.config;
        return Array.from({length: c.nx * c.ny}, (_, k) => {
          const a = Math.floor(k / c.nx) * (c.nx + 1) + k % c.nx;
          const ids = [a, a + 1, a + c.nx + 1, a + c.nx + 2];
          return {re: ids.reduce((sum, i) => sum + raw[i].re, 0) / 4,
            im: ids.reduce((sum, i) => sum + raw[i].im, 0) / 4};
        });
      };
      TE.harmonicMap = (r, key, n = 0, representation = 'amplitude') => {
        TE.assert(['amplitude', 'phase', 'real', 'imaginary'].includes(representation), 'Unknown harmonic representation.');
        if (key === 'J') {
          const x = TE.cellPhasors(r, 'Jx', n), y = TE.cellPhasors(r, 'Jy', n);
          const values = x.map((z, i) => Math.hypot(z.re, z.im, y[i].re, y[i].im));
          return {values, range: TE.valueRange(values)};
        }
        if (n > 0 && representation === 'phase') return TE.phaseMap(r, key, n);
        const pick = z => !n || representation === 'real' ? z.re : representation === 'imaginary' ? z.im : Math.hypot(z.re, z.im);
        const values = TE.cellPhasors(r, key, n).map(pick);
        const nodes = ['temperature', 'voltage'].includes(key) ? (r.method === 'steady' ? r[key].map(re => ({re, im: 0})) : r.harmonics[key][n]).map(pick) : [];
        return {values, range: TE.valueRange(values, nodes)};
      };
      // Complex value of a field at a probe node (steady results are real). Nodal fields use the node
      // itself; cell fields use the mean of the 1, 2 or 4 cells that share the node.
      TE.probePhasor = (r, key, n, probe) => {
        const c = r.config, values = r.method === 'steady' ? r[key].map(re => ({re, im: 0})) : r.harmonics[key][n];
        if (['temperature', 'voltage'].includes(key)) return values[probe];
        const i = probe % (c.nx + 1), j = Math.floor(probe / (c.nx + 1)), cells = [];
        for (const jj of [j - 1, j]) for (const ii of [i - 1, i]) if (ii >= 0 && jj >= 0 && ii < c.nx && jj < c.ny) cells.push(values[jj * c.nx + ii]);
        return {
          re: cells.reduce((s, z) => s + z.re, 0) / cells.length,
          im: cells.reduce((s, z) => s + z.im, 0) / cells.length
        };
      };
      TE.phaseMap = (r, key, n, {
        relative = TE.phaseMapSettings.relative,
        absolute = TE.phaseMapSettings.absolute[key]
      } = {}) => {
        TE.assert(n >= 1 && n <= 3 && r.harmonics?.[key], 'Phase maps require a field harmonic.');
        TE.assert(Number.isFinite(relative) && relative >= 0 && Number.isFinite(absolute) && absolute >= 0, 'Invalid phase-map threshold.');
        const raw = r.harmonics[key][n];
        let peak = 0;
        for (const z of raw) peak = Math.max(peak, Math.hypot(z.re, z.im));
        const threshold = Math.max(absolute, relative * peak);
        const phasors = TE.cellPhasors(r, key, n);
        const values = phasors.map(z => Math.hypot(z.re, z.im) > threshold ? Math.atan2(z.im, z.re) * 180 / Math.PI : null);
        return {
          values,
          range: {lo: -180, hi: 180},
          threshold,
          masked: values.filter(v => v === null).length
        };
      };
    })(globalThis.TE);
    return globalThis.TE;
  }
  const api = createCore();
  api.createCore = createCore;
  host.TE = api;
})(globalThis);
