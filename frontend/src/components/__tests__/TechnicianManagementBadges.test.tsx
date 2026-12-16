import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import TechnicianManagement from '../TechnicianManagement';
import axiosInstance from '../../utils/axios';
import { badgeApi, BadgeRow } from '../../services/badgeApi';

jest.mock('../../utils/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));
jest.mock('../../services/badgeApi', () => ({
  ...jest.requireActual('../../services/badgeApi'),
  badgeApi: {
    list: jest.fn(),
    setTechnicianBadge: jest.fn(),
    removeTechnicianBadge: jest.fn(),
    createOperator: jest.fn(),
    updateOperator: jest.fn(),
    removeOperator: jest.fn(),
  },
}));

const http = axiosInstance as jest.Mocked<typeof axiosInstance>;
const api = badgeApi as jest.Mocked<typeof badgeApi>;

const techs = [
  { technician_id: 1, name: 'Jo Smith', active: true, created_at: '2026-01-01', updated_at: '2026-01-02' },
  { technician_id: 2, name: 'Ann Bare', active: true, created_at: '2026-01-01', updated_at: '2026-01-02' },
];
const badgeRows: BadgeRow[] = [
  { badge_id: 'JOBADGE12345', person_name: 'Jo Smith', role: 'technician', technician_id: 1, technician_name: 'Jo Smith', active: true },
];

describe('TechnicianManagement badges', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    http.get.mockResolvedValue({ data: techs });
    api.list.mockResolvedValue(badgeRows);
    api.setTechnicianBadge.mockResolvedValue({} as BadgeRow);
  });

  const rowFor = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;

  it('shows each tech’s badge and a button to update it', async () => {
    render(<TechnicianManagement />);
    const row = await rowFor('Jo Smith');
    expect(within(row).getByText('JOBADGE12345')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Update badge' })).toBeInTheDocument();
  });

  it('updating a badge calls the API with the scanned number and refreshes', async () => {
    render(<TechnicianManagement />);
    const row = await rowFor('Jo Smith');
    fireEvent.click(within(row).getByRole('button', { name: 'Update badge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Remove badge' })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Badge number'), { target: { value: 'TEMPBADGE99' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setTechnicianBadge).toHaveBeenCalledWith(1, 'TEMPBADGE99'));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it('a tech without a badge gets Scan badge', async () => {
    render(<TechnicianManagement />);
    const row = await rowFor('Ann Bare');
    expect(within(row).getByText('No badge')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Scan badge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Remove badge' })).toBeNull();
  });

  it('Remove badge removes the technician badge and refreshes', async () => {
    api.removeTechnicianBadge.mockResolvedValue(undefined);
    render(<TechnicianManagement />);
    const row = await rowFor('Jo Smith');
    fireEvent.click(within(row).getByRole('button', { name: 'Update badge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove badge' }));
    await waitFor(() => expect(api.removeTechnicianBadge).toHaveBeenCalledWith(1));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it('adding a technician with a badge saves the badge after the POST', async () => {
    http.post.mockResolvedValue({ data: { technician_id: 7, name: 'New Tech' } });
    render(<TechnicianManagement />);
    await rowFor('Jo Smith');
    fireEvent.click(screen.getByRole('button', { name: /Add New Technician/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Technician Name'), { target: { value: 'New Tech' } });
    fireEvent.change(within(dialog).getByLabelText('Badge number (optional)'), { target: { value: ' NEWTECH1234 ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.setTechnicianBadge).toHaveBeenCalledWith(7, 'NEWTECH1234'));
  });

  it('a failed badge save after adding keeps the technician and says why', async () => {
    http.post.mockResolvedValue({ data: { technician_id: 7, name: 'New Tech' } });
    api.setTechnicianBadge.mockRejectedValue({ response: { data: { error: 'This badge is already assigned to Pat Lee' } } });
    render(<TechnicianManagement />);
    await rowFor('Jo Smith');
    fireEvent.click(screen.getByRole('button', { name: /Add New Technician/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Technician Name'), { target: { value: 'New Tech' } });
    fireEvent.change(within(dialog).getByLabelText('Badge number (optional)'), { target: { value: 'NEWTECH1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(
      await screen.findByText('Technician added, but: This badge is already assigned to Pat Lee')
    ).toBeInTheDocument();
  });

  it('the edit dialog has no badge field', async () => {
    render(<TechnicianManagement />);
    const row = await rowFor('Jo Smith');
    fireEvent.click(within(row).getByRole('button', { name: 'Edit Technician' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Badge number (optional)')).toBeNull();
  });
});
