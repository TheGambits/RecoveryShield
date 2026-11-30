import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RecoveryProvider, useRecovery } from './context/RecoveryContext.tsx';
import { AppShell } from './components/AppShell.tsx';
import { LanguageSelectPage } from './pages/LanguageSelectPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { EvidencePage } from './pages/EvidencePage.tsx';
import { ComplaintsPage } from './pages/ComplaintsPage.tsx';
import { ContactShieldPage } from './pages/ContactShieldPage.tsx';
import { PrivacyPage } from './pages/PrivacyPage.tsx';
import { HelpPage } from './pages/HelpPage.tsx';
import { CallAnalyzerPage } from './pages/CallAnalyzerPage.tsx';

const RecoveryRoutes: React.FC = () => {
  const { preferences } = useRecovery();

  if (!preferences.languageSelected) {
    return (
      <Routes>
        <Route path="*" element={<LanguageSelectPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/language" element={<LanguageSelectPage />} />
      <Route
        path="/"
        element={
          <AppShell>
            <HomePage />
          </AppShell>
        }
      />
      <Route
        path="/evidence"
        element={
          <AppShell>
            <EvidencePage />
          </AppShell>
        }
      />
      <Route
        path="/calls"
        element={
          <AppShell>
            <CallAnalyzerPage />
          </AppShell>
        }
      />
      <Route
        path="/complaints"
        element={
          <AppShell>
            <ComplaintsPage />
          </AppShell>
        }
      />
      <Route
        path="/contact-shield"
        element={
          <AppShell>
            <ContactShieldPage />
          </AppShell>
        }
      />
      <Route
        path="/privacy"
        element={
          <AppShell>
            <PrivacyPage />
          </AppShell>
        }
      />
      <Route
        path="/help"
        element={
          <AppShell>
            <HelpPage />
          </AppShell>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <RecoveryProvider>
        <RecoveryRoutes />
      </RecoveryProvider>
    </BrowserRouter>
  );
}
