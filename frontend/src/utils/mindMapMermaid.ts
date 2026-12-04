export interface MindMapNode {
  text: string;
  children: MindMapNode[];
}

export type MindMapLayout = 'radial' | 'hierarchy';

/** Limpia caracteres problemáticos para la sintaxis de Mermaid manteniendo acentos y legibilidad. */
function sanitizeLabel(raw: string): string {
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/[“”"]/g, "'")
    .replace(/[()[\]{}<>`#;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Divide etiquetas largas en líneas cortas (~26 caracteres) para evitar nodos desbordados. */
function wrapLabel(text: string, maxChars = 26, sep = '\n'): string {
  const clean = sanitizeLabel(text);
  if (!clean) return 'Concepto';
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.join(sep);
}

/** Normaliza recursivamente un nodo crudo del payload en un MindMapNode seguro. */
function normalizeNode(raw: unknown, depth = 0): MindMapNode | null {
  if (depth > 5 || !raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  if (!text) return null;

  const rawChildren = Array.isArray(obj.children) ? obj.children : [];
  const children: MindMapNode[] = [];
  for (const child of rawChildren) {
    const normalized = normalizeNode(child, depth + 1);
    if (normalized) children.push(normalized);
  }
  return { text, children };
}

/** Extrae el árbol MindMapNode desde payload.root (o como respaldo desde Markdown jerárquico). */
export function extractMindMapRoot(
  payload: Record<string, unknown> | null | undefined,
  markdown?: string | null,
): MindMapNode | null {
  if (payload && typeof payload === 'object' && payload.root) {
    const root = normalizeNode(payload.root);
    if (root) return root;
  }

  if (!markdown || !markdown.trim()) return null;

  const lines = markdown
    .split(/\r?\n/)
    .map((l) => l.replace(/\t/g, '  '))
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return null;

  const firstHeading = lines[0].replace(/^#+\s*/, '').replace(/^[-*]\s*/, '').trim();
  const root: MindMapNode = { text: firstHeading || 'Mapa mental', children: [] };
  const stack: { level: number; node: MindMapNode }[] = [{ level: -1, node: root }];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = line.match(/^(#{2,6})\s+(.+)$/);
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);

    let level = 0;
    let text = '';
    if (headingMatch) {
      level = headingMatch[1].length - 2;
      text = headingMatch[2].trim();
    } else if (bulletMatch) {
      level = Math.floor(bulletMatch[1].length / 2) + 1;
      text = bulletMatch[2].trim();
    } else {
      continue;
    }

    if (!text) continue;
    const node: MindMapNode = { text, children: [] };
    while (stack.length > 1 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    stack[stack.length - 1].node.children.push(node);
    stack.push({ level, node });
  }

  return root.children.length > 0 ? root : null;
}

/** Genera sintaxis Mermaid `mindmap` (vista radial orgánica). */
export function mindMapToMermaidRadial(root: MindMapNode): string {
  const lines: string[] = ['mindmap'];
  const rootLabel = sanitizeLabel(root.text) || 'Tema central';
  lines.push(`  root((${rootLabel}))`);

  const visit = (node: MindMapNode, depth: number) => {
    const indent = '  '.repeat(depth + 1);
    const label = sanitizeLabel(node.text);
    if (!label) return;
    lines.push(`${indent}${label}`);
    for (const child of node.children) {
      visit(child, depth + 1);
    }
  };

  for (const child of root.children) {
    visit(child, 1);
  }
  return lines.join('\n');
}

/** Genera sintaxis Mermaid `flowchart LR` (esquema jerárquico horizontal con paleta VIA). */
export function mindMapToMermaidFlowchart(root: MindMapNode): string {
  const lines: string[] = ['flowchart LR'];
  let seq = 0;
  const nextId = () => `n${seq++}`;

  const rootId = nextId();
  lines.push(`  ${rootId}["${wrapLabel(root.text, 24, '\\n')}"]`);
  lines.push(`  style ${rootId} fill:#063f4e,stroke:#063f4e,color:#ffffff,stroke-width:2px`);

  // Paleta accesible WCAG AA por rama principal (alineada a style.css)
  const branchStyles = [
    { fill: '#e6f2fc', stroke: '#0072ce', color: '#101e37' },
    { fill: '#e2f3f5', stroke: '#0d5c70', color: '#063f4e' },
    { fill: '#e8f5ee', stroke: '#26874a', color: '#101e37' },
    { fill: '#fff8db', stroke: '#c79b00', color: '#101e37' },
    { fill: '#eef2ff', stroke: '#4f46e5', color: '#101e37' },
    { fill: '#f1f5f9', stroke: '#475569', color: '#101e37' },
  ];

  const visit = (
    node: MindMapNode,
    parentId: string,
    branchIdx: number,
    depth: number,
  ) => {
    const id = nextId();
    const label = wrapLabel(node.text, depth === 1 ? 26 : 30, '\\n');
    const st = branchStyles[branchIdx % branchStyles.length];
    if (depth === 1) {
      lines.push(`  ${id}["${label}"]`);
      lines.push(
        `  style ${id} fill:${st.fill},stroke:${st.stroke},color:${st.color},stroke-width:2px`,
      );
    } else {
      lines.push(`  ${id}("${label}")`);
      lines.push(
        `  style ${id} fill:#ffffff,stroke:${st.stroke},color:#101e37,stroke-width:1.5px`,
      );
    }
    lines.push(`  ${parentId} --- ${id}`);

    for (const child of node.children) {
      visit(child, id, branchIdx, depth + 1);
    }
  };

  root.children.forEach((child, idx) => visit(child, rootId, idx, 1));
  return lines.join('\n');
}

export function mindMapToMermaid(root: MindMapNode, layout: MindMapLayout): string {
  return layout === 'radial'
    ? mindMapToMermaidRadial(root)
    : mindMapToMermaidFlowchart(root);
}

export function buildMindMapAriaLabel(root: MindMapNode): string {
  const branches = root.children.map((c) => c.text).slice(0, 6);
  if (branches.length === 0) {
    return `Mapa mental sobre ${root.text}.`;
  }
  return `Mapa mental sobre ${root.text}, con ${root.children.length} ramas principales: ${branches.join(', ')}.`;
}
