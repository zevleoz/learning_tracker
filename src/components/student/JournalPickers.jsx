import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { format, parseISO, isValid, subDays } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { DayPicker } from 'react-day-picker';
import { CalendarDays, ChevronDown, Check, X } from 'lucide-react';
import DatePicker from '../ui/date-picker.jsx';
import { useMediaQuery } from '../../lib/useMediaQuery.js';
import '../../styles/journal-pickers.css';

function PickerSheet({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return createPortal(<dialog className="yb-jp-sheet" ref={ref} aria-label={title}
    onCancel={e => { e.preventDefault(); close(); }}
    onKeyDown={e => e.stopPropagation()}
    onClick={e => { if (e.target === ref.current) close(); }}>
    <div className="yb-jp-body">
      <div className="yb-jp-head"><strong>{title}</strong>
        <button type="button" aria-label="关闭" onClick={close}><X size={19}/></button>
      </div>
      {children}
    </div>
  </dialog>, document.querySelector('.yb-student') || document.body);
}

export function JournalDatePicker(props) {
  const small = useMediaQuery('(max-width: 899px), (pointer: coarse)');
  const [open, setOpen] = useState(false);
  if (!small) return <DatePicker {...props} disableFuture contentClassName="yb-jp-calendar-pop"/>;
  const date = parseISO(props.value || '');
  const today = new Date();
  function choose(day) {
    if (!day || day > today) return;
    props.onChange(format(day, 'yyyy-MM-dd'));
    setOpen(false);
  }
  return <>
    <button type="button" disabled={props.disabled} className="yb-jp-date" aria-haspopup="dialog"
      aria-expanded={open} onClick={() => setOpen(true)}>
      <CalendarDays size={16}/>{isValid(date) ? format(date, date.getFullYear()===today.getFullYear()?'M月d日 EEE':'yyyy年M月d日', {locale:zhCN}) : '选择日期'}<ChevronDown size={14}/>
    </button>
    {open && <PickerSheet title="学习日期" close={() => setOpen(false)}>
      <DayPicker mode="single" locale={zhCN} weekStartsOn={1} className="yb-jp-calendar"
        disabled={{after:today}} endMonth={today}
        defaultMonth={isValid(date) && date <= today ? date : today} selected={isValid(date)?date:undefined}
        onSelect={choose} required showOutsideDays />
      <div className="yb-jp-days">{['前天','昨天','今天'].map((name,i)=>
        <button key={name} type="button" onClick={()=>choose(subDays(today,2-i))}>{name}</button>)}</div>
    </PickerSheet>}
  </>;
}

function TopicPicker({ label, options, value, empty, disabled, select, add, parent }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const small = useMediaQuery('(max-width: 899px), (pointer: coarse)');
  const current = options.find(item => item.id === value);
  const text = value ? current?.name || '已删除的'+label : empty;
  const normalize = name => name.normalize('NFKC').trim().toLowerCase();
  const matches = options.filter(item => normalize(item.name).includes(normalize(query)));
  function pick(id) {
    setOpen(false);
    if (id !== value) select(id);
  }
  if (!small) return <label className="yb-jp-control">
    <span>{label}</span>
    <select aria-label={label} value={value} title={text} disabled={disabled}
      onChange={e => e.target.value==='__new__'?add():pick(e.target.value)}>
      <option value="">{empty}</option>
      {value&&!current&&<option value={value}>{text}</option>}
      {options.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      {add&&<option value="__new__">＋ 新建{label}</option>}
    </select><ChevronDown size={15}/>
  </label>;
  return <>
    <button type="button" className="yb-jp-control" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
      onClick={()=>{setQuery('');setOpen(true)}}>
      <span>{label}</span><b>{text}</b><ChevronDown size={15}/>
    </button>
    {open&&<PickerSheet title={'选择'+label} close={()=>setOpen(false)}>
      <div className="yb-jp-parent">{parent}</div>
      {options.length>6&&<input className="yb-jp-search" type="search" placeholder={'搜索'+label} aria-label={'搜索'+label}
        value={query} onChange={e=>setQuery(e.target.value)} />}
      <div className="yb-jp-list">
        {!query&&<button type="button" aria-pressed={!value} onClick={()=>pick('')}>{empty}{!value&&<Check size={18}/>}</button>}
        {matches.map(item=><button key={item.id} type="button" aria-pressed={item.id===value}
          onClick={()=>pick(item.id)}>{item.name}{item.id===value&&<Check size={18}/>}</button>)}
        {query&&!matches.length&&<p>没有匹配的{label}</p>}
      </div>
      {add&&<button type="button" className="yb-jp-add" onClick={()=>{setOpen(false);add()}}>＋ 新建{label}</button>}
    </PickerSheet>}
  </>;
}

export function ChapterUnitSelects({ course, chapterId, unitId, onChange, disabled, add }) {
  if (!course) return null;
  const chapters = course.chapters || [];
  const chapter = chapters.find(item=>item.id===chapterId);
  return <div className="yb-jp-pair">
    <TopicPicker label="章节" parent={course.name} options={chapters} value={chapterId} empty="不选章节"
      disabled={disabled} select={id=>onChange(id,'')} add={add&&(()=>add(1))}/>
    <TopicPicker label="单元" parent={chapter?.name} options={chapter?.units||[]} value={unitId}
      empty={chapter?'整章':'先选章节'} disabled={disabled||!chapter} select={id=>onChange(chapterId,id)} add={add&&(()=>add(2))}/>
  </div>;
}
