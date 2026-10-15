import { useCallback, useLayoutEffect, useRef } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { Button } from "./Button";
import { SignOutGuardContext, type SignOutHandler } from "./SignOutGuard";

import { errorMessage } from "../api/client";
import { useCurrentUser, useSignOut } from "../api/queries";

const navLink = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-md px-3 ${isActive ? "font-semibold underline underline-offset-4" : ""}`;

export function Layout() {
  const { data: user } = useCurrentUser();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const signOutHandlerRef = useRef<SignOutHandler | null>(null);

  const registerSignOutHandler = useCallback((handler: SignOutHandler | null) => {
    signOutHandlerRef.current = handler;
  }, []);
  const shellRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const header = headerRef.current;

    if (!shell || !header) return;

    const updateHeaderHeight = () => {
      shell.style.setProperty("--app-header-height", `${String(header.offsetHeight)}px`);
    };

    updateHeaderHeight();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateHeaderHeight);
      return () => {
        window.removeEventListener("resize", updateHeaderHeight);
      };
    }

    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(header);

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <SignOutGuardContext.Provider value={registerSignOutHandler}>
      <div ref={shellRef} className="min-h-dvh [--app-header-height:61px]">
        <header
          ref={headerRef}
          className="sticky top-0 z-50 border-b border-ink/10 bg-white/95 backdrop-blur"
        >
          <nav
            aria-label="Main"
            className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2"
          >
            <Link
              to="/"
              className="mr-auto inline-flex min-h-11 items-center text-lg font-semibold"
            >
              <span aria-hidden="true" className="mr-2 text-thread">
                ✂
              </span>
              Pattern Clipper
            </Link>
            {user && (
              <>
                <NavLink to="/patterns" end className={navLink}>
                  My patterns
                </NavLink>
                <NavLink to="/patterns/new" className={navLink}>
                  Add pattern
                </NavLink>
                <span className="px-2 text-sm text-muted">Signed in as {user.username}</span>
                <Button
                  type="button"
                  variant="secondary"
                  className="px-3 transition-transform active:scale-[0.97]"
                  aria-busy={signOut.isPending}
                  disabled={signOut.isPending}
                  onClick={() => {
                    const continueSignOut = () => {
                      signOut.mutate(undefined, {
                        onSuccess: () => void navigate("/sign-in", { replace: true }),
                      });
                    };

                    const guardedSignOut = signOutHandlerRef.current;

                    if (guardedSignOut) {
                      guardedSignOut(continueSignOut);
                      return;
                    }

                    continueSignOut();
                  }}
                >
                  <span aria-live="polite">{signOut.isPending ? "Signing out…" : "Sign out"}</span>
                </Button>
              </>
            )}
          </nav>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-8">
          {signOut.isError && (
            <p role="alert" className="mb-4">
              {errorMessage(signOut.error)}
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </SignOutGuardContext.Provider>
  );
}
