import { useState } from 'react'
import clsx from 'clsx'
import type { Stage, StageType } from '../../types/harness'

interface FlowDiagramProps {
  stages: Stage[]
  currentStage: StageType
  onStageClick?: (stage: Stage) => void
}

const stageLabels: Record<StageType, string> = {
  plan: 'Plan',
  execute: 'Execute',
  verify: 'Verify',
  ship: 'Ship',
}

const stageColors: Record<StageType, { bg: string; ring: string; text: string }> = {
  plan: { bg: 'bg-blue-500', ring: 'ring-blue-300', text: 'text-blue-500' },
  execute: { bg: 'bg-green-500', ring: 'ring-green-300', text: 'text-green-500' },
  verify: { bg: 'bg-yellow-500', ring: 'ring-yellow-300', text: 'text-yellow-500' },
  ship: { bg: 'bg-purple-500', ring: 'ring-purple-300', text: 'text-purple-500' },
}

function FlowDiagram({ stages, currentStage, onStageClick }: FlowDiagramProps) {
  const [hoveredStage, setHoveredStage] = useState<StageType | null>(null)
  const orderedStages: StageType[] = ['plan', 'execute', 'verify', 'ship']

  const getStageStatus = (stageType: StageType) => {
    const stage = stages.find((s) => s.type === stageType)
    if (!stage) return 'pending'
    return stage.status
  }

  const getPassedGates = (stageType: StageType): number => {
    const stage = stages.find((s) => s.type === stageType)
    if (!stage) return 0
    return stage.gates.filter((g) => g.status === 'passed').length
  }

  const getTotalGates = (stageType: StageType): number => {
    const stage = stages.find((s) => s.type === stageType)
    return stage?.gates.length || 0
  }

  return (
    <div className="py-8">
      {/* Flow Chart */}
      <div className="flex items-center justify-center gap-2 md:gap-4">
        {orderedStages.map((stageType, index) => {
          const status = getStageStatus(stageType)
          const isCurrent = currentStage === stageType
          const isCompleted = status === 'completed'
          const passedGates = getPassedGates(stageType)
          const totalGates = getTotalGates(stageType)

          return (
            <div key={stageType} className="flex items-center">
              {/* Stage Node */}
              <button
                onClick={() => {
                  const stage = stages.find((s) => s.type === stageType)
                  if (stage) onStageClick?.(stage)
                }}
                onMouseEnter={() => setHoveredStage(stageType)}
                onMouseLeave={() => setHoveredStage(null)}
                className={clsx(
                  'relative flex flex-col items-center justify-center',
                  'w-20 h-20 md:w-24 md:h-24 rounded-full',
                  'border-4 transition-all duration-300 cursor-pointer',
                  'transform hover:scale-105',
                  // Completed state
                  isCompleted && [stageColors[stageType].bg, 'border-transparent'],
                  // Current state (active)
                  isCurrent && !isCompleted && [
                    'bg-white dark:bg-slate-800',
                    stageColors[stageType].bg,
                    'border-4',
                    'ring-4',
                    stageColors[stageType].ring,
                    'animate-pulse',
                  ],
                  // Pending state
                  status === 'pending' && [
                    'bg-gray-100 dark:bg-slate-700',
                    'border-gray-300 dark:border-slate-600',
                  ],
                  // Blocked state
                  status === 'blocked' && [
                    'bg-red-100 dark:bg-red-900/50',
                    'border-red-400 dark:border-red-600',
                  ]
                )}
              >
                {/* Stage Label */}
                <span
                  className={clsx(
                    'text-sm font-semibold',
                    isCurrent || isCompleted
                      ? 'text-white'
                      : 'text-gray-600 dark:text-slate-300'
                  )}
                >
                  {stageLabels[stageType]}
                </span>

                {/* Gate Progress */}
                {totalGates > 0 && (
                  <span
                    className={clsx(
                      'text-xs mt-0.5',
                      isCurrent || isCompleted
                        ? 'text-white/80'
                        : 'text-gray-400 dark:text-slate-500'
                    )}
                  >
                    {passedGates}/{totalGates}
                  </span>
                )}

                {/* Status Badge */}
                <div
                  className={clsx(
                    'absolute -bottom-1 w-5 h-5 rounded-full',
                    'flex items-center justify-center text-xs',
                    'border-2 border-white dark:border-slate-900',
                    status === 'completed' && 'bg-green-500 text-white',
                    status === 'active' && 'bg-blue-500 text-white',
                    status === 'blocked' && 'bg-red-500 text-white',
                    status === 'pending' && 'bg-gray-400 text-gray-700'
                  )}
                >
                  {status === 'completed' && '✓'}
                  {status === 'active' && '•'}
                  {status === 'blocked' && '!'}
                </div>
              </button>

              {/* Connector Line */}
              {index < orderedStages.length - 1 && (
                <div
                  className={clsx(
                    'w-8 md:w-16 h-1 rounded-full mx-1',
                    'transition-colors duration-300',
                    isCompleted || isCurrent
                      ? stageColors[stageType].bg
                      : 'bg-gray-200 dark:bg-slate-600'
                  )}
                />
              )}
            </div>
          )
        })}
      </div>

      {/* Hover Info */}
      {hoveredStage && (
        <div className="mt-6 text-center">
          <div className="inline-block px-4 py-2 bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-gray-200 dark:border-slate-700">
            <p className="text-sm text-gray-600 dark:text-slate-400">
              {stageLabels[hoveredStage]} 阶段
              {getPassedGates(hoveredStage) > 0 && (
                <span className="ml-2">
                  · {getPassedGates(hoveredStage)}/{getTotalGates(hoveredStage)} Gates 通过
                </span>
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

export default FlowDiagram
