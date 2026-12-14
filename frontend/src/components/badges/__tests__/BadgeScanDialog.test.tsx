import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import BadgeScanDialog from '../BadgeScanDialog';
import { swipe } from '../../../test-utils/keyboard';

jest.mock('../../../services/badgeApi', () => ({
  ...jest.requireActual('../../../services/badgeApi'),
  badgeApi: {},
}));

describe('BadgeScanDialog', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const setup = (props: Partial<React.ComponentProps<typeof BadgeScanDialog>> = {}) => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    const onClose = jest.fn();
    render(<BadgeScanDialog open title="Update badge — J. Smith" onSave={onSave} onClose={onClose} {...props} />);
    return { onSave, onClose };
  };

  it('a swipe fills the badge number', () => {
    setup();
    screen.getByText('Swipe the new badge now…');
    const field = screen.getByLabelText('Badge number') as HTMLInputElement;
    act(() => field.focus());
    swipe('0123456789AB');
    expect(field.value).toBe('0123456789AB');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('save is disabled while the field is empty', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('save sends the number and closes', async () => {
    const { onSave, onClose } = setup({ initialBadgeId: ' OLD-123 ' });
    const field = screen.getByLabelText('Badge number') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '  NEW-999  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith('NEW-999');
  });

  it('a conflict shows who holds the badge and stays open', async () => {
    const onSave = jest.fn().mockRejectedValue({
      response: { status: 409, data: { error: 'This badge is already assigned to Pat Lee', code: 'BADGE_IN_USE' } },
    });
    const { onClose } = setup({ onSave, initialBadgeId: 'ABC12345' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This badge is already assigned to Pat Lee')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Remove badge appears only when allowed', async () => {
    const { unmount } = render(
      <BadgeScanDialog open title="t" initialBadgeId="X1" onSave={jest.fn()} onClose={jest.fn()} />
    );
    expect(screen.queryByRole('button', { name: 'Remove badge' })).toBeNull();
    unmount();
    const onRemove = jest.fn().mockResolvedValue(undefined);
    const onClose = jest.fn();
    render(<BadgeScanDialog open title="t" initialBadgeId="X1" onSave={jest.fn()} onRemove={onRemove} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove badge' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRemove).toHaveBeenCalled();
  });
});
