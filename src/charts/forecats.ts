import * as Plot from '@observablehq/plot';
import type { IndexName } from '../services/IndexService';
import type { ForecastPoint } from '../services/forecast';

export interface ForecastChartInput {
  index: Exclude<IndexName, 'CHIRPS'>;
  zoneName: string;
  observed: { year: number; value: number | null }[];
  forecast: ForecastPoint[];
  benchmark: number;
  width: number;
}

export function forecastChart(input: ForecastChartInput): SVGSVGElement | HTMLElement {
  const { index, zoneName, observed, forecast, benchmark, width } = input;
  const isLst = index === 'LST';

  const validObserved = observed.filter((d): d is { year: number; value: number } => d.value !== null);
  const lastObs = validObserved[validObserved.length - 1];

  // Bridge the last observed point into the forecast series so the dashed line connects seamlessly
  const bridgedForecast: ForecastPoint[] = lastObs
    ? [{ year: lastObs.year, value: lastObs.value, lowerCI: lastObs.value, upperCI: lastObs.value }, ...forecast]
    : forecast;

  const allValues = [
    benchmark,
    ...validObserved.map((d) => d.value),
    ...forecast.flatMap((d) => [d.lowerCI, d.upperCI]),
  ];
  const lower = isLst ? Math.max(20, Math.min(...allValues) - 1) : 0;
  const upper = isLst ? Math.max(...allValues) + 1 : Math.min(1, Math.max(0.95, ...allValues));

  return Plot.plot({
    width,
    height: Math.max(220, Math.min(300, width * 0.56)),
    marginLeft: 48,
    marginBottom: 32,
    marginTop: 18,
    marginRight: 12,
    style: {
      background: 'transparent',
      color: '#1A1A1A',
      fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
      fontSize: '11px',
    },
    x: {
      label: 'Year',
      tickFormat: (d: number) => String(d),
      labelAnchor: 'right',
      labelOffset: 28,
    },
    y: {
      label: isLst ? 'LST (°C)' : index,
      domain: [lower, upper],
      labelAnchor: 'top',
    },
    marks: [
      Plot.gridY({ stroke: '#D9D9D4', strokeOpacity: 1 }),
      // 95% Prediction Interval band
      Plot.areaY(bridgedForecast, {
        x: 'year',
        y1: 'lowerCI',
        y2: 'upperCI',
        fill: '#7C3AED',
        fillOpacity: 0.14,
      }),
      // Reference forest benchmark
      Plot.ruleY([benchmark], {
        stroke: '#065F46',
        strokeDasharray: '6 4',
        strokeWidth: 1.5,
      }),
      Plot.text([{ y: benchmark }], {
        y: 'y',
        frameAnchor: 'right',
        dy: -8,
        dx: -2,
        text: () => `Forest benchmark (${benchmark.toFixed(isLst ? 2 : 3)})`,
        fill: '#065F46',
        fontSize: 10,
        textAnchor: 'end',
      }),
      // Observed trajectory
      Plot.line(validObserved, {
        x: 'year',
        y: 'value',
        stroke: '#1A664D',
        strokeWidth: 2.2,
      }),
      Plot.dot(validObserved, {
        x: 'year',
        y: 'value',
        fill: '#1A664D',
        r: 2.8,
        title: (d) => `${zoneName} (Observed)\n${d.year}: ${d.value.toFixed(isLst ? 2 : 3)}`,
      }),
      // Projected trajectory
      Plot.line(bridgedForecast, {
        x: 'year',
        y: 'value',
        stroke: '#6D28D9',
        strokeDasharray: '5 3',
        strokeWidth: 2.2,
      }),
      Plot.dot(forecast, {
        x: 'year',
        y: 'value',
        fill: '#6D28D9',
        r: 2.8,
        title: (d) =>
          `${zoneName} (Forecast)\n${d.year}: ${d.value.toFixed(isLst ? 2 : 3)}\n95% PI: ${d.lowerCI}–${d.upperCI}`,
      }),
      Plot.ruleY([lower], { stroke: '#1A1A1A', strokeWidth: 1 }),
    ],
    ariaLabel: `Historical and projected ${index} trajectory for ${zoneName}.`,
  });
}
