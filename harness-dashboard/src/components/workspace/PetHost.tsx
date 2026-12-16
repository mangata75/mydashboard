/**
 * PetHost — 把 dsh-pet 官方前端模块（client.js）挂进 dashboard
 *
 * 原理（2026-10-28 spike 验证）：client.js 是 DSH 前端模块，结尾调用
 *   window.__ModuleLoader__.load({ id: 'dsh-pet', factory })
 * factory 需要 require('react' / 'react/jsx-runtime' / 'react-dom/client')，
 * 并通过 ctx.slots.inject('shell.overlay', ...) 注册宠物组件。
 *
 * 因此这里提供三样东西即可：
 *   1) window.__ModuleLoader__（伪造模块加载器，require 直接返回我们的 React）
 *   2) ctx.slots（只实现 inject / register，register 时把组件渲染到 overlay 层）
 *   3) ctx.effect / locale / provide / get（空实现，避免插件副作用抛错）
 *
 * 素材与 API 走 server.mjs 的 /dsh-pet-7340/* 反代（同源）。
 */
import { useEffect, useRef } from 'react'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'

const MODULES: Record<string, unknown> = {
  react: React,
  'react/jsx-runtime': jsxRuntime,
  'react-dom': ReactDOM,
  'react-dom/client': ReactDOMClient,
}

let loaderInstalled = false
let scriptInjected = false

function installLoader(getLayer: () => HTMLElement | null) {
  if (loaderInstalled) return
  loaderInstalled = true

  const w = window as unknown as Record<string, unknown>
  w.__ModuleLoader__ = {
    load({ id, factory }: { id: string; factory: (req: (n: string) => unknown) => any }) {
      try {
        const mod = factory((name: string) => {
          if (name in MODULES) return MODULES[name]
          console.warn('[pet] 缺少可选模块:', name)
          return new Proxy({}, { get: () => () => null })
        })

        let mounted = 0
        const ctx = {
          effect(fn: () => unknown) {
            try {
              const d = fn()
              return typeof d === 'function' ? d : () => {}
            } catch (e) {
              console.warn('[pet] effect 跳过:', (e as Error)?.message)
              return () => {}
            }
          },
          locale: { register() {}, bind: () => (k: string) => k },
          provide() {},
          get: () => undefined,
          remote: {},
          measureText: () => ({ width: 0 }),
          font: '',
          slots: {
            register(def: { name?: string; id?: string }, Component: React.ComponentType) {
              if (def?.name === 'shell.overlay' && Component) {
                const layer = getLayer()
                if (layer) {
                  const el = document.createElement('div')
                  el.style.cssText = 'position:absolute;inset:0;pointer-events:none;'
                  layer.appendChild(el)
                  ReactDOMClient.createRoot(el).render(React.createElement(Component))
                  mounted++
                  console.log('[pet] overlay 挂载完成，组件数:', mounted)
                }
              }
              return { dispose() {} }
            },
            inject(_name: string, gen: () => Generator) {
              try {
                const it = gen()
                let r = it.next()
                while (!r.done) r = it.next()
              } catch (e) {
                console.warn('[pet] inject 跳过:', (e as Error)?.message)
              }
            },
          },
        }

        mod?.apply?.(ctx)
        console.log('[pet] 模块已应用:', id)
      } catch (e) {
        console.error('[pet] 加载失败:', e)
      }
    },
  }
}

export default function PetHost({ enabled }: { enabled: boolean }) {
  const layerRef = useRef<HTMLDivElement>(null)
  const configRef = useRef<{ corner: string; size: number }>({ corner: 'bottom-right', size: 462 })
  const startedRef = useRef(false)

  useEffect(() => {
    if (!enabled) return
    fetch('/wb/api/pet/config')
      .then(r => r.json())
      .then(c => { configRef.current = { corner: c.corner || 'bottom-right', size: c.size || 462 } })
      .catch(() => {})
  }, [enabled])

  useEffect(() => {
    if (!enabled || startedRef.current) return
    startedRef.current = true
    installLoader(() => layerRef.current)
    if (!scriptInjected) {
      scriptInjected = true
      const s = document.createElement('script')
      s.src = `${import.meta.env.BASE_URL || '/'}client.js`
      s.async = true
      s.onerror = () => console.error('[pet] client.js 加载失败')
      document.body.appendChild(s)
    }
  }, [enabled])

  const corner = configRef.current.corner
  const pos: React.CSSProperties = {
    position: 'fixed',
    zIndex: 55,
    pointerEvents: 'none',   // 整层穿透；宠物本体由 .dsh-pet-hit 接管
    width: '100%',
    height: '100%',
    ...(corner === 'bottom-left' ? { left: 0, bottom: 0 } : {}),
    ...(corner === 'top-right' ? { right: 0, top: 0 } : {}),
    ...(corner === 'top-left' ? { left: 0, top: 0 } : {}),
    ...(corner === 'bottom-right' || !corner ? { right: 0, bottom: 0 } : {}),
  }

  // 重要：图层必须常驻挂载，只用 display 切换。
  // 若 enabled=false 时返回 null，React 会卸载 #pet-layer，而 client.js 只注入一次，
  // 插件的 overlay 就留在已删除的 DOM 上 → 再次开启时"开关是开的但宠物不出来"。
  return (
    <>
      {/* 图层穿透，只放行宠物热区：拖拽可用，侧栏/按钮不被遮挡 */}
      <style>{`#pet-layer{pointer-events:none!important}#pet-layer .dsh-pet-hit{pointer-events:auto!important}`}</style>
      <div
        id="pet-layer"
        ref={layerRef}
        style={{ ...pos, display: enabled ? undefined : 'none' }}
        aria-hidden="true"
      />
    </>
  )
}
