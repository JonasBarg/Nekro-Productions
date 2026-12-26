import { useEffect, useRef, useState, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Panel,
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type Edge,
  type NodeTypes,
  type EdgeTypes,
  type OnNodesChange,
  type OnEdgesChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import CustomNode, { type GraphTreeNode } from './CustomNode';
import RoutedEdge from './RoutedEdge';
import { layoutGraph, centeredViewport } from '../utils/layoutGraph';
import { formatRate } from '../utils/formatters';
import { useTree, usePlannerStore } from '../stores/plannerStore';
import { getItem } from '../data';
import { byproductRates } from '../utils/rates';
import type { TreeResult, TreeNode } from '../utils/calculateTree';

type GraphNode = Node<{ tree: GraphTreeNode }, 'itemNode'>;

const EDGE_LABEL = { fill: '#d1d5db', fontSize: 14 };
const BYPRODUCT_LABEL = { fill: '#c4b5fd', fontSize: 14 };

function buildFromTree(tree: TreeResult, treeMode = false): { nodes: GraphNode[]; edges: Edge[] } {
  const EPS = 1e-6;
  if (!treeMode) {
    // only include meaningful nodes (non-zero rate) or the explicit target
    const nodes: GraphNode[] = tree.nodes
      .filter((n) => Math.abs(n.rate) > EPS || n.isTarget)
      .map((node: TreeNode) => ({
        id: node.itemId,
        type: 'itemNode',
        data: { tree: node as GraphTreeNode },
        position: { x: 0, y: 0 },
      }));

    // drop zero / near-zero flows
    const edges: Edge[] = tree.flows
      .filter((flow) => Math.abs(flow.rate) > EPS)
      .map((flow) => {
        const fromItem = getItem(flow.from);
        const isFluid = fromItem?.isFluid ?? false;

        return {
          id: `${flow.from}->${flow.to}`,
          source: flow.from,
          target: flow.to,
          label: formatRate(flow.rate, fromItem, true),
          animated: isFluid,
          style: { stroke: isFluid ? '#38bdf8' : '#6b7280' },
          labelStyle: EDGE_LABEL,
          data: { rate: flow.rate },
        };
      });

    let byprodUid = 0;

    // Create a separate isolated node for each byproduct occurrence. Do not connect byproducts to any node.
    for (const node of tree.nodes) {
      if (!node.recipe) continue;

      for (const byproduct of byproductRates(node.recipe, node.clock)) {
        const rate = node.machines * byproduct.rate;
        if (Math.abs(rate) <= EPS) continue;

        const item = getItem(byproduct.id);
        if (!item) continue;

        const id = `${byproduct.id}#byprod:${node.itemId}:${byprodUid++}`;
        nodes.push({
          id,
          type: 'itemNode',
          data: {
            tree: {
              itemId: byproduct.id,
              item,
              rate,
              recipeId: null,
              recipe: null,
              machines: 0,
              building: 'Byproduct',
              power: 0,
              isRaw: false,
              isTarget: false,
              isByproduct: true,
              clock: 1,
              ingredients: [],
            },
          },
          position: { x: 0, y: 0 },
        });

        // attach byproduct node to its producer so it appears connected
        edges.push({
          id: `${node.itemId}->byprod:${byproduct.id}:${byprodUid}`,
          source: node.itemId,
          target: id,
          label: formatRate(rate, item, true),
          animated: false,
          style: { stroke: '#a78bfa' },
          labelStyle: BYPRODUCT_LABEL,
          data: { rate },
        });
      }
    }

    return { nodes, edges };
  }

  // treeMode: expand the aggregated tree into a true tree where each use of an item is a separate node
  const nodes: GraphNode[] = [];
  const edges: Edge[] = [];
  let uid = 0;
  let byprodUid = 0;

  const nodeForItem = (tnode: TreeNode, isTargetInstance = false, requiredRate?: number) => {
    const id = `${tnode.itemId}#${uid++}`;
    const EPS = 1e-9;
    let proportion = 1;
    if (requiredRate !== undefined) {
      if (Math.abs(tnode.rate) > EPS) proportion = requiredRate / tnode.rate;
      else proportion = 0;
    }

    const scaled: GraphTreeNode = {
      ...tnode,
      rate: requiredRate !== undefined ? requiredRate : tnode.rate,
      machines: tnode.machines * proportion,
      power: tnode.power * proportion,
      isTarget: Boolean(isTargetInstance),
      ingredients: tnode.ingredients.map((ing) => ({ itemId: ing.itemId, rate: ing.rate * proportion })),
    } as GraphTreeNode;

    nodes.push({ id, type: 'itemNode', data: { tree: scaled }, position: { x: 0, y: 0 } });
    return id;
  };

  const nodeMapByItem = new Map<string, TreeNode>();
  for (const n of tree.nodes) nodeMapByItem.set(n.itemId, n);

  const visit = (
    itemId: string,
    path = new Set<string>(),
    isTargetInstance = false,
    requiredRate?: number
  ): string => {
    if (path.has(itemId)) {
      const fallback = nodeMapByItem.get(itemId);
      return fallback ? nodeForItem({ ...fallback, isLoop: true }, false, requiredRate) : `${itemId}#${uid++}`;
    }
    const tnode = nodeMapByItem.get(itemId);
    if (!tnode) {
      const id = `${itemId}#${uid++}`;
      nodes.push({ id, type: 'itemNode', data: { tree: { itemId, item: getItem(itemId)!, rate: 0, recipeId: null, recipe: null, machines: 0, building: 'Resource', power: 0, isRaw: true, isTarget: false, isByproduct: false, clock: 1, ingredients: [] } as GraphTreeNode }, position: { x: 0, y: 0 } });
      return id;
    }

    // Determine node's own rate: if requiredRate provided, scale; otherwise use full tnode.rate
    const curId = nodeForItem(tnode, isTargetInstance, requiredRate);
    path.add(itemId);
    // For each ingredient, compute the amount required by this instance and recurse with that rate
    for (const ing of tnode.ingredients) {
      const parentRate = requiredRate !== undefined ? requiredRate : tnode.rate;
      const proportion = tnode.rate > 1e-9 ? parentRate / tnode.rate : 0;
      const childRequiredRate = ing.rate * proportion;
      const childId = visit(ing.itemId, new Set(path), false, childRequiredRate);
      const fromItem = getItem(ing.itemId);
      const isFluid = fromItem?.isFluid ?? false;
      edges.push({
        id: `${childId}->${curId}`,
        source: childId,
        target: curId,
        label: formatRate(childRequiredRate, fromItem, true),
        animated: isFluid,
        style: { stroke: isFluid ? '#38bdf8' : '#6b7280' },
        labelStyle: EDGE_LABEL,
        data: { rate: childRequiredRate },
      });
    }

    // create per-instance byproducts attached to this node
    if (tnode.recipe) {
      for (const bp of byproductRates(tnode.recipe, tnode.clock)) {
        const parentRate = requiredRate !== undefined ? requiredRate : tnode.rate;
        const proportion = tnode.rate > 1e-9 ? parentRate / tnode.rate : 0;
        const byprodRate = tnode.machines * proportion * bp.rate;
        if (Math.abs(byprodRate) <= EPS) continue;

        const bpItem = getItem(bp.id);
        if (!bpItem) continue;

        const bpId = `${bp.id}#byprod:${curId}:${byprodUid++}`;
        nodes.push({
          id: bpId,
          type: 'itemNode',
          data: {
            tree: {
              itemId: bp.id,
              item: bpItem,
              rate: byprodRate,
              recipeId: null,
              recipe: null,
              machines: 0,
              building: 'Byproduct',
              power: 0,
              isRaw: false,
              isTarget: false,
              isByproduct: true,
              clock: 1,
              ingredients: [],
            },
          },
          position: { x: 0, y: 0 },
        });

        edges.push({
          id: `${curId}->byprod:${bp.id}:${byprodUid}`,
          source: curId,
          target: bpId,
          label: formatRate(byprodRate, bpItem, true),
          animated: false,
          style: { stroke: '#a78bfa' },
          labelStyle: BYPRODUCT_LABEL,
          data: { rate: byprodRate },
        });
      }
    }
    return curId;
  };

  const root = tree.nodes.find((n) => n.isTarget) ?? tree.nodes[0];
  if (root) visit(root.itemId, new Set(), true);

  return { nodes, edges };
}

// after a relayout, shift the view so the node the user was working with stays put on screen
function keepInPlace(instance: ReactFlowInstance, nextNodes: Node[], anchorId: string | null) {
  const previous = instance.getNodes();
  const isTarget = (n: Node) => (n.data.tree as GraphTreeNode).isTarget;
  const before = previous.find((n) => n.id === anchorId) ?? previous.find(isTarget);
  const after = nextNodes.find((n) => n.id === before?.id) ?? nextNodes.find(isTarget);
  if (!before || !after) return;
  const { x, y, zoom } = instance.getViewport();
  instance.setViewport({
    x: x + (before.position.x - after.position.x) * zoom,
    y: y + (before.position.y - after.position.y) * zoom,
    zoom,
  });
}

const nodeTypes: NodeTypes = {
  itemNode: CustomNode,
};

const edgeTypes: EdgeTypes = {
  routed: RoutedEdge,
};

export default function ProductionGraph() {
  const tree = useTree();
  const toggleStocked = usePlannerStore((s) => s.toggleStocked);
  const resetStocked = usePlannerStore((s) => s.resetStocked);
  const stockedCount = usePlannerStore((s) => s.stockedItems.length);
  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  const [rfEdges, setRfEdges] = useState<Edge[]>([]);
  const [layoutKey, setLayoutKey] = useState(0);
  const [treeMode, setTreeMode] = useState(false);
  const instanceRef = useRef<ReactFlowInstance | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // moved: the user panned or zoomed, so updates must not re-fit the view
  const viewRef = useRef<{ key: string; moved: boolean; anchor: string | null }>({ key: '', moved: false, anchor: null });
  const resetRecipes = usePlannerStore((s) => s.resetRecipes);
  const hasRecipePrefs = usePlannerStore((s) => Object.keys(s.recipePrefs).length > 0);

  const fit = useCallback(() => {
    const instance = instanceRef.current;
    const container = containerRef.current;
    if (!instance || !container || instance.getNodes().length === 0) return;
    const origin = container.getBoundingClientRect();
    const overlays = [...container.querySelectorAll('.react-flow__panel')].map((panel) => {
      const r = panel.getBoundingClientRect();
      return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top };
    });
    instance.setViewport(
      centeredViewport(instance.getNodes(), instance.getEdges(), container.clientWidth, container.clientHeight, overlays)
    );
  }, []);

  const onNodesChange = useCallback<OnNodesChange>(
    (changes) => setRfNodes((nodes) => applyNodeChanges(changes, nodes)),
    []
  );
  const onEdgesChange = useCallback<OnEdgesChange>(
    (changes) => setRfEdges((edges) => applyEdgeChanges(changes, edges)),
    []
  );

  useEffect(() => {
    const view = viewRef.current;
    if (!tree || tree.nodes.length === 0) {
      setRfNodes([]);
      setRfEdges([]);
      view.key = '';
      return;
    }
    const { nodes, edges } = buildFromTree(tree, treeMode);
    const laidOut = layoutGraph(nodes, edges);
    setRfNodes(laidOut.nodes);
    setRfEdges(laidOut.edges);

    // a new target or mode is a new graph; anything else keeps the view the user chose
    const key = `${tree.nodes.find((n) => n.isTarget)?.itemId}|${treeMode}`;
    if (key !== view.key) view.moved = false;
    view.key = key;
    if (view.moved && instanceRef.current) keepInPlace(instanceRef.current, laidOut.nodes, view.anchor);
    else setLayoutKey((k) => k + 1);
    view.anchor = null;
  }, [tree, treeMode]);

  useEffect(() => {
    const frame = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(frame);
  }, [layoutKey, fit]);

  const empty = !tree || tree.nodes.length === 0;

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden rounded-xl border border-border bg-bg-panel lg:h-auto lg:min-h-0 lg:flex-1 ${empty ? 'h-96' : 'h-[76vh]'}`}
    >
      {empty ? (
        <EmptyState error={tree?.error} onReset={hasRecipePrefs ? resetRecipes : undefined} />
      ) : (
        <ReactFlow
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodes={rfNodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDoubleClick={(_event, node) => {
            const data = node.data.tree as GraphTreeNode;
            if (data.isByproduct) return;
            viewRef.current.anchor = node.id;
            toggleStocked(data.itemId);
          }}
          onMove={(event) => {
            if (event) viewRef.current.moved = true;
          }}
          zoomOnDoubleClick={false}
          onInit={(instance: ReactFlowInstance) => {
            instanceRef.current = instance;
            fit();
          }}
          minZoom={0.05}
          colorMode="dark"
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={[20, 20]} color="#2e3138" />
          <Panel position="bottom-left">
            <button
              type="button"
              onClick={() => setTreeMode((v) => !v)}
              className={`rounded-md border border-border px-2.5 py-1 text-xs ${treeMode ? 'text-white' : 'bg-bg-card text-text-secondary'} hover:bg-border hover:text-text-primary`}
              style={treeMode ? { backgroundColor: 'var(--color-tree-toggle)' } : undefined}
            >
              {treeMode ? 'Tree: ON' : 'Tree: OFF'}
            </button>
            <button
              type="button"
              onClick={() => {
                viewRef.current.moved = false;
                fit();
              }}
              className="ml-2 rounded-md border border-border bg-bg-card px-2.5 py-1 text-xs text-text-secondary hover:bg-border hover:text-text-primary"
            >
              Fit view
            </button>
            <button
              type="button"
              onClick={resetStocked}
              disabled={stockedCount === 0}
              className="ml-2 rounded-md border border-border bg-bg-card px-2.5 py-1 text-xs text-text-secondary enabled:hover:bg-border enabled:hover:text-text-primary disabled:opacity-50"
            >
              Reset stock{stockedCount > 0 ? ` (${stockedCount})` : ''}
            </button>
          </Panel>
        </ReactFlow>
      )}
    </div>
  );
}

function EmptyState({ error, onReset }: { error?: string; onReset?: () => void }) {
  if (error) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-danger">{error}</p>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-md border border-border bg-bg-card px-3 py-1.5 text-sm text-text-primary hover:bg-border"
          >
            Reset recipes
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center p-6 text-center">
      <p className="max-w-sm text-text-secondary">
        Select a target item and enter a production rate to see its production tree.
      </p>
    </div>
  );
}
