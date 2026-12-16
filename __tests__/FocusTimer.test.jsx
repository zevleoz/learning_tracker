import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Layout from '../src/components/Layout.jsx';
import DailyPlan from '../src/components/student/DailyPlan.jsx';
import Learning from '../src/pages/Learning.jsx';
import { clearAllCaches } from '../src/lib/studentCache.js';
import { supabase } from '../src/__mocks__/supabase';
import { setAuthUser, setAuthProfile } from '../src/__mocks__/useAuth';
import { emptyFocusSession, focusElapsed, interruptFocus, focusRecordPreset, formatFocusClock } from '../src/lib/focusSession.js';

test('elapsed time excludes background gaps and a frozen page stops at the last heartbeat', () => {
  const session = {...emptyFocusSession(), phase:'focus', segmentAt:1000, lastSeenAt:61000, workMs:3000};
  expect(focusElapsed(interruptFocus(session,63000),100000)).toBe(65000);
  expect(focusElapsed(interruptFocus(session,100000),200000)).toBe(63000);
  expect(formatFocusClock(102*60000+56000)).toBe('102:56');
});

test('a short round never proposes a 24-hour entry, and a midnight crossing keeps the start date', () => {
  const session = {...emptyFocusSession(),startedAt:new Date(2026,10,30,23,55).getTime(),workMs:59000};
  expect(focusRecordPreset(session).endStr).toBe('');
  expect(focusRecordPreset({...session,workMs:15*60000})).toMatchObject({
    dateStr:'2026-11-30',startStr:'23:55',endStr:'00:10',focusMinutes:15,
  });
});

const proto = HTMLDialogElement.prototype;
const original = { showModal:proto.showModal, close:proto.close };
beforeEach(() => {
  clearAllCaches();
  localStorage.clear();
  supabase.__resetMocks();
  setAuthUser({id:'focus-user'});
  setAuthProfile({id:'focus-user',role:1});
  for (const table of ['learning_sessions','user_learning_forms','teacher_student_connections']) supabase.__setTableData(table,[]);
  supabase.__setTableData('courses',['数学','英语'].map(name=>({
    id:name,name,course_type:1,created_by:'focus-user',deleted_at:null,chapters:[],
  })));
  localStorage.setItem('yb.plan.items.focus-user.2026-12-13', JSON.stringify([{id:'p',text:'英语阅读',done:false}]));
  proto.showModal = function(){this.setAttribute('open','')};
  proto.close = function(){this.removeAttribute('open')};
});
afterEach(()=>{
  Object.assign(proto,original);
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
});

function shell(){
  return render(<MemoryRouter initialEntries={['/today']}><Routes>
    <Route element={<Layout/>}>
      <Route path="/today" element={<><div id="student-focus-slot"/><DailyPlan userId="focus-user" today="2026-12-13"/></>}/>
      <Route path="/records" element={<Learning/>}/>
    </Route>
  </Routes></MemoryRouter>);
}
async function click(name){
  fireEvent.click(await screen.findByRole('button',{name}));
}

test('plan → focus → normal review → one confirmed study record with plan notes',async()=>{
  jest.useFakeTimers({now:new Date(2026,11,13,16,0)});
  shell();
  await click('开始专注：英语阅读');
  await screen.findByRole('button',{name:'结束本次'});
  act(()=>jest.advanceTimersByTime(64000));
  await click('结束本次');
  await screen.findByRole('button',{name:'返回计时'});
  expect(await screen.findByDisplayValue('英语阅读')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'英语',pressed:true})).toBeInTheDocument();
  await click('自主预习');
  await click(/^保存记录/);
  const inserts=()=>supabase.__getCallHistory().filter(x=>x.table==='learning_sessions'&&x.method==='insert');
  await waitFor(()=>expect(inserts()).toHaveLength(1));
  expect(inserts()[0].args).toMatchObject({course_id:'英语',category:1,form:'自主预习',notes:'英语阅读',duration_minutes:1});
});

test('returning from a short round resumes without recording it',async()=>{
  shell();
  await click('开始专注');
  await click('结束本次');
  await click('返回计时');
  await screen.findByRole('button',{name:'结束本次'});
  expect(supabase.__getCallHistory().some(x=>x.table==='learning_sessions'&&x.method==='insert')).toBe(false);
});

test('background time is excluded until explicitly added and rest time stays separate',async()=>{
  jest.useFakeTimers({now:new Date(2026,11,13,16,0)});
  const hidden = jest.spyOn(document,'hidden','get').mockReturnValue(false);
  shell();
  await click('开始专注');
  act(()=>jest.advanceTimersByTime(30000));
  hidden.mockReturnValue(true);
  fireEvent(document,new Event('visibilitychange'));
  act(()=>jest.advanceTimersByTime(125000));
  hidden.mockReturnValue(false);
  fireEvent(document,new Event('visibilitychange'));
  expect(document.querySelector('.yb-focus-digits')).toHaveTextContent('00:30');
  act(()=>jest.advanceTimersByTime(65000));
  await click('补记离开时间');
  expect(screen.getByRole('spinbutton')).toHaveAttribute('max','2');
  fireEvent.change(screen.getByRole('spinbutton'),{target:{value:'1'}});
  await click('确认并继续');
  await click('歇一会儿');
  act(()=>jest.advanceTimersByTime(90000));
  await click('继续专注');
  expect(document.querySelector('.yb-focus-digits')).toHaveTextContent('01:30');
});

test('another tab claiming the review blocks a stale save',async()=>{
  shell();
  await click('开始专注');
  await click('结束本次');
  await screen.findByRole('button',{name:'返回计时'});
  const key='yb-focus-session-v1:focus-user';
  const session=JSON.parse(localStorage.getItem(key));
  localStorage.setItem(key,JSON.stringify({...session,owner:'another-tab'}));
  await click('自主预习');
  await click(/^保存记录/);
  expect(await screen.findByText(/本轮状态已更新/)).toBeInTheDocument();
  expect(supabase.__getCallHistory().some(x=>x.table==='learning_sessions'&&x.method==='insert')).toBe(false);
});

test('dim mode keeps the wake lock and elapsed time, then releases on rest', async () => {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
  const release = jest.fn(async () => {});
  const request = jest.fn(async () => ({ release, addEventListener: jest.fn() }));
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  try {
    jest.useFakeTimers();
    shell();
    await click('开始专注：英语阅读');
    await screen.findByText('屏幕常亮 · 已开');
    await click('暗屏');
    act(() => { jest.advanceTimersByTime(5000); });
    expect(screen.getByRole('button', { name: '退出暗屏' })).toHaveTextContent('00:05');
    expect(document.querySelector('.yb-focus-vine')).toBeNull();
    expect(release).not.toHaveBeenCalled();
    await click('退出暗屏');
    expect(request).toHaveBeenCalledTimes(1);
    await click('歇一会儿');
    expect(release).toHaveBeenCalledTimes(1);
  } finally {
    if (previous) Object.defineProperty(navigator, 'wakeLock', previous);
    else delete navigator.wakeLock;
  }
});

test('disabling focus hides both launchers and preserves only elapsed study time', async () => {
  jest.useFakeTimers();
  shell();
  await click('开始专注：英语阅读');
  act(() => jest.advanceTimersByTime(65000));
  const key = 'yb.focus.enabled.focus-user';
  function preference(value) {
    localStorage.setItem(key, value);
    fireEvent(window, new StorageEvent('storage', { key, newValue: value }));
  }
  preference('off');
  expect(screen.queryByRole('dialog', {name:'专注'})).toBeNull();
  expect(screen.queryByRole('button', {name:/专注|继续本轮/})).toBeNull();
  expect(screen.getByDisplayValue('英语阅读')).toBeInTheDocument();
  fireEvent(window, new CustomEvent('focus-plan', {detail:'英语阅读'}));
  act(() => jest.advanceTimersByTime(180000));
  preference('on');
  await click('继续本轮');
  expect(screen.queryByRole('button', {name:'补记离开时间'})).toBeNull();
  await click('继续计时');
  expect(document.querySelector('.yb-focus-digits')).toHaveTextContent('01:05');
});
