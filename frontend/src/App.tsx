import { LanguageProvider } from "./contexts/LanguageContext";
import { NotificationProvider } from "./components/notifications/NotificationContext";
import { ChatLauncherSlotProvider } from "./components/layout/ChatLauncherSlotContext";
import {
  BrowserRouter,
  useLocation,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import FloatingChat from "./components/chat/FloatingChat";
import ProtectedRoute from "./components/ProtectedRoute";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import NotificationsPage from "./pages/NotificationsPage";
import ProfilePage from "./pages/ProfilePage";
import PublicProfilePage from "./pages/PublicProfilePage";
import RegisterPage from "./pages/RegisterPage";
import TripsPage from "./pages/TripsPage";
import TripDetailPage from "./pages/TripDetailPage";
import TripInvitationsPage from "./pages/TripInvitationsPage";
import CompanionsPage from "./pages/CompanionsPage";
import ExplorePage from "./pages/ExplorePage";
import ClerkDemoPage from "./pages/ClerkDemoPage";

// Follow navigation after login/logout without moving or duplicating chat state.
function AuthenticatedChat() {
  useLocation();
  return localStorage.getItem("token") ? <FloatingChat /> : null;
}

function App() {
  const token = localStorage.getItem("token");

  return (
    <LanguageProvider>
    <BrowserRouter>
      <ChatLauncherSlotProvider>
      <NotificationProvider>
      <Routes>
        <Route
          path="/"
          element={
            <Navigate
              to={token ? "/home" : "/login"}
              replace
            />
          }
        />

        <Route
          path="/register"
          element={<RegisterPage />}
        />

        <Route
          path="/login"
          element={<LoginPage />}
        />

        <Route
          path="/home"
          element={
            <ProtectedRoute>
              <HomePage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <ProfilePage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/users/:userId"
          element={
            <ProtectedRoute>
              <PublicProfilePage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <NotificationsPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/trips"
          element={
            <ProtectedRoute>
              <TripsPage />
            </ProtectedRoute>
          }
        />
       <Route
         path="/trips/:tripId"
          element={
            <ProtectedRoute>
             <TripDetailPage />
            </ProtectedRoute>
         }
       />
       <Route
        path="/trip-invitations"
         element={
           <ProtectedRoute>
              <TripInvitationsPage />
           </ProtectedRoute>
             }
         />
        <Route
          path="/companions"
          element={
            <ProtectedRoute>
              <CompanionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/explore"
          element={
            <ProtectedRoute>
              <ExplorePage />
            </ProtectedRoute>
          }
        />
        <Route
         path="/clerk-demo"
            element={<ClerkDemoPage />}
        />
        <Route
          path="*"
          element={
            <Navigate to="/explore" replace />
          }
        />
           </Routes>

      {/* Chat nổi hiển thị trên mọi trang sau khi đăng nhập */}
      <AuthenticatedChat />
          </NotificationProvider>
          </ChatLauncherSlotProvider>
    </BrowserRouter>
    </LanguageProvider>
  );
}

export default App;