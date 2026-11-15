import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMaps, onMapsAuthFailure, resetMapsLoader } from "./mapsLoader";

interface FakeScript { src: string; async: boolean; onerror?: () => void }
let scripts: FakeScript[];
let win: Record<string, unknown>;

type Maps = { importLibrary?: (n: string) => Promise<unknown>; __ib__?: () => void };
const maps = () => (win.google as { maps: Maps }).maps;

// Plays Google: runs the injected script's `callback` and swaps in the real importLibrary.
const googleLoads = (real: (n: string) => Promise<unknown> = () => Promise.resolve({})) => {
  maps().importLibrary = real;
  maps().__ib__!();
};

beforeEach(() => {
  resetMapsLoader();
  scripts = [];
  win = {};
  vi.stubGlobal("window", win);
  vi.stubGlobal("google", undefined);
  vi.stubGlobal("document", {
    createElement: () => ({ src: "", async: false }),
    head: { append: (s: FakeScript) => scripts.push(s) },
  });
  Object.defineProperty(globalThis, "google", { get: () => win.google, configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "google");
});

describe("loadMaps", () => {
  it("defines google.maps.importLibrary before the Google script has loaded", () => {
    void loadMaps("k");
    expect(typeof maps().importLibrary).toBe("function");
  });

  it("injects one script naming maps, geometry, marker, with the key url-encoded and a callback", async () => {
    const p = loadMaps("k&1");
    await Promise.resolve();
    expect(scripts).toHaveLength(1);
    const q = new URL(scripts[0].src).searchParams;
    expect(q.get("key")).toBe("k&1");
    expect(q.get("callback")).toBe("google.maps.__ib__");
    expect(q.get("libraries")?.split(",").sort()).toEqual(["geometry", "maps", "marker"]);
    expect(q.get("loading")).toBeNull();
    const imported: string[] = [];
    googleLoads((n) => (imported.push(n), Promise.resolve({})));
    await p;
    expect(imported.sort()).toEqual(["geometry", "maps", "marker"]);
  });

  it("loads the script once", () => {
    expect(loadMaps("k")).toBe(loadMaps("k"));
  });

  it("reuses an existing google.maps.importLibrary instead of adding a script", async () => {
    const existing = vi.fn().mockResolvedValue({});
    win.google = { maps: { importLibrary: existing } };
    await loadMaps("k");
    expect(scripts).toHaveLength(0);
    expect(existing).toHaveBeenCalledTimes(3);
  });

  it("rejects with a useful message when a library fails, then allows a retry", async () => {
    const p = loadMaps("k");
    await Promise.resolve();
    googleLoads(() => Promise.reject(new Error("nope")));
    await expect(p).rejects.toThrow("Couldn't load Google Maps libraries: nope");
    const retry = loadMaps("k");
    retry.catch(() => {});
    expect(retry).not.toBe(p);
  });

  it("rejects when the script can't be fetched, then a retry injects again", async () => {
    const p = loadMaps("k");
    await Promise.resolve();
    scripts[0].onerror!();
    await expect(p).rejects.toThrow(/Couldn't reach Google Maps/);
    void loadMaps("k");
    await Promise.resolve();
    expect(scripts).toHaveLength(2);
  });

  it("reports an auth failure to listeners and rejects", async () => {
    const cb = vi.fn();
    const off = onMapsAuthFailure(cb);
    const p = loadMaps("k");
    (win.gm_authFailure as () => void)();
    await expect(p).rejects.toThrow(/rejected the Maps key/);
    expect(cb).toHaveBeenCalledOnce();
    off();
  });
});
