'use client';
import React, { useEffect, useState, useCallback } from 'react';
import {
  Box, Typography, Tabs, Tab, Paper, Table, TableHead, TableRow,
  TableCell, TableBody, Button, Dialog, DialogTitle, DialogContent,
  DialogActions, TextField, MenuItem, Select, FormControl, InputLabel,
  Chip, IconButton, Tooltip, CircularProgress, Alert, Link,
} from '@mui/material';
import { Add, Edit, Badge, Router } from '@mui/icons-material';
import svc from '../services/maintenanceCallService';
import type { BadgeRegistration, BadgeReader } from '../services/maintenanceCallService';
import { immsTechniciansUrl } from '../services/immsLinks';
import { useAuth } from '../contexts/AuthContext';

interface Machine { machine_id: number; name: string; }

type View = 'badges' | 'readers';

const MCS_BASE = process.env.NEXT_PUBLIC_MCS_URL || 'http://localhost:3003';

export default function BadgeAdmin() {
  const { user } = useAuth();
  // Badge numbers are credentials (one signs a tech in to IMMS), so only admins see them
  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState<View>('badges');
  const view: View = isAdmin ? tab : 'readers';
  const [badges, setBadges] = useState<BadgeRegistration[]>([]);
  const [readers, setReaders] = useState<BadgeReader[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Reader dialog
  const [readerDialog, setReaderDialog] = useState(false);
  const [editReader, setEditReader] = useState<BadgeReader | null>(null);
  const [readerForm, setReaderForm] = useState({ reader_key: '', machine_id: '', location_label: '' });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [b, r, m] = await Promise.all([
        isAdmin ? svc.getBadges() : Promise.resolve<BadgeRegistration[]>([]),
        svc.getReaders(),
        svc.getMachines(),
      ]);
      setBadges(b);
      setReaders(r);
      setMachines(m);
    } catch {
      setError('Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const openNewReader = () => {
    setEditReader(null);
    setReaderForm({ reader_key: '', machine_id: '', location_label: '' });
    setReaderDialog(true);
  };

  const openEditReader = (r: BadgeReader) => {
    setEditReader(r);
    setReaderForm({ reader_key: r.reader_key, machine_id: r.machine_id?.toString() || '', location_label: r.location_label || '' });
    setReaderDialog(true);
  };

  const saveReader = async () => {
    setError('');
    try {
      const parsedMachineId = parseInt(readerForm.machine_id, 10);
      if (!readerForm.machine_id || isNaN(parsedMachineId)) {
        setError('Please select a machine');
        return;
      }
      const payload = {
        reader_key: readerForm.reader_key,
        machine_id: parsedMachineId,
        location_label: readerForm.location_label,
      };
      if (editReader) {
        await svc.updateReader(editReader.reader_id, payload);
      } else {
        await svc.registerReader(payload);
      }
      setSuccess('Reader saved');
      setReaderDialog(false);
      fetchAll();
    } catch (err: unknown) {
      console.error('saveReader error:', err);
      const e = err as { response?: { data?: { error?: string } } };
      setError(e?.response?.data?.error || 'Failed to save reader');
    }
  };

  return (
    <Box p={3}>
      <Typography variant="h4" fontWeight="bold" mb={3}>Badge &amp; Reader Admin</Typography>

      {error && <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2 }}>{error}</Alert>}
      {success && <Alert severity="success" onClose={() => setSuccess('')} sx={{ mb: 2 }}>{success}</Alert>}

      <Tabs value={view} onChange={(_, v: View) => setTab(v)} sx={{ mb: 2 }}>
        {isAdmin && <Tab value="badges" icon={<Badge />} iconPosition="start" label={`Badges (${badges.length})`} />}
        <Tab value="readers" icon={<Router />} iconPosition="start" label={`Readers (${readers.length})`} />
      </Tabs>

      {loading ? (
        <Box display="flex" justifyContent="center" p={4}><CircularProgress /></Box>
      ) : view === 'badges' ? (

        /* ── Badges tab ── */
        <Box>
          <Alert severity="info" sx={{ mb: 2 }}>
            Badges are managed in IMMS &rarr;{' '}
            <Link href={immsTechniciansUrl()} target="_blank" rel="noopener noreferrer">Technicians</Link>
          </Alert>
          <Paper>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ bgcolor: 'grey.100' }}>
                  <TableCell><strong>Badge ID</strong></TableCell>
                  <TableCell><strong>Name</strong></TableCell>
                  <TableCell><strong>Role</strong></TableCell>
                  <TableCell><strong>Status</strong></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {badges.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                      No badges registered yet
                    </TableCell>
                  </TableRow>
                ) : badges.map(b => (
                  <TableRow key={b.badge_id} hover>
                    <TableCell><code>{b.badge_id}</code></TableCell>
                    <TableCell>{b.person_name}</TableCell>
                    <TableCell>
                      <Chip label={b.role} size="small" color={b.role === 'technician' ? 'primary' : 'default'} />
                    </TableCell>
                    <TableCell>
                      <Chip label={b.active ? 'Active' : 'Inactive'} size="small" color={b.active ? 'success' : 'default'} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        </Box>

      ) : (

        /* ── Readers tab ── */
        <Box>
          <Box display="flex" justifyContent="flex-end" mb={2}>
            <Button variant="contained" startIcon={<Add />} onClick={openNewReader}>Register Reader</Button>
          </Box>
          <Paper>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ bgcolor: 'grey.100' }}>
                  <TableCell><strong>Reader Key</strong></TableCell>
                  <TableCell><strong>Machine</strong></TableCell>
                  <TableCell><strong>Location Label</strong></TableCell>
                  <TableCell><strong>Station URL</strong></TableCell>
                  <TableCell><strong>Status</strong></TableCell>
                  <TableCell><strong>Actions</strong></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {readers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                      No readers registered yet
                    </TableCell>
                  </TableRow>
                ) : readers.map(r => (
                  <TableRow key={r.reader_id} hover>
                    <TableCell><code>{r.reader_key}</code></TableCell>
                    <TableCell>{r.machine_name}</TableCell>
                    <TableCell>{r.location_label}</TableCell>
                    <TableCell>
                      <Typography variant="caption" color="primary" sx={{ fontFamily: 'monospace' }}>
                        {MCS_BASE}/station?reader={r.reader_key}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip label={r.active ? 'Active' : 'Inactive'} size="small" color={r.active ? 'success' : 'default'} />
                    </TableCell>
                    <TableCell>
                      <Tooltip title="Edit">
                        <IconButton size="small" onClick={() => openEditReader(r)}><Edit fontSize="small" /></IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        </Box>
      )}

      {/* Reader dialog */}
      <Dialog open={readerDialog} onClose={() => setReaderDialog(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{editReader ? 'Edit Reader' : 'Register New Reader'}</DialogTitle>
        <DialogContent>
          <Box display="flex" flexDirection="column" gap={2} mt={1}>
            <TextField
              label="Reader Key *"
              value={readerForm.reader_key}
              onChange={e => setReaderForm(f => ({ ...f, reader_key: e.target.value }))}
              fullWidth
              helperText="Unique ID for this reader (used in the station URL)"
              disabled={!!editReader}
            />
            <FormControl fullWidth>
              <InputLabel>Machine *</InputLabel>
              <Select
                value={readerForm.machine_id}
                label="Machine *"
                onChange={e => setReaderForm(f => ({ ...f, machine_id: e.target.value }))}
              >
                <MenuItem value="">— Select Machine —</MenuItem>
                {machines.map(m => (
                  <MenuItem key={m.machine_id} value={m.machine_id.toString()}>{m.name}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="Location Label"
              value={readerForm.location_label}
              onChange={e => setReaderForm(f => ({ ...f, location_label: e.target.value }))}
              fullWidth
              placeholder="e.g. Press #3 — Bay 2"
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReaderDialog(false)}>Cancel</Button>
          <Button variant="contained" onClick={saveReader} disabled={!readerForm.reader_key || !readerForm.machine_id}>
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
