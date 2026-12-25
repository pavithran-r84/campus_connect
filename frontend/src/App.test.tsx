import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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

  it('resolves bare register numbers and aliases to @kare.ac.in and rejects malformed emails inline', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: null },
      error: null,
    });
    const signInSpy = vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials', name: 'AuthApiError', status: 400 } as never,
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    const userInput = await screen.findByLabelText(/Email address or Register Number/i);
    const passInput = screen.getByLabelText(/^Password$/i);

    fireEvent.change(userInput, { target: { value: 'bad@' } });
    fireEvent.change(passInput, { target: { value: 'secret123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Please enter a valid email address/i);
    expect(signInSpy).not.toHaveBeenCalled();

    fireEvent.change(userInput, { target: { value: '99240040112' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));
    await screen.findByRole('alert');
    expect(signInSpy).toHaveBeenCalledWith({ email: '99240040112@kare.ac.in', password: 'secret123456' });
  });
});
