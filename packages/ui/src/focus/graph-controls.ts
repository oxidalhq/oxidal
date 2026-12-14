import type { BlockControl, BlockModel } from '../widgets/block-editor';

export function plottable(c: BlockControl) {
  return !c.hidden && !c.toggle && Number.isFinite(c.value) && c.max > c.min;
}

export function hasGraph(model: BlockModel) {
  return !!model.bands?.length || model.controls.some(plottable);
}
