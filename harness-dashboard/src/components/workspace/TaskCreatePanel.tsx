/**
 * TaskCreatePanel — 完整三层交互：Tab → 技能领域 → 场景提示词
 * 加号菜单：多级悬停子菜单、模式选择、专家选择、技能选择
 */

import { useState, useRef, useEffect } from 'react'
import {
  FileText, DollarSign, BarChart3, Search, Video, Presentation,
  BookOpen, Code, Terminal, Database, Palette, Lightbulb, Users, Image, Mail, FileSignature,
  Plane, Calendar, Stamp,
  Clock, Mic, ChevronDown, ChevronRight, ChevronLeft, X, FolderOpen, Flame,
  Upload, Sparkles, Plus,
} from 'lucide-react'
import { SKILL_CONFIG } from './skillConfig'
import { useSkills, MAX_SKILLS_PER_SEND } from '@/hooks/useSkills'
import { useExpertPacks, expertPackMeta } from '@/hooks/useExpertPacks'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { useChatStore } from '@/stores/chatStore'
import { useSceneStore } from '@/stores/sceneStore'
import CreateWorkspaceModal from './CreateWorkspaceModal'

const iconMap: Record<string, typeof FileText> = {
  FileText, DollarSign, BarChart3, Search, Video, Presentation,
  BookOpen, Code, Terminal, Database, Palette, Lightbulb, Users, Image, Mail, FileSignature,
  Plane, Calendar, Stamp,
  Clock,
}

type ModeType = 'default' | 'plan' | 'ask'

const MODE_CONFIG: Record<ModeType, { label: string; sub: string; desc: string }> = {
  default: { label: '默认', sub: 'Default', desc: '当前为默认模式，可高效执行并完成任务。' },
  plan: { label: '计划', sub: 'Plan', desc: '当前为计划模式，将先规划任务，等你确认后再执行。' },
  ask: { label: '仅问答', sub: 'Ask', desc: '当前为问答模式，适合问问题，找思路，无法做执行。' },
}

/** 自定义 Toggle Switch */
function ToggleSwitch({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onChange() }}
      className={`relative w-10 h-5 rounded-full transition-colors duration-200 flex-shrink-0 ${
        checked ? 'bg-emerald-400' : 'bg-gray-300'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

export default function TaskCreatePanel() {
  const [activeTab, setActiveTab] = useState('office')
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(true)

  // 加号菜单
  const [showPlusMenu, setShowPlusMenu] = useState(false)
  const plusMenuRef = useRef<HTMLDivElement>(null)
  const [hoveredMenu, setHoveredMenu] = useState<string | null>(null)

  // 技能搜索
  const [skillSearch, setSkillSearch] = useState('')

  // 模式 & 专家 & 技能
  const [mode, setMode] = useState<ModeType>('default')
  const [selectedExpert, setSelectedExpert] = useState<string | null>(null)
  // 技能多选（最多 MAX_SKILLS_PER_SEND 个）
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])

  // 实时技能列表（后端转发 Gateway skills.status）
  const { skills: skillList, loading: skillLoading, reload: reloadSkills } = useSkills()

  // 真实专家团包（/api/workbench/experts：test-case-designer / api-test-squad）
  const { packs: expertPacks, loading: expertLoading } = useExpertPacks()

  // 底部工具栏直接显示的 专家/技能 下拉（需求4）
  const [showExpertMenu, setShowExpertMenu] = useState(false)
  const [showSkillMenu, setShowSkillMenu] = useState(false)
  const expertMenuRef = useRef<HTMLDivElement>(null)
  const skillMenuRef = useRef<HTMLDivElement>(null)

  // 点击外部关闭专家/技能下拉
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (expertMenuRef.current && !expertMenuRef.current.contains(e.target as Node)) {
        setShowExpertMenu(false)
      }
      if (skillMenuRef.current && !skillMenuRef.current.contains(e.target as Node)) {
        setShowSkillMenu(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // 工作空间 - 使用全局 store
  const { workspaces, selectedWorkspaceId, createWorkspace, selectWorkspace } = useWorkspaceStore()
  const { sendMessage: chatSend, switchSession, sendModeCommand } = useChatStore()
  const setScene = useSceneStore((s) => s.setScene)
  const taskPrefill = useSceneStore((s) => s.taskPrefill)
  const setTaskPrefill = useSceneStore((s) => s.setTaskPrefill)

  // 批次4: 发送时无工作空间 → 弹创建空间框（暂存待发送文本）
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [pendingSend, setPendingSend] = useState('')

  /**
   * 批次4 需求1/2: 发送入口
   * - 已选工作空间 → 直接跳转该空间历史对话框并发送（sessionKey 一一对应）
   * - 未选工作空间 → 弹出创建空间弹框，创建后生成新会话并发送
   */
  /** 切换技能选中状态（多选，最多 MAX_SKILLS_PER_SEND 个） */
  const toggleSkill = (key: string) => {
    setSelectedSkills(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key)
      if (prev.length >= MAX_SKILLS_PER_SEND) return prev
      return [...prev, key]
    })
  }

  const handleSubmitSend = async () => {
    const text = input.trim()
    if (!text) return
    const skillKeys = selectedSkills
    if (!selectedWorkspaceId) {
      setPendingSend(text)
      setShowCreateModal(true)
      return
    }
    // 跳到空间历史对话框并发送
    switchSession(selectedWorkspaceId)
    await chatSend(text, { skills: skillKeys, expertPack: selectedExpert || undefined, expertMode: selectedExpertObj ? expertPackMeta(selectedExpertObj).defaultMode : undefined })
    setInput('')
    setScene('chat')
  }

  // 创建空间成功 → 选中 + 切换到新会话 + 发送暂存消息
  const handleCreateAndSend = async (name: string) => {
    const ws = await createWorkspace(name)
    if (ws) {
      selectWorkspace(ws.id)
      switchSession(ws.id)
      if (pendingSend) {
        await chatSend(pendingSend, { skills: selectedSkills, expertPack: selectedExpert || undefined, expertMode: selectedExpertObj ? expertPackMeta(selectedExpertObj).defaultMode : undefined })
        setPendingSend('')
      }
      setInput('')
      setShowCreateModal(false)
      setScene('chat')
    }
  }

  const config = SKILL_CONFIG[activeTab]
  const domains = config?.domains ?? []
  const currentDomain = domains.find(d => d.label === selectedDomain)

  const filteredSkills = skillList.filter(s =>
    s.name.toLowerCase().includes(skillSearch.toLowerCase()) ||
    s.desc.toLowerCase().includes(skillSearch.toLowerCase())
  )

  const handleTabClick = (tabId: string) => {
    setActiveTab(tabId)
    setSelectedDomain(null)
    setInput('')
    setShowPlusMenu(false)
    setHoveredMenu(null)
    setTimeout(() => updateScrollState(), 50)
  }

  const handleDomainClick = (label: string) => {
    setSelectedDomain(label)
    setTimeout(() => updateScrollState(), 50)
  }

  const removeDomain = () => {
    setSelectedDomain(null)
    setTimeout(() => updateScrollState(), 50)
  }

  const updateScrollState = () => {
    const el = scrollRef.current
    if (!el) return
    const { scrollLeft, scrollWidth, clientWidth } = el
    setCanScrollLeft(scrollLeft > 1)
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 1)
  }

  // 欢迎页快捷卡片带入的预选（tab / domain），应用后即清空
  useEffect(() => {
    if (!taskPrefill) return
    if (taskPrefill.tab && SKILL_CONFIG[taskPrefill.tab]) {
      setActiveTab(taskPrefill.tab)
    }
    if (taskPrefill.domain) {
      setSelectedDomain(taskPrefill.domain)
    }
    setTaskPrefill(null)
  }, [taskPrefill, setTaskPrefill])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    updateScrollState()
    el.addEventListener('scroll', updateScrollState, { passive: true })
    window.addEventListener('resize', updateScrollState)
    return () => {
      el.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('resize', updateScrollState)
    }
  }, [selectedDomain, activeTab])

  // 点击空白处收起加号菜单
  useEffect(() => {
    if (!showPlusMenu) return
    const handleClickOutside = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setShowPlusMenu(false)
        setHoveredMenu(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [showPlusMenu])

  const handleSceneClick = (prompt: string) => {
    setInput(prompt)
    setShowPlusMenu(false)
    setHoveredMenu(null)
  }

  const scrollLeft = () => {
    if (scrollRef.current) scrollRef.current.scrollBy({ left: -120, behavior: 'smooth' })
  }
  const scrollRight = () => {
    if (scrollRef.current) scrollRef.current.scrollBy({ left: 120, behavior: 'smooth' })
  }

  // 模式切换（互斥）— 2026-09-29 方案A：真实切换 OpenClaw 会话模式（注入 /mode 命令）
  const handleModeChange = (target: ModeType) => {
    if (target === 'plan') {
      const next = mode === 'plan' ? 'default' : 'plan'
      setMode(next)
      if (next === 'plan') sendModeCommand('plan')
    } else if (target === 'ask') {
      const next = mode === 'ask' ? 'default' : 'ask'
      setMode(next)
      if (next === 'ask') sendModeCommand('qa')
    }
  }

  const currentMode = MODE_CONFIG[mode]
  const selectedExpertObj = expertPacks.find(p => p.name === selectedExpert)
  const selectedSkillObjs = skillList.filter(s => selectedSkills.includes(s.skillKey))
  const isSkillFull = selectedSkills.length >= MAX_SKILLS_PER_SEND

  return (
    <div className="h-full flex flex-col bg-[var(--ui-canvas)]">
      <div className="flex-1 flex flex-col items-center justify-center min-h-0 overflow-y-auto px-6 py-8">
        <div className="w-full max-w-[880px]">
          {/* 标题 */}
          <h1 className="text-[28px] font-bold tracking-tight text-gray-900 text-center mb-4">欢迎你，我的帅哥主人</h1>
          <p className="text-[16px] text-gray-500 text-center mb-10">我可以帮你做任何事</p>

          {/* Tab 栏 */}
          <div className="flex items-center justify-center mb-10 relative">
            <div className="inline-flex items-center bg-gray-100 rounded-full p-1">
              {Object.entries(SKILL_CONFIG).map(([key, cfg]) => (
                <button
                  key={key}
                  onClick={() => handleTabClick(key)}
                  className={`flex items-center gap-1.5 px-5 py-2.5 rounded-full text-[15px] transition-all ${
                    activeTab === key
                      ? 'bg-[#2f3542] text-white'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {activeTab === key ? (
                    <Flame className="w-3.5 h-3.5" />
                  ) : (
                    <Clock className="w-3.5 h-3.5" />
                  )}
                  <span>{cfg.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 技能领域 / 场景提示词 区域 */}
          <div className="mb-10">
            {!selectedDomain ? (
              <div className="flex items-center gap-2">
                {canScrollLeft && (
                  <button
                    onClick={scrollLeft}
                    className="flex items-center justify-center w-9 h-9 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-gray-600 flex-shrink-0 shadow-sm"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <div
                  ref={scrollRef}
                  className="flex items-center gap-3 overflow-x-auto scrollbar-none"
                  style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                >
                  {domains.map((domain) => {
                    const Icon = iconMap[domain.icon] || FileText
                    return (
                      <button
                        key={domain.label}
                        onClick={() => handleDomainClick(domain.label)}
                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white border border-gray-200 text-[14px] text-gray-600 hover:border-gray-400 hover:shadow-sm transition-all flex-shrink-0"
                      >
                        <Icon className="w-4 h-4" />
                        <span>{domain.label}</span>
                      </button>
                    )
                  })}
                </div>
                {canScrollRight && (
                  <button
                    onClick={scrollRight}
                    className="flex items-center justify-center w-9 h-9 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-gray-600 flex-shrink-0 shadow-sm"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {canScrollLeft && (
                  <button
                    onClick={scrollLeft}
                    className="flex items-center justify-center w-9 h-9 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-gray-600 flex-shrink-0 shadow-sm"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <div
                  ref={scrollRef}
                  className="flex items-center gap-3 overflow-x-auto scrollbar-none"
                  style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                >
                  {currentDomain?.scenes.map((scene) => (
                    <button
                      key={scene.label}
                      onClick={() => handleSceneClick(scene.prompt)}
                      className="flex items-center gap-1 px-4 py-2.5 rounded-full bg-white border border-gray-200 text-[14px] text-gray-600 hover:border-indigo-400 hover:text-indigo-600 hover:shadow-sm transition-all flex-shrink-0"
                    >
                      <span>{scene.label}</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  ))}
                </div>
                {canScrollRight && (
                  <button
                    onClick={scrollRight}
                    className="flex items-center justify-center w-9 h-9 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-gray-600 flex-shrink-0 shadow-sm"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 输入卡片 */}
          <div className="bg-white rounded-xl border border-[#ececec] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            {/* 已选技能领域 tag */}
            {selectedDomain && (
              <div className="flex items-center gap-2 px-4 pt-3 pb-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gray-800 text-white text-[13px]">
                  <FolderOpen className="w-3 h-3" />
                  <span>{selectedDomain}</span>
                  <button onClick={removeDomain} className="ml-1 hover:bg-gray-700 rounded p-0.5">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              </div>
            )}

            <div className="p-5">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="今天帮你做些什么？@引用对话文件，/调用技能与指令"
                className="w-full bg-transparent text-gray-700 text-[15px] leading-relaxed placeholder-gray-400 outline-none resize-none min-h-[112px]"
                
              />

              {/* 底部工具栏 */}
              <div className="flex items-center justify-between pt-2 relative">
                <div className="flex items-center gap-2 flex-wrap">
                  {/* 加号菜单容器 */}
                  <div className="relative" ref={plusMenuRef}>
                    <button
                      onClick={() => {
                        setShowPlusMenu(!showPlusMenu)
                        if (showPlusMenu) setHoveredMenu(null)
                      }}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                        showPlusMenu
                          ? 'border-gray-400 text-gray-700 bg-gray-50'
                          : 'border-gray-200 text-gray-400 hover:text-gray-600'
                      }`}
                    >
                      <span className="text-[16px]">+</span>
                    </button>

                    {showPlusMenu && (
                      <div className="absolute bottom-full left-0 mb-2 w-52 bg-white rounded-xl border border-gray-200 shadow-lg py-1 z-50"
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        {/* 添加文件 */}
                        <div
                          className="relative"
                          onMouseEnter={() => setHoveredMenu('file')}
                        >
                          <button className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors">
                            <FileText className="w-4 h-4 text-gray-500" />
                            <span>添加文件</span>
                            <ChevronRight className="w-3 h-3 text-gray-300 ml-auto" />
                          </button>
                          {hoveredMenu === 'file' && (
                            <div className="absolute left-full top-0 ml-1 w-44 bg-white rounded-xl border border-gray-200 shadow-lg py-1 z-50">
                              <button className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors">
                                <Upload className="w-4 h-4 text-gray-500" />
                                <span>本地文件</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* 模式 */}
                        <div
                          className="relative"
                          onMouseEnter={() => setHoveredMenu('mode')}
                        >
                          <button className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors">
                            <Terminal className="w-4 h-4 text-gray-500" />
                            <span>模式</span>
                            <ChevronRight className="w-3 h-3 text-gray-300 ml-auto" />
                          </button>
                          {hoveredMenu === 'mode' && (
                            <div className="absolute left-full top-0 ml-1 w-64 bg-white rounded-xl border border-gray-200 shadow-lg py-3 px-3 z-50">
                              <p className="text-[13px] text-gray-500 mb-3 leading-relaxed">{currentMode.desc}</p>
                              <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-[14px] text-gray-700">
                                    计划 <span className="text-gray-400 text-[13px]">Plan</span>
                                  </span>
                                  <ToggleSwitch
                                    checked={mode === 'plan'}
                                    onChange={() => handleModeChange('plan')}
                                  />
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-[14px] text-gray-700">
                                    仅问答 <span className="text-gray-400 text-[13px]">Ask</span>
                                  </span>
                                  <ToggleSwitch
                                    checked={mode === 'ask'}
                                    onChange={() => handleModeChange('ask')}
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 专家 */}
                        <div
                          className="relative"
                          onMouseEnter={() => setHoveredMenu('expert')}
                        >
                          <button className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors">
                            <Users className="w-4 h-4 text-gray-500" />
                            <span>专家</span>
                            <ChevronRight className="w-3 h-3 text-gray-300 ml-auto" />
                          </button>
                          {hoveredMenu === 'expert' && (
                            <div className="absolute left-full top-0 ml-1 w-56 bg-white rounded-xl border border-gray-200 shadow-lg py-1 z-50">
                              {expertLoading && <div className="px-3 py-3 text-[14px] text-gray-400 text-center">加载专家团...</div>}
                              {!expertLoading && expertPacks.map((expert) => {
                                const meta = expertPackMeta(expert)
                                return (
                                <button
                                  key={expert.name}
                                  onClick={() => {
                                    setSelectedExpert(expert.name)
                                    setShowPlusMenu(false)
                                    setHoveredMenu(null)
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors"
                                >
                                  <span className="text-[16px]">{meta.emoji}</span>
                                  <span>{meta.name}</span>
                                  <span className="ml-auto text-[11px] text-gray-400">{expert.expertType === 'team' ? '团队' : '单专家'}</span>
                                </button>
                                )
                              })}
                              <div className="border-t border-gray-100 mt-1 pt-1">
                                <button className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-500 hover:bg-gray-50 transition-colors">
                                  <ChevronRight className="w-3 h-3" />
                                  <span>召唤更多专家</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 技能 */}
                        <div
                          className="relative"
                          onMouseEnter={() => setHoveredMenu('skill')}
                        >
                          <button className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors">
                            <Code className="w-4 h-4 text-gray-500" />
                            <span>技能</span>
                            <ChevronRight className="w-3 h-3 text-gray-300 ml-auto" />
                          </button>
                          {hoveredMenu === 'skill' && (
                            <div className="absolute left-full bottom-0 ml-1 w-72 bg-white rounded-xl border border-gray-200 shadow-lg py-2 z-50 flex flex-col"
                              style={{ maxHeight: 220 }}
                            >
                              {/* 搜索框 */}
                              <div className="px-3 pb-2 border-b border-gray-100 flex-shrink-0">
                                <div className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
                                  <Search className="w-4 h-4 text-gray-500" />
                                  <input
                                    type="text"
                                    value={skillSearch}
                                    onChange={(e) => setSkillSearch(e.target.value)}
                                    placeholder="搜索技能"
                                    className="bg-transparent text-[14px] text-gray-700 outline-none w-full placeholder-[var(--ui-text-muted)]"
                                  />
                                </div>
                              </div>
                              {/* 技能列表 */}
                              <div className="overflow-y-auto flex-1 py-1">
                                {skillLoading && filteredSkills.length === 0 && (
                                  <div className="px-3 py-4 text-[14px] text-gray-400 text-center">加载技能中...</div>
                                )}
                                {!skillLoading && filteredSkills.length === 0 && (
                                  <div className="px-3 py-4 text-[14px] text-gray-400 text-center">未找到匹配技能</div>
                                )}
                                {filteredSkills.map((skill) => {
                                  const isSel = selectedSkills.includes(skill.skillKey)
                                  return (
                                    <button
                                      key={skill.skillKey}
                                      onClick={() => {
                                        if (!isSel && isSkillFull) return
                                        toggleSkill(skill.skillKey)
                                        setShowPlusMenu(false)
                                        setHoveredMenu(null)
                                        setSkillSearch('')
                                      }}
                                      className="w-full text-left px-3 py-2 hover:bg-gray-50 transition-colors"
                                    >
                                      <div className="flex items-start gap-2">
                                        <Sparkles className={`w-4 h-4 mt-0.5 flex-shrink-0 ${isSel ? 'text-emerald-500' : 'text-indigo-400'}`} />
                                        <div className="min-w-0">
                                          <div className="text-[14px] text-gray-700 font-medium truncate">
                                            {skill.name}{isSel && <span className="ml-1 text-emerald-500">✓</span>}
                                          </div>
                                          <div className="text-[13px] text-gray-400 truncate">{skill.desc}</div>
                                        </div>
                                      </div>
                                    </button>
                                  )
                                })}
                              </div>
                              {/* 底部 */}
                              <div className="border-t border-gray-100 px-3 py-2 flex-shrink-0">
                                <div className="flex items-center justify-between text-[13px] text-gray-500 mb-1">
                                  <span>已选 {selectedSkills.length}/{MAX_SKILLS_PER_SEND}</span>
                                  {isSkillFull && <span className="text-amber-500">最多选 {MAX_SKILLS_PER_SEND} 个</span>}
                                </div>
                                <button onClick={() => reloadSkills()} className="w-full flex items-center gap-2 text-[14px] text-gray-500 hover:text-gray-700 transition-colors">
                                  <Terminal className="w-3.5 h-3.5" />
                                  <span>刷新技能列表</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 专家栏位（需求4：底部直接显示，选择后显示在左下角） */}
                  <div className="relative" ref={expertMenuRef}>
                    <button
                      onClick={() => {
                        setShowExpertMenu(!showExpertMenu)
                        setShowSkillMenu(false)
                        setShowPlusMenu(false)
                        setHoveredMenu(null)
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[14px] transition-colors ${
                        showExpertMenu || selectedExpert
                          ? 'bg-gray-100 text-gray-900 border border-gray-300'
                          : 'text-gray-500 hover:bg-gray-100 border border-transparent'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span className="max-w-[80px] truncate">{selectedExpertObj ? selectedExpertObj.name : '专家'}</span>
                      {selectedExpert ? (
                        <button onClick={(e) => { e.stopPropagation(); setSelectedExpert(null) }} className="hover:bg-gray-200 rounded p-0.5">
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    {showExpertMenu && (
                      <div className="absolute bottom-full left-0 mb-2 w-52 bg-white rounded-xl border border-gray-200 shadow-lg py-1 z-50">
                        {expertLoading && <div className="px-3 py-3 text-[14px] text-gray-400 text-center">加载专家团...</div>}
                        {!expertLoading && expertPacks.map((expert) => {
                          const meta = expertPackMeta(expert)
                          return (
                          <button
                            key={expert.name}
                            onClick={() => {
                              setSelectedExpert(expert.name)
                              setShowExpertMenu(false)
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-700 hover:bg-gray-50 transition-colors"
                          >
                            <span className="text-[16px]">{meta.emoji}</span>
                            <span>{meta.name}</span>
                            <span className="ml-auto text-[11px] text-gray-400">{meta.defaultMode}</span>
                          </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* 技能栏位（需求4：底部直接显示，选择后显示在左下角） */}
                  <div className="relative" ref={skillMenuRef}>
                    <button
                      onClick={() => {
                        setShowSkillMenu(!showSkillMenu)
                        setShowExpertMenu(false)
                        setShowPlusMenu(false)
                        setHoveredMenu(null)
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[14px] transition-colors ${
                        showSkillMenu || selectedSkills.length > 0
                          ? 'bg-gray-100 text-gray-900 border border-gray-300'
                          : 'text-gray-500 hover:bg-gray-100 border border-transparent'
                      }`}
                    >
                      <Code className="w-3.5 h-3.5" />
                      <span className="max-w-[80px] truncate">{selectedSkills.length > 0 ? `技能(${selectedSkills.length})` : '技能'}</span>
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showSkillMenu && (
                      <div className="absolute bottom-full left-0 mb-2 w-72 bg-white rounded-xl border border-gray-200 shadow-lg py-2 z-50 flex flex-col" style={{ maxHeight: 280 }}>
                        <div className="px-3 pb-2 border-b border-gray-100 flex-shrink-0">
                          <div className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
                            <Search className="w-4 h-4 text-gray-500" />
                            <input
                              type="text"
                              value={skillSearch}
                              onChange={(e) => setSkillSearch(e.target.value)}
                              placeholder="搜索技能"
                              className="bg-transparent text-[14px] text-gray-700 outline-none w-full placeholder-[var(--ui-text-muted)]"
                            />
                          </div>
                        </div>
                        <div className="overflow-y-auto flex-1 py-1">
                          {skillLoading && filteredSkills.length === 0 && (
                            <div className="px-3 py-4 text-[14px] text-gray-400 text-center">加载技能中...</div>
                          )}
                          {!skillLoading && filteredSkills.length === 0 && (
                            <div className="px-3 py-4 text-[14px] text-gray-400 text-center">未找到匹配技能</div>
                          )}
                          {filteredSkills.map((skill) => {
                            const isSel = selectedSkills.includes(skill.skillKey)
                            return (
                              <button
                                key={skill.skillKey}
                                onClick={() => {
                                  if (!isSel && isSkillFull) return
                                  toggleSkill(skill.skillKey)
                                  setSkillSearch('')
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-gray-50 transition-colors"
                              >
                                <div className="flex items-start gap-2">
                                  <Sparkles className={`w-4 h-4 mt-0.5 flex-shrink-0 ${isSel ? 'text-emerald-500' : 'text-indigo-400'}`} />
                                  <div className="min-w-0">
                                    <div className="text-[14px] text-gray-700 font-medium truncate">
                                      {skill.name}{isSel && <span className="ml-1 text-emerald-500">✓</span>}
                                    </div>
                                    <div className="text-[13px] text-gray-400 truncate">{skill.desc}</div>
                                  </div>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                        <div className="border-t border-gray-100 px-3 py-2 flex-shrink-0">
                          <div className="flex items-center justify-between text-[13px] text-gray-500">
                            <span>已选 {selectedSkills.length}/{MAX_SKILLS_PER_SEND}</span>
                            {isSkillFull && <span className="text-amber-500">最多选 {MAX_SKILLS_PER_SEND} 个</span>}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 已选模式标签 */}
                  {mode !== 'default' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-100 text-gray-700 text-[13px]">
                      <button
                        onClick={() => setMode('default')}
                        className="hover:bg-gray-200 rounded p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <span>{currentMode.label}</span>
                    </span>
                  )}

                  {/* 已选专家标签 */}
                  {selectedExpertObj && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-100 text-gray-700 text-[13px]">
                      <button
                        onClick={() => setSelectedExpert(null)}
                        className="hover:bg-gray-200 rounded p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <span>{expertPackMeta(selectedExpertObj).emoji}</span>
                      <span>{expertPackMeta(selectedExpertObj).name}</span>
                      <span className="text-[11px] text-gray-400">{expertPackMeta(selectedExpertObj).defaultMode}</span>
                    </span>
                  )}

                  {/* 已选技能标签（多选） */}
                  {selectedSkillObjs.map(skill => (
                    <span key={skill.skillKey} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-100 text-gray-700 text-[13px]">
                      <button
                        onClick={() => toggleSkill(skill.skillKey)}
                        className="hover:bg-gray-200 rounded p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <Sparkles className="w-3 h-3" />
                      <span className="truncate max-w-[120px]">{skill.name}</span>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button className="flex items-center gap-1 px-2 py-1 rounded-md text-[14px] text-gray-500 hover:bg-gray-100 transition-colors">
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Auto</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                  <button className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors">
                    <Mic className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleSubmitSend}
                    disabled={!input.trim()}
                    className="w-9 h-9 rounded-lg bg-gray-800 text-white flex items-center justify-center hover:bg-gray-700 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="22" y1="2" x2="11" y2="13" />
                      <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 底部选择栏 */}
          <div className="flex items-center gap-4 mt-4 px-1 relative">
            {/* 选择工作空间下拉 */}
            <WorkspaceSelector
              selectedId={selectedWorkspaceId}
              workspaces={workspaces}
              onSelect={(id) => selectWorkspace(id)}
              onCreate={async (name) => {
                const ws = await createWorkspace(name)
                if (ws) selectWorkspace(ws.id)
              }}
            />
          </div>
        </div>
      </div>

      {/* 批次4: 发送时无工作空间 → 创建空间弹框 */}
      {showCreateModal && (
        <CreateWorkspaceModal
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreateAndSend}
        />
      )}
    </div>
  )
}


/* ==================== WorkspaceSelector ==================== */

interface WorkspaceItem {
  id: string
  name: string
  sessionKey: string
  createdAt: number
  updatedAt: number
}

function WorkspaceSelector({
  selectedId,
  workspaces,
  onSelect,
  onCreate,
}: {
  selectedId: string | null
  workspaces: WorkspaceItem[]
  onSelect: (id: string) => void
  onCreate: (name: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  // 点击外部关闭
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const filtered = workspaces.filter(w =>
    w.name.toLowerCase().includes(search.toLowerCase())
  )

  const selected = workspaces.find(w => w.id === selectedId)

  return (
    <>
      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 text-[14px] text-gray-500 hover:text-gray-700 transition-colors"
        >
          <FolderOpen className="w-4 h-4" />
          <span>{selected?.name ?? '选择工作空间'}</span>
          <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div className="absolute bottom-full left-0 mb-2 w-64 bg-white rounded-xl border border-gray-200 shadow-lg z-50 flex flex-col">
            {/* 搜索框 */}
            <div className="p-3 border-b border-gray-100">
              <div className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
                <Search className="w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索工作空间"
                  className="bg-transparent text-[14px] text-gray-700 outline-none w-full placeholder-[var(--ui-text-muted)]"
                  autoFocus
                />
              </div>
            </div>

            {/* 工作空间列表 */}
            {filtered.length > 0 && (
              <div className="flex-1 overflow-y-auto scrollbar-none py-1" style={{ maxHeight: 200 }}>
                {filtered.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => {
                      onSelect(w.id)
                      setOpen(false)
                      setSearch('')
                    }}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-[14px] transition-colors ${
                      selectedId === w.id
                        ? 'bg-gray-100 text-gray-900 font-medium'
                        : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <FolderOpen className="w-4 h-4 text-gray-500 flex-shrink-0" />
                    <span className="flex-1 text-left truncate">{w.name}</span>
                    {selectedId === w.id && (
                      <span className="text-emerald-500 text-[13px]">✓</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {/* 空状态 */}
            {filtered.length === 0 && workspaces.length === 0 && (
              <div className="py-6 text-center text-[14px] text-gray-400">
                暂无工作空间
              </div>
            )}
            {filtered.length === 0 && workspaces.length > 0 && (
              <div className="py-4 text-center text-[14px] text-gray-400">
                未找到匹配的工作空间
              </div>
            )}

            {/* 新增工作空间按钮 */}
            <div className="border-t border-gray-100 p-2">
              <button
                onClick={() => {
                  setShowCreateModal(true)
                  setOpen(false)
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-[14px] text-gray-600 hover:bg-gray-50 rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4 text-gray-500" />
                <span>新增工作空间</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 新增工作空间弹框 */}
      {showCreateModal && (
        <CreateWorkspaceModal
          onClose={() => setShowCreateModal(false)}
          onCreate={async (name) => {
            await onCreate(name)
            setShowCreateModal(false)
          }}
        />
      )}
    </>
  )
}


/* ==================== WorkspaceSelector ==================== */
