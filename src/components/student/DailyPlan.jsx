import { useLayoutEffect, useRef, useState } from 'react';
import { toLocalDateStr } from '../../lib/date.js';
import { useFocusPreference, usePlanValue } from '../../lib/dailyPlan.js';
import '../../styles/student-plan.css';

function parseItems(raw) {
  try {
    const items = JSON.parse(raw);
    return Array.isArray(items) ? items.filter(item => item && typeof item.text === 'string' && typeof item.id === 'string') : [];
  } catch { return []; }
}

function Entry({ item, change, remove, addAfter, focus, focusEnabled }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const field = ref.current;
    function fit() { field.style.height = 'auto'; field.style.height = field.scrollHeight + 'px'; }
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [item.text]);
  useLayoutEffect(() => { if (focus) ref.current.focus(); }, [focus]);
  return <div className="entry">
    <input type="checkbox" checked={item.done} aria-label={'完成：' + item.text} onChange={e => change({ done: e.target.checked })} />
    <textarea rows={1} ref={ref} aria-label="编辑计划" value={item.text} placeholder="写一项计划" onChange={e => change({ text: e.target.value })}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); addAfter(); }
      }} />
    {focusEnabled && <button type="button" className="plan-focus-start" disabled={!item.text.trim()}
      aria-label={'开始专注：' + item.text} onClick={() => window.dispatchEvent(new CustomEvent('focus-plan', { detail: item.text.trim() }))}>开始</button>}
    <button type="button" aria-label={'删除计划：' + item.text} onClick={remove}>×</button>
  </div>;
}

export default function DailyPlan({ userId, today }) {
  const [focusEnabled] = useFocusPreference(userId);
  const [selected, setSelected] = useState(null);
  const day = selected || today;
  const date = new Date(day + 'T12:00:00');
  const [raw, write] = usePlanValue('yb.plan.items.' + userId + '.' + day);
  const items = parseItems(raw);
  const [drafts, setDrafts] = useState({});
  const [focusId, setFocusId] = useState(null);
  const [temporary, setTemporary] = useState(false);
  const draft = drafts[day] || '';
  function edit(fn) { setTemporary(!write(previous => JSON.stringify(fn(parseItems(previous))))); }
  function choose(value) { if (value) { setSelected(value === today ? null : value); setTemporary(false); setFocusId(null); } }
  function step(offset) { const next = new Date(date); next.setDate(next.getDate() + offset); choose(toLocalDateStr(next)); }
  function add(text, after) {
    const item = { id: crypto.randomUUID(), text, done: false };
    edit(list => {
      const index = after ? list.findIndex(row => row.id === after) : -1;
      list.splice(index < 0 ? list.length : index + 1, 0, item);
      return list;
    });
    if (after) setFocusId(item.id);
  }
  return <section className="sh-card daily-plan" aria-label="每日计划">
    <header className="agenda-header">
      <label className="calendar-leaf"><span>{date.getMonth()+1}月</span><strong>{String(date.getDate()).padStart(2,'0')}</strong>
        <input type="date" aria-label="选择计划日期" value={day} onClick={e => { try { e.currentTarget.showPicker(); } catch {} }} onChange={e => choose(e.target.value)} /></label>
      <div className="agenda-title"><h2>{day === today ? '今日计划' : '当日计划'}</h2>
        <span>{date.toLocaleDateString('zh-CN',{weekday:'long'})} · {items.length ? items.filter(i => i.done).length + ' / ' + items.length + ' 已完成' : '还没有计划'}</span></div>
      <div className="agenda-nav"><button aria-label="前一天" onClick={() => step(-1)}>‹</button><button aria-label="后一天" onClick={() => step(1)}>›</button></div>
    </header>
    <div className="plan-rows">{items.map(item => <Entry focusEnabled={focusEnabled} key={item.id} item={item} focus={item.id === focusId}
      change={patch => edit(list => list.map(row => row.id === item.id ? { ...row, ...patch } : row))}
      remove={() => edit(list => list.filter(row => row.id !== item.id))} addAfter={() => add('',item.id)} />)}</div>
    <form className="plan-composer" onSubmit={e => {
      e.preventDefault(); if (!draft.trim()) return;
      add(draft.trim()); setDrafts(prev => ({ ...prev, [day]: '' }));
    }}>
      <span aria-hidden="true">＋</span><input aria-label="新计划" placeholder="写一项计划…" value={draft} onChange={e => setDrafts({ ...drafts, [day]: e.target.value })} />
      <button disabled={!draft.trim()}>添加</button>
    </form>
    {(day !== today || temporary) && <div className="agenda-meta">{day !== today && <button className="sh-link" onClick={() => choose(today)}>回到今天</button>}{temporary && <small role="status">仅本次打开有效</small>}</div>}
  </section>;
}
