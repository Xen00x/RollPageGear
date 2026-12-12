import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { compendiumClient } from '@/db/compendiumClient';
import { useAppStore } from '@/store/appStore';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useAppStore.setState(useAppStore.getInitialState());
});

it.each(['Sheet', 'Actions', 'Spells', 'Gear'])('offers both import formats from an empty %s tab', async tab => {
  vi.spyOn(compendiumClient, 'sync').mockImplementation(() => new Promise(() => {}));
  render(<App />);
  fireEvent.click(screen.getByRole('tab', { name: tab }));
  fireEvent.click(await screen.findByRole('button', { name: 'Import Character' }));
  const importDialog = await screen.findByRole('dialog');
  expect(importDialog.getAttribute('data-drawer-direction')).toBe('top');
  expect(importDialog.getAttribute('data-drawer-centered')).toBe('true');
  expect(screen.getByRole('button', { name: /RollPageGear Backup/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /External Sheet \/ AI Import/ })).toBeVisible();
});

it('carries v5 JSON from backup into the external converter', async () => {
  vi.spyOn(compendiumClient, 'sync').mockImplementation(() => new Promise(() => {}));
  render(<App />);
  const roster = screen.getByRole('button', { name: /Open Characters/i });
  roster.focus();
  expect(roster).toHaveFocus();
  fireEvent.click(roster);
  expect(await screen.findByRole('dialog')).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: 'Import Character' }));
  fireEvent.click(await screen.findByRole('button', { name: /RollPageGear Backup/ }));
  fireEvent.click(await screen.findByText('Paste JSON'));
  const raw = JSON.stringify({ data: {
    name: 'Test Bard', classes: [{ level: 4, definition: { name: 'Bard' } }], stats: [{ id: 1, value: 10 }],
  } });
  fireEvent.change(await screen.findByPlaceholderText(/Paste BackupBundle/), { target: { value: raw } });
  fireEvent.click(await screen.findByRole('button', { name: /Open External Sheet Converter/ }));
  const validateBtn = await screen.findByRole('button', { name: /Validate & Match/ });
  expect(validateBtn).toBeEnabled();
  const matchingInputs = screen.getAllByDisplayValue(raw);
  expect(matchingInputs.some((el) => el.getAttribute('placeholder') !== 'Paste BackupBundle or CharacterRecord JSON...')).toBe(true);
});
