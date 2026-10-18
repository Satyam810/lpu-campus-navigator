import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../i18n';
import { App } from './App';

describe('App shell', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the app name as the main heading', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('LPU Campus Navigator');
  });

  it('always shows the trust disclaimer (not an official LPU service)', () => {
    render(<App />);
    const notice = screen.getByRole('note', { name: /about this app/i });
    expect(notice).toHaveTextContent(/independent student project/i);
    expect(notice).toHaveTextContent(/not an official LPU service/i);
    expect(notice).toHaveTextContent(/directions may be wrong/i);
  });

  it('sends every visible string through i18n (no hard-coded copy)', async () => {
    // In i18next "cimode", t() returns the key itself. Any visible text that is
    // not a translation key was hard-coded and would never be translated.
    await i18n.changeLanguage('cimode');
    const { container } = render(<App />);
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const hardCoded: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      if (text !== '' && !/^[a-z][\w]*(\.[\w]+)+$/i.test(text)) hardCoded.push(text);
    }
    expect(hardCoded).toEqual([]);
  });
});
