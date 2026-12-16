import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { badgeApi, badgeErrorMessage, BadgeRow } from '../../services/badgeApi';
import { useBadgeScanner } from '../../hooks/useBadgeScanner';
import BadgeScanDialog from './BadgeScanDialog';

interface OperatorBadgesSectionProps {
  badges: BadgeRow[];
  technicians: { technician_id: number; name: string; active: boolean }[];
  onChanged: () => void;
}

type Action =
  | { kind: 'add' }
  | { kind: 'edit'; row: BadgeRow }
  | { kind: 'badge'; row: BadgeRow }
  | { kind: 'link'; row: BadgeRow }
  | { kind: 'remove'; row: BadgeRow }
  | null;

const mono = { fontFamily: 'monospace' } as const;

interface FormDialogProps {
  title: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  canConfirm: boolean;
  scanner?: (badge: string) => void;
  children: React.ReactNode;
}

// Shared shell for the small forms: runs the action, shows the server's message, closes on success.
const FormDialog: React.FC<FormDialogProps> = ({ title, confirmLabel, onConfirm, onClose, canConfirm, scanner, children }) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useBadgeScanner({ onScan: scanner ?? (() => undefined), enabled: !!scanner });

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(badgeErrorMessage(err, 'The change could not be saved'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {children}
          {error && <Alert severity="error">{error}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={submit} disabled={busy || !canConfirm}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

const AddOperatorDialog: React.FC<{ onDone: () => void; onClose: () => void }> = ({ onDone, onClose }) => {
  const [name, setName] = useState('');
  const [badge, setBadge] = useState('');
  return (
    <FormDialog
      title="Add operator badge"
      confirmLabel="Save"
      canConfirm={!!name.trim() && !!badge.trim()}
      scanner={setBadge}
      onClose={onClose}
      onConfirm={async () => {
        await badgeApi.createOperator(badge.trim(), name.trim());
        onDone();
      }}
    >
      <TextField autoFocus label="Name" value={name} onChange={(e) => setName(e.target.value)} fullWidth />
      <TextField
        label="Badge number"
        value={badge}
        onChange={(e) => setBadge(e.target.value)}
        helperText="Swipe the badge to fill this in"
        inputProps={{ style: mono }}
        fullWidth
      />
    </FormDialog>
  );
};

const EditNameDialog: React.FC<{ row: BadgeRow; onDone: () => void; onClose: () => void }> = ({ row, onDone, onClose }) => {
  const [name, setName] = useState(row.person_name);
  return (
    <FormDialog
      title={`Edit — ${row.person_name}`}
      confirmLabel="Save"
      canConfirm={!!name.trim()}
      onClose={onClose}
      onConfirm={async () => {
        await badgeApi.updateOperator(row.badge_id, { person_name: name.trim() });
        onDone();
      }}
    >
      <TextField autoFocus label="Name" value={name} onChange={(e) => setName(e.target.value)} fullWidth />
    </FormDialog>
  );
};

const LinkDialog: React.FC<{
  row: BadgeRow;
  badges: BadgeRow[];
  technicians: OperatorBadgesSectionProps['technicians'];
  onDone: () => void;
  onClose: () => void;
}> = ({ row, badges, technicians, onDone, onClose }) => {
  const [techId, setTechId] = useState('');
  const chosen = technicians.find((t) => String(t.technician_id) === techId);
  // Linking turns off the badge the tech already has, so say so before it happens
  const replacing =
    chosen && badges.some((b) => b.active && b.technician_id === chosen.technician_id) ? chosen : null;
  return (
    <FormDialog
      title={`Link badge ${row.badge_id}`}
      confirmLabel="Link"
      canConfirm={techId !== ''}
      onClose={onClose}
      onConfirm={async () => {
        await badgeApi.setTechnicianBadge(Number(techId), row.badge_id);
        onDone();
      }}
    >
      <TextField select label="Technician" value={techId} onChange={(e) => setTechId(e.target.value)} fullWidth>
        {technicians
          .filter((t) => t.active)
          .map((t) => (
            <MenuItem key={t.technician_id} value={String(t.technician_id)}>
              {t.name}
            </MenuItem>
          ))}
      </TextField>
      {replacing && <Alert severity="warning">{`Linking replaces ${replacing.name}'s current badge.`}</Alert>}
    </FormDialog>
  );
};

// A "Not linked" badge still works at MCS stations, so a lost one must be turned off here.
const RemoveUnlinkedDialog: React.FC<{ row: BadgeRow; onDone: () => void; onClose: () => void }> = ({
  row,
  onDone,
  onClose,
}) => (
  <FormDialog
    title={`Remove badge — ${row.person_name}`}
    confirmLabel="Turn off"
    canConfirm
    onClose={onClose}
    onConfirm={async () => {
      await badgeApi.removeUnlinked(row.badge_id);
      onDone();
    }}
  >
    <Typography>Turn off this badge? It stops working at the IMMS login and at MCS stations.</Typography>
  </FormDialog>
);

const OperatorBadgesSection: React.FC<OperatorBadgesSectionProps> = ({ badges, technicians, onChanged }) => {
  const [action, setAction] = useState<Action>(null);

  const rows = badges.filter((b) => b.role === 'operator' || (b.role === 'technician' && b.technician_id === null));
  const close = () => setAction(null);

  return (
    <Paper sx={{ mt: 4 }}>
      <Box sx={{ p: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box>
          <Typography variant="h6">Operator badges</Typography>
          <Typography variant="body2" color="textSecondary">
            Badges for people who aren’t technicians, and any technician badge not yet linked
          </Typography>
        </Box>
        <Button variant="outlined" onClick={() => setAction({ kind: 'add' })}>
          Add operator badge
        </Button>
      </Box>
      <TableContainer>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell><strong>Name</strong></TableCell>
              <TableCell><strong>Badge</strong></TableCell>
              <TableCell align="center"><strong>Actions</strong></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} align="center" sx={{ py: 3 }}>
                  <Typography color="textSecondary">No operator badges yet.</Typography>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const unlinked = row.role === 'technician';
                return (
                  <TableRow key={row.badge_id} hover>
                    <TableCell>
                      {row.person_name}
                      {unlinked && (
                        <Chip label="Not linked — link to a technician" color="warning" size="small" sx={{ ml: 1 }} />
                      )}
                    </TableCell>
                    <TableCell sx={mono}>{row.badge_id}</TableCell>
                    <TableCell align="center">
                      {unlinked ? (
                        <>
                          <Button size="small" onClick={() => setAction({ kind: 'link', row })}>
                            Link
                          </Button>
                          <Button size="small" color="error" onClick={() => setAction({ kind: 'remove', row })}>
                            Remove badge
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size="small" onClick={() => setAction({ kind: 'edit', row })}>
                            Edit
                          </Button>
                          <Button size="small" onClick={() => setAction({ kind: 'badge', row })}>
                            Update badge
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {action?.kind === 'add' && <AddOperatorDialog onDone={onChanged} onClose={close} />}
      {action?.kind === 'edit' && <EditNameDialog row={action.row} onDone={onChanged} onClose={close} />}
      {action?.kind === 'link' && (
        <LinkDialog row={action.row} badges={badges} technicians={technicians} onDone={onChanged} onClose={close} />
      )}
      {action?.kind === 'remove' && <RemoveUnlinkedDialog row={action.row} onDone={onChanged} onClose={close} />}
      {action?.kind === 'badge' && (
        <BadgeScanDialog
          open
          title={`Update badge — ${action.row.person_name}`}
          initialBadgeId={action.row.badge_id}
          onSave={async (badgeId) => {
            await badgeApi.updateOperator(action.row.badge_id, { badge_id: badgeId });
            onChanged();
          }}
          onRemove={async () => {
            await badgeApi.removeOperator(action.row.badge_id);
            onChanged();
          }}
          onClose={close}
        />
      )}
    </Paper>
  );
};

export default OperatorBadgesSection;
