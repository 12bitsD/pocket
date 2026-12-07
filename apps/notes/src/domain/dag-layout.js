export function estimateWidth(label, minW = 148) {
  let units = 0;
  for (const ch of String(label || '')) {
    units += ch.charCodeAt(0) > 127 ? 1.8 : 1;
  }
  return Math.max(minW, Math.min(260, Math.round(units * 7.8 + 40)));
}

function buildAdjacency(ids, edges) {
  const idSet = new Set(ids);
  const indeg = new Map(ids.map((id) => [id, 0]));
  const adj = new Map(ids.map((id) => [id, []]));
  for (const e of edges) {
    const u = String(e.from);
    const v = String(e.to);
    if (idSet.has(u) && idSet.has(v) && u !== v) {
      adj.get(u).push(v);
      indeg.set(v, (indeg.get(v) || 0) + 1);
    }
  }
  return { indeg, adj };
}

function nextLayerNodes(cur, adj, rank, maxRank) {
  const nextRank = Math.min((rank.get(cur) || 0) + 1, maxRank);
  const pushed = [];
  for (const nxt of adj.get(cur) || []) {
    if (!rank.has(nxt) || nextRank > rank.get(nxt)) {
      rank.set(nxt, nextRank);
      if (nextRank < maxRank) {
        pushed.push(nxt);
      }
    }
  }
  return pushed;
}

export function computeDagRanks(nodes, edges) {
  const ids = nodes.map((n) => String(n.id));
  const { indeg, adj } = buildAdjacency(ids, edges);
  const rank = new Map();
  const queue = ids.filter((id) => indeg.get(id) === 0);
  if (queue.length === 0 && ids.length > 0) {
    queue.push(ids[0]);
  }
  queue.forEach((r) => rank.set(r, 0));
  while (queue.length > 0) {
    queue.push(...nextLayerNodes(queue.shift(), adj, rank, ids.length));
  }
  ids.forEach((id) => {
    if (!rank.has(id)) {
      rank.set(id, 0);
    }
  });
  return rank;
}

function groupByRank(nodes, ranks, direction) {
  const cols = new Map();
  for (const n of nodes) {
    const r = ranks.get(String(n.id)) || 0;
    if (!cols.has(r)) {
      cols.set(r, []);
    }
    cols.get(r).push(n);
  }
  const keys = [...cols.keys()].sort((a, b) => a - b);
  if (direction === 'RL' || direction === 'BT') {
    keys.reverse();
  }
  return keys.map((k) => cols.get(k));
}

export function layoutDag(nodes, edges, direction, nh = 48) {
  const groups = groupByRank(nodes, computeDagRanks(nodes, edges), direction);
  const isVert = direction === 'TD' || direction === 'BT';
  const pos = new Map();
  let offset = 36;
  for (const group of groups) {
    const maxW = Math.max(...group.map((n) => estimateWidth(n.label)));
    group.forEach((n, idx) => {
      const nw = estimateWidth(n.label);
      const x = isVert ? 36 + idx * (maxW + 44) : offset;
      const y = isVert ? offset : 36 + idx * (nh + 42);
      pos.set(String(n.id), { x, y, nw, nh });
    });
    offset += isVert ? nh + 58 : maxW + 64;
  }
  return pos;
}
