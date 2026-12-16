import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { PageHeading } from './components/PageHeading';
import { CollectionPage } from './pages/CollectionPage';
import { NewFlashcardPage } from './pages/NewFlashcardPage';
import { GenerateFlashcardsPage } from './pages/GenerateFlashcardsPage';
import { EditFlashcardPage } from './pages/EditFlashcardPage';
import { OrganizePage } from './pages/OrganizePage';
import { StudyPage } from './pages/StudyPage';

function UnavailablePage() {
  return (
    <section className="app-shell page page-narrow">
      <PageHeading title="Page not available" />
      <p>Return to your collection to add or browse flashcards.</p>
      <Link to="/flashcards">Back to my flashcards</Link>
    </section>
  );
}

export default function App() {
  return (
    <>
      <header className="site-header">
        <div className="app-shell site-header-inner">
          <Link className="brand" to="/flashcards">FlingoCard</Link>
          <span className="site-subtitle">Mandarin flashcards</span>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate replace to="/flashcards" />} />
          <Route path="/flashcards" element={<CollectionPage />} />
          <Route path="/flashcards/new" element={<NewFlashcardPage />} />
          <Route path="/flashcards/generate" element={<GenerateFlashcardsPage />} />
          <Route path="/flashcards/:id/edit" element={<EditFlashcardPage />} />
          <Route path="/organize" element={<OrganizePage />} />
          <Route path="/study" element={<StudyPage />} />
          <Route path="*" element={<UnavailablePage />} />
        </Routes>
      </main>
    </>
  );
}
