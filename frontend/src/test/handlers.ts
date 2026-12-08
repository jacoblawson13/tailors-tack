/**
 * MSW handlers: a small in-memory fake of every backend endpoint.
 * Responses use the same shapes and error codes as the real API, typed from
 * the generated schema so they cannot drift silently.
 * Tests seed state with the helpers below and override single handlers with
 * server.use(...) for error cases.
 */
import { http, HttpResponse, type RequestHandler } from "msw";
import { folderCover } from "../lib/folderCover";
import type { PatternKind } from "../lib/patternKind";

import type {
  ChecklistStep,
  Clip,
  ClipCreate,
  FiledPattern,
  Note,
  OwnProject,
  ProjectPhoto,
  Pattern,
  PatternFolder,
  PatternPage,
  Project,
  Stroke,
  StrokeCreate,
  User,
  WhiteboardItem,
} from "../api/client";

interface StoredUser extends User {
  password: string;
}

/** A project as stored: the counts in `OwnProject` are worked out on every read. */
type StoredProject = Omit<
  OwnProject,
  | "pattern_count"
  | "purge_at"
  | "steps_done"
  | "steps_total"
  | "is_complete"
  | "completed_on"
  | "sale_price_cents"
> & {
  completed_on?: string | null;
  sale_price_cents?: number | null;
  ownerId: number;
  legacyFabricPending?: string | null;
};
type StoredFiled = FiledPattern & { active: boolean };
/** A checklist step as stored; `done` is worked out from `done_at` on every read. */
type StoredStep = Omit<ChecklistStep, "done"> & { removed: boolean };

/** What a new project starts with, as in the backend's checklist service. */
export const STARTER_STEPS = [
  "Wash and dry the fabric",
  "Print and tape the pattern",
  "Trace or cut my size",
  "Make a test version",
  "Adjust the fit",
  "Cut the fabric",
  "Sew",
  "Finish seams and hem",
  "Press",
];

interface FakeState {
  users: StoredUser[];
  patterns: (Pattern & { ownerId: number })[];
  clips: (Clip & { isDeleted: boolean })[];
  notes: (Note & { isDeleted: boolean })[];
  projects: Project[];
  /** Her projects on their own (backlog item 7 as changed on 2026-10-28). */
  ownProjects: StoredProject[];
  /** Patterns filed under those projects. */
  filed: StoredFiled[];
  /** The steps on her projects' checklists. */
  steps: StoredStep[];
  /** Photos of finished makes (Sprint 5 feature 2). */
  projectPhotos: ProjectPhoto[];
  strokes: (Stroke & { isDeleted: boolean })[];
  /** Saved clip spots on each pattern's one whiteboard, keyed by pattern id. */
  boardItems: Map<number, WhiteboardItem[]>;
  /** Her pattern folders ("Fall Dress"); a file's `group_id` says which it is in. */
  folders: { id: number; ownerId: number; name: string; created_at: string }[];
  signedInUserId: number | null;
  nextId: number;
}

export const fake: FakeState = {
  users: [],
  patterns: [],
  clips: [],
  notes: [],
  projects: [],
  ownProjects: [],
  filed: [],
  steps: [],
  projectPhotos: [],
  strokes: [],
  boardItems: new Map(),
  folders: [],
  signedInUserId: null,
  nextId: 1,
};

export function resetFake(): void {
  fake.users = [];
  fake.patterns = [];
  fake.clips = [];
  fake.notes = [];
  fake.projects = [];
  fake.ownProjects = [];
  fake.filed = [];
  fake.steps = [];
  fake.projectPhotos = [];
  fake.strokes = [];
  fake.boardItems = new Map();
  fake.folders = [];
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
      designer_tags: [],
      kind: "pattern",
      kind_name: null,
      file_size_bytes: 2_124_237,
      original_filename: `pattern-${String(i)}.pdf`,
      last_viewed_page: null,
      available_offline: false,
      created_at: new Date(Date.UTC(2026, 0, i)).toISOString(),
      deleted_at: null,
      purge_at: null,
    });
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The team rule, as on the real API: 30 days in Recently Deleted. */
const RECENTLY_DELETED_MS = 30 * DAY_MS;

/** Make a pattern folder holding these files. Returns its id. */
export function seedFolder(ownerId: number, name: string, patternIds: number[]): number {
  const folder = {
    id: fake.nextId++,
    ownerId,
    name,
    created_at: new Date(Date.UTC(2026, 11, 1, 12, fake.nextId)).toISOString(),
  };
  fake.folders.push(folder);
  for (const pattern of fake.patterns) {
    if (patternIds.includes(pattern.id)) pattern.group_id = folder.id;
  }
  return folder.id;
}

/** Put a pattern in Recently Deleted, as if she deleted it `daysAgo` days ago. Returns it. */
export function seedDeletedPattern(
  ownerId: number,
  title: string,
  daysAgo = 0,
): Pattern & { ownerId: number } {
  const deletedAt = Date.now() - daysAgo * DAY_MS;
  const pattern = {
    id: fake.nextId++,
    ownerId,
    title,
    designer: "Elliott Makes",
    designer_tags: [],
    kind: "pattern" as const,
    kind_name: null,
    file_size_bytes: 2_124_237,
    original_filename: "deleted.pdf",
    last_viewed_page: null,
    available_offline: false,
    created_at: "2026-09-01T12:00:00.000Z",
    deleted_at: new Date(deletedAt).toISOString(),
    purge_at: new Date(deletedAt + RECENTLY_DELETED_MS).toISOString(),
  };
  fake.patterns.push(pattern);
  return pattern;
}

/** Add a clip to a pattern. Returns it. */
export function seedClip(patternId: number, changes: Partial<Clip> = {}): Clip {
  const clip = {
    id: fake.nextId++,
    pattern_id: patternId,
    project_id: null,
    tags: [],
    page_number: 1,
    x: 0.1,
    y: 0.2,
    width: 0.5,
    height: 0.25,
    title: null,
    description: "",
    strokes_snapshot: [],
    created_at: new Date(Date.UTC(2026, 9, 1, 12, fake.nextId)).toISOString(),
    ...changes,
    isDeleted: false,
  };
  fake.clips.push(clip);
  return publicClip(clip);
}

/** Add a note to a page of a pattern. Returns it. */
export function seedNote(patternId: number, changes: Partial<Note> = {}): Note {
  const note = {
    id: fake.nextId++,
    pattern_id: patternId,
    tags: [],
    project_id: null,
    origin_project_name:
      changes.origin_project_name ??
      (changes.project_id == null
        ? null
        : (fake.projects.find((project) => project.id === changes.project_id)?.name ?? null)),
    page_number: 1,
    body: "Ease the sleeve cap",
    created_at: new Date(Date.UTC(2026, 9, 1, 12, fake.nextId)).toISOString(),
    ...changes,
    isDeleted: false,
  };
  fake.notes.push(note);
  return publicNote(note);
}

function publicNote(note: Note & { isDeleted: boolean }): Note {
  return {
    id: note.id,
    pattern_id: note.pattern_id,
    project_id: note.project_id,
    origin_project_name: note.origin_project_name,
    page_number: note.page_number,
    body: note.body,
    created_at: note.created_at,
  };
}

/** Add a project (one time she made the pattern). Returns it. */
export function seedProject(patternId: number, changes: Partial<Project> = {}): Project {
  const project: Project = {
    id: fake.nextId++,
    pattern_id: patternId,
    name: "Linen dress",
    size: "12",
    material_notes: "",
    materials: [],
    created_at: new Date(Date.UTC(2026, 9, 1, 12, fake.nextId)).toISOString(),
    ...changes,
  };
  fake.projects.push(project);
  return project;
}

/** Add one of her projects on its own, with no patterns yet. Returns it. */
export function seedOwnProject(
  ownerId: number,
  changes: Partial<
    Omit<OwnProject, "pattern_count" | "purge_at" | "steps_done" | "steps_total" | "is_complete">
  > = {},
): OwnProject {
  const project: StoredProject = {
    id: fake.nextId++,
    ownerId,
    name: "Summer outfit",
    available_offline: false,
    deleted_at: null,
    created_at: new Date(Date.UTC(2026, 9, 1, 12, fake.nextId)).toISOString(),
    ...changes,
  };
  fake.ownProjects.push(project);
  return publicOwnProject(project);
}

/** File a pattern under one of her projects. Returns the filing. */
export function seedFiled(projectId: number, patternId: number, size: string | null = null) {
  const pattern = fake.patterns.find((p) => p.id === patternId);
  const filed: StoredFiled = {
    active: true,
    material_notes: "",
    materials: [],
    project_id: projectId,
    pattern_id: patternId,
    pattern_title: pattern?.title ?? "Untitled",
    pattern_kind: pattern?.kind ?? "pattern",
    pattern_kind_name: pattern?.kind_name ?? null,
    size,
    created_at: new Date(Date.UTC(2026, 9, 2, 12, fake.nextId++)).toISOString(),
  };
  fake.filed.push(filed);
  return filed;
}

/** Add a line drawn on a page of a pattern. Returns it. */
export function seedStroke(patternId: number, changes: Partial<Stroke> = {}): Stroke {
  const stroke = {
    id: fake.nextId++,
    pattern_id: patternId,
    tags: [],
    page_number: 1,
    points: [
      [0.1, 0.1],
      [0.2, 0.2],
    ],
    color: "#d81b60",
    width: 0.004,
    created_at: new Date(Date.UTC(2026, 9, 1, 12, fake.nextId)).toISOString(),
    ...changes,
    isDeleted: false,
  };
  fake.strokes.push(stroke);
  return publicStroke(stroke);
}

function publicStroke(stroke: Stroke & { isDeleted: boolean }): Stroke {
  return {
    id: stroke.id,
    pattern_id: stroke.pattern_id,
    page_number: stroke.page_number,
    points: stroke.points,
    color: stroke.color,
    width: stroke.width,
    created_at: stroke.created_at,
  };
}

/** Lines the fake would show, newest last, for asserting what was saved. */
export const liveStrokes = (patternId: number) =>
  fake.strokes.filter((s) => s.pattern_id === patternId && !s.isDeleted);

/**
 * Every pattern has one whiteboard, as on the real API. Its id is derived from the
 * pattern's so seeding boards never shifts the ids tests rely on.
 */
export const boardIdFor = (patternId: number) => 1000 + patternId;

/**
 * Add a clip that she has already put on the board. Each one starts 500 pixels to
 * the right of the last, so none overlap. Returns the clip.
 */
export function seedClipOnBoard(patternId: number, changes: Partial<Clip> = {}): Clip {
  const clip = seedClip(patternId, changes);
  seedBoardItem(patternId, clip.id, 500 * (fake.boardItems.get(patternId) ?? []).length, 0);
  return clip;
}

/** Save a spot for a clip on its pattern's whiteboard, as if she had moved it there. */
export function seedBoardItem(
  patternId: number,
  clipId: number,
  x: number,
  y: number,
  width: number | null = null,
): void {
  const items = fake.boardItems.get(patternId) ?? [];
  items.push({
    clip_id: clipId,
    x,
    y,
    width,
    moved_at: new Date(Date.UTC(2026, 9, 2, 0, items.length)).toISOString(),
  });
  fake.boardItems.set(patternId, items);
}

function publicClip(clip: Clip & { isDeleted: boolean }): Clip {
  return {
    id: clip.id,
    pattern_id: clip.pattern_id,
    project_id: clip.project_id,
    page_number: clip.page_number,
    x: clip.x,
    y: clip.y,
    width: clip.width,
    height: clip.height,
    title: clip.title,
    description: clip.description,
    tags: clip.tags,
    strokes_snapshot: clip.strokes_snapshot,
    created_at: clip.created_at,
  };
}

/** As the API does: copy the lines on the page that cross the box, half a pen on every side. */
function snapshotLines(patternId: number, box: ClipCreate): Clip["strokes_snapshot"] {
  return liveStrokes(patternId)
    .filter((stroke) => stroke.page_number === box.page_number)
    .filter((stroke) => {
      const reach = stroke.width / 2;
      const xs = stroke.points.map(([x = 0]) => x);
      const ys = stroke.points.map(([, y = 0]) => y);
      return (
        Math.min(...xs) - reach < box.x + box.width &&
        Math.max(...xs) + reach > box.x &&
        Math.min(...ys) - reach < box.y + box.height &&
        Math.max(...ys) + reach > box.y
      );
    })
    .map(({ points, color, width }) => ({ points, color, width }));
}

/** The fake PDF module never parses these bytes; they only need to arrive. */
const FAKE_PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n%fake\n");

/** Add steps to a project's checklist, in order. Returns them. */
export function seedSteps(
  projectId: number,
  steps: (string | { text: string; done: boolean })[],
): ChecklistStep[] {
  const start = liveSteps(projectId).length;
  return steps.map((entry, index) => {
    const { text, done } = typeof entry === "string" ? { text: entry, done: false } : entry;
    const step: StoredStep = {
      id: fake.nextId++,
      project_id: projectId,
      text,
      position: start + index + 1,
      done_at: done ? "2026-11-01T12:00:00Z" : null,
      created_at: new Date(Date.UTC(2026, 9, 1, 12, fake.nextId)).toISOString(),
      removed: false,
    };
    fake.steps.push(step);
    return publicStep(step);
  });
}

/** A project's current steps, in checklist order. */
export const liveSteps = (projectId: number) =>
  fake.steps
    .filter((s) => s.project_id === projectId && !s.removed)
    .sort((a, b) => a.position - b.position);

function publicStep(step: StoredStep): ChecklistStep {
  return {
    id: step.id,
    project_id: step.project_id,
    text: step.text,
    position: step.position,
    done: step.done_at !== null,
    done_at: step.done_at,
    created_at: step.created_at,
  };
}

function renumber(projectId: number, order: StoredStep[] = liveSteps(projectId)) {
  order.forEach((step, index) => {
    step.position = index + 1;
  });
}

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

function publicOwnProject(project: StoredProject): OwnProject {
  const owner = fake.users.find((u) => u.id === project.ownerId);
  return {
    id: project.id,
    name: project.name,
    pattern_count: fake.filed.filter(
      (f) => f.active && f.project_id === project.id && owner && ownPattern(owner, f.pattern_id),
    ).length,
    steps_done: liveSteps(project.id).filter((s) => s.done_at !== null).length,
    steps_total: liveSteps(project.id).length,
    available_offline: project.available_offline,
    is_complete: (project.completed_on ?? null) !== null,
    completed_on: project.completed_on ?? null,
    sale_price_cents: project.sale_price_cents ?? null,
    created_at: project.created_at,
    deleted_at: project.deleted_at,
    purge_at:
      project.deleted_at === null
        ? null
        : new Date(Date.parse(project.deleted_at) + RECENTLY_DELETED_MS).toISOString(),
  };
}

function pageOf<T>(request: Request, all: T[]) {
  const url = new URL(request.url);
  const page = Number(url.searchParams.get("page") ?? "1");
  const pageSize = Number(url.searchParams.get("page_size") ?? "25");
  return {
    items: all.slice((page - 1) * pageSize, page * pageSize),
    total: all.length,
    page,
    page_size: pageSize,
  };
}

const byProjectName = (a: StoredProject, b: StoredProject) =>
  a.name.localeCompare(b.name) || a.id - b.id;

/** One of her projects, unless it is in Recently Deleted. */
function myProject(user: StoredUser, id: unknown) {
  return fake.ownProjects.find(
    (p) => p.id === Number(id) && p.ownerId === user.id && p.deleted_at === null,
  );
}

function publicPattern(pattern: Pattern & { ownerId: number }): Pattern {
  return {
    id: pattern.id,
    title: pattern.title,
    designer: pattern.designer,
    designer_tags: pattern.designer_tags,
    kind: pattern.kind,
    kind_name: pattern.kind_name,
    file_size_bytes: pattern.file_size_bytes,
    file_revision: pattern.file_revision ?? `revision-${String(pattern.id)}`,
    original_filename: pattern.original_filename,
    last_viewed_page: pattern.last_viewed_page,
    available_offline: pattern.available_offline,
    group_id: pattern.group_id ?? null,
    group_name: folderName(pattern.group_id),
    created_at: pattern.created_at,
    deleted_at: pattern.deleted_at,
    purge_at: pattern.purge_at,
  };
}

function folderName(id: number | null | undefined): string | null {
  return fake.folders.find((f) => f.id === id)?.name ?? null;
}

/** A filing as the API reads it, with the folder its file is in now. */
function publicFiled(filed: StoredFiled): FiledPattern {
  const pattern = fake.patterns.find((p) => p.id === filed.pattern_id);
  return {
    ...filed,
    pattern_group_id: pattern?.group_id ?? null,
    pattern_group_name: folderName(pattern?.group_id),
  };
}

/** One of her folders with a file in her library, read as the API does. */
function publicFolder(folder: (typeof fake.folders)[number]): PatternFolder {
  const files = fake.patterns.filter((p) => p.group_id === folder.id && !p.deleted_at);
  const order: PatternKind[] = ["pattern", "instructions", "projector_file", "other"];
  return {
    id: folder.id,
    name: folder.name,
    created_at: folder.created_at,
    file_count: files.length,
    kinds: order.filter((kind) => files.some((f) => f.kind === kind)),
    cover_pattern_id: folderCover(files) ?? null,
  };
}

function myFolder(user: StoredUser, id: unknown) {
  return fake.folders.find(
    (f) =>
      f.id === Number(id) &&
      f.ownerId === user.id &&
      fake.patterns.some((p) => p.group_id === f.id && !p.deleted_at),
  );
}

function folderNotFound(id: unknown) {
  return error(404, "pattern_group_not_found", `Pattern folder ${String(id)} does not exist.`);
}

function duplicateFolder(name: string) {
  return error(
    409,
    "duplicate_group_name",
    `You already have a pattern folder called '${name}'. Choose a different name.`,
  );
}

/** A folder name she already uses (hidden folders' names can be used again). */
function folderNameTaken(user: StoredUser, name: string) {
  return fake.folders.some((f) => f.ownerId === user.id && f.name === name && myFolder(user, f.id));
}

/** One current step of one of her projects, or the error response to send instead. */
function myStep(projectId: unknown, stepId: unknown): StoredStep | Response {
  const user = currentUser();
  if (!user) return notSignedIn();
  const project = myProject(user, projectId);
  if (!project) return projectNotFound(projectId);
  const step = liveSteps(project.id).find((s) => s.id === Number(stepId));
  return step ?? error(404, "step_not_found", `Step ${String(stepId)} does not exist.`);
}

function currentUser(): StoredUser | undefined {
  return fake.users.find((u) => u.id === fake.signedInUserId);
}

const patternNotFound = (id: unknown) =>
  error(404, "pattern_not_found", `Pattern ${String(id)} does not exist.`);
const clipNotFound = (id: unknown) =>
  error(404, "clip_not_found", `Clip ${String(id)} does not exist.`);
const noteNotFound = (id: unknown) =>
  error(404, "note_not_found", `Note ${String(id)} does not exist.`);
const projectNotFound = (id: unknown) =>
  error(404, "project_not_found", `Project ${String(id)} does not exist.`);
const strokeNotFound = (id: unknown) =>
  error(404, "stroke_not_found", `Stroke ${String(id)} does not exist.`);

/** One of her patterns in her library (not deleted). */
function ownPattern(user: StoredUser, id: unknown) {
  return fake.patterns.find(
    (p) => p.id === Number(id) && p.ownerId === user.id && p.deleted_at === null,
  );
}

/** Still in Recently Deleted: deleted, and its 30 days are not up. */
const inRecentlyDeleted = (p: Pattern) =>
  p.purge_at !== null && Date.parse(p.purge_at) > Date.now();

function ownDeletedPattern(user: StoredUser, id: unknown) {
  return fake.patterns.find(
    (p) => p.id === Number(id) && p.ownerId === user.id && inRecentlyDeleted(p),
  );
}

const notDeleted = (id: unknown) =>
  error(
    409,
    "pattern_not_deleted",
    `Pattern ${String(id)} is in your library, not in Recently Deleted.`,
  );

const duplicateTitle = (title: string, detail = "Choose a different title.") =>
  error(409, "duplicate_title", `You already have a pattern called '${title}'. ${detail}`);

const titleTaken = (user: StoredUser, title: string) =>
  fake.patterns.some((p) => p.ownerId === user.id && p.title === title && p.deleted_at === null);

function liveClip(patternId: number, id: unknown) {
  return fake.clips.find((c) => c.id === Number(id) && c.pattern_id === patternId && !c.isDeleted);
}

function ownProject(patternId: number, id: unknown) {
  return fake.projects.find((p) => p.id === Number(id) && p.pattern_id === patternId);
}

/** Text trimmed; blank means "not recorded", as on the real API. */
const optionalText = (value: string | null | undefined) => value?.trim() || null;

function liveNote(patternId: number, id: unknown) {
  return fake.notes.find((n) => n.id === Number(id) && n.pattern_id === patternId && !n.isDeleted);
}

/** The real API's 422 for note text that is blank once trimmed, or over 2,000 characters. */
function badNoteBody(body: string | undefined) {
  const text = body?.trim() ?? "";
  if (text.length >= 1 && text.length <= 2000) return null;
  return error(
    422,
    "validation_error",
    text
      ? "body.body: String should have at most 2000 characters"
      : "body.body: String should have at least 1 character",
  );
}

/** Blank or missing means untitled, as on the real API. */
const cleanTitle = (title: string | null | undefined) => title?.trim() || null;

const API = "*/api/v1";

export const handlers: RequestHandler[] = [
  http.get(`${API}/health`, () => HttpResponse.json({ status: "ok", database: "ok" })),

  // --- Pattern folders (Sprint 5) -----------------------------------------------------

  http.get(`${API}/pattern-groups`, ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const mine = fake.folders
      .filter((f) => myFolder(user, f.id))
      .filter(
        (f) =>
          !q ||
          f.name.toLowerCase().includes(q) ||
          fake.patterns.some(
            (p) => p.group_id === f.id && !p.deleted_at && p.title.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return HttpResponse.json({
      items: mine.slice((page - 1) * pageSize, page * pageSize).map(publicFolder),
      total: mine.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/pattern-groups`, async ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const body = (await request.json()) as { name: string; pattern_ids: number[] };
    const files = body.pattern_ids.map((id) => ownPattern(user, id));
    if (files.some((f) => !f)) return patternNotFound(body.pattern_ids.join(", "));
    if (folderNameTaken(user, body.name)) return duplicateFolder(body.name);
    const folder = {
      id: fake.nextId++,
      ownerId: user.id,
      name: body.name,
      created_at: new Date().toISOString(),
    };
    fake.folders.push(folder);
    for (const file of files) if (file) file.group_id = folder.id;
    return HttpResponse.json(publicFolder(folder), {
      status: 201,
      headers: { Location: `/api/v1/pattern-groups/${String(folder.id)}` },
    });
  }),

  http.get(`${API}/pattern-groups/:id`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const folder = myFolder(user, params.id);
    return folder ? HttpResponse.json(publicFolder(folder)) : folderNotFound(params.id);
  }),

  http.patch(`${API}/pattern-groups/:id`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const folder = myFolder(user, params.id);
    if (!folder) return folderNotFound(params.id);
    const body = (await request.json()) as { name: string };
    if (body.name !== folder.name && folderNameTaken(user, body.name)) {
      return duplicateFolder(body.name);
    }
    folder.name = body.name;
    return HttpResponse.json(publicFolder(folder));
  }),

  http.post(`${API}/pattern-groups/:id/files`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const folder = myFolder(user, params.id);
    if (!folder) return folderNotFound(params.id);
    const body = (await request.json()) as { pattern_ids: number[] };
    const files = body.pattern_ids.map((id) => ownPattern(user, id));
    if (files.some((f) => !f)) return patternNotFound(body.pattern_ids.join(", "));
    for (const file of files) if (file) file.group_id = folder.id;
    return HttpResponse.json(publicFolder(folder));
  }),

  http.delete(`${API}/pattern-groups/:id/files/:patternId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const folder = myFolder(user, params.id);
    if (!folder) return folderNotFound(params.id);
    const file = ownPattern(user, params.patternId);
    if (file?.group_id !== folder.id) {
      return error(404, "pattern_not_in_group", "That file is not in this pattern folder.");
    }
    file.group_id = null;
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/pattern-groups/:id/ungroup`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const folder = myFolder(user, params.id);
    if (!folder) return folderNotFound(params.id);
    for (const p of fake.patterns) if (p.group_id === folder.id) p.group_id = null;
    fake.folders = fake.folders.filter((f) => f.id !== folder.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/pattern-groups/:id/delete`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const folder = myFolder(user, params.id);
    if (!folder) return folderNotFound(params.id);
    const files = fake.patterns.filter((p) => p.group_id === folder.id && !p.deleted_at);
    const now = new Date();
    for (const file of files) {
      file.deleted_at = now.toISOString();
      file.purge_at = new Date(now.getTime() + RECENTLY_DELETED_MS).toISOString();
    }
    return HttpResponse.json({ group_id: folder.id, deleted_titles: files.map((f) => f.title) });
  }),

  http.post(`${API}/projects/:id/pattern-groups`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const body = (await request.json()) as { group_id: number; size?: string | null };
    const folder = myFolder(user, body.group_id);
    if (!folder) return folderNotFound(body.group_id);
    const missing = fake.patterns.filter(
      (p) =>
        p.group_id === folder.id &&
        !p.deleted_at &&
        !fake.filed.some((f) => f.active && f.project_id === project.id && f.pattern_id === p.id),
    );
    if (missing.length === 0) {
      return error(
        409,
        "group_already_in_project",
        `Everything in '${folder.name}' is already in this project.`,
      );
    }
    const added = missing.map((p) => seedFiled(project.id, p.id, optionalText(body.size ?? "")));
    return HttpResponse.json(added.map(publicFiled), {
      status: 201,
      headers: { Location: `/api/v1/projects/${String(project.id)}/patterns` },
    });
  }),

  http.delete(`${API}/projects/:id/pattern-groups/:groupId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const folder = myFolder(user, params.groupId);
    if (!folder) return folderNotFound(params.groupId);
    const filings = fake.filed.filter(
      (f) =>
        f.active &&
        f.project_id === project.id &&
        fake.patterns.some((p) => p.id === f.pattern_id && p.group_id === folder.id),
    );
    if (filings.length === 0) {
      return error(404, "group_not_in_project", `'${folder.name}' is not in this project.`);
    }
    for (const filing of filings) filing.active = false;
    return new HttpResponse(null, { status: 204 });
  }),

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
    const deleted = url.searchParams.get("deleted") === "true";
    const offline = url.searchParams.get("available_offline");
    const groupId = url.searchParams.get("group_id");
    const grouped = url.searchParams.get("grouped");
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    // Library: newest added first. Recently Deleted: newest deletion first.
    const mine = fake.patterns
      .filter((p) => p.ownerId === user.id && (deleted ? inRecentlyDeleted(p) : !p.deleted_at))
      .filter((p) => offline === null || p.available_offline === (offline === "true"))
      .filter((p) => groupId === null || p.group_id === Number(groupId))
      .filter((p) => grouped === null || (grouped === "true") === Boolean(p.group_id))
      .filter(
        (p) =>
          !q ||
          [
            p.title,
            p.designer ?? "",
            ...p.designer_tags,
            ...fake.clips
              .filter((c) => c.pattern_id === p.id && !c.isDeleted)
              .flatMap((c) => c.tags),
          ].some((text) => text.toLowerCase().includes(q)),
      )
      .sort((a, b) =>
        deleted
          ? (b.deleted_at ?? "").localeCompare(a.deleted_at ?? "") || b.id - a.id
          : b.created_at.localeCompare(a.created_at) || b.id - a.id,
      );
    const body: PatternPage = {
      items: mine.slice((page - 1) * pageSize, page * pageSize).map(publicPattern),
      total: mine.length,
      page,
      page_size: pageSize,
    };
    return HttpResponse.json(body);
  }),

  http.get(`${API}/patterns/kind-names`, ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const byKey = new Map<string, string>();
    for (const pattern of fake.patterns) {
      if (pattern.ownerId !== user.id || pattern.deleted_at || !pattern.kind_name) continue;
      const key = pattern.kind_name.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, pattern.kind_name);
    }
    const names = [...byKey.values()]
      .filter((name) => name.toLowerCase().includes(q))
      .sort((a, b) => a.localeCompare(b));
    return HttpResponse.json({
      items: names.slice((page - 1) * pageSize, page * pageSize).map((name) => ({ name })),
      total: names.length,
      page,
      page_size: pageSize,
    });
  }),

  http.get(`${API}/patterns/designer-tags`, ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const tags = [
      ...new Set(
        fake.patterns
          .filter((pattern) => pattern.ownerId === user.id && !pattern.deleted_at)
          .flatMap((pattern) => pattern.designer_tags),
      ),
    ]
      .filter((tag) => tag.toLowerCase().includes(q))
      .sort((a, b) => a.localeCompare(b));
    return HttpResponse.json({
      items: tags.slice((page - 1) * pageSize, page * pageSize).map((tag) => ({ tag })),
      total: tags.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/patterns`, async ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const form = await request.formData();
    const title = form.get("title") as string;
    const files = form.getAll("file") as File[];
    const [file] = files;
    if (!file) return error(422, "validation_error", "body.file: Field required");
    const groupId = form.get("group_id");
    const newGroupName = form.get("new_group_name");
    if (groupId && newGroupName) {
      return error(
        422,
        "group_choice_conflict",
        "Choose an existing pattern folder or name a new one, not both.",
      );
    }
    const intoFolder = groupId ? myFolder(user, groupId) : undefined;
    if (groupId && !intoFolder) return folderNotFound(groupId);
    if (typeof newGroupName === "string" && folderNameTaken(user, newGroupName)) {
      return duplicateFolder(newGroupName);
    }
    if (titleTaken(user, title)) return duplicateTitle(title);
    const isPdf = (f: File) => f.name.toLowerCase().endsWith(".pdf");
    // As on the real API: photos become one PDF named after the first; a PDF comes alone.
    if (files.length > 1 && files.some(isPdf)) {
      return error(
        422,
        "pdf_not_alone",
        "Add a PDF on its own. Only photos can be combined into one PDF.",
      );
    }
    const storedName = isPdf(file) ? file.name : file.name.replace(/\.[^.]*$/, "") + ".pdf";
    const designer = form.get("designer");
    const designerTags = form
      .getAll("designer_tags")
      .filter((tag): tag is string => typeof tag === "string");
    const kind = (form.get("kind") ?? "pattern") as PatternKind;
    const kindName = form.get("kind_name");
    const pattern = {
      id: fake.nextId++,
      ownerId: user.id,
      title,
      designer: typeof designer === "string" && designer ? designer : null,
      designer_tags: designerTags,
      kind,
      // As on the real API: only "other" keeps a name, and a blank one is none.
      kind_name: kind === "other" && typeof kindName === "string" ? optionalText(kindName) : null,
      file_size_bytes: files.reduce((sum, f) => sum + f.size, 0),
      original_filename: storedName,
      last_viewed_page: null,
      available_offline: false,
      group_id: intoFolder?.id ?? null,
      created_at: new Date().toISOString(),
      deleted_at: null,
      purge_at: null,
    };
    if (typeof newGroupName === "string" && newGroupName) {
      const folder = {
        id: fake.nextId++,
        ownerId: user.id,
        name: newGroupName,
        created_at: new Date().toISOString(),
      };
      fake.folders.push(folder);
      pattern.group_id = folder.id;
    }
    fake.patterns.push(pattern);
    return HttpResponse.json(publicPattern(pattern), {
      status: 201,
      headers: { Location: `/api/v1/patterns/${String(pattern.id)}` },
    });
  }),

  // The upload form's "Split file": typed parts named "<title> - <type>".
  http.post(`${API}/patterns/:id/split`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const source = ownPattern(user, params.id);
    if (!source) return patternNotFound(params.id);
    const body = (await request.json()) as {
      mode: string;
      keep_original?: boolean;
      ranges: { start: number; end: number; kind: PatternKind; kind_name: string | null }[];
    };
    const labels = body.ranges.map((r) =>
      r.kind === "other" && r.kind_name
        ? r.kind_name
        : {
            pattern: "Pattern",
            instructions: "Instructions",
            projector_file: "Projector file",
            other: "Other",
          }[r.kind],
    );
    const titles = body.ranges.map((r, i) => {
      const label = labels[i] ?? "";
      const base = `${source.title} - ${label}`;
      if (labels.filter((l) => l === label).length < 2) return base;
      return `${base} (pages ${r.start === r.end ? String(r.start) : `${String(r.start)}-${String(r.end)}`})`;
    });
    const taken = new Set(
      fake.patterns.filter((p) => p.ownerId === user.id && !p.deleted_at).map((p) => p.title),
    );
    if (titles.some((t) => taken.has(t))) {
      return error(409, "duplicate_title", "You already have a file with one of these names.");
    }
    const outputs = body.ranges.map((r, i) => {
      const part = {
        ...source,
        id: fake.nextId++,
        title: titles[i] ?? "",
        kind: r.kind,
        kind_name: r.kind === "other" ? r.kind_name : null,
        created_at: new Date().toISOString(),
      };
      fake.patterns.push(part);
      return { id: part.id, title: part.title, start: r.start, end: r.end };
    });
    const replaced = body.keep_original === false;
    if (replaced) source.deleted_at = new Date().toISOString();
    return HttpResponse.json({ outputs, original_replaced: replaced }, { status: 201 });
  }),

  http.put(`${API}/patterns/:id/designer-tags`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const body = (await request.json()) as { designer_tags: string[] };
    pattern.designer_tags = body.designer_tags;
    return HttpResponse.json(publicPattern(pattern));
  }),

  http.patch(`${API}/patterns/:id`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const body = (await request.json()) as {
      title?: string;
      designer?: string | null;
      kind?: PatternKind;
      kind_name?: string | null;
    };
    const title = body.title?.trim();
    if (
      title &&
      fake.patterns.some(
        (p) =>
          p.ownerId === user.id &&
          p.id !== pattern.id &&
          p.deleted_at === null &&
          p.title === title,
      )
    )
      return error(
        409,
        "duplicate_title",
        `You already have a pattern called '${title}'. Choose a different title.`,
      );
    if (title) pattern.title = title;
    if ("designer" in body) pattern.designer = body.designer?.trim() || null;
    if (body.kind) {
      pattern.kind = body.kind;
      pattern.kind_name = body.kind === "other" ? optionalText(body.kind_name) : null;
    }
    return HttpResponse.json(publicPattern(pattern));
  }),

  http.delete(`${API}/patterns/:id`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const now = Date.now();
    pattern.deleted_at = new Date(now).toISOString();
    pattern.purge_at = new Date(now + RECENTLY_DELETED_MS).toISOString();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/patterns/:id/restore`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    if (ownPattern(user, params.id)) return notDeleted(params.id);
    const pattern = ownDeletedPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const text = await request.text();
    const body = text ? (JSON.parse(text) as { title?: string | null } | null) : null;
    const title = body?.title?.trim() || pattern.title;
    if (titleTaken(user, title)) {
      return duplicateTitle(title, "Choose a different title to restore this one.");
    }
    pattern.title = title;
    pattern.deleted_at = null;
    pattern.purge_at = null;
    return HttpResponse.json(publicPattern(pattern));
  }),

  http.post(`${API}/patterns/:id/delete-forever`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    if (ownPattern(user, params.id)) return notDeleted(params.id);
    const pattern = ownDeletedPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    fake.patterns = fake.patterns.filter((p) => p !== pattern);
    fake.clips = fake.clips.filter((c) => c.pattern_id !== pattern.id);
    fake.notes = fake.notes.filter((n) => n.pattern_id !== pattern.id);
    fake.projects = fake.projects.filter((p) => p.pattern_id !== pattern.id);
    fake.strokes = fake.strokes.filter((s) => s.pattern_id !== pattern.id);
    fake.boardItems.delete(pattern.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/clips`, ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const tag = (url.searchParams.get("tag") ?? "").trim().toLowerCase();
    const items = fake.clips
      .filter((clip) => {
        const pattern = ownPattern(user, clip.pattern_id);
        return (
          pattern &&
          !clip.isDeleted &&
          (!tag || clip.tags.some((t) => t.toLowerCase() === tag)) &&
          (!q ||
            [
              clip.title ?? "",
              pattern.title,
              pattern.designer ?? "",
              ...pattern.designer_tags,
              ...clip.tags,
            ].some((text) => text.toLowerCase().includes(q)))
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
    return HttpResponse.json({
      items: items.slice((page - 1) * pageSize, page * pageSize).map(publicClip),
      total: items.length,
      page,
      page_size: pageSize,
    });
  }),

  http.put(`${API}/patterns/:id/clips/:clipId/tags`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const clip = liveClip(pattern.id, params.clipId);
    if (!clip) return clipNotFound(params.clipId);
    const body = (await request.json()) as { tags: string[] };
    clip.tags = body.tags.map((tag) => tag.trim());
    return HttpResponse.json(publicClip(clip));
  }),

  http.get(`${API}/patterns/:id/clips`, ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const clips = fake.clips
      .filter((c) => c.pattern_id === pattern.id && !c.isDeleted)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    return HttpResponse.json({
      items: clips.slice((page - 1) * pageSize, page * pageSize).map(publicClip),
      total: clips.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/patterns/:id/clips`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const body = (await request.json()) as ClipCreate;
    if (
      body.project_id != null &&
      !fake.filed.some(
        (filed) =>
          filed.project_id === body.project_id && filed.pattern_id === pattern.id && filed.active,
      )
    )
      return HttpResponse.json(
        { code: "project_not_found", detail: "Project not found" },
        { status: 404 },
      );
    const clip = {
      ...body,
      tags: body.tags ?? [],
      id: fake.nextId++,
      pattern_id: pattern.id,
      project_id: body.project_id ?? null,
      title: cleanTitle(body.title),
      description: "",
      strokes_snapshot: snapshotLines(pattern.id, body),
      created_at: new Date().toISOString(),
      isDeleted: false,
    };
    fake.clips.push(clip);
    return HttpResponse.json(publicClip(clip), {
      status: 201,
      headers: { Location: `/api/v1/patterns/${String(pattern.id)}/clips/${String(clip.id)}` },
    });
  }),

  http.get(`${API}/patterns/:id/clips/:clipId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const clip = liveClip(pattern.id, params.clipId);
    if (!clip) return clipNotFound(params.clipId);
    return HttpResponse.json(publicClip(clip));
  }),

  http.patch(`${API}/patterns/:id/clips/:clipId/project`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const clip = liveClip(pattern.id, params.clipId);
    if (!clip) return clipNotFound(params.clipId);
    const body = (await request.json()) as { project_id: number | null };
    if (
      body.project_id !== null &&
      !fake.filed.some(
        (filed) =>
          filed.project_id === body.project_id && filed.pattern_id === pattern.id && filed.active,
      )
    )
      return HttpResponse.json(
        { code: "project_not_found", detail: "Project not found" },
        { status: 404 },
      );
    clip.project_id = body.project_id;
    return HttpResponse.json(publicClip(clip));
  }),

  http.patch(`${API}/patterns/:id/clips/:clipId`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const clip = liveClip(pattern.id, params.clipId);
    if (!clip) return clipNotFound(params.clipId);
    const body = (await request.json()) as { title?: string | null };
    clip.title = cleanTitle(body.title);
    return HttpResponse.json(publicClip(clip));
  }),

  http.patch(`${API}/patterns/:id/clips/:clipId/description`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const clip = liveClip(pattern.id, params.clipId);
    if (!clip) return clipNotFound(params.clipId);
    const body = (await request.json()) as { description: unknown };
    if (typeof body.description !== "string") {
      return error(422, "validation_error", "description must be a string");
    }
    clip.description = body.description;
    return HttpResponse.json(publicClip(clip));
  }),

  http.delete(`${API}/patterns/:id/clips/:clipId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const clip = liveClip(pattern.id, params.clipId);
    if (!clip) return clipNotFound(params.clipId);
    clip.isDeleted = true;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/patterns/:id/notes`, ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const pageNumber = url.searchParams.get("page_number");
    const projectId = url.searchParams.get("project_id");
    // Like the API, accept one of her projects (or an older per-pattern project).
    if (projectId !== null && !ownProject(pattern.id, projectId) && !myProject(user, projectId))
      return projectNotFound(projectId);
    const notes = fake.notes
      .filter(
        (n) =>
          n.pattern_id === pattern.id &&
          !n.isDeleted &&
          (pageNumber === null || n.page_number === Number(pageNumber)) &&
          (projectId === null || n.project_id === Number(projectId)),
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    return HttpResponse.json({
      items: notes.slice((page - 1) * pageSize, page * pageSize).map(publicNote),
      total: notes.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/patterns/:id/notes`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const body = (await request.json()) as {
      page_number: number;
      body: string;
      project_id?: number | null;
    };
    const invalid = badNoteBody(body.body);
    if (invalid) return invalid;
    const projectId = body.project_id ?? null;
    if (projectId === null) return error(422, "validation_error", "project_id is required");
    const project = ownProject(pattern.id, projectId);
    if (!project) return projectNotFound(projectId);
    const note = {
      id: fake.nextId++,
      pattern_id: pattern.id,
      project_id: projectId,
      origin_project_name: project.name,
      page_number: body.page_number,
      body: body.body.trim(),
      created_at: new Date().toISOString(),
      isDeleted: false,
    };
    fake.notes.push(note);
    return HttpResponse.json(publicNote(note), {
      status: 201,
      headers: { Location: `/api/v1/patterns/${String(pattern.id)}/notes/${String(note.id)}` },
    });
  }),

  http.get(`${API}/patterns/:id/notes/:noteId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const note = liveNote(pattern.id, params.noteId);
    return note ? HttpResponse.json(publicNote(note)) : noteNotFound(params.noteId);
  }),

  http.patch(`${API}/patterns/:id/notes/:noteId`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const note = liveNote(pattern.id, params.noteId);
    if (!note) return noteNotFound(params.noteId);
    const body = (await request.json()) as { body: string };
    const invalid = badNoteBody(body.body);
    if (invalid) return invalid;
    note.body = body.body.trim();
    return HttpResponse.json(publicNote(note));
  }),

  http.delete(`${API}/patterns/:id/notes/:noteId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const note = liveNote(pattern.id, params.noteId);
    if (!note) return noteNotFound(params.noteId);
    note.isDeleted = true;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/patterns/:id/projects`, ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    // Projects started on this page, plus her projects this pattern is filed under.
    const filedHere: Project[] = fake.filed.flatMap((f) => {
      const project =
        f.active && f.pattern_id === pattern.id ? myProject(user, f.project_id) : undefined;
      return project
        ? [
            {
              ...publicOwnProject(project),
              pattern_id: pattern.id,
              size: f.size,
              material_notes: f.material_notes,
              materials: f.materials,
            },
          ]
        : [];
    });
    const projects = [
      ...fake.projects.filter((p) => p.pattern_id === pattern.id),
      ...filedHere,
    ].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    return HttpResponse.json({
      items: projects.slice((page - 1) * pageSize, page * pageSize),
      total: projects.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/patterns/:id/projects`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const body = (await request.json()) as {
      name: string;
      size?: string | null;
    };
    const name = body.name.trim();
    if (!name)
      return error(422, "validation_error", "body.name: String should have at least 1 character");
    const project: Project = {
      id: fake.nextId++,
      pattern_id: pattern.id,
      name,
      size: optionalText(body.size),
      material_notes: "",
      materials: [],
      created_at: new Date().toISOString(),
    };
    fake.projects.push(project);
    return HttpResponse.json(project, {
      status: 201,
      headers: {
        Location: `/api/v1/patterns/${String(pattern.id)}/projects/${String(project.id)}`,
      },
    });
  }),

  http.get(`${API}/patterns/:id/projects/:projectId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const project = ownProject(pattern.id, params.projectId);
    return project ? HttpResponse.json(project) : projectNotFound(params.projectId);
  }),

  http.get(`${API}/patterns/:id/strokes`, ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const pageNumber = url.searchParams.get("page_number");
    const strokes = liveStrokes(pattern.id)
      .filter((s) => pageNumber === null || s.page_number === Number(pageNumber))
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    return HttpResponse.json({
      items: strokes.slice((page - 1) * pageSize, page * pageSize).map(publicStroke),
      total: strokes.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/patterns/:id/strokes`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const body = (await request.json()) as StrokeCreate;
    const stroke = {
      id: fake.nextId++,
      pattern_id: pattern.id,
      page_number: body.page_number,
      points: body.points,
      color: body.color.toLowerCase(),
      width: body.width,
      created_at: new Date().toISOString(),
      isDeleted: false,
    };
    fake.strokes.push(stroke);
    return HttpResponse.json(publicStroke(stroke), {
      status: 201,
      headers: {
        Location: `/api/v1/patterns/${String(pattern.id)}/strokes/${String(stroke.id)}`,
      },
    });
  }),

  http.post(`${API}/patterns/:id/strokes/batch`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const edit = (await request.json()) as {
      erase_ids?: number[];
      restore_ids?: number[];
      create?: StrokeCreate[];
    };
    const eraseIds = edit.erase_ids ?? [];
    const restoreIds = edit.restore_ids ?? [];
    const create = edit.create ?? [];
    if (
      new Set(eraseIds).size !== eraseIds.length ||
      new Set(restoreIds).size !== restoreIds.length ||
      eraseIds.some((id) => restoreIds.includes(id))
    ) {
      return error(409, "business_rule", "Each stroke can be changed at most once in a batch.");
    }
    const erasing = [];
    for (const id of eraseIds) {
      const stroke = fake.strokes.find(
        (s) => s.id === id && s.pattern_id === pattern.id && !s.isDeleted,
      );
      if (!stroke) return strokeNotFound(id);
      erasing.push(stroke);
    }
    const restoring = [];
    for (const id of restoreIds) {
      const stroke = fake.strokes.find((s) => s.id === id && s.pattern_id === pattern.id);
      if (!stroke) return strokeNotFound(id);
      if (!stroke.isDeleted)
        return error(409, "stroke_not_erased", `Stroke ${String(id)} has not been erased.`);
      restoring.push(stroke);
    }
    for (const stroke of erasing) stroke.isDeleted = true;
    for (const stroke of restoring) stroke.isDeleted = false;
    const created = create.map((body) => {
      const stroke = {
        id: fake.nextId++,
        pattern_id: pattern.id,
        page_number: body.page_number,
        points: body.points,
        color: body.color.toLowerCase(),
        width: body.width,
        created_at: new Date().toISOString(),
        isDeleted: false,
      };
      fake.strokes.push(stroke);
      return publicStroke(stroke);
    });
    return HttpResponse.json({
      erased_ids: eraseIds,
      restored: restoring.map(publicStroke),
      created,
    });
  }),

  http.delete(`${API}/patterns/:id/strokes/:strokeId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const stroke = liveStrokes(pattern.id).find((s) => s.id === Number(params.strokeId));
    if (!stroke) return strokeNotFound(params.strokeId);
    stroke.isDeleted = true;
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/patterns/:id/strokes/:strokeId/restore`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const stroke = fake.strokes.find(
      (s) => s.id === Number(params.strokeId) && s.pattern_id === pattern.id,
    );
    if (!stroke) return strokeNotFound(params.strokeId);
    if (!stroke.isDeleted) {
      return error(409, "stroke_not_erased", `Stroke ${String(stroke.id)} has not been erased.`);
    }
    stroke.isDeleted = false;
    return HttpResponse.json(publicStroke(stroke));
  }),

  http.get(`${API}/patterns/:id/whiteboards`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    return HttpResponse.json({
      items: [
        {
          id: boardIdFor(pattern.id),
          pattern_id: pattern.id,
          name: "Clips",
          created_at: pattern.created_at,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });
  }),

  http.get(`${API}/patterns/:id/whiteboards/:boardId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    if (Number(params.boardId) !== boardIdFor(pattern.id)) {
      return error(
        404,
        "whiteboard_not_found",
        `Whiteboard ${String(params.boardId)} does not exist.`,
      );
    }
    const items = (fake.boardItems.get(pattern.id) ?? [])
      .filter((item) => liveClip(pattern.id, item.clip_id))
      .sort((a, b) => a.moved_at.localeCompare(b.moved_at));
    return HttpResponse.json({
      id: boardIdFor(pattern.id),
      pattern_id: pattern.id,
      name: "Clips",
      created_at: pattern.created_at,
      items,
    });
  }),

  http.put(
    `${API}/patterns/:id/whiteboards/:boardId/items/:clipId`,
    async ({ params, request }) => {
      const user = currentUser();
      if (!user) return notSignedIn();
      const pattern = ownPattern(user, params.id);
      if (!pattern) return patternNotFound(params.id);
      if (!liveClip(pattern.id, params.clipId)) return clipNotFound(params.clipId);
      const { x, y, width } = (await request.json()) as {
        x: number;
        y: number;
        width?: number | null;
      };
      const items = (fake.boardItems.get(pattern.id) ?? []).filter(
        (item) => item.clip_id !== Number(params.clipId),
      );
      const created = items.length === (fake.boardItems.get(pattern.id) ?? []).length;
      const item: WhiteboardItem = {
        clip_id: Number(params.clipId),
        x,
        y,
        width: width ?? null,
        moved_at: new Date().toISOString(),
      };
      fake.boardItems.set(pattern.id, [...items, item]);
      return HttpResponse.json(item, { status: created ? 201 : 200 });
    },
  ),

  http.delete(`${API}/patterns/:id/whiteboards/:boardId/items/:clipId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    const items = fake.boardItems.get(pattern.id) ?? [];
    const kept = items.filter((item) => item.clip_id !== Number(params.clipId));
    if (kept.length === items.length || !liveClip(pattern.id, params.clipId)) {
      return clipNotFound(params.clipId);
    }
    fake.boardItems.set(pattern.id, kept);
    return new HttpResponse(null, { status: 204 });
  }),

  http.put(`${API}/patterns/:id/reading-position`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();

    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);

    const body = (await request.json()) as { page: number };
    if (!Number.isInteger(body.page) || body.page < 1) {
      return error(
        422,
        "validation_error",
        "body.page: Input should be greater than or equal to 1",
      );
    }

    pattern.last_viewed_page = body.page;
    return HttpResponse.json(publicPattern(pattern));
  }),

  ...(["make-available-offline", "remove-download"] as const).flatMap((action) => {
    const on = action === "make-available-offline";
    const [code, detail] = on
      ? ["already_available_offline", "It is already available offline."]
      : ["not_available_offline", "It is not available offline."];
    return [
      http.post(`${API}/patterns/:id/${action}`, ({ params }) => {
        const user = currentUser();
        if (!user) return notSignedIn();
        const pattern = ownPattern(user, params.id);
        if (!pattern) return patternNotFound(params.id);
        if (pattern.available_offline === on) return error(409, code, detail);
        pattern.available_offline = on;
        return HttpResponse.json(publicPattern(pattern));
      }),
      http.post(`${API}/projects/:id/${action}`, ({ params }) => {
        const user = currentUser();
        if (!user) return notSignedIn();
        const project = fake.ownProjects.find(
          (p) => p.id === Number(params.id) && p.ownerId === user.id && p.deleted_at === null,
        );
        if (!project) return error(404, "project_not_found", "No such project.");
        if (project.available_offline === on) return error(409, code, detail);
        project.available_offline = on;
        return HttpResponse.json(publicOwnProject(project));
      }),
    ];
  }),

  http.get(`${API}/patterns/:id/file`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    return new HttpResponse(FAKE_PDF_BYTES, { headers: { "Content-Type": "application/pdf" } });
  }),

  http.get(`${API}/patterns/:id`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const pattern = ownPattern(user, params.id);
    if (!pattern) return patternNotFound(params.id);
    return HttpResponse.json(publicPattern(pattern));
  }),

  http.get(`${API}/projects`, ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    if (url.searchParams.get("deleted") === "true") {
      const deleted = fake.ownProjects
        .filter((p) => p.ownerId === user.id && p.deleted_at !== null)
        .sort((a, b) => (b.deleted_at ?? "").localeCompare(a.deleted_at ?? ""));
      return HttpResponse.json(pageOf(request, deleted.map(publicOwnProject)));
    }
    const offline = url.searchParams.get("available_offline");
    const status = url.searchParams.get("status");
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const projects = fake.ownProjects
      .filter((p) => p.ownerId === user.id && p.deleted_at === null)
      .filter((p) => offline === null || p.available_offline === (offline === "true"))
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .filter(
        (p) => status === null || ((p.completed_on ?? null) !== null) === (status === "completed"),
      )
      .sort(
        url.searchParams.get("sort") === "name"
          ? byProjectName
          : (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id,
      );
    return HttpResponse.json({
      items: projects.slice((page - 1) * pageSize, page * pageSize).map(publicOwnProject),
      total: projects.length,
      page,
      page_size: pageSize,
    });
  }),

  http.get(`${API}/projects/:id`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    return project ? HttpResponse.json(publicOwnProject(project)) : projectNotFound(params.id);
  }),

  http.patch(`${API}/projects/:id`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const body = (await request.json()) as {
      name?: string | null;
      sale_price_cents?: number | null;
      completed_on?: string | null;
    };
    if (body.completed_on != null && (project.completed_on ?? null) === null)
      return error(409, "project_not_complete", "This project is in progress.");
    if (body.name != null) {
      const name = body.name.trim();
      if (!name)
        return error(422, "validation_error", "body.name: String should have at least 1 character");
      project.name = name;
    }
    if ("sale_price_cents" in body) project.sale_price_cents = body.sale_price_cents ?? null;
    if (body.completed_on != null) project.completed_on = body.completed_on;
    return HttpResponse.json(publicOwnProject(project));
  }),

  http.post(`${API}/projects/:id/complete`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    if ((project.completed_on ?? null) !== null)
      return error(409, "project_already_complete", "This project is already complete.");
    const body = (await request.json()) as {
      completed_on: string;
      sale_price_cents?: number | null;
    };
    project.completed_on = body.completed_on;
    if ("sale_price_cents" in body) project.sale_price_cents = body.sale_price_cents ?? null;
    return HttpResponse.json(publicOwnProject(project));
  }),

  http.post(`${API}/projects/:id/reopen`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    if ((project.completed_on ?? null) === null)
      return error(409, "project_not_complete", "This project is already in progress.");
    project.completed_on = null;
    return HttpResponse.json(publicOwnProject(project));
  }),

  http.get(`${API}/projects/:id/photos`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const items = fake.projectPhotos.filter((p) => p.project_id === project.id);
    return HttpResponse.json({ items, total: items.length, page: 1, page_size: 25 });
  }),

  http.post(`${API}/projects/:id/photos`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const file = (await request.formData()).get("file");
    if (!(file instanceof File) || !/\.(jpe?g|png|heic)$/i.test(file.name))
      return error(422, "not_a_photo", "That is not a photo. Choose a JPG, PNG or HEIC file.");
    if (fake.projectPhotos.filter((p) => p.project_id === project.id).length >= 20)
      return error(
        409,
        "too_many_project_photos",
        "A project holds up to 20 photos. Remove one to add another.",
      );
    const id = fake.nextId++;
    const photo: ProjectPhoto = {
      id,
      project_id: project.id,
      width: 40,
      height: 30,
      created_at: new Date().toISOString(),
      image_url: `/api/v1/projects/${String(project.id)}/photos/${String(id)}/image`,
    };
    fake.projectPhotos.push(photo);
    return HttpResponse.json(photo, { status: 201 });
  }),

  http.delete(`${API}/projects/:id/photos/:photoId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const index = fake.projectPhotos.findIndex(
      (p) => p.project_id === project.id && p.id === Number(params.photoId),
    );
    if (index < 0) return error(404, "project_photo_not_found", "No such photo.");
    fake.projectPhotos.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/projects/:id/delete`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    // Deleting a project never deletes a pattern (backlog item 11).
    const patternIds = new Set(
      fake.filed.filter((f) => f.active && f.project_id === project.id).map((f) => f.pattern_id),
    );
    const kept = [...patternIds]
      .sort((a, b) => a - b)
      .flatMap((id) => {
        const pattern = ownPattern(user, id);
        return pattern ? [pattern.title] : [];
      });
    project.deleted_at = new Date().toISOString();
    return HttpResponse.json({ project_id: project.id, kept_patterns: kept });
  }),

  http.post(`${API}/projects/:id/restore`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    if (myProject(user, params.id))
      return error(
        409,
        "project_not_deleted",
        `Project ${String(params.id)} is in your projects, not in Recently Deleted.`,
      );
    const project = fake.ownProjects.find(
      (p) => p.id === Number(params.id) && p.ownerId === user.id && p.deleted_at !== null,
    );
    if (!project) return projectNotFound(params.id);
    project.deleted_at = null;
    return HttpResponse.json(publicOwnProject(project));
  }),

  http.delete(`${API}/projects/:id/patterns/:patternId`, ({ params }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const at = fake.filed.findIndex(
      (f) => f.active && f.project_id === project.id && f.pattern_id === Number(params.patternId),
    );
    const filed = fake.filed[at];
    if (!filed || !ownPattern(user, params.patternId))
      return error(
        404,
        "pattern_not_in_project",
        `Pattern ${String(params.patternId)} is not in project ${String(project.id)}.`,
      );
    filed.active = false;
    return new HttpResponse(null, { status: 204 });
  }),

  http.put(`${API}/projects/:id/patterns/:patternId/materials`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const patternId = Number(params.patternId);
    const filed = fake.filed.find(
      (f) => f.active && f.project_id === project.id && f.pattern_id === patternId,
    );
    if (!filed || !ownPattern(user, patternId))
      return error(404, "pattern_not_in_project", "Pattern not in project.");
    const body = (await request.json()) as {
      material_notes: string;
      materials: { name: string; quantity: string | null; unit: string | null }[];
    };
    if (body.materials.some((item) => !item.name.trim()))
      return error(422, "validation_error", "Material name is required.");
    filed.material_notes = body.material_notes;
    filed.materials = body.materials.map((item, position) => ({
      ...item,
      name: item.name.trim(),
      position,
      id: fake.nextId++,
    }));
    return HttpResponse.json(filed);
  }),

  http.patch(`${API}/projects/:id/patterns/:patternId`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const patternId = Number(params.patternId);
    const filed = fake.filed.find(
      (f) => f.active && f.project_id === project.id && f.pattern_id === patternId,
    );
    if (!filed || !ownPattern(user, patternId))
      return error(
        404,
        "pattern_not_in_project",
        `Pattern ${String(patternId)} is not in project ${String(project.id)}.`,
      );
    const { size } = (await request.json()) as { size: string | null };
    filed.size = size?.trim() || null;
    return HttpResponse.json(filed);
  }),

  http.post(`${API}/projects/:id/patterns/:patternId/move`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const patternId = Number(params.patternId);
    const filed = fake.filed.find(
      (f) => f.active && f.project_id === project.id && f.pattern_id === patternId,
    );
    if (!filed || !ownPattern(user, patternId))
      return error(
        404,
        "pattern_not_in_project",
        `Pattern ${String(patternId)} is not in project ${String(project.id)}.`,
      );
    const { project_id: toId } = (await request.json()) as { project_id: number };
    const target = myProject(user, toId);
    if (!target) return projectNotFound(toId);
    if (
      fake.filed.some((f) => f.active && f.project_id === target.id && f.pattern_id === patternId)
    )
      return error(
        409,
        "pattern_already_in_project",
        `Pattern ${String(patternId)} is already in project ${String(target.id)}.`,
      );
    const inactive = fake.filed.find(
      (f) => !f.active && f.project_id === target.id && f.pattern_id === patternId,
    );
    const moved: StoredFiled = inactive ?? {
      ...filed,
      project_id: target.id,
      material_notes: target.legacyFabricPending ?? "",
      materials: [],
      created_at: new Date().toISOString(),
    };
    if (inactive) inactive.active = true;
    else {
      fake.filed.push(moved);
      target.legacyFabricPending = null;
    }
    filed.active = false;
    return HttpResponse.json(moved);
  }),

  http.post(`${API}/projects`, async ({ request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const body = (await request.json()) as { name: string };
    // Folders were removed (Sprint 4 item 4): like the API, refuse any other field.
    const extra = Object.keys(body).find((key) => key !== "name");
    if (extra)
      return error(422, "validation_error", `body.${extra}: Extra inputs are not permitted`);
    const name = body.name.trim();
    if (!name)
      return error(422, "validation_error", "body.name: String should have at least 1 character");
    const project: StoredProject = {
      id: fake.nextId++,
      ownerId: user.id,
      name,
      legacyFabricPending: null,
      available_offline: false,
      created_at: new Date().toISOString(),
      deleted_at: null,
    };
    fake.ownProjects.push(project);
    seedSteps(project.id, STARTER_STEPS);
    return HttpResponse.json(publicOwnProject(project), {
      status: 201,
      headers: { Location: `/api/v1/projects/${String(project.id)}` },
    });
  }),

  http.get(`${API}/projects/:id/patterns`, ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const filed = fake.filed
      .filter((f) => f.active && f.project_id === project.id && ownPattern(user, f.pattern_id))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    return HttpResponse.json({
      items: filed.slice((page - 1) * pageSize, page * pageSize).map(publicFiled),
      total: filed.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/projects/:id/patterns`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const body = (await request.json()) as { pattern_id: number; size?: string | null };
    const pattern = ownPattern(user, body.pattern_id);
    if (!pattern) return patternNotFound(body.pattern_id);
    if (
      fake.filed.some((f) => f.active && f.project_id === project.id && f.pattern_id === pattern.id)
    )
      return error(
        409,
        "pattern_already_in_project",
        `Pattern ${String(pattern.id)} is already in project ${String(project.id)}.`,
      );
    const inactive = fake.filed.find(
      (f) => !f.active && f.project_id === project.id && f.pattern_id === pattern.id,
    );
    if (inactive) {
      inactive.active = true;
      return HttpResponse.json(inactive, { status: 201 });
    }
    const filed: StoredFiled = {
      active: true,
      material_notes: project.legacyFabricPending ?? "",
      materials: [],
      project_id: project.id,
      pattern_id: pattern.id,
      pattern_title: pattern.title,
      pattern_kind: pattern.kind,
      pattern_kind_name: pattern.kind_name,
      size: optionalText(body.size),
      created_at: new Date().toISOString(),
    };
    fake.filed.push(filed);
    project.legacyFabricPending = null;
    return HttpResponse.json(filed, {
      status: 201,
      headers: {
        Location: `/api/v1/projects/${String(project.id)}/patterns/${String(pattern.id)}`,
      },
    });
  }),
  // --- A project's checklist --------------------------------------------------------

  http.get(`${API}/projects/:id/checklist-steps`, ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("page_size") ?? "25");
    const steps = liveSteps(project.id).map(publicStep);
    return HttpResponse.json({
      items: steps.slice((page - 1) * pageSize, page * pageSize),
      total: steps.length,
      page,
      page_size: pageSize,
    });
  }),

  http.post(`${API}/projects/:id/checklist-steps`, async ({ params, request }) => {
    const user = currentUser();
    if (!user) return notSignedIn();
    const project = myProject(user, params.id);
    if (!project) return projectNotFound(params.id);
    const { text } = (await request.json()) as { text: string };
    if (!text.trim() || text.trim().length > 200)
      return error(422, "validation_error", "body.text: String should have 1 to 200 characters");
    const [step] = seedSteps(project.id, [text.trim()]);
    return HttpResponse.json(step, {
      status: 201,
      headers: {
        Location: `/api/v1/projects/${String(project.id)}/checklist-steps/${String(step?.id)}`,
      },
    });
  }),

  http.patch(`${API}/projects/:id/checklist-steps/:stepId`, async ({ params, request }) => {
    const found = myStep(params.id, params.stepId);
    if (found instanceof Response) return found;
    const { text } = (await request.json()) as { text: string };
    if (!text.trim() || text.trim().length > 200)
      return error(422, "validation_error", "body.text: String should have 1 to 200 characters");
    found.text = text.trim();
    return HttpResponse.json(publicStep(found));
  }),

  http.post(`${API}/projects/:id/checklist-steps/:stepId/complete`, ({ params }) => {
    const found = myStep(params.id, params.stepId);
    if (found instanceof Response) return found;
    if (found.done_at !== null)
      return error(409, "step_already_done", `'${found.text}' is already done.`);
    found.done_at = new Date().toISOString();
    return HttpResponse.json(publicStep(found));
  }),

  http.post(`${API}/projects/:id/checklist-steps/:stepId/reopen`, ({ params }) => {
    const found = myStep(params.id, params.stepId);
    if (found instanceof Response) return found;
    if (found.done_at === null) return error(409, "step_not_done", `'${found.text}' is not done.`);
    found.done_at = null;
    return HttpResponse.json(publicStep(found));
  }),

  http.post(`${API}/projects/:id/checklist-steps/:stepId/move`, async ({ params, request }) => {
    const found = myStep(params.id, params.stepId);
    if (found instanceof Response) return found;
    const { position } = (await request.json()) as { position: number };
    const others = liveSteps(found.project_id).filter((s) => s.id !== found.id);
    others.splice(Math.min(position, others.length + 1) - 1, 0, found);
    renumber(found.project_id, others);
    return HttpResponse.json(publicStep(found));
  }),

  http.delete(`${API}/projects/:id/checklist-steps/:stepId`, ({ params }) => {
    const found = myStep(params.id, params.stepId);
    if (found instanceof Response) return found;
    found.removed = true;
    renumber(found.project_id);
    return new HttpResponse(null, { status: 204 });
  }),
];
