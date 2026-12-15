// The app's sections, shared by the rail, the tab bar and the "More" sheet (spec §7.0).
import { BarChart3, CalendarCheck, ListChecks, Settings, SquareKanban, Users, Rows3, type LucideIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Today } from "../../lib/types";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  badge?: "today" | "tasks";
}

export const NAV: NavItem[] = [
  { to: "/today", label: "Today", icon: CalendarCheck, badge: "today" },
  { to: "/leads", label: "Leads", icon: Rows3 },
  { to: "/board", label: "Board", icon: SquareKanban },
  { to: "/tasks", label: "Tasks", icon: ListChecks, badge: "tasks" },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/team", label: "Team", icon: Users, adminOnly: true },
  { to: "/settings", label: "Settings", icon: Settings },
];

export const TAB_PATHS = ["/today", "/leads", "/board", "/tasks"];

export function fetchToday(scope: "me" | "team" = "me") {
  return api.get<Today>("/api/today", { scope });
}

/** Rail and tab badges: Today = overdue + waiting, Tasks = overdue (from GET /api/today?scope=me). */
export function useNavBadges(): { today: number; tasks: number } {
  const { data } = useQuery({ queryKey: qk.today("me"), queryFn: () => fetchToday("me"), staleTime: 60_000 });
  return { today: (data?.overdue_total ?? 0) + (data?.waiting_total ?? 0), tasks: data?.overdue_total ?? 0 };
}

export function badgeLabel(item: NavItem, count: number): string {
  if (!item.badge || count <= 0) return item.label;
  // Same number as the visible badge ("99+"), so the name contains the visible text (WCAG 2.5.3).
  const shown = count > 99 ? "99+" : String(count);
  return item.badge === "today" ? `${item.label}, ${shown} need attention` : `${item.label}, ${shown} overdue`;
}
