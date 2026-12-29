import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Clock, ImagePlus, MapPin, Pencil, Save, Trash2, UserRound } from 'lucide-react';
import api from '../services/api';
import { DanceStyle, ScheduleListItem } from '../types';
import { normalizeMediaUrl, showMediaPlaceholder } from '../lib/media';
import { useAuth } from '../contexts/AuthContext';
import { useActionDialog } from '../components/ActionDialog';
import Modal from '../components/Modal';

const weekdays = ['', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const difficultyNames = { beginner: 'Начальный', intermediate: 'Средний', advanced: 'Продвинутый' };
type StyleMedia = { url: string; type?: string };

const DanceStyleDetailsPage = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const { confirm, alert, dialog } = useActionDialog();
  const [style, setStyle] = useState<DanceStyle | null>(null);
  const [schedules, setSchedules] = useState<ScheduleListItem[]>([]);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [difficulty, setDifficulty] = useState<DanceStyle['difficulty']>('beginner');
  const [benefits, setBenefits] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    let current = true;
    Promise.all([
      api.get<DanceStyle>(`/dance-styles/${id}`),
      api.get<ScheduleListItem[]>('/schedule', { params: { dance_style_id: id, status: 'scheduled' } }),
    ]).then(([styleResponse, scheduleResponse]) => {
      if (!current) return;
      setStyle(styleResponse.data);
      setSchedules(scheduleResponse.data);
    }).catch((requestError: any) => {
      if (current) setError(requestError.response?.data?.error || 'Не удалось загрузить стиль танца');
    });
    return () => { current = false; };
  }, [id]);

  if (!style && error) return <div className="card text-center"><p>{error}</p><Link to="/styles" className="mt-4 inline-block text-primary hover:underline">Вернуться к стилям</Link></div>;
  if (!style) return <div className="py-8 text-center">Загрузка...</div>;

  const trainers = Array.from(new Map(schedules.map((schedule) => [schedule.trainer_id, schedule.trainer_name])));
  const cover = typeof style.cover === 'string' ? style.cover : style.cover?.url;
  const gallery: StyleMedia[] = (style.gallery || []).map((item) => typeof item === 'string' ? { url: item, type: 'image' } : item);

  const openEdit = () => {
    setName(style.name);
    setDescription(style.description || '');
    setDifficulty(style.difficulty || 'beginner');
    setBenefits((style.benefits || []).join('\n'));
    setError('');
    setFormOpen(true);
  };

  const saveStyle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await api.put<DanceStyle>(`/dance-styles/${style.id}`, {
        name,
        description,
        difficulty,
        benefits: benefits.split(/\r?\n/).map((benefit) => benefit.trim()).filter(Boolean),
      });
      setStyle(response.data);
      setFormOpen(false);
    } catch (saveError: any) {
      setError(saveError.response?.data?.error || 'Не удалось сохранить информацию о направлении.');
    } finally {
      setSaving(false);
    }
  };

  const uploadMedia = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const formData = new FormData();
    files.forEach((file) => formData.append('media', file));
    setUploading(true);
    setError('');
    try {
      const response = await api.post<DanceStyle>(`/dance-styles/${style.id}/media`, formData, {
        headers: { 'Content-Type': undefined },
        timeout: 120000,
      });
      setStyle(response.data);
    } catch (uploadError: any) {
      setError(uploadError.response?.data?.error || 'Не удалось загрузить фото или видео.');
    } finally {
      setUploading(false);
    }
  };

  const removeMedia = async (item: StyleMedia) => {
    if (!await confirm('Убрать это фото или видео из направления? Файл будет удалён с диска, только если он больше нигде не используется.')) return;
    try {
      const response = await api.delete<DanceStyle>(`/dance-styles/${style.id}/media`, { data: { url: item.url } });
      setStyle(response.data);
    } catch (removeError: any) {
      await alert(removeError.response?.data?.error || 'Не удалось убрать медиа из направления.');
    }
  };

  const setCover = async (item: StyleMedia) => {
    try {
      const response = await api.patch<DanceStyle>(`/dance-styles/${style.id}/media/cover`, { url: item.url });
      setStyle(response.data);
    } catch (coverError: any) {
      await alert(coverError.response?.data?.error || 'Не удалось изменить обложку направления.');
    }
  };

  return (
    <article className="mx-auto max-w-4xl">
      {dialog}
      {formOpen && user?.role === 'admin' && <Modal title="Изменить направление" onClose={() => setFormOpen(false)}>
        <form onSubmit={saveStyle} className="space-y-4">
          <label className="block text-sm">Название
            <input required maxLength={100} className="input mt-1" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block text-sm">Описание
            <textarea rows={5} className="input mt-1" value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <label className="block max-w-sm text-sm">Уровень сложности
            <select className="input mt-1" value={difficulty} onChange={(event) => setDifficulty(event.target.value as DanceStyle['difficulty'])}>
              <option value="beginner">Начальный</option><option value="intermediate">Средний</option><option value="advanced">Продвинутый</option>
            </select>
          </label>
          <label className="block text-sm">Преимущества (по одному на строку)
            <textarea rows={4} maxLength={2000} className="input mt-1" value={benefits} onChange={(event) => setBenefits(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-error">{error}</p>}
          <button type="submit" disabled={saving} className="btn btn-primary flex items-center gap-2 disabled:opacity-50"><Save size={17} />{saving ? 'Сохранение...' : 'Сохранить'}</button>
        </form>
      </Modal>}
      <Link to="/styles" className="mb-6 inline-flex items-center gap-2 text-sm text-primary hover:underline"><ArrowLeft size={16} />К стилям танцев</Link>
      <header className="mb-8">
        {user?.role === 'admin' && <div className="mb-4 flex justify-end"><button type="button" onClick={openEdit} className="btn btn-secondary flex items-center gap-2"><Pencil size={17} />Изменить информацию</button></div>}
        {cover && <img src={normalizeMediaUrl(cover)} alt={`Направление ${style.name}`} onError={showMediaPlaceholder} className="mb-6 max-h-96 w-full rounded-xl object-cover" />}
        <h1 className="text-3xl font-bold">{style.name}</h1>
        {style.difficulty && <p className="mt-2 text-sm text-primary">{difficultyNames[style.difficulty]}</p>}
        {style.description && <p className="mt-4 max-w-2xl leading-relaxed text-textSecondary">{style.description}</p>}
      </header>

      {style.benefits && style.benefits.length > 0 && <section className="mb-6 border-t border-surface2 py-6">
        <h2 className="mb-3 text-xl font-bold">Преимущества направления</h2>
        <ul className="flex flex-wrap gap-2">{style.benefits.map((benefit) => <li key={benefit} className="rounded-full bg-primary/15 px-3 py-1 text-sm">{benefit}</li>)}</ul>
      </section>}

      {user?.role === 'admin' && <section className="mb-6 border-t border-surface2 py-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-xl font-bold">Фото и видео направления</h2><p className="mt-1 text-sm text-textSecondary">Общие файлы не удаляются с диска, пока используются на других страницах.</p></div>
          <label className={`btn btn-primary flex cursor-pointer items-center gap-2 ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
            <ImagePlus size={18} />{uploading ? 'Загрузка...' : 'Загрузить фото или видео'}
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" multiple disabled={uploading} className="sr-only" onChange={(event) => void uploadMedia(event)} />
          </label>
        </div>
        {error && !formOpen && <p role="alert" className="mb-4 text-error">{error}</p>}
        {gallery.length === 0 ? <p className="text-sm text-textSecondary">Медиа пока не добавлено.</p> : <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {gallery.map((item) => {
            const isVideo = item.type === 'video' || /\.(mp4|webm)(\?|$)/i.test(item.url);
            const isCover = cover === item.url;
            return <div key={item.url} className="overflow-hidden rounded-lg border border-surface2">
              {isVideo
                ? <video src={normalizeMediaUrl(item.url)} poster="/media-placeholder.svg" controls className="max-h-80 w-full bg-black" />
                : <img src={normalizeMediaUrl(item.url)} alt={`Фото направления ${style.name}`} onError={showMediaPlaceholder} className="max-h-80 w-full object-cover" />}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="text-xs text-textSecondary">{isVideo ? 'Видео' : isCover ? 'Обложка' : 'Фото'}</span>
                <div className="flex gap-2">
                  {!isVideo && !isCover && <button type="button" onClick={() => void setCover(item)} className="text-sm text-primary hover:underline">Сделать обложкой</button>}
                  <button type="button" onClick={() => void removeMedia(item)} aria-label="Убрать медиа" className="rounded p-1 text-error hover:bg-surface2"><Trash2 size={17} /></button>
                </div>
              </div>
            </div>;
          })}
        </div>}
      </section>}

      {user?.role !== 'admin' && gallery.length > 0 && <section className="mb-6 grid grid-cols-1 gap-4 border-t border-surface2 py-6 sm:grid-cols-2">
        {gallery.map((item, index) => item.type === 'video' || /\.(mp4|webm)(\?|$)/i.test(item.url)
          ? <video key={item.url} src={normalizeMediaUrl(item.url)} poster="/media-placeholder.svg" controls aria-label={`Видео направления ${style.name}`} className="max-h-96 w-full rounded-lg bg-black" />
          : <img key={item.url} src={normalizeMediaUrl(item.url)} alt={`${style.name}: фото ${index + 1}`} onError={showMediaPlaceholder} className="max-h-96 w-full rounded-lg object-cover" />)}
      </section>}

      <section className="border-t border-surface2 py-6">
        <h2 className="mb-4 text-xl font-bold">Тренеры направления</h2>
        {trainers.length === 0 ? <p className="text-textSecondary">Пока нет занятий по этому направлению</p> : <div className="flex flex-wrap gap-3">{trainers.map(([trainerId, trainerName]) => <Link key={trainerId} to={`/trainers/${trainerId}`} className="inline-flex items-center gap-2 text-primary hover:underline"><UserRound size={17} />{trainerName}</Link>)}</div>}
      </section>

      <section className="border-t border-surface2 py-6">
        <h2 className="mb-4 text-xl font-bold">Занятия по расписанию</h2>
        <div className="divide-y divide-surface2">
          {schedules.length === 0 ? <p className="py-3 text-textSecondary">Занятий пока нет</p> : schedules.map((schedule) => <div key={schedule.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="space-y-1">
              <p className="font-medium">{weekdays[schedule.day_of_week]} · {schedule.start_time.slice(0, 5)}–{schedule.end_time.slice(0, 5)}</p>
              <p className="flex items-center gap-2 text-sm text-textSecondary"><MapPin size={15} />{schedule.hall_name}</p>
              <p className="flex items-center gap-2 text-sm text-textSecondary"><UserRound size={15} /><Link to={`/trainers/${schedule.trainer_id}`} className="hover:text-primary">{schedule.trainer_name}</Link></p>
            </div>
            <Link to={`/schedule/${schedule.id}`} className="inline-flex items-center gap-2 text-sm text-primary hover:underline"><CalendarDays size={16} /><Clock size={15} />Подробнее</Link>
          </div>)}
        </div>
      </section>
    </article>
  );
};

export default DanceStyleDetailsPage;
