import { graphlib, layout } from '@dagrejs/dagre';
import { Position } from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';

// must match the fixed node size in CustomNode
const NODE_WIDTH = 190;
const NODE_HEIGHT = 80;

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };
export type Route = {
  start: Point;
  end: Point;
  flats: Array<{ x0: number; x1: number; y: number }>; // level stretches where the edge passes a column or label
  label: Point;
  loopY?: number; // edges running backwards (recipe loops) travel along this height
};

type AnyNode = Node<Record<string, unknown>>;

// not "longest-path": it pushes every end node, byproducts included, into the last column
const RANKERS = ['network-simplex', 'tight-tree'];

const labelWidth = (edge: Edge) => String(edge.label ?? '').length * 8 + 10;

function runDagre(nodes: AnyNode[], edges: Edge[], ranker: string) {
  const g = new graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', ranker, nodesep: 24, edgesep: 20, ranksep: 90, marginx: 24, marginy: 24 });
  nodes.forEach((n) => g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT }));
  // giving dagre the label size makes it reserve room, so labels don't collide
  edges.forEach((e) => g.setEdge(e.source, e.target, { width: labelWidth(e), height: 20, labelpos: 'c' }));
  layout(g);
  return g;
}

function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function routesFor(g: ReturnType<typeof runDagre>, nodes: AnyNode[], edges: Edge[]): Route[] {
  const center = (id: string) => g.node(id) as Point;
  const columns = new Set(nodes.map((n) => Math.round(center(n.id).x)));
  return edges.map((e) => {
    const { points, x, y } = g.edge(e.source, e.target) as { points: Point[]; x: number; y: number };
    // every waypoint is kept: skipping one lets the curve cross a neighbour dagre had routed around
    const flats = points.slice(1, -1).map((p) => {
      let half = 0;
      if (columns.has(Math.round(p.x))) half = NODE_WIDTH / 2 + 4;
      else if (Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1) half = labelWidth(e) / 2;
      return { x0: p.x - half, x1: p.x + half, y: p.y };
    });
    return {
      start: { x: center(e.source).x + NODE_WIDTH / 2, y: center(e.source).y },
      end: { x: center(e.target).x - NODE_WIDTH / 2, y: center(e.target).y },
      flats,
      label: { x, y },
    };
  });
}

// includes crossings between edges of the same node
function countCrossings(routes: Route[]): number {
  const lines = routes.map((r) => [r.start, ...r.flats.flatMap((f) => [{ x: f.x0, y: f.y }, { x: f.x1, y: f.y }]), r.end]);
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i];
      const b = lines[j];
      for (let k = 1; k < a.length; k++) {
        for (let l = 1; l < b.length; l++) {
          if (crosses(a[k - 1], a[k], b[l - 1], b[l])) count++;
        }
      }
    }
  }
  return count;
}

// dagre is heuristic and depends on input order, so each attempt feeds it a different but repeatable one
function runAttempt(nodes: AnyNode[], edges: Edge[], i: number) {
  let seed = i + 1;
  const random = () => (seed = (seed * 48271) % 2147483647);
  const shuffled = <T>(list: T[]) => list.map((v) => ({ v, k: random() })).sort((a, b) => a.k - b.k).map((x) => x.v);
  const reorder = <T>(list: T[]) => (i < 3 ? list : i < 6 ? [...list].reverse() : shuffled(list));
  const g = runDagre(reorder(nodes), reorder(edges), RANKERS[i % RANKERS.length]);
  return { g, routes: routesFor(g, nodes, edges) };
}

// reusing the winner keeps the arrangement still when only the rates change
const winners = new Map<string, number>();

function bestLayout(nodes: AnyNode[], edges: Edge[]) {
  const key = [...nodes.map((n) => n.id), ...edges.map((e) => e.id)].join('|');
  const known = winners.get(key);
  if (known !== undefined) return runAttempt(nodes, edges, known);

  let best = runAttempt(nodes, edges, 0);
  let count = countCrossings(best.routes);
  let winner = 0;
  const attempts = 6 + Math.min(60, Math.floor(1200 / Math.max(1, nodes.length)));
  for (let i = 1; i < attempts && count > 0; i++) {
    const candidate = runAttempt(nodes, edges, i);
    const crossings = countCrossings(candidate.routes);
    if (crossings < count) {
      best = candidate;
      count = crossings;
      winner = i;
    }
  }
  winners.set(key, winner);
  return best;
}

// centered on the canvas; zooms out only as far as needed to keep nodes out from under the overlays
export function centeredViewport(nodes: Node[], edges: Edge[], width: number, height: number, overlays: Box[]) {
  const margin = 24;
  // loop edges reach beyond the nodes
  const loops = edges.flatMap((e) => {
    const route = (e.data as { route?: Route } | undefined)?.route;
    return route?.loopY === undefined ? [] : [{ x0: route.end.x - 45, x1: route.start.x + 45, y: route.loopY }];
  });
  const left = Math.min(...nodes.map((n) => n.position.x), ...loops.map((l) => l.x0));
  const right = Math.max(...nodes.map((n) => n.position.x + NODE_WIDTH), ...loops.map((l) => l.x1));
  const top = Math.min(...nodes.map((n) => n.position.y), ...loops.map((l) => l.y - 12));
  const bottom = Math.max(...nodes.map((n) => n.position.y + NODE_HEIGHT), ...loops.map((l) => l.y + 12));
  let zoom = Math.min(2, (width - 2 * margin) / (right - left), (height - 2 * margin) / (bottom - top));

  for (;;) {
    const x = width / 2 - ((left + right) / 2) * zoom;
    const y = height / 2 - ((top + bottom) / 2) * zoom;
    const covered = nodes.some((n) => {
      const nx = x + n.position.x * zoom;
      const ny = y + n.position.y * zoom;
      return overlays.some(
        (o) => nx < o.right && nx + NODE_WIDTH * zoom > o.left && ny < o.bottom && ny + NODE_HEIGHT * zoom > o.top
      );
    });
    if (!covered || zoom <= 0.05) return { x, y, zoom };
    zoom *= 0.97;
  }
}

export function layoutGraph(nodes: AnyNode[], edges: Edge[]): { nodes: AnyNode[]; edges: Edge[] } {
  const { g, routes } = bestLayout(nodes, edges);
  const center = (id: string) => g.node(id) as Point;

  const laidOut = nodes.map((n): AnyNode => ({
    ...n,
    targetPosition: Position.Left,
    sourcePosition: Position.Right,
    position: { x: center(n.id).x - NODE_WIDTH / 2, y: center(n.id).y - NODE_HEIGHT / 2 },
  }));

  const routed = edges.map((e, i): Edge => ({ ...e, type: 'routed', data: { ...e.data, route: routes[i] } }));

  // needs all other routes, so loop edges get their lane afterwards
  const taken = routes.flatMap((r) => r.flats);
  for (const route of routes) {
    const { start, end } = route;
    if (end.x > start.x) continue;
    const x0 = end.x - 45;
    const x1 = start.x + 45;
    const free = (y: number) =>
      !nodes.some((n) => {
        const c = center(n.id);
        return Math.abs(c.y - y) < NODE_HEIGHT / 2 + 10 && c.x + NODE_WIDTH / 2 > x0 && c.x - NODE_WIDTH / 2 < x1;
      }) && !taken.some((f) => Math.abs(f.y - y) < 22 && f.x1 > x0 && f.x0 < x1);
    for (let offset = 56; route.loopY === undefined; offset += 8) {
      const above = Math.min(start.y, end.y) - offset;
      const below = Math.max(start.y, end.y) + offset;
      if (free(above)) route.loopY = above;
      else if (free(below)) route.loopY = below;
    }
    taken.push({ x0, x1, y: route.loopY });
  }

  return { nodes: laidOut, edges: routed };
}
