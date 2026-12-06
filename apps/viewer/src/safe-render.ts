// Renders one panel; if it throws, the panel shows the error and the others keep working.
import { el } from './dom.js';

export function safeRender(container: HTMLElement, render: () => Node[]): void {
  try {
    container.replaceChildren(...render());
  } catch (error) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    container.replaceChildren(
      el('p', { className: 'panel-error-title', text: `Panel failed: ${container.id}` }),
      el('pre', { className: 'panel-error', text: message }),
    );
  }
}
