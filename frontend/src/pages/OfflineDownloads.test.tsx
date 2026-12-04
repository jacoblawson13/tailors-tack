/**
 * Sprint 4 items 7 and 8: "Make available offline" for projects and single files,
 * a green circle that fills while downloading and shows a check once downloaded,
 * and downloaded projects readable on the Projects page while offline.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";

import type { User } from "../api/client";
import { resetDownloadProgress } from "../api/offlineDownloads";
import { OfflineBadge } from "../components/OfflineBadge";
import {
  fake,
  seedFiled,
  seedOwnProject,
  seedPatterns,
  seedSteps,
  seedUser,
} from "../test/handlers";
import { device, resetDevice } from "../test/memoryOfflineStorage";
import { renderRoute } from "../test/render";

vi.mock("../lib/offlineStorage", () => import("../test/memoryOfflineStorage"));

const PDF_SIZE = new TextEncoder().encode("%PDF-1.7\n%fake\n").byteLength;
const original = Object.getOwnPropertyDescriptor(navigator, "onLine");
let online = true;

beforeEach(() => {
  resetDevice();
  resetDownloadProgress();
  vi.stubGlobal("indexedDB", {});
  online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
});

afterEach(() => {
  // TanStack Query hears the "offline" event too and would pause the next test's queries.
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  if (original) Object.defineProperty(navigator, "onLine", original);
  else Reflect.deleteProperty(navigator, "onLine");
});

function files(count: number, owner: User) {
  seedPatterns(count, owner.id);
  const made = fake.patterns.slice(-count);
  for (const pattern of made) pattern.file_size_bytes = PDF_SIZE;
  return made;
}

async function chooseFromMenu(menuName: string, item: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: menuName }));
  await user.click(screen.getByRole("menuitem", { name: item }));
}

describe("the download circle", () => {
  it("fills in while downloading and shows a check once downloaded", () => {
    const base = { chosen: true, inChosenProject: false };
    const { rerender } = render(
      <OfflineBadge status={{ ...base, state: "downloading", fraction: 0.4 }} />,
    );
    expect(screen.getByRole("img", { name: "Downloading, 40%" })).toBeVisible();

    rerender(<OfflineBadge status={{ ...base, state: "downloaded", fraction: 1 }} />);
    expect(screen.getByRole("img", { name: "Downloaded" })).toBeVisible();

    rerender(<OfflineBadge status={{ ...base, state: "failed", fraction: 0 }} />);
    expect(screen.getByRole("img", { name: /didn’t finish/ })).toBeVisible();

    rerender(<OfflineBadge status={{ ...base, chosen: false, state: "none", fraction: 0 }} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("a single file (item 8)", () => {
  it("downloads from the library ⋯ menu, shows the circle, and can be removed", async () => {
    const owner = seedUser();
    const [pattern] = files(1, owner);
    if (!pattern) throw new Error("Expected a file");
    renderRoute("/patterns");
    const row = (await screen.findByRole("link", { name: pattern.title })).closest("li");
    if (!row) throw new Error("Expected a library row");
    expect(within(row).queryByRole("img", { name: "Downloaded" })).not.toBeInTheDocument();

    await chooseFromMenu(`More for ${pattern.title}`, "Make available offline");

    expect(await within(row).findByRole("img", { name: "Downloaded" })).toBeVisible();
    expect(device.patterns.has(pattern.id)).toBe(true);

    await chooseFromMenu(`More for ${pattern.title}`, "Remove download");

    await screen.findByRole("button", { name: `More for ${pattern.title}` });
    expect(within(row).queryByRole("img", { name: "Downloaded" })).not.toBeInTheDocument();
    expect(device.patterns.size).toBe(0);
  });

  it("downloads from the file page", async () => {
    const owner = seedUser();
    const [pattern] = files(1, owner);
    if (!pattern) throw new Error("Expected a file");
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(pattern.id)}`);

    await user.click(await screen.findByRole("button", { name: "Make available offline" }));

    expect(await screen.findByRole("img", { name: "Downloaded" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Remove download" })).toBeVisible();
  });

  it("no longer saves a file just because it was opened", async () => {
    const owner = seedUser();
    const [pattern] = files(1, owner);
    if (!pattern) throw new Error("Expected a file");
    renderRoute(`/patterns/${String(pattern.id)}`);

    await screen.findByRole("button", { name: "Make available offline" });
    expect(device.patterns.size).toBe(0);
  });
});

describe("choices follow her account to every device", () => {
  it("downloads what she chose elsewhere as soon as she is signed in here", async () => {
    const owner = seedUser();
    const [chosen, other] = files(2, owner);
    if (!chosen || !other) throw new Error("Expected two files");
    chosen.available_offline = true; // Chosen on another device, or before signing out.
    renderRoute("/patterns");

    const row = (await screen.findByRole("link", { name: chosen.title })).closest("li");
    if (!row) throw new Error("Expected a library row");
    expect(await within(row).findByRole("img", { name: "Downloaded" })).toBeVisible();
    expect([...device.patterns.keys()]).toEqual([chosen.id]);
  });

  it("offers no change to downloads while offline, since the choice is saved online", async () => {
    const owner = seedUser();
    const [pattern] = files(1, owner);
    if (!pattern) throw new Error("Expected a file");
    renderRoute(`/patterns/${String(pattern.id)}`);
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Make available offline" }));
    await screen.findByRole("button", { name: "Remove download" });

    device.user = owner;
    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Remove download" })).toBeNull();
    });
    expect(screen.getByRole("img", { name: "Downloaded" })).toBeVisible();
  });
});

describe("a whole project (item 7)", () => {
  it("downloads its files from the project ⋯ menu and marks each one", async () => {
    const owner = seedUser();
    const [first, second, notInIt] = files(3, owner);
    if (!first || !second || !notInIt) throw new Error("Expected three files");
    const project = seedOwnProject(owner.id, { name: "Winter coat" });
    seedFiled(project.id, first.id);
    seedFiled(project.id, second.id);
    renderRoute("/projects");

    await chooseFromMenu("More for Winter coat", "Make available offline");

    const grid = await screen.findByRole("list", { name: "Your projects" });
    expect(await within(grid).findByRole("img", { name: "Downloaded" })).toBeVisible();
    expect([...device.patterns.keys()].sort()).toEqual([first.id, second.id].sort());

    await userEvent.setup().click(within(grid).getByRole("link", { name: /Winter coat/ }));
    const inside = await screen.findByRole("list", { name: "Files" });
    expect(await within(inside).findAllByRole("img", { name: "Downloaded" })).toHaveLength(2);
    // A file kept by its project has no menu item of its own to remove it.
    await userEvent.setup().click(screen.getByRole("button", { name: `More for ${first.title}` }));
    expect(screen.queryByRole("menuitem", { name: /offline|Remove download/ })).toBeNull();
  });
});

describe("a file kept by a downloaded project", () => {
  it("says the project is available offline in place of its own button", async () => {
    const owner = seedUser();
    const [pattern] = files(1, owner);
    if (!pattern) throw new Error("Expected a file");
    const project = seedOwnProject(owner.id, { name: "Winter coat" });
    seedFiled(project.id, pattern.id);
    const projects = renderRoute("/projects");
    await chooseFromMenu("More for Winter coat", "Make available offline");
    const grid = await screen.findByRole("list", { name: "Your projects" });
    await within(grid).findByRole("img", { name: "Downloaded" });
    projects.unmount();

    renderRoute(`/patterns/${String(pattern.id)}?project=${String(project.id)}`);

    expect(await screen.findByText("Project is available offline")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Make available offline" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove download" })).toBeNull();
  });
});

describe("Projects while offline", () => {
  it("lists only downloaded projects and opens one to read its files", async () => {
    const owner = seedUser();
    const [pattern] = files(1, owner);
    if (!pattern) throw new Error("Expected a file");
    const kept = seedOwnProject(owner.id, { name: "Winter coat" });
    seedOwnProject(owner.id, { name: "Not downloaded" });
    seedFiled(kept.id, pattern.id, "16");
    renderRoute("/projects");
    await chooseFromMenu("More for Winter coat", "Make available offline");
    await screen.findByRole("img", { name: "Downloaded" });
    device.user = owner;
    online = false;
    window.dispatchEvent(new Event("offline"));

    await screen.findByText(/Showing the projects downloaded to this device/);
    const grid = await screen.findByRole("list", { name: "Your projects" });
    expect(within(grid).getByRole("link", { name: /Winter coat/ })).toBeVisible();
    expect(within(grid).queryByText("Not downloaded")).not.toBeInTheDocument();

    await userEvent.setup().click(within(grid).getByRole("link", { name: /Winter coat/ }));
    expect(await screen.findByRole("heading", { name: "Winter coat" })).toBeVisible();
    const inside = screen.getByRole("list", { name: "Files" });
    expect(within(inside).getByText("Size 16")).toBeVisible();
    expect(within(inside).getByRole("img", { name: "Downloaded" })).toBeVisible();
  });

  it("shows a downloaded project's checklist read-only, with what was done", async () => {
    const owner = seedUser();
    const kept = seedOwnProject(owner.id, { name: "Winter coat" });
    seedSteps(kept.id, [{ text: "Cut the fabric", done: true }, "Sew"]);
    renderRoute("/projects");
    await chooseFromMenu("More for Winter coat", "Make available offline");
    await screen.findByRole("img", { name: "Downloaded" });
    device.user = owner;
    online = false;
    window.dispatchEvent(new Event("offline"));

    await screen.findByText(/Showing the projects downloaded to this device/);
    const grid = await screen.findByRole("list", { name: "Your projects" });
    expect(within(grid).getByText("1 of 2 steps done")).toBeVisible();
    await userEvent.setup().click(within(grid).getByRole("link", { name: /Winter coat/ }));

    const checklist = await screen.findByRole("region", { name: "Checklist" });
    expect(within(checklist).getByText(/1 of 2 steps done/)).toBeVisible();
    expect(within(checklist).getByText(/Ticking steps needs a connection/)).toBeVisible();
    const steps = within(within(checklist).getByRole("list", { name: "Steps" })).getAllByRole(
      "listitem",
    );
    expect(steps.map((step) => step.textContent)).toEqual([
      "✓Cut the fabric, done",
      "○Sew, not done",
    ]);
    expect(within(checklist).queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("says how to download one when nothing is on this device", async () => {
    const owner = seedUser();
    device.user = owner;
    online = false;
    renderRoute("/projects");

    expect(
      await screen.findByRole("heading", { name: "No projects on this device" }),
    ).toBeVisible();
  });
});
