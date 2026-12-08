import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  createSession,
  isSuperAdmin,
  requireSameOrigin,
  sessionCookie,
  sessionUser,
} from "../src/auth/session";

test("session signatures and fixed user identity control administrator access", () => {
  process.env.AUTH_SECRET = randomBytes(32).toString("hex");
  process.env.SUPER_ADMIN_USER_ID = "admin";
  const token = createSession("admin");
  assert.equal(sessionUser(`${sessionCookie}=${token}`), "admin");
  assert.equal(isSuperAdmin("ordinary"), false);
  assert.equal(isSuperAdmin(null), false);
  assert.equal(sessionUser(`${sessionCookie}=${token}x`), null);
});

test("origin checks use the public host and reject a cross-site request", () => {
  assert.doesNotThrow(() =>
    requireSameOrigin(
      new Request("http://localhost:3000/api/session", {
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
      }),
    ),
  );
  assert.throws(
    () =>
      requireSameOrigin(
        new Request("http://localhost:3000/api/session", {
          headers: {
            host: "127.0.0.1:3000",
            origin: "https://another.example",
          },
        }),
      ),
    /来源/,
  );
});
