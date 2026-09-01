import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch, useLocation } from "wouter";
import { useEffect } from "react";
import { AppShell } from "./components/AppShell";
import ErrorBoundary from "./components/ErrorBoundary";
import { TeacherAuthProvider, useTeacherAuth } from "./contexts/TeacherAuthContext";
import { LocalDevelopmentWorkflowProvider } from "./contexts/LocalDevelopmentWorkflowContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import DashboardPage from "./pages/DashboardPage";
import SetupPage from "./pages/SetupPage";
import StudentsPage from "./pages/StudentsPage";
import EvaluatePage from "./pages/EvaluatePage";
import ResultsPage from "./pages/ResultsPage";
import WorkspacePlaceholder from "./pages/WorkspacePlaceholder";
import ProductionAssessmentWorkspace from "./pages/ProductionAssessmentWorkspace";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { teacher, loading, mode } = useTeacherAuth();
  const [, setLocation] = useLocation();
  useEffect(() => {
    if (!loading && !teacher) setLocation("/");
  }, [loading, teacher, setLocation]);
  if (loading) return <WorkspacePlaceholder index="00" label="Secure teacher access" detail="Verifying the authenticated assessment workspace." />;
  if (!teacher) return <Home />;
  return <AppShell>{mode === "supabase" ? <ProductionAssessmentWorkspace /> : children}</AppShell>;
}

function RoutedApp() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/dashboard">{() => <ProtectedRoute><DashboardPage /></ProtectedRoute>}</Route>
      <Route path="/setup">{() => <ProtectedRoute><SetupPage /></ProtectedRoute>}</Route>
      <Route path="/students">{() => <ProtectedRoute><StudentsPage /></ProtectedRoute>}</Route>
      <Route path="/evaluate">{() => <ProtectedRoute><EvaluatePage /></ProtectedRoute>}</Route>
      <Route path="/results">{() => <ProtectedRoute><ResultsPage /></ProtectedRoute>}</Route>
      <Route>{() => <Home />}</Route>
    </Switch>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <TeacherAuthProvider>
            <LocalDevelopmentWorkflowProvider>
              <Toaster />
              <RoutedApp />
            </LocalDevelopmentWorkflowProvider>
          </TeacherAuthProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
