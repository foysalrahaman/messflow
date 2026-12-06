import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessflowApp } from '@/App';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('CommunicationPage UI & Mobile Navigation', () => {
  it('renders 5-item mobile bottom navigation (Home, Meals, Messages, Account, Reports)', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    render(<MessflowApp injectedRepository={repo} initialEntries={['/dashboard']} />);

    const mobileNav = await screen.findByRole('navigation', { name: /mobile quick navigation/i });
    expect(mobileNav).toBeInTheDocument();
    expect(mobileNav).toHaveTextContent('Home');
    expect(mobileNav).toHaveTextContent('Meals');
    expect(mobileNav).toHaveTextContent('Messages');
    expect(mobileNav).toHaveTextContent('Account');
    expect(mobileNav).toHaveTextContent('Reports');
  });

  it('sends on Enter and keeps Shift+Enter as newline on desktop in GroupMessenger', async () => {
    const repo = new LocalMessRepository(createInitialLocalDb(), false);
    render(<MessflowApp injectedRepository={repo} initialEntries={['/communication']} />);

    const textarea = (await screen.findByPlaceholderText(
      /Write a message/i,
    )) as HTMLTextAreaElement;

    // Type message and press Shift+Enter -> should NOT send
    fireEvent.change(textarea, { target: { value: 'Line 1' } });
    fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter', shiftKey: true });
    expect(textarea.value).toBe('Line 1');
    expect(await repo.listChatMessages()).toHaveLength(0);

    // Press Enter on desktop -> SHOULD send
    fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' });
    await waitFor(async () => {
      expect(await repo.listChatMessages()).toHaveLength(1);
    });
    expect(await screen.findByText('Line 1')).toBeInTheDocument();

    // Send via Send button
    fireEvent.change(textarea, { target: { value: 'Second message' } });
    fireEvent.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText('Second message')).toBeInTheDocument();
  });
});
