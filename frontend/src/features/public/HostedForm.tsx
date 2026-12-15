// Hosted capture form `/f/:formKey` and `/contact` (spec §7.2, §4.2 Public).
// GET the form for the workspace name and the time-trap token `t`, POST the
// lead with `t`, the empty honeypot `website` and the page's UTM params.
// Phones: one column. From 1024: "What happens next" on the left 40 %, the
// form on the right 60 % in two field columns (3:2 from 1600, plus FAQ).
// `?embed=1`: the form only, transparent, posting its height to the parent.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { api, isApiError } from "../../lib/api";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { Skeleton } from "../../ui/Skeleton";
import { TextInput } from "../../ui/TextInput";
import { Textarea } from "../../ui/Textarea";
import { waitCopy } from "../auth/copy";
import { FormSuccess } from "./FormSuccess";

interface PublicForm {
  workspace_name: string;
  issued_at_token: string;
}

type Values = { name: string; email: string; phone: string; company: string; company_size: string; message: string };
type FieldName = keyof Values;
type Errors = Partial<Record<FieldName, string>>;

const EMPTY: Values = { name: "", email: "", phone: "", company: "", company_size: "", message: "" };
const SIZES = [
  { value: "1-10", label: "1–10" },
  { value: "11-50", label: "11–50" },
  { value: "51-200", label: "51–200" },
  { value: "200+", label: "200+" },
];
// Server limits (spec §4.2 Public).
const MAX = { name: 255, email: 255, phone: 50, company: 255, message: 5000, utm: 100, referrer: 500, landing_path: 300 };

const COPY = {
  intro: "Tell us what you need. We reply within one working day.",
  name: "Enter your name.",
  email: "Enter an email like name@company.com.",
  gone: "This form link doesn't work any more. Ask for a new one.",
  failed: "Couldn't send. Check your connection and try again.",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(field: FieldName, values: Values): string | undefined {
  if (field === "name") return values.name.trim() ? undefined : COPY.name;
  if (field === "email") return EMAIL_RE.test(values.email.trim()) ? undefined : COPY.email;
  return undefined;
}

const STEPS = ["We read it today.", "A real person replies.", "We agree on a next step."];

function faq(workspace: string) {
  return [
    { q: "Does it cost anything to ask?", a: "No. Asking is free and you're not signing up for anything." },
    { q: "Who replies?", a: `A real person at ${workspace}, usually within one working day.` },
    { q: "What happens to my details?", a: "They're used to reply to this request. Nothing else is signed up on your behalf." },
  ];
}

const clip = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : undefined);

/** Posts {type: "kindling:height", height} to the embedding page whenever the form's size changes. */
function useEmbedHeight(enabled: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const post = () => {
      const height = Math.ceil(Math.max(el.getBoundingClientRect().height, el.scrollHeight));
      window.parent.postMessage({ type: "kindling:height", height }, "*");
    };
    post();
    const observer = new ResizeObserver(post);
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, ref]);
}

/** In an iframe the page itself is transparent, so the host's background shows. */
function useTransparentPage(enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const html = document.documentElement;
    const body = document.body;
    const before = [html.style.background, body.style.background];
    html.style.background = "transparent";
    body.style.background = "transparent";
    return () => {
      html.style.background = before[0];
      body.style.background = before[1];
    };
  }, [enabled]);
}

export function HostedForm({ formKey: fixedKey }: { formKey?: string }) {
  const params = useParams();
  const formKey = fixedKey ?? params.formKey ?? "";
  const [search] = useSearchParams();
  const location = useLocation();
  const embed = search.get("embed") === "1";
  const rootRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [website, setWebsite] = useState("");
  const [sentName, setSentName] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useQuery({
    queryKey: ["publicForm", formKey],
    queryFn: () => api.get<PublicForm>(`/api/public/forms/${encodeURIComponent(formKey)}`),
    // A refetch would issue a token younger than the 2.5 s time trap.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
    enabled: Boolean(formKey),
  });

  const send = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<{ ok: boolean }>(`/api/public/forms/${encodeURIComponent(formKey)}/leads`, body),
    onSuccess: (_result, body) => setSentName(String(body.name)),
    onError: (error) => {
      if (isApiError(error)) {
        if (error.status === 422 && error.field && error.field in EMPTY) {
          setErrors({ [error.field as FieldName]: error.field === "email" ? COPY.email : error.message });
          return;
        }
        if (error.code === "rate_limited") return setFormError(waitCopy(error.retryAfter));
        if (error.code === "form_not_found") return setFormError(COPY.gone);
      }
      setFormError(COPY.failed);
    },
  });

  useEmbedHeight(embed, rootRef);
  useTransparentPage(embed);

  const set = (field: FieldName, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    // Errors clear as you type; they come back on blur or Send.
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
  };
  const blur = (field: FieldName) => () => {
    const message = validate(field, values);
    // Blur-first: an untouched empty field stays quiet until Send.
    if (values[field] || !message) setErrors((prev) => ({ ...prev, [field]: message }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = { name: validate("name", values), email: validate("email", values) };
    setErrors(found);
    setFormError(null);
    if (found.name || found.email) {
      const first = event.currentTarget.querySelector<HTMLElement>("[aria-invalid=true]");
      first?.focus();
      return;
    }
    const trimmed = (field: FieldName) => values[field].trim() || undefined;
    send.mutate({
      name: values.name.trim(),
      email: values.email.trim(),
      phone: trimmed("phone"),
      company: trimmed("company"),
      company_size: values.company_size || undefined,
      message: trimmed("message"),
      utm_source: clip(search.get("utm_source"), MAX.utm),
      utm_medium: clip(search.get("utm_medium"), MAX.utm),
      utm_campaign: clip(search.get("utm_campaign"), MAX.utm),
      referrer: clip(document.referrer, MAX.referrer),
      landing_path: clip(location.pathname, MAX.landing_path),
      website,
      t: form.data?.issued_at_token,
    });
  };

  const again = () => {
    setValues(EMPTY);
    setErrors({});
    setWebsite("");
    setSentName(null);
    setFormError(null);
    send.reset();
    window.setTimeout(() => nameRef.current?.focus(), 0);
  };

  const workspace = form.data?.workspace_name ?? "";
  const gone = form.isError;

  const fields = (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label={workspace ? `Contact ${workspace}` : "Contact form"}>
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-[3fr_2fr]">
        <Field label={<Req>Name</Req>} error={errors.name}>
          {(control) => (
            <TextInput
              {...control}
              ref={nameRef}
              name="name"
              required
              autoComplete="name"
              maxLength={MAX.name}
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              onBlur={blur("name")}
            />
          )}
        </Field>
        <Field label={<Req>Email</Req>} error={errors.email}>
          {(control) => (
            <TextInput
              {...control}
              type="email"
              name="email"
              required
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={MAX.email}
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
              onBlur={blur("email")}
            />
          )}
        </Field>
        <Field label="Phone" optional error={errors.phone}>
          {(control) => (
            <TextInput
              {...control}
              type="tel"
              name="phone"
              autoComplete="tel"
              maxLength={MAX.phone}
              value={values.phone}
              onChange={(e) => set("phone", e.target.value)}
            />
          )}
        </Field>
        <Field label="Company" optional error={errors.company}>
          {(control) => (
            <TextInput
              {...control}
              name="company"
              autoComplete="organization"
              maxLength={MAX.company}
              value={values.company}
              onChange={(e) => set("company", e.target.value)}
            />
          )}
        </Field>
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold text-ink">
          Company size <span className="font-normal text-ink-3">(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {SIZES.map((size) => (
            <label key={size.value} className="cursor-pointer">
              <input
                type="radio"
                name="company_size"
                value={size.value}
                className="peer sr-only"
                checked={values.company_size === size.value}
                onChange={() => set("company_size", size.value)}
                // A second click on the chosen chip clears it (the field is optional).
                onClick={() => values.company_size === size.value && set("company_size", "")}
              />
              <span
                className={cn(
                  "num inline-flex min-h-[44px] items-center rounded-full border px-4 text-base transition-colors md:min-h-9",
                  "border-line bg-surface text-ink-2 hover:border-ink-3",
                  "peer-checked:border-ember peer-checked:bg-ember-soft peer-checked:font-semibold peer-checked:text-ink",
                  "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus",
                )}
              >
                {size.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="Message" optional error={errors.message}>
        {(control) => (
          <Textarea
            {...control}
            name="message"
            rows={4}
            maxLength={MAX.message}
            value={values.message}
            onChange={(e) => set("message", e.target.value)}
          />
        )}
      </Field>

      {/* Honeypot: people never see or fill it; bots that do are dropped by the server. */}
      <div aria-hidden className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
        <label htmlFor="kf-website">Website (leave empty)</label>
        <input id="kf-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <Button type="submit" variant="primary" loading={send.isPending} className="w-full md:w-auto md:self-start md:px-8">
        {send.isPending ? "Sending…" : "Send"}
      </Button>
      {formError && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {formError}
        </p>
      )}
    </form>
  );

  const body = gone ? (
    <p role="alert" className="text-md text-ink">
      {COPY.gone}
    </p>
  ) : form.isPending ? (
    <div aria-busy="true" className="flex flex-col gap-4">
      <Skeleton className="h-9" lines={5} />
    </div>
  ) : sentName !== null ? (
    <FormSuccess name={sentName} onAgain={again} />
  ) : (
    fields
  );

  if (embed) {
    return (
      <div ref={rootRef} className="relative bg-transparent p-4">
        {body}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative grid min-h-dvh bg-bg lg:grid-cols-[2fr_3fr] lg:grid-rows-[auto_1fr]">
      <header className="flex flex-col gap-2 px-4 pb-2 pt-6 md:px-6 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-line lg:bg-sunken lg:px-8 lg:pt-10 2xl:px-12">
        {workspace && <h1 className="font-display text-xl text-ink">{workspace}</h1>}
        {!gone && <p className="max-w-[70ch] text-md text-ink-2">{COPY.intro}</p>}
      </header>
      <main
        id="main"
        className="bg-surface px-4 py-6 md:px-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:px-10 lg:py-10 2xl:px-12"
      >
        {body}
      </main>
      {!gone && (
        <aside
          aria-labelledby="next-title"
          className="flex flex-col gap-8 border-t border-line px-4 py-6 md:px-6 lg:col-start-1 lg:row-start-2 lg:border-r lg:border-t-0 lg:bg-sunken lg:px-8 lg:pb-10 2xl:px-12"
        >
          <section className="flex flex-col gap-4">
            <h2 id="next-title" className="text-md font-semibold text-ink">
              What happens next
            </h2>
            <ol className="flex flex-col gap-3">
              {STEPS.map((step, i) => (
                <li key={step} className="flex items-start gap-3 text-base text-ink">
                  <span className="num inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-sm font-semibold text-ember">
                    {i + 1}
                  </span>
                  <span className="pt-1">{step}</span>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby="faq-title" className="hidden flex-col gap-4 2xl:flex">
            <h2 id="faq-title" className="text-md font-semibold text-ink">
              Questions people ask
            </h2>
            <dl className="flex flex-col gap-4">
              {faq(workspace || "our team").map((item) => (
                <div key={item.q} className="flex max-w-[70ch] flex-col gap-1">
                  <dt className="text-base font-semibold text-ink">{item.q}</dt>
                  <dd className="text-base text-ink-2">{item.a}</dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
      )}
    </div>
  );
}

/** A required field's label: the asterisk is visual only; screen readers hear the name. */
function Req({ children }: { children: string }) {
  return (
    <>
      {children}
      <span aria-hidden className="ml-0.5 text-ember">
        *
      </span>
    </>
  );
}
