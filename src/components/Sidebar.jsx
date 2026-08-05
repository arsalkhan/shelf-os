import { NavLink } from 'react-router-dom';
import { useState } from 'react';
import {
  IconBell,
  IconCalendarEvent,
  IconChartDots3,
  IconDots,
  IconLogout,
  IconSparkles,
  IconSettings,
  IconUserCircle,
} from '@tabler/icons-react';
import SettingsModal from './SettingsModal';
import { useApp } from '../context/AppContext';

const PRIMARY_NAV = [
  { to: '/calendar', label: 'Calendar', icon: IconCalendarEvent },
  { to: '/', label: 'Session', icon: IconSparkles },
  { to: '/progress', label: 'Progress', icon: IconChartDots3 },
];

export default function Sidebar() {
  const { logout } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <>
      <div className="utility-actions">
        <button
          type="button"
          className="utility-button focus-ring"
          onClick={() => {
            setMenuOpen(false);
            setNotificationsOpen((open) => !open);
          }}
          aria-label="Notifications"
          aria-expanded={notificationsOpen}
        >
          <IconBell size={19} stroke={1.7} />
          <span aria-hidden />
        </button>
        <button
          type="button"
          className="utility-button focus-ring"
          onClick={() => {
            setNotificationsOpen(false);
            setMenuOpen((open) => !open);
          }}
          aria-label="Open account menu"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <IconDots size={21} stroke={1.9} />
        </button>
      </div>

      {notificationsOpen && (
        <aside className="notification-card">
          <p>Coach brief</p>
          <strong>No urgent changes.</strong>
          <span>Your session is prepared from the latest available data.</span>
          <button type="button" onClick={() => setNotificationsOpen(false)}>Dismiss</button>
        </aside>
      )}

      {menuOpen && (
        <>
          <button
            type="button"
            className="app-menu-scrim"
            onClick={() => setMenuOpen(false)}
            aria-label="Close account menu"
          />
          <div className="app-menu-card utility-menu-card" role="menu" aria-label="Account menu">
            <NavLink
              to="/persona"
              className="app-menu-item focus-ring"
              onClick={() => setMenuOpen(false)}
              role="menuitem"
            >
              <IconUserCircle size={19} stroke={1.6} />
              Persona
            </NavLink>
            <button
              type="button"
              className="app-menu-item focus-ring"
              onClick={() => {
                setMenuOpen(false);
                setSettingsOpen(true);
              }}
              role="menuitem"
            >
              <IconSettings size={19} stroke={1.6} />
              Settings
            </button>
            <button
              type="button"
              className="app-menu-item app-menu-signout focus-ring"
              onClick={logout}
              role="menuitem"
            >
              <IconLogout size={19} stroke={1.6} />
              Logout
            </button>
          </div>
        </>
      )}

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </>
  );
}

export function BottomNav() {
  return (
    <nav className="app-tab-bar" aria-label="Primary navigation">
      <div className="app-tab-bar-inner">
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `app-tab focus-ring ${isActive ? 'is-active' : ''}`}
            >
              <span className="app-tab-icon">
                <Icon size={24} stroke={1.8} aria-hidden />
              </span>
              <span className="app-tab-label">{item.label}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
