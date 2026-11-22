import config from './config.json' with { type: 'json' };

// Floor-plan x points right, y points up. All geometry is in metres.
// These are invented demonstration rooms, not the map from Vraj's rover.
export const layouts = config.layouts;

export function findLayout(id) {
  const layout = layouts.find(item => item.id === id);
  if (!layout) throw new RangeError(`Unknown rover layout: ${id}`);
  return layout;
}
