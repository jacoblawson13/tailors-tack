import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet } from "react-router";
import { Button } from "./Button";
import { SignOutGuardContext, type SignOutHandler } from "./SignOutGuard";

import { errorMessage } from "../api/client";
import { queryKeys, useCurrentUser, useSignOut } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";

const navLink = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-md px-3 ${isActive ? "font-semibold underline underline-offset-4" : ""}`;

export function Layout() {
  const { data: user } = useCurrentUser();
  const signOut = useSignOut();
  const online = useOnlineStatus();
  const queryClient = useQueryClient();
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) {
      // An offline identity is provisional. Revalidate it against the server
      // when the network returns before allowing further online work.
      void queryClient.invalidateQueries({ queryKey: queryKeys.currentUser });
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
    }
    wasOnline.current = online;
  }, [online, queryClient]);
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
      // On a phone the header scrolls away with the page (it is not sticky there), so
      // the bars that stick below it stick to the very top instead.
      const sticks = getComputedStyle(header).position === "sticky";
      const height = sticks ? header.offsetHeight : 0;
      shell.style.setProperty("--app-header-height", `${String(height)}px`);
    };

    updateHeaderHeight();
    // Turning a phone or resizing a window can cross the width where the header sticks.
    window.addEventListener("resize", updateHeaderHeight);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateHeaderHeight);
    observer?.observe(header);

    return () => {
      window.removeEventListener("resize", updateHeaderHeight);
      observer?.disconnect();
    };
  }, []);

  return (
    <SignOutGuardContext.Provider value={registerSignOutHandler}>
      <div ref={shellRef} className="min-h-dvh [--app-header-height:61px]">
        <header
          ref={headerRef}
          className="relative z-50 border-b border-ink/10 bg-white/95 backdrop-blur sm:sticky sm:top-0"
        >
          <nav
            aria-label="Main"
            className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2"
          >
            <Link
              to="/"
              className="mr-auto inline-flex min-h-11 items-center gap-2 font-display text-lg font-semibold tracking-wide uppercase"
            >
              <img src="/tailors-tac-mark.png" alt="" width={36} height={36} className="size-9" />
              <span>
                <span className="text-navy">Tailor’s</span> <span className="text-sky">Tack</span>
              </span>
            </Link>
            {!online && (
              <span
                role="status"
                className="rounded-md border border-amber-700/30 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950"
              >
                Offline — changes requiring internet are unavailable
              </span>
            )}
            {user && (
              <>
                {/* Projects and uploads need the internet; offline, her saved copies are all there is. */}
                {online ? (
                  <>
                    <NavLink to="/projects" className={navLink}>
                      Projects
                    </NavLink>
                    <NavLink to="/patterns/new" className={navLink}>
                      Add pattern
                    </NavLink>
                  </>
                ) : (
                  <NavLink to="/patterns" end className={navLink}>
                    My patterns
                  </NavLink>
                )}
                <span className="px-2 text-sm text-muted">
                  {online ? "Signed in as" : "Offline reader:"} {user.username}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  className="px-3 transition-transform active:scale-[0.97]"
                  aria-busy={signOut.isPending}
                  disabled={signOut.isPending || !online}
                  onClick={() => {
                    const continueSignOut = () => {
                      signOut.mutate();
                    };

                    const guardedSignOut = signOutHandlerRef.current;

                    if (guardedSignOut) {
                      guardedSignOut(continueSignOut);
                      return;
                    }

                    continueSignOut();
                  }}
                >
                  <span aria-live="polite">
                    {signOut.isPending
                      ? "Signing out…"
                      : online
                        ? "Sign out"
                        : "Reconnect to sign out"}
                  </span>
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
