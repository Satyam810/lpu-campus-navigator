/**
 * Component kit behaviour: names for screen readers, keyboard use, certainty
 * shown as solid/dashed, and touch-sized controls.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n';
import { BlockPlate } from './BlockPlate/BlockPlate';
import { BottomSheet, nextSnap, springStep } from './BottomSheet/BottomSheet';
import { Button, IconButton } from './Button/Button';
import { CertaintyBadge, OpenStatus } from './Badge/Badge';
import { Chip } from './Chip/Chip';
import { FingerpostBlade } from './FingerpostBlade/FingerpostBlade';
import { LineSample } from './LineSample/LineSample';
import { ResultRow } from './ResultRow/ResultRow';
import { SearchField } from './SearchField/SearchField';
import { SegmentedControl } from './SegmentedControl/SegmentedControl';
import { Toast } from './Toast/Toast';

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

describe('BlockPlate', () => {
  it('reads as "Block 34" and marks certainty', () => {
    render(<BlockPlate number="34" certainty="verified" />);
    const plate = screen.getByRole('img', { name: 'Block 34' });
    expect(plate).toHaveAttribute('data-certainty', 'verified');
  });

  it('says when the block location is approximate', () => {
    render(<BlockPlate number="34" certainty="approximate" />);
    expect(screen.getByRole('img', { name: 'Block 34, location approximate' })).toHaveAttribute(
      'data-certainty',
      'approximate',
    );
  });

  it('can be decorative when the row already says the block', () => {
    const { container } = render(<BlockPlate number="34" certainty="verified" decorative />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('Button and IconButton', () => {
  it('is a plain button (never submits a form by accident) and reports clicks', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Directions</Button>);
    const button = screen.getByRole('button', { name: 'Directions' });
    expect(button).toHaveAttribute('type', 'button');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('a disabled button does nothing', async () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} disabled>
        Directions
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Directions' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('an icon button needs a label and can show on/off', async () => {
    function Toggle() {
      const [on, setOn] = useState(false);
      return (
        <IconButton icon="cube" label="3D buildings" pressed={on} onClick={() => setOn(!on)} />
      );
    }
    render(<Toggle />);
    const button = screen.getByRole('button', { name: '3D buildings' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Button loading state', () => {
  it('is busy and does nothing while loading, keeping its name for screen readers', async () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} loading>
        Directions
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Directions' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('FingerpostBlade', () => {
  it('names the way in and its walking minutes, and picks it on tap', async () => {
    const onPick = vi.fn();
    render(
      <FingerpostBlade
        name="Main entrance"
        detail="South side"
        minutes={4}
        certainty="verified"
        best
        onPick={onPick}
      />,
    );
    const blade = screen.getByRole('button', { name: /Main entrance.*4 min walk/ });
    expect(blade).toHaveAttribute('data-certainty', 'verified');
    expect(blade).toHaveTextContent('4');
    await userEvent.click(blade);
    expect(onPick).toHaveBeenCalledOnce();
  });

  it('an approximate way in is dashed and says so', () => {
    render(
      <FingerpostBlade
        name="East entrance"
        minutes={6}
        certainty="approximate"
        onPick={() => {}}
      />,
    );
    const blade = screen.getByRole('button', { name: /East entrance/ });
    expect(blade).toHaveAttribute('data-certainty', 'approximate');
    expect(blade).toHaveTextContent('Approximate');
  });

  it('shows a skeleton while the walking time is worked out', () => {
    render(<FingerpostBlade name="Main entrance" certainty="verified" loading onPick={() => {}} />);
    expect(screen.getByRole('button', { name: /Main entrance/ })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});

describe('SearchField', () => {
  function Field({ onChange = vi.fn() }: { onChange?: (v: string) => void }) {
    const [value, setValue] = useState('');
    return (
      <SearchField
        label="Search blocks, rooms and places"
        placeholder="Block, room or place"
        value={value}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
      />
    );
  }

  it('is a labelled search box', () => {
    render(<Field />);
    expect(
      screen.getByRole('searchbox', { name: 'Search blocks, rooms and places' }),
    ).toBeVisible();
  });

  it('shows a clear button only when there is text; clearing returns focus to the box', async () => {
    render(<Field />);
    const box = screen.getByRole('searchbox');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    await userEvent.type(box, '34-201');
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
  });

  it('Escape clears the text', async () => {
    render(<Field />);
    const box = screen.getByRole('searchbox');
    await userEvent.type(box, 'library{Escape}');
    expect(box).toHaveValue('');
  });
});

describe('Chip', () => {
  it('toggles and reports its state', async () => {
    const onChange = vi.fn();
    render(
      <Chip selected={false} onChange={onChange}>
        Food
      </Chip>,
    );
    const chip = screen.getByRole('button', { name: 'Food' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(chip);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Badges', () => {
  it('certainty badge: verified is solid, approximate is dashed', () => {
    render(
      <>
        <CertaintyBadge certainty="verified" />
        <CertaintyBadge certainty="approximate" />
      </>,
    );
    expect(screen.getByText('Verified').closest('[data-certainty]')).toHaveAttribute(
      'data-certainty',
      'verified',
    );
    expect(screen.getByText('Approximate').closest('[data-certainty]')).toHaveAttribute(
      'data-certainty',
      'approximate',
    );
  });

  it('open status carries its state and text', () => {
    render(<OpenStatus state="closes-soon">Closes at 17:00</OpenStatus>);
    expect(screen.getByText('Closes at 17:00').closest('[data-state]')).toHaveAttribute(
      'data-state',
      'closes-soon',
    );
  });
});

describe('ResultRow', () => {
  it('is one button that names the place and where directions end', async () => {
    const onSelect = vi.fn();
    render(
      <ResultRow
        block="34"
        title="Room 34-201"
        detail="Block 34, floor 2"
        endsAt="Directions go to the Block 34 main entrance"
        certainty="approximate"
        onSelect={onSelect}
      />,
    );
    const row = screen.getByRole('button', { name: /Room 34-201/ });
    expect(row).toHaveAccessibleDescription(/Block 34 main entrance/);
    expect(row).toHaveTextContent('Approximate');
    await userEvent.click(row);
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('does not show a badge for verified results (quiet by default)', () => {
    render(<ResultRow title="Central library" certainty="verified" onSelect={() => {}} />);
    expect(screen.queryByText('Approximate')).toBeNull();
  });
});

describe('BottomSheet', () => {
  it('handle opens and closes the sheet and says so', async () => {
    function Sheet() {
      const [snap, setSnap] = useState<'peek' | 'half' | 'full'>('peek');
      return (
        <BottomSheet label="Place details" snap={snap} onSnapChange={setSnap}>
          <p>Block 34</p>
        </BottomSheet>
      );
    }
    render(<Sheet />);
    const handle = screen.getByRole('button', { name: 'Show more' });
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(handle);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('region', { name: 'Place details' })).toHaveAttribute(
      'data-snap',
      'half',
    );
  });

  it('arrow keys on the handle move between heights', () => {
    const onSnapChange = vi.fn();
    render(
      <BottomSheet label="Place details" snap="half" onSnapChange={onSnapChange}>
        <p>x</p>
      </BottomSheet>,
    );
    const handle = screen.getByRole('button', { name: 'Show less' });
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(onSnapChange).toHaveBeenLastCalledWith('full');
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(onSnapChange).toHaveBeenLastCalledWith('peek');
  });

  it('drag release picks the nearest height, and a quick flick goes one step', () => {
    const heights = { peek: 120, half: 420, full: 760 };
    expect(nextSnap('peek', 260, 0, heights)).toBe('half'); // dragged up to ~380
    expect(nextSnap('peek', 600, 0, heights)).toBe('full');
    expect(nextSnap('full', -500, 0, heights)).toBe('peek');
    expect(nextSnap('half', 20, 0.9, heights)).toBe('full'); // short fast flick up
    expect(nextSnap('half', -20, -0.9, heights)).toBe('peek');
    expect(nextSnap('full', 50, 0.9, heights)).toBe('full'); // already at the top
  });
});

describe('sheet spring', () => {
  it('settles on its target within about 350 ms without overshooting much', () => {
    let s = { x: 120, v: 0 };
    let t = 0;
    let max = 0;
    while (t < 0.35) {
      s = springStep(s, 420, 1 / 60);
      max = Math.max(max, s.x);
      t += 1 / 60;
    }
    expect(Math.abs(s.x - 420)).toBeLessThan(2);
    expect(max).toBeLessThan(420 + 6); // no visible bounce
  });

  it('carries the flick: an upward release speed gets there sooner', () => {
    const still = springStep({ x: 120, v: 0 }, 420, 0.05);
    const flicked = springStep({ x: 120, v: 1500 }, 420, 0.05);
    expect(flicked.x).toBeGreaterThan(still.x);
  });
});

describe('SegmentedControl', () => {
  it('is a radio group that arrow keys move through, wrapping at the ends', async () => {
    const onChange = vi.fn();
    function Theme() {
      const [value, setValue] = useState('light');
      return (
        <SegmentedControl
          label="Theme"
          value={value}
          onChange={(v) => {
            setValue(v);
            onChange(v);
          }}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'sunlight', label: 'Sunlight' },
          ]}
        />
      );
    }
    render(<Theme />);
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
    const light = screen.getByRole('radio', { name: 'Light' });
    expect(light).toBeChecked();
    light.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('sunlight');
  });
});

describe('Toast', () => {
  it('is announced politely and can offer one action', async () => {
    const onAction = vi.fn();
    render(
      <Toast
        message="No internet. Showing the saved campus map."
        actionLabel="Retry"
        onAction={onAction}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('No internet');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onAction).toHaveBeenCalledOnce();
  });
});

describe('LineSample', () => {
  it('draws approximate lines dashed and verified lines solid', () => {
    const { container } = render(
      <>
        <LineSample kind="route" label="Route" />
        <LineSample kind="route-approx" label="Route, approximate stretch" />
      </>,
    );
    const [solid, dashed] = container.querySelectorAll('svg');
    expect(solid?.querySelector('[stroke-dasharray]')).toBeNull();
    expect(dashed?.querySelector('[stroke-dasharray]')).not.toBeNull();
    expect(screen.getByRole('img', { name: 'Route, approximate stretch' })).toBeVisible();
  });
});

describe('every button has a name', () => {
  it('across the whole kit, including loading and approximate states', () => {
    const { container } = render(
      <>
        <BlockPlate number="34" certainty="verified" />
        <Button icon="directions">Directions</Button>
        <Button icon="directions" loading>
          Directions
        </Button>
        <IconButton icon="cube" label="3D buildings" pressed />
        <Chip selected onChange={() => {}}>
          Food
        </Chip>
        <SearchField
          label="Search"
          placeholder="Block"
          value="34"
          onChange={() => {}}
          filter={{ label: 'Blocks', onRemove: () => {} }}
        />
        <ResultRow block="34" title="Block 34" certainty="approximate" onSelect={() => {}} />
        <FingerpostBlade
          name="Main entrance"
          minutes={3}
          certainty="verified"
          best
          onPick={() => {}}
        />
        <FingerpostBlade name="East entrance" certainty="approximate" onPick={() => {}} />
        <FingerpostBlade name="Main entrance" certainty="verified" loading onPick={() => {}} />
        <BottomSheet label="Place" snap="peek" onSnapChange={() => {}}>
          <p>x</p>
        </BottomSheet>
        <Toast message="Saved." actionLabel="Undo" onAction={() => {}} />
      </>,
    );
    const buttons = [...container.querySelectorAll('button, [role="button"], [role="radio"]')];
    expect(buttons.length).toBeGreaterThan(10);
    for (const el of buttons) expect(el).toHaveAccessibleName();
  });
});
