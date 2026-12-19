/**
 * 写一段（/new）和修改（/e/:id/edit）：全屏的信纸，没有抽屉、顶栏和底栏。
 */
import { useLocation, useParams } from 'react-router-dom';
import { EditLetter } from './EditLetter';
import { NewLetter } from './NewLetter';

export function Editor() {
  const { id } = useParams();
  const { search } = useLocation();
  // 换了预设（?place= ?year= ?wish=）就是另一张信纸、另一份草稿。
  return id ? <EditLetter key={id} id={id} /> : <NewLetter key={search} />;
}
