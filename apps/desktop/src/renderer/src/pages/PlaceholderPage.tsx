type PlaceholderPageProps = {
  title: string;
};

export function PlaceholderPage({ title }: PlaceholderPageProps): JSX.Element {
  return (
    <section className="rounded-lg border border-slate-200 bg-panel p-6 dark:border-slate-800">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-muted">
        Module shell is ready. Implementation hooks and data tables will be added in STEP 6.
      </p>
    </section>
  );
}
