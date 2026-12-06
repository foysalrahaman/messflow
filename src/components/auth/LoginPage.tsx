import React, { useState } from 'react';
import { Clock, Eye, EyeOff, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button, Card, FieldLabel } from '@/components/ui/Primitives';

const inputClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20';

export function LoginPage() {
  const {
    signInWithPassword,
    signUpWithPassword,
    submitPendingJoinRequest,
    refreshProfile,
    pendingJoinRequest,
    authError,
    isAuthenticated,
    userEmail,
    signOut,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (isAuthenticated) {
    const isPending = pendingJoinRequest?.status === 'pending';

    const handleSendRequestFromLinkedScreen = async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      setMessage(null);
      if (fullName.trim().length < 2 || displayName.trim().length < 2) {
        setError('Full name and nickname must be at least 2 characters.');
        return;
      }
      setSubmitting(true);
      try {
        await submitPendingJoinRequest({
          full_name: fullName.trim(),
          display_name: displayName.trim(),
          phone: phone.trim() || undefined,
        });
        setMessage('Your join request has been sent to the Admin!');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to submit join request.');
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md p-6">
          <div className="flex items-center gap-2.5 text-amber-700">
            {isPending ? <Clock className="h-5 w-5 text-violet-600" /> : <ShieldCheck className="h-5 w-5" />}
            <h1 className="text-base font-semibold text-slate-900">
              {isPending ? 'Waiting for Admin Approval' : 'Profile Link Required'}
            </h1>
          </div>

          <p className="mt-2 text-sm text-slate-600">
            You are signed in as <span className="font-medium text-slate-900">{userEmail}</span>
            {isPending
              ? '. Your membership request has been sent to the Mess Admin.'
              : ', but no mess member profile is linked to this email yet.'}
          </p>

          {isPending && pendingJoinRequest && (
            <div className="mt-4 space-y-1.5 rounded-xl border border-violet-200 bg-violet-50/60 p-3.5 text-xs text-slate-700">
              <div className="flex justify-between">
                <span className="text-slate-500">Full Name:</span>
                <span className="font-semibold text-slate-900">{pendingJoinRequest.full_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Nickname:</span>
                <span className="font-semibold text-slate-900">{pendingJoinRequest.display_name}</span>
              </div>
              {pendingJoinRequest.phone && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Phone:</span>
                  <span className="font-semibold text-slate-900">{pendingJoinRequest.phone}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Status:</span>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  Pending Admin Approval
                </span>
              </div>
            </div>
          )}

          {!isPending && (
            <form onSubmit={handleSendRequestFromLinkedScreen} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FieldLabel htmlFor="req-full-name" label="Full Name" required>
                  <input
                    id="req-full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Md. Niyamul Islam"
                    className={inputClass}
                  />
                </FieldLabel>
                <FieldLabel htmlFor="req-display-name" label="Display Name / Nickname" required>
                  <input
                    id="req-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Niyam"
                    className={inputClass}
                  />
                </FieldLabel>
              </div>
              <FieldLabel htmlFor="req-phone" label="Phone Number">
                <input
                  id="req-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+8801..."
                  className={inputClass}
                />
              </FieldLabel>
              <Button type="submit" loading={submitting} className="w-full">
                <UserPlus className="h-4 w-4" />
                Send Join Request to Admin
              </Button>
            </form>
          )}

          {(error || authError) && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error ?? authError}
            </div>
          )}

          {message && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {message}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-2">
            <Button
              variant="secondary"
              loading={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await refreshProfile();
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Check Approval
            </Button>
            <Button variant="secondary" onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (mode === 'signup') {
      if (fullName.trim().length < 2 || displayName.trim().length < 2) {
        setError('Full name and nickname must be at least 2 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInWithPassword(email.trim(), password);
      } else {
        await signUpWithPassword(email.trim(), password, {
          full_name: fullName.trim(),
          display_name: displayName.trim(),
          phone: phone.trim() || undefined,
        });
        setMessage(
          'Account created and join request sent to Admin! Check your email if verification is required, then wait for Admin approval.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-md p-6">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="MESSFLOW logo"
            className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-xs ring-1 ring-slate-200/80"
          />
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              <span className="text-[#151438]">Mess</span>
              <span className="text-[#6d00ff]">Flow</span>
            </h1>
            <p className="text-xs text-slate-500">
              {mode === 'signin'
                ? 'Mess Management & Financial Accounting'
                : 'Create Member Account & Request Admin Approval'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {mode === 'signup' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FieldLabel htmlFor="auth-full-name" label="Full Name" required>
                  <input
                    id="auth-full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Md. Niyamul Islam"
                    className={inputClass}
                  />
                </FieldLabel>

                <FieldLabel htmlFor="auth-display-name" label="Display Name / Nickname" required>
                  <input
                    id="auth-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Niyam"
                    className={inputClass}
                  />
                </FieldLabel>
              </div>

              <FieldLabel htmlFor="auth-phone" label="Phone Number">
                <input
                  id="auth-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+8801..."
                  className={inputClass}
                />
              </FieldLabel>
            </>
          )}

          <FieldLabel htmlFor="auth-email" label="Email Address" required>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </FieldLabel>

          <FieldLabel htmlFor="auth-password" label="Password" required>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className={`${inputClass} pr-10`}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 focus:outline-none"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </FieldLabel>

          {mode === 'signup' && (
            <FieldLabel htmlFor="auth-confirm-password" label="Confirm Password" required>
              <div className="relative">
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 focus:outline-none"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </FieldLabel>
          )}

          {(error || authError) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error ?? authError}
            </div>
          )}

          {message && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {message}
            </div>
          )}

          <Button type="submit" loading={submitting} className="w-full">
            {mode === 'signin' ? 'Sign in to MESSFLOW' : 'Create Account & Send Request'}
          </Button>
        </form>

        <div className="mt-4 text-center text-xs text-slate-500">
          {mode === 'signin' ? (
            <>
              Need an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setMessage(null);
                }}
                className="font-medium text-emerald-700 hover:underline"
              >
                Register
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setMessage(null);
                }}
                className="font-medium text-emerald-700 hover:underline"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
