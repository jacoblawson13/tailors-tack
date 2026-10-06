import { Navigate, type RouteObject } from "react-router";

import { PublicOnly, RequireAuth } from "./components/AuthGuards";
import { Layout } from "./components/Layout";
import { LibraryPage } from "./pages/LibraryPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { SignInPage } from "./pages/SignInPage";
import { SignUpPage } from "./pages/SignUpPage";
import { UploadPage } from "./pages/UploadPage";

/** Route table, shared by the real router (main.tsx) and tests (memory router). */
export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/patterns" replace /> },
      {
        element: <PublicOnly />,
        children: [
          { path: "sign-in", element: <SignInPage /> },
          { path: "sign-up", element: <SignUpPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: "patterns", element: <LibraryPage /> },
          { path: "patterns/new", element: <UploadPage /> },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
