// The "?" sheet listing every keyboard shortcut (spec §7.0).
import { Dialog } from "../../ui/Dialog";
import { Kbd } from "../../ui/Kbd";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export const SHORTCUT_GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
  {
    title: "Anywhere",
    items: [
      { keys: ["/"], label: "Search leads" },
      { keys: [isMac ? "⌘" : "Ctrl", "K"], label: "Command palette" },
      { keys: ["C"], label: "New lead" },
      { keys: ["T"], label: "New task" },
      { keys: ["?"], label: "Show shortcuts" },
    ],
  },
  {
    title: "Go to",
    items: [
      { keys: ["G", "T"], label: "Today" },
      { keys: ["G", "L"], label: "Leads" },
      { keys: ["G", "B"], label: "Board" },
      { keys: ["G", "K"], label: "Tasks" },
      { keys: ["G", "R"], label: "Reports" },
    ],
  },
  {
    title: "Lists",
    items: [
      { keys: ["J"], label: "Next row" },
      { keys: ["K"], label: "Previous row" },
      { keys: ["Enter"], label: "Open" },
      { keys: ["X"], label: "Select" },
    ],
  },
  {
    title: "On a lead",
    items: [
      { keys: ["A"], label: "Assign to me" },
      { keys: ["1–5"], label: "Set stage" },
      { keys: ["N"], label: "Add a note" },
    ],
  },
];

export function ShortcutSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="Single-key shortcuts never fire while you type. Turn them off in My account."
      className="max-w-2xl"
    >
      <div className="grid gap-6 sm:grid-cols-2">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-2 text-sm font-semibold text-ink-3">{group.title}</h3>
            <dl className="flex flex-col gap-1.5">
              {group.items.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-4">
                  <dt className="text-base text-ink">{item.label}</dt>
                  <dd className="flex gap-1">
                    {item.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
