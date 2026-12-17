import { TERRAIN_SOURCE_ID } from '../../map/terrain';

export type CameraLodSource = { calculateTileZoom?: (requestedCenterZoom: number, ...distances: number[]) => number };

/** Keep source detail tied to camera zoom, independent of bearing or pitch. */
export function useCameraZoomLod(source: CameraLodSource): void {
  // Public Source.calculateTileZoom is also used by MapLibre's LOD setter.
  // Only facility symbols use this override. Imagery and DEM retain adaptive LOD.
  source.calculateTileZoom = requestedCenterZoom => requestedCenterZoom;
}

/** Keep the selected anchor below center, with room for its popup and toolbar. */
export function popupSelectionOffset(height: number, topInset: number, popupHeight: number): [number, number] {
  const space = Math.max(0, height);
  const bottom = Math.max(0, space / 2 - 36);
  return [0, Math.round(Math.min(bottom, Math.max(space * .16, topInset + popupHeight + 56 - space / 2)))];
}

type TerrainSelectionMap = {
  getTerrain(): unknown;
  getSource(id: string): unknown;
  isSourceLoaded(id: string): boolean;
  queryTerrainElevation(center: [number, number]): number | null;
  getCenterElevation(): number;
  getCenter(): { lng: number; lat: number };
  jumpTo(camera: { center: [number, number]; elevation: number }): unknown;
  easeTo?(camera: { center: [number, number]; offset: [number, number]; duration: number }): unknown;
  project?(center: [number, number]): { x: number; y: number };
  getCanvas?(): { clientWidth: number; clientHeight: number };
};

/** Commit the target height through the camera API after its DEM has settled. */
export function settleTerrainSelection(map: TerrainSelectionMap, center: [number, number], offset?: [number, number]): boolean {
  if (offset && map.easeTo && map.project && map.getCanvas) {
    const terrain = Boolean(map.getTerrain());
    if (terrain && (!map.getSource(TERRAIN_SOURCE_ID) || !map.isSourceLoaded(TERRAIN_SOURCE_ID))) return false;
    const elevation = terrain ? map.queryTerrainElevation(center) : undefined;
    if (terrain && (elevation == null || !Number.isFinite(elevation))) return false;
    const point = map.project(center), canvas = map.getCanvas();
    if (Math.abs(point.x - canvas.clientWidth / 2 - offset[0]) > .5
      || Math.abs(point.y - canvas.clientHeight / 2 - offset[1]) > .5
      || (elevation != null && Math.abs(map.getCenterElevation() - elevation) > .01)) {
      // easeTo does not apply an explicit elevation. Ground its requested
      // camera first, then offset it synchronously before the next paint.
      if (elevation != null) map.jumpTo({ center, elevation });
      map.easeTo({ center, offset, duration: 0 });
    }
    return true;
  }
  if (!map.getTerrain()) return true;
  if (!map.getSource(TERRAIN_SOURCE_ID) || !map.isSourceLoaded(TERRAIN_SOURCE_ID)) return false;
  const elevation = map.queryTerrainElevation(center);
  if (elevation === null || !Number.isFinite(elevation)) return false;
  const current = map.getCenter();
  if (Math.abs(map.getCenterElevation() - elevation) > .01 || Math.abs(current.lng - center[0]) > 1e-8 || Math.abs(current.lat - center[1]) > 1e-8) {
    // jumpTo updates the requested camera copy as well as the rendered one.
    map.jumpTo({ center, elevation });
  }
  return true;
}
