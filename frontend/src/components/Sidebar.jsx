// Reusable functional component: App se props leta hai (parent -> child), jaise user aur activePage.
// Event handlers user ke click ko parent callback ke through report karte hain.
import universityLogo from "../assets/university-logo.png";
import { getSidebarMenuItems } from "../utils/navigation.js";
import { useEffect, useState } from "react";
import { notificationService } from "../services/notificationService.js";

function Sidebar({
  activePage,
  setActivePage,
  onLogout,
  user
}) {

  // ==========================================
  // SIDEBAR MENU ITEMS
  // ==========================================

  const menuItems = getSidebarMenuItems(user?.role);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => notificationService.unreadCount(controller.signal)
      .then((data) => setUnreadCount(data.unread))
      .catch((error) => { if (error.name !== "AbortError") setUnreadCount(0); });
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [user?.id, user?._id]);


  // ==========================================
  // SIDEBAR UI
  // ==========================================

  return (

    <aside className="sidebar">

      {/* =====================================
          CAMPUSFIX BRAND
          ===================================== */}

      <div className="sidebar-logo">

        <div className="sidebar-brand">

          {/* UNIVERSITY LOGO */}

          <img
            src={universityLogo}
            alt="University Logo"
            className="university-logo"
          />


          {/* CAMPUSFIX NAME */}

          <div>

            <h2>
              CampusFix
            </h2>

            <p>
              Campus Issue Management
            </p>

          </div>

        </div>

      </div>


      {/* =====================================
          MAIN NAVIGATION
          ===================================== */}

      <nav className="sidebar-nav" aria-label="Main navigation">

        {menuItems.map((item) => (

          <button
            key={item.id}
            className={
              activePage === item.id
                ? "active"
                : ""
            }
            aria-current={activePage === item.id ? "page" : undefined}
            onClick={() =>
              setActivePage(item.id)
            }
          >

            <span aria-hidden="true">
              {item.icon}
            </span>

            {item.label}
            {item.id === "notifications" && unreadCount > 0 && <span className="sidebar-notification-count" aria-label={`${unreadCount} unread notifications`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}

          </button>

        ))}

      </nav>


      {/* =====================================
          BOTTOM NAVIGATION
          ===================================== */}

      <div className="sidebar-bottom">

        {/* SETTINGS */}

        <button
          className={
            activePage === "settings"
              ? "active"
              : ""
          }
          aria-current={activePage === "settings" ? "page" : undefined}
          onClick={() =>
            setActivePage("settings")
          }
        >

          <span aria-hidden="true">
            ⚙️
          </span>

          Settings

        </button>


        {/* LOGOUT */}

        <button
          onClick={onLogout}
        >

          <span aria-hidden="true">
            🚪
          </span>

          Logout

        </button>

      </div>


      {/* =====================================
          LOGGED-IN USER
          ===================================== */}

      <div className="sidebar-user">

        {/* USER AVATAR */}

        <div className="sidebar-avatar">

          {user?.name
            ? user.name
                .split(" ")
                .map((word) => word[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()
            : "U"}

        </div>


        {/* USER INFORMATION */}

        <div>

          <strong>
            {user?.name || "Student"}
          </strong>

          <span>
            {user?.email || "student@example.com"}
          </span>

        </div>

      </div>

    </aside>

  );
}

export default Sidebar;
