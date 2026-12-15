import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const { getCalls, getBadges, getMetrics } = vi.hoisted(() => ({
  getCalls: vi.fn(),
  getBadges: vi.fn(),
  getMetrics: vi.fn(),
}));

vi.mock('../services/maintenanceCallService', () => ({
  default: { getCalls, getBadges, getMetrics },
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}));

import MaintenanceCalls from './MaintenanceCalls';
import { useAuth } from '../contexts/AuthContext';

const mockUseAuth = vi.mocked(useAuth);
const signedInAs = (role: string) => ({
  user: { id: 1, username: role, role },
  token: 'tok',
  isLoading: false,
  isAuthenticated: true,
  logout: vi.fn(),
  redirectToLogin: vi.fn(),
});

const openCall = {
  call_id: 41,
  machine_id: 10,
  machine_name: 'Press 701',
  machine_location: 'Bay 1',
  operator_name: 'Joe Operator',
  status: 'open',
  priority: 'normal',
  shift_name: 'A',
  called_at: '2026-12-14T10:00:00Z',
  technician_arrived_at: null,
  resolved_at: null,
  technician_name: null,
  reason_category: null,
  problem_description: null,
  resolution_notes: null,
  suspension_notes: null,
  response_seconds: null,
  repair_seconds: null,
  downtime_seconds: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  getCalls.mockResolvedValue([openCall]);
  getBadges.mockResolvedValue([
    { badge_id: 'B001', person_name: 'Alice Smith', role: 'operator', technician_id: null, active: true },
  ]);
});

describe('MaintenanceCalls', () => {
  it('a non-admin keeps Call History but gets no Badges tab, and badges are never fetched', async () => {
    mockUseAuth.mockReturnValue(signedInAs('tech'));
    render(<MaintenanceCalls />);
    expect(await screen.findByText('Press 701')).toBeInTheDocument();
    expect(screen.getByText('Joe Operator')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Call History/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Badges/i })).not.toBeInTheDocument();
    expect(getBadges).not.toHaveBeenCalled();
  });

  it('an admin sees the Badges tab with the badge numbers', async () => {
    mockUseAuth.mockReturnValue(signedInAs('admin'));
    render(<MaintenanceCalls />);
    expect(await screen.findByText('Press 701')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: /Badges/i }));
    expect(await screen.findByText('B001')).toBeInTheDocument();
    expect(screen.getByText('Alice Smith')).toBeInTheDocument();
    expect(getBadges).toHaveBeenCalledTimes(1);
  });
});
