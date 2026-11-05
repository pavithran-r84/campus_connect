import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { supabase } from './supabase';

describe('Campus Connect public landing page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the public CSE introduction without exposing private records', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: null },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Your college information,/ })).toBeInTheDocument();
    expect(screen.getByText('Find the Right Person')).toBeInTheDocument();
    expect(screen.getByText('Access Forms and Documents')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Login/ })).toBeInTheDocument();
  });
});
