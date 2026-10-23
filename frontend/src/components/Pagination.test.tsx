import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";

import { Pagination, readPage } from "./Pagination";

function showPages(initial: string, page: number, total: number) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Pagination path="/patterns" page={page} total={total} />
    </MemoryRouter>,
  );
}

describe("library pagination", () => {
  it("omits navigation for an empty list", () => {
    showPages("/patterns", 1, 0);
    expect(screen.queryByRole("navigation", { name: "Pages" })).not.toBeInTheDocument();
  });

  it("omits navigation when all results fit on one page", () => {
    showPages("/patterns", 1, 25);
    expect(screen.queryByRole("navigation", { name: "Pages" })).not.toBeInTheDocument();
  });

  it("shows Next but no Previous on the first of two pages", () => {
    showPages("/patterns?view=clips", 1, 26);
    expect(screen.getByText("Page 1 of 2")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Previous page" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute(
      "href",
      "/patterns?view=clips&page=2",
    );
  });

  it("shows Previous but no Next on the last page", () => {
    showPages("/patterns?view=clips&page=2", 2, 26);
    expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute(
      "href",
      "/patterns?view=clips&page=1",
    );
    expect(screen.queryByRole("link", { name: "Next page" })).not.toBeInTheDocument();
  });

  it("preserves search and tag filters while moving in either direction", () => {
    showPages("/patterns?q=coat&tag=Yardage&page=2", 2, 75);
    expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute(
      "href",
      "/patterns?q=coat&tag=Yardage&page=1",
    );
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute(
      "href",
      "/patterns?q=coat&tag=Yardage&page=3",
    );
  });

  it.each(["", "0", "-3", "2.5", "cat", "Infinity", "NaN"])(
    "normalizes invalid page=%s to page one",
    (value) => {
      const params = new URLSearchParams();
      if (value) params.set("page", value);
      expect(readPage(params)).toBe(1);
    },
  );

  it("retains a valid whole-number page", () => {
    expect(readPage(new URLSearchParams("page=17"))).toBe(17);
  });
});
