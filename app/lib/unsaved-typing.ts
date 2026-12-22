/** Text the user typed that is still on the page (a half-filled quote, a message). An automatic reload waits for it. */
export function watchTyping(root: Document) {
  const typed = new Set<HTMLElement>();
  const note = (event: Event) => {
    const field = event.target as HTMLElement | null;
    if (!field?.matches) return;
    if (field.matches("textarea,[contenteditable]") || field.matches("input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file])")) typed.add(field);
  };
  root.addEventListener("input", note, true);
  return {
    pending() {
      for (const field of typed) {
        const text = "value" in field ? String(field.value) : field.textContent || "";
        if (field.isConnected && text.trim()) return true;
        typed.delete(field);
      }
      return false;
    },
    stop() {root.removeEventListener("input", note, true); typed.clear();},
  };
}
