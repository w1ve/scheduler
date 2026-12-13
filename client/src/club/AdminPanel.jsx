import ClubSettings from './ClubSettings.jsx';
import RadiosAdmin from './RadiosAdmin.jsx';
import CallsignsAdmin from './CallsignsAdmin.jsx';
import StationInfoAdmin from './StationInfoAdmin.jsx';
import PeopleAdmin from './PeopleAdmin.jsx';
import DesktopAdmin from './DesktopAdmin.jsx';
import DangerZone from './DangerZone.jsx';
import { useI18n } from '../i18n/index.js';

/**
 * Administration. Reachable only by admins and the super admin; the API
 * enforces this independently.
 */
export default function AdminPanel({ api, user, club, notify, fail, onRadiosChanged, onClubChanged }) {
  const { t } = useI18n();
  const isSuper = user.role === 'super_admin';
  return (
    <section className="view">
      <h2 className="section-title">{t('admin.title')}</h2>
      <ClubSettings api={api} club={club} notify={notify} fail={fail} onClubChanged={onClubChanged} />
      <RadiosAdmin api={api} notify={notify} fail={fail} onRadiosChanged={onRadiosChanged} />
      <CallsignsAdmin api={api} notify={notify} fail={fail} onRadiosChanged={onRadiosChanged} />
      <StationInfoAdmin api={api} club={club} notify={notify} fail={fail} onClubChanged={onClubChanged} />
      <PeopleAdmin api={api} user={user} notify={notify} fail={fail} />
      <DesktopAdmin club={club} />
      {isSuper && <DangerZone api={api} club={club} fail={fail} />}
    </section>
  );
}
