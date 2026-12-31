// @vitest-environment node
import { expect, it } from 'vitest';
import { installPublicMapTransport } from '../../src/map/publicMapSourceTransport';

it('does not let a retired locations source overwrite its replacement with a queued empty update', async () => {
  let release!: () => void;
  const queued = new Promise<void>(resolve => { release = resolve; });
  const empty = { type: 'FeatureCollection', features: [] };
  const replacement = { type: 'FeatureCollection', features: [{ synthetic: true }] };
  let workerData: unknown = replacement;
  const prototype = {
    async _getLoadGeoJSONParameters() {
      await queued;
      return { source: 'locations', data: empty };
    },
  };
  installPublicMapTransport(prototype);
  const retired = Object.assign(Object.create(prototype), { _removed: false });
  const dispatch = retired._getLoadGeoJSONParameters().then((parameters: { data: unknown }) => {
    workerData = parameters.data;
  });
  // MapLibre drains pending updates after its previous worker request settles,
  // even if removeSource has already retired this main-thread source.
  retired._removed = true;
  release();
  await expect(dispatch).rejects.toMatchObject({ name: 'AbortError' });
  expect(workerData).toBe(replacement);
});
