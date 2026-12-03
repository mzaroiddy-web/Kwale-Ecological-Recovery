/**
 * Tiny DOM helpers. No framework: elements are created once and updated in
 * place, so Leaflet and Observable Plot keep their nodes.
 */

import { outlineFor } from '../utils/color';

type Attrs = Record<string, string | number | boolean | null | undefined>;
type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  setAttrs(node, attrs);
  append(node, children);
  return node;
}

export function setAttrs(node: HTMLElement, attrs: Attrs): void {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) {
      node.removeAttribute(key);
      continue;
    }
    if (key === 'class') {
      node.className = String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'html') {
      node.innerHTML = String(value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function replace(node: Node, children: Child[]): void {
  clear(node);
  append(node, children);
}

/** A colour swatch, used in the zone list and the tables. */
export function swatch(color: string, className = 'swatch-inline'): HTMLElement {
  // Light colours (Okabe-Ito yellow) need a solid dark edge to be visible.
  return el('span', {
    class: className,
    style: `background:${color};border-color:${outlineFor(color)}`,
    'aria-hidden': 'true',
  });
}
