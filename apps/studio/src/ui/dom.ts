// Tiny DOM builder. Text always goes in through textContent, never innerHTML.

type Attrs = Readonly<Record<string, string | number | boolean | undefined>>;
type Child = Node | string | false | null | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) setAttr(node, name, value);
  for (const child of children) {
    if (child === false || child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function setAttr(node: HTMLElement, name: string, value: Attrs[string]): void {
  if (value === undefined || value === false) return;
  if (name === 'class') node.className = String(value);
  else if (name === 'text') node.textContent = String(value);
  else node.setAttribute(name, value === true ? '' : String(value));
}

/** Adds a listener; returns the remover. Pass-through options are not needed here. */
export function on<K extends keyof HTMLElementEventMap>(
  node: EventTarget,
  type: K,
  listener: (event: HTMLElementEventMap[K]) => void,
): () => void {
  const wrapped = listener as EventListener;
  node.addEventListener(type, wrapped);
  return () => {
    node.removeEventListener(type, wrapped);
  };
}

/** A labelled form row: label on the left, control on the right. */
export function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const id = control.id === '' ? `f-${Math.random().toString(36).slice(2, 9)}` : control.id;
  control.id = id;
  return h('div', { class: 'field' }, [
    h('label', { for: id, text: label }),
    control,
    hint === undefined ? null : h('p', { class: 'hint', text: hint }),
  ]);
}

export function select(options: readonly { value: string; label: string }[], value?: string) {
  const node = h('select', { class: 'input' });
  for (const option of options) {
    const opt = h('option', { value: option.value, text: option.label });
    opt.selected = option.value === value;
    node.append(opt);
  }
  return node;
}

export function input(attrs: Attrs = {}): HTMLInputElement {
  return h('input', { class: 'input', ...attrs });
}

export function section(title: string, children: readonly Child[]): HTMLElement {
  return h('section', { class: 'insp-section' }, [h('h3', { text: title }), ...children]);
}
