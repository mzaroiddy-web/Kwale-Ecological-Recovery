export interface ForecastPoint {
  year: number;
  value: number;
  lowerCI: number;
  upperCI: number;
}

export interface ForecastResult {
  points: ForecastPoint[];
  annualRate: number;
  parity90: string;
  parity100: string;
}

export function describeChirpsScenario(pct: number): string {
  if (pct <= -20) return `${pct}% (Severe Drought)`;
  if (pct <= -10) return `${pct}% (Dry / Below Normal)`;
  if (pct >= 20) return `+${pct}% (El Niño / Wet)`;
  if (pct >= 10) return `+${pct}% (Moderately Wet)`;
  return `${pct > 0 ? '+' : ''}${pct}% (Near Normal)`;
}

export function fitLinearSlope(points: [number, number][]): { slope: number; rmse: number } {
  if (points.length < 2) return { slope: 0, rmse: 0.03 };
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (const [x, y] of points) {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (y - my);
  }

  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  const sse = points.reduce((s, [x, y]) => s + (y - (intercept + slope * x)) ** 2, 0);
  const rmse = Math.sqrt(sse / Math.max(1, n - 2));
  return { slope, rmse };
}

export function projectZoneSeries(
  histYears: number[],
  histVals: (number | null)[],
  benchmark: number,
  isLst: boolean,
  horizonYear: number,
  chirpsDeltaPct: number,
  chirpsBeta: number,
): ForecastResult {
  const validPts: [number, number][] = [];
  histYears.forEach((yr, i) => {
    const v = histVals[i];
    if (v !== null && Number.isFinite(v)) validPts.push([yr, v]);
  });

  if (validPts.length === 0) {
    return { points: [], annualRate: 0, parity90: '—', parity100: '—' };
  }

  const [lastYr, lastVal] = validPts[validPts.length - 1];
  const recentFit = fitLinearSlope(validPts.slice(-5));
  const fullFit = fitLinearSlope(validPts);

  let baseSlope = 0.65 * recentFit.slope + 0.35 * fullFit.slope;
  baseSlope = isLst
    ? Math.max(-0.75, Math.min(0.35, baseSlope))
    : Math.max(-0.025, Math.min(0.055, baseSlope));

  const climateShift = chirpsDeltaPct * chirpsBeta;
  const sigma = Math.max(
    isLst ? 0.85 : 0.028,
    Math.min(isLst ? 2.4 : 0.09, recentFit.rmse || (isLst ? 1.2 : 0.04)),
  );

  const ceiling = isLst ? Math.max(24, benchmark - 0.5) : Math.min(0.92, benchmark * 1.03);
  const decimals = isLst ? 2 : 3;
  const points: ForecastPoint[] = [];

  let curr = lastVal;
  for (let yr = lastYr + 1; yr <= horizonYear; yr++) {
    const step = yr - lastYr;
    const gap = isLst ? curr - ceiling : ceiling - curr;
    const damping = gap > 0 ? Math.min(1, gap / (isLst ? 6.0 : 0.35)) : 0.15;

    const stepDelta =
      baseSlope * (0.45 + 0.55 * damping) +
      (step === 1 ? climateShift * 0.6 : climateShift * 0.08);
    curr = isLst
      ? Math.max(24.0, Math.min(44.0, curr + stepDelta))
      : Math.max(0.05, Math.min(0.92, curr + stepDelta));

    const ciHalf = 1.96 * sigma * Math.sqrt(step * 0.45);
    points.push({
      year: yr,
      value: Number(curr.toFixed(decimals)),
      lowerCI: Number(Math.max(isLst ? 22 : 0, curr - ciHalf).toFixed(decimals)),
      upperCI: Number(Math.min(isLst ? 46 : 1, curr + ciHalf).toFixed(decimals)),
    });
  }

  const target90 = isLst ? benchmark + 1.5 : benchmark * 0.9;
  const target100 = isLst ? benchmark + 0.3 : benchmark * 0.98;

  const checkParity = (target: number): string => {
    if (isLst ? lastVal <= target : lastVal >= target) return `Achieved (${lastYr})`;
    let simVal = lastVal;
    for (let yr = lastYr + 1; yr <= 2050; yr++) {
      const step = yr - lastYr;
      const gap = isLst ? simVal - ceiling : ceiling - simVal;
      const damping = gap > 0 ? Math.min(1, gap / (isLst ? 6.0 : 0.35)) : 0.15;
      const stepDelta =
        baseSlope * (0.45 + 0.55 * damping) +
        (step === 1 ? climateShift * 0.6 : climateShift * 0.08);
      simVal += stepDelta;
      if (isLst ? simVal <= target : simVal >= target) return String(yr);
    }
    return '> 2050';
  };

  return {
    points,
    annualRate: baseSlope,
    parity90: checkParity(target90),
    parity100: checkParity(target100),
  };
}
