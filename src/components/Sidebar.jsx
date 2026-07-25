import { NavLink } from 'react-router-dom';
import { useState } from 'react';
import {
  IconBell,
  IconCalendarEvent,
  IconChartDots3,
  IconLogout,
  IconSparkles,
  IconSettings,
  IconUserCircle,
} from '@tabler/icons-react';
import SettingsModal from './SettingsModal';
import { useApp } from '../context/AppContext';

const PRIMARY_NAV = [
  { to: '/', label: 'Session', icon: IconSparkles },
  { to: '/calendar', label: 'Calendar', icon: IconCalendarEvent },
  { to: '/visualize', label: 'Visualize', icon: IconChartDots3 },
  { to: '/persona', label: 'Persona', icon: IconUserCircle },
];

export default function Sidebar() {
  const { logout } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  return (
    <>
      <div className="utility-actions">
        <button
          type="button"
          className="utility-button focus-ring"
          onClick={() => setNotificationsOpen((open) => !open)}
          aria-label="Notifications"
          aria-expanded={notificationsOpen}
        >
          <IconBell size={19} stroke={1.7} />
          <span aria-hidden />
        </button>
        <button
          type="button"
          className="utility-button focus-ring"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
        >
          <IconSettings size={19} stroke={1.7} />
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
                  <Icon size={31} stroke={1.85} aria-hidden />
                </span>
                <span className="app-tab-label">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          footer={(
            <button type="button" className="settings-signout" onClick={logout}>
              <IconLogout size={17} /> Sign out
            </button>
          )}
        />
      )}
    </>
  );
}
