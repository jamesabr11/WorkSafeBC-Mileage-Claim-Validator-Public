import { describe, expect, it } from "vitest";
import { guardUnload } from "./unsavedWarning";

const unload = (target: EventTarget) => {
  const event = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented; // true makes the browser show its Stay/Leave dialog
};

describe("guardUnload", () => {
  it("asks the browser to confirm a reload or navigation when there is unsaved work", () => {
    const page = new EventTarget();
    guardUnload(page, true);
    expect(unload(page)).toBe(true);
  });

  it("does not interfere when there is nothing unsaved", () => {
    const page = new EventTarget();
    guardUnload(page, false);
    expect(unload(page)).toBe(false);
  });

  it("stops warning once cleaned up (work saved or cleared)", () => {
    const page = new EventTarget();
    guardUnload(page, true)();
    expect(unload(page)).toBe(false);
  });
});
