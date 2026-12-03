/**
 * Service selection. Switching data source is a one-line change: set
 * VITE_DATA_SOURCE in .env, or change the default in src/config/app.ts.
 *
 *  - "static" (default): the JSON the Earth Engine workflow commits into
 *    public/data. This is what the deployed site reads.
 *  - "mock": deterministic synthetic data, for UI work with no network.
 *  - "api": a live backend implementing docs/api-contract.md.
 */

import { DATA_SOURCE, type DataSource } from '../config/app';
import { ApiIndexService } from './ApiIndexService';
import { MockIndexService } from './MockIndexService';
import { StaticIndexService } from './StaticIndexService';
import type { IndexService } from './IndexService';

export function createIndexService(source: DataSource = DATA_SOURCE): IndexService {
  switch (source) {
    case 'api':
      return new ApiIndexService();
    case 'mock':
      return new MockIndexService();
    case 'static':
    default:
      return new StaticIndexService();
  }
}

export { ApiIndexService, MockIndexService, StaticIndexService };
export type { IndexService };
