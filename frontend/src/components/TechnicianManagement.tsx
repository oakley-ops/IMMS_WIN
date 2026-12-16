import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  IconButton,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  CircularProgress,
  Alert,
  Tooltip,
  Chip,
  Switch,
  FormControlLabel,
  Grid,
  Card,
  CardContent,
  Divider
} from '@mui/material';
import {
  Edit as EditIcon,
  Delete as DeleteIcon,
  Add as AddIcon,
  Person as PersonIcon,
  PersonAdd as PersonAddIcon,
  RestartAlt as RestartAltIcon,
  Build as BuildIcon,
  CheckCircle as CheckCircleIcon,
  Cancel as CancelIcon
} from '@mui/icons-material';
import axiosInstance from '../utils/axios';
import { PRIMARY_ORANGE } from '../theme';
import { badgeApi, badgeErrorMessage, BadgeRow } from '../services/badgeApi';
import { useBadgeScanner } from '../hooks/useBadgeScanner';
import BadgeScanDialog from './badges/BadgeScanDialog';
import OperatorBadgesSection from './badges/OperatorBadgesSection';

interface Technician {
  technician_id: number;
  name: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

interface TechnicianFormData {
  name: string;
  active: boolean;
}

const TechnicianManagement: React.FC = () => {
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [openDialog, setOpenDialog] = useState(false);
  const [selectedTechnician, setSelectedTechnician] = useState<Technician | null>(null);
  const [formData, setFormData] = useState<TechnicianFormData>({
    name: '',
    active: true
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [badges, setBadges] = useState<BadgeRow[]>([]);
  const [newBadge, setNewBadge] = useState('');
  const [badgeTarget, setBadgeTarget] = useState<Technician | null>(null);

  useEffect(() => {
    fetchTechnicians();
    fetchBadges();
  }, []);

  // A reader at this PC fills the Add dialog's badge field
  useBadgeScanner({ onScan: setNewBadge, enabled: openDialog && !selectedTechnician });

  const fetchBadges = async () => {
    try {
      setBadges(await badgeApi.list());
    } catch (err) {
      console.error('Error fetching badges:', err);
      setError(badgeErrorMessage(err, 'Failed to load badges.'));
    }
  };

  const badgeFor = (technicianId: number) =>
    badges.find((b) => b.role === 'technician' && b.technician_id === technicianId);

  const fetchTechnicians = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const response = await axiosInstance.get('/api/v1/technicians/all');
      setTechnicians(response.data || []);
    } catch (error: any) {
      console.error('Error fetching technicians:', error);
      setError('Failed to load technicians. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenDialog = (technician?: Technician) => {
    if (technician) {
      // Edit mode
      setSelectedTechnician(technician);
      setFormData({
        name: technician.name,
        active: technician.active
      });
    } else {
      // Add mode
      setSelectedTechnician(null);
      setNewBadge('');
      setFormData({
        name: '',
        active: true
      });
    }
    setOpenDialog(true);
  };

  const handleCloseDialog = () => {
    setOpenDialog(false);
    setSelectedTechnician(null);
    setFormData({ name: '', active: true });
    setNewBadge('');
    setError(null);
  };

  const handleSubmit = async () => {
    if (!formData.name.trim()) {
      setError('Technician name is required');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      let badgeProblem: string | null = null;
      if (selectedTechnician) {
        // Update existing technician
        await axiosInstance.put(`/api/v1/technicians/${selectedTechnician.technician_id}`, formData);
        setSuccess('Technician updated successfully');
      } else {
        // Create new technician
        const created = await axiosInstance.post('/api/v1/technicians', formData);
        setSuccess('Technician added successfully');
        const badge = newBadge.trim();
        if (badge) {
          try {
            await badgeApi.setTechnicianBadge(created.data.technician_id, badge);
          } catch (badgeError) {
            badgeProblem = badgeErrorMessage(badgeError, 'the badge could not be saved');
          }
        }
      }

      handleCloseDialog();
      fetchTechnicians(); // clears the page error, so any badge message is set after it
      fetchBadges();
      if (badgeProblem) {
        setSuccess(null);
        setError(`Technician added, but: ${badgeProblem}`);
      }
    } catch (error: any) {
      console.error('Error submitting technician:', error);
      const errorMessage = error.response?.data?.error || 'Failed to save technician';
      setError(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivate = async (technician: Technician) => {
    if (window.confirm(`Are you sure you want to deactivate ${technician.name}?`)) {
      try {
        await axiosInstance.delete(`/api/v1/technicians/${technician.technician_id}`);
        setSuccess('Technician deactivated successfully');
        fetchTechnicians();
      } catch (error: any) {
        console.error('Error deactivating technician:', error);
        const errorMessage = error.response?.data?.error || 'Failed to deactivate technician';
        setError(errorMessage);
      }
    }
  };

  const handleReactivate = async (technician: Technician) => {
    try {
      await axiosInstance.post(`/api/v1/technicians/${technician.technician_id}/reactivate`);
      setSuccess('Technician reactivated successfully');
      fetchTechnicians();
    } catch (error: any) {
      console.error('Error reactivating technician:', error);
      const errorMessage = error.response?.data?.error || 'Failed to reactivate technician';
      setError(errorMessage);
    }
  };

  const activeTechnicians = technicians.filter(t => t.active);
  const inactiveTechnicians = technicians.filter(t => t.active === false);

  if (loading) {
    return (
      <Box sx={{ p: 3 }}>
        <Box display="flex" justifyContent="center" alignItems="center" minHeight="400px">
          <CircularProgress />
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ p: 3 }}>
      {/* Header */}
      <Box sx={{ mb: 4 }}>
        <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ width: 6, height: 40, bgcolor: PRIMARY_ORANGE, borderRadius: 1 }} />
            <Typography variant="h4" sx={{ fontWeight: 'bold' }}>
              Technician Management
            </Typography>
          </Box>
          <Button
            startIcon={<AddIcon />}
            onClick={() => handleOpenDialog()}
            variant="contained"
            color="primary"
          >
            Add New Technician
          </Button>
        </Box>
        
        <Typography variant="body1" color="textSecondary">
          Manage technicians for preventive maintenance assignments
        </Typography>
      </Box>

      {/* Statistics Cards */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        <Grid item xs={12} sm={6} md={3}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center">
                <PersonIcon sx={{ color: 'success.main', mr: 2 }} />
                <Box>
                  <Typography variant="h4" sx={{ color: 'success.main', fontWeight: 'bold' }}>
                    {activeTechnicians.length}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    Active Technicians
                  </Typography>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>
        
        <Grid item xs={12} sm={6} md={3}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center">
                <CancelIcon sx={{ color: 'error.main', mr: 2 }} />
                <Box>
                  <Typography variant="h4" sx={{ color: 'error.main', fontWeight: 'bold' }}>
                    {inactiveTechnicians.length}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    Inactive Technicians
                  </Typography>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>
        
        <Grid item xs={12} sm={6} md={3}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center">
                <PersonAddIcon sx={{ color: 'info.main', mr: 2 }} />
                <Box>
                  <Typography variant="h4" sx={{ color: 'info.main', fontWeight: 'bold' }}>
                    {technicians.length}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    Total Technicians
                  </Typography>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>
        
        <Grid item xs={12} sm={6} md={3}>
          <Card>
            <CardContent>
              <Box display="flex" alignItems="center">
                <BuildIcon sx={{ color: 'warning.main', mr: 2 }} />
                <Box>
                  <Typography variant="h4" sx={{ color: 'warning.main', fontWeight: 'bold' }}>
                    {activeTechnicians.length}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    Available for PM
                  </Typography>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Alerts */}
      {error && (
        <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {success && (
        <Alert severity="success" sx={{ mb: 3 }} onClose={() => setSuccess(null)}>
          {success}
        </Alert>
      )}

      {/* Active Technicians Table */}
      <Paper sx={{ mb: 4 }}>
        <Box sx={{ p: 3, backgroundColor: 'secondary.main', color: 'white' }}>
          <Typography variant="h6" sx={{ display: 'flex', alignItems: 'center' }}>
            <CheckCircleIcon sx={{ mr: 1 }} />
            Active Technicians ({activeTechnicians.length})
          </Typography>
        </Box>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell><strong>Name</strong></TableCell>
                <TableCell><strong>Status</strong></TableCell>
                <TableCell><strong>Badge</strong></TableCell>
                <TableCell><strong>Created</strong></TableCell>
                <TableCell><strong>Last Updated</strong></TableCell>
                <TableCell align="center"><strong>Actions</strong></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {activeTechnicians.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                    <Typography color="textSecondary">
                      No active technicians found. Add your first technician!
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                activeTechnicians.map((technician) => (
                  <TableRow key={technician.technician_id} hover>
                    <TableCell>
                      <Box display="flex" alignItems="center">
                        <PersonIcon sx={{ mr: 1, color: 'secondary.main' }} />
                        {technician.name}
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Chip 
                        label="Active" 
                        color="success" 
                        size="small"
                        icon={<CheckCircleIcon />}
                      />
                    </TableCell>
                    <TableCell>
                      {badgeFor(technician.technician_id) ? (
                        <Box display="flex" alignItems="center" gap={1}>
                          <span style={{ fontFamily: 'monospace' }}>{badgeFor(technician.technician_id)!.badge_id}</span>
                          <Button size="small" onClick={() => setBadgeTarget(technician)}>Update badge</Button>
                        </Box>
                      ) : (
                        <Box display="flex" alignItems="center" gap={1}>
                          <Typography variant="body2" color="textSecondary">No badge</Typography>
                          <Button size="small" onClick={() => setBadgeTarget(technician)}>Scan badge</Button>
                        </Box>
                      )}
                    </TableCell>
                    <TableCell>
                      {new Date(technician.created_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      {new Date(technician.updated_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title="Edit Technician">
                        <IconButton 
                          onClick={() => handleOpenDialog(technician)}
                          color="primary"
                          size="small"
                        >
                          <EditIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Deactivate Technician">
                        <IconButton 
                          onClick={() => handleDeactivate(technician)}
                          color="error"
                          size="small"
                        >
                          <DeleteIcon />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      <OperatorBadgesSection badges={badges} technicians={technicians} onChanged={fetchBadges} />

      {badgeTarget && (
        <BadgeScanDialog
          open
          title={`${badgeFor(badgeTarget.technician_id) ? 'Update' : 'Scan'} badge — ${badgeTarget.name}`}
          initialBadgeId={badgeFor(badgeTarget.technician_id)?.badge_id ?? null}
          onSave={async (badgeId) => {
            await badgeApi.setTechnicianBadge(badgeTarget.technician_id, badgeId);
            await fetchBadges();
          }}
          onRemove={
            badgeFor(badgeTarget.technician_id)
              ? async () => {
                  await badgeApi.removeTechnicianBadge(badgeTarget.technician_id);
                  await fetchBadges();
                }
              : undefined
          }
          onClose={() => setBadgeTarget(null)}
        />
      )}

      {/* Inactive Technicians Table
      {inactiveTechnicians.length > 0 && (
        <Paper>
          <Box sx={{ p: 3, backgroundColor: 'error.main', color: 'white' }}>
            <Typography variant="h6" sx={{ display: 'flex', alignItems: 'center' }}>
              <CancelIcon sx={{ mr: 1 }} />
              Inactive Technicians ({inactiveTechnicians.length})
            </Typography>
          </Box>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell><strong>Name</strong></TableCell>
                  <TableCell><strong>Status</strong></TableCell>
                  <TableCell><strong>Created</strong></TableCell>
                  <TableCell><strong>Last Updated</strong></TableCell>
                  <TableCell align="center"><strong>Actions</strong></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {inactiveTechnicians.map((technician) => (
                  <TableRow key={technician.technician_id} hover>
                    <TableCell>
                      <Box display="flex" alignItems="center">
                        <PersonIcon sx={{ mr: 1, color: '#ccc' }} />
                        <span style={{ opacity: 0.6 }}>{technician.name}</span>
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Chip 
                        label="Inactive" 
                        color="error" 
                        size="small"
                        icon={<CancelIcon />}
                      />
                    </TableCell>
                    <TableCell style={{ opacity: 0.6 }}>
                      {new Date(technician.created_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell style={{ opacity: 0.6 }}>
                      {new Date(technician.updated_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title="Reactivate Technician">
                        <IconButton 
                          onClick={() => handleReactivate(technician)}
                          color="success"
                          size="small"
                        >
                          <RestartAltIcon />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )} */}

      {/* Add/Edit Dialog */}
      <Dialog open={openDialog} onClose={handleCloseDialog} maxWidth="sm" fullWidth>
        <DialogTitle>
          {selectedTechnician ? 'Edit Technician' : 'Add New Technician'}
        </DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 2 }}>
            <TextField
              autoFocus
              label="Technician Name"
              fullWidth
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              error={!formData.name.trim() && formData.name !== ''}
              helperText={!formData.name.trim() && formData.name !== '' ? 'Name is required' : ''}
              sx={{ mb: 3 }}
            />
            
            {!selectedTechnician && (
              <TextField
                label="Badge number (optional)"
                fullWidth
                value={newBadge}
                onChange={(e) => setNewBadge(e.target.value)}
                helperText="Swipe the badge to fill this in"
                inputProps={{ style: { fontFamily: 'monospace' } }}
                sx={{ mb: 3 }}
              />
            )}

            <FormControlLabel
              control={
                <Switch
                  checked={formData.active}
                  onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                  color="primary"
                />
              }
              label="Active"
            />
            
            <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
              Active technicians will appear in the PM assignment dropdown
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseDialog}>Cancel</Button>
          <Button 
            onClick={handleSubmit} 
            variant="contained"
            disabled={isSubmitting || !formData.name.trim()}
            startIcon={isSubmitting ? <CircularProgress size={20} /> : null}
          >
            {isSubmitting ? 'Saving...' : (selectedTechnician ? 'Update' : 'Add')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default TechnicianManagement; 