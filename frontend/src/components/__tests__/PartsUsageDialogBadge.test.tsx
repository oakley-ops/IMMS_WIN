import React from 'react';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import PartsUsageDialog from '../PartsUsageDialog';
import { swipe } from '../../test-utils/keyboard';

const mockUseAuth = jest.fn();
const mockLogout = jest.fn();
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const mockBadgeLogin = jest.fn();
jest.mock('../../services/badgeApi', () => ({
  badgeApi: { login: (...args: unknown[]) => mockBadgeLogin(...args) },
  badgeErrorMessage: (err: any, fallback: string) =>
    err?.response?.data?.error || err?.response?.data?.message || fallback,
}));

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../../utils/axios', () => ({
  __esModule: true,
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

const part = {
  part_id: '7',
  name: 'Bearing 6204',
  manufacturer_part_number: 'B-6204',
  quantity: 10,
  minimum_quantity: 2,
};

const authState = (over: Record<string, unknown> = {}, user: Record<string, unknown> = {}) => ({
  user: { id: 1, username: 'tech', role: 'tech', ...user },
  badgeConfig: { enabled: true, idleMinutes: 3 },
  badgeConfigLoaded: true,
  logout: mockLogout,
  ...over,
});

const renderDialog = () => {
  const onClose = jest.fn();
  const onSuccess = jest.fn();
  render(<PartsUsageDialog open onClose={onClose} onSuccess={onSuccess} preSelectedPart={part} />);
  return { onClose, onSuccess };
};

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

const pickMachineAndQuantity = async () => {
  fireEvent.change(screen.getByLabelText('Machine'), { target: { value: 'press' } });
  fireEvent.click(await screen.findByText('Press 1'));
  fireEvent.change(screen.getByLabelText('Quantity Used'), { target: { value: '2' } });
};

describe('PartsUsageDialog badge swipe', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGet.mockResolvedValue({ data: [{ machine_id: 3, name: 'Press 1', description: 'Line A' }] });
    mockPost.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('a shared tech session must swipe before recording', async () => {
    mockUseAuth.mockReturnValue(authState());
    renderDialog();
    await flush();

    expect(screen.getByText('Swipe your badge to check out')).toBeInTheDocument();
    expect(screen.getByLabelText('Search Part')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Record Usage' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('the swipe is used for that one checkout only', async () => {
    mockUseAuth.mockReturnValue(authState());
    mockBadgeLogin.mockResolvedValue({ token: 'badge-token', user: { technician_name: 'Alex Ruiz' } });
    const { onSuccess } = renderDialog();
    await flush();

    swipe('123456789012', { target: document.body });
    await flush();

    expect(mockBadgeLogin).toHaveBeenCalledWith('123456789012');
    expect(screen.getByText('Checked out by: Alex Ruiz')).toBeInTheDocument();
    expect(screen.queryByText('Swipe your badge to check out')).not.toBeInTheDocument();

    await pickMachineAndQuantity();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Record Usage' }));
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/parts/usage',
      expect.objectContaining({ part_id: '7', machine_id: 3, quantity: 2 }),
      { headers: { Authorization: 'Bearer badge-token' } }
    );
    expect(mockLogout).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
  });

  it('an unknown badge shows the reason and keeps the station logged in', async () => {
    mockUseAuth.mockReturnValue(authState());
    mockBadgeLogin.mockRejectedValue({ response: { status: 403, data: { error: 'Badge not registered' } } });
    renderDialog();
    await flush();

    swipe('123456789012', { target: document.body });
    await flush();

    expect(screen.getByText('Badge not registered')).toBeInTheDocument();
    expect(mockLogout).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Record Usage' })).toBeDisabled();
  });

  it('shows the message from the real refusal body', async () => {
    mockUseAuth.mockReturnValue(authState());
    mockBadgeLogin.mockRejectedValue({
      response: { status: 403, data: { message: 'This badge is turned off', code: 'badge_off' } },
    });
    renderDialog();
    await flush();

    swipe('123456789012', { target: document.body });
    await flush();

    expect(screen.getByText('This badge is turned off')).toBeInTheDocument();
  });

  it('a second swipe replaces the first', async () => {
    mockUseAuth.mockReturnValue(authState());
    mockBadgeLogin
      .mockResolvedValueOnce({ token: 'token-one', user: { technician_name: 'Alex Ruiz' } })
      .mockResolvedValueOnce({ token: 'token-two', user: { technician_name: 'Sam Lee' } });
    renderDialog();
    await flush();

    swipe('111111111111', { target: document.body });
    await flush();
    expect(screen.getByText('Checked out by: Alex Ruiz')).toBeInTheDocument();

    swipe('222222222222', { target: document.body });
    await flush();
    expect(screen.getByText('Checked out by: Sam Lee')).toBeInTheDocument();
    expect(screen.queryByText('Checked out by: Alex Ruiz')).not.toBeInTheDocument();

    await pickMachineAndQuantity();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Record Usage' }));
    });
    expect(mockPost).toHaveBeenCalledWith('/api/v1/parts/usage', expect.anything(), {
      headers: { Authorization: 'Bearer token-two' },
    });
  });

  it('a failed second swipe clears the first', async () => {
    mockUseAuth.mockReturnValue(authState());
    mockBadgeLogin
      .mockResolvedValueOnce({ token: 'token-one', user: { technician_name: 'Alex Ruiz' } })
      .mockRejectedValueOnce({ response: { status: 403, data: { error: 'Badge not registered' } } });
    renderDialog();
    await flush();

    swipe('111111111111', { target: document.body });
    await flush();
    swipe('222222222222', { target: document.body });
    await flush();

    expect(screen.getByText('Badge not registered')).toBeInTheDocument();
    expect(screen.queryByText(/Checked out by/)).not.toBeInTheDocument();
    expect(screen.getByText('Swipe your badge to check out')).toBeInTheDocument();
    expect(screen.getByLabelText('Search Part')).toBeDisabled();
  });

  it('a badge session records under the signed-in tech', async () => {
    mockUseAuth.mockReturnValue(authState({}, { auth: 'badge', technician_name: 'Pat Kim' }));
    renderDialog();
    await flush();

    expect(screen.getByText('Checked out by: Pat Kim')).toBeInTheDocument();
    expect(screen.queryByText('Swipe your badge to check out')).not.toBeInTheDocument();

    await pickMachineAndQuantity();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Record Usage' }));
    });
    expect(mockPost).toHaveBeenCalledWith('/api/v1/parts/usage', expect.anything(), undefined);

    swipe('123456789012', { target: document.body });
    await flush();
    expect(mockBadgeLogin).not.toHaveBeenCalled();
  });

  it('admins check out as before', async () => {
    mockUseAuth.mockReturnValue(authState({}, { role: 'admin' }));
    renderDialog();
    await flush();

    expect(screen.queryByText('Swipe your badge to check out')).not.toBeInTheDocument();
    expect(screen.queryByText(/Checked out by/)).not.toBeInTheDocument();

    await pickMachineAndQuantity();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Record Usage' }));
    });
    expect(mockPost).toHaveBeenCalledWith('/api/v1/parts/usage', expect.anything(), undefined);
    await waitFor(() => expect(mockBadgeLogin).not.toHaveBeenCalled());
  });
});
