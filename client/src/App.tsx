import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Loader2 } from "lucide-react";
import { Redirect, Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { trpc } from "./lib/trpc";
import ExamPage from "./pages/ExamPage";
import ExamsPage from "./pages/ExamsPage";
import Landing from "./pages/Landing";
import ReportPage from "./pages/ReportPage";
import ReviewPage from "./pages/ReviewPage";
import SettingsPage from "./pages/SettingsPage";

function Authed() {
  return (
    <Switch>
      <Route path="/exams/:examId/report/:studentId">{p => <ReportPage examId={p.examId} studentId={p.studentId} />}</Route>
      <Route path="/exams/:examId/report">{p => <ReportPage examId={p.examId} />}</Route>
      <Route>
        <Layout>
          <Switch>
            <Route path="/" component={ExamsPage} />
            <Route path="/exams/:examId/review/:studentId">{p => <ReviewPage examId={p.examId} studentId={p.studentId} />}</Route>
            <Route path="/exams/:examId/:tab?">{p => <ExamPage examId={p.examId} tab={p.tab} />}</Route>
            <Route path="/settings" component={SettingsPage} />
            <Route><Redirect to="/" /></Route>
          </Switch>
        </Layout>
      </Route>
    </Switch>
  );
}

function Gate() {
  const me = trpc.auth.me.useQuery();
  if (me.isLoading) {
    return <div className="grid min-h-screen place-items-center text-muted-foreground"><Loader2 className="size-6 animate-spin" /></div>;
  }
  return me.data ? <Authed /> : <Landing />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <TooltipProvider>
        <Toaster position="top-right" />
        <Gate />
      </TooltipProvider>
    </ErrorBoundary>
  );
}
