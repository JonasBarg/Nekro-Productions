import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import type { Point, Route } from '../utils/layoutGraph';

export type RoutedEdgeType = Edge<{ route: Route }, 'routed'>;

const curve = (a: Point, b: Point) => {
  const mx = (a.x + b.x) / 2;
  return ` C ${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`;
};

export default function RoutedEdge(props: EdgeProps<RoutedEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, data } = props;
  const route = data?.route;

  // the computed route is only valid while both nodes are where the layout put them
  const near = (p: Point, x: number, y: number) => Math.abs(p.x - x) < 10 && Math.abs(p.y - y) < 10;
  const routed = route && near(route.start, sourceX, sourceY) && near(route.end, targetX, targetY);

  let path: string;
  let labelX: number;
  let labelY: number;
  if (targetX <= sourceX) {
    // recipe loop: leave to the right, run back level, enter from the left
    const y = (routed ? route.loopY : undefined) ?? Math.min(sourceY, targetY) - 60;
    path =
      `M ${sourceX},${sourceY} C ${sourceX + 45},${sourceY} ${sourceX + 45},${y} ${sourceX},${y}` +
      ` L ${targetX},${y} C ${targetX - 45},${y} ${targetX - 45},${targetY} ${targetX},${targetY}`;
    labelX = (sourceX + targetX) / 2;
    labelY = y;
  } else if (routed) {
    path = `M ${sourceX},${sourceY}`;
    let prev: Point = { x: sourceX, y: sourceY };
    for (const flat of route.flats) {
      path += `${curve(prev, { x: flat.x0, y: flat.y })} L ${flat.x1},${flat.y}`;
      prev = { x: flat.x1, y: flat.y };
    }
    path += curve(prev, { x: targetX, y: targetY });
    ({ x: labelX, y: labelY } = route.label);
  } else {
    [path, labelX, labelY] = getBezierPath(props);
  }

  return (
    <BaseEdge
      id={props.id}
      path={path}
      labelX={labelX}
      labelY={labelY}
      label={props.label}
      labelStyle={props.labelStyle}
      style={props.style}
    />
  );
}
