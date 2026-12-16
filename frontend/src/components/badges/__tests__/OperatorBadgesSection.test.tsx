import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OperatorBadgesSection from '../OperatorBadgesSection';
import { badgeApi, BadgeRow } from '../../../services/badgeApi';

jest.mock('../../../services/badgeApi', () => ({
  ...jest.requireActual('../../../services/badgeApi'),
  badgeApi: {
    setTechnicianBadge: jest.fn(),
    createOperator: jest.fn(),
    updateOperator: jest.fn(),
    removeOperator: jest.fn(),
    removeUnlinked: jest.fn(),
  },
}));

const api = badgeApi as jest.Mocked<typeof badgeApi>;

const badges: BadgeRow[] = [
  { badge_id: 'OP-0001-XYZ', person_name: 'Olive Operator', role: 'operator', technician_id: null, technician_name: null, active: true },
  { badge_id: 'LOOSE-1234', person_name: 'Loose Tech', role: 'technician', technician_id: null, technician_name: null, active: true },
  { badge_id: 'LINKED-999', person_name: 'Linked Tech', role: 'technician', technician_id: 1, technician_name: 'Linked Tech', active: true },
];
const technicians = [
  { technician_id: 1, name: 'Linked Tech', active: true },
  { technician_id: 2, name: 'Sam Spare', active: true },
  { technician_id: 3, name: 'Gone Guy', active: false },
];

describe('OperatorBadgesSection', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists operators and flags unlinked badges', () => {
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={jest.fn()} />);
    expect(screen.getByText('Olive Operator')).toBeInTheDocument();
    expect(screen.getByText('OP-0001-XYZ')).toBeInTheDocument();
    expect(screen.getByText('LOOSE-1234')).toBeInTheDocument();
    expect(screen.getByText('Not linked — link to a technician')).toBeInTheDocument();
    expect(screen.queryByText('LINKED-999')).toBeNull();
  });

  it('linking an unlinked badge assigns it to the chosen tech', async () => {
    api.setTechnicianBadge.mockResolvedValue({} as BadgeRow);
    const onChanged = jest.fn();
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Technician'));
    const list = await screen.findByRole('listbox');
    expect(within(list).queryByText('Gone Guy')).toBeNull();
    fireEvent.click(within(list).getByText('Sam Spare'));
    // Sam Spare has no badge yet, so there is nothing to warn about
    expect(within(dialog).queryByText(/Linking replaces/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(api.setTechnicianBadge).toHaveBeenCalledWith(2, 'LOOSE-1234'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('Link warns when the chosen tech already has an active badge, and still links', async () => {
    api.setTechnicianBadge.mockResolvedValue({} as BadgeRow);
    const onChanged = jest.fn();
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/Linking replaces/)).toBeNull();
    fireEvent.mouseDown(within(dialog).getByLabelText('Technician'));
    fireEvent.click(within(await screen.findByRole('listbox')).getByText('Linked Tech'));
    expect(within(dialog).getByText("Linking replaces Linked Tech's current badge.")).toBeInTheDocument();
    const link = within(dialog).getByRole('button', { name: 'Link' });
    expect(link).toBeEnabled();
    fireEvent.click(link);
    await waitFor(() => expect(api.setTechnicianBadge).toHaveBeenCalledWith(1, 'LOOSE-1234'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('a "Not linked" row offers Remove badge next to Link; operator rows do not', () => {
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={jest.fn()} />);
    const loose = screen.getByText('LOOSE-1234').closest('tr') as HTMLElement;
    expect(within(loose).getByRole('button', { name: 'Link' })).toBeInTheDocument();
    expect(within(loose).getByRole('button', { name: 'Remove badge' })).toBeInTheDocument();
    const operator = screen.getByText('OP-0001-XYZ').closest('tr') as HTMLElement;
    expect(within(operator).queryByRole('button', { name: 'Remove badge' })).toBeNull();
    expect(within(operator).getByRole('button', { name: 'Update badge' })).toBeInTheDocument();
  });

  it('Remove badge on a "Not linked" row asks first, then turns it off and refreshes the list', async () => {
    api.removeUnlinked.mockResolvedValue(undefined);
    const onChanged = jest.fn();
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={onChanged} />);
    const loose = screen.getByText('LOOSE-1234').closest('tr') as HTMLElement;
    fireEvent.click(within(loose).getByRole('button', { name: 'Remove badge' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Turn off this badge? It stops working at the IMMS login and at MCS stations.')
    ).toBeInTheDocument();
    expect(api.removeUnlinked).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(api.removeUnlinked).toHaveBeenCalledWith('LOOSE-1234'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.removeOperator).not.toHaveBeenCalled();
  });

  it('cancelling the Remove badge confirm leaves the badge on', async () => {
    const onChanged = jest.fn();
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={onChanged} />);
    const loose = screen.getByText('LOOSE-1234').closest('tr') as HTMLElement;
    fireEvent.click(within(loose).getByRole('button', { name: 'Remove badge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.removeUnlinked).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('Add operator badge creates an operator with a trimmed number', async () => {
    api.createOperator.mockResolvedValue({} as BadgeRow);
    const onChanged = jest.fn();
    render(<OperatorBadgesSection badges={[]} technicians={technicians} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add operator badge' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'New Person' } });
    fireEvent.change(within(dialog).getByLabelText('Badge number'), { target: { value: ' NEWBADGE1 ' } });
    fireEvent.click(save);
    await waitFor(() => expect(api.createOperator).toHaveBeenCalledWith('NEWBADGE1', 'New Person'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('Edit changes the name only', async () => {
    api.updateOperator.mockResolvedValue({} as BadgeRow);
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={jest.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Olive O.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateOperator).toHaveBeenCalledWith('OP-0001-XYZ', { person_name: 'Olive O.' }));
  });

  it('Update badge changes the number and Remove badge removes the operator', async () => {
    api.updateOperator.mockResolvedValue({} as BadgeRow);
    api.removeOperator.mockResolvedValue(undefined);
    render(<OperatorBadgesSection badges={badges} technicians={technicians} onChanged={jest.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Update badge' })[0]);
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Badge number'), { target: { value: 'TEMP-BADGE-7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateOperator).toHaveBeenCalledWith('OP-0001-XYZ', { badge_id: 'TEMP-BADGE-7' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getAllByRole('button', { name: 'Update badge' })[0]);
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove badge' }));
    await waitFor(() => expect(api.removeOperator).toHaveBeenCalledWith('OP-0001-XYZ'));
  });
});
