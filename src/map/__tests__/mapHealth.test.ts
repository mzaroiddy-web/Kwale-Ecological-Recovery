import { describe, expect, it } from 'vitest';
import { checkContainers, describeProblem, type MeasuredContainer } from '../mapHealth';

const healthy = (over: Partial<MeasuredContainer> = {}): MeasuredContainer => ({
  label: '.leaflet-container[0]',
  isConnected: true,
  offsetWidth: 1007,
  offsetHeight: 780,
  ...over,
});

describe('checkContainers', () => {
  it('passes a container that is attached and has area', () => {
    expect(checkContainers([healthy()])).toEqual([]);
  });

  it('passes both maps in compare mode', () => {
    expect(checkContainers([healthy(), healthy({ label: '[1]', offsetWidth: 503 })])).toEqual([]);
  });

  it('catches the collapsed-height bug that blanked the primary map', () => {
    // The exact measurements reported from the browser: 286 wide, 0 tall.
    const problems = checkContainers([healthy({ offsetWidth: 286, offsetHeight: 0 })]);
    expect(problems).toHaveLength(1);
    expect(problems[0].reason).toBe('zero-height');
  });

  it('catches a detached container, the re-render failure mode', () => {
    const problems = checkContainers([healthy({ isConnected: false })]);
    expect(problems[0].reason).toBe('detached');
  });

  it('reports detachment ahead of size, since size is meaningless when detached', () => {
    const problems = checkContainers([
      healthy({ isConnected: false, offsetWidth: 0, offsetHeight: 0 }),
    ]);
    expect(problems).toHaveLength(1);
    expect(problems[0].reason).toBe('detached');
  });

  it('catches zero width', () => {
    expect(checkContainers([healthy({ offsetWidth: 0 })])[0].reason).toBe('zero-width');
  });

  it('treats negative sizes as broken', () => {
    expect(checkContainers([healthy({ offsetHeight: -1 })])[0].reason).toBe('zero-height');
  });

  it('reports every broken container, not just the first', () => {
    const problems = checkContainers([
      healthy({ label: 'a', offsetHeight: 0 }),
      healthy({ label: 'b' }),
      healthy({ label: 'c', isConnected: false }),
    ]);
    expect(problems.map((p) => p.label)).toEqual(['a', 'c']);
  });

  it('is empty for an empty list', () => {
    expect(checkContainers([])).toEqual([]);
  });
});

describe('describeProblem', () => {
  it('explains a collapsed height and names the likely cause', () => {
    const [problem] = checkContainers([healthy({ offsetWidth: 286, offsetHeight: 0 })]);
    expect(describeProblem(problem)).toMatch(/zero height \(286x0\)/);
    expect(describeProblem(problem)).toMatch(/height chain collapsed/);
  });

  it('explains detachment as a re-render problem', () => {
    const [problem] = checkContainers([healthy({ isConnected: false })]);
    expect(describeProblem(problem)).toMatch(/not attached/);
  });
});
