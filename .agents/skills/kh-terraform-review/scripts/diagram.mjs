// Simplified generic symbols, drawn with a single stroke. These are not AWS logos.
const icons = new Map(Object.entries({
  client: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4M3 8h18"/>',
  queue: '<path d="M6 5H3v14h3M18 5h3v14h-3"/><rect x="6" y="10" width="4" height="4" rx=".6"/><rect x="14" y="10" width="4" height="4" rx=".6"/>',
  compute: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M13 8l-3 5h4l-2 3"/>',
  database: '<ellipse cx="12" cy="5.5" rx="8" ry="3.5"/><path d="M4 5.5v13a8 3.5 0 0 0 16 0v-13M4 12a8 3.5 0 0 0 16 0"/>',
  network: '<rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="15" width="6" height="6" rx="1"/><rect x="16" y="15" width="6" height="6" rx="1"/><path d="M12 8v3M5 15v-4h14v4"/>',
  storage: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5l2 14q7 5 14 0l2-14M8 12a4 4 0 0 0 8 0"/>',
  access: '<path d="M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-5"/>',
  resource: '<path d="M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>'
}));

const states = new Map(Object.entries({ add: '追加', change: '変更', remove: '削除', same: '既存' }));

export function drawDiagram(diagram, cardIds, escape, required) {
  if (!Array.isArray(diagram.nodes) || diagram.nodes.length > 256) throw Error('図の nodes は 256 要素以内の配列で指定してください');
  const nodes = new Map(), seen = new Set();
  let root;
  for (const n of diagram.nodes) {
    required(n.id, 'node.id');
    if (nodes.has(n.id)) throw Error('同じ図にノード ID が重複しています');
    nodes.set(n.id, { ...n, children: [] });
  }
  for (const node of nodes.values()) {
    if (!node.parent) {
      if (root) throw Error('図ごとに起点を一つにしてください');
      root = node;
    } else {
      if (!nodes.has(node.parent)) throw Error('図の parent に該当するノードがありません');
      required(node.via, 'node.via');
      nodes.get(node.parent).children.push(node);
    }
  }
  function label(state, ref) {
    if (!states.has(state)) throw Error('図の state を確認してください');
    if (ref !== undefined && !cardIds.has(ref)) throw Error('図の ref に対応する変更がありません');
    const tag = ref ? `<b>${cardIds.get(ref)}</b>` : '';
    return `<span class="tag ${state}">${tag}${states.get(state)}</span>`;
  }
  function jump(ref, css, html) {
    if (!ref) return `<div class="${css}">${html}</div>`;
    return `<a class="${css}" href="#card-${cardIds.get(ref)}">${html}</a>`;
  }
  function tree(node) {
    seen.add(node.id);
    const { state = 'same', kind = 'resource', ref, viaState = 'same', viaRef } = node;
    if (!icons.has(kind)) throw Error('図の kind を確認してください');
    const badge = label(state, ref);
    const icon = `<svg class="symbol ${kind}" viewBox="0 0 24 24" aria-hidden="true">${icons.get(kind)}</svg>`;
    const title = escape(required(node.name, 'node.name'));
    const service = escape(required(node.service, 'node.service'));
    const detail = node.detail ? `<span class="detail">${escape(node.detail)}</span>` : '';
    const box = jump(ref, `box ${state}`, `<span class="service">${icon}${service}</span>${badge}<strong>${title}</strong>${detail}`);
    let line = '';
    if (node.parent) {
      const wireTag = label(viaState, viaRef);
      const note = (viaRef || viaState !== 'same') ? wireTag : '';
      line = jump(viaRef, `wire ${viaState}${node.reverse ? ' reverse' : ''}`,
        `<span class="wire-label">${escape(node.via)}</span><i aria-hidden="true"></i>${note}`);
    }
    const children = node.children.length ? `<ul>${node.children.map(tree).join('')}</ul>` : '';
    return `<li>${line}${box}${children}</li>`;
  }
  if (!root) throw Error('図の起点がありません');
  const content = tree(root);
  if (seen.size !== nodes.size) throw Error('図に循環する参照があります。経路ごとに分けてください');
  const scope = escape(required(diagram.scope, 'diagram.scope'));
  return `<figure><figcaption>${scope}</figcaption><div class="diagram" tabindex="0" role="region" aria-label="${scope}"><ul class="flow">${content}</ul></div></figure>`;
}
