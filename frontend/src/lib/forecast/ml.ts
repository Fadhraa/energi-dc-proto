// Model regresi yang dipakai prediksi energi. Semua ditulis sendiri tanpa pustaka luar,
// supaya berjalan di browser dan hasilnya bisa dijelaskan rumusnya.
// Pengacak memakai seed tetap, jadi hasil yang sama selalu keluar untuk data yang sama.

export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Regressor {
  predict(x: readonly number[]): number;
}

// ---------------------------------------------------------------- Regresi linear (ridge kecil)

/**
 * y = b0 + sum(bj * xj). Fitur distandarkan lalu diselesaikan dengan persamaan normal:
 * (X'X + lambda*I) b = X'y. Lambda kecil hanya menjaga agar fitur yang saling berkaitan tidak membuat hasil meledak.
 */
export function fitLinear(X: readonly (readonly number[])[], y: readonly number[], lambda = 1): Regressor {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  const mean = new Array<number>(p).fill(0);
  const sd = new Array<number>(p).fill(0);
  for (const row of X) for (let j = 0; j < p; j++) mean[j]! += row[j]! / n;
  for (const row of X) for (let j = 0; j < p; j++) sd[j]! += (row[j]! - mean[j]!) ** 2 / n;
  for (let j = 0; j < p; j++) sd[j] = Math.sqrt(sd[j]!) || 1;
  const yMean = y.reduce((s, v) => s + v, 0) / n;

  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p + 1).fill(0));
  for (let r = 0; r < n; r++) {
    const z = X[r]!.map((v, j) => (v - mean[j]!) / sd[j]!);
    const t = y[r]! - yMean;
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) A[a]![b]! += z[a]! * z[b]!;
      A[a]![p]! += z[a]! * t;
    }
  }
  for (let a = 0; a < p; a++) A[a]![a]! += lambda;

  // Eliminasi Gauss dengan pivot sebagian.
  for (let c = 0; c < p; c++) {
    let best = c;
    for (let r = c + 1; r < p; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[best]![c]!)) best = r;
    [A[c], A[best]] = [A[best]!, A[c]!];
    const pivot = A[c]![c]! || 1e-12;
    for (let r = c + 1; r < p; r++) {
      const f = A[r]![c]! / pivot;
      for (let k = c; k <= p; k++) A[r]![k]! -= f * A[c]![k]!;
    }
  }
  const beta = new Array<number>(p).fill(0);
  for (let r = p - 1; r >= 0; r--) {
    let s = A[r]![p]!;
    for (let k = r + 1; k < p; k++) s -= A[r]![k]! * beta[k]!;
    beta[r] = s / (A[r]![r]! || 1e-12);
  }
  return {
    predict(x) {
      let out = yMean;
      for (let j = 0; j < p; j++) out += beta[j]! * ((x[j]! - mean[j]!) / sd[j]!);
      return out;
    },
  };
}

// ---------------------------------------------------------------- Pohon regresi

type TreeNode = { leaf: number } | { f: number; t: number; l: TreeNode; r: TreeNode };

interface TreeParams {
  maxDepth: number;
  minLeaf: number;
  /** Regularisasi bobot daun (lambda pada XGBoost). 0 untuk random forest. */
  lambda: number;
  /** Gain minimal agar pohon membelah (gamma pada XGBoost). */
  gamma: number;
  /** Jumlah fitur yang dicoba tiap belahan. */
  mtry: number;
}

/**
 * Pohon untuk target t (nilai asli untuk random forest, residual untuk boosting).
 * Gain belahan = 0.5 * (GL^2/(nL+lambda) + GR^2/(nR+lambda) - G^2/(n+lambda)) - gamma,
 * bobot daun = G/(n+lambda). Ini bentuk XGBoost untuk loss kuadrat (hessian = 1).
 */
function growTree(
  X: readonly (readonly number[])[],
  t: readonly number[],
  rows: number[],
  params: TreeParams,
  rand: () => number,
  depth = 0,
): TreeNode {
  const n = rows.length;
  let G = 0;
  for (const r of rows) G += t[r]!;
  const leaf = { leaf: G / (n + params.lambda) };
  if (depth >= params.maxDepth || n < params.minLeaf * 2) return leaf;

  const p = X[0]!.length;
  const features = Array.from({ length: p }, (_, j) => j);
  for (let a = p - 1; a > 0; a--) {
    const b = Math.floor(rand() * (a + 1));
    [features[a], features[b]] = [features[b]!, features[a]!];
  }
  const parentScore = (G * G) / (n + params.lambda);
  let bestGain = params.gamma;
  let bestF = -1;
  let bestT = 0;

  for (const f of features.slice(0, Math.min(p, params.mtry))) {
    const sorted = [...rows].sort((a, b) => X[a]![f]! - X[b]![f]!);
    let GL = 0;
    for (let k = 0; k < n - 1; k++) {
      GL += t[sorted[k]!]!;
      const nL = k + 1;
      const nR = n - nL;
      const v = X[sorted[k]!]![f]!;
      const next = X[sorted[k + 1]!]![f]!;
      if (nL < params.minLeaf || nR < params.minLeaf || v === next) continue;
      const GR = G - GL;
      const gain = 0.5 * ((GL * GL) / (nL + params.lambda) + (GR * GR) / (nR + params.lambda) - parentScore) - params.gamma;
      if (gain > bestGain) {
        bestGain = gain;
        bestF = f;
        bestT = (v + next) / 2;
      }
    }
  }
  if (bestF < 0) return leaf;
  const left: number[] = [];
  const right: number[] = [];
  for (const r of rows) (X[r]![bestF]! <= bestT ? left : right).push(r);
  return {
    f: bestF,
    t: bestT,
    l: growTree(X, t, left, params, rand, depth + 1),
    r: growTree(X, t, right, params, rand, depth + 1),
  };
}

function walk(node: TreeNode, x: readonly number[]): number {
  let cur = node;
  while (!("leaf" in cur)) cur = x[cur.f]! <= cur.t ? cur.l : cur.r;
  return cur.leaf;
}

export interface ForestOptions {
  trees?: number;
  maxDepth?: number;
  minLeaf?: number;
  seed?: number;
}

/** Random Forest: rata-rata banyak pohon yang dilatih dari sampel bootstrap dengan sebagian fitur acak. */
export function fitForest(X: readonly (readonly number[])[], y: readonly number[], options: ForestOptions = {}): Regressor {
  const { trees = 30, maxDepth = 6, minLeaf = 3, seed = 7 } = options;
  const rand = makeRng(seed);
  const n = X.length;
  const p = X[0]?.length ?? 1;
  const params: TreeParams = { maxDepth, minLeaf, lambda: 0, gamma: 0, mtry: Math.max(1, Math.round(p / 2)) };
  const forest: TreeNode[] = [];
  for (let b = 0; b < trees; b++) {
    const rows = Array.from({ length: n }, () => Math.floor(rand() * n));
    forest.push(growTree(X, y, rows, params, rand));
  }
  return { predict: (x) => forest.reduce((s, tree) => s + walk(tree, x), 0) / forest.length };
}

export interface BoostOptions {
  rounds?: number;
  maxDepth?: number;
  eta?: number;
  lambda?: number;
  gamma?: number;
  subsample?: number;
  minLeaf?: number;
  seed?: number;
}

/**
 * Gradient boosting dengan pohon bergaya XGBoost (gain dan bobot daun orde kedua, shrinkage, regularisasi lambda/gamma).
 * Ini implementasi sendiri, bukan pustaka XGBoost. Untuk loss kuadrat, gradien = prediksi - y dan hessian = 1.
 */
export function fitBoost(X: readonly (readonly number[])[], y: readonly number[], options: BoostOptions = {}): Regressor {
  const { rounds = 60, maxDepth = 3, eta = 0.1, lambda = 1, gamma = 0, subsample = 0.8, minLeaf = 3, seed = 11 } = options;
  const rand = makeRng(seed);
  const n = X.length;
  const base = y.reduce((s, v) => s + v, 0) / n;
  const pred = new Array<number>(n).fill(base);
  const params: TreeParams = { maxDepth, minLeaf, lambda, gamma, mtry: X[0]?.length ?? 1 };
  const ensemble: TreeNode[] = [];
  for (let m = 0; m < rounds; m++) {
    const residual = y.map((v, i) => v - pred[i]!);
    const rows: number[] = [];
    for (let i = 0; i < n; i++) if (rand() < subsample) rows.push(i);
    if (rows.length < minLeaf * 2) break;
    const tree = growTree(X, residual, rows, params, rand);
    ensemble.push(tree);
    for (let i = 0; i < n; i++) pred[i]! += eta * walk(tree, X[i]!);
  }
  return { predict: (x) => ensemble.reduce((s, tree) => s + eta * walk(tree, x), base) };
}
