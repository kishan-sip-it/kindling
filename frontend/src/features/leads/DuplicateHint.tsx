import { Link } from "react-router-dom";
import type { DuplicateLead } from "./leadMutations";

/** "Possible duplicate of Priya Sharma (same email). Open it" (spec §7.5, §7.7). */
export function DuplicateHint({ duplicates, reason }: { duplicates: DuplicateLead[]; reason: "email" | "phone" }) {
  const first = duplicates[0];
  if (!first) return null;
  const more = duplicates.length - 1;
  return (
    <p role="status" className="rounded-ctl border border-line bg-sunken px-3 py-2 text-sm text-ink-2">
      Possible duplicate of <strong className="font-semibold text-ink">{first.name}</strong> (same {reason}).{" "}
      <Link to={`/leads/${first.id}`} className="font-semibold text-ember underline-offset-2 hover:underline">
        Open it
      </Link>
      {more > 0 && <span className="text-ink-3">{` · ${more} more with the same ${reason}`}</span>}
    </p>
  );
}
