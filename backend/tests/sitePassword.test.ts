import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import { sitePassword } from "../src/sitePassword";

// Runs a small server behind the password and passes its address to the test
async function withSite(password: string | undefined, run: (url: string) => Promise<void>) {
  const app = express();
  app.use(sitePassword(password));
  app.get("/", (req, res) => void res.send("the app"));
  app.get("/api/claims", (req, res) => void res.json({ count: 0 }));
  const server = app.listen(0);
  try {
    await run(`http://localhost:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const page = { headers: { Accept: "text/html" } };

const logIn = (url: string, password: string, headers: Record<string, string> = {}) =>
  fetch(`${url}/login`, {
    method: "POST",
    body: new URLSearchParams({ password }),
    headers,
    redirect: "manual",
  });

const cookieFrom = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];

const openWith = (url: string, cookie: string) =>
  fetch(`${url}/api/claims`, { headers: { Cookie: cookie } });

test("no password set: everything is open", async () => {
  for (const unset of [undefined, "", "  "]) {
    await withSite(unset, async (url) => {
      assert.equal(await (await fetch(url, page)).text(), "the app");
      assert.equal((await fetch(`${url}/api/claims`)).status, 200);
    });
  }
});

test("a visitor who isn't signed in gets the login page, not the browser's login box", async () => {
  await withSite("secret", async (url) => {
    const res = await fetch(url, page);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("www-authenticate"), null);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.match(html, /<form method="post" action="\/login">/);
    assert.doesNotMatch(html, /the app/);
  });
});

test("the API answers 401 with a message when not signed in", async () => {
  await withSite("secret", async (url) => {
    // Asking for HTML doesn't turn an API call into the login page
    for (const path of ["/api/claims", "/API/claims"]) {
      const res = await fetch(`${url}${path}`, page);
      assert.equal(res.status, 401);
      assert.match(((await res.json()) as { error: string }).error, /signed out/);
    }
  });
});

test("the right password signs in, even with a space pasted around it", async () => {
  await withSite("secret", async (url) => {
    for (const typed of ["secret", " secret "]) {
      const res = await logIn(url, typed);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/");
      assert.equal((await openWith(url, cookieFrom(res))).status, 200);
    }
  });
});

test("a wrong or missing password is refused", async () => {
  await withSite("secret", async (url) => {
    for (const typed of ["nope", "", "Secret"]) {
      const res = await logIn(url, typed);
      assert.equal(res.status, 403);
      assert.equal(res.headers.get("set-cookie"), null);
      assert.match(await res.text(), /isn't right/);
    }
    assert.equal((await fetch(`${url}/login`, { method: "POST" })).status, 403);
  });
});

test("the cookie is HttpOnly and SameSite, and Secure over HTTPS", async () => {
  await withSite("secret", async (url) => {
    const http = (await logIn(url, "secret")).headers.get("set-cookie") ?? "";
    assert.match(http, /HttpOnly/);
    assert.match(http, /SameSite=Lax/);
    assert.doesNotMatch(http, /Secure/);
    const https = await logIn(url, "secret", { "X-Forwarded-Proto": "https" });
    assert.match(https.headers.get("set-cookie") ?? "", /Secure/);
  });
});

test("changed, made-up and expired cookies are refused", async (t) => {
  await withSite("secret", async (url) => {
    const cookie = cookieFrom(await logIn(url, "secret"));
    const [expiry, signature] = cookie.slice("site_session=".length).split(".");
    for (const bad of [
      `site_session=${Number(expiry) + 1}.${signature}`,
      `site_session=${expiry}.${"0".repeat(64)}`,
      `site_session=${expiry}`,
      `site_session=${expiry}.${signature}.x`,
      "site_session=",
    ]) {
      assert.equal((await openWith(url, bad)).status, 401, bad);
    }
    assert.equal((await openWith(url, cookie)).status, 200);

    t.mock.method(Date, "now", () => Number(expiry) + 1);
    assert.equal((await openWith(url, cookie)).status, 401);
  });
});

test("changing the password signs everyone out", async () => {
  let cookie = "";
  await withSite("old", async (url) => {
    cookie = cookieFrom(await logIn(url, "old"));
  });
  await withSite("new", async (url) => {
    assert.equal((await openWith(url, cookie)).status, 401);
  });
});
