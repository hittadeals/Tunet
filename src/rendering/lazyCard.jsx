import { Suspense, lazy } from 'react';

/**
 * Wrap a lazily imported card component in its own Suspense boundary so a
 * card type that is not on the current page never ships in the initial bundle.
 */
export function createLazyCard(loader) {
  const CardComponent = lazy(loader);

  function LazyCard(props) {
    return (
      <Suspense
        fallback={
          <div
            aria-hidden="true"
            data-card-skeleton="true"
            className="h-full w-full animate-pulse rounded-3xl border border-[var(--glass-border)] bg-[var(--glass-bg)]"
            style={props.cardStyle || undefined}
          />
        }
      >
        <CardComponent {...props} />
      </Suspense>
    );
  }

  LazyCard.displayName = 'LazyCard';
  return LazyCard;
}
