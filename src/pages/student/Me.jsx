import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { supabase } from '../../lib/supabase.js';
import { useCached } from '../../lib/useCached.js';
import { patch, invalidate } from '../../lib/studentCache.js';
import { KEYS } from '../../lib/studentResources.js';
import {
  DEFAULT_PREFS, normalizePrefs, loadPrefs, savePrefs, isDailyForced, forcedDailyUntil, fmtMonthDay,
} from '../../lib/notifyPrefs.js';
import { useAuth } from '../../lib/useAuth.js';
import { useRecordUi, setRecordUi } from '../../lib/recordUiPref.js';
import { useFocusPreference, usePlanPreference } from '../../lib/dailyPlan.js';
import { useCoursesTab, setCoursesTab } from '../../lib/coursesTabPref.js';
import { useMediaQuery } from '../../lib/useMediaQuery.js';
import { toast } from '../../lib/toast.js';
import { logger } from '../../lib/logger.js';
import {
  getPermission, hasDeviceSubscription, isIOSNeedsInstall, isPushSupported, sendTestNotification, subscribe, syncSubscription, unsubscribe,
} from '../../lib/push.js';
import { uploadAvatar, avatarSignedUrl } from '../../lib/avatar.js';
import ProfileEditor from '../../components/ProfileEditor.jsx';
import Notifications from '../Notifications.jsx';
import { Sheet } from '../../components/student/LogSheet.jsx';
import '../../styles/student-me.css';

/* ================================================================
   我的：资料 · 导师与邀请 · 我的课程 · 提醒 · 退出登录（深浅色跟随系统，不单设入口）
   提醒设置（/me/reminders）作为同文件的命名导出 Reminders。
   ================================================================ */

// 资料 + 课程数：两个查询并行（以前是 getUser → profiles → courses 三次串行往返）
async function fetchMe(user) {
  // avatar_path 单独查：补丁（010）未执行时只让头像缺席，不影响昵称与学校
  const [profileRes, coursesRes, avatarRes] = await Promise.all([
    supabase.from('profiles').select('full_name, school_name').eq('id', user.id).maybeSingle(),
    supabase.from('courses').select('id').eq('created_by', user.id).is('deleted_at', null),
    supabase.from('profiles').select('avatar_path').eq('id', user.id).maybeSingle(),
  ]);
  const p = profileRes.data;
  const cs = coursesRes.data;
  const avatarPath = avatarRes.error ? null : avatarRes.data?.avatar_path || null;
  return {
    id: user.id,
    name: p?.full_name || user.user_metadata?.full_name || '',
    school: p?.school_name || '',
    email: user.email || '',
    courseCount: cs ? cs.length : null,
    avatarPath,
    avatarUrl: await avatarSignedUrl(avatarPath),
  };
}

const EMPTY_ME = { id: null, name: '', school: '', email: '', courseCount: null, avatarPath: null, avatarUrl: '' };

export default function Me() {
  const nav = useNavigate();
  const { user, signOut } = useAuth();
  const recordUi = useRecordUi();
  const coursesTab = useCoursesTab();
  const wideNav = useMediaQuery('(min-width: 600px)');   // 宽屏导航里「课程」始终显示，不需要这个开关
  const userId = user?.id;
  const [planEnabled, setPlanEnabled] = usePlanPreference(userId);
  const [focusEnabled, setFocusEnabled] = useFocusPreference(userId);
  const meRes = useCached(userId, KEYS.me, () => fetchMe(user));
  const me = meRes.data || EMPTY_ME;
  const courseCount = me.courseCount;
  const [editingProfile, setEditingProfile] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);

  async function handleSignOut() {
    await signOut();
    nav('/login', { replace: true });
  }

  async function handlePickAvatar(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !userId) return;
    setAvatarBusy(true);
    try {
      await uploadAvatar(userId, file, me.avatarPath);
      invalidate(userId, KEYS.me);
      toast('头像已更新');
    } catch (err) {
      logger.error('upload avatar failed:', err);
      toast('头像上传失败，请稍后再试', { kind: 'error' });
    } finally {
      setAvatarBusy(false);
    }
  }

  const initial = (me.name || '').trim().slice(0, 1) || '我';
  const pushState = getPermission();

  return (
    <div className="yb-lg mep-page">
      <header className="mep-profile">
        <label className="mep-avatar-edit" aria-label="更换头像">
          {me.avatarUrl
            ? <img className="mep-avatar lg" src={me.avatarUrl} alt="" />
            : <span className="mep-avatar lg" aria-hidden="true">{initial}</span>}
          <input type="file" accept="image/*" hidden disabled={avatarBusy} onChange={handlePickAvatar} />
        </label>
        <div className="mep-profile-t">
          <h1>{me.name || '未设置昵称'}</h1>
          <p>{[me.school, me.email].filter(Boolean).join(' · ') || ' '}</p>
        </div>
        <button type="button" className="yb-btn ghost sm" onClick={() => setEditingProfile(true)}>编辑</button>
      </header>

      <Notifications />

      <section className="mep-block" aria-label="设置">
        <ul className="mep-list">
          <li>
            <Link to="/me/courses" className="mep-li">
              <span className="mep-li-t"><b>我的课程</b></span>
              <span className="mep-li-r">{courseCount == null ? '' : `${courseCount} 门`}</span>
              <ChevronRight size={16} aria-hidden="true" className="mep-chev" />
            </Link>
          </li>
          {!wideNav && (
            <li className="mep-li static">
              <span className="mep-li-t">
                <b id="mep-courses-tab">底栏显示「课程」</b>
                <span>一键进入课程，添加课程、章节和单元。只对这台设备生效</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={coursesTab}
                aria-labelledby="mep-courses-tab"
                className={'mep-switch' + (coursesTab ? ' on' : '')}
                onClick={() => setCoursesTab(!coursesTab)}
              />
            </li>
          )}
          <li>
            <Link to="/me/reminders" className="mep-li">
              <span className="mep-li-t"><b>提醒</b></span>
              <span className="mep-li-r">{pushState === 'granted' ? '已开启' : '未开启'}</span>
              <ChevronRight size={16} aria-hidden="true" className="mep-chev" />
            </Link>
          </li>
          <li className="mep-li static">
            <span className="mep-li-t"><b id="mep-plan">显示每日计划</b><span>在「今天」页按日期写计划。计划保存在这台设备上。</span></span>
            <button type="button" role="switch" aria-checked={planEnabled} aria-labelledby="mep-plan"
              className={'mep-switch' + (planEnabled ? ' on' : '')} onClick={() => setPlanEnabled(!planEnabled)} />
          </li>
          <li className="mep-li static">
            <span className="mep-li-t">
              <b id="mep-focus">专注计时</b>
              <span id="mep-focus-info">在「今天」和每日计划中显示。关闭会暂停并保留本轮进度，仅对这台设备生效。</span>
            </span>
            <button type="button" role="switch" aria-checked={focusEnabled} aria-labelledby="mep-focus"
              aria-describedby="mep-focus-info" className={'mep-switch' + (focusEnabled ? ' on' : '')}
              onClick={() => {
                if (!setFocusEnabled(!focusEnabled)) toast('设置仅本次打开有效');
              }} />
          </li>
          <li className="mep-li static">
            <span className="mep-li-t">
              <b id="mep-classic-ui">使用旧版记录界面</b>
              <span>在「记录」页直接填写，和更新前一样。只对这台设备生效</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={recordUi === 'classic'}
              aria-labelledby="mep-classic-ui"
              className={'mep-switch' + (recordUi === 'classic' ? ' on' : '')}
              onClick={() => setRecordUi(recordUi === 'classic' ? 'new' : 'classic')}
            />
          </li>
        </ul>
      </section>

      <button type="button" className="mep-signout" onClick={() => setConfirmOut(true)}>退出登录</button>

      {editingProfile && (
        <ProfileEditor
          mode="modal"
          variant="student"
          onClose={() => setEditingProfile(false)}
          onSaved={() => invalidate(userId, KEYS.me)}
        />
      )}

      <Sheet
        open={confirmOut}
        onClose={() => setConfirmOut(false)}
        title="退出登录？"
        footer={(
          <>
            <button type="button" className="yb-btn ghost" onClick={() => setConfirmOut(false)}>取消</button>
            <button type="button" className="yb-btn" onClick={handleSignOut}>退出</button>
          </>
        )}
      >
        <p className="mep-note">退出后需要重新登录才能继续记录。</p>
      </Sheet>
    </div>
  );
}

/* ================================================================
   提醒设置（/me/reminders）
   - 授权只在学生点开关 / 「允许通知」时请求，页面加载时不请求。
   - 偏好存 profiles.notification_prefs；列还不存在（补丁未执行）时降级为只读提示。
   - 注册后的前 30 天每日提醒强制开启（显示为已开启并锁定），之后才可关闭。
   ================================================================ */
export { DEFAULT_PREFS, normalizePrefs };

export const REMINDER_ROWS = [
  { key: 'inactive_reminder', title: '几天没记录时提醒我', desc: () => '3 天没记录时提醒一次，7 天时再提醒一次', push: true },
  { key: 'daily_reminder', title: '每日提醒', desc: (p) => `${p.daily_reminder_time} · 只在当天还没记录时`, push: true, time: true },
  { key: 'invites', title: '导师邀请', desc: () => '立即', push: true },
  { key: 'email_fallback', title: '推送不可用时，用邮件提醒（仅三天没记录时一次）', desc: () => '', push: false },
];

const DENIED_COPY = {
  denied: '通知权限被拒绝了。请在浏览器或系统设置里允许一表人才发送通知，再回来开启。',
  unsupported: '这个浏览器暂不支持推送提醒。',
  'needs-install': '请先把一表人才添加到主屏幕，再从主屏幕打开后开启。',
  'no-key': '推送服务还没有配置好，请稍后再试。',
  'save-failed': '这台设备没能保存订阅，请稍后再试。',
};

export function Reminders() {
  const { user } = useAuth();
  const uid = user?.id || null;
  // 提醒偏好走缓存（与「今天」共用）：切回来立即有，后台刷新
  const prefsRes = useCached(uid, KEYS.prefs, () => loadPrefs(uid));
  const cached = prefsRes.data;
  const prefs = cached ? cached.prefs : DEFAULT_PREFS;
  const createdAt = cached ? cached.createdAt : null;
  const loaded = Boolean(cached) || Boolean(prefsRes.error);
  const [columnMissing, setColumnMissing] = useState(false);
  const available = !columnMissing && !(cached && cached.error && cached.available === false); // notification_prefs 列是否存在
  const setPrefs = (next) => patch(uid, KEYS.prefs, (v) => ({ ...(v || { createdAt: null, available: true }), prefs: next }));
  const [permission, setPermission] = useState(() => getPermission());
  const [busyKey, setBusyKey] = useState(null);
  const [problem, setProblem] = useState('');
  const [deviceSub, setDeviceSub] = useState(false);    // 这台设备是否有推送订阅
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);   // { ok, message }
  const needsInstall = isIOSNeedsInstall();
  const supported = isPushSupported();

  useEffect(() => {
    if (cached && cached.error && cached.available !== false) logger.error('load notification_prefs failed:', cached.error);
  }, [cached]);

  // 设备订阅状态随授权 / 开关变化重新读取（第一次开启、取消订阅之后）
  useEffect(() => {
    let cancelled = false;
    hasDeviceSubscription().then((v) => { if (!cancelled) setDeviceSub(Boolean(v)); }).catch(() => {});
    return () => { cancelled = true; };
  }, [permission, prefs, uid]);

  async function sendTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      // 先确认服务器上有这台设备的订阅（之前保存失败时在这里补上），再发
      const synced = await syncSubscription();
      if (!synced.ok && synced.reason === 'save-failed') {
        setTestResult({ ok: false, message: `这台设备的订阅没能保存到服务器${synced.detail ? `：${synced.detail}` : ''}` });
        return;
      }
      setTestResult(await sendTestNotification());
    } catch {
      setTestResult({ ok: false, message: '没能发送，请稍后再试' });
    } finally {
      setTesting(false);
    }
  }

  const granted = permission === 'granted';
  const forced = isDailyForced(createdAt);
  const forcedUntil = forcedDailyUntil(createdAt);
  const isLocked = (row) => row.key === 'daily_reminder' && forced;
  // 推送类开关：没有授权时一律显示为关（服务端没有订阅就发不出去）；强制期内的每日提醒始终显示为开并锁定
  const isOn = (row) => (row.push ? isLocked(row) || (granted && prefs[row.key]) : Boolean(prefs[row.key]));
  const blocked = needsInstall || permission === 'denied' || (!supported && !needsInstall);

  async function persist(next) {
    const res = await savePrefs(uid, next);
    if (!res.ok) {
      if (res.missingColumn) setColumnMissing(true);
      else logger.error('save notification_prefs failed');
      return false;
    }
    return true;
  }

  async function requestPermission() {
    const res = await subscribe(uid);
    setPermission(getPermission());
    if (!res.ok) {
      const base = DENIED_COPY[res.reason] || '没能开启提醒，请稍后再试。';
      setProblem(res.reason === 'save-failed' && res.detail ? `${base}（${res.detail}）` : base);
    }
    return res.ok;
  }

  async function toggle(row) {
    if (!uid || busyKey || !available || isLocked(row)) return;
    const turningOn = !isOn(row);
    setBusyKey(row.key);
    setProblem('');
    try {
      // 第一次打开推送类开关时才请求授权并订阅
      if (turningOn && row.push && !granted && !(await requestPermission())) return;
      const next = { ...prefs, [row.key]: turningOn };
      const ok = await persist(next);
      if (!ok) {
        toast('保存失败，请稍后再试', { kind: 'error' });
        return;
      }
      setPrefs(next);
      // 推送类开关全部关掉后，取消这台设备的订阅（强制期内的每日提醒仍算开着）
      const anyPush = REMINDER_ROWS.some((r) => r.push && (next[r.key] || isLocked(r)));
      if (row.push && !turningOn && !anyPush) await unsubscribe();
    } catch (err) {
      logger.error('toggle reminder failed:', err);
      toast('保存失败，请稍后再试', { kind: 'error' });
    } finally {
      setBusyKey(null);
    }
  }

  async function allowNotifications() {
    if (!uid || busyKey) return;
    setBusyKey('allow');
    setProblem('');
    try {
      await requestPermission();
    } finally {
      setBusyKey(null);
    }
  }

  async function changeTime(value) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value) || !available || !uid) return;
    const prev = prefs;
    const next = { ...prefs, daily_reminder_time: value };
    setPrefs(next);
    const ok = await persist(next);
    if (!ok) {
      setPrefs(prev);
      toast('保存失败，请稍后再试', { kind: 'error' });
    }
  }

  return (
    <div className="yb-lg mep-page">
      <header className="mep-sub">
        <Link to="/me" className="mep-back">我的</Link>
        <h1>提醒</h1>
      </header>

      {needsInstall && (
        <section className="mep-card warm" aria-label="添加到主屏幕">
          <b>iPhone 需要先添加到主屏幕</b>
          <p className="mep-note">在 Safari 标签页里收不到提醒。添加后从主屏幕打开一表人才，再回到这里开启。</p>
          <ol className="mep-steps">
            <li>点 Safari 底部的 <b>分享</b></li>
            <li>选 <b>添加到主屏幕</b></li>
            <li>从主屏幕图标打开</li>
          </ol>
        </section>
      )}

      {!needsInstall && permission === 'denied' && (
        <p className="mep-note warn">{DENIED_COPY.denied}</p>
      )}
      {!needsInstall && !supported && permission !== 'denied' && (
        <p className="mep-note">{DENIED_COPY.unsupported}</p>
      )}
      {loaded && !available && (
        <p className="mep-note">提醒设置还在准备中，暂时无法修改。</p>
      )}
      {problem && <p className="mep-note warn" role="alert">{problem}</p>}

      <section className="mep-block" aria-label="提醒类型">
        <ul className="mep-list">
          {REMINDER_ROWS.map((row) => {
            const on = isOn(row);
            const locked = isLocked(row);
            const disabled = !loaded || !available || locked || busyKey === row.key || (row.push && blocked && !on);
            return (
              <li key={row.key} className="mep-li static">
                <span className="mep-li-t">
                  <b id={`rem-${row.key}`}>{row.title}</b>
                  {row.desc(prefs) && <span>{row.desc(prefs)}</span>}
                  {locked && forcedUntil && (
                    <span className="mep-lock-note">注册后第一个月会每天提醒，{fmtMonthDay(forcedUntil)} 之后可以关闭</span>
                  )}
                  {locked && !granted && !blocked && (
                    <button
                      type="button"
                      className="yb-btn ghost sm"
                      disabled={!loaded || busyKey === 'allow'}
                      onClick={allowNotifications}
                    >
                      允许通知
                    </button>
                  )}
                  {row.time && on && (
                    <label className="mep-time">
                      提醒时间
                      <input
                        type="time"
                        className="yb-input"
                        value={prefs.daily_reminder_time}
                        onChange={(e) => changeTime(e.target.value)}
                        aria-label="每日提醒时间"
                      />
                    </label>
                  )}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-labelledby={`rem-${row.key}`}
                  className={'mep-switch' + (on ? ' on' : '') + (locked ? ' locked' : '')}
                  disabled={disabled}
                  onClick={() => toggle(row)}
                />
              </li>
            );
          })}
        </ul>
      </section>

      {deviceSub && (
        <div className="mep-test">
          <button type="button" className="yb-btn ghost sm" disabled={testing || !loaded} onClick={sendTest}>
            {testing ? '发送中…' : '发送测试通知'}
          </button>
          {testResult && (
            <p className={'mep-note' + (testResult.ok ? '' : ' warn')} role="status">{testResult.message}</p>
          )}
        </div>
      )}

      <p className="mep-note mep-center">每天最多一条提醒（导师邀请除外），22:30–07:00 不打扰；几天没记录时只在第 3 天和第 7 天各提醒一次，记录一次后重新计算。</p>
    </div>
  );
}
