import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import WorkspaceLayout from './components/workspace/WorkspaceLayout'

function App() {
  useEffect(() => {
    const stored = localStorage.getItem('theme')
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    
    if (stored === 'dark' || (!stored && systemDark)) {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
  }, [])

  return (
    <BrowserRouter basename={(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}>
      <Routes>
        {/* 默认入口：工作空间桌面布局 */}
        <Route path="/" element={<Navigate to={`/workspace${window.location.search}`} replace />} />
        <Route path="/workspace" element={<WorkspaceLayout />} />
        
        {/* 兼容旧路由：渲染在 WorkspaceLayout 内 */}
        <Route path="/chat" element={<WorkspaceLayout />} />
        <Route path="/projects" element={<WorkspaceLayout />} />
        <Route path="/project/:name" element={<WorkspaceLayout />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App