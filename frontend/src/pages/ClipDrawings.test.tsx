import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { Clip } from "../api/client";
import {
  fake,
  seedClip,
  seedClipOnBoard,
  seedPatterns,
  seedStroke,
  seedUser,
} from "../test/handlers";
import { placeOnScreen } from "../test/pointer";
import { renderRoute } from "../test/render";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her pattern is id 2.
const PATTERN = 2;

function seedOwnPattern(): void {
  seedPatterns(1, seedUser().id);
}

// A default clip covers x 0.1 to 0.6 and y 0.2 to 0.45 of page 1.
const BLUE_LINE: Clip["strokes_snapshot"][number] = {
  points: [
    [0.2, 0.3],
    [0.4, 0.35],
  ],
  color: "#1e88e5",
  width: 0.004,
};

/** Press at `from`, move to `to`, and let go, on a surface over page 1 at (0, 0), 500 x 1000. */
async function dragAcross(
  user: ReturnType<typeof userEvent.setup>,
  surface: HTMLElement,
  from: [number, number],
  to: [number, number],
) {
  placeOnScreen(surface, { left: 0, top: 0, width: 500, height: 1000 });
  await user.pointer([
    { keys: "[MouseLeft>]", target: surface, coords: { clientX: from[0], clientY: from[1] } },
    { target: surface, coords: { clientX: to[0], clientY: to[1] } },
    { keys: "[/MouseLeft]", target: surface, coords: { clientX: to[0], clientY: to[1] } },
  ]);
}

describe("Drawings in clips", () => {
  it("keeps a line drawn on the PDF in a clip made over it", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);

    // She draws from (0.3, 0.3) to (0.5, 0.35) of page 1...
    await user.click(await screen.findByRole("button", { name: "Draw" }));
    await dragAcross(
      user,
      screen.getByRole("application", { name: "Draw on page 1" }),
      [150, 300],
      [250, 350],
    );
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Draw" }));

    // ...then clips x 0.1 to 0.6, y 0.25 to 0.4 around it.
    await user.click(screen.getByRole("button", { name: "Clip an area" }));
    await dragAcross(
      user,
      screen.getByRole("application", { name: "Select an area on page 1" }),
      [50, 250],
      [300, 400],
    );
    await user.click(screen.getByRole("button", { name: "Save clip" }));
    await screen.findByText("Clip saved. Switch to Clips to see it.");
    await user.click(screen.getByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    const saved = await screen.findByRole("list", { name: "Saved clips" });

    // The side bar's picture is hidden from screen readers, which use "Add to board".
    expect(
      await within(saved).findByRole("img", {
        name: "Drawings in this clip: 1 line",
        hidden: true,
      }),
    ).toBeVisible();
    expect(fake.clips[0]?.strokes_snapshot).toHaveLength(1);
  });

  it("draws the clip's saved copy of the lines on the whiteboard, in their colour", async () => {
    seedOwnPattern();
    // No lines on the page now: the clip shows the copy it saved, not the page.
    seedClipOnBoard(PATTERN, { title: "Yardage", strokes_snapshot: [BLUE_LINE] });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);

    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    const clip = await screen.findByRole("button", { name: "Yardage, page 1" });

    const drawings = await within(clip).findByRole("img", {
      name: "Drawings in this clip: 1 line",
    });
    expect(drawings.querySelector("polyline")).toHaveAttribute("stroke", "#1e88e5");
  });

  it("leaves a clip made before the line was drawn as just the PDF", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    seedStroke(PATTERN, { page_number: 1, points: BLUE_LINE.points });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);

    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    const clip = await screen.findByRole("button", { name: "Yardage, page 1" });

    expect(
      within(clip).queryByRole("img", { name: /^Drawings in this clip:/ }),
    ).not.toBeInTheDocument();
  });

  it("shows the drawings on a clip's preview in the library", async () => {
    seedOwnPattern();
    seedClip(PATTERN, {
      title: "Yardage",
      strokes_snapshot: [BLUE_LINE, { ...BLUE_LINE, points: [[0.3, 0.4]] }],
    });
    renderRoute("/patterns?view=clips");

    const card = (await screen.findByRole("img", { name: "Preview of Yardage" })).closest("li");
    if (!card) throw new Error("The preview is not in a card.");

    expect(
      await within(card).findByRole("img", { name: "Drawings in this clip: 2 lines" }),
    ).toBeVisible();
  });
});
