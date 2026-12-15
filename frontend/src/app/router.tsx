// Every route of spec §8. Screens marked Placeholder are replaced by later
// build steps (K15–K17 app screens).
import { Navigate, Outlet, ScrollRestoration, createBrowserRouter, type RouteObject } from "react-router-dom";
import { AppToaster } from "./AppToaster";
import { RequireAdmin, RequireAuth, RequirePasswordChanged } from "./guards";
import { ErrorPage } from "./pages/ErrorPage";
import { NotFound } from "./pages/NotFound";
import { ChangePassword } from "../features/auth/ChangePassword";
import { Login } from "../features/auth/Login";
import { HostedForm } from "../features/public/HostedForm";
import { Landing } from "../features/public/Landing";
import { BoardPage } from "../features/board/BoardPage";
import { LeadPage } from "../features/lead/LeadPage";
import { LeadsPage } from "../features/leads/LeadsPage";
import { TodayPage } from "../features/today/TodayPage";
import { Placeholder } from "./pages/Placeholder";
import { AppShell } from "./shell/AppShell";

function RootLayout() {
  return (
    <>
      <Outlet />
      <AppToaster />
      <ScrollRestoration />
    </>
  );
}

const page = (title: string) => <Placeholder title={title} />;

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <ErrorPage standalone />,
    children: [
      // Public
      { path: "/", element: <Landing /> },
      { path: "/login", element: <Login /> },
      { path: "/f/:formKey", element: <HostedForm /> },
      // The reserved key "main" resolves to the main workspace (spec §4.2 Public).
      { path: "/contact", element: <HostedForm formKey="main" /> },
      {
        element: <RequireAuth />,
        children: [
          { path: "/change-password", element: <ChangePassword /> },
          {
            element: <RequirePasswordChanged />,
            children: [
              {
                element: <AppShell />,
                children: [
                  {
                    // Errors inside a screen keep the rail and tab bar.
                    errorElement: <ErrorPage />,
                    children: [
                      { path: "/today", element: <TodayPage /> },
                      { path: "/leads", element: <LeadsPage /> },
                      { path: "/leads/new", element: <LeadsPage newLead /> },
                      { path: "/leads/:id", element: <LeadPage /> },
                      { path: "/board", element: <BoardPage /> },
                      { path: "/tasks", element: page("Tasks") },
                      { path: "/reports", element: page("Reports") },
                      { path: "/settings", element: <Navigate to="/settings/account" replace /> },
                      { path: "/settings/tags", element: page("Tags") },
                      { path: "/settings/account", element: page("My account") },
                      {
                        element: <RequireAdmin />,
                        children: [
                          { path: "/leads/import", element: page("Import leads") },
                          { path: "/team", element: page("Team") },
                          { path: "/settings/workspace", element: page("Workspace") },
                          { path: "/settings/form", element: page("Capture form") },
                          { path: "/settings/lost-reasons", element: page("Lost reasons") },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: "*", element: <NotFound standalone /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes, {
    future: {
      v7_relativeSplatPath: true,
      v7_fetcherPersist: true,
      v7_normalizeFormMethod: true,
      v7_partialHydration: true,
      v7_skipActionErrorRevalidation: true,
    },
  });
}
