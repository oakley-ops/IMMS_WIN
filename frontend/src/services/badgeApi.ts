import axiosInstance from '../utils/axios';

export interface BadgeConfig {
  enabled: boolean;
  idleMinutes: number;
}

export interface BadgeUser {
  id: number;
  username: string;
  role: string;
  technician_id: number;
  technician_name: string;
  badge_id: string;
  auth: 'badge';
}

export interface BadgeRow {
  badge_id: string;
  person_name: string;
  role: 'operator' | 'technician';
  technician_id: number | null;
  technician_name: string | null;
  active: boolean;
}

const enc = encodeURIComponent;

export const badgeApi = {
  async getConfig(): Promise<BadgeConfig> {
    const res = await axiosInstance.get<BadgeConfig>('/api/v1/auth/badge-config');
    return res.data;
  },
  async login(badgeId: string): Promise<{ token: string; user: BadgeUser }> {
    const res = await axiosInstance.post<{ token: string; user: BadgeUser }>('/api/v1/auth/badge-login', {
      badge_id: badgeId,
    });
    return res.data;
  },
  async list(): Promise<BadgeRow[]> {
    const res = await axiosInstance.get<BadgeRow[]>('/api/v1/badges');
    return res.data;
  },
  async setTechnicianBadge(technicianId: number, badgeId: string): Promise<BadgeRow> {
    const res = await axiosInstance.put<BadgeRow>(`/api/v1/badges/technicians/${enc(String(technicianId))}`, {
      badge_id: badgeId,
    });
    return res.data;
  },
  async removeTechnicianBadge(technicianId: number): Promise<void> {
    await axiosInstance.delete(`/api/v1/badges/technicians/${enc(String(technicianId))}`);
  },
  async createOperator(badgeId: string, personName: string): Promise<BadgeRow> {
    const res = await axiosInstance.post<BadgeRow>('/api/v1/badges/operators', {
      badge_id: badgeId,
      person_name: personName,
    });
    return res.data;
  },
  async updateOperator(
    currentBadgeId: string,
    changes: { badge_id?: string; person_name?: string }
  ): Promise<BadgeRow> {
    const res = await axiosInstance.put<BadgeRow>(`/api/v1/badges/operators/${enc(currentBadgeId)}`, changes);
    return res.data;
  },
  async removeOperator(badgeId: string): Promise<void> {
    await axiosInstance.delete(`/api/v1/badges/operators/${enc(badgeId)}`);
  },
  /** Turns off a "Not linked" technician badge (one with no technician). */
  async removeUnlinked(badgeId: string): Promise<void> {
    await axiosInstance.delete(`/api/v1/badges/unlinked/${enc(badgeId)}`);
  },
};

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** The server's own message for a failed badge call, never axios's generic one. */
export function badgeErrorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { error?: unknown; message?: unknown } } } | null)?.response?.data;
  if (nonEmpty(data?.error)) return data!.error as string;
  if (nonEmpty(data?.message)) return data!.message as string;
  return fallback;
}
