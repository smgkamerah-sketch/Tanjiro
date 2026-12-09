import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from './lib/firebase';
import { apiFetch, MembershipInfo, SessionPayload } from './lib/api';
import { LoginScreen } from './components/LoginScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/PWAControls';
import { OwnerPortal } from './portals/OwnerPortal';
import { BackofficePortal } from './portals/BackofficePortal';
import { TeacherPortal } from './portals/TeacherPortal';
import { StudentPortal } from './portals/StudentPortal';
import { ParentPortal } from './portals/ParentPortal';

function AppContent() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [session, setSession] = useState<SessionPayload | null>(null);
  const [activeMembership, setActiveMembership] = useState<MembershipInfo | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(
      auth,
      (u) => {
        if (!active) return;
        setFirebaseUser(u);
        setAuthReady(true);
        if (!u) {
          setSession(null);
          setActiveMembership(null);
        }
      },
      () => {
        if (!active) return;
        setAuthReady(true);
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const loadSession = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingSession(true);
    setSessionError(null);
    try {
      const data = await apiFetch<SessionPayload>('/api/me');
      setSession(data);
      setActiveMembership((prev) => {
        if (prev) {
          const match = data.memberships.find((m) => m.id === prev.id);
          if (match) return match;
        }
        // Default to Treasurer of SDIT Cahaya Nusantara so the rich MVP dashboard & billing shines immediately
        return (
          data.memberships.find((m) => m.role === 'treasurer' && m.tenantSlug === 'sdit-cahaya-nusantara') ??
          data.memberships[0] ??
          null
        );
      });
    } catch (err: unknown) {
      setSessionError(err instanceof Error ? err.message : 'Gagal memuat profil keanggotaan.');
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      loadSession();
    }
  }, [firebaseUser, loadSession]);

  const handleSignOut = async () => {
    await signOut(auth);
  };

  if (!firebaseUser) {
    return (
      <>
        <LoginScreen checkingAuth={!authReady} />
        <OfflineIndicator />
      </>
    );
  }

  if (loadingSession && !session) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center">
        <div className="text-center space-y-2">
          <img src="/icon.svg" alt="SekolahHub" className="h-10 w-10 mx-auto rounded-xl" />
          <p className="text-sm font-medium text-[#55657B]">Memverifikasi keanggotaan multi-tenant...</p>
        </div>
      </div>
    );
  }

  if (sessionError || !session || !activeMembership) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
          <h1 className="text-lg font-bold text-[#172438]">Kendala Memuat Sesi</h1>
          <p className="text-sm text-[#4B5B70]">
            {sessionError ?? 'Akun Anda belum memiliki keanggotaan aktif pada sekolah mana pun.'}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={loadSession}
              className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F]"
            >
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-[#D4DFEC] px-4 py-2 text-sm font-medium text-[#324358]"
            >
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  const commonProps = {
    user: { email: session.user.email, displayName: session.user.displayName },
    memberships: session.memberships,
    activeMembership,
    onSelectMembership: (m: MembershipInfo) => setActiveMembership(m),
    onSignOut: handleSignOut,
  };

  return (
    <>
      {activeMembership.portal === 'owner' && (
        <OwnerPortal {...commonProps} onRefreshSession={loadSession} />
      )}
      {activeMembership.portal === 'backoffice' && <BackofficePortal {...commonProps} />}
      {activeMembership.portal === 'teacher' && <TeacherPortal {...commonProps} />}
      {activeMembership.portal === 'student' && <StudentPortal {...commonProps} />}
      {activeMembership.portal === 'parent' && <ParentPortal {...commonProps} />}
      <OfflineIndicator />
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AppContent />
      </ErrorBoundary>
    </MotionConfig>
  );
}
