import { useCallback, useState } from 'react';
import AccountLinks from '@/components/auth/AccountLinks';
import CompleteProfile from '@/components/auth/CompleteProfile';
import { accountApi } from '@/lib/account';
import { accountLinkParams } from '@/lib/account';
import RecruiterPortal from '@/components/RecruiterPortal';
import AuthGate from '@/components/auth/AuthGate';
import CandidateFlow from '@/components/exam/CandidateFlow';
import Landing from '@/components/landing/Landing';
import AdminLogin from '@/components/landing/AdminLogin';
import EnterpriseDialog from '@/components/billing/EnterpriseDialog';
import { useAuthProfile } from '@/hooks/useAuthProfile';
import { apiPost, clearToken, getToken, setToken } from '@/lib/api';

const Index = () => {
  // Recruiter/admin login is still Firebase-backed pending a later migration phase.
  const [userType, setUserType] = useState<'recruiter' | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminCredentials, setAdminCredentials] = useState({ id: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showEnterprise, setShowEnterprise] = useState(false);
  const [enterpriseToken, setEnterpriseToken] = useState<string | null>(null);
  // an emailed link (verify, reset) or the return from an institution's SSO
  const [link, setLink] = useState(() => accountLinkParams());
  const ssoSignedIn = useCallback(() => { setLink(null); setUserType('recruiter'); }, []);

  // Candidate identity/session lives in a JWT (localStorage) + the Express API's /auth/me.
  const { profile: candidateProfile, loading: authLoading, refreshProfile } = useAuthProfile();

  const handleCandidateLogout = () => {
    const viaAuth0 = Boolean(candidateProfile?.auth0);
    clearToken();
    // end the Auth0 session too, so the next person at a shared computer is not signed straight back in
    if (viaAuth0) return accountApi.auth0Logout();
    setShowAuth(false);
    refreshProfile();
  };

  const handleAdminLogin = async () => {
    setIsLoading(true);
    setLoginError('');
    try {
      const { token } = await apiPost<{ token: string }>('/api/auth/recruiter-login', adminCredentials);
      setToken(token);
      setUserType('recruiter');
      setShowAdminLogin(false);
      setAdminCredentials({ id: '', password: '' });
      
    } catch (error: any) {
      const errorMessage = error instanceof Error && error.message !== 'Failed to fetch'
        ? error.message
        : 'Admin API is unavailable. Start the Hirex backend on port 8787 and try again.';
      setLoginError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecruiterAccess = () => {
    setShowAdminLogin(true);
  };

  const handleAdminLogout = () => {
    setUserType(null);
    clearToken();
    void refreshProfile();
  };

  // a new institution is signed straight in once its licence is paid
  const closeEnterprise = () => {
    setShowEnterprise(false);
    if (enterpriseToken) {
      setToken(enterpriseToken);
      setEnterpriseToken(null);
      setShowAdminLogin(false);
      setUserType('recruiter');
    }
  };

  if (link) {
    return <AccountLinks link={link} onRecruiter={ssoSignedIn} onDone={() => { setLink(null); void refreshProfile(); }} />;
  }

  // Candidate access is authenticated with the account credentials. Practice sections have no face check;
  // scheduled exams open only after one plus a recruiter's approval (exam/FaceCheckStep, FACE_GATE_SCHEDULED).
  if (userType === 'recruiter') {
    return <RecruiterPortal onBack={handleAdminLogout} />;
  }

  if (getToken()) {
    if (authLoading) {
      return (
        <div className="hirex-app-shell min-h-screen flex items-center justify-center">
          <p className="text-white">Loading your profile...</p>
        </div>
      );
    }
    // an institution recruiter's session survives a reload
    if (candidateProfile?.role === 'recruiter') {
      return <RecruiterPortal onBack={handleAdminLogout} />;
    }
    if (candidateProfile?.profileComplete === false) {
      return <CompleteProfile profile={candidateProfile} onSaved={() => void refreshProfile()} onSignOut={handleCandidateLogout} />;
    }
    if (candidateProfile) {
      return <CandidateFlow onBack={handleCandidateLogout} />;
    }
    // Token existed but /auth/me rejected it (expired/invalid) — useAuthProfile already
    // cleared it, so fall through to the marketing/auth screens below.
  }

  if (showAuth) {
    return <AuthGate onBack={() => setShowAuth(false)} onAuthenticated={refreshProfile} />;
  }

  if (showAdminLogin) {
    return (
      <>
      <AdminLogin
        credentials={adminCredentials}
        onChange={setAdminCredentials}
        error={loginError}
        loading={isLoading}
        onSubmit={handleAdminLogin}
        onCancel={() => setShowAdminLogin(false)}
        onEnterprise={() => setShowEnterprise(true)}
      />
      <EnterpriseDialog open={showEnterprise} onClose={closeEnterprise} onDone={(r) => setEnterpriseToken(r.token)} />
      </>
    );
  }

  return <Landing onCandidate={() => setShowAuth(true)} onRecruiter={handleRecruiterAccess} />;
};

export default Index;