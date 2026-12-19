/**
 * 路由表从这里取分享管理的两页（外壳按这个模块做代码分割）。实现分在同目录的各自文件里。
 *   /shares      Shares     寄出去的分享
 *   /shares/new  NewShare   寄出一份分享（预选参数 ?e= ?p= ?album= ?review= ?m=）
 */
export { Shares } from './Shares';
export { NewShare } from './NewShare';
