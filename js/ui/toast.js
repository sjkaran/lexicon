// ui/toast.js — transient messages, optionally with an action button ("Undo").

export function createToaster(root) {
  const MAX_VISIBLE = 3;

  function show(message, { action, timeout = 4500 } = {}) {
    while (root.children.length >= MAX_VISIBLE) root.firstElementChild.remove();

    const el = document.createElement('div');
    el.className = 'toast';
    const text = document.createElement('span');
    text.textContent = message;                         // textContent: never HTML
    el.append(text);

    let timer;
    const dismiss = () => {
      clearTimeout(timer);
      el.classList.remove('on');
      setTimeout(() => el.remove(), 400);
    };

    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      button.addEventListener('click', () => { dismiss(); action.onClick(); });
      el.append(button);
    }

    root.append(el);
    requestAnimationFrame(() => el.classList.add('on'));
    timer = setTimeout(dismiss, timeout);
    return dismiss;
  }

  return { show };
}
