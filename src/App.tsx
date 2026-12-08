import React, { useEffect, useState } from 'react';
import { apiFetch, setStoredToken } from './api';
import { User } from './types';
import { navigate, usePathname } from './router';
import { AuthScreen } from './components/AuthScreen';
import { TeacherPortal } from './components/TeacherPortal';
import { StudentPortal } from './components/StudentPortal';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const pathname = usePathname();

  useEffect(() => {
    apiFetch<{ user: User }>('/api/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (checking) return;

    if (pathname === '/cikis') {
      apiFetch('/api/logout', { method: 'POST' }).catch(() => {});
      setStoredToken(null);
      setUser(null);
      navigate('/giris', true);
      return;
    }

    if (!user) {
      if (pathname !== '/giris' && pathname !== '/giris/ogretmen') {
        navigate('/giris', true);
      }
      return;
    }

    if (user.role === 'teacher') {
      const valid = [
        '/ogretmen/yukle',
        '/ogretmen/odevler',
        '/ogretmen/puanlar',
        '/ogretmen/oylar',
        '/ogretmen/ogrenciler',
      ];
      if (!valid.includes(pathname)) {
        navigate('/ogretmen/yukle', true);
      }
    } else {
      const valid = ['/puanla', '/puanlarim'];
      if (!valid.includes(pathname)) {
        navigate('/puanla', true);
      }
    }
  }, [checking, user, pathname]);

  if (checking) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-white text-neutral-500 text-sm">
        Yükleniyor…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        pathname={pathname}
        onLogin={(u) => {
          setUser(u);
          navigate(u.role === 'teacher' ? '/ogretmen/yukle' : '/puanla', true);
        }}
      />
    );
  }

  return user.role === 'teacher' ? (
    <TeacherPortal pathname={pathname} />
  ) : (
    <StudentPortal user={user} pathname={pathname} />
  );
}

export default App;
