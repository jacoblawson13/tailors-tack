import type { PropsWithChildren } from "react";

import { renderHook } from "@testing-library/react";

import { SignOutGuardContext, useRegisterSignOutHandler } from "./SignOutGuard";

describe("sign-out state protection registration", () => {
  it("refuses registration outside the sign-out context", () => {
    expect(() => renderHook(() => useRegisterSignOutHandler())).toThrow(
      "useRegisterSignOutHandler must be used inside SignOutGuardContext",
    );
  });

  it("returns the context's registration function to protected screens", () => {
    const register = vi.fn();
    function wrapper({ children }: PropsWithChildren) {
      return (
        <SignOutGuardContext.Provider value={register}>{children}</SignOutGuardContext.Provider>
      );
    }
    const { result } = renderHook(() => useRegisterSignOutHandler(), { wrapper });
    const onSignOut = vi.fn();
    result.current(onSignOut);
    expect(register).toHaveBeenCalledWith(onSignOut);
  });
});
