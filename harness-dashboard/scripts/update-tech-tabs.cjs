#!/usr/bin/env node
/**
 * update-tech-tabs.cjs
 *
 * 功能：根据 Dashboard 大类，自动映射到对应领域并更新 skillConfig.ts
 *        执行后自动构建，刷新页面即可看到结果
 *
 * 用法：
 *   node scripts/update-tech-tabs.cjs --category office
 *   node scripts/update-tech-tabs.cjs --category code
 *   node scripts/update-tech-tabs.cjs --category design
 *   node scripts/update-tech-tabs.cjs --all
 *
 * ─── 配置说明 ───
 * 1. CATEGORY_MAP: 定义每个大类包含的 8 个领域ID
 * 2. TECH_DOMAINS: 定义所有领域的详情（label/icon/8个场景）
 *    每个场景提示词 ~150 字，遵循 generate-prompt skill 原则：
 *    角色定义 + 上下文 + 任务描述 + 约束/指标 + 输出格式
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// ═══════════════════════════════════════════════════════════════
//  配置区 —— 每个大类 8 个领域
// ═══════════════════════════════════════════════════════════════

const CATEGORY_MAP = {
  office: [
    'ai',           // 人工智能
    'frontend',     // 前端开发
    'database',     // 数据库
    'devops',       // 运维开发
    'data-analysis',// 数据分析
    'tech-writing', // 技术写作
    'automation',   // 办公自动化
    'pm',           // 项目管理
  ],
  code: [
    'backend',      // 后端开发
    'frontend',     // 前端开发
    'rust',         // 系统编程
    'database',     // 数据库
    'cloud',        // 云原生
    'devops',       // 运维开发
    'mobile',       // 移动开发
    'ai-dev',       // AI工程化
  ],
  design: [
    'ui',           // UI设计
    'motion',       // 动效设计
    'design-system',// 设计规范
    'creative',     // 创意策划
    'ux',           // 用户体验
    'illustration', // 插画设计
    'brand',        // 品牌设计
    'video',        // 视频设计
  ],
};

// ═══════════════════════════════════════════════════════════════
//  领域库 —— 每个领域 8 个场景，提示词 ~150 字
//  遵循 generate-prompt 原则：角色+上下文+任务+约束+输出格式
// ═══════════════════════════════════════════════════════════════

const TECH_DOMAINS = {
  // ─────────── 技术领域 ───────────

  ai: {
    label: '人工智能',
    icon: 'Brain',
    scenes: [
      { label: '智能助手开发', prompt: '你是一位AI应用架构师。基于GPT-4/Claude构建企业级智能助手，支持多轮对话、上下文理解和工具调用。集成RAG检索增强，对接向量数据库实现知识问答。约束：响应延迟<2s，支持流式输出，准确率>90%。输出：可部署的API服务代码+部署文档。' },
      { label: 'RAG知识库构建', prompt: '你是一位知识工程专家。使用LangChain/LlamaIndex构建领域知识库系统。实现文档加载、智能分块、Embedding生成和语义检索。支持PDF/Word/Markdown多格式，集成重排序优化。约束：检索召回率>85%，响应<1.5s。输出：可扩展的问答服务代码。' },
      { label: 'AI Agent工作流', prompt: '你是一位Agent系统设计师。设计自主智能体工作流，使用AutoGen/CrewAI实现多Agent协作。定义规划、执行、反思循环，集成工具调用（搜索/代码/API）。约束：任务完成率>85%，支持人工审核介入点。输出：Agent编排代码+监控方案。' },
      { label: '模型微调部署', prompt: '你是一位MLOps工程师。使用LoRA/QLoRA微调领域专用大模型。准备标注数据集，配置训练参数，评估模型性能（BLEU/ROUGE）。部署为vLLM/TGI推理服务，支持INT8量化。输出：微调脚本+部署配置+性能报告。' },
      { label: 'Prompt工程设计', prompt: '你是一位Prompt工程专家。为业务场景设计结构化Prompt模板，应用CO-STAR/RTF框架。实现Few-shot示例、Chain-of-Thought推理、输出格式约束。约束：同一任务3次运行方差<5%。输出：Prompt模板库+效果评估报告。' },
      { label: '多模态AI应用', prompt: '你是一位多模态应用开发者。构建图文音视频融合理解系统，集成Vision-Language模型+语音识别+TTS。实现跨模态检索、内容生成和智能审核。约束：端到端延迟<3s，支持中英文。输出：多模态服务代码。' },
      { label: 'AI产品策略', prompt: '你是一位AI产品经理。分析业务场景的AI赋能机会，评估技术可行性（准确率/成本/延迟三角）。设计MVP功能集、数据飞轮和用户反馈闭环。约束：首版开发周期<4周。输出：PRD文档+技术方案+里程碑计划。' },
      { label: '模型评估体系', prompt: '你是一位AI质量工程师。构建大模型评估流水线，覆盖准确性、安全性、公平性和鲁棒性。设计自动测试集、A/B对比框架和回归检测。约束：评估覆盖率>95%，自动化率100%。输出：评估平台代码+指标体系文档。' },
    ],
  },

  backend: {
    label: '后端开发',
    icon: 'Server',
    scenes: [
      { label: 'REST API设计', prompt: '你是一位后端架构师。使用FastAPI/Django设计RESTful API，遵循OpenAPI 3.0规范。实现JWT/OAuth2认证、请求验证（Pydantic）、分页查询和统一错误处理。约束：P99延迟<100ms，支持1000 QPS。输出：带文档的API服务+单元测试。' },
      { label: '微服务架构', prompt: '你是一位分布式系统架构师。设计微服务拆分方案，定义服务边界和通信协议（gRPC/HTTP）。实现服务注册发现（Consul/Nacos）、熔断降级（Hystrix）和分布式追踪（Jaeger）。输出：架构图+服务代码+Docker Compose部署。' },
      { label: '高性能缓存', prompt: '你是一位性能优化专家。设计多级缓存架构（本地Caffeine+分布式Redis）。实现Cache-Aside/Write-Through策略、一致性保障和降级方案。约束：缓存命中率>90%，数据一致性延迟<5s。输出：缓存组件代码+压测报告。' },
      { label: '数据库优化', prompt: '你是一位数据库专家。分析慢查询并优化SQL性能，使用EXPLAIN ANALYZE定位瓶颈。设计复合索引、覆盖索引和分区表策略。约束：慢查询（>100ms）归零，写入性能下降<10%。输出：优化SQL+索引DDL+对比报告。' },
      { label: '消息队列设计', prompt: '你是一位消息系统架构师。设计高可靠消息队列方案（Kafka/RabbitMQ/RocketMQ）。实现生产者幂等、消费者去重、死信队列和延迟消息。约束：消息丢失率=0，消费延迟P99<1s。输出：MQ配置+消费端代码+监控方案。' },
      { label: '分布式事务', prompt: '你是一位分布式事务专家。设计跨服务事务方案，对比Saga/TCC/Seata选型。实现最终一致性保障、补偿机制和幂等控制。约束：事务成功率>99.9%，补偿延迟<30s。输出：事务框架代码+回滚预案。' },
      { label: 'API网关设计', prompt: '你是一位网关架构师。设计API网关（Kong/Envoy/Spring Cloud Gateway）。实现路由转发、限流熔断、鉴权认证、请求/响应转换和日志审计。约束：网关本身延迟<5ms，支持10万QPS。输出：网关配置+插件开发指南。' },
      { label: '数据一致性保障', prompt: '你是一位数据一致性专家。设计分布式数据一致性方案，涵盖强一致性（Raft/Paxos）和最终一致性（Gossip/CRDT）。实现冲突检测、版本向量和自动合并。约束：分区容忍下读写可用。输出：一致性协议实现+测试用例。' },
    ],
  },

  frontend: {
    label: '前端开发',
    icon: 'Monitor',
    scenes: [
      { label: 'React组件开发', prompt: '你是一位React组件专家。使用React 18+和TypeScript开发可复用组件库。实现Storybook文档、Testing Library单元测试和主题定制系统。遵循Headless UI模式，支持无障碍访问（ARIA）。输出：组件库代码+文档站点。' },
      { label: 'Next.js全栈应用', prompt: '你是一位全栈前端工程师。使用Next.js 14+ App Router构建全栈应用。实现Server Components数据获取、Client Components交互和API Routes。集成Prisma+tRPC实现类型安全。约束：首屏加载<1.5s，Lighthouse>90。输出：生产级应用代码。' },
      { label: '状态管理方案', prompt: '你是一位前端架构师。设计状态管理架构，对比Redux/Zustand/TanStack Query选型。实现全局状态、服务端缓存、乐观更新和本地持久化。约束：状态更新可预测，调试可追溯。输出：状态管理代码+最佳实践文档。' },
      { label: '前端性能优化', prompt: '你是一位前端性能专家。分析Core Web Vitals指标，实施代码分割、懒加载、图片优化（WebP/AVIF）、缓存策略和Service Worker。约束：Lighthouse评分>90，FCP<1s，CLS<0.1。输出：优化方案+前后对比+监控配置。' },
      { label: '微前端架构', prompt: '你是一位微前端架构师。设计微前端方案（Module Federation/qiankun/single-spa）。实现应用独立部署、样式隔离、通信机制和共享依赖。约束：主应用加载<2s，子应用切换<500ms。输出：微前端框架代码+集成指南。' },
      { label: '可视化图表开发', prompt: '你是一位数据可视化工程师。使用D3.js/ECharts/Canvas开发交互式图表。实现自定义渲染、动画过渡、响应式适配和大数据量优化（>10万点）。约束：交互帧率>60fps，内存占用稳定。输出：图表组件库+性能报告。' },
      { label: '前端安全加固', prompt: '你是一位前端安全专家。实施XSS防御（CSP/DOMPurify）、CSRF保护（SameSite/Token）、点击劫持防护（X-Frame-Options）和敏感数据加密。约束：通过OWASP ZAP扫描0高危漏洞。输出：安全加固方案+检测脚本。' },
      { label: 'SSR/SSG方案', prompt: '你是一位渲染策略专家。设计SSR/SSG/ISR混合渲染方案。实现服务端渲染（Next.js/Nuxt）、静态生成、增量再生成和边缘渲染（Cloudflare Workers）。约束：SEO核心指标达标，构建时间<5min。输出：渲染架构+部署配置。' },
    ],
  },

  rust: {
    label: '系统编程',
    icon: 'Cpu',
    scenes: [
      { label: '高性能服务开发', prompt: '你是一位Rust系统工程师。使用Rust+Tokio构建高性能异步服务。实现零拷贝I/O（io_uring）、内存池优化和并发处理。遵循Rust所有权和生命周期规则。约束：单核QPS>10万，内存零泄漏。输出：生产级服务代码+基准测试报告。' },
      { label: 'CLI工具开发', prompt: '你是一位Rust工具开发者。使用clap/structopt开发命令行工具。实现参数解析、子命令、进度条（indicatif）、彩色输出（colored）和配置管理。约束：二进制体积<10MB，启动<50ms。输出：可发布crate+使用文档。' },
      { label: '跨平台系统工具', prompt: '你是一位系统工具开发者。开发跨平台工具（文件监控/进程管理/性能采集）。使用Rust标准库+sysinfo+crossbeam。支持Windows/macOS/Linux。约束：静态链接，无运行时依赖。输出：二进制文件+CI配置。' },
      { label: 'WebAssembly模块', prompt: '你是一位WASM工程师。使用Rust编译WebAssembly模块，与JavaScript互操作。实现高性能计算（图像处理/加密/解析），使用wasm-bindgen导出API。约束：WASM包体积<500KB，调用开销<1ms。输出：WASM包+浏览器Demo。' },
      { label: '嵌入式Rust开发', prompt: '你是一位嵌入式工程师。使用no_std Rust开发嵌入式应用（STM32/ESP32）。实现裸机调度、外设驱动（I2C/SPI/UART）和低功耗管理。约束：内存占用<64KB，实时响应<1ms。输出：固件代码+烧录指南。' },
      { label: '网络协议实现', prompt: '你是一位协议工程师。使用Rust实现自定义网络协议（基于tokio/quinn）。实现协议编解码、状态机、流量控制和拥塞管理。约束：吞吐>1Gbps，延迟P99<1ms。输出：协议库代码+RFC文档。' },
      { label: '数据库引擎开发', prompt: '你是一位存储引擎专家。使用Rust开发嵌入式数据库引擎（类似RocksDB/Sled）。实现LSM-Tree、WAL日志、MVCC和压缩存储。约束：写入吞吐>100MB/s，读取P99<5ms。输出：存储引擎代码+基准测试。' },
      { label: 'Rust FFI绑定', prompt: '你是一位跨语言集成工程师。使用Rust FFI绑定C/C++库，处理内存布局、生命周期和异常安全。实现安全封装层，暴露Rust API。约束：FFI调用零开销，内存安全无UB。输出：绑定库+安全封装代码。' },
    ],
  },

  database: {
    label: '数据库',
    icon: 'HardDrive',
    scenes: [
      { label: '数据库架构设计', prompt: '你是一位数据库架构师。设计关系型数据库架构，遵循第三范式。定义实体关系、约束条件和索引策略。使用PostgreSQL实现。约束：支持百万级并发，查询P99<50ms。输出：ER图+DDL脚本+初始化数据。' },
      { label: '查询性能优化', prompt: '你是一位SQL优化专家。分析慢查询，使用EXPLAIN ANALYZE定位瓶颈。设计复合索引、覆盖索引、分区表和物化视图。约束：优化后查询性能提升>50%，不增加写入延迟。输出：优化SQL+索引建议+对比报告。' },
      { label: '分库分表方案', prompt: '你是一位分布式数据库专家。设计分库分表方案，选择分片键和路由策略（ShardingSphere/Vitess）。实现读写分离、分布式事务和数据一致性保障。约束：扩容不影响在线服务，数据迁移零停机。输出：架构设计+Sharding配置+迁移方案。' },
      { label: '数据库迁移工具', prompt: '你是一位DevOps工程师。开发数据库迁移工具，支持结构迁移和数据同步。实现版本控制（Flyway/Liquibase风格）、回滚机制和校验逻辑。约束：迁移可逆，失败自动回滚，支持灰度。输出：迁移脚本+回滚预案+验证测试。' },
      { label: '时序数据库设计', prompt: '你是一位时序数据专家。设计时序数据库方案（TimescaleDB/InfluxDB/TDengine）。实现高吞吐写入、降采样聚合、数据保留策略和连续查询。约束：写入>100万点/秒，查询<100ms。输出：时序库配置+聚合查询+监控。' },
      { label: '图数据库应用', prompt: '你是一位图数据专家。使用Neo4j/ArangoDB设计图数据模型。实现关系图谱、路径查询、社区发现和推荐算法。约束：深度遍历<10跳，响应<500ms。输出：图模型+Cypher查询+可视化方案。' },
      { label: '缓存一致性策略', prompt: '你是一位缓存架构师。设计Cache-Aside/Write-Through/Write-Behind策略。实现缓存穿透/击穿/雪崩防护、热key探测和自动降级。约束：缓存命中率>90%，数据不一致窗口<5s。输出：缓存架构代码+故障预案。' },
      { label: '向量数据库应用', prompt: '你是一位向量检索专家。使用Milvus/Pinecone/pgvector构建向量数据库。实现Embedding存储、ANN近似检索、混合搜索（向量+过滤）和索引优化（IVF/HNSW）。约束：召回率>95%，延迟<50ms。输出：向量库方案+检索代码。' },
    ],
  },

  cloud: {
    label: '云原生',
    icon: 'Cloud',
    scenes: [
      { label: 'K8s微服务部署', prompt: '你是一位K8s架构师。设计微服务架构，包含服务网格（Istio）、API网关和配置中心。编写Deployment/Service/Ingress YAML，实现HPA自动扩缩容和滚动更新。约束：滚动更新零停机，故障自愈<30s。输出：K8s manifests+部署文档。' },
      { label: 'Serverless架构', prompt: '你是一位Serverless架构师。构建无服务器应用（AWS Lambda/Cloudflare Workers/Vercel）。设计事件驱动触发器，配置冷启动优化和并发控制。约束：冷启动<200ms，成本比传统架构降低>50%。输出：函数代码+基础设施即代码。' },
      { label: '边缘计算方案', prompt: '你是一位边缘计算专家。设计边缘节点数据处理架构（KubeEdge/Azure IoT Edge）。实现本地预处理、云端协同、离线容错和OTA更新。约束：边缘节点资源<2GB内存，离线运行>72h。输出：边缘-云协同架构+部署配置。' },
      { label: 'GitOps流水线', prompt: '你是一位GitOps工程师。构建声明式部署流水线（ArgoCD/Flux）。配置多环境管理（dev/staging/prod），实现自动同步、回滚和drift detection。约束：部署频率>10次/天，失败恢复<5min。输出：GitOps配置+操作手册。' },
      { label: 'Service Mesh部署', prompt: '你是一位Service Mesh专家。部署Istio/Linkerd服务网格。实现流量管理（金丝雀/蓝绿/AB测试）、安全通信（mTLS）和可观测性。约束：Sidecar延迟增加<3ms，全链路加密。输出：Mesh配置+流量策略+监控。' },
      { label: '多云管理方案', prompt: '你是一位多云架构师。设计跨云统一管理平台（AWS+Azure+GCP+阿里云）。实现资源编排、统一监控、成本优化和灾备切换。约束：跨云延迟<50ms，RPO<1min。输出：多云架构+管理平面代码。' },
      { label: '容器安全加固', prompt: '你是一位容器安全专家。实施容器安全策略：镜像扫描（Trivy/Clair）、运行时防护（Falco）、网络隔离和特权限制。约束：镜像漏洞（High+Critical）=0，运行时异常检测率>99%。输出：安全策略+扫描流水线。' },
      { label: 'FinOps成本优化', prompt: '你是一位云成本专家。实施FinOps实践：资源右 sizing、Spot实例利用、预留实例规划和闲置资源清理。实现成本分摊标签和预算告警。约束：云成本降低>30%，不影响SLA。输出：成本优化报告+自动化策略。' },
    ],
  },

  devops: {
    label: '运维开发',
    icon: 'Settings',
    scenes: [
      { label: 'CI/CD流水线', prompt: '你是一位DevOps工程师。构建CI/CD流水线（GitHub Actions/GitLab CI/Jenkins）。实现代码扫描（SonarQube）、单元测试、构建镜像和自动部署。配置多环境策略和审批gate。约束：构建<10min，部署<5min。输出：Pipeline配置+运行手册。' },
      { label: 'K8s容器编排', prompt: '你是一位K8s运维专家。编写Helm Charts和Kustomize配置。实现ConfigMap/Secret管理、HPA自动扩缩容、Pod安全策略和NetworkPolicy。约束：资源利用率>60%，故障恢复<2min。输出：Chart包+部署文档+监控。' },
      { label: '可观测性平台', prompt: '你是一位可观测性架构师。搭建监控栈：Prometheus采集、Grafana可视化、Loki日志、Jaeger追踪和Alertmanager告警。配置SLO/SLI和On-call流程。约束：指标延迟<15s，日志检索<3s。输出：完整监控栈+Dashboard。' },
      { label: '自动化运维', prompt: '你是一位自动化运维工程师。开发Ansible Playbook/Python脚本，实现批量部署、配置管理和故障自愈。集成CMDB和事件响应流程。约束：批量操作1000台<5min，故障自愈率>90%。输出：Playbook+脚本+运维手册。' },
      { label: '混沌工程实践', prompt: '你是一位混沌工程专家。设计故障注入方案（Chaos Mesh/Litmus）。实现Pod故障、网络延迟、磁盘压力和依赖服务降级。约束：故障影响范围可控，自动恢复验证。输出：混沌实验配置+SRE手册。' },
      { label: '基础设施即代码', prompt: '你是一位IaC工程师。使用Terraform/Pulumi管理云基础设施。实现模块化设计、状态管理、漂移检测和多环境复用。约束：基础设施变更加密审批，回滚<5min。输出：IaC模块库+使用文档。' },
      { label: '灾备与备份策略', prompt: '你是一位灾备架构师。设计RPO/RTO目标下的备份策略。实现跨区复制、快照管理、定期演练和故障切换。约束：RPO<15min，RTO<1h，演练季度覆盖率100%。输出：灾备方案+演练脚本+切换手册。' },
      { label: '性能压测平台', prompt: '你是一位性能测试专家。搭建压测平台（k6/Locust/JMeter）。设计场景化压测脚本（登录/下单/查询），实现梯度加压、瓶颈定位和报告生成。约束：支持10万并发，报告自动生成。输出：压测平台+场景脚本+报告模板。' },
    ],
  },

  // ─────────── office 专属领域 ───────────

  'data-analysis': {
    label: '数据分析',
    icon: 'BarChart3',
    scenes: [
      { label: '业务报表自动化', prompt: '你是一位数据分析师。使用Python（pandas/openpyxl）或SQL构建业务报表自动化流程。实现数据抽取、清洗、计算和可视化图表生成。支持定时调度（Airflow/cron）和邮件推送。约束：每日报表生成<5min，数据准确率100%。输出：报表脚本+调度配置。' },
      { label: '数据可视化看板', prompt: '你是一位可视化专家。使用Superset/Metabase/Streamlit构建交互式数据看板。实现拖拽配置、下钻分析、实时刷新和权限控制。约束：看板加载<3s，支持100+并发访问。输出：看板配置+数据源连接+使用指南。' },
      { label: '用户行为分析', prompt: '你是一位增长分析师。设计用户行为分析模型：漏斗分析、留存分析、路径分析和 cohort 分析。使用SQL+Python实现计算逻辑。约束：T+1数据更新，支持亿级事件量。输出：分析SQL+可视化报告+洞察建议。' },
      { label: 'A/B测试分析', prompt: '你是一位实验分析师。设计A/B测试方案：样本量计算、随机分组、指标定义（转化率/留存率/GMV）和统计显著性检验（t-test/chi-square）。约束：检验力>80%，第一类错误<5%。输出：实验方案+分析代码+结论报告。' },
      { label: '预测性分析模型', prompt: '你是一位预测分析师。使用scikit-learn/XGBoost/Prophet构建预测模型（销量预测/流失预警/需求预测）。实现特征工程、模型训练、评估和部署。约束：预测准确率>80%，每日自动更新。输出：预测模型+特征文档+部署脚本。' },
      { label: '数据清洗 pipeline', prompt: '你是一位数据工程师。构建数据清洗pipeline，处理缺失值、异常值、重复数据和格式不一致。实现规则引擎和机器学习辅助清洗。约束：清洗覆盖率100%，误删率<0.1%。输出：清洗脚本+质量报告+规则配置。' },
      { label: 'Excel 高级应用', prompt: '你是一位Excel专家。使用Power Query、数据透视表、VLOOKUP/XLOOKUP和VBA宏实现复杂数据处理。设计自动化模板和交互式仪表板。约束：公式可维护，模板开箱即用。输出：Excel模板+使用说明+宏代码。' },
      { label: 'SQL 分析查询', prompt: '你是一位SQL分析专家。编写复杂分析查询：窗口函数、CTE递归、动态透视和高级聚合。优化查询性能，处理千万级数据量。约束：复杂查询<10s，执行计划最优。输出：SQL脚本+查询说明+性能分析。' },
    ],
  },

  'tech-writing': {
    label: '技术写作',
    icon: 'FileText',
    scenes: [
      { label: 'API文档编写', prompt: '你是一位技术文档工程师。使用OpenAPI/Swagger编写REST API文档。实现请求/响应示例、错误码说明、认证指南和SDK示例代码。约束：文档与代码同步更新，示例可运行。输出：OpenAPI YAML+文档站点+SDK示例。' },
      { label: '产品使用手册', prompt: '你是一位用户体验写手。编写产品使用手册，覆盖核心功能、常见场景、故障排查和FAQ。采用任务导向结构，配以截图和步骤说明。约束：新手30分钟内上手，搜索可定位问题。输出：手册文档+导航结构。' },
      { label: '技术博客撰写', prompt: '你是一位技术布道师。撰写高质量技术博客，涵盖架构设计、源码解读、性能优化和最佳实践。结构清晰，配有代码示例和性能数据。约束：阅读时长8-12分钟，分享率>5%。输出：博客文章+代码仓库+配图建议。' },
      { label: 'CHANGELOG维护', prompt: '你是一位发布经理。维护标准化CHANGELOG（遵循Keep a Changelog规范）。分类记录功能新增、Bug修复、破坏性变更和弃用项。约束：每次发布自动生成，与Git标签同步。输出：CHANGELOG.md+生成脚本。' },
      { label: '知识库搭建', prompt: '你是一位知识管理专家。搭建团队知识库（Notion/Confluence/Obsidian）。设计分类体系、模板规范和检索机制。实现新人 onboarding 路径和专家贡献激励。约束：知识检索<3s，覆盖率>90%。输出：知识库结构+模板+迁移方案。' },
      { label: 'RFC文档撰写', prompt: '你是一位技术方案写手。撰写RFC（Request for Comments）文档，涵盖背景、目标、方案对比、影响评估和实施计划。推动技术决策透明化。约束：2页内说清核心决策，48h内收集反馈。输出：RFC模板+示例文档。' },
      { label: '错误信息优化', prompt: '你是一位UX写手。优化产品错误信息文案：明确错误原因、提供解决步骤、给出联系方式。实现错误码体系和中英文双语支持。约束：用户看到错误后自助解决率>70%。输出：错误文案库+设计规范。' },
      { label: '视频脚本制作', prompt: '你是一位多媒体内容策划。制作产品演示/教程视频脚本。设计开场钩子、步骤演示、要点强调和CTA结尾。约束：3-5分钟时长，完播率>60%。输出：分镜脚本+配音稿+剪辑标注。' },
    ],
  },

  automation: {
    label: '办公自动化',
    icon: 'Zap',
    scenes: [
      { label: '邮件自动化处理', prompt: '你是一位办公自动化专家。使用Python（imaplib/smtplib）或n8n/Zapier实现邮件自动化。实现自动分类、智能回复、附件处理和触发工作流。约束：处理延迟<2min，误判率<5%。输出：自动化脚本+规则配置。' },
      { label: '报表自动生成', prompt: '你是一位报表自动化工程师。使用Python（pandas/matplotlib）或Power BI实现报表自动生成。对接数据库/Excel/API数据源，定时生成PDF/Excel/HTML报表。约束：每日定时发送，格式统一。输出：报表生成脚本+调度配置+模板。' },
      { label: '文件批量处理', prompt: '你是一位文件处理专家。开发批量文件处理脚本（Python/Shell）。实现格式转换（PDF/Word/Excel互转）、命名规范、分类归档和重复清理。约束：处理1000个文件<5min，支持断点续传。输出：批处理脚本+使用说明。' },
      { label: '数据同步集成', prompt: '你是一位集成工程师。使用Apache Airbyte/Fivetran/n8n实现多系统数据同步。对接CRM/ERP/数据库/表单，实现增量同步和冲突解决。约束：同步延迟<15min，数据一致性100%。输出：同步配置+监控告警+故障处理。' },
      { label: '审批流自动化', prompt: '你是一位流程自动化专家。使用钉钉/企业微信/飞书API或Camunda实现审批流自动化。设计条件分支、会签/或签、超时提醒和抄送机制。约束：流程平均耗时降低>50%。输出：流程定义+API集成+监控面板。' },
      { label: '会议效率工具', prompt: '你是一位效率工具开发者。开发会议辅助工具：自动纪要（语音转文字+摘要）、待办提取、会议纪要有序归档和跟进提醒。约束：纪要准确率>90%，5分钟内生成。输出：会议工具+集成方案+使用指南。' },
      { label: 'RPA流程机器人', prompt: '你是一位RPA工程师。使用Selenium/Playwright/PyAutoGUI开发RPA机器人。模拟人工操作：登录系统、填写表单、下载报表、数据录入。约束：成功率>95%，异常自动告警。输出：RPA脚本+运行日志+维护手册。' },
      { label: '定时任务调度', prompt: '你是一位调度工程师。使用cron/systemd timer/Celery Beat管理定时任务。实现任务编排、依赖管理、失败重试和告警通知。约束：任务准时率>99%，失败5分钟内告警。输出：调度配置+监控看板+运维手册。' },
    ],
  },

  pm: {
    label: '项目管理',
    icon: 'Kanban',
    scenes: [
      { label: '敏捷迭代规划', prompt: '你是一位敏捷教练。设计Sprint迭代规划流程：需求梳理、故事点估算、任务拆分和燃尽图跟踪。使用Jira/Notion/飞书项目工具。约束：迭代完成率>80%，需求变更<10%。输出：敏捷流程+模板+度量指标。' },
      { label: '项目风险评估', prompt: '你是一位风险经理。构建项目风险评估矩阵：识别技术/资源/进度/外部风险，评估概率和影响，制定应对策略（规避/减轻/转移/接受）。约束：高风险项100%有应对方案。输出：风险登记册+应对计划+监控机制。' },
      { label: '跨团队协作方案', prompt: '你是一位协作架构师。设计跨团队（产品/设计/开发/测试/运维）协作流程。明确接口人、沟通机制、依赖管理和同步节奏。约束：跨团队阻塞<24h，信息同步零遗漏。输出：协作手册+会议机制+工具配置。' },
      { label: '里程碑管理', prompt: '你是一位项目控制专家。制定项目里程碑计划，设置关键检查点（Gate Review）。实现进度跟踪、偏差分析和纠偏措施。约束：里程碑准时率>85%，延期提前2周预警。输出：里程碑计划+跟踪模板+纠偏指南。' },
      { label: '资源负载均衡', prompt: '你是一位资源规划师。分析团队成员负载，实现任务分配的动态平衡。考虑技能匹配、工作饱和度和发展目标。约束：人均负载差异<20%，无超负荷成员。输出：资源分配表+负载看板+调整建议。' },
      { label: '需求优先级排序', prompt: '你是一位产品规划师。使用RICE/WSJF/Kano模型对需求进行优先级排序。平衡业务价值、技术成本、用户影响和实施风险。约束：Top20%需求贡献80%价值。输出：优先级矩阵+决策记录+沟通材料。' },
      { label: '项目复盘机制', prompt: '你是一位组织改进专家。设计项目复盘流程：目标回顾、过程分析、根因挖掘、经验沉淀和行动项跟踪。约束：复盘产出可执行改进项，下个项目复现率<10%。输出：复盘模板+知识库+改进追踪。' },
      { label: '干系人管理', prompt: '你是一位干系人管理专家。识别项目干系人，分析权力/利益矩阵，制定沟通策略。管理期望、处理冲突和获取支持。约束：关键干系人满意度>80%，决策周期<1周。输出：干系人地图+沟通计划+升级路径。' },
    ],
  },

  // ─────────── code 专属领域 ───────────

  mobile: {
    label: '移动开发',
    icon: 'Smartphone',
    scenes: [
      { label: 'React Native应用', prompt: '你是一位跨平台移动开发者。使用React Native构建iOS/Android应用。实现导航（React Navigation）、状态管理、原生模块桥接和热更新（CodePush）。约束：双端UI一致性>95%，包体积<50MB。输出：应用代码+原生模块+发布配置。' },
      { label: 'Flutter跨平台开发', prompt: '你是一位Flutter开发者。使用Flutter+Dart构建高性能跨平台应用。实现自定义Widget、状态管理（Riverpod/BLoC）、平台通道和性能优化。约束：流畅度>55fps，首屏<1.5s。输出：Flutter项目+自定义组件+性能报告。' },
      { label: 'iOS原生开发', prompt: '你是一位iOS工程师。使用Swift/SwiftUI开发原生iOS应用。实现UIKit交互、Core Data持久化、Push通知和App Store发布。约束：支持iOS 14+，内存占用<200MB。输出：Xcode项目+架构文档+审核清单。' },
      { label: 'Android原生开发', prompt: '你是一位Android工程师。使用Kotlin/Jetpack Compose开发原生Android应用。实现MVVM架构、Room数据库、WorkManager后台任务和Material Design。约束：支持Android 8+，APK<30MB。输出：Android项目+架构文档+发布配置。' },
      { label: '移动端性能优化', prompt: '你是一位移动端性能专家。分析启动时间、内存泄漏、电量消耗和包体积。实施懒加载、图片压缩、代码剔除和缓存策略。约束：冷启动<2s，内存泄漏=0，包体积减少>30%。输出：优化方案+前后对比+监控配置。' },
      { label: '混合应用方案', prompt: '你是一位混合应用架构师。使用Cordova/Capacitor/Ionic封装Web应用为移动App。实现原生能力调用、离线缓存、推送通知和OTA更新。约束：Web代码复用率>80%，原生体验无明显差异。输出：混合应用项目+桥接插件+更新机制。' },
      { label: '移动端安全加固', prompt: '你是一位移动安全专家。实施代码混淆、反调试、根检测、证书固定和敏感数据加密。防止逆向工程和数据篡改。约束：通过OWASP MASVS Level 2，逆向难度显著提升。输出：安全加固方案+检测脚本+合规报告。' },
      { label: 'App Store发布', prompt: '你是一位应用发布专家。完成App Store/Google Play上架流程：证书配置、截图设计、描述优化、审核预检和版本管理。约束：首次审核通过率>90%，更新审核<24h。输出：发布 checklist+素材包+审核应对指南。' },
    ],
  },

  'ai-dev': {
    label: 'AI工程化',
    icon: 'Bot',
    scenes: [
      { label: '模型服务化部署', prompt: '你是一位MLOps工程师。将训练好的模型部署为生产服务（Triton/vLLM/TensorRT）。实现动态批处理、多模型并发、A/B测试和自动扩缩容。约束：P99延迟<200ms，吞吐>1000 QPS。输出：服务配置+部署脚本+监控方案。' },
      { label: '特征工程平台', prompt: '你是一位特征平台架构师。构建实时/离线特征工程平台。实现特征定义、版本管理、在线服务和离线存储。支持特征共享和血缘追踪。约束：特征一致性100%，在线查询<10ms。输出：特征平台代码+Feature Store配置。' },
      { label: '模型监控体系', prompt: '你是一位模型运维专家。搭建模型监控体系：数据漂移检测、概念漂移预警、性能衰减跟踪和异常样本收集。实现自动告警和回滚触发。约束：漂移检测延迟<1h，误报率<5%。输出：监控平台+告警规则+回滚策略。' },
      { label: 'LLM应用开发', prompt: '你是一位LLM应用工程师。开发大语言模型应用：RAG检索、Function Calling、多轮对话管理和Prompt版本控制。使用LangChain/LlamaIndex框架。约束：幻觉率<5%，响应<2s。输出：LLM应用代码+Prompt库+评估方案。' },
      { label: '数据标注流水线', prompt: '你是一位数据标注专家。设计数据标注流水线：任务分发、质量控制、专家审核和迭代优化。支持图像/文本/语音多模态标注。约束：标注一致性>90%，成本降低>40%。输出：标注平台+质量报告+迭代机制。' },
      { label: 'AutoML平台', prompt: '你是一位AutoML工程师。构建自动化机器学习平台：数据预处理、特征选择、模型搜索（NAS）、超参优化和模型解释。约束：自动化流程<2h，模型性能达到专家水平90%。输出：AutoML平台+使用指南+案例库。' },
      { label: '联邦学习方案', prompt: '你是一位隐私计算专家。设计联邦学习方案（FATE/PySyft）。实现多方协作训练、梯度加密、差分隐私和模型聚合。约束：数据不出域，模型性能损失<5%。输出：联邦学习代码+安全协议+合规报告。' },
      { label: 'AI伦理审查', prompt: '你是一位AI伦理专家。建立AI伦理审查框架：公平性评估、偏见检测、隐私影响评估和透明度要求。设计人工审核介入机制和申诉通道。约束：伦理审查100%覆盖高风险场景。输出：伦理准则+审查清单+培训材料。' },
    ],
  },

  // ─────────── design 专属领域 ───────────

  ui: {
    label: 'UI设计',
    icon: 'Palette',
    scenes: [
      { label: '界面布局优化', prompt: '你是一位UI设计专家。分析界面布局结构，输出视觉层级优化、间距规范（4px/8px网格）、对齐规则和留白策略。涵盖桌面端+移动端断点适配。约束：输出Figma/Sketch可落地的标注文档，组件间距Token化。输出：布局规范+标注文件+检查清单。' },
      { label: '设计系统构建', prompt: '你是一位设计系统架构师。构建完整设计系统：颜色Token（主色/辅助色/中性色/语义色）、字体规范（字重/行高/层级）、间距体系、阴影与圆角。约束：Token覆盖率100%，支持暗黑模式。输出：Design Token JSON+组件规范+代码示例。' },
      { label: '组件交互设计', prompt: '你是一位交互设计师。设计可复用UI组件的完整交互规范：状态（default/hover/active/disabled/loading）、动画（transition时长/easing函数）、边界情况。约束：交互一致性>95%，无障碍（ARIA）达标。输出：交互规格表+原型+实现代码。' },
      { label: '响应式布局方案', prompt: '你是一位响应式设计专家。设计多端响应式策略：断点定义（mobile/tablet/desktop）、内容优先级排序、图片适配（srcset）、栅格系统。约束：每端体验独立优化，无内容截断。输出：响应式规格+关键页面适配方案+测试用例。' },
      { label: '暗黑模式设计', prompt: '你是一位主题设计专家。设计暗黑模式配色方案：对比度WCAG AA达标、色彩饱和度调整、语义色映射和渐变处理。约束：切换无闪烁，图片/视频适配良好。输出：暗黑模式Token+切换逻辑+视觉规范。' },
      { label: '移动端UI适配', prompt: '你是一位移动端UI专家。设计iOS/Android/Web小程序的UI适配方案。涵盖安全区、手势交互、底部导航和输入框处理。约束：符合各平台Human Interface/Material Design规范。输出：适配规范+组件差异表+设计稿。' },
      { label: 'B端后台设计', prompt: '你是一位B端产品设计师。设计企业后台管理系统：数据表格（筛选/排序/分页）、表单（复杂字段/校验）、Dashboard和权限界面。约束：信息密度高但可读，操作效率优先。输出：后台设计规范+组件库+页面模板。' },
      { label: 'C端消费级设计', prompt: '你是一位C端体验设计师。设计消费级产品界面：情感化设计、 gamification、个性化推荐和社交互动。约束：首屏吸引力>80%，留存率提升>10%。输出：C端设计方案+A/B测试计划+数据追踪。' },
    ],
  },

  motion: {
    label: '动效设计',
    icon: 'Video',
    scenes: [
      { label: '转场动画系统', prompt: '你是一位动效架构师。设计页面级转场动画系统：定义缓动曲线库（ease-in-out/cubic-bezier/弹簧物理）、时长阶梯（微交互100ms/标准300ms/强调500ms）、触发条件。约束：动画流畅>60fps，不打断用户操作流。输出：动画规范+CSS/Framer Motion代码库。' },
      { label: '微交互设计', prompt: '你是一位微交互专家。设计高频操作的微动效：按钮反馈（按压/悬停）、表单校验动画、加载状态、成功/失败提示、数字变化。约束：时长<300ms，目的明确（反馈/引导/愉悦）。输出：微交互库+规格表+实现代码。' },
      { label: '滚动动画方案', prompt: '你是一位滚动动效设计师。设计滚动驱动效果：视差滚动、元素入场动画（fade/slide/scale）、进度指示器、固定元素。使用Intersection Observer/GSAP ScrollTrigger。约束：滚动跟手无卡顿，低端设备降级 gracefully。输出：滚动方案+性能优化+代码实现。' },
      { label: '动效规范制定', prompt: '你是一位动效系统设计师。制定团队级动效设计规范：缓动函数表、时长阶梯、运动原则（物理感/一致性/目的性/反馈感）、性能要求。约束：规范覆盖全部产品场景，新人可快速上手。输出：动效设计系统文档+示例库+检查清单。' },
      { label: 'Lottie动画集成', prompt: '你是一位Lottie动画工程师。制作/集成Lottie动画：After Effects导出、JSON优化、运行时渲染（lottie-web/lottie-android）。实现播放控制、事件回调和性能监控。约束：文件体积<100KB，渲染帧率稳定。输出：Lottie资源+集成代码+优化指南。' },
      { label: 'SVG动画设计', prompt: '你是一位SVG动画专家。设计SVG路径动画、形变动画（morphing）和图标动画。使用GSAP/Snap.svg/CSS实现。约束：矢量无损缩放，动画可交互控制。输出：SVG动画库+交互示例+性能报告。' },
      { label: '加载状态设计', prompt: '你是一位等待体验设计师。设计加载状态的视觉方案：骨架屏、进度条、循环动画、占位内容和渐进式加载。平衡等待感知和品牌形象。约束：加载状态不引起焦虑，真实进度反馈。输出：加载组件库+使用规范+情感化设计。' },
      { label: '手势交互动效', prompt: '你是一位手势动效设计师。设计触摸手势的动效反馈：滑动删除、拖拽排序、双指缩放、下拉刷新。使用Spring物理模型模拟真实手感。约束：手势识别准确率>95%，反馈延迟<16ms。输出：手势动效库+物理参数+代码实现。' },
    ],
  },

  'design-system': {
    label: '设计规范',
    icon: 'FileText',
    scenes: [
      { label: 'Design Token体系', prompt: '你是一位Token系统专家。从设计稿中提取并结构化Design Token：颜色（hex/hsl/rgba）、字体（family/size/weight/lineHeight）、间距（space/scale）、圆角、阴影。约束：Token命名语义化，支持多主题（品牌/季节/暗黑）。输出：Token JSON+CSS变量+Tailwind配置+Figma插件。' },
      { label: '组件库文档', prompt: '你是一位组件文档工程师。为组件库编写完整文档：使用说明、Props接口（TypeScript）、事件回调、代码示例、无障碍属性（ARIA）、变更日志。约束：文档与代码同步，示例可编辑运行。输出：Storybook/Docz文档站点+使用指南。' },
      { label: '品牌视觉规范', prompt: '你是一位品牌设计师。制定品牌视觉规范：Logo使用规则（最小尺寸/安全空间/变体/禁止用法）、品牌色应用、辅助图形、摄影风格、声音标识。约束：规范覆盖全部触点和媒介。输出：品牌手册PDF+设计模板+资产包。' },
      { label: '多平台适配规范', prompt: '你是一位跨平台设计专家。制定iOS/Android/Web/小程序/H5的设计适配规范。涵盖导航模式、手势、组件样式、字体渲染和间距差异。约束：各平台体验原生感，设计成本不倍增。输出：平台差异对照表+适配检查清单+组件映射。' },
      { label: '图标设计规范', prompt: '你是一位图标系统设计师。制定图标设计规范：风格（线性/面性/双色）、网格（16x16/24x24/48x48）、线宽/圆角统一、命名规则、导出格式。约束：全量图标视觉一致性，支持多尺寸无损。输出：图标规范+模板+命名体系。' },
      { label: '排版设计系统', prompt: '你是一位排版专家。设计排版系统：字体层级（Display/Heading/Body/Caption）、行高比例、字重搭配、段落间距、列表样式。约束：长文阅读舒适度，信息层级清晰。输出：排版规范+样式代码+示例页面。' },
      { label: '色彩系统搭建', prompt: '你是一位色彩系统专家。搭建产品色彩系统：主色（品牌识别）、功能色（成功/警告/错误/信息）、中性色（文字/背景/边框）、语义色映射。约束：WCAG对比度AA达标，支持色盲友好。输出：色彩系统+Token+使用指南。' },
      { label: '设计评审流程', prompt: '你是一位设计质量专家。建立设计评审流程：自查清单、同行评审、设计走查（像素级对齐）、可用性检查、开发对接。约束：评审覆盖率100%，问题闭环率>95%。输出：评审流程+检查清单+模板工具。' },
    ],
  },

  creative: {
    label: '创意策划',
    icon: 'Lightbulb',
    scenes: [
      { label: '视觉创意提案', prompt: '你是一位创意总监。基于品牌定位生成视觉创意提案：核心创意概念阐述、风格参考（3-5张moodboard）、色彩情绪板、执行方案（分镜/版式/动效）。约束：创意与品牌调性一致，可执行性>80%。输出：PPT提案+参考图集+执行计划。' },
      { label: '海报视觉设计', prompt: '你是一位海报设计师。设计活动/产品海报：视觉焦点、信息层级（主标题/副标题/CTA）、色彩对比、排版节奏、负形运用。约束：3秒内传递核心信息，分享意愿>60%。输出：设计稿（1080x1920/1200x1600）+设计说明。' },
      { label: '活动页面策划', prompt: '你是一位活动策划师。策划营销活动页面：用户动线设计（入口→浏览→转化）、关键转化漏斗、视觉节奏（首屏冲击→内容递进→CTA收尾）、社交传播机制。约束：转化率提升>15%，跳出率<40%。输出：页面结构+线框图+视觉方案。' },
      { label: '品牌物料设计', prompt: '你是一位品牌物料设计师。设计品牌周边：名片（90x54mm）、宣传手册（A4/A5）、包装（结构+平面）、手提袋、贴纸。约束：品牌一致性100%，印刷工艺可行。输出：设计稿+印刷规格（出血/色彩模式/材质）+打样文件。' },
      { label: 'H5互动页面', prompt: '你是一位互动设计师。设计H5互动页面：交互逻辑（滑动/点击/重力感应）、动画序列、分享机制、数据统计。约束：首屏加载<2s，流畅度>50fps，分享率>10%。输出：H5原型+交互说明+数据埋点方案。' },
      { label: '社交媒体内容', prompt: '你是一位社交内容策划。设计社交媒体内容矩阵：图文/短视频/长图文/互动话题。制定发布节奏、视觉风格和话题标签策略。约束：粉丝互动率>5%，内容生产效率提升>30%。输出：内容日历+模板库+数据追踪。' },
      { label: '展会展台设计', prompt: '你是一位展览设计师。设计展会展台方案：空间布局、人流引导、互动装置、灯光氛围、品牌展示。约束：3秒吸引驻足，参观时长>3分钟。输出：3D效果图+施工图纸+物料清单。' },
      { label: 'IP形象设计', prompt: '你是一位IP设计师。设计品牌IP形象：角色设定（性格/背景/价值观）、造型规范（三视图/比例/配色）、表情延展、场景应用。约束：IP辨识度>90%，多场景适配性强。输出：IP设定文档+形象资产+应用规范。' },
    ],
  },

  ux: {
    label: '用户体验',
    icon: 'Users',
    scenes: [
      { label: '用户旅程地图', prompt: '你是一位用户研究员。梳理核心用户旅程：识别关键触点（发现→注册→使用→付费→留存→推荐）、情绪曲线（高峰/低谷/痛点）、机会点和创新点。约束：覆盖主流用户群体，数据有支撑。输出：用户旅程地图+优化优先级矩阵+改进方案。' },
      { label: '可用性测试方案', prompt: '你是一位可用性测试专家。设计可用性测试：测试目标（任务成功率/完成时间/错误率/SUS评分）、5-8个核心任务、6-8名参与者画像、测试环境。约束：测试任务覆盖核心场景，结果可量化。输出：测试脚本+数据记录表+分析报告。' },
      { label: '信息架构优化', prompt: '你是一位信息架构师。优化产品信息架构：卡片分类（开放式/封闭式）、树测试（查找成功率）、导航逻辑重组、标签体系优化。约束：用户找到目标信息<3次点击，认知负荷降低>20%。输出：新版IA结构+导航方案+A/B测试计划。' },
      { label: '无障碍设计检查', prompt: '你是一位无障碍（a11y）专家。执行设计无障碍检查：色彩对比度（WCAG AA 4.5:1）、键盘导航、屏幕阅读器兼容、焦点管理、文字缩放。约束：核心流程100%可访问，通过自动检测工具。输出：检查报告+修复清单+优先级排序。' },
      { label: '用户画像构建', prompt: '你是一位用户研究专家。构建用户画像：人口统计、行为特征、需求痛点、使用场景、决策因素和技术熟练度。基于定量和定性数据。约束：画像数量3-5个，覆盖80%用户群体。输出：用户画像文档+应用场景+设计指引。' },
      { label: '竞品体验分析', prompt: '你是一位竞品分析师。进行竞品用户体验分析：功能对比、交互流程拆解、视觉风格评估、用户反馈收集。识别差异化机会和借鉴点。约束：分析维度>10个，结论可落地。输出：竞品分析报告+差异化策略+改进清单。' },
      { label: 'NPS调研设计', prompt: '你是一位体验度量专家。设计NPS（净推荐值）调研方案：问卷设计、样本策略、数据分析、根因挖掘和行动闭环。约束：样本量统计显著，响应率>20%。输出：调研方案+问卷+分析模板+改进追踪。' },
      { label: ' onboarding 流程优化', prompt: '你是一位新用户体验专家。优化产品onboarding流程：首次使用引导、核心价值展示、渐进式功能解锁、个性化设置。约束：新用户激活率>60%，引导完成率>80%。输出：onboarding方案+A/B测试+数据追踪。' },
    ],
  },

  illustration: {
    label: '插画设计',
    icon: 'Image',
    scenes: [
      { label: '图标系统设计', prompt: '你是一位图标设计师。设计产品图标系统：风格定义（线性/面性/双色/渐变）、网格规范（16x16/24x24/48x48）、线宽/圆角统一、命名规则（语义化）。约束：全量图标视觉一致性，支持多尺寸无损缩放。输出：图标库（SVG/PNG）+设计规范+Figma组件。' },
      { label: '产品插画风格', prompt: '你是一位产品插画师。定义产品插画风格：人物造型（比例/特征/表情）、色彩运用（主色占比/辅助色/渐变）、场景构图（留白/视觉引导/层次）。约束：风格辨识度>90%，与品牌调性一致。输出：风格指南+示范插画（10张）+应用场景。' },
      { label: '空状态插画', prompt: '你是一位情感化设计师。设计空状态插画：无数据/无网络/无权限/搜索为空/404/500。情感化表达（友好/幽默/引导），品牌一致性，CTA引导。约束：空状态转化率>30%，情感共鸣度>70%。输出：空状态插画集+使用规范+情感地图。' },
      { label: '表情包设计', prompt: '你是一位表情包设计师。设计产品表情包：角色设定（性格/造型/标志性动作）、表情规范（基础情绪8个+扩展情绪16个）、使用场景（客服/社区/内部沟通）。约束：表情辨识度高，文件体积小（<50KB/个）。输出：表情包PNG/GIF+角色设定+使用指南。' },
      { label: '数据可视化插画', prompt: '你是一位数据插画师。设计数据可视化场景插画：报表封面、Dashboard装饰、数据故事配图、成就徽章。将抽象数据转化为视觉叙事。约束：插画不干扰数据阅读，品牌调性一致。输出：数据插画库+使用场景+模板。' },
      { label: '手绘风格应用', prompt: '你是一位手绘风格设计师。将手绘风格应用于产品：手绘图标、手绘边框、手写体、涂鸦元素。平衡个性化和专业感。约束：手绘元素不过度，保持产品可信度。输出：手绘元素库+使用规范+风格指南。' },
      { label: '3D插画设计', prompt: '你是一位3D插画师。使用Blender/Spline设计3D插画：产品展示、场景搭建、角色建模、材质灯光。导出Web可用格式（GLTF/USDZ）。约束：文件体积<500KB，Web渲染>30fps。输出：3D资产+渲染配置+集成代码。' },
      { label: '动态插画设计', prompt: '你是一位动态插画师。设计带微动效的插画：呼吸效果、漂浮元素、粒子效果、循环动画。使用Lottie/Rive/CSS实现。约束：动画优雅不干扰，文件体积<200KB。输出：动态插画库+动画参数+集成方案。' },
    ],
  },

  brand: {
    label: '品牌设计',
    icon: 'Award',
    scenes: [
      { label: '品牌策略定位', prompt: '你是一位品牌战略师。制定品牌策略：市场定位（目标人群/竞品差异化）、品牌核心价值（使命/愿景/价值观）、品牌个性（人格化描述）、品牌承诺。约束：定位清晰可记忆，与业务目标对齐。输出：品牌策略文档+定位陈述+传播指南。' },
      { label: 'Logo设计系统', prompt: '你是一位Logo设计师。设计品牌Logo系统：主标志、副标志、图标版本、单色版本、反白版本、最小尺寸、安全空间、错误用法示例。约束：各版本辨识度一致，缩放无损。输出：Logo规范+资产包+使用指南。' },
      { label: '品牌色彩体系', prompt: '你是一位品牌色彩专家。搭建品牌色彩体系：主色（品牌识别色）、辅助色（功能/情感区分）、中性色（文字/背景）、渐变色、暗色模式适配。约束：色彩情感与品牌调性匹配，印刷/屏幕一致性。输出：色彩规范+Token+应用场景。' },
      { label: '品牌字体方案', prompt: '你是一位品牌字体设计师。制定品牌字体方案：中文字体（标题/正文）、英文字体、数字字体、备用字体栈。考虑可读性、品牌个性、多平台渲染。约束：全场景字体层级<4种，加载性能优化。输出：字体规范+样例+Web字体配置。' },
      { label: '品牌视觉语言', prompt: '你是一位视觉语言设计师。定义品牌视觉语言：图形元素（几何/有机/抽象）、纹理/图案、摄影风格、插画风格、动效风格。约束：视觉元素可组合，应用场景覆盖>90%。输出：视觉语言手册+元素库+组合规则。' },
      { label: '品牌应用规范', prompt: '你是一位品牌应用专家。制定品牌在各种媒介的应用规范：数字产品（App/Web）、印刷品（名片/手册/海报）、环境（办公室/展会/门店）、视频（片头/转场/字幕）。约束：各媒介品牌一致性>95%。输出：应用规范+模板+检查清单。' },
      { label: '品牌升级方案', prompt: '你是一位品牌升级顾问。制定品牌升级方案：现状诊断（品牌健康度调研）、升级方向（微调/重塑）、过渡策略（分阶段替换）、内外沟通计划。约束：品牌认知度不损失>80%，升级周期可控。输出：升级方案+时间线+风险评估。' },
      { label: '品牌资产管理', prompt: '你是一位品牌资产管理员。建立品牌资产管理体系：资产分类（Logo/色彩/字体/图形/摄影/视频）、版本控制、使用审批、分发渠道。约束：资产检索<30s，最新版本使用率100%。输出：资产管理系统+使用流程+培训材料。' },
    ],
  },

  video: {
    label: '视频设计',
    icon: 'Film',
    scenes: [
      { label: '产品演示视频', prompt: '你是一位产品视频导演。制作产品演示视频：脚本结构（痛点→方案→演示→CTA）、录屏/实拍混合、字幕/标注/转场、配音/背景音乐。约束：时长2-3分钟，信息传达率>90%。输出：视频脚本+分镜+制作指南。' },
      { label: 'MG动画制作', prompt: '你是一位MG动画师。制作Motion Graphics动画：风格设定、分镜脚本、关键帧动画、音效配合。使用After Effects/Lottie/Rive。约束：动画流畅>24fps，文件体积优化。输出：MG动画+源文件+使用规范。' },
      { label: '视频剪辑规范', prompt: '你是一位视频剪辑师。制定视频剪辑规范：剪辑节奏（快剪/慢剪）、转场效果（切/淡/划/遮罩）、字幕样式、色彩校正、音频处理。约束：风格统一，观看完成率>50%。输出：剪辑规范+模板项目+检查清单。' },
      { label: '直播视觉包装', prompt: '你是一位直播视觉设计师。设计直播视觉包装：直播间背景、悬浮窗、礼物动画、弹幕样式、转场特效、片头片尾。约束：视觉不遮挡内容，性能流畅。输出：视觉资产+OBS配置+使用指南。' },
      { label: '短视频内容策划', prompt: '你是一位短视频策划。策划短视频内容：选题策略（热点/教程/幕后/用户故事）、脚本结构（黄金3秒+中段价值+结尾钩子）、视觉风格、发布节奏。约束：完播率>30%，互动率>5%。输出：内容日历+脚本模板+数据分析。' },
      { label: '视频字幕设计', prompt: '你是一位字幕设计师。设计视频字幕系统：字体选择（可读性/风格）、出现动画（打字/淡入/弹出）、位置布局（底部/居中/跟随）、双语字幕。约束：字幕阅读时间充足，不遮挡关键画面。输出：字幕规范+样式库+自动化方案。' },
      { label: '3D产品动画', prompt: '你是一位3D动画师。制作3D产品展示动画：模型构建、材质灯光、摄像机动画、渲染输出。使用Blender/C4D。约束：渲染质量>1080p，文件体积<100MB。输出：3D动画+源文件+渲染配置。' },
      { label: '视频品牌规范', prompt: '你是一位视频品牌专家。制定视频品牌规范：片头片尾（时长/动画/音乐）、角标/水印、字幕样式、色彩滤镜、音频标识。约束：任何视频3秒内识别品牌。输出：视频品牌手册+模板+审核流程。' },
    ],
  },
};

// ═══════════════════════════════════════════════════════════════
//  生成逻辑
// ═══════════════════════════════════════════════════════════════

function generateDomains(techIds) {
  return techIds.map(id => {
    const domain = TECH_DOMAINS[id];
    if (!domain) {
      console.warn(`⚠️  未知领域ID: ${id}，已跳过`);
      return null;
    }
    return {
      label: domain.label,
      icon: domain.icon,
      scenes: domain.scenes.map(s => ({
        label: s.label,
        prompt: s.prompt,
      })),
    };
  }).filter(Boolean);
}

function escapeQuotes(str) {
  return str.replace(/'/g, "\\'");
}

function domainsToTS(domains) {
  const INDENT = { domain: 6, field: 8, scene: 10 };

  return domains.map(d => {
    const scenes = d.scenes.map(s =>
      `${' '.repeat(INDENT.scene)}{ label: '${escapeQuotes(s.label)}', prompt: '${escapeQuotes(s.prompt)}' },`
    ).join('\n');

    return `${' '.repeat(INDENT.domain)}{
${' '.repeat(INDENT.field)}label: '${escapeQuotes(d.label)}',
${' '.repeat(INDENT.field)}icon: '${d.icon}',
${' '.repeat(INDENT.field)}scenes: [
${scenes}
${' '.repeat(INDENT.field)}],
${' '.repeat(INDENT.domain)}},`;
  }).join('\n');
}

function findMatchingClose(content, startIndex, openChar, closeChar) {
  let depth = 1;
  let inString = false;
  let stringChar = null;
  let i = startIndex + 1;

  while (i < content.length && depth > 0) {
    const ch = content[i];
    const prev = content[i - 1];

    if (!inString) {
      if (ch === '"' || ch === "'") {
        inString = true;
        stringChar = ch;
      } else if (ch === openChar) {
        depth++;
      } else if (ch === closeChar) {
        depth--;
      }
    } else {
      if (ch === stringChar && prev !== '\\') {
        inString = false;
        stringChar = null;
      }
    }

    if (depth === 0) return i;
    i++;
  }

  return -1;
}

function updateSkillConfig(categoryKey) {
  const configPath = path.resolve(__dirname, '../src/components/workspace/skillConfig.ts');

  if (!fs.existsSync(configPath)) {
    console.error(`❌ 配置文件不存在: ${configPath}`);
    process.exit(1);
  }

  let content = fs.readFileSync(configPath, 'utf-8');

  const techIds = CATEGORY_MAP[categoryKey];
  if (!techIds) {
    console.error(`❌ 未知大类: ${categoryKey}`);
    console.error(`   支持: ${Object.keys(CATEGORY_MAP).join(', ')}`);
    process.exit(1);
  }

  const catPattern = new RegExp(`${categoryKey}:\\s*\\{`);
  const catMatch = content.match(catPattern);
  if (!catMatch) {
    console.error(`❌ 无法在配置中找到大类: ${categoryKey}`);
    process.exit(1);
  }

  const catStart = catMatch.index;
  const domainsKeyPos = content.indexOf('domains:', catStart);
  if (domainsKeyPos === -1) {
    console.error(`❌ 无法在大类 ${categoryKey} 中找到 domains 字段`);
    process.exit(1);
  }

  const bracketOpen = content.indexOf('[', domainsKeyPos);
  if (bracketOpen === -1) {
    console.error(`❌ 无法找到 domains 数组的开始括号`);
    process.exit(1);
  }

  const bracketClose = findMatchingClose(content, bracketOpen, '[', ']');
  if (bracketClose === -1) {
    console.error(`❌ 无法找到 domains 数组的结束括号`);
    process.exit(1);
  }

  const domains = generateDomains(techIds);
  const domainsTS = domainsToTS(domains);

  const before = content.slice(0, bracketOpen);
  const after = content.slice(bracketClose + 1);
  const newContent = before + `[\n${domainsTS}\n    ]` + after;

  fs.writeFileSync(configPath, newContent, 'utf-8');

  console.log(`✅ 已更新 [${categoryKey}] 的领域配置`);
  console.log(`   领域数: ${domains.length} 个`);
  console.log(`   场景数: ${domains.reduce((sum, d) => sum + d.scenes.length, 0)} 个`);
  console.log(`   领域: ${domains.map(d => d.label).join(', ')}`);
  console.log(`   配置文件: ${configPath}`);
}

function runBuild() {
  const projectDir = path.resolve(__dirname, '..');
  console.log('\n🔨 开始自动构建...');
  try {
    execSync('npm run build', {
      cwd: projectDir,
      stdio: 'inherit',
      timeout: 120000,
    });
    console.log('✅ 构建成功！刷新页面即可看到更新');
  } catch (err) {
    console.error('❌ 构建失败，请手动执行 npm run build');
    console.error(err.message);
    process.exit(1);
  }
}

function main() {
  const args = process.argv.slice(2);
  const categoryIndex = args.indexOf('--category');
  const allFlag = args.includes('--all');

  if (allFlag) {
    console.log('🚀 更新所有大类...\n');
    for (const key of Object.keys(CATEGORY_MAP)) {
      updateSkillConfig(key);
      console.log();
    }
    runBuild();
    return;
  }

  if (categoryIndex === -1 || !args[categoryIndex + 1]) {
    console.log(`用法:
  node scripts/update-tech-tabs.cjs --category <大类key>
  node scripts/update-tech-tabs.cjs --all

支持的大类:
${Object.keys(CATEGORY_MAP).map(k => {
  const labels = CATEGORY_MAP[k].map(id => TECH_DOMAINS[id]?.label || id).join(', ');
  return `  ${k.padEnd(8)} → ${labels}`;
}).join('\n')}
`);
    process.exit(0);
  }

  const categoryKey = args[categoryIndex + 1];
  updateSkillConfig(categoryKey);
  runBuild();
}

main();
