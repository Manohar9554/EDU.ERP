import Icon from './icons';

export default function ModulePlaceholder({ module, onBack }) {
  return (
    <section className="max-w-xl mx-auto my-12 px-4" aria-labelledby="placeholder-title">
      <div className="p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center grid justify-items-center gap-4">
        <span className="w-12 h-12 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] grid place-items-center">
          <Icon name={module.icon} size={22} />
        </span>
        <div className="grid gap-1.5">
          <h1 id="placeholder-title" className="font-display text-2xl font-medium text-[var(--ink-primary)] m-0">
            {module.title}
          </h1>
          <p className="text-[14px] text-[var(--ink-secondary)] m-0 max-w-md">
            {module.description}
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] text-[var(--accent-on)] text-[14px] font-semibold border-0 cursor-pointer hover:bg-[var(--accent-hover)] transition-colors"
        >
          <Icon name="arrowLeft" size={16} />
          Back to Hub
        </button>
      </div>
    </section>
  );
}
