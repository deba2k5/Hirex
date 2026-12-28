import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuthGate from '@/components/auth/AuthGate';
import { getToken } from '@/lib/api';
import { mockApi } from './api';

describe('candidate sign-in and sign-up', () => {
  it('signs in, stores the token and continues', async () => {
    const api = mockApi({ 'POST /api/auth/login': () => ({ token: 'tok-123', user: { id: 'u1', role: 'candidate' } }) });
    const onAuthenticated = vi.fn();
    render(<AuthGate onBack={() => {}} onAuthenticated={onAuthenticated} />);
    const user = userEvent.setup();
    const submit = screen.getByRole('button', { name: 'Sign in' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByPlaceholderText('you@example.com'), 'asha@example.test');
    await user.type(screen.getByPlaceholderText('••••••••'), 'secret123');
    await user.click(submit);
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalled());
    expect(getToken()).toBe('tok-123');
    expect(api.called('POST', '/api/auth/login')[0].body).toEqual({ email: 'asha@example.test', password: 'secret123' });
  });

  it('shows the server\'s error and stays signed out on bad credentials', async () => {
    mockApi({ 'POST /api/auth/login': () => [401, { error: 'invalid_credentials' }] });
    const onAuthenticated = vi.fn();
    render(<AuthGate onBack={() => {}} onAuthenticated={onAuthenticated} />);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText('you@example.com'), 'asha@example.test');
    await user.type(screen.getByPlaceholderText('••••••••'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('invalid_credentials')).toBeInTheDocument();
    expect(onAuthenticated).not.toHaveBeenCalled();
    expect(getToken()).toBeNull();
  });

  it('creates an account only once every field is filled, and sends the institution code', async () => {
    const api = mockApi({ 'POST /api/auth/signup': () => [201, { token: 'new-tok', user: { id: 'u2', role: 'candidate' } }] });
    const onAuthenticated = vi.fn();
    render(<AuthGate onBack={() => {}} onAuthenticated={onAuthenticated} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /create/i }));
    const submit = screen.getByRole('button', { name: 'Create account' });
    await user.type(screen.getByPlaceholderText('Your name'), 'Asha Rao');
    await user.type(screen.getByPlaceholderText('you@example.com'), 'asha@example.test');
    await user.type(screen.getByPlaceholderText('e.g. 3rd Year'), '3');
    await user.type(screen.getByPlaceholderText('e.g. Computer Science'), 'CSE');
    await user.type(screen.getByPlaceholderText('Your enrollment number'), 'E1');
    await user.type(screen.getByPlaceholderText('••••••••'), '12345');
    expect(submit).toBeDisabled();
    await user.type(screen.getByPlaceholderText('••••••••'), '6');
    await user.type(screen.getByPlaceholderText('From your placement cell'), 'abc12345');
    await user.click(submit);
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalled());
    expect(api.called('POST', '/api/auth/signup')[0].body).toMatchObject({ name: 'Asha Rao', password: '123456', institutionCode: 'ABC12345' });
  });
});
