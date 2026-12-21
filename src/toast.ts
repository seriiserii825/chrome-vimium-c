// isError: red background, full text, shown longer (8 s) so the reason can be read.
export function showToast(message: string, prefix = 'Copied: ', isError = false): void {
  const existing = document.getElementById("bs-vimium-toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.id = "bs-vimium-toast";
  if (isError) toast.classList.add("bs-vimium-toast-error");
  const preview = !isError && message.length > 60 ? message.slice(0, 60) + "…" : message;
  toast.textContent = `${prefix}${preview}`;
  document.documentElement.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("bs-vimium-toast-visible");
  });

  setTimeout(() => {
    toast.classList.remove("bs-vimium-toast-visible");
    toast.addEventListener("transitionend", () => toast.remove(), { once: true });
  }, isError ? 8000 : 5000);
}

// Red toast for failures (see showToast).
export function showErrorToast(message: string, prefix = ''): void {
  showToast(message, prefix, true);
}

// Toast that stays until close() (or until another toast replaces it); for long operations.
export function showProgressToast(text: string): { update: (text: string) => void; close: () => void } {
  document.getElementById("bs-vimium-toast")?.remove();
  const toast = document.createElement("div");
  toast.id = "bs-vimium-toast";
  toast.textContent = text;
  document.documentElement.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("bs-vimium-toast-visible"));
  return {
    update: (next) => { toast.textContent = next; },
    close: () => toast.remove(),
  };
}

// Red popup for failures: stays until × / Escape / click, so the reason can be read.
export function showErrorPopup(title: string, details: string[] = []): void {
  document.getElementById("bs-vimium-error")?.remove();
  const box = document.createElement("div");
  box.id = "bs-vimium-error";
  const head = document.createElement("div");
  head.className = "bs-vimium-error-title";
  head.textContent = title;
  const close = document.createElement("button");
  close.className = "bs-vimium-error-close";
  close.textContent = "×";
  head.appendChild(close);
  box.appendChild(head);
  if (details.length) {
    const list = document.createElement("ul");
    for (const d of details) {
      const li = document.createElement("li");
      li.textContent = d;
      list.appendChild(li);
    }
    box.appendChild(list);
  }
  const remove = (): void => {
    box.remove();
    document.removeEventListener("keydown", onKey, true);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    remove();
  };
  close.addEventListener("click", remove);
  document.addEventListener("keydown", onKey, true);
  document.documentElement.appendChild(box);
}
