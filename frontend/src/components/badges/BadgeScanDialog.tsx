import React, { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { badgeErrorMessage } from '../../services/badgeApi';
import { useBadgeScanner } from '../../hooks/useBadgeScanner';

interface BadgeScanDialogProps {
  open: boolean;
  title: string;
  initialBadgeId?: string | null;
  onSave: (badgeId: string) => Promise<void>;
  onRemove?: () => Promise<void>;
  onClose: () => void;
}

const BadgeScanDialog: React.FC<BadgeScanDialogProps> = ({ open, title, initialBadgeId, onSave, onRemove, onClose }) => {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setValue(initialBadgeId ?? '');
      setError(null);
      setBusy(false);
    }
  }, [open, initialBadgeId]);

  useBadgeScanner({ onScan: setValue, enabled: open });

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onClose();
    } catch (err) {
      setError(badgeErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const trimmed = value.trim();

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body1" sx={{ mb: 2 }}>
          Swipe the new badge now…
        </Typography>
        <TextField
          autoFocus
          fullWidth
          label="Badge number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputProps={{ style: { fontFamily: 'monospace' } }}
        />
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        {onRemove && (
          <Button color="error" disabled={busy} onClick={() => run(onRemove, 'The badge could not be removed')} sx={{ mr: 'auto' }}>
            Remove badge
          </Button>
        )}
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={busy || !trimmed}
          onClick={() => run(() => onSave(trimmed), 'The badge could not be saved')}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default BadgeScanDialog;
