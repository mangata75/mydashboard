/**
 * ExpertsPanel — 专家技能面板（需求4）
 * dsh 极简风格占位面板
 */

import { Sparkles, Users, Code, ChevronRight } from 'lucide-react'

const EXPERTS = [
  { id: 'workbench', name: '工作台搭建师', desc: '快速搭建个人数字工作台', icon: '🔧' },
  { id: 'wechat', name: '微信小程序开发者', desc: '小程序开发与调试', icon: '💚' },
  { id: 'stock', name: '股票研究专家', desc: 'A股市场分析与研究', icon: '📈' },
  { id: 'video', name: '视频生成专家', desc: 'AI视频生成与编辑', icon: '🎬' },
  { id: 'design', name: '设计原型专家团', desc: 'UI设计与原型制作', icon: '🎨' },
]

export default function ExpertsPanel() {
  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="w-5 h-5 text-indigo-600" />
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--ui-text-primary)]">专家技能</h1>
        </div>
        <p className="text-[13px] text-[var(--ui-text-quaternary)] mb-8">管理你的专家和技能连接器</p>

        {/* 专家列表 */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-3">
            <Users className="w-3.5 h-3.5 text-[var(--ui-text-tertiary)]" />
            <span className="text-[13px] font-medium text-[var(--ui-text-tertiary)] tracking-wide">专家</span>
          </div>
          <div className="space-y-1">
            {EXPERTS.map((expert) => (
              <div
                key={expert.id}
                className="group flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[var(--ui-bg-subtle)] transition-colors cursor-pointer border border-transparent hover:border-[var(--ui-border)]"
              >
                <span className="text-[16px] flex-shrink-0">{expert.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-[var(--ui-text-primary)]">{expert.name}</div>
                  <div className="text-[11px] text-[var(--ui-text-quaternary)]">{expert.desc}</div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--ui-border-heavy)] group-hover:text-[var(--ui-text-quaternary)] transition-colors" />
              </div>
            ))}
          </div>
        </div>

        {/* 技能 */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Code className="w-3.5 h-3.5 text-[var(--ui-text-tertiary)]" />
            <span className="text-[13px] font-medium text-[var(--ui-text-tertiary)] tracking-wide">技能连接器</span>
          </div>
          <div className="flex items-center justify-center py-12 rounded-lg border border-dashed border-[var(--ui-border-strong)]">
            <p className="text-[13px] text-[var(--ui-text-quaternary)]">暂无连接的技能，点击 + 添加</p>
          </div>
        </div>
      </div>
    </div>
  )
}
