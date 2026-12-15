import { ListChecks, Plus, Rows3, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { useSignedInMe } from "../../lib/useMe";
import { Menu, type MenuEntry } from "../../ui/Menu";
import { useShellActions } from "./useShellActions";

/** "+ New": Lead, Task, and Import CSV for admins (spec §7.0). */
export function NewMenu({ trigger, side = "bottom" }: { trigger: ReactNode; side?: "bottom" | "top" | "right" }) {
  const me = useSignedInMe();
  const { newLead, newTask, importCsv } = useShellActions();
  const icon = (I: typeof Plus) => <I aria-hidden className="size-4" strokeWidth={1.75} />;
  const items: MenuEntry[] = [
    { label: "Lead", icon: icon(Rows3), shortcut: "C", onSelect: newLead },
    { label: "Task", icon: icon(ListChecks), shortcut: "T", onSelect: newTask },
  ];
  if (me.role === "admin") items.push("separator", { label: "Import CSV", icon: icon(Upload), onSelect: importCsv });
  return <Menu label="New" side={side} align="start" items={items} trigger={trigger} />;
}
