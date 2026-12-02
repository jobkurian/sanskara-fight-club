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
      localStorage.setItem(
        'sfc_unlock_token_hash_v1',
        'a05de90216c2550db31a7cf755c96a496a24af3e94c64b382635999f949983fc',
      );
      sessionStorage.setItem('sfc_dev_launch', mode);
    } catch {
      // ignore
    }
    window.location.href = './';
  },
);
