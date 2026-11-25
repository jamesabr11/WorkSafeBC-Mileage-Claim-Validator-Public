// Standard beforeunload prompt: the browser shows its own "Leave site?" dialog
// (Stay / Leave) on reload, close, or navigating away. Choosing Stay changes nothing.
function warn(event: Event) {
  event.preventDefault();
  (event as BeforeUnloadEvent).returnValue = ""; // required by Chrome and older browsers
}

// Returns a cleanup function. With nothing to lose, no listener is added, so no prompt.
export function guardUnload(target: EventTarget, hasUnsavedWork: boolean): () => void {
  if (!hasUnsavedWork) return () => {};
  target.addEventListener("beforeunload", warn);
  return () => target.removeEventListener("beforeunload", warn);
}
