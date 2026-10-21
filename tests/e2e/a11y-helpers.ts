import type { Page } from '@playwright/test';

/**
 * Every button-like element in Chrome's accessibility tree (what screen
 * readers get) that has no name. Hidden and ignored nodes are skipped.
 */
export async function namelessButtons(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as {
      nodes: {
        ignored: boolean;
        role?: { value: string };
        name?: { value: string };
        backendDOMNodeId?: number;
      }[];
    };
    const bad = nodes.filter(
      (n) =>
        !n.ignored &&
        ['button', 'toggleButton', 'PopUpButton', 'menuitem', 'radio', 'link', 'checkbox'].includes(
          n.role?.value ?? '',
        ) &&
        !(n.name?.value ?? '').trim(),
    );
    const out: string[] = [];
    for (const n of bad) {
      if (n.backendDOMNodeId === undefined) {
        out.push(`${n.role?.value} (no DOM node)`);
        continue;
      }
      const { outerHTML } = (await cdp.send('DOM.getOuterHTML', {
        backendNodeId: n.backendDOMNodeId,
      })) as {
        outerHTML: string;
      };
      out.push(`${n.role?.value}: ${outerHTML.slice(0, 160)}`);
    }
    return out;
  } finally {
    await cdp.detach();
  }
}
