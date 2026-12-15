// Ant Design form items without a form `name` render a <label> that is not tied to its input, so screen readers
// announce the fields without a name. This ties every such label to the first control of its form item.

let idCounter = 0;

const CONTROL_SELECTOR = 'input:not([type=hidden]):not([type=file]), textarea, select';

// Some groups of the pin form show small captions in one row and the controls in the next row. The i-th caption
// names the i-th control; rows with different counts are left alone.
const linkCaptionRows = (root: ParentNode): void => {
  root.querySelectorAll<HTMLElement>('.ant-typography-secondary').forEach((caption) => {
    const row = caption.parentElement;
    if (!row || row.dataset.captionRow === 'done') return;
    const captions = Array.from(row.children).filter((child): child is HTMLElement => (
      child instanceof HTMLElement && child.classList.contains('ant-typography-secondary')
    ));
    if (captions.length === 0 || captions.length !== row.children.length) return;
    const controlRow = row.nextElementSibling;
    if (!controlRow) return;
    const controls = Array.from(controlRow.querySelectorAll<HTMLElement>(CONTROL_SELECTOR));
    if (controls.length !== captions.length) return;
    captions.forEach((text, index) => {
      if (!text.id) {
        idCounter += 1;
        text.id = `editor-caption-${idCounter}`;
      }
      if (!controls[index].getAttribute('aria-labelledby')) controls[index].setAttribute('aria-labelledby', text.id);
    });
    row.dataset.captionRow = 'done';
  });
};

export const linkFormLabels = (root: ParentNode): void => {
  linkCaptionRows(root);
  root.querySelectorAll('.ant-form-item').forEach((item) => {
    const label = item.querySelector('.ant-form-item-label label');
    if (!label || label.getAttribute('for')) return;
    const control = item.querySelector<HTMLElement>(CONTROL_SELECTOR);
    if (!control) return;
    if (!control.id) {
      idCounter += 1;
      control.id = `editor-field-${idCounter}`;
    }
    label.setAttribute('for', control.id);
  });
};

/** Keeps labels linked while the editor changes (tabs, pins and options appear and disappear). */
export const watchFormLabels = (root: HTMLElement): (() => void) => {
  let scheduled = false;
  const run = () => {
    scheduled = false;
    linkFormLabels(root);
  };
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(run);
  });
  observer.observe(root, {childList: true, subtree: true});
  linkFormLabels(root);
  return () => observer.disconnect();
};
