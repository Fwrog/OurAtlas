import { useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '@/state/store';
import { Button, LetterSheet } from '@/ui';
import { Desk } from '@/features/home/Desk';
import { registerUnlockedCheck } from '@/features/home/opening';
import { arrivalTarget, isAccessPath } from './gateRules';
import { Sealing } from './Sealing';
import { SetupLetter } from './Setup';
import { UnlockLetter } from './Unlock';
import s from './Access.module.css';

// 首页不引入状态模块：由这里告诉它「这个标签页里解开了没有」，解开以后回到首页点信封直接回地图。
registerUnlockedCheck(() => useAppStore.getState().phase === 'unlocked');

// 设置页沿用这两个组件（改口令、连仓库）。
export { Password } from './Password';
export type { PasswordProps } from './Password';
export { Repository } from './Repository';

/**
 * 守在 /setup、/unlock 和整个外壳前面：先读库；没有库就去建册；锁着就给一张口令信纸。
 * 在这里解开（或建好）以后：从口令页、建册页来的去地图，从深链接来的回到那个深链接，
 * 都带上 state.from = 'unlock'，外壳据此在地图上播一次邮戳落下的到达动画。
 */
export function Gate() {
  const phase = useAppStore((st) => st.phase);
  const boot = useAppStore((st) => st.boot);
  const here = useLocation();
  const { pathname, search } = here;
  // 带着 state.from = 'unlock' 的那条记录已经到了：这时才把外壳挂上，它才看得到这个标记。
  const landed = (here.state as { from?: unknown } | null)?.from === 'unlock';
  const navigate = useNavigate();
  const started = useRef(false);
  // 这一次是不是在这里亲手解开的（设备记住了自动解锁的不算）。
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (phase === 'booting' && !started.current) {
      started.current = true;
      boot().catch((e: Error) => setError(e.message));
    }
  }, [boot, phase]);

  useEffect(() => {
    if (phase !== 'unlocked' || !opening) return;
    if (landed) setOpening(false);
    else navigate(arrivalTarget(pathname, search), { replace: true, state: { from: 'unlock' } });
  }, [phase, opening, landed, pathname, search, navigate]);

  if (phase === 'booting') {
    return (
      <Desk>
        {error ? (
          <LetterSheet airmail className={s.sheet}>
            <h1 className={s.title}>没能取到回忆册</h1>
            <p className={s.say}>{error}</p>
            <p className={s.say}>检查网络后重新读取；如果一直这样，看看仓库里的 vault 文件夹还在不在。</p>
            <div className={s.actions}>
              <Button variant="primary" onClick={() => location.reload()}>
                重新读取
              </Button>
            </div>
          </LetterSheet>
        ) : (
          <Sealing label="正在取信" className={s.waiting} />
        )}
      </Desk>
    );
  }
  if (phase === 'no-vault' && pathname !== '/setup') return <Navigate replace to="/setup" />;
  if (phase !== 'unlocked') {
    const props = { onStart: () => setOpening(true), onFail: () => setOpening(false) };
    return <Desk>{phase === 'no-vault' ? <SetupLetter {...props} /> : <UnlockLetter {...props} />}</Desk>;
  }
  // 刚在这里解开：等上面的 effect 带着 state 跳到目标（深链接也一样），这几帧什么也不画。
  if (opening) return null;
  if (isAccessPath(pathname)) return <Navigate replace to="/atlas" />;
  return <Outlet />;
}
