/**
 * dsh 父页桥
 *
 * 触发节点：dashboard（iframe 子页）内空间被新建 / 删除 / 重命名成功后立即调用。
 * 作用：postMessage 给父页（dsh），父页据此重拉 `/wb/api/workbench/spaces`，
 * 保证父页侧栏的空间列表与子页同步——不做轮询。
 */
export function notifyDshSpacesChanged() {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'dsh:workspaces-changed' }, '*')
    }
  } catch {
    /* 跨域或被浏览器禁用时忽略 */
  }
}
