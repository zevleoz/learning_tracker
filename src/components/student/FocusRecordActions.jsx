import { useFocusPreference } from '../../lib/dailyPlan.js';
import { Play } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { isCurrentFocusReview } from '../../lib/focusSession.js';

export default function FocusRecordActions({ preset, userId, busy }) {
  const [focusEnabled] = useFocusPreference(userId);
  const navigate = useNavigate();
  if (!preset?.focusId) return null;
  const { focusId, focusOwner, focusMinutes, focusGaps } = preset;
  function complete(action) {
    if (busy) return;
    if (!isCurrentFocusReview(userId, focusId, focusOwner)) {
      navigate('/today', { replace: true });
      return;
    }
    if (action === 'discard' && !window.confirm('放弃本轮计时和未保存的学习记录？')) return;
    window.dispatchEvent(new CustomEvent('focus-' + action, { detail: focusId }));
    navigate('/today', { replace: true });
  }
  return <div className="yb-focus-record-actions" data-no-swipe>
    <div>
      <strong>{focusMinutes ? '已专注 ' + focusMinutes + ' 分钟' : '不足一分钟'}</strong>
      {focusEnabled && <button type="button" disabled={busy} onClick={() => complete('resume')}><Play size={14} fill="currentColor" aria-hidden="true" />返回计时</button>}
      <button type="button" disabled={busy} onClick={() => complete('discard')}>放弃本轮</button>
    </div>
    {!focusMinutes && <p>{focusEnabled ? '继续计时或手动填写起止时间。' : '请手动填写起止时间。'}</p>}
    {focusMinutes >= 1440 && <p>本轮已满一天，请分段记录。</p>}
    {focusGaps && focusMinutes > 0 && focusMinutes < 1440 && <p>结束时间按专注时长推算，不含未补记的暂停时间。</p>}
  </div>;
}
