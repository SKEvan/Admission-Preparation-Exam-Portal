import { Navigate, Route, Routes, Link } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { configured } from './lib/supabase';
import Login from './pages/Login';
import StudentHome from './pages/StudentHome';
import TakeExam from './pages/TakeExam';
import ReviewPage from './pages/ReviewPage';
import AdminHome from './pages/AdminHome';
import AdminNewExam from './pages/AdminNewExam';
import AdminExam from './pages/AdminExam';
import AdminStudents from './pages/AdminStudents';

export default function App() {
  const { session, profile, loading, signOut } = useAuth();

  if (!configured) {
    return <div className="center-page"><div className="card narrow">
      <h2>Setup needed</h2>
      <p>Copy <code>.env.example</code> to <code>.env</code> and fill in your Supabase URL and anon key, then restart.</p>
    </div></div>;
  }
  if (loading) return <div className="center-page"><div className="spinner" /></div>;
  if (!session) return <Login />;
  if (!profile) {
    return <div className="center-page"><div className="card narrow">
      <p>Profile not found for this account.</p>
      <button className="btn" onClick={signOut}>Log out</button>
    </div></div>;
  }

  const isAdmin = profile.role === 'admin';
  return (
    <>
      <Routes>
        <Route path="/exam/:examId" element={isAdmin ? <Navigate to="/" /> : <TakeExam />} />
        <Route path="*" element={
          <div className="shell">
            <header className="topnav">
              <Link to="/" className="brand">মডেল টেস্ট</Link>
              {isAdmin && <nav>
                <Link to="/">Exams</Link>
                <Link to="/admin/students">Students</Link>
              </nav>}
              <div className="spacer" />
              <span className="muted who">{profile.full_name || profile.username}</span>
              <button className="btn small ghost" onClick={signOut}>{isAdmin ? 'Log out' : 'লগ আউট'}</button>
            </header>
            <main className="container">
              <Routes>
                <Route path="/" element={isAdmin ? <AdminHome /> : <StudentHome />} />
                <Route path="/result/:attemptId" element={<ReviewPage />} />
                {isAdmin && <>
                  <Route path="/admin/new" element={<AdminNewExam />} />
                  <Route path="/admin/exam/:examId" element={<AdminExam />} />
                  <Route path="/admin/students" element={<AdminStudents />} />
                </>}
                <Route path="*" element={<Navigate to="/" />} />
              </Routes>
            </main>
          </div>
        } />
      </Routes>
    </>
  );
}
