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
            className="h-full w-full rounded-3xl"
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
