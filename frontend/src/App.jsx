import { useEffect, useRef, useState } from "react";
import "./App.css";

import Sidebar from "./components/Sidebar";
import Welcome from "./pages/Welcome.jsx";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Complaints from "./pages/Complaints";
import ReportIssue from "./pages/ReportIssue";
import ComplaintDetails from "./pages/ComplaintDetails";
import Notifications from "./pages/Notifications";
import KnowledgeBase from "./pages/KnowledgeBase";
import Feedback from "./pages/Feedback";
import Settings from "./pages/Settings";
import AdminDepartments from "./pages/AdminDepartments";
import AdminStaff from "./pages/AdminStaff";
import AdminAnalytics from "./pages/AdminAnalytics";

import { authService } from "./services/authService";
import { complaintService } from "./services/complaintService";
import { canManageComplaints } from "./utils/complaintStatus.js";

function isAdminUrl(path) {
  return typeof path === "string" && (path === "/admin" || path.startsWith("/admin/"));
}

function adminPageForPath(path) {
  if (path === "/admin/analytics") return "admin-analytics";
  if (path === "/admin/staff") return "admin-staff";
  if (path === "/admin/departments") return "admin-departments";
  return "dashboard";
}

function adminPathForPage(page) {
  if (page === "admin-analytics") return "/admin/analytics";
  if (page === "admin-staff") return "/admin/staff";
  if (page === "admin-departments") return "/admin/departments";
  return "/admin";
}

function safeAdminReturnPath(path) {
  return ["/admin", "/admin/analytics", "/admin/staff", "/admin/departments"].includes(path) ? path : "/admin";
}

function App() {
  const initialPath = window.location.pathname;
  const initialPathRef = useRef(initialPath);
  const initialAdminUrl = isAdminUrl(initialPath);
  const [user, setUser] = useState(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(true);

  const [selectedRole, setSelectedRole] = useState(() => initialAdminUrl ? "admin" : null);
  const [showLogin, setShowLogin] = useState(() => initialPath === "/admin/login");
  const [adminReturnPath, setAdminReturnPath] = useState(() => {
    const requestedPath = new URLSearchParams(window.location.search).get("next");
    return safeAdminReturnPath(requestedPath || initialPath);
  });
  const initialAdminReturnPath = useRef(adminReturnPath);

  const [error, setError] = useState("");
  const [complaints, setComplaints] = useState([]);
  const [activePage, setActivePage] = useState(() => adminPageForPath(initialPath));
  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [complaintFilters, setComplaintFilters] = useState({});

  const [darkMode, setDarkMode] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem("campusFixSettings") || "{}"
      ).darkMode === true;
    } catch {
      return false;
    }
  });

  // Restore the actual authenticated user from backend.
  useEffect(() => {
    const controller = new AbortController();
    const path = initialPathRef.current;

    authService.me(controller.signal)
      .then(({ user: currentUser }) => {
        if (!currentUser?.role) {
          throw new Error("Invalid user session.");
        }

        setUser(currentUser);
        setIsLoggedIn(true);
        if (isAdminUrl(path)) {
          if (currentUser.role !== "admin") {
            window.history.replaceState({}, "", "/");
            setActivePage("dashboard");
            setError("Admin access is restricted to administrator accounts.");
          } else {
            const targetPath = safeAdminReturnPath(path === "/admin/login" ? initialAdminReturnPath.current : path);
            window.history.replaceState({}, "", targetPath);
            setActivePage(adminPageForPath(targetPath));
          }
        } else if (currentUser.role === "admin" && path === "/") {
          window.history.replaceState({}, "", "/admin");
          setActivePage("dashboard");
        }
      })
      .catch((err) => {
        if (err.name !== "AbortError" && isAdminUrl(path)) {
          const returnPath = safeAdminReturnPath(path === "/admin/login" ? initialAdminReturnPath.current : path);
          setSelectedRole("admin");
          setShowLogin(true);
          setAdminReturnPath(returnPath);
          setError(err.status === 401 ? "" : err.message);
          if (path !== "/admin/login") {
            window.history.replaceState({}, "", `/admin/login?next=${encodeURIComponent(returnPath)}`);
          }
        } else if (err.name !== "AbortError" && err.status !== 401) {
          setError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setAuthLoading(false);
        }
      });

    return () => controller.abort();
  }, []);

  // Keep direct admin URLs and browser back/forward navigation behind the authenticated role check.
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      if (isAdminUrl(path)) {
        if (isLoggedIn && user?.role === "admin") {
          const targetPath = safeAdminReturnPath(path);
          if (path !== targetPath) window.history.replaceState({}, "", targetPath);
          setActivePage(adminPageForPath(targetPath));
          return;
        }
        if (isLoggedIn) {
          window.history.replaceState({}, "", "/");
          setActivePage("dashboard");
          setError("Admin access is restricted to administrator accounts.");
          return;
        }
        const returnPath = safeAdminReturnPath(path === "/admin/login"
          ? new URLSearchParams(window.location.search).get("next")
          : path);
        setSelectedRole("admin");
        setShowLogin(true);
        setAdminReturnPath(returnPath);
        if (path !== "/admin/login") window.history.replaceState({}, "", `/admin/login?next=${encodeURIComponent(returnPath)}`);
        return;
      }
      if (!isLoggedIn) {
        setSelectedRole(null);
        setShowLogin(false);
      } else {
        setActivePage("dashboard");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isLoggedIn, user]);

  // Load complaints after successful authentication.
  useEffect(() => {
    if (!isLoggedIn) return undefined;

    const controller = new AbortController();

    complaintService.list(
      { limit: 50 },
      controller.signal
    )
      .then(({ complaints: rows }) => {
        setComplaints(rows);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDataLoading(false);
        }
      });

    return () => controller.abort();
  }, [isLoggedIn]);

  // Listen for theme updates.
  useEffect(() => {
    const update = () => {
      try {
        setDarkMode(
          JSON.parse(
            localStorage.getItem("campusFixSettings") || "{}"
          ).darkMode === true
        );
      } catch {
        setDarkMode(false);
      }
    };

    window.addEventListener("campusFixSettingsChanged", update);

    return () => {
      window.removeEventListener(
        "campusFixSettingsChanged",
        update
      );
    };
  }, []);

  // Sync auth state across tabs when another tab signs in or signs out.
  useEffect(() => {
    const syncSession = () => {
      authService.me()
        .then(({ user: currentUser }) => {
          if (!currentUser?.role) throw new Error("Invalid user session.");
          setUser((prev) => {
            if (prev?.id !== currentUser.id || prev?.role !== currentUser.role) {
              setActivePage("dashboard");
              setSelectedComplaint(null);
              setDataLoading(true);
            }
            return currentUser;
          });
          setIsLoggedIn(true);
        })
        .catch((err) => {
          if (err.status === 401 && isLoggedIn) {
            setUser(null);
            setIsLoggedIn(false);
            setComplaints([]);
            setSelectedComplaint(null);
            setActivePage("dashboard");
            setShowLogin(false);
          }
        });
    };

    const onStorage = (event) => {
      if (event.key === "campusFixSessionSync") syncSession();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, [isLoggedIn]);

  // Called only after Login.jsx verifies the backend role.
  const handleLogin = (nextUser) => {
    try { localStorage.setItem("campusFixSessionSync", String(Date.now())); } catch { /* ignore storage errors */ }
    setUser(nextUser);
    setDataLoading(true);
    setIsLoggedIn(true);
    setActivePage("dashboard");
    setSelectedComplaint(null);
    setSelectedRole(null);
    setShowLogin(false);
    setError("");
    if (nextUser?.role === "admin") {
      const targetPath = safeAdminReturnPath(adminReturnPath);
      window.history.replaceState({}, "", targetPath);
      setActivePage(adminPageForPath(targetPath));
    } else {
      window.history.replaceState({}, "", "/");
    }
    setAdminReturnPath("/admin");
  };

  // Return to the common welcome screen.
  const handleBackToWelcome = () => {
    setSelectedRole(null);
    setShowLogin(false);
    setError("");
    setAdminReturnPath("/admin");
    window.history.replaceState({}, "", "/");
  };

  const handleSelectRole = (role) => {
    setSelectedRole(role);
    setShowLogin(true);
    setError("");
    if (role === "admin") {
      setAdminReturnPath("/admin");
      window.history.pushState({}, "", "/admin/login");
    } else {
      window.history.pushState({}, "", "/");
    }
  };

  // Logout.
  const handleLogout = async () => {
    try {
      await authService.logout();
    } catch (logoutError) {
      setError(logoutError.message);
    } finally {
      try { localStorage.setItem("campusFixSessionSync", String(Date.now())); } catch { /* ignore storage errors */ }
      setUser(null);
      setIsLoggedIn(false);
      setComplaints([]);
      setSelectedComplaint(null);
      setActivePage("dashboard");
      setSelectedRole(null);
      setShowLogin(false);
      setDataLoading(true);
      setAdminReturnPath("/admin");
      window.history.replaceState({}, "", "/");
    }
  };

  // Update complaint in local state.
  const handleComplaintUpdated = (updatedComplaint) => {
    setComplaints((current) =>
      current.map((item) =>
        item._id === updatedComplaint._id
          ? updatedComplaint
          : item
      )
    );

    setSelectedComplaint(updatedComplaint);
  };

  if (authLoading) {
    return (
      <div className="login-page">
        <div className="login-card">
          Connecting to CampusFix...
        </div>
      </div>
    );
  }

  // Stage 1: Common role selection page.
  if (!isLoggedIn && !showLogin) {
    return (
      <Welcome
        onSelectRole={handleSelectRole}
      />
    );
  }

  // Stage 2: Existing login page.
  if (!isLoggedIn) {
    return (
      <Login
        selectedRole={selectedRole || "student"}
        onLogin={handleLogin}
        onBack={handleBackToWelcome}
        initialError={error}
      />
    );
  }

  const isStaff = canManageComplaints(user?.role);

  const commonProps = {
    complaints,
    onSelectComplaint: setSelectedComplaint
  };

  const openComplaintsWithFilters = (filters = {}) => {
    setComplaintFilters(filters);
    setSelectedComplaint(null);
    setActivePage(user?.role === "student" ? "complaints" : "staff-complaints");
  };

  const openAnalyticsComplaints = (filters = {}) => {
    setComplaintFilters(filters);
    setSelectedComplaint(null);
    setActivePage("staff-complaints");
  };

  const navigateFromDashboard = (page) => {
    setSelectedComplaint(null);
    if (page === "complaints" || page === "staff-complaints") setComplaintFilters({});
    setActivePage(page);
  };

  // Stage 3: Role-specific pages.
  const pages = {
    dashboard: (
      <Dashboard
        {...commonProps}
        user={user}
        onNavigate={navigateFromDashboard}
        onOpenComplaints={openComplaintsWithFilters}
      />
    ),

    notifications: <Notifications onOpenComplaint={(complaintId) => setSelectedComplaint({ _id: complaintId })} />,

    knowledge: <KnowledgeBase />,

    feedback: <Feedback />,

    settings: (
      <Settings
        darkMode={darkMode}
        onDarkModeChange={setDarkMode}
        user={user}
        onUserChange={setUser}
      />
    )
  };

  if (isStaff) {
    // Staff/admin only.
    pages["staff-complaints"] = (
      <Complaints
        key={JSON.stringify(complaintFilters)}
        {...commonProps}
        loading={dataLoading}
        staffView
        user={user}
        initialFilters={complaintFilters}
      />
    );
  } else {
    // Student only.
    pages.complaints = (
      <Complaints
        key={JSON.stringify(complaintFilters)}
        {...commonProps}
        loading={dataLoading}
        user={user}
        initialFilters={complaintFilters}
      />
    );

    pages.report = (
      <ReportIssue
        onCreated={(complaint) => {
          setComplaints((old) => [
            complaint,
            ...old
          ]);
        }}
      />
    );
  }

  if (user?.role === "admin") {
    pages["admin-analytics"] = <AdminAnalytics onOpenComplaints={openAnalyticsComplaints} />;
    pages["admin-staff"] = <AdminStaff />;
    pages["admin-departments"] = <AdminDepartments />;
  }

  // Prevent rendering pages not available to this role.
  const currentPage = pages[activePage]
    ? pages[activePage]
    : pages.dashboard;

  return (
    <div className={darkMode ? "app dark-mode" : "app"}>

      <Sidebar
        activePage={activePage}
        setActivePage={(page) => {
          if (pages[page]) {
            if (page === "complaints" || page === "staff-complaints") setComplaintFilters({});
            setActivePage(page);
            setSelectedComplaint(null);
            if (user?.role === "admin") window.history.pushState({}, "", adminPathForPage(page));
          }
        }}
        onLogout={handleLogout}
        user={user}
      />

      <main className="main-content">

        {error && (
          <div role="alert" className="login-error">
            {error}
            <button onClick={() => setError("")}>
              Dismiss
            </button>
          </div>
        )}

        {selectedComplaint ? (
          <ComplaintDetails
            complaint={selectedComplaint}
            user={user}
            onUpdated={handleComplaintUpdated}
            onBack={() => setSelectedComplaint(null)}
          />
        ) : (
          currentPage
        )}

      </main>
    </div>
  );
}

export default App;
