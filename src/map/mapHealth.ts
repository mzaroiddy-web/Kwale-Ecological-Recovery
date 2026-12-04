/**
 * Guard against a MapLibre container that is detached from the document,
 * or that has zero width or height because a CSS height chain collapsed.
 */

export interface MeasuredContainer {
  label: string;
  isConnected: boolean;
  offsetWidth: number;
  offsetHeight: number;
}

export interface MapHealthProblem {
  label: string;
  reason: 'detached' | 'zero-height' | 'zero-width';
  offsetWidth: number;
  offsetHeight: number;
}

/** Every container that is detached or has no area. Empty means healthy. */
export function checkContainers(containers: MeasuredContainer[]): MapHealthProblem[] {
  const problems: MapHealthProblem[] = [];

  for (const c of containers) {
    const base = { label: c.label, offsetWidth: c.offsetWidth, offsetHeight: c.offsetHeight };
    if (!c.isConnected) {
      problems.push({ ...base, reason: 'detached' });
      continue;
    }
    if (c.offsetHeight <= 0) {
      problems.push({ ...base, reason: 'zero-height' });
      continue;
    }
    if (c.offsetWidth <= 0) {
      problems.push({ ...base, reason: 'zero-width' });
    }
  }

  return problems;
}

export function describeProblem(problem: MapHealthProblem): string {
  const size = `${problem.offsetWidth}x${problem.offsetHeight}`;
  switch (problem.reason) {
    case 'detached':
      return `${problem.label} is not attached to the document (${size}). A parent was probably re-rendered, leaving the map bound to a detached node.`;
    case 'zero-height':
      return `${problem.label} has zero height (${size}). Its CSS height chain collapsed, so MapLibre will draw nothing.`;
    case 'zero-width':
      return `${problem.label} has zero width (${size}).`;
  }
}

/** Measure the live MapLibre containers in a document. */
export function measureMapContainers(root: Document | HTMLElement): MeasuredContainer[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.maplibregl-map'));
  return nodes.map((node, i) => ({
    label: `.maplibregl-map[${i}]${node.closest('.map-frame') ? '' : ' (outside .map-frame)'}`,
    isConnected: node.isConnected,
    offsetWidth: node.offsetWidth,
    offsetHeight: node.offsetHeight,
  }));
}

/**
 * Assert in the browser and report to the console.
 * Returns true when every container is healthy.
 */
export function assertMapHealth(context = 'map'): boolean {
  if (typeof document === 'undefined') return true;

  const containers = measureMapContainers(document);
  if (containers.length === 0) {
    console.warn(`[${context}] no .maplibregl-map found in the document`);
    return false;
  }

  const problems = checkContainers(containers);
  for (const problem of problems) {
    console.error(`[${context}] ${describeProblem(problem)}`);
  }

  if (problems.length === 0) {
    console.info(
      `[${context}] ${containers.length} MapLibre container(s) OK: ` +
        containers.map((c) => `${c.offsetWidth}x${c.offsetHeight}`).join(', '),
    );
  }
  return problems.length === 0;
}
