// Landing `/` (spec §7.1). Phones: one column, the board below the buttons.
// From 1024: copy on the left 5/12 against the left gutter, the board on the
// right 7/12 running off the right edge. From 1600: a "Capture · Follow up ·
// Close" strip of small real UI crops fills the width below.
import { BellRing, CalendarCheck, Columns3, Github } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { useMe } from "../../lib/useMe";
import { buttonClass } from "../../ui/Button";
import { DemoButton } from "../auth/DemoButton";
import { Wordmark } from "../auth/AuthLayout";
import { MiniBoard, SAMPLE_BOARD, SampleCard } from "./MiniBoard";
import { StagePill } from "../../ui/StagePill";

export const GITHUB_URL = "https://github.com/kishan-sip-it/kindling";

const POINTS = [
  { icon: CalendarCheck, text: "Today tells you who to call" },
  { icon: Columns3, text: "The board shows where every deal stands" },
  { icon: BellRing, text: "No lead goes cold without a warning" },
];

/** Looks like the capture form; plain boxes, so nothing here is focusable. */
function CaptureCrop() {
  const box = "flex h-9 items-center rounded-ctl border border-line bg-surface px-3 text-sm text-ink";
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-ink">Name</span>
        <span className={box}>Priya Sharma</span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-ink">Email</span>
        <span className={box}>priya@sunrise.in</span>
      </div>
      <div className="col-span-2 flex flex-wrap gap-1.5">
        {["1–10", "11–50", "51–200", "200+"].map((size) => (
          <span
            key={size}
            className={
              size === "11–50"
                ? "rounded-full border border-ember bg-ember-soft px-3 py-1 text-xs font-semibold text-ink"
                : "rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-2"
            }
          >
            {size}
          </span>
        ))}
      </div>
      <span className={buttonClass("primary", "sm", "col-span-2 pointer-events-none")}>Send</span>
    </div>
  );
}

const FOLLOW_UPS = [
  { title: "Call Rohan Gupta", due: "Overdue 2d", overdue: true },
  { title: "Send quote to Vikram Singh", due: "Today 4:00 pm", overdue: false },
  { title: "Email Meera Iyer", due: "Tomorrow", overdue: false },
];

function FollowUpCrop() {
  return (
    <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
      {FOLLOW_UPS.map((task) => (
        <li key={task.title} className="flex items-center gap-3 px-3 py-2.5">
          <span className="size-4 shrink-0 rounded-full border border-ink-3" />
          <span className="min-w-0 flex-1 truncate text-sm text-ink">{task.title}</span>
          <span className={task.overdue ? "text-xs font-semibold text-ember" : "text-xs text-ink-3"}>{task.due}</span>
        </li>
      ))}
    </ul>
  );
}

function CloseCrop() {
  return (
    <div className="flex flex-col gap-2">
      <StagePill stage="won" />
      <SampleCard lead={SAMPLE_BOARD.won[0]} stage="won" />
    </div>
  );
}

const STRIP = [
  { title: "Capture", text: "A hosted form and CSV import bring every lead into one list.", crop: <CaptureCrop /> },
  { title: "Follow up", text: "Every open lead has a next step with a date.", crop: <FollowUpCrop /> },
  { title: "Close", text: "Won deals land in Ablaze; lost ones keep their reason.", crop: <CloseCrop /> },
];

export function Landing() {
  const { data: me } = useMe();
  if (me) return <Navigate to="/today" replace />;

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <main id="main" className="flex flex-1 flex-col">
        <section className="grid flex-1 gap-10 pt-6 lg:grid-cols-12 lg:gap-0 lg:pt-0">
          <div className="flex flex-col gap-8 px-4 md:px-6 lg:col-span-5 lg:py-10 lg:pr-10 2xl:px-8 2xl:py-12">
            <Wordmark />
            <div className="flex flex-col gap-4 lg:mt-[6vh]">
              <h1 className="font-display text-xl text-ink md:text-2xl">Every deal starts as a spark.</h1>
              <p className="max-w-[70ch] text-md text-ink-2">
                Kindling is the daily desk for small sales teams: catch every lead, follow up on time, see the whole pipeline.
              </p>
            </div>
            <ul className="flex flex-col gap-3">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-md text-ink">
                  <Icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0 text-ember" />
                  {text}
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <DemoButton variant="primary" />
              <Link to="/login" className={buttonClass("secondary", "md", "w-full sm:w-auto")}>
                Sign in
              </Link>
            </div>
            <p className="text-sm text-ink-3">{"The demo is a private sandbox with sample data. No sign\u2011up."}</p>
          </div>
          {/* Runs to the right edge and is cropped there on purpose. */}
          <div className="min-w-0 border-line bg-sunken py-6 pl-4 md:pl-6 lg:col-span-7 lg:border-l lg:py-10 lg:pl-10 2xl:py-12">
            <MiniBoard variant="hero" />
          </div>
        </section>

        <section data-third-column aria-label="Capture, follow up, close" className="hidden border-t border-line 2xl:grid 2xl:grid-cols-3">
          {STRIP.map((item, i) => (
            <div key={item.title} className={i > 0 ? "flex flex-col gap-4 border-l border-line px-8 py-10" : "flex flex-col gap-4 px-8 py-10"}>
              <div className="flex flex-col gap-1">
                <h2 className="font-display text-lg text-ink">{item.title}</h2>
                <p className="text-base text-ink-2">{item.text}</p>
              </div>
              <div aria-hidden className="pointer-events-none select-none">
                {item.crop}
              </div>
            </div>
          ))}
        </section>
      </main>
      <footer className="flex items-center justify-between gap-4 border-t border-line px-4 py-4 text-sm text-ink-3 md:px-6 2xl:px-8">
        <span className="font-display text-ink">Kindling</span>
        <a href={GITHUB_URL} className="inline-flex min-h-[44px] items-center gap-2 rounded-ctl hover:text-ink md:min-h-0" rel="noreferrer">
          <Github aria-hidden strokeWidth={1.75} className="size-4" />
          GitHub
        </a>
      </footer>
    </div>
  );
}
