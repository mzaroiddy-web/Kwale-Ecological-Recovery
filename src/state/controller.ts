/**
 * The controller owns the store and is the only place that calls the service.
 *
 * Components dispatch intent (setIndex, setYear, selectZone, ...) and read
 * state; they never fetch. Stale responses are discarded with a per-load token
 * so that a slow Earth Engine reply cannot overwrite a newer selection.
 */

import { clearChirpsCache, loadChirpsData } from '../services/chirps';
import { loadGeoBundle, zoneInfoFromCollection, type GeoBundle } from '../services/geoData';
import {
  IndexServiceError,
  type IndexName,
  type IndexService,
  type StatRow,
} from '../services/IndexService';
import { drawnZoneIds, isLowQuality } from './selectors';
import { createStore, type Store } from './store';
import {
  idleSurface,
  idleTile,
  initialAppState,
  type AppState,
  type AppView,
  type BasemapId,
  type TabId,
} from './appState';

function messageFor(err: unknown): string {
  if (err instanceof IndexServiceError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unexpected error';
}

export class AppController {
  readonly store: Store<AppState>;
  private readonly service: IndexService;

  /** GeoJSON bundle, kept outside the store: large and never mutated. */
  private geo: GeoBundle | null = null;
  private readonly geoListeners = new Set<(bundle: GeoBundle) => void>();

  private statsToken = 0;
  private compareStatsToken = 0;
  private seriesToken = 0;
  private chirpsToken = 0;
  private tileToken = 0;
  private compareTileToken = 0;
  private surfaceToken = 0;
  private compareSurfaceToken = 0;
  /** Set once the user picks a year, so meta cannot move it under them. */
  private yearTouched = false;
  /** Ensure the auto-selected initial good-quality year runs at most once. */
  private defaultYearApplied = false;

  constructor(service: IndexService) {
    this.service = service;
    this.store = createStore<AppState>(
      initialAppState(service.isSample, service.sourceLabel),
    );
  }

  get state(): AppState {
    return this.store.getState();
  }

  private patch(patch: Partial<AppState>): void {
    this.store.setState(patch);
  }

  // ---- bootstrap -------------------------------------------------------

  async init(): Promise<void> {
    await Promise.all([this.loadGeo(), this.loadMeta()]);
    await Promise.all([
      this.loadSeries(),
      this.loadStats(),
      this.loadChirps(),
      this.loadTiles(),
      this.loadSurface(),
      this.loadScenes(this.state.year),
      // No-ops while compare is off, but correct if it starts on.
      this.loadCompareStats(),
      this.loadCompareTiles(),
      this.loadCompareSurface(),
    ]);
  }

  /** The loaded boundary layers, for consumers that draw their own map. */
  get geoBundle(): GeoBundle | null {
    return this.geo;
  }

  onGeo(listener: (bundle: GeoBundle) => void): () => void {
    if (this.geo) listener(this.geo);
    this.geoListeners.add(listener);
    return () => this.geoListeners.delete(listener);
  }

  private async loadGeo(): Promise<void> {
    this.patch({ geoStatus: 'loading', geoError: null });
    try {
      const bundle = await loadGeoBundle();
      this.geo = bundle;
      this.patch({
        zoneFeatures: zoneInfoFromCollection(bundle.zones),
        geoStatus: 'ready',
      });
      for (const listener of this.geoListeners) listener(bundle);
    } catch (err) {
      this.patch({ geoStatus: 'error', geoError: messageFor(err) });
    }
  }

  private async loadMeta(): Promise<void> {
    this.patch({ metaStatus: 'loading', metaError: null });
    try {
      const meta = await this.service.getMeta();
      this.patch({ meta, metaStatus: 'ready' });
      this.adoptMetaYears(meta.years);
    } catch (err) {
      this.patch({ metaStatus: 'error', metaError: messageFor(err) });
    }
  }

  /**
   * meta.years is authoritative: the engine decides which seasons are complete.
   * On first load the selection jumps to the newest year; after the user has
   * chosen one it is only clamped into range.
   */
  private adoptMetaYears(years: number[] | undefined): void {
    if (!years?.length) return;
    const sorted = [...years].sort((a, b) => a - b);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];

    const year = this.yearTouched
      ? Math.min(last, Math.max(first, this.state.year))
      : last;
    const compareYear = Math.min(last, Math.max(first, this.state.compareYear));

    this.patch({ years: sorted, year, compareYear });
  }

  /**
   * Open on the newest year worth looking at.
   *
   * The latest season can be thin, and landing on a year the UI immediately
   * flags as low quality makes a poor first impression of good data. Only
   * applies once on initial load before the user chooses a year.
   */
  private applyDefaultYear(): void {
    if (this.yearTouched || this.defaultYearApplied) return;
    const state = this.state;
    const ids = new Set(drawnZoneIds(state));
    if (ids.size === 0 || state.seriesRows.length === 0) return;

    this.defaultYearApplied = true;
    const threshold = state.meta?.lowQualityThreshold;

    for (const year of [...state.years].sort((a, b) => b - a)) {
      const rows = state.seriesRows.filter((r) => r.year === year && ids.has(r.zoneId));
      if (rows.length === 0) continue;
      if (rows.some((row) => isLowQuality(row, threshold))) continue;
      if (year !== state.year) {
        this.patch({ year });
        void this.loadStats();
        void this.loadTiles();
        void this.loadSurface();
        void this.loadScenes(year);
      }
      return;
    }
  }

  private yearRange(): [number, number] {
    const years = this.state.years;
    return [years[0], years[years.length - 1]];
  }

  // ---- loads -----------------------------------------------------------

  async loadStats(): Promise<void> {
    const token = ++this.statsToken;
    const { index, year } = this.state;
    this.patch({ statsStatus: 'loading', statsError: null });
    try {
      const { rows } = await this.service.getStats(index, year);
      if (token !== this.statsToken) return;
      this.patch({ statsRows: rows, statsStatus: 'ready' });
    } catch (err) {
      if (token !== this.statsToken) return;
      this.patch({ statsRows: [], statsStatus: 'error', statsError: messageFor(err) });
    }
  }

  async loadCompareStats(): Promise<void> {
    const token = ++this.compareStatsToken;
    const { index, compare, compareYear } = this.state;
    if (!compare) {
      this.patch({ compareStatsRows: [], compareStatsStatus: 'idle' });
      return;
    }
    this.patch({ compareStatsStatus: 'loading' });
    try {
      const { rows } = await this.service.getStats(index, compareYear);
      if (token !== this.compareStatsToken) return;
      this.patch({ compareStatsRows: rows, compareStatsStatus: 'ready' });
    } catch {
      if (token !== this.compareStatsToken) return;
      this.patch({ compareStatsRows: [], compareStatsStatus: 'error' });
    }
  }

  async loadSeries(): Promise<void> {
    const token = ++this.seriesToken;
    const { index } = this.state;
    this.patch({ seriesStatus: 'loading', seriesError: null });
    try {
      const { rows } = await this.service.getSeries(index);
      if (token !== this.seriesToken) return;
      this.patch({ seriesRows: rows, seriesStatus: 'ready' });
      this.applyDefaultYear();
    } catch (err) {
      if (token !== this.seriesToken) return;
      this.patch({ seriesRows: [], seriesStatus: 'error', seriesError: messageFor(err) });
    }
  }

  /** Annual CHIRPS v2.0 rainfall & anomaly series (non-blocking if absent). */
  async loadChirps(): Promise<void> {
    const token = ++this.chirpsToken;
    const file = this.state.meta?.chirps?.file;
    this.patch({ chirpsStatus: 'loading', chirpsError: null });
    try {
      const data = await loadChirpsData(file);
      if (token !== this.chirpsToken) return;
      const baseline: [number, number] =
        Array.isArray(data.baselineYears) && data.baselineYears.length >= 2
          ? [data.baselineYears[0], data.baselineYears[1]]
          : this.state.chirpsBaselineYears;
      this.patch({
        chirpsRows: Array.isArray(data.rows) ? data.rows : [],
        chirpsBaselineYears: baseline,
        chirpsStatus: 'ready',
      });
    } catch (err) {
      if (token !== this.chirpsToken) return;
      this.patch({
        chirpsRows: [],
        chirpsStatus: 'error',
        chirpsError: messageFor(err),
      });
    }
  }

  async loadTiles(): Promise<void> {
    const token = ++this.tileToken;
    const { index, year } = this.state;
    this.patch({ tilePrimary: { status: 'loading', tile: null, error: null } });
    try {
      const tile = await this.service.getTiles(index, year);
      if (token !== this.tileToken) return;
      this.patch({
        tilePrimary: tile
          ? { status: 'ready', tile, error: null }
          : { status: 'unavailable', tile: null, error: null },
      });
    } catch (err) {
      if (token !== this.tileToken) return;
      this.patch({ tilePrimary: { status: 'error', tile: null, error: messageFor(err) } });
    }
  }

  async loadCompareTiles(): Promise<void> {
    const token = ++this.compareTileToken;
    const { index, compare, compareYear } = this.state;
    if (!compare) {
      this.patch({ tileCompare: idleTile });
      return;
    }
    this.patch({ tileCompare: { status: 'loading', tile: null, error: null } });
    try {
      const tile = await this.service.getTiles(index, compareYear);
      if (token !== this.compareTileToken) return;
      this.patch({
        tileCompare: tile
          ? { status: 'ready', tile, error: null }
          : { status: 'unavailable', tile: null, error: null },
      });
    } catch (err) {
      if (token !== this.compareTileToken) return;
      this.patch({ tileCompare: { status: 'error', tile: null, error: messageFor(err) } });
    }
  }

  /**
   * The classified vector index layer for the selected index-year.
   *
   * A missing layer is "unavailable", not an error: an incremental engine run
   * only writes the latest season, so older years legitimately have none.
   */
  async loadSurface(): Promise<void> {
    const token = ++this.surfaceToken;
    const { index, year } = this.state;
    this.patch({ surfacePrimary: { status: 'loading', surface: null, error: null } });
    try {
      const surface = await this.service.getSurface(index, year);
      if (token !== this.surfaceToken) return;
      this.patch({
        surfacePrimary: surface
          ? { status: 'ready', surface, error: null }
          : { status: 'unavailable', surface: null, error: null },
      });
    } catch (err) {
      if (token !== this.surfaceToken) return;
      this.patch({ surfacePrimary: { status: 'error', surface: null, error: messageFor(err) } });
    }
  }

  async loadCompareSurface(): Promise<void> {
    const token = ++this.compareSurfaceToken;
    const { index, compare, compareYear } = this.state;
    if (!compare) {
      this.patch({ surfaceCompare: idleSurface });
      return;
    }
    this.patch({ surfaceCompare: { status: 'loading', surface: null, error: null } });
    try {
      const surface = await this.service.getSurface(index, compareYear);
      if (token !== this.compareSurfaceToken) return;
      this.patch({
        surfaceCompare: surface
          ? { status: 'ready', surface, error: null }
          : { status: 'unavailable', surface: null, error: null },
      });
    } catch (err) {
      if (token !== this.compareSurfaceToken) return;
      this.patch({ surfaceCompare: { status: 'error', surface: null, error: messageFor(err) } });
    }
  }

  /**
   * Fetch a surface for any index-year without disturbing the app's own state.
   * The report draws years the map is not currently showing.
   */
  async fetchSurface(index: IndexName, year: number) {
    try {
      return await this.service.getSurface(index, year);
    } catch {
      return null;
    }
  }

  /**
   * Fetch the full zonal series for any index without changing the active index.
   * Used by ReportBuilder when generating multi-index reports.
   */
  async fetchSeries(index: IndexName): Promise<StatRow[]> {
    try {
      const { rows } = await this.service.getSeries(index);
      return rows;
    } catch {
      return [];
    }
  }

  setSurfaceVisible(visible: boolean): void {
    this.patch({ surfaceVisible: visible });
  }

  /** Scenes are cached in state per year; the methods drawer lists them. */
  async loadScenes(year: number): Promise<void> {
    if (this.state.scenes[year]) return;
    this.patch({ scenesStatus: 'loading', scenesError: null });
    try {
      const { scenes } = await this.service.getScenes(year);
      this.patch({
        scenes: { ...this.state.scenes, [year]: scenes },
        scenesStatus: 'ready',
      });
    } catch (err) {
      this.patch({ scenesStatus: 'error', scenesError: messageFor(err) });
    }
  }

  /** Load every year's scenes, for the methods drawer's per-year list. */
  async loadAllScenes(): Promise<void> {
    this.patch({ scenesStatus: 'loading', scenesError: null });
    try {
      const entries = await Promise.all(
        this.state.years.filter((year) => !this.state.scenes[year]).map(async (year) => {
          const { scenes } = await this.service.getScenes(year);
          return [year, scenes] as const;
        }),
      );
      this.patch({
        scenes: { ...this.state.scenes, ...Object.fromEntries(entries) },
        scenesStatus: 'ready',
      });
    } catch (err) {
      this.patch({ scenesStatus: 'error', scenesError: messageFor(err) });
    }
  }

  /** Re-run everything after an error banner retry. */
  async retryAll(): Promise<void> {
    if ('clearCache' in this.service && typeof this.service.clearCache === 'function') {
      (this.service as { clearCache: () => void }).clearCache();
    }
    clearChirpsCache();
    if (!this.geo || this.state.geoStatus === 'error') await this.loadGeo();
    if (this.state.metaStatus !== 'ready') await this.loadMeta();
    await Promise.all([
      this.loadSeries(),
      this.loadStats(),
      this.loadChirps(),
      this.loadTiles(),
      this.loadSurface(),
      this.loadScenes(this.state.year),
      this.loadCompareStats(),
      this.loadCompareTiles(),
      this.loadCompareSurface(),
    ]);
  }

  // ---- actions ---------------------------------------------------------

  setActiveView(activeView: AppView): void {
    if (this.state.activeView === activeView) return;
    this.patch({ activeView });
  }

  setIndex(index: IndexName): void {
    if (this.state.index === index) return;
    this.patch({ index });
    void this.loadSeries();
    void this.loadStats();
    if (index === 'CHIRPS' && this.state.chirpsStatus !== 'ready') {
      void this.loadChirps();
    }
    void this.loadTiles();
    void this.loadSurface();
    void this.loadCompareStats();
    void this.loadCompareTiles();
    void this.loadCompareSurface();
  }

  setYear(year: number): void {
    const [first, last] = this.yearRange();
    const clamped = Math.min(last, Math.max(first, Math.round(year)));
    this.yearTouched = true;
    if (this.state.year === clamped) return;
    this.patch({ year: clamped });
    void this.loadStats();
    void this.loadTiles();
    void this.loadSurface();
    void this.loadScenes(clamped);
  }

  stepYear(delta: number): void {
    this.setYear(this.state.year + delta);
  }

  setCompareYear(year: number): void {
    const [first, last] = this.yearRange();
    const clamped = Math.min(last, Math.max(first, Math.round(year)));
    if (this.state.compareYear === clamped) return;
    this.patch({ compareYear: clamped });
    void this.loadCompareStats();
    void this.loadCompareTiles();
    void this.loadCompareSurface();
    void this.loadScenes(clamped);
  }

  setCompare(compare: boolean): void {
    if (this.state.compare === compare) return;
    this.patch({ compare });
    void this.loadCompareStats();
    void this.loadCompareTiles();
    void this.loadCompareSurface();
    if (compare) void this.loadScenes(this.state.compareYear);
  }

  toggleCompare(): void {
    this.setCompare(!this.state.compare);
  }

  selectZone(zoneId: string | null): void {
    this.patch({ selectedZoneId: zoneId, infoCardOpen: zoneId !== null });
  }

  closeInfoCard(): void {
    this.patch({ infoCardOpen: false });
  }

  setBasemap(basemap: BasemapId): void {
    this.patch({ basemap });
  }

  setRasterOpacity(opacity: number): void {
    this.patch({ rasterOpacity: Math.min(1, Math.max(0, opacity)) });
  }

  /**
   * Show or hide a zone in the charts. A new Set each time, because the store
   * compares with Object.is and would not see a mutation.
   */
  toggleZoneHidden(zoneId: string): void {
    const next = new Set(this.state.hiddenZoneIds);
    if (next.has(zoneId)) next.delete(zoneId);
    else next.add(zoneId);
    this.patch({ hiddenZoneIds: next });
  }

  /** Alt-click on a legend item: show this zone alone, or restore all. */
  showOnlyZone(zoneId: string, allZoneIds: string[]): void {
    const others = allZoneIds.filter((id) => id !== zoneId);
    const isolated =
      this.state.hiddenZoneIds.size === others.length &&
      others.every((id) => this.state.hiddenZoneIds.has(id));
    this.patch({ hiddenZoneIds: isolated ? new Set<string>() : new Set(others) });
  }

  showAllZones(): void {
    if (this.state.hiddenZoneIds.size === 0) return;
    this.patch({ hiddenZoneIds: new Set<string>() });
  }

  setHoveredZone(zoneId: string | null): void {
    if (this.state.hoveredZoneId === zoneId) return;
    this.patch({ hoveredZoneId: zoneId });
  }

  setTab(tab: TabId): void {
    this.patch({ tab });
  }

  setMethodsOpen(open: boolean): void {
    this.patch({ methodsOpen: open });
    if (open) void this.loadAllScenes();
  }

  toggleMethods(): void {
    this.setMethodsOpen(!this.state.methodsOpen);
  }
}
