import React, { useState } from 'react';
import { BookOpen, GraduationCap } from 'lucide-react';
import { apiFetch, setStoredToken } from '../api';
import { navigate } from '../router';
import { User } from '../types';

interface AuthScreenProps {
  pathname: string;
  onLogin: (user: User) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ pathname, onLogin }) => {
  const tab: 'student' | 'teacher' = pathname === '/giris/ogretmen' ? 'teacher' : 'student';
  const [studentNo, setStudentNo] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitStudent(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/login/student', {
        method: 'POST',
        body: JSON.stringify({ student_no: studentNo }),
      });
      setStoredToken(res.token);
      onLogin(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function submitTeacher(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/login/teacher', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setStoredToken(res.token);
      onLogin(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col justify-center bg-white sm:bg-[#F5F7FA] px-5 py-10">
      <div className="w-full max-w-[400px] mx-auto bg-white sm:rounded-2xl sm:shadow-sm sm:p-8 space-y-6">
        <div className="flex items-center gap-4">
          <img
            src="/caku-logo.png"
            alt="Çankırı Karatekin Üniversitesi"
            className="w-14 h-14 object-contain shrink-0"
          />
          <div>
            <div className="text-[12px] font-medium text-neutral-500">
              Çankırı Karatekin Üniversitesi
            </div>
            <h1 className="text-[20px] font-bold text-[#0B3954] leading-tight">
              Peyzaj Mimarlığı
            </h1>
          </div>
        </div>

        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F1F5F9]">
          <button
            type="button"
            onClick={() => {
              navigate('/giris');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
              tab === 'student' ? 'bg-[#0B3954] text-white' : 'text-neutral-600'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Öğrenci
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('/giris/ogretmen');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
              tab === 'teacher' ? 'bg-[#0B3954] text-white' : 'text-neutral-600'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Öğretmen
          </button>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-xl bg-red-50 text-red-800 text-[13px] font-medium">
            {error}
          </div>
        )}

        {tab === 'student' ? (
          <form onSubmit={submitStudent} className="space-y-4">
            <div>
              <label className="block text-[13px] font-medium text-neutral-600 mb-1.5">
                Öğrenci numarası
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                autoFocus
                value={studentNo}
                onChange={(e) => setStudentNo(e.target.value)}
                placeholder="Örn: 260203008"
                className="w-full px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 font-mono text-[16px] text-neutral-900 focus:outline-none focus:bg-white focus:border-[#0B3954]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Giriş yapılıyor…' : 'Giriş Yap'}
            </button>
          </form>
        ) : (
          <form onSubmit={submitTeacher} className="space-y-4">
            <div>
              <label className="block text-[13px] font-medium text-neutral-600 mb-1.5">
                Kullanıcı adı
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Kullanıcı adınız"
                className="w-full px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] text-neutral-900 focus:outline-none focus:bg-white focus:border-[#0B3954]"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-neutral-600 mb-1.5">Şifre</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] text-neutral-900 focus:outline-none focus:bg-white focus:border-[#0B3954]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Giriş yapılıyor…' : 'Öğretmen Girişi'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
