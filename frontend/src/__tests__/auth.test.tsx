import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FirebaseError } from 'firebase/app';

const api = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  createAccount: vi.fn(),
  requestPasswordReset: vi.fn(),
  signInWithGoogle: vi.fn(),
}));
vi.mock('../lib/auth', async (original) => ({ ...(await original<typeof import('../lib/auth')>()), ...api, isAuthConfigured: true }));

import { AuthPage } from '../features/auth/AuthPage';
import { describeAuthError } from '../lib/auth';
import { getSessionId, resetSession } from '../lib/session';
import { useAppStore } from '../store/useAppStore';

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('sign-in page', () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
    useAppStore.setState({ dataMode: 'live' });
    render(<AuthPage />);
  });

  it('signs in with a trimmed email and explains a wrong password', async () => {
    api.signInWithPassword.mockRejectedValueOnce(new FirebaseError('auth/invalid-credential', 'x'));
    type('Email', ' a@example.com ');
    type('Password', 'not-it');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match an account');
    expect(api.signInWithPassword).toHaveBeenCalledWith('a@example.com', 'not-it');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('creates an account and keeps the typed email when switching forms', async () => {
    type('Email', 'a@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByLabelText('Email')).toHaveValue('a@example.com');
    expect(screen.getByLabelText('Name')).toHaveFocus();
    type('Name', 'Amina');
    type('Password', 'long-enough');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(api.createAccount).toHaveBeenCalledWith('Amina', 'a@example.com', 'long-enough'));
  });

  it('confirms a reset without saying whether the account exists', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    type('Email', 'a@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('If a@example.com has an account');
  });

  it('opens the demo without an account', () => {
    fireEvent.click(screen.getByTestId('open-demo'));
    expect(useAppStore.getState().dataMode).toBe('offline');
  });

  it('says nothing when the Google window is simply closed', () => {
    expect(describeAuthError(new FirebaseError('auth/popup-closed-by-user', 'x'))).toBeNull();
    expect(describeAuthError(new Error('boom'))).toBe('Something went wrong. Try again.');
  });
});

describe('signing out', () => {
  it('starts a new chat session and drops the old messages', () => {
    const before = getSessionId();
    useAppStore.getState().appendChatMessage('PK001', { id: '1', role: 'user', content: 'private', sources: [], analyses: [], timestamp: '' });
    resetSession();
    useAppStore.getState().clearUserData();
    expect(getSessionId()).not.toBe(before);
    expect(useAppStore.getState().chatByKey).toEqual({});
  });
});
