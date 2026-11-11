import { act, screen, within } from "@testing-library/react";

import { seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";

/** The offline signal is about this device, not a guarantee the API is reachable. */
describe("Story 10 — connection indicator (AT-10.7)", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "onLine");
  let online = true;

  beforeEach(() => {
    online = true;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => online,
    });
  });

  afterEach(() => {
    if (original) Object.defineProperty(navigator, "onLine", original);
    else Reflect.deleteProperty(navigator, "onLine");
  });

  it("displays a readable offline message when the device is already disconnected", async () => {
    online = false;
    seedUser();
    renderRoute("/patterns");

    await screen.findByRole("heading", { name: "My library" });
    const status = within(screen.getByRole("banner")).getByRole("status");
    expect(status).toHaveTextContent("Offline mode");
    expect(status).toHaveTextContent("Saved files are readable; editing resumes when connected.");
  });

  it("keeps the Library destination available while offline", async () => {
    online = false;
    seedUser();
    renderRoute("/patterns");

    const main = await screen.findByRole("navigation", { name: "Main" });
    expect(await within(main).findByRole("link", { name: "Library" })).toHaveAttribute(
      "href",
      "/patterns",
    );
    expect(within(main).queryByRole("link", { name: "Projects" })).not.toBeInTheDocument();
  });

  it("shows the message on disconnection and clears it when connectivity returns", async () => {
    seedUser();
    renderRoute("/patterns");

    await screen.findByRole("heading", { name: "My library" });
    expect(screen.queryByText(/Offline mode/)).not.toBeInTheDocument();

    act(() => {
      online = false;
      window.dispatchEvent(new Event("offline"));
    });
    expect(within(screen.getByRole("banner")).getByRole("status")).toHaveTextContent("Offline");

    act(() => {
      online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/Offline mode/)).not.toBeInTheDocument();
  });
});
