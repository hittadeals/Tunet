import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createLazyCard } from '../rendering/lazyCard';

describe('createLazyCard', () => {
  it('shows a visible card skeleton while the card chunk loads', () => {
    const Card = createLazyCard(() => new Promise(() => {}));
    render(<Card cardStyle={{ color: 'red' }} />);

    const skeleton = document.querySelector('[data-card-skeleton]');
    expect(skeleton).toBeInTheDocument();
    expect(skeleton).toHaveClass('animate-pulse');
    expect(skeleton).toHaveStyle({ color: 'rgb(255, 0, 0)' });
  });
});
