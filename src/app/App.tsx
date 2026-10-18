import { useTranslation } from 'react-i18next';
import { TrustNotice } from '../ui/TrustNotice/TrustNotice';
import styles from './App.module.css';

export function App() {
  const { t } = useTranslation();
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t('app.name')}</h1>
        <p className={styles.tagline}>{t('app.tagline')}</p>
      </header>
      <main className={styles.main}>
        <p className={styles.status}>{t('home.status')}</p>
      </main>
      <footer>
        <TrustNotice />
      </footer>
    </div>
  );
}
