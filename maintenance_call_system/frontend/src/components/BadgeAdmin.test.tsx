import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const { getBadges, getReaders, getMachines, registerReader, updateReader } = vi.hoisted(() => ({
  getBadges: vi.fn(),
  getReaders: vi.fn(),
  getMachines: vi.fn(),
  registerReader: vi.fn(),
  updateReader: vi.fn(),
}));

vi.mock('../services/maintenanceCallService', () => ({
  default: { getBadges, getReaders, getMachines, registerReader, updateReader },
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}));

import BadgeAdmin from './BadgeAdmin';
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

beforeEach(() => {
  vi.clearAllMocks();
  mockUseAuth.mockReturnValue(signedInAs('admin'));
  getBadges.mockResolvedValue([]);
  getReaders.mockResolvedValue([]);
  getMachines.mockResolvedValue([]);
});

describe('BadgeAdmin', () => {
  it('renders Badges and Readers tabs', async () => {
    render(<BadgeAdmin />);
    expect(await screen.findByRole('tab', { name: /Badges/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Readers/i })).toBeInTheDocument();
  });

  it('calls getBadges, getReaders, and getMachines on mount', async () => {
    render(<BadgeAdmin />);
    await waitFor(() => {
      expect(getBadges).toHaveBeenCalledTimes(1);
      expect(getReaders).toHaveBeenCalledTimes(1);
      expect(getMachines).toHaveBeenCalledTimes(1);
    });
  });

  it('displays registered badges in the Badges tab', async () => {
    getBadges.mockResolvedValueOnce([
      { badge_id: 'B001', person_name: 'Alice Smith', role: 'operator', technician_id: null, active: true },
    ]);
    render(<BadgeAdmin />);
    expect(await screen.findByText('Alice Smith')).toBeInTheDocument();
    expect(screen.getByText('B001')).toBeInTheDocument();
  });

  it('the Badges tab is read-only and links to IMMS Technicians', async () => {
    getBadges.mockResolvedValueOnce([
      { badge_id: 'B001', person_name: 'Alice Smith', role: 'operator', technician_id: null, active: true },
    ]);
    render(<BadgeAdmin />);
    expect(await screen.findByText('Alice Smith')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Register Badge/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Badges are managed in IMMS/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Technicians/i })).toHaveAttribute('href', 'http://localhost:3000/technicians');
  });

  it('a non-admin still gets the Readers view, but no badge list, and badges are never fetched', async () => {
    mockUseAuth.mockReturnValue(signedInAs('tech'));
    getBadges.mockResolvedValue([
      { badge_id: 'B001', person_name: 'Alice Smith', role: 'operator', technician_id: null, active: true },
    ]);
    getReaders.mockResolvedValueOnce([
      { reader_id: 1, reader_key: 'press-1', machine_id: 1, machine_name: 'Press 701', location_label: 'Bay 1', active: true },
    ]);
    render(<BadgeAdmin />);
    expect(await screen.findByText(/\/station\?reader=press-1/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Readers/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Register Reader/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Badges/i })).not.toBeInTheDocument();
    expect(screen.queryByText('B001')).not.toBeInTheDocument();
    expect(getBadges).not.toHaveBeenCalled();
    expect(getReaders).toHaveBeenCalledTimes(1);
    expect(getMachines).toHaveBeenCalledTimes(1);
  });

  it('station URL in Readers tab uses /station?reader= not /maintenance-call/station', async () => {
    getReaders.mockResolvedValueOnce([
      { reader_id: 1, reader_key: 'press-1', machine_id: 1, machine_name: 'Press 701', location_label: 'Bay 1', active: true },
    ]);
    render(<BadgeAdmin />);
    // Switch to Readers tab
    const readersTab = await screen.findByRole('tab', { name: /Readers/i });
    await userEvent.click(readersTab);
    await waitFor(() => {
      expect(screen.getByText(/\/station\?reader=press-1/i)).toBeInTheDocument();
      expect(screen.queryByText(/maintenance-call\/station/i)).not.toBeInTheDocument();
    });
  });
});
