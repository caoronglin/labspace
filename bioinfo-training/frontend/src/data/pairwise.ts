/** Exact linear-gap NW/SW, shared by experimental calculator and visual lecture. */
export interface AlignmentResult {
  matrix:number[][];
  path:[number,number][];
  optimum:[number,number];
  sequenceA:string;
  sequenceB:string;
  score: number;
  alignedA: string;
  alignedB: string;
  midline: string;
  identityPct: number;
  matches: number;
  length: number;
}

export function runPairwiseDP(
  rawA: string,
  rawB: string,
  mode: 'global' | 'local',
  matchScore: number,
  mismatchScore: number,
  gapPenalty: number,
): AlignmentResult {
  const a = rawA.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 60);
  const b = rawB.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 60);
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  const trace: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0)); // 1=diag,2=up,3=left,0=stop

  if (mode === 'global') {
    for (let i = 1; i <= m; i += 1) {
      dp[i][0] = i * gapPenalty;
      trace[i][0] = 2;
    }
    for (let j = 1; j <= n; j += 1) {
      dp[0][j] = j * gapPenalty;
      trace[0][j] = 3;
    }
  }

  let bestScore = mode === 'global' ? -Infinity : 0;
  let bestI = mode==='global'?m:0;
  let bestJ = mode==='global'?n:0;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const diag = dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? matchScore : mismatchScore);
      const up = dp[i - 1][j] + gapPenalty;
      const left = dp[i][j - 1] + gapPenalty;
      let val = diag;
      let dir = 1;
      if (up > val) {
        val = up;
        dir = 2;
      }
      if (left > val) {
        val = left;
        dir = 3;
      }
      if (mode === 'local' && val <= 0) {
        val = 0;
        dir = 0;
      }
      dp[i][j] = val;
      trace[i][j] = dir;
      if (mode === 'local' && val > bestScore) {
        bestScore = val;
        bestI = i;
        bestJ = j;
      }
    }
  }

  if (mode === 'global') {
    bestScore = dp[m][n];
    bestI = m;
    bestJ = n;
  }

  const outA: string[] = [];
  const outB: string[] = [];
  const mid: string[] = [];
  let i = bestI;
  let j = bestJ;
  const path:[number,number][]=[[i,j]];

  while (i > 0 || j > 0) {
    const dir = trace[i][j];
    if (mode === 'local' && (dp[i][j] === 0 || dir === 0)) break;
    if (dir === 1 && i > 0 && j > 0) {
      outA.push(a[i - 1]);
      outB.push(b[j - 1]);
      mid.push(a[i - 1] === b[j - 1] ? '|' : '.');
      i -= 1;
      j -= 1;
    } else if (dir === 2 && i > 0) {
      outA.push(a[i - 1]);
      outB.push('-');
      mid.push(' ');
      i -= 1;
    } else if (j > 0) {
      outA.push('-');
      outB.push(b[j - 1]);
      mid.push(' ');
      j -= 1;
    } else {
      break;
    }
    path.push([i,j]);
  }

  const alignedA = outA.reverse().join('');
  const alignedB = outB.reverse().join('');
  const midline = mid.reverse().join('');
  const length = alignedA.length;
  let matches = 0;
  for (let k = 0; k < length; k += 1) {
    if (alignedA[k] !== '-' && alignedA[k] === alignedB[k]) matches += 1;
  }
  const identityPct = length > 0 ? (matches / length) * 100 : 0;

  return { score: bestScore, alignedA, alignedB, midline, identityPct, matches, length, matrix:dp, path, optimum:[bestI,bestJ], sequenceA:a, sequenceB:b };
}
