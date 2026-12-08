export function selectionBridge(sessionId: string): string {
  return `<script>
(() => {
  const sessionId = ${JSON.stringify(sessionId)};
  let selecting = false;
  let highlighted = null;
  let previousOutline = "";
  function clear() {
    if (highlighted) highlighted.style.outline = previousOutline;
    highlighted = null;
  }
  window.addEventListener("message", event => {
    if (event.source !== parent || event.data?.sessionId !== sessionId || event.data?.type !== "atoms:selection-mode") return;
    selecting = event.data.enabled === true;
    if (!selecting) clear();
  });
  document.addEventListener("mouseover", event => {
    if (!selecting || !(event.target instanceof Element)) return;
    const target = event.target.closest("[data-edit-id]");
    if (!target || target.children.length || target === highlighted) return;
    clear();
    highlighted = target;
    previousOutline = target.style.outline;
    target.style.outline = "2px solid #7aab55";
  }, true);
  document.addEventListener("click", event => {
    if (!selecting || !(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const target = event.target.closest("[data-edit-id]");
    if (!target || target.children.length) return;
    parent.postMessage({
      type: "atoms:element-selected", sessionId,
      elementId: target.getAttribute("data-edit-id"),
      text: target.textContent.trim()
    }, "*");
    selecting = false;
    clear();
  }, true);
})();
</script>`;
}
