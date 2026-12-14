import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('PWA launch handling', () => {
  it('opens a new window on launch so the start page is used', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'public/manifest.json'), 'utf8'));
    expect(manifest.start_url).toBe('./');
    expect(manifest.launch_handler.client_mode).toContain('navigate-new');
  });
});
