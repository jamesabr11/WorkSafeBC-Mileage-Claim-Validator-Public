// One shared password for the hosted demo, so only people we give it to can use
// the site (and the Google APIs it pays for). Not a user login system.
//
// Uses a normal login page and a cookie, not the browser's built-in login box
// (HTTP Basic auth): some managed work computers block that box, and the visitor
// then has nowhere to type the password.

import { createHash, createHmac, timingSafeEqual } from "crypto";
import express, { Router, type Request, type Response } from "express";

const COOKIE_NAME = "site_session";
const SESSION_DAYS = 7;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const digest = (value: string) => createHash("sha256").update(value).digest();

// Compares fixed-length digests, so the check takes the same time either way
const sameText = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function sitePassword(password: string | undefined): Router {
  const router = Router();
  const expected = password?.trim();
  if (!expected) return router; // not set: no password

  // The cookie is "<expiry>.<signature>". The signing key comes from the password,
  // so it needs no storage, works on every Cloud Run instance, and changing the
  // password signs everyone out.
  const key = digest(`site-session:${expected}`);
  const sign = (expiry: string) => createHmac("sha256", key).update(expiry).digest("hex");

  const signedIn = (req: Request) =>
    cookieValues(req, COOKIE_NAME).some((value) => {
      const [expiry, signature, ...rest] = value.split(".");
      return (
        rest.length === 0 &&
        /^\d+$/.test(expiry) &&
        signature !== undefined &&
        sameText(signature, sign(expiry)) &&
        Number(expiry) > Date.now()
      );
    });

  router.post("/login", express.urlencoded({ extended: false, limit: "2kb" }), (req, res) => {
    const given: unknown = req.body?.password;
    // Trimmed because pasted passwords often pick up a space
    if (typeof given !== "string" || !sameText(given.trim(), expected)) {
      sendLoginPage(res, 403, "That password isn't right. Please try again.");
      return;
    }
    const expiry = String(Date.now() + SESSION_MS);
    res.cookie(COOKIE_NAME, `${expiry}.${sign(expiry)}`, {
      maxAge: SESSION_MS,
      httpOnly: true, // page scripts can't read it
      sameSite: "lax", // not sent with requests made by other sites
      secure: isHttps(req), // Cloud Run is always HTTPS; a local test run isn't
    });
    res.redirect(303, "/");
  });

  router.get("/login", (req, res) => {
    if (signedIn(req)) res.redirect(303, "/");
    else sendLoginPage(res, 200);
  });

  router.use((req, res, next) => {
    if (signedIn(req)) {
      next();
      return;
    }
    const wantsPage =
      req.method === "GET" &&
      !/^\/api(\/|$)/i.test(req.path) &&
      (req.headers.accept ?? "").includes("text/html");
    if (wantsPage) {
      sendLoginPage(res, 200);
      return;
    }
    res.set("Cache-Control", "no-store");
    // The form shows this message if the session runs out while the page is open
    res.status(401).json({
      error: "You've been signed out. Reload the page and enter the site password again.",
    });
  });

  return router;
}

// Cloud Run handles HTTPS in front of the app and reports it in this header
function isHttps(req: Request): boolean {
  return req.secure || req.headers["x-forwarded-proto"] === "https";
}

function cookieValues(req: Request, name: string): string[] {
  return (req.headers.cookie ?? "")
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${name}=`))
    .map((pair) => pair.slice(name.length + 1));
}

// Self-contained: the app's own files are behind the password, and an outside
// stylesheet could be blocked on the same computers this page is meant to help.
// `error` is only ever one of the fixed messages above, never visitor input.
function sendLoginPage(res: Response, status: number, error?: string) {
  res.set("Cache-Control", "no-store");
  res.status(status).type("html").send(`<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex">
<title>WorkSafeBC Mileage Claim Validator</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    padding: 16px; background: #f4f6f8; color: #222; font: 16px/1.5 "Segoe UI", Arial, sans-serif; }
  main { width: 100%; max-width: 400px; padding: 32px; background: #fff; border: 1px solid #d5dbe1;
    border-radius: 6px; }
  h1 { margin: 0 0 8px; font-size: 22px; line-height: 1.3; }
  p { margin: 0 0 20px; }
  label { display: block; margin-bottom: 6px; font-weight: 600; }
  input { width: 100%; padding: 10px; font: inherit; color: inherit; background: #fff;
    border: 1px solid #767676; border-radius: 4px; }
  button { width: 100%; margin-top: 16px; padding: 10px; font: inherit; font-weight: 600; color: #fff;
    background: #0069aa; border: 0; border-radius: 4px; cursor: pointer; }
  button:hover { background: #00558a; }
  input:focus-visible, button:focus-visible { outline: 3px solid #7db8de; outline-offset: 1px; }
  .error { margin: 8px 0 0; color: #b00020; }
</style>
</head>
<body>
<main>
  <h1>WorkSafeBC Mileage Claim Validator</h1>
  <p>Enter the password you were given to open the demo.</p>
  <form method="post" action="/login">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus${
      error ? ' aria-invalid="true" aria-describedby="error"' : ""
    }>
    ${error ? `<p class="error" id="error" role="alert">${error}</p>` : ""}
    <button type="submit">Continue</button>
  </form>
</main>
</body>
</html>
`);
}
