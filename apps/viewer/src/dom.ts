// Tiny DOM helpers. Text always goes in through textContent, never innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';

interface ElementOptions {
  readonly className?: string;
  readonly text?: string;
  readonly title?: string;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: readonly Node[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className !== undefined) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.title !== undefined) node.title = options.title;
  node.append(...children);
  return node;
}

export function svg(
  tag: string,
  attributes: Readonly<Record<string, string | number>>,
  text?: string,
): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

export function panelTitle(id: string, text: string): HTMLHeadingElement {
  const heading = el('h2', { text });
  heading.id = id;
  return heading;
}

export function formatMs(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}
