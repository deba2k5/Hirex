import { useState } from 'react';
import { Loader } from 'lucide-react';
import { accountApi } from '@/lib/account';
import type { Profile } from '@/hooks/useAuthProfile';

const field = 'w-full rounded-xl border border-white/10 bg-ink-950 px-4 py-3 text-ivory outline-none focus:border-volt/50';

/** Auth0 sign-ups have no college details yet: recruiters need them on every report, so they are asked once. */
export default function CompleteProfile({ profile, onSaved, onSignOut }: { profile: Profile; onSaved: () => void; onSignOut: () => void }) {
  const [name, setName] = useState(profile.displayName && profile.displayName !== profile.email ? profile.displayName : '');
  const [year, setYear] = useState(profile.year ?? '');
  const [department, setDepartment] = useState(profile.department ?? '');
  const [enrollmentNo, setEnrollmentNo] = useState(profile.enrollmentNo ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ready = [name, year, department, enrollmentNo].every((v) => v.trim());

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await accountApi.updateProfile({ name, year, department, enrollmentNo });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your details.');
      setSaving(false);
    }
  };

  const input = (id: string, label: string, value: string, set: (v: string) => void, autoComplete?: string) => (
    <div>
      <label className="block text-[.75rem] text-white/60" htmlFor={id}>{label}</label>
      <input id={id} value={value} onChange={(e) => set(e.target.value)} autoComplete={autoComplete} className={`${field} mt-1`} />
    </div>
  );

  return (
    <div className="hirex-app-shell flex min-h-screen items-center justify-center p-4">
      <section className="w-full max-w-md rounded-[1.4rem] border border-white/10 bg-ink-900/80 p-6 sm:p-8">
        <h1 className="text-2xl text-ivory">Complete your profile</h1>
        <p className="mt-2 text-[.88rem] text-white/60">Signed in as {profile.email}. Recruiters see these details on your reports.</p>
        <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready && !saving) void save(); }}>
          {input('cp-name', 'Full name', name, setName, 'name')}
          {input('cp-year', 'Year of study', year, setYear)}
          {input('cp-department', 'Department', department, setDepartment)}
          {input('cp-enrollment', 'Enrollment number', enrollmentNo, setEnrollmentNo)}
          {error && <p role="alert" className="text-[.8rem] text-red-200">{error}</p>}
          <button type="submit" disabled={!ready || saving} className="lx-btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-full text-[.9rem] disabled:opacity-40">
            {saving && <Loader className="h-4 w-4 animate-spin" aria-hidden="true" />}Save and continue
          </button>
          <button type="button" onClick={onSignOut} className="w-full text-[.82rem] text-white/50 hover:text-ivory">Sign out</button>
        </form>
      </section>
    </div>
  );
}
