import { ReactNode } from 'react'
import clsx from 'clsx'
import { Sun, Moon } from 'lucide-react'
import { useTheme } from '../../hooks'

interface LayoutProps {
  projectName: string
  children: ReactNode
}

function Layout({ projectName, children }: LayoutProps) {
  const { theme, toggleTheme } = useTheme()

  return (
    <div className={clsx('min-h-screen bg-gray-50 dark:bg-slate-900 transition-colors duration-200')}>
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm shadow-sm border-b border-gray-200 dark:border-slate-700">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-purple-500 rounded-lg flex items-center justify-center shadow-sm">
              <span className="text-white font-bold text-sm">H</span>
            </div>
            <h1 className="text-lg sm:text-xl font-semibold dark:text-white truncate max-w-48 sm:max-w-none">
              {projectName}
            </h1>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Phase Badge */}
            <span className="hidden sm:inline-flex px-3 py-1.5 bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-300 text-sm font-medium rounded-full">
              Execute 阶段
            </span>
            
            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors"
              aria-label="切换主题"
            >
              {theme === 'light' ? (
                <Moon className="w-5 h-5 text-gray-600 dark:text-slate-400" />
              ) : (
                <Sun className="w-5 h-5 text-yellow-500" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto">
        {children}
      </main>

      {/* Footer */}
      <footer className="mt-8 py-6 border-t border-gray-200 dark:border-slate-700">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="text-center text-sm text-gray-500 dark:text-slate-400">
            Powered by Harness Framework • {new Date().getFullYear()}
          </p>
        </div>
      </footer>
    </div>
  )
}

export default Layout