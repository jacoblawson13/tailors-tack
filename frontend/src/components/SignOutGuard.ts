import { createContext, useContext } from "react";

export type SignOutHandler = (continueSignOut: () => void) => void;

export type RegisterSignOutHandler = (handler: SignOutHandler | null) => void;

export const SignOutGuardContext = createContext<RegisterSignOutHandler | null>(null);

export function useRegisterSignOutHandler() {
  const register = useContext(SignOutGuardContext);

  if (!register) {
    throw new Error("useRegisterSignOutHandler must be used inside SignOutGuardContext.");
  }

  return register;
}
