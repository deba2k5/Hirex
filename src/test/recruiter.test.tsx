import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import RecruiterPortal from '@/components/RecruiterPortal';
import { mockApi } from './api';

const org = (active: boolean) => ({
  id: 'o1', name: 'Test College', plan: 'ent_year', planName: 'Enterprise · 1 year', active, joinCode: 'ABCD1234', createdAt: new Date().toISOString(),
  validUntil: new Date(Date.now() + (active ? 30 : -1) * 86_400_000).toISOString(), seats: { recruiters: 2, students: 500 }, usage: { students: 12, recruiters: 1 }, contact: null,
});
const orgResponse = (active: boolean) => ({ platform: false, org: org(active), me: 'r1', recruiters: [{ id: 'r1', name: 'Placement Cell', email: 'pc@college.test', createdAt: new Date().toISOString() }], payments: [] });

describe('recruiter console licence handling', () => {
  it('an expired institution lands on its licence with a Renew button, not on candidates', async () => {
    const api = mockApi({
      'GET /api/org': () => orgResponse(false),
      'GET /api/admin/overview': () => [403, { error: 'licence_expired', detail: 'Your Hirex Enterprise licence has expired.' }],
      'GET /api/billing/plans': () => ({ enabled: true, plans: [], enterprise: [], perks: [], enterprisePerks: [] }),
    });
    render(<RecruiterPortal onBack={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Renew' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getAllByText(/expired/i).length).toBeGreaterThan(0);
    await waitFor(() => expect(api.called('GET', '/api/admin/overview').length).toBeGreaterThan(0));
    expect(screen.queryByText(/your hirex enterprise licence has expired\./i)).not.toBeInTheDocument();
  });

  it('an active institution sees its candidates', async () => {
    mockApi({
      'GET /api/org': () => orgResponse(true),
      'GET /api/admin/overview': () => ({
        generatedAt: new Date().toISOString(),
        analytics: { registeredCandidates: 1, completedAssessments: 0, activeAssessments: 0, averageScore: 0, flaggedAssessments: 0, liveCandidates: 0 },
        candidates: [{ id: 'c1', name: 'Asha Rao', email: 'asha@college.test', year: '3', department: 'CSE', enrollmentNo: 'E1', enrollmentStatus: 'completed', createdAt: null, lastUpdatedAt: null, lastSeenAt: null, currentPage: null, sessions: [], completedAssessments: 0, averagePercentage: null }],
      }),
    });
    render(<RecruiterPortal onBack={() => {}} />);
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
  });
});
