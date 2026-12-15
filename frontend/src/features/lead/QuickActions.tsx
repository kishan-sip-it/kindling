// Quick actions on lead detail (spec §7.7): Call (tel:), Email (mailto:),
// WhatsApp (wa.me/<digits>), Log activity, Add task.
import { CalendarPlus, Mail, MessageCircle, NotebookPen, Phone } from "lucide-react";
import type { Lead } from "../../lib/types";
import { Button, buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";

/** "+91 98765 43210" -> "919876543210" (wa.me wants digits only, with the country code). */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "");
}

/** "+91 98765 43210" -> "+919876543210" for tel: links. */
export function telHref(phone: string): string {
  const digits = phoneDigits(phone);
  return `tel:${phone.trim().startsWith("+") ? "+" : ""}${digits}`;
}

const icon = "size-4";

export function QuickActions({
  lead,
  canEdit,
  onLog,
  onAddTask,
  className,
}: {
  lead: Pick<Lead, "email" | "phone">;
  canEdit: boolean;
  onLog: () => void;
  onAddTask: () => void;
  className?: string;
}) {
  const digits = phoneDigits(lead.phone);
  return (
    <div role="group" aria-label="Quick actions" className={cn("flex flex-wrap items-center gap-2", className)}>
      {digits && (
        <a href={telHref(lead.phone ?? "")} className={buttonClass("secondary", "sm")}>
          <Phone aria-hidden className={icon} strokeWidth={1.75} />
          Call
        </a>
      )}
      {lead.email && (
        <a href={`mailto:${lead.email}`} className={buttonClass("secondary", "sm")}>
          <Mail aria-hidden className={icon} strokeWidth={1.75} />
          Email
        </a>
      )}
      {digits && (
        <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer noopener" className={buttonClass("secondary", "sm")}>
          <MessageCircle aria-hidden className={icon} strokeWidth={1.75} />
          WhatsApp
        </a>
      )}
      {canEdit && (
        <>
          <Button size="sm" variant="ghost" icon={<NotebookPen aria-hidden className={icon} strokeWidth={1.75} />} onClick={onLog}>
            Log activity
          </Button>
          <Button size="sm" variant="ghost" icon={<CalendarPlus aria-hidden className={icon} strokeWidth={1.75} />} onClick={onAddTask}>
            Add task
          </Button>
        </>
      )}
    </div>
  );
}
