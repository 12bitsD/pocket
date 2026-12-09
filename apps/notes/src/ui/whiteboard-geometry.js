import {
  clampBoardCoord,
  computeEdgeGeometry,
  nodeBox
} from '../domain/whiteboard-ops.js';

export function svgMetrics(svg) {
  const rect = svg.getBoundingClientRect();
  const vb = svg.viewBox?.baseVal;
  if (!rect.width || !rect.height || !vb?.width || !vb?.height) {
    return null;
  }
  const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
  const padX = (rect.width - vb.width * scale) / 2;
  const padY = (rect.height - vb.height * scale) / 2;
  return { rect, vb, scale, padX, padY };
}

export function clientToSvgFocus(svg, clientX, clientY) {
  const m = svgMetrics(svg);
  if (!m) {
    return { x: 0.5, y: 0.5 };
  }
  const sx = (clientX - m.rect.left - m.padX) / m.scale;
  const sy = (clientY - m.rect.top - m.padY) / m.scale;
  return {
    x: Math.min(1, Math.max(0, sx / m.vb.width)),
    y: Math.min(1, Math.max(0, sy / m.vb.height))
  };
}

function attrSelector(attr, val) {
  return `[${attr}="${String(val).replace(/"/g, '\\"')}"]`;
}

export function bindLiveEdges(svg, scene, nodeId) {
  const boxes = new Map();
  for (const el of scene.elements) {
    if (el.type !== 'arrow') {
      boxes.set(el.id, nodeBox(el));
    }
  }
  const edges = [];
  for (const el of scene.elements) {
    const linked =
      el.type === 'arrow' && (el.fromId === nodeId || el.toId === nodeId);
    if (!linked) {
      continue;
    }
    const group = svg.querySelector(attrSelector('data-wb-edge', el.id));
    if (group) {
      edges.push({
        edge: el,
        poly: group.querySelector('polyline'),
        label: group.querySelector('.wb-edge-label')
      });
    }
  }
  return { boxes, edges };
}

export function paintLiveEdges(binding) {
  for (const item of binding.edges) {
    const src = binding.boxes.get(item.edge.fromId) || nodeBox(item.edge);
    const dst = binding.boxes.get(item.edge.toId) || nodeBox(item.edge);
    const geom = computeEdgeGeometry(src, dst);
    item.poly?.setAttribute('points', geom.poly);
    item.label?.setAttribute(
      'transform',
      `translate(${geom.mx}, ${geom.my})`
    );
  }
}

export function createNodeDrag(svg, scene, nodeEl) {
  const nodeId = nodeEl.dataset.wbEl;
  const binding = bindLiveEdges(svg, scene, nodeId);
  return {
    nodeId,
    nodeEl,
    binding,
    origBox: binding.boxes.get(nodeId)
  };
}

export function paintNodeDelta(drag, dx, dy) {
  const orig = drag.origBox;
  if (!orig) {
    return { dx: 0, dy: 0 };
  }
  const nx = clampBoardCoord(orig.x + dx);
  const ny = clampBoardCoord(orig.y + dy);
  const offset = `translate(${nx - orig.x}, ${ny - orig.y})`;
  drag.nodeEl.setAttribute('transform', offset);
  drag.binding.boxes.set(drag.nodeId, { ...orig, x: nx, y: ny });
  paintLiveEdges(drag.binding);
  return { dx: nx - orig.x, dy: ny - orig.y };
}

export function restoreNodeDrag(drag) {
  drag.binding.boxes.set(drag.nodeId, drag.origBox);
  drag.nodeEl.removeAttribute('transform');
  paintLiveEdges(drag.binding);
}

export function pinchSnapshot(pointers) {
  const [a, b] = [...pointers.values()];
  return {
    cx: (a.x + b.x) / 2,
    cy: (a.y + b.y) / 2,
    dist: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y))
  };
}

export function readViewBox(svg) {
  const vb = svg.viewBox.baseVal;
  return { x: vb.x, y: vb.y, width: vb.width, height: vb.height };
}

export function writeViewBox(svg, vb) {
  svg.setAttribute(
    'viewBox',
    `${Math.round(vb.x)} ${Math.round(vb.y)} ` +
      `${Math.round(vb.width)} ${Math.round(vb.height)}`
  );
}
