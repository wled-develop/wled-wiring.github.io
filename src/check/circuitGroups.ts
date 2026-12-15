/**
 * Independent circuits of a diagram: components that are connected by any wire form one group (R-02).
 * Returns the group key (a node id) for every node; unwired nodes form a group of their own.
 */
export const circuitGroupByNodeId = (
  nodes: readonly { id: string }[],
  edges: readonly { source: string; target: string }[],
) => {
  const parent = new Map<string, string>(nodes.map((node) => [node.id, node.id]));

  const find = (id: string): string => {
    const next = parent.get(id);
    if (next === undefined || next === id) return id;
    const root = find(next);
    parent.set(id, root);
    return root;
  };

  edges.forEach((edge) => {
    if (!parent.has(edge.source) || !parent.has(edge.target)) return;
    const sourceRoot = find(edge.source);
    const targetRoot = find(edge.target);
    if (sourceRoot !== targetRoot) parent.set(targetRoot, sourceRoot);
  });

  return new Map(nodes.map((node) => [node.id, find(node.id)]));
};
