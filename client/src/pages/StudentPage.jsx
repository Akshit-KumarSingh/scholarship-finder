// The original scholarship finder, unchanged, now behind login.
// AppStateProvider lives here, so logging out (leaving this page) also
// clears the form, results and chat from memory.
import { AppStateProvider } from "../state/AppStateContext.jsx";
import TopBar from "../components/layout/TopBar.jsx";
import TitleBar from "../components/layout/TitleBar.jsx";
import ErrorBanner from "../components/common/ErrorBanner.jsx";
import ProfileForm from "../components/eligibility/ProfileForm.jsx";
import SummaryCard from "../components/eligibility/SummaryCard.jsx";
import InsightCard from "../components/eligibility/InsightCard.jsx";
import ResultsSection from "../components/results/ResultsSection.jsx";
import ChatSection from "../components/chat/ChatSection.jsx";

export default function StudentPage() {
  return (
    <AppStateProvider>
      <div className="shell">
        <div className="app">
          <TopBar sections />
          <TitleBar />
          <ErrorBanner />

          <div className="grid grid--top">
            <ProfileForm />
            <div className="stack">
              <SummaryCard />
              <InsightCard />
            </div>
          </div>

          <ResultsSection />
          <ChatSection />
        </div>
      </div>
    </AppStateProvider>
  );
}
