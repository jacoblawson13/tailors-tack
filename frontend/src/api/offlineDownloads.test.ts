/**
 * Opt-in offline downloads (Sprint 4 items 7 and 8). The real download pass runs
 * against the MSW fake API. Only device storage is replaced, by a small in-memory
 * stand-in, because jsdom has no IndexedDB.
 */
import { http, HttpResponse } from "msw";

import {
  chooseOffline,
  getDownloadProgress,
  requestOfflineSync,
  resetDownloadProgress,
  subscribeToDownloads,
} from "./offlineDownloads";
import {
  fake,
  seedFiled,
  seedNote,
  seedOwnProject,
  seedPatterns,
  seedUser,
} from "../test/handlers";
import { device, resetDevice } from "../test/memoryOfflineStorage";
import { server } from "../test/server";

const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n%fake\n");

vi.mock("../lib/offlineStorage", () => import("../test/memoryOfflineStorage"));

/** Patterns whose stated size matches the fake PDF, so a download is complete. */
function patterns(count: number, ownerId: number) {
  seedPatterns(count, ownerId);
  const made = fake.patterns.slice(-count);
  for (const pattern of made) pattern.file_size_bytes = PDF_BYTES.byteLength;
  return made;
}

let fileRequests: number[];

beforeEach(() => {
  resetDevice();
  resetDownloadProgress();
  vi.stubGlobal("indexedDB", {});
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
  fileRequests = [];
  server.events.on("request:start", ({ request }) => {
    const match = /\/patterns\/(\d+)\/file$/.exec(new URL(request.url).pathname);
    if (match) fileRequests.push(Number(match[1]));
  });
});

afterEach(() => {
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("making a single file available offline (item 8)", () => {
  it("downloads only the chosen file, with its notes and projects", async () => {
    const user = seedUser();
    const [chosen, other] = patterns(2, user.id);
    if (!chosen || !other) throw new Error("Expected two files");
    const note = seedNote(chosen.id, { body: "Lengthen the bodice" });

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);

    expect([...device.patterns.keys()]).toEqual([chosen.id]);
    const saved = device.patterns.get(chosen.id);
    expect(saved?.notes).toEqual([note]);
    expect(await saved?.pdf.text()).toBe("%PDF-1.7\n%fake\n");
    expect(fileRequests).toEqual([chosen.id]);
  });

  it("reports the share of bytes arrived while downloading, then clears it", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    const first = 5;
    server.use(
      http.get("*/api/v1/patterns/:id/file", () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(PDF_BYTES.slice(0, first));
            controller.enqueue(PDF_BYTES.slice(first));
            controller.close();
          },
        });
        return new HttpResponse(stream, { headers: { "Content-Type": "application/pdf" } });
      }),
    );
    const seen: number[] = [];
    const stop = subscribeToDownloads(() => {
      const fraction = getDownloadProgress().files.get(chosen.id);
      if (fraction !== undefined && seen.at(-1) !== fraction) seen.push(fraction);
    });

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);
    stop();

    expect(seen).toEqual([0, first / PDF_BYTES.byteLength, 1]);
    expect(getDownloadProgress().files.size).toBe(0);
    expect(device.patterns.has(chosen.id)).toBe(true);
  });

  it("does not download the PDF again when only its notes changed", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);
    const note = seedNote(chosen.id, { body: "Added later" });

    await requestOfflineSync(user.id);

    expect(fileRequests).toEqual([chosen.id]);
    expect(device.patterns.get(chosen.id)?.notes).toEqual([note]);
  });

  it("saves the choice on her account and deletes the copy when it is removed", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);
    expect(chosen.available_offline).toBe(true);
    const before = fileRequests.length;

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, false);

    expect(chosen.available_offline).toBe(false);
    expect(device.patterns.size).toBe(0);
    expect(device.choices.size).toBe(0);
    expect(fileRequests.length).toBe(before);
  });

  it("downloads on this device what she chose on another device", async () => {
    const user = seedUser();
    const [chosenElsewhere, notChosen] = patterns(2, user.id);
    if (!chosenElsewhere || !notChosen) throw new Error("Expected two files");
    chosenElsewhere.available_offline = true; // Chosen on her iPad.

    await requestOfflineSync(user.id);

    expect([...device.patterns.keys()]).toEqual([chosenElsewhere.id]);
    expect([...device.choices.keys()]).toEqual([`file:${String(chosenElsewhere.id)}`]);
  });

  it("deletes this device's copy when she removed the download on another device", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);
    chosen.available_offline = false; // Removed on her iPad.

    await requestOfflineSync(user.id);

    expect(device.patterns.size).toBe(0);
    expect(device.choices.size).toBe(0);
  });

  it("treats a change another device already made as done", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    chosen.available_offline = true; // The server answers 409 already_available_offline.

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);

    expect(getDownloadProgress().choiceError).toBeNull();
    expect(device.patterns.has(chosen.id)).toBe(true);
  });

  it("says so, and changes nothing on the device, when the choice can't be saved", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    server.use(
      http.post("*/api/v1/patterns/:id/make-available-offline", () =>
        HttpResponse.json({ code: "server_error", detail: "Try again." }, { status: 500 }),
      ),
    );

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);

    expect(getDownloadProgress().choiceError).toContain("Couldn’t make it available offline.");
    expect(device.choices.size).toBe(0);
    expect(device.patterns.size).toBe(0);
  });

  it("forgets a chosen file that was deleted on the server", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);
    fake.patterns = fake.patterns.filter((pattern) => pattern.id !== chosen.id);

    await requestOfflineSync(user.id);

    expect(device.choices.size).toBe(0);
    expect(device.patterns.size).toBe(0);
  });

  it("keeps the older copy and marks the file failed when a download breaks off", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);
    // The file was replaced on the server, but only part of the new one arrives.
    chosen.file_revision = "replaced";
    server.use(
      http.get("*/api/v1/patterns/:id/file", () =>
        HttpResponse.arrayBuffer(PDF_BYTES.slice(0, 3).buffer, {
          headers: { "Content-Type": "application/pdf" },
        }),
      ),
    );

    await requestOfflineSync(user.id);

    expect(device.patterns.get(chosen.id)?.fileRevision).toBe(`revision-${String(chosen.id)}`);
    expect(getDownloadProgress().failed.has(chosen.id)).toBe(true);
  });

  it("never saves a file whose notes list stopped part-way", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    server.use(
      http.get("*/api/v1/patterns/:id/notes", () =>
        HttpResponse.json({ items: [], total: 3, page: 1, page_size: 100 }),
      ),
    );

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);

    expect(device.patterns.size).toBe(0);
    expect(getDownloadProgress().failed.has(chosen.id)).toBe(true);
  });

  it("stops without saving when the server says she is signed out", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    fake.signedInUserId = null;

    await chooseOffline(user.id, { kind: "file", itemId: chosen.id }, true);

    expect(device.patterns.size).toBe(0);
    expect(getDownloadProgress().failed.size).toBe(0);
  });

  it("saves nothing after sign-out revoked a pass that was already running", async () => {
    const user = seedUser();
    const [chosen] = patterns(1, user.id);
    if (!chosen) throw new Error("Expected a file");
    chosen.available_offline = true;
    server.use(
      http.get("*/api/v1/patterns/:id/file", () => {
        device.generation += 1; // Sign-out lands mid-download.
        return new HttpResponse(PDF_BYTES, { headers: { "Content-Type": "application/pdf" } });
      }),
    );

    await requestOfflineSync(user.id);

    expect(device.patterns.size).toBe(0);
  });
});

describe("making a project available offline (item 7)", () => {
  it("downloads every file in the project and nothing from another project", async () => {
    const user = seedUser();
    const [coat, lining, elsewhere] = patterns(3, user.id);
    if (!coat || !lining || !elsewhere) throw new Error("Expected three files");
    const project = seedOwnProject(user.id, { name: "Winter coat" });
    const other = seedOwnProject(user.id, { name: "Lining" });
    seedFiled(project.id, coat.id, "16");
    seedFiled(project.id, lining.id);
    seedFiled(other.id, elsewhere.id);

    await chooseOffline(user.id, { kind: "project", itemId: project.id }, true);

    expect([...device.patterns.keys()].sort()).toEqual([coat.id, lining.id].sort());
    expect(device.projects.get(project.id)?.files.map((f) => f.size)).toEqual(["16", null]);
    expect(device.projects.get(project.id)?.chosenId).toBe(project.id);
    expect([...device.projects.keys()]).toEqual([project.id]);
    expect(fileRequests).not.toContain(elsewhere.id);
  });

  it("picks up a file added to the project later", async () => {
    const user = seedUser();
    const [first, later] = patterns(2, user.id);
    if (!first || !later) throw new Error("Expected two files");
    const project = seedOwnProject(user.id);
    seedFiled(project.id, first.id);
    await chooseOffline(user.id, { kind: "project", itemId: project.id }, true);

    seedFiled(project.id, later.id);
    await requestOfflineSync(user.id);

    expect([...device.patterns.keys()].sort()).toEqual([first.id, later.id].sort());
  });

  it("keeps a file chosen on its own when its project's download is removed", async () => {
    const user = seedUser();
    const [shared, onlyInProject] = patterns(2, user.id);
    if (!shared || !onlyInProject) throw new Error("Expected two files");
    const project = seedOwnProject(user.id);
    seedFiled(project.id, shared.id);
    seedFiled(project.id, onlyInProject.id);
    await chooseOffline(user.id, { kind: "project", itemId: project.id }, true);
    await chooseOffline(user.id, { kind: "file", itemId: shared.id }, true);

    await chooseOffline(user.id, { kind: "project", itemId: project.id }, false);

    expect([...device.patterns.keys()]).toEqual([shared.id]);
    expect(device.projects.size).toBe(0);
  });

  it("forgets a project that was deleted on the server, and the files only it kept", async () => {
    const user = seedUser();
    const [file] = patterns(1, user.id);
    if (!file) throw new Error("Expected a file");
    const project = seedOwnProject(user.id);
    seedFiled(project.id, file.id);
    await chooseOffline(user.id, { kind: "project", itemId: project.id }, true);
    fake.ownProjects = fake.ownProjects.filter((p) => p.id !== project.id);

    await requestOfflineSync(user.id);

    expect(device.choices.size).toBe(0);
    expect(device.projects.size).toBe(0);
    expect(device.patterns.size).toBe(0);
  });
});
