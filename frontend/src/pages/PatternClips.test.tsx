import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { fakePdf } from "../test/fakePdf";
import {
  error,
  fake,
  seedClip,
  seedClipOnBoard,
  seedPatterns,
  seedOwnProject,
  seedFiled,
  seedUser,
  TEST_PASSWORD,
} from "../test/handlers";
import { placeOnScreen } from "../test/pointer";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her patterns are ids 2, 3, ...
const PATTERN_A = 2;
const PATTERN_B = 3;

function seedOwnPatterns(count = 1): number {
  const owner = seedUser();
  seedPatterns(count, owner.id);
  return owner.id;
}

async function openClipsView(user: UserEvent, patternId = PATTERN_A) {
  renderRoute(`/patterns/${String(patternId)}`);
  await user.click(await screen.findByRole("button", { name: "Clips" }));
}

/** The sidebar's list of the pattern's saved clips. */
const savedList = () => screen.findByRole("list", { name: "Pattern clips" });

async function turnOnClipTool(user: UserEvent) {
  renderRoute(`/patterns/${String(PATTERN_A)}`);
  await user.click(await screen.findByRole("button", { name: "Clip an area" }));
}

/** Activating the clip tool must leave the first page one Tab away. */
async function tabToFirstClipPage(user: UserEvent): Promise<HTMLElement> {
  const page = screen.getByRole("application", { name: "Select an area on page 1" });
  expect(screen.getByRole("button", { name: "Clip an area" })).toHaveFocus();
  await user.tab();
  expect(page).toHaveFocus();
  return page;
}

/** Drag across page 1, which sits at (0, 0) on screen, 500 x 1000 pixels. */
async function dragOnPageOne(
  user: UserEvent,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const page = screen.getByRole("application", { name: "Select an area on page 1" });
  placeOnScreen(page, { left: 0, top: 0, width: 500, height: 1000 });
  await user.pointer([
    { keys: "[MouseLeft>]", target: page, coords: { clientX: from.x, clientY: from.y } },
    { target: page, coords: { clientX: to.x, clientY: to.y } },
    { keys: "[/MouseLeft]", target: page, coords: { clientX: to.x, clientY: to.y } },
  ]);
}

// Rounded, so 0.39999999999999997 from a drag's arithmetic compares equal to 0.4.
const round = (fraction: number) => Math.round(fraction * 1e6) / 1e6;

const savedClips = () =>
  fake.clips.map(({ page_number, x, y, width, height, title }) => ({
    page_number,
    x: round(x),
    y: round(y),
    width: round(width),
    height: round(height),
    title,
  }));

describe("Switching between the PDF and Clips", () => {
  it("shows the PDF first, then only the clips, then the PDF again", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN_A, { title: "Yardage" });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);

    expect(await screen.findAllByRole("figure")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "File" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Clips" }));

    expect(await screen.findByRole("button", { name: "Yardage, page 1" })).toBeVisible();
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clips" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "File" }));

    expect(await screen.findAllByRole("figure")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Yardage, page 1" })).not.toBeInTheDocument();
  });

  it("remembers the Clips tab after signing out and back in", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN_A, { title: "Yardage" });
    const user = userEvent.setup();

    renderRoute(`/patterns/${String(PATTERN_A)}`);

    await user.click(await screen.findByRole("button", { name: "Clips" }));
    expect(await screen.findByRole("button", { name: "Yardage, page 1" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();

    await user.type(screen.getByLabelText("Username or email"), "sarah_sews");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      const clipsButton = screen.queryByRole("button", { name: "Clips" });
      const patternLink = screen.queryByRole("link", { name: "Pattern 1" });

      expect(clipsButton ?? patternLink).not.toBeNull();
    });

    const patternLink = screen.queryByRole("link", { name: "Pattern 1" });
    if (patternLink) {
      await user.click(patternLink);
    }

    expect(await screen.findByRole("button", { name: "Yardage, page 1" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Clips" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  });
});

describe("Clip descriptions", () => {
  it("autosaves List View text and keeps it when the list is reopened", async () => {
    seedOwnPatterns();
    const clip = seedClip(PATTERN_A, { title: "Yardage" });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    await user.type(screen.getByRole("textbox", { name: "Clip description" }), "Use two layers");
    await waitFor(() => {
      expect(fake.clips.find((item) => item.id === clip.id)?.description).toBe("Use two layers");
    });
    await user.click(screen.getByRole("button", { name: "File" }));
    await user.click(screen.getByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    expect(screen.getByRole("textbox", { name: "Clip description" })).toHaveValue("Use two layers");
  });

  it("allows long free-text descriptions with no maxlength", async () => {
    seedOwnPatterns();
    const clip = seedClip(PATTERN_A, { title: "Collar" });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Collar, page 1" }));
    const text = "Important cutting instruction. ".repeat(160);
    const field = screen.getByRole("textbox", { name: "Clip description" });
    expect(field).not.toHaveAttribute("maxlength");
    fireEvent.change(field, { target: { value: text } });
    await waitFor(() => {
      expect(fake.clips.find((item) => item.id === clip.id)?.description).toBe(text);
    });
  });

  it("reports a server autosave failure and retains the user's draft", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Collar" });
    server.use(
      http.patch("*/api/v1/patterns/:id/clips/:clipId/description", () =>
        error(503, "service_unavailable", "Try again later."),
      ),
    );
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Collar, page 1" }));
    const field = screen.getByRole("textbox", { name: "Clip description" });
    await user.type(field, "Don't lose this");
    expect(await screen.findByText(/Description not saved/)).toBeVisible();
    expect(field).toHaveValue("Don't lose this");
    expect(screen.getByRole("button", { name: "Retry description save" })).toBeVisible();
  });
});

describe("Clips view", () => {
  it("shows only a list, with no Whiteboard or layout switch", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Yardage" });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    expect(await screen.findByRole("list", { name: "Pattern clips" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Whiteboard" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "List" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    expect(screen.getByRole("group", { name: "Details for Yardage" })).toBeVisible();
  });

  it("shows project-specific clips and filters them without a whiteboard", async () => {
    const ownerId = seedOwnPatterns();
    const project = seedOwnProject(ownerId, { name: "Blue coat" });
    seedFiled(project.id, PATTERN_A);
    seedClip(PATTERN_A, { title: "Sleeve", project_id: project.id });
    seedClip(PATTERN_A, { title: "Collar", project_id: null });
    const user = userEvent.setup();
    await openClipsView(user);
    expect(await screen.findByRole("button", { name: "Sleeve, page 1" })).toBeVisible();
    expect(screen.getByText("Project: Blue coat")).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Filter clips by project"), String(project.id));
    expect(screen.getByRole("button", { name: "Sleeve, page 1" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Collar, page 1" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filter clips by project"), "unassigned");
    expect(screen.getByRole("button", { name: "Collar, page 1" })).toBeVisible();
  });

  it("offers a clear way back to all clips when a project filter has no matches", async () => {
    const ownerId = seedOwnPatterns();
    const project = seedOwnProject(ownerId, { name: "Blue coat" });
    seedFiled(project.id, PATTERN_A);
    seedClip(PATTERN_A, { title: "Sleeve", project_id: project.id });
    const user = userEvent.setup();
    await openClipsView(user);

    await user.selectOptions(screen.getByLabelText("Filter clips by project"), "unassigned");
    expect(screen.getByText("No clips in the selected project.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Show all clips" }));
    expect(screen.getByRole("button", { name: "Sleeve, page 1" })).toBeVisible();
    expect(screen.getByLabelText("Filter clips by project")).toHaveValue("all");
  });

  it("assigns a clip to a filed project from list details", async () => {
    const ownerId = seedOwnPatterns();
    const project = seedOwnProject(ownerId, { name: "Red jacket" });
    seedFiled(project.id, PATTERN_A);
    seedClip(PATTERN_A, { title: "Pattern piece", project_id: null });
    const user = userEvent.setup();
    await openClipsView(user);
    await user.click(await screen.findByRole("button", { name: "Pattern piece, page 1" }));
    const details = screen.getByRole("group", { name: "Details for Pattern piece" });
    await user.selectOptions(within(details).getByLabelText("Project"), String(project.id));
    await waitFor(() => {
      expect(screen.getByText("Project: Red jacket")).toBeVisible();
    });
  });

  it("opens a clip's source page from its list details", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Collar", page_number: 3 });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(await screen.findByRole("button", { name: "Collar, page 3" }));
    await user.click(screen.getByRole("button", { name: /^Show in file$/ }));
    expect(await screen.findByRole("figure", { name: "Page 3 of 3" })).toBeVisible();
  });

  it("shows a loading message while the clips load", async () => {
    seedOwnPatterns();
    server.use(
      http.get("*/api/v1/patterns/:id/clips", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    const user = userEvent.setup();
    await openClipsView(user);

    expect(await screen.findByText("Loading clips…")).toHaveAttribute("role", "status");
  });

  it("explains how to make a clip when there are none", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await openClipsView(user);

    expect(await screen.findByRole("heading", { name: "No clips yet" })).toBeVisible();
    expect(
      screen.getByText(/press “Clip an area”, and drag over the part of a page/),
    ).toBeVisible();
  });

  it("shows an error with a retry that works when the clips fail to load", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN_A, { title: "Yardage" });
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns/:id/clips", () => {
        if (fail) return error(500, "server_error", "The server failed.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    await openClipsView(user);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load the clips. The server failed.");

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("button", { name: "Yardage, page 1" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("lists each saved clip by its title and page, oldest first", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Yardage", page_number: 2 });
    seedClip(PATTERN_A, { title: null, page_number: 3 });
    const user = userEvent.setup();
    await openClipsView(user);

    const cards = within(await savedList()).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    const [first, second] = cards as [HTMLElement, HTMLElement];
    expect(first).toHaveTextContent("YardagePage 2");
    expect(within(first).getByRole("button", { name: "Yardage, page 2" })).toBeVisible();
    expect(second).toHaveTextContent("Untitled clipPage 3");
  });

  it("says when a clip's page can't be drawn", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { page_number: 2 });
    fakePdf.brokenPages = new Set([2]);
    const user = userEvent.setup();
    await openClipsView(user);

    expect(await screen.findByText("This clip couldn’t be shown.")).toHaveAttribute(
      "role",
      "alert",
    );
  });

  it("loads every clip page so clips after the first100 remain available", async () => {
    seedOwnPatterns();
    for (let i = 0; i < 101; i++) seedClip(PATTERN_A, { title: `Clip ${String(i + 1)}` });
    const user = userEvent.setup();
    await openClipsView(user);

    const list = await savedList();
    expect(within(list).getByRole("button", { name: "Clip 101, page 1" })).toBeVisible();
    expect(within(list).getAllByRole("listitem")).toHaveLength(101);
    expect(screen.queryByText("Showing the first 100 of 101 clips.")).not.toBeInTheDocument();
  });

  it("shows only the open pattern's clips", async () => {
    seedOwnPatterns(2);
    seedClip(PATTERN_A, { title: "A's yardage" });
    seedClip(PATTERN_B, { title: "B's yardage" });
    const user = userEvent.setup();

    await openClipsView(user, PATTERN_A);
    const list = await savedList();
    expect(within(list).getByRole("button", { name: "A's yardage, page 1" })).toBeVisible();
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("B's yardage")).not.toBeInTheDocument();
  });

  it("shows only the other pattern's clips when that pattern is open", async () => {
    seedOwnPatterns(2);
    seedClip(PATTERN_A, { title: "A's yardage" });
    seedClip(PATTERN_B, { title: "B's yardage" });
    const user = userEvent.setup();

    await openClipsView(user, PATTERN_B);
    const list = await savedList();
    expect(within(list).getByRole("button", { name: "B's yardage, page 1" })).toBeVisible();
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("A's yardage")).not.toBeInTheDocument();
  });
});

describe("Editing clips in the list", () => {
  it("renames a clip without changing its coordinates", async () => {
    seedOwnPatterns();
    const clip = seedClip(PATTERN_A, { title: "Yardage", x: 0.1, y: 0.2 });
    const user = userEvent.setup();
    await openClipsView(user);
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    await user.click(screen.getByRole("button", { name: "Rename" }));
    await user.clear(screen.getByLabelText("Clip title"));
    await user.type(screen.getByLabelText("Clip title"), "Fabric requirements");
    await user.click(screen.getByRole("button", { name: "Save clip title" }));
    expect(
      await screen.findByRole("button", { name: "Fabric requirements, page 1" }),
    ).toBeVisible();
    expect(fake.clips.find((item) => item.id === clip.id)?.x).toBe(0.1);
    expect(fake.clips.find((item) => item.id === clip.id)?.y).toBe(0.2);
  });

  it("refuses a title longer than 200 characters", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Yardage" });
    const user = userEvent.setup();
    await openClipsView(user);
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    await user.click(screen.getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Clip title"), { target: { value: "x".repeat(201) } });
    await user.click(screen.getByRole("button", { name: "Save clip title" }));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(fake.clips[0]?.title).toBe("Yardage");
  });

  it("keeps a clip if deletion is cancelled and only removes it on confirmation", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Yardage" });
    seedClip(PATTERN_A, { title: "Sizing chart" });
    const user = userEvent.setup();
    await openClipsView(user);
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Yardage, page 1" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete clip" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Yardage, page 1" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Sizing chart, page 1" })).toBeVisible();
  });

  it("edits clip tags without a whiteboard", async () => {
    seedOwnPatterns();
    seedClip(PATTERN_A, { title: "Yardage" });
    const user = userEvent.setup();
    await openClipsView(user);
    await user.click(screen.getByRole("button", { name: "Yardage, page 1" }));
    await user.click(screen.getByRole("button", { name: "Edit tags" }));
    await user.type(screen.getByLabelText("Clip tag"), "Sizing");
    await user.click(screen.getByRole("button", { name: "Add clip tag" }));
    await user.click(screen.getByRole("button", { name: "Save clip tags" }));
    await waitFor(() => {
      expect(fake.clips[0]?.tags).toEqual(["Sizing"]);
    });
  });
});

describe("Making a clip", () => {
  it("saves the area she drags over, with the title she gives it", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 300, y: 250 }, { x: 100, y: 100 });
    const title = screen.getByLabelText("Clip title (optional)");
    expect(title).toHaveFocus();
    await user.type(title, "Yardage");
    await user.click(screen.getByRole("button", { name: "Save clip" }));

    expect(await screen.findByText("Clip saved. Switch to Clips to see it.")).toBeVisible();
    expect(screen.queryByLabelText("Clip title (optional)")).not.toBeInTheDocument();
    expect(savedClips()).toEqual([
      { page_number: 1, x: 0.2, y: 0.1, width: 0.4, height: 0.15, title: "Yardage" },
    ]);

    // A new clip waits in the sidebar; it isn't put on the board for her.
    await user.click(screen.getByRole("button", { name: "Clips" }));
    expect(
      within(await savedList()).getByRole("button", { name: "Yardage, page 1" }),
    ).toBeVisible();
    expect(fake.boardItems.get(PATTERN_A) ?? []).toEqual([]);
  });

  it("files a new clip under the project the file was opened from", async () => {
    const ownerId = seedOwnPatterns();
    seedFiled(seedOwnProject(ownerId, { name: "Blue coat" }).id, PATTERN_A);
    const project = seedOwnProject(ownerId, { name: "Red jacket" });
    seedFiled(project.id, PATTERN_A);
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}?project=${String(project.id)}`);
    await user.click(await screen.findByRole("button", { name: "Clip an area" }));

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 300, y: 250 });
    expect(screen.getByRole("combobox", { name: "Project for this clip" })).toHaveDisplayValue(
      "Red jacket",
    );
    await user.click(screen.getByRole("button", { name: "Save clip" }));

    expect(await screen.findByText("Clip saved. Switch to Clips to see it.")).toBeVisible();
    expect(fake.clips[0]?.project_id).toBe(project.id);
  });

  it("leaves a new clip unassigned when the file wasn't opened from a project", async () => {
    const ownerId = seedOwnPatterns();
    seedFiled(seedOwnProject(ownerId, { name: "Blue coat" }).id, PATTERN_A);
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 300, y: 250 });
    expect(screen.getByRole("combobox", { name: "Project for this clip" })).toHaveDisplayValue(
      "Unassigned",
    );
    await user.click(screen.getByRole("button", { name: "Save clip" }));

    expect(await screen.findByText("Clip saved. Switch to Clips to see it.")).toBeVisible();
    expect(fake.clips[0]?.project_id).toBeNull();
  });

  it("saves a clip with no title", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 300, y: 250 });
    await user.click(screen.getByRole("button", { name: "Save clip" }));

    expect(await screen.findByText("Clip saved. Switch to Clips to see it.")).toBeVisible();
    expect(fake.clips).toHaveLength(1);
    expect(fake.clips[0]?.title).toBeNull();
  });

  it("tabs straight to the clipping page even when More is open", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN_A)}`);
    await user.click(await screen.findByRole("button", { name: "More" }));
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Clip an area" }));

    await tabToFirstClipPage(user);
    // The expanded More controls are still in reverse-tab order.
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Zoom in" })).toHaveFocus();
  });

  it("lets her make a clip with only the keyboard", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    const page = await tabToFirstClipPage(user);
    await user.keyboard("{Enter}{ArrowRight}{Shift>}{ArrowDown}{/Shift}{Enter}");
    expect(screen.getByLabelText("Clip title (optional)")).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("Clip saved. Switch to Clips to see it.")).toBeVisible();
    expect(page).toHaveFocus();
    expect(savedClips()).toEqual([
      { page_number: 1, x: 0.27, y: 0.375, width: 0.5, height: 0.27, title: null },
    ]);
  });

  it("removes a keyboard-placed area when she presses Escape on the page", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await tabToFirstClipPage(user);
    await user.keyboard("{Enter}");
    expect(screen.getByRole("form", { name: "Save this clip" })).toBeVisible();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("form", { name: "Save this clip" })).not.toBeInTheDocument();
    expect(screen.getByRole("application", { name: "Select an area on page 1" })).toHaveFocus();
  });

  it("pinching while selecting a clip cancels the draft instead of saving an accidental region", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);
    const page = screen.getByRole("application", { name: "Select an area on page 1" });
    placeOnScreen(page, { left: 0, top: 0, width: 500, height: 1000 });

    fireEvent.pointerDown(page, { pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(page, { pointerId: 1, pointerType: "touch", clientX: 250, clientY: 250 });
    act(() => {
      fireEvent.touchStart(page, {
        touches: [
          { identifier: 1, clientX: 250, clientY: 250 },
          { identifier: 2, clientX: 350, clientY: 250 },
        ],
      });
    });
    fireEvent.pointerUp(page, { pointerId: 1, pointerType: "touch", clientX: 250, clientY: 250 });
    fireEvent.touchEnd(page, { touches: [] });

    expect(screen.queryByRole("form", { name: "Save this clip" })).not.toBeInTheDocument();
    expect(fake.clips).toEqual([]);
    expect(screen.getByRole("button", { name: "Clip an area" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("ignores a click that doesn't drag out an area", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 102, y: 103 });

    expect(screen.queryByLabelText("Clip title (optional)")).not.toBeInTheDocument();
  });

  it("throws the area away when she presses Escape", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 300, y: 250 });
    await user.keyboard("{Escape}");

    expect(screen.queryByLabelText("Clip title (optional)")).not.toBeInTheDocument();
    expect(screen.getByRole("application", { name: "Select an area on page 1" })).toHaveFocus();
    expect(fake.clips).toHaveLength(0);
  });

  it("refuses a title over 200 characters, with the message on the title box", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 300, y: 250 });
    await user.paste("x".repeat(201));
    await user.click(screen.getByRole("button", { name: "Save clip" }));

    const title = screen.getByLabelText("Clip title (optional)");
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveAccessibleDescription(
      expect.stringContaining("Clip titles must be 200 characters or fewer."),
    );
    expect(fake.clips).toHaveLength(0);
  });

  it("keeps her area and title when the save fails", async () => {
    seedOwnPatterns();
    server.use(
      http.post("*/api/v1/patterns/:id/clips", () =>
        error(500, "server_error", "The server failed."),
      ),
    );
    const user = userEvent.setup();
    await turnOnClipTool(user);

    await dragOnPageOne(user, { x: 100, y: 100 }, { x: 300, y: 250 });
    await user.type(screen.getByLabelText("Clip title (optional)"), "Yardage");
    await user.click(screen.getByRole("button", { name: "Save clip" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The clip wasn’t saved. The server failed.",
    );
    expect(screen.getByLabelText("Clip title (optional)")).toHaveValue("Yardage");
  });

  it("stops selecting when she turns the clip tool off", async () => {
    seedOwnPatterns();
    const user = userEvent.setup();
    await turnOnClipTool(user);
    expect(screen.getAllByRole("application")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Clip an area" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Clip an area" }));

    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clip an area" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});
