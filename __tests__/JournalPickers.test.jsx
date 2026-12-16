import { fireEvent, render, screen } from '@testing-library/react';
import { ChapterUnitSelects, JournalDatePicker } from '../src/components/student/JournalPickers.jsx';

const course = {name:'数学',chapters:[
  {id:'a',name:'函数',units:[{id:'u',name:'指数'}]},
  {id:'b',name:'几何',units:[]},
]};
const original = window.matchMedia;
const proto = HTMLDialogElement.prototype;
const savedShow = proto.showModal;
const savedClose = proto.close;
beforeEach(()=>{
  window.matchMedia = () => ({ matches:true, addEventListener(){}, removeEventListener(){} });
  proto.showModal = function(){this.setAttribute('open','')};
  proto.close = function(){this.removeAttribute('open')};
});
afterEach(()=>{
  window.matchMedia = original;
  proto.showModal = savedShow;
  proto.close = savedClose;
});
test('Changing chapters clears a previous unit, reselecting the current chapter keeps it',()=>{
  const change=jest.fn();
  render(<ChapterUnitSelects course={course} chapterId="a" unitId="u" onChange={change}/>);
  const button=screen.getByRole('button',{name:/章节.*函数/});
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('button',{name:'函数'}));
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('button',{name:'几何'}));
  expect(change).toHaveBeenCalledWith('b','');
});
test('The unit list is scoped to the current chapter, with whole-chapter and create actions',()=>{
  const change=jest.fn(),add=jest.fn();
  render(<ChapterUnitSelects course={course} chapterId="a" unitId="u" onChange={change} add={add}/>);
  const unit=screen.getByRole('button',{name:/单元.*指数/});
  fireEvent.click(unit);
  fireEvent.click(screen.getByRole('button',{name:'整章'}));
  expect(change).toHaveBeenCalledWith('a','');
  fireEvent.click(unit);
  fireEvent.click(screen.getByRole('button',{name:/新建单元/}));
  expect(add).toHaveBeenCalledWith(2);
});
test('Calendar can close without changing the date and select a day in a leap month',()=>{
  const change=jest.fn();
  render(<JournalDatePicker value="2024-02-17" onChange={change}/>);
  const trigger=screen.getByRole('button',{name:/2月17日/});
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button',{name:'关闭'}));
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button',{name:/2024年2月29日/}));
  expect(change).toHaveBeenCalledWith('2024-02-29');
});

test('mobile journal disables tomorrow and allows today',()=>{
  jest.useFakeTimers({now:new Date(2026,11,14,0,1)});
  try {
    const change=jest.fn();
    render(<JournalDatePicker value="2026-12-13" onChange={change}/>);
    fireEvent.click(screen.getByRole('button',{name:/12月13日/}));
    const future=screen.getByRole('button',{name:/2026年12月15日/});
    expect(future).toBeDisabled();
    fireEvent.click(future);
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'今天'}));
    expect(change).toHaveBeenCalledWith('2026-12-14');
  } finally { jest.useRealTimers(); }
});
