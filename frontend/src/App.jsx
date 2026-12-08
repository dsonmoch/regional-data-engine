// frontend/src/App.jsx
import { useCallback, useEffect, useState } from 'react';
import { apiRequest, clearAuthSession, getApiConfig, setAuthSession } from './api/client';
import PortalLogin from './components/PortalLogin';
import AnnotatorStudio from './annotator/AnnotatorStudio';
import InternalOpsApp from './InternalOpsApp'; // Your dark-theme Owner/Admin console

function getRouteMode() {
  return window.location.pathname.startsWith('/studio') ? 'studio' : 'ops';
}

export function navigateToPortal(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export default function App() {
  const [routeMode, setRouteMode] = useState(getRouteMode);
  const [currentUser, setCurrentUser] = useState(() => getApiConfig().user);
  const [roleMismatchMsg, setRoleMismatchMsg] = useState('');

  useEffect(() => {
    const onPop = () => setRouteMode(getRouteMode());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleLogout = useCallback(() => {
    clearAuthSession();
    setCurrentUser(null);
    setRoleMismatchMsg('');
  }, []);

  const handleLoginSuccess = useCallback(
    (user) => {
      const isAnnotator = user.role === 'annotator';
      const isStaff = user.role === 'owner' || user.role === 'admin';

      if (routeMode === 'studio' && !isAnnotator) {
        clearAuthSession();
        setCurrentUser(null);
        setRoleMismatchMsg('This account is an internal staff role. Switch to the Internal Ops Console.');
        return;
      }

      if (routeMode === 'ops' && !isStaff) {
        clearAuthSession();
        setCurrentUser(null);
        setRoleMismatchMsg('Annotator accounts use Annotator Studio (/studio). Click below to open it.');
        return;
      }

      setRoleMismatchMsg('');
      setCurrentUser(user);
    },
    [routeMode]
  );

  // Sync fresh user profile/role from /auth/me once per username
  useEffect(() => {
    if (!currentUser?.username) return;
    let cancelled = false;
    apiRequest('/auth/me')
      .then((res) => {
        if (cancelled || !res?.user) return;
        setCurrentUser((prev) =>
          JSON.stringify(prev) === JSON.stringify(res.user) ? prev : res.user
        );
        setAuthSession({ user: res.user });
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = String(err.message || '');
        if (msg.includes('401') || msg.toLowerCase().includes('expired')) {
          handleLogout();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.username, handleLogout]);

  if (!currentUser) {
    return (
      <PortalLogin
        mode={routeMode}
        mismatchMessage={roleMismatchMsg}
        onSwitchPortal={() => {
          setRoleMismatchMsg('');
          navigateToPortal(routeMode === 'studio' ? '/' : '/studio');
        }}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  if (routeMode === 'studio') {
    return (
      <AnnotatorStudio
        currentUser={currentUser}
        onUserUpdated={(updated) => {
          setCurrentUser(updated);
          setAuthSession({ user: updated });
        }}
        onLogout={handleLogout}
      />
    );
  }

  return <InternalOpsApp currentUser={currentUser} onLogout={handleLogout} />;
}