/**
 * MSW handlers: a small in-memory fake of every backend endpoint.
 * Responses use the same shapes and error codes as the real API, typed from
 * the generated schema so they cannot drift silently.
 * Tests seed state with the helpers below and override single handlers with
 * server.use(...) for error cases.
 */
import { http, HttpResponse, type RequestHandler } from "msw";

import type { Pattern, PatternPage, User } from "../api/client";

interface StoredUser extends User {
  password: string;
}

interface FakeState {
  users: StoredUser[];
  patterns: (Pattern & { ownerId: number })[];
  signedInUserId: number | null;
  nextId: number;
}

export const fake: FakeState = { users: [], patterns: [], signedInUserId: null, nextId: 1 };

export function resetFake(): void {
  fake.users = [];
  fake.patterns = [];
  fake.signedInUserId = null;
  fake.nextId = 1;
}

export const TEST_PASSWORD = "knit2purl2!";

export function seedUser(options: { signedIn?: boolean; username?: string } = {}): User {
  const username = options.username ?? "sarah_sews";
  const user: StoredUser = {
    id: fake.nextId++,
    username,
    email: `${username}@example.com`,
    password: TEST_PASSWORD,
    created_at: "2026-10-01T12:00:00Z",
  };
  fake.users.push(user);
  if (options.signedIn ?? true) fake.signedInUserId = user.id;
  return user;
}

export function seedPatterns(count: number, ownerId: number): void {
  for (let i = 1; i <= count; i++) {
    fake.patterns.push({
      id: fake.nextId++,
      ownerId,
      title: `Pattern ${String(i)}`,
      designer: i % 2 === 0 ? null : "Elliott Makes",
      file_size_bytes: 2_124_237,
      original_filename: `pattern-${String(i)}.pdf`,
      created_at: new Date(Date.UTC(2026, 0, i)).toISOString(),
    });
  }
}

/** The fake PDF module never parses these bytes; they only need to arrive. */
const FAKE_PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n%fake\n");

export const error = (status: number, code: string, detail: string) =>
  HttpResponse.json({ code, detail }, { status });

const notSignedIn = () => error(401, "not_authenticated", "You are not signed in.");

function publicUser(user: StoredUser): User {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    created_at: user.created_at,
  };
}

function publicPattern(pattern: Pattern & { ownerId: number }): Pattern {
  return {
    id: pattern.id,
    title: pattern.title,
    designer: pattern.designer,
    file_size_bytes: pattern.file_size_bytes,
    original_filename: pattern.original_filename,
    created_at: pattern.created_at,
  };
}

function currentUser(): StoredUser | undefined {
  return fake.users.find((u) => u.id === fake.signedInUserId);
}

const API = "*/api/v1";

export const handlers: RequestHandler[] = [
  http.get(`${API}/health`, () => HttpResponse.json({ status: "ok", database: "ok" })),

  http.get(`${API}/users/me`, () => {
    const user = currentUser();
    return user ? HttpResponse.json(publicUser(user)) : notSignedIn();
  }),

  http.post(`${API}/users`, async ({ request }) => {
    const body = (await request.json()) as { username: string; email: string; password: string };
    if (fake.users.some((u) => u.username.toLowerCase() === body.username.toLowerCase())) {
      return error(409, "username_taken", `The username '${body.username}' is already taken.`);
    }
    if (fake.users.some((u) => u.email === body.email.toLowerCase())) {
      return error(409, "email_taken", "An account with that email already exists.");
    }
    const user: StoredUser = {
      id: fake.nextId++,
      username: body.username,
      email: body.email.toLowerCase(),
      password: body.password,
      created_at: new Date().toISOString(),
    };
    fake.users.push(user);
    fake.signedInUserId = user.id;
    return HttpResponse.json(publicUser(user), {
      status: 201,
      headers: { Location: "/api/v1/users/me" },
    });
  }),

  http.post(`${API}/sessions`, async ({ request }) => {
    const body = (await request.json()) as { identifier: string; password: string };
    const id = body.identifier.toLowerCase();
    const user = fake.users.find((u) =>
      id.includes("@") ? u.email === id : u.username.toLowerCase() === id,
    );
    if (!user || user.password !== body.password) {
      return error(401, "invalid_credentials", "Username, email, or password is incorrect.");
    }
    fake.signedInUserId = user.id;
    return HttpResponse.json(publicUser(user), {
      status: 201,
      headers: { Location: "/api/v1/sessions/current" },
    });
  }),

  http.get(`${API}/sessions/current`, () => {
    const user = currentUser();
    return user
      ? HttpResponse.json({ created_at: "2026-10-05T12:00:00Z", user: publicUser(user) })
      : notSignedIn();
  }),

  http.delete(`${API}/sessions/current`, () => {
    fake.signedInUserId = null;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/patterns`, ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const mine = fake.patterns
      .filter((p) => p.ownerId === user.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
    const body: PatternPage = {
      items: mine.slice((page - 1) * pageSize, page * pageSize).map(publicPattern),
      total: mine.length,
      page,
      page_size: pageSize,
    };
    return HttpResponse.json(body);
  }),

  http.post(`${API}/patterns`, async ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const form = await request.formData();
    const title = form.get("title") as string;
    const file = form.get("file") as File;
    if (fake.patterns.some((p) => p.ownerId === user.id && p.title === title)) {
      return error(
        409,
        "duplicate_title",
        `You already have a pattern called '${title}'. Choose a different title.`,
      );
    }
    const designer = form.get("designer");
    const pattern = {
      id: fake.nextId++,
      ownerId: user.id,
      title,
      designer: typeof designer === "string" && designer ? designer : null,
      file_size_bytes: file.size,
      original_filename: file.name,
      created_at: new Date().toISOString(),
    };
    fake.patterns.push(pattern);
    return HttpResponse.json(publicPattern(pattern), {
      status: 201,
      headers: { Location: `/api/v1/patterns/${String(pattern.id)}` },
    });
  }),

  http.get(`${API}/patterns/:id/file`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = fake.patterns.find((p) => p.id === Number(params.id) && p.ownerId === user.id);
    if (!pattern) {
      return error(404, "pattern_not_found", `Pattern ${String(params.id)} does not exist.`);
    }
    return new HttpResponse(FAKE_PDF_BYTES, { headers: { "Content-Type": "application/pdf" } });
  }),

  http.get(`${API}/patterns/:id`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = fake.patterns.find((p) => p.id === Number(params.id) && p.ownerId === user.id);
    if (!pattern) {
      return error(404, "pattern_not_found", `Pattern ${String(params.id)} does not exist.`);
    }
    return HttpResponse.json(publicPattern(pattern));
  }),
];
