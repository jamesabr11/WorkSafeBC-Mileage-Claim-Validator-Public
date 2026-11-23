// One shared password for the hosted demo, so only people we give it to can use
// the site (and the Google APIs it pays for). Uses the browser's built-in login
// box (HTTP Basic auth): any username, this password. Not a user login system.

import { createHash, timingSafeEqual } from "crypto";
import type { RequestHandler } from "express";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function sitePassword(password: string | undefined): RequestHandler {
  const expected = password?.trim();
  if (!expected) return (req, res, next) => next(); // not set: no password

  const expectedDigest = digest(expected);

  return (req, res, next) => {
    const header = req.headers.authorization ?? "";
    if (header.startsWith("Basic ")) {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
      const given = decoded.slice(decoded.indexOf(":") + 1); // ignore the username
      // Compare fixed-length digests so the check takes the same time either way
      if (timingSafeEqual(digest(given), expectedDigest)) {
        next();
        return;
      }
    }
    res.set("WWW-Authenticate", 'Basic realm="Mileage Claim Validator", charset="UTF-8"');
    res.status(401).send("Password required.");
  };
}
