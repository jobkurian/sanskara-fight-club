import './styles.css';
import { setupAdminPanel } from './core/admin';

setupAdminPanel(
  () => {
    window.location.href = './';
  },
  (mode) => {
    try {
      localStorage.setItem('sfc_browser_unlocked_v1', '1');
      localStorage.setItem('sfc_verified_name_v1', 'Admin');
      sessionStorage.setItem('sfc_dev_launch', mode);
    } catch {
      // ignore
    }
    window.location.href = './';
  },
);
