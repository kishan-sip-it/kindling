// Stand-in for screens that later build steps replace (K13–K17).
export function Placeholder({ title }: { title: string }) {
  return (
    <section aria-labelledby="ph-title" className="flex flex-col gap-2">
      <h1 id="ph-title" className="font-display text-xl text-ink">
        {title}
      </h1>
      <p className="text-base text-ink-2">This screen is on its way.</p>
    </section>
  );
}

export function PublicPlaceholder({ title }: { title: string }) {
  return (
    <main id="main" className="min-h-dvh bg-bg px-4 py-6 md:px-6 2xl:px-8">
      <Placeholder title={title} />
    </main>
  );
}
