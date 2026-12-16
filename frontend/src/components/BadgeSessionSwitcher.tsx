import React, { useState } from 'react';
import { Snackbar, Alert } from '@mui/material';
import { useAuth } from '../contexts/AuthContext';
import { useBadgeScanner } from '../hooks/useBadgeScanner';

/** In a badge session, swiping another badge switches to that technician. */
const BadgeSessionSwitcher: React.FC = () => {
  const { user, loginWithBadge, endBadgeSession } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [notice, setNotice] = useState('');

  const handleScan = async (badgeId: string) => {
    // The same badge is already counted as activity by the keydowns
    if (badgeId === user?.badge_id) return;
    setSwitching(true);
    try {
      const { user: next } = await loginWithBadge(badgeId);
      setNotice(`Now checking out as ${next.technician_name ?? next.name}`);
    } catch (err: any) {
      endBadgeSession(err?.message);
    } finally {
      setSwitching(false);
    }
  };

  useBadgeScanner({ onScan: handleScan, enabled: user?.auth === 'badge' && !switching });

  return (
    <Snackbar
      open={Boolean(notice)}
      autoHideDuration={3000}
      onClose={() => setNotice('')}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert severity="success" variant="filled" onClose={() => setNotice('')}>
        {notice}
      </Alert>
    </Snackbar>
  );
};

export default BadgeSessionSwitcher;
