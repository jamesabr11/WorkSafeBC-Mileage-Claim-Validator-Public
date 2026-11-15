let loader: Promise<void> | null = null;
const authListeners = new Set<() => void>();

// Google reports a bad/restricted key or disabled API here, usually after the
// script has already loaded, so listeners get told too.
export function onMapsAuthFailure(cb: () => void): () => void {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

export function resetMapsLoader() {
  loader = null;
}

const fail = (reject: (e: Error) => void, message: string) => {
  loader = null; // let the next attempt retry
  reject(new Error(message));
};

type MapsNs = Record<string, unknown> & {
  importLibrary?: (name: string, ...rest: unknown[]) => Promise<unknown>;
};

// Google's "inline bootstrap loader" (developers.google.com/maps/documentation/javascript/load-maps-js-api),
// written out readably. A plain <script src=...&loading=async> does NOT define
// google.maps.importLibrary; this stub does. The first importLibrary call injects the
// real script (with every library requested so far), and Google's `callback` tells us
// when it's ready. The real API then replaces this stub.
// If google.maps.importLibrary already exists (real API, or an earlier bootstrap), reuse it.
function installBootstrap(key: string, onScriptError: (message: string) => void) {
  const g = ((window as unknown as { google?: { maps?: MapsNs } }).google ??= {});
  const maps: MapsNs = (g.maps ??= {});
  if (maps.importLibrary) return;

  const libraries = new Set<string>();
  let injected: Promise<void> | null = null;
  const inject = () =>
    (injected ??= new Promise<void>((resolve, reject) => {
      // Wait a tick so every importLibrary call in this batch is in `libraries` first.
      void Promise.resolve().then(() => {
        const params = new URLSearchParams({
          key,
          v: "weekly",
          libraries: [...libraries].join(","),
          callback: "google.maps.__ib__",
        });
        maps.__ib__ = resolve;
        const s = document.createElement("script");
        s.src = `https://maps.googleapis.com/maps/api/js?${params}`;
        s.async = true;
        s.onerror = () => {
          injected = null; // a retry can inject again
          const message = "Couldn't reach Google Maps (network or ad blocker).";
          onScriptError(message);
          reject(new Error(message));
        };
        document.head.append(s);
      });
    }));

  maps.importLibrary = (name, ...rest) => {
    libraries.add(name);
    return inject().then(() => maps.importLibrary!(name, ...rest)); // now Google's real one
  };
}

// Loads the Maps JS API once and resolves when maps, geometry and marker are ready.
export function loadMaps(key: string): Promise<void> {
  loader ??= new Promise<void>((resolve, reject) => {
    (window as unknown as { gm_authFailure: () => void }).gm_authFailure = () => {
      authListeners.forEach((cb) => cb());
      fail(reject, "Google rejected the Maps key (check the key, its referrer restriction, and that Maps JavaScript API is enabled).");
    };
    installBootstrap(key, (m) => fail(reject, m));
    Promise.all(["maps", "geometry", "marker"].map((lib) => google.maps.importLibrary(lib))).then(
      () => resolve(),
      (e: Error) => fail(reject, e.message.startsWith("Couldn't reach") ? e.message : `Couldn't load Google Maps libraries: ${e.message}`),
    );
  });
  return loader;
}
