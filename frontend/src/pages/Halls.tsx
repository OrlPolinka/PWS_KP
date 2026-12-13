import { FormEvent, useEffect, useState } from 'react';
import { Building2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import api from '../services/api';
import { Hall } from '../types';
import { useActionDialog } from '../components/ActionDialog';
import Modal from '../components/Modal';

type HallForm = { name: string; capacity: string; description: string };
const emptyForm: HallForm = { name: '', capacity: '20', description: '' };
const peopleLabel = (count: number): string => {
  const remainder = count % 10;
  const lastTwoDigits = count % 100;
  if (remainder === 1 && lastTwoDigits !== 11) return 'человек';
  if (remainder >= 2 && remainder <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14)) return 'человека';
  return 'человек';
};

const HallsPage = () => {
  const { confirm, alert, dialog } = useActionDialog();
  const [halls, setHalls] = useState<Hall[]>([]);
  const [form, setForm] = useState<HallForm>(emptyForm);
  const [editingHall, setEditingHall] = useState<Hall | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void fetchHalls();
  }, []);

  const fetchHalls = async () => {
    setError('');
    try {
      const response = await api.get<Hall[]>('/halls');
      setHalls(response.data);
    } catch (fetchError: any) {
      setError(fetchError.response?.data?.error || 'Не удалось загрузить список залов.');
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingHall(null);
    setForm(emptyForm);
    setError('');
    setFormOpen(true);
  };

  const openEdit = (hall: Hall) => {
    setEditingHall(hall);
    setForm({ name: hall.name, capacity: String(hall.capacity), description: hall.description || '' });
    setError('');
    setFormOpen(true);
  };

  const saveHall = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const data = { ...form, capacity: Number(form.capacity) };
      if (editingHall) await api.put(`/halls/${editingHall.id}`, data);
      else await api.post('/halls', data);
      setFormOpen(false);
      await fetchHalls();
    } catch (saveError: any) {
      setError(saveError.response?.data?.error || 'Не удалось сохранить зал.');
    } finally {
      setSaving(false);
    }
  };

  const setHallActive = async (hall: Hall, isActive: boolean) => {
    try {
      await api.patch(`/halls/${hall.id}/active`, { is_active: isActive });
      await fetchHalls();
    } catch (updateError: any) {
      await alert(updateError.response?.data?.error || 'Не удалось изменить статус зала.');
    }
  };

  const archiveHall = async (hall: Hall) => {
    if (!await confirm(`Переместить зал «${hall.name}» в архив? Связанные занятия и записи сохранятся.`, 'В архив')) return;
    await setHallActive(hall, false);
  };

  const permanentlyDeleteHall = async (hall: Hall) => {
    if (!await confirm(`Удалить зал «${hall.name}» насовсем? Это возможно только если зал не используется в расписании.`)) return;
    try {
      await api.delete(`/halls/${hall.id}/permanent`);
      await fetchHalls();
    } catch (deleteError: any) {
      await alert(deleteError.response?.data?.error || 'Не удалось удалить зал.');
    }
  };

  const visibleHalls = halls.filter((hall) =>
    statusFilter === 'all' || (statusFilter === 'active' ? hall.is_active : !hall.is_active)
  );

  if (loading) return <div className="py-8 text-center">Загрузка залов...</div>;

  return (
    <div>
      {dialog}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Залы студии</h1>
        <button type="button" onClick={openCreate} className="btn btn-primary flex items-center gap-2"><Plus size={18} />Добавить зал</button>
      </div>

      {formOpen && <Modal title={editingHall ? 'Изменить зал' : 'Новый зал'} onClose={() => setFormOpen(false)}>
        <form onSubmit={saveHall} className="space-y-4">
          <label className="block text-sm">Название зала
            <input required maxLength={100} className="input mt-1" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label className="block max-w-sm text-sm">Вместимость, человек
            <input required type="number" min={1} step={1} className="input mt-1" value={form.capacity} onChange={(event) => setForm({ ...form, capacity: event.target.value })} />
          </label>
          <label className="block text-sm">Описание
            <textarea rows={4} className="input mt-1" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Оснащение, назначение или другая информация о зале" />
          </label>
          {error && <p role="alert" className="text-error">{error}</p>}
          <button type="submit" disabled={saving} className="btn btn-primary disabled:opacity-50">{saving ? 'Сохранение...' : 'Сохранить'}</button>
        </form>
      </Modal>}

      <section className="mb-6 flex flex-wrap items-end justify-between gap-4 border-y border-surface2 py-5">
        <label className="text-sm">Статус залов
          <select className="input mt-1 min-w-48" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
            <option value="active">Активные</option>
            <option value="archived">В архиве</option>
            <option value="all">Все</option>
          </select>
        </label>
        <p className="text-sm text-textSecondary">Найдено залов: {visibleHalls.length}</p>
      </section>

      {error && !formOpen && <p role="alert" className="mb-4 text-error">{error}</p>}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {visibleHalls.length === 0 ? <p className="card col-span-full text-center text-textSecondary">Залов в этой категории пока нет.</p> : visibleHalls.map((hall) => (
          <article key={hall.id} className="card">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/20"><Building2 size={22} className="text-primary" /></span>
                <h2 className="break-words text-xl font-bold">{hall.name}</h2>
              </div>
              <div className="flex shrink-0 gap-1">
                <button type="button" onClick={() => openEdit(hall)} title="Изменить зал" aria-label={`Изменить зал ${hall.name}`} className="rounded-lg p-2 hover:bg-surface2"><Pencil size={16} /></button>
                {hall.is_active
                  ? <button type="button" onClick={() => void archiveHall(hall)} title="В архив" aria-label={`Архивировать зал ${hall.name}`} className="rounded-lg p-2 text-error hover:bg-surface2"><Trash2 size={16} /></button>
                  : <><button type="button" onClick={() => void setHallActive(hall, true)} title="Восстановить" aria-label={`Восстановить зал ${hall.name}`} className="rounded-lg p-2 text-primary hover:bg-surface2"><RotateCcw size={16} /></button><button type="button" onClick={() => void permanentlyDeleteHall(hall)} title="Удалить насовсем" aria-label={`Удалить зал ${hall.name} насовсем`} className="rounded-lg p-2 text-error hover:bg-surface2"><Trash2 size={16} /></button></>}
              </div>
            </div>
            {!hall.is_active && <p className="mt-3 text-xs text-warning">В архиве</p>}
            <p className="mt-4 font-medium">Вместимость: {hall.capacity} {peopleLabel(hall.capacity)}</p>
            <p className="mt-1 text-sm text-textSecondary">Связанных занятий в расписании: {hall.schedule_count || 0}</p>
            {hall.description && <p className="mt-3 whitespace-pre-wrap text-sm text-textSecondary">{hall.description}</p>}
          </article>
        ))}
      </div>
    </div>
  );
};

export default HallsPage;
