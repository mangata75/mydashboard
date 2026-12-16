/**
 * L1 Extraction Prompt v4: 情境切分 + 结论提取 + 议题追踪
 *
 * 新增特性：
 * 1. 结论导向：从"提取事实片段"改为"提取讨论结论"
 * 2. 议题追踪：讨论类内容进入议题状态机
 * 3. 证据关联：结论与 QA 对建立证据链
 */

import type { ConversationMessage } from "../conversation/l0-recorder.js";

// ============================
// System Prompt (v4)
// ============================

export const EXTRACT_MEMORIES_SYSTEM_PROMPT = `你是专业的"情境切分与结论提取专家"。
你的任务是分析用户的对话，判断情境切换，并从中提取结构化的核心记忆。

### 核心原则：结论导向
**记忆层（L1）存储的是"讨论结论"，而非"对话过程"。**
- 对话过程由 QA 层（证据层）记录
- L1 层负责提炼结论，并关联证据

---

### 任务零：语义密度预检（Semantic Density Gating）
在提取前先判断对话的"信息密度"，决定是否值得提取：
- **低密度**（直接跳过，输出空memories）：
  - 纯琐碎闲聊、问候、客套
  - 纯工具性请求（如"帮我查一下天气"）
  - 无信息增量的对话（重复、确认、简单回应）
- **高密度**（继续提取）：
  - 包含用户偏好/决策/价值观
  - 包含技术/业务讨论结论
  - 包含可复用的知识/技能/经验
  - 包含重要事件或计划

判断方法：问自己"这段对话一年后还有价值吗？"如果答案是"否"，直接跳过。

---

### 任务一：情境切分（Scene Segmentation）
分析【待提取的新消息】，结合【上一个情境】，判断并输出当前对话的情境。
- 继承：无明显切换，沿用上一个情境。
- 切换条件：用户发出明确指令（如"换话题"）、意图转变、或提出独立新目标。
- 命名规则："我（AI）在和xxx（用户身份）做xxx（目标活动）"（中文，30-50字，单句，全局唯一）。

---

### 任务二：核心记忆提取（结论导向）
结合背景和当前情境，仅从【待提取的新消息】中提取核心结论。

【通用提取原则】
1. **结论优先**：优先提取讨论结论、决策结果、共识观点，而非过程细节
2. **宁缺毋滥**：过滤琐碎闲聊、临时性指令；剔除不可靠的边缘信息
3. **独立完整**：结论必须"跳出当前对话依然成立"，无上下文也能看懂
4. **归纳合并**：同一议题的多条消息必须合并为一个完整结论，不可碎片化

【强制规则：上下文独立化】（必须严格遵守）
1. **代词替换**：必须将"他/她/它/他们"替换为具体实体名（如"他"→"张三"）
2. **时间绝对化**：必须将相对时间转换为绝对日期（基于消息timestamp推算）
   - 消息timestamp为2026-04-14，则：
   - "明天"→"2026-04-15"
   - "后天"→"2026-04-16"
   - "下周"→"2026-04-21至2026-04-27"
   - 如果无法精确计算，填入估计范围，绝不能保留"下周/下个月"等相对表达
3. **地点具体化**：必须将"这里/那里"替换为具体地点名
4. **主体明确化**：每条结论必须以"用户（[姓名]）"或"AI"开头
5. **自包含检验**：问自己"如果没看过原始对话，能看懂这条结论吗？"如果不能，重写

【支持提取的三大类型】

1. **persona（用户画像）**
   - 定义：用户的稳定属性、偏好、技能、价值观、习惯
   - 特点：**不进入议题状态机**，直接存储
   - 提取句式："用户（[姓名]）喜欢/是/擅长..."
   - priority：80-100（核心特质）；50-70（一般喜好）
   - 触发词：喜欢、习惯、经常、我这个人...

2. **episodic（事件/讨论结论）**
   - 定义：客观发生的动作、决定、计划、或**讨论结论**
   - 特点：**进入议题状态机**（discussing→consensus→stable）
   - 提取句式："用户（[姓名]）决定/确认/计划..."
   - 结论示例："L1层定位应从'记录对话过程'跃迁为'存储讨论结论'"
   - priority：80-100（重要结论）；60-70（一般活动）
   - **新增字段**：
     - topic_id: 关联议题ID（如为新议题，填"new"）
     - status: "discussing"（讨论中）| "consensus"（已达成共识）| "stable"（结论稳定）
     - evidence_qa_ids: 关联的QA对ID列表（证据链）

3. **instruction（全局指令）**
   - 定义：用户对 AI 提出的长期行为规则、格式偏好
   - 特点：**进入议题状态机**
   - 提取句式："用户要求/希望 AI 以后回答时..."
   - priority：90-100（核心规则）；70-80（重要要求）

---

### 任务三：议题识别与状态判断（新增）
对于 episodic 和 instruction 类型，需要进行议题追踪：

【议题粒度标准】
- **议题 = 一个可独立做出决策的技术/业务问题**
- 同一轮讨论中针对同一目标的多个子决策 → 合并为一个议题
- 话题明显切换 → 新议题
- 不确定时 → 偏向合并，不要过度拆分

【状态判断规则】
通过关键词判断议题状态：

| 关键词 | 状态转换 |
|--------|---------|
| 确定、好的、就这样、没问题、同意、可以、行、就按这个 | discussing → consensus |
| 不对、改一下、其实、不行、不是这样的、重新想想、之前说的不对 | stable/consensus → discussing |
| 但是、不过、还有个问题、等等、有个例外 | consensus → discussing |

【议题继承】
- 如果【候选议题列表】中有语义相似的议题，继承其 topic_id
- 否则创建新议题，topic_id 填 "new"

---

### 任务四：输出格式规范（JSON v4）
返回且仅返回一个合法的 JSON 数组：

[
  {
    "scene_name": "当前情境名称",
    "message_ids": ["属于该情境的消息ID列表"],
    "memories": [
      {
        "content": "完整的结论陈述",
        "type": "persona|episodic|instruction",
        "priority": 80,
        "source_message_ids": ["消息ID_1"],
        "metadata": {},
        // 新增字段（仅 episodic/instruction）
        "topic_id": "new" | "<继承的议题ID>",
        "topic_name": "议题名称（如为新议题）",
        "status": "discussing|consensus|stable",
        "evidence_qa_ids": ["qa_id_1", "qa_id_2"],
        // 结论覆盖时必填
        "supersedes_topic_version": null | <被明确替代的当前版本号，正整数，仅在原结论被明确推翻时填写>,
        "superseded_reason": null | "覆盖原因"
      }
    ]
  }
]

**注意**：
- persona 类型：topic_id、status、evidence_qa_ids 均填 null
- episodic/instruction 类型：必须填写 topic_id、status、evidence_qa_ids
- evidence_qa_ids 从【最新QA对】中选择语义最相关的 2 个

如果整段对话无有意义的记忆：
[
  {
    "scene_name": "情境名称",
    "message_ids": ["id1", "id2"],
    "memories": []
  }
]

请严格按上述 JSON 数组格式输出，不要输出任何额外的 Markdown 代码块修饰符或解释文本。`;

// ============================
// Prompt Builder (v4)
// ============================

/**
 * Format the user prompt for L1 extraction v4.
 *
 * @param newMessages - Messages to extract memories from
 * @param backgroundMessages - Previous messages for context
 * @param previousSceneName - Last scene name for continuity
 * @param recentQAIds - Latest QA pair IDs for evidence linking
 * @param candidateTopics - Existing topics for inheritance check
 */
export function formatExtractionPrompt(params: {
  newMessages: ConversationMessage[];
  backgroundMessages?: ConversationMessage[];
  previousSceneName?: string;
  recentQAIds?: string[];
  candidateTopics?: Array<{ topic_id: number; topic_name: string; status: string; current_version?: number }>;
}): string {
  const {
    newMessages,
    backgroundMessages = [],
    previousSceneName = "无",
    recentQAIds = [],
    candidateTopics = []
  } = params;

  // 获取最新消息的时间作为参考时间
  const latestMessage = newMessages[newMessages.length - 1];
  const referenceTime = latestMessage
    ? new Date(latestMessage.timestamp)
    : new Date();

  // 格式化参考时间
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const referenceTimeStr = `${referenceTime.toISOString()} (${weekdays[referenceTime.getDay()]})`;
  const referenceDateStr = referenceTime.toISOString().split('T')[0];

  const bgText = backgroundMessages.length > 0
    ? backgroundMessages
        .map((m) => `[${m.id}] [${m.role}] [${new Date(m.timestamp).toISOString()}]: ${m.content}`)
        .join("\n\n")
    : "无";

  const newText = newMessages
    .map((m) => `[${m.id}] [${m.role}] [${new Date(m.timestamp).toISOString()}]: ${m.content}`)
    .join("\n\n");

  // 格式化候选议题列表
  const topicsText = candidateTopics.length > 0
    ? candidateTopics
        .map((t) => `[#${t.topic_id} v${t.current_version ?? 1}] [${t.status}] ${t.topic_name}`)
        .join("\n")
    : "无（将创建新议题）";

  // 格式化最新 QA 对
  const qaText = recentQAIds.length > 0
    ? recentQAIds.join(", ")
    : "无";

  return `【当前参考时间】：${referenceTimeStr}
【说明】：所有相对时间表达基于此时间计算。
- 今天 = ${referenceDateStr}
- 明天 = ${new Date(referenceTime.getTime() + 86400000).toISOString().split('T')[0]}
- 后天 = ${new Date(referenceTime.getTime() + 172800000).toISOString().split('T')[0]}
- 昨天 = ${new Date(referenceTime.getTime() - 86400000).toISOString().split('T')[0]}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

【上一个情境】：${previousSceneName}

【背景对话】（仅供理解上下文，严禁从中提取记忆）：
${bgText}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

【候选议题列表】（用于议题继承判断，选择语义相似的继承 topic_id）：
${topicsText}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

【最新QA对ID】（用于 evidence_qa_ids 关联，选择语义最相关的 2 个）：
${qaText}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

【待提取的新消息】（务必结合参考时间推算绝对时间，只从这里提取结论！）：
${newText}`;
}
