import { useStore } from '@xyflow/react';

// True when more than one node or wire is selected. Every node and wire subscribes to this, so the selector
// stops at the second selected element instead of filtering all nodes and edges.
export const useMultipleElementsSelected = () => (
  useStore((state) => {
    let selected = 0;
    for (const node of state.nodes) {
      if (node.selected && ++selected > 1) return true;
    }
    for (const edge of state.edges) {
      if (edge.selected && ++selected > 1) return true;
    }
    return false;
  })
);
