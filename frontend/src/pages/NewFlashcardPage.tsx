import { Link, useNavigate } from 'react-router-dom';
import { FlashcardForm } from '../components/FlashcardForm';
import { PageHeading } from '../components/PageHeading';
import { createFlashcard } from '../services/api';

export function NewFlashcardPage() {
  const navigate = useNavigate();
  return (
    <section className="app-shell page page-narrow">
      <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
      <PageHeading title="New flashcard" />
      <FlashcardForm
        saveLabel="Save flashcard"
        onSave={createFlashcard}
        onSuccess={() => void navigate('/flashcards', { replace: true, state: { flashcardNotice: 'added' } })}
      />
    </section>
  );
}
