import { Link } from "react-router-dom";
import { buttonClass } from "../../ui/Button";

/** What a member sees on admin-only screens (spec §7.10). No admin form is rendered. */
export function AdminsOnly() {
  return (
    <section aria-labelledby="ao-title" className="flex flex-col items-start gap-4">
      <h1 id="ao-title" className="font-display text-xl text-ink">
        Admins only
      </h1>
      <p className="max-w-[70ch] text-base text-ink-2">Admins only. Ask an admin to add teammates or change settings.</p>
      <Link to="/today" className={buttonClass("secondary")}>
        Back to Today
      </Link>
    </section>
  );
}
