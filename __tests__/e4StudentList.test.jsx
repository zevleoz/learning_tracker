import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import E4StudentListPage from '../src/pages/e4/E4StudentListPage.jsx';
import { listE4Students, listLatestReportDates, setE4StudentArchived } from '../src/lib/e4Store.js';

jest.mock('../src/lib/e4Store.js', () => ({
  listE4Students: jest.fn(),
  listLatestReportDates: jest.fn(),
  setE4StudentArchived: jest.fn(),
}));
jest.mock('../src/lib/useAuth.js', () => ({
  useAuth: () => ({ profile: { id: 'mentor-1' } }),
}));

const student = { id: 's-1', display_name: '陈思远', advisor_id: 'mentor-1', grade: 'G9' };

function renderRoster() {
  render(
    <MemoryRouter initialEntries={['/e4/students']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/e4/students" element={<E4StudentListPage />} />
        <Route path="/e4/students/:studentId" element={<h1>学生档案</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
  listE4Students.mockResolvedValue([student]);
  listLatestReportDates.mockResolvedValue({});
});

it('keeps the table row semantic and opens the profile using the name link', async () => {
  renderRoster();
  const link = await screen.findByRole('link', { name: student.display_name });
  const row = link.closest('tr');
  const archive = within(row).getByRole('button', { name: `归档 ${student.display_name}` });

  expect(row).not.toHaveAttribute('tabindex');
  expect(row).not.toHaveAttribute('role');
  expect(link).toHaveAttribute('href', '/e4/students/s-1');
  archive.focus();
  fireEvent.keyDown(archive, { key: 'Enter' });
  expect(screen.queryByRole('heading', { name: '学生档案' })).toBeNull();
  fireEvent.click(link);
  expect(await screen.findByRole('heading', { name: '学生档案' })).toBeInTheDocument();
  expect(setE4StudentArchived).not.toHaveBeenCalled();
});

it('confirms archive independently and lets the mentor restore the student', async () => {
  let archived = false;
  setE4StudentArchived.mockImplementation(async (_, next) => { archived = next; });
  listE4Students.mockImplementation(async () => [archived ? { ...student, archived_at: '2026-12-01' } : student]);
  renderRoster();
  const dialog = screen.getByRole('dialog', { hidden: true });
  // JSDOM does not implement the native dialog methods.
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => {
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close'));
  };

  const archive = await screen.findByRole('button', { name: `归档 ${student.display_name}` });
  fireEvent.click(archive);
  expect(dialog).toHaveAccessibleName(`归档${student.display_name}？`);
  const cancel = within(dialog).getByRole('button', { name: '取消' });
  expect(cancel).toHaveFocus();
  fireEvent.click(cancel);
  expect(setE4StudentArchived).not.toHaveBeenCalled();

  fireEvent.click(archive);
  fireEvent.click(within(dialog).getByRole('button', { name: '归档' }));
  fireEvent.click(await screen.findByRole('button', { name: '已归档 1 位学生' }));
  expect(screen.getByRole('link', { name: student.display_name })).toHaveClass('e4-archived-name');
  expect(setE4StudentArchived).toHaveBeenCalledWith(student.id, true);
  fireEvent.click(screen.getByRole('button', { name: '恢复' }));
  expect(await screen.findByRole('button', { name: `归档 ${student.display_name}` })).toBeInTheDocument();
  expect(setE4StudentArchived).toHaveBeenLastCalledWith(student.id, false);
});
