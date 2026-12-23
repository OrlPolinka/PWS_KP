import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ImagePlus, Save, Trash2, User } from 'lucide-react';
import api from '../services/api';
import { ScheduleListItem, TrainerListItem } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { isUploadedMedia, normalizeMediaUrl, showMediaPlaceholder } from '../lib/media';
import NumericInput from '../components/NumericInput';
import { useActionDialog } from '../components/ActionDialog';

const weekdays = ['', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

const mediaUrl = (item: NonNullable<TrainerListItem['gallery']>[number]) =>
  typeof item === 'string' ? item : item.url;

const TrainerProfilePage = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const { confirm, dialog } = useActionDialog();
  const isOwnProfile = !id && user?.role === 'trainer';
  const [profile, setProfile] = useState<TrainerListItem | null>(null);
  const [schedules, setSchedules] = useState<ScheduleListItem[]>([]);
  const [schedulesLoading, setSchedulesLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [galleryVisibleCount, setGalleryVisibleCount] = useState(4);

  const fetchProfile = async () => {
    setLoading(true);
    try {
      const response = await api.get<TrainerListItem>(isOwnProfile ? '/trainers/me/profile' : `/trainers/${id}`);
      setProfile(response.data);
    } catch (fetchError: any) {
      setError(fetchError.response?.data?.error || 'Не удалось загрузить профиль тренера');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchProfile(); }, [id, isOwnProfile]);

  useEffect(() => {
    setGalleryVisibleCount(4);
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id) return;
    let current = true;
    setSchedules([]);
    setSchedulesLoading(true);
    api.get<ScheduleListItem[]>('/schedule', {
      params: { trainer_id: profile.id, status: 'scheduled' },
    }).then((response) => {
      if (current) setSchedules(response.data);
    }).catch((fetchError) => {
      console.error('Error fetching trainer schedule:', fetchError);
      if (current) setSchedules([]);
    }).finally(() => {
      if (current) setSchedulesLoading(false);
    });
    return () => { current = false; };
  }, [profile?.id]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError('');
    try {
      const response = await api.patch<TrainerListItem>('/trainers/me/profile', {
        specialization: profile.specialization,
        bio: profile.bio,
        experience_years: profile.experience_years,
        education: profile.education,
        achievements: profile.achievements,
        custom_page_title: profile.custom_page_title,
        custom_page_content: profile.custom_page_content,
      });
      setProfile(response.data);
    } catch (saveError: any) {
      setError(saveError.response?.data?.error || 'Не удалось сохранить профиль');
    } finally {
      setSaving(false);
    }
  };

  const uploadMedia = async (files: FileList | null, field: 'photo' | 'media' | 'main_video' = 'media') => {
    if (!files?.length) return;
    const selected = Array.from(files);
    if (field === 'photo' && selected[0].size > 5 * 1024 * 1024) {
      setError('Фото профиля не должно превышать 5 МБ.');
      return;
    }
    if (field === 'media' && selected.some((file) => file.size > 25 * 1024 * 1024)) {
      setError('Размер каждого файла не должен превышать 25 МБ.');
      return;
    }
    if (field === 'media' && selected.length > 8) {
      setError('За раз можно загрузить не более 8 файлов.');
      return;
    }
    if (field === 'main_video' && (selected.length !== 1 || !/\.(mp4|webm)$/i.test(selected[0].name))) {
      setError('Для основного видео выберите один файл MP4 или WebM.');
      return;
    }
    if (field === 'main_video' && selected[0].size > 25 * 1024 * 1024) {
      setError('Основное видео не должно превышать 25 МБ.');
      return;
    }
    const payload = new FormData();
    selected.forEach((file) => payload.append(field, file));
    setSaving(true);
    setError('');
    try {
      const response = await api.post<TrainerListItem>('/trainers/me/media', payload, {
        headers: { 'Content-Type': undefined },
      });
      setProfile(response.data);
    } catch (uploadError: any) {
      setError(uploadError.response?.data?.error || 'Не удалось загрузить медиа');
    } finally {
      setSaving(false);
    }
  };

  const removeMedia = async (url: string, kind: 'photo' | 'gallery') => {
    if (!profile || !await confirm('Удалить этот медиафайл?')) return;
    setSaving(true);
    setError('');
    try {
      const response = await api.delete<TrainerListItem>('/trainers/me/media', { data: { url, kind } });
      setProfile(response.data);
    } catch (removeError: any) {
      setError(removeError.response?.data?.error || 'Не удалось удалить медиафайл');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="py-8 text-center">Загрузка...</div>;
  if (!profile) return <div className="card text-center"><p>{error || 'Профиль не найден'}</p><Link to={user?.role === 'trainer' ? '/dashboard' : '/trainers'} className="mt-4 inline-block text-primary hover:underline">{user?.role === 'trainer' ? 'На главную' : 'Вернуться к тренерам'}</Link></div>;

  const gallery = profile.gallery || [];
  const photoUrl = profile.photo_url || profile.user_photo_url;

  return (
    <div className="mx-auto max-w-4xl">
      {dialog}
      <Link to={user?.role === 'trainer' ? '/dashboard' : '/trainers'} className="mb-6 inline-flex items-center gap-2 text-sm text-primary hover:underline"><ArrowLeft size={16} />{user?.role === 'trainer' ? 'На главную' : 'К списку тренеров'}</Link>
      <header className="mb-8 flex flex-wrap items-center gap-5">
        {photoUrl ? <img src={normalizeMediaUrl(photoUrl)} alt={profile.full_name} onError={showMediaPlaceholder} className="h-24 w-24 rounded-full object-cover" /> : <div className="flex h-24 w-24 items-center justify-center rounded-full bg-primary/20"><User size={36} className="text-primary" /></div>}
        <div>
          <h1 className="text-3xl font-bold">{profile.full_name}</h1>
          <p className="mt-1 text-primary">{profile.specialization || 'Тренер'}</p>
          {profile.experience_years !== undefined && <p className="mt-1 text-sm text-textSecondary">Опыт: {profile.experience_years} лет</p>}
          {(profile.email || profile.phone) && (
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {profile.email && (
                <a href={`mailto:${profile.email}`} className="break-all text-primary hover:underline">
                  {profile.email}
                </a>
              )}
              {profile.phone && (
                <a href={`tel:${profile.phone}`} className="text-primary hover:underline">
                  {profile.phone}
                </a>
              )}
            </div>
          )}
          {(user?.role === 'admin' || user?.role === 'trainer') && (
            <Link to={`/users/${encodeURIComponent(profile.user_id)}`} className="mt-2 inline-block text-sm text-primary hover:underline">
              Контакты и данные аккаунта
            </Link>
          )}
        </div>
      </header>

      {isOwnProfile ? <form onSubmit={saveProfile} className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-surface2 px-4 py-2 text-sm hover:bg-surface2">
            <ImagePlus size={18} />Загрузить фото профиля
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { void uploadMedia(event.target.files, 'photo'); event.target.value = ''; }} />
          </label>
          {profile.photo_url && <button type="button" onClick={() => void removeMedia(profile.photo_url!, 'photo')} disabled={saving} className="inline-flex items-center gap-2 text-sm text-error disabled:opacity-50"><Trash2 size={16} />Удалить фото</button>}
        </div>
        <label className="block text-sm">Направления<input className="input mt-1" value={profile.specialization || ''} onChange={(event) => setProfile({ ...profile, specialization: event.target.value })} /><span className="mt-1 block text-xs text-textSecondary">Если указаны направления, они должны совпадать со стилем занятия. Перечисляйте через запятую.</span></label>
        <label className="block text-sm">О себе<textarea rows={5} className="input mt-1" value={profile.bio || ''} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} /></label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm">Опыт, лет<NumericInput min={0} max={70} step={1} className="input mt-1" value={profile.experience_years ?? ''} onChange={(event) => setProfile({ ...profile, experience_years: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>
          <label className="block text-sm">Образование<input className="input mt-1" value={profile.education || ''} onChange={(event) => setProfile({ ...profile, education: event.target.value })} /></label>
        </div>
        <label className="block text-sm">Достижения<textarea rows={3} className="input mt-1" value={profile.achievements || ''} onChange={(event) => setProfile({ ...profile, achievements: event.target.value })} /></label>
        <label className="block text-sm">Название страницы<input className="input mt-1" value={profile.custom_page_title || ''} onChange={(event) => setProfile({ ...profile, custom_page_title: event.target.value })} /></label>
        <label className="block text-sm">Дополнительное описание<textarea rows={4} className="input mt-1" value={profile.custom_page_content || ''} onChange={(event) => setProfile({ ...profile, custom_page_content: event.target.value })} /></label>
        <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-surface2 px-4 py-2 text-sm hover:bg-surface2">
          <ImagePlus size={18} />Загрузить фото или видео
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" multiple className="sr-only" onChange={(event) => { void uploadMedia(event.target.files); event.target.value = ''; }} />
        </label>
        <p className="text-xs text-textSecondary">Выберите файлы на компьютере. За раз можно загрузить до 8 файлов, размер каждого — до 25 МБ.</p>
        {gallery.length > 0 && (() => {
          const hasHiddenMedia = gallery.length > galleryVisibleCount;
          const visibleGallery = gallery.slice(0, galleryVisibleCount);
          return <section>
            <h2 className="mb-3 text-lg font-bold">Загруженные фото и видео</h2>
            <div className="relative">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {visibleGallery.map((item) => {
                  const url = mediaUrl(item);
                  const src = normalizeMediaUrl(url);
                  return <div key={url} className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
                    {isUploadedMedia(url)
                      ? /\.(mp4|webm)(\?|$)/i.test(url)
                        ? <video src={src} poster="/media-placeholder.svg" controls className="h-full w-full object-cover" />
                        : <img src={src} alt={`Медиа ${profile.full_name}`} onError={showMediaPlaceholder} className="h-full w-full object-cover" />
                      : <p className="flex h-full items-center rounded-lg bg-surface2 p-4 text-sm text-textSecondary">Это старая ссылка. Загрузите исходный файл с компьютера, чтобы он хранился локально.</p>}
                    <button type="button" onClick={() => void removeMedia(url, 'gallery')} disabled={saving} aria-label="Удалить медиафайл" className="absolute right-2 top-2 rounded-full bg-background/90 p-2 text-error disabled:opacity-50"><Trash2 size={16} /></button>
                  </div>;
                })}
              </div>
              {hasHiddenMedia && <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-24 items-end justify-center bg-gradient-to-t from-background via-background/85 to-transparent pb-2 backdrop-blur-[2px]">
                <button type="button" onClick={() => setGalleryVisibleCount((count) => count + 4)} className="pointer-events-auto rounded-full border border-surface2 bg-background/90 px-5 py-2 text-sm font-medium text-primary shadow-lg backdrop-blur-md hover:bg-surface2">
                  Показать больше
                </button>
              </div>}
            </div>
          </section>;
        })()}
        {profile.video_url && <div className="rounded-lg border border-surface2 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm font-medium">{isUploadedMedia(profile.video_url) ? 'Текущее видео' : 'Старая ссылка на видео'}</p>
            <button type="button" onClick={() => void removeMedia(profile.video_url!, 'gallery')} disabled={saving} className="inline-flex items-center gap-2 text-sm text-error disabled:opacity-50"><Trash2 size={16} />Удалить</button>
          </div>
          {isUploadedMedia(profile.video_url)
            ? /\.(mp4|webm)(\?|$)/i.test(profile.video_url)
              ? <video src={normalizeMediaUrl(profile.video_url)} poster="/media-placeholder.svg" controls className="max-h-96 w-full rounded-lg bg-black" />
              : <img src={normalizeMediaUrl(profile.video_url)} alt={`Медиа ${profile.full_name}`} onError={showMediaPlaceholder} className="max-h-96 w-full rounded-lg object-cover" />
            : <p className="text-sm text-textSecondary">Чтобы хранить видео локально, выберите исходный файл с компьютера и загрузите его в галерею.</p>}
        </div>}
        {!profile.video_url && <div className="rounded-lg border border-dashed border-surface2 p-4">
          <p className="mb-3 text-sm font-medium">Основное видео не выбрано</p>
          <label className="btn btn-primary flex w-fit cursor-pointer items-center gap-2">
            Загрузить текущее видео
            <input type="file" accept="video/mp4,video/webm" className="sr-only" onChange={(event) => { void uploadMedia(event.target.files, 'main_video'); event.target.value = ''; }} />
          </label>
        </div>}
        {error && <p role="alert" className="text-error">{error}</p>}
        <button type="submit" disabled={saving} className="btn btn-primary flex items-center gap-2 disabled:opacity-50"><Save size={17} />{saving ? 'Сохранение...' : 'Сохранить профиль'}</button>
      </form> : <div className="space-y-5">
        {profile.bio && <p className="whitespace-pre-wrap leading-relaxed">{profile.bio}</p>}
        {profile.education && <section><h2 className="mb-2 text-lg font-bold">Образование</h2><p className="whitespace-pre-wrap text-textSecondary">{profile.education}</p></section>}
        {profile.achievements && <section><h2 className="mb-2 text-lg font-bold">Достижения</h2><p className="whitespace-pre-wrap text-textSecondary">{profile.achievements}</p></section>}
        {(profile.custom_page_title || profile.custom_page_content) && <section><h2 className="mb-2 text-lg font-bold">{profile.custom_page_title || 'О тренере'}</h2><p className="whitespace-pre-wrap text-textSecondary">{profile.custom_page_content}</p></section>}
        {profile.video_url && isUploadedMedia(profile.video_url) && (/\.(mp4|webm)(\?|$)/i.test(profile.video_url)
          ? <video src={normalizeMediaUrl(profile.video_url)} poster="/media-placeholder.svg" controls className="max-h-[32rem] w-full rounded-lg bg-black" />
          : <img src={normalizeMediaUrl(profile.video_url)} alt={`Медиа ${profile.full_name}`} onError={showMediaPlaceholder} className="max-h-96 w-full rounded-lg object-cover" />)}
        {gallery.some((item) => isUploadedMedia(mediaUrl(item))) && (() => {
          const publicGallery = gallery.filter((item) => isUploadedMedia(mediaUrl(item)));
          const hasHiddenMedia = publicGallery.length > galleryVisibleCount;
          const visibleGallery = publicGallery.slice(0, galleryVisibleCount);
          return <section>
            <h2 className="mb-4 text-xl font-bold">Фото и видео</h2>
            <div className="relative">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {visibleGallery.map((item) => {
                  const url = mediaUrl(item);
                  const src = normalizeMediaUrl(url);
                  return <div key={url} className="aspect-[4/3] overflow-hidden rounded-lg bg-black">
                    {/\.(mp4|webm)(\?|$)/i.test(url)
                      ? <video src={src} poster="/media-placeholder.svg" controls className="h-full w-full object-cover" />
                      : <img src={src} alt={`Медиа ${profile.full_name}`} onError={showMediaPlaceholder} className="h-full w-full object-cover" />}
                  </div>;
                })}
              </div>
              {hasHiddenMedia && <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-24 items-end justify-center bg-gradient-to-t from-background via-background/85 to-transparent pb-2 backdrop-blur-[2px]">
                <button type="button" onClick={() => setGalleryVisibleCount((count) => count + 4)} className="pointer-events-auto rounded-full border border-surface2 bg-background/90 px-5 py-2 text-sm font-medium text-primary shadow-lg backdrop-blur-md hover:bg-surface2">
                  Показать больше
                </button>
              </div>}
            </div>
          </section>;
        })()}
        {!profile.bio && !profile.education && !profile.achievements && !gallery.some((item) => isUploadedMedia(mediaUrl(item))) && !(profile.video_url && isUploadedMedia(profile.video_url)) && <p className="text-textSecondary">Тренер пока не добавил информацию о себе.</p>}
      </div>}

      <section className="mt-8 border-t border-surface2 py-6">
        <h2 className="mb-4 text-xl font-bold">Расписание и направления</h2>
        <Link to={`/schedule?trainer=${profile.id}`} className="mb-4 inline-flex items-center gap-2 text-primary hover:underline">
          <CalendarDays size={17} />Все занятия тренера
        </Link>
        {schedulesLoading ? <p className="text-sm text-textSecondary">Загрузка расписания...</p> : schedules.length > 0 ? <div className="divide-y divide-surface2">
          {schedules.map((schedule) => <div key={schedule.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="text-sm text-textSecondary">{weekdays[schedule.day_of_week]} · {schedule.start_time.slice(0, 5)}–{schedule.end_time.slice(0, 5)}</span>
            <div className="flex flex-wrap items-center gap-4">
              <Link to={`/schedule/${schedule.id}`} className="text-primary hover:underline">{schedule.dance_style_name}</Link>
              <Link to={`/styles/${schedule.dance_style_id}`} className="text-sm text-textSecondary hover:text-primary">О стиле</Link>
            </div>
          </div>)}
        </div> : <p className="text-sm text-textSecondary">У тренера пока нет занятий в расписании.</p>}
      </section>
    </div>
  );
};

export default TrainerProfilePage;
