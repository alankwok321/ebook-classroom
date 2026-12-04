import React from 'react';
import { createRoot } from 'react-dom/client';
import { useRoute } from './router.js';
import { Home } from './Home.jsx';
import { Library } from './Library.jsx';
import { Records } from './Records.jsx';
import { Admin } from './Admin.jsx';
import { StudentHome } from './StudentHome.jsx';
import { Profile } from './Profile.jsx';
import { TeacherLesson, StudentLesson, Replay } from './lessons.jsx';
import './styles.css';

function App() {
  const { parts, query } = useRoute();
  const [a, b, c] = parts;
  if (a === 'library') return <Library />;
  if (a === 'records') return <Records key={query.get('c') || ''} />;
  if (a === 'admin') return <Admin />;
  if (a === 'student') return <StudentHome />;
  if (a === 'profile') return <Profile />;
  if (a === 'teach' && b) return <TeacherLesson key={'t' + b + query.get('c')} bookId={b} classId={query.get('c') || ''} live />;
  if (a === 'prep' && b) return <TeacherLesson key={'p' + b + query.get('c')} bookId={b} classId={query.get('c') || ''} live={false} />;
  if (a === 'c' && b) return <StudentLesson key={b} code={b} />;
  if (a === 'replay' && b && c) return <Replay key={c} bookId={b} sid={c} k={query.get('k')} />;
  if (a === 'join') return <Home key={'j' + (b || '')} code={b || ''} />;
  return <Home />;
}

createRoot(document.getElementById('root')).render(<App />);
