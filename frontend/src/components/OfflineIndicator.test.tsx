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

    await screen.findByRole("heading", { name: "Pattern Library" });
    const status = within(screen.getByRole("banner")).getByRole("status");
    expect(status).toHaveTextContent("Offline mode");
    expect(status).toHaveTextContent("Saved files are readable; editing resumes when connected.");
  });

  it("keeps Library and downloaded Projects available offline, but not Upload", async () => {
    online = false;
    seedUser();
    renderRoute("/patterns");

    const main = await screen.findByRole("navigation", { name: "Main" });
    expect(await within(main).findByRole("link", { name: "Pattern Library" })).toHaveAttribute(
      "href",
      "/patterns",
    );
    // Projects she downloaded can be read offline (Sprint 4 item 7); uploading needs the server.
    expect(within(main).getByRole("link", { name: "Projects" })).toHaveAttribute(
      "href",
      "/projects",
    );
    expect(within(main).queryByRole("link", { name: "Upload" })).not.toBeInTheDocument();
  });

  it("shows the message on disconnection and clears it when connectivity returns", async () => {
    seedUser();
    renderRoute("/patterns");

    await screen.findByRole("heading", { name: "Pattern Library" });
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
